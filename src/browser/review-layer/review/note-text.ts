/*
 * read-when: Line breaks are lost or doubled in a card's note, or its caret jumps.
 */

const ELEMENT = 1;
const TEXT = 3;

function isElement(node: Node): node is Element {
  return node.nodeType === ELEMENT;
}

export function plainTextOf(node: Node | null | undefined): string {
  if (!node) return "";
  let words = "";
  for (const child of node.childNodes) {
    if (child.nodeType === TEXT) {
      words += child.nodeValue ?? "";
    } else if (isElement(child)) {
      if (child.tagName.toUpperCase() === "BR") {
        words += "\n";
      } else {
        if (words && !words.endsWith("\n")) words += "\n";
        words += plainTextOf(child);
      }
    }
  }
  return words;
}

export function caretToEnd(node: HTMLElement, view: Window): void {
  const selection = view.getSelection();
  if (!selection) return;
  const range = node.ownerDocument.createRange();
  range.selectNodeContents(node);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function editableValue(page: Document): "plaintext-only" | "true" {
  const probe = page.createElement("div");
  try {
    probe.setAttribute("contenteditable", "plaintext-only");
    return probe.contentEditable === "plaintext-only" ? "plaintext-only" : "true";
  } catch {
    return "true";
  }
}
