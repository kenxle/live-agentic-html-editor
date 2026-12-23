// read-when: Changing how a comment is typed, saved, sent or left, or when a reviewer's words or their place are lost.

// The reviewer's words are never lost, on the real boot.
//
// Each case is a way words went missing or a comment lost its place
// (docs/features/20261112.01_typescript_migration/slices/B10-spec.md). The page
// is a static one with no helper: what matters is what this browser holds.
// Typing is real key presses into the real boxes. A card's note and the rail's
// message box are in the closed rail, so they are focused from the rail's own
// accessor first.

"use strict";

const path = require("node:path");
const { test, expect, startStaticServer, pollPage } = require("../helpers");

const REPO_ROOT = path.join(__dirname, "..", "..");
const FIXTURE = "test/fixtures/edits-tab-doc.html";
const ITEM_KEYS = "lahe.item.v2:";
// Where to put pictures of the page note box, only when asked for.
const SHOTS = process.env.LAHE_B10A_SHOTS || null;

test.use(SHOTS ? { deviceScaleFactor: 2 } : {});

let pages;

test.beforeAll(async () => {
  pages = await startStaticServer({ root: REPO_ROOT, label: "comment-words" });
});

test.afterAll(async () => {
  await pages.close();
});

async function booted(page, review) {
  // These pages have no helper. Without this they ask the one on the default
  // port, which on a developer's machine is the real one.
  await page.route(/^http:\/\/127\.0\.0\.1:7817\//, (route) => route.abort("connectionrefused"));
  // Storage that can be made full for the records, the way a quota refuses them.
  await page.addInitScript((keys) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (window.__full && String(key).indexOf(keys) === 0) {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      }
      return write.call(this, key, value);
    };
  }, ITEM_KEYS);
  await page.goto(pages.urlFor(FIXTURE) + "?review=" + review);
  await ready(page);
}

async function ready(page) {
  await pollPage(page, () => !!(window.__lahe && window.__lahe.booted && window.__laheEdits), undefined, {
    message: "the real boot"
  });
}

function items(page) {
  return page.evaluate(() =>
    window.__lahe.allItems().map((i) => ({
      id: i.id,
      kind: i.kind,
      state: i.state,
      rev: i.rev,
      note: i.note,
      quote: i.context.quote,
      label: i.region.label,
      lost: i.region.lost,
      path: i.page_path
    }))
  );
}

async function theItem(page) {
  const all = await items(page);
  expect(all, "one record").toHaveLength(1);
  return all[0];
}

function full(page, value) {
  return page.evaluate((v) => {
    window.__full = v;
  }, value);
}

async function select(page, selector) {
  await page.evaluate((sel) => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(sel));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }, selector);
}

/** Leave any open box, where Cmd-Shift-C would mean pick mode instead. */
function leaveBoxes(page) {
  return page.mouse.click(5, 300);
}

async function openBox(page, selector) {
  await leaveBoxes(page);
  await select(page, selector);
  await page.keyboard.press("ControlOrMeta+Shift+KeyC");
  await pollPage(page, () => !!window.__lahe.focusedBoxQuote(), undefined, { message: "the comment box" });
}

