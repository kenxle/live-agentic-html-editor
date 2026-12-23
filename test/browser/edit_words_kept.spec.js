// read-when: Changing how an edit is undone, split or opened again, or when words the reviewer wrote or kept are lost.

// Words in an edit are never lost, on the real boot
// (docs/features/20261112.01_typescript_migration/slices/B11-spec.md). The page
// is a static one with no helper: what matters is the page and what this
// browser holds. Typing is real key presses.

"use strict";

const { test, expect, startStaticServer, pollPage, placeCaret } = require("../helpers");

const REWORDED = "Start slower than you think you should.";
const PAGE = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>Steady pace</title></head><body><main>',
  '<h1 id="title">Coming back after a layoff</h1>',
  '<p id="first">Runners come back too fast.</p>',
  '<blockquote id="quote">Easy days easy, hard days hard.</blockquote>',
  '<ul id="list"><li>Monday</li><li id="item">Tuesday<ul><li>Easy miles</li><li>Strides</li></ul></li></ul>',
  '<p id="last">Warm up for ten minutes.</p>',
  "</main>",
  '<script src="/dist/lahe-layer.js"></script>',
  '<script src="/test/fixtures/assets/edits-tab-boot.js"></script>',
  "</body></html>"
].join("\n");

const path = require("node:path");
const REPO_ROOT = path.join(__dirname, "..", "..");

let pages;

test.beforeAll(async () => {
  pages = await startStaticServer({ root: REPO_ROOT, label: "edit-words" });
});

test.afterAll(async () => {
  await pages.close();
});

async function ready(page) {
  await pollPage(page, () => !!(window.__lahe && window.__lahe.booted && window.__laheEdits), undefined, { message: "the real boot" });
}

test.beforeEach(async ({ page }) => {
  // These pages have no helper. Without this they ask the one on the default
  // port, which on a developer's machine is the real one.
  await page.route(/^http:\/\/127\.0\.0\.1:7817\//, (route) => route.abort("connectionrefused"));
  const address = pages.urlFor("edit-words.html") + "?review=edit-words";
  await page.route(address, (route) => route.fulfill({ contentType: "text/html", body: PAGE }));
  await page.goto(address);
  await ready(page);
});

function edits(page) {
  return page.evaluate(() =>
    window.__lahe.allItems().map((i) => ({
      id: i.id,
      state: i.state,
      rev: i.rev,
      before: i.before,
      after: i.after,
      blocks: (i.new_blocks || []).map((b) => b.tag + ":" + b.html)
    }))
  );
}

async function open(page, selector, offset) {
  await placeCaret(page, { selector, offset });
  await page.keyboard.press("ControlOrMeta+Shift+KeyE");
  await pollPage(page, () => window.__lahe.handle.editing.isEditing(), undefined, { message: "the edit to open" });
}

async function leave(page) {
  await page.keyboard.press("Escape");
  await pollPage(page, () => !window.__lahe.handle.editing.isEditing(), undefined, { message: "the edit to end" });
}

async function reword(page, selector, words) {
  await open(page, selector, 0);
  await page.keyboard.press("ControlOrMeta+KeyA");
  await page.keyboard.type(words);
  await leave(page);
}

function words(page, selector) {
  return page.evaluate((sel) => document.querySelector(sel).textContent, selector);
}

function undo(page, id) {
  return page.evaluate((it) => window.__lahe.handle.editing.undo(it), id);
}

test("undo takes back a rewording that kept none of the old words", async ({ page }) => {
  await reword(page, "#first", REWORDED);
  expect(await words(page, "#first")).toBe(REWORDED);
  const [edit] = await edits(page);
  expect(await undo(page, edit.id)).toMatchObject({ reverted: true, reason: null });
  expect(await words(page, "#first")).toBe("Runners come back too fast.");
  expect(await edits(page), "and its record is gone").toEqual([]);
});

test("undo takes back a rewording after a reload", async ({ page }) => {
  await reword(page, "#first", REWORDED);
  await page.reload();
  await ready(page);
  await pollPage(page, (text) => document.querySelector("#first").textContent === text, REWORDED, {
    message: "the edit to be put back"
  });
  const [edit] = await edits(page);
  expect(await undo(page, edit.id)).toMatchObject({ reverted: true });
  expect(await words(page, "#first")).toBe("Runners come back too fast.");
});

test("undo takes back a rewording with a new paragraph after it", async ({ page }) => {
  await open(page, "#first", 0);
  await page.keyboard.press("ControlOrMeta+KeyA");
  await page.keyboard.type(REWORDED);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Then stop.");
  await leave(page);
  expect(await words(page, "#first + p")).toBe("Then stop.");
  const [edit] = await edits(page);
  expect(await undo(page, edit.id)).toMatchObject({ reverted: true });
  expect(await words(page, "#first")).toBe("Runners come back too fast.");
  expect(await words(page, "#first + *"), "the new paragraph is gone").toBe("Easy days easy, hard days hard.");
});

test("a block reworded again after a reload keeps its one record and its first words", async ({ page }) => {
  await reword(page, "#first", REWORDED);
  await page.reload();
  await ready(page);
  await pollPage(page, (text) => document.querySelector("#first").textContent === text, REWORDED, {
    message: "the edit to be put back"
  });
  await reword(page, "#first", "Come back slowly.");
  const all = await edits(page);
  expect(all, "one record").toHaveLength(1);
  expect(all[0]).toMatchObject({ before: "Runners come back too fast.", after: "Come back slowly.", rev: 2 });
});

for (const [selector, at, head, tail] of [
  ["#title", 12, "Coming back", "after a layoff"],
  ["#quote", 15, "Easy days easy,", "hard days hard."]
]) {
  test("Enter in the middle of " + selector + " keeps both halves", async ({ page }) => {
    await open(page, selector, at);
    await page.keyboard.press("Enter");
    await leave(page);
    expect(await words(page, selector)).toBe(head);
    expect(await words(page, selector + " + p"), "the rest is a paragraph after it").toBe(tail);
    const [edit] = await edits(page);
    expect(edit.blocks, "and the record holds it").toEqual(["p:" + tail]);
  });
}

test("an item with a list inside it keeps all its words as a paragraph", async ({ page }) => {
  await open(page, "#item", 7);
  await page.evaluate(() => window.__lahe.handle.editing.setBlockType("p"));
  await leave(page);
  const [edit] = await edits(page);
  expect(edit.blocks).toEqual(["p:Tuesday<br>Easy miles<br>Strides"]);
  expect(await words(page, "#list + p")).toContain("Strides");
});

test("Enter at the start of a title changes nothing", async ({ page }) => {
  await open(page, "#title", 0);
  await page.keyboard.press("Enter");
  await leave(page);
  expect(await words(page, "#title")).toBe("Coming back after a layoff");
  expect(await edits(page), "no change, so no record").toEqual([]);
});
