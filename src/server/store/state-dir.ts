/*
 * read-when: Changing where the server keeps its files, the path-safety rules on that folder, or how it writes into it.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MONITOR } from "../../contract/agent-liveness.ts";
import { WAKE } from "../../contract/agent-commands.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { agentFromFilename } from "../../contract/replies.ts";
import { isSafeId, SAFE_ID } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";

export const DIR_MODE = 0o700;
export const FILE_MODE = 0o600;

const NEWLINE = 0x0a;

export const FILES = {
  ready: "service.json",
  serverLog: "helper.log",
  events: "events.jsonl",
  compactedIds: "events.jsonl.compacted-ids",
  review: "review.json",
  meta: "meta.json",
  windows: "windows.json",
  catalogRequests: "catalog-requests.jsonl",
  catalogAttach: "catalog-attach.json",
  catalogDelivered: "catalog-delivered.log",
  stopWhenQuiet: "stop-when-quiet.json",
  stateId: "state-id"
} as const;

export const STATIC_SERVERS_DIR = "static-servers";

const REVIEWS_DIR = "reviews";
const AGENT_SESSIONS_DIR = "agent-sessions";
const REVIEW_ARTIFACTS_DIR = "review-artifacts";
const STYLES_DIR = "styles";

export interface StateDirOptions {
  readonly dir?: string;
  readonly allowInsideCheckout?: boolean;
}

function checkoutAbove(dir: string): string | null {
  let current = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(current, ".git"))) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

function resolveStateDir(asked: string | undefined): string {
  if (asked !== undefined && asked !== "") return path.resolve(asked);
  const configured = process.env["LAHE_STATE_DIR"];
  if (configured !== undefined && configured !== "") return path.resolve(configured);
  const xdg = process.env["XDG_STATE_HOME"];
  if (xdg !== undefined && xdg !== "") return path.join(path.resolve(xdg), "lahe");
  return path.join(os.homedir(), ".local", "state", "lahe");
}

export function stateDir(options: StateDirOptions = {}): string {
  const dir = resolveStateDir(options.dir);
  if (options.allowInsideCheckout === true) return dir;
  const checkout = checkoutAbove(dir);
  if (checkout !== null) {
    throw new Error(
      "the helper's state directory must sit outside any checkout, and " +
        dir +
        " is inside the one at " +
        checkout +
        ". A review history committed by an ordinary `git add -A` is a real " +
        "loss with no attacker involved. Point LAHE_STATE_DIR somewhere else."
    );
  }
  return dir;
}

export function flagFor(dir: unknown): string | null {
  if (typeof dir !== "string" || dir === "") return null;
  const resolved = path.resolve(dir);
  return resolved === stateDir({ allowInsideCheckout: true }) ? null : resolved;
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  fs.chmodSync(dir, DIR_MODE);
  return dir;
}

export function assertNotSymlink(target: string): string {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(target);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return target;
    throw error;
  }
  if (stat.isSymbolicLink()) {
    throw new Error("refusing to follow a symlink inside the helper's data directory: " + target);
  }
  return target;
}

function checkedSegment(segment: unknown): string {
  if (typeof segment !== "string" || segment === "") {
    throw new Error("resolveWithin: every path segment must be a non-empty string");
  }
  if (segment.includes("/") || segment.includes("\\") || segment.includes("\0")) {
    throw new Error("resolveWithin: a path segment may not contain a separator: " + JSON.stringify(segment));
  }
  return segment;
}

export function resolveWithin(base: string, segments: string | readonly string[]): string {
  const root = path.resolve(base);
  const parts = (typeof segments === "string" ? [segments] : segments).map(checkedSegment);
  const resolved = path.resolve(root, ...parts);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error("refusing a write outside the helper's data directory: " + resolved);
  }
  let walked = root;
  for (const part of parts) {
    walked = path.join(walked, part);
    assertNotSymlink(walked);
  }
  return resolved;
}

export function assertSafeReviewId(id: unknown): SafeId {
  if (!isSafeId(id)) {
    throw new Error(
      "review ids are path components, so they are limited to " + String(SAFE_ID) + ". Got: " + JSON.stringify(id)
    );
  }
  return id;
}

export function readyPath(dir: string): string {
  return path.join(dir, FILES.ready);
}

export function stateIdPath(dir: string): string {
  return path.join(dir, FILES.stateId);
}

export function stopWhenQuietPath(dir: string): string {
  return path.join(dir, FILES.stopWhenQuiet);
}

export function serverLogPath(dir: string): string {
  return path.join(dir, FILES.serverLog);
}

export function windowsPath(dir: string): string {
  return path.join(dir, FILES.windows);
}

export function reviewsRoot(dir: string): string {
  return path.join(dir, REVIEWS_DIR);
}

export function agentSessionsRoot(dir: string): string {
  return path.join(dir, AGENT_SESSIONS_DIR);
}

function inReview(dir: string, reviewId: string, ...rest: readonly string[]): string {
  return resolveWithin(dir, [REVIEWS_DIR, assertSafeReviewId(reviewId), ...rest]);
}

export function reviewDir(dir: string, reviewId: string): string {
  return inReview(dir, reviewId);
}

export function eventsPath(dir: string, reviewId: string): string {
  return inReview(dir, reviewId, FILES.events);
}

export function compactedIdsPath(dir: string, reviewId: string): string {
  return inReview(dir, reviewId, FILES.compactedIds);
}

export function reviewJsonPath(dir: string, reviewId: string): string {
  return inReview(dir, reviewId, FILES.review);
}

export function metaPath(dir: string, reviewId: string): string {
  return inReview(dir, reviewId, FILES.meta);
}

function inSession(dir: string, sessionId: string, ...rest: readonly string[]): string {
  return resolveWithin(dir, [AGENT_SESSIONS_DIR, assertSafeReviewId(sessionId), ...rest]);
}

export function agentSessionDir(dir: string, sessionId: string): string {
  return inSession(dir, sessionId);
}

export function agentSessionPath(dir: string, sessionId: string): string {
  return inSession(dir, sessionId, "session.json");
}

export function endedDeliveredPath(dir: string, sessionId: string): string {
  return inSession(dir, sessionId, "ended-delivered.log");
}

export function catalogDeliveredPath(dir: string, sessionId: string): string {
  return inSession(dir, sessionId, FILES.catalogDelivered);
}

export function wakeLogPath(dir: string, sessionId: string): string {
  return inSession(dir, sessionId, WAKE.FILE);
}

export function monitorPath(dir: string, sessionId: string): string {
  return inSession(dir, sessionId, MONITOR.HEARTBEAT_FILE);
}

export function activityPath(dir: string, sessionId: string): string {
  return inSession(dir, sessionId, MONITOR.ACTIVITY_FILE);
}

export function deliveredPath(dir: string, sessionId: string): string {
  return inSession(dir, sessionId, MONITOR.DELIVERED_FILE);
}

export function staticServersRoot(dir: string, sessionId: string): string {
  return inSession(dir, sessionId, STATIC_SERVERS_DIR);
}

export function staticServerPath(dir: string, sessionId: string, serverId: string): string {
  return inSession(dir, sessionId, STATIC_SERVERS_DIR, assertSafeReviewId(serverId) + ".json");
}

export function reviewArtifactsRoot(dir: string, sessionId: string): string {
  return inSession(dir, sessionId, REVIEW_ARTIFACTS_DIR);
}

export function catalogRequestsPath(dir: string): string {
  return resolveWithin(dir, [FILES.catalogRequests]);
}

export function catalogAttachPath(dir: string): string {
  return resolveWithin(dir, [FILES.catalogAttach]);
}

export function stylesRoot(dir: string): string {
  return resolveWithin(dir, [STYLES_DIR]);
}

export function ensureReviewDir(dir: string, reviewId: string): string {
  ensureDir(dir);
  ensureDir(reviewsRoot(dir));
  return ensureDir(reviewDir(dir, reviewId));
}

export function ensureAgentSessionDir(dir: string, sessionId: string): string {
  ensureDir(dir);
  ensureDir(agentSessionsRoot(dir));
  return ensureDir(agentSessionDir(dir, sessionId));
}

export function ensureStaticServersRoot(dir: string, sessionId: string): string {
  ensureAgentSessionDir(dir, sessionId);
  return ensureDir(staticServersRoot(dir, sessionId));
}

export function ensureReviewArtifactsRoot(dir: string, sessionId: string): string {
  ensureAgentSessionDir(dir, sessionId);
  return ensureDir(reviewArtifactsRoot(dir, sessionId));
}

export function ensureStylesRoot(dir: string): string {
  ensureDir(path.resolve(dir));
  return ensureDir(stylesRoot(dir));
}

export function isNotesReview(dir: string, reviewId: string): boolean {
  try {
    const meta: unknown = JSON.parse(fs.readFileSync(metaPath(dir, reviewId), "utf8"));
    return isJsonObject(meta) && meta["notes"] === true;
  } catch {
    return false;
  }
}

export function replyFilePath(dir: string, reviewId: string, filename: string): string {
  if (!agentFromFilename(filename).ok) {
    throw new Error(
      "refusing a reply file name that is not replies.jsonl or replies-<agent>.jsonl: " + JSON.stringify(filename)
    );
  }
  return inReview(dir, reviewId, filename);
}

export function writeAtomic(
  target: string,
  contents: string | Uint8Array,
  latest?: () => string
): string {
  assertNotSymlink(target);
  const temp = target + "." + String(process.pid) + "." + String(Date.now()) + ".tmp";
  fs.writeFileSync(temp, contents, { mode: FILE_MODE });
  try {
    const now = latest?.();
    if (now !== undefined && now !== contents) fs.writeFileSync(temp, now, { mode: FILE_MODE });
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
  fs.renameSync(temp, target);
  return target;
}

export function appendLine(target: string, line: string): string {
  assertNotSymlink(target);
  fs.appendFileSync(target, line, { mode: FILE_MODE });
  return target;
}

export function finishLastLine(file: string): boolean {
  assertNotSymlink(file);
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
  const last = Buffer.alloc(1);
  let unfinished = false;
  try {
    const size = fs.fstatSync(fd).size;
    unfinished = size > 0 && fs.readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== NEWLINE;
  } finally {
    fs.closeSync(fd);
  }
  if (unfinished) appendLine(file, "\n");
  return unfinished;
}
