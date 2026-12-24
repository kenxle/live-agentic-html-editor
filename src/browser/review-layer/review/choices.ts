/*
 * read-when: Changing how choice groups on a document page are armed or pressed, or when a press is refused or a group shows as inert.
 */

import { CHOICE_MARKUP, CHOICE_TOKEN_RULE, choiceRef, isChoiceToken } from "../../../contract/choice.ts";
import type { ChoiceToken } from "../../../contract/choice.ts";
import { failure } from "../../../contract/failures.ts";
import type { FailureCode } from "../../../contract/failure-codes.ts";
import type { Failure } from "../../../contract/failures.ts";
import { validateItem } from "../../../contract/item-check.ts";
import { KIND, STATE, emptyContext } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { latestChoiceByGroup } from "../../../domain/choice-state.ts";
import { GESTURE, gestureFor } from "../../../domain/gestures.ts";
import { bumpRev, newItem } from "../../../domain/item-revisions.ts";
import type { PageView } from "../../../domain/page-identity.ts";
import { continueThread } from "../../../domain/thread.ts";
import { write } from "../editing/write-epoch.ts";
import type { ListenerGroup, ListenerHandle, ListenerRegistry, ListenerTarget } from "../listeners.ts";

export const REFUSAL = {
  NO_NAME: "no-name",
  BAD_NAME: "bad-name",
  DUPLICATE: "duplicate",
  TOO_FEW: "too-few-buttons",
  NESTED: "nested-buttons",
  BAD_VALUE: "bad-value",
  SAME_VALUE: "same-value",
  TWO_CHOSEN: "two-chosen"
} as const;
export type ChoiceRefusalReason = (typeof REFUSAL)[keyof typeof REFUSAL];

export interface ChoiceElement<E extends ChoiceElement<E>> {
  readonly nodeType: number;
  readonly textContent: string | null;
  readonly parentElement: E | null;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  closest(selector: string): E | null;
  querySelector(selector: string): E | null;
  querySelectorAll(selector: string): ArrayLike<E>;
}
export type ChoiceVerdict<E> =
  | { readonly group: E; readonly name: ChoiceToken; readonly refusal: null; readonly detail: null }
  | { readonly group: E; readonly name: string | null; readonly refusal: ChoiceRefusalReason; readonly detail: string };

export interface ChoiceEvent {
  readonly target: unknown;
  readonly defaultPrevented: boolean;
  preventDefault(): void;
}
export interface ChoiceGate {
  readonly pickMode: boolean;
  readonly editing: boolean;
  readonly editState: boolean;
  readonly mayWrite: boolean;
  readonly presenting: boolean;
}
export interface ChoiceDocument<E> extends ListenerTarget<ChoiceEvent> {
  querySelectorAll(selector: string): ArrayLike<E>;
}
export type ChoicePage = Partial<Pick<PageView, "origin" | "path" | "title" | "seq" | "source_hint">>;
export interface ChoicesOptions<E extends ChoiceElement<E>> {
  readonly document: ChoiceDocument<E> | null;
  readonly window?: ListenerTarget<ChoiceEvent> | null;
  readonly isDocument: boolean;
  readonly store: { read(reviewId: string): readonly Item[]; write(reviewId: string, item: Item): unknown };
  readonly reviewId: string;
  page(): ChoicePage;
  readonly sync?: { recordItem(item: Item, options: { readonly press: true }): unknown } | null;
  readonly rail?: { readonly failures: { add(failure: Failure): unknown; clear(code: FailureCode): unknown } } | null;
  gate(): ChoiceGate;
  headingFor(group: E): string | null;
  readonly listeners?: { readonly registry: Pick<ListenerRegistry, "on">; readonly group: ListenerGroup } | null;
  onPress?(item: Item): void;
}
export interface ChoiceCounters {
  readonly arms: number;
  readonly presses: number;
  readonly refusedPresses: number;
}
export interface RefusedGroup {
  readonly name: string | null;
  readonly refusal: ChoiceRefusalReason;
  readonly detail: string;
}
export interface Choices<E> {
  arm(): { readonly armed: readonly ChoiceVerdict<E>[]; readonly refused: readonly ChoiceVerdict<E>[] };
  bind(): void;
  unbind(): void;
  armedNames(): ChoiceToken[];
  refused(): RefusedGroup[];
  isDocument(): boolean;
  readonly counters: ChoiceCounters;
}

