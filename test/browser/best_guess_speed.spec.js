// read-when: The best-guess pass for a lost comment is slow in a real browser,
// or you change how the anchor engine reads a page.
//
// test/unit/best_guess_speed.test.js and
// test/unit/browser/review-layer/anchoring/reading-session.test.ts prove the
// cost and the sameness over a simulated DOM. This file proves both on a real
// one: Chromium's text nodes, live child collections and the whitespace
// a real page carries.
//
// The page is the generated knowledge tree (4,000 elements, 26 deep, few
// headings), the shape of the Seneschal page that froze for 26 seconds on
// every load because of one lost comment. The layer bundle is built in memory
// from source, as in anchor_engine.spec.js, so dist/ is not needed.

"use strict";

const { test, expect } = require("../helpers");
const sim = require("../helpers/simulated_page.js");
const { toolsBundle } = require("./support/bundles");

// Attributes read per element of the page. One shared reading asks each element
// a handful of times; a pass that reads the page again for each element asks
// thousands. A count, so a slow machine cannot fail it.
const CALLS_PER_ELEMENT = 40;

// The page is answered by Playwright at an http address rather than set on
// about:blank: the whole layer loads, and its store reads localStorage as it
// loads, which about:blank refuses.
const PAGE_URL = "http://knowledge-tree.test/";

async function loadKnowledgeTree(page) {
  // Whitespace between the tags, as a hand-written page has, so the real
  // text nodes the simulated DOM lacks are on this page.
  const html = sim.toHtml(sim.knowledgeTreeSpec()).replace(/></g, ">\n  <");
  await page.route(PAGE_URL, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><html><head><title>Knowledge tree</title></head>" + html + "</html>"
    })
  );
  await page.goto(PAGE_URL);
  await page.addScriptTag({ content: await toolsBundle() });
  expect(await page.evaluate(() => typeof window.LAHE.pointing.bestGuess)).toBe("function");
}

test("the best guess for a lost comment on a 4,000-element page reads the page once", async ({ page }) => {
  await loadKnowledgeTree(page);
  const result = await page.evaluate((targetPath) => {
    const anchor = window.LAHE.anchor;
    const pointing = window.LAHE.pointing;
    let target = document.body;
    targetPath.forEach((i) => (target = target.children[i]));
    const ref = anchor.mint({ element: target, root: document });
    target.textContent = "Rewritten by the agent so nothing matches the stored words.";
    const lost = anchor.resolve(ref, document).element === null;
    const getAttribute = Element.prototype.getAttribute;
    let calls = 0;
    Element.prototype.getAttribute = function (name) {
      calls += 1;
      return getAttribute.call(this, name);
    };
    const guess = pointing.bestGuess(ref, document);
    Element.prototype.getAttribute = getAttribute;
    return {
      count: document.body.querySelectorAll("*").length,
      minted: ref.ok,
      lost: lost,
      found: guess.element === target,
      calls: calls
    };
  }, sim.TARGET_PATH);
  expect(result.count).toBeGreaterThan(3800);
  expect(result.minted).toBe(true);
  expect(result.lost).toBe(true);
  expect(result.found).toBe(true);
  expect(result.calls, "attributes read by one best guess").toBeLessThan(result.count * CALLS_PER_ELEMENT);
});

test("on a real page, heading, path and context read the same from one shared reading", async ({ page }) => {
  await loadKnowledgeTree(page);
  const result = await page.evaluate(() => {
    const anchor = window.LAHE.anchor;
    const scope = anchor.scopeOf(document, null);
    const nodes = [];
    let seen = 0;
    anchor.eachElement(scope, (node) => {
      if (seen % 5 === 0) nodes.push(node);
      seen += 1;
    });
    const refs = [
      { prefix: "", suffix: "" },
      { prefix: "abcdefghijkl", suffix: "abcdefghijklmnop" },
      { prefix: "x".repeat(300), suffix: "y".repeat(300), context_level: 2 }
    ];
    const read = () =>
      nodes.map((node) => ({
        heading: anchor.headingOf(node, scope),
        path: anchor.pathOf(node, scope),
        fingerprint: anchor.fingerprintOf(node, scope),
        context: refs.map((ref) => anchor.foundContextFor(node, scope, ref))
      }));
    const walked = read();
    const indexed = anchor.withPageReading(document, read);
    const differ = [];
    for (let i = 0; i < nodes.length && differ.length < 5; i += 1) {
      if (JSON.stringify(walked[i]) !== JSON.stringify(indexed[i])) {
        differ.push({ i: i, walked: walked[i], indexed: indexed[i] });
      }
    }
    return {
      count: seen,
      headings: new Set(walked.map((r) => r.heading)).size,
      differ: differ
    };
  });
  expect(result.count).toBeGreaterThan(3800);
  expect(result.headings).toBeGreaterThan(2);
  expect(result.differ).toEqual([]);
});
