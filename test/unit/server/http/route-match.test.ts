/*
 * read-when: Changing src/server/http/route-match.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { isCatalogPath, matchCatalogRoute, matchRoute } from "../../../../src/server/http/route-match.ts";

test("the Library's path is matched raw, so a way out of the assets stays an asset name", () => {
  const match = matchCatalogRoute("GET", "/catalog/assets/../../lahe/v1/catalog/list?x=1");
  assert.equal(match?.route.name, "catalog.asset");
  assert.equal(match.assetName, "../../lahe/v1/catalog/list");
  assert.equal(isCatalogPath("/catalog/assets/anything"), true);
  assert.equal(isCatalogPath("/catalogue"), false);
});

test("a route is a method and a whole path", () => {
  assert.equal(matchRoute("get", "/lahe/v1/health")?.name, "health");
  assert.equal(matchRoute("POST", "/lahe/v1/health"), null);
  assert.equal(matchRoute("GET", "/lahe/v1/health/"), null);
});
