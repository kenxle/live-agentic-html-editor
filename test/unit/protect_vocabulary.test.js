// read-when: Changing protection's vocabulary or its two predicates (src/browser/review-layer/protection/protect.ts), or when its tests fail.
// not-for: The three protection layers in a browser; see test/browser/protection_layers.spec.js.

// Protection's vocabulary and its two predicates, without a browser.
//
// Owner: 2B. The browser spec (test/browser/protection_layers.spec.js) is the
// bar for the three layers; this is the cheap guard on the two things that are
// pure logic and expensive to diagnose from a caret failure:
//
//   1. The veto checks BOTH directions. isProtected answers "is el the block or
//      inside it"; a frame-level morph fires its cancelable event on an element
//      that CONTAINS the block. A veto written against isProtected alone never
//      fires there, layer two silently does nothing, and the only symptom is a
//      lost caret three fixtures away.
//   2. Marking writes every framework's skip attribute. One the page's framework
//      has never heard of is inert, which is why marking with all of them is safe
//      and guessing which one to use is not.
//
// No jsdom (the project bans it, and rightly). The elements here are the two
// methods the predicates actually call.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const protect = Object.assign({}, require("../../src/browser/review-layer/protection/protect.ts"), require("../../src/browser/review-layer/protection/page-guard.ts"), require("../../src/browser/review-layer/protection/morph-frameworks.ts"));
// Replay listens for a released edit. With no listener release() throws, on purpose.
require("../../src/browser/review-layer/review/replay.ts");

/** The smallest thing that answers contains() and carries attributes. */
function fakeElement(attributes) {
  const attrs = Object.assign({}, attributes || {});
  const el = {
    children: [],
    getAttribute: (name) => (Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null),
    setAttribute: (name, value) => {
      attrs[name] = value;
    },
    removeAttribute: (name) => {
      delete attrs[name];
    },
    hasAttribute: (name) => Object.prototype.hasOwnProperty.call(attrs, name),
    attributes: attrs,
    contains(other) {
      if (other === el) return true;
      return el.children.some((child) => child.contains(other));
    }
  };
  return el;
}

test.afterEach(() => {
  protect.release(protect.protectedElement());
  protect.resetCounters();
});

test("the veto fires on an element that CONTAINS the protected block", () => {
  const block = fakeElement({ "data-region": "live-note" });
  const frame = fakeElement({ id: "live-frame" });
  frame.children.push(block);

  protect.mark(block, { reason: "edit_block" });

  assert.equal(protect.isProtected(frame), false, "the frame is not inside the block, so isProtected says no");
  assert.equal(protect.touches(frame), true, "and the veto still has to fire, because morphing the frame destroys the block");

  const event = { preventDefault: () => (event.defaultPrevented = true), defaultPrevented: false };
  assert.equal(protect.veto(frame, event), true);
  assert.equal(event.defaultPrevented, true);
  assert.equal(protect.counters.vetoes, 1);
});

test("the veto fires on the block itself and on a node inside it", () => {
  const inner = fakeElement({});
  const block = fakeElement({ "data-region": "live-note" });
  block.children.push(inner);
  protect.mark(block, { reason: "edit_block" });

  assert.equal(protect.veto(block, null), true);
  assert.equal(protect.veto(inner, null), true);
  assert.equal(protect.counters.vetoes, 2);
});

test("the veto does not fire on an unrelated element", () => {
  const block = fakeElement({ "data-region": "live-note" });
  const elsewhere = fakeElement({ "data-region": "sidebar-note" });
  protect.mark(block, { reason: "edit_block" });

  assert.equal(protect.touches(elsewhere), false);
  assert.equal(protect.veto(elsewhere, null), false);
  assert.equal(protect.counters.vetoes, 0);
});

