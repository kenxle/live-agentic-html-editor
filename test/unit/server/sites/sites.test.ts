/*
 * read-when: Changing src/server/sites/sites.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { jsonPath, logPath } from "../../../../src/server/sites/registry-files.ts";
import { indexOf } from "../../../../src/server/sites/site-index.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";
import type { Sites } from "../../../../src/server/sites/sites.ts";

function tempDir(prefix: string): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function folder(base: string, relative: string): string {
  const full = path.join(base, relative);
  fs.mkdirSync(full, { recursive: true });
  return full;
}

interface World {
  readonly home: string;
  readonly dir: string;
  readonly lines: string[];
  readonly sites: Sites;
}

function world(): World {
  const home = tempDir("lahe-sites-home-");
  const dir = tempDir("lahe-sites-state-");
  const lines: string[] = [];
  const sites = createSites({ dir, home, log: (line) => lines.push(line), now: () => 0 }).load();
  return { home, dir, lines, sites };
}

function logText(w: World): string {
  return fs.existsSync(logPath(w.dir)) ? fs.readFileSync(logPath(w.dir), "utf8") : "";
}

function logLines(w: World): string[] {
  return logText(w).split("\n").filter((line) => line !== "");
}

function bound(w: World, relative = "ws/one"): { readonly name: string; readonly root: string } {
  const root = folder(w.home, relative);
  return { name: w.sites.bind({ root, mode: "folder", entry: "a.html" }).name, root };
}

test("a folder keeps its name, and a name is never reused for another root", () => {
  const w = world();
  const root = folder(w.home, "p/q/r");
  const named = w.sites.bind({ root, mode: "folder", entry: "a.html" });
  assert.equal(named.created, true);
  const again = w.sites.bind({ root, mode: "folder", entry: "b.html" });
  assert.deepEqual([again.name, again.created, again.site.entry], [named.name, false, "b.html"]);
  fs.rmdirSync(root);
  const other = w.sites.bind({ root: folder(w.home, "z/p/q/r"), mode: "folder", entry: "a.html" });
  assert.notEqual(other.name, named.name);
});

test("a reserved word is never granted as a name", () => {
  const w = world();
  for (const word of ["library", "lahe", "www", "api"]) assert.notEqual(bound(w, word).name, word);
});

test("a new name is one grant line, a whole sites.json and one helper-log line", () => {
  const w = world();
  const { name, root } = bound(w);
  assert.deepEqual(w.lines, ["sites: new name " + name + " for " + root + " (folder)"]);
  assert.equal(logLines(w).length, 1);
  const written: unknown = JSON.parse(fs.readFileSync(jsonPath(w.dir), "utf8"));
  assert.deepEqual(written, {
    version: 1,
    sites: {
      [name]: {
        root,
        entry: "a.html",
        mode: "folder",
        mounts: {},
        linked_files: {},
        mount_files: [],
        main_checkout: null,
        worktree_root: null,
        worktree_admin: null,
        created_at: "1970-01-01T00:00:00.000Z"
      }
    }
  });
});

test("a bad root throws its sentence and writes nothing", () => {
  const w = world();
  assert.throws(() => w.sites.bind({ root: w.dir, mode: "folder" }), { message: "the state folder is never served" });
  assert.equal(logText(w), "");
});

test("binding a known root with nothing new writes nothing", () => {
  const w = world();
  const { name, root } = bound(w);
  const before = logText(w);
  const again = w.sites.bind({ root, mode: "folder", entry: "a.html" });
  assert.equal(again.name, name);
  assert.equal(again.site, w.sites.get(name));
  assert.equal(logText(w), before);
});

test("folder X first: a file under X binds site X at its path, not a new site", () => {
  const w = world();
  const x = folder(w.home, "ws/x");
  const sub = folder(x, "sub");
  const outer = w.sites.bind({ root: x, mode: "folder", entry: "index.html" });
  const file = w.sites.bind({ root: sub, mode: "folder", entry: "p.html", containing: true });
  assert.equal(file.name, outer.name);
  assert.equal(file.entry, "sub/p.html");
  assert.equal(file.created, false);
  assert.equal(file.site.entry, "index.html", "X's own landing page is unchanged");
  assert.equal(w.sites.list().length, 1);
});

test("file first: its folder's site is the deepest one, so the file keeps its address after X is reviewed", () => {
  const w = world();
  const x = folder(w.home, "ws/x");
  const sub = folder(x, "sub");
  const first = w.sites.bind({ root: sub, mode: "folder", entry: "p.html", containing: true });
  const outer = w.sites.bind({ root: x, mode: "folder", entry: "index.html" });
  assert.notEqual(outer.name, first.name);
  assert.equal(w.sites.bind({ root: sub, mode: "folder", entry: "p.html", containing: true }).name, first.name);
});

test("a page-only (notes) site never takes in another file", () => {
  const w = world();
  const x = folder(w.home, "ws/x");
  fs.writeFileSync(path.join(x, "index.html"), "<p>x</p>");
  w.sites.bind({ root: path.join(x, "index.html"), mode: "page-only", entry: "index.html" });
  const file = w.sites.bind({ root: folder(x, "sub"), mode: "folder", entry: "p.html", containing: true });
  assert.equal(file.created, true);
});

test("the add calls merge without repeats and say whether they wrote", () => {
  const w = world();
  const { name } = bound(w);
  assert.equal(w.sites.addMountFiles(name, ["/a/one.png", "/a/two.png"]), true);
  assert.equal(w.sites.addMountFiles(name, ["/a/two.png", "/a/three.png", "/a/three.png"]), true);
  assert.equal(w.sites.addMountFiles(name, ["/a/one.png"]), false);
  assert.equal(w.sites.addMountFiles(name, ["relative.png"]), false);
  assert.deepEqual(w.sites.get(name)?.mount_files, ["/a/one.png", "/a/two.png", "/a/three.png"]);
  assert.equal(w.sites.addLinked(name, "r1", ["/l/one.md", "/l/one.md", "rel.md"]), true);
  assert.equal(w.sites.addLinked(name, "r1", ["/l/one.md"]), false);
  assert.equal(w.sites.addLinked(name, "r2", ["/l/one.md"]), true);
  assert.equal(w.sites.addLinked(name, "../bad", ["/l/two.md"]), false);
  assert.deepEqual(w.sites.get(name)?.linked_files, { "/l/one.md": ["r1", "r2"] });
  const prefix = "/.lahe-source/abcdef0123456789/";
  const mounted = folder(w.home, "ws/pics");
  const prior = process.env["LAHE_HOME_DIR"];
  process.env["LAHE_HOME_DIR"] = w.home;
  try {
    assert.equal(w.sites.addMounts(name, { [prefix]: mounted }), true);
    assert.equal(w.sites.addMounts(name, { [prefix]: mounted }), false);
  } finally {
    if (prior === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = prior;
  }
  assert.equal(w.sites.addMounts("no.such.site", { [prefix]: mounted }), false);
  assert.equal(w.sites.addLinked("no.such.site", "r1", ["/x"]), false);
  assert.equal(w.sites.addMountFiles("no.such.site", ["/x"]), false);
});

test("a linked file is one short log line holding only what is new", () => {
  const w = world();
  const { name } = bound(w);
  w.sites.addLinked(name, "r1", ["/l/one.md"]);
  w.sites.addLinked(name, "r1", ["/l/one.md", "/l/two.md"]);
  assert.equal(
    logLines(w).at(-1),
    '{"at":"1970-01-01T00:00:00.000Z","event":"linked","name":"' + name + '","review":"r1","add":["/l/two.md"]}'
  );
});

test("200 links added one at a time write under 200 bytes each, plus the path", () => {
  const w = world();
  const { name } = bound(w);
  for (let i = 0; i < 200; i += 1) {
    const before = logText(w).length;
    const file = path.join(w.home, "ws/linked/page-" + String(i) + ".md");
    w.sites.addLinked(name, "r_review_0001", [file]);
    assert.ok(logText(w).length - before < 200 + file.length, String(i));
  }
  assert.equal(Object.keys(w.sites.get(name)?.linked_files ?? {}).length, 200);
});

test("a read-only or reader registry answers, and writes nothing", () => {
  const w = world();
  const { name, root } = bound(w);
  const before = logText(w);
  const reader = createSites({ dir: w.dir, home: w.home, reader: true });
  assert.equal(reader.readOnly(), true);
  assert.equal(reader.bind({ root, mode: "folder", entry: "other.html" }).name, name);
  assert.equal(reader.addMountFiles(name, ["/x"]), false);
  assert.equal(reader.addLinked(name, "r1", ["/x"]), false);
  assert.equal(reader.addMounts(name, {}), false);
  assert.throws(() => reader.bind({ root: folder(w.home, "ws/two"), mode: "folder" }), /registry cannot be read/);
  assert.equal(logText(w), before);
});

test("a site's entry stays one object; a change replaces its property", () => {
  const w = world();
  const { name } = bound(w);
  const site = w.sites.get(name);
  assert.ok(site);
  const files = site.mount_files;
  const linked = site.linked_files;
  w.sites.addMountFiles(name, ["/a"]);
  w.sites.addLinked(name, "r1", ["/b.md"]);
  assert.equal(w.sites.get(name), site);
  assert.notEqual(site.mount_files, files);
  assert.notEqual(site.linked_files, linked);
});

test("a listed file is a mount file, or a linked file as written or by its real path", () => {
  const w = world();
  const { name } = bound(w);
  const real = path.join(folder(w.home, "ws/real"), "todo.md");
  fs.writeFileSync(real, "x");
  const linkedAs = path.join(w.home, "ws/alias.md");
  fs.symlinkSync(real, linkedAs);
  assert.equal(w.sites.listed(name, real), false);
  w.sites.addLinked(name, "r1", [linkedAs]);
  assert.equal(w.sites.listed(name, real), true);
  assert.equal(w.sites.listed(name, linkedAs), true);
  w.sites.addMountFiles(name, ["/m/pic.png"]);
  assert.equal(w.sites.listed(name, "/m/pic.png"), true);
  assert.equal(w.sites.listed(name, "/m/other.png"), false);
  assert.equal(w.sites.listed("no.such.site", real), false);
  assert.equal(w.sites.listed(name, "constructor"), false);
});

test("asking again about a listed file reads nothing from disk, until a list changes", (t) => {
  const w = world();
  const { name } = bound(w);
  w.sites.addLinked(name, "r1", [...Array(100).keys()].map((i) => "/l/" + String(i) + ".md"));
  const real = t.mock.method(fs.realpathSync, "native");
  w.sites.listed(name, "/l/1.md");
  assert.equal(real.mock.callCount(), 100);
  w.sites.listed(name, "/l/2.md");
  assert.equal(real.mock.callCount(), 100);
});

test("the index is the same object until a site, a mount or a link changes, and a mount file does not count", () => {
  const w = world();
  const { name } = bound(w);
  const index = w.sites.index();
  w.sites.addMountFiles(name, ["/a"]);
  assert.equal(w.sites.index(), index);
  w.sites.addLinked(name, "r1", ["/b.md"]);
  assert.notEqual(w.sites.index(), index);
});

test("the registry is an ordinary object, and its index is asked through it", () => {
  const w = world();
  const real = w.sites.index();
  w.sites.index = () => real;
  assert.equal(indexOf(w.sites), real);
});

test("a page load that names nothing new writes nothing and keeps every list and the index", (t) => {
  const w = world();
  const { name } = bound(w);
  const mountFiles = [...Array(1000).keys()].map((i) => "/m/" + String(i) + ".png");
  const linked = [...Array(1000).keys()].map((i) => "/l/" + String(i) + ".md");
  w.sites.addMountFiles(name, mountFiles);
  w.sites.addLinked(name, "r1", linked);
  const site = w.sites.get(name);
  const before = { files: site?.mount_files, linked: site?.linked_files, index: w.sites.index() };
  const append = t.mock.method(fs, "appendFileSync");
  const write = t.mock.method(fs, "writeFileSync");
  assert.equal(w.sites.addMounts(name, {}), false);
  assert.equal(w.sites.addMountFiles(name, mountFiles), false);
  assert.equal(w.sites.addLinked(name, "r1", linked), false);
  assert.equal(append.mock.callCount() + write.mock.callCount(), 0);
  assert.equal(site?.mount_files, before.files);
  assert.equal(site?.linked_files, before.linked);
  assert.equal(w.sites.index(), before.index);
});

function fillTheDisk(t: TestContext): () => void {
  const real = fs.appendFileSync;
  const mock = t.mock.method(fs, "appendFileSync", (file: fs.PathOrFileDescriptor, data: string | Uint8Array) => {
    real(file, data.slice(0, Math.floor(data.length / 2)));
    throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
  });
  return () => {
    mock.mock.restore();
  };
}

test("a name whose log line could not be written is not kept, and the next try makes it", (t) => {
  const w = world();
  bound(w);
  const root = folder(w.home, "ws/two");
  const list = w.sites.list();
  const index = w.sites.index();
  const free = fillTheDisk(t);
  assert.throws(() => w.sites.bind({ root, mode: "folder", entry: "a.html" }), /ENOSPC/);
  assert.throws(() => w.sites.bind({ root, mode: "folder", entry: "a.html" }), /ENOSPC/);
  assert.deepEqual(w.sites.list(), list);
  assert.equal(w.sites.index(), index);
  free();
  const made = w.sites.bind({ root, mode: "folder", entry: "a.html" });
  assert.equal(made.created, true);
  assert.equal(createSites({ dir: w.dir, reader: true }).get(made.name)?.root, root);
});

test("a change whose log line could not be written leaves the site as it was", (t) => {
  const w = world();
  const { name, root } = bound(w);
  const prior = process.env["LAHE_HOME_DIR"];
  process.env["LAHE_HOME_DIR"] = w.home;
  t.after(() => {
    if (prior === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = prior;
  });
  const before = JSON.stringify(w.sites.get(name));
  const index = w.sites.index();
  fillTheDisk(t);
  const mounts = { "/.lahe-source/abcdef0123456789/": folder(w.home, "ws/pics") };
  assert.throws(() => w.sites.bind({ root, mode: "folder", entry: "b.html" }), /ENOSPC/);
  assert.throws(() => w.sites.addMounts(name, mounts), /ENOSPC/);
  assert.throws(() => w.sites.addLinked(name, "r1", ["/b.md"]), /ENOSPC/);
  assert.throws(() => w.sites.addMountFiles(name, ["/a"]), /ENOSPC/);
  assert.equal(JSON.stringify(w.sites.get(name)), before);
  assert.equal(w.sites.index(), index);
  assert.equal(w.sites.listed(name, "/a"), false);
});

test("when the line is written and sites.json is not, the call throws and the change stands", (t) => {
  const w = world();
  bound(w);
  const root = folder(w.home, "ws/two");
  t.mock.method(fs, "renameSync", () => {
    throw new Error("EIO");
  });
  assert.throws(() => w.sites.bind({ root, mode: "folder", entry: "a.html" }), /EIO/);
  assert.equal(w.sites.byRoot(root, "folder")?.site.root, root);
  assert.equal(createSites({ dir: w.dir, reader: true }).byRoot(root, "folder")?.site.root, root);
});

test("the list is in the order sites.json holds, a name made of digits first", () => {
  const w = world();
  const { name } = bound(w);
  const digits = bound(w, "2026").name;
  assert.equal(digits, "2026");
  assert.deepEqual(w.sites.list().map((one) => one.name), [digits, name]);
  const reader = createSites({ dir: w.dir, reader: true });
  assert.deepEqual(reader.list().map((one) => one.name), [digits, name]);
});
