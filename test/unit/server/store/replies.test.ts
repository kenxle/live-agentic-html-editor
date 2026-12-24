/*
 * read-when: Changing src/server/store/replies.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { EVENT, newEvent } from "../../../../src/contract/events.ts";
import type { EventType } from "../../../../src/contract/events.ts";
import type { JsonObject } from "../../../../src/contract/json-object.ts";
import { KIND, STATE } from "../../../../src/contract/record.ts";
import type { Item } from "../../../../src/contract/record.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import type { SafeId } from "../../../../src/contract/safe-id.ts";
import { bumpRev, newItem } from "../../../../src/domain/item-revisions.ts";
import { isClosedByReviewer, isDraft } from "../../../../src/domain/item-status.ts";
import { followUp } from "../../../../src/domain/thread.ts";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import type { EventLog } from "../../../../src/server/store/event-log.ts";
import { createReplyFolder, foldEventId } from "../../../../src/server/store/replies.ts";
import type { PageShows, ReplyFolder } from "../../../../src/server/store/replies.ts";
import { itemsFrom } from "../../../../src/server/store/review-fold.ts";
import { ensureReviewDir, serverLogPath, replyFilePath, reviewDir } from "../../../../src/server/store/state-dir.ts";

const REVIEW = "reply-fold-review";
const REASON = "The source keeps ten minutes on purpose; see the coach's note.";

function safe(id: string): SafeId {
  assert.ok(isSafeId(id));
  return id;
}

interface Rig {
  readonly dir: string;
  readonly log: EventLog;
  readonly folder: ReplyFolder;
  post(item: Item, type?: EventType): void;
  close(item: Item): void;
  write(file: string, ...lines: (JsonObject | string)[]): void;
  add(file: string, ...lines: (JsonObject | string)[]): void;
  again(options?: { readonly pageShows?: PageShows }): ReplyFolder;
  items(): Item[];
  item(id: string): Item;
  logged(type: EventType): readonly Record<string, unknown>[];
  said(): string;
}

let eventCounter = 0;

function text(line: JsonObject | string): string {
  return typeof line === "string" ? line : JSON.stringify(line) + "\n";
}

function rig(t: TestContext, options: { readonly pageShows?: PageShows } = {}): Rig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-replies-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const log = createEventLog({ dir });
  ensureReviewDir(dir, REVIEW);
  const append = (input: Omit<Parameters<typeof newEvent>[0], "review" | "event_id">): void => {
    eventCounter += 1;
    log.append(REVIEW, [newEvent({ ...input, review: safe(REVIEW), event_id: "evt_" + String(eventCounter) })]);
  };
  const at = (file: string): string => replyFilePath(dir, REVIEW, file);
  const items = (): Item[] => itemsFrom(log.read(REVIEW));
  return {
    dir,
    log,
    folder: createReplyFolder({ dir, log, ...options }),
    post(item, type) {
      append({
        event: type ?? EVENT.ITEM_READY,
        item: item.id,
        rev: item.rev,
        page_path: item.page_path,
        page_title: item.page_title,
        page_seq: item.page_seq,
        payload: { draft: isDraft(item), record: { ...item } }
      });
    },
    close(item) {
      append({ event: EVENT.ITEM_CLOSED, item: item.id, rev: item.rev, ts: "2026-10-12T12:00:00.000Z" });
    },
    write(file, ...lines) {
      fs.writeFileSync(at(file), lines.map(text).join(""), { mode: 0o600 });
    },
    add(file, ...lines) {
      fs.appendFileSync(at(file), lines.map(text).join(""), { mode: 0o600 });
    },
    again: (more = {}) => createReplyFolder({ dir, log, ...more }),
    items,
    item(id) {
      const found = items().find((one) => one.id === id);
      assert.ok(found, "no item " + id);
      return found;
    },
    logged: (type) => log.read(REVIEW).flatMap((event) => (event.event === type ? [{ ...event }] : [])),
    said: () => (fs.existsSync(serverLogPath(dir)) ? fs.readFileSync(serverLogPath(dir), "utf8") : "")
  };
}

function readyItem(overrides: Partial<Parameters<typeof newItem>[0]> = {}): Item {
  return newItem({
    id: "itm_ready",
    kind: KIND.EDIT,
    state: STATE.READY,
    note: "say which one you will text first",
    before: "Nine clients checked in this week.",
    after: "Nine clients checked in this week. Say which one you will text first.",
    page_origin: "http://127.0.0.1:4321",
    page_path: "/",
    page_title: "Coach",
    page_seq: 1,
    ...overrides
  });
}

function line(item: Item | string, status = "handled", more: JsonObject = {}): JsonObject {
  return { item: typeof item === "string" ? item : item.id, rev: 1, status, agent: "claude", ...more };
}

function notDrawn(): Error {
  return Object.assign(new Error("not drawn yet"), { pending: true, ready: Promise.resolve() });
}

test("a reply naming a stale revision is refused and the reworded item stays outstanding", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  r.post(bumpRev(item, { after: (item.after ?? "") + " And say it by lunch." }), EVENT.ITEM_CONTENT);
  assert.equal(r.item(item.id).rev, 2, "the rewording landed");
  r.write("replies-claude.jsonl", line(item));
  const summary = r.folder.fold(REVIEW);
  assert.equal(summary.accepted.length, 0);
  assert.match(summary.refused[0]?.refusal ?? "", /rev 1/);
  const after = r.item(item.id);
  assert.equal(after.state, STATE.READY, "the rewording stays outstanding");
  assert.equal(after.rev, 2);
  assert.equal(after.reply, null, "a refused reply is not the item's reply");
  assert.deepEqual(r.logged(EVENT.REPLY_FOLDED).map((one) => one["accepted"]), [false]);
});

test("a reply naming the current revision retires the item", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  r.write("replies.jsonl", line(item, "handled", { files: ["app/views/home.html.erb"] }));
  assert.equal(r.folder.fold(REVIEW).accepted.length, 1);
  const after = r.item(item.id);
  assert.equal(after.state, STATE.HANDLED);
  assert.equal(after.reply?.agent, "claude");
  assert.deepEqual(after.reply.files, ["app/views/home.html.erb"]);
});

test("the needs-to-see flag survives the fold, and an unflagged reply folds as false", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  r.write("replies.jsonl", line(item, "handled", { text: "Done, shorter heading.", user_needs_to_see_reply: true }));
  r.folder.fold(REVIEW);
  assert.equal(r.item(item.id).reply?.user_needs_to_see_reply, true);
  const routine = readyItem({ id: "itm_routine" });
  r.post(routine);
  r.write("replies-codex.jsonl", line(routine, "handled", { agent: "codex" }));
  r.folder.fold(REVIEW);
  assert.equal(r.item(routine.id).reply?.user_needs_to_see_reply, false, "absent means no, not unknown");
});

test("two reply files answering one item at one revision fold deterministically, both lines kept", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  r.write("replies-alpha.jsonl", line(item, "handled", { agent: "alpha" }));
  r.write("replies-zulu.jsonl", line(item, "not_handled", { agent: "zulu", reason: "the file is generated" }));
  assert.equal(r.folder.fold(REVIEW).accepted.length, 2, "both lines folded");
  assert.equal(r.item(item.id).state, STATE.NOT_HANDLED);
  assert.equal(r.item(item.id).reply?.agent, "zulu");
  const agents = (): unknown[] => r.logged(EVENT.REPLY_FOLDED).map((one) => one["reply"]);
  assert.equal(agents().length, 2);
  const again = r.again().fold(REVIEW);
  assert.equal(again.accepted.length, 0, "a re-fold passes over what the log holds");
  assert.equal(agents().length, 2, "and appends nothing new");
  assert.equal(r.item(item.id).reply?.agent, "zulu");
});

test("a continuation archives the helper's same-revision winning reply", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  r.write("replies-alpha.jsonl", line(item, "handled", { agent: "alpha" }));
  r.folder.fold(REVIEW);
  const browserCopy = r.item(item.id);
  r.write("replies-zulu.jsonl", line(item, "not_handled", { agent: "zulu", reason: "newer answer" }));
  r.folder.fold(REVIEW);
  r.post(followUp(browserCopy, "That answers it. Please continue."));
  const after = r.item(item.id);
  assert.equal(after.rev, 2);
  assert.equal(after.thread.length, 1);
  assert.equal(after.thread[0]?.agent.agent, "zulu");
  assert.equal(after.thread[0].agent.reason, "newer answer");
});

test("a higher revision beats a later arrival", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  r.post(bumpRev(item, { after: (item.after ?? "") + " Today." }), EVENT.ITEM_CONTENT);
  r.write("replies-alpha.jsonl", line(item, "handled", { rev: 2, agent: "alpha" }));
  r.write("replies-zulu.jsonl", line(item, "not_handled", { agent: "zulu", reason: "stale read" }));
  r.folder.fold(REVIEW);
  assert.equal(r.item(item.id).state, STATE.HANDLED);
  assert.equal(r.item(item.id).reply?.agent, "alpha");
});

test("a torn final line is held, and folded once when it completes", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  const whole = text(line(item));
  r.write("replies.jsonl", whole.slice(0, -6));
  const first = r.folder.fold(REVIEW);
  assert.equal(first.accepted.length, 0, "a torn final line is held, never half-parsed");
  assert.equal(first.rejected.length, 0, "and it is not reported as malformed");
  r.add("replies.jsonl", whole.slice(-6));
  assert.equal(r.folder.fold(REVIEW).accepted.length, 1);
  assert.equal(r.item(item.id).state, STATE.HANDLED);
  assert.equal(r.folder.fold(REVIEW).accepted.length, 0, "and folds exactly once");
});

test("a malformed line is skipped, the file and the line number are named, and the reader lives", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  r.write("replies-claude.jsonl", "{not json at all\n", line(item));
  const summary = r.folder.fold(REVIEW);
  assert.equal(summary.rejected[0]?.file, "replies-claude.jsonl");
  assert.equal(summary.rejected[0].line, 1, "1-based, the way an editor counts");
  assert.equal(summary.accepted.length, 1);
  const [rejected] = r.logged(EVENT.REPLY_REJECTED);
  assert.equal(rejected?.["line"], 1);
  assert.match(String(rejected["reason"]), /not JSON/);
});

test("a truncated file resets its place and re-folds without duplicating", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  r.write("replies.jsonl", line(item), line(item));
  r.folder.fold(REVIEW);
  const folded = r.logged(EVENT.REPLY_FOLDED).length;
  r.write("replies.jsonl", line(item));
  assert.equal(r.folder.fold(REVIEW).refolded, true);
  assert.equal(r.logged(EVENT.REPLY_FOLDED).length, folded);
});

test("an unsafe agent segment in a filename is ignored, reported, and said once", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  fs.writeFileSync(path.join(reviewDir(r.dir, REVIEW), "replies-..%2fetc.jsonl"), text(line(item)));
  const summary = r.folder.fold(REVIEW);
  assert.equal(summary.accepted.length, 0);
  assert.equal(summary.ignoredFiles.length, 1);
  r.folder.fold(REVIEW);
  assert.equal(r.said().split("ignoring reply file").length, 2);
  assert.equal(r.item(item.id).state, STATE.READY);
});

test("the line's agent beats the filename's", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  r.write("replies-fromfile.jsonl", line(item, "question", { agent: "fromline", text: "which heading?" }));
  r.folder.fold(REVIEW);
  const after = r.item(item.id);
  assert.equal(after.reply?.agent, "fromline");
  assert.equal(after.state, STATE.READY, "a question leaves the item outstanding");
  assert.equal(after.reply.text, "which heading?");
});

test("an agent with no name in its line is named by its file, and by nothing when there is neither", (t) => {
  const r = rig(t);
  const item = readyItem();
  const second = readyItem({ id: "itm_two" });
  r.post(item);
  r.post(second);
  r.write("replies-claude.jsonl", { item: item.id, rev: 1, status: "handled" });
  r.write("replies.jsonl", { item: second.id, rev: 1, status: "handled" });
  r.folder.fold(REVIEW);
  assert.equal(r.item(item.id).reply?.agent, "claude");
  assert.equal(r.item(second.id).reply?.agent, null);
});

test("an agent may not retire an item that is not ready", (t) => {
  const r = rig(t);
  const draft = readyItem({ id: "itm_draft", state: STATE.DRAFT, note: "half a thought" });
  r.post(draft, EVENT.ITEM_CREATED);
  r.write("replies.jsonl", line(draft));
  const summary = r.folder.fold(REVIEW);
  assert.match(summary.refused[0]?.refusal ?? "", /only a ready item is actionable/);
  assert.equal(r.item(draft.id).state, STATE.DRAFT);
});

test("a proofread question keeps proofread and its suggestions, and a plain question keeps neither", (t) => {
  const r = rig(t);
  const proof = readyItem({ id: "itm_proof" });
  const plain = readyItem({ id: "itm_plain" });
  r.post(proof);
  r.post(plain);
  r.write(
    "replies.jsonl",
    line(proof, "question", { text: "One fix?", proofread: true, suggestions: [{ block: 0, from: "Nine", to: "Ten" }] }),
    line(plain, "question", { text: "Which client?" })
  );
  r.folder.fold(REVIEW);
  const kept = r.item(proof.id).reply;
  assert.equal(kept?.proofread, true);
  assert.deepEqual(kept.suggestions, [{ block: 0, from: "Nine", to: "Ten" }]);
  const other = r.item(plain.id).reply;
  assert.ok(other);
  assert.equal(Object.hasOwn(other, "proofread"), false);
  assert.equal(Object.hasOwn(other, "suggestions"), false);
});

test("answers waiting for a page survive a write that fails when the page is ready", (t) => {
  let drawn = false;
  const pageShows: PageShows = () => {
    if (!drawn) throw notDrawn();
    return true;
  };
  const r = rig(t);
  let full = false;
  const log: EventLog = {
    ...r.log,
    append: (review, events) => {
      if (full) throw new Error("no space left on device");
      return r.log.append(review, events);
    }
  };
  const folder = createReplyFolder({ dir: r.dir, log, pageShows });
  r.post(readyItem({ id: "itm_one" }));
  r.post(readyItem({ id: "itm_two" }));
  r.write("replies-claude.jsonl", line("itm_one"), line("itm_two"));
  assert.ok(folder.fold(REVIEW).pending);
  assert.deepEqual(folder.held(REVIEW), [
    { item: "itm_one", rev: 1 },
    { item: "itm_two", rev: 1 }
  ]);
  drawn = true;
  full = true;
  assert.throws(() => folder.fold(REVIEW), /no space/);
  full = false;
  folder.fold(REVIEW);
  assert.deepEqual(r.items().map((one) => one.state), [STATE.HANDLED, STATE.HANDLED]);
  assert.deepEqual(folder.held(REVIEW), []);
});

test("a handled reply after the close is refused, and the page check never runs", (t) => {
  let checks = 0;
  const r = rig(t, {
    pageShows: () => {
      checks += 1;
      return false;
    }
  });
  const item = readyItem();
  r.post(item);
  r.write("replies.jsonl", line(item, "not_handled", { reason: "no" }));
  r.folder.fold(REVIEW);
  r.close(item);
  r.add("replies.jsonl", line(item, "handled", { text: "did it after all" }));
  const summary = r.folder.fold(REVIEW);
  assert.equal(summary.accepted.length, 0);
  assert.match(summary.refused[0]?.refusal ?? "", /marked this item done/);
  assert.equal(checks, 0);
  assert.ok(isClosedByReviewer(r.item(item.id)));
  assert.equal(r.item(item.id).reply?.status, "not_handled");
});

test("a question after the close is refused too", (t) => {
  const r = rig(t);
  const item = readyItem({ kind: KIND.COMMENT });
  r.post(item);
  r.close(item);
  r.write("replies.jsonl", line(item, "question", { text: "which paragraph?" }));
  assert.equal(r.folder.fold(REVIEW).refused.length, 1);
  assert.ok(isClosedByReviewer(r.item(item.id)));
});

test("an accepted fold written before the close was folded cannot reopen it", (t) => {
  const r = rig(t);
  const item = readyItem({ kind: KIND.COMMENT });
  r.post(item);
  r.close(item);
  r.log.append(REVIEW, [
    newEvent({
      event: EVENT.REPLY_FOLDED,
      event_id: "evt_late",
      review: safe(REVIEW),
      item: item.id,
      rev: 1,
      payload: { accepted: true, state: "not_handled", reply: { status: "not_handled", agent: "claude" } }
    })
  ]);
  assert.ok(isClosedByReviewer(r.item(item.id)));
});

for (const late of [
  { status: "handled", shows: true, label: "a late handled reply" },
  { status: "handled", shows: false, label: "a late handled reply the page does not show" },
  { status: "not_handled", shows: null, label: "a late not_handled reply" },
  { status: "question", shows: null, label: "a late question" }
]) {
  test(late.label + " naming the same revision is refused while the refused edit is withdrawn", (t) => {
    const { shows } = late;
    const r = rig(t, shows === null ? {} : { pageShows: () => shows });
    const item = readyItem({ before: "Warm up for ten minutes.", after: "Warm up for fifteen minutes." });
    r.post(item);
    r.write("replies-claude.jsonl", line(item, "not_handled", { reason: REASON }));
    assert.equal(r.folder.fold(REVIEW).accepted.length, 1);
    r.post({ ...item, state: STATE.DRAFT, after: "Warm up for fifteen minutes, then" }, EVENT.ITEM_CONTENT);
    assert.equal(r.item(item.id).state, STATE.DRAFT, "the withdrawal landed");
    r.write("replies-codex.jsonl", line(item, late.status, { agent: "codex", reason: "no", text: "which one?" }));
    const second = r.folder.fold(REVIEW);
    assert.equal(second.accepted.length, 0, "an agent never answers a draft");
    assert.equal(second.refused.length, 1);
    assert.equal(r.item(item.id).state, STATE.DRAFT);
    assert.equal(r.item(item.id).reply?.reason, REASON);
  });
}

test("a page that does not show the change holds the item, and the fold says so", (t) => {
  const r = rig(t, { pageShows: () => false });
  const item = readyItem();
  r.post(item);
  r.write("replies.jsonl", line(item));
  const summary = r.folder.fold(REVIEW);
  assert.equal(summary.accepted[0]?.not_on_page, true);
  assert.deepEqual(r.logged(EVENT.REPLY_FOLDED).map((one) => one["handled_not_on_page"]), [true]);
  assert.match(r.said(), /was answered handled, but the built page does not show its text/);
});

test("a check that throws counts as yes, and is logged", (t) => {
  const r = rig(t, {
    pageShows: () => {
      throw new Error("boom");
    }
  });
  const item = readyItem();
  r.post(item);
  r.write("replies.jsonl", line(item));
  assert.equal(r.folder.fold(REVIEW).accepted[0]?.state, STATE.HANDLED);
  assert.match(r.said(), /the handled check threw and was ignored for item itm_ready: boom/);
});

test("an answer to an item this review does not hold is recorded as refused", (t) => {
  const r = rig(t);
  r.write("replies.jsonl", line("itm_nobody"));
  assert.equal(r.folder.fold(REVIEW).refused[0]?.refusal, 'no item "itm_nobody" in this review');
});

test("held, then the same line again with the page right: handled", (t) => {
  let shown = false;
  const r = rig(t, { pageShows: () => shown });
  const item = readyItem();
  r.post(item);
  r.write("replies.jsonl", line(item));
  r.folder.fold(REVIEW);
  assert.equal(r.item(item.id).handled_not_on_page, true);

  r.add("replies.jsonl", line(item));
  assert.equal(r.folder.fold(REVIEW).accepted.length, 0, "still not shown: nothing to add");
  assert.equal(r.logged(EVENT.REPLY_FOLDED).length, 1);

  shown = true;
  r.add("replies.jsonl", line(item));
  assert.equal(r.folder.fold(REVIEW).accepted[0]?.state, STATE.HANDLED);
  assert.equal(r.item(item.id).state, STATE.HANDLED);
  assert.equal(r.item(item.id).handled_not_on_page, false);
});

test("the same line twice with nothing changed is one event, and the same question twice is one", (t) => {
  let asked = 0;
  const r = rig(t, {
    pageShows: () => {
      asked += 1;
      return true;
    }
  });
  const item = readyItem();
  const other = readyItem({ id: "itm_two" });
  r.post(item);
  r.post(other);
  r.write("replies.jsonl", line(item), line(item), line(other, "question", { text: "which?" }), line(other, "question", { text: "which?" }));
  assert.equal(r.folder.fold(REVIEW).accepted.length, 2);
  assert.equal(r.logged(EVENT.REPLY_FOLDED).length, 2);
  assert.equal(asked, 1, "the repeat asks no page");
});

test("the same line after a rewording is no event", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  r.write("replies.jsonl", line(item));
  r.folder.fold(REVIEW);
  r.post(bumpRev(item, { after: "Other words." }));
  r.add("replies.jsonl", line(item));
  const summary = r.folder.fold(REVIEW);
  assert.equal(summary.accepted.length + summary.refused.length, 0);
  assert.equal(r.logged(EVENT.REPLY_FOLDED).length, 1);
});

test("a repeat that changes the answer shown counts again", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  const a = line(item, "question", { text: "A?" });
  r.write("replies.jsonl", a, line(item, "question", { text: "B?" }), a);
  r.folder.fold(REVIEW);
  assert.equal(r.item(item.id).reply?.text, "A?");
  assert.equal(r.logged(EVENT.REPLY_FOLDED).length, 3);
  const ids = r.logged(EVENT.REPLY_FOLDED).map((one) => one["event_id"]);
  assert.equal(ids[2], foldEventId(REVIEW, "replies.jsonl", JSON.stringify(a), 2));
});

test("a new folder over a folded log asks no page, appends nothing and says nothing again", (t) => {
  const r = rig(t, { pageShows: () => true });
  const item = readyItem();
  r.post(item);
  r.write("replies.jsonl", "{bad\n", line(item));
  r.folder.fold(REVIEW);
  const before = r.log.read(REVIEW).length;
  const said = r.said();
  let asked = 0;
  const summary = r
    .again({
      pageShows: () => {
        asked += 1;
        return true;
      }
    })
    .fold(REVIEW);
  assert.equal(asked, 0);
  assert.equal(r.log.read(REVIEW).length, before);
  assert.equal(summary.accepted.length + summary.refused.length + summary.rejected.length, 0);
  assert.equal(r.said(), said);
});

test("a new folder never brings an older answer back with a repeat that was passed over", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  const first = line(item, "question", { text: "A?" });
  r.write("replies-a.jsonl", first, first);
  r.write("replies-b.jsonl", line(item, "question", { text: "B?" }));
  r.folder.fold(REVIEW);
  assert.equal(r.item(item.id).reply?.text, "B?");
  r.again().fold(REVIEW);
  assert.equal(r.item(item.id).reply?.text, "B?");
  assert.equal(r.logged(EVENT.REPLY_FOLDED).length, 2);
});

test("a new folder whose first look cannot write brings no older answer back either", (t) => {
  const r = rig(t);
  const item = readyItem();
  r.post(item);
  const other = readyItem({ id: "itm_other" });
  r.post(other);
  const first = line(item, "question", { text: "A?" });
  r.write("replies-a.jsonl", first, first);
  r.write("replies-b.jsonl", line(item, "question", { text: "B?" }));
  r.folder.fold(REVIEW);
  r.add("replies-a.jsonl", line(other, "question", { text: "C?" }));
  let full = true;
  const log: EventLog = {
    ...r.log,
    append: (review, events) => {
      if (full) throw new Error("no space left on device");
      return r.log.append(review, events);
    }
  };
  const folder = createReplyFolder({ dir: r.dir, log });
  assert.throws(() => folder.fold(REVIEW), /no space/);
  full = false;
  folder.fold(REVIEW);
  assert.equal(r.item(item.id).reply?.text, "B?");
  assert.equal(r.item(other.id).reply?.text, "C?");
});

test("a new folder looks once at a repeat of the answer that holds an item", (t) => {
  let shown = false;
  const r = rig(t, { pageShows: () => shown });
  const item = readyItem();
  r.post(item);
  r.write("replies.jsonl", line(item), line(item));
  r.folder.fold(REVIEW);
  shown = true;
  assert.equal(r.again({ pageShows: () => shown }).fold(REVIEW).accepted.length, 1);
  assert.equal(r.item(item.id).state, STATE.HANDLED);
});

test("a write that fails on the second of three answers: the next fold adds the last two and judges only them", (t) => {
  const r = rig(t);
  const asked: string[] = [];
  let writes = 0;
  const log: EventLog = {
    ...r.log,
    append: (review, events) => {
      writes += 1;
      if (writes === 2) throw new Error("no space left on device");
      return r.log.append(review, events);
    }
  };
  const folder = createReplyFolder({
    dir: r.dir,
    log,
    pageShows: (review, item) => {
      assert.equal(review, REVIEW);
      asked.push(item.id);
      return true;
    }
  });
  const ids = ["itm_one", "itm_two", "itm_three"];
  for (const id of ids) r.post(readyItem({ id }));
  r.write("replies.jsonl", ...ids.map((id) => line(id)));
  assert.throws(() => folder.fold(REVIEW), /no space/);
  asked.length = 0;
  assert.equal(folder.fold(REVIEW).accepted.length, 2);
  assert.deepEqual(asked, ["itm_two", "itm_three"]);
  assert.equal(r.logged(EVENT.REPLY_FOLDED).length, 3);
});
