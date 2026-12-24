/*
read-when: Changing anything that runs on a keystroke, a commit or a rail refresh, or when this spec fails. The rule it holds is docs/ongoing/PERFORMANCE.md.
*/

// The standing large-review test.
//
// Real reviews grow: a long-running document collects hundreds of comments,
// and pages carry thousands of elements. Work that is fine on a six-card
// fixture can freeze the page at that size, so this spec runs on a page of
// about 10,000 elements (test/fixtures/large-review.html) holding 362 records:
// 320 done, 42 still open.
//
// It counts work rather than timing it wherever it can, so it does not flake
// on a busy machine: how many cards a keystroke repaints, whether it runs the
// Done tab's full refresh, how many times a refresh repaints the rail-wide
// Send buttons. One timing check stays, at twice the budget, because a count
// cannot see work nobody thought to count.
//
// A new hot path (docs/ongoing/PERFORMANCE.md) gets a case here.

"use strict";

const path = require("node:path");
const { test, expect, startStaticServer, pollPage, placeCaret } = require("../helpers");
const fw = require("./support/free_writing_page");

const REPO_ROOT = path.join(__dirname, "..", "..");
const FIXTURE = "test/fixtures/large-review.html";
const DONE_COMMENTS = 280;
const DONE_EDITS = 40;
// Open comments, made by the real gesture: what a review being worked on holds.
const OPEN_COMMENTS = 40;
const TYPED = "abcdefghij";
const RUN_BLOCKS = 90;
const TYPED_RUN_BLOCKS = 40;
const LONG_RUN_BLOCKS = 300;
// A pass is measured over 300 open records: 250 comments and 50 edits.
const PASS_RECORDS = 300;
const PASS_EDITS = 50;
// The budget is 50 ms per task (PERFORMANCE.md). The spec fails at twice that
// so a loaded machine does not fail it, while a regression like the one that
// cost about 300 ms a keystroke still does.
const LONG_TASK_LIMIT_MS = 100;
// A backstop for the path still over budget (PERFORMANCE.md, open items).
const COMMIT_LIMIT_MS = 500;

function url(pages, review) {
  return pages.urlFor(FIXTURE) + "?review=" + review;
}

async function booted(page) {
  await pollPage(page, () => !!window.__lahe && !!window.__laheEdits, undefined, {
    message: "the real boot on the large page",
    timeout: 60000
  });
}

async function openEdit(page, blockId) {
  await placeCaret(page, { selector: "#" + blockId, offset: 0 });
  await page.keyboard.press("ControlOrMeta+Shift+KeyE");
  await pollPage(
    page,
    (id) => {
      const state = window.__lahe.editState();
      return state.open && state.blockId === id;
    },
    blockId,
    { message: "Cmd-Shift-E to put #" + blockId + " into edit state" }
  );
  const length = await page.evaluate((id) => document.getElementById(id).textContent.length, blockId);
  await placeCaret(page, { selector: "#" + blockId, offset: length });
}

async function commitEdit(page) {
  await page.keyboard.press("Escape");
  await pollPage(page, () => window.__laheEdits.isEditing() === false, undefined, {
    message: "Esc to commit the edit"
  });
}

// One real comment and one real hand edit, then clones of them marked done
// with an agent's reply, written straight to the store. The real boot reads
// them on the reload.
async function seedLargeReview(page, review, pages) {
  await page.goto(url(pages, review));
  await booted(page);

  const commentId = await page.evaluate(() =>
    window.__laheEdits.commentOn("s0p0", "about the plan", "Template comment for the large review.")
  );
  expect(commentId, "a real comment to clone").toBeTruthy();
  await openEdit(page, "s0p1");
  await page.keyboard.type(" Template edit.", { delay: 5 });
  await commitEdit(page);
  const open = await page.evaluate((count) => {
    let made = 0;
    for (let i = 0; i < count; i += 1) {
      const block = "s" + (20 + i * 10) + "p2";
      if (window.__laheEdits.commentOn(block, "about the plan", "Open comment " + i + ".")) made += 1;
    }
    return made;
  }, OPEN_COMMENTS);
  expect(open, "every open comment made through the real comment surface").toBe(OPEN_COMMENTS);

  const total = await page.evaluate(
    ({ commentId, doneComments, doneEdits }) => {
      const items = window.__laheEdits.items();
      const comment = items.find((i) => i.id === commentId);
      const edit = items.find((i) => i.kind === "edit");
      const at = new Date().toISOString();
      const hex = (n) => n.toString(16).padStart(24, "0");
      const done = (template, n, words) => {
        const item = JSON.parse(JSON.stringify(template));
        item.id = "itm_" + hex(n + 1);
        item.state = "handled";
        item.reply = {
          status: "handled",
          agent: "claude",
          reason: null,
          text: "Done. " + words,
          files: ["large.md"],
          at: at
        };
        return item;
      };
      const clones = [];
      for (let i = 0; i < doneComments; i += 1) {
        const c = done(comment, i, "Comment " + i + " handled.");
        c.note = "Comment " + i + " on section " + (i % 500) + ".";
        clones.push(c);
      }
      for (let i = 0; i < doneEdits; i += 1) {
        clones.push(done(edit, doneComments + i, "Edit " + i + " placed."));
      }
      return window.__laheEdits.seed(clones);
    },
    { commentId, doneComments: DONE_COMMENTS, doneEdits: DONE_EDITS }
  );
  expect(total, "every seeded record in the store").toBe(DONE_COMMENTS + DONE_EDITS + OPEN_COMMENTS + 2);

  await page.reload();
  await booted(page);
  await pollPage(
    page,
    (want) => window.__laheEdits.countFor("done") >= want,
    DONE_COMMENTS + DONE_EDITS,
    { message: "the Done tab to hold every done record after the reload", timeout: 60000 }
  );
  // The boot repaints every highlight once the settling window closes. Wait for
  // it, so a typing case measures typing and the load case measures the load.
  await pollPage(page, () => window.__lahe.settled() === true, undefined, {
    message: "the boot's settling repaint to run",
    timeout: 60000
  });
}

// Two animation frames: enough for the browser to deliver the observer
// entries for tasks that already ran.
function twoFrames() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

// Every long task since the page started, from the browser's buffer.
async function longTasksSinceLoad(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const seen = [];
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) seen.push(Math.round(entry.duration));
        });
        observer.observe({ type: "longtask", buffered: true });
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            observer.disconnect();
            resolve(seen);
          })
        );
      })
  );
}

// Wrap what the spec counts. Each wrapper calls the real function; nothing is
// skipped. Long tasks are read from the browser's own observer.
async function startCounting(page) {
  await page.evaluate(() => {
    const counts = { upsert: 0, doneRefresh: 0, sendPaints: 0, longTasks: [] };
    window.__largeCounts = counts;
    const rail = window.__laheEdits.rail;
    const upsert = rail.upsertCard;
    rail.upsertCard = function () {
      counts.upsert += 1;
      return upsert.apply(this, arguments);
    };
    const done = window.__laheEdits.doneTab();
    const refresh = done.refresh;
    done.refresh = function () {
      counts.doneRefresh += 1;
      return refresh.apply(this, arguments);
    };
    for (const root of [Document.prototype, DocumentFragment.prototype, Element.prototype]) {
      const search = root.querySelectorAll;
      root.querySelectorAll = function (selector) {
        if (String(selector).indexOf("[data-lahe-send]") !== -1) counts.sendPaints += 1;
        return search.call(this, selector);
      };
    }
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) counts.longTasks.push(Math.round(entry.duration));
    }).observe({ type: "longtask" });
  });
}

async function resetCounts(page) {
  await page.evaluate(() => {
    const c = window.__largeCounts;
    c.upsert = 0;
    c.doneRefresh = 0;
    c.sendPaints = 0;
    c.longTasks.length = 0;
  });
}

async function readCounts(page) {
  // The quiet replay pass that typing in a block arms runs once the typing
  // stops; it counts as part of the typing. Then let the long task reports land.
  await pollPage(page, () => window.LAHE.replay.quietPassPending() === false, undefined, {
    message: "the quiet replay pass after typing to run"
  });
  await page.evaluate(`(${twoFrames.toString()})()`);
  return page.evaluate(() => JSON.parse(JSON.stringify(window.__largeCounts)));
}

