/*
 * read-when: Changing src/browser/library-page/held-list.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { joinList } from "../../../../src/browser/library-page/held-list.ts";
import type { HeldList, Joined } from "../../../../src/browser/library-page/held-list.ts";

const row = (id: string): object => ({ id, last: "2026-01-01" });
const whole = (stamp: string | undefined, sessions: unknown): object => ({ attached: null, notice: null, state_dir: null, launch: { direct: false, host: null }, stamp, sessions });
const changes = (since: string, stamp: string, sessions: unknown[] = [], gone: string[] = [], over: object = {}): object => ({
  attached: null,
  notice: null,
  state_dir: null,
  launch: { direct: false, host: null },
  stamp,
  since,
  sessions,
  gone,
  ...over
});
const changed = (id: string, reviews: unknown[]): object => ({ id, last: "2026-01-02", reviews, gone_reviews: [] });

function heldOf(joined: Joined): HeldList {
  assert.ok(joined.kind === "new" || joined.kind === "same", joined.kind);
  return joined.held;
}

const first = (stamp: string): HeldList => heldOf(joinList(null, whole(stamp, [{ id: "s_1", last: "2026-01-01", reviews: [row("r_1")] }])));

test("a whole list is new, and its stamp is held", () => {
  const joined = joinList(null, whole("a.1", []));
  assert.equal(joined.kind, "new");
  assert.equal(heldOf(joined).stamp, "a.1");
});

test("a whole list with no stamp is held with none, and so is one with a record that changes could not be laid over", () => {
  assert.equal(heldOf(joinList(null, whole(undefined, []))).stamp, null);
  for (const sessions of [[1], [{ id: "s_1" }], [{ id: "s_1", reviews: [null] }]]) {
    const joined = joinList(null, whole("a.1", sessions));
    assert.equal(joined.kind, "new", JSON.stringify(sessions));
    assert.equal(heldOf(joined).stamp, null, JSON.stringify(sessions));
  }
});

test("what is no list is unreadable", () => {
  for (const value of [null, 7, "x", [], {}, { sessions: 3 }]) {
    assert.deepEqual(joinList(first("a.1"), value), { kind: "unreadable" }, JSON.stringify(value));
  }
});

test("changes with a damaged record ask for the whole list, so that one record does not stop every later poll", () => {
  for (const sessions of [[1], [{ id: "s_1" }], [changed("s_1", [null])]]) {
    assert.deepEqual(joinList(first("a.1"), changes("a.1", "a.2", sessions)), { kind: "ask-whole" }, JSON.stringify(sessions));
  }
});

test("changes since another stamp, or with no list or no stamp held, ask for the whole list", () => {
  for (const held of [null, heldOf(joinList(null, whole(undefined, []))), first("a.2")]) {
    assert.deepEqual(joinList(held, changes("a.1", "a.3")), { kind: "ask-whole" });
  }
});

test("changes with nothing in them keep the list and take the stamp", () => {
  const held = first("a.1");
  const joined = joinList(held, changes("a.1", "a.2"));
  assert.equal(joined.kind, "same");
  assert.equal(heldOf(joined).stamp, "a.2");
  assert.equal(heldOf(joined).value, held.value);
});

test("changes are laid over the list, and what stands above the sessions is the new answer's", () => {
  const held = first("a.1");
  const joined = joinList(held, changes("a.1", "a.2", [changed("s_2", [row("r_2")])]));
  assert.equal(joined.kind, "new");
  const sessions = heldOf(joined).value["sessions"];
  assert.ok(Array.isArray(sessions));
  assert.equal(sessions.length, 2);
  const before = held.value["sessions"];
  assert.ok(Array.isArray(before));
  assert.equal(sessions[1], before[0]);
  const above = joinList(held, changes("a.1", "a.2", [], [], { notice: "PROTO_CATALOG_UNREADABLE" }));
  assert.equal(above.kind, "new");
  assert.equal(heldOf(above).value["notice"], "PROTO_CATALOG_UNREADABLE");
});

test("a session that left is a new list", () => {
  const joined = joinList(first("a.1"), changes("a.1", "a.2", [], ["s_1"]));
  assert.equal(joined.kind, "new");
  assert.deepEqual(heldOf(joined).value["sessions"], []);
});