async function sendComment(page, selector, text) {
  await openBox(page, selector);
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

/** Focus a box inside the rail, after showing the card or tab that holds it. */
async function focusInRail(page, id, selector) {
  await pollPage(
    page,
    (args) => {
      const rail = window.__lahe.rail;
      rail.collapse(false);
      let scope = rail.tabBody("active").getRootNode();
      if (args.id) {
        const card = rail.getCard(args.id);
        if (card && card.pane) rail.selectTab(card.pane);
        scope = rail.cardNode(args.id);
      } else {
        rail.selectTab("active");
      }
      const node = scope && scope.querySelector(args.selector);
      if (!node || !node.checkVisibility()) return false;
      node.focus();
      if (node.isContentEditable) {
        window.getSelection().selectAllChildren(node);
        window.getSelection().collapseToEnd();
      }
      return node.getRootNode().activeElement === node;
    },
    { id, selector },
    { message: selector + " to take the keyboard" }
  );
}

const PAGE_NOTE = '.lahe-comment-box[data-lahe-placement="inline"] textarea';
const CARD_NOTE = "[data-lahe-note-editor]";

function pageNote(page) {
  return page.evaluate((selector) => {
    const field = window.__lahe.rail.tabBody("active").getRootNode().querySelector(selector);
    return field ? { value: field.value, focused: field.getRootNode().activeElement === field } : null;
  }, PAGE_NOTE);
}

function pressCardSend(page, id) {
  return page.evaluate((itemId) => {
    window.__lahe.rail.cardNode(itemId).querySelector('[data-lahe-act="send"]').click();
  }, id);
}

function busy(page) {
  return page.evaluate(() => window.__lahe.handle.comments.busyBoxes().length);
}

function boxes(page) {
  return page.evaluate(() => window.__lahe.handle.comments.openBoxes().map((b) => b.placement));
}

// The rail takes its scheme from the page's own ground, so dark means a dark page.
async function takeScheme(page, scheme) {
  if (scheme !== "dark") return;
  await page.evaluate(() => {
    document.documentElement.style.background = "#12151a";
    document.body.style.background = "#12151a";
    document.body.style.color = "#e9ebf0";
    window.__lahe.rail.refreshScheme();
  });
}

async function shoot(page, name) {
  if (!SHOTS) return;
  const r = await page.evaluate((selector) => {
    const field = window.__lahe.rail.tabBody("active").getRootNode().querySelector(selector);
    const box = field.closest(".lahe-comment-box").getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  }, PAGE_NOTE);
  await page.screenshot({
    path: path.join(SHOTS, name + ".png"),
    clip: { x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16 }
  });
}

for (const scheme of ["light", "dark"]) {
  test("Escape in the page note box keeps the box and its words, " + scheme, async ({ page }) => {
    await booted(page, "words-page-note-" + scheme);
    await takeScheme(page, scheme);
    await focusInRail(page, null, PAGE_NOTE);
    await page.keyboard.type("the whole page reads cold");
    await shoot(page, "b10a-page-note-typing-" + scheme);
    await page.keyboard.press("Escape");
    expect(await pageNote(page)).toEqual({ value: "the whole page reads cold", focused: false });
    await shoot(page, "b10a-page-note-after-escape-" + scheme);
    const note = await theItem(page);
    expect(note).toMatchObject({ kind: "note", state: "draft", note: "the whole page reads cold" });
    await focusInRail(page, null, PAGE_NOTE);
    await page.keyboard.press("Enter");
    expect(await theItem(page)).toMatchObject({ state: "ready", rev: 1 });
  });
}

test("Send works in a box left open across a client-side move, for the page the comment was made on", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await booted(page, "words-move");
  await openBox(page, "#one");
  await page.keyboard.type("say who the trainer is");
  const made = await theItem(page);
  await page.evaluate(() => window.history.pushState({}, "", "/somewhere-else"));
  await pollPage(page, () => window.__lahe.page().path === "/somewhere-else", undefined, { message: "the move" });
  await focusBox(page);
  await page.keyboard.press("Enter");
  expect(await theItem(page)).toMatchObject({ state: "ready", path: made.path, note: "say who the trainer is" });
  expect(await boxes(page)).not.toContain("anchored");
  expect(errors).toEqual([]);
});

/** Give the open box its keyboard again, after something took it. */
async function focusBox(page) {
  await page.evaluate(() => {
    const box = window.__lahe.handle.comments.openBoxes().find((b) => b.placement === "anchored");
    box.focus();
  });
}

test("a rewording a reload cut off is sent at a new revision", async ({ page }) => {
  await booted(page, "words-reload");
  await sendComment(page, "#two", "say Monday");
  const sent = await theItem(page);
  expect(sent).toMatchObject({ state: "ready", rev: 1 });
  await focusInRail(page, sent.id, CARD_NOTE);
  await page.keyboard.type(" morning");
  await page.reload();
  await ready(page);
  // Firefox takes the focus away as the page goes, which ends the rewording at
  // revision 2. The others leave it at 1.
  const cut = await theItem(page);
  expect(cut).toMatchObject({ state: "draft", note: "say Monday morning" });
  await focusInRail(page, sent.id, CARD_NOTE);
  await page.keyboard.press("Enter");
  expect(await theItem(page)).toMatchObject({ state: "ready", note: "say Monday morning", rev: cut.rev + 1 });
});

