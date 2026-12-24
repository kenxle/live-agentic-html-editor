/*
read-when: A browser spec needs comments and the Active tab on a page without the whole boot, or reads the rail beside them.
*/

// The Active tab in a real rail, for specs that load the layer themselves.

"use strict";

const { expect, pollUntil } = require("../../helpers");
const { toolsBundle } = require("./bundles");

/** The layer, plus window.__commentTab(comments, reviewId) for the page's own boot. */
async function addLayer(page) {
  await page.addScriptTag({ content: await toolsBundle() });
  await page.evaluate(function () {
    window.__commentTab = function (comments, reviewId) {
      var LAHE = window.LAHE;
      var store = LAHE.store.shared;
      var rail = LAHE.overlay.createRail({ store: store, reviewId: reviewId });
      rail.mount();
      var tab = LAHE.tabActive.createActiveTab({
        comments: comments,
        store: store,
        reviewId: reviewId,
        overlay: rail,
        host: rail.tabBody("active")
      });
      tab.mount();
      return { rail: rail, tab: tab };
    };
  });
}

/** The left edge of what the rail paints, its shadow included. */
function railLeftEdge(page) {
  return page.evaluate(function () {
    var geometry = window.__lahe.rail.geometry();
    if (geometry.rail) return geometry.rail.left - 48;
    return geometry.pill.left - 28;
  });
}

function centerOf(rect) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** The text of the rail's shortcuts panel, opened from its menu with real clicks. */
async function shortcutsText(page) {
  const menu = () => page.evaluate(() => window.__lahe.rail.menuInfo());
  const before = await menu();
  expect(before.present, "the rail's head carries a menu button").toBe(true);
  const button = centerOf(before.rect);
  await page.mouse.click(button.x, button.y);
  const open = await pollUntil(async () => {
    const got = await menu();
    return got.open ? got : null;
  }, { message: "the header menu to open on a click" });
  let items = open.items;
  if (!items.some((one) => one.label === "Keyboard shortcuts")) {
    for (const name of ["Export review", "View"]) {
      const group = items.filter((one) => one.label === name)[0];
      if (!group) continue;
      const at = centerOf(group.rect);
      await page.mouse.click(at.x, at.y);
      items = (await menu()).items;
      if (items.some((one) => one.label === "Keyboard shortcuts")) break;
    }
  }
  const item = items.filter((one) => one.label === "Keyboard shortcuts")[0];
  expect(item, "the menu holds Keyboard shortcuts").toBeTruthy();
  const at = centerOf(item.rect);
  await page.mouse.click(at.x, at.y);
  return pollUntil(async () => {
    return page.evaluate(() => {
      const root = window.__lahe.rail.tabBody("active").getRootNode();
      const panel = root.querySelector(".keyspanel");
      if (!panel || panel.getAttribute("data-shown") !== "open") return null;
      return panel.textContent;
    });
  }, { message: "the shortcuts panel to open from the menu" });
}

module.exports = { addLayer, railLeftEdge, shortcutsText };
