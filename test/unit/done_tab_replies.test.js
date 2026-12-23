// read-when: Changing how an agent's reply is applied, refused or folded into the reviewer's own records in the Done tab, or when its tests fail.

// What a folded reply does to the reviewer's own records, headless.
//
// Owner: 3A. The DOM half of the Done tab (the rows, the question treatment,
// the chip) is a browser test, because a rail asserted in a fake DOM proves
// nothing about what the reviewer sees. What is asserted here is the decision
// layer: which replies are applied, which are refused, and what the store holds
// afterwards.
//
// The rail here is a real overlay with no document, which is the shape 1B built
// for exactly this: every card call is real and draws nothing.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const storeModule = require("../../src/layer/store.js");
const overlay = require("../../src/layer/overlay.js");
const tabDone = require("../../src/layer/tab_done.js");
const record = require("../../src/shared/record.js");
const protocol = require("../../src/shared/protocol.js");
const failures = require("../../src/shared/failures.js");

const REVIEW = "done-tab-review";

function setup(options) {
  const opts = options || {};
  const store = storeModule.createStore({ storage: null });
  const rail = overlay.createRail({ store: store, reviewId: REVIEW });
  const done = tabDone.createDoneTab({
    store: store,
    reviewId: REVIEW,
    overlay: rail,
    document: null,
    isReadOnly: opts.isReadOnly
  });
  done.mount();
  return { store, rail, done };
}

function readyItem(overrides) {
  return record.newItem(
    Object.assign(
      {
        kind: record.KIND.COMMENT,
        state: record.STATE.READY,
        note: "shorten this heading",
        page_origin: "http://127.0.0.1:4321",
        page_path: "/"
      },
      overrides || {}
    )
  );
}

/** A routine confirmation: handled, and the agent did not flag it. */
function plainReply() {
  return { status: "handled", agent: "claude", at: "2026-08-19T10:00:00.000Z" };
}

/**
 * The same reply, flagged as something the reviewer should read, WITH the words
 * that make the flag mean anything. A flag over an empty reply does not count,
 * which is its own test below, so the shared fixture carries real text.
 */
function flaggedReply() {
  return Object.assign(plainReply(), {
    user_needs_to_see_reply: true,
    text: "Made it, but in the Solution slide rather than the one you pointed at."
  });
}

/** A fold whose reply the agent flagged, which is what the badge counts. */
function flaggedFoldEvent(item, extra) {
  return foldEvent(item, {
    payload: Object.assign(
      {
        accepted: true,
        state: record.STATE.HANDLED,
        file: "replies-claude.jsonl",
        reply: {
          status: "handled",
          agent: "claude",
          files: [],
          user_needs_to_see_reply: true,
          text: "Made it, but in the Solution slide rather than the one you pointed at."
        }
      },
      extra || {}
    )
  });
}

/** A question: the reply needs the reviewer, and the item stays outstanding. */
function questionFoldEvent(item, text) {
  return foldEvent(item, {
    payload: {
      accepted: true,
      state: record.STATE.READY,
      file: "replies-claude.jsonl",
      reply: { status: "question", agent: "claude", text: text || "which heading do you mean?" }
    }
  });
}

/** A refusal: also unfinished, also on the card where the unfinished work is. */
function refusalFoldEvent(item) {
  return foldEvent(item, {
    payload: {
      accepted: true,
      state: record.STATE.NOT_HANDLED,
      file: "replies-claude.jsonl",
      reply: { status: "not_handled", agent: "claude", reason: "no such file" }
    }
  });
}

function foldEvent(item, fields) {
  return protocol.newEvent(
    Object.assign(
      {
        event: protocol.EVENT.REPLY_FOLDED,
        event_id: record.randomId("evt"),
        review: REVIEW,
        item: item[record.FIELD.ID],
        rev: item[record.FIELD.REV],
        payload: {
          accepted: true,
          state: record.STATE.HANDLED,
          file: "replies-claude.jsonl",
          reply: { status: "handled", agent: "claude", reason: null, text: null, files: [] }
        }
      },
      fields || {}
    )
  );
}

test("a handled reply retires the item in this browser's own storage", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);

  const applied = done.applyReplies([foldEvent(item)]);
  assert.equal(applied[0].kind, "folded");

  const stored = store.readItem(REVIEW, item.id);
  assert.equal(stored.state, record.STATE.HANDLED);
  assert.equal(stored.reply.agent, "claude");
  assert.equal(rail.getCard(item.id).state, record.STATE.HANDLED);
  assert.equal(rail.getCard(item.id).pane, overlay.TAB.DONE, "and it moved to the Done tab");
});

test("a reply the helper refused leaves the item outstanding and says so on the card", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);

  const refused = foldEvent(item, {
    payload: {
      accepted: false,
      state: record.STATE.READY,
      refusal: "reply names rev 1 but the item is at rev 2",
      file: "replies-claude.jsonl",
      reply: { status: "handled", agent: "claude" }
    }
  });

  const applied = done.applyReplies([refused]);
  assert.equal(applied[0].kind, "refused");
  assert.equal(store.readItem(REVIEW, item.id).state, record.STATE.READY);
  assert.equal(store.readItem(REVIEW, item.id).reply, null);
  assert.match(rail.getCard(item.id).notice, /claude answered an older version/);
});

test("a reply that named the revision this browser has already moved past is refused here too", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem({ kind: record.KIND.EDIT, before: "a", after: "b" }));
  rail.upsertCard(item);

  // The reviewer rewords with the helper down: rev 2 lives in this browser and
  // nowhere else. The fold that comes back on reconnect named rev 1, and it
  // looked current to the helper at the moment it folded.
  const reworded = store.write(REVIEW, record.bumpRev(item, { after: "b, and say when" }));
  assert.equal(reworded.rev, 2);

  const applied = done.applyReplies([foldEvent(item, { payload: { accepted: true, state: record.STATE.HANDLED, file: "replies.jsonl", reply: { status: "handled", agent: "claude" } } })]);
  assert.equal(applied[0].kind, "refused");
  assert.equal(store.readItem(REVIEW, item.id).state, record.STATE.READY, "the rewording stays outstanding");
  assert.equal(store.readItem(REVIEW, item.id).rev, 2);
});

