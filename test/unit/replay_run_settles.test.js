// read-when: Changing how replay finds the block above a reviewer's new blocks, or when a page fills with copies of one paragraph.
// not-for: Typing the split in a real page; see test/browser/run_settles.spec.js.

// A pass that has put an edit back must see that it has. Replay looked for a
// split block by its new words, then by its old ones, and the old words stand
// in the tail the split made. So a head whose words also stand elsewhere on
// the page ("a" stands in almost every sentence) sent it to its own tail, and
// it split that again at every pass, without end.
//
// Each case runs on two pages: the source as it was, where the edit is missing
// and has to go in, and a page an agent has rebuilt with the edit in it, where
// nothing may be written, lost or called a conflict.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { livePage, loadAgain, runRecord, passes } = require("./replay_live_page.js");
const { seeded } = require("./browser/review-layer/support/random-page.ts");
const { revertOf } = require("../../src/domain/revert.ts");
const { bumpRev } = require("../../src/domain/item-revisions.ts");

const PASSES = 4;
const TITLE = "Coming back after a layoff";
const ABOVE = "<p>Opening words here.</p>";
const BELOW = "<p>Warm up for ten minutes.</p>";

function block(tag, html) {
  return "<" + tag + ">" + html + "</" + tag + ">";
}

function moved(html = TITLE, tag = "p") {
  return { tag, html, from_anchor: true };
}

function written(blocks) {
  return blocks.map(({ tag, html }) => block(tag, html)).join("");
}

/** The passes of one page load that starts with this markup. */
function load(html, items) {
  loadAgain();
  return passes(livePage(html), items, PASSES);
}

function assertUntouched(html, items, why) {
  for (const [at, pass] of load(html, items).entries()) {
    assert.equal(pass.html, html, why + ": pass " + String(at + 1));
    assert.equal(pass.wrote, 0, why + ": a pass wrote");
    assert.equal(pass.failed, 0, why + ": a pass failed");
    for (const { lost, branch } of pass.results) {
      assert.equal(lost, false, why + ": called lost");
      assert.notEqual(branch, "content_changed", why + ": called a conflict");
    }
  }
}

function assertPutIn(source, wanted, items, why) {
  const seen = load(source, items);
  assert.equal(seen.at(-1).html, wanted, why + ": the edit is put in once");
  assert.deepEqual(seen.slice(1).map(({ wrote }) => wrote), [0, 0, 0], why + ": only the first pass writes");
}

function assertSettles(source, wanted, items, why) {
  assertPutIn(source, wanted, items, why + ", from the source");
  assertUntouched(wanted, items, why + ", on a page that has it");
}

function splitTitle({ head, tail = TITLE, tag = "h1", tailTag = "p", between = [], more = [], after = "" }) {
  const source = ABOVE + block(tag, TITLE) + after + BELOW;
  const blocks = [...between, moved(tail, tailTag), ...more];
  const item = runRecord({ page: source, at: 1, anchor: head, blocks });
  return { source, wanted: ABOVE + block(tag, head) + written(blocks) + after + BELOW, item };
}

const HEADS = [
  "a", "A", "I", "Q", "ab", "an", "7", "10", ".", "-", "?", "🙂", "é", "я", "字",
  "Warm", "Opening", "Coming", "back", "a layoff", "<strong>a</strong>", "<br>"
];
for (const head of HEADS) {
  test("a title split after a typed " + JSON.stringify(head) + " settles", () => {
    const { source, wanted, item } = splitTitle({ head });
    assertSettles(source, wanted, [item], head);
  });
}

// blockText keeps "&amp;" as written and the page says "&", so this one is
// called a conflict. That is a fault of its own; what is held here is that no
// copy is made.
test("a title split after a typed & is written once", () => {
  for (const head of ["&amp;", "Q &amp; A", "&lt;b"]) {
    const { source, wanted, item } = splitTitle({ head });
    assertPutIn(source, wanted, [item], head);
    for (const { html, wrote } of load(wanted, [item])) {
      assert.equal(html, wanted);
      assert.equal(wrote, 0);
    }
  }
});

const TYPES = [
  ["h1", "p"], ["h2", "h2"], ["h3", "h3"], ["h4", "h4"], ["h5", "p"], ["h6", "p"],
  ["p", "p"], ["blockquote", "p"], ["pre", "p"], ["div", "p"]
];
for (const [tag, tailTag] of TYPES) {
  test("a split " + tag + " settles, with one letter above it and with nothing", () => {
    for (const head of ["a", "<br>"]) {
      const { source, wanted, item } = splitTitle({ head, tag, tailTag });
      assertSettles(source, wanted, [item], tag + " " + head);
    }
  });
}

