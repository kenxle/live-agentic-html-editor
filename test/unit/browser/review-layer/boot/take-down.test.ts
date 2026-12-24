/*
 * read-when: Something of Lahe is left on a page after it went away, or after a start that failed.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createTakeDown } from "../../../../../src/browser/review-layer/boot/take-down.ts";

test("what goes first goes before the rest, and each group goes last to first", () => {
  const down = createTakeDown();
  const gone: string[] = [];
  const says = (name: string) => (): void => {
    gone.push(name);
  };
  down.add(says("rail"));
  down.addFirst(says("loading"));
  down.add(says("tabs"));
  down.addFirst(says("sync"));
  down.add(says("observer"));
  assert.deepEqual(down.run(), []);
  assert.deepEqual(gone, ["sync", "loading", "observer", "tabs", "rail"]);
});

test("a part that cannot be taken down does not keep the others on the page, and its error is given back", () => {
  const down = createTakeDown();
  const gone: string[] = [];
  const broken = new Error("the tabs broke");
  down.add(() => gone.push("rail"));
  down.add(() => {
    throw broken;
  });
  down.add(() => gone.push("observer"));
  assert.deepEqual(down.run(), [broken]);
  assert.deepEqual(gone, ["observer", "rail"]);
});

test("each part goes once, however often Lahe is taken down", () => {
  const down = createTakeDown();
  let count = 0;
  down.add(() => {
    count += 1;
  });
  down.run();
  down.run();
  assert.equal(count, 1);
});
