/*
 * read-when: Changing src/browser/review-layer/rail/tabs/continuing.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createContinuing } from "../../../../../../src/browser/review-layer/rail/tabs/continuing.ts";
import type { Continuing } from "../../../../../../src/browser/review-layer/rail/tabs/continuing.ts";
import { foldReply } from "../../../../../../src/browser/review-layer/rail/tabs/reply-fold.ts";
import { createRecordKeeper } from "../../../../../../src/browser/review-layer/rail/tabs/record-keeper.ts";
import type { RecordKeeper } from "../../../../../../src/browser/review-layer/rail/tabs/record-keeper.ts";
import type { Store } from "../../../../../../src/browser/review-layer/storage/store.ts";
import { STATE, TOOL_ROUND } from "../../../../../../src/contract/record.ts";
import type { Item } from "../../../../../../src/contract/record.ts";
import { PAGE_CHECK_STAMP_NOTE } from "../../../../../../src/domain/page-check.ts";
import { toolRoundOf } from "../../../../../../src/domain/tool-round.ts";
import { fakeStorage } from "../../support/fake-storage.ts";
import type { FakeStorage } from "../../support/fake-storage.ts";
import { storeOver } from "../../support/store-fixtures.ts";
import { REVIEW, answer, answered, comment, fixtures, foldedEvent, question, refusal } from "./tab-fixtures.ts";

const ITEMS = "lahe.item.v2:";

interface World {
  readonly storage: FakeStorage;
  readonly store: Store;
  readonly records: RecordKeeper;
  readonly continuing: Continuing;
  readonly posted: Item[];
  readonly steps: string[];
  readOnly: boolean;
  held: boolean;
  taken: boolean;
}

function world(...items: readonly Item[]): World {
  const storage = fakeStorage();
  const store = storeOver(storage);
  for (const item of items) store.write(REVIEW, item);
  const posted: Item[] = [];
  const steps: string[] = [];
  const written = {
    read: store.read,
    readItem: store.readItem,
    write: (review: string, item: Item): Item => {
      steps.push("record");
      return store.write(review, item);
    }
  };
  const records = createRecordKeeper(written, REVIEW, () => undefined);
  const made = { storage, store, records, posted, steps, readOnly: false, held: false, taken: true };
  const continuing = createContinuing({
    records,
    post: (item) => {
      steps.push("event");
      if (made.taken) posted.push(item);
      return made.taken;
    },
    readDraft: (id) => store.readFollowupDraft(REVIEW, id),
    clearDraft: (id) => {
      steps.push("draft");
      store.clearFollowupDraft(REVIEW, id);
    },
    isReadOnly: () => made.readOnly,
    isHeld: () => made.held
  });
  return Object.assign(made, { continuing });
}

test("a follow-up archives the answer, moves the revision once and is ready again", () => {
  const item = answered(comment(), refusal({ agent: "codex" }));
  const { continuing, store, posted } = world(item);
  store.writeFollowupDraft(REVIEW, item.id, "Use docs/source.md.");
  const sent = continuing.followUp(item.id, "Use docs/source.md.");
  assert.ok(sent.kind === "sent");
  assert.equal(sent.quiet, false);
  assert.equal(sent.notice, "Follow-up saved. It is on its way to the agent.");
  const stored = store.readItem(REVIEW, item.id);
  assert.equal(stored?.rev, item.rev + 1);
  assert.equal(stored.state, STATE.READY);
  assert.equal(stored.note, "Use docs/source.md.");
  assert.equal(stored.reply, null);
  assert.equal(stored.thread[0]?.agent.reason, "no such file");
  assert.deepEqual(posted, [sent.next]);
  assert.equal(store.readFollowupDraft(REVIEW, item.id), "");
});

test("blank words, no answer, no record, a read-only window and a refused send change nothing", () => {
  const item = answered(comment(), refusal());
  const open = comment();
  const here = world(item, open);
  here.store.writeFollowupDraft(REVIEW, item.id, "a private draft");
  assert.equal(here.continuing.followUp(item.id, "  \n").kind, "refused");
  assert.equal(here.continuing.followUp(open.id, "words").kind, "refused");
  assert.equal(here.continuing.followUp("itm_gone", "words").kind, "refused");
  here.readOnly = true;
  assert.equal(here.continuing.followUp(item.id, "words").kind, "refused");
  assert.equal(here.continuing.reopen(item.id, {}).kind, "refused");
  here.readOnly = false;
  here.taken = false;
  assert.equal(here.continuing.followUp(item.id, "words").kind, "refused");
  assert.deepEqual(here.store.readItem(REVIEW, item.id), item);
  assert.equal(here.store.readFollowupDraft(REVIEW, item.id), "a private draft");
  assert.deepEqual(here.steps, ["event"]);
});

test("the event is queued before the record is written, and the draft goes last", () => {
  const item = answered(comment(), answer());
  const { continuing, steps } = world(item);
  continuing.followUp(item.id, "words");
  assert.deepEqual(steps, ["event", "record", "draft"]);
});

test("when queueing fails, the answer, the draft and the record stay", () => {
  const item = answered(comment(), answer());
  const { store, records } = world(item);
  store.writeFollowupDraft(REVIEW, item.id, "durable draft");
  const broken = createContinuing({
    records,
    post: () => {
      throw new Error("outbox full");
    },
    readDraft: () => "",
    clearDraft: (id) => {
      store.clearFollowupDraft(REVIEW, id);
    },
    isReadOnly: () => false,
    isHeld: () => false
  });
  assert.throws(() => broken.followUp(item.id, "durable draft"), /outbox full/);
  assert.deepEqual(store.readItem(REVIEW, item.id), item);
  assert.equal(store.readFollowupDraft(REVIEW, item.id), "durable draft");
});

test("a record write that fails for another reason is thrown, with the event queued and the draft kept", () => {
  const item = answered(comment(), answer());
  const { store } = world(item);
  store.writeFollowupDraft(REVIEW, item.id, "queued even so");
  const posted: Item[] = [];
  const broken = createContinuing({
    records: createRecordKeeper(
      { read: store.read, readItem: store.readItem, write: () => { throw new Error("record broken"); } }, REVIEW, () => undefined
    ),
    post: (next) => posted.push(next) > 0,
    readDraft: () => "",
    clearDraft: (id) => {
      store.clearFollowupDraft(REVIEW, id);
    },
    isReadOnly: () => false,
    isHeld: () => false
  });
  assert.throws(() => broken.followUp(item.id, "queued even so"), /record broken/);
  assert.equal(posted[0]?.note, "queued even so");
  assert.equal(store.readFollowupDraft(REVIEW, item.id), "queued even so");
});

test("when only the record finds storage full, the follow-up is sent once and shown as sent", () => {
  const item = answered(comment(), refusal());
  const { continuing, storage, store, records, posted } = world(item);
  storage.refuse = ITEMS;
  const sent = continuing.followUp(item.id, "Use docs/source.md.");
  assert.equal(sent.kind, "sent");
  assert.equal(records.item(item.id)?.note, "Use docs/source.md.");
  assert.equal(continuing.followUp(item.id, "Use docs/source.md.").kind, "refused", "a second press has nothing to answer");
  assert.equal(posted.length, 1);
  storage.refuse = null;
  records.retry();
  assert.equal(store.readItem(REVIEW, item.id)?.rev, item.rev + 1);
});

test("a proofreading answer is sent from its button, and only while the question stands", () => {
  const asked = fixtures.proofreadQuestion();
  const { continuing, posted } = world(asked);
  const sent = continuing.answerProofread(asked.id, "use");
  assert.ok(sent.kind === "sent");
  assert.equal(sent.notice, "Waiting on the agent");
  assert.equal(sent.next.note, "Use the fixes you listed. Change nothing else.");
  assert.equal(continuing.answerProofread(asked.id, "keep").kind, "refused");
  assert.equal(posted.length, 1);

  const other = fixtures.proofreadQuestion();
  const second = world(other, comment());
  assert.equal(second.continuing.answerProofread(other.id, "keep").kind, "sent");
  assert.equal(second.posted[0]?.note, "Keep mine as written. No changes.");
});

test("Use the fixes is refused when a fix does not apply", () => {
  const asked = fixtures.proofreadQuestion();
  assert.ok(asked.reply);
  const item: Item = { ...asked, reply: { ...asked.reply, suggestions: [{ block: 0, from: "not there", to: "x" }] } };
  assert.equal(world(item).continuing.answerProofread(item.id, "use").kind, "refused");
});

test("a reopen carries the same words back, with the caller's line or the follow-up's", () => {
  const item = answered(comment(), answer());
  const said = world(item).continuing.reopen(item.id, { notice: "Your version is back in front of the agent." });
  assert.ok(said.kind === "sent");
  assert.equal(said.notice, "Your version is back in front of the agent.");
  assert.equal(said.next.note, item.note);
  assert.equal(said.next.thread.length, 1);
  assert.equal(toolRoundOf(said.next), null);
  const plain = world(item).continuing.reopen(item.id, { note: "Put my wording back." });
  assert.ok(plain.kind === "sent");
  assert.equal(plain.notice, "Follow-up saved. It is on its way to the agent.");
  assert.equal(plain.next.note, "shorten this heading\n\nPut my wording back.");
});

test("a reopen does nothing while a follow-up is being written", () => {
  const item = answered(comment(), answer());
  const { continuing, store, posted } = world(item);
  store.writeFollowupDraft(REVIEW, item.id, "half a though");
  assert.equal(continuing.reopen(item.id, {}).kind, "refused");
  assert.equal(posted.length, 0);
  store.writeFollowupDraft(REVIEW, item.id, "  ");
  assert.equal(continuing.reopen(item.id, {}).kind, "sent");
});

test("the page check's reopen is a tool round: quiet, with nothing to say, and marked in history later", () => {
  const item = answered(comment(), answer());
  const { continuing, records } = world(item);
  const sent = continuing.reopen(item.id, {
    note: PAGE_CHECK_STAMP_NOTE,
    notice: null,
    tool: TOOL_ROUND.PAGE_CHECK_STAMP,
    pageCheck: true
  });
  assert.ok(sent.kind === "sent");
  assert.equal(sent.quiet, true);
  assert.equal(sent.notice, null);
  assert.equal(toolRoundOf(sent.next), TOOL_ROUND.PAGE_CHECK_STAMP);
  assert.match(sent.next.note ?? "", /stamp did not reach the source/);
  records.keep(answered(sent.next, answer({ at: "2026-08-19T11:00:00.000Z" })));
  const followed = continuing.followUp(item.id, "one more thing");
  assert.ok(followed.kind === "sent");
  assert.deepEqual(followed.next.thread.map((round) => round.tool), [undefined, TOOL_ROUND.PAGE_CHECK_STAMP]);
});

test("the answer the reviewer went past cannot close the item again", () => {
  const item = comment();
  const held = answered(item, answer());
  const { continuing } = world(held);
  const sent = continuing.reopen(item.id, {});
  assert.ok(sent.kind === "sent");
  assert.equal(foldReply(sent.next, foldedEvent(item, answer())).kind, "nothing");
  assert.equal(foldReply(sent.next, foldedEvent(item, question({ at: "2026-08-19T10:30:00.000Z" }))).kind, "stale");
});

test("with Hold on, a follow-up says that it waits with the other held messages", () => {
  const item = answered(comment(), question());
  const w = world(item);
  w.held = true;
  const sent = w.continuing.followUp(item.id, "this one");
  assert.ok(sent.kind === "sent");
  assert.equal(sent.notice, "Follow-up saved. It waits with your other held messages.");
});
