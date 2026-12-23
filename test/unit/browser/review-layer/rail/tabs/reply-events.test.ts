/*
 * read-when: Changing src/browser/review-layer/rail/tabs/reply-events.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { readPolledEvent } from "../../../../../../src/browser/review-layer/rail/tabs/reply-events.ts";

const FOLDED = {
  event: "reply.folded",
  item: "itm_1",
  rev: 2,
  ts: "2026-08-19T10:00:00.000Z",
  accepted: true,
  state: "handled",
  reply: { status: "handled", agent: "claude", text: "Done.", files: ["a.md"], user_needs_to_see_reply: true }
};

test("a folded reply is read whole, and its time is the event's", () => {
  assert.deepEqual(readPolledEvent(FOLDED), {
    kind: "folded",
    item: "itm_1",
    rev: 2,
    accepted: true,
    state: "handled",
    notOnPage: false,
    reply: {
      status: "handled",
      agent: "claude",
      reason: null,
      text: "Done.",
      files: ["a.md"],
      at: "2026-08-19T10:00:00.000Z",
      user_needs_to_see_reply: true
    }
  });
});

test("a folded reply without a known status, an item or a revision is dropped, and so is anything that is no event", () => {
  for (const broken of [
    { ...FOLDED, reply: { status: "done" } },
    { ...FOLDED, reply: null },
    { ...FOLDED, item: "" },
    { ...FOLDED, item: undefined },
    { ...FOLDED, rev: "2" },
    { ...FOLDED, event: "item.ready" },
    null,
    "reply.folded",
    []
  ]) {
    assert.equal(readPolledEvent(broken), null, JSON.stringify(broken));
  }
});

test("only the literal true accepts, flags, and says the change is not on the page", () => {
  const read = readPolledEvent({
    ...FOLDED,
    accepted: "true",
    handled_not_on_page: 1,
    state: "somewhere",
    reply: { ...FOLDED.reply, user_needs_to_see_reply: "true", files: "a.md" }
  });
  assert.ok(read?.kind === "folded");
  assert.equal(read.accepted, false);
  assert.equal(read.notOnPage, false);
  assert.equal(read.state, null);
  assert.equal(read.reply.user_needs_to_see_reply, false);
  assert.deepEqual(read.reply.files, []);
});

test("a proofread question keeps the fixes that can be read", () => {
  const read = readPolledEvent({
    ...FOLDED,
    state: "ready",
    reply: {
      status: "question",
      text: "Two fixes.",
      proofread: true,
      suggestions: [{ block: 1, from: "place", to: "spot", extra: 1 }, { block: "1", from: "a", to: "b" }, null]
    }
  });
  assert.ok(read?.kind === "folded");
  assert.equal(read.reply.proofread, true);
  assert.deepEqual(read.reply.suggestions, [{ block: 1, from: "place", to: "spot" }]);
});

test("a line the server could not read names its file, its line and why", () => {
  const event = { event: "reply.rejected", file: "replies-claude.jsonl", line: 7, reason: "not JSON" };
  assert.deepEqual(readPolledEvent(event), { kind: "rejected", detail: "replies-claude.jsonl line 7: not JSON" });
  assert.deepEqual(readPolledEvent({ event: "reply.rejected" }), { kind: "rejected", detail: "a reply file line ?: unreadable" });
});

test("a read mark needs its item and its stamp", () => {
  const seen = { event: "reply.seen", item: "itm_1", stamp: "2026-08-19T10:00:00.000Z@2" };
  assert.deepEqual(readPolledEvent(seen), { kind: "seen", item: "itm_1", stamp: "2026-08-19T10:00:00.000Z@2" });
  assert.equal(readPolledEvent({ ...seen, stamp: null }), null);
  assert.equal(readPolledEvent({ ...seen, item: null }), null);
});
