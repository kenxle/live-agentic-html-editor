/*
 * read-when: Changing what a key, a paste or an input method does in an open edit.
 */

import { BLOCK_TYPES, EDGE, ENTER, breakIntentFor, edgeDeleteFor, enterIntentFor } from "../../../domain/gestures.ts";
import { historyIntentFor } from "../../../domain/history-keys.ts";
import type { BlockTag, EnterIntent } from "../../../domain/gestures.ts";
import type { HistoryIntent } from "../../../domain/history-keys.ts";
import { isWritableBlockTag } from "../../../domain/run-blocks.ts";

export interface InputFacts {
  readonly inputType: string;
  readonly isComposing: boolean;
  readonly isInSession: boolean;
  readonly isShiftEnter: boolean;
  readonly spansUnits: boolean;
  readonly isCollapsed: boolean;
  readonly atUnitStart: boolean;
  readonly atUnitEnd: boolean;
  readonly isFirstUnit: boolean;
  readonly isLastUnit: boolean;
}
export type InputDecision =
  | { readonly kind: "browser" }
  | { readonly kind: "typing" }
  | { readonly kind: "refuse" }
  | { readonly kind: "enter"; readonly isLine: boolean }
  | { readonly kind: "delete span" }
  | { readonly kind: "merge"; readonly with: "previous" | "next" }
  | { readonly kind: "type over" }
  | { readonly kind: "insert plain" }
  | { readonly kind: "history"; readonly step: HistoryIntent };
export interface EnterFacts {
  readonly isLine: boolean;
  readonly tag: string;
  readonly atStart: boolean;
  readonly atEnd: boolean;
  readonly isEmpty: boolean;
  readonly isLastItem: boolean;
}
export interface TypeFacts {
  readonly blockTag: string;
  readonly isItem: boolean;
  readonly isLastItem: boolean;
}

const BROWSER: InputDecision = { kind: "browser" };
const TYPING: InputDecision = { kind: "typing" };
const REFUSE: InputDecision = { kind: "refuse" };
const PLAIN_TEXT_INPUTS: ReadonlySet<string> = new Set(["insertFromPaste", "insertFromDrop", "insertFromPasteAsQuotation", "insertFromYank"]);
const TEXT_INPUTS: ReadonlySet<string> = new Set(["insertText", "insertReplacementText"]);
const BROWSER_FORMATS: ReadonlySet<string> = new Set(["formatBold", "formatItalic"]);
const LIST_TAGS: ReadonlySet<string> = new Set(["ul", "ol"]);
const INPUT_METHOD_KEY_CODE = 229;

function edgeKeyOf(inputType: string): "Backspace" | "Delete" | undefined {
  if (inputType.endsWith("Backward")) return "Backspace";
  return inputType.endsWith("Forward") ? "Delete" : undefined;
}

function decideDelete(facts: InputFacts): InputDecision {
  if (facts.spansUnits) return { kind: "delete span" };
  const key = edgeKeyOf(facts.inputType);
  const edge = edgeDeleteFor({
    ...(key && { key }),
    collapsed: facts.isCollapsed,
    atBlockStart: facts.atUnitStart,
    atBlockEnd: facts.atUnitEnd,
    firstBlock: facts.isFirstUnit,
    lastBlock: facts.isLastUnit
  });
  if (edge === EDGE.REFUSE) return REFUSE;
  if (edge === EDGE.MERGE_PREVIOUS) return { kind: "merge", with: "previous" };
  return edge === EDGE.MERGE_NEXT ? { kind: "merge", with: "next" } : TYPING;
}

export function decideInput(facts: InputFacts): InputDecision {
  const { inputType } = facts;
  if (facts.isComposing || inputType === "insertCompositionText") return BROWSER;
  if (!facts.isInSession) return REFUSE;
  const step = historyIntentFor({ inputType, editing: true });
  if (step) return { kind: "history", step };
  const pressed = breakIntentFor({ inputType, shiftKey: facts.isShiftEnter });
  if (pressed) return { kind: "enter", isLine: pressed === "line" };
  if (inputType.startsWith("delete")) return decideDelete(facts);
  if (PLAIN_TEXT_INPUTS.has(inputType)) return { kind: "insert plain" };
  if (inputType.startsWith("format")) return BROWSER_FORMATS.has(inputType) ? BROWSER : REFUSE;
  if (TEXT_INPUTS.has(inputType)) return facts.spansUnits ? { kind: "type over" } : TYPING;
  return inputType.startsWith("insert") ? REFUSE : BROWSER;
}

export function enterFor(facts: EnterFacts): EnterIntent | null {
  const { tag, isLine, atStart, atEnd } = facts;
  const isItem = tag === "li";
  const intent = enterIntentFor({
    shiftKey: isLine,
    atEnd,
    inListItem: isItem,
    itemEmpty: isItem && facts.isEmpty,
    lastItem: isItem && facts.isLastItem,
    runAllowed: true
  });
  return intent === ENTER.SPLIT && atStart && !isWritableBlockTag(tag) ? null : intent;
}

export function growsEdit(intent: EnterIntent): boolean {
  return intent === ENTER.SIBLING || intent === ENTER.SPLIT || intent === ENTER.END_LIST;
}

export function tailTagFor(tag: string): string {
  return isWritableBlockTag(tag) ? tag : "p";
}

export function allowedTypes(facts: TypeFacts): ReadonlySet<BlockTag> {
  const { blockTag, isItem, isLastItem } = facts;
  const types: readonly BlockTag[] = BLOCK_TYPES.map(({ tag }) => tag);
  if (!isWritableBlockTag(blockTag)) return new Set();
  if (!LIST_TAGS.has(blockTag)) return new Set(types);
  return new Set(types.filter((tag) => LIST_TAGS.has(tag) || (tag === "p" && isItem && isLastItem)));
}

export function plainPieces(text: string): readonly (readonly string[])[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((piece) => piece.split("\n"));
}

export function isInputMethodKey(event: { readonly isComposing?: boolean; readonly keyCode?: number }): boolean {
  return event.isComposing === true || event.keyCode === INPUT_METHOD_KEY_CODE;
}
