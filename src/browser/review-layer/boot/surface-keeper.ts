/*
 * read-when: The rail is gone after the page changed, or the page and Lahe fight over the host.
 */

import { focusOn } from "../protection/caret-offset.ts";
import type { Surface } from "../protection/surface.ts";
import type { RailState } from "../rail/rail-types.ts";

export interface KeptRail {
  readonly root: ShadowRoot | null;
  read: () => RailState;
  restore: (state: RailState) => void;
}
export interface SurfaceKeeper {
  isOnPage: () => boolean;
  isWaiting: () => boolean;
  putBack: () => "there" | "put back" | "waiting";
  bringBack: () => void;
  stop: () => void;
}

interface Caret {
  readonly anchor: Node;
  readonly anchorOffset: number;
  readonly focus: Node;
  readonly focusOffset: number;
}
interface Focused {
  readonly root: ShadowRoot;
  readonly element: Element;
  readonly caret: Caret | null;
}
interface Kept {
  readonly rail: RailState;
  readonly focused: Focused | null;
}

export const PUT_BACK_AT_ONCE = 5;
export const PUT_BACK_WAIT_MS = [250, 1000, 4000, 15000] as const;

const THROWN_OUT_MS = 100;
const LONGEST_WAIT_MS = PUT_BACK_WAIT_MS[3];
const TOLD_BY = ["scroll", "focusin", "input", "keyup", "pointerup"] as const;
const QUIETLY = { capture: true, passive: true } as const;

function selectionIn(root: ShadowRoot): Selection | null {
  if ("getSelection" in root && typeof root.getSelection === "function") {
    const own: unknown = Reflect.apply(root.getSelection, root, []);
    if (own instanceof Selection) return own;
  }
  return root.ownerDocument.getSelection();
}

function caretIn(root: ShadowRoot, element: Element): Caret | null {
  if (!("isContentEditable" in element) || element.isContentEditable !== true) return null;
  const selection = selectionIn(root);
  const { anchorNode: anchor, focusNode: focus } = selection ?? { anchorNode: null, focusNode: null };
  if (!selection || !anchor || !focus || !element.contains(anchor) || !element.contains(focus)) return null;
  return { anchor, anchorOffset: selection.anchorOffset, focus, focusOffset: selection.focusOffset };
}

export function createSurfaceKeeper(options: {
  readonly document: Pick<Document, "body" | "documentElement" | "activeElement" | "querySelector">;
  readonly surface: () => Surface;
  readonly rail: KeptRail;
  readonly clock: { now(): number; setTimeout(run: () => void, ms: number): number; clearTimeout(timer: number): void };
  readonly again: () => void;
}): SurfaceKeeper {
  const { document: doc, rail, clock, again } = options;
  const { host, root } = options.surface();
  const roots = [rail.root, root].filter((each) => each !== null);
  let kept: Kept | null = null;
  let puts = 0;
  let lastPutAt = 0;
  let timer: number | null = null;
  let isDue = false;

  const isOnPage = (): boolean => host?.isConnected ?? true;

  function focusedNow(): Focused | null {
    for (const each of roots) {
      const element = each.activeElement;
      if (element) return { root: each, element, caret: caretIn(each, element) };
    }
    return null;
  }

  function note(): void {
    if (isOnPage()) kept = { rail: rail.read(), focused: focusedNow() };
  }

  function noteLeaving(): void {
    queueMicrotask(note);
  }

  function restore({ rail: state, focused }: Kept): void {
    const isFree = doc.activeElement === null || doc.activeElement === doc.body;
    if (focused?.element.isConnected && isFree) {
      const { caret } = focused;
      focusOn(focused.element, { preventScroll: true });
      if (caret) {
        selectionIn(focused.root)?.setBaseAndExtent(caret.anchor, caret.anchorOffset, caret.focus, caret.focusOffset);
      }
    }
    rail.restore(state);
  }

  function put(): void {
    if (!host) return;
    const last = kept;
    (doc.querySelector("body") ?? doc.documentElement).append(host);
    lastPutAt = clock.now();
    if (last) restore(last);
  }

  function endWait(): void {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
    isDue = false;
  }

  function wait(): void {
    const step = Math.min(puts - PUT_BACK_AT_ONCE, PUT_BACK_WAIT_MS.length - 1);
    timer = clock.setTimeout(() => {
      timer = null;
      isDue = true;
      again();
    }, PUT_BACK_WAIT_MS[step] ?? LONGEST_WAIT_MS);
  }

  for (const each of roots) {
    for (const type of TOLD_BY) each.addEventListener(type, note, QUIETLY);
    each.addEventListener("focusout", noteLeaving, QUIETLY);
  }
  note();

  return {
    isOnPage,
    isWaiting: () => timer !== null,
    putBack: () => {
      if (isOnPage()) return "there";
      if (timer !== null) return "waiting";
      if (!isDue) {
        const stayed = clock.now() - lastPutAt;
        if (stayed >= LONGEST_WAIT_MS) puts = 0;
        else if (stayed >= THROWN_OUT_MS) puts = Math.min(puts, PUT_BACK_AT_ONCE);
        if (puts >= PUT_BACK_AT_ONCE) {
          wait();
          return "waiting";
        }
      }
      isDue = false;
      puts += 1;
      put();
      return "put back";
    },
    bringBack: () => {
      if (isOnPage()) return;
      endWait();
      put();
    },
    stop: () => {
      endWait();
      for (const each of roots) {
        for (const type of TOLD_BY) each.removeEventListener(type, note, QUIETLY);
        each.removeEventListener("focusout", noteLeaving, QUIETLY);
      }
    }
  };
}
