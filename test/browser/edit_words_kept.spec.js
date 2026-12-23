// read-when: Changing how an edit is undone, split or opened again, or when words the reviewer wrote or kept are lost.

// Words in an edit are never lost, on the real boot
// (docs/features/20261112.01_typescript_migration/slices/B11-spec.md). The page
// is a static one with no helper: what matters is the page and what this
// browser holds. Typing is real key presses.

"use strict";

const { test, expect, startStaticServer, pollPage, placeCaret } = require("../helpers");
const fw = require("./support/free_writing_page");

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
  '<table id="table"><tbody><tr><td id="cell">Cell words</td><td id="beside">Beside</td></tr></tbody></table>',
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
  expect(await page.evaluate(() => window.__lahe.handle.rail.failures.list().map((chip) => chip.code))).toContain("STORAGE_QUOTA");
  await setStorageFull(page, false);
  await leave(page);
  const [item] = await stored(page);
  expect(item).toMatchObject({ state: "ready", rev: 1, after: "Always wWarm up for ten minutes." });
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

test("a new block of an edit ended after a client-side move still belongs to that edit", async ({ page }) => {
  await open(page, "#last", 24);
  await page.keyboard.press("Enter");
  await page.keyboard.type("More.");
  await page.evaluate(() => history.pushState({}, "", "/somewhere-else.html?review=edit-words"));
  await leave(page);
  await page.evaluate(() => history.pushState({}, "", "/edit-words.html?review=edit-words"));
  await open(page, "#last + p", 0);
  await page.keyboard.type("And ");
  await leave(page);
  expect(await edits(page)).toMatchObject([{ state: "ready", rev: 2, blocks: ["p:And More."] }]);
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

const UNDO = "ControlOrMeta+KeyZ";
const REDO = "ControlOrMeta+Shift+KeyZ";

function markup(page, selector) {
  return page.evaluate((sel) => document.querySelector(sel).innerHTML, selector);
}

// A clipboard as a copy from another page fills it. Only Chromium lets a test
// write one; fw.pasteText says what stands in for it elsewhere.
async function pasteRich(page, browserName, text, html) {
  if (browserName !== "chromium") return fw.pasteText(page, text, html);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(
    ([plain, rich]) =>
      navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([rich], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" })
        })
      ]),
    [text, html]
  );
  await page.keyboard.press("ControlOrMeta+KeyV");
}

test("a rich paste in a table cell is plain text, and asks for no picture", async ({ page, browserName }) => {
  const asked = [];
  await page.route(/picture\.png/, (route) => {
    asked.push(route.request().url());
    return route.abort();
  });
  await open(page, "#cell", 10);
  const rich = '<h3>Big <b>head</b></h3><p>next <a href="https://x.test/">link</a><img src="https://x.test/picture.png"></p>';
  await pasteRich(page, browserName, ": <b>big</b>\nline\n\nnext", rich);
  expect(await markup(page, "#cell")).toBe("Cell words: &lt;b&gt;big&lt;/b&gt;<br>line<p>next</p>");
  await leave(page);
  expect((await stored(page)).map((item) => item.after_html)).toEqual(["Cell words: &lt;b&gt;big&lt;/b&gt;<br>line<p>next</p>"]);
  expect(asked).toEqual([]);
});

test("a drop in a table cell is plain text", async ({ page }) => {
  await open(page, "#cell", 10);
  await page.evaluate(() => {
    const cell = document.querySelector("#cell");
    const range = document.createRange();
    range.selectNodeContents(cell);
    const box = range.getBoundingClientRect();
    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/html", "<h3>Dropped</h3>");
    dataTransfer.setData("text/plain", "Dropped ");
    const at = { clientX: box.left + 1, clientY: box.top + box.height / 2 };
    cell.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer, ...at }));
  });
  // Firefox hands a made drop an empty DataTransfer: nothing is dropped then.
  expect(["Dropped Cell words", "Cell words"]).toContain(await markup(page, "#cell"));
});

