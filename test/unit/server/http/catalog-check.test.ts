/*
 * read-when: Changing src/server/http/catalog-check.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECK } from "../../../../src/contract/request-checks.ts";
import type { HeaderValue } from "../../../../src/contract/request-checks.ts";
import { CATALOG_ROUTES } from "../../../../src/contract/routes.ts";
import type { CatalogRouteName } from "../../../../src/contract/routes.ts";
import { checkCatalogRequest, createCatalogState } from "../../../../src/server/http/catalog-check.ts";

const CATALOG = { token: "t".repeat(43), port: 5000, pagesPort: 6000 };

function request(routeName: CatalogRouteName, extra: Record<string, HeaderValue>) {
  return { routeName, headers: { host: "library.lahe.localhost:6000", ...extra } };
}

const NAVIGATE = { "sec-fetch-site": "same-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
const SITES = ["none", "same-origin", "same-site", "cross-site"];

test("the Library page accepts a top-level navigation from any site, including cross-site", () => {
  for (const site of SITES) {
    assert.equal(checkCatalogRequest(request("catalog.page", { ...NAVIGATE, "sec-fetch-site": site }), CATALOG).ok, true, site);
  }
});

const WEBKIT_CLICK = { "sec-fetch-site": "cross-site", "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" };
const CHROMIUM_CLICK = { "sec-fetch-dest": "document", "sec-fetch-mode": "navigate", "sec-fetch-site": "same-site", "sec-fetch-user": "?1" };

test("the Library page accepts the exact header sets WebKit, Chromium and Firefox send for a click on a link", () => {
  for (const headers of [WEBKIT_CLICK, CHROMIUM_CLICK]) {
    assert.equal(checkCatalogRequest(request("catalog.page", headers), CATALOG).ok, true, JSON.stringify(headers));
  }
  for (const headers of [
    { ...WEBKIT_CLICK, "sec-fetch-dest": "iframe" },
    { ...WEBKIT_CLICK, "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" },
    { ...CHROMIUM_CLICK, "sec-fetch-dest": "iframe" }
  ]) {
    assert.equal(checkCatalogRequest(request("catalog.page", headers), CATALOG).ok, false, JSON.stringify(headers));
  }
});

test("the Library page accepts a request with no Sec-Fetch headers at all", () => {
  assert.equal(checkCatalogRequest(request("catalog.page", {}), CATALOG).ok, true);
});

test("the Library page still refuses a request that is not a top-level navigation: a cross-site fetch, an iframe, an embed", () => {
  const cases: Record<string, string>[] = [];
  for (const site of ["same-site", "cross-site"]) {
    for (const [mode, dest] of [
      ["navigate", "iframe"], ["navigate", "frame"], ["navigate", "embed"], ["navigate", "object"],
      ["cors", "empty"], ["no-cors", "empty"], ["no-cors", "script"], ["same-origin", "empty"]
    ] as const) {
      cases.push({ "sec-fetch-site": site, "sec-fetch-mode": mode, "sec-fetch-dest": dest });
    }
    cases.push({ "sec-fetch-site": site });
    cases.push({ "sec-fetch-site": site, "sec-fetch-mode": "navigate" });
    cases.push({ "sec-fetch-site": site, "sec-fetch-dest": "document" });
  }
  cases.push({ "sec-fetch-mode": "cors" });
  for (const headers of cases) {
    const result = checkCatalogRequest(request("catalog.page", headers), CATALOG);
    assert.equal(result.ok, false, JSON.stringify(headers));
    assert.equal("check" in result ? result.check : null, CHECK.SEC_FETCH_SITE);
  }
});

test("no Library route but the page takes a navigation or a request with no Sec-Fetch headers", () => {
  for (const { name } of CATALOG_ROUTES) {
    if (name === "catalog.page") continue;
    for (const headers of [NAVIGATE, { ...NAVIGATE, "sec-fetch-site": "cross-site" }, {}]) {
      assert.equal(checkCatalogRequest(request(name, headers), CATALOG).ok, false, name + " " + JSON.stringify(headers));
    }
  }
});

const GOOD_POST = {
  host: "127.0.0.1:5000",
  "sec-fetch-site": "same-origin",
  "x-lahe-client": "catalog",
  "content-type": "application/json",
  "x-lahe-token": CATALOG.token,
  origin: "http://127.0.0.1:5000"
};

test("the checks run in order, and a request wrong in every way is named for the first", () => {
  const headers: Record<string, HeaderValue> = {
    host: "evil.example",
    "sec-fetch-site": "cross-site",
    "x-lahe-client": "layer",
    "content-type": "text/plain",
    "x-lahe-token": "wrong",
    origin: "null"
  };
  const named = () => {
    const result = checkCatalogRequest({ routeName: "catalog.open", headers }, CATALOG);
    return result.ok ? "passed" : result.log;
  };
  const steps = [
    ["host", "(evil.example)"],
    ["sec-fetch-site", "(cross-site)"],
    ["x-lahe-client", ""],
    ["content-type", "(text/plain)"],
    ["x-lahe-token", ""],
    ["origin", "(null)"]
  ] as const;
  const checks = ["host", "sec_fetch_site", "custom_header", "content_type", "token", "origin"];
  for (const [at, [header, detail]] of steps.entries()) {
    assert.equal(named(), "refused catalog.open: check " + String(checks[at]) + " failed" + (detail === "" ? "" : " " + detail));
    headers[header] = GOOD_POST[header];
  }
  assert.equal(named(), "passed");
});

test("a missing header is named none, and a pass carries no origin", () => {
  const without = (name: string) => {
    const headers: Record<string, HeaderValue> = { ...GOOD_POST, [name]: undefined };
    const result = checkCatalogRequest({ routeName: "catalog.open", headers }, CATALOG);
    return result.ok ? "passed" : result.log;
  };
  assert.equal(without("sec-fetch-site"), "refused catalog.open: check sec_fetch_site failed (none)");
  assert.equal(without("content-type"), "refused catalog.open: check content_type failed (none)");
  assert.equal(without("origin"), "refused catalog.open: check origin failed (none)");
  assert.equal(without("host"), "refused catalog.open: check host failed (null)");
  assert.deepEqual(checkCatalogRequest({ routeName: "catalog.open", headers: GOOD_POST }, CATALOG), {
    ok: true,
    review: null,
    origin: null
  });
});

test("the Host is a loopback name at the server's port in any case, or exactly the library name", () => {
  const passes = (host: string, catalog: { token: string; port: number | null; pagesPort: number | null } | null) =>
    checkCatalogRequest({ routeName: "catalog.page", headers: { host } }, catalog).ok;
  for (const host of ["127.0.0.1:5000", "LOCALHOST:5000", "library.lahe.localhost:6000", "library.lahe.localhost"]) {
    assert.equal(passes(host, CATALOG), true, host);
  }
  for (const host of ["LIBRARY.lahe.localhost", "Library.lahe.localhost:6000", "127.0.0.1:5001", "127.0.0.1", "[::1]:5000", "a.lahe.localhost:6000"]) {
    assert.equal(passes(host, CATALOG), false, host);
  }
  assert.equal(passes("library.lahe.localhost", { ...CATALOG, pagesPort: null }), false);
  assert.equal(passes("127.0.0.1:null", { ...CATALOG, port: null }), false);
  assert.equal(passes("127.0.0.1:5000", null), false);
});

test("a server start has a new token, no ports until they are set, and the last time it was seen", () => {
  const state = createCatalogState();
  assert.match(state.token, /^[0-9a-f]{64}$/);
  assert.notEqual(createCatalogState().token, state.token);
  assert.equal(state.port, null);
  assert.equal(state.pagesPort, null);
  assert.equal(state.seenAt(), null);
  state.markSeen(0);
  assert.equal(state.seenAt(), "1970-01-01T00:00:00.000Z");
  state.markSeen("2026-03-04T05:06:07.000Z");
  assert.equal(state.seenAt(), "2026-03-04T05:06:07.000Z");
  state.markSeen(new Date(1000));
  assert.equal(state.seenAt(), "1970-01-01T00:00:01.000Z");
});
