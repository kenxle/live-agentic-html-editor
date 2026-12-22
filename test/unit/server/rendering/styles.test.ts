/*
 * read-when: Changing src/server/rendering/styles.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { install } from "../../../../src/server/rendering/style-install.ts";
import { answer, copyBeside, linkTag, list, reservedRest } from "../../../../src/server/rendering/styles.ts";
import { stylesRoot } from "../../../../src/server/store/state-dir.ts";

const FIXTURES = path.join(import.meta.dirname, "..", "..", "..", "fixtures", "styles");

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function tempState(): string {
  return path.join(tempDir("lahe-styles-state-"), "state");
}

function copyFixture(fixture: string, name?: string): string {
  const target = path.join(tempDir("lahe-styles-src-"), name ?? fixture);
  fs.cpSync(path.join(FIXTURES, fixture), target, { recursive: true });
  return target;
}

function assertRefused(result: { readonly ok: boolean; readonly reason?: string }, pattern: RegExp, label?: string): void {
  assert.equal(result.ok, false, (label ?? "") + " should be refused");
  assert.match(result.reason ?? "", pattern, label);
}

const EVIL = "@import url(https://evil.example/x.css);\nbody{color:red}\n";

interface Listing {
  readonly styles: readonly { readonly id: string; readonly name: string; readonly description: string; readonly palette: readonly string[] }[];
}

function isListing(value: unknown): value is Listing {
  return typeof value === "object" && value !== null && "styles" in value && Array.isArray(value.styles);
}

function index(state: string): Listing {
  const served = answer(state, ["index.json"]);
  assert.ok(served.status === 200);
  const parsed: unknown = JSON.parse(served.body.toString("utf8"));
  assert.ok(isListing(parsed));
  return parsed;
}

test("V22: the installed list is built from checked metadata, and leaves out a hand-copied folder that breaks the rules", () => {
  const state = tempState();
  assert.equal(install(state, copyFixture("sample")).ok, true);
  assert.equal(install(state, copyFixture("sample-dark")).ok, true);
  const root = stylesRoot(state);

  const badMeta = path.join(root, "bad-meta");
  fs.cpSync(path.join(FIXTURES, "sample"), badMeta, { recursive: true });
  fs.writeFileSync(path.join(badMeta, "metadata.json"), JSON.stringify({ name: "<img src=x onerror=alert(1)>" }));
  const badSheet = path.join(root, "bad-sheet");
  fs.cpSync(path.join(FIXTURES, "sample"), badSheet, { recursive: true });
  fs.appendFileSync(path.join(badSheet, "style.css"), "\na{background:url(https://example.com/x)}");
  const badId = path.join(root, "Bad_Id");
  fs.cpSync(path.join(FIXTURES, "sample"), badId, { recursive: true });
  fs.mkdirSync(path.join(root, ".sample.new-123"));

  const served = index(state);
  assert.deepEqual(served.styles.map((s) => s.id), ["sample", "sample-dark"]);
  assert.deepEqual(served.styles[0], {
    id: "sample",
    name: "Sample",
    description: "A made-up style for the test suite: a cream page, dark brown ink, a green accent and one made-up face.",
    palette: ["#fbf3e4", "#2b1d0e", "#1f6b3a"]
  });

  const listed = list(state);
  const byId = new Map(listed.map((entry): [string, typeof entry] => [entry.id, entry]));
  assert.equal(byId.get("sample")?.ok, true);
  const meta = byId.get("bad-meta");
  assert.ok(meta !== undefined && !meta.ok);
  assert.match(meta.reason, /name/);
  const sheetEntry = byId.get("bad-sheet");
  assert.ok(sheetEntry !== undefined && !sheetEntry.ok);
  assert.match(sheetEntry.reason, /url\(/);
  assert.equal(byId.has("Bad_Id"), false, "a folder whose name is not an id is not listed at all");
});

test("the list is sorted by name, and an empty or missing styles folder lists nothing", () => {
  const state = tempState();
  assert.deepEqual(index(state), { styles: [] });
  assert.deepEqual(list(state), []);
});

test("install refuses a UTF-16 sheet, and a page server refuses one copied in by hand", () => {
  const state = tempState();
  const folder = copyFixture("sample");
  fs.writeFileSync(path.join(folder, "style.css"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(EVIL, "utf16le")]));
  assertRefused(install(state, folder), /UTF-16|byte-order/i, "install");

  assert.equal(install(state, copyFixture("sample")).ok, true);
  const installed = path.join(stylesRoot(state), "sample", "style.css");
  fs.writeFileSync(installed, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(EVIL, "utf16le")]));
  const served = answer(state, ["sample", "style.css"]);
  assert.equal(served.status, 404);
  assert.match(served.refused?.[0]?.reason ?? "", /UTF-16|byte-order/i);
});

test("the serve cache sees a rewrite that keeps the size, the modification time and the inode", () => {
  const state = tempState();
  assert.equal(install(state, copyFixture("sample")).ok, true);
  const installed = path.join(stylesRoot(state), "sample", "style.css");
  const when = new Date(Math.floor(Date.now() / 1000) * 1000 - 60000);
  fs.utimesSync(installed, when, when);
  assert.equal(answer(state, ["sample", "style.css"]).status, 200);

  const before = fs.statSync(installed);
  const good = fs.readFileSync(installed, "utf8");
  const bad = "a{background:url(https://evil.example/x)}";
  fs.writeFileSync(installed, bad + " ".repeat(Buffer.byteLength(good) - Buffer.byteLength(bad)));
  fs.utimesSync(installed, when, when);
  const after = fs.statSync(installed);
  assert.equal(after.size, before.size);
  assert.equal(after.mtimeMs, before.mtimeMs);
  assert.equal(after.ino, before.ino);
  assert.equal(answer(state, ["sample", "style.css"]).status, 404);
});

function installed(): { readonly state: string; readonly folder: string } {
  const state = tempState();
  const done = install(state, copyFixture("sample"));
  assert.ok(done.ok);
  return { state, folder: done.folder };
}

test("a style's sheet, fonts and list are answered, and every other shape is a 404", () => {
  const { state, folder } = installed();
  const sheet = answer(state, ["sample", "style.css"]);
  assert.ok(sheet.status === 200);
  assert.equal(sheet.type, "text/css; charset=utf-8");
  assert.deepEqual(sheet.body, fs.readFileSync(path.join(folder, "style.css")));
  const font = answer(state, ["sample", "fonts", "sample-face.woff2"]);
  assert.ok(font.status === 200);
  assert.equal(font.type, "font/woff2");
  const listing = answer(state, ["index.json"]);
  assert.ok(listing.status === 200);
  assert.equal(listing.type, "application/json; charset=utf-8");
  for (const rest of [[], ["sample"], ["sample", "metadata.json"], ["sample", "DESIGN.md"], ["sample", "fonts", "nope.woff2"], ["sample", "fonts", "../style.css"], ["gone", "style.css"], ["international", "style.css"], ["index.json", "x"]]) {
    assert.deepEqual(answer(state, rest), { status: 404 }, rest.join("/"));
  }
});

test("the reserved segment, and the one line a document carries", () => {
  assert.deepEqual(reservedRest("/a/.lahe-styles/sample/style.css"), ["sample", "style.css"]);
  assert.deepEqual(reservedRest("/.lahe-styles/x/.lahe-styles/index.json"), ["index.json"]);
  assert.equal(reservedRest("/a/style.css"), null);
  assert.equal(linkTag("sample"), '<link rel="stylesheet" href="./.lahe-styles/sample/style.css">');
});

test("a file with two hard links, or in a folder that is a symlink, is not served", () => {
  const { state, folder } = installed();
  fs.linkSync(path.join(folder, "style.css"), path.join(tempDir("lahe-styles-hard-"), "other.css"));
  const linked = answer(state, ["sample", "style.css"]);
  assert.equal(linked.status, 404);
  assert.match(linked.refused?.[0]?.reason ?? "", /more than one hard link/);

  const second = installed();
  const moved = path.join(tempDir("lahe-styles-moved-"), "sample");
  fs.renameSync(second.folder, moved);
  fs.symlinkSync(moved, second.folder);
  const through = answer(second.state, ["sample", "style.css"]);
  assert.equal(through.status, 404);
  assert.match(through.refused?.[0]?.reason ?? "", /symlink/);
});

test("a file that has not changed is not read again", (t) => {
  const { state } = installed();
  assert.equal(answer(state, ["sample", "style.css"]).status, 200);
  const read = t.mock.method(fs, "readFileSync");
  assert.equal(answer(state, ["sample", "style.css"]).status, 200);
  assert.equal(read.mock.callCount(), 0);
});

test("copyBeside writes the checked sheet and fonts beside a file", () => {
  const { state, folder } = installed();
  const target = tempDir("lahe-styles-beside-");
  assert.deepEqual(copyBeside(state, "sample", target), { copied: true });
  const beside = path.join(target, ".lahe-styles", "sample");
  assert.deepEqual(fs.readFileSync(path.join(beside, "style.css")), fs.readFileSync(path.join(folder, "style.css")));
  assert.ok(fs.existsSync(path.join(beside, "fonts", "sample-face.woff2")));
});

test("copyBeside copies nothing for a style that fails, and refuses a symlink in the way", () => {
  const { state, folder } = installed();
  const target = tempDir("lahe-styles-beside-");
  fs.appendFileSync(path.join(folder, "style.css"), "\na{background:url(https://example.com/x)}");
  const failed = copyBeside(state, "sample", target);
  assert.ok(!failed.copied);
  assert.match(failed.reason, /url\(/);
  assert.deepEqual(fs.readdirSync(target), []);
  assert.deepEqual(copyBeside(state, "gone", target), { copied: false, reason: "gone is not installed" });

  const second = installed();
  const elsewhere = tempDir("lahe-styles-elsewhere-");
  fs.symlinkSync(elsewhere, path.join(target, ".lahe-styles"));
  assert.throws(() => copyBeside(second.state, "sample", target), /symlink/);
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});
