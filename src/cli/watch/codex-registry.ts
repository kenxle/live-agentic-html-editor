/*
 * read-when: Changing the file that says which sessions a Codex conversation's watcher watches, or the lock around it.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { pidAlive } from "../../server/sessions/liveness.ts";
import { stillRuns } from "../../server/sessions/monitor-holder.ts";
import { findJson, isMissing } from "../../server/store/found-file.ts";
import { DIR_MODE, FILE_MODE, writeAtomic } from "../../server/store/state-dir.ts";
import { pause } from "../server/ask-server.ts";
import type { Watched } from "./watch-set.ts";

const FOLDER = "codex-monitors";
const THREAD_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const LOOK_EVERY_MS = 50;
const LOOKS_A_JUDGEMENT = 20;

export interface Registry {
  readonly pid: number | null;
  readonly sessions: readonly Watched[];
}
export interface CodexRegistry {
  read(): Registry | null;
  write(registry: Registry): void;
  lock(waitMs: number): Promise<() => void>;
}

interface Holder {
  readonly text: string;
  readonly pid: number;
  readonly atMs: number | null;
}

export function isThreadId(value: unknown): value is string {
  return typeof value === "string" && THREAD_ID.test(value);
}

function watchedIn(value: JsonObject): readonly Watched[] {
  const sessions: unknown = value["sessions"];
  if (!Array.isArray(sessions)) return [];
  return sessions.filter(isJsonObject).flatMap((entry) => {
    const { id, rev } = entry;
    return isSafeId(id) && typeof rev === "number" ? [{ id, handoffRev: rev }] : [];
  });
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function holderOf(file: string): Holder | null {
  try {
    if (fs.lstatSync(file).isSymbolicLink()) {
      const text = fs.readlinkSync(file);
      return { text, pid: Number(text.split(".")[0]), atMs: null };
    }
    const text = fs.readFileSync(file, "utf8");
    const found: unknown = JSON.parse(text);
    if (!isJsonObject(found)) return { text, pid: 0, atMs: null };
    return { text, pid: Number(found["pid"]), atMs: Date.parse(String(found["at"])) };
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

function hasNumberOfAnother(holder: Holder): boolean {
  return holder.atMs !== null && stillRuns(holder.pid, holder.atMs, Date.now()) === false;
}

function removeWhenStill(file: string, holder: string): void {
  if (holderOf(file)?.text === holder) fs.rmSync(file, { force: true });
}

export function codexRegistry(dir: string, thread: string): CodexRegistry {
  if (!isThreadId(thread)) throw new Error("not a Codex conversation id: " + JSON.stringify(thread));
  const folder = path.join(dir, FOLDER);
  const file = path.join(folder, thread + ".json");
  const lockFile = file + ".lock";

  function claim(text: string): boolean {
    const ready = lockFile + "." + String(process.pid) + "." + crypto.randomUUID();
    fs.writeFileSync(ready, text, { mode: FILE_MODE, flag: "wx" });
    try {
      fs.linkSync(ready, lockFile);
      return true;
    } catch (error) {
      if (hasCode(error, "EEXIST")) return false;
      throw error;
    } finally {
      fs.rmSync(ready, { force: true });
    }
  }

  return {
    read() {
      const found = findJson(file);
      if (found.state === "unreadable") throw new Error("could not read " + file + ": " + found.why);
      if (found.state !== "read") return null;
      const pid = found.value["pid"];
      return { pid: typeof pid === "number" ? pid : null, sessions: watchedIn(found.value) };
    },
    write(registry) {
      fs.mkdirSync(folder, { recursive: true, mode: DIR_MODE });
      const sessions = registry.sessions.map((one) => ({ id: one.id, rev: one.handoffRev }));
      writeAtomic(file, JSON.stringify({ pid: registry.pid, sessions }) + "\n");
    },
    async lock(waitMs) {
      fs.mkdirSync(folder, { recursive: true, mode: DIR_MODE });
      const deadline = Date.now() + waitMs;
      const mine = JSON.stringify({ pid: process.pid, at: new Date().toISOString(), nonce: crypto.randomUUID() });
      for (let looks = 0; !claim(mine); looks += 1) {
        const holder = holderOf(lockFile);
        if (holder !== null && (!pidAlive(holder.pid) || (looks % LOOKS_A_JUDGEMENT === 0 && hasNumberOfAnother(holder)))) {
          removeWhenStill(lockFile, holder.text);
          continue;
        }
        if (Date.now() >= deadline) throw new Error("another Codex watcher is still starting; retry this command");
        await pause(LOOK_EVERY_MS);
      }
      return () => {
        removeWhenStill(lockFile, mine);
      };
    }
  };
}
