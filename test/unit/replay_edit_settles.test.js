// read-when: Changing how replay finds a reworded paragraph again, or how it compares a record's words with the page's.
// not-for: Edits that added blocks, see replay_run_settles.test.js; typing the edit in a real page, see test/browser/edit_settles.spec.js.

// An edit that is on the page, or could be put back, was called a conflict for
// two reasons. A record spells its words as markup ("Q &amp; A") and the page's
// text says "Q & A". And a paragraph reworded to "Warm" was looked for by that
// word, found in "Warm up for ten minutes", and held there.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { livePage, loadAgain, editRecord, passes } = require("./replay_live_page.js");
const { seeded } = require("./browser/review-layer/support/random-page.ts");
const replay = Object.assign({}, require("../../src/browser/review-layer/review/replay.ts"), require("../../src/browser/review-layer/review/conflicts.ts"));
const { revertOf } = require("../../src/domain/revert.ts");
const { bumpRev } = require("../../src/domain/item-revisions.ts");
const { blockText } = require("../../src/domain/block-text.ts");

const PASSES = 4;
const p = (html) => "<p>" + html + "</p>";
const OPENING = p("Opening words here.");
const TITLE = p("Coming back after a layoff");
const WARM_UP = p("Warm up for ten minutes.");
const LAST = p("Sleep more than you think.");

function load(html, items) {
  loadAgain();
  return passes(livePage(html), items, PASSES);
}

function assertUntouched(html, items, why) {
  for (const { html: now, wrote, failed, results } of load(html, items)) {
    assert.equal(now, html, why);
    assert.equal(wrote, 0, why + ": a pass wrote");
    assert.equal(failed, 0, why + ": a pass failed");
    for (const { lost, branch } of results) {
      assert.equal(lost, false, why + ": called lost");
      assert.notEqual(branch, "content_changed", why + ": called a conflict");
    }
  }
}

function assertPutIn(source, wanted, items, why) {
  const seen = load(source, items);
  assert.equal(seen.at(-1).html, wanted, why + ": put in once");
  assert.deepEqual(seen.slice(1).map(({ wrote }) => wrote), [0, 0, 0], why + ": only the first pass writes");
}

function assertSettles(source, wanted, items, why) {
  assertPutIn(source, wanted, items, why + ", from the source");
  assertUntouched(wanted, items, why + ", on a page that has it");
}

const SPELLINGS = [
  "Q &amp; A", "&amp;", "a &lt; b &gt; c", "&lt;b&gt;bold&lt;/b&gt; is markup", "&lt;b", "&amp;amp;", "&amp;lt;b&amp;gt;",
  "say \"yes\" or 'no'", "&amp;nbsp; is a space", "ten&nbsp;minutes", "&amp;#39; is a quote", "&amp;copy; 2026", "AT&amp;T &amp; <strong>R&amp;D</strong>",
  "&lt;script&gt;alert(1)&lt;/script&gt;", "&lt;img src=x onerror=alert(1)&gt;"
];
for (const words of SPELLINGS) {
  test("a paragraph reworded to " + JSON.stringify(words) + ", from it, and undone, settles", () => {
    const plain = OPENING + TITLE + LAST;
    const odd = OPENING + p(words) + LAST;
    const to = editRecord({ page: plain, at: 1, after: words });
    assertSettles(plain, odd, [to], "to");
    assertSettles(odd, plain, [revertOf(to, to)], "undone");
    assertSettles(odd, plain, [editRecord({ page: odd, at: 1, after: "Coming back after a layoff" })], "from");
  });
}

test("words that look like markup stay words, and one wording of them is never taken for another", () => {
  const source = OPENING + p("use &lt;b&gt; here") + LAST;
  const wanted = OPENING + p("use &lt;i&gt; here") + LAST;
  const item = editRecord({ page: source, at: 1, after: "use &lt;i&gt; here" });
  assertSettles(source, wanted, [item], "a tag's name");
  const page = livePage(source);
  loadAgain();
  passes(page, [item], 1);
  assert.equal(page.main.elements[1].elements.length, 0, "no element was made of the words");
});

test("a fix of an entity typed as text is put in, not read as there already", () => {
  const source = OPENING + p("AT&amp;amp;T") + LAST;
  assertSettles(source, OPENING + p("AT&amp;T") + LAST, [editRecord({ page: source, at: 1, after: "AT&amp;T" })], "the fix");
});

test("without its markup a record's words are written as text, and rest", () => {
  const source = OPENING + TITLE + LAST;
  const item = { ...editRecord({ page: source, at: 1, after: "Q &amp; A &lt;b&gt;" }), after_html: null };
  assertSettles(source, OPENING + p("Q &amp; A &lt;b&gt;") + LAST, [item], "no markup");
});