type ArmedVerdict<E> = Extract<ChoiceVerdict<E>, { readonly refusal: null }>;
type RefusedVerdict<E> = Extract<ChoiceVerdict<E>, { readonly refusal: ChoiceRefusalReason }>;

interface PressElement {
  getAttribute(name: string): string | null;
  closest(selector: string): PressElement | null;
}

interface Snapshot {
  readonly button: PressElement;
  readonly at: number;
  readonly gate: ChoiceGate;
}

const PRESS_SNAPSHOT_MS = 2000;
const INERT_CODE = "CHOICE_GROUP_INERT";
const ELEMENT_NODE = 1;
const GROUP_SELECTOR = "." + CHOICE_MARKUP.GROUP_CLASS;

function textOf(node: { readonly textContent: string | null } | null): string {
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1) + "…";
}

function questionOf<E extends ChoiceElement<E>>(group: E): string | null {
  return textOf(group.querySelector("." + CHOICE_MARKUP.QUESTION_CLASS)) || null;
}

export function judge<E extends ChoiceElement<E>>(group: E, counts: ReadonlyMap<string, number>): ChoiceVerdict<E> {
  const name = group.getAttribute(CHOICE_MARKUP.NAME_ATTR);
  const refuse = (refusal: ChoiceRefusalReason, detail: string): ChoiceVerdict<E> => ({ group, name, refusal, detail });
  if (name === null || name === "") return refuse(REFUSAL.NO_NAME, "it has no data-choice name");
  if (!isChoiceToken(name)) {
    return refuse(REFUSAL.BAD_NAME, 'its name "' + clip(name, 40) + '" is not ' + CHOICE_TOKEN_RULE);
  }
  const named = counts.get(name) ?? 0;
  if (named > 1) return refuse(REFUSAL.DUPLICATE, String(named) + " groups on this page are named " + name);
  const all = Array.from(group.querySelectorAll("button"));
  const buttons = all.filter((button) => button.parentElement === group);
  if (all.length > buttons.length) {
    return refuse(REFUSAL.NESTED, "its buttons must sit directly inside the group, not wrapped in a paragraph or another element");
  }
  if (buttons.length < 2) {
    return refuse(REFUSAL.TOO_FEW, buttons.length === 1 ? "it has only one button" : "it has no buttons");
  }
  const seen = new Set<string>();
  let chosen = 0;
  for (const button of buttons) {
    const value = button.getAttribute("value");
    if (!isChoiceToken(value)) {
      const has =
        value === null || value === "" ? "no value" : 'the value "' + clip(value, 40) + '", which is not ' + CHOICE_TOKEN_RULE;
      return refuse(REFUSAL.BAD_VALUE, 'the button "' + clip(textOf(button), 40) + '" has ' + has);
    }
    if (seen.has(value)) return refuse(REFUSAL.SAME_VALUE, "two buttons have the value " + value);
    seen.add(value);
    if (button.hasAttribute(CHOICE_MARKUP.CHOSEN_ATTR)) chosen += 1;
  }
  if (chosen > 1) return refuse(REFUSAL.TWO_CHOSEN, "more than one button carries data-chosen");
  return { group, name, refusal: null, detail: null };
}

function labelOf<E extends ChoiceElement<E>>(verdict: RefusedVerdict<E>): string {
  if (isChoiceToken(verdict.name)) return "The choice " + verdict.name;
  const question = questionOf(verdict.group);
  return question === null ? "A choice with no name or question" : 'The choice asking "' + clip(question, 60) + '"';
}

