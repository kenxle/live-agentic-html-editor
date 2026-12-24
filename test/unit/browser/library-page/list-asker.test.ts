/*
 * read-when: Changing src/browser/library-page/list-asker.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createListAsker } from "../../../../src/browser/library-page/list-asker.ts";
import type { ListAsker } from "../../../../src/browser/library-page/list-asker.ts";
import type { ListAnswer } from "../../../../src/browser/library-page/server-client.ts";

const GOOD: ListAnswer = { ok: true, text: "{}" };
const DOWN: ListAnswer = { ok: false, reason: "no-answer" };

interface Rig {
  readonly asker: ListAsker;
  readonly log: string[];
  readonly answer: (given: ListAnswer) => Promise<void>;
  readonly fire: () => Promise<void>;
  readonly timers: () => number;
  stop: boolean;
  stamp: string | null;
  again: number;
}

function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function rig(): Rig {
  const log: string[] = [];
  const out: ((answer: ListAnswer) => void)[] = [];
  let timer: (() => void) | null = null;
  let asked = 0;
  const made: Rig = {
    log,
    stop: false,
    stamp: null,
    again: 0,
    asker: createListAsker({
      stamp: () => made.stamp,
      ask: (since) => {
        asked += 1;
        log.push("ask " + String(asked) + (since === null ? "" : " since " + since));
        assert.equal(out.length, 0, "never two out at once");
        return new Promise((resolve) => out.push(resolve));
      },
      take: (answer, number) => {
        log.push("take " + String(number) + (answer.ok ? " good" : " " + answer.reason));
        if (made.again > 0) {
          made.again -= 1;
          return Promise.resolve("again");
        }
        return Promise.resolve(made.stop ? "stop" : "go-on");
      },
      later: (run) => {
        timer = run;
        return () => {
          timer = null;
        };
      }
    }),
    answer: async (given) => {
      const next = out.shift();
      assert.ok(next, "a request is out");
      next(given);
      await settle();
    },
    fire: async () => {
      const run = timer;
      assert.ok(run, "a timer is set");
      timer = null;
      run();
      await settle();
    },
    timers: () => (timer === null ? 0 : 1)
  };
  return made;
}

function mark(r: Rig, name: string, done: Promise<void>): void {
  void done.then(() => r.log.push("done " + name));
}

test("refresh with none out asks at once, and resolves once the answer is taken", async () => {
  const r = rig();
  mark(r, "a", r.asker.refresh());
  assert.deepEqual(r.log, ["ask 1"]);
  await r.answer(GOOD);
  assert.deepEqual(r.log, ["ask 1", "take 1 good", "done a"]);
});

test("with one out, one more goes after it, however many times refresh is called", async () => {
  const r = rig();
  mark(r, "a", r.asker.refresh());
  mark(r, "b", r.asker.refresh());
  mark(r, "c", r.asker.refresh());
  await r.answer(GOOD);
  assert.deepEqual(r.log, ["ask 1", "take 1 good", "ask 2", "done a"]);
  assert.equal(r.timers(), 0);
  await r.answer(GOOD);
  assert.deepEqual(r.log.slice(4), ["take 2 good", "done b", "done c"]);
  assert.equal(r.timers(), 1);
});

test("the next request is set up only after the last answer was taken", async () => {
  const r = rig();
  void r.asker.refresh();
  assert.equal(r.timers(), 0);
  await r.answer(GOOD);
  assert.equal(r.timers(), 1);
  await r.fire();
  assert.equal(r.log.at(-1), "ask 2");
  assert.equal(r.timers(), 0);
});

test("a refresh while the timer waits asks now and drops the timer", async () => {
  const r = rig();
  void r.asker.refresh();
  await r.answer(GOOD);
  void r.asker.refresh();
  assert.equal(r.log.at(-1), "ask 2");
  assert.equal(r.timers(), 0);
});

test("one unanswered request is asked again at once, and only two in a row are handed on", async () => {
  const r = rig();
  mark(r, "a", r.asker.refresh());
  await r.answer(DOWN);
  assert.deepEqual(r.log, ["ask 1", "ask 2"]);
  await r.answer(GOOD);
  assert.deepEqual(r.log, ["ask 1", "ask 2", "take 2 good", "done a"]);
  await r.fire();
  await r.answer(DOWN);
  await r.answer(DOWN);
  assert.deepEqual(r.log.slice(4), ["ask 3", "ask 4", "take 4 no-answer"]);
});

test("no other failure is asked again early", async () => {
  const r = rig();
  void r.asker.refresh();
  await r.answer({ ok: false, reason: "refused", status: 500, code: null, message: null, remedy: null });
  assert.deepEqual(r.log, ["ask 1", "take 1 refused"]);
});

test("after take says stop, nothing is asked again and refresh resolves at once", async () => {
  const r = rig();
  r.stop = true;
  mark(r, "a", r.asker.refresh());
  mark(r, "b", r.asker.refresh());
  await r.answer(GOOD);
  assert.deepEqual(r.log, ["ask 1", "take 1 good", "done a", "done b"]);
  assert.equal(r.timers(), 0);
  await r.asker.refresh();
  assert.equal(r.log.length, 4);
});

test("nextNumber is the number the next request will carry", async () => {
  const r = rig();
  assert.equal(r.asker.nextNumber(), 1);
  void r.asker.refresh();
  assert.equal(r.asker.nextNumber(), 2);
  await r.answer(DOWN);
  assert.equal(r.asker.nextNumber(), 3);
});

test("a take that throws does not end the polling", async () => {
  let asks = 0;
  let timers = 0;
  const asker = createListAsker({
    stamp: () => null,
    ask: () => {
      asks += 1;
      return Promise.resolve(GOOD);
    },
    take: () => Promise.reject(new Error("broken")),
    later: () => {
      timers += 1;
      return () => undefined;
    }
  });
  await asker.refresh();
  assert.deepEqual([asks, timers], [1, 1]);
});

test("each request is handed the stamp held when it leaves", async () => {
  const r = rig();
  r.stamp = "a.1";
  void r.asker.refresh();
  await r.answer(DOWN);
  r.stamp = "a.2";
  await r.answer(GOOD);
  await r.fire();
  assert.deepEqual(r.log, ["ask 1 since a.1", "ask 2 since a.1", "take 2 good", "ask 3 since a.2"]);
});

test("an answer that could not be laid over the list is asked for again at once, whole, and refresh waits for it", async () => {
  const r = rig();
  r.stamp = "a.1";
  r.again = 1;
  mark(r, "a", r.asker.refresh());
  await r.answer(GOOD);
  assert.deepEqual(r.log, ["ask 1 since a.1", "take 1 good", "ask 2"]);
  assert.equal(r.timers(), 0);
  assert.equal(r.asker.nextNumber(), 3);
  await r.answer(GOOD);
  assert.deepEqual(r.log.slice(3), ["take 2 good", "done a"]);
  assert.equal(r.timers(), 1);
});

test("a second answer that cannot be used waits for the next turn of the poll", async () => {
  const r = rig();
  r.again = 2;
  void r.asker.refresh();
  await r.answer(GOOD);
  await r.answer(GOOD);
  assert.deepEqual(r.log, ["ask 1", "take 1 good", "ask 2", "take 2 good"]);
  assert.equal(r.timers(), 1);
});