test("an edit of two paragraphs that hold an ampersand is found in the blocks the agent wrote", () => {
  const source = OPENING + TITLE + LAST;
  const item = editRecord({ page: source, at: 1, after: "<p>Q &amp; A</p><p>R &lt; D</p>" });
  assertUntouched(OPENING + p("Q &amp; A") + p("R &lt; D") + LAST, [item], "split");
});

test("an earlier revision with an ampersand is replaced by the newer one", () => {
  const source = OPENING + TITLE + LAST;
  const first = editRecord({ page: source, at: 1, after: "Q &amp; A" });
  const next = bumpRev(first, { after: blockText("R &amp; D"), after_html: "R &amp; D" });
  assertPutIn(OPENING + p("Q &amp; A") + LAST, OPENING + p("R &amp; D") + LAST, [next], "earlier");
});

test("a page state the reviewer kept their version over is known by its own words", () => {
  const source = OPENING + TITLE + LAST;
  const item = editRecord({ page: source, at: 1, after: "Q &amp; A" });
  const theirs = OPENING + p("AT&amp;amp;T &lt;i&gt;") + LAST;
  item.region.accepted_page_texts = ["AT&amp;T <i>"];
  assertPutIn(theirs, OPENING + p("Q &amp; A") + LAST, [item], "kept");
});

test("what the page tried to say during an edit is read as words before it is compared or shown", () => {
  const source = OPENING + p("Q &amp; A") + LAST;
  const item = editRecord({ page: OPENING + TITLE + LAST, at: 1, after: "Q &amp; A" });
  loadAgain();
  const doc = livePage(source);
  const commit = (html) => replay.applyRecord(item, {
    root: doc, document: doc, items: [item], protect: { isProtected: () => false },
    commit: { item: item.id, element: doc.main.elements[1], pageSaid: { text: "", html } }
  });
  assert.equal(commit("Q &amp; A").branch, "already_applied");
  assert.equal(commit("R &amp; D").branch, "content_changed");
  assert.equal(replay.conflictFor(item.id).theirs, "R & D");
});

test("a paragraph reworded to a word another one starts with settles, wherever that one stands", () => {
  const item = editRecord({ page: OPENING + TITLE + WARM_UP + LAST, at: 1, after: "Warm" });
  assertSettles(OPENING + TITLE + WARM_UP + LAST, OPENING + p("Warm") + WARM_UP + LAST, [item], "below");
  const above = editRecord({ page: WARM_UP + OPENING + TITLE, at: 2, after: "Warm" });
  assertSettles(WARM_UP + OPENING + TITLE, WARM_UP + OPENING + p("Warm"), [above], "above");
  const first = editRecord({ page: TITLE + WARM_UP + LAST, at: 0, after: "Warm" });
  assertSettles(TITLE + WARM_UP + LAST, p("Warm") + WARM_UP + LAST, [first], "at the top");
});

test("a paragraph the author already has with the new words is not taken for the edited one", () => {
  const source = p("Warm") + OPENING + TITLE + LAST;
  const item = editRecord({ page: source, at: 2, after: "Warm" });
  assertSettles(source, p("Warm") + OPENING + p("Warm") + LAST, [item], "the author's Warm");
});

test("a word that stands alone in bold inside another paragraph is not the edited one", () => {
  const bold = p("<b>Warm</b> up now");
  const item = editRecord({ page: OPENING + TITLE + bold + LAST, at: 1, after: "Warm" });
  assertSettles(OPENING + TITLE + bold + LAST, OPENING + p("Warm") + bold + LAST, [item], "bold");
});

test("two edited paragraphs side by side are each put in their own place, whichever comes first", () => {
  const one = editRecord({ page: OPENING + TITLE + WARM_UP + LAST, at: 1, after: "Warm" });
  const two = editRecord({ page: OPENING + p("Warm") + WARM_UP + LAST, at: 2, after: "Coming back after a layoff, easy." });
  const wanted = OPENING + p("Warm") + p("Coming back after a layoff, easy.") + LAST;
  assertSettles(OPENING + TITLE + WARM_UP + LAST, wanted, [one, two], "in order");
  assertSettles(OPENING + TITLE + WARM_UP + LAST, wanted, [two, one], "the other way");
});

test("a deleted word is gone, though another paragraph starts with it", () => {
  const item = editRecord({ page: OPENING + p("Warm") + WARM_UP + LAST, at: 1, kind: "delete" });
  assertSettles(OPENING + p("Warm") + WARM_UP + LAST, OPENING + WARM_UP + LAST, [item], "deleted");
  const changed = OPENING + p("Warm, slowly") + WARM_UP + LAST;
  const [{ html, results }] = load(changed, [item]);
  assert.equal(html, changed);
  assert.equal(results[0].branch, "content_changed", "the agent changed it instead");
});

