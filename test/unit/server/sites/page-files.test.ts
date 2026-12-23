/*
 * read-when: Changing src/server/sites/page-files.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileForPage, fileOfItem, linkAddressFor, linkedFileForPage, servesFile, siteForFile } from "../../../../src/server/sites/page-files.ts";
import type { NamedSite } from "../../../../src/server/sites/site-entry.ts";
import { createSiteIndex } from "../../../../src/server/sites/site-index.ts";
import { activate, deactivate, registryFor } from "../../../../src/server/sites/site-registry.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";
import { mountPrefix } from "../../../../src/server/rendering/markdown-links.ts";

function sitesRead(count: number): number {
  let reads = 0;
  const list: NamedSite[] = [...Array(count).keys()].map((i) => {
    const site = { mode: "folder" as const, entry: "", mounts: {}, linked_files: {}, mount_files: [], root: "" };
    Object.defineProperty(site, "root", {
      enumerable: true,
      get: () => {
        reads += 1;
        return "/h/deep/run-" + String(i) + "/output";
      }
    });
    return { name: "s" + String(i), site };
  });
  const index = createSiteIndex(list);
  const sites = {
    list: () => {
      reads += 1000000;
      return list;
    },
    index: () => index
  };
  reads = 0;
  for (let i = 0; i < 50; i += 1) siteForFile(sites, "/h/deep/run-" + String(i) + "/output/report.md");
  siteForFile(sites, "/h/elsewhere/x.md");
  return reads;
}

test("finding a file's site reads as many sites with 5,000 as with 100", () => {
  assert.equal(sitesRead(5000), sitesRead(100));
});

interface World {
  readonly home: string;
  readonly state: string;
  readonly root: string;
  readonly far: string;
  readonly origin: string;
  readonly name: string;
  readonly mount: string;
}

function world(t: TestContext): World {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-files-")));
  const before = process.env["LAHE_HOME_DIR"];
  process.env["LAHE_HOME_DIR"] = home;
  const state = path.join(home, "state");
  const root = path.join(home, "docs");
  const far = path.join(home, "far");
  for (const folder of [state, root, far]) fs.mkdirSync(folder);
  fs.writeFileSync(path.join(root, "a.md"), "a");
  fs.writeFileSync(path.join(far, "reached.md"), "r");
  const sites = createSites({ dir: state });
  const { name } = sites.bind({ root, mode: "folder", entry: "a.md" });
  const mount = mountPrefix(far);
  sites.addMounts(name, { [mount]: far });
  sites.addLinked(name, "rev-1", [path.join(far, "reached.md")]);
  activate(state, { sites, pagesPort: 1483 });
  t.after(() => {
    deactivate(state);
    if (before === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = before;
    fs.rmSync(home, { recursive: true, force: true });
  });
  return { home, state, root, far, name, mount, origin: "http://" + name + ".lahe.localhost:1483" };
}

test("a page address maps to the file the server would serve, or to null", (t) => {
  const w = world(t);
  assert.equal(fileForPage(w.state, w.origin, "/a.md"), path.join(w.root, "a.md"));
  assert.equal(fileForPage(w.state, w.origin, "/no.md"), path.join(w.root, "no.md"), "a missing file has the path it would have");
  assert.equal(fileForPage(w.state, "http://other.lahe.localhost:1483", "/a.md"), null);
  assert.equal(fileForPage(w.state, w.origin, "/x/../a.md"), null);
  assert.equal(fileForPage(w.state, w.origin, null), null);
  fs.symlinkSync(path.join(w.far, "reached.md"), path.join(w.root, "out.md"));
  assert.equal(fileForPage(w.state, w.origin, "/out.md"), null, "a real path outside the base");
  assert.equal(servesFile(w.state, path.join(w.root, "a.md")), true);
});

test("a linked page is the one under a mount that this review linked to", (t) => {
  const w = world(t);
  const address = w.mount + "reached.md";
  assert.equal(linkedFileForPage(w.state, "rev-1", address), path.join(w.far, "reached.md"));
  assert.equal(linkedFileForPage(w.state, "rev-2", address), null);
  assert.equal(linkedFileForPage(w.state, "rev-1", "/a.md"), null);
  assert.deepEqual(linkAddressFor(w.state, "rev-1", path.join(w.far, "reached.md")), { name: w.name, path: address });
  assert.equal(linkAddressFor(w.state, "rev-2", path.join(w.far, "reached.md")), null);
});

test("an item's file is found by its address, and by an old server's port only for its own folders", (t) => {
  const w = world(t);
  const registry = registryFor(w.state);
  const review = { id: "rev-1", target_path: w.root };
  const onSite = { page_origin: w.origin, page_path: "/a.md" };
  assert.equal(fileOfItem(w.state, registry, review, onSite), path.join(w.root, "a.md"));
  const folder = path.join(w.state, "agent-sessions", "s_one", "static-servers");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "ss_1.json"), JSON.stringify({ schema: 1, root: w.root, ports: [52000] }));
  const old = { page_origin: "http://127.0.0.1:52000", page_path: "/a.md" };
  assert.equal(fileOfItem(w.state, registry, review, old), path.join(w.root, "a.md"));
  assert.equal(fileOfItem(w.state, registry, { id: "rev-2", target_path: w.far }, old), null);
  assert.equal(fileOfItem(w.state, registry, review, { page_origin: "file", page_path: "/a.md" }), null);
});