test("marking writes every framework's skip attribute, plus the library's own marker", () => {
  const block = fakeElement({ "data-region": "live-note" });
  protect.mark(block, { reason: "edit_block" });

  protect.SKIP_ATTRIBUTES.forEach((name) => {
    assert.equal(block.getAttribute(name), "", "layer one should have written " + name);
  });
  assert.equal(block.hasAttribute(protect.PROTECTED_ATTRIBUTE), true);
  assert.equal(protect.counters.marked, 1);

  protect.release(block);
  protect.SKIP_ATTRIBUTES.forEach((name) => {
    assert.equal(block.hasAttribute(name), false, "release should have taken " + name + " back off");
  });
  assert.equal(block.hasAttribute(protect.PROTECTED_ATTRIBUTE), false);
  assert.equal(protect.isProtected(block), false);
});

test("release runs a replay pass immediately, which is the commit seam", () => {
  const replay = Object.assign({}, require("../../src/browser/review-layer/review/replay.ts"), require("../../src/browser/review-layer/review/replay-context.ts"));
  const block = fakeElement({ "data-region": "live-note" });
  protect.mark(block, { reason: "edit_block" });

  const before = replay.counters.passes;
  protect.release(block);
  assert.equal(
    replay.counters.passes,
    before + 1,
    "protection lifting without the pass that follows it is the silent swallow the seam exists to prevent"
  );
});

test("a release inside a write runs its pass after the write closes", async () => {
  const replay = Object.assign({}, require("../../src/browser/review-layer/review/replay.ts"), require("../../src/browser/review-layer/review/replay-context.ts"));
  const epoch = require("../../src/browser/review-layer/editing/write-epoch.ts");
  const block = fakeElement({ "data-region": "live-note" });
  protect.mark(block, { reason: "edit_block", item: "itm_1" });
  const before = replay.counters.passes;
  epoch.write("test", () => {
    protect.release(block);
  });
  assert.equal(replay.counters.passes, before, "a pass asked for during a write is refused");
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
  assert.equal(replay.counters.passes, before + 1);
  assert.equal(replay.lastPass().reason, replay.REASON.COMMIT);
});

test("install refuses a layer name it does not know", () => {
  assert.throws(
    () => protect.install({ document: null, layers: ["cooperative_skip", "restore_after"] }),
    /unknown layer/
  );
});

// ---------------------------------------------------------------------------
// Free writing: a run session protects the anchor AND its run (plan Task 2.4)
// ---------------------------------------------------------------------------

function runSession() {
  const anchorEl = fakeElement({ "data-region": "anchor" });
  const runA = fakeElement();
  const runB = fakeElement();
  const inside = fakeElement();
  runB.children.push(inside);
  const host = fakeElement();
  host.children.push(anchorEl, runA, runB);
  const outside = fakeElement();
  const blocks = [anchorEl, runA];
  protect.mark(anchorEl, {
    reason: "edit",
    blocks: () => blocks,
    host: () => host
  });
  return { anchorEl, runA, runB, inside, host, outside, blocks };
}

test("a run session protects every run block, including one added after the mark", () => {
  const s = runSession();
  assert.equal(protect.isProtected(s.anchorEl), true);
  assert.equal(protect.isProtected(s.runA), true);
  assert.equal(protect.isProtected(s.runB), false, "not in the run yet");
  s.blocks.push(s.runB);
  assert.equal(protect.isProtected(s.inside), true, "the run is read each time, so a new block is protected at once");
  assert.equal(protect.isProtected(s.outside), false);
});

test("the veto fires on an element that contains a run block, even when it holds no anchor", () => {
  const s = runSession();
  const wrapper = fakeElement();
  wrapper.children.push(s.runA);
  assert.equal(protect.veto(wrapper, null), true);
  assert.equal(protect.veto(s.outside, null), false);
});

test("rebindTo moves protection to the element a tag swap made", () => {
  const s = runSession();
  const swapped = fakeElement({ "data-region": "anchor" });
  assert.equal(protect.rebindTo(swapped), true);
  assert.equal(protect.protectedElement(), swapped);
  assert.equal(swapped.hasAttribute(protect.PROTECTED_ATTRIBUTE), true);
  assert.equal(s.anchorEl.hasAttribute(protect.PROTECTED_ATTRIBUTE), false);
  protect.SKIP_ATTRIBUTES.forEach((name) => assert.equal(swapped.getAttribute(name), ""));
});