export function chipDetail<E extends ChoiceElement<E>>(refused: readonly ChoiceVerdict<E>[]): string {
  const lines = refused.flatMap((verdict) => (verdict.refusal === null ? [] : [labelOf(verdict) + ": " + verdict.detail + "."]));
  return [...new Set(lines)].join("\n");
}

function isPressElement(value: unknown): value is PressElement {
  return (
    typeof value === "object" &&
    value !== null &&
    "nodeType" in value &&
    value.nodeType === ELEMENT_NODE &&
    "closest" in value &&
    typeof value.closest === "function"
  );
}

function elementAt(target: unknown): PressElement | null {
  if (isPressElement(target)) return target;
  if (typeof target !== "object" || target === null || !("parentElement" in target)) return null;
  return isPressElement(target.parentElement) ? target.parentElement : null;
}

function choiceButtonAt(target: unknown): { readonly button: PressElement; readonly group: PressElement } | null {
  const button = elementAt(target)?.closest("button") ?? null;
  const group = button?.closest(GROUP_SELECTOR) ?? null;
  return button === null || group === null ? null : { button, group };
}

function combined(now: ChoiceGate, down: ChoiceGate): ChoiceGate {
  return {
    pickMode: now.pickMode || down.pickMode,
    editing: now.editing || down.editing,
    editState: now.editState || down.editState,
    presenting: now.presenting || down.presenting,
    mayWrite: now.mayWrite && down.mayWrite
  };
}

