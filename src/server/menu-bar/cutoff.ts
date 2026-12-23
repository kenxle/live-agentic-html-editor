/*
 * read-when: Changing the time before which no reply counts for the menu bar, or when its count dropped to nothing.
 */

import fs from "node:fs";
import path from "node:path";
import { SUMMARY_VERSION } from "../../contract/protocol.ts";
import { findJson, whyOf } from "../store/found-file.ts";
import type { ReadText } from "../store/found-file.ts";
import { writeAtomic } from "../store/state-dir.ts";

export const SUMMARY_FILE = "summary.json";

export interface Cutoff {
  held(): number | null;
  at(nowMs: number): number;
}

type Seed =
  | { readonly state: "read"; readonly ms: number }
  | { readonly state: "write" }
  | { readonly state: "unreadable"; readonly why: string };

function isFolderError(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EISDIR";
}

export function createCutoff(options: {
  readonly dir: string;
  readonly log: (line: string) => void;
  readonly readFile?: ReadText | undefined;
}): Cutoff {
  const file = path.join(options.dir, SUMMARY_FILE);
  const readFile: ReadText = options.readFile ?? ((name, encoding) => fs.readFileSync(name, encoding));
  let ms: number | null = null;
  let owed = false;
  let saidUnreadable = false;

  function find(): Seed {
    const found = findJson(file, readFile);
    if (found.state === "unreadable") return found;
    const value = found.state === "read" ? found.value : null;
    const at = value?.["version"] === SUMMARY_VERSION && typeof value["seeded_at"] === "string" ? Date.parse(value["seeded_at"]) : NaN;
    return Number.isNaN(at) ? { state: "write" } : { state: "read", ms: at };
  }

  function write(at: number): void {
    const text = JSON.stringify({ version: SUMMARY_VERSION, seeded_at: new Date(at).toISOString() }, null, 2) + "\n";
    try {
      writeAtomic(file, text);
      owed = false;
    } catch (error) {
      if (isFolderError(error)) throw error;
      if (!owed) options.log("summary: could not write summary.json, and will try again: " + whyOf(error));
      owed = true;
    }
  }

  return {
    held() {
      const seed = find();
      if (seed.state !== "read") return null;
      ms = seed.ms;
      return ms;
    },
    at(nowMs) {
      const seed = find();
      if (seed.state === "unreadable") {
        if (ms === null) throw new Error("summary.json could not be read: " + seed.why);
        if (!saidUnreadable) {
          options.log("summary: summary.json could not be read just now (" + seed.why + "). The time it had still counts");
        }
        saidUnreadable = true;
        return ms;
      }
      saidUnreadable = false;
      if (seed.state === "read") {
        owed = false;
        ms = seed.ms;
        return ms;
      }
      const at = owed && ms !== null ? ms : nowMs;
      ms = at;
      write(at);
      return at;
    }
  };
}
