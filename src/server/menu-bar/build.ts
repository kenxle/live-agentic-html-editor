/*
 * read-when: Changing which files the menu bar app is built from, how it is compiled, or why a build failed.
 */

import childProcess from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { defaultRunner } from "../system/service-manager.ts";
import type { CommandResult, CommandRunner } from "../system/service-manager.ts";
import { processAlive } from "../system/process-alive.ts";

export const XCRUN = "/usr/bin/xcrun";
export const SOURCE_DIR: readonly string[] = ["macos", "menubar"];
export const SOURCE_FILES: readonly string[] = ["LaheMenuBar.swift", "Info.plist"];
export const EXECUTABLE = "LaheMenuBar";

const APP_FOLDER = "menubar";
const APP_NAME = "Lahe.app";
const MACOS_FLOOR = "13.0";
const COMPILE_FLAGS: readonly string[] = ["-swift-version", "5"];
const OPTIMIZE_FLAGS: readonly string[] = ["-O"];
const BUILD_PREFIX = ".build-";
const BUILD_OWNER = /^\.build-(\d+)-/;
const STALE_BUILD_MS = 60 * 60 * 1000;
const COMPILE_LIMIT_MS = 30 * 60 * 1000;
const COMPILE_OUTPUT_BYTES = 16 * 1024 * 1024;
const DEFINE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const TARGET_ARCH: Readonly<Record<string, string>> = { arm64: "arm64", x64: "x86_64" };
const PRIVATE_DIR = 0o700;

export const FAILED: {
  readonly NO_TOOLS: "no_tools";
  readonly SOURCE: "source";
  readonly COMPILE: "compile";
  readonly NOT_FINISHED: "not_finished";
  readonly NOT_INSTALLED: "not_installed";
  readonly LAUNCHD: "launchctl";
} = {
  NO_TOOLS: "no_tools",
  SOURCE: "source",
  COMPILE: "compile",
  NOT_FINISHED: "not_finished",
  NOT_INSTALLED: "not_installed",
  LAUNCHD: "launchctl"
};

export type FailureCode = (typeof FAILED)[keyof typeof FAILED];

export interface MenuBarFailure {
  readonly ok: false;
  readonly code: FailureCode;
  readonly message: string;
  readonly stamp?: string;
}

export type BuildResult =
  | { readonly ok: true; readonly app: string; readonly stamp: string; readonly builtAt: string }
  | MenuBarFailure;

export interface BuildOptions {
  readonly clone: string;
  readonly stateDir: string;
  readonly runner?: CommandRunner | undefined;
  readonly arch?: string | undefined;
  readonly defines?: readonly string[] | undefined;
  readonly now?: (() => number) | undefined;
}

export function targetFor(arch: string): string {
  const target = Object.hasOwn(TARGET_ARCH, arch) ? TARGET_ARCH[arch] : undefined;
  if (target === undefined) throw new Error("no menu bar app for the " + arch + " architecture");
  return target + "-apple-macosx" + MACOS_FLOOR;
}

export function appPath(stateDir: string): string {
  return path.join(stateDir, APP_FOLDER, APP_NAME);
}

export function sourceDir(clone: string): string {
  return path.join(clone, ...SOURCE_DIR);
}

function stampOf(dir: string): string {
  const hash = crypto.createHash("sha256");
  hash.update("recipe\0" + [...COMPILE_FLAGS, ...OPTIMIZE_FLAGS, MACOS_FLOOR].join(" ") + "\0");
  for (const name of SOURCE_FILES) {
    const bytes = fs.readFileSync(path.join(dir, name));
    hash.update(name + "\0" + String(bytes.length) + "\0");
    hash.update(bytes);
  }
  return hash.digest("hex");
}

export function sourceStamp(clone: string): string {
  return stampOf(sourceDir(clone));
}

export function didNotFinish(result: CommandResult): boolean {
  return result.status === null || result.status === -1;
}

function failure(code: FailureCode, message: string, stamp?: string): MenuBarFailure {
  return stamp === undefined ? { ok: false, code, message } : { ok: false, code, message, stamp };
}

function notFinished(result: CommandResult, stamp?: string): MenuBarFailure {
  const said = firstLines(result.output);
  return failure(
    FAILED.NOT_FINISHED,
    "this Mac did not finish building the menu bar app (" +
      (said === "" ? "no output" : said) +
      "). Nothing is wrong with the app; run the same command again when the Mac is less busy.",
    stamp
  );
}

function firstLines(text: string): string {
  return text.trim().split("\n").slice(0, 20).join("\n").slice(0, 2000);
}

function buildRunner(command: string, args: readonly string[]): CommandResult {
  if (command !== XCRUN || args[0] !== "swiftc") return defaultRunner(command, args);
  const result = childProcess.spawnSync(command, args, {
    encoding: "utf8",
    timeout: COMPILE_LIMIT_MS,
    maxBuffer: COMPILE_OUTPUT_BYTES
  });
  if (result.error !== undefined) return { status: -1, output: result.error.message };
  return { status: result.status, output: result.stdout + result.stderr };
}

function removeTree(target: string): void {
  fs.rmSync(target, { recursive: true, force: true });
}

