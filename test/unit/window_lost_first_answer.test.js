// read-when: Changing how the helper answers a window that asks again before it ever proved it holds the review, or when a fresh page says its review is open in another window.

// The first answer that never arrived.
//
// WHAT HAPPENED (2026-12-19, review r86a7f3bb31d1). The helper stalled for about
// thirty seconds re-rendering old reviews. A page opened for a brand-new review
// asked for it, gave up after two seconds (REQUEST_TIMEOUT_MS), and asked again
// every 1.2 seconds with no secret, because it had never been given one. When
// the helper caught up it answered the queue in order:
//
//   claim, win_1, no secret     granted, secret A   (the page had stopped listening)
//   claim, win_1, no secret     REFUSED, "already open in another window"
//   ... seven more refusals inside 400 ms ...
//
// The page went read-only and told the reviewer the review was open elsewhere.
// The "other window" was itself. Thirty seconds later secret A went stale and
// the same window took the review back.
//
// THE FIX. Every page makes a random claim_nonce when it loads, keeps it only
// in memory, and sends it on every claim. A holder that has never come back
// with its secret has not proved it received the grant; while that is so, a
// claim with the same nonce is given the same grant (the same secret) rather
// than refused. Once the holder has beaten with its secret the nonce is
// forgotten and the ordinary rule applies to everyone.
//
// Not the window id: the cross-tab lock writes it to localStorage, where any
// tab of the origin can read it, and finding 3 (service_helper.test.js) pins
// that knowing it is not being the holder.
//
// Node-only.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const logModule = require("../../src/service/log.js");
const reviewsModule = require("../../src/service/reviews.js");

const NONCE = "n_9f3a51c0d2e47b8866a1f0c3";

function stateDir() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-lost-answer-")), "state");
}

function registry(dir, at) {
  const log = logModule.createEventLog({ dir: dir });
  return reviewsModule.createReviews({
    dir: dir,
    log: log,
    now: function () {
      return at.ms;
    }
  });
}

test("a window whose first grant was lost is granted again, with the same secret", () => {
  const at = { ms: Date.parse("2026-12-19T14:16:24.000Z") };
  const reviews = registry(stateDir(), at);
  reviews.create({ id: "rlost1", origins: ["null"] });

  const lost = reviews.claimWindow("rlost1", { window_id: "win_1", claim_nonce: NONCE });
  assert.equal(lost.granted, true);

  // The page timed out on that answer and asked again, still with no secret.
  at.ms += 1200;
  const again = reviews.claimWindow("rlost1", { window_id: "win_1", claim_nonce: NONCE });
  assert.equal(again.granted, true, "the page is not refused by its own lost grant");
  assert.equal(again.session_secret, lost.session_secret, "the same grant, not a fresh secret");
  assert.equal(again.took_over, false);
  assert.equal(again.reason, null);
});

test("every queued re-ask from that window gets the same grant", () => {
  const at = { ms: Date.parse("2026-12-19T14:16:55.900Z") };
  const reviews = registry(stateDir(), at);
  reviews.create({ id: "rlost2", origins: ["null"] });

  const first = reviews.claimWindow("rlost2", { window_id: "win_1", claim_nonce: NONCE });
  for (let i = 0; i < 8; i += 1) {
    at.ms += 50;
    const queued = reviews.claimWindow("rlost2", { window_id: "win_1", claim_nonce: NONCE });
    assert.equal(queued.granted, true, "queued claim " + (i + 1) + " is granted");
    assert.equal(queued.session_secret, first.session_secret);
  }
  // Whichever answer the page read, its heartbeat with that secret is the holder.
  at.ms += 10000;
  const beat = reviews.claimWindow("rlost2", { window_id: "win_1", session_secret: first.session_secret });
  assert.equal(beat.granted, true);
});

test("another window is still refused while the first grant is unconfirmed", () => {
  const at = { ms: Date.parse("2026-12-19T14:16:24.000Z") };
  const reviews = registry(stateDir(), at);
  reviews.create({ id: "rlost3", origins: ["null"] });

  reviews.claimWindow("rlost3", { window_id: "win_1", claim_nonce: NONCE });
  at.ms += 1000;
  const other = reviews.claimWindow("rlost3", { window_id: "win_2", claim_nonce: "n_other" });
  assert.equal(other.granted, false, "a second window is a second window");
  assert.equal(other.session_secret, undefined, "a refusal never carries a secret");
});

