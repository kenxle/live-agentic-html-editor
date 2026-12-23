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
//   folding     a reply after the close is refused, and the page check never
//               runs for it
//
// The lifecycle and merge halves are in test/unit/domain/lifecycle.test.ts and
// test/unit/browser/review-layer/storage/merge.test.ts.
//
// Real log, real reply files, real folder, as reply_folding.test.js does.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const logModule = require("../../src/service/log.js");
const stateDir = require("../../src/service/state_dir.js");
const protocol = require("../../src/shared/protocol.js");
const record = require("../../src/shared/record.js");
const lifecycle = require("../../src/shared/lifecycle.js");
const replies = require("../../src/service/replies.js");
const projection = require("../../src/service/projection.js");
const tabDone = require("../../src/layer/tab_done.js");

const REVIEW = "mark-done-review";
const F = record.FIELD;

function freshDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-mark-done-"));
}

let counter = 0;
function eventId() {
  counter += 1;
  return "evt_mark_done_" + counter;
}

function postItem(log, item, type) {
  return log.append(REVIEW, [
    protocol.newEvent({
      event: type,
      event_id: eventId(),
      review: REVIEW,
      item: item[F.ID],
      rev: item[F.REV],
      page_path: item[F.PAGE_PATH],
      page_title: item[F.PAGE_TITLE],
      page_seq: item[F.PAGE_SEQ],
      payload: { draft: record.isDraft(item), record: item }
    })
  ]);
}

function postClose(log, id, rev) {
  return log.append(REVIEW, [
    protocol.newEvent({
      event: protocol.EVENT.ITEM_CLOSED,
      event_id: eventId(),
      review: REVIEW,
      item: id,
      rev: rev,
      ts: "2026-10-12T12:00:00.000Z"
    })
  ]);
}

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

function handEdit(overrides) {
  return record.newItem(
    Object.assign(
      {
        id: "itm_edit",
        kind: record.KIND.EDIT,
        state: record.STATE.READY,
        before: "Nine clients checked in this week.",
        after: "Nine clients checked in on Monday.",
        page_origin: "http://127.0.0.1:4321",
        page_path: "/",
        page_title: "Plan",
        page_seq: 1
      },
      overrides || {}
    )
  );
}

function writeReplies(dir, lines) {
  fs.appendFileSync(
    stateDir.replyFilePath(dir, REVIEW, "replies-claude.jsonl"),
    lines.map((l) => JSON.stringify(l) + "\n").join(""),
    { mode: 0o600 }
  );
}

function setup(options) {
  const dir = freshDir();
  const log = logModule.createEventLog({ dir: dir });
  stateDir.ensureReviewDir(dir, REVIEW);
  const folder = replies.createReplyFolder(Object.assign({ dir: dir, log: log }, options || {}));
  return { dir, log, folder };
}

function itemOf(log, id) {
  return projection.itemsFrom(log.read(REVIEW)).find((item) => item.id === id) || null;
}

// ---------------------------------------------------------------------------
// reply folding after a close
// ---------------------------------------------------------------------------

test("folding: a handled reply after the close is refused, and the page check never runs", () => {
  let checks = 0;
  const pageShows = () => {
    checks += 1;
    return false;
  };
  const { dir, log, folder } = setup({ pageShows: pageShows });
  const item = handEdit();
  postItem(log, item, protocol.EVENT.ITEM_READY);
  writeReplies(dir, [{ item: item.id, rev: 1, status: "not_handled", agent: "claude", reason: "no" }]);
  folder.fold(REVIEW);
  postClose(log, item.id, 1);

  writeReplies(dir, [{ item: item.id, rev: 1, status: "handled", agent: "claude", text: "did it after all" }]);
  const summary = folder.fold(REVIEW);
  assert.equal(summary.accepted.length, 0);
  assert.equal(summary.refused.length, 1);
  assert.match(summary.refused[0].refusal, /marked this item done/);
  assert.equal(checks, 0, "the page check never runs on a closed item");

  const after = itemOf(log, item.id);
  assert.ok(record.isClosedByReviewer(after), "the close stands");
  assert.equal(after.reply.status, "not_handled", "the refused line is not the item's reply");
});

test("folding: a question after the close is refused too", () => {
  const { dir, log, folder } = setup();
  const item = comment();
  postItem(log, item, protocol.EVENT.ITEM_READY);
  postClose(log, item.id, 1);
  writeReplies(dir, [{ item: item.id, rev: 1, status: "question", agent: "claude", text: "which paragraph?" }]);
  const summary = folder.fold(REVIEW);
  assert.equal(summary.refused.length, 1);
  assert.ok(record.isClosedByReviewer(itemOf(log, item.id)));
});

test("folding: an accepted fold written before the close was folded cannot reopen it", () => {
  const { log } = setup();
  const item = comment();
  postItem(log, item, protocol.EVENT.ITEM_READY);
  postClose(log, item.id, 1);
  log.append(REVIEW, [
    protocol.newEvent({
      event: protocol.EVENT.REPLY_FOLDED,
      event_id: eventId(),
      review: REVIEW,
      item: item.id,
      rev: 1,
      payload: { accepted: true, state: "not_handled", reply: { status: "not_handled", agent: "claude" } }
    })
  ]);
  assert.ok(record.isClosedByReviewer(itemOf(log, item.id)));
});

// ---------------------------------------------------------------------------
// the rail's reading rule
// ---------------------------------------------------------------------------

test("a closed card never counts as an unread reply", () => {
  const answered = Object.assign(comment(), {
    state: record.STATE.NOT_HANDLED,
    reply: { status: "not_handled", agent: "claude", reason: "unclear", at: "2026-10-12T10:00:00.000Z" }
  });
  assert.deepEqual(tabDone.unseenReplyIds([answered], {}), [answered.id], "unread before the close");
  const closed = lifecycle.closeItem(answered);
  assert.deepEqual(tabDone.unseenReplyIds([closed], {}), [], "read once closed");
});

test("the skill tells an agent a closed item takes no reply", () => {
  assert.match(require("../support/skill.js").readSkillText(), /closed_by_reviewer: true/);
});
