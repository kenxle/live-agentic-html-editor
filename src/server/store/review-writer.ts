/*
 * read-when: Changing where and how review.json is written to disk, or its path safety.
 * not-for: What review.json says; see src/domain/review-json.ts.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { failure } from "../../contract/failures.ts";
import { FILE_NAMES, TEMP_SUFFIX, stringifyReview } from "../../domain/review-json.ts";
import type { ReviewJson } from "../../domain/review-shape.ts";
import { FILE_MODE, ensureReviewDir } from "./state-dir.ts";

export interface ReviewPlace {
  readonly dir: string;
  readonly review: string;
}

function pathRefused(message: string): Error {
  return Object.assign(new Error(message), {
    code: "CLI_PATH_REFUSED",
    failure: failure("CLI_PATH_REFUSED", message)
  });
}

function refuseUnlessPlainFile(target: string): void {
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (stat === undefined) return;
  if (stat.isSymbolicLink()) throw pathRefused("the destination exists and is a symlink: " + target);
  if (!stat.isFile()) throw pathRefused("the destination exists and is not a regular file: " + target);
}

function discard(file: string): void {
  try {
    fs.unlinkSync(file);
  } catch {
    return;
  }
}

export function writeReviewJson(review: ReviewJson, place: ReviewPlace): string {
  const folder = fs.realpathSync(ensureReviewDir(place.dir, place.review));
  const target = path.join(folder, FILE_NAMES.json);
  refuseUnlessPlainFile(target);
  const text = stringifyReview(review);
  const temp = path.join(folder, "." + FILE_NAMES.json + "." + crypto.randomBytes(6).toString("hex") + TEMP_SUFFIX);
  const fd = fs.openSync(temp, "wx", FILE_MODE);
  try {
    try {
      fs.fchmodSync(fd, FILE_MODE);
      fs.writeFileSync(fd, text, "utf8");
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, target);
  } catch (error) {
    discard(temp);
    throw error;
  }
  return target;
}