test("undo and redo in a table cell take back and give back Enter, a paste and typing, one at a time", async ({ page }) => {
  await open(page, "#cell", 5);
  const steps = [await markup(page, "#cell")];
  const now = async () => steps.push(await markup(page, "#cell"));
  await page.keyboard.press("Enter");
  await now();
  await page.keyboard.type("new");
  await now();
  await fw.pasteText(page, "a\nb");
  await now();
  expect(steps).toEqual(["Cell words", "Cell <p>words</p>", "Cell <p>newwords</p>", "Cell <p>newa<br>bwords</p>"]);
  for (const step of [2, 1, 0]) {
    await page.keyboard.press(UNDO);
    expect(await markup(page, "#cell")).toBe(steps[step]);
  }
  expect(await words(page, "#beside")).toBe("Beside");
  for (const step of [1, 2, 3]) {
    await page.keyboard.press(REDO);
    expect(await markup(page, "#cell")).toBe(steps[step]);
  }
  await leave(page);
  expect((await edits(page))[0].after).toBe("Cell\n\nnewa\nbwords");
});

test("bold is one step of its own", async ({ page }) => {
  await open(page, "#last", 0);
  await page.keyboard.type("Always ");
  await fw.formatPhrase(page, "#last", "ten", "bold");
  expect(await markup(page, "#last")).toMatch(/for <(b|strong)>ten<\/(b|strong)> minutes/);
  await page.keyboard.press(UNDO);
  expect(await markup(page, "#last")).toBe("Always Warm up for ten minutes.");
  await page.keyboard.press(UNDO);
  expect(await markup(page, "#last")).toBe("Warm up for ten minutes.");
});

test("Enter over a selection of several blocks is one step", async ({ page }) => {
  await open(page, "#last", 7);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+KeyA");
  await page.keyboard.press("Enter");
  expect(await sessionNow(page)).toEqual({ blocks: ["p:<br>", "p:<br>"], caret: [1, 0] });
  await page.keyboard.press(UNDO);
  expect((await sessionNow(page)).blocks).toEqual(["p:Warm up", "p:for ten minutes."]);
});

test("an input method's word is a step of its own", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium's protocol can compose a word");
  await open(page, "#last", 0);
  const session = await page.context().newCDPSession(page);
  await session.send("Input.imeSetComposition", { text: "nihon", selectionStart: 5, selectionEnd: 5 });
  await session.send("Input.insertText", { text: "日本" });
  expect(await words(page, "#last")).toBe("日本Warm up for ten minutes.");
  await page.keyboard.press(UNDO);
  expect(await words(page, "#last")).toBe("Warm up for ten minutes.");
});

// The open edit as tags and markup, and the caret as unit and offset.
function sessionNow(page) {
  return page.evaluate(() => {
    const blocks = window.__lahe.handle.editing.sessionElements();
    const units = blocks.flatMap((block) => (/^[UO]L$/.test(block.tagName) && block.children.length ? [...block.children] : [block]));
    const { focusNode, focusOffset } = window.getSelection();
    const unit = units.findIndex((each) => each.contains(focusNode));
    let caret = null;
    if (unit !== -1) {
      const before = document.createRange();
      before.setStart(units[unit], 0);
      before.setEnd(focusNode, focusOffset);
      caret = [unit, before.toString().length];
    }
    const read = (block) => block.tagName.toLowerCase() + ":" + block.innerHTML.replace(' id="u"', "");
    return { blocks: blocks.map(read), caret };
  });
}

