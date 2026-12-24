// read-when: Changing what the page sends on a window claim, or when a fresh page says its review is open in another window after the helper was slow.

// The page's half of the grant that never arrived (window_lost_first_answer.test.js
// has the helper's half and the story). The page's first claim reaches the
// helper and is granted, but the page has already given up on it, so it never
// learns the secret. Its next claims carry no secret. They carry the page's
// claim_nonce instead, and that is what lets the helper give the same grant
// back rather than refuse the page as a second window.
//
// The helper here is the real registry, wired in behind a fake fetch.
//
// Node-only.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const protocol = require("../../src/contract/routes.ts");
const logModule = require("../../src/server/store/event-log.ts");
const reviewsModule = require("../../src/server/store/reviews.ts");
const storeModule = require("../../src/browser/review-layer/storage/store.ts");
const syncModule = require("../../src/browser/review-layer/review/sync/sync.ts");

const REVIEW = "rlostpage1";

function helper(id) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-lost-page-")), "state");
  const reviews = reviewsModule.createReviews({ dir: dir, log: logModule.createEventLog({ dir: dir }) });
  reviews.create({ id: id || REVIEW, origins: ["null"] });
  return reviews;
}

function pageOn(reviews, claims, opts) {
  const options = opts || {};
  let answered = 0;
  return syncModule.createSync({
    review: options.review || REVIEW,
    token: "t",
    serverOrigin: "http://127.0.0.1:7817",
    store: storeModule.createStore(),
    document: null,
    window: null,
    fetch: async (url, init) => {
      if (String(url).indexOf(protocol.route("window.claim").path) !== -1 && String(url).indexOf("release") === -1) {
        const body = JSON.parse(init.body);
        claims.push(body);
        const outcome = reviews.claimWindow(body.review, body);
        answered += 1;
        // THE STALL. The helper granted it, and the page had already given up.
        if (answered <= (options.lost || 0)) throw new Error("The operation was aborted.");
        return {
          ok: outcome.granted,
          status: outcome.granted ? 200 : 409,
          json: async () => outcome
        };
      }
      return { ok: true, status: 200, json: async () => ({ accepted: [] }) };
    }
  });
}

test("a page whose first grant was lost holds the review on its next claim, not read-only", async (t) => {
  const reviews = helper();
  const claims = [];
  const sync = pageOn(reviews, claims, { lost: 1 });
  t.after(() => sync.stop());

  await sync.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(claims.length, 1);
  assert.equal(reviews.holderOf(REVIEW) !== null, true, "the helper granted the lost claim");
  assert.equal(sync.lockState().serverGranted, false, "and the page never heard");

  // Three refused beats in a row is what used to put the page in read-only.
  for (let i = 0; i < 3; i += 1) await sync.heartbeat();

  assert.equal(sync.isReadOnly(), false, "the page is not refused by its own grant");
  assert.equal(sync.lockState().serverGranted, true, "it holds the review");
});

test("every claim a page sends carries one nonce, and another page's is different", async (t) => {
  // Two pages of two reviews, so neither is refused and both claim freely.
  const first = [];
  const second = [];
  const one = pageOn(helper(), first, { lost: 1 });
  const two = pageOn(helper("rlostpage2"), second, { review: "rlostpage2" });
  t.after(() => {
    one.stop();
    two.stop();
  });

  await one.start();
  await one.heartbeat();
  await one.heartbeat();
  await two.start();

  const nonces = new Set(first.map((body) => body.claim_nonce));
  assert.equal(nonces.size, 1, "one page, one nonce, on every claim");
  const nonce = first[0].claim_nonce;
  assert.equal(typeof nonce, "string");
  assert.ok(nonce.length >= 16, "long enough not to be guessed");
  assert.notEqual(second[0].claim_nonce, nonce, "a second page cannot borrow the first page's grant");
});
