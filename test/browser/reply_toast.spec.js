/*
read-when: Changing the toast for answers when the rail is closed, or when a flagged answer does not toast.
*/

// The toast: an answer that reaches a reviewer who keeps the rail closed.
//
// Ken works with the rail collapsed, because an open rail covers the page he
// came to review. The cost was real: "I forget to go look for answers and end
// up asking the same questions again." So an answer worth stopping for says so
// on the page, bottom-left, out from under both the rail and the pill.
//
// Everything here is the real thing:
//
//   REAL  the application: 0C's node app, serving its own HTML
//   REAL  the arrival: one script tag, and src/layer/index.js booting off it
//   REAL  the helper, and the per-review token it minted
//   REAL  the agent: `fs.appendFileSync` on replies-<name>.jsonl, nothing else
//   REAL  the click: viewport coordinates the rail itself reports, because the
//         toast is in a closed shadow root and a spec cannot select it
//
// The one seam is the clock: rail.toastDuration shortens the auto-dismiss so a
// test does not sit for ten seconds. The number it replaces is TOAST_MS in
// overlay.js, and nothing else knows it.

"use strict";

const fs = require("node:fs");
const path = require("node:path");

const { test, expect, pollPage, pollUntil, startService, SERVICE_ENTRY } = require("../helpers");
const { startAppServer } = require("../fixtures/app/server");

const REVIEW = "toast-review";
const EPHEMERAL_PORT = ["--port", "0"];
// Short enough that the suite never waits on it, long enough that a poll can
// catch a toast before it goes.
const SHORT_TOAST_MS = 400;

function appendReply(helper, fields) {
  const file = path.join(helper.stateDir, "reviews", REVIEW, "replies-claude.jsonl");
  fs.appendFileSync(file, JSON.stringify(fields) + "\n");
}

function reviewJson(helper) {
  const file = path.join(helper.stateDir, "reviews", REVIEW, "review.json");
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    return null; // caught mid-rename, which the atomic write makes vanishingly rare
  }
}

function projectedItems(projection) {
  if (!projection) return [];
  return projection.pages.reduce((out, page) => out.concat(page.items), []);
}

/** Wait until the helper's review.json holds this many items, and return them. */
function waitForProjected(helper, count) {
  return pollUntil(
    () => {
      const got = reviewJson(helper);
      return got && projectedItems(got).length >= count ? projectedItems(got) : null;
    },
    {
      message: "review.json to hold " + count + " item(s)",
      describe: () => ({ items: projectedItems(reviewJson(helper)).length })
    }
  );
}

async function selectText(page, selector) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }, selector);
}

async function commentOnSelection(page, selector, text) {
  await selectText(page, selector);
  await page.keyboard.press("ControlOrMeta+Shift+KeyC");
  await pollPage(page, () => !!window.__lahe.focusedBoxQuote(), undefined, {
    message: "the comment box to open on the passage"
  });
  await page.keyboard.type(text);
  await page.keyboard.press("ControlOrMeta+Enter");
}

/** The toast lives in a closed root, so the rail says what is on screen. */
function toastState(page) {
  return page.evaluate(() => window.__lahe.rail.toastInfo());
}

function railState(page) {
  return page.evaluate(() => ({
    tab: window.__lahe.rail.currentTab(),
    collapsed: window.__lahe.rail.isCollapsed(),
    focused: window.__lahe.rail.focusedCardId()
  }));
}

/**
 * Wait for a toast to be on screen and to have stopped moving, then hand back
 * what it says.
 *
 * The second half is what makes a click land. A toast slides in from 24px to
 * the right over 200ms, and these tests press it at the coordinates the rail
 * reports, because the toast lives in a closed root and has no selector. Read
 * those coordinates mid-slide and the press lands 24px to the left of where
 * the control ended up: on a slow machine that put the press on the toast's
 * body, which opens the rail, rather than on the X, which dismisses it. So the
 * geometry is polled until two readings agree, and only then is it a place to
 * click.
 */