// What Enter, Shift-Enter, Backspace and Delete do at the start (0), in the
// middle (3) and at the end (7) of "one two", in each kind of unit.
const KEYS = ["Enter", "Shift+Enter", "Backspace", "Delete"];
const LINE_AND_DELETES = (tag) => ({
  "Shift+Enter": [
    [[tag + ":<br>one two"], [0, 0]],
    [[tag + ":one<br> two"], [0, 3]],
    [[tag + ":one two<br><br>"], [0, 7]]
  ],
  Backspace: [[[tag + ":one two"], [0, 0]], [[tag + ":on two"], [0, 2]], [[tag + ":one tw"], [0, 6]]],
  Delete: [[[tag + ":ne two"], [0, 0]], [[tag + ":onetwo"], [0, 3]], [[tag + ":one two"], [0, 7]]]
});
const NEW_PARAGRAPH = (tag) => [[tag + ":one two", "p:<br>"], [1, 0]];
const PAIR = (tag) => ({
  ...LINE_AND_DELETES(tag),
  Enter: [[[tag + ":<br>", tag + ":one two"], [1, 0]], [[tag + ":one", tag + ":two"], [1, 0]], NEW_PARAGRAPH(tag)]
});
const TITLE = (tag) => ({
  ...LINE_AND_DELETES(tag),
  Enter: [[[tag + ":one two"], [0, 0]], [[tag + ":one", "p:two"], [1, 0]], NEW_PARAGRAPH(tag)]
});
const FIRST_ITEM = {
  Enter: [
    [["ul:<li><br></li><li>one two</li><li>last</li>"], [1, 0]],
    [["ul:<li>one</li><li>two</li><li>last</li>"], [1, 0]],
    [["ul:<li>one two</li><li><br></li><li>last</li>"], [1, 0]]
  ],
  "Shift+Enter": [
    [["ul:<li><br>one two</li><li>last</li>"], [0, 0]],
    [["ul:<li>one<br> two</li><li>last</li>"], [0, 3]],
    [["ul:<li>one two<br><br></li><li>last</li>"], [0, 7]]
  ],
  Backspace: [
    [["ul:<li>one two</li><li>last</li>"], [0, 0]],
    [["ul:<li>on two</li><li>last</li>"], [0, 2]],
    [["ul:<li>one tw</li><li>last</li>"], [0, 6]]
  ],
  Delete: [
    [["ul:<li>ne two</li><li>last</li>"], [0, 0]],
    [["ul:<li>onetwo</li><li>last</li>"], [0, 3]],
    [["ul:<li>one twolast</li>"], [0, 7]]
  ]
};
const LAST_ITEM = {
  Enter: [
    [["ul:<li>first</li><li><br></li><li>one two</li>"], [2, 0]],
    [["ul:<li>first</li><li>one</li><li>two</li>"], [2, 0]],
    [["ul:<li>first</li><li>one two</li><li><br></li>"], [2, 0]]
  ],
  "Shift+Enter": [
    [["ul:<li>first</li><li><br>one two</li>"], [1, 0]],
    [["ul:<li>first</li><li>one<br> two</li>"], [1, 3]],
    [["ul:<li>first</li><li>one two<br><br></li>"], [1, 7]]
  ],
  Backspace: [
    [["ul:<li>firstone two</li>"], [0, 5]],
    [["ul:<li>first</li><li>on two</li>"], [1, 2]],
    [["ul:<li>first</li><li>one tw</li>"], [1, 6]]
  ],
  Delete: [
    [["ul:<li>first</li><li>ne two</li>"], [1, 0]],
    [["ul:<li>first</li><li>onetwo</li>"], [1, 3]],
    [["ul:<li>first</li><li>one two</li>"], [1, 7]]
  ]
};
const UNITS = [
  ["a paragraph", "<p id='u'>one two</p>", PAIR("p")],
  ["a heading", "<h2 id='u'>one two</h2>", PAIR("h2")],
  ["the title", "<h1 id='u'>one two</h1>", TITLE("h1")],
  ["a quote", "<blockquote id='u'>one two</blockquote>", TITLE("blockquote")],
  ["a pre", "<pre id='u'>one two</pre>", TITLE("pre")],
  ["a bare div", "<div id='u'>one two</div>", TITLE("div")],
  ["the first item", "<ul><li id='u'>one two</li><li>last</li></ul>", FIRST_ITEM],
  ["the last item", "<ul><li>first</li><li id='u'>one two</li></ul>", LAST_ITEM]
];

async function openOn(page, html, offset) {
  await page.evaluate((body) => {
    document.querySelector("main").innerHTML = "<p id='above'>Above.</p>" + body + "<p id='below'>Below.</p>";
  }, html);
  await open(page, "#u", offset);
}

function neighbors(page) {
  return page.evaluate(() => ["#above", "#below"].map((id) => document.querySelector(id).textContent));
}

for (const [name, html, table] of UNITS) {
  test("Enter, Shift-Enter, Backspace and Delete at the start, middle and end of " + name, async ({ page }) => {
    for (const key of KEYS) {
      for (const [place, offset] of [0, 3, 7].entries()) {
        await openOn(page, html, offset);
        const opened = await sessionNow(page);
        await page.keyboard.press(key);
        const [blocks, caret] = table[key][place];
        expect(await sessionNow(page), key + " at " + offset).toEqual({ blocks, caret });
        await page.keyboard.press(UNDO);
        expect(await sessionNow(page), "undo of " + key + " at " + offset).toEqual(opened);
        expect(await neighbors(page)).toEqual(["Above.", "Below."]);
        await leave(page);
        expect(await edits(page), "nothing changed, so no record").toEqual([]);
      }
    }
  });
}

