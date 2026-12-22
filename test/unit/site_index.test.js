/*
 * read-when: Changing how the helper finds the site that holds a file (site_index.js, sites.js, page_routes.siteForFile), or when its tests fail.
 */

// The helper used to answer "which site holds this file" by looking at every
// site. These tests hold the indexed answers to the old loops, kept here word
// for word as the oracle, over generated sites and paths; and they count that a
// lookup's work does not grow with the number of sites.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const sitesModule = require("../../src/service/sites.js");
const pageRoutes = require("../../src/service/page_routes.js");
const siteIndex = require("../../src/service/site_index.js");
const { tempRoot } = require("../helpers/sites_world.js");

const within = (candidate, base) => candidate === base || candidate.indexOf(base + path.sep) === 0;
const realOrNull = (file) => { try { return fs.realpathSync.native(file); } catch (err) { return null; } };

// The old loops.
const old = {
  siteForFile(list, file) {
    const real = realOrNull(file) || path.resolve(file);
    let owner = null;
    let mounted = null;
    list.forEach((entry) => {
      const site = entry.site;
      if (site.mode === "page-only") {
        if (real === site.root) owner = { entry, depth: Infinity };
        return;
      }
      if (within(real, site.root)) {
        if (!owner || site.root.length > owner.depth) owner = { entry, depth: site.root.length };
        return;
      }
      if (!mounted && Object.keys(site.mounts || {}).some((prefix) => within(real, site.mounts[prefix]))) mounted = entry;
    });
    return owner ? owner.entry : mounted;
  },
  deepestFolderSite(list, file) {
    let best = null;
    list.forEach((entry) => {
      if (entry.site.mode !== "folder") return;
      if (file.indexOf(entry.site.root + path.sep) !== 0) return;
      if (!best || entry.site.root.length > best.site.root.length) best = entry;
    });
    return best;
  },
  byRoot(list, root, mode) {
    return list.find((entry) => entry.site.root === root && entry.site.mode === mode) || null;
  },
  containing(list, file) {
    return list.filter((entry) => within(file, entry.site.root));
  },
  linking(list, file) {
    return list.filter((entry) => !!(entry.site.linked_files && entry.site.linked_files[file]));
  },
  worktreesNear(list, root) {
    return list.filter(({ site }) => site.worktree_root && typeof site.main_checkout === "string" && site.main_checkout &&
      (within(root, site.main_checkout) || within(site.main_checkout, root)));
  },
  worktreesOver(list, file) {
    return list.filter((entry) => entry.site.worktree_root && entry.site.main_checkout && within(file, entry.site.main_checkout));
  }
};

const nameOf = (entry) => (entry ? entry.name : null);
const namesOf = (entries) => entries.map((entry) => entry.name);

function random(seed) {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * n);
  };
}

/** A registry on disk with every shape that has a rule: nested roots, one root in two modes, mounts, links, worktrees, names that sort first. */
function generated(t, seed, count) {
  const root = tempRoot("lahe-site-index-");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, "home");
  const dir = path.join(root, "state");
  fs.mkdirSync(dir);
  const pick = random(seed);
  const names = ["a", "b", "ab", "a.b", "c"];
  const folderAt = () => {
    let at = home;
    for (let depth = 1 + pick(5); depth > 0; depth -= 1) at = path.join(at, names[pick(names.length)]);
    return at;
  };
  const folders = [];
  for (let i = 0; i < 40; i += 1) {
    const folder = folderAt();
    fs.mkdirSync(folder, { recursive: true });
    folders.push(folder);
  }
  const files = [];
  for (let i = 0; i < 60; i += 1) {
    const file = path.join(folders[pick(folders.length)], "page" + pick(6) + ".md");
    fs.writeFileSync(file, "x\n");
    files.push(file);
  }
  const link = path.join(home, "through");
  fs.symlinkSync(folders[0], link);
  const prior = process.env.LAHE_HOME_DIR;
  process.env.LAHE_HOME_DIR = home;
  t.after(() => { if (prior === undefined) delete process.env.LAHE_HOME_DIR; else process.env.LAHE_HOME_DIR = prior; });

  const table = {};
  for (let i = 0; i < count; i += 1) {
    const pageOnly = pick(4) === 0;
    const mounts = {};
    for (let m = pick(3); m > 0; m -= 1) mounts["/.lahe-source/" + (pick(16)).toString(16) + "a/"] = folders[pick(folders.length)];
    const linked = {};
    for (let m = pick(3); m > 0; m -= 1) linked[files[pick(files.length)]] = ["r" + pick(9)];
    const worktree = pick(3) === 0 ? folders[pick(folders.length)] : null;
    // An integer-like name lists before the others, whatever order it came in.
    table[pick(5) === 0 ? String(1000 - i) : "site-" + i] = {
      root: pageOnly ? files[pick(files.length)] : folders[pick(folders.length)],
      entry: "",
      mode: pageOnly ? "page-only" : "folder",
      mounts, linked_files: linked, mount_files: [],
      main_checkout: worktree ? folders[pick(folders.length)] : null,
      worktree_root: worktree, worktree_admin: null
    };
  }
  fs.writeFileSync(path.join(dir, "sites.json"), JSON.stringify({ version: 1, sites: table }));
  const sites = sitesModule.createSites({ dir });
  sites.load();
  const asked = files.concat(folders, files.map((file) => path.join(link, path.basename(file))), [
    path.join(home, "nowhere.md"), path.join(folders[1], "gone", "x.md"), folders[2] + "x", home, "/", path.sep + path.sep + "a", folders[3] + path.sep + ".." + path.sep + "x"
  ]);
  return { sites, dir, home, files, folders, asked };
}

