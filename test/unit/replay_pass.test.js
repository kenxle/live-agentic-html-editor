// read-when: Changing replay's branches and counters at the pass level (src/browser/review-layer/review/), or when its tests fail.
// not-for: Replay against a real page that reverts the tool's writes; see test/browser/replay_branches.spec.js.

// Replay's four branches at the PASS level, over a simulated DOM.
//
// Owner: 2C. The browser half of the same bar is test/browser/replay_branches.spec.js
// and test/browser/replay_human_and_agent.spec.js, which run against Chromium on
// a page that actively reverts what the tool writes. This file exists because
// the branch decisions and the counter arithmetic are worth checking in
// milliseconds while building, and because the plan's ranked test 13 names the
// counters, not the pixels.
//
// Why a fake DOM and not jsdom: jsdom is banned repo-wide (scripts/lint.js
// enforces it) and it is not needed. Replay asks a node the same five questions
// the anchor engine asks (tag, text, attribute, element children, parent) plus
// three writes (textContent, innerHTML, remove). Those eight are written out in
// el() below, which is the whole simulated DOM. It is the same shape
// test/unit/anchor_engine.test.js uses, extended with the writes.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"), require("../../src/domain/accepted-page-texts.ts"));
const replay = Object.assign({}, require("../../src/browser/review-layer/review/replay.ts"), require("../../src/browser/review-layer/review/replay-context.ts"), require("../../src/browser/review-layer/review/record-compare.ts"), require("../../src/browser/review-layer/review/split-region.ts"), require("../../src/browser/review-layer/review/conflicts.ts"), require("../../src/browser/review-layer/review/conflict-answer.ts"), require("../../src/browser/review-layer/review/apply-record.ts"));
const fixtures = require("../support/data/record-fixtures.ts").createFixtures({ seed: "2c-pass" });

// ---------------------------------------------------------------------------
// The simulated DOM
// ---------------------------------------------------------------------------

