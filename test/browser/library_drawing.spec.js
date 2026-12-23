/*
read-when: Changing how the Library page draws, keeps focus or typing, or takes a press, or when one of these cases fails.
*/

// The Library page's drawing in a real browser: what stays put across a draw,
// where focus goes, and what a press does. The page is served by a real helper
// (its own temporary state dir, never 7817); every API call is answered by the
// test, and no test waits out a poll: window.__laheCatalogPollNow().

"use strict";

const { test, expect } = require("@playwright/test");
const { startService, SERVICE_ENTRY } = require("../helpers");
const { pollPage } = require("../helpers/poll");

const protocol = require("../../src/shared/protocol.js");
const { gotoLibrary } = require("./support/library_page");

const path = require("node:path");
const LIST = require("../fixtures/catalog_list.json");
const SHOTS = path.join(__dirname, "..", "..", "docs", "features", "20261112.01_typescript_migration", "slices", "shots");
const NOW = "2026-09-28T16:00:00.000Z";
const EPHEMERAL_PORT = ["--port", "0"];
const DOCUMENT_URL = "http://127.0.0.1:59999/doc.html";

function freshList() {
  return JSON.parse(JSON.stringify(LIST));
}

function sessionIn(list, id) {
  return list.sessions.find((s) => s.id === id);
}

function reviewIn(list, id) {
  for (const s of list.sessions) for (const r of s.reviews) if (r.id === id) return r;
  throw new Error("no review " + id);
}

async function routeCatalog(page, options) {
  const calls = [];
  calls.lists = 0;
  await page.route("**" + protocol.route("catalog.list").path, async (route) => {
    calls.lists += 1;
    if (options.listAnswer && (await options.listAnswer(route))) return;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(options.list()) });
  });
  for (const name of ["catalog.open", "catalog.star", "catalog.rename", "catalog.request"]) {
    await page.route("**" + protocol.route(name).path, async (route) => {
      const body = JSON.parse(route.request().postData() || "{}");
      calls.push({ name, body });
      const answer = (options.answers && options.answers[name]) || (() => ({ status: 200, body: {} }));
      const out = await answer(body);
      await route.fulfill({ status: out.status, contentType: "application/json", body: JSON.stringify(out.body) });
    });
  }
  return calls;
}

async function openLibrary(page, helper) {
  await page.clock.setFixedTime(new Date(NOW));
  await gotoLibrary(page, helper.url + protocol.CATALOG_PAGE_PATH);
  await pollPage(page, () => !!document.querySelector("#lahe-catalog-main .lib-section"), undefined, {
    message: "the Library to render its first list"
  });
}

const poll = (page) => page.evaluate(() => window.__laheCatalogPollNow());
const rowOf = (page, id) => page.locator('li[data-review="' + id + '"]');
const cardOf = (page, id) => page.locator('details[data-session="' + id + '"]');
const byKey = (page, key) => page.locator('[data-key="' + key + '"]');
const focusedKey = (page) => page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-key"));
const sent = (calls, name) => calls.filter((c) => c.name === name).map((c) => c.body);

test.use({ timezoneId: "UTC", viewport: { width: 1200, height: 900 } });