test("Enter in an empty last item ends the list", async ({ page }) => {
  await openOn(page, "<ul><li>first</li><li id='u'>one two</li></ul>", 7);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  expect(await sessionNow(page)).toEqual({ blocks: ["ul:<li>first</li><li>one two</li>", "p:<br>"], caret: [2, 0] });
});

test("bold round a split goes on in both halves", async ({ page }) => {
  await openOn(page, "<p id='u'><strong>one two</strong></p>", 3);
  await page.keyboard.press("Enter");
  expect((await sessionNow(page)).blocks).toEqual(["p:<strong>one</strong>", "p:<strong>two</strong>"]);
});

// The keys that delete a word and a line, as each engine names them to the page.
for (const [type, key, at, offset] of [
  ["deleteContentBackward", "Backspace", 1, 0],
  ["deleteWordBackward", null, 1, 0],
  ["deleteSoftLineBackward", null, 1, 0],
  ["deleteContentForward", "Delete", 0, 3],
  ["deleteWordForward", null, 0, 3],
  ["deleteSoftLineForward", null, 0, 3]
]) {
  test(type + " at a block's edge joins the two blocks and leaves no empty one", async ({ page }) => {
    await openOn(page, "<p id='u'>one two</p>", 3);
    await page.keyboard.press("Enter");
    await page.evaluate(
      ([unit, spot]) => {
        const block = window.__lahe.handle.editing.sessionElements()[unit];
        window.getSelection().collapse(block.firstChild, spot);
      },
      [at, offset]
    );
    if (key) await page.keyboard.press(key);
    else {
      const isTaken = await page.evaluate((inputType) => {
        const { focusNode } = window.getSelection();
        return !focusNode.parentElement.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType }));
      }, type);
      expect(isTaken, "Lahe writes the join, not the browser").toBe(true);
    }
    expect(await sessionNow(page)).toEqual({ blocks: ["p:onetwo"], caret: [0, 3] });
  });
}

test("the real key that deletes a word joins at a block's start", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit on Linux has no such key");
  await openOn(page, "<p id='u'>one two</p>", 3);
  await page.keyboard.press("Enter");
  await page.keyboard.press(process.platform === "darwin" ? "Alt+Backspace" : "Control+Backspace");
  expect(await sessionNow(page)).toEqual({ blocks: ["p:onetwo"], caret: [0, 3] });
});

test("a selection over several blocks keeps the head of the first and the tail of the last", async ({ page }) => {
  for (const [key, joined, caret] of [["Backspace", "Wa minutes.", 2], ["x", "Wax minutes.", 3]]) {
    await openOn(page, "<p id='u'>Warm up for ten minutes.</p>", 7);
    await page.keyboard.press("Enter");
    await page.evaluate(() => {
      const [first, second] = window.__lahe.handle.editing.sessionElements();
      window.getSelection().setBaseAndExtent(first.firstChild, 2, second.firstChild, 7);
    });
    await page.keyboard.press(key);
    expect(await sessionNow(page)).toEqual({ blocks: ["p:" + joined], caret: [0, caret] });
    await page.keyboard.press(UNDO);
    await page.keyboard.press(UNDO);
    await leave(page);
  }
});

test("Cmd-A takes the whole edit and nothing outside it, and Cmd-Enter ends it", async ({ page }) => {
  await openOn(page, "<p id='u'>one two</p>", 3);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+KeyA");
  await page.keyboard.press("Delete");
  expect(await sessionNow(page)).toEqual({ blocks: ["p:<br>"], caret: [0, 0] });
  expect(await neighbors(page)).toEqual(["Above.", "Below."]);
  await page.keyboard.press("ControlOrMeta+Enter");
  expect(await isEditing(page)).toBe(false);
});

test("an arrow crosses the blocks of the edit, and ends it when it leaves", async ({ page }) => {
  await openOn(page, "<p id='u'>one two</p>", 3);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowLeft");
  expect((await sessionNow(page)).caret).toEqual([0, 3]);
  expect(await isEditing(page)).toBe(true);
  await page.keyboard.press("ArrowUp");
  await pollPage(page, () => !window.__lahe.handle.editing.isEditing(), undefined, { message: "the arrow to end the edit" });
});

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

