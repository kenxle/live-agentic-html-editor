// read-when: Changing how a top-level navigation to the Library page is allowed or refused by Fetch Metadata headers, or when its tests fail.

// Any top-level navigation to the Library page opens it: a link in a document
// or an email, a bookmark, a typed address, from any site. The browser says so
// with Sec-Fetch-Mode navigate and Sec-Fetch-Dest document, whatever
// Sec-Fetch-Site says, and a request with no Sec-Fetch headers at all (a
// program, an old browser) is not a page asking for a response it can read.
//
// What keeps that safe: a cross-site navigation cannot read the page it
// loads, the page cannot be framed (X-Frame-Options and frame-ancestors), its
// Cross-Origin-Opener-Policy cuts any opener off, nothing on it acts on its
// URL, and every Library API route still needs the token, the exact Origin,
// JSON and the custom header. A cross-site fetch or iframe asking for the page
// is still refused, so a page cannot pull the token into a script.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const protocol = Object.assign({}, require("../../src/contract/headers.ts"), require("../../src/contract/routes.ts"));
const pageRoutes = Object.assign({}, require("../../src/server/sites/site-registry.ts"), require("../../src/server/sites/page-paths.ts"), require("../../src/server/sites/recorded-files.ts"), require("../../src/server/sites/gone-worktree.ts"), require("../../src/server/sites/moved-page.ts"), require("../../src/server/sites/old-origins.ts"), require("../../src/server/sites/page-files.ts"), require("../../src/server/sites/file-review.ts"), require("../../src/server/sites/page-records.ts"), require("../../src/server/sites/named-files.ts"), require("../../src/server/sites/page-render.ts"), require("../../src/server/sites/site-render.ts"), require("../../src/server/sites/served-tag.ts"), require("../../src/server/sites/page-answers.ts"), require("../../src/server/sites/page-routes.ts"), require("../../src/server/sites/lahe-pages.ts"));
const { sitesWorld, raw } = require("../helpers/sites_world.js");

