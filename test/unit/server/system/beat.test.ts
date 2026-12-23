/*
 * read-when: Changing src/server/system/beat.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createBeat } from "../../../../src/server/system/beat.ts";
import type { Beat, Schedule } from "../../../../src/server/system/beat.ts";

const EVERY_MS = 15000;
const NAMES = ["first", "second", "third"] as const;

type Name = (typeof NAMES)[number];

interface World {
  readonly beat: Beat;
  readonly ran: Name[];
  readonly lines: string[];
  readonly fails: Map<Name, () => unknown>;
}

function world(schedule?: Schedule): World {
  const ran: Name[] = [];
  const lines: string[] = [];
  const fails = new Map<Name, () => unknown>();
  const steps = NAMES.map((name) => ({
    failed: "the " + name + " step failed",
    run: () => {
      ran.push(name);
      return fails.get(name)?.();
    }
  }));
  const beat = createBeat({ steps, everyMs: EVERY_MS, schedule, log: { helperLog: (line) => lines.push(line) } });
  return { beat, ran, lines, fails };
}

const FAILURES: readonly (readonly [string, (why: string) => unknown])[] = [
  [
    "throws",
    (why) => {
      throw new Error(why);
    }
  ],
  ["is rejected", (why) => Promise.reject(new Error(why))]
];

for (const name of NAMES) {
  for (const [how, failing] of FAILURES) {
    test("when the " + name + " step " + how + " the others run, and the next beat runs all of them", async () => {
      const w = world();
      w.fails.set(name, () => failing("no file handles"));
      await w.beat.tick();
      await w.beat.tick();
      assert.deepEqual(w.ran, [...NAMES, ...NAMES]);
      assert.deepEqual(w.lines, ["the " + name + " step failed: no file handles"], "one line for one reason");
      w.fails.set(name, () => failing("the disk is full"));
      await w.beat.tick();
      assert.equal(w.lines[1], "the " + name + " step failed: the disk is full", "and one for another");
    });
  }
}

test("reasons that never repeat stop filling the log", async () => {
  const w = world();
  let count = 0;
  w.fails.set("first", () => {
    count += 1;
    throw new Error("try " + String(count));
  });
  for (let i = 0; i < 300; i += 1) await w.beat.tick();
  assert.equal(w.lines.length, 257);
  assert.match(w.lines.at(-1) ?? "", /not logged until the helper restarts/);
});

test("while a beat runs the next one is left out, and does not wait for it", async () => {
  const w = world();
  const held = Promise.withResolvers<undefined>();
  w.fails.set("second", () => held.promise);
  const slow = w.beat.tick();
  await new Promise((resolve) => setImmediate(resolve));
  await w.beat.tick();
  assert.deepEqual(w.ran, ["first", "second"]);
  held.resolve(undefined);
  await slow;
  w.fails.clear();
  await w.beat.tick();
  assert.deepEqual(w.ran, [...NAMES, ...NAMES]);
});

test("a beat that is stopped starts no further step", async () => {
  const w = world();
  w.fails.set("first", () => {
    w.beat.stop();
  });
  await w.beat.tick();
  assert.deepEqual(w.ran, ["first"]);
});

function timed(t: TestContext): World {
  t.mock.timers.enable({ apis: ["setInterval"] });
  return world();
}

test("the timer runs the beat until it is stopped, and is one timer however often it is started", (t) => {
  const w = timed(t);
  w.beat.start();
  w.beat.start();
  t.mock.timers.tick(EVERY_MS - 1);
  assert.deepEqual(w.ran, []);
  t.mock.timers.tick(1);
  assert.deepEqual(w.ran, ["first"]);
  w.beat.stop();
  t.mock.timers.tick(EVERY_MS * 3);
  assert.deepEqual(w.ran, ["first"]);
});

test("a stand-in for the timer is given the beat and how often it runs", async () => {
  const given: { run: () => Promise<void>; everyMs: number }[] = [];
  const w = world((run, everyMs) => given.push({ run, everyMs }));
  w.beat.start();
  const [one] = given;
  assert.ok(one !== undefined);
  assert.equal(one.everyMs, EVERY_MS);
  await one.run();
  assert.deepEqual(w.ran, [...NAMES]);
});
