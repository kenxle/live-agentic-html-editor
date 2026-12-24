/*
 * read-when: Changing how the server asks whether anything holds a session's wake feed open.
 */

import childProcess from "node:child_process";

export type WatchAnswer = boolean | null;

export type ProbeResult =
  | { readonly listening: boolean; readonly supported: true }
  | { readonly listening: null; readonly supported: boolean };

export type Probe = (file: string) => Promise<ProbeResult>;

export interface WatchersOptions {
  readonly ttlMs?: number;
  readonly probe?: Probe;
  readonly now?: () => number;
}

export interface Watchers {
  listening(file: string): WatchAnswer;
  refresh(file: string): Promise<WatchAnswer>;
  unsupported(): boolean;
}

const DEFAULT_TTL_MS = 15000;
const CANNOT_TELL_TTLS = 4;
const PROBE_TIMEOUT_MS = 15000;

interface Entry {
  answer: WatchAnswer;
  at: number | null;
  inFlight: Promise<WatchAnswer> | null;
}

function otherPids(stdout: string): number[] {
  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[0-9]+$/.test(line))
    .map(Number)
    .filter((pid) => pid !== process.pid);
}

function failedProbe(error: unknown): ProbeResult {
  if (error instanceof Error && "code" in error) {
    if (error.code === "ENOENT") return { listening: null, supported: false };
    const killed = "killed" in error && error.killed === true;
    if (error.code === 1 && !killed) return { listening: false, supported: true };
  }
  return { listening: null, supported: true };
}

function lsofProbe(file: string): Promise<ProbeResult> {
  return new Promise((resolve) => {
    try {
      childProcess.execFile(
        "lsof",
        ["-t", "--", file],
        { timeout: PROBE_TIMEOUT_MS, windowsHide: true },
        (error, stdout) => {
          if (otherPids(stdout).length > 0) resolve({ listening: true, supported: true });
          else if (error === null) resolve({ listening: false, supported: true });
          else resolve(failedProbe(error));
        }
      );
    } catch (error) {
      resolve(failedProbe(error));
    }
  });
}

export function createWatchers(options: WatchersOptions = {}): Watchers {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const now = options.now ?? Date.now;
  const probe = options.probe ?? lsofProbe;
  const cache = new Map<string, Entry>();
  let unsupported = false;

  function entryFor(file: string): Entry {
    const found = cache.get(file);
    if (found !== undefined) return found;
    const fresh: Entry = { answer: null, at: null, inFlight: null };
    cache.set(file, fresh);
    return fresh;
  }

  function settle(entry: Entry, answer: WatchAnswer): WatchAnswer {
    entry.answer = answer;
    entry.at = now();
    entry.inFlight = null;
    return answer;
  }

  function refresh(file: string): Promise<WatchAnswer> {
    const entry = entryFor(file);
    if (unsupported) return Promise.resolve(entry.answer);
    entry.inFlight ??= Promise.resolve()
      .then(() => probe(file))
      .then(
        (result) => {
          if (!result.supported) unsupported = true;
          return settle(entry, result.listening);
        },
        () => settle(entry, null)
      );
    return entry.inFlight;
  }

  function listening(file: string): WatchAnswer {
    if (file === "" || unsupported) return null;
    const entry = entryFor(file);
    const restMs = entry.answer === null ? ttlMs * CANNOT_TELL_TTLS : ttlMs;
    if (entry.at === null || now() - entry.at >= restMs) void refresh(file);
    return entry.answer;
  }

  return { listening, refresh, unsupported: () => unsupported };
}