test.describe("a large review stays responsive", () => {
  test.describe.configure({ mode: "serial", timeout: 180000 });

  let pages;

  test.beforeAll(async () => {
    pages = await startStaticServer({ root: REPO_ROOT, label: "large-review" });
  });

  test.afterAll(async () => {
    await pages.close();
  });

  test("the fixture is the size the budget is stated for", async ({ page }) => {
    await page.goto(url(pages, "large-size"));
    await booted(page);
    const elements = await page.evaluate(() => document.getElementById("doc").getElementsByTagName("*").length);
    expect(elements, "elements in the reviewed document").toBeGreaterThanOrEqual(10000);
  });

  test("finding every record again reads the page once, not once per record", async ({ page }) => {
    await seedLargeReview(page, "large-resolve", pages);
    const counted = await page.evaluate(() => {
      const anchor = window.LAHE.anchor;
      const refs = window.__laheEdits
        .items()
        .map((item) => item.region && item.region.ref)
        .filter(Boolean);
      const getAttribute = Element.prototype.getAttribute;
      let calls = 0;
      let bound = 0;
      Element.prototype.getAttribute = function (name) {
        calls += 1;
        return getAttribute.call(this, name);
      };
      // The body, not the document: the root a replay pass works from.
      anchor.withPageReading(document.body, () => {
        for (const ref of refs) if (anchor.resolve(ref, document.body).bound) bound += 1;
      });
      Element.prototype.getAttribute = getAttribute;
      return { calls, bound, records: refs.length, elements: document.getElementsByTagName("*").length };
    });
    expect(counted.records, "stored references").toBeGreaterThan(DONE_COMMENTS);
    expect(counted.bound, "references found again").toBeGreaterThan(DONE_COMMENTS);
    expect(counted.calls, "attributes read").toBeLessThanOrEqual(counted.elements * 12);
  });

  test("a hundred lost records read the page once between them, and a paint adds one range", async ({ page }) => {
    await page.goto(url(pages, "large-guess"));
    await booted(page);
    const counted = await page.evaluate(() => {
      const anchor = window.LAHE.anchor;
      const blocks = Array.from({ length: 100 }, (unused, i) => document.getElementById("s" + i * 5 + "p1"));
      const refs = blocks.map((element) => anchor.mint({ element, root: document.body }));
      blocks.forEach((element, i) => {
        element.textContent = "Rewritten by the agent, number " + i + ".";
      });
      const getAttribute = Element.prototype.getAttribute;
      let calls = 0;
      let guessed = 0;
      Element.prototype.getAttribute = function (name) {
        calls += 1;
        return getAttribute.call(this, name);
      };
      anchor.withPageReading(document.body, () => {
        refs.forEach((ref, i) => {
          if (window.LAHE.pointing.bestGuess(ref, document.body).element === blocks[i]) guessed += 1;
        });
      });
      Element.prototype.getAttribute = getAttribute;

      const add = Highlight.prototype.add;
      let adds = 0;
      Highlight.prototype.add = function (range) {
        adds += 1;
        return add.call(this, range);
      };
      const paragraphs = document.querySelectorAll("#doc p");
      for (let i = 0; i < 300; i += 1) {
        const range = document.createRange();
        range.selectNodeContents(paragraphs[i * 3]);
        window.LAHE.highlight.shared.paint("large_paint_" + i, range);
      }
      Highlight.prototype.add = add;
      return { calls, guessed, adds, elements: document.getElementsByTagName("*").length };
    });
    expect(counted.guessed, "lost records pointed back at their own paragraph").toBe(100);
    expect(counted.calls, "attributes read by 100 guesses").toBeLessThanOrEqual(counted.elements * 16);
    expect(counted.adds, "ranges added by 300 paints").toBe(300);
  });

  test("repainting 300 comments whose words changed reads each record's own block, not the page", async ({ page }) => {
    await page.goto(url(pages, "large-repaint"));
    await booted(page);
    const counted = await page.evaluate(() => {
      const anchor = window.LAHE.anchor;
      const comments = window.__lahe.handle.comments;
      const blocks = Array.from({ length: 300 }, (unused, i) => document.getElementById("s" + i + "p1"));
      const template = window.__laheEdits.commentOn("s400p1", "about the plan", "Template.");
      const made = window.__laheEdits.items().find((item) => item.id === template);
      const ids = blocks.map((element, i) => {
        const item = JSON.parse(JSON.stringify(made));
        item.id = "itm_" + (i + 1).toString(16).padStart(24, "0");
        item.region.ref = anchor.mint({ element, root: document });
        // The words the reviewer selected are not on the page any more.
        item.context.quote = "words the agent has rewritten since, number " + i;
        window.__lahe.store().write("large-repaint", item);
        return item.id;
      });
      const childNodes = Object.getOwnPropertyDescriptor(Node.prototype, "childNodes");
      let nodes = 0;
      Object.defineProperty(Node.prototype, "childNodes", {
        configurable: true,
        get() {
          const list = childNodes.get.call(this);
          nodes += list.length;
          return list;
        }
      });
      // Only the finding is counted: the highlighter's own walk of the range it
      // is handed is its concern.
      const paint = comments.highlights.paint;
      comments.highlights.paint = (id, range) => range;
      let painted = 0;
      // As boot's repaint does it: every record inside one reading of the page.
      anchor.withPageReading(document, () => {
        for (const id of ids) if (comments.repaint(id)) painted += 1;
      });
      Object.defineProperty(Node.prototype, "childNodes", childNodes);
      comments.highlights.paint = paint;
      return { nodes, painted, records: ids.length };
    });
    expect(counted.painted, "comments washed on their own block").toBe(counted.records);
    expect(counted.nodes, "child nodes read by 300 repaints").toBeLessThanOrEqual(counted.records * 10);
  });

  test("a comment over three sections reads the page once", async ({ page }) => {
    await page.goto(url(pages, "large-three"));
    await booted(page);
    const counted = await page.evaluate(() => {
      const range = document.createRange();
      range.setStart(document.querySelector("#s100 h2").firstChild, 0);
      range.setEnd(document.getElementById("s102p3").lastChild, 1);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      const getAttribute = Element.prototype.getAttribute;
      let calls = 0;
      Element.prototype.getAttribute = function (name) {
        calls += 1;
        return getAttribute.call(this, name);
      };
      const box = window.__lahe.handle.comments.commentOnSelection();
      Element.prototype.getAttribute = getAttribute;
      return { calls, opened: !!box, elements: document.getElementsByTagName("*").length };
    });
    expect(counted.opened, "a comment box on the selection").toBe(true);
    // One reading of the page is about one read an element. The old walk asked
    // every text node's ancestors again, about ten times as many.
    expect(counted.calls, "attributes read").toBeLessThanOrEqual(counted.elements * 2);
  });

  test("a drag of twenty selection changes never builds the selected text", async ({ page }) => {
    await page.goto(url(pages, "large-drag"));
    await booted(page);
    const counted = await page.evaluate(async () => {
      const toString = Selection.prototype.toString;
      let calls = 0;
      Selection.prototype.toString = function () {
        calls += 1;
        return toString.call(this);
      };
      const paragraph = document.querySelector("#s100p1");
      paragraph.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, buttons: 1 }));
      const changed = () => new Promise((resolve) => document.addEventListener("selectionchange", resolve, { once: true }));
      for (let i = 1; i <= 20; i += 1) {
        const range = document.createRange();
        range.setStart(document.querySelector("#s100p1").firstChild, 0);
        range.setEnd(document.querySelector("#s" + (100 + i) + "p1").firstChild, 3);
        const heard = changed();
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        await heard;
      }
      const during = calls;
      Selection.prototype.toString = toString;
      paragraph.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      return during;
    });
    expect(counted, "Selection.toString calls during the drag").toBe(0);
  });

  test("loading a large review has no task near the old freeze", async ({ page }) => {
    await seedLargeReview(page, "large-load", pages);
    // The load runs in pieces, each a task of its own (docs/ongoing/PERFORMANCE.md).
    // The longest is the first, which also pays for the page's own first layout:
    // about 65 ms on a quiet machine. The best of three loads, because a machine
    // that is busy with other specs can stretch any one of them. A piece that has
    // grown is long in all three.
    const longest = [];
    for (let load = 0; load < 3; load += 1) {
      if (load > 0) {
        await page.reload();
        await booted(page);
        await pollPage(page, () => window.__lahe.settled() === true, undefined, { message: "the load to end", timeout: 60000 });
      }
      longest.push(Math.max(0, ...(await longTasksSinceLoad(page))));
    }
    expect(Math.min(...longest), "the longest task while the large review loads, ms: " + longest).toBeLessThan(LONG_TASK_LIMIT_MS);
  });

  test("a load draws each card once, in tasks of at most eighty, and its first task draws none", async ({ page }) => {
    await seedLargeReview(page, "large-pieces", pages);
    // The rail is made and the review started in one task, so the counting begins with
    // the rail's own sheet for cards: each card node holds one header.
    await page.addInitScript(() => {
      const pieces = [];
      window.__pieces = pieces;
      const Real = window.MessageChannel;
      window.MessageChannel = class {
        constructor() {
          const real = new Real();
          const mine = { onmessage: null, close: () => real.port1.close() };
          real.port1.onmessage = (event) => {
            const { cardIds } = window.__lahe;
            const before = cardIds().length;
            if (pieces.length === 0) pieces.push({ first: before });
            mine.onmessage(event);
            pieces.push({ drew: cardIds().length - before });
          };
          this.port1 = mine;
          this.port2 = { postMessage: (said) => real.port2.postMessage(said) };
        }
      };
      let made = 0;
      window.__made = () => made;
      const attach = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (name) {
        if (name === "data-card-id") made += 1;
        return attach.apply(this, arguments);
      };
    });
    await page.reload();
    await booted(page);
    await pollPage(page, () => window.__lahe.settled() === true, undefined, { message: "the load and the settling to end", timeout: 60000 });
    const counted = await page.evaluate(() => ({ pieces: window.__pieces, made: window.__made(), cards: window.__lahe.cardIds().length }));
    expect(counted.cards).toBe(DONE_COMMENTS + DONE_EDITS + OPEN_COMMENTS + 2);
    expect(counted.made, "card nodes made for the whole load").toBe(counted.cards);
    expect(counted.pieces[0], "cards from the first task").toEqual({ first: 0 });
    const drew = counted.pieces.slice(1).map((piece) => piece.drew);
    expect(Math.max(...drew), "cards in one task").toBeLessThanOrEqual(80);
    expect(drew.reduce((sum, count) => sum + count, 0)).toBe(counted.cards);
  });

  test("typing in an edit repaints one card, never the Done tab, with no long task", async ({ page }) => {
    await seedLargeReview(page, "large-edit", pages);
    await startCounting(page);

    await openEdit(page, "s7p2");
    // The first keystroke makes the record and draws its card.
    await page.keyboard.type(" ", { delay: 10 });
    await resetCounts(page);

    await page.keyboard.type(TYPED, { delay: 10 });
    await pollPage(page, (want) => document.getElementById("s7p2").textContent.includes(want), TYPED, {
      message: "every typed character on the page"
    });
    const counts = await readCounts(page);

    expect(counts.doneRefresh, "Done refreshes while typing").toBe(0);
    expect(counts.upsert, "card repaints for " + TYPED.length + " keystrokes").toBeLessThanOrEqual(TYPED.length * 2);
    expect(Math.max(0, ...counts.longTasks), "the longest task while typing, ms").toBeLessThan(LONG_TASK_LIMIT_MS);
  });

  test("with Hold on and forty comments queued, ten polls copy no event of the queue", async ({ page }) => {
    await seedLargeReview(page, "large-hold", pages);
    const counts = await page.evaluate(async (open) => {
      const store = window.LAHE.store.createStore({ locks: null });
      const review = "large-hold-queue";
      const answer = { accepted: [], events: [], seq: 1, granted: true };
      const copies = { count: 0 };
      const sync = window.LAHE.sync.createSync({
        review,
        token: "t",
        serverOrigin: "http://127.0.0.1:9",
        store: Object.assign({}, store, {
          pendingEvents: (id) => {
            copies.count += 1;
            return store.pendingEvents(id);
          }
        }),
        document: null,
        window: null,
        fetch: async () => ({ ok: true, status: 200, json: async () => answer })
      });
      store.setHeld(review, true);
      const items = window.__laheEdits.items().filter((item) => item.state === "ready").slice(0, open);
      items.forEach((item) => sync.recordItem(item, { immediate: "ready" }));
      await sync.flush();
      const before = copies.count;
      for (let i = 0; i < 10; i += 1) await sync.poll();
      const after = copies.count;
      const { queued, counters } = sync.status();
      sync.stop();
      return { items: items.length, looked: before, copied: after - before, queued, polls: counters.polls, posts: counters.posts };
    }, OPEN_COMMENTS);
    expect(counts.items).toBe(OPEN_COMMENTS);
    expect(counts.queued).toBe(OPEN_COMMENTS);
    expect(counts.polls).toBe(10);
    expect(counts.posts, "held work is not posted").toBe(0);
    expect(counts.looked, "the queue was read once to find that it is held").toBeGreaterThan(0);
    expect(counts.copied, "and by no poll after that").toBe(0);
  });

  test("opening, sending and closing a comment upserts one card each", async ({ page }) => {
    await seedLargeReview(page, "large-one-card", pages);
    await page.evaluate(() => {
      // The Done tab still draws its own cards at each event, so only cards
      // that are not done are counted here.
      window.__upserted = [];
      const rail = window.__laheEdits.rail;
      const upsert = rail.upsertCard;
      rail.upsertCard = function (item) {
        if (item.state !== "handled") window.__upserted.push(item.id);
        return upsert.apply(this, arguments);
      };
    });
    const cardsOf = (run) =>
      page.evaluate((body) => {
        window.__upserted.length = 0;
        new Function(body)();
        return Array.from(new Set(window.__upserted));
      }, run);

    const opened = await cardsOf(
      'window.__laheEdits.openCommentBox("s9p1", "about the plan");' +
        "window.__box = window.__lahe.handle.comments.openBoxes().slice(-1)[0];" +
        'window.__box.type("one more");'
    );
    expect(opened.length, "cards drawn on opening a box").toBe(1);
    expect(await cardsOf("window.__box.markReady();"), "cards drawn on sending").toEqual(opened);
    const closed = await cardsOf("window.__box.close();");
    expect(closed.filter((id) => id !== opened[0]), "other cards drawn on closing").toEqual([]);
  });

  test("a key copies no list of all records, and a sent comment at most four", async ({ page }) => {
    await seedLargeReview(page, "large-lists", pages);
    // Every copy of the whole list is a call of the review's own store.
    await page.evaluate(() => {
      const store = window.__lahe.handle.allStore;
      const read = store.read;
      window.__lists = 0;
      store.read = function () {
        window.__lists += 1;
        return read.apply(this, arguments);
      };
    });
    const listsOf = (run) =>
      page.evaluate((body) => {
        window.__lists = 0;
        new Function(body)();
        return window.__lists;
      }, run);
    await listsOf(
      'window.__laheEdits.openCommentBox("s9p1", "about the plan");' +
        "window.__box = window.__lahe.handle.comments.openBoxes().slice(-1)[0];" +
        'window.__box.type("one");'
    );
    expect(await listsOf('window.__box.type("one more");'), "lists for a key in a comment").toBe(0);
    expect(await listsOf("window.__box.markReady();"), "lists for a comment that is sent").toBeLessThanOrEqual(4);

    await page.evaluate(() => window.__box.close());
    await openEdit(page, "s7p2");
    await page.keyboard.type(" ", { delay: 10 });
    await page.evaluate(() => {
      window.__lists = 0;
      const editing = window.__lahe.handle.editing;
      window.__typed = [];
      editing.onChange((item, event) => {
        if (event === "typed") window.__typed.push(window.__lists);
        window.__lists = 0;
      });
    });
    await page.keyboard.type("a", { delay: 10 });
    await pollPage(page, () => window.__typed.length > 0, undefined, { message: "the key to be saved" });
    expect(await page.evaluate(() => Math.max(...window.__typed)), "lists for a key in an edit").toBe(0);
  });

  test("a refresh of the Active tab and the edit rows with nothing changed calls the rail for no card", async ({ page }) => {
    await seedLargeReview(page, "large-still", pages);
    const counted = await page.evaluate(() => {
      const rail = window.__laheEdits.rail;
      let upserts = 0;
      const upsert = rail.upsertCard;
      rail.upsertCard = function () {
        upserts += 1;
        return upsert.apply(this, arguments);
      };
      const handle = window.__lahe.handle;
      // The first pass draws whatever the boot's own events left behind.
      handle.tab().refresh();
      handle.editsTab().refresh();
      upserts = 0;
      handle.tab().refresh();
      handle.editsTab().refresh();
      return { upserts, open: handle.tab().rowCount(), edits: handle.editsTab().rowCount() };
    });
    expect(counted.open, "open comment rows").toBeGreaterThanOrEqual(OPEN_COMMENTS);
    expect(counted.edits, "edit rows").toBeGreaterThan(DONE_EDITS);
    expect(counted.upserts, "cards drawn by a refresh with nothing changed").toBe(0);
  });

  /** Count every node write, storage write and card drawn while `body` runs in the page, in one task. */
  function workOf(page, body) {
    return page.evaluate((run) => {
      const rail = window.__laheEdits.rail;
      const work = { cards: [], done: [], nodes: 0, stored: 0 };
      const undo = [];
      const count = (owner, name, tell) => {
        const real = owner[name];
        owner[name] = function () {
          tell(arguments[0]);
          return real.apply(this, arguments);
        };
        undo.push(() => {
          owner[name] = real;
        });
      };
      count(rail, "upsertCard", (item) => {
        work.cards.push(item.id);
        if (item.state === "handled") work.done.push(item.id);
      });
      count(Storage.prototype, "setItem", () => (work.stored += 1));
      const node = () => (work.nodes += 1);
      for (const name of ["setAttribute", "removeAttribute"]) count(Element.prototype, name, node);
      for (const name of ["appendChild", "insertBefore", "removeChild"]) count(Node.prototype, name, node);
      const text = Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
      Object.defineProperty(Node.prototype, "textContent", {
        ...text,
        set(words) {
          node();
          text.set.call(this, words);
        }
      });
      try {
        new Function("done", "items", run)(window.__laheEdits.doneTab(), window.__laheEdits.items());
      } finally {
        Object.defineProperty(Node.prototype, "textContent", text);
        for (const back of undo) back();
      }
      return { ...work, cards: Array.from(new Set(work.cards)), done: Array.from(new Set(work.done)) };
    }, body);
  }

  /** The poll's own shape of an answer, for a script run in the page. */
  const AS_EVENT =
    "const asEvent = (item, reply) => ({ event: 'reply.folded', item: item.id, rev: item.rev, ts: reply.at, accepted: true," +
    " state: 'handled', handled_not_on_page: false, reply });";

  test("a refresh of the Done tab with nothing changed writes nothing", async ({ page }) => {
    await seedLargeReview(page, "large-done-still", pages);
    const work = await workOf(page, "done.refresh();");
    expect(work).toEqual({ cards: [], done: [], nodes: 0, stored: 0 });
  });

  test("one answer upserts one card", async ({ page }) => {
    await seedLargeReview(page, "large-one-answer", pages);
    const open = await page.evaluate(() => window.__laheEdits.items().find((item) => item.state === "ready" && item.kind === "comment").id);
    const work = await workOf(
      page,
      AS_EVENT +
        "const item = items.find((one) => one.state === 'ready' && one.kind === 'comment');" +
        "done.applyReplies([asEvent(item, { status: 'handled', agent: 'claude', text: 'Done.', at: new Date().toISOString() })]);"
    );
    expect(work.cards).toEqual([open]);
  });

  test("320 known answers write nothing to storage", async ({ page }) => {
    await seedLargeReview(page, "large-known", pages);
    const answered = "items.filter((one) => one.reply)";
    expect(await page.evaluate(() => window.__laheEdits.items().filter((one) => one.reply).length)).toBe(DONE_COMMENTS + DONE_EDITS);
    const work = await workOf(page, AS_EVENT + "done.applyReplies(" + answered + ".map((one) => asEvent(one, one.reply)));");
    expect(work).toEqual({ cards: [], done: [], nodes: 0, stored: 0 });
  });

  test("a commit upserts no Done card", async ({ page }) => {
    await seedLargeReview(page, "large-commit-done", pages);
    await openEdit(page, "s11p3");
    await page.keyboard.type(" Committed words.", { delay: 5 });
    await page.evaluate(() => {
      window.__doneDrawn = [];
      const rail = window.__laheEdits.rail;
      const upsert = rail.upsertCard;
      rail.upsertCard = function (item) {
        if (item.state === "handled") window.__doneDrawn.push(item.id);
        return upsert.apply(this, arguments);
      };
    });
    await commitEdit(page);
    expect(await page.evaluate(() => window.__doneDrawn)).toEqual([]);
  });

  test("typing in a comment box repaints one card, never the Done tab, with no long task", async ({ page }) => {
    await seedLargeReview(page, "large-comment", pages);
    await startCounting(page);

    const opened = await page.evaluate(() => window.__laheEdits.openCommentBox("s9p1", "about the plan"));
    expect(opened, "a comment box open on s9p1").toBe(true);
    await page.keyboard.type("x", { delay: 10 });
    await resetCounts(page);

    await page.keyboard.type(TYPED, { delay: 10 });
    const counts = await readCounts(page);
    const typed = await page.evaluate(
      (want) => window.__laheEdits.items().some((i) => String(i.note || "").endsWith(want)),
      TYPED
    );
    expect(typed, "the comment's record holds every typed character").toBe(true);

    expect(counts.doneRefresh, "Done refreshes while typing").toBe(0);
    expect(counts.upsert, "card repaints for " + TYPED.length + " keystrokes").toBeLessThanOrEqual(TYPED.length * 2);
    expect(Math.max(0, ...counts.longTasks), "the longest task while typing, ms").toBeLessThan(LONG_TASK_LIMIT_MS);
  });

  test("a comment keystroke runs no stylesheet selector, reads no delivery marks and writes only the one record", async ({ page }) => {
    await seedLargeReview(page, "large-style", pages);
    // The style panel only does work on a page wearing the house style.
    await page.evaluate(() => {
      const style = document.createElement("style");
      style.setAttribute("data-lahe-doc-style", "");
      document.head.appendChild(style);
    });
    const opened = await page.evaluate(() => window.__laheEdits.openCommentBox("s9p1", "about the plan"));
    expect(opened, "a comment box open on s9p1").toBe(true);
    await page.keyboard.type("x", { delay: 10 });
    await page.evaluate(() => {
      const seen = { selectors: [], markReads: 0, writes: [] };
      window.__keystrokeSeen = seen;
      const read = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (String(key).indexOf("lahe.acked.v1:") === 0) seen.markReads += 1;
        return read.call(this, key);
      };
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        seen.writes.push(String(key));
        return write.call(this, key, value);
      };
      for (const name of ["querySelector", "querySelectorAll"]) {
        const query = Document.prototype[name];
        Document.prototype[name] = function (selector) {
          if (/stylesheet|data-lahe-doc-style/.test(String(selector))) seen.selectors.push(String(selector));
          return query.call(this, selector);
        };
      }
    });

    await page.keyboard.type(TYPED, { delay: 10 });
    await page.evaluate(`(${twoFrames.toString()})()`);
    const seen = await page.evaluate(() => window.__keystrokeSeen);
    const id = await page.evaluate(
      (want) => window.__laheEdits.items().find((i) => String(i.note || "").endsWith(want)).id,
      TYPED
    );

    expect(seen.selectors, "stylesheet selectors run while typing").toEqual([]);
    expect(seen.markReads, "delivery marks read while typing").toBe(0);
    const unexpected = seen.writes.filter(
      (key) =>
        !(key.indexOf("lahe.item.v2:large-style:") === 0 && key.endsWith(id)) &&
        !/^lahe\.gen\.v1:/.test(key) &&
        key !== "lahe.outbox.v1:large-style"
    );
    expect(unexpected, "keys written besides the record, the outbox and their stamps").toEqual([]);
    expect(seen.writes.filter((key) => key.indexOf("lahe.item.v2:") === 0).length).toBeGreaterThanOrEqual(TYPED.length);
  });

  test("a long free-written run is not measured whole at a block change or a keystroke, nor read one character at a time", async ({ page }) => {
    await seedLargeReview(page, "large-run", pages);
    await openEdit(page, "s13p2");
    await page.keyboard.press("Enter");
    const paragraph = "The plan for the week, caf\u00e9 to caf\u00e9. ".repeat(20).trim();
    await fw.pasteText(page, Array.from({ length: RUN_BLOCKS }, () => paragraph).join("\n\n"));
    const size = await page.evaluate(() => {
      const counts = { records: 0, characters: 0 };
      window.__runCounts = counts;
      const record = window.LAHE.record;
      const recordBytes = record.recordBytes;
      record.recordBytes = function (item) {
        counts.records += 1;
        return recordBytes(item);
      };
      const codePointAt = String.prototype.codePointAt;
      String.prototype.codePointAt = function (at) {
        counts.characters += 1;
        return codePointAt.call(this, at);
      };
      const item = window.__lahe.handle.store.readItem("large-run", window.__lahe.editState().itemId);
      return { blocks: document.querySelectorAll("#s13p2 ~ p").length, bytes: recordBytes(item), characters: counts.characters };
    });
    expect(size.blocks, "the pasted run is on the page").toBeGreaterThanOrEqual(RUN_BLOCKS);
    expect(size.bytes, "the record is a long one").toBeGreaterThan(RUN_BLOCKS * paragraph.length);
    // A string made for each character is what turned this measurement from a
    // few milliseconds into a freeze on a long run.
    expect(size.characters, "characters read as strings of their own").toBeLessThan(paragraph.length);

    await page.keyboard.press("Enter");
    await page.keyboard.type(TYPED, { delay: 10 });
    await pollPage(page, (want) => document.getElementById("doc").textContent.includes(want), TYPED, {
      message: "every typed character on the page"
    });
    const typing = await page.evaluate(() => window.__runCounts);
    expect(typing.records, "whole-record measurements for Enter and " + TYPED.length + " keystrokes").toBe(0);
    expect(typing.characters, "characters read as strings of their own").toBeLessThan(paragraph.length);
  });

  test("a key in an edit of forty blocks reads the markup of the block it was typed in, and no other", async ({ page }) => {
    await page.goto(url(pages, "large-run-key"));
    await booted(page);
    await openEdit(page, "s13p2");
    await page.keyboard.press("Enter");
    await fw.pasteText(page, Array.from({ length: TYPED_RUN_BLOCKS }, (unused, i) => "New paragraph " + i + ".").join("\n\n"));
    // The first key of a burst copies the whole run into the undo history, once.
    await page.keyboard.type("x", { delay: 10 });
    const pasted = await page.evaluate(() => {
      const caret = window.getSelection().anchorNode;
      const typedIn = (caret.nodeType === 1 ? caret : caret.parentElement).closest("p");
      const run = Array.from(typedIn.parentElement.children).filter((el) => /^New paragraph /.test(el.textContent));
      const read = new Set();
      window.__markupRead = { read, typedIn };
      const markup = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
      Object.defineProperty(Element.prototype, "innerHTML", {
        ...markup,
        get() {
          if (run.includes(this)) read.add(this);
          return markup.get.call(this);
        }
      });
      return run.length;
    });
    expect(pasted, "the pasted blocks on the page").toBe(TYPED_RUN_BLOCKS);

    await page.keyboard.type(TYPED, { delay: 10 });
    await page.evaluate(`(${twoFrames.toString()})()`);
    const seen = await page.evaluate((want) => {
      const { read, typedIn } = window.__markupRead;
      return { typed: typedIn.textContent.includes(want), blocks: read.size, own: read.has(typedIn) };
    }, TYPED);
    expect(seen, "the blocks whose markup " + TYPED.length + " keys read").toEqual({ typed: true, blocks: 1, own: true });
  });

  // An open edit of LONG_RUN_BLOCKS new blocks, with what is asked of them
  // counted. The first and the last are measured to place the frame, and the
  // caret's own block to place the bar, so boxes and styles count the others.
  async function openLongRun(page, review) {
    await page.goto(url(pages, review));
    await booted(page);
    await openEdit(page, "s13p2");
    await page.keyboard.press("Enter");
    await fw.pasteText(page, Array.from({ length: LONG_RUN_BLOCKS }, (unused, i) => "New paragraph " + i + ".").join("\n\n"));
    await page.keyboard.type("x", { delay: 10 });
    const made = await page.evaluate(() => {
      const seen = { markups: 0, boxes: 0, styles: 0, written: new Set() };
      window.__longRun = seen;
      const run = () => window.__lahe.handle.editing.sessionElements().slice(1);
      const caretBlock = () => run().find((block) => block.contains(window.getSelection().focusNode));
      const isRun = (el) => run().includes(el);
      const isOther = (el) => run().slice(1, -1).includes(el) && el !== caretBlock();
      const markup = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
      Object.defineProperty(Element.prototype, "innerHTML", {
        ...markup,
        get() {
          if (isRun(this)) seen.markups += 1;
          return markup.get.call(this);
        }
      });
      const box = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function () {
        if (isOther(this)) seen.boxes += 1;
        return box.call(this);
      };
      const style = window.getComputedStyle;
      window.getComputedStyle = function (el, pseudo) {
        if (isOther(el)) seen.styles += 1;
        return style.call(window, el, pseudo);
      };
      new MutationObserver((changes) => {
        for (const { target } of changes) {
          const block = run().find((each) => each.contains(target));
          if (block) seen.written.add(block);
        }
      }).observe(document.body, { childList: true, characterData: true, subtree: true });
      return run().length;
    });
    expect(made, "the pasted blocks on the page").toBe(LONG_RUN_BLOCKS);
  }

  function longRunCounts(page) {
    return page.evaluate(async (frames) => {
      await new Function("return (" + frames + ")()")();
      const { markups, boxes, styles, written } = window.__longRun;
      return { markups, boxes, styles, written: written.size };
    }, twoFrames.toString());
  }

  test("ten keys in an edit of 300 blocks read ten markups, write one block, and ask for no style or box of a block between", async ({ page }) => {
    await openLongRun(page, "long-run-keys");
    await page.evaluate(() => {
      const blocks = window.__lahe.handle.editing.sessionElements();
      window.getSelection().collapse(blocks[150].firstChild, 3);
    });
    await page.keyboard.type("y", { delay: 10 });
    await page.evaluate(`(${twoFrames.toString()})()`);
    // A key that comes a second after the one before starts a new undo step,
    // and that reads the markup. So one more key goes in the same call as the
    // ten, and the counting starts as it comes up: no pause can fall between.
    await page.evaluate(() => {
      const start = () => {
        Object.assign(window.__longRun, { markups: 0, boxes: 0, styles: 0 });
        window.__longRun.written.clear();
      };
      window.addEventListener("keyup", start, { capture: true, once: true });
    });
    await page.keyboard.type("y" + TYPED, { delay: 10 });
    expect(await longRunCounts(page)).toEqual({ markups: TYPED.length, boxes: 0, styles: 0, written: 1 });
  });

  test("Enter in an edit of 300 blocks reads at most six markups", async ({ page }) => {
    await openLongRun(page, "long-run-enter");
    await page.evaluate(() => {
      window.getSelection().collapse(window.__lahe.handle.editing.sessionElements()[150].firstChild, 3);
    });
    await page.evaluate(`(${twoFrames.toString()})()`);
    await page.evaluate(() => {
      window.__longRun.markups = 0;
    });
    await page.keyboard.press("Enter");
    const { markups } = await longRunCounts(page);
    expect(markups).toBeGreaterThan(0);
    expect(markups).toBeLessThanOrEqual(6);
    expect(await page.evaluate(() => window.__lahe.editState().runTags.length)).toBe(LONG_RUN_BLOCKS + 1);
  });

  test("ten mouse moves with an edit open read at most ten markups each", async ({ page }) => {
    await page.goto(url(pages, "large-hover"));
    await booted(page);
    await openEdit(page, "s13p2");
    await page.evaluate(`(${twoFrames.toString()})()`);
    const points = await page.evaluate(() => {
      const gaps = Array.from(document.querySelectorAll("#doc p, #doc li, #doc h2, #doc h3"))
        .map((block) => block.getBoundingClientRect())
        .filter((box) => box.height > 0 && box.bottom > 40 && box.bottom < window.innerHeight - 40)
        .slice(0, 8)
        .map((box) => ({ x: box.left + 40, y: box.bottom + 2 }));
      const column = document.querySelector("#s13p2").getBoundingClientRect();
      return [...gaps, { x: Math.max(2, column.left - 20), y: 300 }, { x: column.left + 60, y: column.top + 4 }];
    });
    expect(points.length, "places to point at").toBe(10);
    await page.evaluate(() => {
      window.__hover = { markups: 0 };
      const markup = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
      Object.defineProperty(Element.prototype, "innerHTML", {
        ...markup,
        get() {
          window.__hover.markups += 1;
          return markup.get.call(this);
        }
      });
    });
    const read = [];
    let shown = 0;
    for (const point of points) {
      await page.evaluate(() => (window.__hover.markups = 0));
      await page.mouse.move(point.x, point.y);
      await page.evaluate(`(${twoFrames.toString()})()`);
      read.push(await page.evaluate(() => window.__hover.markups));
      if (await page.evaluate(() => window.__lahe.handle.editing.lineInfo() !== null)) shown += 1;
    }
    expect(shown, "moves that drew the line").toBeGreaterThan(0);
    expect(Math.max(...read), "markups read by one move, of " + read.join(" ")).toBeLessThanOrEqual(10);
  });

  test("an edit of 300 blocks where nothing moves reads at most three boxes a frame", async ({ page }) => {
    await openLongRun(page, "long-run-idle");
    await pollPage(page, () => window.LAHE.replay.quietPassPending() === false, undefined, {
      message: "the quiet pass after the paste"
    });
    await page.evaluate(`(${twoFrames.toString()})()`);
    const seen = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const counts = { boxes: 0, styles: 0, frames: 0 };
          for (const prototype of [Element.prototype, Range.prototype]) {
            for (const name of ["getBoundingClientRect", "getClientRects"]) {
              const real = prototype[name];
              prototype[name] = function () {
                counts.boxes += 1;
                return real.call(this);
              };
            }
          }
          const style = window.getComputedStyle;
          window.getComputedStyle = function (el, pseudo) {
            counts.styles += 1;
            return style.call(window, el, pseudo);
          };
          const next = () => {
            counts.frames += 1;
            if (counts.frames < 60) requestAnimationFrame(next);
            else resolve(counts);
          };
          requestAnimationFrame(next);
        })
    );
    expect(seen.boxes, "boxes read in " + seen.frames + " frames").toBeLessThanOrEqual(seen.frames * 3);
    expect(seen.styles, "styles asked for while nothing happens").toBe(0);
  });

  // Records for a pass, made in the page from its own paragraphs. The pass runs
  // on them alone, with no rail, so what is counted is the reading of the page.
  async function preparePass(page, review) {
    await page.goto(url(pages, review));
    await booted(page);
    await page.evaluate(() => {
      const { anchor, record, replay } = window.LAHE;
      // The boot's settling ends here, with its own look at the page, so it is
      // not counted as the pass's.
      replay.noteSettling(0);
      window.__passItem = (blockId, fields) => {
        const element = document.getElementById(blockId);
        const ref = anchor.mint({ element, root: document.body });
        return record.newItem({
          kind: "edit",
          state: "ready",
          page_origin: location.origin,
          page_path: location.pathname,
          before: element.textContent,
          before_html: element.innerHTML,
          region: { ...record.emptyRegion(), ref },
          ...fields
        });
      };
      window.__passOver = (items) =>
        replay.runPass("manual", { root: document.body, items, cards: null, persist: null, hasItem: null, onPass: null });
    });
  }

  test("fifty edits put back onto a rebuilt page read its words once, not once for each edit", async ({ page }) => {
    await preparePass(page, "large-put-back");
    const counted = await page.evaluate(() => {
      const main = document.getElementById("doc");
      const pristine = main.innerHTML;
      const items = Array.from({ length: 50 }, (unused, i) =>
        window.__passItem("s" + i * 10 + "p1", { after: "Reworded paragraph number " + i + ".", after_html: "Reworded paragraph number " + i + "." })
      );
      main.innerHTML = pristine;
      let texts = 0;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) texts += 1;
      const data = Object.getOwnPropertyDescriptor(CharacterData.prototype, "data");
      let reads = 0;
      Object.defineProperty(CharacterData.prototype, "data", {
        ...data,
        get() {
          reads += 1;
          return data.get.call(this);
        }
      });
      const summary = window.__passOver(items);
      Object.defineProperty(CharacterData.prototype, "data", data);
      return { reads, texts, wrote: summary.wrote };
    });
    expect(counted.wrote, "edits put back").toBe(50);
    // Each text of the page once, and an edit's own few again when it is
    // compared and after it is written.
    expect(counted.reads, "texts read by the pass, on a page of " + counted.texts).toBeLessThanOrEqual(counted.texts + 50 * 12);
  });

  // Each new wording starts the paragraph below, so it is found there first and
  // the search has to go on to the edited one.
  test("fifty edits to a word the next paragraph starts with find their own place in one reading of the page", async ({ page }) => {
    await preparePass(page, "large-same-word");
    const counted = await page.evaluate(() => {
      const main = document.getElementById("doc");
      const word = (i) => "Warmup" + String(i).padStart(2, "0");
      for (let i = 0; i < 50; i += 1) document.getElementById("s" + i * 10 + "p2").textContent = word(i) + " for ten minutes.";
      const pristine = main.innerHTML;
      const items = Array.from({ length: 50 }, (unused, i) => {
        const item = window.__passItem("s" + i * 10 + "p1", { after: word(i), after_html: word(i) });
        item.region.ref.stamp = null;
        return item;
      });
      main.innerHTML = pristine;
      let texts = 0;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) texts += 1;
      const data = Object.getOwnPropertyDescriptor(CharacterData.prototype, "data");
      let reads = 0;
      Object.defineProperty(CharacterData.prototype, "data", {
        ...data,
        get() {
          reads += 1;
          return data.get.call(this);
        }
      });
      const pass = () => {
        reads = 0;
        const { wrote, conflicts, lost } = window.__passOver(items);
        return { reads, wrote, conflicts, lost };
      };
      const first = pass();
      const second = pass();
      document.getElementById("s400p3").textContent = "The page changed a paragraph far from any of them.";
      const third = pass();
      Object.defineProperty(CharacterData.prototype, "data", data);
      return { texts, first, second, third };
    });
    expect(counted.first).toMatchObject({ wrote: 50, conflicts: 0, lost: 0 });
    expect(counted.first.reads, "texts read, on a page of " + counted.texts).toBeLessThanOrEqual(counted.texts + 50 * 12);
    expect(counted.second).toMatchObject({ wrote: 0, conflicts: 0, lost: 0 });
    expect(counted.third).toMatchObject({ wrote: 0, conflicts: 0, lost: 0 });
    expect(counted.third.reads, "texts read after one paragraph changed").toBeLessThanOrEqual(20);
  });

  test("twenty runs already in place read a few blocks each, never the rest of the page", async ({ page }) => {
    await preparePass(page, "large-runs");
    const counted = await page.evaluate(() => {
      const { record } = window.LAHE;
      const items = Array.from({ length: 20 }, (unused, i) => {
        const id = "s" + (5 + i * 10) + "p1";
        const element = document.getElementById(id);
        const blocks = [{ tag: "p", html: "The new paragraph " + i + " says something of its own." }];
        const built = record.buildRunAfter(element.innerHTML, blocks);
        const item = window.__passItem(id, {
          after: built.after,
          after_html: built.after_html,
          new_blocks: blocks,
          anchor_after_html: element.innerHTML,
          anchor_tag_after: null,
          placement: "after_anchor"
        });
        element.insertAdjacentHTML("afterend", "<p>" + blocks[0].html + "</p>");
        return item;
      });
      const markup = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
      const read = new Set();
      Object.defineProperty(Element.prototype, "innerHTML", {
        ...markup,
        get() {
          read.add(this);
          return markup.get.call(this);
        }
      });
      const summary = window.__passOver(items);
      Object.defineProperty(Element.prototype, "innerHTML", markup);
      return { blocks: read.size, wrote: summary.wrote, applied: summary.results.filter((r) => r.branch === "already_applied").length };
    });
    expect(counted.applied, "runs found in place").toBe(20);
    expect(counted.wrote).toBe(0);
    expect(counted.blocks, "blocks whose markup the pass read").toBeLessThanOrEqual(20 * 10);
  });

  // The head is a letter that stands in nearly every sentence of the page, so
  // finding these again must lean on what stands beside the tail.
  test("twenty splits after one letter are found again from a few blocks each, and read less once found", async ({ page }) => {
    await preparePass(page, "large-splits");
    const counted = await page.evaluate(() => {
      const { record } = window.LAHE;
      const items = Array.from({ length: 20 }, (unused, i) => {
        const id = "s" + (5 + i * 10) + "p1";
        const element = document.getElementById(id);
        const blocks = [{ tag: "p", html: element.textContent, from_anchor: true }];
        const built = record.buildRunAfter("a", blocks);
        const item = window.__passItem(id, {
          after: built.after,
          after_html: built.after_html,
          new_blocks: blocks,
          anchor_after_html: "a",
          anchor_tag_after: null,
          placement: "after_anchor"
        });
        item.region.ref.stamp = null;
        element.removeAttribute("data-lahe-id");
        element.insertAdjacentHTML("afterend", "<p>" + blocks[0].html + "</p>");
        element.textContent = "a";
        return item;
      });
      const markup = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
      let reads = 0;
      Object.defineProperty(Element.prototype, "innerHTML", {
        ...markup,
        get() {
          reads += 1;
          return markup.get.call(this);
        }
      });
      const pass = () => {
        reads = 0;
        const summary = window.__passOver(items);
        return { reads, wrote: summary.wrote, applied: summary.results.filter((r) => r.branch === "already_applied").length };
      };
      const first = pass();
      document.getElementById("s2p2").textContent = "The page changed a paragraph far from any of them.";
      const second = pass();
      Object.defineProperty(Element.prototype, "innerHTML", markup);
      return { first, second };
    });
    expect(counted.first).toMatchObject({ wrote: 0, applied: 20 });
    expect(counted.second).toMatchObject({ wrote: 0, applied: 20 });
    expect(counted.first.reads, "markup read to find them").toBeLessThanOrEqual(20 * 60);
    expect(counted.second.reads, "markup read once they are found").toBeLessThanOrEqual(20 * 30);
  });

  test("twenty lost comments on an unchanged page ask for no guess and repaint no card", async ({ page }) => {
    await page.goto(url(pages, "large-lost"));
    await booted(page);
    const counted = await page.evaluate(() => {
      const blocks = Array.from({ length: 20 }, (unused, i) => "s" + (3 + i * 10) + "p2");
      blocks.forEach((id, i) => window.__laheEdits.commentOn(id, "about the plan", "Lost comment " + i + "."));
      blocks.forEach((id, i) => {
        const old = document.getElementById(id);
        const next = old.cloneNode(false);
        next.removeAttribute("data-lahe-id");
        next.textContent = "Rewritten by the agent, number " + i + ".";
        old.replaceWith(next);
      });
      const { replay, pointing } = window.LAHE;
      const rail = window.__laheEdits.rail;
      const seen = { guesses: 0, rail: 0 };
      replay.configure({
        pointing: {
          bestGuess(ref, root) {
            seen.guesses += 1;
            return pointing.bestGuess(ref, root);
          }
        }
      });
      for (const name of ["setCardBadge", "clearCardBadge", "setCardNotice", "attachCardNode", "upsertCard"]) {
        const real = rail[name];
        rail[name] = function () {
          seen.rail += 1;
          return real.apply(this, arguments);
        };
      }
      replay.noteSettling(0);
      const lost = replay.runPass("manual").lost;
      const first = { ...seen };
      replay.runPass("manual");
      const second = { guesses: seen.guesses - first.guesses, rail: seen.rail - first.rail };
      replay.configure({ pointing: null });
      return { lost, first, second };
    });
    expect(counted.lost, "comments whose words are gone").toBe(20);
    expect(counted.first.guesses, "guesses at the first pass").toBe(20);
    expect(counted.first.rail, "the first pass tells the rail").toBeGreaterThan(0);
    expect(counted.second, "what the second pass asked and said").toEqual({ guesses: 0, rail: 0 });
  });

  // An open review of 300 records on the large page, as the real boot leaves it:
  // every edit back in place, every comment painted, nothing waiting. Each
  // record holds a reference minted from its own paragraph.
  async function openReviewOf300(page, review, records = PASS_RECORDS) {
    await page.goto(url(pages, review));
    await booted(page);
    const made = await page.evaluate(
      ({ comments, edits }) => {
        const { anchor, record } = window.LAHE;
        const template = window.__laheEdits.commentOn("s559p0", "about the plan", "Template.");
        const comment = window.__laheEdits.items().find((item) => item.id === template);
        const refOf = (element) => anchor.mint({ element, root: document });
        const items = [];
        for (let i = 0; i < comments; i += 1) {
          const item = JSON.parse(JSON.stringify(comment));
          item.id = "itm_" + (i + 1).toString(16).padStart(24, "0");
          item.region.ref = refOf(document.getElementById("s" + i + "p1"));
          items.push(item);
        }
        for (let i = 0; i < edits; i += 1) {
          const element = document.getElementById("s" + (300 + i) + "p2");
          const after = "Reworded paragraph number " + i + ".";
          items.push(
            record.newItem({
              kind: "edit",
              state: "ready",
              page_origin: comment.page_origin,
              page_path: comment.page_path,
              before: element.textContent,
              before_html: element.innerHTML,
              after,
              after_html: after,
              region: { ...record.emptyRegion(), ref: refOf(element) }
            })
          );
        }
        return window.__laheEdits.seed(items);
      },
      { comments: records - PASS_EDITS - 1, edits: PASS_EDITS }
    );
    expect(made, "records in the store").toBe(records);
    await page.reload();
    await booted(page);
    await pollPage(page, () => window.__lahe.settled() === true, undefined, {
      message: "the boot's settling repaint to run",
      timeout: 60000
    });
    await page.evaluate(watchReads);
    const first = await page.evaluate(() => window.__reads(() => window.LAHE.replay.runPass("manual")));
    expect(first.pass, "every record found, every edit in place").toEqual({ records, wrote: 0, lost: 0, failed: 0, conflicts: 0 });
  }

  // Counts what a run reads of the reviewed document, which searches it makes
  // over a text as long as a page, and what it writes on the rail. The browser
  // functions are wrapped, never replaced.
  function watchReads() {
    const doc = document.getElementById("doc");
    const contains = Node.prototype.contains;
    const PAGE_SIZED = 20000;
    let seen = null;
    const note = (node, name) => {
      if (!seen || !(node instanceof Node)) return;
      if (node !== document && node !== document.body && !contains.call(doc, node)) return;
      seen.calls += 1;
      seen.kinds[name] = (seen.kinds[name] || 0) + 1;
      const element = node.nodeType === 1 ? node : node.parentElement;
      if (element) seen.elements.add(element);
    };
    const wrapGetter = (owner, name) => {
      const real = Object.getOwnPropertyDescriptor(owner, name);
      Object.defineProperty(owner, name, {
        ...real,
        get() {
          note(this, name);
          return real.get.call(this);
        }
      });
    };
    const wrapCall = (owner, name) => {
      const real = owner[name];
      owner[name] = function (...args) {
        note(this, name);
        return real.apply(this, args);
      };
    };
    for (const name of ["children", "innerHTML", "attributes", "firstElementChild"]) wrapGetter(Element.prototype, name);
    for (const name of ["firstChild", "childNodes", "textContent", "nodeValue"]) wrapGetter(Node.prototype, name);
    wrapGetter(CharacterData.prototype, "data");
    for (const name of ["getAttribute", "hasAttribute", "querySelector", "querySelectorAll", "getElementsByTagName", "matches"]) wrapCall(Element.prototype, name);
    for (const name of ["querySelector", "querySelectorAll", "getElementsByTagName"]) wrapCall(Document.prototype, name);
    for (const name of ["indexOf", "includes"]) {
      const real = String.prototype[name];
      String.prototype[name] = function (...args) {
        if (seen && this.length > PAGE_SIZED) seen.pageSearches += 1;
        return real.apply(this, args);
      };
    }
    const rail = window.__laheEdits.rail;
    for (const name of ["setCardBadge", "clearCardBadge", "setCardNotice", "attachCardNode", "detachCardNode", "upsertCard"]) {
      const real = rail[name];
      rail[name] = function (...args) {
        if (seen) seen.railWrites += 1;
        return real.apply(this, args);
      };
    }
    window.__reads = (run) => {
      const mine = { calls: 0, kinds: {}, elements: new Set(), pageSearches: 0, railWrites: 0 };
      seen = mine;
      let result;
      try {
        result = run();
      } finally {
        seen = null;
      }
      const pass = result && result.results && {
        records: result.results.filter((one) => one.element).length,
        wrote: result.wrote,
        lost: result.lost,
        failed: result.failed,
        conflicts: result.conflicts
      };
      return { ...mine, elements: mine.elements.size, pass, result: typeof result === "string" ? result : null };
    };
  }

  const NOTHING_READ = { calls: 0, kinds: {}, elements: 0, pageSearches: 0, railWrites: 0 };
  // Body and main both hold the whole page. Each is searched up to the text,
  // then on to the end for a second copy.
  const ONE_TEXT_SEARCHED = 4;
  const ALL_IN_PLACE = { records: PASS_RECORDS, wrote: 0, lost: 0, failed: 0, conflicts: 0 };

  test("a pass over 300 records where nothing changed reads no element, searches no text and tells the rail nothing", async ({ page }) => {
    await openReviewOf300(page, "large-same");
    const seen = await page.evaluate(() => window.__reads(() => window.LAHE.replay.runPass("manual")));
    expect(seen).toMatchObject({ ...NOTHING_READ, pass: ALL_IN_PLACE });
  });

  test("a pass reads storage as often over 300 open records as over 100, at most ten times", async ({ page }) => {
    const reads = {};
    for (const records of [100, PASS_RECORDS]) {
      await openReviewOf300(page, "large-storage-" + records, records);
      reads[records] = await page.evaluate(() => {
        const real = Storage.prototype.getItem;
        let count = 0;
        Storage.prototype.getItem = function (key) {
          count += 1;
          return real.call(this, key);
        };
        try {
          document.querySelector("#s400p3 em").textContent = "something new";
          window.LAHE.replay.runPass("manual");
        } finally {
          Storage.prototype.getItem = real;
        }
        return count;
      });
    }
    expect(reads[100]).toBe(reads[PASS_RECORDS]);
    expect(reads[PASS_RECORDS], "storage reads in a pass").toBeLessThanOrEqual(10);
  });

  test("a class or a style that changed on half the page costs a pass nothing", async ({ page }) => {
    await openReviewOf300(page, "large-class");
    const seen = await page.evaluate(() => {
      document.querySelectorAll("#doc section").forEach((section, i) => {
        if (i % 2 === 0) section.setAttribute("class", "seen");
        else section.setAttribute("style", "color: inherit");
      });
      return window.__reads(() => window.LAHE.replay.runPass("manual"));
    });
    expect(seen).toMatchObject({ ...NOTHING_READ, pass: ALL_IN_PLACE });
  });

  test("a pass after one paragraph with no record changed reads that paragraph and what holds it", async ({ page }) => {
    await openReviewOf300(page, "large-one");
    const seen = await page.evaluate(() => {
      document.querySelector("#s400p3 em").textContent = "something new";
      return window.__reads(() => window.LAHE.replay.runPass("manual"));
    });
    expect(seen.pass).toEqual(ALL_IN_PLACE);
    expect(seen.pageSearches, "searches over a text as long as the page").toBe(0);
    expect(seen.railWrites).toBe(0);
    // The paragraph, its three inline elements, the section, main and body.
    expect(seen.elements, "elements read: " + JSON.stringify(seen.kinds)).toBeLessThanOrEqual(8);
  });

  test("a pass after one record's own paragraph was written anew looks for that record only", async ({ page }) => {
    await openReviewOf300(page, "large-own");
    const seen = await page.evaluate(() => {
      const old = document.getElementById("s120p1");
      const next = old.cloneNode(true);
      next.removeAttribute("data-lahe-id");
      old.replaceWith(next);
      return window.__reads(() => window.LAHE.replay.runPass("manual"));
    });
    expect(seen.pass).toEqual(ALL_IN_PLACE);
    expect(seen.pageSearches, "searches over a text as long as the page").toBeLessThanOrEqual(ONE_TEXT_SEARCHED);
    expect(seen.railWrites).toBe(0);
    expect(seen.elements, "elements read: " + JSON.stringify(seen.kinds)).toBeLessThanOrEqual(16);
  });

  test("a new comment on a page already read looks at its own place, not at the page again", async ({ page }) => {
    await openReviewOf300(page, "large-new");
    // The first comment of a load reads the page's headings, once.
    const seen = await page.evaluate(() => {
      window.__laheEdits.openCommentBox("s410p0", "about the plan");
      return window.__reads(() => String(window.__laheEdits.openCommentBox("s411p0", "about the plan")));
    });
    expect(seen.result, "a comment box open on the paragraph").toBe("true");
    const made = await page.evaluate(() => window.__laheEdits.items().map((item) => item.region.ref.path));
    expect(made, "the comment's own place").toContain("body>main:1>section:412>p:1");
    expect(seen.pageSearches, "searches over a text as long as the page").toBeLessThanOrEqual(ONE_TEXT_SEARCHED);
    // The paragraph, what holds it, its neighbours and their inline elements.
    expect(seen.elements, "elements read: " + JSON.stringify(seen.kinds)).toBeLessThanOrEqual(16);
  });

  test("a commit refreshes the rail once per tab, not once per card", async ({ page }) => {
    await seedLargeReview(page, "large-commit", pages);
    await startCounting(page);

    await openEdit(page, "s11p3");
    await page.keyboard.type(" Committed words.", { delay: 5 });
    await resetCounts(page);
    await commitEdit(page);
    const counts = await readCounts(page);

    // Each refresh names every card it holds, which is expected. The Send
    // buttons say the same as before, so nothing looks for them.
    expect(counts.upsert, "a commit does refresh the cards").toBeGreaterThan(0);
    expect(counts.sendPaints, "searches for every Send button in one commit").toBe(0);
    // Over the 50 ms budget still: the Done tab repaints all 320 of its cards
    // on a commit. It took 2.1 s before; about 0.2 s now. A backstop, and an
    // open item in docs/ongoing/PERFORMANCE.md.
    expect(Math.max(0, ...counts.longTasks), "the longest task in the commit, ms").toBeLessThan(COMMIT_LIMIT_MS);
  });

  // Everything the rail's root and storage are asked while `run` works in the
  // page. A call that writes what already stands counts as a write.
  async function railWork(page, run) {
    return page.evaluate((source) => {
      const rail = window.__lahe.rail;
      const store = window.__lahe.handle.allStore;
      const root = rail.tabBody("active").getRootNode();
      const work = { searches: 0, stored: [], held: 0, lists: 0 };
      const undo = [];
      const wrap = (on, name, before) => {
        const real = on[name];
        on[name] = function () {
          before.apply(this, arguments);
          return real.apply(this, arguments);
        };
        undo.push(() => {
          on[name] = real;
        });
      };
      for (const on of [Document.prototype, DocumentFragment.prototype, Element.prototype]) {
        for (const name of ["querySelector", "querySelectorAll"]) wrap(on, name, () => (work.searches += 1));
      }
      wrap(Storage.prototype, "setItem", (key) => work.stored.push(key));
      wrap(store, "pendingEvents", () => (work.held += 1));
      const written = [];
      const wrote = function () {
        const node = this.nodeType === 1 ? this : this.parentElement;
        if (node && node.getRootNode() === root) written.push(node);
      };
      for (const name of ["setAttribute", "removeAttribute", "append", "replaceChildren"]) wrap(Element.prototype, name, wrote);
      for (const name of ["insertBefore", "appendChild", "removeChild"]) wrap(Node.prototype, name, wrote);
      const text = Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
      Object.defineProperty(Node.prototype, "textContent", {
        ...text,
        set(value) {
          wrote.call(this);
          text.set.call(this, value);
        }
      });
      const answer = new Function("rail", "store", "return (" + source + ")(rail, store)")(rail, store);
      Object.defineProperty(Node.prototype, "textContent", text);
      undo.forEach((put) => put());
      const done = written.filter((node) => {
        const card = node.closest("[data-card-id]");
        return card && rail.getCard(card.getAttribute("data-card-id")).pane === "done";
      });
      return { ...work, writes: written.length, doneWrites: done.length, answer };
    }, run.toString());
  }

  test("a refresh of every card with nothing changed writes nothing and searches nothing", async ({ page }) => {
    await seedLargeReview(page, "large-unchanged", pages);
    const work = await railWork(page, (rail) =>
      rail.batchCards(() => {
        const ids = rail.cardIds();
        for (const id of ids) {
          const { item, state } = rail.getCard(id);
          rail.upsertCard({ ...item });
          rail.setCardState(id, state);
        }
        return ids.length;
      })
    );
    expect(work.answer, "cards refreshed").toBeGreaterThan(DONE_COMMENTS);
    expect(work.writes, "writes to the rail").toBe(0);
    expect(work.searches, "selectors run").toBe(0);
    expect(work.stored, "storage written").toEqual([]);
  });

  test("a changed agent answer writes to the cards that wait and to no done card", async ({ page }) => {
    await seedLargeReview(page, "large-answer", pages);
    const work = await railWork(page, (rail) => {
      rail.setStatusLine("stored");
      const long = new Date(Date.now() + 3600000).toISOString();
      const id = rail.cardIds().find((each) => rail.getCard(each).state === "ready");
      const { item } = rail.getCard(id);
      rail.upsertCard({ ...item, updated_at: new Date(Date.now() - 3600000).toISOString() });
      rail.setAgentLiveness({ state: "waiting", listening: true, oldest_unanswered_at: item.updated_at, session_name: long });
      return rail.cardNode(id).getAttribute("data-lahe-late");
    });
    expect(work.answer, "the old open card turned amber").toBe("true");
    expect(work.writes).toBeGreaterThan(0);
    expect(work.doneWrites, "writes to done cards").toBe(0);
  });

  test("while Hold is on, a refresh of every card asks for the queue once", async ({ page }) => {
    await seedLargeReview(page, "large-hold", pages);
    const work = await railWork(page, (rail, store) => {
      store.setHeld("large-hold", true);
      rail.batchCards(() => {
        for (const id of rail.cardIds()) rail.upsertCard({ ...rail.getCard(id).item });
      });
      return rail.isHeld();
    });
    expect(work.answer).toBe(true);
    // The last question is the spec's own isHeld().
    expect(work.held, "looks at the queue").toBe(2);
  });

  test("folding a tab writes storage once, and opening it writes the settings and the read marks once each", async ({ page }) => {
    await seedLargeReview(page, "large-fold", pages);
    const folded = await railWork(page, (rail) => rail.setCardsCollapsed("done", true).length);
    expect(folded.answer, "cards folded").toBeGreaterThanOrEqual(DONE_COMMENTS);
    expect(folded.stored).toEqual(["lahe.ui.v1:large-fold"]);
    const opened = await railWork(page, (rail) => rail.setCardsCollapsed("done", false).length);
    expect(opened.answer).toBe(folded.answer);
    expect(opened.stored.filter((key) => key.indexOf("lahe.ui.v1:") === 0)).toHaveLength(1);
    expect(opened.stored.filter((key) => key.indexOf("lahe.seenreplies.v1:") === 0).length).toBeLessThanOrEqual(1);
  });

  test("collapsing and opening the rail copies only the cards that fit", async ({ page }) => {
    await seedLargeReview(page, "large-morph", pages);
    const copied = await page.evaluate(() => {
      const rail = window.__lahe.rail;
      rail.selectTab("done");
      const root = rail.tabBody("done").getRootNode();
      const read = () => {
        const ghosts = root.querySelectorAll("[data-lahe-ghost]");
        return { ghosts: ghosts.length, cards: ghosts.length ? ghosts[0].querySelectorAll(".card").length : 0 };
      };
      const cards = rail.tabBody("done").querySelectorAll(".card").length;
      rail.collapse(true);
      const closing = read();
      rail.collapse(false);
      const opening = read();
      return { cards, closing, opening };
    });
    expect(copied.cards, "the Done tab is full").toBeGreaterThanOrEqual(DONE_COMMENTS);
    for (const move of [copied.closing, copied.opening]) {
      expect(move.ghosts, "one moving copy at a time").toBe(1);
      expect(move.cards, "the copy shows cards").toBeGreaterThan(0);
      expect(move.cards, "and only those a pane can show").toBeLessThan(40);
    }
  });

  test("while a search is typed, a card that changes is the only one read again", async ({ page }) => {
    await seedLargeReview(page, "large-search", pages);
    const read = await page.evaluate(async () => {
      const rail = window.__lahe.rail;
      rail.selectTab("done");
      rail.setSearch("done", "e");
      let cards = 0;
      const walk = Document.prototype.createTreeWalker;
      Document.prototype.createTreeWalker = function (root) {
        if (root.classList && root.classList.contains("card")) cards += 1;
        return walk.apply(this, arguments);
      };
      const one = rail.tabBody("done").querySelector(".card").getAttribute("data-card-id");
      rail.setCardNotice(one, "one card changed");
      await new Promise((resolve) => requestAnimationFrame(resolve));
      Document.prototype.createTreeWalker = walk;
      const held = rail.tabBody("done").querySelectorAll(".card").length;
      return { cards, held };
    });
    expect(read.held, "the Done tab is full").toBeGreaterThanOrEqual(DONE_COMMENTS);
    expect(read.cards, "cards whose words were read").toBe(1);
  });

  test("a card that changes and moves tab is judged by the search of the tab it is now in", async ({ page }) => {
    await seedLargeReview(page, "large-search-move", pages);
    const hidden = await page.evaluate(async () => {
      const rail = window.__lahe.rail;
      const id = rail.tabBody("done").querySelector(".card").getAttribute("data-card-id");
      rail.setSearch("done", "no card says this");
      rail.setSearch("active", "here now");
      rail.batchCards(() => {
        rail.setCardNotice(id, "here now");
        rail.setCardState(id, "ready");
      });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return rail.tabBody("active").querySelector('[data-card-id="' + id + '"]').getAttribute("data-lahe-search-miss");
    });
    expect(hidden, "it matches the Active search, so it shows").toBe(null);
  });

  test("a commit reads each leaf block's words once and no container's", async ({ page }) => {
    await page.goto(url(pages, "large-commit-scan"));
    await booted(page);
    await openEdit(page, "s11p3");
    await page.keyboard.type(" Committed words.", { delay: 5 });
    await page.evaluate(() => {
      // The textContent reads of each task that a timer or a key begins. A task
      // that reads most of the page is a scan of it.
      const property = Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
      const MOST_OF_THE_PAGE = 2500;
      let read = [];
      window.__scans = [];
      Object.defineProperty(Node.prototype, "textContent", {
        ...property,
        get: function () {
          read.push(this);
          return property.get.call(this);
        }
      });
      const taskOver = (inCommitTask) => {
        if (read.length > MOST_OF_THE_PAGE) {
          window.__scans.push({
            inCommitTask,
            blocks: window.__lahe.handle.reload.stableBlocks().length,
            reads: read.length,
            different: new Set(read).size,
            containers: read.filter((el) => el.querySelector("p, li, div, section, h1, h2, h3")).length
          });
        }
        read = [];
      };
      const later = window.setTimeout;
      window.setTimeout = (run, ...rest) =>
        later.call(
          window,
          (...args) => {
            taskOver(false);
            run(...args);
            taskOver(false);
          },
          ...rest
        );
      window.addEventListener("keydown", () => {
        taskOver(false);
        later.call(window, () => taskOver(true), 0);
      }, { capture: true });
    });
    await commitEdit(page);

    await pollPage(page, () => window.__scans.length > 0, undefined, { message: "the scan the commit owes" });
    const scans = await page.evaluate(() => window.__scans);
    expect(scans.filter((scan) => scan.inCommitTask).length, "scans in the commit's own task").toBe(0);
    for (const scan of scans) {
      expect(scan.blocks, "the leaf blocks of the large page").toBeGreaterThan(2500);
      expect(scan).toEqual({ inCommitTask: false, blocks: scan.blocks, reads: scan.blocks, different: scan.blocks, containers: 0 });
    }
  });

  test("twenty replaceState calls by the page make no remount and no replay pass", async ({ page }) => {
    await seedLargeReview(page, "large-routes", pages);
    const count = () =>
      page.evaluate(() => ({ remounts: window.__lahe.counters.remounts, passes: window.__lahe.counters.replayPasses }));
    const before = await count();
    await page.evaluate(() => {
      for (let i = 0; i < 20; i += 1) history.replaceState({}, "", location.pathname + location.search + "#at-" + i);
    });
    await page.evaluate(twoFrames);
    expect(await count()).toEqual(before);
  });
});
