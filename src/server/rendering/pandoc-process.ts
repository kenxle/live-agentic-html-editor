/*
 * read-when: Changing how a pandoc process is run, limited or queued, or which endings count as slow and which as failed.
 */

import childProcess from "node:child_process";
import type { ChildProcess } from "node:child_process";
import os from "node:os";

export const TIMEOUT_MS = 120000;
export const COMMAND_TIMEOUT_MS = 15000;
export const REST_MS = 60000;

const MAX_RUNNING = 2;
const MAX_OUTPUT = 32 * 1024 * 1024;
const NO_ROOM: readonly string[] = ["EAGAIN", "EMFILE", "ENFILE", "ENOMEM"];
const TOO_MUCH_OUTPUT: readonly string[] = ["ENOBUFS", "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"];
const PASSED_ON: readonly string[] = ["SYSTEMROOT", "SystemRoot", "TEMP", "TMP", "TMPDIR"];

export class PandocPendingError extends Error {
  readonly pending = true;
  readonly stalled: boolean;
  readonly ready: Promise<void>;
  constructor(ready: Promise<void>, stalled: boolean) {
    super(
      stalled
        ? "pandoc did not finish in time, which a heavily loaded machine can cause; try again"
        : "pandoc is still running"
    );
    this.stalled = stalled;
    this.ready = ready;
  }
}

export type ProcessEnd =
  | { readonly end: "answered"; readonly stdout: string }
  | { readonly end: "failed"; readonly detail: string }
  | { readonly end: "slow"; readonly started: boolean }
  | { readonly end: "gone" };

export interface RunOptions {
  readonly input?: string | undefined;
  readonly timeoutMs?: number | undefined;
}

interface Ending {
  readonly status: number | null;
  readonly signal: string | null;
  readonly code: string | null;
  readonly unreadInput: boolean;
  readonly stdout: string;
  readonly stderr: string;
}

const NOTHING: Ending = { status: null, signal: null, code: null, unreadInput: false, stdout: "", stderr: "" };

function judge(ending: Ending): ProcessEnd {
  const { status, signal, code } = ending;
  if (code === "ENOENT") return { end: "gone" };
  if (code === "ETIMEDOUT") return { end: "slow", started: true };
  if (code !== null && NO_ROOM.includes(code)) return { end: "slow", started: false };
  if (code !== null && TOO_MUCH_OUTPUT.includes(code)) return { end: "failed", detail: "its output is larger than 32 MB" };
  if (signal === "SIGKILL" || signal === "SIGTERM") return { end: "slow", started: true };
  if (code !== null) return { end: "failed", detail: code };
  if (status === 0) {
    return ending.unreadInput ? { end: "failed", detail: "EPIPE" } : { end: "answered", stdout: ending.stdout };
  }
  const said = ending.stderr.split(/\r?\n/).find((line) => line !== "");
  return { end: "failed", detail: (said ?? "exit " + String(status ?? signal)).slice(0, 200) };
}

function codeOf(error: unknown): string {
  if (error instanceof Error && "code" in error && typeof error.code === "string") return error.code;
  return error instanceof Error ? error.message : String(error);
}

function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { HOME: os.homedir(), LANG: "C.UTF-8" };
  for (const name of PASSED_ON) {
    const value = process.env[name];
    if (value !== undefined && value !== "") env[name] = value;
  }
  return env;
}

function processOptions(timeoutMs: number): {
  readonly encoding: "utf8";
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly timeout: number;
  readonly killSignal: "SIGKILL";
  readonly maxBuffer: number;
  readonly windowsHide: true;
} {
  return {
    encoding: "utf8",
    cwd: os.tmpdir(),
    env: childEnv(),
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    maxBuffer: MAX_OUTPUT,
    windowsHide: true
  };
}

function hasInput(options: RunOptions): boolean {
  return options.input !== undefined && options.input !== "";
}

export function runAndWait(file: string, args: readonly string[], options: RunOptions): ProcessEnd {
  const result = childProcess.spawnSync(file, args, {
    ...processOptions(options.timeoutMs ?? COMMAND_TIMEOUT_MS),
    input: options.input ?? ""
  });
  const code = result.error === undefined ? null : codeOf(result.error);
  const unreadInput = code === "EPIPE" && hasInput(options);
  return judge({
    status: result.status,
    signal: result.signal,
    code: code === "EPIPE" ? null : code,
    unreadInput,
    stdout: result.stdout,
    stderr: result.stderr
  });
}

const waiting: (() => void)[] = [];
const running = new Set<ChildProcess>();

function startNext(): void {
  while (running.size < MAX_RUNNING) {
    const start = waiting.shift();
    if (start === undefined) return;
    start();
  }
}

export function runBeside(file: string, args: readonly string[], options: RunOptions): Promise<ProcessEnd> {
  return new Promise((resolve) => {
    waiting.push(() => {
      let unreadInput = false;
      try {
        const child = childProcess.execFile(
          file,
          args,
          processOptions(options.timeoutMs ?? TIMEOUT_MS),
          (error, stdout, stderr) => {
            running.delete(child);
            startNext();
            const exit = error === null ? 0 : typeof error.code === "number" ? error.code : null;
            resolve(
              judge({
                status: exit,
                signal: error?.signal ?? null,
                code: error !== null && typeof error.code === "string" ? error.code : null,
                unreadInput,
                stdout,
                stderr
              })
            );
          }
        );
        running.add(child);
        child.stdin
          ?.on("error", () => {
            unreadInput = hasInput(options);
          })
          .end(options.input ?? "");
      } catch (error) {
        resolve(judge({ ...NOTHING, code: codeOf(error) }));
      }
    });
    startNext();
  });
}

process.on("exit", () => {
  for (const child of running) child.kill("SIGKILL");
});
