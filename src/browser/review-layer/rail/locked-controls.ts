/*
 * read-when: Changing what a second window sees in place of a working text field.
 */

export interface LockControl {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  readonly value?: string;
  readOnly?: boolean;
}
export interface PressedKey {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
}

const LOCKED_ATTR = "data-lahe-locked";
const PLACEHOLDER_KEPT = "data-lahe-placeholder";
const LOCKED_PLACEHOLDER = "Open in another window";
const LOCKED_TIP = "This review is open in another window. Press “Review here instead” in the panel above to work here.";
const TYPING_KEYS: ReadonlySet<string> = new Set(["Enter", "Backspace", "Delete"]);

export function isLocked(control: Pick<LockControl, "getAttribute"> | null | undefined): boolean {
  return control?.getAttribute(LOCKED_ATTR) === "true";
}

export function setLocked(control: LockControl | null | undefined, locked: boolean): void {
  if (!control) return;
  const was = isLocked(control);
  const isField = "readOnly" in control && typeof control.value === "string";
  if (locked && !was) {
    control.setAttribute(LOCKED_ATTR, "true");
    control.setAttribute("aria-disabled", "true");
    if (!isField) return;
    control.setAttribute("title", LOCKED_TIP);
    control.setAttribute(PLACEHOLDER_KEPT, control.getAttribute("placeholder") ?? "");
    control.setAttribute("placeholder", LOCKED_PLACEHOLDER);
    control.readOnly = true;
  } else if (!locked && was) {
    control.removeAttribute(LOCKED_ATTR);
    control.removeAttribute("aria-disabled");
    if (!isField) return;
    control.removeAttribute("title");
    control.setAttribute("placeholder", control.getAttribute(PLACEHOLDER_KEPT) ?? "");
    control.removeAttribute(PLACEHOLDER_KEPT);
    control.readOnly = false;
  }
}

export function isTypingKey(event: PressedKey): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  return event.key.length === 1 || TYPING_KEYS.has(event.key);
}
