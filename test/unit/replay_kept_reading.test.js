// read-when: Changing when replay starts or stops watching the page (src/browser/review-layer/review/replay.ts), or when an observer outlives the layer.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const replay = Object.assign({}, require("../../src/browser/review-layer/review/replay.ts"), require("../../src/browser/review-layer/review/replay-context.ts"));

/** A body in a window whose observers are counted while they watch. */
function pageWithWindow() {
  const watching = new Set();
  const view = {
    MutationObserver: class {
      observe() {
        watching.add(this);
      }
      disconnect() {
        watching.delete(this);
      }
      takeRecords() {
        return [];
      }
    }
  };
  const root = {
    nodeType: 1,
    tagName: "BODY",
    children: [],
    childNodes: [],
    firstChild: null,
    nextSibling: null,
    parentElement: null,
    getAttribute: () => null,
    querySelectorAll: () => [],
    ownerDocument: { defaultView: view }
  };
  return { root, watching };
}

function pass(root) {
  replay.runPass(replay.REASON.MANUAL, { root, items: [], cards: null, onPass: null, hasItem: null });
}

test("passes on one page share one observer, and a pass on another page moves it", () => {
  const first = pageWithWindow();
  const second = pageWithWindow();
  pass(first.root);
  pass(first.root);
  assert.equal(first.watching.size, 1);
  pass(second.root);
  assert.equal(first.watching.size, 0);
  assert.equal(second.watching.size, 1);
  replay.cancelQuietPass();
  assert.equal(second.watching.size, 0);
});

test("a page that left the document is not kept: a client-side move swaps the body under replay", () => {
  const { root, watching } = pageWithWindow();
  root.isConnected = true;
  pass(root);
  assert.equal(watching.size, 1);
  root.isConnected = false;
  pass(root);
  assert.equal(watching.size, 0);
  replay.cancelQuietPass();
});

test("a pass the layer runs after it was torn down leaves no observer, until a layer starts again", () => {
  const { root, watching } = pageWithWindow();
  replay.configure({ root, items: [], cards: null, onPass: null, hasItem: null });
  const layerPass = () => replay.schedule(replay.REASON.COMMIT, { immediate: true });
  try {
    replay.schedule(replay.REASON.BOOT);
    layerPass();
    assert.equal(watching.size, 1);
    replay.cancelQuietPass();
    layerPass();
    assert.equal(watching.size, 0, "an edit committed by the teardown runs a pass");
    replay.schedule(replay.REASON.BOOT);
    layerPass();
    assert.equal(watching.size, 1);
  } finally {
    replay.cancelQuietPass();
    replay.configure({ root: null, items: null });
  }
  assert.equal(watching.size, 0);
});
