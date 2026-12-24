/*
 * read-when: Bold or italic does not stick, or leaves a style attribute.
 */

import { EDIT_HOST_ATTR } from "../../../contract/markers.ts";
import { RESET_TAGS, isNotBoldWeight, isNotItalicStyle } from "../../../domain/formatting.ts";
import { FORMAT, formatIntentFor } from "../../../domain/gestures.ts";
import type { FormatCommand, FormatIntent } from "../../../domain/gestures.ts";
import { liveRange, selectFrom } from "./edit-caret.ts";
import type { CaretView } from "./edit-caret.ts";
import { write } from "./write-epoch.ts";

export interface FormatResult {
  readonly command: FormatCommand;
  readonly applied: boolean;
  readonly intent: FormatIntent;
}
export interface EditableHost {
  readonly element: Element;
  readonly before: ReadonlyMap<string, string | null>;
  restore: () => void;
}
export interface CommandPage {
  execCommand(command: string, showUi: boolean, value?: string): boolean;
  queryCommandState(command: string): boolean;
}

export const EDITABLE_ATTRS: Readonly<Record<string, string>> = {
  contenteditable: "true",
  spellcheck: "false",
  autocorrect: "off",
  autocapitalize: "off",
  "data-gramm": "false"
};

const ELEMENT_NODE = 1;
const STYLE_PROPERTY = { bold: "font-weight", italic: "font-style" } as const;
const SAYS_NOT: Readonly<Record<FormatCommand, (value: string) => boolean>> = { bold: isNotBoldWeight, italic: isNotItalicStyle };

export function makeEditable(element: Element, options: { readonly isRunHost: boolean; readonly movedFrom?: EditableHost }): EditableHost {
  const { isRunHost, movedFrom } = options;
  const attributes: Readonly<Record<string, string>> = { ...EDITABLE_ATTRS, ...(isRunHost && { [EDIT_HOST_ATTR]: "true" }) };
  const pagesOwn = (name: string, ours: string): string | null => {
    const worn = element.getAttribute(name);
    return movedFrom && worn === ours ? (movedFrom.before.get(name) ?? null) : worn;
  };
  const before = new Map(Object.entries(attributes).map(([name, ours]) => [name, pagesOwn(name, ours)] as const));
  if (movedFrom && movedFrom.element !== element) movedFrom.restore();
  write("editing.enter", () => {
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  });
  return {
    element,
    before,
    restore: () => {
      write("editing.leave", () => {
        for (const [name, value] of before) {
          if (value === null) element.removeAttribute(name);
          else element.setAttribute(name, value);
        }
      });
    }
  };
}

export function prepareCommands(page: CommandPage): void {
  page.execCommand("styleWithCSS", false, "false");
  page.execCommand("defaultParagraphSeparator", false, "p");
}

function isElement(node: Node): node is Element {
  return node.nodeType === ELEMENT_NODE;
}

function isStyled(element: Element): element is Element & ElementCSSInlineStyle {
  return "style" in element;
}

function saysNot(element: Element, command: FormatCommand): boolean {
  return isStyled(element) && SAYS_NOT[command](element.style.getPropertyValue(STYLE_PROPERTY[command]));
}

function styledNot(scope: Element, command: FormatCommand): readonly Element[] {
  return [...scope.querySelectorAll("[style]")].filter((element) => saysNot(element, command));
}

function selectionIn(scope: Element, view: CaretView): Range | null {
  const range = liveRange(view);
  return range && scope.contains(range.commonAncestorContainer) ? range : null;
}

function deepest(element: Element, edge: "firstChild" | "lastChild"): Node {
  let node: Node = element;
  for (let next = node[edge]; next; next = node[edge]) node = next;
  return node;
}

function lengthOf(node: Node): number {
  return isElement(node) ? node.childNodes.length : (node.nodeValue ?? "").length;
}

function coversWordsOf(range: Range, element: Element): boolean {
  const words = element.ownerDocument.createRange();
  const last = deepest(element, "lastChild");
  words.setStart(deepest(element, "firstChild"), 0);
  words.setEnd(last, lengthOf(last));
  return (
    range.compareBoundaryPoints(range.START_TO_START, words) <= 0 && range.compareBoundaryPoints(range.END_TO_END, words) >= 0
  );
}

function takeBackResets(scope: Element, command: FormatCommand, view: CaretView): boolean {
  const range = selectionIn(scope, view);
  if (!range) return false;
  const covered = [...scope.querySelectorAll(RESET_TAGS[command])].filter((reset) => coversWordsOf(range, reset));
  for (const reset of covered.reverse()) {
    const { parentElement: around } = reset;
    while (reset.firstChild) reset.before(reset.firstChild);
    reset.remove();
    around?.normalize();
  }
  return covered.length > 0;
}

function markReset(styled: Element, command: FormatCommand): Element {
  const reset = styled.ownerDocument.createElement(RESET_TAGS[command]);
  if (isStyled(styled)) styled.style.removeProperty(STYLE_PROPERTY[command]);
  if ((styled.getAttribute("style") ?? "").trim() === "") styled.removeAttribute("style");
  styled.before(reset);
  if (styled.tagName === "SPAN" && styled.attributes.length === 0) {
    reset.append(...styled.childNodes);
    styled.remove();
  } else {
    reset.append(styled);
  }
  return reset;
}

function wrapSelection(scope: Element, command: FormatCommand, view: CaretView): boolean {
  const range = selectionIn(scope, view);
  if (!range || range.collapsed) return false;
  const { commonAncestorContainer: around } = range;
  const holder = isElement(around) ? around : around.parentElement;
  const outer = holder?.closest(RESET_TAGS[command]);
  if (outer && scope.contains(outer)) return false;
  const reset = scope.ownerDocument.createElement(RESET_TAGS[command]);
  reset.append(range.extractContents());
  range.insertNode(reset);
  selectFrom(view, reset, reset);
  return true;
}

function takeOff(page: CommandPage, scope: Element, command: FormatCommand, view: CaretView): boolean {
  const authors = new Set(styledNot(scope, command));
  const didRun = page.execCommand(command, false);
  const resets = styledNot(scope, command)
    .filter((element) => !authors.has(element))
    .map((element) => markReset(element, command));
  const last = resets.at(-1);
  if (last) {
    selectFrom(view, last, last);
    return true;
  }
  return page.queryCommandState(command) ? wrapSelection(scope, command, view) || didRun : didRun;
}

export function writeFormat(view: CaretView, scope: Element, command: FormatCommand): FormatResult {
  const page: CommandPage = view.document;
  const intent = formatIntentFor({ command, active: page.queryCommandState(command) }) ?? FORMAT.APPLY;
  const applied = write("editing.format", () => {
    if (intent === FORMAT.REMOVE) return takeOff(page, scope, command, view);
    return takeBackResets(scope, command, view) || page.execCommand(command, false);
  });
  return { command, applied, intent };
}
