/*
read-when: Writing or debugging a spec that needs the real library on a page the fixtures do not serve.
*/

// Putting the real library on a page the library's own fixtures do not serve.
//
// Owner: 2D (living in the page). Not a harness file: it is support for 2D's
// specs, and it lives under test/browser rather than test/helpers because
// test/helpers is 0B's and frozen to me.
//
// The problem it solves. 0C's app fixture (test/fixtures/app/) is a real node
// application: it serves its own HTML, and nothing in it knows about the tool.
// That is the point of it, so it stays that way. To review it, the library has
// to arrive the way it arrives in a host application: ONE SCRIPT TAG carrying
// protocol.js's three attributes. So this module routes the page's own document
// responses through Playwright and appends that one tag before </body>, and
// serves the bundle from a path on the same origin (so a page under
// script-src 'self' can load it). The bundle is built in memory from this
// worktree's source by bundles.js, not read from dist/, so a spec always tests
// the source in front of it and never whatever dist/ last held.
//
// Three rules it keeps, all of them load-bearing for what 2D asserts:
//
//   1. GET document requests only. A POST goes through untouched, so the app
//      fixture's form still does its own 303 and the browser's URL still ends
//      up where the app put it.
//   2. The tag is a REAL tag with REAL attributes, so boot reads its config the
//      way it does in a host app (document.currentScript, then the selector).
//   3. Response headers are preserved. The CSP specs depend on the app's own
//      Content-Security-Policy header surviving the rewrite.
//   4. The helper's origin is excluded from the matcher, so nothing here stands
//      in front of the library's own calls.
//
// THE ONE THING THIS CANNOT DO: be used on a page that talks to a LIVE helper.
// Measured at CP2: while any page.route handler is registered, cross-origin
// requests from that page never leave the browser at all. Not blocked by CORS,
// not refused by the server -- the helper's log shows nothing arrived, and the
// page sees a bare "Failed to fetch", which the library correctly reads as a
// helper that is down. Excluding the helper's URL from the matcher does not help
// (the exclusion works; the requests still die), and page.unrouteAll() makes the
// same fetch reach the helper immediately, which is what pins the cause.
//
// So a spec that needs the library talking to a running helper on 0C's app
// fixture asks the FIXTURE to carry the script tag instead:
// startAppServer({ layer: { review, token, helper } }), which is also closer to
// the shipped install (D1: the host application's layout gets one line). This
// module stays for the specs whose helper is deliberately dead or absent.

"use strict";

const protocol = require("../../../src/contract/script-tag.ts");
const { layerBundle, toolsBundle } = require("./bundles.js");

// Same-origin by construction, so 'self' covers it under any CSP the app sends.
const BUNDLE_ROUTE = "/__lahe/lahe-layer.js";

function scriptTagFor(config) {
  const attrs = protocol.SCRIPT_ATTR;
  return (
    '<script src="' +
    BUNDLE_ROUTE +
    '" ' +
    attrs.REVIEW +
    '="' +
    config.review +
    '" ' +
    attrs.TOKEN +
    '="' +
    config.token +
    '" ' +
    attrs.HELPER +
    '="' +
    config.helper +
    '"' +
    // A notes review (`lahe write`) marks its script tag, and only a notes
    // review opens an empty page ready to type. protocol.SCRIPT_ATTR.NOTES is
    // F3's; the literal is the fallback until that lands on this branch.
    (config.notes === true ? " " + (attrs.NOTES || "data-lahe-notes") + '="true"' : "") +
    // A page the helper serves itself carries the document mark, and only
    // there do choice groups arm (choice buttons). Opt-in, as on the helper.
    (config.document === true ? " " + attrs.DOCUMENT + '="' + protocol.DOCUMENT_ON + '"' : "") +
    "></script>"
  );
}

/**
 * Add the library to every HTML document this page loads.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{review: string, token: string, helper: string}} config
 */
async function withLayer(page, config) {
  const bundle = await layerBundle();
  const tag = scriptTagFor(config);
  const helperOrigin = config.helper ? String(config.helper).replace(/\/+$/, "") : null;

  const notTheHelper = function (url) {
    return !helperOrigin || String(url).indexOf(helperOrigin) !== 0;
  };

  await page.route(notTheHelper, async function (route, request) {
    if (request.method() !== "GET" || request.resourceType() !== "document") {
      return route.continue();
    }
    const response = await route.fetch();
    const type = String(response.headers()["content-type"] || "");
    if (type.indexOf("text/html") === -1) return route.fulfill({ response });
    const body = await response.text();
    if (body.indexOf("</body>") === -1) {
      throw new Error("with_layer: the document has no </body> to inject before:\n" + body.slice(0, 200));
    }
    return route.fulfill({ response: response, body: body.replace("</body>", tag + "\n</body>") });
  });

  // Registered LAST on purpose: Playwright matches route handlers in reverse
  // registration order, so the catch-all above would otherwise swallow this and
  // send the bundle request on to an app server that has never heard of it.
  await page.route("**" + BUNDLE_ROUTE, function (route) {
    return route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" },
      body: bundle
    });
  });
}

/**
 * Names on window.LAHE that keep no state of their own, for a page that already
 * runs the shipped file: reading a block, minting a reference, making an event.
 * The running copy is not touched, and what a copy is doing (replay, protection,
 * the store) is not there on purpose: read it off window.__lahe.handle.
 */
async function addTools(page) {
  await page.addScriptTag({ content: await toolsBundle() });
}

module.exports = { withLayer, addTools, BUNDLE_ROUTE, scriptTagFor };
