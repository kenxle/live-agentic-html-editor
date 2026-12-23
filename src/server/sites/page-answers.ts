/*
 * read-when: Changing a header of a served page or file, the types served, or where Lahe's own library, style and fonts come from.
 */

import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import stream from "node:stream";
import { PAGES } from "../../contract/site-addresses.ts";
import {
  DOC_STYLE_ASSET,
  FONT_ASSET_DIR,
  FONT_ASSETS,
  FONT_SOURCE_DIR,
  MERMAID_ASSET,
  MERMAID_SOURCE,
  styleSheet
} from "../rendering/doc-style.ts";
import { clean } from "../rendering/style-check.ts";
import { answer as styleAnswer, reservedRest, SEGMENT } from "../rendering/styles.ts";
import type { StyleAnswer } from "../rendering/styles.ts";
import { createNoteOnce } from "../store/helper-log.ts";
import type { HelperLog } from "../store/helper-log.ts";
import { LIBRARY_PATH } from "./served-tag.ts";

export type Request = Pick<http.IncomingMessage, "method" | "url" | "headers">;

export interface PageAnswers {
  text(status: number, body: string, headers?: Readonly<Record<string, string>>): void;
  html(status: number, body: string, headers?: Readonly<Record<string, string>>): void;
  notFound(): void;
  redirect(location: string): void;
  file(file: string, size: number): void;
  bytes(type: string, body: Buffer): void;
}

const BUNDLE = path.join(import.meta.dirname, "..", "..", "..", "dist", "lahe-layer.js");
const TEXT = "text/plain; charset=utf-8";
const HTML = "text/html; charset=utf-8";
const SCRIPT = "text/javascript; charset=utf-8";
const CSS = "text/css; charset=utf-8";
const OTHER = "application/octet-stream";

const TYPES = new Map<string, string>([
  [".css", CSS],
  [".csv", TEXT],
  [".gif", "image/gif"],
  [".html", HTML],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".js", SCRIPT],
  [".json", "application/json; charset=utf-8"],
  [".mjs", SCRIPT],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".txt", TEXT],
  [".tsv", TEXT],
  [".webp", "image/webp"],
  [".woff2", "font/woff2"]
]);

const EVERY_ANSWER = {
  "cache-control": "no-store",
  "cross-origin-resource-policy": PAGES.CORP,
  "content-security-policy": "frame-ancestors 'self'"
} as const;

function headersFor(type: string, length: number): Record<string, string | number> {
  return {
    "cache-control": EVERY_ANSWER["cache-control"],
    "content-type": type,
    "cross-origin-resource-policy": EVERY_ANSWER["cross-origin-resource-policy"],
    "content-security-policy": EVERY_ANSWER["content-security-policy"],
    "x-content-type-options": "nosniff",
    "content-length": length
  };
}

export function answersFor(req: Request, res: http.ServerResponse): PageAnswers {
  const head = req.method === "HEAD";

  function send(status: number, type: string, body: Buffer, more: Readonly<Record<string, string>> = {}): void {
    res.writeHead(status, { ...headersFor(type, body.length), ...more });
    if (head) res.end();
    else res.end(body);
  }

  function text(status: number, body: string, more?: Readonly<Record<string, string>>): void {
    send(status, TEXT, Buffer.from(body, "utf8"), more);
  }

  return {
    text,
    html(status, body, more) {
      send(status, HTML, Buffer.from(body, "utf8"), more);
    },
    notFound() {
      text(404, "not found\n");
    },
    bytes(type, body) {
      send(200, type, body);
    },
    redirect(location) {
      res.writeHead(302, { location, ...EVERY_ANSWER, "content-length": 0 });
      res.end();
    },
    file(file, size) {
      const fd = head ? null : fs.openSync(file, "r");
      res.writeHead(200, headersFor(TYPES.get(path.extname(file).toLowerCase()) ?? OTHER, size));
      if (fd === null) res.end();
      else stream.pipeline(fs.createReadStream(file, { fd }), res, () => undefined);
    }
  };
}

export function codeOf(error: unknown): string | null {
  return error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : null;
}

export function isNotThere(error: unknown): boolean {
  const code = codeOf(error);
  return code === "ENOENT" || code === "ENOTDIR";
}

export function couldNotRead(error: unknown, file: string): boolean {
  if (codeOf(error)?.startsWith("E") !== true) return false;
  return !(error instanceof Error && "path" in error && error.path !== file);
}

export function isPageLoad(req: Request): boolean {
  return req.headers["sec-fetch-dest"] === "document" && req.headers["sec-fetch-mode"] === "navigate";
}

export function createPackagedFiles(options: {
  readonly dir: string;
  readonly log: HelperLog | null;
}): (answers: PageAnswers, decoded: string) => boolean {
  const { dir, log } = options;
  const notes = createNoteOnce(log, "pages: further notes of this kind are not logged until the helper restarts");

  function sendFile(answers: PageAnswers, file: string): void {
    try {
      answers.file(file, fs.statSync(file).size);
    } catch {
      answers.notFound();
    }
  }

  function sendStyle(answers: PageAnswers, rest: readonly string[]): void {
    let out: StyleAnswer;
    try {
      out = styleAnswer(dir, rest);
    } catch (error) {
      const why = clean(codeOf(error) ?? (error instanceof Error ? error.message : error));
      notes.say(
        "style-error\u0000" + rest.join("/") + "\u0000" + why,
        "pages: could not answer " + SEGMENT + "/" + clean(rest.join("/")) + ": " + why
      );
      out = { status: 404, refused: [] };
    }
    for (const refusal of out.refused ?? []) {
      notes.say(
        "style\u0000" + refusal.id + "\u0000" + refusal.reason,
        "pages: refused style " + refusal.id + ": " + refusal.reason
      );
    }
    if (out.status !== 200) answers.notFound();
    else answers.bytes(out.type, out.body);
  }

  return (answers, decoded) => {
    if (decoded === LIBRARY_PATH) {
      sendFile(answers, BUNDLE);
      return true;
    }
    const style = reservedRest(decoded);
    if (style !== null) {
      sendStyle(answers, style);
      return true;
    }
    const segments = decoded.split("/");
    const name = segments[segments.length - 1] ?? "";
    if (name === DOC_STYLE_ASSET) {
      let css: string;
      try {
        css = styleSheet();
      } catch {
        answers.notFound();
        return true;
      }
      answers.bytes(CSS, Buffer.from(css, "utf8"));
      return true;
    }
    if (name === MERMAID_ASSET) {
      sendFile(answers, MERMAID_SOURCE);
      return true;
    }
    if (segments[segments.length - 2] === FONT_ASSET_DIR && FONT_ASSETS.includes(name)) {
      sendFile(answers, path.join(FONT_SOURCE_DIR, name));
      return true;
    }
    return false;
  };
}
