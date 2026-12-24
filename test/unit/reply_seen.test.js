// read-when: Changing the read mark for replies (reply.seen), the unread rule, or how a second browser adopts it, or when its tests fail.

// The read mark's round trip: the rail's "1 new" mark posted as reply.seen,
// folded by the helper, and adopted by a second browser.
//
// Menu bar plan, Task 1.1. The rows this file proves:
//
//   V3  one unread rule, in record.js, that the rail and the helper both call;
//       a reply counts until a reply.seen naming its stamp is projected; a
//       routine handled reply, a tool round and a closed card never count; a
//       mark for an older reply does not clear a newer one
//   V4  a review with no reply.seen events counts every reply the rule names
//   V7  a reply.seen for an item the review does not hold, a stamp over 64
//       characters, a stamp that is not the current reply's, and a non-string
//       are each dropped and reported, and store nothing
//
// and the page's half headless: the Done tab posts one reply.seen per stamp
// when it writes its mark, and adopts a polled one into its own marks. The
// browser half (V5) is test/browser/menubar_summary.spec.js.
//
// Real log and real projection, as mark_done.test.js does.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const logModule = require("../../src/server/store/event-log.ts");
const stateDir = require("../../src/server/store/state-dir.ts");
const protocol = Object.assign({}, require("../../src/contract/events.ts"), require("../../src/contract/library.ts"));
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/mint.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/item-status.ts"), require("../../src/domain/tool-round.ts"), require("../../src/domain/page-check.ts"), require("../../src/domain/reply-unread.ts"));
const projection = Object.assign({}, require("../../src/server/store/review-projection.ts"), require("../../src/server/store/review-fold.ts"));
const storeModule = require("../../src/browser/review-layer/storage/store.ts");
const overlay = Object.assign({}, require("../../src/browser/review-layer/rail/rail.ts"), require("../../src/browser/review-layer/rail/rail-names.ts"));
const tabDone = require("../../src/browser/review-layer/rail/tabs/done.ts");

const REVIEW = "reply-seen-review";
const F = record.FIELD;

let counter = 0;
function eventId() {
  counter += 1;
  return "evt_reply_seen_" + counter;
}

function freshLog() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-reply-seen-"));
  stateDir.ensureReviewDir(dir, REVIEW);
  return { dir, log: logModule.createEventLog({ dir: dir }) };
}

function comment(overrides) {
  return record.newItem(
    Object.assign(
      {
        id: "itm_q",
        kind: record.KIND.COMMENT,
        state: record.STATE.READY,
        note: "which version is current?",
        page_origin: "http://127.0.0.1:4321",
        page_path: "/",
        page_title: "Plan",
        page_seq: 1
      },
      overrides || {}
    )
  );
}

function postItem(log, item, type) {
  return log.append(REVIEW, [
    protocol.newEvent({
      event: type || protocol.EVENT.ITEM_READY,
      event_id: eventId(),
      review: REVIEW,
      item: item[F.ID],
      rev: item[F.REV],
      page_path: item[F.PAGE_PATH],
      page_title: item[F.PAGE_TITLE],
      page_seq: item[F.PAGE_SEQ],
      payload: { draft: record.isDraft(item), record: item }
    })
  ]);
}

function postFold(log, item, reply, ts, state) {
  return log.append(REVIEW, [
    protocol.newEvent({
      event: protocol.EVENT.REPLY_FOLDED,
      event_id: eventId(),
      review: REVIEW,
      item: item[F.ID],
      rev: item[F.REV],
      ts: ts,
      payload: { accepted: true, state: state || record.STATE.READY, file: "replies-claude.jsonl", reply: reply }
    })
  ]);
}

function postSeen(log, id, stamp) {
  return log.append(REVIEW, [
    protocol.newEvent({ event: protocol.EVENT.REPLY_SEEN, event_id: eventId(), review: REVIEW, item: id, payload: { stamp: stamp } })
  ]);
}

