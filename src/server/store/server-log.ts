/*
 * read-when: Changing what helper.log holds, how a logged value is escaped, or how often one note is repeated.
 */

import { appendLine, ensureDir, serverLogPath } from "./state-dir.ts";

export const LOG_NOTE_CAP = 256;
export const REFUSAL_REPEATS = 8;

const LINE_MAX = 4000;
const CONTROL = /\p{Cc}/gu;

export interface ServerLog {
  serverLog(line: string): void;
}

export interface ServerLogOptions {
  readonly dir: string;
  readonly onLine?: ((line: string) => void) | undefined;
}

export type WriteServerLine = (line: unknown, at?: number) => string;

export interface NoteOnce {
  say(key: string, line: string): void;
}

export function visible(line: unknown): string {
  const text = String(line).replace(CONTROL, (ch) => "\\x" + ch.charCodeAt(0).toString(16).padStart(2, "0"));
  return text.length > LINE_MAX ? text.slice(0, LINE_MAX) + " [log line truncated]" : text;
}

export function createServerLog(options: ServerLogOptions): WriteServerLine {
  return (line, at) => {
    const when = at !== undefined && Number.isFinite(at) ? new Date(at) : new Date();
    const stamped = when.toISOString() + " " + visible(line) + "\n";
    ensureDir(options.dir);
    appendLine(serverLogPath(options.dir), stamped);
    options.onLine?.(stamped);
    return stamped;
  };
}

export function createNoteOnce(
  log: ServerLog | null,
  fullLine: string,
  options: { readonly repeats?: number | undefined } = {}
): NoteOnce {
  const asked = options.repeats;
  const repeats = asked !== undefined && Number.isInteger(asked) && asked > 0 ? asked : 1;
  const said = new Map<string, number>();
  let full = false;

  function write(line: string): void {
    try {
      log?.serverLog(line);
    } catch {
      return;
    }
  }

  return {
    say(key, line) {
      if (full) return;
      const count = said.get(key) ?? 0;
      if (count >= repeats) return;
      if (count === 0 && said.size >= LOG_NOTE_CAP) {
        full = true;
        write(fullLine);
        return;
      }
      said.set(key, count + 1);
      write(line);
    }
  };
}
