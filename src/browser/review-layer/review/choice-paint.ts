/*
 * read-when: A decision's pressed button is wrong after a redraw.
 */

import { CHOICE_MARKUP, choiceRef } from "../../../contract/choice.ts";
import type { ChoiceState, ChoiceToken } from "../../../contract/choice.ts";
import { choiceStateOf, latestChoiceByGroup } from "../../../domain/choice-state.ts";
import { resolve } from "../anchoring/anchor.ts";
import type { ChangedNode, PageChange } from "../anchoring/page-change.ts";
import { pageStampOf } from "../anchoring/kept-reading.ts";
import type { KeptReading } from "../anchoring/kept-reading.ts";
import { write } from "../editing/write-epoch.ts";
import { counters } from "./replay-context.ts";
import type { Replaying } from "./replay-context.ts";

interface AttributeWrite {
  readonly element: Element;
  readonly name: string;
  readonly value: string | null;
}
interface Wanted {
  readonly name: ChoiceToken;
  readonly state: ChoiceState;
  readonly answer: string | null;
}
interface Watched {
  readonly root: Document | Element;
  mayHoldMarks: boolean;
  painted: { readonly page: object; readonly wanted: string } | null;
}

const { STATE_ATTR, PRESSED_ATTR } = CHOICE_MARKUP;
const MARKED = "[" + STATE_ATTR + "],[" + PRESSED_ATTR + "]";
const ELEMENT_NODE = 1;

let watched: Watched | null = null;

function bringsMarks(node: ChangedNode): boolean {
  if (node.nodeType !== ELEMENT_NODE) return false;
  if (!("Element" in globalThis) || !(node instanceof Element)) return true;
  return node.matches(MARKED) || node.querySelector(MARKED) !== null;
}

function mayMark(change: PageChange): boolean {
  if (change.type === "attributes") return change.attributeName === STATE_ATTR || change.attributeName === PRESSED_ATTR;
  return Array.from(change.addedNodes).some(bringsMarks);
}

export function watchChoiceMarks(root: Document | Element, source: Pick<KeptReading, "onChanges">): void {
  const mine: Watched = { root, mayHoldMarks: true, painted: null };
  watched = mine;
  source.onChanges((changes) => {
    mine.mayHoldMarks ||= changes.some(mayMark);
  });
}

export function stopWatchingChoiceMarks(): void {
  watched = null;
}

function wantedOn(on: Replaying): readonly Wanted[] {
  return [...latestChoiceByGroup(on.items)].map(([name, item]) => {
    const isKept = on.isKept ? on.isKept(item) : !("acknowledged" in item && item.acknowledged === true);
    return { name, state: choiceStateOf(item, isKept), answer: item.choice?.answer ?? null };
  });
}

function differencesOn(on: Replaying, wanted: readonly Wanted[], wearing: Iterable<Element>): readonly AttributeWrite[] {
  const marks = new Map<Element, { readonly state: string | null; readonly pressed: string | null }>();
  for (const { name, state, answer } of wanted) {
    const group = resolve<Element>(choiceRef(name), on.root).element;
    if (!group) continue;
    marks.set(group, { state, pressed: null });
    for (const button of group.querySelectorAll("button")) {
      if (button.getAttribute("value") === answer) marks.set(button, { state: null, pressed: "" });
    }
  }
  return [...new Set([...marks.keys(), ...wearing])].flatMap((element) => {
    const { state = null, pressed = null } = marks.get(element) ?? {};
    return [
      { element, name: STATE_ATTR, value: state },
      { element, name: PRESSED_ATTR, value: pressed }
    ].filter(({ name, value }) => (value === "" ? !element.hasAttribute(name) : element.getAttribute(name) !== value));
  });
}

export function paintChoicesOn(on: Replaying): number {
  const wanted = wantedOn(on);
  const page = pageStampOf(on.root)?.page ?? null;
  const known = page !== null && watched?.root === on.root ? watched : null;
  if (known && wanted.length === 0 && !known.mayHoldMarks) return 0;
  const wantedNow = JSON.stringify(wanted);
  if (known?.painted && known.painted.page === page && known.painted.wanted === wantedNow) return 0;
  const { root } = on;
  const wearing = root && "querySelectorAll" in root ? [...root.querySelectorAll(MARKED)] : [];
  const differences = differencesOn(on, wanted, wearing);
  if (known && page) {
    known.mayHoldMarks = wearing.length > 0 || differences.length > 0;
    known.painted = differences.length === 0 ? { page, wanted: wantedNow } : null;
  }
  if (differences.length === 0) return 0;
  write("replay", () => {
    for (const { element, name, value } of differences) {
      if (value === null) element.removeAttribute(name);
      else element.setAttribute(name, value);
    }
  });
  counters.choicesPainted += 1;
  return differences.length;
}
