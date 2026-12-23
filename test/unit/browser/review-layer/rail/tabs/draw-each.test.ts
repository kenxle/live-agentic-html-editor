/*
 * read-when: One record that cannot be drawn keeps the others off the rail, or is said again and again.
 */

import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { createDrawEach } from "../../../../../../src/browser/review-layer/rail/tabs/draw-each.ts";
import { comment } from "./tab-fixtures.ts";

test("a record that throws is left out and said once, however often the tab is drawn", () => {
  const said = mock.method(globalThis, "queueMicrotask", () => undefined);
  const items = [comment(), comment(), comment()];
  const drawEach = createDrawEach();
  const drawn: string[] = [];
  const draw = (): void => {
    drawEach(items, (item) => {
      if (item === items[1]) throw new Error("no state like that");
      drawn.push(item.id);
    });
  };
  draw();
  draw();
  const others = [items[0]?.id, items[2]?.id];
  assert.deepEqual(drawn, [...others, ...others]);
  assert.equal(said.mock.callCount(), 1);
  said.mock.restore();
});
