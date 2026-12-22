// read-when: Changing what protection reads on a key, a caret move or a page change, or when one of these counts fails.
// not-for: The three protection layers in a browser; see test/browser/protection_layers.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const protect = require("../../src/browser/review-layer/protection/protect.ts");
const guard = require("../../src/browser/review-layer/protection/page-guard.ts");
const { write } = require("../../src/browser/review-layer/editing/write-epoch.ts");

const BLOCKS = 400;

// A page of stand-ins that count how often a block's words or markup are read.
function openRun(count) {
  const reads = { blocks: new Set(), total: 0, asked: 0 };
  const listeners = new Map();
  const observers = [];
  const saved = globalThis.MutationObserver;
  globalThis.MutationObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.records = [];
      observers.push(this);
    }
    observe() {}
    disconnect() {}
    takeRecords() {
      return this.records.splice(0);
    }
  };
  const doc = {
    nodeType: 9,
    documentElement: {},
    addEventListener: (name, run) => listeners.set(name, run),
    removeEventListener: (name) => listeners.delete(name)
  };
  const element = (words) => {
    const attrs = {};
    const el = {
      nodeType: 1,
      tagName: "P",
      words,
      style: "",
      isConnected: true,
      parentNode: null,
      children: [],
      ownerDocument: doc,
      getAttribute: (name) => (name in attrs ? attrs[name] : null),
      setAttribute: (name, value) => { attrs[name] = value; },
      removeAttribute: (name) => { delete attrs[name]; },
      hasAttribute: (name) => name in attrs,
      contains: (other) => other === el || el.children.some((child) => child.contains(other)),
      get textContent() {
        reads.blocks.add(el);
        reads.total += 1;
        return el.words;
      },
      get innerHTML() {
        reads.blocks.add(el);
        reads.total += 1;
        return el.style + el.words;
      }
    };
    return el;
  };
  const host = element("");
  const blocks = Array.from({ length: count }, (unused, i) => element("block " + i));
  const outside = element("outside");
  host.children.push(...blocks, outside);
  for (const el of host.children) el.parentNode = host;

  const released = [];
  const restored = [];
  const stop = protect.onRelease((release) => released.push(release));
  guard.install({ document: doc, onRestore: (el) => restored.push(el) });
  protect.mark(blocks[0], {
    item: "itm_1",
    blocks: () => {
      reads.asked += 1;
      return blocks;
    },
    host: () => host
  });
  const reset = () => {
    reads.blocks.clear();
    reads.total = 0;
    reads.asked = 0;
  };
  reset();
  return {
    reads, reset, blocks, host, outside, released, restored,
    changed: (target) => observers[0].records.push({ target }),
    settle: () => {
      const records = observers[0].takeRecords();
      if (records.length) observers[0].callback(records);
    },
    fire: (name, target) => listeners.get(name)({ target }),
    close: () => {
      protect.release(protect.protectedElement());
      guard.uninstall();
      stop();
      protect.resetCounters();
      if (saved === undefined) delete globalThis.MutationObserver;
      else globalThis.MutationObserver = saved;
    }
  };
}

function onRun(name, run) {
  test(name, async () => {
    const page = openRun(BLOCKS);
    try {
      await run(page);
    } finally {
      page.close();
    }
  });
}

onRun("a key in a run of 400 blocks reads the block it was typed in, and no other", (page) => {
  const typed = page.blocks[7];
  const text = { nodeType: 3, parentNode: typed };
  typed.words += "x";
  page.changed(text);
  page.fire("input", page.host);
  page.settle();
  page.fire("keyup", page.host);
  page.fire("selectionchange", null);
  assert.deepEqual([...page.reads.blocks], [typed]);
  assert.equal(page.reads.total, 2, "its words once and its markup once");
  assert.equal(protect.counters.snapshots, 3, "the mark, the input and the keyup");
  assert.equal(page.restored.length, 0);
});

onRun("a caret move and a page change elsewhere read no block", (page) => {
  page.fire("selectionchange", null);
  page.changed(page.outside);
  page.settle();
  assert.equal(page.reads.total, 0);
  assert.equal(protect.counters.restoreFailures, 0);
});

onRun("a block that joined the run is read at the next key, and the others are not", (page) => {
  page.blocks.push(page.outside);
  page.fire("input", page.host);
  assert.deepEqual([...page.reads.blocks], [page.outside]);
  page.changed(page.host);
  page.settle();
  assert.equal(page.reads.total, 2, "the longer run is what the snapshot holds");
});

