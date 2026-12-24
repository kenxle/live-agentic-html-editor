/*
 * read-when: Writing a test of src/cli/install/ that needs a made-up launchd, admin password or home folder.
 */

import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import type { InstallSeams, RootPaths } from "../../../../src/cli/install/install-parts.ts";
import { runInstall, runUninstall } from "../../../../src/cli/install/run-install.ts";
import { BIN } from "../../../../src/cli/server/clone.ts";
import { forwardDaemonText, forwardRuleText, resolverText, ROOT_SCRIPTS } from "../../../../src/server/system/admin-steps.ts";
import type { CommandResult } from "../../../../src/server/system/service-manager.ts";
import { STOP_FILE } from "../../../../src/server/system/stop-hold.ts";
import { folder, sharedPort } from "../server/rig.ts";

export const NAMES_PORT = 7853;

type Seams = Omit<InstallSeams, "runner" | "rootPaths" | "home" | "portHolder" | "platform">;

export type Password = "given" | "refused" | "half way";

export interface Said {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

export interface Mac {
  readonly dir: string;
  readonly port: number;
  readonly pagesPort: number;
  readonly paths: RootPaths;
  readonly itemPath: string;
  readonly recordPath: string;
  readonly calls: string[];
  readonly rootRuns: string[];
  readonly launchd: { loaded: string | null; startsHelpers: boolean; refusesToLoad: boolean };
  password: Password;
  onRootRun: () => void;
  onLoad: () => void;
  onLoaded: () => Promise<void>;
  stopFromMenu(): Promise<string>;
  install(more?: readonly string[], seams?: Seams): Promise<Said>;
  uninstall(more?: readonly string[], seams?: Seams): Promise<Said>;
  rootFiles(): readonly string[];
}

function present(file: string): boolean {
  return fs.existsSync(file);
}

function ended(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    child.once("exit", () => {
      resolve();
    });
    child.kill("SIGTERM");
  });
}

export function failure(code: string): Error {
  return Object.assign(new Error(code + ": made up"), { code });
}

export async function mac(t: TestContext): Promise<Mac> {
  const root = folder(t);
  const home = path.join(root, "home");
  const etc = path.join(root, "etc");
  const dir = path.join(root, "state");
  for (const made of [home, etc, dir]) fs.mkdirSync(made);
  const port = await sharedPort();
  const pagesPort = await sharedPort();
  const paths = { resolver: path.join(etc, "resolver"), rule: path.join(etc, "rule"), daemon: path.join(etc, "daemon") };
  const label = "lahe-test-" + String(process.pid);
  const itemPath = path.join(home, "Library", "LaunchAgents", label + ".plist");
  let server: ChildProcess | null = null;
  const args = ["serve", "--always-on", "--port", String(port), "--state-dir", dir];

  const asRoot = (script: string, given: string): CommandResult => {
    its.rootRuns.push(Object.entries(ROOT_SCRIPTS).find(([, text]) => text === script)?.[0] ?? "not Lahe's script");
    its.onRootRun();
    if (its.password === "refused") return { status: 1, output: "Sorry, try again.\n" };
    const isHalf = its.password === "half way";
    if (script === ROOT_SCRIPTS.installResolver) fs.writeFileSync(paths.resolver, resolverText(Number(given)));
    if (script === ROOT_SCRIPTS.installForward) {
      fs.writeFileSync(paths.rule, forwardRuleText(Number(given)));
      if (isHalf) its.password = "given";
      else fs.writeFileSync(paths.daemon, forwardDaemonText());
    }
    if (script === ROOT_SCRIPTS.removeResolver) fs.rmSync(paths.resolver);
    if (script === ROOT_SCRIPTS.removeForward) for (const file of [paths.rule, paths.daemon]) fs.rmSync(file, { force: true });
    return isHalf ? { status: 5, output: "Bootstrap failed: 5\n" } : { status: 0, output: "" };
  };

  const launchctl = async (verb: string, last: string): Promise<CommandResult> => {
    const { launchd } = its;
    if (verb === "bootout") {
      const was = launchd.loaded;
      launchd.loaded = null;
      if (server !== null) await ended(server);
      return was === null ? { status: 3, output: "Boot-out failed: 3: No such process" } : { status: 0, output: "" };
    }
    if (verb === "print") return launchd.loaded === null ? { status: 113, output: "Could not find service" } : { status: 0, output: "" };
    if (launchd.refusesToLoad) return { status: 78, output: "no \u001b[31mthanks\nsecond line" };
    launchd.loaded = fs.readFileSync(last, "utf8");
    its.onLoad();
    if (launchd.startsHelpers) server = spawn(process.execPath, [BIN, ...args], { stdio: "ignore" });
    await its.onLoaded();
    return { status: 0, output: "" };
  };

  const run = async (command: typeof runInstall, more: readonly string[], seams: Seams): Promise<Said> => {
    let out = "";
    let err = "";
    const streams = {
      out: (text: string) => {
        out += text;
      },
      err: (text: string) => {
        err += text;
      }
    };
    const code = await command(["--state-dir", dir, "--port", String(port), ...more], streams, {
      isTTY: true,
      uid: 501,
      label,
      menubarLabel: label + "-icon",
      canAsk: false,
      users: () => ["jo"],
      waitMs: 60000,
      wait: () => Promise.resolve(),
      nameServerPort: NAMES_PORT,
      pagesPort,
      ...seams,
      platform: "darwin",
      home,
      portHolder: () => null,
      rootPaths: paths,
      runner: (program, words) => {
        its.calls.push([program, ...(program === "sudo" ? [] : words)].join(" "));
        return program === "sudo" ? asRoot(words[2] ?? "", words[4] ?? "") : launchctl(words[0] ?? "", words.at(-1) ?? "");
      }
    });
    return { code, out, err };
  };

  const its: Mac = {
    dir,
    port,
    pagesPort,
    paths,
    itemPath,
    recordPath: path.join(dir, "install.json"),
    calls: [],
    rootRuns: [],
    launchd: { loaded: null, startsHelpers: true, refusesToLoad: false },
    password: "given",
    onRootRun: () => undefined,
    onLoad: () => undefined,
    onLoaded: () => Promise.resolve(),
    stopFromMenu: async () => {
      const marker = JSON.stringify({ by: "menu bar", at: "2026-12-01T10:00:00.000Z" });
      fs.writeFileSync(path.join(dir, STOP_FILE), marker);
      await launchctl("bootout", "");
      return marker;
    },
    install: (more = [], seams = {}) => run(runInstall, more, seams),
    uninstall: (more = [], seams = {}) => run(runUninstall, more, seams),
    rootFiles: () => Object.entries(paths).flatMap(([name, file]) => (present(file) ? [name] : []))
  };
  t.after(async () => {
    if (server !== null) await ended(server);
  });
  return its;
}