test("the author's second copy of a paragraph is never deleted or reworded in its place", () => {
  const source = OPENING + TITLE + TITLE + LAST;
  const gone = editRecord({ page: source, at: 1, kind: "delete" });
  assertSettles(source, OPENING + TITLE + LAST, [gone], "one of two deleted");
  const item = editRecord({ page: source, at: 1, after: "Warm" });
  assertSettles(source, OPENING + p("Warm") + TITLE + LAST, [item], "one of two reworded");
  const rewritten = OPENING + p("A line of the agent's own.") + TITLE + LAST;
  for (const { html, wrote } of load(rewritten, [item])) {
    assert.equal(html, rewritten);
    assert.equal(wrote, 0);
  }
});

test("a paragraph that carries the record's id is that paragraph, whatever stands around it", () => {
  const item = editRecord({ page: OPENING + TITLE + WARM_UP + LAST, at: 1, after: "Warm" });
  item.region.ref.stamp = "e1";
  const stamped = p("One.") + '<p data-lahe-id="e1">Warm, slowly</p>' + p("Two.");
  const [{ results }] = load(stamped, [item]);
  assert.equal(results[0].branch, "content_changed");
  assert.equal(results[0].element.textContent, "Warm, slowly");
});

test("when nothing decides between two places, nothing is written and the edit is held", () => {
  const source = OPENING + TITLE + LAST;
  const item = editRecord({ page: source, at: 1, after: "Warm" });
  const moved = p("One.") + p("Warm") + p("Two.") + TITLE + p("Three.");
  for (const { html, wrote, results } of load(moved, [item])) {
    assert.equal(html, moved);
    assert.equal(wrote, 0);
    assert.equal(results[0].lost || results[0].deferred, true);
    if (results[0].lost) assert.match(item.region.lost.reason, /more than one place on this page matches this item \(2 candidates\)/);
  }
});

test("a change the agent made to the edited paragraph is still a conflict, on that paragraph", () => {
  const item = editRecord({ page: OPENING + TITLE + WARM_UP + LAST, at: 1, after: "Warm" });
  const page = OPENING + p("Coming back after a long layoff, slowly") + WARM_UP + LAST;
  for (const { html, results } of load(page, [item])) {
    assert.equal(html, page);
    assert.equal(results[0].element, null, "the paragraph below is not called the edited one");
  }
  const added = OPENING + p("Coming back after a layoff, slowly") + WARM_UP + LAST;
  const [{ html, results }] = load(added, [item]);
  assert.equal(html, added);
  assert.equal(results[0].branch, "content_changed");
  assert.equal(results[0].element.textContent, "Coming back after a layoff, slowly");
});

const WORDS = ["a", "easy", "plan", "week", "the", "&amp;", "&lt;b&gt;", "&amp;amp;", "\"rest\"", "R&amp;D", "30", "&gt;", "run", "é"];
const SEEDS = 500;

function generated(seed) {
  const random = seeded(seed);
  const upTo = (count) => Math.floor(random() * count);
  const say = (min, max) => Array.from({ length: min + upTo(max - min + 1) }, () => WORDS[upTo(WORDS.length)]).join(" ");
  const page = Array.from({ length: 3 + upTo(5) }, () => (random() < 0.2 ? say(1, 2) : say(3, 7)));
  const at = upTo(page.length);
  const first = page[(at + 1) % page.length].split(" ")[0];
  const after = [() => first, () => say(1, 2), () => say(2, 6), () => "<strong>" + say(1, 2) + "</strong> " + say(1, 3)][upTo(4)]();
  const source = page.map(p).join("");
  const wanted = page.map((words, index) => p(index === at ? after : words)).join("");
  return { source, wanted, same: blockText(after) === blockText(page[at]), item: editRecord({ page: source, at, after }) };
}

function eachGenerated(run) {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const made = generated(seed);
    if (!made.same) run(made, "seed " + String(seed));
  }
}

test("a page that has the edit is never written to and never held, for " + String(SEEDS) + " generated records", () => {
  eachGenerated(({ wanted, item }, why) => {
    assertUntouched(wanted, [item], why);
  });
});

test("from the source, writing ends by the second pass and touches no other paragraph, for " + String(SEEDS) + " records", () => {
  let asked = 0;
  let putIn = 0;
  eachGenerated(({ source, wanted, item }, why) => {
    const seen = load(source, [item]);
    assert.deepEqual(seen.slice(2).map(({ wrote }) => wrote), [0, 0], why);
    assert.ok([source, wanted].includes(seen[3].html), why + ": another paragraph was written");
    asked += 1;
    if (seen[3].html === wanted) putIn += 1;
  });
  assert.ok(putIn >= asked * 0.95, "put in on " + String(putIn) + " of " + String(asked));
});

test("an undo writes only in its first pass, for " + String(SEEDS) + " generated records", () => {
  eachGenerated(({ source, wanted, item }, why) => {
    const seen = load(wanted, [revertOf(item, item)]);
    assert.deepEqual(seen.slice(1).map(({ wrote }) => wrote), [0, 0, 0], why);
    assert.ok([source, wanted].includes(seen[3].html), why + ": another paragraph was written");
  });
});
