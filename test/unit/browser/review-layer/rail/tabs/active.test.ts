/*
 * read-when: A test of the Active tab fails.
 * not-for: How the tab looks; see test/browser/comments_highlights.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { isChoiceToken } from "../../../../../../src/contract/choice.ts";
import type { ChoiceToken } from "../../../../../../src/contract/choice.ts";
import { emptyRegion } from "../../../../../../src/contract/record.ts";
import type { Item } from "../../../../../../src/contract/record.ts";
import { createActiveTab } from "../../../../../../src/browser/review-layer/rail/tabs/active.ts";
import type { NoteHandle, TabComments, DraftStore } from "../../../../../../src/browser/review-layer/rail/tabs/active-types.ts";
import type { CommentListener } from "../../../../../../src/browser/review-layer/review/comment-records.ts";
import { createFixtures } from "../../../../../support/data/record-fixtures.ts";
import { asDocument, asElement, asFake, fakePage } from "../support/fake-dom.ts";
import type { FakeNode } from "../support/fake-dom.ts";
import { fakeRail } from "../support/fake-rail.ts";

const fixtures = createFixtures({ seed: "b7b-active" });
const NOTE_BOX = "it_notebox";

const ready = (id: string, more: Partial<Item> = {}): Item => ({ ...fixtures.comment({ id }), state: "ready", ...more });

function world(records: readonly Item[]) {
  const page = fakePage();
  const rail = fakeRail(page);
  const state = { items: [...records], readOnly: false };
  const log: string[] = [];
  const drafts = new Map<string, string>();
  const editable = new Map<string, boolean>();
  const notes = new Map<string, FakeNode>();
  let listener: CommentListener | null = null;
  let noteBoxes = 0;
  let onDetach: (id: string) => void = () => {};

  const comments: TabComments = {
    outstanding: () => {
      log.push("list");
      return state.items;
    },
    onChange: (run) => {
      listener = run;
      return () => {
        listener = null;
      };
    },
    openNote: () => {
      noteBoxes += 1;
      const id = noteBoxes === 1 ? NOTE_BOX : NOTE_BOX + String(noteBoxes);
      const handle: NoteHandle = { id, input: null, focus: () => null };
      return handle;
    },
    boxFor: () => null,
    editInPlace: (id) => ({
      commit: () => {
        log.push("commit " + id);
        return null;
      }
    }),
    attachNoteEditor: (id, note) => {
      notes.set(id, asFake(note));
      return null;
    },
    detachNoteEditor: (id) => {
      onDetach(id);
      return notes.delete(id);
    },
    setNoteEditorEnabled: (id, enabled) => {
      editable.set(id, enabled);
      return null;
    },
    appendToNote: (id, words) => {
      log.push("append " + id + " " + words);
      return ready(id);
    },
    remove: (id) => {
      log.push("remove " + id);
      return true;
    }
  };
  const store: DraftStore = {
    readSendKey: () => "enter",
    readFollowupDraft: (review, id) => drafts.get(review + id) ?? "",
    writeFollowupDraft: (review, id, text) => {
      drafts.set(review + id, text);
    },
    clearFollowupDraft: (review, id) => {
      drafts.delete(review + id);
    }
  };
  const tab = createActiveTab({
    document: asDocument(page),
    comments,
    store,
    reviewId: "rev_active",
    overlay: rail.rail,
    host: asElement(rail.pane),
    isReadOnly: () => state.readOnly
  });
  const row = (id: string): FakeNode | null => rail.card(id)?.querySelector("[data-lahe-active-row]") ?? null;
  return {
    page,
    rail,
    state,
    log,
    editable,
    notes,
    tab,
    row,
    tell: (item: Item, event: Parameters<CommentListener>[1]) => listener?.(item, event, null),
    onDetach: (run: (id: string) => void) => {
      onDetach = run;
    }
  };
}

function token(value: string): ChoiceToken {
  if (!isChoiceToken(value)) throw new Error("not a choice token: " + value);
  return value;
}

const pressed = (id: string, note: string | null = null): Item => ({
  ...ready(id),
  kind: "choice",
  note,
  choice: { group: token("lesson"), answer: token("promote") }
});

const about = (calls: readonly string[], id: string): string[] => calls.filter((call) => call.endsWith(id));
const cardCalls = (calls: readonly string[]): string[] => calls.filter((call) => call !== "batch");

test("comments, notes and choices get a row; hand edits and the empty note box do not", () => {
  const records = [ready("it_c"), { ...fixtures.note({ id: "it_n" }), state: "ready" as const }, pressed("it_p"),
    fixtures.edit({ id: "it_e" }), { ...fixtures.note({ id: NOTE_BOX }), state: "draft" as const }];
  const w = world(records);
  w.tab.mount();
  assert.equal(w.tab.rowCount(), 3);
  assert.equal(w.row("it_e"), null);
  assert.equal(w.row(NOTE_BOX), null);
});

test("a comment's row is the reviewer's turn, the cross, the actions and the box", () => {
  const w = world([ready("it_c", { note: "tone" })]);
  w.tab.mount();
  const row = w.row("it_c");
  assert.ok(row);
  assert.deepEqual(row.children.map((child) => child.className), ["lahe-rail-turn turn", "cardx", "cardacts", "lahe-rail-add"]);
  assert.equal(row.querySelector(".turn__who")?.textContent, "You");
  assert.equal(row.querySelector(".lahe-rail-note")?.textContent, "tone");
  assert.equal(row.querySelector(".cardx")?.getAttribute("aria-label"), "Delete this comment");
  assert.equal(w.notes.get("it_c"), row.querySelector(".lahe-rail-note"));
  row.querySelector(".cardx")?.fire("click");
  assert.ok(w.log.includes("remove it_c"));
});

test("a refresh with nothing changed calls the rail for no card and writes no node, at 100 and at 1000", () => {
  for (const size of [100, 1000]) {
    const w = world([...Array(size).keys()].map((at) => ready("it_" + String(at))));
    w.tab.mount();
    w.rail.calls.length = 0;
    w.log.length = 0;
    w.page.world.writes = 0;
    w.tab.refresh();
    assert.deepEqual(cardCalls(w.rail.calls), [], String(size));
    assert.equal(w.page.world.writes, 0, String(size));
    assert.deepEqual(w.log, ["list"], String(size));
  }
});

test("one changed record is the only card the rail is called for", () => {
  const first = ready("it_a");
  const second = ready("it_b");
  const w = world([first, second]);
  w.tab.mount();
  w.rail.calls.length = 0;
  w.state.items = [first, { ...second, note: "reworded" }];
  w.tab.refresh();
  assert.deepEqual(cardCalls(w.rail.calls), ["upsert it_b"]);
  assert.equal(w.row("it_b")?.querySelector(".lahe-rail-note")?.textContent, "reworded");
});

test("a key draws its own card with no comparison and no look at another record", () => {
  const first = ready("it_a");
  const w = world([first, ready("it_b")]);
  w.tab.mount();
  w.rail.calls.length = 0;
  w.log.length = 0;
  w.tell(first, "typed");
  assert.deepEqual(cardCalls(w.rail.calls), ["upsert it_a"]);
  assert.deepEqual(w.log, []);
});

test("a key in the page note's own box draws nothing", () => {
  const w = world([ready("it_a")]);
  w.tab.mount();
  w.rail.calls.length = 0;
  w.tell({ ...fixtures.note({ id: NOTE_BOX }), state: "draft" }, "typed");
  assert.deepEqual(w.rail.calls, []);
});

test("the note is not written over while the caret is in it, and data-empty is kept right", () => {
  const item = ready("it_a", { note: "old" });
  const w = world([item]);
  w.tab.mount();
  const note = w.row("it_a")?.querySelector(".lahe-rail-note");
  assert.ok(note);
  note.focus();
  w.tell({ ...item, note: "" }, "typed");
  assert.equal(note.textContent, "old");
  assert.equal(note.getAttribute("data-empty"), "true");
});

test("an answered comment locks its note, hides the cross and the box, but never under the caret", () => {
  const item = ready("it_a");
  const reply = { status: "question" as const, agent: "a", reason: null, text: "?", files: [], at: null, user_needs_to_see_reply: true };
  const w = world([item]);
  w.tab.mount();
  const note = w.row("it_a")?.querySelector(".lahe-rail-note");
  note?.focus();
  w.state.items = [{ ...item, reply }];
  w.tab.refresh();
  assert.equal(w.editable.get("it_a"), true);
  assert.equal(w.row("it_a")?.querySelector(".cardx")?.hidden, true);
  assert.equal(w.row("it_a")?.querySelector(".lahe-rail-add")?.hidden, true);
  note?.blur();
  w.tab.refresh();
  assert.equal(w.editable.get("it_a"), false);
});

test("with Hold on, a card still saying ready is drawn again, so its chip can say held", () => {
  const w = world([ready("it_a"), ready("it_b")]);
  w.tab.mount();
  w.rail.card("it_a")?.setAttribute("data-state", "ready");
  w.rail.card("it_b")?.setAttribute("data-state", "held");
  w.rail.calls.length = 0;
  w.rail.held = true;
  w.tab.refresh();
  assert.deepEqual(cardCalls(w.rail.calls), ["upsert it_a"]);
});

test("an answered note is locked again after something turned every note back on", () => {
  const reply = { status: "question" as const, agent: "a", reason: null, text: "?", files: [], at: null, user_needs_to_see_reply: true };
  const w = world([ready("it_a", { reply })]);
  w.tab.mount();
  w.editable.set("it_a", true);
  w.tab.setReadOnly();
  assert.equal(w.editable.get("it_a"), false);
  w.editable.set("it_a", true);
  w.tab.refresh();
  assert.equal(w.editable.get("it_a"), false);
});

test("Send stands on a draft with words and nowhere else", () => {
  const draft: Item = { ...ready("it_a", { note: "words" }), state: "draft" };
  const w = world([draft]);
  w.tab.mount();
  const send = w.row("it_a")?.querySelector("[data-lahe-act='send']");
  assert.ok(send);
  send.fire("click");
  assert.ok(w.log.includes("commit it_a"));
  w.state.items = [{ ...draft, state: "ready" }];
  w.tab.refresh();
  assert.equal(w.row("it_a")?.querySelector("[data-lahe-act='send']"), null);
});

test("a choice shows the pressed button's own words and any added ones, and draws again when the page's words change", () => {
  const press = pressed("it_p", "because");
  const w = world([press]);
  const group = w.page.body.appendChild(w.page.createElement("div"));
  group.className = "choice";
  group.setAttribute("data-choice", press.choice?.group ?? "");
  const button = group.appendChild(w.page.createElement("button"));
  button.setAttribute("value", press.choice?.answer ?? "");
  button.textContent = "Promote it";
  w.tab.mount();
  const row = w.row("it_p");
  assert.ok(row);
  assert.equal(row.querySelector(".lahe-rail-answer__value")?.textContent, "Promote it");
  assert.equal(row.querySelector(".lahe-rail-answer__note")?.textContent, "because");
  assert.equal(row.querySelector(".cardx")?.getAttribute("aria-label"), "Delete this answer");
  assert.equal(row.querySelector("textarea")?.getAttribute("placeholder"), "Add a message");
  assert.equal(row.querySelector("textarea")?.getAttribute("aria-label"), "Add a message to this answer");
  button.textContent = "Promote now";
  w.tab.refresh();
  assert.equal(row.querySelector(".lahe-rail-answer__value")?.textContent, "Promote now");
});

test("a tool round is not in this tab, and no state is named for it", () => {
  const item = ready("it_a");
  const round: Item = { ...item, region: { ...emptyRegion(), check_reopen: { rev: item.rev, tool: "page_check_stamp", at: item.created_at, stamp: "s1" } } };
  const w = world([round]);
  w.tab.mount();
  assert.equal(w.tab.rowCount(), 0);
  assert.deepEqual(about(w.rail.calls, "it_a"), []);
});

test("a row goes by forgetting it first, so a listener that comes back ends", () => {
  const item = ready("it_a");
  const w = world([item]);
  w.tab.mount();
  let ran = 0;
  w.onDetach(() => {
    ran += 1;
    assert.ok(ran < 5, "the row was still listed when its note session ended");
    w.tell(item, "reworded");
  });
  w.state.items = [];
  w.tab.refresh();
  assert.equal(ran, 1);
  assert.equal(w.tab.rowCount(), 0);
  assert.deepEqual(
    about(w.rail.calls, "it_a").concat(w.rail.calls.filter((call) => call === "release it_a active")),
    ["upsert it_a", "attach it_a", "detach it_a", "release it_a active"]
  );
});

test("removed takes the row, and the page note's own draft brings a new box", () => {
  const item = ready("it_a");
  const w = world([item]);
  w.tab.mount();
  w.tell(item, "removed");
  assert.equal(w.tab.rowCount(), 0);
  assert.equal(w.tab.noteBox()?.id, NOTE_BOX);
  w.tell({ ...fixtures.note({ id: NOTE_BOX }) }, "removed");
  assert.equal(w.tab.noteBox()?.id, NOTE_BOX + "2");
});

test("a sent page note opens a new box in the same task", () => {
  const w = world([]);
  w.tab.mount();
  w.tell({ ...fixtures.note({ id: NOTE_BOX }), state: "ready" }, "ready");
  assert.equal(w.tab.noteBox()?.id, NOTE_BOX + "2");
});

test("unmount takes every node out through the rail, and mount draws all again", () => {
  const w = world([ready("it_a")]);
  w.tab.mount();
  w.tab.mount();
  w.rail.calls.length = 0;
  w.tab.unmount();
  assert.deepEqual(cardCalls(w.rail.calls), ["detach it_a"]);
  assert.equal(w.row("it_a"), null);
  assert.equal(w.rail.pane.querySelector(".lahe-rail-foot"), null);
  w.tab.mount();
  assert.equal(w.tab.rowCount(), 1);
});

test("comments filed elsewhere are read only, say whose they are, and are text", () => {
  const w = world([]);
  w.tab.mount();
  const bad = "<img src=x onerror=alert(1)>";
  const groups = [
    { key: "k", title: bad, agent: bad, records: [{ id: "it_o", state: "ready", note: bad, region: { label: bad } }, null, { note: "no id" }] },
    { key: "empty", records: [] },
    "not a group"
  ];
  assert.equal(w.tab.showOthers(groups), 1);
  assert.equal(w.tab.otherCardCount(), 1);
  assert.equal(w.tab.otherControlCount(), 0);
  assert.equal(w.rail.pane.querySelector("img"), null);
  assert.ok(w.tab.othersText().includes("Filed with “" + bad + "”, worked by " + bad + "."));
  assert.ok(w.tab.othersText().includes("Open"));
  assert.equal(w.tab.showOthers([]), 0);
  assert.equal(w.rail.pane.querySelector("[data-lahe-others]")?.hidden, true);
});

test("a read-only window locks every box and writes nothing", () => {
  const w = world([ready("it_a")]);
  w.tab.mount();
  w.state.readOnly = true;
  w.tab.setReadOnly();
  const field = w.row("it_a")?.querySelector("textarea");
  assert.ok(field);
  assert.equal(field.readOnly, true);
  field.fire("input");
  assert.equal(w.log.filter((line) => line.startsWith("append")).length, 0);
});

test("cards that come in during a load are drawn without a look at the others, and drop none of them", () => {
  const w = world([ready("it_first")]);
  w.tab.mount();
  const records = [...Array(300).keys()].map((at) => ready("it_" + String(at)));
  w.state.items.push(...records);
  w.rail.calls.length = 0;
  w.log.length = 0;
  const handled: Item = { ...ready("it_done"), state: "handled" };
  w.tab.drawNew([ready("it_1"), ready("it_2"), fixtures.edit({ id: "it_e" }), handled]);
  assert.equal(w.tab.rowCount(), 3, "an edit and a handled comment are other tabs'");
  assert.deepEqual(w.log, [], "the list is not read");
  assert.deepEqual(w.rail.calls.filter((call) => call.startsWith("upsert")), ["upsert it_1", "upsert it_2"]);
  assert.ok(w.row("it_first"));
  w.tab.refresh();
  assert.equal(w.tab.rowCount(), 301);
});
