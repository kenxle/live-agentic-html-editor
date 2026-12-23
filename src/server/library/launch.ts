/*
 * read-when: Changing how the Library starts a new agent in a Terminal window, or when Launch does nothing.
 */

import childProcess from "node:child_process";
import type { SpawnOptions } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isSafeId } from "../../contract/safe-id.ts";
import { ensureDir, resolveWithin, writeAtomic } from "../store/state-dir.ts";

const LAUNCH_DIR = "launches";
const NO_REPLY_IN_TIME = "(-1712)";

const SCRIPT_WITH_FOLDER: readonly string[] = [
  "on run argv",
  "set msg to read (POSIX file (item 2 of argv)) as «class utf8»",
  "set dir to paragraph 1 of (read (POSIX file (item 3 of argv)) as «class utf8»)",
  'tell application "Terminal"',
  "activate",
  'do script "cd " & (quoted form of dir) & " && " & (quoted form of (item 1 of argv)) & " " & (quoted form of msg)',
  "end tell",
  "end run"
];
const SCRIPT_NO_FOLDER: readonly string[] = [
  "on run argv",
  "set msg to read (POSIX file (item 2 of argv)) as «class utf8»",
  'tell application "Terminal"',
  "activate",
  'do script (quoted form of (item 1 of argv)) & " " & (quoted form of msg)',
  "end tell",
  "end run"
];

export type LaunchHost = "claude" | "codex";

export interface Launched {
  readonly ok: boolean;
  readonly text: string;
}

export interface LaunchProcess {
  readonly stderr: { on(event: "data", listener: (chunk: unknown) => void): unknown } | null;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "close", listener: (code: number | null) => void): unknown;
}

export type StartProcess = (command: string, args: readonly string[], options: SpawnOptions) => LaunchProcess;

export interface LauncherOptions {
  readonly dir: string;
  readonly platform?: string | undefined;
  readonly host?: string | undefined;
  readonly spawn?: StartProcess | undefined;
  readonly enabled?: boolean | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

export interface Launcher {
  available(): boolean;
  describe(): { readonly direct: boolean; readonly host: LaunchHost };
  launch(request: { readonly id: string }, handoff: string, folder: string | null): Promise<Launched>;
}

function underTmp(dir: string): boolean {
  const tmp = os.tmpdir();
  const roots = [path.resolve(tmp)];
  try {
    roots.push(fs.realpathSync(tmp));
  } catch {
    roots.push(tmp);
  }
  let real = path.resolve(dir);
  try {
    real = fs.realpathSync(dir);
  } catch {
    real = path.resolve(dir);
  }
  return roots.some((root) => real === root || real.startsWith(root + path.sep));
}

function failed(why: string): Launched {
  return { ok: false, text: "Couldn't open a Terminal window: " + why };
}

function opened(host: LaunchHost, folder: string | null): Launched {
  const where = folder === null ? " It started in its default folder, since this document has no project folder on record." : "";
  return { ok: true, text: "Launched " + host + " in a new Terminal window." + where };
}

function unanswered(host: LaunchHost): Launched {
  const text = "Asked Terminal to open " + host + ", and it has not answered yet. Look for the new window before you launch again.";
  return { ok: true, text };
}

function why(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writtenFiles(dir: string, id: string, handoff: string, folder: string | null): string[] {
  ensureDir(resolveWithin(dir, [LAUNCH_DIR]));
  const written = (suffix: string, text: string) => writeAtomic(resolveWithin(dir, [LAUNCH_DIR, id + suffix]), text);
  const handoffFile = written(".handoff.txt", handoff);
  return folder === null ? [handoffFile] : [handoffFile, written(".folder.txt", folder + "\n")];
}

export function createLauncher(options: LauncherOptions): Launcher {
  const { dir } = options;
  const platform = options.platform ?? process.platform;
  const host: LaunchHost = (options.host ?? process.env["LAHE_LAUNCH_HOST"]) === "codex" ? "codex" : "claude";
  const spawn: StartProcess = options.spawn ?? ((command, args, spawnOptions) => childProcess.spawn(command, args, spawnOptions));
  const log = options.log ?? (() => undefined);
  const enabled =
    options.enabled === true ||
    (options.enabled !== false && process.env["LAHE_DIRECT_LAUNCH"] !== "off" && !underTmp(dir));

  function available(): boolean {
    return enabled && platform === "darwin";
  }

  function run(id: string, args: readonly string[], folder: string | null): Promise<Launched> {
    return new Promise((resolve) => {
      let child: LaunchProcess;
      try {
        child = spawn("osascript", args, { stdio: ["ignore", "ignore", "pipe"], shell: false });
      } catch (error) {
        resolve(failed(why(error)));
        return;
      }
      let stderr = "";
      child.stderr?.on("data", (chunk) => {
        stderr += String(chunk);
      });
      child.on("error", (error) => {
        resolve(failed(error.message));
      });
      child.on("close", (code) => {
        const where = folder === null ? " in its default folder" : " in " + folder;
        if (code === 0) {
          log("catalog launch " + id + ": opened " + host + where);
          resolve(opened(host, folder));
          return;
        }
        if (stderr.includes(NO_REPLY_IN_TIME)) {
          log("catalog launch " + id + ": asked " + host + where + ", and Terminal has not answered");
          resolve(unanswered(host));
          return;
        }
        const reason = stderr.trim().split("\n")[0] || "osascript exited " + String(code);
        log("catalog launch " + id + ": failed: " + reason);
        resolve(failed(reason));
      });
    });
  }

  return {
    available,
    describe: () => ({ direct: available(), host }),
    launch(request, handoff, folder) {
      if (!available()) return Promise.resolve(failed("this is not a Mac"));
      const { id } = request;
      if (!isSafeId(id)) return Promise.resolve(failed("bad request id"));
      const project = folder || null;
      const script = project === null ? SCRIPT_NO_FOLDER : SCRIPT_WITH_FOLDER;
      let files: string[];
      try {
        files = writtenFiles(dir, id, handoff, project);
      } catch (error) {
        return Promise.resolve(failed(why(error)));
      }
      const args = [...script.flatMap((line) => ["-e", line]), host, ...files];
      return run(id, args, project);
    }
  };
}