function same(sites, asked, when) {
  const list = sites.list();
  const index = sites.index();
  asked.forEach((file) => {
    const said = (what) => what + " of " + file + " " + when;
    assert.equal(nameOf(pageRoutes.siteForFile(sites, file)), nameOf(old.siteForFile(list, file)), said("siteForFile"));
    assert.equal(nameOf(sites.deepestFolderSite(file)), nameOf(old.deepestFolderSite(list, file)), said("deepestFolderSite"));
    ["folder", "page-only"].forEach((mode) => {
      assert.equal(nameOf(sites.byRoot(file, mode)), nameOf(old.byRoot(list, file, mode)), said("byRoot"));
    });
    assert.deepEqual(namesOf(index.containing(file)), namesOf(old.containing(list, file)), said("containing"));
    assert.deepEqual(namesOf(index.linking(file)), namesOf(old.linking(list, file)), said("linking"));
    assert.deepEqual(namesOf(index.worktreesOver(file)), namesOf(old.worktreesOver(list, file)), said("worktreesOver"));
    assert.deepEqual(namesOf(index.worktreesNear(file)), namesOf(old.worktreesNear(list, file)), said("worktreesNear"));
  });
}

test("the indexed lookups give the old loops' answers, over generated sites and paths", (t) => {
  for (let seed = 1; seed <= 25; seed += 1) {
    const w = generated(t, seed, 10 + seed * 4);
    same(w.sites, w.asked, "(seed " + seed + ")");
  }
});

test("the index follows every change to the registry", (t) => {
  const w = generated(t, 99, 12);
  same(w.sites, w.asked, "before");
  const made = path.join(w.home, "made");
  fs.mkdirSync(made);
  const page = path.join(made, "page.md");
  fs.writeFileSync(page, "x\n");
  const asked = w.asked.concat([made, page]);
  assert.equal(w.sites.deepestFolderSite(page), null, "no site holds the new folder yet");
  const bound = w.sites.bind({ root: made, mode: "folder", entry: "page.md" });
  assert.equal(w.sites.deepestFolderSite(page).name, bound.name, "a new site is found at once");
  same(w.sites, asked, "after a bind");
  w.sites.bind({ root: page, mode: "page-only", entry: "page.md" });
  assert.equal(pageRoutes.siteForFile(w.sites, page).site.mode, "page-only", "the page's own site wins");
  const far = path.join(w.home, "far");
  fs.mkdirSync(far);
  const reached = path.join(far, "reached.md");
  fs.writeFileSync(reached, "x\n");
  assert.equal(pageRoutes.siteForFile(w.sites, reached), null);
  w.sites.addMounts(bound.name, { "/.lahe-source/fe/": far });
  assert.equal(pageRoutes.siteForFile(w.sites, reached).name, bound.name, "a mount reaches it");
  w.sites.addLinked(bound.name, "r1", [reached]);
  assert.deepEqual(namesOf(w.sites.index().linking(reached)), [bound.name], "a link is found");
  same(w.sites, asked.concat([far, reached]), "after the mounts and links");
  const again = sitesModule.createSites({ dir: w.dir, reader: true });
  same(again, asked, "in a reader that has not loaded yet");
});

test("a stand-in registry with only a list is indexed from it", () => {
  const list = [{ name: "one", site: { root: "/h/one", mode: "folder" } }];
  assert.equal(siteIndex.indexOf({ list: () => list }).containing("/h/one/a.md")[0].name, "one");
});

/** How many sites a run of lookups reads, by counting reads of `root`. */
function sitesRead(count) {
  let reads = 0;
  const list = [];
  for (let i = 0; i < count; i += 1) {
    const site = { mode: "folder", mounts: {}, linked_files: {} };
    Object.defineProperty(site, "root", { enumerable: true, get() { reads += 1; return "/h/deep/run-" + i + "/output"; } });
    list.push({ name: "s" + i, site });
  }
  const index = siteIndex.createSiteIndex(list);
  const sites = { list: () => { reads += 1000000; return list; }, index: () => index };
  reads = 0;
  for (let i = 0; i < 50; i += 1) pageRoutes.siteForFile(sites, "/h/deep/run-" + i + "/output/report.md");
  pageRoutes.siteForFile(sites, "/h/elsewhere/x.md");
  return reads;
}

test("finding a file's site reads as many sites with 5,000 as with 100", () => {
  assert.equal(sitesRead(5000), sitesRead(100));
});
