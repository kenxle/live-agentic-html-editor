// read-when: Changing which page mutations schedule a replay pass, or when a live chart or a page's own style tags make the layer re-run replay too often.

// The page observer's gate (board row LAHE-mousemove-rereads-page-text).
//
// A Plotly chart rewrites its svg on every hover. Each rewrite used to schedule
// a whole replay pass, and a pass re-resolves every saved record against the
// page, so a long page with a few records hung while the reviewer moved the
// mouse. The anchor engine never reads inside an svg, a canvas, a script or a
// style tag (anchor.SKIP_TAGS), so a mutation there changes nothing a text
// anchor can see. It can change one thing: the drawing an element comment on
// that svg was minted from. So such a batch does not schedule a pass now; it
// arms one quiet pass, which runs once the page has stopped changing there,
// and never later than a maximum wait after the first held mutation.
//
// The gate on its own, with a clock moved by hand, is in
// test/unit/browser/review-layer/review/mutation-gate.test.ts. This is replay's
// own gate, with real timers and condition polls.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const replay = Object.assign({}, require("../../src/browser/review-layer/review/replay.ts"), require("../../src/browser/review-layer/review/replay-context.ts"));
const { pollUntil } = require("../helpers/poll.js");

// --- a few nodes, as a MutationRecord's target sees them ----------------------

function element(tag, parent) {
  return { nodeType: 1, tagName: tag, parentNode: parent || null, parentElement: parent || null };
}

function text(parent) {
  return { nodeType: 3, parentNode: parent, parentElement: parent };
}

function page() {
  const main = element("MAIN", element("BODY", element("HTML", null)));
  // An svg's tagName is lowercase in a real browser (it is not an HTML element).
  return { p: element("P", main), g: element("g", element("svg", element("DIV", main))) };
}

function childList(target) {
  return { type: "childList", target: target };
}

function characterData(target) {
  return { type: "characterData", target: target };
}

// --- replay's own gate --------------------------------------------------------

function withPasses(run) {
  const reasons = [];
  replay.configure({
    root: null,
    items: [],
    cards: null,
    document: null,
    onPass: function (summary) {
      reasons.push(summary.reason);
    }
  });
  return Promise.resolve()
    .then(() => run(reasons))
    .finally(() => replay.configure({ items: null, onPass: null }));
}

test("replay.noteMutations: an inert batch runs one quiet pass later, a real change runs one now", async () => {
  const n = page();
  await withPasses(async (reasons) => {
    assert.equal(replay.noteMutations([childList(n.g)]), false, "held, not scheduled");
    assert.equal(replay.quietPassPending(), true);
    await pollUntil(() => reasons.length === 1, { message: "the quiet pass" });
    assert.deepEqual(reasons, [replay.REASON.MUTATION], "it runs as an ordinary mutation pass");
    assert.equal(replay.quietPassPending(), false);

    assert.equal(replay.noteMutations([characterData(text(n.p))]), true, "a real text change is scheduled");
    await pollUntil(() => reasons.length === 2, { message: "the mutation pass" });
  });
});

test("replay.noteMutations: any pass that runs first takes the held quiet pass with it", async () => {
  const n = page();
  await withPasses(async (reasons) => {
    replay.noteMutations([childList(n.g)]);
    assert.equal(replay.quietPassPending(), true);
    replay.runPass(replay.REASON.MANUAL);
    assert.equal(replay.quietPassPending(), false, "the pass read the page after the held mutation");
    assert.deepEqual(reasons, [replay.REASON.MANUAL]);
  });
});