export function createChoices<E extends ChoiceElement<E>>(options: ChoicesOptions<E>): Choices<E> {
  const { document: doc, isDocument, store, reviewId } = options;
  let armed: readonly ArmedVerdict<E>[] = [];
  let refused: readonly RefusedVerdict<E>[] = [];
  const counters = { arms: 0, presses: 0, refusedPresses: 0 };
  let bound: readonly ListenerHandle[] | null = null;
  let down: Snapshot | null = null;

  function arm(): { armed: ChoiceVerdict<E>[]; refused: ChoiceVerdict<E>[] } {
    counters.arms += 1;
    if (!isDocument) {
      armed = [];
      refused = [];
      return { armed: [], refused: [] };
    }
    const groups = doc === null ? [] : Array.from(doc.querySelectorAll(GROUP_SELECTOR));
    const counts = new Map<string, number>();
    for (const group of groups) {
      const name = group.getAttribute(CHOICE_MARKUP.NAME_ATTR);
      if (isChoiceToken(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const verdicts = groups.map((group) => judge(group, counts));
    armed = verdicts.filter((verdict): verdict is ArmedVerdict<E> => verdict.refusal === null);
    refused = verdicts.filter((verdict): verdict is RefusedVerdict<E> => verdict.refusal !== null);
    const stale = verdicts.filter((verdict) => verdict.group.getAttribute(CHOICE_MARKUP.INERT_ATTR) !== verdict.refusal);
    if (stale.length > 0) {
      write("choices", () => {
        for (const { group, refusal } of stale) {
          if (refusal === null) group.removeAttribute(CHOICE_MARKUP.INERT_ATTR);
          else group.setAttribute(CHOICE_MARKUP.INERT_ATTR, refusal);
        }
      });
    }
    if (options.rail) {
      if (refused.length > 0) options.rail.failures.add(failure(INERT_CODE, chipDetail(refused)));
      else options.rail.failures.clear(INERT_CODE);
    }
    return { armed: [...armed], refused: [...refused] };
  }

  function armedTarget(target: unknown): { readonly group: E; readonly button: PressElement } | null {
    const at = choiceButtonAt(target);
    if (at === null) return null;
    const find = (): ArmedVerdict<E> | undefined => armed.find((verdict) => verdict.group === at.group);
    let verdict = find();
    if (verdict === undefined) {
      arm();
      verdict = find();
    }
    return verdict === undefined ? null : { group: verdict.group, button: at.button };
  }

  function onPointerDown(event: ChoiceEvent): void {
    if (!isDocument) return;
    const button = isPressElement(event.target) ? event.target.closest("button") : null;
    down = button === null ? null : { button, at: Date.now(), gate: options.gate() };
  }

  function gateForClick(button: PressElement | null): ChoiceGate {
    const now = options.gate();
    const snapshot = down;
    down = null;
    if (snapshot === null || snapshot.button !== button || Date.now() - snapshot.at > PRESS_SNAPSHOT_MS) return now;
    return combined(now, snapshot.gate);
  }

  function onClick(event: ChoiceEvent): void {
    if (!isDocument) return;
    if (event.defaultPrevented) {
      if (choiceButtonAt(event.target) !== null) counters.refusedPresses += 1;
      return;
    }
    const hit = armedTarget(event.target);
    const decided = gestureFor({
      ...gateForClick(hit?.button ?? null),
      type: "click",
      inOverlay: false,
      inArmedChoice: hit !== null,
      documentPage: isDocument
    });
    if (hit === null || decided.gesture !== GESTURE.PRESS_CHOICE) {
      if (hit !== null) counters.refusedPresses += 1;
      return;
    }
    if (decided.preventDefault) event.preventDefault();
    press(hit.group, hit.button.getAttribute("value"));
  }

  function freshPress(group: E, name: ChoiceToken, answer: ChoiceToken): Item {
    return newItem({
      kind: KIND.CHOICE,
      state: STATE.DRAFT,
      page: options.page(),
      choice: { group: name, answer },
      context: { ...emptyContext(), quote: questionOf(group), heading: options.headingFor(group) || null },
      region: { ref: choiceRef(name), label: "choice", lost: null, accepted_page_texts: [], check_reopen: null }
    });
  }

  function writesFor(group: E, name: ChoiceToken, answer: ChoiceToken): Item[] {
    const latest = latestChoiceByGroup(store.read(reviewId)).get(name);
    if (latest === undefined || latest.state === STATE.HANDLED) {
      const draft = freshPress(group, name, answer);
      return [draft, { ...draft, state: STATE.READY }];
    }
    const same = latest.choice?.answer === answer;
    const choice = { group: name, answer };
    if (latest.state === STATE.NOT_HANDLED || (latest.state === STATE.READY && latest.reply)) {
      return same && latest.state === STATE.READY ? [] : [{ ...continueThread(latest), choice }];
    }
    return same ? [] : [bumpRev(latest, { choice, state: STATE.READY })];
  }

  function press(group: E, answer: string | null): void {
    const name = group.getAttribute(CHOICE_MARKUP.NAME_ATTR);
    if (!isChoiceToken(name) || !isChoiceToken(answer)) return;
    const items = writesFor(group, name, answer);
    for (const item of items) {
      validateItem(item);
      store.write(reviewId, item);
      options.sync?.recordItem(item, { press: true });
    }
    const stored = items[items.length - 1];
    if (stored === undefined) return;
    counters.presses += 1;
    options.onPress?.(stored);
  }

  return {
    arm,
    bind() {
      const listeners = options.listeners;
      if (bound !== null || doc === null || !listeners) return;
      const capture = { capture: true };
      bound = [
        listeners.registry.on(options.window ?? doc, "pointerdown", onPointerDown, capture, listeners.group),
        listeners.registry.on(doc, "click", onClick, capture, listeners.group)
      ];
    },
    unbind() {
      for (const handle of bound ?? []) handle.off();
      bound = null;
    },
    armedNames: () => armed.map((verdict) => verdict.name),
    refused: () => refused.map(({ name, refusal, detail }) => ({ name, refusal, detail })),
    isDocument: () => isDocument,
    counters
  };
}
