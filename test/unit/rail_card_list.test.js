// read-when: Changing how the rail keeps, places, counts or refreshes its cards (rail/card-list.ts), or when these tests fail.
// not-for: What one card looks like; see test/unit/rail_card_node.test.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { fakePage } = require("../helpers/fake_rail_page.js");
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"));
const failures = require("../../src/contract/failures.ts");
const { createCardList } = require("../../src/browser/review-layer/rail/card-list.ts");
const { createRailMemory } = require("../../src/browser/review-layer/rail/rail-memory.ts");
const { NOT_HELD } = require("../../src/browser/review-layer/rail/held-queue.ts");
const { createPopovers } = require("../../src/browser/review-layer/rail/popover.ts");
const { readAgentAnswer } = require("../../src/browser/review-layer/rail/agent-answer.ts");

const NOW = Date.parse("2026-10-20T12:00:00.000Z");
const iso = (minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString();

let made = 0;
function item(minutesAgo, over) {
  made += 1;
  return Object.assign(
    record.newItem({
      kind: record.KIND.COMMENT,
      state: record.STATE.READY,
      note: "note " + made,
      page_origin: "http://127.0.0.1:4321",
      page_path: "/"
    }),
    { id: "itm_" + made, created_at: iso(minutesAgo), updated_at: iso(minutesAgo) },
    over
  );
}

function world(options) {
  const page = fakePage();
  const panes = { active: page.element("div"), done: page.element("div") };
  page.root.append(panes.active, panes.done);
  const heard = [];
  const state = {
    held: NOT_HELD,
    facts: { status: "stored", answer: null, now: NOW },
    stored: () => true,
    closes: false,
    writes: 0
  };
  const memory = createRailMemory(
    {
      readUiPreferences: () => ({ collapsed: false, pill: null, width: null, present: false, cards: {}, filter: "all" }),
      writeUiPreferences: () => {
        state.writes += 1;
      }
    },
    "review-1"
  );
  const list = createCardList({
    memory,
    page: null,
    held: () => state.held,
    facts: () => state.facts,
    changed: (what) => heard.push("changed " + what),
    activate: (id) => heard.push("activate " + id),
    folded: (id, folded, more) => heard.push("folded " + id + " " + folded + (more ? " more" : "")),
    close: (id) => heard.push("close " + id),
    canClose: () => state.closes,
    isStored: (id) => state.stored(id)
  });
  const show = () => list.mount(page.root, panes, createPopovers());
  if (!options || !options.headless) show();
  const order = (tab) => panes[tab].children.map((node) => node.getAttribute("data-card-id")).filter(Boolean);
  return { page, panes, list, heard, state, memory, show, order };
}

function field(page, list, id) {
  const box = page.element("textarea");
  list.attachCardNode(id, box);
  box.focus();
  return box;
}

test("cards stand newest first in the tab their record belongs to, and move between the tabs", () => {
  const { list, order } = world();
  const [old, fresh] = [item(30), item(5)];
  const done = item(10, { state: "handled" });
  for (const each of [old, fresh, done]) list.upsertCard(each);
  assert.deepEqual([order("active"), order("done")], [[fresh.id, old.id], [done.id]]);
  const node = list.cardNode(old.id);
  list.upsertCard({ ...old, state: "handled", reply: { status: "handled", at: iso(1), files: [] } });
  assert.deepEqual([order("active"), order("done")], [[fresh.id], [old.id, done.id]]);
  assert.equal(list.cardNode(old.id), node, "the same card, moved");
});

test("a card held by the focus stays where it is until the focus leaves, and the others stay in order", () => {
  const { page, list, order } = world();
  const items = [item(10), item(20), item(30), item(40)];
  items.forEach((each) => list.upsertCard(each));
  const [a, b, c, d] = items.map((each) => each.id);
  const box = field(page, list, d);
  list.upsertCard({ ...items[3], updated_at: iso(0) });
  assert.deepEqual(order("active"), [a, b, c, d]);
  list.upsertCard({ ...items[2], updated_at: iso(5) });
  list.upsertCard({ ...items[1], updated_at: iso(25) });
  assert.deepEqual(order("active"), [c, a, b, d], "the waiting card's new time does not draw the others past it");
  assert.equal(page.active, box);
  list.focusLeft();
  assert.deepEqual(order("active"), [c, a, b, d], "it still holds the focus");
  box.blur();
  list.focusLeft();
  assert.deepEqual(order("active"), [d, c, a, b]);
});

test("no card moves while a press is down on one, and the wait ends after the release", () => {
  const { page, list, order } = world();
  const [first, second] = [item(10), item(20)];
  list.upsertCard(first);
  list.upsertCard(second);
  page.send(list.cardBody(second.id), "pointerdown");
  list.upsertCard({ ...second, updated_at: iso(0) });
  const arriving = item(15);
  list.upsertCard(arriving);
  assert.deepEqual(order("active"), [first.id, arriving.id, second.id], "only a card not on the page yet goes in");
  page.send(list.cardBody(second.id), "pointerup");
  assert.deepEqual(order("active"), [first.id, arriving.id, second.id], "the click has not been delivered yet");
  page.tick();
  assert.deepEqual(order("active"), [second.id, first.id, arriving.id]);
});

test("a press that is cancelled lets the card go, and a second press on a slow machine holds it again", () => {
  const { page, list, order } = world();
  const [first, second] = [item(10), item(20)];
  list.upsertCard(first);
  list.upsertCard(second);
  const body = list.cardBody(second.id);
  page.send(body, "pointerdown");
  list.upsertCard({ ...second, updated_at: iso(0) });
  page.send(body, "pointerup");
  page.send(body, "pointerdown");
  page.tick();
  assert.deepEqual(order("active"), [first.id, second.id], "the second press is its own");
  page.send(body, "pointercancel");
  page.tick();
  assert.deepEqual(order("active"), [second.id, first.id]);
});

test("a card with the focus is not removed; any other goes with its count", () => {
  const { page, list, order } = world();
  const only = item(1);
  list.upsertCard(only);
  const box = field(page, list, only.id);
  assert.equal(list.removeCard(only.id), false);
  box.blur();
  assert.equal(list.removeCard(only.id), true);
  assert.equal(list.removeCard(only.id), false, "unknown now");
  assert.deepEqual([order("active"), list.tally(), list.cardIds()], [[], { active: 0, done: 0, open: 0, total: 0 }, []]);
});

test("removing a card tells the rail about its record, since Hold may have been holding it", () => {
  const { list, heard } = world();
  const only = item(1);
  list.upsertCard(only);
  heard.length = 0;
  list.removeCard(only.id);
  assert.deepEqual(heard, ["changed record"]);
});

test("a tab lets go of its card only when it is that tab's, or the record is gone", () => {
  const { list, state } = world();
  const done = item(1, { state: "handled" });
  list.upsertCard(done);
  assert.equal(list.releaseCard(done.id, "active"), false, "Done still draws in it");
  assert.throws(() => list.releaseCard(done.id, "nowhere"), /unknown tab/);
  assert.equal(list.releaseCard("itm_none", "active"), false);
  state.stored = () => false;
  assert.equal(list.releaseCard(done.id, "active"), true);
  const active = item(1);
  state.stored = () => true;
  list.upsertCard(active);
  assert.equal(list.releaseCard(active.id, "active"), true);
});

test("a refresh of unchanged cards writes nothing and searches nothing, at any size", () => {
  const work = (count) => {
    const { page, list, state } = world();
    let asked = 0;
    list.setRefusalSource(() => {
      asked += 1;
      return null;
    });
    const items = Array.from({ length: count }, (unused, i) => item(i, i % 4 ? { state: "handled" } : {}));
    items.forEach((each) => list.upsertCard(each));
    state.facts = { status: "stored", answer: readAgentAnswer({ state: "waiting" }), now: NOW };
    list.drawWaiting();
    items.forEach((each) => list.upsertCard({ ...each }));
    page.since();
    asked = 0;
    for (const each of items) {
      list.upsertCard({ ...each });
      list.setCardState(each.id, each.state);
    }
    const spent = page.since();
    return { ...spent, asked: asked / count };
  };
  const small = work(100);
  assert.deepEqual({ ...small, reads: 0 }, { writes: 0, searches: 0, reads: 0, asked: 2 });
  const large = work(1000);
  assert.deepEqual({ ...large, reads: 0 }, { writes: 0, searches: 0, reads: 0, asked: 2 });
  assert.ok(large.reads <= small.reads * 11, "reads grow with the cards, not with their square: " + small.reads + ", " + large.reads);
});

test("a changed answer visits the open cards and no done one", () => {
  const { page, list, state } = world();
  const open = item(12);
  list.upsertCard(open);
  for (let i = 0; i < 200; i += 1) list.upsertCard(item(i, { state: "handled" }));
  page.since();
  let asked = 0;
  list.setRefusalSource(() => {
    asked += 1;
    return null;
  });
  asked = 0;
  state.facts = { status: "stored", answer: readAgentAnswer({ state: "waiting" }), now: NOW };
  list.drawWaiting();
  assert.equal(asked, 1);
  assert.equal(list.cardNode(open.id).getAttribute("data-lahe-late"), "true");
  assert.equal(list.cardWait(open.id).text, "waiting 12m");
  assert.equal(list.cardWait("itm_none").overdue, false);
});

test("a card the tool holds for the agent is followed too, though it stands in Done", () => {
  const { list, state } = world();
  const waiting = item(12);
  waiting.region = { ...waiting.region, check_reopen: { rev: waiting.rev, at: iso(12), stamp: "s", tool: "page_check_stamp" } };
  list.upsertCard(waiting);
  assert.equal(list.getCard(waiting.id).pane, "done");
  state.facts = { status: "stored", answer: readAgentAnswer({ state: "waiting" }), now: NOW };
  list.drawWaiting();
  assert.equal(list.cardNode(waiting.id).getAttribute("data-lahe-late"), "true");
});

test("Hold draws a ready card held and gives it back, and naming ready does not undo it", () => {
  const { list, state } = world();
  const [held, sent] = [item(12), item(12)];
  list.upsertCard(held);
  list.upsertCard(sent);
  state.held = { on: true, items: new Set([held.id]), count: 1 };
  list.drawWaiting();
  assert.deepEqual([list.getCard(held.id).state, list.getCard(sent.id).state], ["held", "ready"]);
  list.setCardState(held.id, "ready");
  assert.equal(list.cardNode(held.id).getAttribute("data-state"), "held");
  state.held = NOT_HELD;
  list.drawWaiting();
  assert.equal(list.getCard(held.id).state, "ready");
});

test("a state no record has throws, and an unknown card answers null everywhere", () => {
  const { list, page } = world();
  assert.throws(() => list.setCardState("itm_none", "bogus"), /unknown state/);
  const node = page.element("div");
  assert.deepEqual(
    [
      list.setCardState("itm_none", "ready"),
      list.setCardNotice("itm_none", "x"),
      list.setAgentMessage("itm_none", null),
      list.setCardBadge("itm_none", failures.failure("ANCHOR_LOST")),
      list.attachCardNode("itm_none", node),
      list.prependCardNode("itm_none", node),
      list.attachCardContinuation("itm_none", node),
      list.refreshCard("itm_none"),
      list.getCard("itm_none"),
      list.cardNode("itm_none"),
      list.cardBody("itm_none"),
      list.setCardCollapsed("itm_none", true)
    ],
    Array(12).fill(null)
  );
  assert.deepEqual(
    [list.clearCardBadge("itm_none", "X"), list.detachCardNode("itm_none", node), list.holdsFocus("itm_none"), list.cardBadges("itm_none")],
    [false, false, false, []]
  );
});

test("attached nodes stand in their places, outlive the frame, and one with the focus is never moved", () => {
  const { page, list, show } = world();
  const only = item(1);
  list.upsertCard(only);
  const [thread, row, composer] = ["div", "div", "textarea"].map((tag) => page.element(tag));
  list.attachCardNode(only.id, row);
  list.prependCardNode(only.id, thread);
  list.attachCardContinuation(only.id, composer);
  const body = list.cardBody(only.id);
  assert.deepEqual(body.children, [thread, row]);
  page.since();
  list.attachCardNode(only.id, row);
  list.prependCardNode(only.id, thread);
  list.attachCardContinuation(only.id, composer);
  assert.equal(page.since().writes, 0);

  composer.focus();
  assert.equal(list.attachCardNode(only.id, composer), null, "moving it would take the focus off it");
  const late = page.element("p");
  assert.equal(list.attachCardNode(only.id, late).id, only.id, "a node without the focus goes in beside it");
  composer.blur();
  list.detachCardNode(only.id, composer);
  list.detachCardNode(only.id, late);
  list.attachCardContinuation(only.id, composer);

  composer.value = "half a thought";
  list.unmount();
  assert.equal(list.cardNode(only.id), null);
  show();
  assert.notEqual(list.cardBody(only.id), body);
  assert.deepEqual(list.cardBody(only.id).children, [thread, row]);
  assert.equal(composer.isConnected, true);
  assert.equal(composer.value, "half a thought");
});

test("badges: one for each code, a second replaces the first, and the refusal leads", () => {
  const { list } = world();
  const only = item(1);
  list.upsertCard(only);
  list.setCardBadge(only.id, failures.failure("ANCHOR_LOST", "one"));
  list.setCardBadge(only.id, failures.failure("CHOICE_GROUP_GONE"));
  list.setCardBadge(only.id, failures.failure("ANCHOR_LOST", "two"));
  assert.deepEqual(list.getCard(only.id).badges.map((badge) => badge.code), ["CHOICE_GROUP_GONE", "ANCHOR_LOST"]);
  list.setRefusalSource(() => failures.failure("RUN_EVENT_REFUSED"));
  assert.deepEqual(list.cardBadges(only.id).map((badge) => badge.code), ["RUN_EVENT_REFUSED", "CHOICE_GROUP_GONE", "ANCHOR_LOST"]);
  assert.equal(list.cardNode(only.id).querySelector(".card__state").textContent, "Not sent");
  list.setRefusalSource(() => {
    throw new Error("sync is gone");
  });
  assert.equal(list.cardBadges(only.id).length, 2);
  assert.equal(list.clearCardBadge(only.id, "ANCHOR_LOST"), true);
  assert.equal(list.clearCardBadge(only.id, "ANCHOR_LOST"), false);
});

test("an agent's question is loud, any other answer is not, and null takes it away", () => {
  const { list } = world();
  const only = item(1);
  list.upsertCard(only);
  list.setAgentMessage(only.id, { status: "question", agent: "claude", text: "Which heading?" });
  assert.equal(list.getCard(only.id).agentMessage.loud, true);
  list.setAgentMessage(only.id, { status: "handled" });
  assert.deepEqual([list.getCard(only.id).agentMessage.loud, list.getCard(only.id).agentMessage.agent], [false, "agent"]);
  list.setAgentMessage(only.id, null);
  assert.equal(list.getCard(only.id).agentMessage, null);
  list.setCardNotice(only.id, "Kept.");
  assert.equal(list.getCard(only.id).notice, "Kept.");
});

test("folding a tab writes the settings once, folds that tab alone and tells of each card, the last one last", () => {
  const { list, heard, state } = world();
  const items = [item(1), item(2), item(3)];
  const done = item(4, { state: "handled" });
  [...items, done].forEach((each) => list.upsertCard(each));
  list.setCardCollapsed(items[1].id, true);
  assert.equal(state.writes, 1);
  heard.length = 0;
  assert.deepEqual(list.setCardsCollapsed("active", true), [items[0].id, items[2].id]);
  assert.equal(state.writes, 2);
  assert.deepEqual(heard, ["folded " + items[0].id + " true more", "folded " + items[2].id + " true"]);
  assert.equal(list.isCardCollapsed(done.id), false);
  assert.deepEqual(list.collapsedCardIds().slice().sort(), items.map((each) => each.id).sort());
  assert.deepEqual(list.setCardsCollapsed("active", true), []);
  assert.equal(state.writes, 2, "nothing to fold, nothing written");
  assert.equal(list.cardNode(items[0].id).getAttribute("data-lahe-collapsed"), "true");
});

test("choosing Mark as done calls out once, and not when the card can no longer be closed", () => {
  const { page, list, heard, state } = world();
  state.closes = true;
  const only = item(1);
  list.upsertCard(only);
  const node = list.cardNode(only.id);
  const press = () => {
    page.press(node.querySelector(".card__state"));
    page.press(node.querySelector(".menuitem"));
  };
  press();
  assert.deepEqual(heard.filter((each) => each.startsWith("close")), ["close " + only.id]);
  page.press(node.querySelector(".card__state"));
  state.closes = false;
  page.press(node.querySelector(".menuitem"));
  assert.equal(heard.filter((each) => each.startsWith("close")).length, 1);
  list.redraw();
  assert.equal(node.querySelector(".card__state").getAttribute("role"), null);
});

test("the counts kept as cards change are the counts a plain look gives, over a thousand random steps", () => {
  let seed = 11;
  const random = (below) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  const { list, order } = world();
  const items = new Map();
  for (let step = 0; step < 1000; step += 1) {
    const id = "itm_r" + random(40);
    const state = record.STATES[random(4)];
    if (random(10) === 0) {
      if (list.removeCard(id)) items.delete(id);
    } else if (random(4) === 0 && items.has(id)) {
      items.set(id, { ...items.get(id), state });
      list.setCardState(id, state);
    } else {
      const next = item(random(500), { id, state, kind: random(3) ? "comment" : "edit", before: "a", after: random(2) ? "a" : "b" });
      items.set(id, next);
      list.upsertCard(next);
    }
    const all = [...items.values()];
    const loud = all.filter((each) => !(each.kind === "edit" && each.state === "draft" && each.after === "a"));
    const inDone = (each) => each.state === "handled";
    assert.deepEqual(
      list.tally(),
      {
        active: loud.filter((each) => !inDone(each)).length,
        done: loud.filter(inDone).length,
        open: loud.filter((each) => !inDone(each)).length,
        total: all.length
      },
      "step " + step
    );
    assert.equal(list.countFor("done"), list.tally().done);
    assert.equal(order("active").length + order("done").length, all.length);
  }
});

test("with no frame every call works on the facts and hands back no nodes", () => {
  const { list, page } = world({ headless: true });
  const only = item(1);
  const handle = list.upsertCard(only);
  assert.deepEqual([handle.id, handle.node, handle.body, handle.holdsFocus()], [only.id, null, null, false]);
  list.attachCardNode(only.id, page.element("div"));
  list.setCardNotice(only.id, "Kept.");
  list.focusLeft();
  list.paneShown();
  assert.deepEqual([list.getCard(only.id).notice, list.getCard(only.id).pane, list.focusedCardId()], ["Kept.", "active", null]);
  assert.equal(list.paneForItem(only), "active");
});

test("the card with the focus is found from the focused element", () => {
  const { page, list } = world();
  const items = [item(1), item(2)];
  items.forEach((each) => list.upsertCard(each));
  field(page, list, items[1].id);
  assert.equal(list.focusedCardId(), items[1].id);
  assert.deepEqual([list.holdsFocus(items[1].id), list.holdsFocus(items[0].id)], [true, false]);
});

test("a passage is measured again when the rail's width changed, and by no refresh", () => {
  const { page, list } = world();
  const only = item(1, { context: { quote: "a long passage" } });
  list.upsertCard(only);
  const quote = list.cardNode(only.id).querySelector(".card__quote");
  Object.assign(quote, { scrollHeight: 36, clientHeight: 36 });
  page.frame();
  assert.equal(quote.getAttribute("data-lahe-more"), null);
  quote.scrollHeight = 80;
  list.upsertCard({ ...only });
  assert.equal(page.frames.length, 0);
  list.widthChanged();
  page.frame();
  assert.equal(quote.getAttribute("data-lahe-more"), "true");
});

test("taking the rail down leaves nothing listening on the page", () => {
  const { page, list } = world();
  list.upsertCard(item(1));
  const before = page.document.handlers;
  assert.ok((before.pointerup || []).length > 0);
  list.unmount();
  assert.deepEqual(Object.values(page.document.handlers).flat(), []);
});
