/*
 * read-when: Changing src/server/library/action-bodies.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseOpen, parseRename, parseRequest, parseStar } from "../../../../src/server/library/action-bodies.ts";

const PARSERS = [parseOpen, parseStar, parseRename, parseRequest];

test("a review id that is not a safe id is refused by every parser, before anything else", () => {
  for (const body of [null, undefined, "r_doc", [], {}, { review: "../x" }, { review: 7 }, { review: "" }]) {
    for (const parse of PARSERS) {
      const out = parse(body);
      assert.ok(!out.ok, JSON.stringify(body));
      assert.equal(out.detail, "review must be a review id");
    }
  }
});

test("handoff and confirmed are true only when they are true", () => {
  for (const given of [1, "true", "false", {}, [], null, undefined, false]) {
    const open = parseOpen({ review: "r_doc", handoff: given, confirmed: given });
    assert.ok(open.ok);
    assert.deepEqual([open.value.handoff, open.value.confirmed], [false, false], JSON.stringify(given));
    const request = parseRequest({ review: "r_doc", action: "launch", confirmed: given });
    assert.ok(request.ok);
    assert.equal(request.value.confirmed, false);
  }
  const yes = parseOpen({ review: "r_doc", handoff: true, confirmed: true });
  assert.ok(yes.ok);
  assert.deepEqual([yes.value.handoff, yes.value.confirmed], [true, true]);
});

test("starred is a boolean, action is one of two, and nothing else is looked at", () => {
  const star = parseStar({ review: "r_doc", starred: "x" });
  assert.ok(!star.ok);
  assert.equal(star.detail, "starred must be true or false");
  const request = parseRequest({ review: "r_doc", action: "pickup; rm" });
  assert.ok(!request.ok);
  assert.equal(request.detail, "action must be one of pickup, launch");
  const extra = parseStar({ review: "r_doc", starred: false, path: "/etc", url: "x" });
  assert.deepEqual(extra, { ok: true, value: { review: "r_doc", starred: false } });
});

test("rename takes a review or a session, never both, and never legacy", () => {
  assert.deepEqual(parseRename({ review: "r_doc", name: "n" }), { ok: true, value: { kind: "review", review: "r_doc", name: "n" } });
  assert.deepEqual(parseRename({ session: "s_one", name: "" }), { ok: true, value: { kind: "session", session: "s_one", name: "" } });
  const both = parseRename({ session: "s_one", review: "r_doc", name: "n" });
  assert.ok(!both.ok);
  assert.equal(both.detail, "rename one thing: a review or a session");
  for (const session of ["legacy", "../x", 4]) {
    const out = parseRename({ session, name: "n" });
    assert.ok(!out.ok);
    assert.equal(out.detail, "session must be an agent session id");
  }
  const noName = parseRename({ review: "r_doc", name: 4 });
  assert.ok(!noName.ok);
  assert.equal(noName.detail, "name must be a string; an empty one clears it");
});
