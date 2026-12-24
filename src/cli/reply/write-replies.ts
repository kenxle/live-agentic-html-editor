/*
 * read-when: Changing how reply lines reach a review's reply file.
 */

import fs from "node:fs";
import { REPLY_FILE } from "../../contract/replies.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { assertNotSymlink, FILE_MODE, finishLastLine, replyFilePath, reviewDir } from "../../server/store/state-dir.ts";
import { replyLine, revWarnings } from "./reply-rules.ts";
import type { ReplyDraft, ReplyWhere } from "./reply-args.ts";

export type Missing = { readonly state: "unknown-review" } | { readonly state: "failed"; readonly why: string };
export type Written =
  | { readonly state: "written"; readonly warnings: readonly (string | null)[] }
  | { readonly state: "failed"; readonly why: string };

const NOT_THERE: readonly unknown[] = ["ENOENT", "ENOTDIR"];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function whyNoReview(dir: string, review: SafeId): Missing | null {
  try {
    fs.statSync(reviewDir(dir, review));
    return null;
  } catch (error) {
    const isGone = error instanceof Error && "code" in error && NOT_THERE.includes(error.code);
    return isGone ? { state: "unknown-review" } : { state: "failed", why: messageOf(error) };
  }
}

function takeBack(fd: number, before: number, written: number): boolean {
  try {
    if (written > 0 && fs.fstatSync(fd).size !== before + written) return false;
    if (written > 0) fs.ftruncateSync(fd, before);
    return true;
  } catch {
    return false;
  }
}

function appendWhole(file: string, text: string): string | null {
  assertNotSymlink(file);
  finishLastLine(file);
  const bytes = Buffer.from(text, "utf8");
  const fd = fs.openSync(file, "a", FILE_MODE);
  try {
    const before = fs.fstatSync(fd).size;
    let written = 0;
    try {
      while (written < bytes.length) written += fs.writeSync(fd, bytes, written);
      return null;
    } catch (error) {
      const left = takeBack(fd, before, written) ? "" : ". Part of it is in the file, so look there before you run this again";
      return messageOf(error) + left;
    }
  } finally {
    fs.closeSync(fd);
  }
}

export function writeReplies(dir: string, where: ReplyWhere, drafts: readonly ReplyDraft[]): Written {
  const { review, agent } = where;
  let file: string;
  try {
    file = replyFilePath(dir, review, agent === null ? REPLY_FILE.SINGLE : REPLY_FILE.prefix + agent + REPLY_FILE.suffix);
  } catch (error) {
    return { state: "failed", why: messageOf(error) };
  }
  const lines = drafts.map((draft) => JSON.stringify(replyLine(draft, agent)) + "\n").join("");
  let refused: string | null;
  try {
    refused = appendWhole(file, lines);
  } catch (error) {
    refused = messageOf(error);
  }
  if (refused !== null) return { state: "failed", why: "could not append to " + file + ": " + refused };
  return { state: "written", warnings: revWarnings(dir, review, drafts) };
}
