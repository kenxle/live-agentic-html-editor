/*
 * read-when: Changing how events are stored in events.jsonl, how a reader keeps its place in it, or when a comment is missing or stored twice.
 */

import fs from "node:fs";
import { validateChoice } from "../../contract/choice.ts";
import { EVENT, EVENT_TYPES, encodeEventLine, parseEventLine } from "../../contract/events.ts";
import type { EventType, LoggedEvent } from "../../contract/events.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { REPLY_STAMP_MAX } from "../../contract/record.ts";
import { validateRun } from "../../domain/run-check.ts";
import { createServerLog } from "./server-log.ts";
import type { WriteServerLine } from "./server-log.ts";
import { appendLine, compactedIdsPath, ensureReviewDir, eventsPath, finishLastLine } from "./state-dir.ts";

const NEWLINE = 0x0a;
const READ_BYTES = 64 * 1024;
const WINDOW_BYTES = 256;
const TAIL_EVENTS = 256;
const TAIL_BYTES = 1024 * 1024;
const REPLY_SEEN_KEYS: readonly string[] = ["event", "event_id", "ts", "seq", "review", "item", "stamp"];

export interface Rejection {
  readonly event_id?: string;
  readonly code?: string;
  readonly reason: string;
}

export interface AppendResult {
  readonly accepted: readonly string[];
  readonly duplicates: readonly string[];
  readonly rejected: readonly Rejection[];
  readonly seq: number;
}

export interface EventLogOptions {
  readonly dir: string;
  readonly now?: (() => number) | undefined;
  readonly onAppend?: ((reviewId: string) => void) | undefined;
  readonly onServerLog?: ((line: string) => void) | undefined;
}

export interface EventLog {
  readonly dir: string;
  readonly append: (reviewId: string, events: unknown, allowed?: readonly EventType[]) => AppendResult;
  readonly has: (reviewId: string, eventId: string) => boolean;
  readonly read: (reviewId: string) => LoggedEvent[];
  readonly since: (reviewId: string, cursor?: number | null) => LoggedEvent[];
  readonly epoch: (reviewId: string) => number;
  readonly currentSeq: (reviewId: string) => number;
  readonly serverLog: WriteServerLine;
}

interface ReadingPoint {
  readonly bytes: number;
  readonly ino: number;
  readonly mtimeMs: number;
  readonly head: Buffer;
  readonly brink: Buffer;
}

interface Kept {
  readonly seq: number;
  readonly event: LoggedEvent;
  readonly bytes: number;
}

