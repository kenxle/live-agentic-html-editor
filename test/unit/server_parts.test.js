/*
 * read-when: Changing what the helper's parts are told of each other, or when a new comment reaches the Library or the menu bar late.
 */

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const auth = require("../../src/server/http/proof.ts");
const protocol = Object.assign({}, require("../../src/contract/headers.ts"), require("../../src/contract/routes.ts"), require("../../src/contract/events.ts"));
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"));
const sitesModule = require("../../src/server/sites/cli-secret.ts");
const { raw, sitesWorld, writeFile } = require("../helpers/sites_world.js");

const NOW = Date.parse("2026-12-01T12:00:00.000Z");
const PAGE = "<!doctype html><html><head><title>A page</title></head><body><p>words</p></body></html>";
// More than the Library looks at for one list, so a change in the rest is seen
// only because the server that wrote it says so.
const REVIEWS = 450;

test("a comment the server stores is in the menu bar's next answer and in the Library's next list", async (t) => {
  // The clock stands still, so neither of them is due to look at everything.
  const w = await sitesWorld(t, { helper: { now: () => NOW, schedule: () => null } });
  const secret = sitesModule.readCliSecret(w.state);
  const { helper } = w;

  function comment(review, id) {
    const item = record.newItem({
      id: "itm_" + id, kind: record.KIND.COMMENT, state: record.STATE.READY, note: "look", page_origin: "null", page_path: "/", page_title: "p", page_seq: 1
    });
    helper.log.append(review, [protocol.newEvent({
      event: protocol.EVENT.ITEM_READY, event_id: "ev_" + id, review, item: item.id, rev: item.rev,
      page_path: "/", page_title: "p", page_seq: 1, payload: { draft: false, record: item }
    })]);
  }

  const ids = [];
  for (let i = 0; i < REVIEWS; i += 1) {
    const file = writeFile(path.join(w.home, "docs", "d" + i), "a.html", PAGE);
    ids.push(helper.reviews.create({ id: "r" + String(i).padStart(4, "0"), origins: ["null"], agent_session_id: "s_a", target_path: file }).id);
    fs.utimesSync(file, 1, 1);
    comment(ids[i], "first" + i);
  }

  async function menu() {
    const target = protocol.route("summary.read").path + "?v=" + protocol.SUMMARY_VERSION;
    const nonce = crypto.randomBytes(16).toString("hex");
    const proof = auth.hmacHex(secret, auth.proofSignedString("GET", target, String(NOW), nonce, auth.sha256Hex(Buffer.from(""))));
    const answer = await raw(helper.port, { path: target, headers: {
      host: "127.0.0.1:" + helper.port, [protocol.HEADER.PROOF_TS]: String(NOW), [protocol.HEADER.PROOF_NONCE]: nonce, [protocol.HEADER.PROOF]: proof
    } });
    assert.equal(answer.status, 200, answer.text);
    return answer.json;
  }

  async function library() {
    const route = protocol.route("catalog.list");
    const answer = await raw(helper.pagesPort, { method: route.method, path: route.path, body: route.method === "POST" ? "{}" : undefined, headers: {
      host: "library.lahe.localhost:" + helper.pagesPort, origin: "http://library.lahe.localhost:" + helper.pagesPort, "sec-fetch-site": "same-origin",
      "content-type": "application/json", "x-lahe-client": "catalog", "x-lahe-token": helper.catalog.token
    } });
    assert.equal(answer.status, 200, answer.text);
    return answer.json;
  }

  const settled = async () => {
    let answer = await menu();
    while (answer.still_reading) answer = await menu();
    return answer.waiting_on_agents.count;
  };
  const waiting = async () => (await library()).sessions.flatMap((session) => session.reviews).map((row) => row.waiting);

  assert.equal(await settled(), REVIEWS);
  assert.deepEqual([...new Set(await waiting())], [1]);
  ids.forEach((id, i) => comment(id, "second" + i));
  assert.deepEqual([...new Set(await waiting())], [2], "no review is still listed as it was");
  assert.equal(await settled(), REVIEWS * 2);
});
