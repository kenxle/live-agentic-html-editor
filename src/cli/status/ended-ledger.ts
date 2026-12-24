/*
 * read-when: Changing how often an agent is told that a review ended.
 */

import fs from "node:fs";
import { appendLine, endedDeliveredPath, ensureAgentSessionDir } from "../../server/store/state-dir.ts";

const WOKE = "woke";
const DRAINED = "drained";

export type Reader = "monitor" | "drain";
export interface Ended {
  readonly review: string;
  readonly agent_session_id: string;
  readonly ended_at: string;
  readonly unanswered_kept: number;
}
export interface EndedReport {
  readonly tell: readonly Ended[];
  commit(): void;
}

interface Marks {
  readonly woke: ReadonlySet<string>;
  readonly drained: ReadonlySet<string>;
}

function readMarks(file: string, rev: number): Marks {
  const woke = new Set<string>();
  const drained = new Set<string>();
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  for (const line of text.split("\n")) {
    const [review, kind, at] = line.trim().split(/\s+/);
    if (review === undefined || review === "") continue;
    if ((at !== undefined && /^\d+$/.test(at) ? Number(at) : 0) !== rev) continue;
    (kind === DRAINED ? drained : woke).add(review);
  }
  return { woke, drained };
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function endedReport(
  dir: string,
  session: string,
  handoffRev: number,
  ended: readonly Ended[],
  reader: Reader
): EndedReport {
  if (ended.length === 0) return { tell: [], commit: () => undefined };
  const file = endedDeliveredPath(dir, session);
  let marks: Marks;
  try {
    marks = readMarks(file, handoffRev);
  } catch (error) {
    throw new Error("could not read " + file + ": " + reasonOf(error), { cause: error });
  }
  const tell = ended.filter(
    (entry) => !marks.drained.has(entry.review) && (reader === "drain" || !marks.woke.has(entry.review))
  );
  const lines = tell
    .filter((entry) => reader === "monitor" || entry.unanswered_kept === 0)
    .map((entry) => entry.review + " " + (reader === "monitor" ? WOKE : DRAINED) + " " + String(handoffRev));
  return {
    tell,
    commit() {
      if (lines.length === 0) return;
      try {
        ensureAgentSessionDir(dir, session);
        appendLine(file, lines.join("\n") + "\n");
      } catch (error) {
        throw new Error("could not write " + file + ": " + reasonOf(error), { cause: error });
      }
    }
  };
}