test("once the holder has beaten with its secret, the same window without it is refused", () => {
  const at = { ms: Date.parse("2026-12-19T14:16:24.000Z") };
  const reviews = registry(stateDir(), at);
  reviews.create({ id: "rlost4", origins: ["null"] });

  const first = reviews.claimWindow("rlost4", { window_id: "win_1", claim_nonce: NONCE });
  at.ms += 10000;
  reviews.claimWindow("rlost4", { window_id: "win_1", session_secret: first.session_secret });

  at.ms += 1000;
  const bare = reviews.claimWindow("rlost4", { window_id: "win_1", claim_nonce: NONCE });
  assert.equal(bare.granted, false, "a proven holder is never handed out again on anything but its secret");
});

test("an unconfirmed grant is still recognized after the helper restarts", () => {
  const dir = stateDir();
  const at = { ms: Date.parse("2026-12-19T14:16:24.000Z") };
  const before = registry(dir, at);
  before.create({ id: "rlost5", origins: ["null"] });
  const lost = before.claimWindow("rlost5", { window_id: "win_1", claim_nonce: NONCE });

  at.ms += 2000;
  const after = registry(dir, at);
  after.ensureKnown("rlost5");
  after.loadSessions();
  const again = after.claimWindow("rlost5", { window_id: "win_1", claim_nonce: NONCE });
  assert.equal(again.granted, true);
  assert.equal(again.session_secret, lost.session_secret);
});

test("a holder restored from an older session table counts as proven", () => {
  const dir = stateDir();
  const at = { ms: Date.parse("2026-12-19T14:16:24.000Z") };
  const before = registry(dir, at);
  before.create({ id: "rlost6", origins: ["null"] });
  before.claimWindow("rlost6", { window_id: "win_1", claim_nonce: NONCE });

  // A table written before this rule existed has no field saying the grant is
  // unconfirmed. Such a holder is treated as proven: the old rule, unchanged.
  const file = path.join(dir, "windows.json");
  const table = JSON.parse(fs.readFileSync(file, "utf8"));
  delete table.sessions.rlost6.unconfirmed;
  fs.writeFileSync(file, JSON.stringify(table));

  at.ms += 2000;
  const after = registry(dir, at);
  after.ensureKnown("rlost6");
  after.loadSessions();
  const again = after.claimWindow("rlost6", { window_id: "win_1", claim_nonce: NONCE });
  assert.equal(again.granted, false);
});

test("the holder's window id without the page's nonce is still refused", () => {
  const at = { ms: Date.parse("2026-12-19T14:16:24.000Z") };
  const reviews = registry(stateDir(), at);
  reviews.create({ id: "rlost7", origins: ["null"] });

  reviews.claimWindow("rlost7", { window_id: "win_1", claim_nonce: NONCE });
  at.ms += 1000;
  // Another tab of the origin can read win_1 out of the cross-tab lock.
  assert.equal(reviews.claimWindow("rlost7", { window_id: "win_1" }).granted, false);
  assert.equal(reviews.claimWindow("rlost7", { window_id: "win_1", claim_nonce: "n_guess" }).granted, false);
});

test("an unconfirmed grant goes stale on the ordinary clock, re-asks or not", () => {
  const at = { ms: Date.parse("2026-12-19T14:16:24.000Z") };
  const reviews = registry(stateDir(), at);
  reviews.create({ id: "rlost8", origins: ["null"] });

  const lost = reviews.claimWindow("rlost8", { window_id: "win_1", claim_nonce: NONCE });
  for (let i = 0; i < 10; i += 1) {
    at.ms += 3000;
    reviews.claimWindow("rlost8", { window_id: "win_1", claim_nonce: NONCE });
  }
  at.ms += 2000;
  // 32 seconds after the grant, past STALE_AFTER_MS: another window takes over.
  const other = reviews.claimWindow("rlost8", { window_id: "win_2", claim_nonce: "n_other" });
  assert.equal(other.granted, true);
  assert.notEqual(other.session_secret, lost.session_secret);
});
