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
