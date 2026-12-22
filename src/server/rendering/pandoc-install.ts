/*
 * read-when: Changing how pandoc is found, which versions are accepted, or why an installed pandoc is not used.
 */

import fs from "node:fs";
import path from "node:path";
import { COMMAND_TIMEOUT_MS, PandocPendingError, REST_MS, runAndWait, runBeside, TIMEOUT_MS } from "./pandoc-process.ts";
import type { ProcessEnd } from "./pandoc-process.ts";

const EXTENSIONS_ON: readonly string[] = ["fenced_divs"];
const EXTENSIONS_OFF: readonly string[] = [
  "gfm_auto_identifiers",
  "yaml_metadata_block",
  "tex_math_dollars",
  "tex_math_gfm"
];
export const FROM: string =
  "gfm" + EXTENSIONS_ON.map((name) => "+" + name).join("") + EXTENSIONS_OFF.map((name) => "-" + name).join("");

const MIN_MAJOR = 3;
const RECHECK_MS = 60000;
const EXTRA_DIRS: readonly string[] = ["/opt/homebrew/bin", "/usr/local/bin"];

export interface PandocVersion {
  readonly major: number;
  readonly minor: number;
  readonly text: string;
}

export type Located =
  | { readonly path: string; readonly version: string }
  | { readonly path: null; readonly reason: "missing" }
  | { readonly path: null; readonly reason: "unreadable"; readonly detail: string }
  | { readonly path: null; readonly reason: "too-old"; readonly version: string; readonly detail: string };

export interface AskOptions {
  readonly background?: string | null | undefined;
  readonly timeoutMs?: number | undefined;
}

let located: Located | null = null;
let lookedAt = 0;
let probing: Promise<void> | null = null;
let probeRestUntil = 0;

export function parseVersion(text: string): PandocVersion | null {
  const match = /^pandoc(?:\.exe)?\s+((\d+)\.(\d+)(?:\.\d+)?)/m.exec(text);
  const version = match?.[1];
  if (version === undefined) return null;
  return { major: Number(match?.[2]), minor: Number(match?.[3]), text: version };
}

function executable(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (process.platform !== "win32") fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function onPath(): string | null {
  const windows = process.platform === "win32";
  const name = windows ? "pandoc.exe" : "pandoc";
  const dirs = [...(process.env["PATH"] ?? "").split(path.delimiter), ...(windows ? [] : EXTRA_DIRS)];
  for (const dir of dirs) {
    if (dir === "" || !path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, name);
    if (executable(candidate)) return candidate;
  }
  return null;
}

function candidate(): string | null {
  const configured = process.env["LAHE_PANDOC"];
  if (configured === "none") return null;
  if (configured !== undefined && path.isAbsolute(configured) && executable(configured)) return configured;
  return onPath();
}

function knowsExtensions(listed: ProcessEnd): boolean {
  if (listed.end !== "answered") return false;
  const known = new Set(listed.stdout.split(/\r?\n/).map((line) => line.trim().replace(/^[+-]/, "")));
  return [...EXTENSIONS_ON, ...EXTENSIONS_OFF].every((name) => known.has(name));
}

function judge(file: string, version: ProcessEnd, extensions: ProcessEnd): Located {
  const said = version.end === "answered" ? parseVersion(version.stdout) : null;
  if (said === null) return { path: null, reason: "unreadable", detail: file };
  if (said.major < MIN_MAJOR || !knowsExtensions(extensions)) {
    return { path: null, reason: "too-old", version: said.text, detail: file };
  }
  return { path: file, version: said.text };
}

function record(found: Located): Located {
  located = found;
  lookedAt = Date.now();
  return found;
}

const VERSION_ARGS: readonly string[] = ["--version"];
const EXTENSION_ARGS: readonly string[] = ["--list-extensions=gfm"];

function stalled(): PandocPendingError {
  return new PandocPendingError(Promise.resolve(), true);
}

export function locate(options: AskOptions = {}): Located {
  if (located !== null && (located.path !== null || Date.now() - lookedAt < RECHECK_MS)) return located;
  const file = candidate();
  if (file === null) return record({ path: null, reason: "missing" });
  if (typeof options.background !== "string" || options.background === "") {
    const timeoutMs = options.timeoutMs ?? COMMAND_TIMEOUT_MS;
    const version = runAndWait(file, VERSION_ARGS, { timeoutMs });
    if (version.end === "slow") throw stalled();
    const extensions = runAndWait(file, EXTENSION_ARGS, { timeoutMs });
    if (extensions.end === "slow") throw stalled();
    return record(judge(file, version, extensions));
  }
  if (probing === null) {
    if (Date.now() < probeRestUntil) throw stalled();
    const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
    probing = Promise.all([
      runBeside(file, VERSION_ARGS, { timeoutMs }),
      runBeside(file, EXTENSION_ARGS, { timeoutMs })
    ]).then(([version, extensions]) => {
      probing = null;
      if (version.end === "slow" || extensions.end === "slow") probeRestUntil = Date.now() + REST_MS;
      else record(judge(file, version, extensions));
    });
  }
  throw new PandocPendingError(probing, false);
}

export function versionCheck(): Promise<void> | null {
  return probing;
}

export function pandocIsGone(): void {
  record({ path: null, reason: "missing" });
}

export function forgetPandoc(): void {
  located = null;
  probeRestUntil = 0;
}