const QUESTION = { status: "question", agent: "claude", text: "the March or the April one?" };
const ROUTINE = { status: "handled", agent: "claude", text: null, files: [] };

function itemsOf(log, dropped) {
  return projection.itemsFrom(log.read(REVIEW), {
    onDropped: (event, reason) => {
      if (dropped) dropped.push(reason);
    }
  });
}

function itemOf(log, id, dropped) {
  return itemsOf(log, dropped).find((item) => item[F.ID] === id) || null;
}

// ---------------------------------------------------------------------------
// The one rule (V3, V4)
// ---------------------------------------------------------------------------

test("V3: a routine handled reply, a tool round and a card the reviewer closed never count", () => {
  const at = "2026-10-20T15:40:00.000Z";
  const routine = Object.assign(comment({ id: "itm_routine", state: record.STATE.HANDLED }), { reply: Object.assign({ at: at }, ROUTINE) });
  const flaggedNoWords = Object.assign(comment({ id: "itm_flag" }), {
    reply: Object.assign({ at: at, user_needs_to_see_reply: true }, ROUTINE)
  });
  const tool = Object.assign(comment({ id: "itm_tool" }), { reply: { status: "not_handled", agent: "claude", reason: "no source", at: at } });
  record.stampPageCheckReopen(tool, null, at, record.TOOL_ROUND.PAGE_CHECK_STAMP);
  const closed = Object.assign(comment({ id: "itm_closed", state: record.STATE.HANDLED }), {
    reply: Object.assign({ at: at }, QUESTION),
    closed_by: record.CLOSED_BY_REVIEWER
  });
  assert.ok(record.toolRoundOf(tool), "the fixture really is a tool round");
  assert.deepEqual(record.unseenReplyIds([routine, flaggedNoWords, tool, closed]), []);
});

test("V4: a review with no reply.seen events counts every reply the rule names", () => {
  const { log } = freshLog();
  const asked = comment({ id: "itm_a" });
  const refused = comment({ id: "itm_b" });
  const flagged = comment({ id: "itm_c" });
  const routine = comment({ id: "itm_d" });
  [asked, refused, flagged, routine].forEach((it) => postItem(log, it));
  postFold(log, asked, QUESTION, "2026-10-20T15:40:00.000Z");
  postFold(log, refused, { status: "not_handled", agent: "claude", reason: "no such file" }, "2026-10-20T15:40:01.000Z", record.STATE.NOT_HANDLED);
  postFold(log, flagged, { status: "handled", agent: "claude", text: "done, on the other slide", user_needs_to_see_reply: true }, "2026-10-20T15:40:02.000Z", record.STATE.HANDLED);
  postFold(log, routine, ROUTINE, "2026-10-20T15:40:03.000Z", record.STATE.HANDLED);
  assert.deepEqual(record.unseenReplyIds(itemsOf(log)), ["itm_a", "itm_b", "itm_c"], "an old page posts nothing, so the count holds");
});

// ---------------------------------------------------------------------------
// The projection's bounds (V7)
// ---------------------------------------------------------------------------

test("a reviewer reading a reply is not work on the document: the Library's last skips it", () => {
  assert.ok(protocol.CATALOG.NOT_WORK_EVENTS.indexOf(protocol.EVENT.REPLY_SEEN) !== -1);
});

// ---------------------------------------------------------------------------
// The page's half, headless
// ---------------------------------------------------------------------------

function pageSetup(options) {
  const store = (options && options.store) || storeModule.createStore({ storage: null });
  const rail = overlay.createRail({ store: store, reviewId: REVIEW });
  const posted = [];
  const fakeSync = {
    markReplySeen: (item) => {
      posted.push({ item: item[F.ID], stamp: record.replyStamp(item) });
      return { ok: true };
    }
  };
  const done = tabDone.createDoneTab({ store: store, reviewId: REVIEW, overlay: rail, document: null, sync: () => (options && options.noSyncYet && options.noSyncYet() ? undefined : fakeSync), isReadOnly: options && options.isReadOnly });
  done.mount();
  return { store, rail, done, posted };
}

