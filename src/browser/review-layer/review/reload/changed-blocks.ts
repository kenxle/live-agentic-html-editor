/*
 * read-when: The mark on text the agent changed is on the wrong text, or missing.
 */

import { createPathReader, isTooLongToScan } from "./block-scan.ts";
import type { PageBlock, PathElement, ScanDocument, ScanElement } from "./block-scan.ts";
import { createTabMemory } from "./tab-memory.ts";
import type { TabWindow } from "./tab-memory.ts";

export const BLOCK_SNAPSHOT_KEY = "lahe.blocks.v1";
export const SNAPSHOT_MAX_BLOCKS = 4000;
export const SNAPSHOT_MAX_BYTES = 1048576;
export const COUNTER_TEXT_MAX = 12;

const SNAPSHOT_VERSION = 1;
const REBUILT = "target_mtime";

export interface BlockSnapshot {
  readonly texts: readonly string[];
  readonly excludedPaths: ReadonlySet<string>;
  readonly excludedTexts: ReadonlySet<string>;
}

export interface SelfChanging {
  readonly indexes: readonly number[];
  readonly texts: readonly string[];
}

interface Stored {
  readonly reason: string;
  readonly texts: readonly string[];
  readonly excludedPaths: readonly string[];
  readonly excludedTexts: readonly string[];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.map((entry: unknown) => (typeof entry === "string" ? entry : "")) : [];
}

const memory = createTabMemory<Stored>({
  key: BLOCK_SNAPSHOT_KEY,
  version: SNAPSHOT_VERSION,
  maxLength: SNAPSHOT_MAX_BYTES,
  parse: (stored) =>
    stored["reason"] === REBUILT && Array.isArray(stored["texts"])
      ? {
          reason: REBUILT,
          texts: strings(stored["texts"]),
          excludedPaths: strings(stored["excludedPaths"]),
          excludedTexts: strings(stored["excludedTexts"])
        }
      : null
});

let stable: readonly string[] | null = null;

export function noteStableBlocks(texts: readonly string[] | null): readonly string[] | null {
  stable = texts === null ? null : [...texts];
  return stable;
}

export function stableBlocks(): readonly string[] | null {
  return stable;
}

export function selfChangingBlocks(before: readonly string[] | null, now: readonly string[]): SelfChanging {
  const indexes: number[] = [];
  const texts = new Set<string>();
  if (before === null) return { indexes, texts: [] };
  for (let i = 0; i < Math.max(before.length, now.length); i += 1) {
    const was = before[i];
    const is = now[i];
    if (was === is) continue;
    indexes.push(i);
    if (was !== undefined) texts.add(was);
    if (is !== undefined) texts.add(is);
  }
  return { indexes, texts: [...texts] };
}

export interface SnapshotWindow<E extends ScanElement> extends TabWindow {
  readonly document?: ScanDocument<E> | null | undefined;
}

export function saveBlockSnapshot<E extends ScanElement & PathElement = Element>(
  win: SnapshotWindow<E>,
  review: string,
  blocks: readonly PageBlock<E>[]
): boolean {
  const whole = !win.document || !isTooLongToScan(win.document);
  if (!whole || blocks.length === 0 || blocks.length > SNAPSHOT_MAX_BLOCKS) {
    memory.forget(win);
    return false;
  }
  const texts = blocks.map((block) => block.text);
  const moving = selfChangingBlocks(stable, texts);
  const pathOf = createPathReader();
  const paths = new Set<string>();
  for (const index of moving.indexes) {
    const block = blocks[index];
    const path = block === undefined ? "" : pathOf(block.el);
    if (path !== "") paths.add(path);
  }
  return memory.save(win, review, { reason: REBUILT, texts, excludedPaths: [...paths], excludedTexts: moving.texts });
}

export function takeBlockSnapshot(win: TabWindow, review: string): BlockSnapshot | null {
  const stored = memory.take(win, review);
  if (stored === null) return null;
  return {
    texts: stored.texts,
    excludedPaths: new Set(stored.excludedPaths),
    excludedTexts: new Set(stored.excludedTexts)
  };
}

export function diffBlockTexts(before: BlockSnapshot | null, after: readonly string[]): number[] {
  if (before === null || before.texts.length === 0) return [];
  const unmatched = new Map<string, number>();
  for (const text of before.texts) unmatched.set(text, (unmatched.get(text) ?? 0) + 1);
  const changed: number[] = [];
  after.forEach((text, index) => {
    const left = unmatched.get(text) ?? 0;
    if (left > 0) unmatched.set(text, left - 1);
    else changed.push(index);
  });
  return changed;
}

export function looksLikeACounter(text: string): boolean {
  if (text === "" || text.length >= COUNTER_TEXT_MAX || !/\d/.test(text)) return false;
  return text.replace(/of/gi, "").replace(/[\d\s:/%.,-]/g, "") === "";
}

export function isExcludedBlock(before: BlockSnapshot | null, text: string, path: string): boolean {
  if (looksLikeACounter(text)) return true;
  if (before === null) return false;
  return before.excludedTexts.has(text) || (path !== "" && before.excludedPaths.has(path));
}
