/*
 * read-when: Changing how the Library copies text to the clipboard, or when its Copy button does nothing.
 */

export interface CopyField {
  value: string;
  readonly style: { position: string; top: string; left: string; opacity: string };
  setAttribute(name: string, value: string): void;
  focus(options: { readonly preventScroll: boolean }): void;
  select(): void;
  setSelectionRange(start: number, end: number): void;
  remove(): void;
}

export interface CopyDocument<F extends CopyField> {
  readonly body: { appendChild(field: F): unknown } | null;
  readonly activeElement: object | null;
  createElement(tag: "textarea"): F;
  execCommand(name: string): boolean;
}

export interface CopyPlace<F extends CopyField = HTMLTextAreaElement> {
  readonly clipboard: Pick<Clipboard, "writeText"> | undefined;
  readonly document: CopyDocument<F> | null;
}

function focusAgain(target: object | null): void {
  if (target === null || !("focus" in target) || typeof target.focus !== "function") return;
  try {
    Reflect.apply(target.focus, target, [{ preventScroll: true }]);
  } catch {
    return;
  }
}

function copyViaField<F extends CopyField>(document: CopyDocument<F> | null, text: string): boolean {
  const body = document?.body;
  if (!document || !body) return false;
  const before = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.setAttribute("aria-hidden", "true");
  field.setAttribute("tabindex", "-1");
  Object.assign(field.style, { position: "fixed", top: "0", left: "-9999px", opacity: "0" });
  body.appendChild(field);
  let copied = false;
  try {
    field.focus({ preventScroll: true });
    field.select();
    field.setSelectionRange(0, text.length);
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  field.remove();
  focusAgain(before);
  return copied;
}

export function copyText<F extends CopyField>(text: string, place: CopyPlace<F>): Promise<boolean> {
  const { clipboard, document } = place;
  if (clipboard === undefined) return Promise.resolve(copyViaField(document, text));
  let written: Promise<void>;
  try {
    written = clipboard.writeText(text);
  } catch {
    return Promise.resolve(copyViaField(document, text));
  }
  return written.then(
    () => true,
    () => copyViaField(document, text)
  );
}