function foldEvent(item, reply, state, ts) {
  return protocol.newEvent({
    event: protocol.EVENT.REPLY_FOLDED,
    event_id: record.randomId("evt"),
    review: REVIEW,
    item: item[F.ID],
    rev: item[F.REV],
    ts: ts || "2026-10-20T15:40:00.000Z",
    payload: { accepted: true, state: state || record.STATE.READY, file: "replies-claude.jsonl", reply: reply }
  });
}

function seenEvent(id, stamp) {
  return protocol.newEvent({ event: protocol.EVENT.REPLY_SEEN, event_id: record.randomId("evt"), review: REVIEW, item: id, payload: { stamp: stamp } });
}

test("opening the card's tab posts one reply.seen per stamp, not one per paint", () => {
  const { store, rail, done, posted } = pageSetup();
  const item = store.write(REVIEW, comment());
  rail.upsertCard(item);
  rail.selectTab(overlay.TAB.DONE);
  done.applyReplies([foldEvent(item, QUESTION)]);
  assert.deepEqual(done.unseenIds(), ["itm_q"], "the question lands out of sight, on Active");
  assert.deepEqual(posted, [], "nothing is read yet");

  rail.selectTab(overlay.TAB.ACTIVE);
  const stamp = record.replyStamp(store.readItem(REVIEW, "itm_q"));
  assert.deepEqual(posted, [{ item: "itm_q", stamp: stamp }]);

  // Paints, refreshes and another visit say nothing new.
  done.refresh();
  rail.selectTab(overlay.TAB.DONE);
  rail.selectTab(overlay.TAB.ACTIVE);
  done.refresh();
  assert.equal(posted.length, 1, "one post for the stamp");
});

// A refused window cannot post, so a mark it wrote was never told to the helper
// and, being written, was never posted later either: the menu bar kept counting
// a reply this browser called read, and one that landed on the open rail of a
// refused window lost its "1 new" with nobody having read it.
test("a read-only window marks nothing read when its tab is chosen; the tab chosen again as the holder marks it and posts once", () => {
  let readOnly = true;
  const { store, rail, done, posted } = pageSetup({ isReadOnly: () => readOnly });
  const item = store.write(REVIEW, comment());
  rail.upsertCard(item);
  rail.selectTab(overlay.TAB.DONE);
  done.applyReplies([foldEvent(item, QUESTION)]);
  const stamp = record.replyStamp(store.readItem(REVIEW, "itm_q"));

  rail.selectTab(overlay.TAB.ACTIVE);
  assert.deepEqual(store.readSeenReplies(REVIEW), {}, "no mark is written that the helper is not told about");
  assert.deepEqual(done.unseenIds(), ["itm_q"], "so the question still says it is new");
  assert.deepEqual(posted, []);

  readOnly = false;
  rail.selectTab(overlay.TAB.DONE);
  rail.selectTab(overlay.TAB.ACTIVE);
  assert.equal(store.readSeenReplies(REVIEW).itm_q, stamp);
  assert.deepEqual(posted, [{ item: "itm_q", stamp: stamp }], "read by the holder: marked and told, once");
});

test("a question landing on the open tab of a read-only window stays unread", () => {
  const { store, rail, done, posted } = pageSetup({ isReadOnly: () => true });
  const item = store.write(REVIEW, comment());
  rail.upsertCard(item);
  rail.collapse(false);
  rail.selectTab(overlay.TAB.ACTIVE);
  done.applyReplies([foldEvent(item, QUESTION)]);
  assert.deepEqual(done.unseenIds(), ["itm_q"], "the refused window's rail is open for its remedy, not because anyone reads it");
  assert.deepEqual(store.readSeenReplies(REVIEW), {});
  assert.deepEqual(posted, []);
});

