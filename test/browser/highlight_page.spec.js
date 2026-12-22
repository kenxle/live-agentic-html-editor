/*
read-when: Changing what Lahe writes on the reviewed page, or when a mark, the stylesheet or the host is left behind.
*/

// What Lahe may do to the reviewer's page: one stylesheet, one host element and
// names in the browser's highlight registry, all of them gone after a teardown.
//
// The page loads the built bundle and starts no review, so everything seen here
// is the highlight and pointing modules alone.

"use strict";

const path = require("node:path");

const { test, expect, pollPage } = require("../helpers");

const LAYER = path.join(__dirname, "..", "..", "dist", "lahe-layer.js");

const HTML = [
  "<!doctype html>",
  '<html lang="en"><head><title>Marks</title></head><body>',
  "<main>",
  '<p id="lead" class="lead">Coming back from a layoff is its own training block.</p>',
  '<p id="second">The third week is where it shows, and it shows in the knees.</p>',
  '<section id="whole"><p>Warm up before every session.</p><p>Cool down after every session.</p></section>',
  "</main>",
  "</body></html>"
].join("\n");

async function load(page) {
  await page.setContent(HTML);
  await page.addScriptTag({ path: LAYER });
  await pollPage(page, () => !!(window.LAHE && window.LAHE.highlight && window.LAHE.pointing), undefined, {
    message: "the bundle to register"
  });
  await page.evaluate(() => {
    window.__rangeOver = (selector) => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector(selector));
      return range;
    };
    window.__namesOf = (id) => {
      const range = window.LAHE.highlight.shared.rangeFor(id);
      return Array.from(CSS.highlights.keys()).filter((name) => CSS.highlights.get(name).has(range));
    };
  });
}