test("a question leaves the item ready, carries the agent's name, and is not markup", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);

  done.applyReplies([
    foldEvent(item, {
      payload: {
        accepted: true,
        state: record.STATE.READY,
        file: "replies-claude.jsonl",
        reply: { status: "question", agent: "claude", text: "<b>which</b> heading do you mean?" }
      }
    })
  ]);

  const stored = store.readItem(REVIEW, item.id);
  assert.equal(stored.state, record.STATE.READY, "a question is not a state change");
  assert.equal(stored.reply.status, "question");
  assert.equal(stored.reply.text, "<b>which</b> heading do you mean?", "carried whole, as text");
  // The question does not also ride the rail's quiet agent-message carrier:
  // one card, one place the question is said, and that place is the loud one.
  assert.equal(rail.getCard(item.id).agentMessage, null);
});

test("an agent with no name in its reply is called agent", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([
    foldEvent(item, {
      payload: { accepted: true, state: record.STATE.NOT_HANDLED, file: "replies.jsonl", reply: { status: "not_handled", reason: "no such file" } }
    })
  ]);
  assert.equal(rail.getCard(item.id).agentMessage.agent, "agent");
  assert.equal(store.readItem(REVIEW, item.id).state, record.STATE.NOT_HANDLED);
});

test("a malformed line becomes a dismissible chip naming the file and the line", () => {
  const { rail, done } = setup();
  done.applyReplies([
    protocol.newEvent({
      event: protocol.EVENT.REPLY_REJECTED,
      event_id: "evt_rejected_1",
      review: REVIEW,
      payload: { file: "replies-claude.jsonl", line: 7, reason: "not JSON: Unexpected token n" }
    })
  ]);

  const chips = rail.failures.list();
  assert.equal(chips.length, 1);
  assert.equal(chips[0].code, "REPLY_LINE_MALFORMED");
  assert.match(chips[0].detail, /replies-claude\.jsonl line 7/);

  rail.failures.dismiss("REPLY_LINE_MALFORMED");
  done.applyReplies([
    protocol.newEvent({
      event: protocol.EVENT.REPLY_REJECTED,
      event_id: "evt_rejected_2",
      review: REVIEW,
      payload: { file: "replies-claude.jsonl", line: 8, reason: "not JSON" }
    })
  ]);
  assert.equal(rail.failures.count(), 0, "dismissed stays dismissed");
});

// ---------------------------------------------------------------------------
// The lost anchor and the handled reply, which used to contradict each other
// ---------------------------------------------------------------------------
//
// The agent's fix rewrote the passage the item pointed at, the page reloaded,
// replay could not re-anchor the record and stamped it lost, and then the reply
// folded. The card said "I made the change" over "this could not be matched to
// this version of the page" (reported live on 2026-08-18).

/** An item already carrying replay's lost stamp, with the badge on its card. */
function lostItem(store, rail, overrides) {
  const item = store.write(REVIEW, readyItem(overrides));
  const stamped = Object.assign({}, item);
  stamped.region = Object.assign({}, item.region, {
    lost: { code: "ANCHOR_NO_TEXT_MATCH", reason: "this feedback could not be safely matched", at: "2026-08-19T09:00:00.000Z" }
  });
  store.write(REVIEW, stamped);
  rail.upsertCard(stamped);
  rail.setCardBadge(stamped.id, failures.failure("ANCHOR_NO_TEXT_MATCH"));
  return stamped;
}

function anchorBadgeCodes(rail, id) {
  return rail.cardBadges(id)
    .map(function (badge) {
      return badge.code;
    })
    .filter(function (code) {
      return failures.ANCHOR_FAILURE_CODES.indexOf(code) !== -1;
    });
}

test("a handled fold clears the lost-anchor badge and the stamp behind it", () => {
  const { store, rail, done } = setup();
  const item = lostItem(store, rail);
  assert.deepEqual(anchorBadgeCodes(rail, item.id), ["ANCHOR_NO_TEXT_MATCH"], "the badge is there to begin with");

  done.applyReplies([foldEvent(item)]);

  assert.deepEqual(anchorBadgeCodes(rail, item.id), [], "the card no longer contradicts the reply");
  assert.equal(store.readItem(REVIEW, item.id).region.lost, null, "and review.json stops calling a finished item's region lost");
});

test("a not_handled fold keeps the lost-anchor badge: the work is still open", () => {
  const { store, rail, done } = setup();
  const item = lostItem(store, rail);

  done.applyReplies([refusalFoldEvent(item)]);

  assert.deepEqual(anchorBadgeCodes(rail, item.id), ["ANCHOR_NO_TEXT_MATCH"]);
  assert.equal(store.readItem(REVIEW, item.id).region.lost.code, "ANCHOR_NO_TEXT_MATCH");
});

test("a question fold keeps the lost-anchor badge too", () => {
  const { store, rail, done } = setup();
  const item = lostItem(store, rail);

  done.applyReplies([questionFoldEvent(item)]);

  assert.deepEqual(anchorBadgeCodes(rail, item.id), ["ANCHOR_NO_TEXT_MATCH"]);
  assert.equal(store.readItem(REVIEW, item.id).region.lost.code, "ANCHOR_NO_TEXT_MATCH");
});

test("reopening a handled item leaves the anchor to be judged again from scratch", () => {
  const { store, rail, done } = setup();
  const item = lostItem(store, rail);
  done.applyReplies([foldEvent(item)]);

  const reopened = done.reopen(item.id);

  assert.equal(reopened.state, record.STATE.READY, "it is ordinary outstanding work again");
  assert.equal(reopened.region.lost, null, "carrying no verdict from the round that just closed");
  assert.equal(store.readItem(REVIEW, item.id).region.lost, null);
});

