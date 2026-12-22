/*
 * read-when: Changing src/server/rendering/pandoc-install.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import {
  forgetPandoc,
  FROM,
  locate,
  pandocIsGone,
  parseVersion,
  versionCheck
} from "../../../../src/server/rendering/pandoc-install.ts";
import { PandocPendingError, REST_MS } from "../../../../src/server/rendering/pandoc-process.ts";
import { SKIP, standInPandoc } from "./support/stand-in-pandoc.ts";

const saved = { pandoc: process.env["LAHE_PANDOC"], path: process.env["PATH"] };

beforeEach(() => {
  forgetPandoc();
});

afterEach(() => {
  if (saved.pandoc === undefined) delete process.env["LAHE_PANDOC"];
  else process.env["LAHE_PANDOC"] = saved.pandoc;
  process.env["PATH"] = saved.path;
  forgetPandoc();
});

function use(file: string): void {
  process.env["LAHE_PANDOC"] = file;
}

function pendingFrom(ask: () => unknown): PandocPendingError {
  try {
    ask();
  } catch (error) {
    assert.ok(error instanceof PandocPendingError);
    return error;
  }
  return assert.fail("expected the pending error");
}

test("parseVersion reads pandoc's first line", () => {
  assert.deepEqual(parseVersion("pandoc 3.9.0.2\nFeatures: +server +lua"), { major: 3, minor: 9, text: "3.9.0" });
  assert.deepEqual(parseVersion("pandoc.exe 2.19.2"), { major: 2, minor: 19, text: "2.19.2" });
  assert.equal(parseVersion("something else"), null);
});

test("the extensions LAHE names are spelled into one --from value", () => {
  assert.equal(FROM, "gfm+fenced_divs-gfm_auto_identifiers-yaml_metadata_block-tex_math_dollars-tex_math_gfm");
});

test("LAHE_PANDOC=none is a machine with no pandoc", () => {
  use("none");
  assert.deepEqual(locate(), { path: null, reason: "missing" });
});

test("a usable pandoc is found once and kept, from LAHE_PANDOC", { skip: SKIP }, () => {
  const fake = standInPandoc();
  use(fake.script);
  assert.deepEqual(locate(), { path: fake.script, version: "3.9.0" });
  assert.deepEqual(locate(), { path: fake.script, version: "3.9.0" });
  assert.equal(fake.probes(), 1);
});

test("without LAHE_PANDOC it is the first one on PATH, and relative entries are skipped", { skip: SKIP }, () => {
  const fake = standInPandoc();
  delete process.env["LAHE_PANDOC"];
  process.env["PATH"] = ["", "relative/bin", fake.root, "/bin", "/usr/bin"].join(path.delimiter);
  assert.equal(locate().path, fake.script);
});

test("of two on PATH the earlier one is taken", { skip: SKIP }, () => {
  const first = standInPandoc();
  const second = standInPandoc();
  delete process.env["LAHE_PANDOC"];
  process.env["PATH"] = [second.root, first.root, "/bin", "/usr/bin"].join(path.delimiter);
  assert.equal(locate().path, second.script);
});

test("a pandoc that does not say its version is unreadable", { skip: SKIP }, () => {
  const fake = standInPandoc({ version: "" });
  use(fake.script);
  assert.deepEqual(locate(), { path: null, reason: "unreadable", detail: fake.script });
});

test("a pandoc below 3, or lacking a named extension, is too old", { skip: SKIP }, () => {
  for (const fake of [standInPandoc({ version: "2.19.2" }), standInPandoc({ extensions: ["+fenced_divs"] })]) {
    forgetPandoc();
    use(fake.script);
    const where = locate();
    assert.ok(where.path === null && where.reason === "too-old");
    assert.equal(where.detail, fake.script);
  }
});

test("a missing pandoc is looked for again after a minute, and not before", { skip: SKIP }, (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const fake = standInPandoc();
  const hidden = fake.script + ".later";
  fs.renameSync(fake.script, hidden);
  delete process.env["LAHE_PANDOC"];
  process.env["PATH"] = [fake.root, "/bin", "/usr/bin"].join(path.delimiter);
  use("none");
  assert.equal(locate().path, null);
  delete process.env["LAHE_PANDOC"];
  fs.renameSync(hidden, fake.script);
  t.mock.timers.tick(59999);
  assert.equal(locate().path, null);
  t.mock.timers.tick(1);
  assert.equal(locate().path, fake.script);
});

test("a pandoc that was removed counts as looked for just now", { skip: SKIP }, (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const fake = standInPandoc();
  use(fake.script);
  assert.equal(locate().path, fake.script);
  pandocIsGone();
  assert.deepEqual(locate(), { path: null, reason: "missing" });
  t.mock.timers.tick(60000);
  assert.equal(locate().path, fake.script);
});

test("beside the helper both questions are asked once, however many pages ask", { skip: SKIP }, async () => {
  const fake = standInPandoc({ holdProbe: true });
  use(fake.script);
  assert.equal(versionCheck(), null);
  const first = pendingFrom(() => locate({ background: "/a.md" }));
  const second = pendingFrom(() => locate({ background: "/b.md" }));
  assert.equal(first.stalled, false);
  assert.notEqual(first, second);
  assert.equal(first.ready, second.ready);
  assert.equal(versionCheck(), first.ready);
  fake.openProbe();
  await first.ready;
  assert.equal(versionCheck(), null);
  assert.equal(locate({ background: "/a.md" }).path, fake.script);
  assert.equal(fake.probes(), 1);
});

test("a version check that hits the limit says nothing about the installed pandoc", { skip: SKIP }, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const fake = standInPandoc({ holdProbe: true });
  t.after(() => {
    fake.openProbe();
  });
  use(fake.script);
  await pendingFrom(() => locate({ background: "/a.md", timeoutMs: 500 })).ready;
  assert.equal(pendingFrom(() => locate({ background: "/a.md" })).stalled, true);
  assert.equal(pendingFrom(() => locate()).stalled, true, "a command asks and is told the same");
  assert.equal(pendingFrom(() => locate({ timeoutMs: 500 })).stalled, true);
  fake.openProbe();
  t.mock.timers.tick(REST_MS);
  await pendingFrom(() => locate({ background: "/a.md" })).ready;
  assert.equal(locate({ background: "/a.md" }).path, fake.script);
});