// The bar's own keys, and keys with nothing in focus (D10, D11).

function focusedOnBar(page) {
  return page.evaluate(() => {
    const bar = window.__lahe.handle.editing.buttonNode("bold").getRootNode();
    return bar.activeElement ? bar.activeElement.getAttribute("data-lahe-command") : null;
  });
}

for (const [name, selector, first] of [
  ["a paragraph", "#last", "block-type"],
  ["a quote", "#quote", "bold"],
  ["a table cell", "#cell", "bold"]
]) {
  test("Tab in " + name + " goes to the bar's first control, and Escape comes back to the text", async ({ page }) => {
    await open(page, selector, 4);
    await page.keyboard.press("Tab");
    expect(await focusedOnBar(page)).toBe(first);
    await page.keyboard.press("Escape");
    expect(await isEditing(page), "Escape only leaves the bar").toBe(true);
    await page.keyboard.type("X");
    expect((await words(page, selector)).slice(0, 6)).toMatch(/^.{4}X./);
    await escape(page);
    expect(await isEditing(page), "the next Escape ends the edit").toBe(false);
  });
}

test("Escape on Bold goes back to the text, with the caret where it was", async ({ page }) => {
  await open(page, "#last", 4);
  await page.keyboard.press("Tab");
  await page.evaluate(() => window.__lahe.handle.editing.buttonNode("bold").focus());
  await page.keyboard.press("Escape");
  await page.keyboard.type("X");
  expect(await words(page, "#last")).toBe("WarmX up for ten minutes.");
  expect(await isEditing(page)).toBe(true);
});

for (const selector of ["#last", "#cell"]) {
  test("letters typed after a comment on the open edit was sent go into the edit, in " + selector, async ({ page }) => {
    await open(page, selector, 0);
    await page.keyboard.type("Al");
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("ControlOrMeta+Shift+KeyC");
    await pollPage(page, () => !!window.__lahe.focusedBoxQuote(), undefined, { message: "the comment box to open" });
    await page.keyboard.type("Why this?");
    await page.keyboard.press("ControlOrMeta+Enter");
    await pollPage(page, () => !window.__lahe.focusedBoxQuote(), undefined, { message: "the comment to be sent" });
    expect(await isEditing(page)).toBe(true);
    await page.keyboard.type("xy");
    expect(await words(page, selector), "after the words it was about, which stay").toMatch(/^Al.xy/);
    await leave(page);
    const edit = (await stored(page)).find((item) => item.kind === "edit");
    expect(edit).toMatchObject({ state: "ready" });
    expect(edit.after).toMatch(/^Al.xy/);
  });
}

// A page that throws Lahe's host out: what an open edit draws is on the page
// again with it, the placeholder and the screen reader line too.

test("the placeholder and the screen reader line come back with Lahe's host", async ({ page }) => {
  await page.addInitScript(() => {
    const attach = Element.prototype.attachShadow;
    window.__roots = [];
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init);
      window.__roots.push(root);
      return root;
    };
  });
  await page.reload();
  await ready(page);
  await open(page, "#last", 24);
  await page.keyboard.press("Enter");
  const onPage = (selector) => page.evaluate((sel) => {
    const nodes = window.__roots.filter((root) => root.isConnected).flatMap((root) => [...root.querySelectorAll(sel)]);
    return nodes.map((node) => [node.textContent, node.getBoundingClientRect().height > 0]);
  }, selector);
  expect(await onPage(".lahe-edit-placeholder")).toEqual([["Start writing", true]]);
  await page.evaluate(() => {
    window.__roots.find((root) => root.querySelector(".lahe-edit-frame")).host.remove();
  });
  await expect.poll(() => onPage(".lahe-edit-placeholder")).toEqual([["Start writing", true]]);
  await page.keyboard.type("More.");
  await leave(page);
  expect((await onPage(".lahe-edit-live")).map(([words]) => words)).toEqual(["Sent to the agent"]);
});

// An error in one place does not leave the edit half alive: the next key is
// saved, and Escape ends the edit.

