/*
 * read-when: Changing how pandoc renders Markdown, what is remembered about a render, or when a page shows fenced divs as plain text.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { forgetPandoc, FROM, locate, pandocIsGone, versionCheck } from "./pandoc-install.ts";
import type { AskOptions, Located } from "./pandoc-install.ts";
import { PandocPendingError, REST_MS, runAndWait, runBeside } from "./pandoc-process.ts";
import type { ProcessEnd } from "./pandoc-process.ts";

export const RETRY_MS: number = 30 * 60000;

const MAX_TRIES = 3;
const MAX_INPUT = 8 * 1024 * 1024;
const CACHE_MAX = 64;

export const NONCE: string = crypto.randomBytes(16).toString("hex");
export const FILTER: string = path.join(import.meta.dirname, "lahe_render.lua");
export const NO_DATA_DIR: string = path.join(import.meta.dirname, "pandoc-data-dir-deliberately-absent");

const RENDER_ARGS: readonly string[] = [
  "--from",
  FROM,
  "--to",
  "html5",
  "--wrap=preserve",
  "--sandbox",
  "--data-dir",
  NO_DATA_DIR,
  "--metadata",
  "lahe-nonce=" + NONCE,
  "--lua-filter",
  FILTER
];

export type RenderOutcome =
  | { readonly html: string; readonly reason: null; readonly note: null }
  | { readonly html: null; readonly reason: "forced"; readonly note: null }
  | { readonly html: null; readonly reason: "missing" | "unreadable" | "too-old" | "failed"; readonly note: string }
  | { readonly html: null; readonly reason: "slow"; readonly note: string; readonly askAgainAt: number };

export interface RenderOptions extends AskOptions {
  readonly ignoreEnv?: boolean | undefined;
}

type Kept =
  | { readonly kind: "answer"; readonly outcome: RenderOutcome }
  | { readonly kind: "slow"; readonly tries: number; readonly askAgainAt: number };

const kept = new Map<string, Kept>();
const jobs = new Map<string, Promise<void>>();
const jobOfPage = new Map<string, Promise<void>>();
let filterHash: string | null = null;

function forcedMarked(): boolean {
  return (process.env["LAHE_MARKDOWN_ENGINE"] ?? "").toLowerCase() === "marked";
}

function missing(): RenderOutcome {
  return {
    html: null,
    reason: "missing",
    note:
      "pandoc is not installed, so Markdown fenced divs (::: blocks) render as plain text. " +
      "Install pandoc 3 or newer (pandoc.org) to draw them."
  };
}

function failed(detail: string): RenderOutcome {
  return {
    html: null,
    reason: "failed",
    note:
      "pandoc could not render a page (" +
      detail +
      "), so it was drawn with marked and its ::: blocks show as plain text."
  };
}

function slow(tries: number, askAgainAt: number): RenderOutcome {
  return {
    html: null,
    reason: "slow",
    note:
      "pandoc did not finish a page in time, " +
      String(tries) +
      " times, so it is drawn plain for now. It is tried again after " +
      new Date(askAgainAt).toISOString() +
      ".",
    askAgainAt
  };
}

function unusable(where: Extract<Located, { readonly path: null }>): RenderOutcome {
  if (where.reason === "missing") return missing();
  if (where.reason === "too-old") {
    return {
      html: null,
      reason: "too-old",
      note:
        "pandoc " +
        where.version +
        " is older than 3.0 or lacks a gfm extension Lahe names, so Markdown fenced divs render as plain text. " +
        "Install pandoc 3 or newer."
    };
  }
  return {
    html: null,
    reason: "unreadable",
    note: "pandoc at " + where.detail + " did not answer --version, so Markdown fenced divs render as plain text."
  };
}

function keyOf(markdown: string, version: string): string {
  if (filterHash === null) {
    try {
      filterHash = crypto.createHash("sha256").update(fs.readFileSync(FILTER)).digest("hex");
    } catch {
      filterHash = "unreadable";
    }
  }
  return crypto
    .createHash("sha256")
    .update(version)
    .update("\u0000")
    .update(filterHash)
    .update("\u0000")
    .update(markdown)
    .digest("hex");
}

function put(key: string, entry: Kept): void {
  kept.delete(key);
  kept.set(key, entry);
  const oldest = kept.keys().next();
  if (kept.size > CACHE_MAX && oldest.done !== true) kept.delete(oldest.value);
}

function answer(key: string, outcome: RenderOutcome): RenderOutcome {
  put(key, { kind: "answer", outcome });
  return outcome;
}

type Finished = Exclude<ProcessEnd, { readonly end: "slow" }>;

function finish(key: string, end: Finished): RenderOutcome {
  if (end.end === "answered") return answer(key, { html: end.stdout, reason: null, note: null });
  if (end.end === "failed") return answer(key, failed(end.detail));
  pandocIsGone();
  kept.clear();
  return missing();
}

function rememberSlow(key: string, started: boolean): void {
  const before = kept.get(key);
  const tries = (before?.kind === "slow" ? before.tries : 0) + (started ? 1 : 0);
  const rest = started && tries >= MAX_TRIES ? RETRY_MS : REST_MS;
  put(key, { kind: "slow", tries, askAgainAt: Date.now() + rest });
}

function recall(key: string): RenderOutcome | null {
  const entry = kept.get(key);
  if (entry === undefined) return null;
  put(key, entry);
  if (entry.kind === "answer") return entry.outcome;
  if (Date.now() >= entry.askAgainAt) return null;
  if (entry.tries < MAX_TRIES) throw new PandocPendingError(Promise.resolve(), true);
  return slow(entry.tries, entry.askAgainAt);
}

function renderBeside(key: string, file: string, text: string, page: string, timeoutMs: number | undefined): Promise<void> {
  const waitedFor = jobOfPage.get(page);
  if (waitedFor !== undefined) return waitedFor;
  let job = jobs.get(key);
  if (job === undefined) {
    job = runBeside(file, RENDER_ARGS, { input: text, timeoutMs }).then((end) => {
      jobs.delete(key);
      if (end.end === "slow") rememberSlow(key, end.started);
      else finish(key, end);
    });
    jobs.set(key, job);
  }
  jobOfPage.set(page, job);
  void job.then(() => jobOfPage.delete(page));
  return job;
}

export function render(markdown: string, options: RenderOptions = {}): RenderOutcome {
  if (forcedMarked() && options.ignoreEnv !== true) return { html: null, reason: "forced", note: null };
  const where = locate(options);
  if (where.path === null) return unusable(where);
  const key = keyOf(markdown, where.version);
  const known = recall(key);
  if (known !== null) return known;
  if (Buffer.byteLength(markdown, "utf8") > MAX_INPUT) {
    return answer(key, failed("larger than " + String(MAX_INPUT / 1024 / 1024) + " MB"));
  }
  const page = options.background;
  if (typeof page === "string" && page !== "") {
    throw new PandocPendingError(renderBeside(key, where.path, markdown, page, options.timeoutMs), false);
  }
  const end = runAndWait(where.path, RENDER_ARGS, { input: markdown, timeoutMs: options.timeoutMs });
  if (end.end === "slow") throw new PandocPendingError(Promise.resolve(), true);
  return finish(key, end);
}

export function engineKey(options: AskOptions = {}): string {
  if (forcedMarked()) return "marked:forced";
  const where = locate(options);
  return where.path === null ? "marked:" + where.reason : "pandoc:" + where.path + ":" + where.version;
}

export async function within(promise: Promise<unknown>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

export function busy(): boolean {
  return versionCheck() !== null || jobs.size > 0;
}

export function settled(ms: number): Promise<void> {
  return within(Promise.all([...jobs.values(), versionCheck() ?? Promise.resolve()]), ms);
}

export function reset(): void {
  forgetPandoc();
  filterHash = null;
  kept.clear();
}
