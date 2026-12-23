/*
 * read-when: Changing src/browser/review-layer/rail/tabs/reply-toasts.ts, or when one of these tests fails.
 * not-for: The toast on screen; see test/browser/reply_toast.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { NEGLECT_MS, createReplyToasts, forgetPageLife, lifeOf } from "../../../../../../src/browser/review-layer/rail/tabs/reply-toasts.ts";
import type { PageLife, ReplyToasts } from "../../../../../../src/browser/review-layer/rail/tabs/reply-toasts.ts";
import type { ToastGoneReason } from "../../../../../../src/browser/review-layer/rail/rail-names.ts";
import type { ToastSpec } from "../../../../../../src/browser/review-layer/rail/rail-types.ts";
import type { Item } from "../../../../../../src/contract/record.ts";
import { TOOL_ROUND } from "../../../../../../src/contract/record.ts";
import { pageCheckReopenOf } from "../../../../../../src/domain/page-check.ts";
import { REVIEW, answer, answered, comment, flagged, question, refusal } from "./tab-fixtures.ts";

const START = Date.parse("2026-08-19T12:00:00.000Z");
const JUST_NOW = "2026-08-19T11:59:30.000Z";
const LONG_AGO = "2026-08-19T10:00:00.000Z";

interface Standing {
  readonly id: string;
  readonly key: string;
  readonly spec: ToastSpec;
}

interface World {
  readonly toasts: ReplyToasts;
  readonly life: PageLife;
  readonly standing: Standing[];
  readonly read: Set<string>;
  readonly opened: string[];
  readonly items: Map<string, Item>;
  quiet: boolean;
  watching: boolean;
  put(...items: readonly Item[]): void;
  readonly texts: () => string[];
  gone(why: ToastGoneReason, only?: string): void;
  settle(): void;
  pass(ms: number): void;
  again(): ReplyToasts;
}

function world(...items: readonly Item[]): World {
  forgetPageLife(REVIEW);
  const life = lifeOf(REVIEW);
  const standing: Standing[] = [];
  const keys = new Set<string>();
  const read = new Set<string>();
  const opened: string[] = [];
  const held = new Map(items.map((item) => [item.id, item]));
  const timers = new Map<number, { readonly at: number; readonly run: () => void }>();
  let now = START;
  let made = 0;

  const dismiss = (id: string, why: ToastGoneReason = "user"): boolean => {
    const at = standing.findIndex((toast) => toast.id === id);
    const [toast] = at === -1 ? [] : standing.splice(at, 1);
    toast?.spec.onGone?.(why);
    return toast !== undefined;
  };
  const unread = (): readonly Item[] => [...held.values()].filter((item) => item.reply && !read.has(item.id));

  const create = (): ReplyToasts =>
    createReplyToasts({
      rail: {
        showToast: (spec) => {
          made += 1;
          const id = "toast-" + String(made);
          const key = spec.key ?? id;
          if (keys.has(key)) return null;
          keys.add(key);
          standing.push({ id, key, spec });
          return id;
        },
        dismissToast: dismiss,
        toastInfo: () => ({ count: standing.length, more: 0, toasts: standing.map(({ id, key }) => ({ id, key })) })
      },
      life,
      item: (id) => held.get(id) ?? null,
      unread,
      isQuiet: () => here.quiet,
      isWatching: () => here.watching,
      open: (id) => opened.push(id),
      openTabOf: (ids) => opened.push("tab of " + String(ids.length)),
      read: (id) => {
        read.add(id);
        here.settle();
      },
      now: () => now,
      timers: {
        setTimeout: (run: TimerHandler, ms?: number) => {
          made += 1;
          assert.ok(typeof run === "function");
          timers.set(made, { at: now + (ms ?? 0), run: () => { Reflect.apply(run, undefined, []); } });
          return made;
        },
        clearTimeout: (id) => {
          if (id !== undefined) timers.delete(id);
        }
      }
    });

  const toasts = create();
  const here: World = {
    toasts,
    life,
    standing,
    read,
    opened,
    items: held,
    quiet: false,
    watching: false,
    put: (...more) => {
      for (const item of more) held.set(item.id, item);
    },
    texts: () => standing.map((toast) => toast.spec.text),
    gone: (why, only) => {
      for (const toast of [...standing]) if (only === undefined || toast.spec.text === only) dismiss(toast.id, why);
    },
    settle: () => {
      toasts.settled(new Set(unread().map((item) => item.id)));
    },
    pass: (ms) => {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.run();
      }
    },
    again: () => {
      toasts.stop();
      return create();
    }
  };
  return here;
}

const says = (text: string, at: string = JUST_NOW): Item => answered(comment(), flagged({ text, at }));
const four = (at?: string): Item[] => ["one", "two", "three", "four"].map((text) => says(text, at));

test("a question is told with its words and waits; any other runs the rail's clock", () => {
  const asked = answered(comment(), question());
  const told = says("Made it.");
  const { toasts, standing } = world(asked, told);
  assert.ok(toasts.arrived(asked.id));
  assert.ok(toasts.arrived(told.id));
  assert.deepEqual(
    standing.map(({ spec }) => [spec.label, spec.text, spec.about, spec.sticky]),
    [
      ["Question", "which heading do you mean?", "The trainer writes the plan every week.", true],
      ["claude says", "Made it.", "The trainer writes the plan every week.", false]
    ]
  );
});

test("a refusal is told without a flag, and a routine confirmation never", () => {
  const refused = answered(comment(), refusal());
  const routine = answered(comment(), answer());
  const wordless = answered(comment(), flagged({ text: null }));
  const { toasts, texts } = world(refused, routine, wordless);
  for (const item of [refused, routine, wordless]) toasts.arrived(item.id);
  assert.deepEqual(texts(), ["no such file"]);
  assert.equal(toasts.arrived("itm_gone"), null);
});

test("nothing is told on the tab in sight, in a quiet window, or about a tool round", () => {
  const asked = answered(comment(), question());
  const round = pageCheckReopenOf(answered(comment(), answer()), "stamp it", LONG_AGO, TOOL_ROUND.PAGE_CHECK_STAMP);
  const here = world(asked, answered(round, refusal()));
  here.toasts.arrived(round.id);
  here.watching = true;
  here.toasts.arrived(asked.id);
  here.watching = false;
  here.quiet = true;
  here.toasts.arrived(asked.id);
  assert.deepEqual(here.texts(), []);
  assert.equal(here.life.announced.size, 0, "what was not told is not remembered as told");
});

test("a batch is a toast each, never a count, and the same answer is told once", () => {
  const items = four();
  const { toasts, texts } = world(...items);
  for (const item of [...items, ...items]) toasts.arrived(item.id);
  assert.deepEqual(texts(), ["one", "two", "three", "four"]);
});

test("the X means read; running out of time does not", () => {
  const read = says("read");
  const ignored = says("ignored");
  const here = world(read, ignored);
  here.toasts.arrived(read.id);
  here.toasts.arrived(ignored.id);
  here.gone("user", "read");
  here.gone("timeout", "ignored");
  assert.deepEqual([...here.read], [read.id]);
  assert.deepEqual([...here.life.neglected], [ignored.id]);
});

test("pressing a toast opens its card, and pressing the count opens the tab", () => {
  const items = four(LONG_AGO);
  const here = world(...items);
  const single = says("fresh");
  here.put(single);
  here.toasts.arrived(single.id);
  here.standing[0]?.spec.onOpen?.();
  here.gone("user");
  here.toasts.waiting();
  here.standing[0]?.spec.onOpen?.();
  assert.deepEqual(here.opened, [single.id, "tab of 4"]);
});

test("an answer left unread comes back two minutes later as itself, and then it stays", () => {
  const item = says("did the first one");
  const here = world(item);
  here.toasts.arrived(item.id);
  here.gone("timeout");
  here.pass(NEGLECT_MS - 1);
  assert.deepEqual(here.texts(), []);
  here.pass(1);
  assert.deepEqual(here.texts(), ["did the first one"]);
  assert.equal(here.standing[0]?.spec.sticky, true);
  here.read.add(item.id);
  here.settle();
  assert.deepEqual(here.texts(), [], "read, it is taken away");
});

test("three neglected answers come back with their words, four as one count that stays", () => {
  const items = four();
  const here = world(...items);
  for (const item of items.slice(0, 3)) here.toasts.arrived(item.id);
  here.gone("timeout");
  assert.equal(here.toasts.sweep(), 3);
  assert.deepEqual(here.texts(), ["one", "two", "three"]);

  const more = world(...items, answered(comment(), question()));
  for (const item of more.items.keys()) more.toasts.arrived(item);
  more.gone("timeout");
  assert.equal(more.toasts.sweep(), 5);
  assert.deepEqual(more.texts(), ["5 replies are waiting, 1 of them is a question."]);
  assert.equal(more.standing[0]?.spec.label, "Waiting");
  assert.equal(more.standing[0].spec.sticky, true);
  more.toasts.sweep();
  assert.equal(more.standing.length, 1, "a new count replaces the one that stood");
});

test("neglected answers come back in the order they were left", () => {
  const items = four();
  const here = world(...items);
  for (const item of items) here.toasts.arrived(item.id);
  for (const text of ["three", "one"]) here.gone("timeout", text);
  here.toasts.sweep();
  assert.deepEqual(here.texts(), ["two", "four", "three", "one"]);
});

test("a count never names an answer whose own toast is still on screen", () => {
  const items = [...four(), says("still up")];
  const here = world(...items);
  for (const item of items) here.toasts.arrived(item.id);
  for (const text of ["one", "two", "three", "four"]) here.gone("timeout", text);
  here.toasts.sweep();
  assert.deepEqual(here.texts(), ["still up", "4 replies are waiting."]);
});

test("the count goes when one of its answers is read, and the rest are told at the next sweep", () => {
  const items = four(LONG_AGO);
  const here = world(...items);
  here.toasts.waiting();
  assert.deepEqual(here.texts(), ["4 replies are waiting."]);
  here.settle();
  assert.equal(here.standing.length, 1, "nothing was read, so it stands");
  here.read.add(items[0]?.id ?? "");
  here.settle();
  assert.deepEqual(here.texts(), []);
  assert.equal(here.life.count, null);
  here.pass(NEGLECT_MS);
  assert.deepEqual(here.texts(), ["two", "three", "four"]);
});

test("a count whose answers are on another page is not read, so they are told again there", () => {
  const items = four(LONG_AGO);
  const here = world(...items);
  here.toasts.waiting();
  here.items.clear();
  here.settle();
  assert.deepEqual(here.texts(), [], "this page has nothing waiting");
  here.put(...items);
  here.pass(NEGLECT_MS);
  assert.deepEqual(here.texts(), ["4 replies are waiting."]);
});

test("a load tells recent answers as news, a few old ones with their words, and many old ones as one count", () => {
  const recent = world(says("just did this"));
  recent.toasts.waiting();
  assert.deepEqual(recent.texts(), ["just did this"]);
  assert.equal(recent.standing[0]?.spec.sticky, false);

  const old = world(says("did this yesterday", LONG_AGO));
  old.toasts.waiting();
  assert.deepEqual(old.texts(), ["did this yesterday"]);
  assert.equal(old.standing[0]?.spec.sticky, true);

  const pile = world(...four(LONG_AGO));
  assert.equal(pile.toasts.waiting(), 4);
  assert.deepEqual(pile.texts(), ["4 replies are waiting."]);
});

test("a load leaves out what is in sight, and an answer with no time is new", () => {
  const here = world(answered(comment(), flagged({ text: "no time", at: null })));
  here.watching = true;
  assert.equal(here.toasts.waiting(), 0);
  here.watching = false;
  here.toasts.waiting();
  assert.deepEqual(here.standing.map((toast) => toast.spec.sticky), [false]);
});

test("a remount says nothing this page has said, and still brings back what was left", () => {
  const item = says("carried it over");
  const here = world(item);
  here.toasts.arrived(item.id);
  here.gone("timeout");
  const after = here.again();
  assert.equal(after.waiting(), 0);
  after.start();
  here.pass(NEGLECT_MS);
  assert.deepEqual(here.texts(), ["carried it over"]);
});

test("a record that left the review is forgotten; one on another page is not", () => {
  const gone = says("gone");
  const elsewhere = says("elsewhere");
  const here = world(gone, elsewhere);
  for (const item of [gone, elsewhere]) here.toasts.arrived(item.id);
  here.gone("timeout");
  here.items.clear();
  here.toasts.forget(new Set([elsewhere.id]));
  here.settle();
  assert.deepEqual([...here.life.announced], [elsewhere.id]);
  assert.deepEqual([...here.life.neglected], [elsewhere.id]);
});

test("a sweep that comes due in a quiet window runs when the window may speak again", () => {
  const item = says("while you were away");
  const here = world(item);
  here.toasts.arrived(item.id);
  here.gone("timeout");
  here.quiet = true;
  here.pass(NEGLECT_MS);
  here.toasts.start();
  assert.deepEqual(here.texts(), []);
  here.quiet = false;
  here.toasts.start();
  assert.deepEqual(here.texts(), ["while you were away"]);
});

test("a window that may speak again does not tell early what is not yet due", () => {
  const item = says("a moment ago");
  const here = world(item);
  here.toasts.arrived(item.id);
  here.gone("timeout");
  here.quiet = true;
  here.pass(NEGLECT_MS / 2);
  here.quiet = false;
  here.toasts.start();
  assert.deepEqual(here.texts(), []);
  here.pass(NEGLECT_MS / 2);
  assert.deepEqual(here.texts(), ["a moment ago"]);
});

test("the wait is two minutes unless a test shortens it, and stopped it does not run", () => {
  const item = says("short");
  const here = world(item);
  assert.equal(here.toasts.delay(), 120_000);
  assert.equal(here.toasts.delay(50), 50);
  here.toasts.arrived(item.id);
  here.gone("timeout");
  here.toasts.stop();
  here.pass(1000);
  assert.deepEqual(here.texts(), []);
});