test("words refused by a full storage are kept, held against a reload, and sent", async ({ page }) => {
  await booted(page, "words-full-send");
  await openBox(page, "#three");
  await page.keyboard.type("abc");
  await full(page, true);
  await page.keyboard.type(" def");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  expect(await boxes(page), "the box stays").toContain("anchored");
  expect(await page.evaluate(() => window.__lahe.focusedBoxText())).toBe("abc def");
  expect(await theItem(page)).toMatchObject({ state: "draft", note: "abc" });
  expect(await page.evaluate(() => window.__lahe.failures().map((f) => f.code))).toContain("STORAGE_QUOTA");
  expect(await busy(page)).toBeGreaterThan(0);
  await full(page, false);
  await page.keyboard.press("Enter");
  expect(await theItem(page)).toMatchObject({ state: "ready", note: "abc def", rev: 1 });
  expect(await boxes(page)).not.toContain("anchored");
});

test("words refused in one box are saved after a later save lands", async ({ page }) => {
  await booted(page, "words-full-retry");
  await openBox(page, "#three");
  await page.keyboard.type("kept");
  await full(page, true);
  await page.keyboard.type(" words");
  await full(page, false);
  await openBox(page, "#four");
  const notes = (await items(page)).map((i) => i.note).sort();
  expect(notes).toEqual(["", "kept words"]);
});

test("Present mode while storage refuses takes the box down and keeps the words", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await booted(page, "words-full-present");
  await openBox(page, "#three");
  await page.keyboard.type("abc");
  await full(page, true);
  await page.keyboard.type(" def");
  await page.evaluate(() => window.__lahe.present(true));
  expect(await boxes(page)).not.toContain("anchored");
  expect(await busy(page), "the words still stop a reload").toBeGreaterThan(0);
  await full(page, false);
  await page.evaluate(() => window.__lahe.present(false));
  await openBox(page, "#four");
  expect((await items(page)).map((i) => i.note)).toContain("abc def");
  expect(errors).toEqual([]);
});

test("Add another message with storage full keeps the text in its field", async ({ page }) => {
  await booted(page, "words-full-add");
  await sendComment(page, "#two", "first");
  const sent = await theItem(page);
  await focusInRail(page, sent.id, ".lahe-rail-add textarea");
  await page.keyboard.type("and second");
  await full(page, true);
  await page.keyboard.press("Enter");
  expect(await theItem(page)).toMatchObject({ note: "first", rev: 1 });
  const field = () =>
    page.evaluate((id) => window.__lahe.rail.cardNode(id).querySelector(".lahe-rail-add textarea").value, sent.id);
  expect(await field()).toBe("and second");
  await full(page, false);
  await focusInRail(page, sent.id, ".lahe-rail-add textarea");
  await page.keyboard.press("Enter");
  expect(await theItem(page)).toMatchObject({ note: "first\n\nand second", rev: 2 });
});

test("Follow up with storage full keeps the words through a refresh, says why, and sends them", async ({ page }) => {
  await booted(page, "words-full-follow-up");
  await sendComment(page, "#two", "first");
  const sent = await theItem(page);
  await page.evaluate((id) => {
    window.__lahe.handle.doneTab().applyReplies([
      { event: "reply.folded", item: id, rev: 1, ts: new Date().toISOString(), accepted: true, state: "ready", reply: { status: "question", agent: "claude", text: "Which one?" } }
    ]);
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (String(key).indexOf("lahe.followups.") === 0) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      return write.call(this, key, value);
    };
  }, sent.id);
  const FOLLOW_UP = ".lahe-followup textarea";
  await focusInRail(page, sent.id, FOLLOW_UP);
  await page.keyboard.type("the second one");
  const box = await page.evaluate((id) => {
    const node = window.__lahe.rail.cardNode(id).querySelector(".lahe-followup");
    node.querySelector("textarea").blur();
    window.__lahe.handle.doneTab().refresh();
    return { words: node.querySelector("textarea").value, off: node.querySelector("button").disabled };
  }, sent.id);
  expect(box).toEqual({ words: "the second one", off: false });
  expect(await page.evaluate(() => window.__lahe.failures().map((f) => f.code))).toContain("STORAGE_QUOTA");
  await focusInRail(page, sent.id, FOLLOW_UP);
  await page.keyboard.press("Enter");
  expect(await theItem(page)).toMatchObject({ note: "the second one", state: "ready", rev: 2 });
});

