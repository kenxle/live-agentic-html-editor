/*
 * read-when: Changing which agent sessions the Library closes by itself, or when one was closed under a working agent.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CATALOG } from "../../contract/library.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { AgentSession, SessionStore } from "../sessions/agent-sessions.ts";
import { handoffRev, monitorAlive, pidAlive } from "../sessions/liveness.ts";
import { findJson, whyOf } from "../store/found-file.ts";
import type { Found, ReadText } from "../store/found-file.ts";
import { activityPath, agentSessionsRoot, monitorPath } from "../store/state-dir.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { askStopWhenQuiet } from "../system/stop-ask.ts";

export const SESSIONS_A_TURN = 50;
export const CLOSED_A_TICK = 32;

const SETTLE_MS = 2000;

export interface IdleSessionsOptions {
  readonly dir: string;
  readonly sessions: Pick<SessionStore, "read" | "close">;
  readonly owners: (nowMs: number) => ReadonlySet<string> | null;
  readonly log: (line: string, nowMs: number) => void;
  readonly alwaysOn?: boolean | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly readFile?: ReadText | undefined;
}

export interface Swept {
  readonly closed: readonly string[];
  readonly kept: readonly string[];
}

export interface IdleSessions {
  sweep(nowMs: number): Promise<Swept>;
}

type Seen = "another's" | { readonly key: string; readonly session: AgentSession };
type Verdict = "close" | "keep" | "not-ours";

function textAt(found: Found<JsonObject>): string | undefined {
  const at = found.state === "read" ? found.value["at"] : undefined;
  return typeof at === "string" ? at : undefined;
}

export function createIdleSessions(options: IdleSessionsOptions): IdleSessions {
  const { dir, sessions } = options;
  const alive = options.pidAlive ?? pidAlive;
  const root = agentSessionsRoot(dir);
  const seen = new Map<string, Seen>();
  const refused = new Map<string, string>();
  let rootKey: string | null = null;
  let ids: readonly string[] = [];
  let turn = 0;

  function listed(): readonly string[] {
    const stat = fs.statSync(root, { throwIfNoEntry: false });
    if (stat === undefined) return [];
    const key = Date.now() - stat.mtimeMs > SETTLE_MS ? String(stat.mtimeMs) + ":" + String(stat.ino) : null;
    if (key !== null && key === rootKey) return ids;
    const entries = fs.readdirSync(root, { withFileTypes: true });
    ids = entries.filter((entry) => entry.isDirectory() && isSafeId(entry.name)).map((entry) => entry.name);
    rootKey = key;
    const here = new Set(ids);
    for (const id of seen.keys()) if (!here.has(id)) seen.delete(id);
    return ids;
  }

  function look(id: string): AgentSession | null {
    const held = seen.get(id);
    if (held === "another's") return null;
    const stat = fs.lstatSync(path.join(root, id, "session.json"), { throwIfNoEntry: false });
    if (stat === undefined) return null;
    const key = [stat.size, stat.mtimeMs, stat.ctimeMs, stat.ino].join(":");
    if (held?.key === key) return held.session;
    let session: ReturnType<SessionStore["read"]>;
    try {
      session = sessions.read(id);
    } catch {
      return null;
    }
    if (session === null || session.synthetic === true) return null;
    if (session.created_by !== CATALOG.CREATED_BY_LIBRARY) {
      seen.set(id, "another's");
      return null;
    }
    seen.set(id, { key, session });
    return session;
  }

  function dueThisTick(): readonly string[] {
    const all = listed();
    const closed = all.filter((id) => {
      const held = seen.get(id);
      return held !== undefined && held !== "another's" && Boolean(held.session.closed_at);
    });
    const from = closed.length === 0 ? 0 : turn % closed.length;
    turn = from + CLOSED_A_TICK;
    const waits = new Set([...closed.slice(from), ...closed.slice(0, from)].slice(CLOSED_A_TICK));
    return all.filter((id) => seen.get(id) !== "another's" && !waits.has(id));
  }

  function quietSince(session: AgentSession, commandAt: string | undefined): number {
    const times = [session.created_at, commandAt].map((at) => Date.parse(at ?? "")).filter((at) => !Number.isNaN(at));
    return Math.max(0, ...times);
  }

  function verdictOn(session: AgentSession, nowMs: number): Verdict {
    if (session.closed_at || handoffRev(session) > 0) return "not-ours";
    const beat = findJson(monitorPath(dir, session.id), options.readFile);
    const command = findJson(activityPath(dir, session.id), options.readFile);
    if (beat.state === "unreadable" || command.state === "unreadable") return "keep";
    if (beat.state === "read") {
      const { pid, handoff_rev: rev } = beat.value;
      const heard = { ...(typeof pid === "number" ? { pid } : {}), ...(typeof rev === "number" ? { handoff_rev: rev } : {}), at: textAt(beat) };
      if (monitorAlive(heard, 0, alive, nowMs - os.uptime() * 1000)) return "keep";
    }
    return nowMs - quietSince(session, textAt(command)) < CATALOG.LIBRARY_SESSION_IDLE_MS ? "keep" : "close";
  }

  function closes(id: string, nowMs: number): boolean {
    try {
      const latest = sessions.read(id);
      if (latest === null || latest.synthetic === true || verdictOn(latest, nowMs) !== "close") return false;
      if (options.owners(nowMs)?.has(id) !== false) return false;
      sessions.close(id);
    } catch (error) {
      const why = whyOf(error);
      if (refused.get(id) !== why) options.log("Library sweep could not close idle Library session " + id + ": " + why, nowMs);
      refused.set(id, why);
      return false;
    }
    refused.delete(id);
    options.log("Library sweep closed session " + id + ": started by lahe library, no reviews, quiet", nowMs);
    return true;
  }

  function isLastOpen(): boolean {
    try {
      return listed().every((id) => Boolean(sessions.read(id)?.closed_at));
    } catch {
      return false;
    }
  }

  async function sweep(nowMs: number): Promise<Swept> {
    const closed: string[] = [];
    const kept: string[] = [];
    let owning: ReadonlySet<string> | null | undefined;
    let due: readonly string[];
    try {
      due = dueThisTick();
    } catch {
      return { closed, kept };
    }
    for (const [index, id] of due.entries()) {
      if ((index + 1) % SESSIONS_A_TURN === 0) {
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      }
      const session = look(id);
      if (session === null) continue;
      const verdict = verdictOn(session, nowMs);
      if (verdict === "not-ours") continue;
      if (verdict === "keep") {
        kept.push(id);
        continue;
      }
      owning ??= options.owners(nowMs);
      if (owning === null) kept.push(id);
      else if (!owning.has(id)) (closes(id, nowMs) ? closed : kept).push(id);
    }
    if (closed.length > 0 && options.alwaysOn !== true && isLastOpen()) {
      askStopWhenQuiet(dir, nowMs, "the Library closed the last open agent session, which was quiet");
    }
    return { closed, kept };
  }

  return { sweep };
}