onRun("a key typed elsewhere leaves a waiting page change to be handled", (page) => {
  page.changed(page.blocks[3]);
  page.fire("input", { nodeType: 1, parentNode: null });
  page.settle();
  assert.deepEqual([...page.reads.blocks], [page.blocks[3]], "the changed block was still checked");
});

onRun("two hundred page changes ask for the run's blocks once", (page) => {
  for (let i = 0; i < 200; i += 1) page.changed(page.outside);
  page.settle();
  assert.equal(page.reads.asked, 1);
  page.reset();
  const inside = protect.openEditTest();
  const within = { nodeType: 3, parentNode: { nodeType: 1, parentNode: page.blocks[5] } };
  for (let i = 0; i < 200; i += 1) {
    assert.equal(inside(within), true);
    assert.equal(inside(page.outside), false);
  }
  assert.equal(inside(page.blocks[0]), true);
  assert.equal(page.reads.asked, 1);
});

onRun("an explicit snapshot reads every block", (page) => {
  protect.snapshot();
  assert.equal(page.reads.blocks.size, BLOCKS);
});

onRun("an attribute the page changed is not looked for at a change elsewhere, and an explicit snapshot takes it in", (page) => {
  page.blocks[9].style = "restyled ";
  page.changed(page.outside);
  page.settle();
  assert.equal(page.reads.total, 0);
  protect.snapshot();
  page.reset();
  page.changed(page.blocks[9]);
  page.settle();
  assert.deepEqual([...page.reads.blocks], [page.blocks[9]]);
  assert.equal(page.restored.length + protect.counters.restoreFailures, 0, "the block is whole");
});

onRun("a block taken off the page during a key is noticed, though the key took the change", async (page) => {
  page.blocks[4].isConnected = false;
  page.blocks[0].isConnected = false;
  page.blocks[0].ownerDocument.querySelector = () => null;
  page.changed(page.host);
  page.fire("input", page.host);
  await Promise.resolve();
  assert.equal(protect.counters.restoreFailures, 1, "the repair ran, and says it found no anchor here");
  page.fire("keyup", page.host);
  await Promise.resolve();
  assert.equal(protect.counters.restoreFailures, 1, "with nothing new on the page it is not tried again");
  assert.ok(protect.protectedElement(), "the edit stays open for the next change");
});

onRun("a block the page changed while the edit was off the page is read again when the edit is back", (page) => {
  const doc = page.blocks[0].ownerDocument;
  doc.querySelector = () => null;
  page.blocks[0].isConnected = false;
  page.blocks[5].words = "the page's words";
  page.changed(page.blocks[5]);
  page.settle();
  assert.equal(protect.counters.restoreFailures, 1, "there is no anchor to put the run after");
  page.blocks[0].isConnected = true;
  page.reset();
  page.changed(page.host);
  assert.throws(() => page.settle(), "it is damaged, and a stand-in cannot be rebuilt");
  assert.ok(page.reads.blocks.has(page.blocks[5]));
});

onRun("a release inside a write is handed over once, after the write has closed", async (page) => {
  const anchor = page.blocks[0];
  write("test", () => {
    protect.release(anchor);
    assert.equal(protect.isProtected(anchor), false);
  });
  assert.equal(page.released.length, 0);
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(page.released, [{ item: "itm_1", element: anchor, pageSaid: null }]);
});

test("a release nobody listens to throws, after protection has been lifted", () => {
  const page = openRun(1);
  const anchor = page.blocks[0];
  page.close();
  protect.mark(anchor);
  assert.throws(() => protect.release(anchor), /replay/);
  assert.equal(protect.protectedElement(), null);
  assert.equal(protect.release(anchor), false, "nothing is open any more");
});

test("a release hands over what the page last tried to put in the block, also from inside a write", async () => {
  const page = openRun(1);
  const block = page.blocks[0];
  const written = [];
  Object.defineProperty(block, "innerHTML", { get: () => block.words, set: (html) => { written.push(html); block.words = html; } });
  try {
    protect.mark(block, { item: "itm_2" });
    block.words = "the agent's words";
    page.changed(block);
    page.settle();
    assert.deepEqual(written, ["block 0"], "the reviewer's words are back");
    assert.equal(page.restored[0], block);
    write("test", () => protect.release(block));
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    assert.deepEqual(page.released, [
      { item: "itm_2", element: block, pageSaid: { text: "the agent's words", html: "the agent's words" } }
    ]);
  } finally {
    page.close();
  }
});
