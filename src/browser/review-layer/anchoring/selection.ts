/*
 * read-when: Reading the caret or the selection in the reviewed page, or moving the caret for an undo.
 */

export const BLOCK_TAGS = [
  "P",
  "LI",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "BLOCKQUOTE",
  "TD",
  "TH",
  "DD",
  "DT",
  "FIGCAPTION",
  "PRE",
  "DIV",
  "SECTION",
  "ARTICLE"
] as const;
export type BlockTagName = (typeof BLOCK_TAGS)[number];

const BLOCK_NAMES: ReadonlySet<string> = new Set<string>(BLOCK_TAGS);
const ELEMENT_NODE = 1;

function pageSelection(): Selection | null {
  if (!("window" in globalThis) || !("getSelection" in window)) return null;
  return window.getSelection();
}

function rangedSelection(): Selection | null {
  const selection = pageSelection();
  return selection === null || selection.rangeCount === 0 ? null : selection;
}

function isElement(node: Node): node is Element {
  return node.nodeType === ELEMENT_NODE;
}

export function currentRange(): Range | null {
  return rangedSelection()?.getRangeAt(0) ?? null;
}

export function selectedRange(): Range | null {
  return currentRange()?.cloneRange() ?? null;
}

export function caretNode(): Node | null {
  return currentRange()?.startContainer ?? null;
}

export function caretContainer(): Element | null {
  const node = caretNode();
  if (node === null) return null;
  return isElement(node) ? node : node.parentElement;
}

export function containsCaret(el: Element | null | undefined): boolean {
  if (!el) return false;
  const node = caretNode();
  return node !== null && (el === node || el.contains(node));
}

export function hasSelection(): boolean {
  const selection = rangedSelection();
  return selection !== null && !selection.isCollapsed;
}

export function blockFor(el?: Element | null): Element | null {
  let node: Element | null = el ?? caretContainer();
  while (node !== null && node.nodeType === ELEMENT_NODE) {
    if (BLOCK_NAMES.has(node.tagName)) return node;
    node = node.parentElement;
  }
  return null;
}

export function placeCaretAtStart(el: Element | null | undefined): boolean {
  const selection = pageSelection();
  if (!el || selection === null) return false;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}
