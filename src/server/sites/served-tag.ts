/*
 * read-when: Changing the script tag in a served page, or when a page carries the wrong review's tag.
 */

import fs from "node:fs";
import path from "node:path";
import { DEFAULT_HOST, DEFAULT_PORT } from "../../contract/server-address.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { route } from "../../contract/routes.ts";
import { DOCUMENT_ON, SCRIPT_ATTR, scriptTag } from "../../contract/script-tag.ts";
import type { Spelling } from "../../contract/script-tag.ts";
import { createServerLog, createNoteOnce } from "../store/server-log.ts";
import type { NoteOnce } from "../store/server-log.ts";
import { realOrNull } from "../store/real-paths.ts";
import { readyPath } from "../store/state-dir.ts";
import type { PageReview } from "./file-review.ts";
import type { OldSpellings } from "./old-origins.ts";
import { EXISTING_TAG, placeScriptLine, removeScriptLine, reviewAlreadyInFile } from "./script-line.ts";

export const LIBRARY_PATH: string = "/.lahe-library/lahe-layer.js";

const notInjecting = new Map<string, NoteOnce>();

export function currentServerOrigin(dir: string): string {
  let ready: unknown;
  try {
    ready = JSON.parse(fs.readFileSync(readyPath(dir), "utf8"));
  } catch {
    ready = null;
  }
  const port = isJsonObject(ready) && typeof ready["port"] === "number" ? ready["port"] : DEFAULT_PORT;
  return "http://" + DEFAULT_HOST + ":" + String(port);
}

function notInjectingNotes(dir: string): NoteOnce {
  const key = realOrNull(dir) ?? path.resolve(dir);
  let notes = notInjecting.get(key);
  if (notes === undefined) {
    notes = createNoteOnce(
      { serverLog: createServerLog({ dir }) },
      "pages: further not-injecting notes are not logged until the helper restarts"
    );
    notInjecting.set(key, notes);
  }
  return notes;
}

export function markServedAsDocument(html: string): string | null {
  const found = EXISTING_TAG.exec(html);
  if (found === null) return null;
  const tag = found[0];
  if (tag.includes(SCRIPT_ATTR.DOCUMENT + "=")) return null;
  const marked = tag.replace(/^<script\b/i, "<script " + SCRIPT_ATTR.DOCUMENT + '="' + DOCUMENT_ON + '"');
  return html.slice(0, found.index) + marked + html.slice(found.index + tag.length);
}

export function withReviewTag(
  dir: string,
  match: PageReview,
  target: string,
  html: string,
  old: OldSpellings,
  spellings: readonly Spelling[]
): string {
  const carried = reviewAlreadyInFile(html);
  if (carried === match.review) return markServedAsDocument(html) ?? html;
  if (carried !== null && carried !== "") {
    notInjectingNotes(dir).say(
      match.review + "\u0000" + target + "\u0000" + carried,
      "review " +
        match.review +
        ": not injecting at serve time into " +
        target +
        ", it carries review " +
        carried +
        " now, so it was re-attached somewhere else on purpose"
    );
    return html;
  }
  const server = currentServerOrigin(dir);
  const hasOld = old.origins.length > 0;
  const tag = scriptTag({
    src: LIBRARY_PATH,
    review: match.review,
    token: match.token,
    helper: server,
    fallback: server + route("library.get").path,
    notes: match.notes,
    document: true,
    ...(hasOld ? { aliases: old.origins } : {}),
    ...(hasOld && old.paths.length > 0 ? { pathAliases: old.paths } : {}),
    ...(spellings.length > 0 ? { spellings } : {})
  });
  return placeScriptLine(html, tag).html;
}

export function placeNote(html: string, note: string): string {
  const body = /<body\b[^>]*>/i.exec(html);
  if (body === null) return note + html;
  const at = body.index + body[0].length;
  return html.slice(0, at) + note + html.slice(at);
}

export function withoutReviewTag(html: string): string {
  return removeScriptLine(html)?.html ?? html;
}
