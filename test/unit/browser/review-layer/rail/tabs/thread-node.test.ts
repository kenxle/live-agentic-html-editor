/*
 * read-when: A test of a thread's nodes fails.
 * not-for: Which rounds are folded; see thread-view.test.ts.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { maker } from "../../../../../../src/browser/review-layer/rail/elements.ts";
import { createThreadNode } from "../../../../../../src/browser/review-layer/rail/tabs/thread-node.ts";
import type { ThreadTurn, ThreadView } from "../../../../../../src/browser/review-layer/rail/tabs/thread-view.ts";
import { asDocument, asFake, fakePage } from "../support/fake-dom.ts";

const AT = "2026-08-19T10:00:00.000Z";
const TODAY = "Wed Aug 19 2026";

const you = (text: string): ThreadTurn => ({ side: "you", who: "You", at: AT, text, files: [] });
const agent = (text: string, files: readonly string[] = []): ThreadTurn => ({ side: "agent", who: "claude", at: AT, text, files });
const round = (at: number): readonly ThreadTurn[] => [you("ask " + String(at)), agent("answer " + String(at))];

function view(rounds: number, folded = 0, pending: ThreadTurn | null = null): ThreadView {
  return { rounds: [...Array(rounds).keys()].map(round), folded, hiddenTurns: folded * 2, pending };
}

function world() {
  const page = fakePage();
  const thread = createThreadNode(maker(asDocument(page)));
  const node = asFake(thread.node);
  return {
    page,
    thread,
    node,
    rounds: () => node.querySelectorAll(".lahe-thread-round"),
    earlier: () => node.querySelector(".lahe-thread-earlier"),
    open: () => node.querySelectorAll(".lahe-thread-round").map((one) => one.getAttribute("data-lahe-open"))
  };
}

test("a thread is its rounds in order, each with its turns", () => {
  const w = world();
  w.thread.draw(view(2), TODAY);
  assert.equal(w.node.getAttribute("aria-label"), "Earlier exchanges");
  assert.equal(w.earlier(), null);
  assert.deepEqual(w.rounds().map((one) => one.getAttribute("data-lahe-round")), ["0", "1"]);
  assert.deepEqual(w.node.querySelectorAll(".lahe-thread-text").map((one) => one.textContent), ["ask 0", "answer 0", "ask 1", "answer 1"]);
  assert.deepEqual(w.node.querySelectorAll(".lahe-thread-turn").map((one) => one.getAttribute("data-lahe-turn")), ["reviewer", "agent", "reviewer", "agent"]);
});

test("the same thread drawn again writes nothing and keeps its nodes", () => {
  const w = world();
  w.thread.draw(view(3, 2, you("Use the fixes")), TODAY);
  const before = w.node.all();
  w.page.world.writes = 0;
  w.thread.draw(view(3, 2, you("Use the fixes")), TODAY);
  assert.equal(w.page.world.writes, 0);
  const after = w.node.all();
  assert.equal(after.length, before.length);
  assert.ok(after.every((node, at) => node === before[at]));
});

test("a new round adds its nodes; the others and the earlier line are the same objects", () => {
  const w = world();
  w.thread.draw(view(3, 2), TODAY);
  const rounds = w.rounds();
  const earlier = w.earlier();
  earlier?.focus();
  w.thread.draw(view(4, 3), TODAY);
  assert.equal(w.rounds().length, 4);
  assert.ok(rounds.every((node, at) => node === w.rounds()[at]));
  assert.equal(w.earlier(), earlier);
  assert.equal(w.page.world.active, earlier);
  assert.equal(w.node.firstChild, earlier);
});

test("a round that says something else is replaced, with those after it, and the ones before it stay", () => {
  const w = world();
  w.thread.draw(view(3), TODAY);
  const [first, second, third] = w.rounds();
  const changed = view(3);
  w.thread.draw({ ...changed, rounds: [round(0), [you("ask 1"), agent("another answer")], round(2)] }, TODAY);
  const now = w.rounds();
  assert.equal(now[0], first);
  assert.notEqual(now[1], second);
  assert.notEqual(now[2], third);
  assert.deepEqual(now.map((one) => one.getAttribute("data-lahe-round")), ["0", "1", "2"]);
  assert.match(now[1]?.textContent ?? "", /another answer/);
});

test("the next day the times are written anew", () => {
  const w = world();
  w.thread.draw(view(1), TODAY);
  const [first] = w.rounds();
  w.thread.draw(view(1), "Thu Aug 20 2026");
  assert.notEqual(w.rounds()[0], first);
});

test("the earlier line opens and folds the rounds it holds, and stays open until the thread gets longer", () => {
  const w = world();
  w.thread.draw(view(3, 2), TODAY);
  assert.deepEqual(w.open(), ["false", "false", "true"]);
  assert.equal(w.earlier()?.textContent, "Show 4 earlier messages");
  w.earlier()?.fire("click");
  assert.deepEqual(w.open(), ["true", "true", "true"]);
  assert.equal(w.earlier()?.textContent, "Hide earlier messages");
  assert.equal(w.earlier()?.getAttribute("aria-expanded"), "true");
  w.thread.draw(view(3, 2), TODAY);
  assert.deepEqual(w.open(), ["true", "true", "true"]);
  w.thread.draw(view(4, 3), TODAY);
  assert.deepEqual(w.open(), ["false", "false", "false", "true"]);
  assert.equal(w.earlier()?.textContent, "Show 6 earlier messages");
});

test("the proofreading answer on its way stands last, and goes when it was answered", () => {
  const w = world();
  w.thread.draw(view(1, 0, you("Keep mine as written. No changes.")), TODAY);
  assert.deepEqual(w.node.children.map((one) => one.className), ["lahe-thread-round", "lahe-thread-pending"]);
  w.thread.draw(view(2), TODAY);
  assert.deepEqual(w.node.children.map((one) => one.className), ["lahe-thread-round", "lahe-thread-round"]);
});

test("a name, words and a file are text, never markup", () => {
  const w = world();
  const bad = "<img src=x onerror=alert(1)>";
  w.thread.draw({ rounds: [[{ side: "agent", who: bad, at: AT, text: bad, files: [bad] }]], folded: 0, hiddenTurns: 0, pending: null }, TODAY);
  assert.equal(w.node.querySelectorAll("img").length, 0);
  assert.equal(w.node.querySelector(".turn__who")?.textContent, bad);
  assert.equal(w.node.querySelector(".lahe-thread-text")?.textContent, bad);
  assert.equal(w.node.querySelector(".turn__file")?.textContent, bad);
});