const SHAPES = {
  "a head whose word starts another paragraph": { head: "Plan", after: "<p>Plan your week.</p>" },
  "a tail of one letter": { head: "Coming back after a layof", tail: "f" },
  "a cut in the block's own words": { head: "Coming", tail: "back after a layoff" },
  "a cut after the first letter": { head: "C", tail: "oming back after a layoff" },
  "two short blocks above the tail": { head: "a", between: [{ tag: "p", html: "b" }] },
  "the same letter twice above the tail": { head: "a", between: [{ tag: "p", html: "a" }] },
  "a tail with words added": { head: "a", tail: TITLE + " now" },
  "a block below the tail": { head: "a", more: [{ tag: "h3", html: "More" }] },
  "a list below the tail": { head: "a", more: [{ tag: "ul", html: "<li>One</li><li>Two</li>" }] }
};
for (const [name, shape] of Object.entries(SHAPES)) {
  test(name + " settles", () => {
    const { source, wanted, item } = splitTitle(shape);
    assertSettles(source, wanted, [item], name);
  });
}

test("two splits side by side settle, whichever is put back first", () => {
  const source = "<p>One title</p><p>Two words</p>";
  const first = runRecord({ page: source, at: 0, anchor: "a", blocks: [moved("One title")] });
  const second = runRecord({ page: source, at: 1, anchor: "a", blocks: [moved("Two words")] });
  const wanted = "<p>a</p><p>One title</p><p>a</p><p>Two words</p>";
  assertSettles(source, wanted, [first, second], "first, second");
  assertSettles(source, wanted, [second, first], "second, first");
});

test("the author's own paragraph above, with the same letter, is not taken for the head", () => {
  const source = "<p>a</p>" + block("p", TITLE) + BELOW;
  const item = runRecord({ page: source, at: 1, anchor: "a", blocks: [moved()] });
  assertSettles(source, "<p>a</p><p>a</p>" + block("p", TITLE) + BELOW, [item], "author's a");
});

test("a page an agent built from an earlier revision gets the new head, once", () => {
  const { source, wanted, item } = splitTitle({ head: "a" });
  const next = bumpRev(item, { anchor_after_html: "ab", new_blocks: [moved()] });
  const now = wanted.replace("<h1>a</h1>", "<h1>ab</h1>");
  assertPutIn(wanted, now, [next], "from the earlier revision");
  assertSettles(source, now, [next], "the new revision");
});

test("a page the agent wrapped in sections is left alone", () => {
  const { item } = splitTitle({ head: "a" });
  const wrapped =
    "<section>" + ABOVE + "</section><section><div><h1>a</h1></div><div>" + block("p", TITLE) + "</div></section>" + BELOW;
  assertUntouched(wrapped, [item], "sections");
});

test("a tail the agent has added words to is a conflict, and nothing is written", () => {
  const { item } = splitTitle({ head: "a" });
  const page = ABOVE + "<h1>a</h1>" + block("p", TITLE + ", slowly") + BELOW;
  for (const { html, wrote, results } of load(page, [item])) {
    assert.equal(html, page);
    assert.equal(wrote, 0);
    assert.equal(results[0].branch, "content_changed");
  }
});

test("undoing a split joins it again, and never touches the author's own letter above", () => {
  const { source, wanted, item } = splitTitle({ head: "a" });
  const undone = revertOf(item);
  assertPutIn(wanted, source, [undone], "undo");
  assertUntouched(source, [undone], "undone");

  const own = "<p>a</p>" + block("p", TITLE) + BELOW;
  const back = revertOf(runRecord({ page: own, at: 1, anchor: "a", blocks: [moved()] }));
  assertUntouched(own, [back], "the author's a");

  const twice = block("p", TITLE) + block("p", TITLE) + BELOW;
  const again = revertOf(runRecord({ page: twice, at: 0, anchor: "a", blocks: [moved()] }));
  assertUntouched(twice, [again], "the author's own second copy");
});

test("copies already in the page's own source are left: nobody can tell whose they are", () => {
  const { item } = splitTitle({ head: "a" });
  assertUntouched(ABOVE + "<h1>a</h1><p>a</p><p>a</p>" + block("p", TITLE) + BELOW, [item], "copies");
});

