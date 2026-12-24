// read-when: Changing what /health tells a page about its own address, or when its tests fail.

// health's `address_known`: whether the page asking could reach the review it
// names. The browser hides every refusal from a page, so this one readable
// answer is what the page's address chip rests on (src/layer/sync.js). It must
// agree with the check that decides the real requests.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const protocol = Object.assign({}, require("../../src/contract/site-addresses.ts"), require("../../src/contract/routes.ts"));
const reviewsModule = require("../../src/server/store/reviews.ts");
const logModule = require("../../src/server/store/event-log.ts");
const { sitesWorld, writeFile, raw } = require("../helpers/sites_world.js");

const HEALTH = protocol.route("health").path;
const DEV = "http://127.0.0.1:4000";

function health(w, review, origin) {
  return raw(w.helper.port, {
    path: HEALTH + (review ? "?review=" + encodeURIComponent(review) : ""),
    headers: { host: "127.0.0.1:" + w.helper.port, origin }
  });
}

function poll(w, review, origin) {
  return raw(w.helper.port, {
    path: protocol.route("replies.poll").path + "?review=" + review.id + "&since=0",
    headers: { host: "127.0.0.1:" + w.helper.port, "x-lahe-client": "layer", "x-lahe-token": review.token, origin }
  });
}

async function world(t) {
  const w = await sitesWorld(t);
  const folder = path.join(w.home, "ws", "repo", "docs");
  const page = writeFile(folder, "page.html", "<!doctype html><title>t</title><p>x</p>");
  const served = w.helper.reviews.create({ target_path: page });
  const bound = w.helper.sites.bind({ root: fs.realpathSync.native(folder), mode: "folder", entry: "page.html" });
  const dev = w.helper.reviews.create({ origins: [DEV] });
  return Object.assign(w, { served, dev, site: protocol.siteOrigin(bound.name, w.helper.pagesPort) });
}

test("a page is told whether its own address is good for the review it names, as the real check would decide", async (t) => {
  const w = await world(t);
  const cases = [
    [w.dev, DEV, true],
    [w.dev, "http://127.0.0.1:4001", false],
    [w.dev, "null", false],
    [w.served, w.site, true],
    // Good for another review on this helper, so its preflight passes and its
    // real request is still refused.
    [w.dev, w.site, false],
    [w.served, DEV, false]
  ];
  for (const [review, origin, known] of cases) {
    const said = await health(w, review.id, origin);
    assert.equal(said.json.address_known, known, origin);
    assert.equal(said.headers["access-control-allow-origin"], origin, "and the page can read it");
    assert.equal((await poll(w, review, origin)).status, known ? 200 : 403, origin);
  }
});

test("an unrelated website learns nothing: a real review and a made-up one look the same to it", async (t) => {
  const w = await world(t);
  const real = await health(w, w.dev.id, "https://example.com");
  for (const id of ["r000000000000", "__proto__", "../x", "constructor"]) {
    const made = await health(w, id, "https://example.com");
    assert.deepEqual(made.json, real.json, id);
  }
  assert.equal(real.json.address_known, false);
});

test("health says nothing about an address when no review is named, or no page is asking", async (t) => {
  const w = await world(t);
  assert.equal("address_known" in (await health(w, null, DEV)).json, false);
  assert.equal("address_known" in (await health(w, w.dev.id, undefined)).json, false);
});

test("a review written to disk after the helper started is known the first time its page asks", async (t) => {
  const w = await world(t);
  const other = reviewsModule.createReviews({ dir: w.state, log: logModule.createEventLog({ dir: w.state }) });
  const late = other.create({ origins: [DEV] });
  assert.equal((await health(w, late.id, DEV)).json.address_known, true);
});

test("a retired review's own page is told it is retired, and nobody else learns anything", async (t) => {
  const w = await world(t);
  assert.equal((await health(w, w.served.id, w.site)).json.review_retired, undefined);
  w.helper.reviews.retire(w.served.id);
  w.helper.reviews.retire(w.dev.id);

  const own = (await health(w, w.served.id, w.site)).json;
  assert.equal(own.review_retired, true);
  assert.equal(own.address_known, false, "a retired review answers on no site");
  assert.equal((await health(w, w.dev.id, DEV)).json.review_retired, true, "nor does a dev server's page miss it");

  for (const origin of ["https://example.com", "null", "http://127.0.0.1:4001"]) {
    const real = (await health(w, w.served.id, origin)).json;
    assert.deepEqual(real, (await health(w, "r000000000000", origin)).json, origin);
  }
  // A registered site that does not hold the review's page is not told either.
  assert.equal((await health(w, w.dev.id, w.site)).json.review_retired, undefined);
});