test("reopening a handled issue archives its answer and queues ordinary ready work", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([foldEvent(item)]);
  assert.equal(store.readItem(REVIEW, item.id).state, record.STATE.HANDLED);

  const queuedBefore = store.pendingEvents(REVIEW).length;
  const reopened = done.reopen(item.id);

  assert.equal(reopened.state, record.STATE.READY);
  assert.equal(reopened.reply, null, "the answer the reviewer reopened past comes off the item");
  assert.equal(reopened.thread.length, 1, "the answer remains in completed history");
  assert.equal(reopened.thread[0].reviewer.note, item.note);
  assert.equal(reopened.thread[0].agent.status, "handled");
  assert.equal(store.readItem(REVIEW, item.id).state, record.STATE.READY);
  assert.equal(rail.getCard(item.id).pane, overlay.TAB.ACTIVE, "and it is back in the Active tab");

  const queued = store.pendingEvents(REVIEW);
  assert.equal(queued.length, queuedBefore + 1);
  assert.equal(queued[queued.length - 1].event, protocol.EVENT.ITEM_READY, "the new revision uses ordinary ready work");
  assert.equal(queued[queued.length - 1].item, item.id);
});

test("follow-up archives an answer, bumps once, and empty submission is a no-op", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([foldEvent(item, { payload: { accepted: true, state: record.STATE.NOT_HANDLED, reply: { status: "not_handled", agent: "codex", reason: "Need a source", files: [] } } })]);

  const beforeEvents = store.pendingEvents(REVIEW).length;
  const answered = store.readItem(REVIEW, item.id);
  assert.deepEqual(done.followUp(item.id, "   "), answered);
  assert.equal(store.pendingEvents(REVIEW).length, beforeEvents);

  const next = done.followUp(item.id, "Use docs/source.md.");
  assert.equal(next.rev, item.rev + 1);
  assert.equal(next.state, record.STATE.READY);
  assert.equal(next.note, "Use docs/source.md.");
  assert.equal(next.change, null);
  assert.equal(next.reply, null);
  assert.equal(next.thread[0].agent.reason, "Need a source");
  assert.equal(store.pendingEvents(REVIEW).at(-1).event, protocol.EVENT.ITEM_READY);

  const stale = done.applyReplies([foldEvent(item)]);
  assert.equal(stale[0].kind, "refused");
  assert.equal(store.readItem(REVIEW, item.id).state, record.STATE.READY);
});

test("a read-only window cannot continue or reopen an answered item", () => {
  let readOnly = false;
  const { store, rail, done } = setup({ isReadOnly: () => readOnly });
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([foldEvent(item)]);
  store.writeFollowupDraft(REVIEW, item.id, "keep this private draft");
  const before = store.readItem(REVIEW, item.id);
  const events = store.pendingEvents(REVIEW).length;

  readOnly = true;
  assert.deepEqual(done.followUp(item.id, "must not send"), before);
  assert.deepEqual(done.reopen(item.id), before);
  assert.deepEqual(store.readItem(REVIEW, item.id), before);
  assert.equal(store.readFollowupDraft(REVIEW, item.id), "keep this private draft");
  assert.equal(store.pendingEvents(REVIEW).length, events);
});

test("an outbox failure leaves the answered record and follow-up draft untouched", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([foldEvent(item)]);
  store.writeFollowupDraft(REVIEW, item.id, "durable draft");
  const answered = store.readItem(REVIEW, item.id);
  const queueEvent = store.queueEvent;
  store.queueEvent = () => {
    throw new Error("outbox full");
  };

  assert.throws(() => done.followUp(item.id, "durable draft"), /outbox full/);
  assert.deepEqual(store.readItem(REVIEW, item.id), answered);
  assert.equal(store.readFollowupDraft(REVIEW, item.id), "durable draft");
  store.queueEvent = queueEvent;
});

test("a record-write failure still leaves a recoverable full-record event queued", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([foldEvent(item)]);
  store.writeFollowupDraft(REVIEW, item.id, "queued even if the record write fails");
  const write = store.write;
  store.write = () => {
    throw new Error("record full");
  };

  assert.throws(() => done.followUp(item.id, "queued even if the record write fails"), /record full/);
  const queued = store.pendingEvents(REVIEW).at(-1);
  assert.equal(queued.event, protocol.EVENT.ITEM_READY);
  assert.equal(queued.record.rev, item.rev + 1);
  assert.equal(queued.record.note, "queued even if the record write fails");
  assert.equal(store.readFollowupDraft(REVIEW, item.id), "queued even if the record write fails");
  store.write = write;
});

test("a reply for an item this browser does not hold changes nothing", () => {
  const { store, done } = setup();
  const stranger = readyItem({ id: "itm_elsewhere" });
  const applied = done.applyReplies([foldEvent(stranger)]);
  assert.deepEqual(applied, []);
  assert.equal(store.read(REVIEW).length, 0);
});

test("NEW-1: reopening bumps the rev, so a stale same-rev fold cannot re-bury the reopened item", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);

  // The agent handles rev 1.
  done.applyReplies([foldEvent(item)]);
  assert.equal(store.readItem(REVIEW, item.id).state, record.STATE.HANDLED);

  // The reviewer reopens it. Reopen must move the rev on, the way a reword does,
  // so a reply that named the old rev can no longer apply to it.
  const reopened = done.reopen(item.id);
  assert.equal(reopened.state, record.STATE.READY);
  assert.ok(reopened.rev > item.rev, "reopen bumps the rev");

  // A duplicate or delayed fold, still naming the OLD rev, arrives. It must be
  // refused rather than sending the just-reopened item back to Done.
  const applied = done.applyReplies([foldEvent(item)]);
  assert.equal(applied[0].kind, "refused", "the stale fold is refused, not applied");
  assert.equal(
    store.readItem(REVIEW, item.id).state,
    record.STATE.READY,
    "the reopen survives the stale fold"
  );
});

// --- unseen replies -----------------------------------------------------------
//
// An agent's reply used to move the item to Done and say nothing at all. The
// rule under the badge is here; what the reviewer sees is a browser test.

test("unseenReplyIds counts an item whose flagged reply the reviewer has no mark for", () => {
  const item = readyItem({ id: "itm_a" });
  item.reply = flaggedReply();

  assert.deepEqual(tabDone.unseenReplyIds([item], {}), ["itm_a"]);
  assert.deepEqual(
    tabDone.unseenReplyIds([item], tabDone.seenMarksFor([item])),
    [],
    "and stops counting it once the reviewer has looked"
  );
});

