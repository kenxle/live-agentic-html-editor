/*
 * read-when: A chord that hides, shows or opens the rail does nothing or takes the page's key.
 */

import { GESTURE, gestureFor } from "../../../domain/gestures.ts";
import type { Gesture } from "../../../domain/gestures.ts";
import { GROUP } from "../listeners.ts";
import type { ListenerRegistry } from "../listeners.ts";
import type { Rail } from "./rail-types.ts";

export type ChordAct = "present" | "nudge" | "toggle rail" | "the page's";
export interface ChordDecision {
  readonly act: ChordAct;
  readonly preventDefault: boolean;
  readonly needsRail: boolean;
}

const REVIEW_CHORDS: ReadonlySet<Gesture> = new Set<Gesture>([
  GESTURE.COMMENT_ON_SELECTION,
  GESTURE.ENTER_ELEMENT_PICK,
  GESTURE.EDIT_BLOCK,
  GESTURE.ENTER_EDIT_STATE
]);

export function chordAct(
  event: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey">,
  facts: { readonly isReadOnly: boolean; readonly isPresenting: boolean }
): ChordDecision {
  const { key, code, metaKey, ctrlKey, shiftKey } = event;
  const { gesture, preventDefault } = gestureFor({ type: "keydown", key, code, metaKey, ctrlKey, shiftKey });
  if (gesture === GESTURE.TOGGLE_PRESENT) return { act: "present", preventDefault, needsRail: true };
  const opensBox = REVIEW_CHORDS.has(gesture) && !facts.isPresenting;
  if (opensBox && facts.isReadOnly) return { act: "nudge", preventDefault, needsRail: true };
  if (gesture === GESTURE.TOGGLE_RAIL && !facts.isPresenting) return { act: "toggle rail", preventDefault, needsRail: true };
  return { act: "the page's", preventDefault: false, needsRail: opensBox };
}

function takesFocus(node: Element): node is Element & HTMLOrSVGElement {
  return "focus" in node && typeof node.focus === "function";
}

export function bindRailChords(options: {
  readonly document: Document;
  readonly listeners: Pick<ListenerRegistry, "on">;
  readonly rail: Rail;
  readonly isReadOnly: () => boolean;
  readonly isLahes: (node: Element) => boolean;
  readonly bringBack: () => void;
}): void {
  const { document: doc, listeners, rail, isReadOnly, isLahes, bringBack } = options;
  let hadFocus: Element | null = null;

  function pageFocus(): Element | null {
    const node = doc.activeElement;
    return node === null || node === doc.body || node === doc.documentElement || isLahes(node) ? null : node;
  }

  function giveFocusBack(): void {
    const back = hadFocus;
    hadFocus = null;
    rail.releaseFocus();
    if (back?.isConnected && takesFocus(back)) {
      back.focus();
      return;
    }
    const left = doc.activeElement;
    if (left && left !== doc.body && takesFocus(left)) left.blur();
    doc.body.focus();
  }

  function toggle(): void {
    if (rail.isCollapsed()) {
      hadFocus = pageFocus();
      rail.collapse(false);
      rail.focusFirstControl();
      return;
    }
    const wasInRail = rail.focusedControl() !== null;
    rail.collapse(true);
    if (wasInRail) giveFocusBack();
    else hadFocus = null;
  }

  listeners.on<KeyboardEvent>(
    doc,
    "keydown",
    (event) => {
      const facts = { isReadOnly: isReadOnly(), isPresenting: rail.isPresenting() };
      const { act, preventDefault, needsRail } = chordAct(event, facts);
      if (needsRail) bringBack();
      if (preventDefault) event.preventDefault();
      switch (act) {
        case "present":
          rail.setPresenting(!rail.isPresenting());
          return;
        case "nudge":
          rail.nudgeRefusal();
          return;
        case "toggle rail":
          toggle();
          return;
        case "the page's":
          return;
      }
    },
    { capture: true },
    GROUP.PRESENT
  );
}