async function lastWordsSaved(page, words) {
  const items = (await stored(page)).filter((item) => item.kind === "edit");
  expect(items.map((item) => item.after)).toEqual([words]);
}

async function endsClean(page, selector) {
  await escape(page);
  expect(await isEditing(page)).toBe(false);
  const left = await page.evaluate((sel) => {
    const marked = [...document.querySelectorAll("[contenteditable], [data-lahe-protected]")];
    const editing = window.__lahe.handle.editing;
    return { marked: marked.length, frame: editing.frameRect(), bar: editing.barInfo(), found: !!document.querySelector(sel) };
  }, selector);
  expect(left).toEqual({ marked: 0, frame: null, bar: null, found: true });
  expect((await stored(page)).map((item) => item.state)).toEqual(["ready"]);
}

test("a page listener that throws on each input costs no key and no ending", async ({ page }) => {
  await page.evaluate(() => {
    for (const on of [document, document.querySelector("#last")]) {
      on.addEventListener("input", () => { throw new Error("the page's own"); }, true);
    }
  });
  await open(page, "#last", 0);
  await page.keyboard.type("Al");
  await lastWordsSaved(page, "AlWarm up for ten minutes.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("ways ");
  await endsClean(page, "#last");
});

test("a page that takes the open block away between two keys gets it back, and the next key is saved", async ({ page }) => {
  await open(page, "#last", 0);
  await page.keyboard.type("Al");
  await page.evaluate(() => document.querySelector("#last").remove());
  await page.evaluate(() => {
    const again = document.createElement("p");
    again.id = "last";
    again.textContent = "Warm up for ten minutes.";
    document.querySelector("main").append(again);
  });
  await page.keyboard.type("so ");
  await lastWordsSaved(page, "Also Warm up for ten minutes.");
  await endsClean(page, "#last");
});

// A page can build the block again somewhere else, or build it from its own
// live markup, with Lahe's attributes in it. Nothing stays editable either way.
for (const [name, selector, rebuild] of [
  ["in another part of the page", "#last", () => {
    const place = document.createElement("section");
    document.querySelector("main").after(place);
    document.querySelector("#last").remove();
    place.innerHTML = "<p id='last'>Warm up for ten minutes.</p>";
  }],
  ["with all of the page, from its live markup", "#last", () => {
    const main = document.querySelector("main");
    main.replaceWith(main.cloneNode(true));
  }],
  ["as a new table cell", "#cell", () => {
    document.querySelector("#table").innerHTML = "<tbody><tr><td id='cell'>Cell words</td></tr></tbody>";
  }]
]) {
  test("a page that builds the open block again " + name + " is not left editable", async ({ page }) => {
    await open(page, selector, 0);
    await page.keyboard.type("Al");
    const was = await words(page, selector);
    await page.evaluate(rebuild);
    await pollPage(page, ([sel, text]) => document.querySelector(sel)?.textContent === text, [selector, was], { message: "the words to be put back" });
    await page.keyboard.type("so ");
    await lastWordsSaved(page, was.replace(/^Al/, "Also "));
    await endsClean(page, selector);
  });
}

test("Escape ends an edit whose block the page took away for good, with its words", async ({ page }) => {
  await open(page, "#cell", 0);
  await page.keyboard.type("Al");
  await page.evaluate(() => document.querySelector("#table").remove());
  await page.keyboard.type("so ");
  await escape(page);
  expect(await isEditing(page)).toBe(false);
  expect(await stored(page)).toMatchObject([{ state: "ready", after: "AlCell words" }]);
  await open(page, "#last", 0);
  await page.keyboard.type("Next ");
  expect(await words(page, "#last")).toBe("Next Warm up for ten minutes.");
});

// The next call of a method fails, with an error a page's own patch could throw.
// The owner is a block, the window (null), or every object of a kind.
function failOnce(page, owner, method) {
  return page.evaluate(([of, name]) => {
    const target = of === null ? window : of.startsWith("#") ? document.querySelector(of) : window[of].prototype;
    const real = target[name];
    window.__failed = false;
    target[name] = () => {
      target[name] = real;
      window.__failed = true;
      throw new Error("a patch of the page");
    };
  }, [owner, method]);
}

for (const at of ["while it is open", "as it opens", "as it ends"]) {
  test("a frame that throws once " + at + " costs no key and no ending", async ({ page }) => {
    const box = () => failOnce(page, "#last", "getBoundingClientRect");
    if (at === "as it opens") await box();
    await open(page, "#last", 0);
    await page.keyboard.type("A");
    if (at === "while it is open") {
      await box();
      await pollPage(page, () => window.__failed, undefined, { message: "the frame to look and fail" });
    }
    await page.keyboard.type("l");
    await lastWordsSaved(page, "AlWarm up for ten minutes.");
    await page.keyboard.press("Enter");
    await pollPage(page, () => {
      const [frame, block] = [window.__lahe.handle.editing.frameRect(), document.querySelector("#last").getBoundingClientRect()];
      return !!frame && Math.abs(frame.y - (block.y - 6)) < 1 && frame.height > block.height + 20;
    }, undefined, { message: "the frame to stand round its blocks again" });
    if (at === "as it ends") await failOnce(page, null, "cancelAnimationFrame");
    await endsClean(page, "#last");
  });
}

test("a listener that throws at the commit does not leave the edit half open", async ({ page }) => {
  await open(page, "#last", 0);
  await page.keyboard.type("Al");
  await page.evaluate(() => {
    window.__lahe.handle.editing.onChange((item, event) => {
      if (event === "committed") throw new Error("a card that cannot be drawn");
    });
  });
  await endsClean(page, "#last");
});

test("an Enter that fails half way costs neither the next key nor the ending", async ({ page }) => {
  await open(page, "#last", 4);
  await failOnce(page, "Range", "extractContents");
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => window.__failed)).toBe(true);
  await page.keyboard.type("X");
  expect((await words(page, "#last")).replace("X", "")).toBe("Warm up for ten minutes.");
  await lastWordsSaved(page, await words(page, "#last"));
  await endsClean(page, "#last");
});

