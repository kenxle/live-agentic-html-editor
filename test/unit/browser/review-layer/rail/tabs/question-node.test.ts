/*
 * read-when: A test of an agent's question on a card fails.
 * not-for: Which fixes are offered; see proofread.test.ts.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { maker } from "../../../../../../src/browser/review-layer/rail/elements.ts";
import { createQuestionNode } from "../../../../../../src/browser/review-layer/rail/tabs/question-node.ts";
import type { Item } from "../../../../../../src/contract/record.ts";
import { asDocument, asFake, fakePage } from "../support/fake-dom.ts";
import { FIRST_AT, answered, comment, fixtures, question } from "./tab-fixtures.ts";

function world(item: Item) {
  const page = fakePage();
  const pressed: string[] = [];
  const asking = createQuestionNode(maker(asDocument(page)), item.id, (which) => pressed.push(which));
  const node = asFake(asking.node);
  return { page, asking, node, pressed, button: (act: string) => node.querySelector("[data-lahe-act='" + act + "']") };
}

const plain = (): Item => answered(comment(), question());

function withFix(from: string, to: string): Item {
  const item = fixtures.proofreadQuestion();
  assert.ok(item.reply);
  return { ...item, reply: { ...item.reply, suggestions: [{ block: 0, from, to }] } };
}

test("a question says who asks, when, and the words, and has no button of its own", () => {
  const w = world(plain());
  w.asking.draw(plain());
  assert.equal(w.node.querySelector(".lahe-ask-name")?.textContent, "claude is asking");
  assert.equal(w.node.querySelector(".lahe-ask-time")?.getAttribute("datetime"), FIRST_AT);
  assert.equal(w.node.querySelector(".lahe-ask-text")?.textContent, "which heading do you mean?");
  assert.equal(w.node.getAttribute("role"), "note");
  assert.equal(w.node.querySelectorAll("button").length, 0);
  assert.equal(w.node.querySelector(".lahe-ask-fixes"), null);
});

test("the proofreading question lists each fix and takes one of two answers", () => {
  const item = fixtures.proofreadQuestion();
  const w = world(item);
  w.asking.draw(item);
  assert.deepEqual(w.node.children.map((one) => one.className), [
    "turn__cap lahe-ask-who", "lahe-ask-text bubble", "lahe-ask-fixes", "cardacts lahe-ask-acts"
  ]);
  assert.deepEqual(w.node.querySelectorAll(".lahe-fix").map((row) => row.textContent), [
    "Block 2: I lost my place every time zqxcanaryplace \u2192 spot",
    "Block 1: What the chat window cost me zqxcanarycost me \u2192 cost us"
  ]);
  w.button("use-fixes")?.fire("click");
  w.button("keep-mine")?.fire("click");
  assert.deepEqual(w.pressed, ["use", "keep"]);
});

test("Use the fixes is not shown when a fix does not apply", () => {
  const item = withFix("words that are not there", "x");
  const w = world(item);
  w.asking.draw(item);
  assert.equal(w.button("use-fixes")?.hidden, true);
  assert.equal(w.button("keep-mine")?.hidden, false);
});

test("the same question drawn again writes nothing, and a button keeps the focus when a fix changes", () => {
  const item = withFix("cost me", "cost us");
  const w = world(item);
  w.asking.draw(item);
  w.asking.lock(false);
  const keep = w.button("keep-mine");
  keep?.focus();
  w.page.world.writes = 0;
  w.asking.draw(item);
  w.asking.lock(false);
  assert.equal(w.page.world.writes, 0);
  w.asking.draw(withFix("cost me", "cost you"));
  assert.match(w.node.querySelector(".lahe-fix-to")?.textContent ?? "", /cost you/);
  assert.equal(w.button("keep-mine"), keep);
  assert.equal(w.page.world.active, keep);
});

test("both answers are off while the window may not write, and on again after", () => {
  const item = fixtures.proofreadQuestion();
  const w = world(item);
  w.asking.draw(item);
  const off = (): readonly boolean[] => ["use-fixes", "keep-mine"].map((act) => w.button(act)?.getAttribute("disabled") === "");
  w.asking.lock(true);
  assert.deepEqual(off(), [true, true]);
  w.asking.lock(false);
  assert.deepEqual(off(), [false, false]);
});

test("a plain question after a proofreading one has no fixes and no answers", () => {
  const item = fixtures.proofreadQuestion();
  const w = world(item);
  w.asking.draw(item);
  w.asking.draw({ ...item, reply: question() });
  assert.equal(w.node.querySelector(".lahe-ask-fixes"), null);
  assert.equal(w.node.querySelector(".lahe-ask-acts"), null);
});

test("an agent's name and a fix are text, never markup", () => {
  const bad = "<img src=x onerror=alert(1)>";
  const item = withFix("cost me", bad);
  assert.ok(item.reply);
  const w = world(item);
  w.asking.draw({ ...item, reply: { ...item.reply, agent: bad, text: bad } });
  assert.equal(w.node.querySelectorAll("img").length, 0);
  assert.equal(w.node.querySelector(".lahe-ask-name")?.textContent, bad + " is asking");
  assert.equal(w.node.querySelector(".lahe-ask-text")?.textContent, bad);
  assert.equal(w.node.querySelector(".lahe-fix-to")?.textContent, bad);
});
