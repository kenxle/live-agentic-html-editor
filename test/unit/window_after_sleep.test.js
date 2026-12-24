/*
 * read-when: Changing how the server notices that the computer slept, or when a second window takes a review just after it woke.
 */

"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const protocol = Object.assign({}, require("../../src/contract/headers.ts"), require("../../src/contract/routes.ts"));
const logModule = require("../../src/server/store/event-log.ts");
const reviewsModule = require("../../src/server/store/reviews.ts");
const service = require("../../src/server/main.ts");
const { onFreePort } = require("../helpers/free_port.js");

const ORIGIN = "http://127.0.0.1:4321";

test("the computer sleeps for a minute: a second window that asks first does not take the review", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-after-sleep-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const review = reviewsModule.createReviews({ dir, log: logModule.createEventLog({ dir }) }).create({ id: "slept", origins: [ORIGIN] });
  const { result: helper } = await onFreePort((port) => service.serve({ port, stateDir: dir, quiet: true, pagesPort: 0 }));
  t.after(() => helper.close());

  const claim = async (body) => {
    const answered = await fetch(helper.url + protocol.route("window.claim").path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        [protocol.HEADER.CLIENT]: "layer",
        [protocol.HEADER.TOKEN]: review.token
      },
      body: JSON.stringify({ review: "slept", ...body })
    });
    return { status: answered.status, ...(await answered.json()) };
  };
  const first = await claim({ window_id: "first" });
  assert.equal(first.status, 200, JSON.stringify(first));
  const held = { window_id: "first", session_secret: first.session_secret };
  assert.equal((await claim(held)).status, 200);

  const awake = Date.now;
  t.mock.method(Date, "now", () => awake() + 60 * 1000);
  assert.equal((await claim({ window_id: "second" })).status, 409, "the first window never left");
  assert.equal((await claim(held)).status, 200);
});
