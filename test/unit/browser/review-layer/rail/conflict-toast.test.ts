/*
 * read-when: Changing src/browser/review-layer/rail/conflict-toast.ts, or when one of these tests fails.
 * not-for: The toast on screen; see test/browser/conflict_toast.spec.js.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SEEN_PREFIX, bodyFor, createConflictToasts, titleFor } from "../../../../../src/browser/review-layer/rail/conflict-toast.ts";
import type {
  ConflictCardNode,
  ConflictRail,
  ConflictStorage,
  ConflictToastSpec
} from "../../../../../src/browser/review-layer/rail/conflict-toast.ts";
import type { ToastGoneReason } from "../../../../../src/browser/review-layer/rail/rail-names.ts";

const REVIEW = "conflict-toast-review";
const KEY = SEEN_PREFIX + REVIEW;
const ONE = "Your edit clashed with a change to the page";
const TWO = "2 of your edits clashed with changes to the page";

interface Shown {
  readonly id: string;
  readonly spec: ConflictToastSpec;
}

interface World {
  flagged: string[];
  readonly revs: Record<string, number>;
  hidden?: boolean;
}

interface Record0 {
  readonly rev: number;
}

interface Rail extends ConflictRail<Record0> {
  readonly shown: Shown[];
  readonly raised: ConflictToastSpec[];
  readonly dismissed: [string, ToastGoneReason][];
  readonly calls: string[];
  card: ConflictCardNode | null;
  refuse: boolean;
  swipe(): void;
  press(): void;
}

function fakeRail(): Rail {
  const shown: Shown[] = [];
  const raised: ConflictToastSpec[] = [];
  const dismissed: [string, ToastGoneReason][] = [];
  const calls: string[] = [];
  const seen = new Set<string>();
  function dismiss(id: string, reason: ToastGoneReason): void {
    const at = shown.findIndex((toast) => toast.id === id);
    const gone = shown[at];
    if (gone === undefined) return;
    shown.splice(at, 1);
    dismissed.push([id, reason]);
    gone.spec.onGone(reason);
  }
  const rail: Rail = {
    shown,
    raised,
    dismissed,
    calls,
    card: null,
    refuse: false,
    showToast(spec) {
      if (rail.refuse || seen.has(spec.key)) return null;
      seen.add(spec.key);
      const id = "toast-" + String(seen.size);
      shown.push({ id, spec });
      raised.push(spec);
      return id;
    },
    dismissToast: dismiss,
    swipe() {
      const first = shown[0];
      assert.ok(first);
      dismiss(first.id, "user");
    },
    press() {
      const first = shown[0];
      assert.ok(first);
      dismiss(first.id, "user");
      first.spec.onOpen();
    },
    collapse: (collapsed) => calls.push("collapse " + String(collapsed)),
    selectTab: (tab) => calls.push("selectTab " + tab),
    paneForItem: (item) => "pane-" + String(item.rev),
    revealCard: (id) => calls.push("revealCard " + id),
    setCardCollapsed: (id, collapsed) => calls.push("setCardCollapsed " + id + " " + String(collapsed)),
    cardNode: () => rail.card
  };
  return rail;
}

function memoryStorage(initial: Record<string, string> = {}): ConflictStorage & { readonly data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    }
  };
}

function page(world: World, storage: ConflictStorage | null) {
  const rail = fakeRail();
  const toasts = createConflictToasts({
    rail,
    reviewId: REVIEW,
    storage,
    conflictIds: () => [...world.flagged],
    itemById: (id) => {
      const rev = world.revs[id];
      return rev === undefined ? null : { rev };
    },
    isHidden: () => world.hidden === true
  });
  toasts.sync();
  return { rail, toasts };
}

function texts(rail: Rail): string[] {
  return rail.shown.map((toast) => toast.spec.text);
}

test("one new conflict raises one sticky toast with the agreed words", () => {
  const { rail } = page({ flagged: ["a"], revs: { a: 1 } }, memoryStorage());
  assert.equal(rail.shown.length, 1);
  const spec = rail.shown[0]?.spec;
  assert.ok(spec);
  assert.equal(spec.label, "Conflict");
  assert.equal(spec.text, ONE);
  assert.equal(spec.about, "Nothing is lost. Both versions are on the thread. Click to choose which to keep.");
  assert.equal(spec.sticky, true, "it does not time out: this is when a reviewer thinks their work is gone");
  assert.ok(spec.key.startsWith("conflict:"));
});

test("no conflicts, no toast, and a flagged id with no record is not a conflict", () => {
  const { rail, toasts } = page({ flagged: ["gone"], revs: {} }, memoryStorage());
  assert.equal(rail.shown.length, 0);
  assert.equal(toasts.sync(), null);
});

test("sync returns the id of the toast it raised, and null when the rail refuses it", () => {
  const world: World = { flagged: [], revs: { a: 1 } };
  const { rail, toasts } = page(world, memoryStorage());
  world.flagged = ["a"];
  rail.refuse = true;
  assert.equal(toasts.sync(), null);
  assert.equal(toasts.info().standing, null);
  rail.refuse = false;
  assert.equal(toasts.sync(), "toast-1");
});

test("a repaint that re-finds the same conflict does not raise a second toast", () => {
  const { rail, toasts } = page({ flagged: ["a"], revs: { a: 1 } }, memoryStorage());
  assert.equal(toasts.sync(), null);
  assert.equal(toasts.sync(), null);
  assert.equal(rail.raised.length, 1);
});

test("swiping it away is final for that conflict, however many passes follow", () => {
  const { rail, toasts } = page({ flagged: ["a"], revs: { a: 1 } }, memoryStorage());
  rail.swipe();
  toasts.sync();
  assert.equal(rail.raised.length, 1);
  assert.equal(rail.shown.length, 0);
});

test("a toast that timed out or was replaced deals with nothing", () => {
  const storage = memoryStorage();
  const world = { flagged: ["a"], revs: { a: 1 } };
  const first = page(world, storage);
  const shown = first.rail.shown[0];
  assert.ok(shown);
  first.rail.dismissToast(shown.id, "timeout");
  assert.deepEqual(first.toasts.info().dealt, []);
  assert.equal(page(world, storage).rail.shown.length, 1);
});

test("a reload with the conflict open and the toast untouched raises it again, once", () => {
  const world = { flagged: ["a"], revs: { a: 1 } };
  const storage = memoryStorage();
  assert.equal(page(world, storage).rail.shown.length, 1);
  const second = page(world, storage);
  second.toasts.sync();
  assert.equal(second.rail.raised.length, 1, "raised but never dealt with: it comes back");
  const third = page(world, storage);
  third.toasts.sync();
  third.toasts.sync();
  assert.equal(third.rail.raised.length, 1, "one toast, not one per reload or pass");
});

test("a reload after the toast was swiped raises nothing", () => {
  const world = { flagged: ["a"], revs: { a: 1 } };
  const storage = memoryStorage();
  page(world, storage).rail.swipe();
  assert.equal(page(world, storage).rail.shown.length, 0, "the reviewer dealt with it");
});

test("a reload after the toast was pressed raises nothing", () => {
  const world = { flagged: ["a"], revs: { a: 1 } };
  const storage = memoryStorage();
  page(world, storage).rail.press();
  assert.equal(page(world, storage).rail.shown.length, 0);
});

test("after a reload, two open conflicts not dealt with come back as one count toast", () => {
  const world = { flagged: ["a", "b"], revs: { a: 1, b: 1 } };
  const storage = memoryStorage();
  page(world, storage);
  assert.deepEqual(texts(page(world, storage).rail), [TWO]);
});

test("a count toast replaced by a newer count is not dealt with: a reload still shows it", () => {
  const world = { flagged: ["a"], revs: { a: 1, b: 1 } };
  const storage = memoryStorage();
  const first = page(world, storage);
  world.flagged = ["a", "b"];
  first.toasts.sync();
  assert.deepEqual(texts(page(world, storage).rail), [TWO]);
});

test("the same record conflicting at a NEW rev is a new conflict", () => {
  const world = { flagged: ["a"], revs: { a: 1 } };
  const storage = memoryStorage();
  page(world, storage).rail.swipe();
  world.revs.a = 2;
  assert.equal(page(world, storage).rail.shown.length, 1);
});

test("two conflicts at once are one toast that names the count", () => {
  const { rail } = page({ flagged: ["a", "b"], revs: { a: 1, b: 3 } }, memoryStorage());
  assert.deepEqual(texts(rail), [TWO]);
});

test("a second conflict arriving while the first stands becomes one count toast", () => {
  const world = { flagged: ["a"], revs: { a: 1, b: 1 } };
  const { rail, toasts } = page(world, memoryStorage());
  world.flagged = ["a", "b"];
  toasts.sync();
  assert.deepEqual(texts(rail), [TWO], "replaced, not stacked");
  assert.deepEqual(rail.dismissed, [["toast-1", "replaced"]]);
  assert.notEqual(rail.raised[0]?.key, rail.raised[1]?.key, "every raise has its own key");
  assert.deepEqual(toasts.info().standing, { toastId: "toast-2", ids: ["a", "b"] });
});

test("the count wording", () => {
  assert.equal(titleFor(0), ONE);
  assert.equal(titleFor(1), ONE);
  assert.equal(titleFor(3), "3 of your edits clashed with changes to the page");
  assert.equal(bodyFor(1), "Nothing is lost. Both versions are on the thread. Click to choose which to keep.");
  assert.equal(bodyFor(2), "Nothing is lost. Both versions are on each thread. Click to choose which to keep.");
});

test("resolving the conflict takes the toast away", () => {
  const world = { flagged: ["a"], revs: { a: 1 } };
  const { rail, toasts } = page(world, memoryStorage());
  world.flagged = [];
  toasts.resolved("a");
  assert.equal(rail.shown.length, 0);
  assert.deepEqual(rail.dismissed, [["toast-1", "replaced"]]);
});

test("a conflict replay still flags for a moment after it was resolved is not raised again", () => {
  const { rail, toasts } = page({ flagged: ["a"], revs: { a: 1 } }, memoryStorage());
  rail.swipe();
  toasts.resolved("a");
  assert.equal(rail.raised.length, 1);
  assert.deepEqual(toasts.info().dealt, ["a:1"]);
});

test("with two standing, resolving one keeps the toast; resolving both removes it", () => {
  const world = { flagged: ["a", "b"], revs: { a: 1, b: 1 } };
  const { rail, toasts } = page(world, memoryStorage());
  world.flagged = ["b"];
  toasts.resolved("a");
  assert.equal(rail.shown.length, 1);
  assert.deepEqual(toasts.info().standing?.ids, ["b"]);
  world.flagged = [];
  toasts.resolved("b");
  assert.equal(rail.shown.length, 0);
});

test("a conflict that was resolved and comes back at the same rev is told again", () => {
  const world = { flagged: ["a"], revs: { a: 1 } };
  const { rail, toasts } = page(world, memoryStorage());
  world.flagged = [];
  toasts.resolved("a");
  world.flagged = ["a"];
  toasts.sync();
  assert.equal(rail.shown.length, 1);
});

test("hidden for presenting: held, not spent, and shown on return", () => {
  const world = { flagged: ["a"], revs: { a: 1 }, hidden: true };
  const { rail, toasts } = page(world, memoryStorage());
  assert.equal(rail.shown.length, 0, "nothing over the slides");
  assert.deepEqual(toasts.info().raised, []);
  world.hidden = false;
  toasts.sync();
  assert.equal(rail.shown.length, 1, "waiting for them when they come back");
});

test("while hidden, a standing toast still narrows and closed conflicts are still forgotten", () => {
  const world = { flagged: ["a", "b"], revs: { a: 1, b: 1 }, hidden: false };
  const { rail, toasts } = page(world, memoryStorage());
  world.hidden = true;
  world.flagged = ["b"];
  toasts.sync();
  assert.deepEqual(toasts.info().standing?.ids, ["b"]);
  assert.deepEqual(toasts.info().raised, ["b:1"]);
  assert.equal(rail.raised.length, 1);
});

test("pressing it opens the rail on the card, revealed, unfolded, scrolled to and focused", () => {
  const world = { flagged: ["a", "b"], revs: { a: 1, b: 2 } };
  const { rail } = page(world, memoryStorage());
  const done: string[] = [];
  const card: ConflictCardNode = {
    tabIndex: 0,
    focus: () => done.push("focus"),
    scrollIntoView: () => done.push("scroll card"),
    querySelector: (selector) => ({
      scrollIntoView: (options) => done.push("scroll " + selector + " " + options.block)
    })
  };
  rail.card = card;
  world.flagged = ["b"];
  rail.press();
  assert.deepEqual(rail.calls, [
    "collapse false",
    "selectTab pane-2",
    "revealCard b",
    "setCardCollapsed b false"
  ]);
  assert.deepEqual(done, ["scroll [data-lahe-conflict] nearest", "focus"]);
  assert.equal(card.tabIndex, -1);
});

test("pressing with nothing still flagged goes to the first it named, and scrolls the card when it has no choice in it", () => {
  const world = { flagged: ["a"], revs: { a: 1 } };
  const { rail } = page(world, memoryStorage());
  const done: string[] = [];
  rail.card = {
    tabIndex: 0,
    focus: () => done.push("focus"),
    scrollIntoView: () => done.push("scroll card"),
    querySelector: () => null
  };
  world.flagged = [];
  rail.press();
  assert.ok(rail.calls.includes("revealCard a"));
  assert.deepEqual(done, ["scroll card", "focus"]);
});

test("pressing with no card node still opens the rail", () => {
  const { rail } = page({ flagged: ["a"], revs: { a: 1 } }, memoryStorage());
  rail.press();
  assert.equal(rail.calls[0], "collapse false");
});

test("no storage still stops repeats within the page", () => {
  const { rail, toasts } = page({ flagged: ["a"], revs: { a: 1 } }, null);
  rail.swipe();
  toasts.sync();
  assert.equal(rail.raised.length, 1);
});

test("a storage that cannot be read or written, or holds nonsense, reads as nothing stored and still stops repeats", () => {
  const broken: ConflictStorage = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("full");
    }
  };
  for (const storage of [broken, memoryStorage({ [KEY]: "not json" }), memoryStorage({ [KEY]: "7" })]) {
    const { rail, toasts } = page({ flagged: ["a"], revs: { a: 1 } }, storage);
    assert.equal(rail.raised.length, 1);
    rail.swipe();
    toasts.sync();
    assert.equal(rail.raised.length, 1);
  }
});

test("a stored plain list is not read", () => {
  const { rail } = page({ flagged: ["a"], revs: { a: 1 } }, memoryStorage({ [KEY]: '["a:1"]' }));
  assert.equal(rail.raised.length, 1);
});

test("the state is stored under the review's key, and each list keeps its newest 50", () => {
  const ids = [...new Array(60).keys()].map((i) => "r" + String(i));
  const revs = Object.fromEntries(ids.map((id) => [id, 1]));
  const storage = memoryStorage();
  const { rail } = page({ flagged: ids, revs }, storage);
  rail.swipe();
  const stored: unknown = JSON.parse(storage.data.get(KEY) ?? "null");
  const newest = ids.slice(-50).map((id) => id + ":1");
  assert.deepEqual(stored, { raised: newest, dealt: newest });
});

test("a standing conflict that replay clears by itself is forgotten, so the same clash is told again", () => {
  const world = { flagged: ["a"], revs: { a: 1 } };
  const { rail, toasts } = page(world, memoryStorage());
  world.flagged = [];
  toasts.sync();
  assert.equal(rail.shown.length, 0);
  world.flagged = ["a"];
  toasts.sync();
  assert.equal(rail.shown.length, 1, "the same record and rev clashing later is news");
});

test("a swiped conflict that another tab resolves is forgotten too", () => {
  const world = { flagged: ["a"], revs: { a: 1 } };
  const { rail, toasts } = page(world, memoryStorage());
  rail.swipe();
  world.flagged = [];
  toasts.sync();
  world.flagged = ["a"];
  toasts.sync();
  assert.equal(rail.shown.length, 1);
  assert.deepEqual(toasts.info().dealt, [], "nothing left marked dealt with");
});

test("forgetting one record keeps another whose id starts with it", () => {
  const world = { flagged: ["a", "a:b"], revs: { a: 1, "a:b": 1 } };
  const { rail, toasts } = page(world, memoryStorage());
  world.flagged = ["a:b"];
  toasts.sync();
  assert.deepEqual(toasts.info().raised, ["a:b:1"]);
  assert.deepEqual(toasts.info().standing?.ids, ["a:b"]);
  assert.equal(rail.raised.length, 1);
});

test("leaving read-only syncs the conflict toast, so a clash found while refused is told", () => {
  const source = readFileSync(new URL("../../../../../src/layer/index.js", import.meta.url), "utf8");
  const start = source.indexOf("function exitReadOnly()");
  assert.notEqual(start, -1);
  const body = source.slice(start, source.indexOf("\n    }\n", start));
  assert.match(body, /conflictToasts\.sync\(\);\s*$/, "the last thing exitReadOnly does");
});
