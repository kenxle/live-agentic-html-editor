/*
 * read-when: The page changes the block a reviewer is typing in, or an edit commits without its replay pass.
 */

import { PROTECTED_ATTR } from "../../../contract/markers.ts";
import type { Item } from "../../../contract/record.ts";
import type { NodeAbove } from "../anchoring/page-change.ts";
import { isWriting, write } from "../editing/write-epoch.ts";
import { blockIsWhole, putBlockBack, takeBlockSnapshot } from "./block-snapshot.ts";
import type { BlockSnapshot } from "./block-snapshot.ts";
import { focusOn, liveCaretIn } from "./caret-offset.ts";
import { SKIP_ATTRIBUTES } from "./morph-frameworks.ts";
import { findRegion, regionKeyFor } from "./region-key.ts";
import type { RegionKey } from "./region-key.ts";
import { placeRunCaret, rebuildRun, rereadRun, runCaretIn, runIsWhole, takeRunSnapshot } from "./run-snapshot.ts";
import type { BuiltRun, RunSnapshot, Touched } from "./run-snapshot.ts";

export const PROTECTED_ATTRIBUTE: string = PROTECTED_ATTR;
export const LAYER: {
  readonly COOPERATIVE_SKIP: "cooperative_skip";
  readonly VETO: "veto";
  readonly SNAPSHOT_RESTORE: "snapshot_restore";
} = { COOPERATIVE_SKIP: "cooperative_skip", VETO: "veto", SNAPSHOT_RESTORE: "snapshot_restore" };
export type ProtectionLayer = (typeof LAYER)[keyof typeof LAYER];

export interface ProtectCounters {
  marked: number;
  vetoes: number;
  snapshots: number;
  restores: number;
  restoreFailures: number;
}
export interface MarkOptions {
  readonly reason?: string;
  readonly item?: Item["id"] | null;
  readonly blocks?: () => readonly (Element | null | undefined)[] | null;
  readonly host?: () => Element | null;
  readonly refind?: () => Element | null;
  readonly container?: boolean;
  readonly placement?: Item["placement"] | null;
}
export interface PageVersion {
  readonly text: string;
  readonly html: string;
}
export interface ReleasedEdit {
  readonly item: Item["id"] | null;
  readonly element: Element;
  readonly pageSaid: PageVersion | null;
}

interface OpenBlock {
  readonly kind: "block";
  snapshot: BlockSnapshot | null;
}
interface OpenRun {
  readonly kind: "run";
  readonly blocks: () => readonly Element[];
  readonly host: () => Element | null;
  readonly refind: () => Element | null;
  readonly container: boolean;
  snapshot: RunSnapshot | null;
  built: BuiltRun | null;
}
interface OpenEdit {
  element: Element;
  readonly key: RegionKey;
  readonly item: Item["id"] | null;
  readonly content: OpenBlock | OpenRun;
  pageSaid: PageVersion | null;
  isUnsure: boolean;
}

const NOTHING_TOUCHED: Touched = new Set<Node>();

export const counters: ProtectCounters = { marked: 0, vetoes: 0, snapshots: 0, restores: 0, restoreFailures: 0 };

const releaseListeners = new Set<(released: ReleasedEdit) => void>();
let layersInUse: readonly ProtectionLayer[] = Object.values(LAYER);
let open: OpenEdit | null = null;
let restoring = false;

export function resetCounters(): void {
  Object.assign(counters, { marked: 0, vetoes: 0, snapshots: 0, restores: 0, restoreFailures: 0 } satisfies ProtectCounters);
}

export function useLayers(layers: readonly ProtectionLayer[]): void {
  layersInUse = layers;
}

function wearMarks(element: Element): void {
  element.setAttribute(PROTECTED_ATTRIBUTE, "");
  if (!layersInUse.includes(LAYER.COOPERATIVE_SKIP)) return;
  for (const name of SKIP_ATTRIBUTES) element.setAttribute(name, "");
}

function contentFrom(options: MarkOptions): OpenBlock | OpenRun {
  const { blocks, host, refind, container } = options;
  if (!blocks) return { kind: "block", snapshot: null };
  return {
    kind: "run",
    blocks: () => (blocks() ?? []).filter((block) => block !== null && block !== undefined),
    host: host ?? (() => null),
    refind: refind ?? (() => null),
    container: container === true,
    snapshot: null,
    built: null
  };
}

