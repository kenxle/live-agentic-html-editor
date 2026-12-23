/*
 * read-when: A test of which page changes wait for quiet fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createMutationGate, isInertBatch } from "../../../../../src/browser/review-layer/review/mutation-gate.ts";
import type { GateNode } from "../../../../../src/browser/review-layer/review/mutation-gate.ts";
import { fakeClock } from "../support/fake-registry.ts";

function element(tagName: string, parentNode: GateNode | null = null): GateNode {
  return { nodeType: 1, tagName, parentNode };
}

function text(parentNode: GateNode): GateNode {
  return { nodeType: 3, parentNode };
}

function page() {
  const body = element("BODY", element("HTML"));
  const main = element("MAIN", body);
  const p = element("P", main);
  const chartWrap = element("DIV", main);
  const svg = element("svg", chartWrap);
  const g = element("g", svg);
  return {
    body, main, p, chartWrap, svg, g,
    path: element("path", g),
    foreignDiv: element("DIV", element("foreignObject", svg)),
    canvas: element("CANVAS", main),
    style: element("STYLE", body),
    script: element("SCRIPT", body)
  };
}

const NOT_EDITING = (): boolean => false;

function isInert(target: GateNode, insideOpenEdit: (node: GateNode) => boolean = NOT_EDITING): boolean {
  return isInertBatch([{ target }], insideOpenEdit);
}

test("a change inside an svg, a canvas, a script or a style is inert", () => {
  const n = page();
  for (const target of [n.g, n.svg, text(n.path), n.foreignDiv, n.canvas, text(n.style), n.script]) assert.equal(isInert(target), true);
});

test("a change outside every skipped tag is not inert, nor is the one that adds or removes the svg", () => {
  const n = page();
  for (const target of [text(n.p), n.p, n.chartWrap, n.body]) assert.equal(isInert(target), false);
});

test("a change on a detached node is inert only when the walk up passes through a skipped tag", () => {
  const svg = element("svg");
  const p = element("P");
  assert.equal(isInert(p), false);
  assert.equal(isInert(text(p)), false);
  assert.equal(isInert(element("path", element("g", svg))), true);
  assert.equal(isInert(svg), true);
});

test("a change inside the open edit is inert, one beside it or around it is not", () => {
  const n = page();
  const inside = (node: GateNode): boolean => node === n.p || node.parentNode === n.p;
  assert.equal(isInert(text(n.p), inside), true);
  assert.equal(isInert(n.p, inside), true);
  assert.equal(isInert(text(element("P", n.main)), inside), false);
  assert.equal(isInert(n.main, inside), false);
});

test("a batch is inert only when every change in it is, and an empty one is not", () => {
  const n = page();
  assert.equal(isInertBatch([{ target: n.g }, { target: text(n.path) }], NOT_EDITING), true);
  assert.equal(isInertBatch([{ target: n.g }, { target: text(n.p) }], NOT_EDITING), false);
  assert.equal(isInertBatch([], NOT_EDITING), false);
});

function made() {
  const clock = fakeClock();
  const asked: string[] = [];
  let edits = 0;
  const gate = createMutationGate<GateNode>({
    clock: () => clock,
    schedule: (cause) => {
      asked.push(cause + " at " + String(clock.now()));
      return true;
    },
    insideOpenEdit: () => {
      edits += 1;
      return NOT_EDITING;
    }
  });
  return { clock, asked, gate, openEditAsked: () => edits };
}

test("a burst of redraws inside the svg is one pass, after it goes quiet", () => {
  const n = page();
  const { clock, asked, gate } = made();
  for (let i = 0; i < 30; i += 1) {
    assert.equal(gate.note([{ target: n.g }]), false);
    clock.advance(16);
  }
  assert.deepEqual(asked, []);
  assert.equal(gate.pending(), true);
  clock.advance(250);
  assert.deepEqual(asked, ["quiet at 714"]);
  assert.equal(gate.pending(), false);
});

test("a change outside the svg asks at once, even in the middle of a burst", () => {
  const n = page();
  const { clock, asked, gate } = made();
  gate.note([{ target: n.g }]);
  clock.advance(16);
  assert.equal(gate.note([{ target: n.g }, { target: text(n.p) }]), true);
  assert.deepEqual(asked, ["change at 16"]);
});

test("a chart that never stops redrawing gets a pass every two seconds", () => {
  const n = page();
  const { clock, asked, gate } = made();
  for (let i = 0; i < 300; i += 1) {
    gate.note([{ target: n.g }]);
    clock.advance(20);
  }
  assert.deepEqual(asked, ["quiet at 2000", "quiet at 4000", "quiet at 6000"]);
});

test("a cancelled quiet pass does not run, and the longest wait starts again", () => {
  const n = page();
  const { clock, asked, gate } = made();
  gate.note([{ target: n.g }]);
  gate.cancel();
  assert.equal(gate.pending(), false);
  clock.advance(6000);
  gate.note([{ target: n.g }]);
  clock.advance(249);
  assert.deepEqual(asked, []);
  clock.advance(1);
  assert.deepEqual(asked, ["quiet at 6250"]);
});

test("the gate asks for the page's timers when it arms, not when it is made", () => {
  const n = page();
  const early = fakeClock();
  const late = fakeClock();
  let current = early;
  let ran = 0;
  const gate = createMutationGate<GateNode>({
    clock: () => current,
    schedule: () => {
      ran += 1;
      return true;
    },
    insideOpenEdit: () => NOT_EDITING
  });
  current = late;
  gate.note([{ target: n.g }]);
  assert.deepEqual([early.asked.timers, late.asked.timers], [0, 1]);
  late.advance(250);
  assert.equal(ran, 1);
});

test("a batch asks for the open edit once, however many changes it holds", () => {
  const n = page();
  const { gate, openEditAsked } = made();
  gate.note(Array.from({ length: 200 }, () => ({ target: text(n.p) })));
  assert.equal(openEditAsked(), 1);
});
