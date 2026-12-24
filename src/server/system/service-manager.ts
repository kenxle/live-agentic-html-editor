/*
 * read-when: Changing how Lahe runs launchctl, systemctl or schtasks, how a login item is loaded, or how long a start waits for the server.
 */

import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { JsonObject } from "../../contract/json-object.ts";
import { installedView, reinstallReason } from "./install-record.ts";
import type { InstalledView } from "./install-record.ts";
import { describe, isInstalledText, knownLabel, LOG_FILE, startCommands } from "./login-item.ts";
import type { Command, Label, LoginItem } from "./login-item.ts";
import { refuseWhileStopped } from "./stop-hold.ts";

export interface CommandResult {
  readonly status: number | null;
  readonly output: string;
}

export type CommandRunner = (command: string, args: readonly string[]) => CommandResult | Promise<CommandResult>;

export type RunResult =
  | { readonly ok: true; readonly failed: null }
  | { readonly ok: false; readonly failed: string; readonly notLoaded: boolean };

export const START_WAIT_MS = 40000;

const COMMAND_LIMIT_MS = 120000;
const PROBE_EVERY_MS = 100;
const PROBE_GRACE_MS = 1000;
const FORGET_ASKS = 64;
const FORGET_FIRST_WAIT_MS = 100;
const FORGET_LONGEST_WAIT_MS = 1000;
const BOOTSTRAP_RETRY_WAITS_MS: readonly number[] = [1000, 2000, 4000];
const BOOTSTRAP_BUSY_STATUSES: readonly number[] = [5, 37];

export interface LoadOptions {
  readonly runner?: CommandRunner | undefined;
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
}

export interface StartOptions extends LoadOptions {
  readonly waitMs?: number | undefined;
  readonly home?: string | undefined;
  readonly uid?: number | undefined;
}

export function runnerTimeoutMs(command: string): number {
  return command === "sudo" ? 0 : COMMAND_LIMIT_MS;
}

export function defaultRunner(command: string, args: readonly string[]): CommandResult {
  const limit = runnerTimeoutMs(command);
  const result = childProcess.spawnSync(command, args, {
    encoding: "utf8",
    windowsHide: true,
    ...(limit > 0 ? { timeout: limit } : {})
  });
  if (result.error !== undefined) return { status: -1, output: result.error.message };
  return { status: result.status, output: result.stdout + result.stderr };
}

function isNotLoaded(result: CommandResult): boolean {
  return result.status === 113 || /could not find service/i.test(result.output);
}

function answerOf(command: Command, result: CommandResult): RunResult {
  if (result.status === 0) return { ok: true, failed: null };
  const said = result.output === "" ? "" : ": " + result.output.trim().slice(0, 400);
  return {
    ok: false,
    failed: command.join(" ") + " exited " + String(result.status) + said,
    notLoaded: isNotLoaded(result)
  };
}

function run(command: Command, runner: CommandRunner): CommandResult | Promise<CommandResult> {
  const [program, ...args] = command;
  return runner(program, args);
}

export async function runCommands(commands: readonly Command[], runner: CommandRunner = defaultRunner): Promise<RunResult> {
  for (const command of commands) {
    const answer = answerOf(command, await run(command, runner));
    if (!answer.ok) return answer;
  }
  return { ok: true, failed: null };
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function loadItem(item: LoginItem, options: LoadOptions = {}): Promise<RunResult> {
  const runner = options.runner ?? defaultRunner;
  if (item.system !== "macos") return runCommands(item.load, runner);
  const wait = options.wait ?? pause;
  const target = item.domain + "/" + item.label;

  await run(["launchctl", "bootout", target], runner);

  let forgetWait = FORGET_FIRST_WAIT_MS;
  for (let ask = 1; ask <= FORGET_ASKS; ask += 1) {
    if (isNotLoaded(await run(["launchctl", "print", target], runner))) break;
    if (ask === FORGET_ASKS) break;
    await wait(forgetWait);
    forgetWait = Math.min(forgetWait * 2, FORGET_LONGEST_WAIT_MS);
  }

  const bootstrap: Command = ["launchctl", "bootstrap", item.domain, item.path];
  let result = await run(bootstrap, runner);
  for (const retryWait of BOOTSTRAP_RETRY_WAITS_MS) {
    if (result.status === null || !BOOTSTRAP_BUSY_STATUSES.includes(result.status)) break;
    await wait(retryWait);
    result = await run(bootstrap, runner);
  }
  return answerOf(bootstrap, result);
}

function installedItem(view: InstalledView, home: string, label: Label, uid: number): LoginItem | null {
  const { node, entry, port, stateDir } = view;
  if (node === null || node === "" || entry === null || entry === "" || stateDir === null || stateDir === "") return null;
  if (port === null) return null;
  const item = describe({ system: "macos", home, label, uid, node, entry, port, stateDir });
  try {
    return isInstalledText(item, fs.readFileSync(item.path, "utf8")) ? item : null;
  } catch {
    return null;
  }
}

function didNotStart(record: JsonObject, waitMs: number | null, failed: string | null, more: string | null): string {
  return (
    "the login item " +
    String(record["label"]) +
    " did not start the helper on 127.0.0.1:" +
    String(record["port"]) +
    (waitMs === null ? "" : " within " + String(Math.round(waitMs / 1000)) + " seconds") +
    (failed === null ? "" : " (" + failed + ")") +
    (more === null ? "" : "; " + more)
  );
}

async function answeredWithin(probe: Promise<unknown>, ms: number): Promise<unknown> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, ms);
  });
  try {
    return await Promise.race([probe, late]);
  } finally {
    clearTimeout(timer);
  }
}

export async function startThroughItem(
  record: JsonObject,
  isUp: () => Promise<unknown>,
  options: StartOptions = {}
): Promise<void> {
  const waitMs = options.waitMs ?? START_WAIT_MS;
  const view = installedView(record);
  if (view.stateDir !== null) refuseWhileStopped(view.stateDir);
  const uid = options.uid ?? view.uid ?? process.getuid?.() ?? 0;
  const commands = startCommands({ system: String(record["system"]), label: record["label"], uid });
  let ran = await runCommands(commands, options.runner);
  if (!ran.ok && view.system === "macos" && ran.notLoaded) {
    const label = knownLabel(record["label"]);
    const home = options.home ?? os.homedir();
    const item = installedItem(view, home, label, uid);
    if (item === null) {
      const plist = path.join(home, "Library", "LaunchAgents", label + ".plist");
      throw new Error(
        didNotStart(
          record,
          null,
          ran.failed,
          "it is not loaded, and " +
            plist +
            " is not what `lahe install` writes for this install, so it was not loaded; run `lahe install` to write it again"
        )
      );
    }
    const loaded = await loadItem(item, options);
    ran = loaded.ok ? await runCommands(commands, options.runner) : loaded;
  }
  const deadline = Date.now() + waitMs;
  for (;;) {
    const answer = await answeredWithin(isUp(), Math.max(0, deadline - Date.now()) + PROBE_GRACE_MS);
    if (answer !== null && answer !== undefined && answer !== false) return;
    if (Date.now() >= deadline) break;
    await pause(PROBE_EVERY_MS);
  }
  throw new Error(
    didNotStart(record, waitMs, ran.failed, reinstallReason(record)) +
      (view.stateDir === null || view.stateDir === "" ? "" : ". Its log is " + path.join(view.stateDir, LOG_FILE)) +
      ". It may still be starting: run the same command again" +
      ". `lahe uninstall` goes back to starting the helper on demand."
  );
}