interface BuildFolder {
  readonly folder: string;
  readonly owner: number | null;
  readonly old: boolean;
}

function buildFolders(folder: string, nowMs: number): BuildFolder[] {
  let names: string[];
  try {
    names = fs.readdirSync(folder);
  } catch {
    return [];
  }
  const found: BuildFolder[] = [];
  for (const name of names) {
    if (!name.startsWith(BUILD_PREFIX)) continue;
    const full = path.join(folder, name);
    const stat = fs.statSync(full, { throwIfNoEntry: false });
    if (stat === undefined) continue;
    const owner = BUILD_OWNER.exec(name)?.[1];
    found.push({
      folder: full,
      owner: owner === undefined ? null : Number(owner),
      old: nowMs - stat.mtimeMs > STALE_BUILD_MS
    });
  }
  return found;
}

function sweepBuilds(folder: string, nowMs: number): void {
  for (const found of buildFolders(folder, nowMs)) {
    if (!found.old && (found.owner === null || processAlive(found.owner))) continue;
    try {
      removeTree(found.folder);
    } catch {
      continue;
    }
  }
}

export function buildRunning(stateDir: string): boolean {
  return buildFolders(path.join(stateDir, APP_FOLDER), Date.now()).some(
    (found) => !found.old && found.owner !== null && processAlive(found.owner)
  );
}

function swapInto(built: string, dest: string): void {
  let aside: string | null = null;
  if (fs.existsSync(dest)) {
    aside = dest + ".old-" + String(process.pid) + "-" + String(Date.now());
    fs.renameSync(dest, aside);
  }
  try {
    fs.renameSync(built, dest);
  } catch (error) {
    if (aside !== null) fs.renameSync(aside, dest);
    throw error;
  }
  if (aside !== null) removeTree(aside);
}

function copySources(clone: string, into: string): MenuBarFailure | null {
  const from = sourceDir(clone);
  for (const name of SOURCE_FILES) {
    const file = path.join(from, name);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(file);
    } catch {
      return failure(FAILED.SOURCE, "the menu bar app's source " + file + " is missing");
    }
    if (!stat.isFile()) return failure(FAILED.SOURCE, file + " is not a plain file, so it is not built");
    fs.copyFileSync(file, path.join(into, name));
  }
  return null;
}

async function compileIn(work: string, options: BuildOptions, run: CommandRunner): Promise<MenuBarFailure | string> {
  const src = path.join(work, "src");
  fs.mkdirSync(src);
  const refused = copySources(options.clone, src);
  if (refused !== null) return refused;
  const stamp = stampOf(src);

  const app = path.join(work, APP_NAME);
  const program = path.join(app, "Contents", "MacOS", EXECUTABLE);
  fs.mkdirSync(path.dirname(program), { recursive: true });
  const defines = (options.defines ?? []).flatMap((name) => ["-D", name]);
  const sources = SOURCE_FILES.filter((name) => name.endsWith(".swift")).map((name) => path.join(src, name));
  const compiled = await run(XCRUN, [
    "swiftc",
    ...COMPILE_FLAGS,
    "-target",
    targetFor(options.arch ?? process.arch),
    ...OPTIMIZE_FLAGS,
    ...defines,
    "-o",
    program,
    ...sources
  ]);
  if (didNotFinish(compiled)) return notFinished(compiled, stamp);
  if (compiled.status !== 0) return failure(FAILED.COMPILE, "swiftc failed: " + firstLines(compiled.output), stamp);
  if (!fs.existsSync(program)) return failure(FAILED.COMPILE, "swiftc reported success but wrote no program", stamp);
  fs.copyFileSync(path.join(src, "Info.plist"), path.join(app, "Contents", "Info.plist"));
  swapInto(app, appPath(options.stateDir));
  return stamp;
}

export async function build(options: BuildOptions): Promise<BuildResult> {
  const run = options.runner ?? buildRunner;
  const now = options.now ?? Date.now;
  for (const name of options.defines ?? []) {
    if (!DEFINE_NAME.test(name)) throw new Error("not a compile-time name: " + JSON.stringify(name));
  }
  targetFor(options.arch ?? process.arch);

  const tools = await run(XCRUN, ["--find", "swiftc"]);
  if (didNotFinish(tools)) return notFinished(tools);
  if (tools.status !== 0) {
    return failure(
      FAILED.NO_TOOLS,
      "the menu bar icon needs Apple's command line tools, and this Mac does not have them (xcrun could not find swiftc). " +
        "Run `xcode-select --install`, then `lahe install --menu-bar`."
    );
  }

  const folder = path.join(options.stateDir, APP_FOLDER);
  fs.mkdirSync(folder, { recursive: true, mode: PRIVATE_DIR });
  sweepBuilds(folder, now());
  const work = fs.mkdtempSync(path.join(folder, BUILD_PREFIX + String(process.pid) + "-"));
  try {
    const built = await compileIn(work, options, run);
    if (typeof built !== "string") return built;
    return { ok: true, app: appPath(options.stateDir), stamp: built, builtAt: new Date(now()).toISOString() };
  } finally {
    removeTree(work);
  }
}
