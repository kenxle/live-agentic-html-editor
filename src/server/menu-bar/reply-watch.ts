/*
 * read-when: Changing how an agent's answer on a document nobody has open reaches the menu bar.
 */

import fs from "node:fs";
import path from "node:path";
import { REPLY_FILE } from "../../contract/protocol.ts";
import { isMissing, whyOf } from "../store/found-file.ts";
import { eventsPath, reviewDir } from "../store/state-dir.ts";

export interface ReplyWatch {
  fold(ready: Iterable<string>, due: () => boolean): readonly string[];
  forget(reviewId: string): void;
}

export interface ReplyWatchOptions {
  readonly dir: string;
  readonly foldReplies: (reviewId: string) => unknown;
  readonly log: (line: string) => void;
}

interface Signature {
  readonly folderKey: string | null;
  readonly names: readonly string[];
  readonly key: string;
  readonly newestMs: number;
}

const SETTLE_MS = 2000;
const NOT_A_FOLDER: Signature = { folderKey: null, names: [], key: "", newestMs: 0 };

function keyOfFolder(stat: fs.Stats | undefined): string | null {
  if (!stat?.isDirectory() || Date.now() - stat.mtimeMs <= SETTLE_MS) return null;
  return String(stat.size) + ":" + String(stat.mtimeMs) + ":" + String(stat.ino);
}

function namesIn(folder: string): string[] | null {
  try {
    return fs.readdirSync(folder).filter((name) => REPLY_FILE.PATTERN.test(name));
  } catch (error) {
    return isMissing(error) ? [] : null;
  }
}

function signatureOf(folder: string, held: Signature | undefined): Signature | null {
  const folderStat = fs.lstatSync(folder, { throwIfNoEntry: false });
  if (folderStat !== undefined && !folderStat.isDirectory()) return NOT_A_FOLDER;
  const folderKey = keyOfFolder(folderStat);
  const names = folderKey !== null && held?.folderKey === folderKey ? held.names : namesIn(folder);
  if (names === null) return null;
  const key: string[] = [];
  let newestMs = 0;
  for (const name of names) {
    const stat = fs.lstatSync(path.join(folder, name), { throwIfNoEntry: false });
    if (!stat?.isFile()) continue;
    key.push(name + ":" + String(stat.size) + ":" + String(stat.mtimeMs) + ":" + String(stat.ino));
    if (stat.mtimeMs > newestMs) newestMs = stat.mtimeMs;
  }
  return { folderKey, names, key: key.join("|"), newestMs };
}

export function createReplyWatch(options: ReplyWatchOptions): ReplyWatch {
  const seen = new Map<string, Signature>();
  const folders = new Map<string, string>();

  function folderOf(reviewId: string): string {
    const known = folders.get(reviewId) ?? reviewDir(options.dir, reviewId);
    folders.set(reviewId, known);
    return known;
  }

  function logTime(reviewId: string): number {
    const stat = fs.lstatSync(eventsPath(options.dir, reviewId), { throwIfNoEntry: false });
    return stat?.isFile() === true ? stat.mtimeMs : 0;
  }

  function foldOne(reviewId: string): boolean {
    const held = seen.get(reviewId);
    const signature = signatureOf(folderOf(reviewId), held);
    if (signature === null) return false;
    seen.set(reviewId, signature);
    if (signature.key === "") return false;
    if (held === undefined ? signature.newestMs < logTime(reviewId) : held.key === signature.key) return false;
    options.foldReplies(reviewId);
    return true;
  }

  return {
    fold(ready, due) {
      const folded: string[] = [];
      let tried = false;
      for (const reviewId of ready) {
        if (tried && due()) break;
        try {
          if (!foldOne(reviewId)) continue;
          folded.push(reviewId);
        } catch (error) {
          options.log("summary: could not fold the replies of review " + reviewId + ": " + whyOf(error));
        }
        tried = true;
      }
      return folded;
    },
    forget(reviewId) {
      seen.delete(reviewId);
      folders.delete(reviewId);
    }
  };
}
