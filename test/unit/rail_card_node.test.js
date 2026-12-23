// read-when: Changing how a card is built or drawn (rail/card-node.ts), what a press on it does, or when these tests fail.
// not-for: How a card looks; see test/browser/rail_design.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { fakePage } = require("../helpers/fake_rail_page.js");
const { createCardNode } = require("../../src/browser/review-layer/rail/card-node.ts");
const { createPopovers } = require("../../src/browser/review-layer/rail/popover.ts");

const AT = "2026-10-10T11:38:00.000Z";
const TURN = { who: "claude", at: AT, text: "Done <b>it</b>.", files: [], loud: false };
const VIEW = {
  kind: "Comment",
  at: AT,
  state: "ready",
  chip: { state: "ready", words: "Open", closedByReviewer: false, closeable: true },
  quiet: false,
  handEdit: false,
  quote: "About the plan",
  badges: ["Could not be placed."],
  earlier: [{ ...TURN, text: "First." }],
  reply: TURN,
  notice: "Kept.",
  line: "About the plan",
  folded: false
};
const CALM = { overdue: false, waitedMs: null, text: "" };
const TODAY = "Sat Oct 10 2026";

function world() {
  const page = fakePage();
  const heard = [];
  const card = createCardNode(page.document, page.root, createPopovers(), "itm_a", {
    fold: (id) => heard.push("fold " + id),
    activate: (id) => heard.push("activate " + id),
    close: (id) => heard.push("close " + id),
    quoteChanged: (quote) => heard.push("quote " + quote.textContent)
  });
  page.root.appendChild(card.node);
  return { page, card, heard, part: (selector) => card.node.querySelector(selector) };
}

test("a card reads from top to bottom, and every word reaches it as text", () => {
  const { card, part } = world();
  card.draw(VIEW, TODAY);
  assert.deepEqual(
    card.node.children.map((child) => child.className.split(" ")[0]),
    ["card__top", "card__line", "card__quote", "card__body", "card__badges", "agent-history", "agent", "card__continuation", "card__notice"]
  );
  assert.equal(part(".bubble").textContent, "First.");
  assert.equal(part(".agent__head").nextSibling.textContent, "Done <b>it</b>.", "text, never markup");
  assert.equal(part(".card__state").textContent, "Open");
  assert.equal(part(".card__notice").getAttribute("aria-live"), "polite");
  assert.equal(card.node.getAttribute("data-card-id"), "itm_a");
});

test("drawing the same view again writes nothing, reads no attribute and searches nothing", () => {
  const { page, card } = world();
  card.draw(VIEW, TODAY);
  card.drawWait(CALM);
  page.since();
  assert.equal(card.draw(structuredClone(VIEW), TODAY), false);
  assert.equal(card.drawWait({ ...CALM }), false);
  assert.deepEqual(page.since(), { writes: 0, searches: 0, reads: 0 });
});

test("a change writes what changed and leaves every other node the same object", () => {
  const { page, card, part } = world();
  card.draw(VIEW, TODAY);
  const before = { node: card.node, body: card.body, turn: part(".agent__head"), earlier: part(".bubble") };
  page.since();
  assert.equal(card.draw({ ...VIEW, notice: "Kept again." }, TODAY), true);
  assert.equal(page.since().writes, 1);
  card.draw({ ...VIEW, state: "handled", chip: { ...VIEW.chip, state: "handled", words: "Done", closeable: false } }, TODAY);
  assert.deepEqual({ node: card.node, body: card.body, turn: part(".agent__head"), earlier: part(".bubble") }, before);
});

test("a turn is made again only when it says something else, and goes when there is none", () => {
  const { card, part } = world();
  card.draw(VIEW, TODAY);
  const first = part(".agent__head");
  card.draw({ ...VIEW, reply: { ...TURN, text: "Which one?", who: "Question from claude", loud: true } }, TODAY);
  assert.notEqual(part(".agent__head"), first);
  assert.equal(part(".agent__who").textContent, "Question from claude");
  assert.equal(card.node.querySelectorAll(".is-loud").length, 1);
  card.draw({ ...VIEW, reply: null, earlier: [] }, TODAY);
  assert.equal(part(".agent__head"), null);
  assert.equal(card.node.querySelectorAll(".agent")[0].className, "agent");
  assert.equal(part(".bubble"), null);
});

test("the day after, the same turns get their date and keep their nodes", () => {
  const { page, card, part } = world();
  card.draw(VIEW, TODAY);
  const time = part(".agent__time");
  page.since();
  assert.equal(card.draw(VIEW, "Sun Oct 11 2026"), true);
  assert.ok(page.since().writes > 0);
  assert.equal(part(".agent__time"), time);
  assert.equal(card.draw(VIEW, "Sun Oct 11 2026"), false);
});

test("the head folds and the body goes to the passage", () => {
  const { page, card, heard, part } = world();
  card.draw(VIEW, TODAY);
  heard.length = 0;
  page.press(part(".card__kind"));
  page.press(part(".carddisclose"));
  page.press(card.body);
  assert.deepEqual(heard, ["fold itm_a", "fold itm_a", "activate itm_a"]);
});

