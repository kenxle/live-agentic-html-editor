// read-when: Changing how the helper accepts the `.lahe` ending and the port-free address in Host and Origin checks, or when its tests fail.

// The `.lahe` ending and the port-free address, as the core sees them
// (stable addresses Step 3, with lahe-names 6.0 to 6.2).
//
// The Host check and the Origin check accept `<name>.lahe` only once the
// helper has proved its own name server answers `.lahe` lookups on this
// computer (addresses.js), and never for the Library. A port-free
// `<name>.lahe.localhost` is always accepted as an origin: it is the port-80
// forward, and the name cannot be answered by anyone else. site.bind prints
// the port the helper has proved, 80 once the forward is checked.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const protocol = require("../../src/contract/routes.ts");
const routes = Object.assign({}, require("../../src/server/http/routes.ts"), require("../../src/server/http/route-match.ts"));
const pageRoutes = Object.assign({}, require("../../src/server/sites/site-registry.ts"), require("../../src/server/sites/page-files.ts"));
const sitesModule = require("../../src/server/sites/sites.ts");
const { sitesWorld, writeFile, raw, tempRoot } = require("../helpers/sites_world.js");

const PAGE = "<!doctype html><html><head><title>t</title></head><body><p>hello</p></body></html>";

// --- the Origin check ------------------------------------------------------------

test("fileForPage follows the same rule for a .lahe origin", (t) => {
  const root = tempRoot("lahe-names-file-");
  const home = path.join(root, "home");
  const dir = path.join(root, "state");
  fs.mkdirSync(home);
  fs.mkdirSync(dir);
  const folder = path.join(home, "ws", "repo", "docs");
  const page = writeFile(folder, "page.html", PAGE);
  const sites = sitesModule.createSites({ dir, home });
  sites.load();
  const bound = sites.bind({ root: fs.realpathSync(folder), mode: "folder", entry: "page.html" });
  let verified = false;
  pageRoutes.activate(dir, { sites, pagesPort: 1483, laheNames: () => verified });
  t.after(() => pageRoutes.deactivate(dir));
  assert.equal(pageRoutes.fileForPage(dir, "http://" + bound.name + ".lahe", "/page.html"), null);
  assert.equal(pageRoutes.fileForPage(dir, "http://" + bound.name + ".lahe.localhost", "/page.html"), fs.realpathSync(page));
  verified = true;
  assert.equal(pageRoutes.fileForPage(dir, "http://" + bound.name + ".lahe", "/page.html"), fs.realpathSync(page));
});

// --- through a helper -------------------------------------------------------------

async function boundHelper(t) {
  const w = await sitesWorld(t);
  const folder = path.join(w.home, "ws", "repo", "docs");
  const page = writeFile(folder, "page.html", PAGE);
  const review = w.helper.reviews.create({ target_path: page, agent_session_id: "s1", origins: ["null"] });
  const bound = w.helper.sites.bind({ root: fs.realpathSync(folder), mode: "folder", entry: "page.html" });
  return Object.assign(w, { review, name: bound.name });
}

function readAs(w, origin) {
  return raw(w.helper.port, {
    path: protocol.route("review.read").path + "?review=" + w.review.id,
    headers: { host: "127.0.0.1:" + w.helper.port, "x-lahe-client": "layer", "x-lahe-token": w.review.token, origin }
  });
}

test("the helper answers a .lahe Host, and accepts a .lahe origin, only once the check has passed", async (t) => {
  const w = await boundHelper(t);
  const addresses = w.helper.addresses();
  const lahe = w.name + ".lahe:" + w.helper.pagesPort;
  assert.equal((await raw(w.helper.pagesPort, { path: "/page.html", headers: { host: lahe } })).status, 400);
  assert.equal((await readAs(w, "http://" + lahe)).status, 403);
  // The positive control: the .lahe.localhost origin is accepted either way.
  assert.equal((await readAs(w, "http://" + w.name + ".lahe.localhost:" + w.helper.pagesPort)).status, 200);
  addresses.laheNamesVerified = () => true;
  const page = await raw(w.helper.pagesPort, { path: "/page.html", headers: { host: lahe } });
  assert.equal(page.status, 200);
  assert.match(page.text, /hello/);
  assert.equal((await readAs(w, "http://" + lahe)).status, 200);
  assert.equal((await raw(w.helper.pagesPort, {
    path: "/catalog", headers: { host: "library.lahe:" + w.helper.pagesPort }
  })).status, 400, "library.lahe is never served");
});
