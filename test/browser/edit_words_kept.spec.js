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
  '<h5 id="small">Notes on the easy week</h5>',
  '<pre id="plan">Monday easy, Tuesday hard</pre>',
  '<div id="bare">Sleep more than you think you need.</div>',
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

// The edit's end, as asked for; it stays open when it cannot be saved.
function escape(page) {
  return page.keyboard.press("Escape");
}

function isEditing(page) {
  return page.evaluate(() => window.__lahe.handle.editing.isEditing());
}

// A browser storage with no room left, and one with room again.
function setStorageFull(page, full) {
  return page.evaluate((now) => {
    const proto = Object.getPrototypeOf(window.localStorage);
    if (!window.__realSetItem) window.__realSetItem = proto.setItem;
    proto.setItem = now
      ? () => {
          throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        }
      : window.__realSetItem;
  }, full);
}

// What storage itself holds, whatever page it was made on.
function stored(page) {
  return page.evaluate(() =>
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith("lahe.item.v2:"))
      .map((key) => JSON.parse(window.localStorage.getItem(key)))
  );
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
  ["#quote", 15, "Easy days easy,", "hard days hard."],
  ["#small", 6, "Notes", "on the easy week"],
  ["#plan", 12, "Monday easy,", "Tuesday hard"],
  ["#bare", 11, "Sleep more", "than you think you need."]
]) {
  test("Enter in the middle of " + selector + " keeps both halves", async ({ page }) => {
    await open(page, selector, at);
    await page.keyboard.press("Enter");
    await leave(page);
    expect(await words(page, selector)).toBe(head);
    expect(await words(page, selector + " + p"), "the rest is a paragraph after it").toBe(tail);
    const [edit] = await edits(page);
    expect(edit.blocks, "and the record holds it").toEqual(["p:" + tail]);
    await page.reload();
    await ready(page);
    await pollPage(page, ([sel, text]) => (document.querySelector(sel + " + p") || {}).textContent === text, [selector, tail], {
      message: "the second half to be put back"
    });
    expect(await words(page, selector)).toBe(head);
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

test("undo of a heading from its row puts the heading's words back", async ({ page }) => {
  await reword(page, "#title", "Start again slowly");
  const [edit] = await edits(page);
  await page.evaluate(() => window.__laheEdits.showHandEdits());
  const button = await page.evaluate((id) => window.__laheEdits.undoButtonInfo(id), edit.id);
  await page.mouse.click(button.cx, button.cy);
  expect(await words(page, "#title")).toBe("Coming back after a layoff");
  expect(await edits(page)).toEqual([]);
});

test("an edit opened with a full storage is saved by the next key that finds room", async ({ page }) => {
  await setStorageFull(page, true);
  await open(page, "#last", 0);
  await page.keyboard.type("Always w");
  expect(await stored(page)).toEqual([]);
  await setStorageFull(page, false);
  await page.keyboard.type("w");
  expect((await stored(page)).map((item) => item.after)).toEqual(["Always wwWarm up for ten minutes."]);
  await leave(page);
  expect((await stored(page)).map((item) => [item.state, item.before])).toEqual([["ready", "Warm up for ten minutes."]]);
});

test("an edit whose end cannot be saved stays open, and is sent whole once there is room", async ({ page }) => {
  await open(page, "#last", 0);
  await page.keyboard.type("Al");
  await setStorageFull(page, true);
  await page.keyboard.type("ways w");
  await escape(page);
  expect(await isEditing(page), "still open").toBe(true);
  const hint = () => page.evaluate(() => window.__lahe.handle.editing.barInfo().hint);
  expect(await hint(), "and the bar says why").toBe("Not saved yet: this browser's storage is full. Keep this page open.");
  expect(await page.evaluate(() => window.__lahe.handle.rail.failures.list().map((chip) => chip.code))).toContain("STORAGE_QUOTA");
  await setStorageFull(page, false);
  await page.keyboard.type("w");
  expect(await hint(), "until a key is saved again").toBe("Cmd-Enter or Esc to finish");
  await leave(page);
  const [item] = await stored(page);
  expect(item).toMatchObject({ state: "ready", rev: 1, after: "Always wwWarm up for ten minutes." });
});

test("an edit goes on after a client-side move, for the page it was made on", async ({ page }) => {
  await open(page, "#last", 0);
  await page.keyboard.type("Al");
  await page.evaluate(() => history.pushState({}, "", "/somewhere-else.html?review=edit-words"));
  await page.keyboard.type("ways w");
  await leave(page);
  const items = await stored(page);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ state: "ready", page_path: "/edit-words.html", after: "Always wWarm up for ten minutes." });
});

test("Present mode in the middle of a first edit commits it", async ({ page }) => {
  await open(page, "#last", 0);
  await page.keyboard.type("Always w");
  await page.keyboard.press("ControlOrMeta+Shift+KeyX");
  await pollPage(page, () => window.__lahe.present() === true, undefined, { message: "present mode" });
  const [item] = await stored(page);
  expect(item).toMatchObject({ state: "ready", rev: 1, after: "Always wWarm up for ten minutes." });
});

test("a first edit a crash cut off is committed by the next load, and shows", async ({ page }) => {
  await open(page, "#last", 0);
  await page.keyboard.type("Always w");
  // The page dies without a word: nothing of Lahe's hears it go.
  await page.evaluate(() => {
    for (const name of ["pagehide", "beforeunload", "blur"]) {
      window.addEventListener(name, (event) => event.stopImmediatePropagation(), true);
    }
    window.__lahe.handle.editing.unbind();
  });
  await page.reload();
  await ready(page);
  // What the boot does once the window holds the review; this page has no helper.
  await page.evaluate(() => {
    window.__lahe.handle.editing.recoverWithdrawn();
    window.LAHE.replay.schedule("boot");
  });
  await pollPage(page, () => document.querySelector("#last").textContent === "Always wWarm up for ten minutes.", undefined, {
    message: "the words to be put back"
  });
  const [item] = await stored(page);
  expect(item).toMatchObject({ state: "ready", rev: 1 });
});

test("a window that lost the review leaves its words and its answers to the one that holds it", async ({ page }) => {
  await reword(page, "#first", REWORDED);
  const [edit] = await edits(page);
  await undo(page, edit.id);
  await open(page, "#last", 0);
  await page.keyboard.type("Always w");
  await page.evaluate(() => {
    window.__lahe.handle.sync.isReadOnly = () => true;
    window.__lahe.handle.editing.teardown();
  });
  expect((await stored(page))[0], "nothing this window can no longer send").toMatchObject({ state: "draft" });
  const answer = () => page.evaluate((id) => window.__lahe.handle.editing.replyAfterUndo(id, 1, "handled"), edit.id);
  expect(await answer()).toBe(null);
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.__lahe.handle.editing.recoverWithdrawn().length)).toBe(1);
  expect((await stored(page))[0]).toMatchObject({ state: "ready", rev: 1, after: "Always wWarm up for ten minutes." });
  expect(await answer(), "the answer is still owed a take-back").toMatch(/^itm_/);
});

