/*
read-when: Changing how the page reloads itself when the agent rebuilds it, or when a rebuild does not reach the reviewer's page.
*/

// R36 for a static page: the page reloads itself when the agent rebuilds it.
//
// D7 grounded R36 but assumed the serving environment supplies the refresh. A
// built page behind a plain http server supplies nothing, so until this the
// reviewer had to be told to press reload, and an agent live on 2026-08-17 had
// to explain that the tool does not do it. The helper reports the reviewed
// file's mtime on the reply poll and the library reloads when it moves.
//
// Three claims, all of them things a unit test cannot see:
//
//   1. Rewrite the file the review was added at, and the reviewer's browser
//      lands on the new page without touching anything.
//   2. Their comment is still there afterwards. The reload is only safe because
//      D7's replay pass puts their outstanding work back, so a reload that
//      loses a comment is worse than no reload at all.
//   3. NOTHING RELOADS UNDER AN OPEN EDIT. The file changes mid-edit, the page
//      stays put, and the reload happens when the edit is committed.
//
// A live helper is required (the mtime comes from it), so this spec serves a
// real file from a real directory and lets the library reach the helper
// directly. No page.route anywhere: with a route handler registered, the page's
// cross-origin calls never leave the browser (see support/with_layer.js).

"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { test, expect, pollPage, pollUntil, startStaticServer, startService, claimReview } = require("../helpers");
const protocol = Object.assign({}, require("../../src/contract/headers.ts"), require("../../src/contract/routes.ts"), require("../../src/contract/script-tag.ts"));
const syncModule = Object.assign({}, require("../../src/browser/review-layer/review/reload/reading-place.ts"), require("../../src/browser/review-layer/review/reload/rail-marker.ts"));

const REVIEW = "auto-reload";
const PAGE_FILE = "page.html";
const OTHER_PAGE_FILE = "other.html";
const SAID = "Say which week this is about.";

const PARAGRAPH = "Runners come back too fast after a layoff, and the third week is where it shows.";

function docHtml(helperOrigin, token, edition) {
  const attrs = protocol.SCRIPT_ATTR;
  return (
    '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8" /><title>Steady Pace</title></head>\n' +
    "<body>\n<main>\n" +
    '<h1 id="edition">' +
    edition +
    "</h1>\n" +
    '<p id="body">' +
    PARAGRAPH +
    "</p>\n" +
    '<div id="scroll-space" style="height: 3200px; width: 2400px"></div>\n' +
    "</main>\n" +
    '<script src="' +
    helperOrigin +
    '/lahe-layer.js" ' +
    attrs.REVIEW +
    '="' +
    REVIEW +
    '" ' +
    attrs.TOKEN +
    '="' +
    token +
    '" ' +
    attrs.HELPER +
    '="' +
    helperOrigin +
    '"></script>\n</body>\n</html>\n'
  );
}

/** What the agent does: rebuild the file the review was added at. */
function rebuild(filePath, helperOrigin, token, edition) {
  fs.writeFileSync(filePath, docHtml(helperOrigin, token, edition));
  // The mtime is the signal, and a filesystem whose timestamps are coarse can
  // give two quick writes the same one. Stamping it forward makes the change
  // unambiguous rather than probable.
  const later = new Date(Date.now() + 10000);
  fs.utimesSync(filePath, later, later);
}

/** A rebuild that lost the lahe script line, which is what a real build does. */
function rebuildWithoutTheLine(filePath, edition) {
  fs.writeFileSync(
    filePath,
    '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8" /><title>Steady Pace</title></head>\n' +
      "<body>\n<main>\n" +
      '<h1 id="edition">' +
      edition +
      "</h1>\n" +
      '<p id="body">' +
      PARAGRAPH +
      "</p>\n" +
      "</main>\n</body>\n</html>\n"
  );
  const later = new Date(Date.now() + 10000);
  fs.utimesSync(filePath, later, later);
}

async function booted(page) {
  await pollPage(page, () => !!(window.__lahe && window.__lahe.booted), undefined, {
    message: "the layer to boot from its script tag"
  });
  // A LAHE reload now waits for the reviewer to be still (see
  // INTERACTION_BUSY_MS in index.js: a card must not vanish out from in front
  // of someone reading it). This suite types and clicks and then expects a
  // reload, so it shortens that window rather than sitting out ten real
  // seconds per test.
  await page.evaluate(() => window.__lahe.interactionBusy(50));
}

