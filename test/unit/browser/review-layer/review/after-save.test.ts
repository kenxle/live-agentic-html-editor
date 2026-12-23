/*
 * read-when: A saved change is not sent, or its card says something else than the queue.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createAfterSave, drawQueued, postOptions, queue } from "../../../../../src/browser/review-layer/review/after-save.ts";
import type { AfterSave } from "../../../../../src/browser/review-layer/review/after-save.ts";
import type { RecordBook } from "../../../../../src/browser/review-layer/review/record-book.ts";
import type { RecordOptions } from "../../../../../src/browser/review-layer/review/sync/sync-types.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { closeItem } from "../../../../../src/domain/lifecycle.ts";
import { revertOf } from "../../../../../src/domain/revert.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const fixtures = createFixtures({ seed: "after-save" });

function world(stored: readonly Item[] = []) {
  const calls: string[] = [];
  const shelf = new Map(stored.map((item) => [item.id, item]));
  let storage: "saved" | "refused" = "saved";
  const note = (what: string, more?: unknown): void => {
    calls.push(more === undefined ? what : what + " " + JSON.stringify(more));
  };
  const book: RecordBook = {
    all: () => [...shelf.values()],
    took: (id) => {
      note("took");
      return shelf.get(id) ?? null;
    },
    reread: () => {
      note("reread the whole list");
      return [];
    },
    isInReview: (id) => shelf.has(id)
  };
  const after: AfterSave = createAfterSave({
    book,
    rail: {
      upsertCard: (item) => {
        note("draw");
        return { id: item.id, node: null, body: null, holdsFocus: () => false };
      },
      removeCard: () => {
        note("card away");
        return true;
      },
      setCardNotice: (id, text) => {
        note("notice on " + id, text);
        return null;
      },
      setCardState: (id, state) => {
        note("state of " + id, state);
        return null;
      }
    },
    sync: {
      recordItem: (item: Item, options?: RecordOptions) => {
        note("queue " + item.state, options);
        return null;
      },
      deleteItem: () => {
        note("queue the delete");
        return null;
      },
      closeItem: () => {
        note("queue the close");
        return null;
      }
    },
    write: (item) => {
      note("write");
      if (storage === "saved") shelf.set(item.id, item);
      return storage;
    },
    bindElement: () => {
      note("bind");
    },
    paintChoices: () => {
      note("decisions");
    },
    refreshOpen: () => {
      note("refresh open");
    },
    refreshDone: () => {
      note("refresh done");
    },
    oweScan: () => {
      note("owe a scan");
    }
  });
  return {
    after,
    calls,
    store: (item: Item) => shelf.set(item.id, item),
    remove: (item: Item) => shelf.delete(item.id),
    fill: () => {
      storage = "refused";
    }
  };
}

const comment = fixtures.comment({ state: STATE.READY });
const edit = fixtures.edit({ state: STATE.READY });

test("a comment: the list, the place it was made on, the queue, then the card", () => {
  const { after, calls } = world([comment]);
  const element: Element | null = null;
  after.comment(comment, "typed", element);
  assert.deepEqual(calls, ["took", "queue ready", "draw"]);
});

test("a comment is bound to the element it was made on before it is queued", () => {
  const { after, calls } = world([comment]);
  after.comment(comment, "opened", someElement());
  assert.deepEqual(calls, ["took", "bind", "queue ready", "draw"]);
});

test("Send posts at once, a withdrawn wording says so, and the rest waits its turn", () => {
  assert.deepEqual(postOptions("ready"), { immediate: "ready" });
  assert.deepEqual(postOptions("reworded", { withdrawnFromReady: true }), { withdrawnFromReady: true });
  assert.equal(postOptions("typed"), undefined);
  const { after, calls } = world([comment]);
  after.comment(comment, "ready", null);
  assert.deepEqual(calls, ["took", 'queue ready {"immediate":"ready"}', "draw"]);
});

test("closing a comment box changes nothing", () => {
  const { after, calls } = world([comment]);
  after.comment(comment, "closed", null);
  assert.deepEqual(calls, []);
});

test("a deleted comment leaves the list, the rail and the queue, and only a decision has a mark to paint", () => {
  const { after, calls } = world();
  after.comment(comment, "removed", null);
  assert.deepEqual(calls, ["took", "card away", "queue the delete"]);
  calls.length = 0;
  after.comment({ ...comment, kind: KIND.CHOICE }, "removed", null);
  assert.deepEqual(calls, ["took", "card away", "queue the delete", "decisions"]);
});

test("a key in an edit draws its one card and nothing else", () => {
  const { after, calls } = world([edit]);
  after.edit(edit, "typed");
  assert.deepEqual(calls, ["took", "draw"]);
});

test("the end of an edit owes a scan of the page, and Done hears of it last", () => {
  const { after, calls } = world([edit]);
  after.edit(edit, "committed");
  assert.deepEqual(calls, ["owe a scan", "took", "draw", "refresh done"]);
});

test("an edit whose record is gone takes its card away, whatever the event carries", () => {
  const { after, calls } = world();
  after.edit(edit, "undone");
  assert.deepEqual(calls, ["owe a scan", "took", "card away", "refresh done"]);
});

test("taking an edit back says so on the card it takes back", () => {
  const back = revertOf(edit);
  const { after, calls } = world([edit, back]);
  after.edit(back, "reverted");
  assert.deepEqual(calls, [
    "owe a scan",
    "took",
    "draw",
    "notice on " + edit.id + ' "You took this back. The agent is asked to remove it from the source."',
    "refresh done"
  ]);
});

test("what replay found is written, queued as nothing new, and only then drawn", () => {
  const { after, calls } = world([comment]);
  after.placed(comment);
  assert.deepEqual(calls, ["write", "took", 'queue ready {"existing":true}', "draw"]);
});

test("with a full storage the card shows what replay found, and nothing is queued that this browser does not hold", () => {
  const { after, calls, fill } = world([comment]);
  fill();
  after.placed(comment);
  assert.deepEqual(calls, ["write", "draw"]);
});

test("a thread the reviewer marked done: written, queued, drawn, then every tab, then the decisions", () => {
  const { after, calls } = world([comment]);
  after.closed(closeItem(comment));
  assert.deepEqual(calls, [
    "write",
    "queue the close",
    "took",
    "draw",
    "state of " + comment.id + ' "handled"',
    "refresh open",
    "refresh done",
    "decisions"
  ]);
});

test("a close that storage refused is not told to the agent, and the card stays open", () => {
  const { after, calls, fill } = world([comment]);
  fill();
  after.closed(closeItem(comment));
  assert.deepEqual(calls, ["write"]);
});

test("a press on a decision is on both tabs and on its group", () => {
  const { after, calls } = world([comment]);
  after.pressed(comment);
  assert.deepEqual(calls, ["took", "draw", "refresh open", "refresh done", "decisions"]);
});

test("a hundred records lost at once are a hundred single readings, never the whole list", () => {
  const items = [...Array(100).keys()].map(() => fixtures.comment({ state: STATE.READY }));
  const { after, calls } = world(items);
  for (const item of items) after.placed(item);
  assert.equal(calls.filter((call) => call === "took").length, 100);
  assert.equal(calls.filter((call) => call === "reread the whole list").length, 0);
});

export function drawsOnlyWhatWasQueued(rail: Parameters<typeof drawQueued>[0], sync: Parameters<typeof queue>[0]): void {
  drawQueued(rail, queue(sync, comment));
}

function someElement(): Element {
  const node: object = { nodeType: 1, tagName: "P" };
  if (!isElement(node)) throw new Error("not an element");
  return node;
}

function isElement(node: object): node is Element {
  return "tagName" in node;
}