test("an answer that comes after an undo and a reload asks for the words back", async ({ page }) => {
  await reword(page, "#first", REWORDED);
  const [edit] = await edits(page);
  await undo(page, edit.id);
  await page.reload();
  await ready(page);
  const id = await page.evaluate((was) => window.__lahe.handle.editing.replyAfterUndo(was, 1, "handled"), edit.id);
  expect(await stored(page)).toMatchObject([{ id, reverts: edit.id, state: "ready", after: "Runners come back too fast." }]);
});

test("a deletion can be undone after a reload, beside its neighbor", async ({ page }) => {
  await open(page, "#first", 0);
  await page.evaluate(() => window.__lahe.handle.editing.deleteBlock());
  expect(await page.locator("#first").count()).toBe(0);
  await page.reload();
  await ready(page);
  await pollPage(page, () => !document.querySelector("#first"), undefined, { message: "the deletion to be put back" });
  const [edit] = await edits(page);
  expect(await undo(page, edit.id)).toMatchObject({ reverted: true });
  expect(await words(page, "#title + p")).toBe("Runners come back too fast.");
  expect(await edits(page)).toEqual([]);
});

test("Escape that closes an input method's list does not end the edit", async ({ page }) => {
  await open(page, "#last", 0);
  await page.evaluate(() => {
    document.activeElement.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", code: "Escape", isComposing: true, bubbles: true, cancelable: true })
    );
  });
  expect(await isEditing(page)).toBe(true);
  await leave(page);
});

test("a word an input method has not finished is in storage, and is sent once it is", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium's protocol can compose a word");
  await open(page, "#last", 0);
  const queued = () => page.evaluate(() => window.__lahe.handle.store.pendingEvents("edit-words").length);
  const before = await queued();
  const session = await page.context().newCDPSession(page);
  await session.send("Input.imeSetComposition", { text: "nihon", selectionStart: 5, selectionEnd: 5 });
  expect((await stored(page))[0].after).toBe("nihonWarm up for ten minutes.");
  expect(await queued(), "nobody is sent half a word").toBe(before);
  await session.send("Input.insertText", { text: "日本" });
  await leave(page);
  expect((await stored(page))[0]).toMatchObject({ state: "ready", after: "日本Warm up for ten minutes." });
});

