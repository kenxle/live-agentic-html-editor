/*
 * read-when: Adding a command, or changing what every command is given to print with.
 */

import { stateDir } from "../../server/store/state-dir.ts";

export interface RunOptions {
  readonly stdout?: ((text: string) => void) | undefined;
  readonly stderr?: ((text: string) => void) | undefined;
  readonly now?: number | undefined;
  readonly stateDir?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}
export interface Streams {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}
export interface Command {
  readonly USAGE: string;
  run(argv: readonly string[], options?: RunOptions): Promise<number>;
}
export type StateDir = { readonly ok: true; readonly dir: string } | { readonly ok: false; readonly why: string };

export function streamsOf(options: RunOptions = {}): Streams {
  return {
    out:
      options.stdout ??
      ((text) => {
        process.stdout.write(text);
      }),
    err:
      options.stderr ??
      ((text) => {
        process.stderr.write(text);
      })
  };
}

export function stateDirFrom(flag: string | null | undefined, options: RunOptions = {}): StateDir {
  try {
    if (flag !== null && flag !== undefined && flag !== "") return { ok: true, dir: stateDir({ dir: flag }) };
    return { ok: true, dir: options.stateDir ?? stateDir() };
  } catch (error) {
    return { ok: false, why: error instanceof Error ? error.message : String(error) };
  }
}