export function mark(element: Element, options: MarkOptions = {}): void {
  if (open && open.element !== element) release(open.element);
  counters.marked += 1;
  const key = regionKeyFor(element);
  wearMarks(element);
  open = { element, key, item: options.item ?? null, content: contentFrom(options), pageSaid: null, isUnsure: false };
  if (layersInUse.includes(LAYER.SNAPSHOT_RESTORE)) snapshot();
}

export function release(element?: Element | null): boolean {
  if (!open || (element && open.element !== element)) return false;
  const released = { item: open.item, element: open.element, pageSaid: open.pageSaid };
  for (const name of [PROTECTED_ATTRIBUTE, ...SKIP_ATTRIBUTES]) released.element.removeAttribute(name);
  open = null;
  if (releaseListeners.size === 0) {
    throw new Error("protect.release: nothing listens for a released edit, so its commit pass cannot run. Load replay beside protect.");
  }
  handOver(released);
  return true;
}

function handOver(released: ReleasedEdit): void {
  if (isWriting()) {
    queueMicrotask(() => { handOver(released); });
    return;
  }
  for (const listener of [...releaseListeners]) listener(released);
}

export function onRelease(listener: (released: ReleasedEdit) => void): () => void {
  releaseListeners.add(listener);
  return () => { releaseListeners.delete(listener); };
}

function blocksOf(edit: OpenEdit): readonly Element[] {
  return edit.content.kind === "run" ? edit.content.blocks() : [edit.element];
}

function isOnPage(edit: OpenEdit): boolean {
  return blocksOf(edit).every((block) => block.isConnected);
}

export function isProtected(element: Element | null | undefined): boolean {
  if (!open || !element) return false;
  return open.element === element || blocksOf(open).some((block) => block.contains(element));
}

export function openEditTest(): (node: NodeAbove) => boolean {
  if (!open) return () => false;
  const { element } = open;
  const blocks = new Set<NodeAbove>(blocksOf(open));
  return (node) => {
    if (node === element) return true;
    for (let at: NodeAbove | null | undefined = node; at; at = at.parentNode) if (blocks.has(at)) return true;
    return false;
  };
}

export function touches(element: Element | null | undefined): boolean {
  if (!open || !element) return false;
  return isProtected(element) || element.contains(open.element) || blocksOf(open).some((block) => element.contains(block));
}

export function veto(element: Element | null, event?: Pick<Event, "preventDefault">): boolean {
  if (!touches(element)) return false;
  counters.vetoes += 1;
  event?.preventDefault();
  return true;
}

export function protectedElement(): Element | null {
  return open?.element ?? null;
}

export function protectedItemId(): string | null {
  return open?.item ?? null;
}

export function protectedBlocks(): BuiltRun | null {
  return open?.content.kind === "run" ? open.content.built : null;
}

export function displacedChange(): PageVersion | null {
  return open?.pageSaid ?? null;
}

export function rebindTo(element: Element | null): boolean {
  if (!open || !element) return false;
  if (open.element !== element) open.element.removeAttribute(PROTECTED_ATTRIBUTE);
  open.element = element;
  wearMarks(element);
  return true;
}

export function snapshot(element?: Element): void {
  if (!open || restoring) return;
  const { content } = open;
  if (content.kind === "run") {
    content.snapshot = takeRunSnapshot(content.blocks(), content.container);
  } else {
    if (element && element !== open.element) return;
    content.snapshot = takeBlockSnapshot(open.element);
  }
  open.isUnsure = !isOnPage(open);
  counters.snapshots += 1;
}

export function snapshotAfterTyping(target: Node, takeTouched: () => Touched): boolean {
  if (!open || restoring) return true;
  const { content, element } = open;
  const surface = content.kind === "run" ? content.host() : element;
  if (!surface?.contains(target)) return true;
  const touched = takeTouched();
  if (content.kind === "run" && content.snapshot) {
    content.snapshot = rereadRun(content.snapshot, content.blocks(), touched);
    counters.snapshots += 1;
  } else if (content.kind === "block" && content.snapshot && touched !== "all" && !touched.has(element)) {
    content.snapshot = { ...content.snapshot, caret: liveCaretIn(element) };
    counters.snapshots += 1;
  } else {
    snapshot();
  }
  if (isOnPage(open)) return true;
  open.isUnsure = true;
  return false;
}