test("Send on a draft's card leaves nothing open behind it", async ({ page }) => {
  await booted(page, "words-card-send");
  await openBox(page, "#four");
  await page.keyboard.type("too long");
  await page.keyboard.press("Escape");
  const draft = await theItem(page);
  await pressCardSend(page, draft.id);
  expect(await theItem(page)).toMatchObject({ state: "ready" });
  expect(await boxes(page)).not.toContain("in-note");
  expect(await busy(page)).toBe(0);
});

test("Escape in a sent comment's untouched note writes nothing, and a cleared one is not sent", async ({ page }) => {
  await booted(page, "words-escape-note");
  await sendComment(page, "#one", "shorter");
  const sent = await theItem(page);
  const stamp = () => page.evaluate(() => window.__lahe.items()[0].updated_at);
  const before = await stamp();
  await focusInRail(page, sent.id, CARD_NOTE);
  await page.keyboard.press("Escape");
  expect(await stamp()).toBe(before);
  await focusInRail(page, sent.id, CARD_NOTE);
  await page.keyboard.press("ControlOrMeta+KeyA");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  // A cleared editable node keeps the browser's own line break.
  const cleared = await theItem(page);
  expect(cleared.state).toBe("draft");
  expect(cleared.note.trim()).toBe("");
});

test("a triple-click comment whose passage is deleted is said to be lost", async ({ page }) => {
  await booted(page, "words-triple");
  await page.click("#three", { clickCount: 3 });
  await page.keyboard.press("ControlOrMeta+Shift+KeyC");
  await page.keyboard.type("who reads it");
  await page.keyboard.press("Enter");
  expect((await theItem(page)).quote).toBe("Nobody reads the plan on Sunday night.");
  await page.evaluate(() => {
    document.getElementById("three").remove();
    window.__lahe.replayNow();
  });
  await pollPage(page, () => !!window.__lahe.items()[0].region.lost, undefined, { message: "the loss to be said" });
});

test("typing is kept through each way it ends", async ({ page }) => {
  await booted(page, "words-ends");
  await openBox(page, "#one");
  await page.keyboard.type("click");
  await page.mouse.click(5, 300);
  expect(await boxes(page), "a click outside leaves the box open").toContain("anchored");
  expect(await theItem(page)).toMatchObject({ state: "draft", note: "click" });
  await focusBox(page);
  await page.evaluate(() => window.__lahe.remount("spec"));
  await page.keyboard.type(" and redraw");
  expect(await theItem(page)).toMatchObject({ note: "click and redraw" });
  await page.keyboard.press("Escape");
  expect(await boxes(page), "Escape closes the box").not.toContain("anchored");
  expect(await theItem(page)).toMatchObject({ state: "draft", note: "click and redraw" });
});

test("words typed in a card's note while its box is open are kept", async ({ page }) => {
  await booted(page, "words-note-over-box");
  await openBox(page, "#one");
  await page.keyboard.type("in the box");
  const made = await theItem(page);
  await focusInRail(page, made.id, CARD_NOTE);
  await page.keyboard.type(" and on the card");
  expect(await theItem(page)).toMatchObject({ state: "draft", note: "in the box and on the card" });
});

test("a card note whose key was refused is closed once when its row goes", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await booted(page, "words-full-row-dropped");
  await sendComment(page, "#two", "say Monday");
  const sent = await theItem(page);
  await focusInRail(page, sent.id, CARD_NOTE);
  await full(page, true);
  await page.keyboard.type(" morning");
  await full(page, false);
  // A client-side move drops the row, and with it the session in its note.
  const thrown = await page.evaluate(() => {
    try {
      window.history.pushState({}, "", "/somewhere-else");
      return "";
    } catch (err) {
      return String(err);
    }
  });
  await pollPage(page, () => window.__lahe.page().path === "/somewhere-else", undefined, { message: "the move" });
  expect([thrown, ...errors].filter(Boolean)).toEqual([]);
  expect(await theItem(page)).toMatchObject({ note: "say Monday morning" });
});

