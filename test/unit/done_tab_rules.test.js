// read-when: Changing how the Done tab calls the rules in src/browser/review-layer/rail/tabs/, or when a refresh or a batch of answers costs more than it should.
// not-for: The rules themselves; see test/unit/browser/review-layer/rail/tabs/.

// The Done tab with a real store and a real rail that has no document. Every
// call to the rail and to storage is written down, so work can be counted.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const storeModule = require("../../src/browser/review-layer/storage/store.ts");
const overlay = Object.assign({}, require("../../src/browser/review-layer/rail/rail.ts"), require("../../src/browser/review-layer/rail/rail-names.ts"));
const tabDone = require("../../src/browser/review-layer/rail/tabs/done.ts");
const { forgetPageLife } = require("../../src/browser/review-layer/rail/tabs/reply-toasts.ts");
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/page-check.ts"));
const { createFixtures } = require("../support/data/record-fixtures.ts");

const REVIEW = "done-tab-rules";
const AT = "2026-08-19T10:00:00.000Z";
const ITEM_KEYS = "lahe.item.v2:";
const MARKS_KEY = "lahe.seenreplies.v1:";
const fx = createFixtures({ seed: "done-rules" });

function storage() {
  const values = new Map();
  const made = {
    writes: [],
    reads: [],
    refuse: () => false,
    getItem: (key) => {
      made.reads.push(key);
      return values.has(key) ? values.get(key) : null;
    },
    setItem: (key, value) => {
      if (made.refuse(key)) throw new Error("The quota has been exceeded.");
      made.writes.push(key);
      values.set(key, String(value));
    },
    removeItem: (key) => values.delete(key),
    key: (index) => [...values.keys()][index] || null,
    get length() {
      return values.size;
    }
  };
  return made;
}

/** The rail, with a note of every call that names a card. */
function watched(rail, calls) {
  return new Proxy(rail, {
    get(target, name) {
      const member = target[name];
      if (typeof member !== "function") return member;
      return (...args) => {
        const id = args[0] && typeof args[0] === "object" ? args[0].id : args[0];
        if (typeof id === "string" && id.startsWith("itm_")) calls.push([name, id]);
        return member.apply(target, args);
      };
    }
  });
}

