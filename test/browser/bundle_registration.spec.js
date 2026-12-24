/*
read-when: Changing what the shipped review layer or the Library page's script puts on the page's window.
not-for: The build's own rules over a stand-in window; see test/unit/build_layer.test.js.
*/

// The two browser files, as npm run build:layer builds them, in a real browser.
//
// The review layer puts two names on window.LAHE, `version` and `layer`, and
// leaves what a page has there. The names of its modules are not on it: a spec
// that reads one loads toolsBundle() instead (support/bundles.js).
//
// The Library page: one built file holds everything the page needs. With no token
// on the page, the page script stops and says the token is missing.

"use strict";

const { test, expect } = require("../helpers");
const { layerBundle, libraryBundle } = require("./support/bundles");

const PAGE_URL = "http://bundles.test/";

async function openPage(page, body) {
  await page.route(PAGE_URL, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><html><head><title>Bundles</title></head><body>" + body + "</body></html>"
    })
  );
  await page.goto(PAGE_URL);
}

test("the layer puts its version and one way in on window.LAHE, and leaves what the page has there", async ({ page }) => {
  await openPage(page, "<p>A page under review.</p>");
  await page.evaluate(() => {
    window.LAHE = { mine: "kept" };
  });
  await page.addScriptTag({ content: await layerBundle() });
  const seen = await page.evaluate(() => {
    const { LAHE } = window;
    return { names: Object.keys(LAHE).sort(), mine: LAHE.mine, version: LAHE.version, layer: Object.keys(LAHE.layer).sort(), own: LAHE.layer.VERSION };
  });
  expect(seen.names).toEqual(["layer", "mine", "version"]);
  expect(seen.mine).toBe("kept");
  expect(seen.version).toMatch(/^\d+\.\d+\.\d+\+[0-9a-f]{12}$/);
  expect(seen.own).toBe(seen.version);
  expect(seen.layer).toEqual([
    "SKIPPED_FRAMED",
    "VERSION",
    "boot",
    "booted",
    "frameDecision",
    "isFramed",
    "readScriptConfig",
    "resolveConfig",
    "skipped"
  ]);
});

test("the Library page bundle says the token is missing, and puts nothing of its own on window.LAHE", async ({ page }) => {
  await openPage(page, '<p id="lahe-catalog-status"></p><p id="lahe-catalog-agent"></p><input id="lahe-catalog-search"><select id="lahe-catalog-project"></select><div id="lahe-catalog-banner"></div><main id="lahe-catalog-main"></main><dialog id="lahe-catalog-confirm"></dialog>');
  await page.addScriptTag({ content: await libraryBundle() });
  const seen = await page.evaluate(() => {
    return { status: document.getElementById("lahe-catalog-status").textContent, lahe: typeof window.LAHE };
  });
  expect(seen.status).toBe("The Library token is missing. Reload this page.");
  expect(seen.lahe).toBe("undefined");
});