function el(tag, opts) {
  const options = opts || {};
  const node = {
    tagName: String(tag).toUpperCase(),
    attrs: options.attrs || {},
    children: [],
    parentElement: null,
    isConnected: true,
    ownText: typeof options.text === "string" ? options.text : "",
    ownHtml: typeof options.html === "string" ? options.html : null,
    // A node given markup reports the text inside it, the way a real one does.
    ownTextFromHtml: typeof options.html === "string" ? options.html.replace(/<[^>]*>/g, "") : null,
    getAttribute: function (name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    contains: function (other) {
      if (other === this) return true;
      return this.children.some(function (child) {
        return child.contains(other);
      });
    },
    remove: function () {
      const parent = this.parentElement;
      if (!parent) return;
      parent.children.splice(parent.children.indexOf(this), 1);
      this.parentElement = null;
    }
  };
  Object.defineProperty(node, "textContent", {
    get: function () {
      if (!this.children.length) {
        return typeof this.ownTextFromHtml === "string" ? this.ownTextFromHtml : this.ownText;
      }
      return this.children
        .map(function (c) {
          return c.textContent;
        })
        .join("");
    },
    set: function (value) {
      this.children.length = 0;
      this.ownText = String(value);
      this.ownHtml = null;
      this.ownTextFromHtml = null;
    }
  });
  Object.defineProperty(node, "innerHTML", {
    get: function () {
      return typeof this.ownHtml === "string" ? this.ownHtml : this.textContent;
    },
    set: function (value) {
      this.children.length = 0;
      this.ownHtml = String(value);
      // Text seen through the markup, the way a real element would report it.
      this.ownTextFromHtml = String(value).replace(/<[^>]*>/g, "");
      this.ownText = this.ownTextFromHtml;
    }
  });
  // The three properties a DOM walker needs. domValueOf reads the region
  // through normalize.blockTextFromNode now, so a break in the block is a break
  // in the value replay compares.
  Object.defineProperty(node, "nodeType", { value: 1 });
  Object.defineProperty(node, "firstChild", {
    get: function () {
      if (this.children.length) return this.children[0];
      const own = typeof this.ownTextFromHtml === "string" ? this.ownTextFromHtml : this.ownText;
      return own ? { nodeType: 3, data: own, nextSibling: null } : null;
    }
  });
  Object.defineProperty(node, "nextSibling", {
    get: function () {
      const parent = this.parentElement;
      if (!parent) return null;
      const at = parent.children.indexOf(this);
      return at === -1 ? null : parent.children[at + 1] || null;
    }
  });
  (options.children || []).forEach(function (child) {
    child.parentElement = node;
    node.children.push(child);
  });
  return node;
}

/** A body of one <p> per block. Returns {root, blocks}. */
function pageOf(blocks) {
  const nodes = blocks.map(function (block) {
    return typeof block === "string" ? el("p", { text: block }) : el("p", block);
  });
  return { root: el("body", { children: nodes }), blocks: nodes };
}

/**
 * A record pointed at one of those blocks, with a reference the real anchor
 * engine minted from the real node. Nothing here hand-writes a reference: a
 * hand-written one would let replay pass against a shape 1C never emits.
 */
const anchor = Object.assign({}, require("../../src/browser/review-layer/anchoring/mint-reference.ts"), require("../../src/browser/review-layer/anchoring/reference.ts"));

function anchored(item, node, root) {
  const ref = anchor.mint({ element: node, root: root });
  assert.equal(ref.ok, true, "the fixture's own anchor must mint: " + JSON.stringify(ref.failure));
  const next = Object.assign({}, item);
  next[record.FIELD.REGION] = { ref: ref, label: "Fixture region", lost: null };
  return next;
}

/** A card surface that records what replay told the reviewer. */
function fakeCards() {
  const notices = {};
  const badges = {};
  const attached = {};
  return {
    notices: notices,
    badges: badges,
    attached: attached,
    setCardNotice: function (id, text) {
      notices[id] = text;
    },
    setCardBadge: function (id, failure) {
      badges[id] = (badges[id] || []).filter(function (b) {
        return b.code !== failure.code;
      });
      badges[id].push(failure);
    },
    clearCardBadge: function (id, code) {
      badges[id] = (badges[id] || []).filter(function (b) {
        return b.code !== code;
      });
    },
    cardBadges: function (id) {
      return (badges[id] || []).slice();
    },
    attachCardNode: function (id, node) {
      attached[id] = node;
      return { id: id };
    },
    cardBody: function () {
      return null;
    }
  };
}

function runOne(item, root, extra) {
  replay.resetCounters();
  const cards = fakeCards();
  const context = Object.assign({ root: root, items: [item], cards: cards }, extra || {});
  const summary = replay.runPass(replay.REASON.MUTATION, context);
  return { summary: summary, cards: cards, result: summary.results[0] };
}

// ---------------------------------------------------------------------------
// Ranked test 13: each of the four branches, with its counters
// ---------------------------------------------------------------------------

test("branch three: an earlier revision landed, so the current one is re-applied and the card says so", () => {
  // TWO rewordings, so the earlier `after` is neither the current `after` nor
  // the `before`. A single rewording lets a broken implementation pass by
  // accident: its prior `after` happens to equal its `before`, which branch two
  // already handles.
  const item = fixtures.editRewordedTwice();
  const earlier = record.priorAfters(item, record.FIELD.AFTER)[0];
  assert.notEqual(earlier, item.after);
  assert.notEqual(earlier, item.before);

  const page = pageOf(["A paragraph before it.", earlier, "A paragraph after it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.EARLIER_REVISION);
  assert.equal(page.blocks[1].textContent, item.after, "the current revision is what lands");
  assert.equal(replay.counters.regionsWritten, 1, "written exactly once");
  assert.equal(replay.counters.regionsEarlierRevision, 1);
  assert.equal(replay.counters.regionsConflicted, 0, "an earlier revision is not a collision");
  assert.equal(replay.counters.passes, 1);
  assert.equal(
    ran.cards.notices[item.id],
    replay.EARLIER_REVISION_MESSAGE,
    "the reviewer is told an earlier version had landed"
  );
});

test("branch one: the DOM already matches the current after, so nothing is written", () => {
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.after, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  // Five passes, and the region is never touched.
  replay.resetCounters();
  const cards = fakeCards();
  const context = { root: page.root, items: [anchoredItem], cards: cards };
  for (let i = 0; i < 5; i += 1) replay.runPass(replay.REASON.MUTATION, context);

  assert.equal(replay.counters.passes, 5);
  assert.equal(replay.counters.regionsWritten, 0, "idempotent: no second write");
  assert.equal(replay.counters.regionsSkippedEqual, 5);
});

test("branch two: the DOM matches before, so the edit is applied again", () => {
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.REAPPLY);
  assert.equal(page.blocks[1].textContent, item.after);
  assert.equal(replay.counters.regionsWritten, 1);
});

test("branch four: neither version matches, so nothing is written and the card shows BOTH in full", () => {
  const item = fixtures.edit();
  // The agent rewrote the source under the region: the paragraph is still
  // recognizably this region (the anchor binds), and it is neither what the
  // reviewer edited nor what they changed it to.
  const theirs = item.before + " It is reviewed on Sunday by both of them.";
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  page.blocks[1].textContent = theirs;

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.CONTENT_CHANGED);
  assert.equal(page.blocks[1].textContent, theirs, "R5: the page is not overwritten");
  assert.equal(replay.counters.regionsWritten, 0);
  assert.equal(replay.counters.regionsConflicted, 1);

  const badge = ran.cards.badges[item.id][0];
  assert.equal(badge.canonical_code, "REPLAY_NEITHER_MATCHES");
  // Both versions in full, the reviewer's and the page's. No indirection.
  assert.equal(badge.detail.yours, item.after);
  assert.equal(badge.detail.theirs, theirs);
});

// The reviewer's answer to branch four, and the reason it is a record field
// rather than a single write: on a live page the source that disagrees is still
// the source, so it renders again on the next pass. Found live on 2026-08-14.
test("keep mine: the answered page state is branch two from then on, and nothing re-raises", () => {
  const item = fixtures.edit();
  const theirs = item.before + " It is reviewed on Sunday by both of them.";
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  page.blocks[1].textContent = theirs;

  const first = runOne(anchoredItem, page.root);
  assert.equal(first.result.branch, replay.BRANCH.CONTENT_CHANGED, "the collision is raised once");

  // The reviewer presses Keep mine. resolveConflict reads the configured
  // context, which is the wiring index.js does.
  const written = [];
  replay.configure({
    root: page.root,
    items: [anchoredItem],
    cards: first.cards,
    persist: function (saved) {
      written.push(saved);
    }
  });
  const answered = replay.resolveConflict(item.id, "keep_mine");
  assert.equal(answered.resolved, true, answered.reason || "");
  assert.equal(page.blocks[1].textContent, item.after, "the press writes the reviewer's version");
  assert.deepEqual(record.acceptedPageTexts(anchoredItem), [theirs], "and the record remembers what it answered");
  assert.equal(written.length > 0, true, "the answer is written down, not only held in memory");
  assert.equal(replay.conflictFor(item.id), null);

  // The page renders itself from its own source again, which still says theirs.
  page.blocks[1].textContent = theirs;
  const again = runOne(anchoredItem, page.root);

  assert.equal(again.result.branch, replay.BRANCH.REAPPLY, "an answered page state is branch two");
  assert.equal(page.blocks[1].textContent, item.after, "so the reviewer's version goes back, pass after pass");
  assert.equal(replay.counters.regionsConflicted, 0, "and the collision is not raised again");
  assert.equal(anchoredItem.before, item.before, "R29: the diff base is untouched");

  replay.configure({ root: null, items: null, cards: null, persist: null });
});

test("a format-only record compares on structure, so a text-equal change is still a change", () => {
  const item = fixtures.formatOnly();
  const page = pageOf([
    { text: "Before it." },
    { html: item.before_html.replace(/^<p>|<\/p>$/g, "") },
    { text: "After it." }
  ]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.REAPPLY);
  assert.equal(replay.counters.regionsWritten, 1);
  assert.match(page.blocks[1].innerHTML, /<strong>matters<\/strong>/);
});

test("finding 11: two successive format-only rewordings resolve as branch three, not a false conflict", () => {
  // A formatting-only edit reworded TWICE. A format-only record's after TEXT
  // never moves (it equals its before by construction); only the after_html
  // does. bumpRev must extend the applied-after history when the MARKUP moves,
  // or replay's branch three has nothing to compare against and flags a false
  // collision on the reviewer's own third formatting revision.
  const v1 = fixtures.formatOnly();
  const v2 = record.bumpRev(v1, { after_html: "<p>This part <em>matters</em>.</p>" });
  const v3 = record.bumpRev(v2, { after_html: "<p><strong>This part matters</strong>.</p>" });

  const priors = record.priorAfters(v3, record.FIELD.AFTER_HTML);
  assert.ok(
    priors.indexOf("<p>This part <em>matters</em>.</p>") !== -1,
    "the earlier formatting revision must be in the applied-after history for branch three"
  );

  // The page holds v2's markup (an earlier revision landed). Replay must read
  // branch three and re-apply v3, not flag a collision on the reviewer.
  const page = pageOf([{ text: "Before it." }, { html: "This part <em>matters</em>." }, { text: "After it." }]);
  const anchoredItem = anchored(v3, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.EARLIER_REVISION, "branch three, not branch four");
  assert.equal(replay.counters.regionsConflicted, 0, "no false conflict on the reviewer's own change");
  assert.equal(replay.counters.regionsEarlierRevision, 1);
  assert.equal(replay.counters.regionsWritten, 1, "the current revision is what lands");
});

test("a delete is idempotent by absence: the block gone is applied, the block back is re-applied", () => {
  const item = fixtures.deletion();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const first = runOne(anchoredItem, page.root);
  assert.equal(first.result.branch, replay.BRANCH.REAPPLY);
  assert.equal(page.root.children.length, 2, "the block is gone");
  assert.equal(replay.counters.regionsWritten, 1);

  // The page put it back. Re-applied, once, and then left alone.
  const second = runOne(anchoredItem, page.root);
  assert.equal(second.result.branch, replay.BRANCH.ALREADY_APPLIED);
  assert.equal(replay.counters.regionsWritten, 0, "absence is applied; nothing to write");
});

// ---------------------------------------------------------------------------
// Ranked test 14: a lost anchor, both shapes
// ---------------------------------------------------------------------------

test("a deleted target and duplicate matches get truthful distinct failures, and neither writes", () => {
  const item = fixtures.edit();

  // Zero: this fixture genuinely removes the original node. Even here replay
  // can prove only that matching failed, not that no similar visible element
  // exists elsewhere in a real page.
  const gonePage = pageOf(["Before it.", item.before, "After it."]);
  const goneItem = anchored(item, gonePage.blocks[1], gonePage.root);
  gonePage.blocks[1].remove();
  const gone = runOne(goneItem, gonePage.root);

  assert.equal(gone.result.lost, true);
  assert.equal(replay.counters.regionsLost, 1);
  assert.equal(replay.counters.regionsWritten, 0);
  assert.equal(replay.counters.passes, 1, "the pass still ran and still counted");
  assert.equal(gone.result.item.region.lost.code, "ANCHOR_NO_TEXT_MATCH", "the record carries the predicate's reason");
  assert.equal(gone.cards.badges[item.id][0].canonical_code, "ANCHOR_NO_TEXT_MATCH");
  assert.doesNotMatch(gone.cards.badges[item.id][0].message, /gone|does not exist|not on this page/i);

  // Two: the page grew a duplicate of the region, with the same context on both
  // sides, so context cannot break the tie either.
  const twinPage = pageOf(["Context before.", item.before, "Context after."]);
  const twinItem = anchored(item, twinPage.blocks[1], twinPage.root);
  ["Context before.", item.before, "Context after."].forEach(function (text) {
    const node = el("p", { text: text });
    node.parentElement = twinPage.root;
    twinPage.root.children.push(node);
  });
  const twin = runOne(twinItem, twinPage.root);

  assert.equal(twin.result.lost, true, "two matches fails closed exactly like zero");
  assert.equal(replay.counters.regionsLost, 1);
  assert.equal(replay.counters.regionsWritten, 0);
  assert.equal(twinPage.blocks[1].textContent, item.before, "nothing moved");
  assert.equal(twinPage.root.children[4].textContent, item.before, "and the twin was not written either");
  assert.match(twin.result.item.region.lost.reason, /more than one place/);
  assert.equal(twin.result.item.region.lost.code, "ANCHOR_AMBIGUOUS");
  assert.equal(twin.cards.badges[item.id][0].canonical_code, "ANCHOR_AMBIGUOUS");
  assert.match(twin.cards.badges[item.id][0].message, /more than one place/i);
  assert.doesNotMatch(twin.cards.badges[item.id][0].message, /gone|does not exist|not on this page/i);
});

test("a visible structurally similar wireframe element is not described as deleted, and reattachment clears it", () => {
  const item = fixtures.edit();
  const page = pageOf([
    "Before it.",
    { text: item.before, attrs: { "data-review-region": "wireframe-card" } },
    "After it."
  ]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const cards = fakeCards();
  const persisted = [];
  const context = {
    root: page.root,
    items: [anchoredItem],
    cards: cards,
    persist: function (record_) {
      persisted.push(record_);
    }
  };

  const original = page.blocks[1].textContent;
  page.blocks[1].textContent = "The same wireframe card with revised button copy.";
  replay.resetCounters();
  replay.runPass(replay.REASON.MUTATION, context);

  assert.equal(anchoredItem.region.lost.code, "ANCHOR_STRUCTURE_ONLY");
  assert.equal(cards.badges[item.id][0].canonical_code, "ANCHOR_STRUCTURE_ONLY");
  assert.match(cards.badges[item.id][0].message, /structurally similar place is still present/i);
  assert.doesNotMatch(cards.badges[item.id][0].message, /gone|does not exist|not on this page/i);

  page.blocks[1].textContent = original;
  replay.runPass(replay.REASON.MUTATION, context);

  assert.equal(anchoredItem.region.lost, null, "the record clears when the safe match returns");
  assert.deepEqual(cards.badges[item.id], [], "every anchor badge code clears on reattachment");
  assert.equal(replay.counters.regionsLostCleared, 1);
  assert.equal(persisted.length, 2, "both the classified failure and its clear are durable");
});

test("a handled item is never stamped or badged lost: its fix was expected to change that passage", () => {
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  // The agent rewrote the passage this item points at, and the reply folded.
  anchoredItem[record.FIELD.STATE] = record.STATE.HANDLED;
  page.blocks[1].remove();

  const persisted = [];
  const first = runOne(anchoredItem, page.root, {
    persist: function (record_) {
      persisted.push(record_);
    }
  });

  assert.equal(first.result.lost, false, "a passage the fix rewrote is not lost feedback");
  assert.equal(replay.counters.regionsLost, 0);
  assert.equal(anchoredItem.region.lost, null, "nothing is stamped on the record");
  assert.deepEqual(first.cards.badges[item.id], undefined, "and nothing lands on the card beside the reply");
  assert.equal(persisted.length, 0);

  // A later pass, on a page that still does not hold the old words, says the
  // same thing: the reviewer cannot be told the fix failed once per pass.
  const second = runOne(anchoredItem, page.root);
  assert.equal(second.result.lost, false);
  assert.equal(anchoredItem.region.lost, null);
  assert.deepEqual(second.cards.badges[item.id], undefined);

  // Reopened, it is ordinary outstanding work again, and this pass judges the
  // anchor from scratch: a region that really is gone is stamped lost.
  anchoredItem[record.FIELD.STATE] = record.STATE.READY;
  const reopened = runOne(anchoredItem, page.root);
  assert.equal(reopened.result.lost, true);
  assert.equal(anchoredItem.region.lost.code, "ANCHOR_NO_TEXT_MATCH");
  assert.equal(reopened.cards.badges[item.id][0].canonical_code, "ANCHOR_NO_TEXT_MATCH");
});

// ---------------------------------------------------------------------------
// The property that makes the rest safe
// ---------------------------------------------------------------------------

test("an agent rewriting one region leaves every other outstanding record untouched", () => {
  const items = fixtures.manyEdits(4);
  const page = pageOf(
    items.map(function (item) {
      return item.before;
    })
  );
  const anchoredItems = items.map(function (item, i) {
    return anchored(item, page.blocks[i], page.root);
  });
  const before = JSON.stringify(anchoredItems);

  // The agent rewrote the source under region 2 while the records stood. The
  // region is still recognizably itself, and it is neither version of the edit.
  const rewritten = items[1].before + " The agent added this sentence.";
  page.blocks[1].textContent = rewritten;

  replay.resetCounters();
  const cards = fakeCards();
  const summary = replay.runPass(replay.REASON.REMOUNT, {
    root: page.root,
    items: anchoredItems,
    cards: cards
  });

  assert.equal(replay.counters.regionsConflicted, 1, "exactly the one the agent touched");
  assert.equal(replay.counters.regionsWritten, 3, "the other three re-applied");
  assert.equal(page.blocks[1].textContent, rewritten, "R5: the collision writes nothing");
  assert.equal(summary.results.length, 4);

  // Byte-identical and unchanged in state, every one but the collision.
  const after = JSON.parse(JSON.stringify(anchoredItems));
  JSON.parse(before).forEach(function (item, i) {
    if (i === 1) return;
    assert.deepEqual(after[i], item, "record " + i + " must be byte-identical");
  });
});

test("the post-commit seam: protection lifts, replay runs on the element 2B hands it", () => {
  // 2B calls replay the moment protection lifts, with the block the reviewer
  // was in. A change the page tried to make while it was protected surfaces
  // here as branch four rather than being silently swallowed.
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const theirs = "The page swapped this paragraph out while the reviewer was in it.";
  page.blocks[1].textContent = theirs;

  replay.resetCounters();
  const cards = fakeCards();
  const outcome = replay.applyRecord(anchoredItem, {
    root: page.root,
    element: page.blocks[1],
    cards: cards
  });

  assert.equal(outcome.branch, replay.BRANCH.CONTENT_CHANGED);
  assert.equal(replay.counters.regionsConflicted, 1);
  assert.equal(replay.counters.regionsWritten, 0);
  assert.equal(page.blocks[1].textContent, theirs, "nothing was swallowed and nothing was written");
  assert.equal(replay.conflictFor(item.id).yours, item.after);
  assert.equal(replay.conflictFor(item.id).theirs, theirs);
});

test("replay never writes into a protected region", () => {
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root, {
    protect: {
      isProtected: function (node) {
        return node === page.blocks[1];
      }
    }
  });

  assert.equal(ran.result.branch, null);
  assert.equal(replay.counters.regionsSkippedProtected, 1);
  assert.equal(replay.counters.regionsWritten, 0);
  assert.equal(page.blocks[1].textContent, item.before, "the reviewer is in there");
});

test("every DOM write happens inside the write epoch, so replay does not retrigger replay", () => {
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const epoch = require("../../src/browser/review-layer/editing/write-epoch.ts");

  const seen = [];
  const original = page.blocks[1];
  const spy = Object.create(original);
  // BOTH write properties. An edit whose record carries the block's markup is
  // written as markup, so a spy on textContent alone would watch a property
  // replay never touches and report no writes at all.
  Object.defineProperty(spy, "textContent", {
    get: function () {
      return original.textContent;
    },
    set: function (value) {
      seen.push(epoch.isWriting());
      original.textContent = value;
    }
  });
  Object.defineProperty(spy, "innerHTML", {
    get: function () {
      return original.innerHTML;
    },
    set: function (value) {
      seen.push(epoch.isWriting());
      original.innerHTML = value;
    }
  });

  replay.applyRecord(anchoredItem, { root: page.root, element: spy, cards: fakeCards() });
  assert.deepEqual(seen, [true], "the write must be inside epoch.write");
});

// ---------------------------------------------------------------------------
// The lost state ENDS: reported live on 2026-08-17
// ---------------------------------------------------------------------------
//
// A comment card confidently said its target was gone over content the reviewer
// could see. The record was clean (review.json
// carried no lost flag), so the loss had already ended; only the card had not
// heard. These two tests are the two halves of that: a verdict reached while
// the page is still drawing itself is not surfaced at all, and a verdict that
// was surfaced is taken back the moment a pass finds the passage again.

test("a lost card and a lost stamp both end when a later pass finds the passage again", () => {
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const cards = fakeCards();
  const written = [];
  const context = {
    root: page.root,
    items: [anchoredItem],
    cards: cards,
    persist: function (record_) {
      written.push(record_);
    }
  };

  replay.resetCounters();
  replay.noteSettling(0);

  // The page rewrote the block, so the anchor binds to nothing.
  const original = page.blocks[1].textContent;
  page.blocks[1].textContent = "Nothing here resembles the region any more.";
  replay.runPass(replay.REASON.MUTATION, context);

  assert.equal(replay.counters.regionsLost, 1);
  assert.equal(anchoredItem.region.lost.code, "ANCHOR_NO_TEXT_MATCH", "the record says why matching failed");
  assert.equal(cards.badges[item.id][0].canonical_code, "ANCHOR_NO_TEXT_MATCH", "and so does the card");
  assert.equal(written.length, 1, "a lost stamp is written down, not left on the cache");

  // The page put it back, which is what a re-render of a section does.
  page.blocks[1].textContent = original;
  replay.runPass(replay.REASON.MUTATION, context);

  assert.equal(anchoredItem.region.lost, null, "the stamp is gone from the record");
  assert.deepEqual(cards.badges[item.id], [], "and the stale matching notice is gone");
  assert.equal(replay.counters.regionsLostCleared, 1);
  assert.equal(written.length, 2, "the clear is written down too, so a remount does not restore it");
});

test("a lost verdict while the page is still drawing itself is deferred, and stands once it settles", () => {
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const cards = fakeCards();
  const context = { root: page.root, items: [anchoredItem], cards: cards };

  replay.resetCounters();
  // What a load or a remount does. The mermaid case: the section this comment
  // is in is replaced by a rendered diagram a few hundred milliseconds later.
  replay.noteSettling(300);
  page.blocks[1].textContent = "A diagram is being rendered over this section.";

  const deferred = replay.runPass(replay.REASON.MUTATION, context).results[0];
  assert.equal(deferred.deferred, true);
  assert.equal(deferred.lost, false, "nothing is claimed about a page that is not finished");
  assert.equal(anchoredItem.region.lost, null, "no stamp on the record");
  assert.equal(cards.badges[item.id], undefined, "and nothing on the card");
  assert.equal(replay.counters.regionsLostDeferred, 1);
  assert.equal(replay.counters.regionsLost, 0);

  // The window closes and the passage is still not there: a real loss, said
  // about a second later than before, never dropped (R20).
  replay.noteSettling(0);
  const lost = replay.runPass(replay.REASON.MUTATION, context).results[0];
  assert.equal(lost.lost, true);
  assert.equal(anchoredItem.region.lost.code, "ANCHOR_NO_TEXT_MATCH");
  assert.equal(cards.badges[item.id][0].canonical_code, "ANCHOR_NO_TEXT_MATCH");
});

test("a load opens the settling window, so the pass a reload schedules does not flag anything", () => {
  replay.noteSettling(0);
  assert.equal(replay.isSettling(), false);
  replay.schedule(replay.REASON.BOOT, { immediate: true });
  assert.equal(replay.isSettling(), true, "boot and remount are the two moments the page redraws");
  replay.noteSettling(0);
});

// ---------------------------------------------------------------------------
// Branch one sees the emphasis, not only the words (2026-09-11)
// ---------------------------------------------------------------------------
//
// The reviewer made a word italic inside a rewrite, the agent carried the words
// into a Markdown source without the emphasis, and the rebuilt page came back
// with the right words in plain type. The text comparison called that
// idempotent and wrote nothing, so the italic was gone for good.

const ITALIC_HTML = "The trainer writes the plan <em>each</em> week.";

function italicEdit() {
  const item = fixtures.edit();
  const next = Object.assign({}, item);
  next[record.FIELD.BEFORE_HTML] = "The trainer writes the plan every week.";
  next[record.FIELD.AFTER_HTML] = ITALIC_HTML;
  return next;
}

test("branch one: the words are there and the italic is not, so the edit is written again", () => {
  const item = italicEdit();
  const page = pageOf(["Before it.", { text: item.after }, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.REAPPLY);
  assert.equal(page.blocks[1].innerHTML, ITALIC_HTML, "the reviewer's italic is back on the page");
  assert.equal(replay.counters.regionsWritten, 1);
  assert.equal(replay.counters.regionsConflicted, 0, "lost emphasis is not a collision");

  // And the write settles: the second pass finds the block already right.
  const cards = fakeCards();
  replay.runPass(replay.REASON.MUTATION, { root: page.root, items: [anchoredItem], cards: cards });
  assert.equal(replay.counters.regionsWritten, 1, "idempotent once the italic is back");
});

test("branch one: the words and the italic both there stays idempotent", () => {
  const item = italicEdit();
  const page = pageOf(["Before it.", { html: ITALIC_HTML }, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  replay.resetCounters();
  const cards = fakeCards();
  const context = { root: page.root, items: [anchoredItem], cards: cards };
  for (let i = 0; i < 3; i += 1) replay.runPass(replay.REASON.MUTATION, context);

  assert.equal(replay.counters.regionsWritten, 0, "nothing to do, three passes running");
  assert.equal(replay.counters.regionsSkippedEqual, 3);
});

test("branch one: emphasis the page added of its own is left alone", () => {
  // The record asks for nothing about emphasis. A page that renders the block
  // with its own <em> is rendering, and writing over it every pass is the fight
  // this tool exists to remove.
  const item = fixtures.edit();
  const page = pageOf(["Before it.", { html: "The trainer writes the plan <em>each</em> week." }, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root);
  assert.equal(ran.result.branch, replay.BRANCH.ALREADY_APPLIED);
  assert.equal(replay.counters.regionsWritten, 0);
});

// ---------------------------------------------------------------------------
// The probable place: the point ladder, for the reviewer only
// ---------------------------------------------------------------------------
//
// The decision under test is "probable or lost", and it is made on the point
// ladder's verdict, not on a threshold this file invents. So the ladder is
// faked here: what these assert is what replay DOES with a verdict, which is
// the half that can be wrong in a way the reviewer sees.

/** A point ladder that always answers with this element, or with nothing. */
function fakePointing(element, via) {
  const asked = [];
  return {
    asked: asked,
    bestGuess: function (ref) {
      asked.push(ref);
      if (!element) return { element: null };
      return { element: element, via: via || "identity", reasons: ["classes", "parents"] };
    }
  };
}

/** A paint surface that records what was painted under which name. */
function fakeHighlights() {
  const painted = {};
  return {
    painted: painted,
    supported: function () {
      return true;
    },
    quotes: {},
    paint: function (id, range, name, quote) {
      this.quotes[id] = quote;
      painted[id] = { range: range, name: name };
      return painted[id];
    },
    clear: function (id) {
      delete painted[id];
      return true;
    }
  };
}

/** Enough of a document for a range over an element. Nothing else is used. */
function fakeDocument() {
  return {
    createRange: function () {
      const range = { node: null };
      range.selectNodeContents = function (node) {
        range.node = node;
      };
      return range;
    }
  };
}

test("a comment whose words are gone points at its probable place, and stays lost for the agent", () => {
  const item = fixtures.comment();
  const page = pageOf(["Before it.", "The trainer writes the plan every week.", "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const highlights = fakeHighlights();
  const cards = fakeCards();
  const context = {
    root: page.root,
    items: [anchoredItem],
    cards: cards,
    document: fakeDocument(),
    highlights: highlights,
    pointing: fakePointing(page.blocks[1], "position")
  };

  replay.resetCounters();
  replay.noteSettling(0);
  // The agent reworded the very sentence the comment was made on, which is the
  // whole point of the comment. Its words are not on the page any more.
  page.blocks[1].textContent = "Every week, the plan is written by the trainer.";

  const outcome = replay.runPass(replay.REASON.MUTATION, context).results[0];

  assert.equal(outcome.wrote, false, "a comment writes nothing, probable or not");
  assert.equal(outcome.lost, true, "the agent is still told this could not be matched");
  assert.ok(anchoredItem.region.lost, "and review.json will say so: the stamp stands");
  assert.equal(replay.counters.regionsProbable, 1);

  assert.equal(highlights.painted[item.id].name, "lahe-comment-probable", "painted weaker, on the page");
  assert.equal(highlights.painted[item.id].range.node, page.blocks[1], "and on the reworded paragraph");
  assert.equal(
    cards.notices[item.id],
    "probable: same place, words changed",
    "the word first, then the short reason the ladder gave"
  );
  assert.equal(replay.locate(item.id, context), page.blocks[1], "so clicking the card goes there too");
});

test("a point ladder with no confident answer leaves the record lost and the page unmarked", () => {
  const item = fixtures.comment();
  const page = pageOf(["Before it.", "The trainer writes the plan every week.", "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const highlights = fakeHighlights();
  const cards = fakeCards();
  const context = {
    root: page.root,
    items: [anchoredItem],
    cards: cards,
    document: fakeDocument(),
    highlights: highlights,
    // Below its own floor, or two candidates inside its own margin. Either way
    // the ladder says nothing, and replay does not second-guess it with a
    // threshold of its own.
    pointing: fakePointing(null)
  };

  replay.resetCounters();
  replay.noteSettling(0);
  page.blocks[1].textContent = "Every week, the plan is written by the trainer.";

  replay.runPass(replay.REASON.MUTATION, context);

  assert.equal(replay.counters.regionsLost, 1);
  assert.equal(replay.counters.regionsProbable, 0);
  assert.equal(highlights.painted[item.id], undefined, "nothing on the page claims to be this comment");
  assert.equal(cards.notices[item.id], undefined, "and nothing on the card says probable");
  assert.equal(replay.locate(item.id, context), null, "there is nowhere honest to jump to");
});

test("an edit is never pointed at a probable place, however sure the ladder is", () => {
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const highlights = fakeHighlights();
  const cards = fakeCards();
  const ladder = fakePointing(page.blocks[1], "identity");
  const context = {
    root: page.root,
    items: [anchoredItem],
    cards: cards,
    document: fakeDocument(),
    highlights: highlights,
    pointing: ladder
  };

  replay.resetCounters();
  replay.noteSettling(0);
  const before = page.blocks[1].textContent;
  page.blocks[1].textContent = "Nothing here resembles the region any more.";

  replay.runPass(replay.REASON.MUTATION, context);

  assert.equal(ladder.asked.length, 0, "the ladder is not even asked for a record that writes");
  assert.equal(replay.counters.regionsProbable, 0);
  assert.equal(replay.counters.regionsWritten, 0, "and nothing was written");
  assert.equal(page.blocks[1].textContent, "Nothing here resembles the region any more.", "the page is untouched");
  assert.notEqual(page.blocks[1].textContent, before);
  assert.equal(highlights.painted[item.id], undefined);
  assert.equal(cards.notices[item.id], undefined);
  assert.ok(anchoredItem.region.lost, "an edit refuses and stays refused");
});

test("a later pass that finds the passage for certain takes the guess back off", () => {
  const item = fixtures.comment();
  const page = pageOf(["Before it.", "The trainer writes the plan every week.", "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const highlights = fakeHighlights();
  const cards = fakeCards();
  const context = {
    root: page.root,
    items: [anchoredItem],
    cards: cards,
    document: fakeDocument(),
    highlights: highlights,
    pointing: fakePointing(page.blocks[1], "identity")
  };

  replay.resetCounters();
  replay.noteSettling(0);
  const original = page.blocks[1].textContent;
  page.blocks[1].textContent = "Every week, the plan is written by the trainer.";
  replay.runPass(replay.REASON.MUTATION, context);
  assert.equal(highlights.painted[item.id].name, "lahe-comment-probable");

  // What the stamp buys: the agent carried data-lahe-id into the source, the
  // page rebuilt, and the write ladder binds without anyone guessing.
  page.blocks[1].textContent = original;
  replay.runPass(replay.REASON.MUTATION, context);

  assert.equal(anchoredItem.region.lost, null, "found for certain, so the lost stamp ends");
  assert.equal(highlights.painted[item.id].name, "lahe-comment", "painted like any other commented passage");
  assert.equal(cards.notices[item.id], null, "and the word probable comes off the card");
  assert.equal(replay.counters.regionsProbableCleared, 1);
});

test("a comment whose element still carries the agent's stamp is found, not guessed", () => {
  const item = fixtures.comment();
  // The stamp is already on the element, which is what a rebuild from a source
  // the agent carried `data-lahe-id` into looks like. (The simulated DOM has no
  // setAttribute, so the mint reads this one rather than writing its own.)
  const page = pageOf([
    "Before it.",
    { text: "The trainer writes the plan every week.", attrs: { "data-lahe-id": "e-stamped" } },
    "After it."
  ]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  assert.equal(anchoredItem.region.ref.stamp, "e-stamped", "the reference carries the id on the element");

  const highlights = fakeHighlights();
  const cards = fakeCards();
  const ladder = fakePointing(page.blocks[2], "identity");
  const context = {
    root: page.root,
    items: [anchoredItem],
    cards: cards,
    document: fakeDocument(),
    highlights: highlights,
    pointing: ladder
  };

  replay.resetCounters();
  replay.noteSettling(0);
  // The agent did what the comment asked: it rewrote the sentence, and it kept
  // the id on the element while doing it.
  page.blocks[1].textContent = "Every week, the plan is written by the trainer.";

  const outcome = replay.runPass(replay.REASON.MUTATION, context).results[0];

  assert.equal(outcome.element, page.blocks[1], "the id says which element, and it is certain");
  assert.equal(anchoredItem.region.lost, null, "so nothing is lost");
  assert.equal(ladder.asked.length, 0, "and nothing is guessed");
  assert.equal(highlights.painted[item.id].name, "lahe-comment", "painted normally");
  assert.equal(cards.notices[item.id], undefined, "with nothing on the card");
});

test("a stamp on an element holding the whole page is a certain place, and the whole page is painted", () => {
  // Ken: "if *I* highlighted the entire page, then that's the highlight." A
  // reviewer who selects the whole page gets a region that is the page's own
  // wrapper, and its stamp on <main>. When the agent changes something on the
  // page, the stamp still says where the comment lives: the whole page. The
  // accidental case (a one-line quote on a page-sized region, from records
  // made before the triple-click fix) is kept off the page by the
  // highlighter's size check, which is why the quote is handed to it.
  const item = fixtures.comment();
  const blocks = [el("p", { text: "Still open" }), el("p", { text: "The next paragraph." }), el("p", { text: "The last one." })];
  const main = el("main", { attrs: { "data-lahe-id": "e-page" }, children: blocks });
  const root = el("body", { children: [main] });
  const anchoredItem = anchored(item, main, root);
  assert.equal(anchoredItem.region.ref.stamp, "e-page");
  const quote = "Still open The next paragraph. The last one.";
  anchoredItem[record.FIELD.CONTEXT] = Object.assign({}, anchoredItem[record.FIELD.CONTEXT], { quote: quote });

  const highlights = fakeHighlights();
  const cards = fakeCards();
  const context = {
    root: root,
    items: [anchoredItem],
    cards: cards,
    document: fakeDocument(),
    highlights: highlights,
    pointing: fakePointing(null)
  };

  replay.resetCounters();
  replay.noteSettling(0);
  blocks[2].textContent = "The last one, edited by the agent.";

  const outcome = replay.runPass(replay.REASON.MUTATION, context).results[0];

  assert.equal(outcome.element, main, "the stamp says the comment lives on the whole page");
  assert.equal(anchoredItem.region.lost, null, "so the record is found, not lost");
  assert.equal(highlights.painted[item.id].range.node, main, "and the whole page is painted");
  assert.equal(highlights.quotes[item.id], quote, "weighed against the reviewer's own words");
});

test("a heading that holds every word on the page is still found by its stamp after a rewrite", () => {
  // Code review of oversized-records: a single block is a passage even when it
  // is the only thing on the page with words (a page of image options).
  const item = fixtures.comment();
  const h1 = el("h1", { text: "Pick a logo", attrs: { "data-lahe-id": "e-heading" } });
  const root = el("body", { children: [h1, el("img", { attrs: { src: "a.png" } }), el("img", { attrs: { src: "b.png" } })] });
  const anchoredItem = anchored(item, h1, root);
  const highlights = fakeHighlights();
  const context = {
    root: root,
    items: [anchoredItem],
    cards: fakeCards(),
    document: fakeDocument(),
    highlights: highlights,
    pointing: fakePointing(null)
  };

  replay.resetCounters();
  replay.noteSettling(0);
  h1.textContent = "Choose one of these logos";

  const outcome = replay.runPass(replay.REASON.MUTATION, context).results[0];
  assert.equal(outcome.element, h1, "the stamp says which element, and it is certain");
  assert.equal(anchoredItem.region.lost, null);
  assert.equal(highlights.painted[item.id].range.node, h1, "and it is painted");
});

test("a stamp on a container far bigger than the reviewer's words is honestly lost, not found and unpainted", () => {
  // A record stored before the triple-click fix: its stamp is on <main> and
  // its quote is one heading. The highlighter would refuse to paint <main> for
  // it (more than twice the quote), so taking the stamp as certain left a card
  // with no highlight, no lost notice, and no probable-place guess. The stamp
  // is not a certain place for these words: the record is lost, and the point
  // ladder gets its turn.
  const item = fixtures.comment();
  const blocks = [el("p", { text: "Still open" }), el("p", { text: "The next paragraph." }), el("p", { text: "The last one." })];
  const main = el("main", { attrs: { "data-lahe-id": "e-main" }, children: blocks });
  const root = el("body", { children: [el("header", { text: "Site header" }), main] });
  const anchoredItem = anchored(item, main, root);
  anchoredItem[record.FIELD.CONTEXT] = Object.assign({}, anchoredItem[record.FIELD.CONTEXT], { quote: "Still open" });
  const highlights = fakeHighlights();
  const ladder = fakePointing(null);
  const context = {
    root: root,
    items: [anchoredItem],
    cards: fakeCards(),
    document: fakeDocument(),
    highlights: highlights,
    pointing: ladder
  };

  replay.resetCounters();
  replay.noteSettling(0);
  blocks[2].textContent = "The last one, edited by the agent.";
  const outcome = replay.runPass(replay.REASON.MUTATION, context).results[0];
  assert.notEqual(outcome.element, main, "<main> is not where a one-line comment lives");
  assert.ok(anchoredItem.region.lost, "so the record says it could not be placed");
  assert.equal(highlights.painted[item.id], undefined, "and nothing is washed");
  assert.ok(ladder.asked.length > 0, "and the point ladder is asked for a probable place");
});

test("a comment on a whole element is not weighed against its old text when the element grows", () => {
  // Re-review of oversized-records: a comment on a whole card saves the card's
  // whole text as its quote. The agent did what was asked ("add detail here")
  // and kept the stamp, so the card is found for certain, and it is now three
  // times the size of that quote. Its paint must not be weighed against it.
  const item = fixtures.comment();
  const card = el("div", {
    attrs: { "data-lahe-id": "e-card", class: "card" },
    children: [el("h3", { text: "Plan" }), el("p", { text: "Short text." })]
  });
  const root = el("body", { children: [el("p", { text: "Before the card." }), card, el("p", { text: "After it." })] });
  const anchoredItem = anchored(item, card, root);
  anchoredItem[record.FIELD.CONTEXT] = Object.assign({}, anchoredItem[record.FIELD.CONTEXT], {
    quote: "Plan Short text.",
    element: "DIV",
    subject: { tag: "div", src: null, alt: null, html: '<div class="card">', near: "After it." }
  });
  const highlights = fakeHighlights();
  const context = {
    root: root,
    items: [anchoredItem],
    cards: fakeCards(),
    document: fakeDocument(),
    highlights: highlights,
    pointing: fakePointing(null)
  };

  replay.resetCounters();
  replay.noteSettling(0);
  card.children[1].textContent = "Much longer text, with the detail the reviewer asked for, and then some more of it.";
  const outcome = replay.runPass(replay.REASON.MUTATION, context).results[0];

  assert.equal(outcome.element, card, "found for certain by its stamp");
  assert.equal(highlights.painted[item.id].range.node, card, "painted");
  assert.equal(highlights.quotes[item.id], null, "and no quote to weigh it against: the quote was the element");
});

test("an edit whose stamp points at different words is still refused", () => {
  const item = fixtures.edit();
  const page = pageOf([
    "Before it.",
    { text: item.before, attrs: { "data-lahe-id": "e-stamped-edit" } },
    "After it."
  ]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const cards = fakeCards();
  const context = {
    root: page.root,
    items: [anchoredItem],
    cards: cards,
    document: fakeDocument(),
    highlights: fakeHighlights(),
    pointing: fakePointing(page.blocks[1], "identity")
  };

  replay.resetCounters();
  replay.noteSettling(0);
  // S2: the id is where it was and the words under it are not the reviewer's.
  // A write may not land on a maybe, whatever the id says.
  page.blocks[1].textContent = "Words nobody in this record has ever seen.";

  replay.runPass(replay.REASON.MUTATION, context);

  assert.equal(replay.counters.regionsWritten, 0);
  assert.equal(page.blocks[1].textContent, "Words nobody in this record has ever seen.");
  assert.ok(anchoredItem.region.lost, "the record says so, and the agent is told");
});

// ---------------------------------------------------------------------------
// What a pass lets go of (the 2026-09-16 memory audit, retention issue 3)
// ---------------------------------------------------------------------------
//
// The element memory is a module-level map, so it outlives every pass and every
// remount. What it must not outlive is the record it is about, or the document
// the node came from.

/**
 * The review's own answer to "is this record still here", which is what the
 * library wires in: a read straight through to the UNSCOPED store, never the
 * page-scoped cache the pass runs over. See index.js's configure.
 */
function reviewHolding(ids) {
  const held = {};
  ids.forEach(function (id) {
    held[id] = true;
  });
  return {
    hasItem: function (id) {
      return held[id] === true;
    },
    drop: function (id) {
      delete held[id];
    }
  };
}

test("a record that leaves the review takes its element memory with it", () => {
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  const review = reviewHolding([item.id]);

  runOne(anchoredItem, page.root, { hasItem: review.hasItem });
  assert.ok(replay.boundIds().indexOf(item.id) !== -1, "the pass bound the record to its block");

  // The reviewer took it back: an undo, a delete, or "take the page's" on a
  // collision. The record is gone from the review, so there is nothing left for
  // the node to be the node OF.
  review.drop(item.id);
  replay.runPass(replay.REASON.MUTATION, {
    root: page.root,
    items: [],
    cards: fakeCards(),
    hasItem: review.hasItem
  });
  assert.equal(replay.boundIds().indexOf(item.id), -1, "and the node is not held after it");
});

// The 2026-08-18 regression, guarded. comments.onChange hands replay the node an
// item was created on the instant the box opens, and the pass's item list is a
// CACHE that does not have that item yet. A pass that reads "not in my list" as
// "gone from the review" deletes the binding, and for an element pick (a chart,
// an image) the binding is the only anchor there is: the next settle marks it
// lost while the reviewer is looking straight at it.
test("a record bound before any pass has seen it keeps its binding", () => {
  const item = fixtures.comment();
  const page = pageOf(["Before it.", "A chart with no words in it.", "After it."]);

  replay.bindElement(item.id, page.blocks[1]);
  // The review holds it (it was written to the store before the event fired);
  // this pass's list does not, because nothing has refreshed the cache yet.
  replay.runPass(replay.REASON.MUTATION, {
    root: page.root,
    items: [],
    cards: fakeCards(),
    hasItem: reviewHolding([item.id]).hasItem
  });

  assert.ok(replay.boundIds().indexOf(item.id) !== -1, "the creation binding survives the pass");
});

// A tab panel, an accordion, a carousel: the page takes a section out of the
// document and puts it back. A record the text matcher can re-find is no worse
// off for losing its binding; an ELEMENT PICK has nothing to re-find with, so
// dropping its binding loses the only place it has.
test("an element pick keeps its binding while its node is out of the document", () => {
  const item = fixtures.comment();
  const page = pageOf(["Before it.", { text: "", attrs: { "data-kind": "chart" } }, "After it."]);
  const ref = anchor.mint({ element: page.blocks[1], root: page.root });
  assert.equal(ref.ok, true);
  assert.equal(ref.probe_kind, anchor.PROBE.ELEMENT, "the fixture is an element pick, with no words to match");
  const picked = Object.assign({}, item);
  picked[record.FIELD.REGION] = { ref: ref, label: "a chart", lost: null };

  replay.bindElement(picked.id, page.blocks[1]);
  page.blocks[1].isConnected = false;
  replay.runPass(replay.REASON.MUTATION, {
    root: page.root,
    items: [picked],
    cards: fakeCards(),
    hasItem: reviewHolding([picked.id]).hasItem
  });

  assert.ok(replay.boundIds().indexOf(picked.id) !== -1, "the only anchor it has is kept");
});

test("a node the page rebuilt is let go, so no dead document tree hangs off the map", () => {
  const item = fixtures.edit();
  const page = pageOf(["Before it.", item.before, "After it."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  runOne(anchoredItem, page.root);
  assert.ok(replay.boundIds().indexOf(item.id) !== -1);

  // What a repaint does to the node it replaces. Every read of the memory
  // already refuses a detached node, so letting it go frees the tree and
  // answers nothing differently.
  page.blocks[1].isConnected = false;
  replay.runPass(replay.REASON.MUTATION, { root: page.root, items: [anchoredItem], cards: fakeCards() });
  assert.equal(replay.boundIds().indexOf(item.id), -1, "the detached node is not kept");
});

// ---------------------------------------------------------------------------
// A split is not a conflict (review r88dec64b8451, 2026-09-22)
// ---------------------------------------------------------------------------
//
// The reviewer typed several paragraphs into one block. The agent wrote them
// into the source as separate paragraphs, and the rebuilt page has one block
// per paragraph. The record's after is on the page, spread over the anchored
// block and the blocks right after it. That is branch one, not branch four.

function splitEdit(before, after) {
  return Object.assign(fixtures.edit(), { before: before, after: after, after_html: null });
}

test("split pass: the page rebuilt one block into three, so nothing is written and nothing conflicts", () => {
  const item = splitEdit("(open, your words go here)", "First paragraph.\n\nSecond paragraph.\n\nThird paragraph.");
  const before = pageOf(["A heading line.", item.before, "The page's next paragraph."]);
  const anchoredItem = anchored(item, before.blocks[1], before.root);
  const page = pageOf([
    "A heading line.",
    "First paragraph.",
    "Second paragraph.",
    "Third paragraph.",
    "The page's next paragraph."
  ]);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.ALREADY_APPLIED);
  assert.equal(ran.result.element, page.blocks[1], "the region is the block that holds the first piece");
  assert.equal(replay.counters.regionsWritten, 0);
  assert.equal(replay.counters.regionsConflicted, 0);
  assert.deepEqual(
    page.blocks.map((b) => b.textContent),
    ["A heading line.", "First paragraph.", "Second paragraph.", "Third paragraph.", "The page's next paragraph."]
  );
  assert.equal(replay.conflictFor(item.id), null);
});

test("split pass: the first block still reads as before and the rest is already there, so nothing is written", () => {
  const item = splitEdit("First paragraph.", "First paragraph.\n\nSecond paragraph.");
  const page = pageOf(["A heading line.", "First paragraph.", "Second paragraph.", "The page's next paragraph."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.ALREADY_APPLIED);
  assert.equal(replay.counters.regionsWritten, 0);
  assert.equal(page.blocks[1].textContent, "First paragraph.");
});

test("split pass: a rebuilt sibling that differs from the reviewer's still conflicts and writes nothing", () => {
  const item = splitEdit("(open, your words go here)", "First paragraph.\n\nSecond paragraph.\n\nThird paragraph.");
  const before = pageOf(["A heading line.", item.before, "The page's next paragraph."]);
  const anchoredItem = anchored(item, before.blocks[1], before.root);
  const page = pageOf([
    "A heading line.",
    "First paragraph.",
    "Second paragraph.",
    "Third paragraph. And the agent's own ending.",
    "The page's next paragraph."
  ]);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.CONTENT_CHANGED);
  assert.equal(replay.counters.regionsWritten, 0);
});

// Review fixes on the split rule (2026-09-22).

test("split review 1: an edit that drops a trailing paragraph is branch two, not a split already applied", () => {
  // A blockquote holding three paragraphs; the reviewer deleted the third. The
  // search binds the blockquote uniquely and it holds the before, so the edit
  // has not landed. A run of the first two inside it must not overrule that.
  const quote = el("blockquote", {
    children: [el("p", { text: "Alpha line." }), el("p", { text: "Beta line." }), el("p", { text: "Gamma line." })]
  });
  const root = el("body", { children: [el("p", { text: "Before it." }), quote, el("p", { text: "After it." })] });
  const item = Object.assign(splitEdit("Alpha line.\n\nBeta line.\n\nGamma line.", "Alpha line.\n\nBeta line."), {
    after_html: "<p>Alpha line.</p><p>Beta line.</p>"
  });
  const anchoredItem = anchored(item, quote, root);

  const ran = runOne(anchoredItem, root);

  assert.equal(ran.result.branch, replay.BRANCH.REAPPLY);
  assert.equal(ran.result.element, quote, "the unique bind stands");
  assert.equal(replay.counters.regionsWritten, 1);
});

test("split review 2: a container holding the before's words as two blocks is not the before", () => {
  const item = splitEdit("One. Two.", "One, rewritten.");
  const div = el("div", { children: [el("p", { text: "One." }), el("p", { text: "Two." })] });
  const root = el("body", { children: [el("p", { text: "Before it." }), div, el("p", { text: "After it." })] });
  const anchoredItem = anchored(item, div, root);

  const ran = runOne(anchoredItem, root);

  assert.equal(ran.result.branch, replay.BRANCH.CONTENT_CHANGED);
  assert.equal(replay.counters.regionsWritten, 0, "the page's two blocks are not flattened into one");
  assert.equal(div.children.length, 2);
});

test("split review 3: the page rebuilt the block into paragraphs while the reviewer held it, and the seam raises nothing", () => {
  const item = splitEdit("(open, your words go here)", "First paragraph.\n\nSecond paragraph.\n\nThird paragraph.");
  const before = pageOf(["A heading line.", item.before, "The page's next paragraph."]);
  const anchoredItem = anchored(item, before.blocks[1], before.root);
  // The rebuild landed around the protected block: the block kept what
  // protection put back, and the page tried to say only the first paragraph in
  // it, with the rest arriving as new siblings.
  const page = pageOf([
    "A heading line.",
    "First paragraph.",
    "Second paragraph.",
    "Third paragraph.",
    "The page's next paragraph."
  ]);

  replay.resetCounters();
  const outcome = replay.applyRecord(anchoredItem, {
    root: page.root,
    element: page.blocks[1],
    cards: fakeCards(),
    commit: { item: item.id, element: page.blocks[1], observed: "First paragraph." }
  });

  assert.notEqual(outcome.branch, replay.BRANCH.CONTENT_CHANGED);
  assert.equal(replay.counters.regionsConflicted, 0);
  assert.equal(replay.conflictFor(item.id), null);
});

test("split review 4: looking for a run inside a container reads each block once and skips blocks without the first piece", () => {
  const fillers = [];
  for (let i = 0; i < 60; i += 1) fillers.push("Filler paragraph number " + i + ".");
  const page = pageOf(fillers.concat(["First paragraph.", "Second paragraph.", "Third paragraph."]));
  const item = splitEdit("(open)", "First paragraph.\n\nSecond paragraph.\n\nThird paragraph.");

  let reads = 0;
  page.blocks.forEach(function (block) {
    const text = block.ownText;
    Object.defineProperty(block, "ownText", {
      get: function () {
        reads += 1;
        return text;
      }
    });
  });
  const found = replay.splitRegion(item, page.root);

  assert.equal(found && found.element, page.blocks[60]);
  assert.deepEqual(found.following, ["Second paragraph.", "Third paragraph."], "the sibling texts come back for the compare");
  assert.ok(reads <= 2 * page.blocks.length + 2, "each block read about once beside the container's own read: " + reads);
});

// ---------------------------------------------------------------------------
// The reviewer's words land on the page once (2026-09-22)
// ---------------------------------------------------------------------------
//
// The report: "multiple agents have now duplicated my written text... they
// just write it again above or below." The page carried the reviewer's
// paragraphs as blocks of its own, the split check just missed, and branch two
// wrote every paragraph of the after into the one anchored block. The words
// then stood twice: merged into that block, and still below it.

test("duplicate: a first paragraph the page is missing is written, and only that", () => {
  // The agent applied the second paragraph and not the first. The first is
  // this record's own block, so it is written; the blocks below are the
  // page's own and are left alone.
  const item = splitEdit("Old first line.", "First paragraph.\n\nSecond paragraph.\n\nThird paragraph.");
  const page = pageOf([
    "A heading line.",
    "Old first line.",
    "Second paragraph.",
    "Third paragraph.",
    "The page's next paragraph."
  ]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.REAPPLY);
  assert.equal(replay.counters.regionsWroteMissingPiece, 1);
  assert.equal(replay.counters.regionsRefusedDuplicate, 0);
  assert.deepEqual(
    page.blocks.map((b) => b.textContent),
    [
      "A heading line.",
      "First paragraph.",
      "Second paragraph.",
      "Third paragraph.",
      "The page's next paragraph."
    ],
    "the missing paragraph landed and nothing else moved"
  );
});

test("duplicate: Keep mine writes only the piece the page is missing", () => {
  // The page rewrote the reviewer's first paragraph and kept the second, so
  // the press has one paragraph to put back. The block below is the page's
  // own and is left alone.
  const item = splitEdit("Before words.", "First paragraph.\n\nSecond paragraph.");
  const page = pageOf(["A heading line.", "The agent's own line.", "Second paragraph.", "The page's own ending."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const first = runOne(anchoredItem, page.root);
  assert.equal(first.result.branch, replay.BRANCH.CONTENT_CHANGED, "the clash is raised");

  replay.configure({ root: page.root, items: [anchoredItem], cards: first.cards, persist: function () {} });
  const answered = replay.resolveConflict(item.id, "keep_mine");

  assert.equal(answered.resolved, true, answered.reason || "");
  assert.deepEqual(
    page.blocks.map((b) => b.textContent),
    ["A heading line.", "First paragraph.", "Second paragraph.", "The page's own ending."],
    "the missing paragraph landed and the press says nothing twice"
  );
  assert.equal(record.acceptedPageTexts(anchoredItem).length > 0, true, "and the record remembers what it answered");
});

test("duplicate: Keep mine that cannot place every paragraph leaves the clash standing", () => {
  // Three paragraphs, and the page carries the first two. Checking only the
  // second would read this as placed, resolve the press, and leave the
  // reviewer with a page that has no third paragraph and a card that says
  // nothing.
  const item = splitEdit("First paragraph.", "First paragraph.\n\nSecond paragraph.\n\nThird paragraph.");
  const page = pageOf(["A heading line.", "First paragraph.", "Second paragraph.", "The page's own ending."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const first = runOne(anchoredItem, page.root);
  assert.equal(first.result.branch, replay.BRANCH.CONTENT_CHANGED, "the clash is raised");

  replay.configure({ root: page.root, items: [anchoredItem], cards: first.cards, persist: function () {} });
  const answered = replay.resolveConflict(item.id, "keep_mine");

  assert.equal(answered.resolved, false, "the press could not place every paragraph");
  assert.equal(first.cards.notices[item.id], replay.KEEP_MINE_PARTIAL_MESSAGE, "and the card says so, plainly");
  assert.notEqual(replay.conflictFor(item.id), null, "the clash is still there to answer");
  assert.deepEqual(
    page.blocks.map((b) => b.textContent),
    ["A heading line.", "First paragraph.", "Second paragraph.", "The page's own ending."],
    "nothing doubled, and no paragraph of the page lost"
  );
});

test("duplicate: Keep mine with four paragraphs and only the last missing still holds the clash", () => {
  const item = splitEdit("One.", "One.\n\nTwo.\n\nThree.\n\nFour.");
  const page = pageOf(["A heading line.", "One.", "Two.", "Three.", "The page's own ending."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const first = runOne(anchoredItem, page.root);
  assert.equal(first.result.branch, replay.BRANCH.CONTENT_CHANGED);

  replay.configure({ root: page.root, items: [anchoredItem], cards: first.cards, persist: function () {} });
  const answered = replay.resolveConflict(item.id, "keep_mine");

  assert.equal(answered.resolved, false, "the fourth paragraph is not on the page");
  assert.equal(first.cards.notices[item.id], replay.KEEP_MINE_PARTIAL_MESSAGE);
  assert.deepEqual(
    page.blocks.map((b) => b.textContent),
    ["A heading line.", "One.", "Two.", "Three.", "The page's own ending."],
    "and the three that are there are each there once"
  );
});

test("duplicate: a write the page's own blocks would double does not happen", () => {
  const item = splitEdit("First paragraph.", "First paragraph.\n\nSecond paragraph.\n\nThird paragraph.");
  // The agent carried the split into the source and polished the last
  // paragraph, so the run misses. The anchored block still reads as the
  // before, which is branch two, and its write would put all three paragraphs
  // here while the page still says the second one in the block below.
  const page = pageOf([
    "A heading line.",
    "First paragraph.",
    "Second paragraph.",
    "Third paragraph, polished.",
    "The page's next paragraph."
  ]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.CONTENT_CHANGED, "the clash is told instead");
  assert.equal(replay.counters.regionsWritten, 0);
  assert.equal(replay.counters.regionsRefusedDuplicate, 1);
  assert.deepEqual(
    page.blocks.map((b) => b.textContent),
    [
      "A heading line.",
      "First paragraph.",
      "Second paragraph.",
      "Third paragraph, polished.",
      "The page's next paragraph."
    ],
    "no paragraph is written twice"
  );
});

// The other half, that a live page which does NOT carry the split still takes
// the reviewer's typed break, is a write, and the simulated DOM here cannot be
// written breaks into. `test/browser/paragraph_break.spec.js` is where it runs.

// ---------------------------------------------------------------------------
// The one paragraph written keeps its formatting
// ---------------------------------------------------------------------------
//
// When the page already carries some of the reviewer's paragraphs, replay
// writes only the one the page is missing. That write used to go in as plain
// text, so the bold, italic and link inside that paragraph were dropped. The
// markup for that one paragraph is now taken from the record's after_html,
// but only when after_html splits into the same paragraphs as the text.

const FORMATTED_FIRST = 'First <strong>bold</strong> <em>italic</em> <a href="https://example.com/x">link</a>.';
const FORMATTED_AFTER = "First bold italic link.\n\nSecond paragraph.\n\nThird paragraph.";

function formattedSplitEdit(before, afterHtml) {
  return Object.assign(splitEdit(before, FORMATTED_AFTER), { after_html: afterHtml });
}

test("formatting: the missing paragraph is written with its bold, italic and link", () => {
  // The shape Enter makes: the first paragraph's words loose in the block,
  // then one <p> per paragraph typed after it.
  const item = formattedSplitEdit(
    "Old first line.",
    FORMATTED_FIRST + "<p>Second paragraph.</p><p>Third paragraph.</p>"
  );
  const page = pageOf(["A heading line.", "Old first line.", "Second paragraph.", "Third paragraph.", "The end."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const ran = runOne(anchoredItem, page.root);

  assert.equal(ran.result.branch, replay.BRANCH.REAPPLY);
  assert.equal(replay.counters.regionsWroteMissingPiece, 1);
  assert.equal(page.blocks[1].innerHTML, FORMATTED_FIRST, "the paragraph carries all three formats");
  assert.deepEqual(
    page.blocks.map((b) => b.textContent),
    ["A heading line.", "First bold italic link.", "Second paragraph.", "Third paragraph.", "The end."],
    "and nothing is doubled"
  );

  // The write settles: the next pass reads the split as applied.
  replay.runPass(replay.REASON.MUTATION, { root: page.root, items: [anchoredItem], cards: fakeCards() });
  assert.equal(replay.counters.regionsWritten, 1, "idempotent once the paragraph is back");
});

test("formatting: one <p> per paragraph, or <br> breaks, split the same way", () => {
  const shapes = [
    "<p>" + FORMATTED_FIRST + "</p><p>Second paragraph.</p><p>Third paragraph.</p>",
    FORMATTED_FIRST + "<br><br>Second paragraph.<br><br>Third paragraph."
  ];
  shapes.forEach(function (html) {
    const item = formattedSplitEdit("Old first line.", html);
    const page = pageOf(["Old first line.", "Second paragraph.", "Third paragraph."]);
    const anchoredItem = anchored(item, page.blocks[0], page.root);
    runOne(anchoredItem, page.root);
    assert.equal(page.blocks[0].innerHTML, FORMATTED_FIRST, "split from: " + html);
  });
});

test("formatting: markup that does not split into the same paragraphs falls back to plain text", () => {
  const cases = [
    // A paragraph nested inside the first one's emphasis: the top level has
    // two pieces, not three.
    "<strong>First bold italic link.<p>Second paragraph.</p></strong><p>Third paragraph.</p>",
    // Markup whose words are not the record's words any more.
    FORMATTED_FIRST.replace("First", "Earlier") + "<p>Second paragraph.</p><p>Third paragraph.</p>",
    // A paragraph the text has and the markup does not.
    FORMATTED_FIRST + "<p>Second paragraph.</p>",
    // The first paragraph sits in a wrapper, so its share of the markup is a
    // block of its own: a bullet or a heading written inside the paragraph.
    "<ul><li>First bold italic link.</li></ul><p>Second paragraph.</p><p>Third paragraph.</p>",
    "<blockquote><h2>First bold italic link.</h2></blockquote><p>Second paragraph.</p><p>Third paragraph.</p>"
  ];
  cases.forEach(function (html) {
    const item = formattedSplitEdit("Old first line.", html);
    const page = pageOf(["Old first line.", "Second paragraph.", "Third paragraph."]);
    const anchoredItem = anchored(item, page.blocks[0], page.root);
    runOne(anchoredItem, page.root);
    assert.equal(page.blocks[0].textContent, "First bold italic link.", "the words land: " + html);
    assert.equal(page.blocks[0].innerHTML, "First bold italic link.", "as plain text, never guessed markup: " + html);
    assert.equal(page.blocks[1].textContent, "Second paragraph.");
  });
});

test("formatting: Keep mine writes the missing paragraph with its formatting too", () => {
  const item = formattedSplitEdit(
    "Before words.",
    FORMATTED_FIRST + "<p>Second paragraph.</p><p>Third paragraph.</p>"
  );
  const page = pageOf(["A heading line.", "The agent's own line.", "Second paragraph.", "Third paragraph.", "The end."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);

  const first = runOne(anchoredItem, page.root);
  assert.equal(first.result.branch, replay.BRANCH.CONTENT_CHANGED, "the clash is raised");

  replay.configure({ root: page.root, items: [anchoredItem], cards: first.cards, persist: function () {} });
  const answered = replay.resolveConflict(item.id, "keep_mine");

  assert.equal(answered.resolved, true, answered.reason || "");
  assert.equal(page.blocks[1].innerHTML, FORMATTED_FIRST, "the press keeps the bold, italic and link");
  assert.deepEqual(
    page.blocks.map((b) => b.textContent),
    ["A heading line.", "First bold italic link.", "Second paragraph.", "Third paragraph.", "The end."]
  );
});

// ---------------------------------------------------------------------------
// One pass, many records (docs/features/20261112.01_typescript_migration, B5)
// ---------------------------------------------------------------------------

/** The rail, with every call that is not a question counted. */
function countedCards() {
  const cards = fakeCards();
  const calls = [];
  ["setCardNotice", "setCardBadge", "clearCardBadge", "attachCardNode"].forEach(function (name) {
    const real = cards[name];
    cards[name] = function () {
      calls.push(name);
      return real.apply(cards, arguments);
    };
  });
  cards.calls = calls;
  return cards;
}

function settledPass(context) {
  return replay.runPass(replay.REASON.MUTATION, context);
}

/** Runs `run` with the errors a pass throws afterwards caught, in order. */
async function thrownAfterwards(run) {
  const real = global.queueMicrotask;
  const errors = [];
  global.queueMicrotask = function (task) {
    real(function () {
      try {
        task();
      } catch (error) {
        errors.push(error);
      }
    });
  };
  try {
    run();
    await null;
    await null;
  } finally {
    global.queueMicrotask = real;
  }
  return errors;
}

test("one record that fails does not keep the others off the page, and its error is said afterwards, once", async () => {
  const items = fixtures.manyEdits(3);
  const page = pageOf(items.map((item) => item.before));
  const anchoredItems = items.map((item, i) => anchored(item, page.blocks[i], page.root));
  // A lost stamp to take off is what makes the first record save itself.
  anchoredItems[0].region.lost = { code: "ANCHOR_NO_TEXT_MATCH", reason: "gone", at: "2026-10-11T00:00:00.000Z" };
  const context = {
    root: page.root,
    items: anchoredItems,
    cards: fakeCards(),
    persist: function () {
      throw new Error("the store is full");
    }
  };
  replay.resetCounters();
  replay.noteSettling(0);
  let summary;
  const errors = await thrownAfterwards(() => {
    summary = settledPass(context);
  });

  assert.deepEqual(page.blocks.slice(1).map((b) => b.textContent), items.slice(1).map((item) => item.after));
  assert.equal(replay.counters.recordsFailed, 1);
  assert.equal(summary.failed, 1);
  assert.deepEqual(summary.results.map((result) => result.wrote), [false, true, true]);
  assert.deepEqual(errors.map((error) => error.message), ["the store is full"]);

  anchoredItems[0].region.lost = { code: "ANCHOR_NO_TEXT_MATCH", reason: "gone", at: "2026-10-11T00:00:00.000Z" };
  const again = await thrownAfterwards(() => settledPass(context));
  assert.deepEqual(again, [], "the same message is not said at every pass");
});

function wholeSectionGuess() {
  const item = fixtures.comment();
  const words = el("p", { text: "The trainer writes the plan every week." });
  const root = el("body", { children: [el("section", { children: [words, el("p", { text: "The next paragraph." }), el("p", { text: "The last one." })] })] });
  const anchoredItem = anchored(item, words, root);
  anchoredItem[record.FIELD.CONTEXT] = Object.assign({}, anchoredItem[record.FIELD.CONTEXT], { quote: "The trainer writes", subject: null });
  words.textContent = "Rewritten by the agent from the first word to the last.";
  return { item: anchoredItem, root: root, section: root.children[0] };
}

["a list", "a function"].forEach(function (shape) {
  test("a guess on a whole section washes nothing and says so, with the items as " + shape, () => {
    const made = wholeSectionGuess();
    const highlights = fakeHighlights();
    highlights.painted[made.item.id] = { name: "lahe-comment-probable" };
    const cards = fakeCards();
    replay.resetCounters();
    replay.noteSettling(0);
    const context = {
      root: made.root,
      items: shape === "a list" ? [made.item] : () => [made.item],
      cards: cards,
      document: fakeDocument(),
      highlights: highlights,
      pointing: fakePointing(made.section)
    };
    settledPass(context);
    assert.equal(highlights.painted[made.item.id], undefined, "no wash, and an old one is taken off");
    assert.equal(cards.notices[made.item.id], "probable: somewhere in this section, words changed");
    assert.equal(replay.locate(made.item.id, context), made.section, "a click on the card still goes there");
  });
});

/** A MutationObserver a test drives: `changed(change)` is a change of the page. */
function standInObserver() {
  const real = global.MutationObserver;
  const pending = [];
  global.MutationObserver = class {
    observe() {}
    disconnect() {}
    takeRecords() {
      return pending.splice(0);
    }
  };
  return {
    changed: function (change) {
      pending.push(change);
    },
    restore: function () {
      if (real === undefined) delete global.MutationObserver;
      else global.MutationObserver = real;
    }
  };
}

test("a lost comment on an unchanged page is not guessed or said again; one changed text asks again", () => {
  const observer = standInObserver();
  try {
    const page = pageOf(["Before it.", "The trainer writes the plan every week.", "After it."]);
    const item = anchored(fixtures.comment(), page.blocks[1], page.root);
    page.blocks[1].textContent = "Every week, the plan is written by the trainer.";
    const cards = countedCards();
    const ladder = fakePointing(page.blocks[1], "position");
    const highlights = fakeHighlights();
    const context = { root: page.root, items: [item], cards: cards, document: fakeDocument(), highlights: highlights, pointing: ladder };
    replay.noteSettling(0);
    settledPass(context);
    assert.equal(ladder.asked.length, 1);

    cards.calls.length = 0;
    settledPass(context);
    settledPass(context);
    assert.equal(ladder.asked.length, 1, "the same page gives the same guess");
    assert.deepEqual(cards.calls, [], "and the rail hears nothing");

    observer.changed({ type: "attributes", attributeName: "data-lahe-protected", target: page.blocks[0] });
    settledPass(context);
    assert.equal(ladder.asked.length, 1, "an attribute of Lahe's own is not a change");

    observer.changed({ type: "characterData", attributeName: null, target: page.blocks[0] });
    settledPass(context);
    assert.equal(ladder.asked.length, 2);
    assert.deepEqual(cards.calls, [], "the new guess is the same place, so there is still nothing to say");
  } finally {
    replay.cancelQuietPass();
    observer.restore();
  }
});

test("a standing conflict is not said again, and one whose words moved is", () => {
  const page = pageOf(["Before it.", "The trainer writes the plan every week.", "After it."]);
  const item = anchored(Object.assign(fixtures.edit(), { before: "The trainer writes the plan every week." }), page.blocks[1], page.root);
  page.blocks[1].textContent = item.before + " It is reviewed on Sunday.";
  const cards = countedCards();
  const context = { root: page.root, items: [item], cards: cards };
  replay.noteSettling(0);
  settledPass(context);
  assert.deepEqual(cards.calls, ["setCardBadge"]);
  cards.calls.length = 0;
  settledPass(context);
  settledPass(context);
  assert.deepEqual(cards.calls, []);
  assert.deepEqual(replay.conflictIds().filter((id) => id === item.id), [item.id]);

  page.blocks[1].textContent = item.before + " It is reviewed on Monday.";
  settledPass(context);
  assert.match(replay.conflictFor(item.id).theirs, /Monday/);
  assert.match(cards.badges[item.id][0].detail.theirs, /Monday/, "the badge holds what the page says now");
});

test("ten decision groups read the page once, beside the records", () => {
  const groups = [];
  const items = [];
  for (let i = 0; i < 10; i += 1) {
    const name = "group-" + i;
    const group = el("div", {
      attrs: { class: "choice", "data-choice": name },
      children: [el("p", { text: "Question " + i + "?" }), el("button", { text: "Yes", attrs: { value: "yes" } })]
    });
    group.querySelectorAll = () => [group.children[1]];
    [group, group.children[1]].forEach(function (node) {
      node.setAttribute = function (key, value) {
        this.attrs[key] = value;
      };
      node.hasAttribute = function (key) {
        return this.attrs[key] !== undefined;
      };
    });
    groups.push(group);
    const item = fixtures.comment();
    items.push(
      Object.assign(item, {
        kind: record.KIND.CHOICE,
        state: record.STATE.HANDLED,
        choice: { group: name, answer: "yes" }
      })
    );
  }
  const root = el("body", { children: groups });
  // A page with a window: a reading is shared, and kept while nothing changed.
  let readings = 0;
  const children = root.children;
  Object.defineProperty(root, "children", {
    get: function () {
      readings += 1;
      return children;
    }
  });
  root.ownerDocument = {
    defaultView: {
      MutationObserver: class {
        observe() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      }
    }
  };
  settledPass({ root: root, items: items, cards: fakeCards() });
  assert.deepEqual(groups.map((group) => group.attrs["data-lahe-choice-state"]), groups.map(() => "done"));
  assert.deepEqual(groups.map((group) => group.children[1].attrs["data-lahe-pressed"]), groups.map(() => ""));
  assert.ok(readings <= 3, "the root's children were listed " + readings + " times");
});

test("the commit pass reads what the page tried to say: a split that landed raises nothing, another sentence does", () => {
  const item = splitEdit("(open, your words go here)", "First paragraph.\n\nSecond paragraph.");
  const page = pageOf(["A heading line.", item.before, "Second paragraph."]);
  const anchoredItem = anchored(item, page.blocks[1], page.root);
  page.blocks[1].textContent = "First paragraph.";
  const context = { root: page.root, cards: fakeCards() };
  const commit = (html) => ({ item: item.id, element: page.blocks[1], pageSaid: { text: html, html: html } });

  const landed = replay.applyRecord(anchoredItem, Object.assign({ commit: commit("First paragraph.") }, context));
  assert.notEqual(landed.branch, replay.BRANCH.CONTENT_CHANGED);
  const clash = replay.applyRecord(anchoredItem, Object.assign({ commit: commit("The agent's own line.") }, context));
  assert.equal(clash.branch, replay.BRANCH.CONTENT_CHANGED);
  assert.equal(replay.conflictFor(item.id).displaced, true);
  settledPass(Object.assign({ items: [anchoredItem] }, context));
  assert.notEqual(replay.conflictFor(item.id), null, "an ordinary pass does not take it away");
});