test("unseenReplyIds ignores an item with no reply at all", () => {
  assert.deepEqual(tabDone.unseenReplyIds([readyItem({ id: "itm_b" })], {}), []);
});

test("a handled reply the agent did not flag is not something the reviewer has to read", () => {
  const item = readyItem({ id: "itm_routine" });
  item.reply = plainReply();
  assert.equal(tabDone.needsToSeeReply(item.reply), false);
  assert.deepEqual(
    tabDone.unseenReplyIds([item], {}),
    [],
    "carried this change into the source is not news"
  );
});

test("a question and a refusal count without the flag; the flag only decides a handled reply", () => {
  const asking = readyItem({ id: "itm_q" });
  asking.reply = { status: "question", agent: "claude", text: "which heading?", at: "2026-08-19T10:00:00.000Z" };
  const refused = readyItem({ id: "itm_n" });
  refused.reply = { status: "not_handled", agent: "claude", reason: "no such file", at: "2026-08-19T10:00:00.000Z" };

  assert.equal(tabDone.needsToSeeReply(asking.reply), true, "a question needs an answer");
  assert.equal(tabDone.needsToSeeReply(refused.reply), true, "a refusal needs its reason read");
  assert.deepEqual(tabDone.unseenReplyIds([asking, refused], {}), ["itm_q", "itm_n"]);

  // And the flag is the only thing that separates two handled replies.
  assert.equal(tabDone.needsToSeeReply(plainReply()), false);
  assert.equal(tabDone.needsToSeeReply(flaggedReply()), true);
});

test("a flag with nothing to read is not something to read", () => {
  // What Ken hit on 2026-09-04: a run of handled replies, every one flagged,
  // not one of them carrying a word. The badge sent him to a card that said
  // "claude handled this."
  const wordless = Object.assign(plainReply(), { user_needs_to_see_reply: true });
  assert.equal(tabDone.needsToSeeReply(wordless), false);
  assert.equal(
    tabDone.needsToSeeReply(Object.assign({}, wordless, { text: "   " })),
    false,
    "and whitespace is not words"
  );
  assert.equal(
    tabDone.needsToSeeReply(Object.assign({}, wordless, { reason: "moved it to the Solution slide" })),
    true,
    "reason carries the words just as well as text"
  );

  const item = readyItem({ id: "itm_wordless" });
  item.reply = wordless;
  assert.deepEqual(tabDone.unseenReplyIds([item], {}), [], "so it arrives already read");
});

test("a wordless question or refusal still counts: the status is the signal there", () => {
  const asking = { status: "question", agent: "claude", at: "2026-08-19T10:00:00.000Z" };
  const refused = { status: "not_handled", agent: "claude", at: "2026-08-19T10:00:00.000Z" };
  assert.equal(tabDone.needsToSeeReply(asking), true);
  assert.equal(
    tabDone.needsToSeeReply(refused),
    true,
    "swallowing a wordless refusal would leave the reviewer thinking the item was done"
  );
});

test("only the literal boolean true is a flag", () => {
  ["true", 1, {}, null, undefined].forEach((value) => {
    assert.equal(
      tabDone.needsToSeeReply(Object.assign(plainReply(), { user_needs_to_see_reply: value })),
      false,
      "a " + JSON.stringify(value) + " flag is not a flag"
    );
  });
});

test("a SECOND reply on the same item reads as unseen again", () => {
  const item = readyItem({ id: "itm_c" });
  item.reply = flaggedReply();
  const marks = tabDone.seenMarksFor([item]);
  assert.deepEqual(tabDone.unseenReplyIds([item], marks), []);

  // The reviewer reopened and the agent answered again: a later reply, on a
  // later revision. A boolean mark would have swallowed this one.
  const answered = Object.assign({}, item, {
    rev: item.rev + 1,
    reply: Object.assign(flaggedReply(), { at: "2026-08-19T11:30:00.000Z" })
  });
  assert.deepEqual(tabDone.unseenReplyIds([answered], marks), ["itm_c"]);
});

test("unseenByTab groups the unseen ids under the tab each card sits in", () => {
  const asking = readyItem({ id: "itm_ask" });
  asking.reply = { status: "question", agent: "claude", text: "which?", at: "2026-08-19T10:00:00.000Z" };
  const finished = readyItem({ id: "itm_fin", state: record.STATE.HANDLED });
  finished.reply = flaggedReply();

  assert.deepEqual(tabDone.unseenByTab([asking, finished], {}, overlay.paneForItem), {
    active: ["itm_ask"],
    done: ["itm_fin"]
  });
});

test("seenMarksFor keeps the marks it was not asked about, so reading one tab cannot un-read another", () => {
  const asking = readyItem({ id: "itm_ask" });
  asking.reply = { status: "question", agent: "claude", text: "which?", at: "2026-08-19T10:00:00.000Z" };
  const finished = readyItem({ id: "itm_fin", state: record.STATE.HANDLED });
  finished.reply = flaggedReply();

  const items = [asking, finished];
  const all = tabDone.seenMarksFor(items);
  const readActiveOnly = tabDone.seenMarksFor(items, {}, (item) => overlay.paneForItem(item) === overlay.TAB.ACTIVE);
  assert.deepEqual(Object.keys(readActiveOnly), ["itm_ask"]);

  // Now read Done, holding what Active already knew.
  const both = tabDone.seenMarksFor(items, readActiveOnly, (item) => overlay.paneForItem(item) === overlay.TAB.DONE);
  assert.deepEqual(both, all, "reading both tabs, one at a time, ends where reading everything ends");
});

test("seenMarksFor drops an item that no longer carries a reply, so the bucket cannot grow forever", () => {
  const answered = readyItem({ id: "itm_d" });
  answered.reply = plainReply();
  const marks = tabDone.seenMarksFor([answered, readyItem({ id: "itm_e" })]);
  assert.deepEqual(Object.keys(marks), ["itm_d"]);
});

