/*
 * read-when: Changing when a handled answer is held because the page does not show the change, or which items are checked.
 */

import { FIELD, KIND, isRevert, isRunRecord } from "../../contract/record.ts";
import type { Item } from "../../contract/record.ts";
import { toolRoundOf } from "../../domain/tool-round.ts";
import { blocksOf, comparable } from "./page-reading.ts";
import type { PageReading } from "./page-reading.ts";
import { anchorToCheck, formatVerdict, isRunTakeBack, runIsOnAPage, takeBackVerdict } from "./run-verdict.ts";

interface Found {
  readonly page: number;
  readonly start: number;
}

export function checkable(item: Item | null | undefined): item is Item {
  if (!item) return false;
  if (item.kind !== KIND.EDIT && item.kind !== KIND.FORMAT_ONLY) return false;
  if (isRunTakeBack(item)) return true;
  if (isRevert(item) || toolRoundOf(item) !== null) return false;
  const after: unknown = item[FIELD.AFTER];
  return typeof after === "string" && after.trim().length > 0;
}

function refOf(item: { readonly region?: Item["region"] | null }): Item["region"]["ref"] {
  return item.region?.ref ?? null;
}

function passageOf(item: Item): readonly string[] | null {
  const before: unknown = item[FIELD.BEFORE];
  if (typeof before !== "string" || !before.trim()) return null;
  const ref = refOf(item);
  if (ref && "text_unique" in ref && ref.text_unique === false) return null;
  const was = comparable(before);
  const is = comparable(String(item[FIELD.AFTER]));
  if (!was || !is || is.includes(was)) return null;
  const blocks = blocksOf(before);
  return blocks && blocks.length > 0 ? blocks : null;
}

function passageStarts(blocks: readonly string[], passage: readonly string[]): number[] {
  const starts: number[] = [];
  for (let start = 0; start + passage.length <= blocks.length; start += 1) {
    if (passage.every((block, offset) => blocks[start + offset] === block)) starts.push(start);
  }
  return starts;
}

function splitStarts(blocks: readonly string[], parts: readonly string[]): number[] {
  const starts: number[] = [];
  const last = parts.length - 1;
  const head = parts[0] ?? "";
  const tail = parts[last] ?? "";
  for (let start = 0; start + last < blocks.length; start += 1) {
    if (!blocks[start]?.endsWith(head) || !blocks[start + last]?.startsWith(tail)) continue;
    if (parts.every((part, at) => at === 0 || at === last || blocks[start + at] === part)) starts.push(start);
  }
  return starts;
}

function editVerdict(pages: readonly PageReading[], item: Item, nothingWritten: boolean): boolean | null {
  const needle = comparable(String(item[FIELD.AFTER]));
  if (!needle) return null;
  const passage = passageOf(item);
  const read: (readonly string[])[] = [];
  const found: Found[] = [];
  for (const page of pages) {
    const blocks = page.blocks();
    if (blocks === null) continue;
    read.push(blocks);
    if (passage === null) continue;
    for (const start of passageStarts(blocks, passage)) found.push({ page: read.length - 1, start });
  }
  if (read.length === 0) return null;
  const untouched = found.length === 1 ? (found[0] ?? null) : null;
  if (untouched === null && !nothingWritten) return null;
  const size = passage?.length ?? 0;

  const wanted = blocksOf(String(item[FIELD.AFTER]));
  if (wanted && wanted.length > 1) {
    return read.some((blocks, page) =>
      splitStarts(blocks, wanted).some(
        (start) =>
          untouched?.page !== page || start < untouched.start || start + wanted.length - 1 > untouched.start + size - 1
      )
    );
  }

  return read.some((blocks, page) => {
    const hay = blocks.join(" ");
    let from = -1;
    let to = -1;
    if (passage !== null && untouched?.page === page) {
      from = blocks.slice(0, untouched.start).join(" ").length + (untouched.start > 0 ? 1 : 0);
      to = from + passage.join(" ").length;
    }
    for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + 1)) {
      if (!(at >= from && at + needle.length <= to)) return true;
    }
    return false;
  });
}

function runVerdict(pages: readonly PageReading[], item: Item, nothingWritten: boolean): boolean | null {
  const placed = runIsOnAPage(pages, item);
  if (placed !== true) return placed;
  const anchor = anchorToCheck(item);
  return anchor === null || verdictFor(pages, anchor, nothingWritten) !== false;
}

export function verdictFor(pages: readonly PageReading[], item: Item, nothingWritten: boolean): boolean | null {
  if (isRunTakeBack(item)) return takeBackVerdict(pages, item);
  if (isRunRecord(item)) return runVerdict(pages, item, nothingWritten);
  if (item.kind === KIND.FORMAT_ONLY) return nothingWritten ? formatVerdict(pages, item) : null;
  return editVerdict(pages, item, nothingWritten);
}
