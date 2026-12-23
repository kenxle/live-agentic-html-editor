/*
 * read-when: A decision's pressed button is wrong after a redraw.
 */

import { CHOICE_MARKUP, choiceRef } from "../../../contract/choice.ts";
import { choiceStateOf, latestChoiceByGroup } from "../../../domain/choice-state.ts";
import { resolve } from "../anchoring/anchor.ts";
import { write } from "../editing/write-epoch.ts";
import { counters } from "./replay-context.ts";
import type { Replaying } from "./replay-context.ts";

interface AttributeWrite {
  readonly element: Element;
  readonly name: string;
  readonly value: string | null;
}

const { STATE_ATTR, PRESSED_ATTR } = CHOICE_MARKUP;

function differencesOn(on: Replaying): readonly AttributeWrite[] {
  const wanted = new Map<Element, { readonly state: string | null; readonly pressed: string | null }>();
  for (const [name, item] of latestChoiceByGroup(on.items)) {
    const group = resolve<Element>(choiceRef(name), on.root).element;
    if (!group) continue;
    const isKept = on.isKept ? on.isKept(item) : !("acknowledged" in item && item.acknowledged === true);
    wanted.set(group, { state: choiceStateOf(item, isKept), pressed: null });
    for (const button of group.querySelectorAll("button")) {
      if (button.getAttribute("value") === item.choice?.answer) wanted.set(button, { state: null, pressed: "" });
    }
  }
  const { root } = on;
  const wearing = root && "querySelectorAll" in root ? root.querySelectorAll("[" + STATE_ATTR + "],[" + PRESSED_ATTR + "]") : [];
  return [...new Set([...wanted.keys(), ...wearing])].flatMap((element) => {
    const { state = null, pressed = null } = wanted.get(element) ?? {};
    return [
      { element, name: STATE_ATTR, value: state },
      { element, name: PRESSED_ATTR, value: pressed }
    ].filter(({ name, value }) => (value === "" ? !element.hasAttribute(name) : element.getAttribute(name) !== value));
  });
}

export function paintChoicesOn(on: Replaying): number {
  const differences = differencesOn(on);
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