test.describe("what Lahe writes on the page", () => {
  test("nothing Lahe added is left after a teardown, and no page element was touched", async ({ page }) => {
    await load(page);
    const got = await page.evaluate(() => {
      const before = document.documentElement.outerHTML;
      const highlights = window.LAHE.highlight.shared;
      const names = window.LAHE.highlight.NAME;
      highlights.surface();
      highlights.paint("a", window.__rangeOver("#lead"), names.COMMENT);
      highlights.paint("b", window.__rangeOver("#second"), names.PROBABLE);
      highlights.paint("c", window.__rangeOver("#whole"), names.ACTIVE);
      window.LAHE.pointing.bestGuess({ fingerprint: { tag: "p", element_id: "lead" } }, document.body);
      highlights.emphasize(window.__rangeOver("#second"));
      highlights.markChanged("k", window.__rangeOver("#lead"));
      highlights.setPageRoom(120);
      highlights.setHidden(true);
      highlights.setHidden(false);
      const mains = document.querySelector("main").outerHTML;
      highlights.teardown();
      return {
        before,
        mains,
        after: document.documentElement.outerHTML,
        names: Array.from(CSS.highlights.keys()).filter((name) => name.startsWith("lahe-"))
      };
    });
    expect(got.before).toContain(got.mains);
    expect(got.after).toBe(got.before);
    expect(got.names).toEqual([]);
  });

  test("a page that replaces its head gets a new stylesheet, and asks for its room again", async ({ page }) => {
    await load(page);
    const got = await page.evaluate(() => {
      const highlights = window.LAHE.highlight.shared;
      highlights.paint("a", window.__rangeOver("#lead"));
      highlights.setPageRoom(40.4);
      highlights.setPageRoom(90);
      const sheet = () => document.querySelector("#lahe-highlight-styles");
      const rooms = () => Array.from(sheet().sheet.cssRules).filter((rule) => rule.cssText.includes(":root::after"));
      const first = { room: highlights.pageRoom(), rules: rooms().map((rule) => rule.cssText) };
      document.head.replaceWith(document.createElement("head"));
      const gone = { room: highlights.pageRoom(), sheets: document.querySelectorAll("style").length };
      highlights.paint("b", window.__rangeOver("#second"));
      const back = {
        sheets: document.querySelectorAll("style[data-lahe-highlight]").length,
        inHead: sheet().parentNode === document.head,
        room: highlights.pageRoom(),
        rules: rooms().length
      };
      highlights.setPageRoom(12);
      highlights.setPageRoom(0);
      return { first, gone, back, removed: rooms().length };
    });
    expect(got.first.room).toBe(90);
    expect(got.first.rules).toHaveLength(1);
    expect(got.first.rules[0]).toContain("height: 90px");
    expect(got.first.rules[0]).toContain("@media not print");
    expect(got.gone).toEqual({ room: 0, sheets: 0 });
    expect(got.back).toEqual({ sheets: 1, inHead: true, room: 0, rules: 0 });
    expect(got.removed).toBe(0);
  });

  test("a registry the page cleared is filled again, with every range", async ({ page }) => {
    await load(page);
    const sizes = await page.evaluate(() => {
      const highlights = window.LAHE.highlight.shared;
      highlights.paint("a", window.__rangeOver("#lead"));
      CSS.highlights.clear();
      highlights.paint("b", window.__rangeOver("#second"));
      return CSS.highlights.get("lahe-comment").size;
    });
    expect(sizes).toBe(2);
  });

  test("closing a box never makes a guess certain, and an emphasis leaves the mark under it", async ({ page }) => {
    await load(page);
    const got = await page.evaluate(() => {
      const highlights = window.LAHE.highlight.shared;
      const names = window.LAHE.highlight.NAME;
      highlights.paint("guess", window.__rangeOver("#lead"), names.PROBABLE);
      highlights.setActive("guess", false);
      highlights.paint("open", window.__rangeOver("#second"), names.ACTIVE);
      highlights.setActive("open", false);
      highlights.emphasize(highlights.rangeFor("guess"));
      return { guess: window.__namesOf("guess").sort(), open: window.__namesOf("open") };
    });
    expect(got.guess).toEqual(["lahe-comment-probable", "lahe-emphasis"]);
    expect(got.open).toEqual(["lahe-comment"]);
    await pollPage(page, () => window.LAHE.highlight.shared.emphasisRange() === null, undefined, {
      message: "the emphasis to pass"
    });
    expect(await page.evaluate(() => window.__namesOf("guess"))).toEqual(["lahe-comment-probable"]);
  });

  test("a wash over a whole container for a short quote is refused, and clears what was there", async ({ page }) => {
    await load(page);
    const got = await page.evaluate(() => {
      const highlights = window.LAHE.highlight.shared;
      highlights.paint("a", window.__rangeOver("#lead"));
      const refused = highlights.paint("a", window.__rangeOver("#whole"), undefined, "Warm up");
      highlights.emphasize(window.__rangeOver("#lead"));
      const emphasis = highlights.emphasize(window.__rangeOver("#whole"), "Warm up");
      const block = highlights.paint("b", window.__rangeOver("#second"), undefined, "knees");
      return {
        refused,
        a: highlights.rangeFor("a"),
        emphasis,
        stillEmphasized: highlights.emphasisRange(),
        block: String(block)
      };
    });
    expect(got.refused).toBeNull();
    expect(got.a).toBeNull();
    expect(got.emphasis).toBeNull();
    expect(got.stillEmphasized).toBeNull();
    expect(got.block).toContain("knees");
  });

  test("there is one host, on the body, with a closed root, made again when it is gone", async ({ page }) => {
    await load(page);
    const got = await page.evaluate(() => {
      const highlights = window.LAHE.highlight.shared;
      const first = highlights.surface();
      const same = highlights.surface().host === first.host;
      const made = {
        same,
        onBody: first.host.parentNode === document.body,
        open: first.host.shadowRoot !== null,
        fixed: getComputedStyle(first.host).position,
        pointer: getComputedStyle(first.host).pointerEvents,
        chrome: first.host.getAttribute("data-lahe")
      };
      const style = highlights.addSurfaceStyle("k", "p{color:red}");
      const again = highlights.addSurfaceStyle("k", "p{color:red}") === style;
      first.host.remove();
      const next = highlights.surface();
      const restyled = highlights.addSurfaceStyle("k", "p{color:red}");
      let thrown = "";
      highlights.teardown();
      const stranger = document.createElement("div");
      stranger.id = "lahe-surface-root";
      document.body.append(stranger);
      try {
        highlights.surface();
      } catch (error) {
        thrown = error.message;
      }
      return {
        made,
        again,
        renewed: next.host !== first.host,
        restyled: restyled.getRootNode() === next.root,
        thrown,
        hosts: document.querySelectorAll("#lahe-surface-root").length
      };
    });
    expect(got.made).toEqual({ same: true, onBody: true, open: false, fixed: "fixed", pointer: "none", chrome: "chrome" });
    expect(got.again).toBe(true);
    expect(got.renewed).toBe(true);
    expect(got.restyled).toBe(true);
    expect(got.thrown).toContain("this would be the second one");
    expect(got.hosts).toBe(1);
  });
});
