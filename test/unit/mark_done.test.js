// read-when: Changing Mark as done, which lets a reviewer close an outstanding card themselves, or when its tests fail.

// Mark as done: the reviewer closes an outstanding card themselves.
//
// Ken, 2026-10-12: "you should always be able to move a card to done when i
// request it, or i should be able to click the "ready" or "unhandled" and
// change it to done ... it's annoying to have leftover comments i can't get
// rid of". The card that prompted it was a hand edit the page check held open
// with handled_not_on_page, which neither the reviewer nor the agent could
// retire.
//
// What these tests pin, half by half:
//
// Folding a reply to a closed card is in test/unit/server/store/replies.test.ts.
// The lifecycle and merge halves are in test/unit/domain/lifecycle.test.ts and
// test/unit/browser/review-layer/storage/merge.test.ts.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/reply-unread.ts"));
const lifecycle = require("../../src/domain/lifecycle.ts");

function comment(overrides) {
  return record.newItem(
    Object.assign(
      {
        id: "itm_comment",
        kind: record.KIND.COMMENT,
        state: record.STATE.READY,
        note: "tighten this paragraph",
        page_origin: "http://127.0.0.1:4321",
        page_path: "/",
        page_title: "Plan",
        page_seq: 1
      },
      overrides || {}
    )
  );
}

// ---------------------------------------------------------------------------
// reply folding after a close
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// the rail's reading rule
// ---------------------------------------------------------------------------

test("a closed card never counts as an unread reply", () => {
  const answered = Object.assign(comment(), {
    state: record.STATE.NOT_HANDLED,
    reply: { status: "not_handled", agent: "claude", reason: "unclear", at: "2026-10-12T10:00:00.000Z" }
  });
  assert.deepEqual(record.unseenReplyIds([answered], {}), [answered.id], "unread before the close");
  const closed = lifecycle.closeItem(answered);
  assert.deepEqual(record.unseenReplyIds([closed], {}), [], "read once closed");
});

test("the skill tells an agent a closed item takes no reply", () => {
  assert.match(require("../support/skill.js").readSkillText(), /closed_by_reviewer: true/);
});