test("undo, delete and an untouched edit leave nothing half done while storage refuses", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await reword(page, "#first", REWORDED);
  const [edit] = await edits(page);
  await setStorageFull(page, true);
  expect(await undo(page, edit.id)).toMatchObject({ reverted: false });
  expect(await words(page, "#first"), "the page and the record still agree").toBe(REWORDED);

  await open(page, "#last", 0);
  await leave(page);
  expect(await page.locator("[data-lahe-protected]").count(), "protection is lifted").toBe(0);

  await open(page, "#last", 0);
  expect(await page.evaluate(() => window.__lahe.handle.editing.deleteBlock())).toBe(null);
  expect(await words(page, "#last")).toBe("Warm up for ten minutes.");
  await setStorageFull(page, false);
  await leave(page);
  expect((await stored(page)).filter((item) => item.kind === "delete")).toEqual([]);
  expect(errors).toEqual([]);
});

test("a passage lost while storage is full raises a chip and no error", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await reword(page, "#first", REWORDED);
  await setStorageFull(page, true);
  await page.evaluate(() => {
    document.querySelector("#first").remove();
    window.LAHE.replay.noteSettling(0);
    window.LAHE.replay.runPass("manual");
  });
  await pollPage(page, () => window.__lahe.handle.rail.failures.list().some((chip) => chip.code === "STORAGE_QUOTA"), undefined, {
    message: "the chip"
  });
  await setStorageFull(page, false);
  expect(errors).toEqual([]);
});

test("an answer that arrives in an open edit is not asked for again by typing", async ({ page }) => {
  await reword(page, "#first", REWORDED);
  await open(page, "#first", 0);
  await page.evaluate(() => {
    const { store } = window.__lahe.handle;
    const [item] = store.read("edit-words");
    store.write("edit-words", { ...item, state: "handled", reply: { status: "handled", agent: "a", reason: null, text: null, files: [], at: null } });
  });
  await page.keyboard.type("x");
  expect((await stored(page))[0].state).toBe("handled");
  await page.keyboard.press("Backspace");
  expect((await stored(page))[0].state).toBe("handled");
  await page.keyboard.type("Please s");
  await leave(page);
  expect((await stored(page))[0]).toMatchObject({ state: "ready", rev: 2 });
});

for (const [how, change] of [
  ["rewrites", (block) => { block.textContent = "The page's own words."; }],
  ["replaces", (block) => { const next = block.cloneNode(false); next.textContent = "The page's own words."; block.replaceWith(next); }]
]) {
  test("the reviewer's words win over a page that " + how + " the block on the key that ends the edit", async ({ page, browserName }) => {
    await open(page, "#last", 0);
    await page.keyboard.type("Always w");
    await page.evaluate((source) => {
      const run = new Function("return " + source)();
      window.addEventListener("keydown", (event) => {
        if (event.key === "Escape") run(document.querySelector("#last"));
      }, { capture: true, once: true });
    }, String(change));
    await leave(page);
    expect((await stored(page))[0]).toMatchObject({ state: "ready", after: "Always wWarm up for ten minutes." });
    // Firefox runs all listeners of a key before protection can look, so there
    // the page keeps its change until the next load. The record is right.
    if (browserName === "firefox") return;
    await pollPage(page, () => document.querySelector("#last").textContent === "Always wWarm up for ten minutes.", undefined, {
      message: "the reviewer's words on the page"
    });
  });
}

// A record can come from the helper or from another address, so its markup is
// not to be trusted with the page (B11-spec.md section 8).
const HOSTILE = 'Easy <img src="x" onerror="window.__ran = true"> days.';

// The image's error comes a moment later, so a second one is waited for.
async function hostileRan(page) {
  await page.evaluate(() => new Promise((done) => {
    const img = document.createElement("img");
    img.onerror = done;
    img.src = "x";
  }));
  return page.evaluate(() => window.__ran === true);
}

function storeHostile(page, fields) {
  return page.evaluate((change) => {
    const { store } = window.__lahe.handle;
    const [item] = store.read("edit-words");
    store.write("edit-words", { ...item, ...change });
  }, fields);
}

test("a stored edit's markup runs no code when replay puts it on the page", async ({ page }) => {
  await reword(page, "#first", REWORDED);
  await storeHostile(page, { after: "Easy days.", after_html: HOSTILE });
  await page.reload();
  await ready(page);
  await pollPage(page, () => !!document.querySelector("#first img"), undefined, { message: "the edit to be put back" });
  expect(await hostileRan(page)).toBe(false);
});

test("a stored edit's markup runs no code when undo writes it", async ({ page }) => {
  await reword(page, "#first", REWORDED);
  await storeHostile(page, { before_html: HOSTILE });
  const [edit] = await edits(page);
  expect(await undo(page, edit.id)).toMatchObject({ reverted: true });
  expect(await page.locator("#first img").count()).toBe(1);
  expect(await hostileRan(page)).toBe(false);
});
