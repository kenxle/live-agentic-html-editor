// read-when: Changing End review (the confirm text, what the helper is told, and the order the two happen in), or when its tests fail.

// End review: what the reviewer is told, what the helper is told, and the order
// the two happen in.
//
// D10 says a review starts when the add step mints it and ends when the
// reviewer chooses End review on the rail. The route and the archive event have
// existed since 0A-wire; nothing ever called them. What this file guards is two
// things that had to be true before anything could (what the confirm says is in
// test/unit/browser/review-layer/rail/end-review-words.test.ts):
//
//   1. `outstanding_kept` counts OUTSTANDING WORK, not lines in the event log,
//   2. the outbox is drained BEFORE the archive posts, or the reviewer's last
//      keystrokes are archived out from under them.
//
// The second one is the reason this file exists. It is a pure ordering fact, so
// it is decided here with a stub fetch rather than in a browser: the browser
// lane asserts the same order in real bytes on disk.
//
// Node-only.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const projection = Object.assign({}, require("../../src/server/store/projection.ts"), require("../../src/server/store/projector.ts"), require("../../src/server/store/review-projection.ts"), require("../../src/server/store/review-fold.ts"));
const routes = require("../../src/server/http/routes.ts");
const protocol = Object.assign({}, require("../../src/contract/headers.ts"), require("../../src/contract/routes.ts"), require("../../src/contract/events.ts"));
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/item-status.ts"));
const storeModule = require("../../src/browser/review-layer/storage/store.ts");
const syncModule = require("../../src/browser/review-layer/review/sync/sync.ts");

// ---------------------------------------------------------------------------
// outstanding_kept: what is still open, not how big the log is
// ---------------------------------------------------------------------------

let counter = 0;
function eventId() {
  counter += 1;
  return "evt_end_" + counter;
}

function post(f, reviewId, item, type) {
  f.log.append(reviewId, [
    protocol.newEvent({
      event: type || (record.isDraft(item) ? protocol.EVENT.ITEM_CREATED : protocol.EVENT.ITEM_READY),
      event_id: eventId(),
      review: reviewId,
      item: item[record.FIELD.ID],
      rev: item[record.FIELD.REV],
      page_path: item[record.FIELD.PAGE_PATH],
      page_title: item[record.FIELD.PAGE_TITLE],
      page_seq: item[record.FIELD.PAGE_SEQ],
      payload: { draft: record.isDraft(item), record: item }
    })
  ]);
  return item;
}

function end(f, reviewId) {
  return routes.handlerFor("review.end")({ review: reviewId, query: {}, body: { review: reviewId } }, f.deps);
}

// ---------------------------------------------------------------------------
// The order: the reviewer's last keystrokes go out BEFORE the archive
// ---------------------------------------------------------------------------

/** A sync client over a stub fetch that records the order of what it is asked. */
function client(options) {
  const o = options || {};
  const calls = [];
  const store = storeModule.createStore();
  const sync = syncModule.createSync({
    review: "review-1",
    token: "t",
    helperOrigin: "http://127.0.0.1:7817",
    store: store,
    document: null,
    window: null,
    fetch: function (url, config) {
      const body = config && config.body ? JSON.parse(config.body) : null;
      calls.push({ url: String(url), body: body, headers: config ? config.headers : null });
      if (o.refuse) return Promise.reject(new Error("Failed to fetch"));
      const answer = String(url).indexOf("/end") !== -1
        ? { ended_at: "2026-08-24T12:00:00.000Z", outstanding_kept: 3 }
        : { accepted: (body && body.events ? body.events : []).map((event) => event.event_id), seq: calls.length };
      return Promise.resolve({
        ok: true,
        status: 200,
        json: function () {
          return Promise.resolve(answer);
        }
      });
    }
  });
  return { store, sync, calls };
}

function draft(note) {
  return record.newItem({
    kind: record.KIND.COMMENT,
    state: record.STATE.DRAFT,
    note: note,
    page_origin: "http://127.0.0.1:4000",
    page_path: "/roster"
  });
}

test("the last keystroke reaches the helper before the archive does", async (t) => {
  const { store, sync, calls } = client();
  t.after(() => sync.stop());

  // Typed and not yet flushed: this is the ordinary state of the outbox at the
  // moment a reviewer reaches for the door, because the post to the helper is
  // debounced at 750ms of typing idle (protocol.FLUSH).
  sync.recordItem(draft("the last thing they typed"));
  assert.equal(store.pendingEvents("review-1").length, 1, "still queued when End review is pressed");

  const result = await sync.endReview();
  assert.equal(result.ok, true);
  assert.equal(result.endedAt, "2026-08-24T12:00:00.000Z");
  assert.equal(result.outstandingKept, 3, "the helper's count is passed through, not recomputed");
  assert.equal(result.unsent, 0, "nothing was left behind");

  const paths = calls.map((call) => call.url.replace("http://127.0.0.1:7817", ""));
  const events = paths.indexOf(protocol.route("events.append").path);
  const ended = paths.indexOf(protocol.route("review.end").path);
  assert.equal(events !== -1, true, "the queued keystroke was posted");
  assert.equal(ended !== -1, true, "and then the review was ended");
  assert.equal(events < ended, true, "in that order: an archive over unsent typing loses the last thing written");
  assert.equal(store.pendingEvents("review-1").length, 0, "the outbox is empty");
});

test("the end post carries the review token and the custom header the wire requires", async (t) => {
  const { sync, calls } = client();
  t.after(() => sync.stop());
  await sync.endReview();

  const post = calls.filter((call) => call.url.indexOf(protocol.route("review.end").path) !== -1)[0];
  assert.equal(post.body.review, "review-1", "the body names the review");
  assert.equal(post.headers[protocol.HEADER.TOKEN], "t");
  assert.equal(post.headers[protocol.HEADER.CLIENT], protocol.CLIENT_LAYER);
  assert.equal(post.headers[protocol.HEADER.CONTENT_TYPE], protocol.JSON_CONTENT_TYPE, "the route is mutating");
});

test("a helper that cannot be reached is reported, not swallowed", async (t) => {
  const { sync } = client({ refuse: true });
  t.after(() => sync.stop());
  sync.recordItem(draft("typed while the helper was down"));

  const result = await sync.endReview();
  assert.equal(result.ok, false, "the review was not ended");
  assert.equal(typeof result.reason, "string");
  assert.equal(result.reason.length > 0, true, "and the reviewer is told why");
});

// ---------------------------------------------------------------------------
// The wake line: the half of the promise that was never built
// ---------------------------------------------------------------------------
//
// The contract tells every agent that a reviewer "can end a review from the
// page ... and you are woken with the rest of the work". Nothing wrote that
// line. The route archived the review, review.json got its ended_at, and the
// agent's only push channel stayed silent, so the reviewer pressed the door and
// nobody came.
//
// What made it cost an afternoon rather than a minute is that the silence looks
// exactly like health. An ended review has no ready items left, which is also
// what a review the agent has kept up with looks like, so the agent that went
// and checked by hand reported the review as still active and still listening.
