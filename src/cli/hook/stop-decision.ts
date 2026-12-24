/*
 * read-when: Changing when the Stop hook keeps an agent's turn open, or the words it gives the agent.
 */

import fs from "node:fs";
import path from "node:path";
import { monitorCommand, stateDirFlag } from "../../contract/agent-commands.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import { handoffRev, monitorAlive } from "../../server/sessions/liveness.ts";
import { agentSessionPath, FILES, flagFor, monitorPath, reviewsRoot, stateDir } from "../../server/store/state-dir.ts";
import { scanTranscript } from "./transcript.ts";
import type { Claim } from "./transcript.ts";

export const DEFAULT_MAX_TIMEOUT_MS: number = 24 * 60 * 60 * 1000;

const NOT_THERE: readonly unknown[] = ["ENOENT", "ENOTDIR"];

export interface StopBlock {
  readonly decision: "block";
  readonly reason: string;
}
export interface StopFacts {
  readonly env: NodeJS.ProcessEnv;
  readonly stateDir: string | null;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly bootedAtMs?: number | undefined;
}
export interface Unwatched {
  readonly id: string;
  readonly stateDir: string | null;
}

export function maxTimeoutMs(env: NodeJS.ProcessEnv): number {
  const given = env["BASH_MAX_TIMEOUT_MS"]?.trim() ?? "";
  const value = /^\d+$/.test(given) ? Number(given) : 0;
  return Number.isSafeInteger(value) && value > DEFAULT_MAX_TIMEOUT_MS ? value : DEFAULT_MAX_TIMEOUT_MS;
}

function unlessMissing<T>(read: () => T, missing: T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof Error && "code" in error && NOT_THERE.includes(error.code)) return missing;
    throw error;
  }
}

function readObject(file: string): JsonObject | null {
  const text = unlessMissing(() => fs.readFileSync(file, "utf8"), null);
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function everyReviewEnded(dir: string, session: string): boolean {
  const root = reviewsRoot(dir);
  let owned = 0;
  for (const name of unlessMissing(() => fs.readdirSync(root), [])) {
    if (!isSafeId(name) || readObject(path.join(root, name, FILES.meta))?.["agent_session_id"] !== session) continue;
    owned += 1;
    const review = readObject(path.join(root, name, FILES.review))?.["review"];
    if (!isJsonObject(review) || !review["ended_at"]) return false;
  }
  return owned > 0;
}

function needsWatcher(dir: string, id: string, claim: Claim, facts: StopFacts): boolean {
  const session = createStore({ dir }).read(id);
  if (session === null || session.synthetic === true || session.closed_at) return false;
  const rev = handoffRev(session);
  if (rev !== 0 && !claim.takeoverRevs.has(rev)) return false;
  if (monitorAlive(readObject(monitorPath(dir, id)), rev, facts.pidAlive, facts.bootedAtMs)) return false;
  return !everyReviewEnded(dir, id);
}

function holds(asked: string, id: string): string | null {
  try {
    const dir = stateDir({ dir: asked });
    return fs.existsSync(agentSessionPath(dir, id)) ? dir : null;
  } catch {
    return null;
  }
}

function folderOf(id: string, folders: readonly string[]): string | null {
  for (const asked of folders) {
    const dir = holds(asked, id);
    if (dir !== null) return dir;
  }
  return null;
}

function unwatched(id: string, claim: Claim, facts: StopFacts): Unwatched | null {
  const usual = facts.stateDir ?? facts.env["LAHE_STATE_DIR"] ?? "";
  try {
    const dir = folderOf(id, [...claim.stateDirs, usual]);
    return dir !== null && needsWatcher(dir, id, claim, facts) ? { id, stateDir: flagFor(dir) } : null;
  } catch {
    return null;
  }
}

export function blockReason(sessions: readonly Unwatched[], timeoutMs: number): string {
  const ids = sessions.map(({ id }) => id);
  const byFolder = Map.groupBy(sessions, (session) => session.stateDir);
  const commands = [...byFolder].map(([dir, its]) => "  " + monitorCommand(its.map(({ id }) => id), dir));
  const [only] = sessions;
  return (
    "Lahe: nothing is watching your review session" + (ids.length === 1 ? " " : "s ") + ids.join(", ") +
    ", so the reviewer's next comment will go unanswered. " +
    "Before you end this turn, start the watcher again with the Bash tool, run_in_background true and timeout " +
    String(timeoutMs) + ":\n\n" +
    commands.join("\n") + "\n\n" +
    (commands.length === 1 ? "Run only that one command" : "Run only those commands") +
    "; there is no need to message the reviewer first. " +
    "If the watcher's last line said work is waiting and you have not drained since, drain first: the new watcher waits on work it already woke you for. " +
    "One launch waits until there is work, so add no timer or loop. " +
    (only !== undefined && sessions.length === 1
      ? "If the human has said this review is over, close the session instead with lahe session close " +
        only.id + stateDirFlag(only.stateDir) + ". "
      : "If the human has said a review is over, close that session instead with lahe session close <id>. ") +
    "If the session is not yours, say so in one line and end your turn."
  );
}

export function decideStop(payload: unknown, facts: StopFacts): StopBlock | null {
  if (!isJsonObject(payload) || payload["stop_hook_active"] !== false) return null;
  const transcript = payload["transcript_path"];
  if (typeof transcript !== "string" || transcript === "") return null;
  const found = [...scanTranscript(transcript)]
    .map(([id, claim]) => unwatched(id, claim, facts))
    .filter((one) => one !== null)
    .sort((a, b) => a.id.localeCompare(b.id));
  return found.length === 0 ? null : { decision: "block", reason: blockReason(found, maxTimeoutMs(facts.env)) };
}