export function noteCaret(): void {
  if (!open || restoring || open.isUnsure) return;
  const { content, element } = open;
  if (content.kind === "run") {
    const blocks = content.blocks();
    if (content.snapshot && runIsWhole(content.snapshot, blocks, NOTHING_TOUCHED)) adoptRunCaret(content, blocks);
  } else if (element.isConnected) {
    adoptBlockCaret(content, element);
  }
}

function adoptRunCaret(content: OpenRun, blocks: readonly Element[]): void {
  const caret = runCaretIn(blocks);
  if (content.snapshot && caret) content.snapshot = { ...content.snapshot, caret };
}

function adoptBlockCaret(content: OpenBlock, element: Element): boolean {
  const caret = liveCaretIn(element);
  if (!content.snapshot || !caret) return false;
  content.snapshot = { ...content.snapshot, caret };
  return true;
}

export function repairOpenEdit(touched: Touched, onRestore: (element: Element) => void): boolean {
  if (!open || restoring) return false;
  const toRead = open.isUnsure ? "all" : touched;
  open.isUnsure = true;
  return open.content.kind === "run"
    ? repairRun(open, open.content, toRead, onRestore)
    : repairBlock(open, open.content, toRead, onRestore);
}

function restoreDuring<T>(reason: string, run: () => T): T {
  restoring = true;
  try {
    return write(reason, run);
  } finally {
    restoring = false;
  }
}

function count(placed: boolean): void {
  if (placed) counters.restores += 1;
  else counters.restoreFailures += 1;
}

function versionOf(element: Element): PageVersion {
  return { text: element.textContent, html: element.innerHTML };
}

function repairBlock(edit: OpenEdit, content: OpenBlock, touched: Touched, onRestore: (element: Element) => void): boolean {
  const { snapshot: kept } = content;
  if (!kept) return false;
  const isSame = edit.element.isConnected;
  const element = isSame ? edit.element : findRegion(edit.key, edit.element.ownerDocument);
  if (!element) {
    counters.restoreFailures += 1;
    return false;
  }
  const isUntouched = isSame && touched !== "all" && !touched.has(element);
  if ((isUntouched || blockIsWhole(kept, element)) && (adoptBlockCaret(content, element) || !kept.caret)) {
    edit.isUnsure = !isSame;
    return false;
  }
  if (isSame && !blockIsWhole(kept, element)) edit.pageSaid = versionOf(element);
  const placed = restoreDuring("protect_restore", () => {
    const back = putBlockBack(kept, element);
    if (!isSame) {
      edit.element = element;
      wearMarks(element);
    }
    return back;
  });
  count(placed);
  onRestore(element);
  edit.isUnsure = !blockIsWhole(kept, element);
  return true;
}

function anchorOf(edit: OpenEdit, content: OpenRun): Element | null {
  if (edit.element.isConnected) return edit.element;
  const doc = edit.element.ownerDocument;
  if (!content.container) return findRegion(edit.key, doc) ?? content.refind();
  const [main, another] = doc.getElementsByTagName("main");
  return main && !another ? main : doc.body;
}

function repairRun(edit: OpenEdit, content: OpenRun, touched: Touched, onRestore: (element: Element) => void): boolean {
  const { snapshot: kept } = content;
  if (!kept) return false;
  const blocks = content.blocks();
  if (runIsWhole(kept, blocks, touched)) {
    edit.isUnsure = false;
    adoptRunCaret(content, blocks);
    return false;
  }
  const anchor = anchorOf(edit, content);
  if (!anchor?.isConnected) {
    counters.restoreFailures += 1;
    return false;
  }
  const own = kept.entries[0];
  if (own && !kept.container && anchor === edit.element) {
    const said = versionOf(anchor);
    if (said.text !== own.text || said.html !== own.html) edit.pageSaid = said;
  }
  const built = restoreDuring("protect_restore_run", () => {
    const made = rebuildRun(kept, blocks, anchor);
    edit.element = made.anchor;
    wearMarks(made.anchor);
    return made;
  });
  content.built = built;
  try {
    onRestore(built.anchor);
  } finally {
    content.built = null;
  }
  const host = content.host();
  if (host) focusOn(host, { preventScroll: true });
  count(placeRunCaret(kept.container ? built.run : [built.anchor, ...built.run], kept.caret));
  if (open === edit) snapshot();
  return true;
}