const pillShown = (page) => page.evaluate(() => window.__lahe.handle.comments.selectionPopover().visible);

/** Press on the first paragraph's words and drag along them, without letting go. */
async function dragAcross(page) {
  const at = await page.locator("#one").boundingBox();
  await page.mouse.move(at.x + 4, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + 160, at.y + at.height / 2, { steps: 4 });
}

test("a redraw or a lost focus in the middle of a drag brings no pill before the release", async ({ page }) => {
  // The pill's wait is run by the test, so a pill that was due is up however slow the machine is.
  await page.clock.install();
  await booted(page, "words-drag");
  await dragAcross(page);
  await page.evaluate(() => {
    window.__lahe.remount("spec");
    window.dispatchEvent(new Event("blur"));
  });
  await page.clock.runFor(500);
  expect(await pillShown(page), "no pill under the hand").toBe(false);
  await page.mouse.up();
  await pollPage(page, () => window.__lahe.handle.comments.selectionPopover().visible, undefined, {
    message: "the pill after the release"
  });
});

test("a picked element the page has replaced is not the one commented on", async ({ page }) => {
  await booted(page, "words-pick-replaced");
  await page.keyboard.press("ControlOrMeta+Shift+KeyC");
  const at = await page.locator("#two").boundingBox();
  await page.mouse.move(at.x + 10, at.y + at.height / 2);
  await page.evaluate(() => {
    const next = document.getElementById("two").cloneNode();
    next.textContent = "Clients get the plan on Monday morning.";
    document.getElementById("two").replaceWith(next);
  });
  await page.mouse.down();
  await page.mouse.up();
  expect((await theItem(page)).quote).toBe("Clients get the plan on Monday morning.");
});

test("the box's stylesheet is in Lahe's surface once", async ({ page }) => {
  await booted(page, "words-one-style");
  await openBox(page, "#one");
  const sheets = await page.evaluate(
    () =>
      Array.from(window.__lahe.handle.comments.highlights.surface().root.querySelectorAll("style")).filter((style) =>
        style.textContent.includes(".lahe-comment-box {")
      ).length
  );
  expect(sheets).toBe(1);
});

// What a selection is about (selection-region.ts). The quote is the reviewer's
// whole selection; the label says which element the comment is tied to.
async function commentOnRange(page, from, fromOffset, to, toOffset) {
  await leaveBoxes(page);
  await page.evaluate(
    (a) => {
      const node = (spec) => (spec.startsWith("text:") ? document.querySelector(spec.slice(5)).firstChild : document.querySelector(spec));
      const range = document.createRange();
      range.setStart(node(a.from), a.fromOffset);
      range.setEnd(node(a.to), a.toOffset);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    },
    { from, fromOffset, to, toOffset }
  );
  await page.keyboard.press("ControlOrMeta+Shift+KeyC");
  await pollPage(page, () => !!window.__lahe.focusedBoxQuote(), undefined, { message: "the comment box" });
}

test("a selection is tied to the element its selected words are in", async ({ page }) => {
  await booted(page, "words-region");
  const labelOfNewest = async () => {
    const all = await items(page);
    return all[all.length - 1].label;
  };
  // Ends that select nothing visible do not count: this stops at #two's start.
  await commentOnRange(page, "text:#one", 0, "#two", 0);
  expect(await labelOfNewest()).toBe("one");
  // Several blocks: the first one.
  await commentOnRange(page, "text:#two", 3, "text:#three", 5);
  expect(await labelOfNewest()).toBe("two");
  // Nearly all of an element: that element.
  await commentOnRange(page, "text:#title", 0, "text:#say", 55);
  expect((await items(page)).at(-1).label).not.toBe("title");
  expect((await items(page)).at(-1).quote).toContain("This heading says the opposite");
});