function setup(items, options) {
  const opts = options || {};
  forgetPageLife(REVIEW);
  const backing = storage();
  const store = storeModule.createStore({ backing: backing });
  (items || []).forEach((item) => store.write(REVIEW, item));
  const rail = overlay.createRail({ store: store, reviewId: REVIEW });
  rail.collapse(true);
  (items || []).forEach((item) => rail.upsertCard(item));
  const calls = [];
  const listeners = new Set();
  const comments = {
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
  const world = {
    backing,
    store,
    rail,
    calls,
    listeners,
    tell: (item, event) => listeners.forEach((listener) => listener(item, event)),
    tab: () => {
      const done = tabDone.createDoneTab(
        Object.assign({ store: store, allStore: store, reviewId: REVIEW, overlay: watched(rail, calls), comments: comments, document: null }, opts)
      );
      done.mount();
      return done;
    }
  };
  world.done = world.tab();
  return world;
}

function comment(overrides) {
  return fx.comment(Object.assign({ state: record.STATE.READY }, overrides || {}));
}

function reply(overrides) {
  return Object.assign({ status: "handled", agent: "claude", text: "Made it, but in another slide.", user_needs_to_see_reply: true }, overrides || {});
}

const STATE_AFTER = { handled: "handled", not_handled: "not_handled", question: "ready" };

function answerTo(item, words, ts) {
  const said = reply(words);
  return { event: "reply.folded", item: item.id, rev: item.rev, ts: ts || AT, accepted: true, state: STATE_AFTER[said.status], reply: said };
}

const nextTask = () => new Promise((resolve) => setImmediate(resolve));

// --- what it costs ---------------------------------------------------------------

test("a refresh with nothing changed calls the rail for no card, reads the list once and writes nothing", () => {
  for (const size of [100, 1000]) {
    const items = Array.from({ length: size }, (_, n) =>
      n % 2 ? comment() : comment({ state: record.STATE.HANDLED, reply: Object.assign(reply({ user_needs_to_see_reply: false }), { files: [], reason: null, at: AT }) })
    );
    const world = setup(items);
    world.calls.length = 0;
    world.backing.writes.length = 0;
    let lists = 0;
    const read = world.store.read;
    world.store.read = (id) => {
      lists += 1;
      return read(id);
    };
    world.done.refresh();
    assert.deepEqual([...new Set(world.calls.map((call) => call[0]))], ["cardNode"], "asking for the node is how a card made again is noticed");
    assert.equal(world.calls.length, size, "one look at each card");
    assert.equal(lists, 1);
    assert.deepEqual(world.backing.writes, []);
  }
});

test("folding or opening a whole tab reads the list once and writes the marks once, and reads what it opened", () => {
  for (const size of [10, 200]) {
    const answered = () => comment({ state: record.STATE.HANDLED, reply: Object.assign(reply(), { files: [], reason: null, at: AT }) });
    const world = setup(Array.from({ length: size }, answered));
    const count = (folded) => {
      let lists = 0;
      const read = world.store.read;
      world.store.read = (id) => {
        lists += 1;
        return read(id);
      };
      world.backing.writes.length = 0;
      const changed = world.rail.setCardsCollapsed(overlay.TAB.DONE, folded);
      world.store.read = read;
      return { changed: changed.length, lists, marks: world.backing.writes.filter((key) => key.startsWith(MARKS_KEY)).length };
    };
    assert.deepEqual(count(true), { changed: size, lists: 1, marks: 0 });
    assert.equal(world.done.unseenIds().length, size, "a folded card is not read");
    assert.deepEqual(count(false), { changed: size, lists: 1, marks: 1 });
    assert.deepEqual(world.done.unseenIds(), []);
  }
});

test("one changed record is the only card the rail is called for", () => {
  const items = Array.from({ length: 200 }, () => comment());
  const world = setup(items);
  world.calls.length = 0;
  world.done.applyReplies([answerTo(items[7])]);
  const others = world.calls.filter((call) => call[1] !== items[7].id && call[0] !== "cardNode");
  assert.deepEqual(others, []);
  assert.equal(world.calls.filter((call) => call[0] === "upsertCard").length, 1);
});

test("a batch reads the marks once, writes them once and writes each changed record once", () => {
  for (const size of [10, 200]) {
    const items = Array.from({ length: size }, () => comment());
    const world = setup(items);
    world.backing.writes.length = 0;
    world.backing.reads.length = 0;
    world.done.applyReplies(items.map((item) => answerTo(item, { user_needs_to_see_reply: false })));
    const marks = (keys) => keys.filter((key) => key.startsWith(MARKS_KEY)).length;
    assert.equal(marks(world.backing.reads), 1);
    assert.equal(marks(world.backing.writes), 1);
    assert.equal(world.backing.writes.filter((key) => key.startsWith(ITEM_KEYS)).length, size);
  }
});

test("answers the page already holds write nothing and draw nothing", () => {
  const items = Array.from({ length: 50 }, () => comment());
  const world = setup(items);
  const backlog = items.map((item) => answerTo(item));
  world.done.applyReplies(backlog);
  const toasts = world.rail.toastInfo().count;
  world.backing.writes.length = 0;
  world.calls.length = 0;
  assert.deepEqual(world.done.applyReplies(backlog), []);
  assert.deepEqual(world.backing.writes, []);
  assert.deepEqual([...new Set(world.calls.map((call) => call[0]))], ["cardNode"]);
  assert.equal(world.rail.toastInfo().count, toasts);
});

// --- nothing stops an answer --------------------------------------------------------

test("an event that cannot be read does not stop the ones after it", () => {
  const item = comment();
  const world = setup([item]);
  const applied = world.done.applyReplies([null, { event: "reply.folded", item: item.id }, { event: "reply.folded", item: item.id, rev: 1, reply: { status: "?" } }, answerTo(item)]);
  assert.deepEqual(applied.map((one) => one.kind), ["folded"]);
  assert.equal(world.store.readItem(REVIEW, item.id).state, "handled");
});

test("a full storage loses no answer: all are shown, the reviewer is told why, and each is written when there is room", () => {
  const items = [comment(), comment(), comment()];
  const world = setup(items);
  world.backing.refuse = (key) => key.startsWith(ITEM_KEYS) && key.endsWith(items[0].id);
  const applied = world.done.applyReplies(items.map((item) => answerTo(item)));
  assert.deepEqual(applied.map((one) => [one.kind, one.toast]), [["folded", true], ["folded", true], ["folded", true]]);
  items.forEach((item) => {
    assert.equal(world.rail.getCard(item.id).state, "handled");
    assert.equal(world.rail.getCard(item.id).agentMessage.text, "Made it, but in another slide.");
  });
  assert.equal(world.store.readItem(REVIEW, items[0].id).state, "ready");
  assert.equal(world.store.readItem(REVIEW, items[1].id).state, "handled");
  assert.deepEqual(world.rail.failures.list().map((chip) => chip.code), ["STORAGE_QUOTA"]);

  world.backing.refuse = () => false;
  world.done.refresh();
  assert.equal(world.store.readItem(REVIEW, items[0].id).reply.text, "Made it, but in another slide.");
});

test("an answer storage refused outlives a remount, and its card is put right when another tab drew over it", () => {
  const item = comment();
  const world = setup([item]);
  world.backing.refuse = (key) => key.startsWith(ITEM_KEYS);
  world.done.applyReplies([answerTo(item)]);
  world.rail.upsertCard(item);
  world.done.refresh();
  assert.equal(world.rail.getCard(item.id).state, "handled");
  world.done.unmount();
  const after = world.tab();
  assert.equal(world.rail.getCard(item.id).state, "handled");
  world.backing.refuse = () => false;
  after.refresh();
  assert.equal(world.store.readItem(REVIEW, item.id).state, "handled");
});

test("a follow-up whose record storage refused is shown as sent, and a second press sends nothing", () => {
  const item = comment();
  const world = setup([item]);
  world.done.applyReplies([answerTo(item, { status: "not_handled", reason: "Need a source" })]);
  world.backing.refuse = (key) => key.startsWith(ITEM_KEYS);
  const queued = world.store.pendingEvents(REVIEW).length;
  world.done.followUp(item.id, "Use docs/source.md.");
  world.done.followUp(item.id, "Use docs/source.md.");
  assert.equal(world.store.pendingEvents(REVIEW).length, queued + 1);
  const card = world.rail.getCard(item.id);
  assert.equal(card.state, "ready");
  assert.equal(card.agentMessage, null);
  assert.equal(card.notice, "Follow-up sent. It is back in front of the agent.");
});

test("a tool round's card still says Done after the Active tab drew it as open", () => {
  const item = comment();
  let rail = null;
  const world = setup([item], { onContinued: (next) => rail && rail.setCardState(next.id, "ready") });
  rail = world.rail;
  world.done.applyReplies([answerTo(item)]);
  world.done.reopen(item.id, { note: record.PAGE_CHECK_STAMP_NOTE, notice: null, tool: "page_check_stamp", pageCheck: true });
  assert.equal(world.rail.getCard(item.id).state, "handled");
  world.rail.setCardState(item.id, "ready");
  world.done.refresh();
  assert.equal(world.rail.getCard(item.id).state, "handled");
});

// --- an answer that waits for a rewording to end -----------------------------------------

function rewording() {
  const item = comment();
  const world = setup([item]);
  world.store.write(REVIEW, Object.assign({}, item, { state: "draft", note: "half a sent" }));
  world.done.applyReplies([answerTo(item)]);
  return { item, world };
}

for (const event of ["ready", "reworded", "closed"]) {
  test("a waiting answer is applied after the task in which the rewording ends (" + event + ")", async () => {
    const { item, world } = rewording();
    world.store.write(REVIEW, item);
    world.tell(item, event);
    assert.equal(world.store.readItem(REVIEW, item.id).state, "ready", "not inside the telling: the record is still to be posted");
    world.rail.upsertCard(item);
    await nextTask();
    assert.equal(world.store.readItem(REVIEW, item.id).state, "handled");
    assert.equal(world.rail.getCard(item.id).state, "handled");
    assert.equal(world.rail.toastInfo().count, 1);
  });
}

test("a waiting answer stays while the reviewer types, and outlives a remount and a page of the review that is left", () => {
  const { item, world } = rewording();
  world.tell(world.store.readItem(REVIEW, item.id), "typed");
  world.done.refresh();
  assert.equal(world.store.readItem(REVIEW, item.id).note, "half a sent");

  const readItem = world.store.readItem;
  const read = world.store.read;
  world.store.readItem = () => null;
  world.store.read = () => [];
  world.done.unmount();
  world.done = tabDone.createDoneTab({ store: world.store, allStore: { read, readItem }, reviewId: REVIEW, overlay: world.rail, document: null });
  world.done.mount();
  world.store.readItem = readItem;
  world.store.read = read;
  world.store.write(REVIEW, item);
  world.done.refresh();
  assert.equal(world.store.readItem(REVIEW, item.id).state, "handled");
});

test("a waiting answer to words that were sent at a new revision is said once", () => {
  const { item, world } = rewording();
  world.store.write(REVIEW, Object.assign(record.bumpRev(item, { note: "the whole sentence" }), { state: "ready" }));
  world.done.refresh();
  assert.match(world.rail.getCard(item.id).notice, /^claude answered an older version of this/);
  world.rail.setCardNotice(item.id, null);
  world.done.refresh();
  assert.equal(world.rail.getCard(item.id).notice, null);
  assert.equal(world.store.readItem(REVIEW, item.id).note, "the whole sentence");
});

// --- read-only, presenting -----------------------------------------------------------------

test("answers that came while the window was read-only are told when it may write again, and it marked none read", () => {
  let readOnly = true;
  const item = comment();
  const world = setup([item], { isReadOnly: () => readOnly });
  world.rail.selectTab("done");
  world.rail.collapse(false);
  world.backing.writes.length = 0;
  world.done.applyReplies([answerTo(item)]);
  assert.equal(world.rail.toastInfo().count, 0);
  assert.deepEqual(world.done.unseenIds(), [item.id]);
  assert.deepEqual(world.backing.writes.filter((key) => key.startsWith(MARKS_KEY)), []);
  world.rail.collapse(true);
  readOnly = false;
  world.done.setReadOnly();
  assert.deepEqual(world.rail.toastInfo().toasts.map((toast) => toast.text), ["Made it, but in another slide."]);
});

test("an answer that lands during a presentation is not read, though the rail stood open on its tab", () => {
  let hidden = true;
  const item = comment();
  const world = setup([item], { isHidden: () => hidden });
  world.rail.selectTab("done");
  world.rail.collapse(false);
  world.done.applyReplies([answerTo(item)]);
  assert.deepEqual(world.done.unseenIds(), [item.id]);
  world.rail.collapse(true);
  hidden = false;
  world.done.toastWaiting();
  assert.equal(world.rail.toastInfo().count, 1);
});

test("a line on a card that its record asks for is put back at the next refresh, and any other line is left", () => {
  const closed = Object.assign(comment({ state: record.STATE.HANDLED }), { closed_by: "reviewer", closed_at: AT });
  const open = comment();
  const world = setup([closed, open]);
  world.rail.setCardNotice(closed.id, "something else");
  world.rail.setCardNotice(open.id, "something else");
  world.done.refresh();
  assert.equal(world.rail.getCard(closed.id).notice, "You marked this done.");
  assert.equal(world.rail.getCard(open.id).notice, "something else");
});