/** A store holding one unread question, as a reload finds it. */
function storeWithQuestion() {
  const store = storeModule.createStore({ storage: null });
  store.write(REVIEW, Object.assign(comment(), { reply: Object.assign({ at: "2026-10-20T15:40:00.000Z" }, QUESTION) }));
  return { store, stamp: record.replyStamp(store.readItem(REVIEW, "itm_q")) };
}

test("a page that loads with its rail open reads the question once it can post, and tells the helper once", () => {
  const { store, stamp } = storeWithQuestion();
  let booting = true;
  const { done, posted } = pageSetup({ store: store, noSyncYet: () => booting });
  assert.deepEqual(store.readSeenReplies(REVIEW), {}, "nothing is marked that nobody can be told about");
  assert.deepEqual(done.unseenIds(), ["itm_q"]);

  booting = false;
  done.readOpenTab();
  done.readOpenTab();
  assert.equal(store.readSeenReplies(REVIEW).itm_q, stamp);
  assert.deepEqual(posted, [{ item: "itm_q", stamp: stamp }], "told once, not lost");
});

test("a page that loads with its rail open and is then refused marks nothing read", () => {
  const { store } = storeWithQuestion();
  let booting = true;
  const { done, posted } = pageSetup({ store: store, noSyncYet: () => booting, isReadOnly: () => !booting });
  booting = false;
  done.readOpenTab();
  assert.deepEqual(store.readSeenReplies(REVIEW), {});
  assert.deepEqual(done.unseenIds(), ["itm_q"]);
  assert.deepEqual(posted, []);
});

test("a routine reply is stamped read as it folds and never posted", () => {
  const { store, rail, done, posted } = pageSetup();
  const item = store.write(REVIEW, comment());
  rail.upsertCard(item);
  done.applyReplies([foldEvent(item, ROUTINE, record.STATE.HANDLED)]);
  rail.selectTab(overlay.TAB.DONE);
  assert.deepEqual(posted, [], "it was never unread, so there is nothing to tell the helper");
});

test("a polled reply.seen for the current reply is adopted into this browser's marks, with nothing posted back", () => {
  const { store, rail, done, posted } = pageSetup();
  const item = store.write(REVIEW, comment());
  rail.upsertCard(item);
  rail.selectTab(overlay.TAB.DONE);
  done.applyReplies([foldEvent(item, QUESTION)]);
  assert.deepEqual(done.unseenIds(), ["itm_q"]);
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 1);

  const stamp = record.replyStamp(store.readItem(REVIEW, "itm_q"));
  done.applyReplies([seenEvent("itm_q", "2026-10-20T15:00:00.000Z@1")]);
  assert.deepEqual(done.unseenIds(), ["itm_q"], "a mark for another reply is ignored");

  done.applyReplies([seenEvent("itm_q", stamp)]);
  assert.deepEqual(done.unseenIds(), [], "read in another browser, read here");
  assert.equal(rail.tabNewCount(overlay.TAB.ACTIVE), 0, "and the tab's count clears with it");
  assert.equal(store.readSeenReplies(REVIEW).itm_q, stamp, "the mark is durable");
  rail.selectTab(overlay.TAB.ACTIVE);
  assert.deepEqual(posted, [], "an adopted mark is never posted back");
});

// ---------------------------------------------------------------------------
// Fix round (code and security review of the integrated diff)
// ---------------------------------------------------------------------------

const syncModule = require("../../src/browser/review-layer/review/sync/sync.ts");

