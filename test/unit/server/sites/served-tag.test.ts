/*
 * read-when: Changing src/server/sites/served-tag.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import type { SafeId } from "../../../../src/contract/safe-id.ts";
import { scriptTag } from "../../../../src/contract/script-tag.ts";
import type { PageReview } from "../../../../src/server/sites/file-review.ts";
import { placeScriptLine } from "../../../../src/server/sites/script-line.ts";
import {
  currentServerOrigin,
  LIBRARY_PATH,
  markServedAsDocument,
  placeNote,
  withoutReviewTag,
  withReviewTag
} from "../../../../src/server/sites/served-tag.ts";

const NONE = { origins: [], paths: [] } as const;
const PAGE = "<html><body><p>x</p></body></html>";

function safeId(value: string): SafeId {
  return isSafeId(value) ? value : assert.fail("not a safe id: " + value);
}

function stateDir(): string {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-served-tag-")), "state");
  fs.mkdirSync(dir);
  return dir;
}

function match(review: string, notes = false): PageReview {
  return { review: safeId(review), token: "tok_" + review, notes, meta: { id: review, token: "tok_" + review } };
}

function logLines(dir: string): string[] {
  return fs.readFileSync(path.join(dir, "helper.log"), "utf8").split("\n").filter((line) => line.includes("not injecting"));
}

test("the not-injecting line is logged once per review and file", () => {
  const dir = stateDir();
  const html = '<!doctype html><html><head><script src="/lahe.js" data-lahe-review="r_other" data-lahe-token="t"></script></head><body></body></html>';
  for (let i = 0; i < 5; i += 1) {
    assert.equal(withReviewTag(dir, match("r_mine"), "/tmp/x.html", html, NONE, []), html, "another review's tag is left alone");
  }
  assert.equal(logLines(dir).length, 1);
});

test("a page gets the tag of its review, with the library from the page's own address", () => {
  const dir = stateDir();
  fs.writeFileSync(path.join(dir, "service.json"), JSON.stringify({ port: 9123 }));
  const out = withReviewTag(dir, match("r_a", true), "/x.html", PAGE, NONE, []);
  assert.match(out, /data-lahe-review="r_a"/);
  assert.match(out, /data-lahe-token="tok_r_a"/);
  assert.match(out, /data-lahe-notes="true"/);
  assert.match(out, /data-lahe-document="true"/);
  assert.ok(out.includes('src="' + LIBRARY_PATH + '"'));
  assert.ok(out.includes('data-lahe-fallback="http://127.0.0.1:9123/'));
  assert.doesNotMatch(out, /data-lahe-aliases|data-lahe-path-aliases|data-lahe-spellings/);
});

test("old origins and paths are written only when there is an old origin", () => {
  const dir = stateDir();
  const without = withReviewTag(dir, match("r_a"), "/x.html", PAGE, { origins: [], paths: ["/a.html"] }, []);
  assert.doesNotMatch(without, /data-lahe-path-aliases/);
  const withOld = withReviewTag(dir, match("r_a"), "/x.html", PAGE, { origins: ["http://127.0.0.1:5000"], paths: ["/a.html"] }, [
    "http://s.lahe.localhost:1483 /x.html"
  ]);
  assert.match(withOld, /data-lahe-aliases/);
  assert.match(withOld, /data-lahe-path-aliases/);
  assert.match(withOld, /data-lahe-spellings/);
});

test("a file that carries this review's tag keeps it, and gets the document mark once", () => {
  const dir = stateDir();
  const tag = scriptTag({ src: "/x.js", review: safeId("rev_a"), token: "tok" });
  const carried = placeScriptLine(PAGE, tag).html;
  const sent = withReviewTag(dir, match("rev_a"), "/x.html", carried, NONE, []);
  assert.match(sent, /<script data-lahe-document="true" src="\/x\.js"/);
  assert.equal(withReviewTag(dir, match("rev_a"), "/x.html", sent, NONE, []), sent);
  assert.equal(markServedAsDocument(sent), null);
  assert.equal(markServedAsDocument(PAGE), null);
  assert.equal(withoutReviewTag(carried), PAGE);
  assert.equal(withoutReviewTag(PAGE), PAGE);
});

test("a note goes just inside the body, or at the top", () => {
  assert.equal(placeNote("<body class=a><p>x</p>", "<i>n</i>"), "<body class=a><i>n</i><p>x</p>");
  assert.equal(placeNote("<p>x</p>", "<i>n</i>"), "<i>n</i><p>x</p>");
});

test("the server's own address comes from service.json, and is the default without it", () => {
  const dir = stateDir();
  assert.equal(currentServerOrigin(dir), "http://127.0.0.1:7817");
  fs.writeFileSync(path.join(dir, "service.json"), "not json");
  assert.equal(currentServerOrigin(dir), "http://127.0.0.1:7817");
});