test("a bold that fails does not stop the next key from being saved", async ({ page }) => {
  await open(page, "#last", 0);
  await page.keyboard.press("Shift+ArrowRight");
  await page.evaluate(() => {
    const real = document.execCommand;
    document.execCommand = () => {
      document.execCommand = real;
      throw new Error("a patch of the page");
    };
    try {
      window.__lahe.handle.editing.format("bold");
    } catch {
      window.__failed = true;
    }
  });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("Al");
  await lastWordsSaved(page, "AlWarm up for ten minutes.");
  await endsClean(page, "#last");
});

test("a page that takes the block away in the middle of an input method's word leaves an edit that works", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium's protocol can compose a word");
  await open(page, "#last", 0);
  const protocol = await page.context().newCDPSession(page);
  await protocol.send("Input.imeSetComposition", { text: "ka", selectionStart: 2, selectionEnd: 2 });
  await page.evaluate(() => {
    const again = document.createElement("p");
    again.id = "last";
    again.textContent = "The page's own.";
    document.querySelector("#last").replaceWith(again);
  });
  await pollPage(page, () => document.querySelector("#last").textContent.startsWith("ka"), undefined, { message: "the words to be put back" });
  await page.keyboard.type("x ");
  await page.keyboard.press("Enter");
  await page.keyboard.type("y");
  expect(await sessionNow(page)).toMatchObject({ blocks: ["p:kax", "p:yWarm up for ten minutes."] });
  await endsClean(page, "#last");
  expect((await stored(page))[0].new_blocks.map((block) => block.html)).toEqual(["yWarm up for ten minutes."]);
});

test("Enter still works after the page put a block beside the open one", async ({ page }) => {
  await openOn(page, "<div><h2 id='u'>one two</h2><span>1</span></div>", 3);
  await page.evaluate(() => {
    const own = document.createElement("p");
    own.textContent = "From the page.";
    document.querySelector("#u").before(own);
  });
  await page.keyboard.press("Enter");
  await page.keyboard.type("X");
  expect(await sessionNow(page)).toEqual({ blocks: ["h2:one", "h2:Xtwo"], caret: [1, 1] });
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => document.querySelectorAll("[contenteditable]").length)).toBe(0);
});

test("a paste over all of a table cell leaves the pasted words and nothing else", async ({ page }) => {
  await open(page, "#cell", 0);
  await page.keyboard.press("Shift+End");
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "one line");
    document.querySelector("#cell").dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await leave(page);
  expect((await stored(page))[0]).toMatchObject({ after: "one line", after_html: "one line" });
});
