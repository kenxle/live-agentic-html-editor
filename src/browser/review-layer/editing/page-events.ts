/*
 * read-when: An edit ends when it should not, or does not when it should.
 */

import { isInsideOverlay } from "../../../contract/markers.ts";
import { isScrollbarPress } from "../../../domain/gestures.ts";
import type { GestureInput } from "../../../domain/gestures.ts";
import { blockFor, caretContainer, hasSelection } from "../anchoring/selection.ts";
import { GROUP } from "../listeners.ts";
import type { ListenerHandle, ListenerRegistry } from "../listeners.ts";

const { EDITING } = GROUP;

export interface EditFacts {
  readonly isEditing: boolean;
  readonly isEditState: boolean;
  readonly isMenuOpen: boolean;
  readonly holds: (node: Node | null) => boolean;
}
export interface PageEventActions {
  readonly keydown: (event: KeyboardEvent) => void;
  readonly keyup: (event: KeyboardEvent) => void;
  readonly pressed: (event: MouseEvent) => void;
  readonly clicked: (event: MouseEvent) => void;
  readonly caretMoved: () => void;
  readonly pointerMoved: (event: MouseEvent) => void;
  readonly pointerAway: () => void;
  readonly viewMoved: () => void;
  readonly windowLeft: () => void;
  readonly pageLeaving: () => void;
}
export interface PageEvents {
  bind: () => number;
  isBound: () => boolean;
  release: () => void;
}

export function nodeOf(event: Event): Node | null {
  return event.target instanceof Node ? event.target : null;
}

export function isCaretInBlock(): boolean {
  const element = caretContainer();
  return element !== null && !isInsideOverlay(element) && blockFor(element) !== null;
}

export function isOnScrollbar({ target, clientX, clientY }: MouseEvent, page: Document, view: Window): boolean {
  if (!(target instanceof Element)) return false;
  const root = page.documentElement;
  const isOnRoots =
    (target === root || target === page.body) &&
    isScrollbarPress({
      x: clientX,
      y: clientY,
      contentWidth: root.clientWidth,
      contentHeight: root.clientHeight,
      boxWidth: view.innerWidth,
      boxHeight: view.innerHeight
    });
  if (isOnRoots) return true;
  const box = target.getBoundingClientRect();
  return isScrollbarPress({
    x: clientX - box.left - target.clientLeft,
    y: clientY - box.top - target.clientTop,
    contentWidth: target.clientWidth,
    contentHeight: target.clientHeight,
    boxWidth: box.width,
    boxHeight: box.height
  });
}

export function describeKey(event: KeyboardEvent, facts: EditFacts): GestureInput {
  const { key, metaKey, ctrlKey, shiftKey } = event;
  return {
    type: "keydown",
    key,
    metaKey,
    ctrlKey,
    shiftKey,
    hasSelection: hasSelection(),
    editing: facts.isEditing,
    editState: facts.isEditState,
    blockMenuOpen: facts.isMenuOpen,
    inBlock: facts.isEditing || isCaretInBlock()
  };
}

export function describePointer(event: MouseEvent, facts: EditFacts, isScrolling: boolean): GestureInput {
  const node = nodeOf(event);
  const shared = {
    editing: facts.isEditing,
    editState: facts.isEditState,
    inEditedBlock: facts.holds(node),
    inOverlay: isInsideOverlay(node)
  };
  if (event.type === "click") return { type: "click", ...shared };
  return { type: "pointerdown", button: event.button, onScrollbar: isScrolling, ...shared };
}

export function createPageEvents(options: {
  readonly document: Document;
  readonly window: Window;
  readonly listeners: Pick<ListenerRegistry, "on">;
  readonly actions: PageEventActions;
}): PageEvents {
  const { document: page, window: view, listeners, actions } = options;
  let handles: readonly ListenerHandle[] = [];

  const pointerOut = (event: MouseEvent): void => {
    if (!event.relatedTarget) actions.pointerAway();
  };
  const focusMoved = (event: Event): void => {
    if (isInsideOverlay(nodeOf(event))) actions.pointerAway();
  };
  const blurred = (event: Event): void => {
    if (event.target === view || event.target === page) actions.windowLeft();
  };
  const release = (): void => {
    for (const handle of handles) handle.off();
    handles = [];
  };

  return {
    release,
    isBound: () => handles.length > 0,
    bind: () => {
      release();
      handles = [
        listeners.on(page, "keydown", actions.keydown, true, EDITING),
        listeners.on(page, "keyup", actions.keyup, true, EDITING),
        listeners.on(page, "pointerdown", actions.pressed, true, EDITING),
        listeners.on(page, "mousedown", actions.pressed, true, EDITING),
        listeners.on(page, "click", actions.clicked, true, EDITING),
        listeners.on(page, "selectionchange", actions.caretMoved, true, EDITING),
        listeners.on(page, "mousemove", actions.pointerMoved, true, EDITING),
        listeners.on(page, "mouseout", pointerOut, true, EDITING),
        listeners.on(page, "focusin", focusMoved, true, EDITING),
        listeners.on(page, "scroll", actions.viewMoved, { capture: true, passive: true }, EDITING),
        listeners.on(view, "resize", actions.viewMoved, false, EDITING),
        listeners.on(view, "blur", blurred, false, EDITING),
        listeners.on(view, "pagehide", actions.pageLeaving, false, EDITING),
        listeners.on(view, "beforeunload", actions.pageLeaving, false, EDITING)
      ];
      return handles.length;
    }
  };
}
