/*
 * read-when: Changing how a wake is handed to Codex, or how long Codex may take.
 */

import childProcess from "node:child_process";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const QUEUE_LIMIT_MS = 60000;

const CHECK_LIMIT_MS = 20000;
const FIRST_PAUSE_MS = 15000;
const LONGEST_PAUSE_MS = 300000;
const OUTPUT_KEPT = 65536;

export type Queued =
  | { readonly state: "taken" }
  | { readonly state: "refused"; readonly why: string }
  | { readonly state: "cannot-tell"; readonly why: string };

type Ran =
  | { readonly state: "ended"; readonly code: number; readonly out: string; readonly err: string }
  | { readonly state: "not-started"; readonly why: string }
  | { readonly state: "cut-off"; readonly why: string };

function kept(text: string, more: unknown): string {
  return (text + String(more)).slice(0, OUTPUT_KEPT);
}

function runCodex(args: readonly string[], env: NodeJS.ProcessEnv, limitMs: number): Promise<Ran> {
  return new Promise((resolve) => {
    const child = childProcess.spawn("codex", args, { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let out = "";
    let err = "";
    const finish = (ran: Ran): void => {
      clearTimeout(timer);
      resolve(ran);
    };
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      finish({ state: "cut-off", why: "no answer within " + String(limitMs / 1000) + " seconds" });
    }, limitMs);
    child.stdout.on("data", (more) => {
      out = kept(out, more);
    });
    child.stderr.on("data", (more) => {
      err = kept(err, more);
    });
    child.once("error", (error) => {
      finish({ state: "not-started", why: error.message });
    });
    child.once("close", (code, signal) => {
      if (code === null) finish({ state: "cut-off", why: "it was ended by " + String(signal) });
      else finish({ state: "ended", code, out, err });
    });
  });
}

export async function canQueue(env: NodeJS.ProcessEnv, limitMs: number = CHECK_LIMIT_MS): Promise<string | null> {
  const ran = await runCodex(["queue", "--help"], env, limitMs);
  if (ran.state === "not-started") return ran.why;
  if (ran.state === "cut-off") return "codex queue --help timed out: " + ran.why;
  if (ran.code !== 0) return ["Command failed: codex queue --help", ran.err.trim()].join("\n").trim();
  if (ran.out.includes("--thread") && ran.out.includes("--message")) return null;
  return "this Codex CLI does not support codex queue";
}

export function probeDaemon(env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const home = env["CODEX_HOME"] ?? "";
    const folder = home === "" ? path.join(os.homedir(), ".codex") : home;
    const socket = net.createConnection(path.join(folder, "app-server-control", "app-server-control.sock"));
    const timer = setTimeout(() => {
      socket.destroy(new Error("Codex connection timed out"));
    }, CHECK_LIMIT_MS);
    socket.once("error", reject);
    socket.once("connect", () => {
      resolve();
      socket.destroy();
    });
    socket.once("close", () => {
      clearTimeout(timer);
    });
  });
}

export async function queueWake(
  thread: string,
  message: string,
  env: NodeJS.ProcessEnv,
  limitMs: number = QUEUE_LIMIT_MS
): Promise<Queued> {
  const ran = await runCodex(["queue", "--remote", "unix://", "--thread", thread, "--message", message], env, limitMs);
  if (ran.state === "cut-off") return { state: "cannot-tell", why: ran.why };
  if (ran.state === "not-started") return { state: "refused", why: ran.why };
  if (ran.code === 0) return { state: "taken" };
  return { state: "refused", why: ran.err.trim() || "codex queue ended with code " + String(ran.code) };
}

export interface Attempts {
  isDue(nowMs: number): boolean;
  note(answer: Queued, nowMs: number): void;
}

export function createAttempts(): Attempts {
  let refusals = 0;
  let nextAtMs = 0;
  return {
    isDue: (nowMs) => nowMs >= nextAtMs,
    note(answer, nowMs) {
      refusals = answer.state === "refused" ? refusals + 1 : 0;
      const pauseMs = answer.state === "refused" ? Math.min(LONGEST_PAUSE_MS, FIRST_PAUSE_MS * 2 ** (refusals - 1)) : LONGEST_PAUSE_MS;
      nextAtMs = nowMs + pauseMs;
    }
  };
}