// ---------------------------------------------------------------------------
// The guard: any run record, any small page
// ---------------------------------------------------------------------------

const WORDS = ["a", "I", "easy", "plan", "week", "the", "hard", "1", "30", "-", "é", "字", "🙂", "rest", "run", "an", "Q"];
const PAGE_TAGS = ["p", "p", "h1", "h2", "h5", "blockquote", "pre", "div"];
const SEEDS = 500;

/** One record of a random kind on a random page, from few words so that they repeat. */
function generated(seed) {
  const random = seeded(seed);
  const upTo = (count) => Math.floor(random() * count);
  const pick = (list) => list[upTo(list.length)];
  const say = (min, max) => Array.from({ length: min + upTo(max - min + 1) }, () => pick(WORDS)).join(" ");
  const newBlock = () =>
    random() < 0.2 ? { tag: "ul", html: block("li", say(1, 3)) + block("li", say(1, 3)) } : { tag: pick(["p", "h3"]), html: say(1, 6) };
  const some = (most) => Array.from({ length: upTo(most + 1) }, newBlock);

  const page = Array.from({ length: 2 + upTo(5) }, () => ({ tag: pick(PAGE_TAGS), html: random() < 0.2 ? say(1, 2) : say(3, 7) }));
  const at = upTo(page.length);
  const target = page[at];
  const tailTag = ["p", "h2"].includes(target.tag) ? target.tag : "p";
  const cut = target.html.split(" ");
  const kind = pick(["head", "head", "empty head", "cut", "reworded", "retyped", "added", "start"]);
  const source = written(page);

  if (kind === "start") {
    const blocks = [newBlock(), ...some(2)];
    return { kind, source, wanted: written(blocks) + source, item: runRecord({ page: source, placement: "start_of_container", blocks }) };
  }
  const shapes = {
    head: () => ({ anchor: say(1, 2), blocks: [...some(2), moved(target.html, tailTag), ...some(2)] }),
    "empty head": () => ({ anchor: "<br>", blocks: [moved(target.html, tailTag)] }),
    cut: () => {
      const after = 1 + upTo(cut.length - 1);
      const tail = cut.slice(after).join(" ");
      return { anchor: cut.slice(0, after).join(" "), blocks: tail === "" ? [newBlock()] : [...some(2), moved(tail, tailTag)] };
    },
    reworded: () => ({ anchor: say(2, 6), blocks: [newBlock(), ...some(2)] }),
    retyped: () => ({ anchor: target.html, tag: "h4", blocks: some(2) }),
    added: () => ({ anchor: target.html, blocks: [newBlock(), ...some(2)] })
  };
  const { anchor, tag = null, blocks } = shapes[kind]();
  const wanted = page.map((one, index) => (index === at ? block(tag ?? one.tag, anchor) + written(blocks) : written([one]))).join("");
  return { kind, source, wanted, item: runRecord({ page: source, at, anchor, tag, blocks }) };
}

test("a page that has the edit is never written to, for " + String(SEEDS) + " generated run records", () => {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const { kind, wanted, item } = generated(seed);
    assertUntouched(wanted, [item], "seed " + String(seed) + ", " + kind);
  }
});

test("from the source, writing ends by the second pass, for " + String(SEEDS) + " generated run records", () => {
  let putIn = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const { kind, source, wanted, item } = generated(seed);
    const seen = load(source, [item]);
    const why = "seed " + String(seed) + ", " + kind;
    assert.deepEqual(seen.slice(2).map(({ wrote }) => wrote), [0, 0], why);
    assert.equal(seen[3].html, seen[1].html, why);
    if (seen[3].html === wanted) putIn += 1;
  }
  assert.ok(putIn >= SEEDS * 0.95, "the edit was put in on " + String(putIn) + " of " + String(SEEDS) + " pages");
});

test("an undo joins the block again and then rests, for " + String(SEEDS) + " generated run records", () => {
  let joined = 0;
  let asked = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const { kind, source, wanted, item } = generated(seed);
    if (kind === "retyped") continue;
    asked += 1;
    const undone = revertOf(item);
    const why = "seed " + String(seed) + ", " + kind;
    const seen = load(wanted, [undone]);
    assert.deepEqual(seen.slice(1).map(({ wrote }) => wrote), [0, 0, 0], why);
    if (seen[3].html === source) joined += 1;
  }
  assert.ok(joined >= asked * 0.95, "joined again on " + String(joined) + " of " + String(asked) + " pages");
});