test("a flagged fold while the reviewer is on another tab leaves an unseen reply, and the Done tab carries the count", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  assert.equal(rail.currentTab(), overlay.TAB.ACTIVE, "the reviewer is writing, not reading");

  done.applyReplies([flaggedFoldEvent(item)]);
  assert.deepEqual(done.unseenIds(), [item.id]);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 1);

  // Opening the tab IS the reading, and the mark is durable.
  rail.selectTab(overlay.TAB.DONE);
  assert.deepEqual(done.unseenIds(), []);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0);
  assert.equal(store.readSeenReplies(REVIEW)[item.id], tabDone.replyStamp(store.readItem(REVIEW, item.id)));
});

test("a fold that lands while the reviewer is already on Done is read on arrival", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  rail.selectTab(overlay.TAB.DONE);

  done.applyReplies([flaggedFoldEvent(item)]);
  assert.deepEqual(done.unseenIds(), [], "it arrived in front of them, so there is nothing to flag");
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0);
});

test("an unflagged handled reply never badges, and is marked seen the moment it folds", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  assert.equal(rail.currentTab(), overlay.TAB.ACTIVE, "the reviewer is not looking at Done");

  done.applyReplies([foldEvent(item)]);

  const stored = store.readItem(REVIEW, item.id);
  assert.equal(stored.state, record.STATE.HANDLED, "it still retires the item");
  assert.equal(stored.reply.user_needs_to_see_reply, false);
  assert.deepEqual(done.unseenIds(), [], "and it does not interrupt");
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0);
  assert.equal(
    store.readSeenReplies(REVIEW)[item.id],
    tabDone.replyStamp(stored),
    "it is recorded as read on arrival, so it can never surface as unread later"
  );
});

test("a question badges the tab its card is in, which is Active, not Done", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  // The reviewer is reading finished work, so the question lands out of sight.
  rail.selectTab(overlay.TAB.DONE);

  done.applyReplies([questionFoldEvent(item)]);

  assert.deepEqual(done.unseenIds(), [item.id]);
  assert.equal(
    rail.getCard(item.id).pane,
    overlay.TAB.ACTIVE,
    "a question leaves the work outstanding, so the card stays on the active side"
  );
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 1, "and the badge is where the card is");
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0, "Done is empty; sending the reviewer there was the bug");
});

test("a refusal badges Active too: it is unfinished work, and its card sits with the unfinished work", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  rail.selectTab(overlay.TAB.DONE);

  done.applyReplies([refusalFoldEvent(item)]);

  assert.deepEqual(done.unseenIds(), [item.id]);
  assert.equal(rail.getCard(item.id).pane, overlay.TAB.ACTIVE);
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 1);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0);
});

test("a question on a hand edit badges Active, which is where that card lives", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem({ kind: record.KIND.EDIT, before: "a", after: "b" }));
  rail.upsertCard(item);
  // Put away, so no tab is being read as the answer lands.
  rail.collapse(true);

  done.applyReplies([questionFoldEvent(item)]);

  assert.equal(rail.getCard(item.id).pane, overlay.TAB.ACTIVE);
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 1);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0);
});

test("a flagged handled reply badges Done, because handled is the one that really moves the card there", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);

  done.applyReplies([flaggedFoldEvent(item)]);

  assert.equal(rail.getCard(item.id).pane, overlay.TAB.DONE);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 1);
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 0);
});

test("opening Active clears Active's badge and leaves Done's standing", () => {
  const { store, rail, done } = setup();
  const asking = store.write(REVIEW, readyItem({ note: "which heading?" }));
  const finished = store.write(REVIEW, readyItem({ note: "shorten the lede" }));
  rail.upsertCard(asking);
  rail.upsertCard(finished);
  // Neither answer lands on the tab the reviewer is looking at.
  rail.collapse(true); // put away: no tab is being read as the answers land

  done.applyReplies([questionFoldEvent(asking), flaggedFoldEvent(finished)]);
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 1);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 1);

  rail.selectTab(overlay.TAB.ACTIVE);
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 0, "they read the question");
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 1, "and the answer in Done is still unread");
  assert.deepEqual(done.unseenIds(), [finished.id]);

  rail.selectTab(overlay.TAB.DONE);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0);
  assert.deepEqual(done.unseenIds(), []);
});

test("a card that moves tabs while unseen carries its badge with it", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  rail.collapse(true); // put away: no tab is being read as the answers land

  // The agent asks. The card is in Active, and so is the badge.
  done.applyReplies([questionFoldEvent(item)]);
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 1);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0);

  // The reviewer never opens Active. The agent works it out and folds the item
  // handled: the same unread reply, on a card that is now in Done.
  const asked = store.readItem(REVIEW, item.id);
  done.applyReplies([flaggedFoldEvent(asked)]);

  assert.deepEqual(done.unseenIds(), [item.id], "still unread; nothing here was read");
  assert.equal(rail.getCard(item.id).pane, overlay.TAB.DONE);
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 0, "the badge left the tab the card left");
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 1, "and arrived on the tab the card arrived on");
});

test("an unseen reply survives a reload: a fresh Done tab over the same storage still counts it", () => {
  const store = storeModule.createStore({ storage: null });
  const first = overlay.createRail({ store: store, reviewId: REVIEW });
  const firstDone = tabDone.createDoneTab({ store: store, reviewId: REVIEW, overlay: first, document: null });
  firstDone.mount();
  const item = store.write(REVIEW, readyItem());
  first.upsertCard(item);
  firstDone.applyReplies([flaggedFoldEvent(item)]);
  assert.deepEqual(firstDone.unseenIds(), [item.id]);

  // The reviewer reloads without ever opening Done. Same storage, new rail.
  const second = overlay.createRail({ store: store, reviewId: REVIEW });
  const secondDone = tabDone.createDoneTab({ store: store, reviewId: REVIEW, overlay: second, document: null });
  second.upsertCard(store.readItem(REVIEW, item.id));
  secondDone.mount();
  assert.deepEqual(secondDone.unseenIds(), [item.id], "unread stays unread across a reload");
  assert.equal(second.tabNewCount(overlay.TAB.DONE), 1);
});

