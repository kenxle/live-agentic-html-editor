/*
 * read-when: A click on a card does nothing, or does something it should not.
 */

export interface PressPoint {
  readonly clientX: number;
  readonly clientY: number;
}

const CONTROLS: ReadonlySet<string> = new Set(["button", "a", "input", "textarea", "select", "option", "label", "summary"]);
export const NO_JUMP_ATTR = "data-lahe-no-jump";
const SLOP = 4;

interface Selecting {
  getSelection(): Selection | null;
}

function isElement(node: unknown): node is Element {
  return typeof node === "object" && node !== null && "nodeType" in node && node.nodeType === 1;
}

function isSelecting(root: object | null): root is Selecting {
  return root !== null && "getSelection" in root && typeof root.getSelection === "function";
}

function isControl(element: Element): boolean {
  if (CONTROLS.has(element.tagName.toLowerCase()) || element.hasAttribute(NO_JUMP_ATTR)) return true;
  return "isContentEditable" in element && element.isContentEditable === true;
}

function onControl(target: unknown, card: Element): boolean {
  for (let at = target; isElement(at) && at !== card; at = at.parentNode) if (isControl(at)) return true;
  return false;
}

function dragged(from: PressPoint | null, to: PressPoint): boolean {
  return from !== null && Math.abs(to.clientX - from.clientX) + Math.abs(to.clientY - from.clientY) > SLOP;
}

function holdsSelection(card: Element): boolean {
  return [card.getRootNode(), card.ownerDocument.defaultView].some((root) => {
    const selection = isSelecting(root) ? root.getSelection() : null;
    if (!selection || selection.isCollapsed || selection.toString().trim() === "") return false;
    return card.contains(selection.anchorNode);
  });
}

export function isPressOnCard(click: MouseEvent, pressedAt: PressPoint | null, card: Element): boolean {
  return !onControl(click.target, card) && !dragged(pressedAt, click) && !holdsSelection(card);
}
