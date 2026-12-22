/*
 * read-when: A page's keyboard shortcut fires while the reviewer types in a Lahe field.
 */

export interface FenceEvent {
  readonly target: EventTarget | null;
  composedPath(): readonly EventTarget[];
  stopPropagation(): void;
}
export interface FenceRoot {
  addEventListener(type: "keydown" | "keyup" | "keypress", handler: (event: FenceEvent) => void): void;
}

const FIELD_TAGS: ReadonlySet<unknown> = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const ELEMENT_NODE = 1;

function isTypingTarget(node: EventTarget | null): boolean {
  if (!node || !("nodeType" in node) || node.nodeType !== ELEMENT_NODE) return false;
  if ("tagName" in node && FIELD_TAGS.has(node.tagName)) return true;
  return "isContentEditable" in node && node.isContentEditable === true;
}

export function fenceTypingKeys(root: FenceRoot): void {
  const stop = (event: FenceEvent): void => {
    if (isTypingTarget(event.composedPath()[0] ?? event.target)) event.stopPropagation();
  };
  root.addEventListener("keydown", stop);
  root.addEventListener("keyup", stop);
  root.addEventListener("keypress", stop);
}