interface ReviewState {
  readonly id: string;
  readonly path: string;
  readonly ids: Set<string>;
  seq: number;
  readSeq: number;
  point: ReadingPoint | null;
  tail: Kept[];
  tailBytes: number;
  epoch: number;
  unreadable: number;
  firstUnreadable: string;
  reportedUnreadable: boolean;
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function statOrNull(file: string): fs.Stats | null {
  try {
    return fs.statSync(file);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

function readAt(fd: number, from: number, length: number): Buffer {
  const bytes = Buffer.alloc(length);
  return bytes.subarray(0, fs.readSync(fd, bytes, 0, length, from));
}

function pointAt(fd: number, bytes: number, stat: fs.Stats): ReadingPoint {
  const length = Math.min(WINDOW_BYTES, bytes);
  return {
    bytes,
    ino: stat.ino,
    mtimeMs: stat.mtimeMs,
    head: readAt(fd, 0, length),
    brink: readAt(fd, bytes - length, length)
  };
}

function shapeChanged(point: ReadingPoint, stat: fs.Stats): boolean {
  if (stat.size < point.bytes || stat.ino !== point.ino) return true;
  return stat.size === point.bytes && stat.mtimeMs !== point.mtimeMs;
}

function windowsChanged(fd: number, point: ReadingPoint): boolean {
  if (!readAt(fd, 0, point.head.length).equals(point.head)) return true;
  return !readAt(fd, point.bytes - point.brink.length, point.brink.length).equals(point.brink);
}

function keep(state: ReviewState, kept: Kept): void {
  state.tail.push(kept);
  state.tailBytes += kept.bytes;
  while (state.tail.length > TAIL_EVENTS || (state.tail.length > 1 && state.tailBytes > TAIL_BYTES)) {
    state.tailBytes -= state.tail.shift()?.bytes ?? 0;
  }
}

function takeLine(state: ReviewState, line: Buffer, mustRise: boolean): boolean {
  if (line.length === 0) return true;
  const parsed = parseEventLine(line.toString("utf8"));
  if (!parsed.ok) {
    if (state.unreadable === 0) state.firstUnreadable = parsed.reason;
    state.unreadable += 1;
    return true;
  }
  const seq = parsed.event["seq"];
  if (mustRise && !(typeof seq === "number" && seq > state.readSeq)) return false;
  state.ids.add(parsed.event.event_id);
  if (typeof seq !== "number") return true;
  state.readSeq = Math.max(state.readSeq, seq);
  state.seq = Math.max(state.seq, seq);
  keep(state, { seq, event: parsed.event, bytes: line.length + 1 });
  return true;
}

function readNewLines(state: ReviewState, fd: number, stat: fs.Stats): boolean {
  const start = state.point?.bytes ?? 0;
  const mustRise = state.point !== null;
  let at = start;
  let whole = start;
  let pieces: Buffer[] = [];
  while (at < stat.size) {
    const chunk = readAt(fd, at, Math.min(READ_BYTES, stat.size - at));
    if (chunk.length === 0) break;
    at += chunk.length;
    let from = 0;
    for (let end = chunk.indexOf(NEWLINE); end !== -1; end = chunk.indexOf(NEWLINE, from)) {
      const rest = chunk.subarray(from, end);
      const line = pieces.length === 0 ? rest : Buffer.concat([...pieces, rest]);
      pieces = [];
      from = end + 1;
      if (!takeLine(state, line, mustRise)) return false;
      whole += line.length + 1;
    }
    if (from < chunk.length) pieces.push(chunk.subarray(from));
  }
  if (whole > start) state.point = pointAt(fd, whole, stat);
  return true;
}

function replySeenProblem(event: JsonObject): string | null {
  const item = event["item"];
  if (typeof item !== "string" || item === "") return "reply.seen needs an item id";
  const stamp = event["stamp"];
  if (typeof stamp !== "string" || stamp === "" || stamp.length > REPLY_STAMP_MAX) {
    return "reply.seen needs a stamp of 1 to " + String(REPLY_STAMP_MAX) + " characters";
  }
  const extra = Object.keys(event).filter((key) => !REPLY_SEEN_KEYS.includes(key) && event[key] !== null);
  return extra.length > 0 ? "reply.seen carries only item and stamp, not " + extra.slice(0, 3).join(", ") : null;
}

function refusalOf(eventId: string, event: JsonObject): Rejection | null {
  if (event["event"] === EVENT.REPLY_SEEN) {
    const problem = replySeenProblem(event);
    if (problem !== null) return { event_id: eventId, code: "READ_MARK_REFUSED", reason: problem };
  }
  const record = event["record"];
  if (typeof record !== "object" || record === null) return null;
  const refusal = validateChoice(record) ?? validateRun(record);
  if (refusal === null) return null;
  return { event_id: eventId, code: refusal.code, reason: refusal.code + ": " + refusal.reason };
}

export function createEventLog(options: EventLogOptions): EventLog {
  const { dir } = options;
  const now = options.now ?? Date.now;
  const writeLine = createServerLog({ dir, onLine: options.onServerLog });
  const reviews = new Map<string, ReviewState>();

  function serverLog(line: unknown, at?: number): string {
    try {
      return writeLine(line, at);
    } catch {
      return "";
    }
  }

  function countCompactedIds(state: ReviewState): void {
    let text: string;
    try {
      text = fs.readFileSync(compactedIdsPath(dir, state.id), "utf8");
    } catch (error) {
      if (!isMissing(error)) serverLog("review " + state.id + ": could not read its compacted-ids file: " + messageOf(error));
      return;
    }
    for (const line of text.split("\n")) {
      if (line === "") continue;
      let id: unknown;
      try {
        id = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof id === "string" && id !== "") state.ids.add(id);
    }
  }

  function startOver(state: ReviewState): void {
    state.epoch += 1;
    state.point = null;
    state.readSeq = 0;
    state.tail = [];
    state.tailBytes = 0;
    state.unreadable = 0;
    countCompactedIds(state);
  }

  function catchUp(state: ReviewState): boolean {
    const stat = statOrNull(state.path);
    if (stat === null) return false;
    if (state.point !== null && shapeChanged(state.point, stat)) startOver(state);
    if (state.point === null && stat.size === 0) return false;
    const fd = fs.openSync(state.path, "r");
    try {
      if (state.point !== null && windowsChanged(fd, state.point)) startOver(state);
      if (!readNewLines(state, fd, stat)) {
        startOver(state);
        readNewLines(state, fd, stat);
      }
    } finally {
      fs.closeSync(fd);
    }
    return stat.size > (state.point?.bytes ?? 0);
  }

  function open(reviewId: string): ReviewState {
    const known = reviews.get(reviewId);
    if (known !== undefined) return known;
    ensureReviewDir(dir, reviewId);
    const state: ReviewState = {
      id: reviewId,
      path: eventsPath(dir, reviewId),
      ids: new Set(),
      seq: 0,
      readSeq: 0,
      point: null,
      tail: [],
      tailBytes: 0,
      epoch: 0,
      unreadable: 0,
      firstUnreadable: "",
      reportedUnreadable: false
    };
    countCompactedIds(state);
    catchUp(state);
    reviews.set(reviewId, state);
    return state;
  }

  function reportUnreadable(state: ReviewState): void {
    if (state.reportedUnreadable) return;
    state.reportedUnreadable = true;
    if (state.unreadable === 0) return;
    const more = state.unreadable > 1 ? " (and " + String(state.unreadable - 1) + " more)" : "";
    serverLog("review " + state.id + " has an unreadable log line: " + state.firstUnreadable + more);
  }

  function wholeFile(file: string): LoggedEvent[] {
    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(file);
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
    const events: LoggedEvent[] = [];
    let from = 0;
    for (let end = bytes.indexOf(NEWLINE); end !== -1; end = bytes.indexOf(NEWLINE, from)) {
      if (end > from) {
        const parsed = parseEventLine(bytes.toString("utf8", from, end));
        if (parsed.ok) events.push(parsed.event);
      }
      from = end + 1;
    }
    return events;
  }

  function append(reviewId: string, events: unknown, allowed?: readonly EventType[]): AppendResult {
    const state = open(reviewId);
    const unfinished = catchUp(state);
    reportUnreadable(state);
    if (unfinished && finishLastLine(state.path)) {
      serverLog("review " + reviewId + ": the last line of its log had no newline; ended it there and kept its bytes");
      catchUp(state);
    }

    const list: readonly unknown[] = Array.isArray(events) ? events : [events];
    const accepted: string[] = [];
    const duplicates: string[] = [];
    const rejected: Rejection[] = [];
    const lines: string[] = [];
    const batch = new Set<string>();
    let seq = state.seq;
    for (const event of list) {
      if (!isJsonObject(event)) {
        rejected.push({ code: "EVENT_NOT_AN_OBJECT", reason: "an event must be a JSON object" });
        continue;
      }
      const eventId = event["event_id"];
      if (typeof eventId !== "string" || eventId === "") {
        rejected.push({ code: "EVENT_ID_MISSING", reason: "missing event_id, which is the idempotence key" });
        continue;
      }
      if (!EVENT_TYPES.some((type) => type === event["event"])) {
        rejected.push({ event_id: eventId, code: "EVENT_TYPE_UNKNOWN", reason: "unknown event type " + JSON.stringify(event["event"]) });
        continue;
      }
      if (state.ids.has(eventId) || batch.has(eventId)) {
        duplicates.push(eventId);
        continue;
      }
      if (allowed !== undefined && !allowed.some((type) => type === event["event"])) {
        rejected.push({ event_id: eventId, code: "EVENT_TYPE_UNKNOWN", reason: "a page may not post " + String(event["event"]) });
        continue;
      }
      const refusal = refusalOf(eventId, event);
      if (refusal !== null) {
        rejected.push(refusal);
        continue;
      }
      seq += 1;
      lines.push(encodeEventLine({ ...event, review: reviewId, seq, received_at: new Date(now()).toISOString() }));
      batch.add(eventId);
      accepted.push(eventId);
    }

    if (lines.length > 0) {
      try {
        appendLine(state.path, lines.join(""));
        state.seq = seq;
        for (const id of batch) state.ids.add(id);
      } finally {
        options.onAppend?.(reviewId);
      }
    }
    return { accepted, duplicates, rejected, seq: state.seq };
  }

  function read(reviewId: string): LoggedEvent[] {
    const state = open(reviewId);
    catchUp(state);
    return wholeFile(state.path);
  }

  function since(reviewId: string, cursor?: number | null): LoggedEvent[] {
    const from = typeof cursor === "number" && !Number.isNaN(cursor) ? cursor : 0;
    const state = open(reviewId);
    catchUp(state);
    const oldest = state.tail[0];
    if (oldest !== undefined && oldest.seq <= from + 1) {
      return state.tail.filter((kept) => kept.seq > from).map((kept) => kept.event);
    }
    if (from >= state.readSeq) return [];
    return wholeFile(state.path).filter((event) => {
      const seq = event["seq"];
      return typeof seq === "number" && seq > from;
    });
  }

  return {
    dir,
    append,
    has: (reviewId, eventId) => open(reviewId).ids.has(eventId),
    read,
    since,
    epoch: (reviewId) => open(reviewId).epoch,
    currentSeq: (reviewId) => open(reviewId).seq,
    serverLog
  };
}
