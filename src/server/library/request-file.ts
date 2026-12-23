/*
 * read-when: Changing a line of catalog-requests.jsonl, or how a damaged one is read.
 */

import fs from "node:fs";
import type { ExpiryReason, HandOver } from "../../contract/library-list.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { appendLine, catalogRequestsPath, ensureDir, finishLastLine } from "../store/state-dir.ts";

export type AnswerStatus = "done" | "refused";

export interface RequestLine {
  readonly id: string;
  readonly at: string;
  readonly action: HandOver;
  readonly review: string;
  readonly session: string;
  readonly for: string;
}

export interface AnswerLine {
  readonly id: string;
  readonly answered_at: string;
  readonly by: string;
  readonly status: AnswerStatus;
  readonly text: string;
}

export interface ExpiryLine {
  readonly id: string;
  readonly expired_at: string;
  readonly reason: ExpiryReason;
}

export interface StoredRequest {
  readonly request: RequestLine;
  readonly answer: AnswerLine | null;
  readonly expired: ExpiryLine | null;
}

export type ReadText = (file: string, encoding: "utf8") => string;

export interface RequestFileOptions {
  readonly dir: string;
  readonly log: (line: string) => void;
  readonly readFile?: ReadText | undefined;
}

export interface RequestFile {
  read(): readonly StoredRequest[];
  append(line: RequestLine | AnswerLine | ExpiryLine): void;
}

export function isHandOver(value: unknown): value is HandOver {
  return value === "pickup" || value === "launch";
}

export function isAnswerStatus(value: unknown): value is AnswerStatus {
  return value === "done" || value === "refused";
}

function isExpiryReason(value: unknown): value is ExpiryReason {
  return value === "attach_changed" || value === "monitor_dead" || value === "timeout";
}

function requestLine(id: string, found: JsonObject): RequestLine | null {
  const { at, action, review, session, for: forWhom } = found;
  if (typeof at !== "string" || !isHandOver(action)) return null;
  if (typeof review !== "string" || typeof session !== "string" || typeof forWhom !== "string") return null;
  return { id, at, action, review, session, for: forWhom };
}

function answerLine(id: string, found: JsonObject): AnswerLine | null {
  const { answered_at: answeredAt, by, status, text } = found;
  if (typeof answeredAt !== "string" || typeof by !== "string") return null;
  if (!isAnswerStatus(status) || typeof text !== "string") return null;
  return { id, answered_at: answeredAt, by, status, text };
}

function expiryLine(id: string, found: JsonObject): ExpiryLine | null {
  const { expired_at: expiredAt, reason } = found;
  if (typeof expiredAt !== "string" || !isExpiryReason(reason)) return null;
  return { id, expired_at: expiredAt, reason };
}

function parsedLine(line: string): (JsonObject & { readonly id: string }) | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isJsonObject(parsed)) return null;
  const id = parsed["id"];
  return typeof id === "string" ? { ...parsed, id } : null;
}

interface Fold {
  request: RequestLine;
  answer: AnswerLine | null;
  expired: ExpiryLine | null;
}

function foldLine(byId: Map<string, Fold>, found: JsonObject & { readonly id: string }): void {
  const entry = byId.get(found.id);
  if (typeof found["action"] === "string" && typeof found["at"] === "string") {
    const request = requestLine(found.id, found);
    if (entry === undefined && request !== null) byId.set(found.id, { request, answer: null, expired: null });
    return;
  }
  if (entry === undefined || entry.answer !== null || entry.expired !== null) return;
  entry.answer = answerLine(found.id, found);
  if (entry.answer === null) entry.expired = expiryLine(found.id, found);
}

interface Kept {
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  readonly requests: readonly StoredRequest[];
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export function createRequestFile(options: RequestFileOptions): RequestFile {
  const { dir, log } = options;
  const readFile: ReadText = options.readFile ?? ((file, encoding) => fs.readFileSync(file, encoding));
  const logged = new Set<string>();
  let kept: Kept | null = null;

  function skipped(line: string, index: number, torn: boolean): void {
    const key = (torn ? "torn " : String(index) + " ") + line;
    if (logged.has(key)) return;
    logged.add(key);
    const which = torn ? "a torn last line" : "an unreadable line " + String(index + 1);
    log(
      "catalog-requests.jsonl: skipped " + which + " (" + String(line.length) + " characters); the rest of the queue still reads"
    );
  }

  function folded(text: string): readonly StoredRequest[] {
    const byId = new Map<string, Fold>();
    const lines = text.split("\n");
    lines.forEach((line, index) => {
      if (line.trim() === "") return;
      const found = parsedLine(line);
      if (found === null) skipped(line, index, index === lines.length - 1);
      else foldLine(byId, found);
    });
    return [...byId.values()];
  }

  function read(): readonly StoredRequest[] {
    const file = catalogRequestsPath(dir);
    try {
      const { ino, size, mtimeMs } = fs.statSync(file);
      if (kept !== null && kept.ino === ino && kept.size === size && kept.mtimeMs === mtimeMs) return kept.requests;
      kept = { ino, size, mtimeMs, requests: folded(readFile(file, "utf8")) };
      return kept.requests;
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
  }

  return {
    read,
    append(line) {
      const file = catalogRequestsPath(dir);
      ensureDir(dir);
      finishLastLine(file);
      appendLine(file, JSON.stringify(line) + "\n");
    }
  };
}
