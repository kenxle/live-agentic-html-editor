/*
 * read-when: Copying something from the rail.
 */

export interface ClipboardPort {
  writeText(text: string): Promise<void>;
}
export interface CopyResult {
  readonly ok: boolean;
  readonly text: string;
  readonly error?: string;
}

export function copyText(clipboard: ClipboardPort | null, text: string): Promise<CopyResult> {
  const write = clipboard
    ? Promise.resolve().then(() => clipboard.writeText(text))
    : Promise.reject(new Error("this browser gave the page no clipboard to write to"));
  return write.then(
    () => ({ ok: true, text }),
    (error: unknown) => ({ ok: false, text, error: error instanceof Error ? error.message : String(error) })
  );
}

function isClipboard(value: unknown): value is ClipboardPort {
  return typeof value === "object" && value !== null && "writeText" in value && typeof value.writeText === "function";
}

export function pageClipboard(doc: Document | null): ClipboardPort | null {
  const view = doc?.defaultView;
  const clipboard: unknown = view ? Reflect.get(view.navigator, "clipboard") : null;
  return isClipboard(clipboard) ? clipboard : null;
}