test("Hold holds agent work, not read marks: a held review posts its reply.seen and keeps the rest queued", async (t) => {
  const store = storeModule.createStore();
  store.setHeld(REVIEW, true);
  const posted = [];
  const sync = syncModule.createSync({
    review: REVIEW,
    token: "t",
    serverOrigin: "http://127.0.0.1:7817",
    store: store,
    document: null,
    window: null,
    fetch: async (_url, config) => {
      const sent = JSON.parse(config.body);
      posted.push(sent.events.map((e) => e.event));
      return { ok: true, status: 200, json: async () => ({ accepted: sent.events.map((e) => e.event_id), seq: 1 }) };
    }
  });
  t.after(() => sync.stop());

  sync.recordItem(comment({ id: "itm_other" }), { immediate: "ready" });
  const answered = Object.assign(comment(), { reply: Object.assign({ at: "2026-10-20T15:40:00.000Z" }, QUESTION) });
  assert.ok(sync.markReplySeen(answered), "the mark is queued");
  await sync.flush();

  assert.deepEqual(posted, [["reply.seen"]], "exactly the read mark went out");
  const left = store.pendingEvents(REVIEW);
  assert.deepEqual(left.map((e) => [e.event, e.item]), [["item.ready", "itm_other"]], "the held comment stays queued");
});

test("reply.seen carries only its item and stamp: no page fields, no rev", () => {
  const store = storeModule.createStore();
  const sync = syncModule.createSync({ review: REVIEW, token: "t", serverOrigin: "http://127.0.0.1:7817", store: store, document: null, window: null, fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  const answered = Object.assign(comment(), { reply: Object.assign({ at: "2026-10-20T15:40:00.000Z" }, QUESTION) });
  const event = sync.markReplySeen(answered);
  sync.stop();
  assert.equal(event.stamp, record.replyStamp(answered));
  ["rev", "page_path", "page_title", "page_seq", "source_hint"].forEach((key) => assert.equal(event[key], null, key));
});

test("review.json does not carry reply_seen, and records.read's items still do", () => {
  const { log } = freshLog();
  const item = comment();
  postItem(log, item);
  postFold(log, item, QUESTION, "2026-10-20T15:40:00.000Z");
  postSeen(log, "itm_q", record.replyStamp(itemOf(log, "itm_q")));
  const projected = projection.project(REVIEW, log.read(REVIEW));
  const items = projected.pages.reduce((all, page) => all.concat(page.items), []);
  assert.equal(items.length, 1);
  items.forEach((it) => assert.equal(Object.prototype.hasOwnProperty.call(it, "reply_seen"), false, "no reply_seen in review.json"));
  // records.read answers with the projection's own records (routes.js).
  assert.equal(itemOf(log, "itm_q").reply_seen, record.replyStamp(itemOf(log, "itm_q")));
});

test("log.append refuses a bad reply.seen: it lands in rejected and never on disk", () => {
  const { log } = freshLog();
  const seen = (fields, payload) =>
    protocol.newEvent(Object.assign({ event: protocol.EVENT.REPLY_SEEN, event_id: eventId(), review: REVIEW, item: "itm_q" }, fields, { payload: payload }));
  const longStamp = seen({}, { stamp: "x".repeat(1000) });
  const extraKey = seen({}, { stamp: "2026-10-20T15:40:00.000Z@1", note: "page text" });
  const pageFields = seen({ page_title: "A page" }, { stamp: "2026-10-20T15:40:00.000Z@1" });
  const noItem = seen({ item: null }, { stamp: "2026-10-20T15:40:00.000Z@1" });
  const good = seen({}, { stamp: "2026-10-20T15:40:00.000Z@1" });
  const result = log.append(REVIEW, [longStamp, extraKey, pageFields, noItem, good]);
  assert.deepEqual(result.rejected.map((r) => r.event_id), [longStamp.event_id, extraKey.event_id, pageFields.event_id, noItem.event_id]);
  assert.deepEqual(result.accepted, [good.event_id]);
  const onDisk = log.read(REVIEW).map((e) => e.event_id);
  assert.deepEqual(onDisk, [good.event_id], "only the good mark is on disk");
});