test("a control, a label, a link, a typing place, a drag and a marked node are not a press on the card", () => {
  const { page, card, heard } = world();
  card.draw(VIEW, TODAY);
  heard.length = 0;
  for (const tag of ["button", "a", "input", "textarea", "select", "option", "label", "summary"]) {
    const control = page.element(tag);
    const words = page.element("span");
    control.appendChild(words);
    card.body.appendChild(control);
    page.press(words);
  }
  const typing = page.element("p");
  typing.isContentEditable = true;
  const marked = page.element("p");
  marked.setAttribute("data-lahe-no-jump", "");
  card.body.append(typing, marked);
  page.press(typing);
  page.press(marked);
  page.send(card.body, "mousedown", { clientX: 10, clientY: 10 });
  page.send(card.body, "click", { clientX: 13, clientY: 12 });
  assert.deepEqual(heard, []);
  page.send(card.body, "mousedown", { clientX: 10, clientY: 10 });
  page.send(card.body, "click", { clientX: 12, clientY: 12 });
  assert.deepEqual(heard, ["activate itm_a"], "four pixels is a hand, not a drag");
});

test("text selected inside the card is being copied, not pressed", () => {
  const { page, card, heard } = world();
  card.draw(VIEW, TODAY);
  heard.length = 0;
  const holding = (anchorNode, words, isCollapsed) => {
    page.root.getSelection = () => ({ isCollapsed, anchorNode, toString: () => words });
  };
  holding(card.body, "some words", false);
  page.press(card.body);
  assert.deepEqual(heard, []);
  holding(card.body, "  ", false);
  page.press(card.body);
  holding(card.body, "words", true);
  page.press(card.body);
  holding(page.element("p"), "words elsewhere", false);
  page.press(card.body);
  assert.equal(heard.length, 3);
});

test("the chip opens a menu with one item, by press or by key, and a plain chip folds the card", () => {
  const { page, card, heard, part } = world();
  card.draw(VIEW, TODAY);
  heard.length = 0;
  const chip = part(".card__state");
  const menu = part(".statemenu");
  assert.deepEqual([chip.getAttribute("role"), chip.getAttribute("aria-label"), menu.hidden], ["button", "Open: thread actions", true]);
  page.press(chip);
  assert.deepEqual([menu.hidden, chip.getAttribute("aria-expanded"), page.active], [false, "true", null]);
  page.press(chip);
  assert.equal(menu.hidden, true);
  page.send(chip, "keydown", { key: "a" });
  assert.equal(menu.hidden, true);
  assert.equal(page.send(chip, "keydown", { key: "Enter" }).defaultPrevented, true);
  assert.equal(menu.hidden, false);
  assert.equal(page.active, menu.children[0], "a key lands on the item");
  page.send(chip, "keydown", { key: " " });
  assert.deepEqual([menu.hidden, page.active], [true, chip]);
  page.press(chip);
  page.press(menu.children[0]);
  assert.deepEqual([heard, menu.hidden], [["close itm_a"], true]);
  card.draw({ ...VIEW, chip: { ...VIEW.chip, closeable: false } }, TODAY);
  assert.deepEqual([chip.getAttribute("role"), chip.getAttribute("tabindex"), chip.getAttribute("data-lahe-no-jump")], [null, null, null]);
  page.press(chip);
  assert.deepEqual(heard, ["close itm_a", "fold itm_a"]);
});

test("the menu closes when the card stops being closeable, and when it is told to", () => {
  const { page, card, part } = world();
  card.draw(VIEW, TODAY);
  page.press(part(".card__state"));
  card.draw({ ...VIEW, chip: { ...VIEW.chip, closeable: false } }, TODAY);
  assert.equal(part(".statemenu").hidden, true);
  card.draw(VIEW, TODAY);
  page.press(part(".card__state"));
  card.closeMenu();
  assert.equal(part(".statemenu").hidden, true);
});

test("a draft that begins to show has its passage measured then", () => {
  const { card, heard } = world();
  card.draw({ ...VIEW, quiet: true }, TODAY);
  heard.length = 0;
  card.draw(VIEW, TODAY);
  assert.deepEqual(heard, ["quote About the plan"]);
});

test("folding writes the card's mark and the chevron's words", () => {
  const { card, part } = world();
  card.draw(VIEW, TODAY);
  const chevron = part(".carddisclose");
  assert.deepEqual([chevron.getAttribute("aria-expanded"), chevron.title], ["true", "Collapse this thread"]);
  card.draw({ ...VIEW, folded: true }, TODAY);
  assert.deepEqual([chevron.getAttribute("aria-expanded"), chevron.title], ["false", "Expand this thread"]);
  assert.equal(card.node.getAttribute("data-lahe-collapsed"), "true");
  assert.equal(part(".card__linetext").textContent, "About the plan");
});

test("a late card says how long, with the time it was sent on hover, and goes back", () => {
  const { card, part } = world();
  card.draw(VIEW, TODAY);
  assert.equal(card.drawWait({ overdue: true, waitedMs: 720000, text: "waiting 12m" }), true);
  const wait = part(".card__wait");
  assert.deepEqual([card.node.getAttribute("data-lahe-late"), wait.textContent, wait.title], ["true", "waiting 12m", new Date(AT).toLocaleString()]);
  card.drawWait(CALM);
  assert.deepEqual([card.node.getAttribute("data-lahe-late"), wait.textContent, wait.title], [null, "", ""]);
});

test("new words in the passage are told once, and close it again", () => {
  const { card, heard, part } = world();
  card.draw(VIEW, TODAY);
  assert.deepEqual(heard, ["quote About the plan"]);
  part(".card__quote").setAttribute("data-lahe-quote-open", "true");
  card.draw({ ...VIEW, notice: "x" }, TODAY);
  assert.equal(part(".card__quote").getAttribute("data-lahe-quote-open"), "true");
  card.draw({ ...VIEW, quote: "Other words" }, TODAY);
  assert.equal(part(".card__quote").getAttribute("data-lahe-quote-open"), null);
  card.draw({ ...VIEW, quote: "" }, TODAY);
  assert.deepEqual(heard, ["quote About the plan", "quote Other words"]);
  assert.equal(part(".card__quote").style.display, "none");
});