/** The reviewer's gesture: select the passage, Cmd-Shift-C, type, Cmd-Enter. */
async function commentOnBody(page, text) {
  await claimReview(page);
  await page.evaluate(() => {
    const el = document.querySelector("#body");
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.keyboard.press("ControlOrMeta+Shift+KeyC");
  await pollPage(page, () => !!window.__lahe.focusedBoxQuote(), undefined, {
    message: "the comment box to open on the passage"
  });
  await page.keyboard.type(text);
  await page.keyboard.press("ControlOrMeta+Enter");
  await pollPage(
    page,
    (note) => window.__lahe.items().some((item) => item.note === note && item.state === "ready"),
    text,
    { message: "the comment to be ready" }
  );
  // An open box is mid-work, and mid-work defers the reload on purpose. Closing
  // it here is the reviewer putting their pen down, and it makes what the rest
  // of the test asserts about the reload a statement about the file rather than
  // about whether a box happened to still be on screen.
  await page.evaluate(() => window.__lahe.handle.comments.closeAll());
}

/** How many times the library has DECIDED about a reload, fired or deferred. */
function reloadState(page) {
  return page.evaluate(() => {
    const s = window.__lahe.handle.sync.status();
    return {
      checks: s.reloadChecks,
      fired: s.reloadsFired,
      pending: s.reloadPending,
      mtime: s.targetMtime,
      polls: s.counters.polls
    };
  });
}

test.describe("the page updates itself as the agent lands changes (R36)", () => {
  let dir;
  let filePath;
  let otherPath;
  let pages;
  let service;
  let token;

  test.beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-auto-reload-"));
    filePath = path.join(dir, PAGE_FILE);
    otherPath = path.join(dir, OTHER_PAGE_FILE);
    pages = await startStaticServer({ root: dir, label: "auto-reload" });
    // Port 0, so this helper never collides with the machine's real one on
    // 7817. A developer running this suite is usually mid-review themselves.
    service = await startService({ reviews: [REVIEW], allowedOrigins: [pages.origin], env: { LAHE_PORT: "0" } });
    token = service.tokenFor(REVIEW);

    // What `lahe add` does: tell the helper which file this review is of. That
    // recorded path is the only thing the mtime can come from.
    const written = await fetch(service.url + protocol.route("review.write").path, {
      method: "POST",
      headers: {
        "Content-Type": protocol.JSON_CONTENT_TYPE,
        "x-lahe-client": protocol.CLIENT_CLI,
        "x-lahe-token": token,
        Origin: pages.origin
      },
      body: JSON.stringify({ review: REVIEW, origins: [pages.origin], target_path: filePath })
    });
    expect(written.status, "the helper recorded the reviewed file's path").toBe(200);

    rebuild(otherPath, service.url, token, "Other page edition");
    const otherWritten = await fetch(service.url + protocol.route("review.write").path, {
      method: "POST",
      headers: {
        "Content-Type": protocol.JSON_CONTENT_TYPE,
        "x-lahe-client": protocol.CLIENT_CLI,
        "x-lahe-token": token,
        Origin: pages.origin
      },
      body: JSON.stringify({ review: REVIEW, origins: [pages.origin], target_path: otherPath })
    });
    expect(otherWritten.status, "the helper recorded the review's second page").toBe(200);
  });

  test.afterAll(async () => {
    if (service) await service.stop();
    if (pages) await pages.close();
  });

  test("a rebuild reloads the reviewer's page, and their comment comes with it", async ({ page }) => {
    rebuild(filePath, service.url, token, "First edition");
    await page.goto(pages.origin + "/" + PAGE_FILE);
    await booted(page);
    await pollPage(page, () => !!window.__lahe.handle.sync.status().targetMtime, undefined, {
      message: "the first poll to establish the baseline mtime"
    });

    await commentOnBody(page, SAID);

    // The agent lands a change and rebuilds. Nobody touches the browser.
    rebuild(filePath, service.url, token, "Second edition");

    await pollPage(page, () => document.querySelector("#edition").textContent === "Second edition", undefined, {
      message: "the page to reload itself onto the rebuilt file",
      timeoutMs: 20000
    });
    await booted(page);

    // The reload is only safe because their work comes back with it.
    await pollPage(
      page,
      (note) => window.__lahe.items().some((item) => item.note === note),
      SAID,
      { message: "the comment to survive the reload", timeoutMs: 20000 }
    );
    expect(await page.evaluate(() => window.__lahe.cardIds().length), "and its card is redrawn").toBe(1);
  });

  test("rebuilding one retained page does not reload another page in the review", async ({ page }) => {
    const navigations = [];
    const replyPolls = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) navigations.push(frame.url());
    });
    page.on("request", (request) => {
      if (request.url().indexOf(protocol.route("replies.poll").path) !== -1) replyPolls.push(request.url());
    });

    rebuild(otherPath, service.url, token, "Other page baseline");
    // Built before the page is asked for: a time later than the request would
    // say this page is already behind, and reload it once.
    const built = new Date(Date.now() - 1000);
    fs.utimesSync(otherPath, built, built);
    await page.goto(pages.origin + "/" + OTHER_PAGE_FILE);
    await booted(page);
    await pollPage(page, () => !!window.__lahe.handle.sync.status().targetMtime, undefined, {
      message: "the second page to establish its own mtime baseline"
    });

    rebuild(filePath, service.url, token, "A rebuild on the first page only");
    await pollUntil(() => (replyPolls.length >= 3 ? true : null), {
      timeoutMs: 20000,
      message: "the second page to poll across the first page's rebuild"
    });

    expect(navigations, "only the initial navigation occurred").toHaveLength(1);
    expect(await page.evaluate(() => document.querySelector("#edition").textContent)).toBe("Other page baseline");
    expect((await reloadState(page)).fired, "the other page never armed or fired a reload").toBe(0);
  });

  test("a hashless LAHE reload restores the exact viewport once before returning native mode to auto", async ({
    page
  }) => {
    await page.addInitScript(() => {
      window.__laheScrollTimeline = [];
      window.__laheScrollEvents = [];
      const nativeScrollTo = window.scrollTo.bind(window);
      window.scrollTo = function () {
        const first = arguments[0];
        const call =
          first && typeof first === "object"
            ? { x: first.left, y: first.top, behavior: first.behavior }
            : { x: first, y: arguments[1], behavior: null };
        window.__laheScrollTimeline.push({
          x: call.x,
          y: call.y,
          behavior: call.behavior,
          restoration: history.scrollRestoration
        });
        return nativeScrollTo.apply(window, arguments);
      };
      window.addEventListener("scroll", () => {
        window.__laheScrollEvents.push({ x: window.scrollX, y: window.scrollY });
      });
    });

    rebuild(filePath, service.url, token, "Viewport first edition");
    await page.goto(pages.origin + "/" + PAGE_FILE);
    await booted(page);
    await pollPage(page, () => !!window.__lahe.handle.sync.status().targetMtime, undefined, {
      message: "the first poll to establish the baseline mtime"
    });
    await page.evaluate(() => window.scrollTo(37, 913));
    expect(await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }))).toEqual({ x: 37, y: 913 });

    // The agent rebuilds while the reviewer is well down and across the page.
    // The init script runs in both documents, so the incoming timeline records
    // LAHE's restore call rather than relying on the final coordinates alone.
    rebuild(filePath, service.url, token, "Viewport second edition");
    await pollPage(page, () => document.querySelector("#edition").textContent === "Viewport second edition", undefined, {
      message: "the page to reload itself onto the rebuilt file",
      timeoutMs: 20000
    });
    await booted(page);

    // Let pageshow and two paints pass. A native restoration competing after
    // LAHE's call would now be present as a second scroll transition.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );

    const landed = await page.evaluate((key) => ({
      x: window.scrollX,
      y: window.scrollY,
      restoration: history.scrollRestoration,
      marker: sessionStorage.getItem(key),
      timeline: window.__laheScrollTimeline.slice(),
      events: window.__laheScrollEvents.slice()
    }), syncModule.VIEWPORT_MARKER_KEY);
    expect({ x: landed.x, y: landed.y }).toEqual({ x: 37, y: 913 });
    expect(landed.timeline).toEqual([{ x: 37, y: 913, behavior: "instant", restoration: "manual" }]);
    expect(landed.events.length, "the exact restore produced a scroll transition").toBeGreaterThan(0);
    expect(
      landed.events.every((event) => event.x === 37 && event.y === 913),
      "no later native scroll competed with LAHE's exact restore"
    ).toBe(true);
    expect(landed.restoration).toBe("auto");
    expect(landed.marker).toBeNull();
  });

  test("no reload lands on an open edit; it waits until the edit is committed", async ({ page }) => {
    rebuild(filePath, service.url, token, "Third edition");
    await page.goto(pages.origin + "/" + PAGE_FILE);
    await booted(page);
    await pollPage(page, () => !!window.__lahe.handle.sync.status().targetMtime, undefined, {
      message: "the first poll to establish the baseline mtime"
    });

    // Earlier cases in this file deliberately leave a real helper claim behind.
    // A new Playwright page is a genuinely different browser window, so take the
    // review over explicitly instead of relying on the old holder's 30-second
    // expiry or on suite timing.
    await claimReview(page);

    // The reviewer opens an edit on the paragraph and starts typing.
    await page.click("#body");
    await page.keyboard.press("ControlOrMeta+Shift+KeyE");
    await pollPage(page, () => window.__lahe.isEditing(), undefined, {
      message: "Cmd-Shift-E to open the edit session"
    });
    await page.keyboard.type(" The fourth week is where it stops.", { delay: 10 });

    // The agent rebuilds underneath them. This is the moment the feature could
    // do real harm.
    rebuild(filePath, service.url, token, "Fourth edition");

    // The library noticed and DECIDED, which is what makes the next assertion a
    // fact rather than a race won by being slow.
    await pollUntil(async () => (await reloadState(page)).checks >= 1, {
      timeoutMs: 20000,
      message: "the library to reach its reload decision"
    });
    const deferred = await reloadState(page);
    expect(deferred.fired, "the page did not reload under the open edit").toBe(0);
    expect(deferred.pending, "and the reload is deferred, not dropped").toBe(true);
    expect(await page.evaluate(() => document.querySelector("#edition").textContent)).toBe("Third edition");
    expect(await page.evaluate(() => window.__lahe.isEditing()), "the edit is still open").toBe(true);

    // They finish. Now the page is allowed to catch up.
    await page.keyboard.press("Escape");
    await pollPage(page, () => window.__lahe.isEditing() === false, undefined, {
      message: "Esc to commit the edit"
    });

    // Committing an edit leaves the note box open ("what was this change?"), and
    // that box IS mid-work by the same rule: the reviewer is still typing. So
    // the reload is still correctly waiting here, which is worth asserting
    // rather than discovering.
    const stillOpen = await page.evaluate(() => window.__lahe.handle.comments.openBoxes().length);
    expect(stillOpen, "the edit commit left the note box open").toBe(1);
    const afterCommit = await reloadState(page);
    expect(afterCommit.fired, "so the page still has not reloaded").toBe(0);

    // The reviewer puts their pen down. Now the page catches up on its own.
    await page.evaluate(() => window.__lahe.handle.comments.closeAll());
    await pollPage(page, () => document.querySelector("#edition").textContent === "Fourth edition", undefined, {
      message: "the deferred reload to happen once the reviewer is idle",
      timeoutMs: 20000
    });
    await booted(page);
    expect(
      await page.evaluate(() => window.__lahe.items().length),
      "and the edit they made before the reload is still theirs"
    ).toBeGreaterThan(0);
  });

  test("no reload comes while words that storage refused are held, and it lands once storage has them", async ({ page }) => {
    rebuild(filePath, service.url, token, "Before the full storage");
    await page.goto(pages.origin + "/" + PAGE_FILE);
    await booted(page);
    await pollPage(page, () => !!window.__lahe.handle.sync.status().targetMtime, undefined, {
      message: "the first poll to establish the baseline mtime"
    });
    await claimReview(page);
    await page.click("#body");
    await page.keyboard.press("ControlOrMeta+Shift+KeyE");
    await pollPage(page, () => window.__lahe.isEditing(), undefined, {
      message: "Cmd-Shift-E to open the edit session"
    });
    await page.evaluate(() => {
      const proto = Object.getPrototypeOf(window.localStorage);
      const real = proto.setItem;
      window.__giveRoom = () => { proto.setItem = real; };
      proto.setItem = () => { throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); };
    });
    await page.keyboard.type("Held words. ");

    // Present mode cannot wait for storage: it ends the edit all the same.
    await page.keyboard.press("ControlOrMeta+Shift+KeyX");
    await pollPage(page, () => window.__lahe.present() === true && !window.__lahe.isEditing(), undefined, {
      message: "present mode to end the edit"
    });
    expect(await page.evaluate(() => window.__lahe.handle.editing.waiting().length)).toBe(1);

    rebuild(filePath, service.url, token, "After the full storage");
    await pollUntil(async () => (await reloadState(page)).checks >= 2, {
      timeoutMs: 20000,
      message: "the library to decide about the reload, twice"
    });
    expect(await reloadState(page), "the reload is owed, not made").toMatchObject({ fired: 0, pending: true });

    await page.evaluate(() => window.__giveRoom());
    await page.keyboard.press("ControlOrMeta+Shift+KeyX");
    await pollPage(page, () => document.querySelector("#edition").textContent === "After the full storage", undefined, {
      message: "the reload once storage took the words",
      timeoutMs: 20000
    });
    await booted(page);
    const held = await page.evaluate(() => window.__lahe.items().map((item) => [item.state, item.after]));
    expect(held.filter(([, after]) => String(after).includes("Held words."))).toEqual([["ready", expect.any(String)]]);
  });

  test("a rebuild that stripped the script line heals itself, with no CLI call in between", async ({ page }) => {
    rebuild(filePath, service.url, token, "Fifth edition");
    await page.goto(pages.origin + "/" + PAGE_FILE);
    await booted(page);
    await pollPage(page, () => !!window.__lahe.handle.sync.status().targetMtime, undefined, {
      message: "the first poll to establish the baseline mtime"
    });

    await commentOnBody(page, SAID);

    // The real failure, twice on 2026-08-18: the build regenerates the page and
    // the script line is gone with it. Nobody runs `lahe add`. Nobody touches
    // the browser. The helper is the only thing awake.
    rebuildWithoutTheLine(filePath, "Sixth edition");

    await pollUntil(
      () => {
        const html = fs.readFileSync(filePath, "utf8");
        return html.indexOf('data-lahe-review="' + REVIEW + '"') !== -1;
      },
      { timeoutMs: 20000, message: "the helper to put the script line back into the rebuilt file" }
    );
    expect(
      fs.readFileSync(filePath, "utf8").indexOf(token),
      "and it is this review's own token on the line"
    ).toBeGreaterThan(-1);

    await pollPage(page, () => document.querySelector("#edition").textContent === "Sixth edition", undefined, {
      message: "the page to reload itself onto the healed file",
      timeoutMs: 20000
    });
    // The rail is back, which is the whole point: a page that reloaded onto a
    // line-less file would show the new text and nothing to review it with.
    await booted(page);
    await pollPage(
      page,
      (note) => window.__lahe.items().some((item) => item.note === note),
      SAID,
      { message: "the comment to survive the heal and the reload", timeoutMs: 20000 }
    );
    expect(await page.evaluate(() => window.__lahe.cardIds().length), "its card is redrawn").toBe(1);
    expect(await page.evaluate(() => window.__lahe.review), "on the same review").toBe(REVIEW);
  });

  // --- the reviewer is reading, so the page holds still -----------------------
  //
  // Ken clicked a toast, the rail opened on the card, and two seconds later a
  // rebuild for a different review reloaded the page: the card "disappeared out
  // from in front of me". Reading is not typing, so neither the open-edit check
  // nor the open-box check saw it.

  test("a reload waits while the reviewer is still touching the page, then lands", async ({ page }) => {
    rebuild(filePath, service.url, token, "Busy baseline");
    await page.goto(pages.origin + "/" + PAGE_FILE);
    await booted(page);
    await pollPage(page, () => !!window.__lahe.handle.sync.status().targetMtime, undefined, {
      message: "the first poll to establish the baseline mtime"
    });

    // A long window, so the deferral is observable rather than a race.
    await page.evaluate(() => window.__lahe.interactionBusy(30000));
    await page.mouse.click(12, 12);

    rebuild(filePath, service.url, token, "Deferred edition");

    // The reload is armed, checked, and put off. Repeatedly: a deferral is not
    // a cancellation, and the counter is what proves the check keeps running.
    await pollPage(page, () => window.__lahe.handle.sync.status().reloadChecks >= 2, undefined, {
      message: "the reload to be checked more than once",
      timeoutMs: 20000
    });
    const deferred = await reloadState(page);
    expect(deferred.fired, "nothing reloaded while they were touching the page").toBe(0);
    expect(deferred.pending, "and it is still waiting to").toBe(true);
    expect(await page.evaluate(() => document.querySelector("#edition").textContent)).toBe("Busy baseline");

    // They stop. The window passes (shortened, so the suite does not sit out
    // ten real seconds) and the page catches up on its own.
    await page.evaluate(() => window.__lahe.interactionBusy(1));
    await pollPage(page, () => document.querySelector("#edition").textContent === "Deferred edition", undefined, {
      message: "the deferred reload to land once the reviewer is still",
      timeoutMs: 20000
    });
  });

  test("a reader who starts something while the reload is being announced keeps the page", async ({ page }) => {
    rebuild(filePath, service.url, token, "Announced baseline");
    await page.goto(pages.origin + "/" + PAGE_FILE);
    await booted(page);
    await pollPage(page, () => !!window.__lahe.handle.sync.status().targetMtime, undefined, {
      message: "the first poll to establish the baseline mtime"
    });

    // The announcement itself is the moment they start, so nothing races: a
    // touch that counted for nothing counts for 30 seconds from then on.
    await page.mouse.click(12, 12);
    await page.evaluate(() => {
      const rail = window.__lahe.rail;
      const say = rail.setStatusLine;
      window.__announced = 0;
      window.__lahe.interactionBusy(1);
      rail.setStatusLine = (status) => {
        if (status === "page_reloading") {
          window.__announced += 1;
          window.__lahe.interactionBusy(30000);
        }
        return say(status);
      };
    });
    rebuild(filePath, service.url, token, "Announced edition");

    await pollPage(page, () => window.__announced === 1 && window.__lahe.handle.sync.status().reloadPending, undefined, {
      message: "the announced reload to be put off",
      timeoutMs: 20000
    });
    expect(await page.evaluate(() => document.querySelector("#edition").textContent)).toBe("Announced baseline");
    expect(await page.evaluate(() => window.__lahe.rail.getStatusLine()), "the rail no longer says it reloads").not.toBe(
      "page_reloading"
    );

    await page.evaluate(() => {
      window.__lahe.rail.setStatusLine = () => null;
      window.__lahe.interactionBusy(1);
    });
    await pollPage(page, () => document.querySelector("#edition").textContent === "Announced edition", undefined, {
      message: "the reload to land once the reader is still",
      timeoutMs: 20000
    });
  });

  test("a LAHE reload gives the rail back: same tab, same card, still open", async ({ page }) => {
    rebuild(filePath, service.url, token, "Rail baseline");
    await page.goto(pages.origin + "/" + PAGE_FILE);
    await booted(page);
    await pollPage(page, () => !!window.__lahe.handle.sync.status().targetMtime, undefined, {
      message: "the first poll to establish the baseline mtime"
    });

    await commentOnBody(page, SAID);
    const itemId = await pollPage(page, () => window.__lahe.cardIds().length === 1, undefined, {
      message: "the comment's card"
    }).then(() => page.evaluate(() => window.__lahe.cardIds()[0]));

    // What Ken was doing: the rail open, on the card, reading it.
    await page.evaluate((id) => {
      const rail = window.__lahe.rail;
      rail.collapse(false);
      rail.selectTab("active");
      const node = rail.cardNode(id);
      node.tabIndex = -1;
      node.focus();
    }, itemId);
    expect(await page.evaluate(() => window.__lahe.rail.railState().focused), "the card is his").toBe(itemId);

    // The agent rebuilds, working on something else entirely.
    rebuild(filePath, service.url, token, "Rail edition");
    await pollPage(page, () => document.querySelector("#edition").textContent === "Rail edition", undefined, {
      message: "the page to reload itself onto the rebuilt file",
      timeoutMs: 20000
    });
    await booted(page);

    // The card is still in front of him. A fresh boot focuses nothing, so this
    // is the marker being consumed and not a coincidence of defaults.
    await pollPage(page, (id) => window.__lahe.rail.focusedCardId() === id, itemId, {
      message: "the card he was reading to still be focused",
      timeoutMs: 20000
    });
    const back = await page.evaluate(() => ({
      collapsed: window.__lahe.rail.isCollapsed(),
      tab: window.__lahe.rail.currentTab()
    }));
    expect(back.collapsed, "the rail is open, the way he left it").toBe(false);
    expect(back.tab, "on the tab he left it on").toBe("active");

    // Once only: nothing is left in storage to rearrange a later page.
    expect(
      await page.evaluate((key) => window.sessionStorage.getItem(key), syncModule.RAIL_MARKER_KEY),
      "the marker is consumed"
    ).toBeNull();
  });
});