// ---------------------------------------------------------------------------
// Fresh this visit: the badge and the card mark decay at different speeds
// ---------------------------------------------------------------------------
//
// The badge said four unread replies, the reviewer opened the tab, and every
// card looked the same: selecting the tab cleared the per-card mark at the very
// moment it was needed (reported live on 2026-08-18). The count still clears on
// arrival, and the cards that were unread when the reviewer got there keep the
// mark until they leave.

test("selecting the tab clears the count, and the cards that were unread report as fresh", () => {
  const { store, rail, done } = setup();
  const first = store.write(REVIEW, readyItem({ note: "shorten the lede" }));
  const second = store.write(REVIEW, readyItem({ note: "cut the second clause" }));
  rail.upsertCard(first);
  rail.upsertCard(second);

  done.applyReplies([flaggedFoldEvent(first), flaggedFoldEvent(second)]);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 2);

  rail.selectTab(overlay.TAB.DONE);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0, "the notification did its job");
  assert.deepEqual(done.unseenIds(), [], "and nothing is unread any more");
  assert.deepEqual(
    done.freshIds().sort(),
    [first.id, second.id].sort(),
    "but the reviewer can still tell WHICH two the badge meant"
  );
  assert.deepEqual(done.markedIds().sort(), [first.id, second.id].sort());
  assert.equal(done.freshTab(), overlay.TAB.DONE);
});

test("leaving the tab ends the visit, so the next one shows ordinary cards", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([flaggedFoldEvent(item)]);

  rail.selectTab(overlay.TAB.DONE);
  assert.deepEqual(done.freshIds(), [item.id]);

  rail.selectTab(overlay.TAB.ACTIVE);
  assert.deepEqual(done.freshIds(), [], "the visit is over");
  assert.deepEqual(done.markedIds(), [], "and the card carries nothing");

  rail.selectTab(overlay.TAB.DONE);
  assert.deepEqual(done.freshIds(), [], "coming back is an ordinary visit");
  assert.deepEqual(done.markedIds(), []);
});

test("collapsing the rail ends the visit too", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([flaggedFoldEvent(item)]);
  rail.selectTab(overlay.TAB.DONE);
  assert.deepEqual(done.freshIds(), [item.id]);

  rail.collapse(true);
  assert.deepEqual(done.freshIds(), [], "a rail that is not on screen is not being visited");
  assert.deepEqual(done.markedIds(), []);
  rail.collapse(false);
  assert.deepEqual(done.freshIds(), [], "opening it again is a new visit, with nothing new in it");
});

test("a remount starts a fresh visit with nothing fresh in it", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([flaggedFoldEvent(item)]);
  rail.selectTab(overlay.TAB.DONE);
  assert.deepEqual(done.freshIds(), [item.id]);

  done.unmount();
  assert.deepEqual(done.freshIds(), []);
  done.mount();
  assert.deepEqual(done.freshIds(), []);
  assert.deepEqual(done.markedIds(), []);
});

test("a reload after the reviewer read the tab shows nothing unread and nothing fresh", () => {
  const store = storeModule.createStore({ storage: null });
  const first = overlay.createRail({ store: store, reviewId: REVIEW });
  const firstDone = tabDone.createDoneTab({ store: store, reviewId: REVIEW, overlay: first, document: null });
  firstDone.mount();
  const item = store.write(REVIEW, readyItem());
  first.upsertCard(item);
  firstDone.applyReplies([flaggedFoldEvent(item)]);
  first.selectTab(overlay.TAB.DONE);
  assert.deepEqual(firstDone.freshIds(), [item.id]);

  // Same storage, new rail: the fresh set is session memory and never reached it.
  const second = overlay.createRail({ store: store, reviewId: REVIEW });
  const secondDone = tabDone.createDoneTab({ store: store, reviewId: REVIEW, overlay: second, document: null });
  second.upsertCard(store.readItem(REVIEW, item.id));
  secondDone.mount();

  assert.deepEqual(secondDone.unseenIds(), [], "reading it stuck");
  assert.deepEqual(secondDone.freshIds(), [], "and it is ordinary finished work now");
  assert.equal(second.tabNewCount(overlay.TAB.DONE), 0);
});

test("a reply that folds while the reviewer is on the tab is neither unseen nor fresh", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  rail.selectTab(overlay.TAB.DONE);

  done.applyReplies([flaggedFoldEvent(item)]);

  assert.deepEqual(done.unseenIds(), [], "it landed in front of them");
  assert.deepEqual(done.freshIds(), [], "so there is nothing to point out");
  assert.deepEqual(done.markedIds(), []);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0);
});

test("the fresh set is per tab: reading Active points out Active's cards, not Done's", () => {
  const { store, rail, done } = setup();
  const asking = store.write(REVIEW, readyItem({ note: "which heading?" }));
  const finished = store.write(REVIEW, readyItem({ note: "shorten the lede" }));
  rail.upsertCard(asking);
  rail.upsertCard(finished);
  rail.collapse(true); // put away: no tab is being read as the answers land

  done.applyReplies([questionFoldEvent(asking), flaggedFoldEvent(finished)]);

  rail.selectTab(overlay.TAB.ACTIVE);
  assert.deepEqual(done.freshIds(), [asking.id], "the question is the one they came to read");
  assert.deepEqual(done.unseenIds(), [finished.id], "and the answer in Done is still unread");
  assert.deepEqual(done.markedIds().sort(), [asking.id, finished.id].sort(), "both cards are pointed out, for different reasons");

  rail.selectTab(overlay.TAB.DONE);
  assert.deepEqual(done.freshIds(), [finished.id]);
  assert.deepEqual(done.unseenIds(), []);
  assert.deepEqual(done.markedIds(), [finished.id], "and the question they already read is ordinary again");
});

// ---------------------------------------------------------------------------
// The collapsed pill's jewel
// ---------------------------------------------------------------------------
//
// The badge lives on the Done tab, and the tab strip is not on screen while the
// rail is collapsed to its pill: that is where the reviewer actually works. The
// jewel puts the SAME number on the pill. These assert it is the same number,
// not a second tally; whether it is painted is a browser test (rail_pill_jewel).

