/*
 * read-when: Changing src/server/rendering/pandoc.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { PandocPendingError, REST_MS, TIMEOUT_MS } from "../../../../src/server/rendering/pandoc-process.ts";
import {
  busy,
  engineKey,
  FILTER,
  NO_DATA_DIR,
  NONCE,
  render,
  reset,
  RETRY_MS,
  settled,
  within
} from "../../../../src/server/rendering/pandoc.ts";
import type { RenderOptions, RenderOutcome } from "../../../../src/server/rendering/pandoc.ts";
import { alive, MARK, SKIP, standInPandoc, until } from "./support/stand-in-pandoc.ts";
import type { StandIn, StandInOptions } from "./support/stand-in-pandoc.ts";

const saved = { pandoc: process.env["LAHE_PANDOC"], engine: process.env["LAHE_MARKDOWN_ENGINE"] };
const held: StandIn[] = [];

beforeEach(() => {
  delete process.env["LAHE_MARKDOWN_ENGINE"];
  reset();
});

afterEach(async () => {
  for (const fake of held.splice(0)) {
    fake.open();
    fake.openProbe();
  }
  await settled(60000);
  reset();
  if (saved.pandoc === undefined) delete process.env["LAHE_PANDOC"];
  else process.env["LAHE_PANDOC"] = saved.pandoc;
  if (saved.engine === undefined) delete process.env["LAHE_MARKDOWN_ENGINE"];
  else process.env["LAHE_MARKDOWN_ENGINE"] = saved.engine;
});

function stand(options: StandInOptions = {}): StandIn {
  const fake = standInPandoc(options);
  held.push(fake);
  process.env["LAHE_PANDOC"] = fake.script;
  return fake;
}

const BOOM = ["cat >/dev/null", "echo boom >&2", "exit 3"];

function pendingFrom(ask: () => unknown): PandocPendingError {
  try {
    ask();
  } catch (error) {
    assert.ok(error instanceof PandocPendingError);
    return error;
  }
  return assert.fail("expected the pending error");
}

async function beside(text: string, options: RenderOptions = {}): Promise<RenderOutcome> {
  for (;;) {
    try {
      return render(text, { background: "/doc.md", ...options });
    } catch (error) {
      if (!(error instanceof PandocPendingError) || error.stalled) throw error;
      await error.ready;
    }
  }
}

async function stalls(ask: Promise<unknown>): Promise<void> {
  await assert.rejects(ask, (error) => error instanceof PandocPendingError && error.stalled);
}

test("LAHE_MARKDOWN_ENGINE=marked forces marked and says nothing", () => {
  process.env["LAHE_MARKDOWN_ENGINE"] = "Marked";
  assert.deepEqual(render("# x"), { html: null, reason: "forced", note: null });
  assert.equal(engineKey(), "marked:forced");
});

test("ignoreEnv asks for pandoc anyway", { skip: SKIP }, () => {
  stand();
  process.env["LAHE_MARKDOWN_ENGINE"] = "marked";
  assert.equal(render("words", { ignoreEnv: true }).reason, null);
});

test("LAHE_PANDOC=none acts as a machine with no pandoc, with a log line", () => {
  process.env["LAHE_PANDOC"] = "none";
  const out = render("# x");
  assert.equal(out.html, null);
  assert.equal(out.reason, "missing");
  assert.equal(
    out.note,
    "pandoc is not installed, so Markdown fenced divs (::: blocks) render as plain text. Install pandoc 3 or newer (pandoc.org) to draw them."
  );
  assert.equal(engineKey(), "marked:missing");
});

test("an old pandoc and an unreadable one say so", { skip: SKIP }, () => {
  stand({ version: "2.19.2" });
  assert.equal(
    render("x").note,
    "pandoc 2.19.2 is older than 3.0 or lacks a gfm extension Lahe names, so Markdown fenced divs render as plain text. Install pandoc 3 or newer."
  );
  reset();
  const unreadable = stand({ version: "" });
  assert.equal(
    render("x").note,
    "pandoc at " + unreadable.script + " did not answer --version, so Markdown fenced divs render as plain text."
  );
});

test("the filter and the absent data folder sit beside the module", () => {
  assert.equal(fs.existsSync(FILTER), true);
  assert.match(FILTER, /src\/server\/rendering\/lahe_render\.lua$/);
  assert.equal(fs.existsSync(NO_DATA_DIR), false);
  assert.match(NONCE, /^[0-9a-f]{32}$/);
});

test("the filter touches nothing outside the document: no io, os, pipe or mediabag", () => {
  const code = fs.readFileSync(FILTER, "utf8").split("\n").filter((line) => !/^\s*--/.test(line)).join("\n");
  assert.doesNotMatch(code, /\bio\.|\bos\.|pandoc\.pipe|mediabag|pandoc\.read|require\s*\(/);
});

test("pandoc is asked with these arguments and no shell", { skip: SKIP }, (t) => {
  const fake = stand();
  const spy = t.mock.method(childProcess, "spawnSync");
  const out = render("words");
  assert.ok(out.html !== null && out.html.includes(MARK));
  const call = spy.mock.calls.at(-1);
  assert.ok(call !== undefined);
  const args: readonly unknown[] = call.arguments;
  assert.equal(args[0], fake.script);
  assert.deepEqual(args[1], [
    "--from",
    "gfm+fenced_divs-gfm_auto_identifiers-yaml_metadata_block-tex_math_dollars-tex_math_gfm",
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
  ]);
  assert.equal(engineKey(), "pandoc:" + fake.script + ":3.9.0");
});

test("a failure is kept both ways: the same text does not run again", { skip: SKIP }, async () => {
  const fake = stand({ render: BOOM });
  const first = render("::: callout-req\nx\n:::\n");
  assert.equal(first.reason, "failed");
  assert.equal(
    first.note,
    "pandoc could not render a page (boom), so it was drawn with marked and its ::: blocks show as plain text."
  );
  assert.equal((await beside("::: callout-req\nx\n:::\n")).reason, "failed");
  assert.equal(fake.starts(), 1);
  await beside("other");
  assert.equal(render("other").reason, "failed");
  assert.equal(fake.starts(), 2);
});

test("only 64 answers are kept, and the one used longest ago goes first", { skip: SKIP }, () => {
  const fake = stand();
  for (let i = 0; i < 64; i += 1) render("text " + String(i));
  render("text 0");
  render("text 64");
  assert.equal(fake.starts(), 65);
  render("text 0");
  assert.equal(fake.starts(), 65);
  render("text 1");
  assert.equal(fake.starts(), 66);
});

test("a pandoc uninstalled after it was found is forgotten, and the note says not installed", { skip: SKIP }, async () => {
  const fake = stand();
  render("before");
  fs.renameSync(fake.script, fake.script + ".gone");
  const out = render("after uninstall");
  assert.equal(out.reason, "missing");
  assert.match(out.note, /not installed/);
  assert.equal(render("before").reason, "missing", "every kept answer is dropped");
  reset();
  fs.renameSync(fake.script + ".gone", fake.script);
  await beside("again");
  fs.renameSync(fake.script, fake.script + ".gone");
  assert.equal((await beside("gone beside the helper")).reason, "missing");
});

test("input over the cap is refused before pandoc starts, however it is asked", { skip: SKIP }, () => {
  const fake = stand();
  for (const options of [{}, { background: "/doc.md" }]) {
    reset();
    render("warm");
    const out = render("x".repeat(8 * 1024 * 1024 + 1), options);
    assert.equal(out.reason, "failed");
    assert.match(out.note, /larger than 8 MB/);
  }
  assert.equal(fake.starts(), 2);
});

test("a command past the limit is told so, never given a marked page, and remembers nothing", { skip: SKIP }, async () => {
  const fake = stand();
  assert.equal(pendingFrom(() => render("HOLD on", { timeoutMs: 1000 })).stalled, true);
  for (const pid of fake.pids()) await until(() => !alive(pid));
  fake.open();
  assert.match(render("HOLD on").html ?? "", /<p>HOLD on<\/p>/);
  assert.equal(fake.starts(), 2);
});

test("a render that hits the limit rests, then runs again", { skip: SKIP }, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const fake = stand();
  await beside("words");
  await stalls(beside("HOLD on", { timeoutMs: 1000 }));
  assert.equal(pendingFrom(() => render("HOLD on", { background: "/doc.md" })).stalled, true);
  assert.equal(pendingFrom(() => render("HOLD on")).stalled, true, "a command is told the same");
  assert.equal(fake.starts(), 2);
  fake.open();
  t.mock.timers.tick(REST_MS);
  assert.match((await beside("HOLD on")).html ?? "", /<p>HOLD on<\/p>/);
});

test("a document pandoc never finishes is drawn plain after three tries, and tried again much later", { skip: SKIP }, async (t) => {
  assert.equal(RETRY_MS, 1800000);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const fake = stand();
  await beside("words");
  const ask = (): Promise<RenderOutcome> => beside("HOLD on", { timeoutMs: 1000 });
  await stalls(ask());
  t.mock.timers.tick(REST_MS);
  await stalls(ask());
  t.mock.timers.tick(REST_MS);
  const plain = await ask();
  assert.equal(plain.html, null, "null means draw it with marked");
  assert.equal(plain.reason, "slow");
  const askAgainAt = Date.now() + RETRY_MS;
  assert.equal("askAgainAt" in plain ? plain.askAgainAt : 0, askAgainAt);
  assert.equal(
    plain.note,
    "pandoc did not finish a page in time, 3 times, so it is drawn plain for now. It is tried again after " +
      new Date(askAgainAt).toISOString() +
      "."
  );
  t.mock.timers.tick(RETRY_MS - 1000);
  assert.equal((await ask()).html, null);
  assert.equal(render("HOLD on").reason, "slow");
  assert.equal(fake.starts(), 4, "no more tries while its page stays open");
  t.mock.timers.tick(1000);
  assert.match((await ask()).note ?? "", /4 times/);
  assert.equal(fake.starts(), 5);
  t.mock.timers.tick(RETRY_MS);
  fake.open();
  assert.match((await beside("HOLD on")).html ?? "", /<p>HOLD on<\/p>/);
});

test("a render the machine had no room to start rests the text and does not count", { skip: SKIP }, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const fake = stand();
  await beside("words");
  const noRoom = (): never => {
    throw Object.assign(new Error("EAGAIN"), { code: "EAGAIN" });
  };
  const full = t.mock.method(childProcess, "execFile", noRoom);
  for (let i = 0; i < 4; i += 1) {
    await stalls(beside("later"));
    assert.equal(pendingFrom(() => render("later", { background: "/doc.md" })).stalled, true);
    t.mock.timers.tick(REST_MS);
  }
  full.mock.restore();
  assert.match((await beside("later")).html ?? "", /<p>later<\/p>/);
  assert.equal(fake.starts(), 2);
});

test("one text is rendered once, and one page has one render waiting", { skip: SKIP }, async () => {
  const fake = stand();
  await beside("words");
  const first = pendingFrom(() => render("HOLD one", { background: "/a.md" }));
  assert.equal(first.stalled, false);
  const sameText = pendingFrom(() => render("HOLD one", { background: "/b.md" }));
  const sameAgain = pendingFrom(() => render("HOLD one", { background: "/a.md" }));
  const samePage = pendingFrom(() => render("HOLD two", { background: "/a.md" }));
  assert.equal(sameText.ready, first.ready);
  assert.equal(sameAgain.ready, first.ready);
  assert.equal(samePage.ready, first.ready);
  assert.equal(busy(), true);
  fake.open();
  await first.ready;
  assert.equal(busy(), false);
  assert.match(render("HOLD one", { background: "/a.md" }).html ?? "", /<p>HOLD one<\/p>/);
  assert.match((await beside("HOLD two", { background: "/a.md" })).html ?? "", /<p>HOLD two<\/p>/);
  assert.equal(fake.starts(), 3);
});

test("settled waits for what was asked for, within gives up after its time, and neither leaves a timer", { skip: SKIP }, async (t) => {
  const fake = stand();
  await beside("words");
  pendingFrom(() => render("HOLD on", { background: "/doc.md" }));
  await settled(10);
  assert.equal(busy(), true);
  fake.open();
  await settled(60000);
  assert.equal(busy(), false);
  const spy = t.mock.method(globalThis, "clearTimeout");
  await within(Promise.resolve(), 60000);
  assert.equal(spy.mock.callCount(), 1);
  await within(new Promise(() => undefined), 5);
});

test("the helper's render and a command's give the same bytes", async (t) => {
  delete process.env["LAHE_PANDOC"];
  if (engineKey().startsWith("marked:")) {
    t.skip("pandoc 3 is not installed here");
    return;
  }
  const text = "# T\n\n::: callout-req\n**R1.** caf\u00e9 \u201cquoted\u201d\n:::\n\n" + "A long line. ".repeat(20000);
  const here = render(text, { timeoutMs: TIMEOUT_MS });
  reset();
  assert.equal((await beside(text)).html, here.html);
});
