/*
 * read-when: Changing what the script tag may say, or what a missing or wrong value does.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { readScriptConfig, resolveConfig } from "../../../../../src/browser/review-layer/boot/script-config.ts";
import type { TagReader } from "../../../../../src/browser/review-layer/boot/script-config.ts";
import { DEFAULT_HELPER_ORIGIN } from "../../../../../src/contract/helper-address.ts";
import { ALIAS_MAX, FRAMES_ALLOW, NOTES_ON, SCRIPT_ATTR, SCRIPT_SELECTOR } from "../../../../../src/contract/script-tag.ts";

type Attributes = Readonly<Record<string, string>>;

const NO_PAGE = { querySelector: () => null };

function tagWith(attributes: Attributes): TagReader {
  return { getAttribute: (name) => attributes[name] ?? null };
}

const reviewed = (more: Attributes = {}): TagReader =>
  tagWith({ [SCRIPT_ATTR.REVIEW]: "rev-abc", [SCRIPT_ATTR.TOKEN]: "tok-1", ...more });

const list = (attribute: string, value: string) => resolveConfig(NO_PAGE, {}, reviewed({ [attribute]: value }));

test("the config is read from the running script, and an option wins over it", () => {
  const tag = reviewed({ [SCRIPT_ATTR.HELPER]: "http://127.0.0.1:9999" });
  assert.deepEqual(readScriptConfig(NO_PAGE, tag), {
    review: "rev-abc",
    token: "tok-1",
    helper: "http://127.0.0.1:9999",
    frames: null,
    start: null,
    notes: null,
    documentPage: null,
    from: "currentScript"
  });
  const merged = resolveConfig(NO_PAGE, { review: "rev-other" }, tag);
  assert.equal(merged.review, "rev-other");
  assert.equal(merged.token, "tok-1");
  assert.equal(merged.from, "options");
  assert.equal(resolveConfig(NO_PAGE, { token: null }, tag).token, null, "a token given as none is none");
  assert.equal(resolveConfig(NO_PAGE, { helper: "http://127.0.0.1:1" }, tag).helper, "http://127.0.0.1:1");
});

test("without a running script the first tag that names a review is read", () => {
  const asked: string[] = [];
  const page = {
    querySelector: (selector: string) => {
      asked.push(selector);
      return reviewed();
    }
  };
  assert.equal(readScriptConfig(page, null).from, "selector");
  assert.equal(readScriptConfig(page, tagWith({})).review, "rev-abc", "a running script with no review is not the tag");
  assert.deepEqual(asked, [SCRIPT_SELECTOR, SCRIPT_SELECTOR]);
});

test("no tag and no option is no configuration, and the server's address has a default", () => {
  assert.deepEqual(readScriptConfig(NO_PAGE, null), {
    review: null,
    token: null,
    helper: null,
    frames: null,
    start: null,
    notes: null,
    documentPage: null,
    from: null
  });
  assert.equal(readScriptConfig(null).review, null);
  assert.equal(resolveConfig(NO_PAGE, {}, null).helper, DEFAULT_HELPER_ORIGIN);
});

test("the notes mark and the document mark are on for their one value only", () => {
  for (const [attribute, read] of [
    [SCRIPT_ATTR.NOTES, "notes"],
    [SCRIPT_ATTR.DOCUMENT, "documentPage"]
  ] as const) {
    assert.equal(list(attribute, NOTES_ON)[read], true, attribute);
    for (const value of ["yes", "TRUE", "1", ""]) assert.equal(list(attribute, value)[read], false, attribute + " " + value);
    assert.equal(resolveConfig(NO_PAGE, {}, reviewed())[read], false);
  }
});

test("a page starts hidden for the word hidden, in any case of letters", () => {
  assert.equal(list(SCRIPT_ATTR.START, "hidden").startsHidden, true);
  assert.equal(list(SCRIPT_ATTR.START, "Hidden").startsHidden, true);
  assert.equal(list(SCRIPT_ATTR.START, "closed").startsHidden, false);
  assert.equal(resolveConfig(NO_PAGE, {}, reviewed()).startsHidden, false);
});

test("the frames attribute is read off the tag as it stands", () => {
  assert.equal(readScriptConfig(NO_PAGE, reviewed({ [SCRIPT_ATTR.FRAMES]: FRAMES_ALLOW })).frames, FRAMES_ALLOW);
  assert.equal(list(SCRIPT_ATTR.FRAMES, FRAMES_ALLOW).frames, FRAMES_ALLOW);
});

test("an old address is taken only when it is a plain loopback origin", () => {
  const given = ["http://127.0.0.1:4000", "http://localhost:4001", "http://example.com", "https://127.0.0.1:4000", "//127.0.0.1:1", 7];
  assert.deepEqual(list(SCRIPT_ATTR.ALIASES, JSON.stringify(given)).aliases, ["http://127.0.0.1:4000", "http://localhost:4001"]);
});

test("an old path is taken only when it is absolute, and a spelling only when it is an origin and a path", () => {
  assert.deepEqual(list(SCRIPT_ATTR.PATH_ALIASES, '["/a.html","b.html","/c d.html",null]').pathAliases, ["/a.html"]);
  const spellings = ["http://notes.lahe:80 /a.html", "https://notes.lahe /a.html", "http://notes.lahe", "http://notes.lahe b.html"];
  assert.deepEqual(list(SCRIPT_ATTR.SPELLINGS, JSON.stringify(spellings)).spellings, ["http://notes.lahe:80 /a.html"]);
});

test("a list that is no list, or longer than the limit, is an empty one", () => {
  const long = (count: number): string => JSON.stringify([...Array(count).keys()].map((at) => "/" + String(at)));
  for (const value of ["not json", "{}", '"/a.html"', long(ALIAS_MAX + 1), long(1000)]) {
    assert.deepEqual(list(SCRIPT_ATTR.PATH_ALIASES, value).pathAliases, [], value.slice(0, 20));
  }
  assert.equal(list(SCRIPT_ATTR.PATH_ALIASES, long(ALIAS_MAX)).pathAliases.length, ALIAS_MAX);
  assert.deepEqual(resolveConfig(NO_PAGE, {}, reviewed()).aliases, []);
});