const NAVIGATE = { "sec-fetch-site": "same-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };

test("a served unknown-name page links to the Library at the pages port", async (t) => {
  const w = await sitesWorld(t);
  const port = w.helper.pagesPort;
  const res = await raw(port, { path: "/", headers: { host: "nobody.lahe.localhost:" + port } });
  assert.equal(res.status, 404);
  assert.ok(res.text.includes('href="http://library.lahe.localhost:' + port + '/catalog"'), res.text);
});

test("the Library page cannot be framed", async (t) => {
  const w = await sitesWorld(t);
  const port = w.helper.pagesPort;
  const res = await raw(port, { path: "/catalog", headers: Object.assign({ host: "library.lahe.localhost:" + port }, NAVIGATE) });
  assert.equal(res.status, 200);
  assert.equal(res.headers["x-frame-options"], "DENY");
  assert.match(res.headers["content-security-policy"], /frame-ancestors 'none'/);
});

const CROSS_SITE_NAVIGATE = { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", referer: "http://evil.example/page" };

test("a cross-site top-level navigation to the Library gets the page, over HTTP", async (t) => {
  const w = await sitesWorld(t);
  const port = w.helper.pagesPort;
  const res = await raw(port, { path: "/catalog", headers: Object.assign({ host: "library.lahe.localhost:" + port }, CROSS_SITE_NAVIGATE) });
  assert.equal(res.status, 200, res.text.slice(0, 200));
  assert.match(res.text, /Lahe Library/);
  // Reached through the API port's loopback name too, as a bookmark would.
  const viaApi = await raw(w.helper.port, { path: "/catalog", headers: Object.assign({ host: "127.0.0.1:" + w.helper.port }, CROSS_SITE_NAVIGATE) });
  assert.equal(viaApi.status, 200);
  // And with no Sec-Fetch headers at all.
  const bare = await raw(port, { path: "/catalog", headers: { host: "library.lahe.localhost:" + port } });
  assert.equal(bare.status, 200);
});

test("a cross-site fetch or iframe request for the Library page is refused, and carries no token", async (t) => {
  const w = await sitesWorld(t);
  const port = w.helper.pagesPort;
  for (const extra of [
    { "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" },
    { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" },
    { "sec-fetch-site": "same-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "empty" }
  ]) {
    const res = await raw(port, { path: "/catalog", headers: Object.assign({ host: "library.lahe.localhost:" + port }, extra) });
    assert.equal(res.status, 403, JSON.stringify(extra));
    assert.ok(!res.text.includes(protocol.CATALOG_TOKEN_META), "a refusal never carries the token");
  }
});

test("an API call from another origin is refused, with or without the token", async (t) => {
  const w = await sitesWorld(t);
  const port = w.helper.pagesPort;
  const host = "library.lahe.localhost:" + port;
  const page = await raw(port, { path: "/catalog", headers: { host, "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } });
  const token = new RegExp('<meta name="' + protocol.CATALOG_TOKEN_META + '" content="([^"]*)"').exec(page.text)[1];
  for (const name of ["catalog.list", "catalog.open", "catalog.star", "catalog.rename", "catalog.request"]) {
    const r = protocol.route(name);
    const attempt = (extra) => raw(port, {
      method: r.method,
      path: r.path,
      headers: Object.assign({
        host,
        "sec-fetch-site": "same-origin",
        [protocol.HEADER.CLIENT]: protocol.CLIENT_CATALOG,
        [protocol.HEADER.TOKEN]: token,
        "content-type": protocol.JSON_CONTENT_TYPE,
        origin: "http://" + host
      }, extra),
      body: r.method === "POST" ? JSON.stringify({ review: "none" }) : undefined
    });
    // The positive control: the same call, as the page makes it, passes the checks.
    assert.notEqual((await attempt({})).status, 403, name + " passes the checks from its own page");
    for (const extra of [
      { "sec-fetch-site": "cross-site", origin: "http://evil.example" },
      { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" },
      // A POST's Origin must be the page's own. (A GET's guard is Sec-Fetch-Site.)
      ...(r.method === "POST" ? [{ origin: "http://evil.example" }, { origin: "null" }] : []),
      { [protocol.HEADER.TOKEN]: "x".repeat(64) },
      { [protocol.HEADER.CLIENT]: undefined },
      ...(r.method === "POST" ? [{ "content-type": "text/plain" }] : [])
    ]) {
      const res = await attempt(extra);
      assert.ok(res.status >= 400 && res.status < 500, name + " " + JSON.stringify(extra) + " -> " + res.status);
    }
  }
});

test("the Library page cannot be framed and cuts off any opener", async (t) => {
  const w = await sitesWorld(t);
  const port = w.helper.pagesPort;
  const res = await raw(port, { path: "/catalog", headers: Object.assign({ host: "library.lahe.localhost:" + port }, CROSS_SITE_NAVIGATE) });
  assert.equal(res.status, 200);
  assert.equal(res.headers["x-frame-options"], "DENY");
  assert.match(res.headers["content-security-policy"], /frame-ancestors 'none'/);
  assert.equal(res.headers["cross-origin-opener-policy"], "same-origin");
  const refused = await raw(port, { path: "/catalog", headers: { host: "library.lahe.localhost:" + port, "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" } });
  assert.equal(refused.headers["cross-origin-opener-policy"], "same-origin", "refusals carry it too");
});

test("the assets are unchanged: a cross-site navigation does not open an asset", async (t) => {
  const w = await sitesWorld(t);
  const port = w.helper.pagesPort;
  const res = await raw(port, { path: "/catalog/assets/lahe-library.js", headers: Object.assign({ host: "library.lahe.localhost:" + port }, CROSS_SITE_NAVIGATE) });
  assert.equal(res.status, 403);
});

test("nothing on the Library page acts on load from its URL: no script reads the query or the fragment", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const dir = path.join(__dirname, "..", "..", "src", "browser", "library-page");
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".ts"));
  assert.ok(files.includes("main.ts"), "the page's script is here");
  for (const file of files) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    assert.doesNotMatch(text, /location\s*\.\s*(search|hash|href|pathname)\b(?!\s*=[^=])/, file + " reads the page's own URL");
    assert.doesNotMatch(text, /URLSearchParams/, file);
  }
  const page = require("../../src/server/library/page.ts").renderPage("tok");
  assert.doesNotMatch(page, /<script(?![^>]*\bsrc=)/, "no inline script");
});
