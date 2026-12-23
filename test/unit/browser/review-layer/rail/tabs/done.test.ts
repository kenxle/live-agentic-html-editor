/*
 * read-when: A test of what the Done tab puts on a card, or of what it costs, fails.
 * not-for: The rules an answer follows; see reply-fold.test.ts, and done_tab_rules.test.js for the tab with a real rail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { failure } from "../../../../../../src/contract/failures.ts";
import { STATE } from "../../../../../../src/contract/record.ts";
import type { FoldedReply, Item } from "../../../../../../src/contract/record.ts";
import { followUp } from "../../../../../../src/domain/thread.ts";
import { createDoneTab } from "../../../../../../src/browser/review-layer/rail/tabs/done.ts";
import type { CardsComing, DoneStore } from "../../../../../../src/browser/review-layer/rail/tabs/done-types.ts";
import { forgetPageLife } from "../../../../../../src/browser/review-layer/rail/tabs/reply-toasts.ts";
import { asDocument, asElement, asFake, fakePage } from "../support/fake-dom.ts";
import type { FakeNode } from "../support/fake-dom.ts";
import { fakeDoneRail } from "../support/fake-done-rail.ts";
import { FIRST_AT, LATER_AT, REVIEW, answer, answered, comment, fixtures, question } from "./tab-fixtures.ts";

class StorageFull extends Error {
  readonly failure = failure("STORAGE_QUOTA");
}

function world(records: readonly Item[], coming?: CardsComing) {
  forgetPageLife();
  const page = fakePage();
  const rail = fakeDoneRail(page);
  const items = new Map(records.map((item) => [item.id, item]));
  const drafts = new Map<string, string>();
  const state = { readOnly: false, fullDrafts: false, fullRecords: false, hidden: new Set<string>(), lists: 0 };
  const writes: string[] = [];
  const sent: Item[] = [];
  const unpainted: string[] = [];
  let marks: Record<string, string> = {};

  const shown = (id: string): Item | null => (state.hidden.has(id) ? null : (items.get(id) ?? null));
  const store: DoneStore = {
    read: () => {
      state.lists += 1;
      return [...items.values()].filter((item) => !state.hidden.has(item.id)).map((item) => ({ ...item }));
    },
    readItem: (...[, id]) => shown(id),
    write: (...[, item]) => {
      if (state.fullRecords) throw new StorageFull();
      writes.push("record " + item.id);
      items.set(item.id, item);
      return item;
    },
    queueEvent: () => {
      throw new Error("the tab has a sync client");
    },
    readSeenReplies: () => marks,
    writeSeenReplies: (...[, next]) => {
      writes.push("marks");
      marks = { ...next };
      return next;
    },
    readFollowupDraft: (...[, id]) => drafts.get(id) ?? "",
    writeFollowupDraft: (...[, id, words]) => {
      if (state.fullDrafts) throw new StorageFull();
      writes.push("draft " + id);
      drafts.set(id, words);
    },
    clearFollowupDraft: (...[, id]) => {
      drafts.delete(id);
    },
    readSendKey: () => "enter"
  };
  const tab = createDoneTab({
    document: asDocument(page),
    store,
    reviewId: REVIEW,
    overlay: rail.rail,
    comments: { onChange: () => () => undefined, unpaint: (id) => unpainted.push(id) },
    sync: () => ({
      recordItem: (item) => {
        sent.push(item);
        return true;
      },
      markReplySeen: () => null
    }),
    isReadOnly: () => state.readOnly,
    ...(coming ? { coming } : {})
  });

  const inCard = (id: string, selector: string): FakeNode | null => rail.card(id)?.querySelector(selector) ?? null;
  const field = (id: string): FakeNode => asFake(inCard(id, ".lahe-followup-input"));
  return {
    page, rail, items, drafts, state, writes, sent, unpainted, tab, inCard, field,
    send: (id: string) => asFake(inCard(id, ".lahe-followup")?.querySelector("button")),
    put: (item: Item) => {
      items.set(item.id, item);
      tab.refresh();
    },
    type: (id: string, words: string) => {
      const box = field(id);
      box.focus();
      box.value = words;
      box.fire("input");
    },
    addBox: (id: string, words: string): FakeNode => {
      const section = page.createElement("section");
      section.setAttribute("data-lahe-add", id);
      const typed = section.appendChild(page.createElement("textarea"));
      typed.value = words;
      rail.card(id)?.appendChild(section);
      typed.focus();
      return typed;
    },
    calls: () => rail.calls.filter((call) => call !== "batch")
  };
}

function polled(item: Item, reply: FoldedReply, state: Item["state"]): object {
  return { event: "reply.folded", item: item.id, rev: item.rev, ts: reply.at, accepted: true, state, reply };
}

const done = (overrides: Partial<FoldedReply> = {}): Item => answered(comment(), answer(overrides));
const asked = (): Item => answered(comment(), question());


test("a handled comment has the agent's turn, the box and the reviewer's words, and loses its highlight", () => {
  const item = done({ text: "Shortened it." });
  const w = world([item]);
  w.tab.mount();
  assert.equal(w.rail.facts(item.id)?.agentMessage?.text, "Shortened it.");
  assert.equal(w.inCard(item.id, ".lahe-done-said")?.textContent, "shorten this heading");
  assert.equal(w.inCard(item.id, ".lahe-followup")?.hidden, false);
  assert.equal(w.send(item.id).getAttribute("disabled"), "");
  assert.deepEqual(w.unpainted, [item.id]);
  assert.equal(w.tab.rowCount(), 1);
  assert.deepEqual(w.calls(), ["upsert", "continue", "message", "attach"].map((call) => call + " " + item.id));
});

test("a question has its own block in place of the agent's turn, and its card is marked as asking", () => {
  const item = asked();
  const w = world([item]);
  w.tab.mount();
  assert.equal(w.inCard(item.id, ".lahe-ask-text")?.textContent, "which heading do you mean?");
  assert.equal(w.rail.facts(item.id)?.agentMessage, null);
  assert.equal(w.rail.card(item.id)?.getAttribute("data-lahe-asking"), "true");
  assert.deepEqual(w.tab.questionIds(), [item.id]);
  assert.equal(w.tab.rowCount(), 0);
});

test("a question that was answered is taken off through the rail, so that a remount does not bring it back", () => {
  const item = asked();
  const w = world([item]);
  w.tab.mount();
  w.rail.calls.length = 0;
  w.put(answered(item, answer({ at: LATER_AT })));
  assert.equal(w.inCard(item.id, ".lahe-ask"), null);
  assert.equal(w.rail.card(item.id)?.getAttribute("data-lahe-asking"), null);
  assert.deepEqual(w.tab.questionIds(), []);
  assert.ok(w.calls().includes("detach " + item.id));
});

test("a comment nobody answered costs the rail no call", () => {
  const w = world([comment()]);
  w.tab.mount();
  assert.deepEqual(w.calls(), []);
});

test("a card the rail made again gets its thread, box and row back, with the words in the box", () => {
  const item = answered({ ...followUp(done(), "and the next one") }, answer({ at: LATER_AT }));
  const w = world([item]);
  w.tab.mount();
  w.state.fullDrafts = true;
  w.type(item.id, "not stored anywhere else");
  const parts = [".lahe-thread", ".lahe-followup", ".lahe-done-row"];
  const before = parts.map((part) => w.inCard(item.id, part));
  const old = w.rail.card(item.id);
  w.rail.remove(item.id);
  w.tab.refresh();
  assert.ok(old);
  assert.deepEqual(parts.map((part, at) => w.inCard(item.id, part) === before[at]), [true, true, true]);
  assert.equal(w.field(item.id).value, "not stored anywhere else");
});

test("a record that left the page loses its row, and words typed in its box are there when it comes back", () => {
  const [stays, goes] = [done(), done()];
  const w = world([stays, goes]);
  w.tab.mount();
  w.state.fullDrafts = true;
  for (const item of [stays, goes]) w.type(item.id, "half a thought");
  w.state.hidden = new Set([stays.id, goes.id]);
  w.rail.remove(goes.id);
  w.tab.refresh();
  assert.equal(w.tab.rowCount(), 0);
  assert.equal(w.field(stays.id).value, "half a thought");
  w.state.hidden = new Set();
  w.tab.refresh();
  assert.deepEqual([stays, goes].map((item) => w.field(item.id).value), ["half a thought", "half a thought"]);
  assert.equal(w.tab.rowCount(), 2);
});

test("a record that left the page gives its card back, and one that stays does not", () => {
  const [stays, goes] = [done(), done()];
  const w = world([stays, goes]);
  w.tab.mount();
  w.rail.calls.length = 0;
  w.state.hidden = new Set([goes.id]);
  w.tab.refresh();
  assert.deepEqual(w.rail.calls.filter((call) => call.startsWith("release")), ["release " + goes.id + " done"]);
});

test("a record that is gone with its card is forgotten", () => {
  const item = done();
  const w = world([item]);
  w.tab.mount();
  w.items.delete(item.id);
  w.rail.remove(item.id);
  w.tab.refresh();
  assert.equal(w.tab.followup(item.id), null);
});

test("an answer storage refused is drawn again when it lands, though another tab drew its card from storage meanwhile", () => {
  const item = comment();
  const w = world([item]);
  w.tab.mount();
  w.state.fullRecords = true;
  w.tab.applyReplies([polled(item, answer({ text: "Done." }), STATE.HANDLED)]);
  w.rail.rail.upsertCard(item);
  w.state.fullRecords = false;
  w.tab.refresh();
  assert.equal(w.items.get(item.id)?.state, STATE.HANDLED);
  assert.equal(w.rail.facts(item.id)?.state, STATE.HANDLED);
});

test("unmount takes every node off, and mount draws all again", () => {
  const item = asked();
  const w = world([item, done()]);
  w.tab.mount();
  w.tab.unmount();
  assert.equal(w.page.body.querySelectorAll(".lahe-ask,.lahe-followup,.lahe-done-row").length, 0);
  assert.equal(w.rail.card(item.id)?.getAttribute("data-lahe-asking"), null);
  w.tab.refresh();
  assert.equal(w.tab.rowCount(), 0, "an unmounted tab draws nothing");
  w.tab.mount();
  assert.equal(w.page.body.querySelectorAll(".lahe-ask,.lahe-followup,.lahe-done-row").length, 4);
});


test("a refresh never writes to the box, and a full storage says why and still lets it be sent", () => {
  const item = asked();
  const w = world([item]);
  w.tab.mount();
  w.state.fullDrafts = true;
  w.type(item.id, "the second one");
  assert.deepEqual(w.rail.raised.map((chip) => chip.code), ["STORAGE_QUOTA"]);
  assert.equal(w.send(item.id).getAttribute("disabled"), null);
  w.field(item.id).blur();
  w.put({ ...item, updated_at: LATER_AT });
  assert.equal(w.field(item.id).value, "the second one");
  w.send(item.id).fire("click");
  assert.deepEqual(w.sent.map((next) => [next.rev, next.note, next.state]), [[item.rev + 1, "the second one", STATE.READY]]);
  assert.equal(w.inCard(item.id, ".lahe-followup"), null);
});

test("a sent follow-up leaves no draft for the next box to show", () => {
  const item = asked();
  const w = world([item]);
  w.tab.mount();
  w.type(item.id, "this one");
  assert.equal(w.drafts.get(item.id), "this one");
  w.field(item.id).fire("keydown", { key: "Enter" });
  assert.equal(w.drafts.has(item.id), false);
});

test("a reopen does not run over words in the box that storage refused", () => {
  const item = done();
  const w = world([item]);
  w.tab.mount();
  w.state.fullDrafts = true;
  w.type(item.id, "wait");
  w.tab.reopen(item.id, { notice: null });
  assert.deepEqual(w.sent, []);
  assert.equal(w.field(item.id).value, "wait");
});

test("a window that may not write locks the box and both proofreading answers at once, and frees them after", () => {
  const item = fixtures.proofreadQuestion();
  const w = world([item]);
  w.tab.mount();
  const off = (): readonly unknown[] => [
    w.field(item.id).readOnly,
    w.inCard(item.id, "[data-lahe-act='use-fixes']")?.getAttribute("disabled"),
    w.inCard(item.id, "[data-lahe-act='keep-mine']")?.getAttribute("disabled")
  ];
  w.state.readOnly = true;
  w.tab.setReadOnly();
  assert.deepEqual(off(), [true, "", ""]);
  w.inCard(item.id, "[data-lahe-act='keep-mine']")?.fire("click");
  assert.deepEqual(w.sent, []);
  w.state.readOnly = false;
  w.tab.setReadOnly();
  assert.deepEqual(off(), [false, null, null]);
});

test("Keep mine is sent once and the card says it waits", () => {
  const item = fixtures.proofreadQuestion();
  const w = world([item]);
  w.tab.mount();
  w.inCard(item.id, "[data-lahe-act='keep-mine']")?.fire("click");
  assert.deepEqual(w.sent.map((next) => next.note), ["Keep mine as written. No changes."]);
  assert.equal(w.rail.facts(item.id)?.notice, "Waiting on the agent");
  assert.equal(w.inCard(item.id, ".lahe-thread-pending")?.querySelector(".lahe-thread-text")?.textContent, "Keep mine as written. No changes.");
});


for (const [reply, state] of [[question(), STATE.READY], [answer(), STATE.HANDLED]] as const) {
  test("words and caret go to the follow-up box before the card is told of the answer: " + reply.status, () => {
    const item = comment();
    const w = world([item]);
    w.rail.rail.upsertCard(item);
    w.tab.mount();
    const from = w.addBox(item.id, "and drop the date");
    [from.selectionStart, from.selectionEnd] = [4, 8];
    let heldAtDraw: boolean | null = null;
    const upsert = w.rail.rail.upsertCard;
    w.rail.rail.upsertCard = (next) => {
      heldAtDraw ??= w.page.world.active === w.field(item.id);
      return upsert(next);
    };
    w.tab.applyReplies([polled(item, reply, state)]);
    const box = w.field(item.id);
    assert.equal(w.page.world.active, box);
    assert.deepEqual([box.value, box.selectionStart, box.selectionEnd], ["and drop the date", 4, 8]);
    assert.equal(w.drafts.get(item.id), "and drop the date");
    assert.equal(heldAtDraw, true, "a card told first is moved to its new pane while nothing holds it");
  });
}

test("words left in Add another message that no draft holds are in the follow-up box, and the focus stays where it is", () => {
  const item = comment();
  const w = world([item]);
  w.rail.rail.upsertCard(item);
  w.tab.mount();
  w.addBox(item.id, "storage refused this").blur();
  w.tab.applyReplies([polled(item, answer(), STATE.HANDLED)]);
  assert.equal(w.field(item.id).value, "storage refused this");
  assert.equal(w.send(item.id).getAttribute("disabled"), null);
  assert.equal(w.page.world.active, null);
});

test("a caret in the card's own note goes to the follow-up box, and one elsewhere is left alone", () => {
  const [mine, other] = [comment(), comment()];
  const w = world([mine, other]);
  for (const item of [mine, other]) w.rail.rail.upsertCard(item);
  w.tab.mount();
  const note = asFake(w.rail.card(mine.id)).appendChild(w.page.createElement("p"));
  note.setAttribute("data-lahe-note-editor", "");
  note.focus();
  w.tab.applyReplies([polled(other, question(), STATE.READY)]);
  assert.equal(w.page.world.active, note);
  w.tab.applyReplies([polled(mine, question(), STATE.READY)]);
  assert.equal(w.page.world.active, w.field(mine.id));
});

test("a window that may not write moves the caret and stores nothing of the words", () => {
  const item = comment();
  const w = world([item]);
  w.rail.rail.upsertCard(item);
  w.tab.mount();
  w.addBox(item.id, "typed before the window lost the review");
  w.state.readOnly = true;
  w.tab.applyReplies([polled(item, question(), STATE.READY)]);
  assert.equal(w.field(item.id).value, "typed before the window lost the review");
  assert.deepEqual(w.writes.filter((write) => write.startsWith("draft")), []);
});


test("words of an agent and of the reviewer are text, never markup", () => {
  const bad = "<img src=x onerror=alert(1)>";
  const item = answered(comment({ note: bad }), question({ agent: bad, text: bad }));
  const w = world([followUp(item, bad), { ...done({ agent: bad, text: bad }), note: bad }]);
  w.tab.mount();
  assert.equal(w.page.body.querySelectorAll("img").length, 0);
  assert.equal(w.page.body.querySelector(".lahe-done-said")?.textContent, bad);
});


function mixed(size: number): readonly Item[] {
  return [...Array(size).keys()].map((at) => {
    if (at % 2 === 0) return comment();
    const item = done({ text: "Done.", at: FIRST_AT });
    return at % 3 === 0 ? answered(followUp(item, "again"), answer({ at: LATER_AT })) : item;
  });
}

test("a refresh with nothing changed reads the list once, calls the rail for no card and writes nothing", () => {
  for (const size of [100, 1000]) {
    const w = world(mixed(size));
    w.tab.mount();
    w.rail.calls.length = 0;
    w.writes.length = 0;
    w.state.lists = 0;
    w.page.world.writes = 0;
    w.tab.refresh();
    assert.deepEqual([w.calls(), w.writes, w.state.lists, w.page.world.writes], [[], [], 1, 0], String(size));
  }
});

test("one answer draws one card, whatever the size of the review", () => {
  for (const size of [100, 1000]) {
    const records = mixed(size);
    const [item] = records;
    assert.ok(item);
    const w = world(records);
    w.tab.mount();
    w.rail.calls.length = 0;
    w.tab.applyReplies([polled(item, answer(), STATE.HANDLED)]);
    assert.deepEqual(w.calls().filter((call) => !call.endsWith(item.id)), [], String(size));
    assert.equal(w.calls().filter((call) => call.startsWith("upsert")).length, 1, String(size));
  }
});

test("a key in the box writes one draft and at most two attributes, and reads no record", () => {
  const item = asked();
  const w = world([item, ...mixed(100)]);
  w.tab.mount();
  w.state.lists = 0;
  w.writes.length = 0;
  w.page.world.writes = 0;
  w.type(item.id, "t");
  assert.deepEqual([w.writes, w.state.lists], [["draft " + item.id], 0]);
  assert.ok(w.page.world.writes <= 2, String(w.page.world.writes));
});

test("the node handed out for a box is the one on the card", () => {
  const item = asked();
  const w = world([item]);
  w.tab.mount();
  const box = w.tab.focusFollowup(item.id);
  assert.ok(box);
  assert.equal(asElement(w.field(item.id)), box);
  w.state.readOnly = true;
  assert.equal(w.tab.focusFollowup(item.id), null);
});

const unread = (): Item => done({ text: "Made it, but elsewhere.", user_needs_to_see_reply: true });

function comingIn(...first: readonly string[]) {
  const isIn = new Set(first);
  const named: string[] = [];
  return {
    named,
    isIn: (id: string) => isIn.has(id),
    letIn: (ids: readonly string[]) => {
      for (const id of ids) {
        if (!isIn.has(id)) named.push(id);
        isIn.add(id);
      }
    }
  };
}

test("while cards are coming, only those that are in are drawn, and the badge counts every new answer", () => {
  const [first, second, third] = [unread(), unread(), done()];
  const coming = comingIn(first.id);
  const w = world([first, second, third], coming);
  w.tab.mount();
  assert.equal(w.tab.rowCount(), 1);
  assert.deepEqual(w.tab.unseenByTab().done, [first.id, second.id]);
  coming.letIn([second.id, third.id]);
  w.tab.refresh();
  assert.equal(w.tab.rowCount(), 3);
});

test("a visit while cards are coming marks every answer of the tab as read, and drops no mark", () => {
  const items = [unread(), unread()];
  const w = world(items, comingIn());
  w.tab.mount();
  assert.equal(w.tab.unseenIds().length, 2);
  w.rail.select("done");
  assert.deepEqual(w.tab.unseenIds(), []);
  w.tab.refresh();
  assert.deepEqual(w.tab.unseenIds(), []);
});

test("known answers name nobody; a new one, and one to an old revision, name their record before they are folded", () => {
  const known = Array.from({ length: 20 }, () => done());
  const [fresh, stale] = [comment({ state: STATE.READY }), comment({ state: STATE.READY, rev: 3 })];
  const coming = comingIn();
  const w = world([...known, fresh, stale], coming);
  w.tab.mount();
  const again = known.map((item) => polled(item, answer(), STATE.HANDLED));
  w.tab.applyReplies(again);
  assert.deepEqual(coming.named, []);
  w.tab.applyReplies([...again, polled(fresh, answer(), STATE.HANDLED), { ...polled(stale, answer(), STATE.HANDLED), rev: 2 }]);
  assert.deepEqual(coming.named, [fresh.id, stale.id]);
  assert.ok(w.rail.facts(stale.id)?.notice, "the notice about the old revision is on its card");
});

test("cards that come in during a load are drawn alone; the list is read only when one may wear a new mark", () => {
  const records = [done(), done(), unread(), done()];
  const coming = comingIn();
  const w = world(records, coming);
  w.tab.mount();
  w.state.lists = 0;
  w.tab.drawNew(records.slice(0, 2));
  assert.equal(w.tab.rowCount(), 2);
  assert.equal(w.state.lists, 0);
  w.tab.drawNew(records.slice(2, 3));
  assert.equal(w.tab.rowCount(), 3);
  assert.equal(w.state.lists, 1);
  assert.deepEqual(w.tab.markedIds(), [records[2]?.id]);
});
