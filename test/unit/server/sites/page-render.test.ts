/*
 * read-when: Changing src/server/sites/page-render.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import type { TestContext } from "node:test";
import { REST_MS } from "../../../../src/server/rendering/pandoc-process.ts";
import { engineKey, reset, RETRY_MS, settled } from "../../../../src/server/rendering/pandoc.ts";
import { datedPage, drawPage, filesOf, isBehind, pageTime } from "../../../../src/server/sites/page-render.ts";
import type { Drawing, PageRender, RenderOptions } from "../../../../src/server/sites/page-render.ts";
import { SKIP, standInPandoc } from "../rendering/support/stand-in-pandoc.ts";
import type { StandIn } from "../rendering/support/stand-in-pandoc.ts";

const saved = { pandoc: process.env["LAHE_PANDOC"], engine: process.env["LAHE_MARKDOWN_ENGINE"] };
const held: StandIn[] = [];

beforeEach(() => {
  delete process.env["LAHE_MARKDOWN_ENGINE"];
  reset();
});

afterEach(async () => {
  for (const fake of held.splice(0)) fake.open();
  await settled(60000);
  reset();
  if (saved.pandoc === undefined) delete process.env["LAHE_PANDOC"];
  else process.env["LAHE_PANDOC"] = saved.pandoc;
  if (saved.engine === undefined) delete process.env["LAHE_MARKDOWN_ENGINE"];
  else process.env["LAHE_MARKDOWN_ENGINE"] = saved.engine;
});

function stand(): StandIn {
  const fake = standInPandoc();
  held.push(fake);
  process.env["LAHE_PANDOC"] = fake.script;
  engineKey();
  return fake;
}

let ticks = 0;

function save(file: string, text: string): string {
  fs.writeFileSync(file, text);
  ticks += 1;
  const at = new Date(1_700_000_000_000 + ticks * 1000);
  fs.utimesSync(file, at, at);
  return at.toISOString();
}

function folder(): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-page-render-")));
}

function doc(text: string): { readonly file: string; readonly at: string } {
  const file = path.join(folder(), "doc.md");
  return { file, at: save(file, text) };
}

const OPTIONS: RenderOptions = { assetPrefix: "/", mounts: {}, siteRoot: null, noFollow: false, note: "" };

function drawn(drawing: Drawing): PageRender {
  assert.equal(drawing.state, "drawn");
  return "render" in drawing ? drawing.render : assert.fail("no render");
}

function drawing(found: Drawing): Extract<Drawing, { readonly state: "drawing" }> {
  if (found.state !== "drawing") return assert.fail("expected a drawing in the making");
  return found;
}

async function finished(file: string, options: RenderOptions = OPTIONS): Promise<PageRender> {
  for (;;) {
    const found = drawPage(file, options);
    if (found.state === "drawn") return found.render;
    assert.equal(found.stalled, false);
    await found.ready;
  }
}

function slowPandoc(t: TestContext): { readonly runs: () => number; readonly quick: () => void } {
  const real = childProcess.execFile;
  let slow = true;
  let runs = 0;
  t.mock.method(childProcess, "execFile", (...args: Parameters<typeof childProcess.execFile>) => {
    const [, list, , done] = args;
    if (!Array.isArray(list) || !list.includes("--to")) return Reflect.apply(real, childProcess, args);
    runs += 1;
    if (!slow) return Reflect.apply(real, childProcess, args);
    const child = { stdin: { on: () => ({ end: () => undefined }) }, kill: () => true };
    setImmediate(() => {
      if (typeof done === "function") Reflect.apply(done, null, [Object.assign(new Error("killed"), { signal: "SIGKILL" }), "", ""]);
    });
    return child;
  });
  return {
    runs: () => runs,
    quick: () => {
      slow = false;
    }
  };
}

test("saved again while it is drawn: the first drawing is shown when it finishes, then the second", { skip: SKIP }, async () => {
  const fake = stand();
  const { file, at } = doc("HOLD version one\n");
  const first = drawing(drawPage(file, OPTIONS));
  assert.equal(first.shown, null);
  const second = save(file, "version two\n");
  fake.open();
  await first.ready;
  const next = drawing(drawPage(file, OPTIONS));
  assert.match(next.shown?.html ?? "", /version one/, "finished work is shown");
  assert.equal(next.shown?.drawnFrom, at);
  await next.ready;
  const last = drawn(drawPage(file, OPTIONS));
  assert.match(last.html, /version two/);
  assert.equal(last.drawnFrom, second);
  assert.equal(fake.starts(), 2);
});

test("ten saves during one drawing cost one more drawing, not ten", { skip: SKIP }, async () => {
  const fake = stand();
  const { file } = doc("HOLD start\n");
  const first = drawing(drawPage(file, OPTIONS));
  for (let i = 0; i < 10; i += 1) {
    save(file, "save " + String(i) + "\n");
    drawing(drawPage(file, OPTIONS));
  }
  fake.open();
  await first.ready;
  assert.match((await finished(file)).html, /save 9/);
  assert.equal(fake.starts(), 2);
});

test("a source saved while it is being read is drawn again by the next ask", { skip: SKIP }, async (t) => {
  stand();
  const { file } = doc("read first\n");
  const real = fs.readFileSync;
  let once = true;
  t.mock.method(fs, "readFileSync", (...args: Parameters<typeof fs.readFileSync>) => {
    const out: unknown = Reflect.apply(real, fs, args);
    if (args[0] === file && once) {
      once = false;
      save(file, "saved meanwhile\n");
    }
    return out;
  });
  await drawing(drawPage(file, OPTIONS)).ready;
  assert.match((await finished(file)).html, /saved meanwhile/);
});

test("slow three times: plain, then drawn again after its time, and the page's time moves one millisecond", { skip: SKIP }, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  stand();
  const slow = slowPandoc(t);
  const { file, at } = doc("plain words\n");
  const ask = async (): Promise<void> => {
    const found = drawing(drawPage(file, OPTIONS));
    await found.ready;
  };
  await ask();
  assert.equal(drawing(drawPage(file, OPTIONS)).stalled, true);
  t.mock.timers.tick(REST_MS);
  await ask();
  t.mock.timers.tick(REST_MS);
  await ask();
  const plain = drawn(drawPage(file, OPTIONS));
  assert.match(plain.note ?? "", /3 times, so it is drawn plain for now/);
  assert.equal(plain.drawnFrom, at);
  assert.equal(slow.runs(), 3);

  t.mock.timers.tick(RETRY_MS - 1);
  drawn(drawPage(file, OPTIONS));
  assert.equal(pageTime(file), at);
  assert.equal(slow.runs(), 3, "one millisecond before: no run");

  t.mock.timers.tick(1);
  const again = drawing(drawPage(file, OPTIONS));
  assert.equal(again.shown?.html, plain.html, "the plain page is shown meanwhile");
  assert.equal(isBehind(file), true);
  await again.ready;
  assert.equal(slow.runs(), 4);
  const stillPlain = drawn(drawPage(file, OPTIONS));
  assert.match(stillPlain.note ?? "", /4 times/);
  assert.equal(stillPlain.drawnFrom, at, "a plain page replacing a plain one is no news to an open page");
  t.mock.timers.tick(RETRY_MS - 1);
  drawn(drawPage(file, OPTIONS));
  assert.equal(slow.runs(), 4, "slow again: it stays until the next time");

  slow.quick();
  t.mock.timers.tick(1);
  await drawing(drawPage(file, OPTIONS)).ready;
  const better = drawn(drawPage(file, OPTIONS));
  assert.equal(better.note, null);
  assert.equal(Date.parse(better.drawnFrom), Date.parse(at) + 1);
  assert.equal(pageTime(file), better.drawnFrom);
  assert.equal(isBehind(file), false);
});

test("pandoc missing, then installed: the first ask waits and the plain page is not offered", { skip: SKIP }, async () => {
  process.env["LAHE_PANDOC"] = "none";
  const { file } = doc("some words\n");
  drawn(drawPage(file, OPTIONS));
  const fake = stand();
  reset();
  const found = drawing(drawPage(file, OPTIONS));
  assert.equal(found.shown, null, "asking about the version: nothing to show");
  await found.ready;
  await finished(file);
  assert.equal(fake.starts(), 1);
});

test("a drawing with other options is never shown in place of this one", { skip: SKIP }, async () => {
  const fake = stand();
  const { file } = doc("first\n");
  await finished(file);
  save(file, "HOLD second\n");
  assert.match(drawing(drawPage(file, OPTIONS)).shown?.html ?? "", /first/);
  assert.equal(drawing(drawPage(file, { ...OPTIONS, note: null })).shown, null);
  fake.open();
});

test("the reload check: the file's own time until something is drawn, then the version shown", { skip: SKIP }, async () => {
  const fake = stand();
  const { file, at } = doc("first\n");
  assert.equal(pageTime(file), at);
  assert.equal(isBehind(file), false);
  assert.equal(pageTime(path.join(folder(), "none.md")), null);
  await finished(file);
  const next = save(file, "HOLD second\n");
  assert.equal(pageTime(file), at, "the version shown, while the next is drawn");
  assert.equal(isBehind(file), true);
  await settled(100);
  assert.equal(fake.starts(), 2, "asking starts the drawing");
  fake.open();
  await settled(60000);
  assert.equal(pageTime(file), next);
  assert.equal(isBehind(file), false);
});

test("a rendered page says which version of its source it shows", () => {
  process.env["LAHE_MARKDOWN_ENGINE"] = "marked";
  const { file, at } = doc("words\n");
  const render = drawn(drawPage(file, OPTIONS));
  assert.match(datedPage(render), new RegExp('<meta name="lahe-drawn-from" content="' + at + '"></head>'));
});

test("a drawing's addresses are read out once, and a file made later is named by the next load", (t) => {
  process.env["LAHE_MARKDOWN_ENGINE"] = "marked";
  const home = process.env["LAHE_HOME_DIR"];
  t.after(() => {
    if (home === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = home;
  });
  process.env["LAHE_HOME_DIR"] = fs.realpathSync(os.tmpdir());
  const here = folder();
  const file = path.join(here, "doc.md");
  const prefix = "/.lahe-source/aaaaaaaaaaaaaaaa/";
  const beside = folder();
  save(file, "<img src=\"" + prefix + "late.png\">\n");
  const options: RenderOptions = { ...OPTIONS, assetPrefix: prefix, mounts: { [prefix]: beside } };
  const render = drawn(drawPage(file, options));
  assert.deepEqual(filesOf(render, options).files, []);
  fs.writeFileSync(path.join(beside, "late.png"), "x");
  assert.deepEqual(filesOf(render, options).files, [path.join(beside, "late.png")]);
  Reflect.set(render, "html", "");
  assert.deepEqual(filesOf(render, options).files, [path.join(beside, "late.png")]);
});

test("64 pages are kept, the least used leaving first, and a page being drawn does not leave", { skip: SKIP }, () => {
  const fake = stand();
  const busy = doc("HOLD busy\n").file;
  const inTheMaking = drawing(drawPage(busy, OPTIONS));
  process.env["LAHE_MARKDOWN_ENGINE"] = "marked";
  const oldest = doc("oldest\n").file;
  const second = doc("second\n").file;
  const oldestRender = drawn(drawPage(oldest, OPTIONS));
  const secondRender = drawn(drawPage(second, OPTIONS));
  for (let i = 0; i < 61; i += 1) drawn(drawPage(doc("n" + String(i) + "\n").file, OPTIONS));
  assert.equal(drawn(drawPage(oldest, OPTIONS)), oldestRender, "64 pages: all still here");
  drawn(drawPage(doc("one more\n").file, OPTIONS));
  assert.equal(drawn(drawPage(oldest, OPTIONS)), oldestRender, "used since, so it stays");
  assert.notEqual(drawn(drawPage(second, OPTIONS)), secondRender, "the least used left");
  delete process.env["LAHE_MARKDOWN_ENGINE"];
  const same = drawing(drawPage(busy, OPTIONS));
  assert.equal(same.ready, inTheMaking.ready, "the page being drawn did not leave");
  fake.open();
});
