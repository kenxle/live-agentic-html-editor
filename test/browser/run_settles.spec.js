// read-when: Changing how replay finds a split block again after a reload, or when a page fills with copies of one paragraph.
// not-for: The table of heads, block types and generated records; see test/unit/replay_run_settles.test.js.

// A block split after a short head comes back once. The head's words stand in
// other paragraphs too, so replay went by the block's old words, which its own
// tail now says, and split the tail again at every pass: about a hundred
// copies in three seconds, and the browser never at rest. Typed with real keys
// on the real boot, with the layer built from this source.

"use strict";

const path = require("node:path");
const { test, expect, startStaticServer, pollPage, placeCaret } = require("../helpers");
const { toolsBundle } = require("./support/bundles");

const SOURCE = [
  "<p>Opening words here.</p>",
  '<h1 id="title">Coming back after a layoff</h1>',
  '<blockquote id="quote">Easy days easy, hard days hard.</blockquote>',
  '<h5 id="small">Notes on the easy week</h5>',
  '<p id="para">Runners come back too fast.</p>',
  "<p>Warm up for ten minutes.</p>"
].join("");

let pages;
test.beforeAll(async () => {
  pages = await startStaticServer({ root: path.join(__dirname, "..", ".."), label: "run-settles" });
});
test.afterAll(async () => {
  await pages.close();
});

function html(main) {
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Steady pace</title></head><body><main>' +
    main +
    '</main><script src="/dist/lahe-layer.js"></script><script src="/test/fixtures/assets/edits-tab-boot.js"></script></body></html>'
  );
}

/** Serves `main` at one address from now on, as a rebuild by the agent would. */
async function serve(page, main) {
  const address = pages.urlFor("run-settles.html") + "?review=run-settles";
  await page.route(address, (route) => route.fulfill({ contentType: "text/html", body: html(main) }));
  await page.goto(address);
  await pollPage(page, () => !!(window.__lahe && window.__lahe.booted && window.__laheEdits), undefined, { message: "the real boot" });
}

test.beforeEach(async ({ page }) => {
  const script = await toolsBundle();
  await page.route(/^http:\/\/127\.0\.0\.1:7817\//, (route) => route.abort("connectionrefused"));
  await page.route("**/dist/lahe-layer.js", (route) => route.fulfill({ contentType: "text/javascript", body: script }));
  await serve(page, SOURCE);
});

async function splitAtStart(page, selector, head) {
  await placeCaret(page, { selector, offset: 0 });
  await page.keyboard.press("ControlOrMeta+Shift+KeyE");
  await pollPage(page, () => window.__lahe.handle.editing.isEditing(), undefined, { message: "the edit to open" });
  if (head !== "") await page.keyboard.type(head);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await pollPage(page, () => !window.__lahe.handle.editing.isEditing(), undefined, { message: "the edit to end" });
}

function blocks(page) {
  return page.evaluate(() => Array.from(document.querySelector("main").children, (el) => el.localName + ": " + el.textContent.trim()));
}

/** The page after a reload, once replay has had ten more passes to go wrong in. */
async function afterPasses(page) {
  return page.evaluate(() => {
    const { replay } = window.LAHE;
    for (let i = 0; i < 10; i += 1) replay.runPass("manual");
    return replay.counters.regionsWritten;
  });
}

const CASES = [
  ["a title, one letter", "#title", "a", "h1: a", "p: Coming back after a layoff"],
  ["a quote, one letter", "#quote", "a", "blockquote: a", "p: Easy days easy, hard days hard."],
  ["a small heading, one letter", "#small", "a", "h5: a", "p: Notes on the easy week"],
  ["a paragraph, one letter", "#para", "a", "p: a", "p: Runners come back too fast."],
  ["a paragraph, nothing typed", "#para", "", "p:", "p: Runners come back too fast."],
  ["a title, an ampersand", "#title", "Q & A", "h1: Q & A", "p: Coming back after a layoff"],
  ["a title, a word another paragraph starts with", "#title", "Warm", "h1: Warm", "p: Coming back after a layoff"]
];

for (const [name, selector, head, first, second] of CASES) {
  test("after a reload a split comes back once: " + name, async ({ page }) => {
    await splitAtStart(page, selector, head);
    const typed = (await blocks(page)).map((line) => line.trim());
    expect(typed).toContain(first);
    expect(typed[typed.indexOf(first) + 1]).toBe(second);
    await page.reload();
    await expect.poll(async () => (await blocks(page)).map((line) => line.trim())).toEqual(typed);
    expect(await afterPasses(page), "the edit is written once").toBe(1);
    expect((await blocks(page)).map((line) => line.trim())).toEqual(typed);
  });
}

test("two splits side by side come back once each", async ({ page }) => {
  await splitAtStart(page, "#small", "a");
  await splitAtStart(page, "#para", "a");
  const typed = await blocks(page);
  await page.reload();
  await expect.poll(() => blocks(page)).toEqual(typed);
  expect(await afterPasses(page)).toBe(2);
  expect(await blocks(page)).toEqual(typed);
});

test("a page the agent has built with the split in it is not written to", async ({ page }) => {
  await splitAtStart(page, "#title", "a");
  const built = SOURCE.replace('<h1 id="title">', '<h1 id="title">a</h1><p>').replace("a layoff</h1>", "a layoff</p>");
  await serve(page, built);
  const seen = await blocks(page);
  expect(seen.slice(1, 3)).toEqual(["h1: a", "p: Coming back after a layoff"]);
  expect(await afterPasses(page), "nothing is written").toBe(0);
  expect(await blocks(page)).toEqual(seen);
});

test("replay comes to rest: with nothing changing, no pass follows another", async ({ page }) => {
  await splitAtStart(page, "#title", "a");
  await page.reload();
  await expect.poll(async () => (await blocks(page))[1]).toBe("h1: a");
  const passesInThirtyFrames = () =>
    page.evaluate(async () => {
      const { counters } = window.LAHE.replay;
      const before = counters.passes;
      for (let i = 0; i < 30; i += 1) await new Promise((next) => requestAnimationFrame(next));
      return counters.passes - before;
    });
  await expect.poll(passesInThirtyFrames).toBe(0);
});
