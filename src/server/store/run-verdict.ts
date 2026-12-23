/*
 * read-when: Changing how the handled check judges new blocks, a take-back of them, or bold and italic.
 */

import { FIELD, PLACEMENT, isRevert } from "../../contract/record.ts";
import type { Item } from "../../contract/record.ts";
import { emphasisRuns } from "../../domain/comparison.ts";
import type { EmphasisRun } from "../../domain/comparison.ts";
import { blockWords } from "../../domain/run-blocks.ts";
import { RUN_WALK_SLACK, SHORT_BLOCK_WORDS, matchRun } from "../../domain/run-match.ts";
import type { LeafBlock } from "../../domain/run-match.ts";
import { anchorView } from "../../domain/run-record.ts";
import { foldTypography } from "../../domain/text.ts";
import { decodeEntities } from "../rendering/entities.ts";
import type { PageReading } from "./page-reading.ts";

const EMPHASIS_TAGS: readonly string[] = ["strong", "em"];

function leavesOf(pages: readonly PageReading[]): (readonly LeafBlock[])[] {
  return pages.flatMap((page) => {
    const leaves = page.leaves();
    return leaves === null ? [] : [leaves];
  });
}

function wordCount(text: string | null | undefined): number {
  const words = (text ?? "").trim();
  return words === "" ? 0 : words.split(/\s+/).length;
}

export function isRunTakeBack(item: Item): boolean {
  const remove = item[FIELD.REMOVE_BLOCKS];
  return isRevert(item) && Array.isArray(remove) && remove.length > 0;
}

export function runIsOnAPage(pages: readonly PageReading[], item: Item): boolean | null {
  const read = leavesOf(pages);
  if (read.length === 0) return null;
  const listed: unknown = item[FIELD.NEW_BLOCKS];
  const run = Array.isArray(listed) ? (item[FIELD.NEW_BLOCKS] ?? []) : [];
  const blocks = run.map((block) => ({ words: blockWords(block.html) }));
  const span = blocks.length + RUN_WALK_SLACK;
  return read.some((leaves) =>
    Array.from(leaves.keys()).some((start) => {
      const result = matchRun(blocks, leaves.slice(start, start + span));
      const [first] = result;
      if (first === undefined || first.status === "missing" || first.leaves[0] !== 0) return false;
      return result.every((entry) => entry.status !== "missing");
    })
  );
}

function tagOf(item: { readonly region?: Item["region"] | null }): string | null | undefined {
  return item.region?.ref?.fingerprint?.tag;
}

export function anchorToCheck(item: Item): Item | null {
  if (item[FIELD.PLACEMENT] === PLACEMENT.START_OF_CONTAINER) return null;
  const tag = tagOf(item);
  if (tag === "main" || tag === "body") return null;
  const view = anchorView(item);
  if (wordCount(view.after) < SHORT_BLOCK_WORDS) return null;
  const anchorOnly = { ...view };
  delete anchorOnly.new_blocks;
  return anchorOnly;
}

export function takeBackVerdict(pages: readonly PageReading[], item: Item): boolean | null {
  const read = leavesOf(pages);
  if (read.length === 0) return null;
  const removed = (item[FIELD.REMOVE_BLOCKS] ?? []).map((block) => blockWords(block.html)).filter((words) => words !== "");
  if (removed.length === 0) return null;
  const container = item[FIELD.PLACEMENT] === PLACEMENT.START_OF_CONTAINER;
  const anchor = container ? "" : blockWords(item.after_html || item.after || "");
  const span = removed.length + RUN_WALK_SLACK;
  const stillThere = read.some((leaves) => {
    const words = leaves.map((leaf) => leaf.words);
    const starts = container ? [-1] : words.flatMap((one, at) => (anchor !== "" && one === anchor ? [at] : []));
    if (starts.length === 0) {
      return removed.some((block) => wordCount(block) >= SHORT_BLOCK_WORDS && words.includes(block));
    }
    return starts.some((start) => {
      const after = words.slice(start + 1, start + 1 + span);
      return removed.some((block) => after.includes(block));
    });
  });
  return !stillThere;
}

function folded(run: EmphasisRun): string {
  return foldTypography(decodeEntities(run.text));
}

export function formatVerdict(pages: readonly PageReading[], item: Item): boolean | null {
  const had = new Map<string, number>();
  for (const run of emphasisRuns(item.before_html ?? "")) {
    const key = run.tag + " " + run.text;
    had.set(key, (had.get(key) ?? 0) + 1);
  }
  const added = emphasisRuns(item.after_html ?? "").filter((run) => {
    if (!EMPHASIS_TAGS.includes(run.tag)) return false;
    const key = run.tag + " " + run.text;
    const left = had.get(key) ?? 0;
    if (left === 0) return true;
    had.set(key, left - 1);
    return false;
  });
  if (added.length === 0) return null;
  const read = leavesOf(pages);
  if (read.length === 0) return null;
  const shown = read.flatMap((leaves) =>
    leaves.flatMap((leaf) => emphasisRuns(leaf.html).map((run) => ({ tag: run.tag, text: folded(run) })))
  );
  return added.every((run) => {
    const words = folded(run);
    return shown.some((one) => one.tag === run.tag && one.text.includes(words));
  });
}
