// read-when: Changing how replay finds or compares a reworded paragraph after a reload, or when an edit that is on the page is called a conflict.
// not-for: The table of wordings and generated records; see test/unit/replay_edit_settles.test.js.

// A plain rewording comes back after a reload, once, and a page the agent built
// with it is left alone. Typed with real keys on the real boot, with the layer
// built from this source.

"use strict";

const path = require("node:path");
const { test, expect, startStaticServer, pollPage, placeCaret } = require("../helpers");
const { layerBundle } = require("./support/bundles");

const SOURCE = [
  '<p id="first">Opening words here.</p>',
  '<p id="edited">Coming back after a layoff</p>',
  '<p id="next">Warm up for ten minutes.</p>',
  '<p id="last">Sleep more than you think.</p>'
];

let pages;
test.beforeAll(async () => {
  pages = await startStaticServer({ root: path.join(__dirname, "..", ".."), label: "edit-settles" });
});
test.afterAll(async () => {
  await pages.close();
});

async function serve(page, blocks) {
  const address = pages.urlFor("edit-settles.html") + "?review=edit-settles";
  const body =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Steady pace</title></head><body><main>' +
    blocks.join("") +
    '</main><script src="/dist/lahe-layer.js"></script><script src="/test/fixtures/assets/edits-tab-boot.js"></script></body></html>';
  await page.route(address, (route) => route.fulfill({ contentType: "text/html", body }));
  await page.goto(address);
  await pollPage(page, () => !!(window.__lahe && window.__lahe.booted && window.__laheEdits), undefined, { message: "the real boot" });
}

test.beforeEach(async ({ page }) => {
  const script = await layerBundle();
  await page.route(/^http:\/\/127\.0\.0\.1:7817\//, (route) => route.abort("connectionrefused"));
  await page.route("**/dist/lahe-layer.js", (route) => route.fulfill({ contentType: "text/javascript", body: script }));
});

async function reword(page, selector, words) {
  await placeCaret(page, { selector, offset: 0 });
  await page.keyboard.press("ControlOrMeta+Shift+KeyE");
  await pollPage(page, () => window.__lahe.handle.editing.isEditing(), undefined, { message: "the edit to open" });
  const old = await page.locator(selector).evaluate((element) => element.textContent.length);
  for (let i = 0; i < old; i += 1) await page.keyboard.press("Delete");
  await page.keyboard.type(words);
  await page.keyboard.press("Escape");
  await pollPage(page, () => !window.__lahe.handle.editing.isEditing(), undefined, { message: "the edit to end" });
}

function texts(page) {
  return page.evaluate(() => Array.from(document.querySelector("main").children, (element) => element.textContent));
}

/** Ten more passes, and what they left behind. */
function afterPasses(page) {
  return page.evaluate(() => {
    const { replay } = window.LAHE;
    replay.noteSettling(0);
    let last = null;
    for (let i = 0; i < 10; i += 1) last = replay.runPass("manual");
    const { regionsWritten } = replay.counters;
    return { regionsWritten, conflicts: last.conflicts, lost: last.lost, made: document.querySelectorAll("main b, main img").length };
  });
}

const CASES = [
  ["an ampersand", "Q & A"],
  ["words that look like a tag", "use <b>bold</b> & <img src=x>"],
  ["an entity typed as text", "write &amp; or &lt;b&gt;"],
  ["a word the next paragraph starts with", "Warm"],
  ["a word the paragraph above starts with", "Opening"]
];

for (const [name, words] of CASES) {
  test("after a reload the edit is there once and nothing is held: " + name, async ({ page }) => {
    await serve(page, SOURCE);
    await reword(page, "#edited", words);
    const typed = await texts(page);
    expect(typed[1]).toBe(words);
    await page.reload();
    await expect.poll(() => texts(page)).toEqual(typed);
    expect(await afterPasses(page)).toEqual({ regionsWritten: 1, conflicts: 0, lost: 0, made: 0 });
    expect(await texts(page)).toEqual(typed);

    const shown = await page.locator("#edited").evaluate((element) => element.innerHTML);
    await serve(page, SOURCE.with(1, '<p id="edited">' + shown + "</p>"));
    expect(await afterPasses(page), "a page the agent built with it").toEqual({ regionsWritten: 0, conflicts: 0, lost: 0, made: 0 });
    expect(await texts(page)).toEqual(typed);
  });
}
