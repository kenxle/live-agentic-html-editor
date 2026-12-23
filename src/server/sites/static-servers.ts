/*
 * read-when: Reading the records of retired page servers, or changing how left-over page server processes are stopped.
 * not-for: Serving pages; see src/server/sites/page-routes.ts.
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { setImmediate as nextTurn, setTimeout as pause } from "node:timers/promises";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { STATIC_SERVERS_DIR, agentSessionsRoot, staticServersRoot, writeAtomic } from "../store/state-dir.ts";
import { processAlive } from "../system/process-alive.ts";

export const SCHEMA = 1;
export const RETIRED_REASON = "page servers are retired: the helper serves this page";

const HEALTH_PREFIX = "/.lahe-static-health/";
const RECORD_NAME = /^ss_[A-Za-z0-9_-]+\.json$/;
const PROBE_LIMIT_MS = 5000;
const EXIT_WAIT_MS = 5000;
const EXIT_ASK_MS = 100;
const BODY_MAX = 64 * 1024;

export type PageServerMeta = JsonObject & { readonly schema: typeof SCHEMA; readonly root: string };

export interface PageServerRecord {
  readonly file: string;
  readonly meta: PageServerMeta;
}

export type RecordsHeld = Map<string, { readonly key: string; readonly records: readonly PageServerRecord[] }>;

export type ProbeAnswer = "ours" | "not-ours" | "no-answer";

export interface StopOptions {
  readonly records?: readonly PageServerRecord[] | undefined;
  readonly probe?: ((meta: PageServerMeta) => Promise<ProbeAnswer>) | undefined;
  readonly limitMs?: number | undefined;
  readonly waitMs?: number | undefined;
}

function isPageServerMeta(value: unknown): value is PageServerMeta {
  return isJsonObject(value) && value["schema"] === SCHEMA && typeof value["root"] === "string";
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function recordsIn(dir: string, session: string): PageServerRecord[] {
  let folder: string;
  let names: string[];
  try {
    folder = staticServersRoot(dir, session);
    names = fs.readdirSync(folder);
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    if (!RECORD_NAME.test(name)) return [];
    const file = path.join(folder, name);
    const meta = readJson(file);
    return isPageServerMeta(meta) ? [{ file, meta }] : [];
  });
}

function folderStamp(folder: string): string | null {
  try {
    const stat = fs.lstatSync(folder, { throwIfNoEntry: false });
    return stat === undefined ? null : String(stat.mtimeMs) + ":" + String(stat.ino);
  } catch {
    return null;
  }
}

function recordsOf(dir: string, root: string, session: string, held: RecordsHeld | undefined): readonly PageServerRecord[] {
  if (!isSafeId(session)) return [];
  if (held === undefined) return recordsIn(dir, session);
  const key = folderStamp(path.join(root, session, STATIC_SERVERS_DIR));
  if (key === null) return [];
  const before = held.get(session);
  if (before?.key === key) return before.records;
  const records = recordsIn(dir, session);
  held.set(session, { key, records });
  return records;
}

export function* recordsInto(
  out: PageServerRecord[],
  dir: string,
  count: number,
  held?: RecordsHeld
): Generator<undefined, void> {
  const root = agentSessionsRoot(dir);
  let sessions: string[];
  try {
    sessions = fs.readdirSync(root);
  } catch {
    return;
  }
  for (const [index, session] of sessions.entries()) {
    out.push(...recordsOf(dir, root, session, held));
    if ((index + 1) % count === 0) yield;
  }
}

export function allRecords(dir: string, held?: RecordsHeld): PageServerRecord[] {
  const out: PageServerRecord[] = [];
  const walk = recordsInto(out, dir, Infinity, held);
  while (walk.next().done !== true) continue;
  return out;
}

export function spellingsOf(file: string): readonly string[] {
  const spelled = path.resolve(file);
  try {
    const real = fs.realpathSync(spelled);
    return real === spelled ? [spelled] : [spelled, real];
  } catch {
    return [spelled];
  }
}

interface Base {
  readonly folder: unknown;
  readonly prefix: string;
}

function basesOf(meta: JsonObject): Base[] {
  const mounts = meta["mounts"];
  return [
    { folder: meta["root"], prefix: "/" },
    { folder: meta["logical_root"], prefix: "/" },
    ...(isJsonObject(mounts) ? Object.entries(mounts).map(([prefix, folder]) => ({ folder, prefix })) : [])
  ];
}

export function coveragePath(meta: JsonObject, spellings: readonly string[]): string | null {
  for (const { folder, prefix } of basesOf(meta)) {
    if (typeof folder !== "string" || folder === "") continue;
    const covered = spellings.find((file) => file === folder || file.startsWith(folder + path.sep));
    if (covered === undefined) continue;
    const segments = path.relative(folder, covered).split(path.sep).filter((segment) => segment !== "");
    return prefix + segments.map(encodeURIComponent).join("/");
  }
  return null;
}

function sameServer(meta: PageServerMeta, body: string): boolean {
  try {
    const health: unknown = JSON.parse(body);
    if (!isJsonObject(health)) return false;
    return ["id", "instance", "started_at", "pid"].every((field) => health[field] === meta[field]);
  } catch {
    return false;
  }
}

function probeServer(meta: PageServerMeta, limitMs: number): Promise<ProbeAnswer> {
  const { port, id, instance } = meta;
  if (typeof port !== "number" || typeof id !== "string" || typeof instance !== "string") {
    return Promise.resolve("not-ours");
  }
  return new Promise((resolve) => {
    let request: http.ClientRequest | null = null;
    const finish = (answer: ProbeAnswer): void => {
      clearTimeout(deadline);
      request?.destroy();
      resolve(answer);
    };
    const deadline = setTimeout(() => {
      finish("no-answer");
    }, limitMs);
    try {
      request = http.get({ host: DEFAULT_HOST, port, path: HEALTH_PREFIX + id + "/" + instance }, (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size <= BODY_MAX) chunks.push(chunk);
        });
        response.on("end", () => {
          const ours = response.statusCode === 200 && size <= BODY_MAX;
          finish(ours && sameServer(meta, Buffer.concat(chunks).toString("utf8")) ? "ours" : "not-ours");
        });
        response.on("error", () => {
          finish("no-answer");
        });
        response.on("close", () => {
          finish("no-answer");
        });
      });
      request.on("error", (error) => {
        finish("code" in error && error.code === "ECONNREFUSED" ? "not-ours" : "no-answer");
      });
    } catch {
      finish("not-ours");
    }
  });
}

function closeRecord(file: string): void {
  const current = readJson(file);
  if (!isJsonObject(current) || Boolean(current["stopped_at"])) return;
  const closed = { ...current, stopped_at: new Date().toISOString(), stop_reason: RETIRED_REASON };
  try {
    writeAtomic(file, JSON.stringify(closed, null, 2) + "\n");
  } catch {
    return;
  }
}

async function ended(pid: number, waitMs: number): Promise<boolean> {
  const deadline = Date.now() + waitMs;
  while (processAlive(pid)) {
    if (Date.now() >= deadline) return false;
    await pause(EXIT_ASK_MS);
  }
  return true;
}

function terminate(pid: number): void {
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
}

export async function stopLeftovers(dir: string, options: StopOptions = {}): Promise<number> {
  const limitMs = options.limitMs ?? PROBE_LIMIT_MS;
  const probe = options.probe ?? ((meta: PageServerMeta) => probeServer(meta, limitMs));
  const records = options.records ?? allRecords(dir);
  let stopped = 0;
  for (const { file, meta } of records) {
    if (Boolean(meta["stopped_at"])) continue;
    await nextTurn();
    const pid = meta["pid"];
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0 || !processAlive(pid)) {
      closeRecord(file);
      continue;
    }
    const answer = await probe(meta);
    if (answer === "no-answer") continue;
    if (answer === "ours") {
      terminate(pid);
      if (!(await ended(pid, options.waitMs ?? EXIT_WAIT_MS))) continue;
      stopped += 1;
    }
    closeRecord(file);
  }
  return stopped;
}
