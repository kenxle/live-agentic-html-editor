/*
read-when: Changing how the Library page draws a long list, or when its page work grows with the number of reviews.
*/

// The Library page over a list of 7,200 reviews in 171 sessions. Counts of
// nodes and changes only, never a time.

"use strict";

const { test, expect } = require("@playwright/test");
const { startService, SERVICE_ENTRY } = require("../helpers");
const { pollPage } = require("../helpers/poll");
const { bigList, BIG_NOW } = require("../unit/browser/library-page/support/big-list.ts");

const protocol = require("../../src/contract/routes.ts");
const { gotoLibrary } = require("./support/library_page");

const EPHEMERAL_PORT = ["--port", "0"];
const PIECES = "#lahe-catalog-main details, #lahe-catalog-main li[data-review]";

async function routeCatalog(page, list) {
  await page.route("**" + protocol.route("catalog.list").path, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(list) })
  );
  await page.route("**" + protocol.route("catalog.star").path, (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
}

async function openLibrary(page, helper) {
  await page.clock.setFixedTime(new Date(BIG_NOW));
  await gotoLibrary(page, helper.url + protocol.CATALOG_PAGE_PATH);
  await pollPage(page, () => !!document.querySelector("#lahe-catalog-main .lib-section"), undefined, {
    message: "the Library to render its first list"
  });
}

const poll = (page) => page.evaluate(() => window.__laheCatalogPollNow());

async function watch(page) {
  await page.evaluate(() => {
    window.__changes = [];
    window.__observer = new MutationObserver((records) => window.__changes.push(...records));
    window.__observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}

// Where each change since watch() happened: its card's id, its row's id, or
// the element itself.
const changes = (page) =>
  page.evaluate(() => {
    window.__changes.push(...window.__observer.takeRecords());
    window.__observer.disconnect();
    return window.__changes.map((record) => {
      const node = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const card = node.closest("details[data-session]");
      const row = node.closest("li[data-review]");
      return { card: card && card.getAttribute("data-session"), row: row && row.getAttribute("data-review"), at: node.tagName + "." + node.className };
    });
  });

test.use({ timezoneId: "UTC", viewport: { width: 1200, height: 900 } });

test.describe("the Library page at 7,200 reviews", () => {
  let helper;

  test.beforeEach(async () => {
    helper = await startService({ entry: SERVICE_ENTRY, args: EPHEMERAL_PORT });
  });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
    await page.close();
    if (helper) await helper.stop();
  });

  test("it loads in steps, and a poll that changes nothing writes nothing", async ({ page }) => {
    await routeCatalog(page, bigList());
    await openLibrary(page, helper);
    expect(await page.locator(PIECES).count()).toBeLessThanOrEqual(60);
    await watch(page);
    await poll(page);
    await poll(page);
    expect(await changes(page)).toEqual([]);
  });

  test("a poll where one agent's time moved changes only that session's cards", async ({ page }) => {
    const list = bigList();
    await routeCatalog(page, list);
    await openLibrary(page, helper);
    const id = (await page.locator("#lahe-catalog-main details").first().getAttribute("data-session")).replace(/:earlier$/, "");
    const session = list.sessions.find((s) => s.id === id || id.startsWith(s.id + ":"));
    const at = (minutes) => new Date(BIG_NOW - minutes * 60000).toISOString();
    session.watching = { session: session.id, name: "worker", state: "working", last_active: at(9) };
    await poll(page);
    await watch(page);
    session.watching = { session: session.id, name: "worker", state: "working", last_active: at(3) };
    await poll(page);
    const made = await changes(page);
    expect(made.length).toBeGreaterThan(0);
    expect(made.filter((c) => !c.card || c.card.replace(/:earlier$/, "") !== id)).toEqual([]);
    expect(made.filter((c) => c.row)).toEqual([]);
  });

  test("three letters typed each draw at most 60 pieces", async ({ page }) => {
    await routeCatalog(page, bigList());
    await openLibrary(page, helper);
    const search = page.locator("#lahe-catalog-search");
    for (const letter of ["b", "r", "i"]) {
      await search.press(letter);
      expect(await page.locator(PIECES).count()).toBeLessThanOrEqual(60);
    }
    await expect(search).toHaveValue("bri");
  });

  test("a menu opened and a star pressed change only that row, or its card", async ({ page }) => {
    await routeCatalog(page, bigList());
    await openLibrary(page, helper);
    const row = page.locator("#lahe-catalog-main li[data-review]").filter({ has: page.locator('[data-act="menu"]:enabled') }).first();
    const id = await row.getAttribute("data-review");
    await watch(page);
    await row.locator('[data-act="menu"]').click();
    await expect(row.locator(".lib-menu-list")).toHaveCount(1);
    expect((await changes(page)).filter((c) => c.row !== id && !/lib-rows/.test(c.at))).toEqual([]);

    await page.keyboard.press("Escape");
    const card = await row.evaluate((node) => node.closest("details").getAttribute("data-session"));
    await watch(page);
    await row.locator('[data-act="star"]').click();
    await poll(page);
    expect((await changes(page)).filter((c) => c.row !== id && c.card !== card)).toEqual([]);
  });

  test("scrolled to the end by steps, every card's header is there, and the missing toggle", async ({ page }) => {
    const list = bigList();
    await routeCatalog(page, list);
    await openLibrary(page, helper);
    await expect
      .poll(
        async () => {
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          return page.locator('#lahe-catalog-main [data-act="show-missing"]').count();
        },
        { timeout: 120000, intervals: [50] }
      )
      .toBe(1);
    const ids = await page.locator("#lahe-catalog-main details").evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-session")));
    const shown = new Set(ids.map((id) => id.replace(/:.*$/, "")));
    expect(list.sessions.filter((s) => !shown.has(s.id)).map((s) => s.id)).toEqual([]);
  });

  test("a changed list while a name is being typed keeps the field, its text and its caret", async ({ page }) => {
    const list = bigList();
    await routeCatalog(page, list);
    await openLibrary(page, helper);
    const row = page.locator("#lahe-catalog-main li[data-review]").first();
    const id = await row.getAttribute("data-review");
    await row.locator('[data-act="rename"]').click();
    const input = row.locator("input.lib-rename-input");
    await input.fill("Typing here");
    await input.evaluate((node) => {
      node.setSelectionRange(3, 3);
      window.__field = node;
    });
    for (const session of list.sessions) for (const review of session.reviews) review.total += 1;
    await poll(page);
    expect(id).toBeTruthy();
    expect(await input.evaluate((node) => [node === window.__field, node === document.activeElement, node.value, node.selectionStart])).toEqual([true, true, "Typing here", 3]);
  });
  test("a poll that brings one changed review draws that row, and keeps a half typed name, an open menu and the focus", async ({ page }) => {
    const list = bigList();
    const asked = [];
    let changed = null;
    let stamp = 1;
    await page.route(
      (url) => url.pathname === protocol.route("catalog.list").path,
      (route) => {
        const since = new URL(route.request().url()).searchParams.get("since");
        asked.push(since);
        const top = { attached: list.attached, notice: list.notice, state_dir: list.state_dir, launch: list.launch };
        let body = Object.assign({ stamp: "0a1b2c3d." + stamp }, list);
        if (since !== null) {
          const sessions = changed ? [Object.assign({}, changed.session, { reviews: [changed.review], gone_reviews: [] })] : [];
          if (changed) stamp += 1;
          changed = null;
          body = Object.assign({ stamp: "0a1b2c3d." + stamp, since, sessions, gone: [] }, top);
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
      }
    );
    await openLibrary(page, helper);
    const rows = page.locator("#lahe-catalog-main li[data-review]");
    const named = rows.nth(0);
    await named.locator('[data-act="rename"]').click();
    const input = page.locator("input.lib-rename-input");
    await input.fill("Typing here");
    await input.evaluate((node) => {
      node.setSelectionRange(3, 3);
      window.__field = node;
    });
    const id = await rows.nth(1).getAttribute("data-review");
    const session = list.sessions.find((s) => s.reviews.some((r) => r.id === id));
    const review = session.reviews.find((r) => r.id === id);
    changed = { session, review: Object.assign({}, review, { total: review.total + 40 }) };
    await watch(page);
    await poll(page);
    const made = await changes(page);
    expect(asked[asked.length - 1]).toBe("0a1b2c3d.1");
    expect(made.length).toBeGreaterThan(0);
    expect(made.filter((c) => c.row !== id && !/lib-rows/.test(c.at))).toEqual([]);
    await expect(page.locator('li[data-review="' + id + '"]')).toContainText(String(review.total + 40) + " comments");
    expect(await input.evaluate((node) => [node === window.__field, node === document.activeElement, node.value, node.selectionStart])).toEqual([true, true, "Typing here", 3]);

    await input.press("Escape");
    const open = rows.filter({ has: page.locator('[data-act="menu"]:enabled') }).first();
    await open.locator('[data-act="menu"]').click();
    const focused = await page.evaluate(() => document.activeElement.getAttribute("data-key"));
    changed = { session, review: Object.assign({}, review, { total: review.total + 41 }) };
    await poll(page);
    await expect(page.locator('li[data-review="' + id + '"]')).toContainText(String(review.total + 41) + " comments");
    await expect(page.locator(".lib-menu-list")).toHaveCount(1);
    expect(await page.evaluate(() => document.activeElement.getAttribute("data-key"))).toBe(focused);

    await watch(page);
    await poll(page);
    expect(await changes(page)).toEqual([]);
  });

});