async function waitForToast(page, message) {
  await pollPage(page, () => window.__lahe.rail.toastInfo().count > 0, undefined, {
    message: message || "a toast to appear"
  });
  let previous = null;
  return pollUntil(
    async () => {
      const info = await toastState(page);
      const geometry = JSON.stringify(info.toasts.map((toast) => [toast.rect, toast.closeRect]));
      const settled = geometry === previous;
      previous = geometry;
      return settled ? info : false;
    },
    { message: "the toasts to finish sliding in, so a press lands where the rail says they are" }
  );
}

async function bootedPage(page, app, helper, token, query) {
  app.useLayer({ review: REVIEW, token: token, helper: helper.url });
  await page.goto(app.urlFor(query || "/?morph=off"));
  await pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, {
    message: "the layer to boot from its script tag"
  });
}

async function startBoth() {
  const app = await startAppServer();
  const helper = await startService({
    entry: SERVICE_ENTRY,
    args: EPHEMERAL_PORT,
    reviews: [REVIEW],
    allowedOrigins: [app.origin]
  });
  return { app, helper, token: helper.tokenFor(REVIEW) };
}

test.describe("the toast: an answer that finds a reviewer with the rail closed", () => {
  test("a flagged answer toasts, and pressing it opens the rail on that card", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);

      // The reviewer puts the rail away and goes back to reading the page,
      // which is the whole situation this exists for.
      await page.evaluate(() => window.__lahe.rail.collapse(true));

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "handled",
        agent: "claude",
        text: "cut it to one sentence, and moved the number to the front",
        user_needs_to_see_reply: true
      });

      const info = await waitForToast(page, "the flagged answer to toast");
      expect(info.count).toBe(1);
      expect(info.toasts[0].label).toBe("claude says");
      expect(info.toasts[0].text).toContain("moved the number to the front");
      expect(info.toasts[0].about, "the words the answer is about").toContain("Nine clients checked in this week");
      expect(info.toasts[0].sticky, "a note is not a question, so it can leave on its own").toBe(false);

      // NO ACCENT STRIPE ON A TOAST. The layer uses a rule down one edge to
      // say "you have not seen this yet." A toast does not need to say it: it
      // slides in, which is a louder signal than any border. Ken, reviewing
      // the sweep: "the pop-up toast should not have it because that's gonna
      // be seen already by virtue of its movement, its animation." So the four
      // edges match, and putting the stripe back turns this red.
      //
      // The toast has no selector of its own (closed root), so the spec walks
      // up from a card node, which the rail does hand out.
      const edges = await page.evaluate((itemId) => {
        const root = window.__lahe.rail.cardNode(itemId).getRootNode();
        const toast = root.querySelector(".toast");
        if (!toast) return null;
        const cs = window.getComputedStyle(toast);
        return {
          left: cs.borderLeftWidth,
          right: cs.borderRightWidth,
          leftColor: cs.borderLeftColor,
          topColor: cs.borderTopColor
        };
      }, item.id);
      expect(edges, "the toast is reachable through the rail's own root").not.toBe(null);
      expect(edges.left, "the left edge is the same weight as the right").toBe(edges.right);
      expect(edges.leftColor, "and the same colour as the top: one border, not a stripe").toBe(
        edges.topColor
      );

      // Pressed at the coordinates the rail itself reports, because a closed
      // root has no selector.
      const rect = info.toasts[0].rect;
      expect(rect.width, "the toast is on screen and has a size").toBeGreaterThan(0);
      await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);

      await pollPage(page, () => window.__lahe.rail.isCollapsed() === false, undefined, {
        message: "the rail to open"
      });
      const rail = await railState(page);
      expect(rail.tab, "on the tab the card is in").toBe("done");
      expect(rail.focused, "with the card itself focused").toBe(item.id);
      expect((await toastState(page)).count, "and the toast has done its job").toBe(0);

      // The reviewer is looking at the answer, so the rail stops counting it.
      await pollPage(page, () => window.__lahe.rail.tabNewCount("done") === 0, undefined, {
        message: "the unread badge to clear, the way it does when a card is seen"
      });
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("a question waits, while a note beside it comes and goes", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "which heading did you mean");
      await commentOnSelection(page, "h1", "tighten this");
      const projected = await waitForProjected(helper, 2);
      const asked = projected.find((i) => i.note === "which heading did you mean");
      const other = projected.find((i) => i.note === "tighten this");

      await page.evaluate((ms) => {
        window.__lahe.rail.collapse(true);
        window.__lahe.rail.toastDuration(ms);
      }, SHORT_TOAST_MS);

      appendReply(helper, {
        item: asked.id,
        rev: asked.rev,
        status: "question",
        agent: "claude",
        text: "the page has two headings. Which one?"
      });
      const question = await waitForToast(page, "the question to toast");
      expect(question.toasts[0].label).toBe("Question");
      expect(question.toasts[0].sticky, "a question stays until it is pressed").toBe(true);
      expect(question.toasts[0].armed, "so it has no clock at all").toBe(false);

      // A second answer arrives, one that DOES time out. When it has gone, a
      // full auto-dismiss window has passed with the question still standing,
      // which is the claim, without the spec waiting on a clock.
      appendReply(helper, {
        item: other.id,
        rev: other.rev,
        status: "handled",
        agent: "claude",
        text: "tightened it",
        user_needs_to_see_reply: true
      });
      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 2, undefined, {
        message: "both toasts to be on screen"
      });
      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 1, undefined, {
        message: "the note to dismiss itself"
      });

      const left = await toastState(page);
      expect(left.toasts[0].label, "the one still standing is the question").toBe("Question");
      expect(left.toasts[0].sticky).toBe(true);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("a routine confirmation lands on its card and says nothing on the page", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);
      await page.evaluate(() => window.__lahe.rail.collapse(true));

      appendReply(helper, { item: item.id, rev: item.rev, status: "handled", agent: "claude" });

      await pollPage(page, (id) => window.__lahe.itemById(id).reply !== null, item.id, {
        message: "the reply to reach the card through the poll loop"
      });
      expect((await toastState(page)).count, "an unflagged confirmation is not an interruption").toBe(0);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("an answer arriving on the tab the reviewer is already looking at does not toast", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);

      // Rail open, on Done, which is where a handled card lands.
      await page.evaluate(() => {
        window.__lahe.rail.collapse(false);
        window.__lahe.rail.selectTab("done");
      });

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "handled",
        agent: "claude",
        text: "cut it to one sentence",
        user_needs_to_see_reply: true
      });

      await pollPage(page, (id) => window.__lahe.itemById(id).reply !== null, item.id, {
        message: "the reply to reach the card through the poll loop"
      });
      expect((await toastState(page)).count, "it is already on screen; a toast would say it twice").toBe(0);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  // --- read is read, and it survives the reload -------------------------------
  //
  // Ken, on an SPA that rebuilds (and so reloads) every few minutes: "this page
  // keeps toasting me telling me there are responses waiting and it appears
  // I've already read them all." Both halves of that are below: an answer read
  // as it lands, and an answer read by opening the rail onto the tab it is
  // already on, which selects no tab and used to write no mark at all.

  test("an answer read as it lands stays read across a reload", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);

      // Rail open, on the tab the handled card lands in: the reviewer is
      // looking straight at it when the answer arrives.
      await page.evaluate(() => {
        window.__lahe.rail.collapse(false);
        window.__lahe.rail.selectTab("done");
      });

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "handled",
        agent: "claude",
        text: "cut it to one sentence",
        user_needs_to_see_reply: true
      });
      await pollPage(page, (id) => window.__lahe.itemById(id).reply !== null, item.id, {
        message: "the reply to fold onto the card in front of the reviewer"
      });
      expect((await toastState(page)).count, "it is on screen, so it does not toast").toBe(0);

      // The agent rebuilds, the page reloads. Nothing new has happened.
      await page.reload();
      await pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, {
        message: "the layer to boot again"
      });
      await pollPage(page, (id) => window.__lahe.itemById(id).reply !== null, item.id, {
        message: "the backlog to be applied again"
      });
      expect((await toastState(page)).count, "an answer already read is not announced again").toBe(0);
      expect(await page.evaluate(() => window.__lahe.handle.doneTab().unseenIds()), "and nothing is unread").toEqual([]);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("opening the rail on the tab it was already on counts as reading it", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);

      // Ken's own working state: the rail put away, sitting on Done.
      await page.evaluate(() => {
        window.__lahe.rail.selectTab("done");
        window.__lahe.rail.collapse(true);
      });

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "handled",
        agent: "claude",
        text: "cut it to one sentence",
        user_needs_to_see_reply: true
      });
      const info = await waitForToast(page, "the answer to toast at a closed rail");
      expect(info.count).toBe(1);

      // He opens the rail with the pill and reads the card. No tab is selected,
      // because it is the tab the rail was already on.
      const pill = await page.evaluate(() => window.__lahe.rail.geometry().pill);
      await page.mouse.click((pill.left + pill.right) / 2, (pill.top + pill.bottom) / 2);
      await pollPage(page, () => window.__lahe.rail.isCollapsed() === false, undefined, {
        message: "the pill to open the rail"
      });
      expect((await railState(page)).tab, "and it opened on the tab it was left on").toBe("done");

      await page.reload();
      await pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, {
        message: "the layer to boot again"
      });
      await pollPage(page, (id) => window.__lahe.itemById(id).reply !== null, item.id, {
        message: "the backlog to be applied again"
      });
      expect((await toastState(page)).count, "he read it, so the reload says nothing").toBe(0);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  // --- the promises to the page underneath ------------------------------------
  //
  // Ken: "we need to be careful of it interacting with and preventing other
  // JavaScript on the page in a website." These two are the halves of that a
  // test can actually check.

  test("the page stays clickable in the toast's own column, everywhere the toast box is not", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);
      await page.evaluate(() => window.__lahe.rail.collapse(true));

      // The page's own click handling, which is the thing that must not be
      // taken away from it. Capture phase, on the document, which is where a
      // real application's delegated handlers usually sit.
      await page.evaluate(() => {
        window.__pageClicks = [];
        document.addEventListener(
          "click",
          (event) => {
            window.__pageClicks.push({ id: event.target.id || "", tag: event.target.tagName });
          },
          true
        );
      });

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "handled",
        agent: "claude",
        text: "cut it to one sentence",
        user_needs_to_see_reply: true
      });
      const info = await waitForToast(page, "the toast to appear top right");

      // Just below the toast box, in the stack's own column. The container is
      // pointer-events:none, so this is page, not tool.
      const rect = info.toasts[0].rect;
      await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height + 8);

      const clicks = await page.evaluate(() => window.__pageClicks);
      expect(clicks.length, "the page's own handler ran").toBe(1);
      expect(clicks[0].id, "and the click reached the page, not the tool's host").not.toBe("lahe-surface-root");
      expect((await toastState(page)).count, "the toast did not take a click that was not on it").toBe(1);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("a toast appearing never takes focus off the page", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);
      await page.evaluate(() => window.__lahe.rail.collapse(true));

      // The reviewer is using the application, with the caret in it.
      await page.evaluate(() => document.querySelector("#log-session").focus());
      const before = await page.evaluate(() => document.activeElement.id);
      expect(before).toBe("log-session");

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "question",
        agent: "claude",
        text: "which heading did you mean?"
      });
      await waitForToast(page, "the question to toast");

      expect(await page.evaluate(() => document.activeElement.id), "focus stayed where the reviewer put it").toBe(
        "log-session"
      );
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  // --- the message, never a count ---------------------------------------------
  //
  // Ken, after a day: "toasts that just say one message is waiting, and then
  // another toast comes up while it's still there and says two messages are
  // waiting. I don't want those. I want the message."

  test("two answers at once are two messages, with their words, and no count", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      await commentOnSelection(page, "h1", "tighten this");
      const projected = await waitForProjected(helper, 2);
      await page.evaluate(() => window.__lahe.rail.collapse(true));

      const said = {};
      projected.forEach((item, index) => {
        said[item.id] = index === 0 ? "cut it to one sentence" : "tightened the heading";
        appendReply(helper, {
          item: item.id,
          rev: item.rev,
          status: "handled",
          agent: "claude",
          text: said[item.id],
          user_needs_to_see_reply: true
        });
      });

      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 2, undefined, {
        message: "one toast for each answer"
      });
      const texts = (await toastState(page)).toasts.map((toast) => toast.text).sort();
      expect(texts).toEqual(["cut it to one sentence", "tightened the heading"].sort());
      texts.forEach((text) => expect(text, "no counts anywhere").not.toContain("waiting"));
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("a toast pushed out from under the pointer still goes by itself once it is back in view", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      const show = (label) => page.evaluate((words) => window.__lahe.rail.showToast({ label: words, text: words }), label);
      const boxes = () => page.evaluate(() => window.__lahe.rail.toastInfo().toasts);
      const oldest = await show("the oldest");
      await show("two");
      await show("three");
      const box = (await boxes()).find((toast) => toast.id === oldest).rect;
      await page.mouse.move(box.x + 20, box.y + box.height / 2);
      await pollPage(page, (id) => window.__lahe.rail.toastInfo().toasts.find((toast) => toast.id === id).paused, oldest, {
        message: "the pointer to hold the oldest toast"
      });

      const newest = await show("four");
      await page.mouse.move(5, 5);
      await page.evaluate((id) => window.__lahe.rail.dismissToast(id), newest);
      await pollPage(page, (id) => window.__lahe.rail.toastInfo().toasts.find((toast) => toast.id === id).armed, oldest, {
        message: "its clock to run again"
      });
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("pressing the X marks that answer read, and the reload says nothing about it", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);
      await page.evaluate(() => window.__lahe.rail.collapse(true));

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "handled",
        agent: "claude",
        text: "cut it to one sentence",
        user_needs_to_see_reply: true
      });
      const info = await waitForToast(page, "the answer to toast");

      // The real close control, at its own coordinates.
      const x = info.toasts[0].closeRect;
      expect(x, "the toast carries a close control").toBeTruthy();
      await page.mouse.click(x.x + x.width / 2, x.y + x.height / 2);
      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 0, undefined, {
        message: "the toast to go"
      });

      expect(await page.evaluate(() => window.__lahe.handle.doneTab().unseenIds()), "read, because he read it").toEqual(
        []
      );
      expect(await page.evaluate(() => window.__lahe.rail.isCollapsed()), "and the rail was not opened").toBe(true);

      await page.reload();
      await pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, {
        message: "the layer to boot again"
      });
      await pollPage(page, (id) => window.__lahe.itemById(id).reply !== null, item.id, {
        message: "the backlog to be applied again"
      });
      expect((await toastState(page)).count, "it never comes back").toBe(0);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("two neglected answers come back as two messages, and still no count", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      await commentOnSelection(page, "h1", "tighten this");
      const projected = await waitForProjected(helper, 2);

      await page.evaluate((ms) => {
        window.__lahe.rail.collapse(true);
        window.__lahe.rail.toastDuration(ms);
        window.__lahe.handle.doneTab().neglectDelay(ms);
      }, SHORT_TOAST_MS);

      const said = ["cut it to one sentence", "tightened the heading"];
      projected.forEach((item, index) => {
        appendReply(helper, {
          item: item.id,
          rev: item.rev,
          status: "handled",
          agent: "claude",
          text: said[index],
          user_needs_to_see_reply: true
        });
      });

      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 2, undefined, {
        message: "both answers to toast"
      });
      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 0, undefined, {
        message: "both to time out unread"
      });

      // Both come back as themselves. Two messages fit in the stack, so there
      // is nothing here a number would do better.
      await pollPage(
        page,
        () => {
          const info = window.__lahe.rail.toastInfo();
          return info.count === 2 && info.toasts.every((toast) => toast.sticky);
        },
        undefined,
        { message: "both neglected answers to come back, sticky" }
      );
      const texts = (await toastState(page)).toasts.map((toast) => toast.text).sort();
      expect(texts).toEqual(said.slice().sort());
      texts.forEach((text) => expect(text, "no counts anywhere").not.toContain("waiting"));
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("a client-side navigation does not re-announce what this page already said", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);
      await page.evaluate(() => window.__lahe.rail.collapse(true));

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "question",
        agent: "claude",
        text: "which heading did you mean?"
      });
      const info = await waitForToast(page, "the question to toast");
      expect(info.count).toBe(1);

      // The rail is torn down and rebuilt, which is what a hash navigation does
      // on the SPA Ken reviews. This is where the counts used to multiply: the
      // summary key was the id set, the set had moved, and the rail's dedupe
      // had never seen that key before.
      await page.evaluate(() => {
        window.__lahe.remount();
        window.__lahe.remount();
        window.__lahe.remount();
      });

      const after = await toastState(page);
      expect(after.count, "three navigations, still one message").toBe(1);
      expect(after.toasts[0].text).toBe("which heading did you mean?");
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("a reload shows a recent unread answer as itself, with its words", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);
      await page.evaluate(() => window.__lahe.rail.collapse(true));

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "handled",
        agent: "claude",
        text: "cut it to one sentence, and moved the number to the front",
        user_needs_to_see_reply: true
      });
      await waitForToast(page, "the answer to toast");

      // The agent rebuilds and the page reloads before he has read it. It is
      // still recent, so he still gets the words rather than a count.
      await page.reload();
      await pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, {
        message: "the layer to boot again"
      });

      const info = await waitForToast(page, "the answer to toast again after the reload");
      expect(info.count).toBe(1);
      expect(info.toasts[0].text).toContain("moved the number to the front");

      // And the replayed backlog does not add a second one.
      await pollPage(page, (id) => window.__lahe.itemById(id).reply !== null, item.id, {
        message: "the backlog to be applied again"
      });
      expect((await toastState(page)).count).toBe(1);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });
  test("a neglected answer comes back as itself, with its words, not as a number", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);

      await page.evaluate((ms) => {
        window.__lahe.rail.collapse(true);
        window.__lahe.rail.toastDuration(ms);
        // TOAST_MS and NEGLECT_MS are the real numbers; a test must not sit
        // through ten seconds and two minutes of them.
        window.__lahe.handle.doneTab().neglectDelay(ms);
      }, SHORT_TOAST_MS);

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "handled",
        agent: "claude",
        text: "cut it to one sentence, and moved the number to the front",
        user_needs_to_see_reply: true
      });

      // It arrives with its words, he is in another tab, it times out.
      await waitForToast(page, "the answer to toast");
      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 0, undefined, {
        message: "the ignored answer to time out"
      });

      // Ken: "if we're going to have a persistent toast on the page that
      // doesn't go away and there's only one message, then why wouldn't it just
      // be that message? Just tell me what it is."
      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 1, undefined, {
        message: "the neglected answer to come back"
      });
      const back = await toastState(page);
      expect(back.toasts[0].text).toContain("moved the number to the front");
      expect(back.toasts[0].sticky, "and this time it stays").toBe(true);
      expect(back.toasts[0].text, "never a count while the words fit").not.toContain("waiting");

      // It stays because it has no clock at all, which is a stronger claim than
      // "it was still there when I looked".
      expect(back.toasts[0].armed, "no timer on it").toBe(false);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  // --- the swipe --------------------------------------------------------------
  //
  // Ken: "because the toasts slide in like a Mac notification, my inclination
  // is to grab them with the mouse and slide them back away, click and drag to
  // the right to get rid of it. Of course that just highlights text and then
  // opens the card instead."

  /** Put a flagged answer on screen with the rail closed, and return the toast. */
  async function toastedAnswer(page, app, helper, token) {
    await bootedPage(page, app, helper, token);
    await commentOnSelection(page, "p.lede", "cut this to one sentence");
    const [item] = await waitForProjected(helper, 1);
    await page.evaluate(() => window.__lahe.rail.collapse(true));
    appendReply(helper, {
      item: item.id,
      rev: item.rev,
      status: "handled",
      agent: "claude",
      text: "cut it to one sentence, and moved the number to the front",
      user_needs_to_see_reply: true
    });
    const info = await waitForToast(page, "the answer to toast");
    return { item, rect: info.toasts[0].rect };
  }

  /** Press in the middle of the toast, move right in steps, and let go. */
  async function swipe(page, rect, distance) {
    const y = rect.y + rect.height / 2;
    const from = rect.x + 40;
    await page.mouse.move(from, y);
    await page.mouse.down();
    for (let step = 1; step <= 6; step += 1) {
      await page.mouse.move(from + (distance * step) / 6, y);
    }
    await page.mouse.up();
  }

  test("pushing a toast off to the right dismisses it, and means what the X means", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      const { item, rect } = await toastedAnswer(page, app, helper, token);

      await swipe(page, rect, 200);

      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 0, undefined, {
        message: "the toast to be pushed away"
      });
      expect(
        await page.evaluate(() => window.__lahe.handle.doneTab().unseenIds()),
        "pushing it away is dealing with it, exactly as the X is"
      ).toEqual([]);
      expect(await page.evaluate(() => window.__lahe.rail.isCollapsed()), "and the rail did not open").toBe(true);

      // It never comes back, which is the half that makes the gesture safe.
      await page.reload();
      await pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, {
        message: "the layer to boot again"
      });
      await pollPage(page, (id) => window.__lahe.itemById(id).reply !== null, item.id, {
        message: "the backlog to be applied again"
      });
      expect((await toastState(page)).count).toBe(0);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("a short drag springs back: the toast stays, and nothing opens", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      const { rect } = await toastedAnswer(page, app, helper, token);

      await swipe(page, rect, 20);

      const after = await toastState(page);
      expect(after.count, "20px is a hand that changed its mind").toBe(1);
      expect(after.toasts[0].text).toContain("moved the number to the front");
      expect(await page.evaluate(() => window.__lahe.rail.isCollapsed()), "and it did not read as a click").toBe(true);
      expect(
        await page.evaluate(() => window.__lahe.handle.doneTab().unseenIds().length),
        "still unread, because it was not dealt with"
      ).toBe(1);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("a plain click still opens the card, gesture or no gesture", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      const { item, rect } = await toastedAnswer(page, app, helper, token);

      await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);

      await pollPage(page, () => window.__lahe.rail.isCollapsed() === false, undefined, {
        message: "the rail to open"
      });
      const rail = await railState(page);
      expect(rail.tab).toBe("done");
      expect(rail.focused, "on the card it was about").toBe(item.id);
      expect((await toastState(page)).count).toBe(0);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });

  test("a sticky neglect toast is pushed away the same way", async ({ page }) => {
    const { app, helper, token } = await startBoth();
    try {
      await bootedPage(page, app, helper, token);
      await commentOnSelection(page, "p.lede", "cut this to one sentence");
      const [item] = await waitForProjected(helper, 1);

      await page.evaluate((ms) => {
        window.__lahe.rail.collapse(true);
        window.__lahe.rail.toastDuration(ms);
        window.__lahe.handle.doneTab().neglectDelay(ms);
      }, SHORT_TOAST_MS);

      appendReply(helper, {
        item: item.id,
        rev: item.rev,
        status: "handled",
        agent: "claude",
        text: "cut it to one sentence",
        user_needs_to_see_reply: true
      });
      await waitForToast(page, "the answer to toast");
      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 0, undefined, {
        message: "the ignored answer to time out"
      });
      const back = await pollPage(page, () => window.__lahe.rail.toastInfo().count === 1, undefined, {
        message: "the neglected answer to come back, sticky"
      }).then(() => toastState(page));
      expect(back.toasts[0].sticky).toBe(true);

      await swipe(page, back.toasts[0].rect, 200);

      await pollPage(page, () => window.__lahe.rail.toastInfo().count === 0, undefined, {
        message: "a sticky toast to go the same way a fresh one does"
      });
      expect(await page.evaluate(() => window.__lahe.handle.doneTab().unseenIds())).toEqual([]);
    } finally {
      await helper.kill9();
      await app.close();
    }
  });
});