test("the pill jewel carries the Done tab badge's own number", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  assert.equal(rail.pillNewCount(), 0, "nothing has been answered yet");

  done.applyReplies([flaggedFoldEvent(item)]);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 1);
  assert.equal(rail.pillNewCount(), 1, "one number, two places it shows");

  // Reading the replies clears both, because the jewel is a view of the badge.
  rail.selectTab(overlay.TAB.DONE);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0);
  assert.equal(rail.pillNewCount(), 0);
});

test("the jewel is the total across tabs, so a question in Active counts on the pill too", () => {
  const { store, rail, done } = setup();
  const asking = store.write(REVIEW, readyItem({ note: "which heading?" }));
  const finished = store.write(REVIEW, readyItem({ note: "shorten the lede" }));
  rail.upsertCard(asking);
  rail.upsertCard(finished);
  rail.collapse(true); // put away: no tab is being read as the answers land

  done.applyReplies([questionFoldEvent(asking), flaggedFoldEvent(finished)]);
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 1);
  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 1);
  assert.equal(rail.pillNewCount(), 2, "two things need the reviewer, in two tabs, on one jewel");

  rail.selectTab(overlay.TAB.ACTIVE);
  assert.equal(rail.pillNewCount(), 1, "reading one of them takes one off");
  rail.selectTab(overlay.TAB.DONE);
  assert.equal(rail.pillNewCount(), 0);
});

test("an unflagged handled reply leaves the pill jewel at zero, so nothing is drawn", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);

  done.applyReplies([foldEvent(item)]);

  assert.equal(rail.tabNewCount(overlay.TAB.DONE), 0);
  assert.equal(rail.pillNewCount(), 0, "zero is no jewel, not a jewel reading 0");
});

test("the jewel's count is the same collapsed or expanded: it is state, not a paint", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([flaggedFoldEvent(item)]);

  rail.collapse(true);
  assert.equal(rail.isCollapsed(), true);
  assert.equal(rail.pillNewCount(), 1);

  rail.collapse(false);
  assert.equal(rail.isCollapsed(), false);
  assert.equal(rail.pillNewCount(), 1, "still waiting to be read; only opening Done answers it");

  rail.selectTab(overlay.TAB.DONE);
  assert.equal(rail.pillNewCount(), 0);
});

// ---------------------------------------------------------------------------
// The shared card, and who is allowed to remove it
// ---------------------------------------------------------------------------
//
// One item is one card, and three tabs draw rows inside it. A tab finishing
// with its own row is not the card ending. The Active tab used to remove the
// card whenever its row went away, which deleted the handled reply the Done tab
// was showing the moment the reviewer closed the still-open comment box.

test("a tab releasing its row leaves the card alone when another pane owns it", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  assert.equal(rail.getCard(item.id).pane, overlay.TAB.ACTIVE);

  done.applyReplies([foldEvent(item)]);
  assert.equal(rail.getCard(item.id).pane, overlay.TAB.DONE, "the fold moved the card to Done");

  const removed = rail.releaseCard(item.id, overlay.TAB.ACTIVE);
  assert.equal(removed, false, "the Active tab is told no");
  assert.notEqual(rail.getCard(item.id), null, "and the card the Done tab owns is still there");
  assert.equal(rail.cardIds().indexOf(item.id) !== -1, true);
  assert.equal(rail.getCard(item.id).state, record.STATE.HANDLED);
});

test("a tab releasing its row removes the card when that tab still owns the pane", () => {
  const { store, rail } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);

  assert.equal(rail.releaseCard(item.id, overlay.TAB.ACTIVE), true);
  assert.equal(rail.getCard(item.id), null);
  assert.equal(rail.cardIds().indexOf(item.id), -1);
});

test("a record the store no longer holds takes its card with it, whatever the pane says", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([foldEvent(item)]);
  assert.equal(rail.getCard(item.id).pane, overlay.TAB.DONE);

  store.remove(REVIEW, item.id);

  assert.equal(rail.releaseCard(item.id, overlay.TAB.ACTIVE), true, "gone is gone");
  assert.equal(rail.getCard(item.id), null);
});

test("releaseCard refuses a tab name that is not a tab", () => {
  const { store, rail } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  assert.throws(() => rail.releaseCard(item.id, "somewhere"), /unknown tab/);
});

// --- the tool round: an exchange the reviewer is not part of -------------------
//
// Ken, 2026-09-15, pasting a card from review rec7752d7cefe: "This should not be
// showing up in my chat rail." The card showed the page check asking for a
// data-lahe-id and, under it, the agent's bare "handled". Both were right. It
// was still the wrong thing to put in front of a person: the id is plumbing
// between the tool and the agent, and the reviewer cannot act on any of it.

/** The stamp reopen, as the page check makes it. */
function stampReopen(store, rail, done) {
  const item = store.write(REVIEW, readyItem({ note: "shorten this heading" }));
  rail.upsertCard(item);
  done.applyReplies([foldEvent(item)]);
  return done.reopen(item.id, {
    note: record.PAGE_CHECK_STAMP_NOTE,
    notice: null,
    tool: record.TOOL_ROUND.PAGE_CHECK_STAMP,
    pageCheck: true
  });
}

test("the page check's stamp reopen is marked a tool round, on the record", () => {
  const { store, rail, done } = setup();
  const reopened = stampReopen(store, rail, done);

  assert.equal(reopened.state, record.STATE.READY, "the agent really does have work");
  assert.equal(record.toolRoundOf(reopened), record.TOOL_ROUND.PAGE_CHECK_STAMP);
  assert.equal(reopened.region.check_reopen.tool, record.TOOL_ROUND.PAGE_CHECK_STAMP);
  assert.match(reopened.note, /data-lahe-id stamp did not reach the source/, "the agent still gets asked");
});

