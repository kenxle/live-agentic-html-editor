// read-when: The best-guess pass for a lost comment is slow, or you change how
// pointing.js or anchor.js read headings, context or paths for every element.
//
// A lost comment freezes a big page. Seneschal's knowledge tree preview has
// about 4,200 elements nested about 24 deep, and one comment whose words were
// rewritten. Every load ran pointing.bestGuess over every element, and each
// element re-read its heading and its neighbours' text from scratch: the tab
// froze for about 26 seconds.
//
// This builds a page of that size and shape over a simulated DOM (jsdom is
// banned; see test/helpers/README.md) and counts the attributes one best-guess
// pass reads. A count, so a busy machine cannot fail it.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const anchor = require("../../src/layer/anchor.js");
const pointing = require("../../src/layer/pointing.js");
const page = require("../helpers/simulated_page.js");

const CALLS_PER_ELEMENT = 40;

function attributeReads(body, run) {
  let calls = 0;
  let elements = 0;
  const wrap = (node) => {
    elements += 1;
    const read = node.getAttribute;
    node.getAttribute = function (name) {
      calls += 1;
      return read.call(this, name);
    };
    node.children.forEach(wrap);
  };
  wrap(body);
  const result = run();
  assert.ok(calls < elements * CALLS_PER_ELEMENT, calls + " attributes read on " + elements + " elements");
  return result;
}

test("the best guess for a lost comment on a 4,000-element page reads the page once", () => {
  const built = page.knowledgeTree();
  assert.ok(built.count >= 3800 && built.count <= 4600, "page size: " + built.count);
  assert.ok(built.depth >= 22, "page depth: " + built.depth);

  const ref = anchor.mint({ element: built.target, root: built.body });
  assert.equal(ref.ok, true, "mint should succeed: " + JSON.stringify(ref.failure));

  // The agent rewrote the passage, so its words no longer find it.
  page.setText(built.target, "Rewritten by the agent so nothing matches the stored words.");
  assert.equal(anchor.resolve(ref, built.body).element, null, "the comment is lost");

  const guess = attributeReads(built.body, () => pointing.bestGuess(ref, built.body));

  assert.equal(guess.element, built.target, "and the guess still points at the rewritten passage");
});

// A comment on the first item of a long list is minted with an empty prefix,
// and on the last with an empty suffix. Every candidate's context on that side
// is then every sibling's text joined, and it must not be normalized only to be
// compared with nothing.
for (const which of ["first", "last"]) {
  test("the best guess for a lost comment on the " + which + " item of a 4,000-item list reads the page once", () => {
    const rows = [];
    for (let i = 0; i < 4000; i += 1) {
      rows.push({ tag: "li", attrs: { class: "row" }, text: "row number " + i + " with some words in it" });
    }
    const body = page.build({ tag: "body", children: [{ tag: "h2", text: "List" }, { tag: "ul", children: rows }] });
    const list = body.children[1].children;
    const target = which === "first" ? list[0] : list[list.length - 1];
    const ref = anchor.mint({ element: target, root: body });
    assert.equal(ref.ok, true, "mint should succeed: " + JSON.stringify(ref.failure));
    assert.equal(which === "first" ? ref.prefix : ref.suffix, "", "the outer side has no context");
    page.setText(target, "Rewritten by the agent so nothing matches the stored words.");

    attributeReads(body, () => pointing.bestGuess(ref, body));
  });
}
