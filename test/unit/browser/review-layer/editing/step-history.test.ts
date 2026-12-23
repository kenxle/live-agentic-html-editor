/*
 * read-when: Changing what one Cmd-Z takes back inside an edit, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SESSION_HISTORY_MAX,
  SESSION_HISTORY_MAX_CHARS,
  TYPING_BURST_IDLE_MS,
  createStepHistory
} from "../../../../../src/browser/review-layer/editing/step-history.ts";
import type { Step, StepHistory } from "../../../../../src/browser/review-layer/editing/step-history.ts";

interface Rig {
  readonly history: StepHistory;
  readonly taken: () => number;
  words: () => string;
  write: (...blocks: string[]) => void;
  type: (letter: string) => void;
  pass: (ms: number) => void;
  timers: () => number;
}

function rig(): Rig {
  let page: readonly string[] = [""];
  let taken = 0;
  let now = 0;
  let made = 0;
  const timers = new Map<number, { readonly at: number; readonly run: () => void }>();
  const history = createStepHistory<number>({
    clock: {
      now: () => now,
      setTimeout: (run, ms) => {
        made += 1;
        timers.set(made, { at: now + ms, run });
        return made;
      },
      clearTimeout: (timer) => {
        timers.delete(timer);
      }
    },
    take: (): Step<number> => {
      taken += 1;
      const [anchor = "", ...rest] = page;
      return {
        anchor: { tag: "p", html: anchor, moved: null },
        blocks: rest.map((html) => ({ tag: "p", html, moved: null })),
        caret: anchor.length
      };
    },
    put: ({ anchor, blocks, caret }) => {
      page = [anchor?.html ?? "", ...blocks.map(({ html }) => html)];
      assert.equal(caret, anchor?.html.length);
    }
  });
  return {
    history,
    taken: () => taken,
    words: () => page.join("|"),
    write: (...blocks) => {
      history.change();
      page = blocks;
    },
    type: (letter) => {
      history.key();
      const [anchor = "", ...rest] = page;
      page = [anchor + letter, ...rest];
    },
    pass: (ms) => {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.run();
      }
    },
    timers: () => timers.size
  };
}

test("the numbers", () => {
  assert.deepEqual([SESSION_HISTORY_MAX, SESSION_HISTORY_MAX_CHARS, TYPING_BURST_IDLE_MS], [100, 4000000, 1000]);
});

test("a burst of typing is one step, and a key inside it takes nothing", () => {
  const edit = rig();
  for (const letter of "abc") {
    edit.type(letter);
    edit.pass(TYPING_BURST_IDLE_MS - 1);
  }
  assert.equal(edit.taken(), 1);
  assert.equal(edit.history.undo(), true);
  assert.equal(edit.words(), "");
  assert.equal(edit.history.undo(), false);
});

test("a pause of a second ends a burst", () => {
  const edit = rig();
  edit.type("a");
  edit.pass(TYPING_BURST_IDLE_MS);
  edit.type("b");
  edit.history.undo();
  assert.equal(edit.words(), "a");
  edit.history.undo();
  assert.equal(edit.words(), "");
});

test("a block change ends a burst and is a step of its own", () => {
  const edit = rig();
  edit.type("a");
  edit.write("a", "");
  edit.type("b");
  edit.history.undo();
  assert.equal(edit.words(), "a|");
  edit.history.undo();
  assert.equal(edit.words(), "a");
  edit.history.undo();
  assert.equal(edit.words(), "");
  for (const words of ["a", "a|", "ab|"]) {
    assert.equal(edit.history.redo(), true);
    assert.equal(edit.words(), words);
  }
  assert.equal(edit.history.redo(), false);
});

test("a new change forgets what was undone", () => {
  const edit = rig();
  edit.write("one");
  edit.write("two");
  edit.history.undo();
  edit.type("!");
  assert.equal(edit.history.redo(), false);
  assert.equal(edit.words(), "one!");
});

test("typing after an undo is a new burst, not the end of the old one", () => {
  const edit = rig();
  edit.type("a");
  edit.history.undo();
  edit.type("b");
  assert.equal(edit.history.undo(), true);
  assert.equal(edit.words(), "");
});

test("step 101 drops the oldest", () => {
  const edit = rig();
  for (let at = 1; at <= SESSION_HISTORY_MAX + 1; at += 1) edit.write("w" + String(at));
  assert.equal(edit.history.report().undo, SESSION_HISTORY_MAX);
  while (edit.history.undo());
  assert.equal(edit.words(), "w1");
});

test("a string many steps hold is counted once, and no longer once the last of them goes", () => {
  const edit = rig();
  const long = "x".repeat(1000);
  edit.write("ab", long);
  for (const anchor of ["cd", "ef", "gh"]) edit.write(anchor, long);
  assert.deepEqual(edit.history.report(), { undo: 4, redo: 0, chars: long.length + 6 });
  while (edit.history.undo());
  assert.equal(edit.history.report().redo, 4);
  assert.equal(edit.history.report().chars, long.length + 8);
  edit.type("a");
  assert.deepEqual(edit.history.report(), { undo: 1, redo: 0, chars: 0 });
});

test("too many characters drop the oldest steps, and never the newest", () => {
  const edit = rig();
  const third = SESSION_HISTORY_MAX_CHARS / 3;
  for (const letter of ["a", "b", "c", "d"]) edit.write(letter.repeat(third + 1));
  assert.deepEqual(edit.history.report(), { undo: 2, redo: 0, chars: 2 * Math.floor(third + 1) });
  edit.write("e".repeat(SESSION_HISTORY_MAX_CHARS + 1));
  edit.write("f");
  assert.equal(edit.history.report().undo, 1);
});

test("the end of an edit leaves no timer", () => {
  const edit = rig();
  edit.type("a");
  assert.equal(edit.timers(), 1);
  edit.history.endBurst();
  assert.equal(edit.timers(), 0);
});
