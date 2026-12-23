/*
 * read-when: Changing when the menu bar looks at an agent session again, or when its count of sessions is wrong.
 */

import fs from "node:fs";
import type { SessionNow } from "../library/listed-parts.ts";
import { agentSessionsRoot } from "../store/state-dir.ts";
import { FULL_PASS_BEATS } from "./kept-parts.ts";

const SETTLE_MS = 2000;

export interface SessionReader {
  sessionIds(): readonly string[] | null;
  sessionAt(sessionId: string, nowMs: number): SessionNow & { readonly unknown?: boolean | undefined };
  sessionKey(sessionId: string): string;
}

export interface KeptSessions {
  beat(): void;
  step(nowMs: number): void;
  queued(): boolean;
  behind(): boolean;
  changed(): boolean;
  all(): Iterable<SessionNow>;
}

function folderKey(folder: string): string | null {
  const stat = fs.lstatSync(folder, { throwIfNoEntry: false });
  if (!stat?.isDirectory() || Date.now() - stat.mtimeMs <= SETTLE_MS) return null;
  return String(stat.size) + ":" + String(stat.mtimeMs) + ":" + String(stat.ino);
}

export function createKeptSessions(options: { readonly dir: string; readonly reader: SessionReader }): KeptSessions {
  const { reader } = options;
  const root = agentSessionsRoot(options.dir);
  const entries = new Map<string, SessionNow>();
  const fresh = new Set<string>();
  const again = new Set<string>();
  let ids: readonly string[] = [];
  let rootKey: string | null = null;
  let listed = false;
  let failed = false;
  let moved = false;
  let turn = 0;

  function list(): void {
    const key = folderKey(root);
    if (listed && !failed && key !== null && key === rootKey) return;
    let found: readonly string[] | null;
    try {
      found = reader.sessionIds();
    } catch (error) {
      if (!listed) throw error;
      found = null;
    }
    if (found === null) {
      if (!listed) throw new Error("the sessions folder could not be listed");
      failed = true;
      return;
    }
    failed = false;
    listed = true;
    rootKey = key;
    ids = found;
  }

  function take(queue: Set<string>): string | undefined {
    const next = queue.values().next();
    if (next.done === true) return undefined;
    queue.delete(next.value);
    return next.value;
  }

  return {
    beat() {
      list();
      const now = new Set(ids);
      for (const id of entries.keys()) {
        if (now.has(id)) continue;
        entries.delete(id);
        moved = true;
      }
      const size = Math.ceil(ids.length / FULL_PASS_BEATS);
      const slice = new Set(ids.slice(turn * size, (turn + 1) * size));
      turn = (turn + 1) % FULL_PASS_BEATS;
      for (const id of ids) {
        const held = entries.get(id);
        if (held === undefined) fresh.add(id);
        else if (slice.has(id) || !(held.closed || (held.settled && reader.sessionKey(id) === held.key))) again.add(id);
      }
    },
    step(nowMs) {
      const id = take(fresh) ?? take(again);
      if (id === undefined) return;
      const entry = reader.sessionAt(id, nowMs);
      if (entry.unknown === true) return;
      entries.set(id, entry);
      moved = true;
    },
    queued: () => fresh.size > 0 || again.size > 0,
    behind: () => failed || fresh.size > 0,
    changed() {
      const out = moved;
      moved = false;
      return out;
    },
    all: () => ids.flatMap((id) => entries.get(id) ?? [])
  };
}
