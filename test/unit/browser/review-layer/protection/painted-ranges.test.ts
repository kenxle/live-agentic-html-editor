/*
 * read-when: A test of which range wears which highlight name fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createPaintedRanges } from "../../../../../src/browser/review-layer/protection/painted-ranges.ts";
import type { PaintedRanges } from "../../../../../src/browser/review-layer/protection/painted-ranges.ts";
import { fakeRegistry } from "../support/fake-registry.ts";
import type { FakeRegistry } from "../support/fake-registry.ts";

function made(): { fake: FakeRegistry; painted: PaintedRanges<string> } {
  const fake = fakeRegistry();
  return { fake, painted: createPaintedRanges<string>(fake.registry, () => fake.makeSet()) };
}

test("one id has one mark: painting again replaces the range and the name", () => {
  const { fake, painted } = made();
  painted.paint("a", "first", "lahe-comment");
  painted.paint("a", "second", "lahe-comment-active");
  assert.deepEqual(fake.textsUnder("lahe-comment"), []);
  assert.deepEqual(fake.textsUnder("lahe-comment-active"), ["second"]);
  assert.equal(painted.rangeFor("a"), "second");
  assert.equal(painted.nameOf("a"), "lahe-comment-active");
  assert.deepEqual(painted.ids(), ["a"]);
});

for (const marks of [300, 3000]) {
  test(String(marks) + " paints make " + String(marks) + " adds, and one clear deletes one range", () => {
    const { fake, painted } = made();
    for (let i = 0; i < marks; i += 1) painted.paint("id" + String(i), "range" + String(i), "lahe-comment");
    assert.equal(fake.calls.add, marks);
    assert.equal(fake.calls.delete, 0);
    assert.equal(fake.calls.clear, 0);
    assert.equal(painted.clear("id7"), true);
    assert.equal(fake.calls.add, marks);
    assert.equal(fake.calls.delete, 1);
    assert.equal(fake.textsUnder("lahe-comment").length, marks - 1);
  });
}

test("clearing what is not there answers false", () => {
  const { painted } = made();
  assert.equal(painted.clear("nobody"), false);
  assert.equal(painted.rangeFor("nobody"), null);
  assert.equal(painted.nameOf("nobody"), null);
});

test("a name the page took out of the registry is registered again, with every range", () => {
  const { fake, painted } = made();
  painted.paint("a", "one", "lahe-comment");
  fake.registry.clear();
  painted.paint("b", "two", "lahe-comment");
  assert.deepEqual(fake.textsUnder("lahe-comment"), ["one", "two"]);
  fake.registry.set("lahe-comment", new Set(["the page's own"]));
  painted.clear("b");
  assert.deepEqual(fake.textsUnder("lahe-comment"), ["one"]);
});

test("hidden leaves every set empty, remembers what is painted meanwhile, and shows it all after", () => {
  const { fake, painted } = made();
  painted.paint("a", "one", "lahe-comment");
  painted.setHidden(true);
  assert.equal(painted.isHidden(), true);
  assert.deepEqual(fake.textsUnder("lahe-comment"), []);
  painted.paint("b", "two", "lahe-changed");
  painted.paint("a", "three", "lahe-comment");
  assert.deepEqual([...fake.registry.values()].map((set) => set.size), [0, 0]);
  assert.equal(painted.rangeFor("b"), "two");
  const adds = fake.calls.add;
  painted.setHidden(true);
  assert.equal(fake.calls.add, adds);
  painted.setHidden(false);
  assert.deepEqual(fake.textsUnder("lahe-comment"), ["three"]);
  assert.deepEqual(fake.textsUnder("lahe-changed"), ["two"]);
  painted.setHidden(false);
  assert.equal(fake.calls.add, adds + 2, "the same value twice does nothing");
});

test("removing everything leaves no Lahe name in the registry, and painting works again", () => {
  const { fake, painted } = made();
  painted.paint("a", "one", "lahe-comment");
  painted.paint("b", "two", "lahe-changed");
  fake.registry.set("the-page", new Set(["mine"]));
  painted.removeAll();
  assert.deepEqual([...fake.registry.keys()], ["the-page"]);
  assert.deepEqual(painted.ids(), []);
  painted.paint("a", "again", "lahe-comment");
  assert.deepEqual(fake.textsUnder("lahe-comment"), ["again"]);
});
