/*
 * read-when: The load stands still, or freezes the page, in one browser.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { pageBreath } from "../../../../../src/browser/review-layer/boot/page-breath.ts";

const aTurn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

function isWindow(value: object): value is Window & typeof globalThis {
  return "MessageChannel" in value;
}
function page(): Window & typeof globalThis {
  const made: object = { MessageChannel, performance };
  if (!isWindow(made)) throw new Error("not a window");
  return made;
}

test("the next piece runs in a task of its own: not now, and not in this task's microtasks", async () => {
  const told: string[] = [];
  await new Promise<void>((resolve) => {
    pageBreath(page()).nextTask(() => {
      told.push("piece");
      resolve();
    });
    told.push("now");
    queueMicrotask(() => told.push("microtask"));
  });
  assert.deepEqual(told, ["now", "microtask", "piece"]);
});

test("a piece that is taken back does not run, and taking it back late does no harm", async () => {
  let ran = 0;
  const breath = pageBreath(page());
  const first = breath.nextTask(() => (ran += 1));
  first();
  await aTurn();
  assert.equal(ran, 0);
  const second = breath.nextTask(() => (ran += 1));
  await aTurn();
  second();
  assert.equal(ran, 1);
});
