/*
 * read-when: Changing the wake feed an agent host tails for new work, or when a host does not wake.
 */

import fs from "node:fs";
import { drainCommand, WAKE } from "../../contract/agent-commands.ts";
import type { WakeKind } from "../../contract/agent-commands.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import {
  FILE_MODE,
  appendLine,
  ensureAgentSessionDir,
  finishLastLine,
  flagFor,
  wakeLogPath
} from "../store/state-dir.ts";

export interface WakeLine {
  readonly at: string;
  readonly kind: WakeKind;
  readonly review?: string;
  readonly item?: string;
  readonly rev?: number | null;
  readonly drain: string;
}

export interface ReadyWork {
  readonly session: string;
  readonly review: string;
  readonly item: string;
  readonly rev?: number | null | undefined;
}

export interface WakeFeed {
  ensure(sessionId: string): string;
  read(sessionId: string): JsonObject[];
  appendWork(work: ReadyWork): WakeLine | null;
  appendSessionEvent(sessionId: string, kind: "takeover" | "closed"): WakeLine;
  appendReviewEnded(sessionId: string, reviewId: string): WakeLine | null;
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function workKey(review: unknown, item: unknown, rev: unknown): string {
  return JSON.stringify([WAKE.KIND.WORK, review, item, rev]);
}

function endedKey(review: unknown): string {
  return JSON.stringify([WAKE.KIND.ENDED, review]);
}

function keyOf(line: JsonObject): string | null {
  if (line["kind"] === WAKE.KIND.WORK) return workKey(line["review"], line["item"], line["rev"]);
  return line["kind"] === WAKE.KIND.ENDED ? endedKey(line["review"]) : null;
}

function parsedLine(text: string): JsonObject | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function createWakeFeed(options: { readonly dir: string }): WakeFeed {
  const { dir } = options;
  const stateFlag = flagFor(dir);
  const written = new Map<string, Set<string>>();

  function ensure(sessionId: string): string {
    ensureAgentSessionDir(dir, sessionId);
    const file = wakeLogPath(dir, sessionId);
    try {
      fs.closeSync(fs.openSync(file, "wx", FILE_MODE));
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
    }
    return file;
  }

  function read(sessionId: string): JsonObject[] {
    let text: string;
    try {
      text = fs.readFileSync(wakeLogPath(dir, sessionId), "utf8");
    } catch (error) {
      if (hasCode(error, "ENOENT")) return [];
      throw error;
    }
    return text
      .split("\n")
      .map(parsedLine)
      .filter((line) => line !== null);
  }

  function writtenFor(sessionId: string): Set<string> {
    const known = written.get(sessionId);
    if (known !== undefined) return known;
    const keys = new Set(read(sessionId).flatMap((line) => keyOf(line) ?? []));
    written.set(sessionId, keys);
    return keys;
  }

  function write(sessionId: string, line: WakeLine): WakeLine {
    const file = ensure(sessionId);
    finishLastLine(file);
    appendLine(file, JSON.stringify(line) + "\n");
    return line;
  }

  function writeOnce(sessionId: string, key: string, line: () => WakeLine): WakeLine | null {
    const keys = writtenFor(sessionId);
    if (keys.has(key)) return null;
    const appended = write(sessionId, line());
    keys.add(key);
    return appended;
  }

  function stamp(): string {
    return new Date().toISOString();
  }

  return {
    ensure,
    read,
    appendWork(work) {
      const { session, review, item } = work;
      if (!session || !review || !item) {
        throw new Error("wake_feed.appendWork: session, review and item are all required");
      }
      const rev = typeof work.rev === "number" ? work.rev : null;
      return writeOnce(session, workKey(review, item, rev), () => ({
        at: stamp(),
        kind: WAKE.KIND.WORK,
        review,
        item,
        rev,
        drain: drainCommand(session, stateFlag)
      }));
    },
    appendSessionEvent: (sessionId, kind) =>
      write(sessionId, { at: stamp(), kind, drain: drainCommand(sessionId, stateFlag) }),
    appendReviewEnded(sessionId, reviewId) {
      if (!sessionId || !reviewId) {
        throw new Error("wake_feed.appendReviewEnded: session and review are both required");
      }
      return writeOnce(sessionId, endedKey(reviewId), () => ({
        at: stamp(),
        kind: WAKE.KIND.ENDED,
        review: reviewId,
        drain: drainCommand(sessionId, stateFlag)
      }));
    }
  };
}
