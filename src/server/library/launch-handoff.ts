/*
 * read-when: Changing the folder a launched agent starts in, or the hand-off message it gets as its first prompt.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { shellWord, stateDirFlag } from "../../contract/agent-commands.ts";
import { handoffMessage } from "../../contract/agent-liveness.ts";
import type { ReviewKind } from "../../contract/library-list.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { LEGACY_ID } from "../sessions/agent-sessions.ts";
import { flagFor } from "../store/state-dir.ts";

const CONTROL = /[\u0000-\u001f\u007f]/;

export interface LaunchSite {
  readonly root?: string | null | undefined;
  readonly mode?: string | null | undefined;
  readonly worktree?: unknown;
}

export interface LaunchedReview {
  readonly kind: ReviewKind;
  readonly site?: LaunchSite | null | undefined;
  readonly candidate?: string | null | undefined;
  readonly verified_path?: string | null | undefined;
}

export interface HandedOver {
  readonly id: string;
  readonly session: string;
}

function siteFolder(site: LaunchSite | null | undefined): string | null {
  const root = site?.root;
  if (site === null || site === undefined || site.worktree || typeof root !== "string" || root === "") return null;
  return site.mode === "page-only" ? path.dirname(root) : root;
}

export function launchRoot(review: LaunchedReview | null): string | null {
  if (review === null) return null;
  switch (review.kind) {
    case "static":
      return siteFolder(review.site);
    case "worktree":
      return review.candidate || null;
    case "legacy":
      return review.verified_path || null;
    case "dev-server":
      return null;
  }
}

function homeFolders(): readonly string[] {
  const home = os.homedir();
  if (!home) return [];
  const named = path.resolve(home);
  try {
    return [named, fs.realpathSync(home)];
  } catch {
    return [named];
  }
}

function nearestExisting(from: string): string | null {
  let current = from;
  while (!fs.existsSync(current)) {
    const up = path.dirname(current);
    if (up === current) return null;
    current = up;
  }
  return current;
}

function folderOf(existing: string): string | null {
  try {
    return fs.statSync(existing).isDirectory() ? existing : path.dirname(existing);
  } catch {
    return null;
  }
}

function repositoryOf(folder: string): string {
  const homes = homeFolders();
  let current = folder;
  while (!homes.includes(current)) {
    if (fs.existsSync(path.join(current, ".git"))) return current;
    const up = path.dirname(current);
    if (up === current) break;
    current = up;
  }
  return folder;
}

export function projectFolder(root: string | null): string | null {
  if (!root) return null;
  const existing = nearestExisting(root);
  const folder = existing === null ? null : folderOf(existing);
  if (folder === null) return null;
  const found = repositoryOf(folder);
  return CONTROL.test(found) ? null : found;
}

export function handoffFor(
  dir: string,
  review: LaunchedReview | null,
  request: HandedOver,
  sessionName: string | null
): string | null {
  if (review === null || review.kind === "legacy") return null;
  const copy = review.kind === "worktree" ? review.candidate || null : null;
  if (review.kind === "worktree" && copy === null) return null;
  const sessionId = request.session;
  if (!isSafeId(sessionId) || sessionId === LEGACY_ID) return null;
  const flag = flagFor(dir);
  const message = handoffMessage({ from: "library", sessionId, name: sessionName || null, stateDir: flag, request: request.id });
  if (copy === null) return message;
  return (
    message +
    "\n\nThe worktree this document was reviewed in is gone. After the takeover, serve the main repository's copy so I can keep reading it:\n\n    lahe review " +
    shellWord(copy) +
    " --session " +
    sessionId +
    stateDirFlag(flag) +
    "\n"
  );
}