test.describe("the Library page's drawing", () => {
  let helper;

  test.beforeEach(async () => {
    helper = await startService({ entry: SERVICE_ENTRY, args: EPHEMERAL_PORT });
  });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
    await page.close();
    if (helper) await helper.stop();
  });

  test("a card's header folds and unfolds by mouse and by keyboard, and its rename button does not", async ({ page }) => {
    const list = freshList();
    await routeCatalog(page, { list: () => list });
    await openLibrary(page, helper);
    const card = cardOf(page, "s_old3:earlier");
    const summary = card.locator("> summary");
    await expect(card).not.toHaveAttribute("open", "");
    await expect(card.locator("li[data-review]"), "a closed card has no rows in the page").toHaveCount(0);

    await summary.locator(".lib-card-meta").click();
    await expect(card).toHaveAttribute("open", "");
    await expect(card.locator("li[data-review]")).not.toHaveCount(0);
    await poll(page);
    await expect(card).toHaveAttribute("open", "");
    await summary.locator(".lib-card-meta").click();
    await expect(card).not.toHaveAttribute("open", "");

    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(card).toHaveAttribute("open", "");
    await page.keyboard.press(" ");
    await expect(card).not.toHaveAttribute("open", "");

    await summary.locator('[data-act="rename-session"]').click();
    await expect(card.locator("input.lib-rename-input")).toBeFocused();
    await expect(card).not.toHaveAttribute("open", "");
    await page.keyboard.type(" x y");
    await card.locator("input.lib-rename-input").click();
    await expect(card, "a space or a click in the field does not fold the card").not.toHaveAttribute("open", "");
  });

  test("a field being typed in keeps its node, text and caret across a changed list", async ({ page }) => {
    const list = freshList();
    await routeCatalog(page, { list: () => list });
    await openLibrary(page, helper);
    await byKey(page, "r_brief:rename").click();
    const input = byKey(page, "r_brief:rename-input");
    await input.fill("Half a name");
    await input.evaluate((node) => {
      node.setSelectionRange(4, 4);
      window.__field = node;
    });

    Object.assign(reviewIn(list, "r_brief"), { total: 99, waiting: 7 });
    reviewIn(list, "r_spec").display_name = "Changed spec";
    await poll(page);
    await expect(rowOf(page, "r_spec").locator(".lib-name")).toHaveText("Changed spec");
    expect(await input.evaluate((node) => [node === window.__field, node === document.activeElement, node.value, node.selectionStart])).toEqual([true, true, "Half a name", 4]);
  });

  test("focus follows its control across a draw, and goes where a click asked", async ({ page }) => {
    const list = freshList();
    await routeCatalog(page, { list: () => list });
    await openLibrary(page, helper);
    await byKey(page, "r_brief:open").focus();
    reviewIn(list, "r_brief").total = 41;
    await poll(page);
    await expect(rowOf(page, "r_brief")).toContainText("41 comments");
    expect(await focusedKey(page)).toBe("r_brief:open");

    await byKey(page, "r_old4:star").focus();
    await byKey(page, "r_brief:open").focus();
    await byKey(page, "r_mounted:menu").click();
    expect(await focusedKey(page)).toBe("r_mounted:pickup");
    await page.keyboard.press("Escape");
    expect(await focusedKey(page)).toBe("r_mounted:menu");
    await expect(rowOf(page, "r_mounted").locator(".lib-menu-list")).toHaveCount(0);

    await byKey(page, "r_brief:rename").click();
    expect(await byKey(page, "r_brief:rename-input").evaluate((n) => [n.selectionStart, n.selectionEnd === n.value.length])).toEqual([0, true]);
  });

  test("an Open whose request could not be written says so on the row", async ({ page, context, browserName }) => {
    await context.route(DOCUMENT_URL, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>doc</title>" }));
    const list = freshList();
    await routeCatalog(page, { list: () => list, answers: { "catalog.open": () => ({ status: 200, body: { url: DOCUMENT_URL, request_id: null, not_asked: "not_written" } }) } });
    await openLibrary(page, helper);
    const popup = context.waitForEvent("page");
    await byKey(page, "r_stale:open").click();
    await (await popup).close();
    await page.bringToFront();
    const row = rowOf(page, "r_stale");
    await expect(row).toContainText("Opened. No agent was asked: Lahe could not write the request down.");
    if (process.env.LAHE_SHOTS === "1" && browserName === "chromium") {
      for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await row.screenshot({ path: path.join(SHOTS, "sv6d-not-written-" + colorScheme + ".png") });
      }
    }
  });

  test("after Open opens a tab, no focus is moved until the reader is back", async ({ page, context }) => {
    await context.route(DOCUMENT_URL, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>doc</title>" }));
    const list = freshList();
    await routeCatalog(page, { list: () => list, answers: { "catalog.open": () => ({ status: 200, body: { url: DOCUMENT_URL, request_id: null, not_asked: null } }) } });
    await openLibrary(page, helper);
    await byKey(page, "r_stale:open").focus();
    const popup = context.waitForEvent("page");
    await page.keyboard.press("Enter");
    const tab = await popup;
    await expect(page.locator("#lahe-catalog-banner")).toContainText("open in a new tab");
    await poll(page);
    expect(await focusedKey(page), "nothing is focused here while the reader is in the tab").toBeNull();
    await tab.close();
    await page.bringToFront();
    await page.keyboard.press("Shift");
    await expect.poll(() => focusedKey(page)).toBe("r_stale:open");
  });

  test("a long list is drawn in steps as the reader scrolls", async ({ page }) => {
    const list = freshList();
    const base = reviewIn(list, "r_brief");
    list.sessions = Array.from({ length: 90 }, (_, i) => ({
      id: "s_long" + i,
      name: "long " + i,
      projects: [],
      last: new Date(Date.parse(NOW) - i * 60000).toISOString(),
      reviews: [Object.assign({}, base, { id: "r_long" + i, request: null, waiting: 0, starred: false, last: new Date(Date.parse(NOW) - i * 60000).toISOString() })]
    }));
    await routeCatalog(page, { list: () => list });
    await openLibrary(page, helper);
    const pieces = () => page.locator("#lahe-catalog-main details, #lahe-catalog-main li[data-review]").count();
    expect(await pieces()).toBeLessThanOrEqual(60);
    const sentinel = page.locator("#lahe-catalog-main > [aria-hidden='true']:last-child");
    await expect(sentinel).toHaveCount(1);
    await expect
      .poll(async () => {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        return page.locator("#lahe-catalog-main details").count();
      })
      .toBe(90);
    await expect(sentinel).toHaveCount(0);
  });

  test("the confirm dialog is drawn once, focuses Move the session, and Escape cancels", async ({ page }) => {
    const list = freshList();
    const calls = await routeCatalog(page, { list: () => list });
    await openLibrary(page, helper);
    await byKey(page, "r_mounted:menu").click();
    await byKey(page, "r_mounted:pickup").click();
    const dialog = page.locator("#lahe-catalog-confirm");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-act="move"]')).toBeFocused();
    await dialog.locator(".lib-dialog-body").evaluate((n) => (window.__body = n));
    await dialog.locator('[data-act="cancel"]').focus();
    reviewIn(list, "r_brief").total = 42;
    await poll(page);
    expect(await dialog.locator(".lib-dialog-body").evaluate((n) => n === window.__body)).toBe(true);
    await expect(dialog.locator('[data-act="cancel"]')).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    expect(sent(calls, "catalog.request")).toEqual([]);
  });

  test("a press on another row's button while a name is being edited saves the name and does the press", async ({ page }) => {
    const list = freshList();
    const calls = await routeCatalog(page, { list: () => list });
    await openLibrary(page, helper);
    await byKey(page, "r_brief:rename").click();
    await byKey(page, "r_brief:rename-input").fill("Saved by a press");
    await byKey(page, "r_spec:star").click();
    await expect.poll(() => sent(calls, "catalog.rename")).toEqual([{ review: "r_brief", name: "Saved by a press" }]);
    await expect.poll(() => sent(calls, "catalog.star")).toEqual([{ review: "r_spec", starred: true }]);
    await expect(page.locator("input.lib-rename-input")).toHaveCount(0);
  });

  test("Enter saves, Escape cancels, and leaving the field saves without pulling focus back", async ({ page }) => {
    const list = freshList();
    const calls = await routeCatalog(page, { list: () => list });
    await openLibrary(page, helper);
    await byKey(page, "r_brief:rename").click();
    await byKey(page, "r_brief:rename-input").fill("By Enter");
    await page.keyboard.press("Enter");
    await expect(byKey(page, "r_brief:rename")).toBeFocused();
    await expect.poll(() => sent(calls, "catalog.rename").length).toBe(1);

    await byKey(page, "r_spec:rename").click();
    await byKey(page, "r_spec:rename-input").fill("Cancelled");
    await page.keyboard.press("Escape");
    await expect(byKey(page, "r_spec:rename")).toBeFocused();

    await byKey(page, "r_spec:rename").click();
    await byKey(page, "r_spec:rename-input").fill("By leaving");
    await page.locator("#lahe-catalog-search").click();
    await expect.poll(() => sent(calls, "catalog.rename")).toEqual([
      { review: "r_brief", name: "By Enter" },
      { review: "r_spec", name: "By leaving" }
    ]);
    await expect(page.locator("#lahe-catalog-search")).toBeFocused();
  });

  test("text typed in the search box before the script runs is kept and searched", async ({ page }) => {
    await routeCatalog(page, { list: freshList });
    let release = () => {};
    const held = new Promise((resolve) => (release = resolve));
    await page.route("**" + protocol.route("catalog.asset").path + "**", async (route) => {
      if (route.request().url().endsWith(".js")) await held;
      await route.continue();
    });
    await page.clock.setFixedTime(new Date(NOW));
    await gotoLibrary(page, helper.url + protocol.CATALOG_PAGE_PATH, "commit");
    await page.locator("#lahe-catalog-search").fill("legacy page");
    release();
    await expect(rowOf(page, "r_legacy")).toBeVisible();
    await expect(page.locator("#lahe-catalog-search")).toHaveValue("legacy page");
    await expect(page.locator("#lahe-catalog-main li[data-review]")).toHaveCount(1);
  });

  test("one refused list request shows no red line, and two do", async ({ page }) => {
    const list = freshList();
    let refuse = 0;
    await routeCatalog(page, {
      list: () => list,
      listAnswer: async (route) => {
        if (refuse === 0) return false;
        refuse -= 1;
        await route.abort("connectionrefused");
        return true;
      }
    });
    await openLibrary(page, helper);
    refuse = 1;
    await poll(page);
    await expect(page.locator("#lahe-catalog-banner")).toHaveText("");
    refuse = 2;
    await poll(page);
    await expect(page.locator("#lahe-catalog-banner")).toHaveText("Lahe is not running. Ask an agent to open the lahe library.");
    await poll(page);
    await expect(page.locator("#lahe-catalog-banner")).toHaveText("");
  });

  test("a list body cut off half way counts as no answer, and the page polls on", async ({ page }) => {
    const list = freshList();
    await page.addInitScript((listPath) => {
      const real = window.fetch;
      window.__cut = 0;
      window.fetch = function (input, init) {
        const made = real.call(window, input, init);
        if (window.__cut === 0 || String(input).indexOf(listPath) === -1) return made;
        window.__cut -= 1;
        return made.then((res) => ({ ok: res.ok, status: res.status, text: () => Promise.reject(new TypeError("cut off")) }));
      };
    }, protocol.route("catalog.list").path);
    await routeCatalog(page, { list: () => list });
    await openLibrary(page, helper);
    await page.evaluate(() => (window.__cut = 2));
    await poll(page);
    await expect(page.locator("#lahe-catalog-banner")).toContainText("Lahe is not running");
    reviewIn(list, "r_brief").total = 43;
    await poll(page);
    await expect(rowOf(page, "r_brief")).toContainText("43 comments");
    await expect(page.locator("#lahe-catalog-banner")).toHaveText("");
  });

  test("a failed rename, of a review or a session, says why and keeps the typing", async ({ page }) => {
    const list = freshList();
    await routeCatalog(page, { list: () => list, answers: { "catalog.rename": () => ({ status: 500, body: { error: { message: "Disk full." } } }) } });
    await openLibrary(page, helper);
    await byKey(page, "r_brief:rename").click();
    await byKey(page, "r_brief:rename-input").fill("Not saved");
    await page.keyboard.press("Enter");
    await expect(rowOf(page, "r_brief")).toContainText("Couldn't save the rename: Disk full. The old name goes back.");
    await byKey(page, "r_brief:rename").click();
    await expect(byKey(page, "r_brief:rename-input")).toHaveValue("Not saved");
    await page.keyboard.press("Escape");

    const card = cardOf(page, "s_old3:earlier");
    await card.locator('[data-act="rename-session"]').click();
    await card.locator("input.lib-rename-input").fill("Loose pages");
    await page.keyboard.press("Enter");
    await expect(card).toContainText("Couldn't save the rename: Disk full. The old name goes back.");
    await expect(card).toHaveAttribute("open", "");
    await card.locator('[data-act="rename-session"]').click();
    await expect(card.locator("input.lib-rename-input")).toHaveValue("Loose pages");
  });

  test("a session shown as two cards opens one field, on the card that was pressed", async ({ page }) => {
    await routeCatalog(page, { list: freshList });
    await openLibrary(page, helper);
    const second = cardOf(page, "s_coach:earlier");
    await second.locator('[data-act="rename-session"]').click();
    await expect(page.locator("input.lib-rename-input")).toHaveCount(1);
    await expect(second.locator("input.lib-rename-input")).toBeFocused();
  });

  test("a card closed during a search stays closed when a poll arrives, and the search leaves no mark", async ({ page }) => {
    const list = freshList();
    await routeCatalog(page, { list: () => list });
    await openLibrary(page, helper);
    await page.locator("#lahe-catalog-search").fill("coach");
    const card = cardOf(page, "s_coach");
    await card.locator("> summary .lib-card-meta").click();
    await expect(card).not.toHaveAttribute("open", "");
    reviewIn(list, "r_brief").total = 44;
    await poll(page);
    await expect(card).not.toHaveAttribute("open", "");
    await page.locator("#lahe-catalog-search").fill("");
    await expect(card).toHaveAttribute("open", "");
  });

  test("every text in the list is drawn as text, and no other address is linked", async ({ page }) => {
    const hostile = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script><b>bold</b>';
    const list = freshList();
    list.attached.name = hostile;
    list.state_dir = hostile;
    for (const session of list.sessions) {
      session.name = session.name === null ? null : hostile;
      session.custom_name = hostile;
      session.projects = [hostile];
      if (session.watching) session.watching.name = hostile;
      session.reviews.forEach((review, i) => {
        for (const key of ["title", "display_name", "file", "folder", "path_hint", "project_path", "custom_name"]) review[key] = hostile;
        review.address = i % 2 ? "javascript:window.__pwned=1" : "http://evil.test/x";
        review.served_url = review.address;
        review.pages = [
          { title: hostile, path: hostile, source: hostile },
          { title: hostile, path: "javascript:window.__pwned=1", source: null }
        ];
        if (review.request) Object.assign(review.request, { text: hostile, by_name: hostile });
      });
    }
    await routeCatalog(page, { list: () => list });
    await openLibrary(page, helper);
    await page.locator('#lahe-catalog-main [data-act="pages"]').first().click();
    await page.locator('#lahe-catalog-main [data-act="menu"]:enabled').first().click();
    await expect(page.locator("#lahe-catalog-main .lib-name").first()).toHaveText(hostile);
    expect(await page.locator("body img[src='x'], body b, body main script, #lahe-catalog-confirm script").count()).toBe(0);
    expect(await page.locator("body a[href]").count()).toBe(0);
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  });
});