// The page check no longer reopens over the reviewer's own words (spec
// 20261011.01), so its only reopen is the stamp round above. A reopen that
// names no tool is the reviewer's own, and it is theirs to see.
test("a reopen that names no tool is the reviewer's business, so it is not a tool round", () => {
  const { store, rail, done } = setup();
  const item = store.write(REVIEW, readyItem());
  rail.upsertCard(item);
  done.applyReplies([foldEvent(item)]);
  const reopened = done.reopen(item.id, { note: "Put my wording back." });

  assert.equal(record.toolRoundOf(reopened), null, "the reviewer's own reopen is theirs to know");
  assert.equal(rail.getCard(item.id).pane, overlay.TAB.ACTIVE);
  assert.equal(rail.getCard(item.id).state, record.STATE.READY);
});

test("a tool round leaves the card exactly where the reviewer left it", () => {
  const { store, rail, done } = setup();
  const reopened = stampReopen(store, rail, done);

  const card = rail.getCard(reopened.id);
  assert.equal(card.pane, overlay.TAB.DONE, "still in Done");
  assert.equal(card.state, record.STATE.HANDLED, "still reading handled");
  assert.equal(card.notice, null, "and saying nothing new");
  assert.equal(record.displayState(reopened), record.STATE.HANDLED);
  assert.equal(overlay.paneForItem(reopened), overlay.TAB.DONE, "the one pane rule agrees");
});

test("the agent's answer to a tool round is never news, whatever it says", () => {
  const { store, rail, done } = setup();
  const reopened = stampReopen(store, rail, done);

  // Even flagged, with words on it, which is the loudest an ordinary reply gets.
  const loud = foldEvent(reopened, {
    payload: {
      accepted: true,
      state: record.STATE.HANDLED,
      file: "replies-claude.jsonl",
      reply: Object.assign({}, flaggedReply(), { files: [] })
    }
  });
  const applied = done.applyReplies([loud]);
  assert.equal(applied[0].kind, "folded");
  assert.equal(applied[0].toast, false, "no toast");

  const answered = store.readItem(REVIEW, reopened.id);
  assert.deepEqual(tabDone.unseenReplyIds([answered], {}), [], "no unseen mark, so no badge and no 1 new");
  const card = rail.getCard(reopened.id);
  assert.equal(card.state, record.STATE.HANDLED);
  assert.equal(card.pane, overlay.TAB.DONE);
  assert.equal(card.agentMessage, null, "and nothing drawn for the reply itself");
  assert.equal(card.notice, null);
});

test("a refusal is the one thing a tool round says out loud, and it says it quietly", () => {
  const { store, rail, done } = setup();
  const reopened = stampReopen(store, rail, done);

  done.applyReplies([
    foldEvent(reopened, {
      payload: {
        accepted: true,
        state: record.STATE.NOT_HANDLED,
        file: "replies-claude.jsonl",
        reply: { status: "not_handled", agent: "claude", reason: "the template is generated by a plugin" }
      }
    })
  ]);

  const card = rail.getCard(reopened.id);
  assert.match(card.notice, /^The agent could not carry the id into the source: /);
  assert.match(card.notice, /generated by a plugin/, "with the agent's own reason, because a person may need it");
  assert.equal(card.agentMessage, null, "still no agent block, and still no round");
  const answered = store.readItem(REVIEW, reopened.id);
  assert.deepEqual(tabDone.unseenReplyIds([answered], {}), [], "and still no badge: it is a notice, not an alarm");
});

test("the archived tool round travels marked, so history draws nothing for it either", () => {
  const { store, rail, done } = setup();
  const reopened = stampReopen(store, rail, done);
  done.applyReplies([foldEvent(reopened)]);

  // The reviewer follows up later, which archives the tool's round into history.
  const followed = done.followUp(reopened.id, "one more thing about this heading");
  const rounds = record.threadOf(followed);
  assert.equal(rounds.length, 2, "the reviewer's own round, then the tool's");
  assert.equal(record.isToolRound(rounds[0]), false, "the first was theirs");
  assert.equal(rounds[1].tool, record.TOOL_ROUND.PAGE_CHECK_STAMP);
  assert.equal(record.isToolRound(rounds[1]), true);
  assert.equal(
    rounds.filter((round) => !record.isToolRound(round)).length,
    1,
    "which is the one round the rail draws"
  );
});

// --- an answer that lands while the reviewer is rewording ---------------------

/** The reviewer has started typing in a sent comment: a draft, same revision. */
function reword(store, item, note) {
  const draft = Object.assign({}, item, { state: record.STATE.DRAFT, note: note });
  store.write(REVIEW, draft);
  return draft;
}

const HELD_ANSWERS = [
  ["a handled answer", (item) => foldEvent(item)],
  ["a question", (item) => questionFoldEvent(item)],
  ["a refusal", (item) => refusalFoldEvent(item)]
];

HELD_ANSWERS.forEach(([name, answer]) => {
  test(name + " that lands during a rewording leaves the words, the state and the revision alone", () => {
    const { store, done } = setup();
    const item = readyItem();
    store.write(REVIEW, item);
    reword(store, item, "shorten this heading, and");

    done.applyReplies([answer(item)]);

    const held = store.readItem(REVIEW, item.id);
    assert.equal(held.state, record.STATE.DRAFT);
    assert.equal(held.note, "shorten this heading, and");
    assert.equal(held.rev, item.rev);
    assert.equal(held.reply || null, null);
  });
});

test("the answer that waited is applied when the old words are typed back", () => {
  const { store, done } = setup();
  const item = readyItem();
  store.write(REVIEW, item);
  reword(store, item, "shorten");
  done.applyReplies([foldEvent(item)]);

  store.write(REVIEW, item);
  done.refresh();

  assert.equal(store.readItem(REVIEW, item.id).state, record.STATE.HANDLED);
});

test("the answer that waited never closes the new words", () => {
  const { store, done } = setup();
  const item = readyItem();
  store.write(REVIEW, item);
  const draft = reword(store, item, "shorten this heading, and make it a question");
  done.applyReplies([foldEvent(item)]);

  store.write(REVIEW, Object.assign(record.bumpRev(draft, {}), { state: record.STATE.READY }));
  done.refresh();
  done.refresh();

  const sent = store.readItem(REVIEW, item.id);
  assert.equal(sent.state, record.STATE.READY);
  assert.equal(sent.rev, item.rev + 1);
  assert.equal(done.counters.refused, 1, "it is told once that the answer was for the older words");
});
