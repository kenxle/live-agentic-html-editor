/*
 * read-when: Changing how sites.json and sites.log are read or written, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  appendLogLine,
  jsonPath,
  logPath,
  readRegistry,
  writeRegistry
} from "../../../../src/server/sites/registry-files.ts";
import type { SiteTable } from "../../../../src/server/sites/registry-files.ts";
import type { SiteEntry } from "../../../../src/server/sites/site-entry.ts";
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
}

function world(): World {
  return { home: tempDir("lahe-reg-home-"), dir: tempDir("lahe-reg-state-") };
}

function registry(w: World, lines: string[] = [], reader = false): Sites {
  return createSites({ dir: w.dir, home: w.home, reader, log: (line) => lines.push(line) }).load();
}

function bind(sites: Sites, w: World, relative: string): string {
  return sites.bind({ root: folder(w.home, relative), mode: "folder", entry: "a.html" }).name;
}

function entry(root: string, more: Partial<SiteEntry> = {}): SiteEntry {
  return { root, mode: "folder", entry: "", mounts: {}, linked_files: {}, mount_files: [], ...more };
}

function tableOf(reading: ReturnType<typeof readRegistry>): SiteTable {
  assert.equal(reading.state, "read");
  return reading.table;
}

test("neither file, or only a blank log, is a fresh registry that may make names", () => {
  const w = world();
  assert.equal(readRegistry(w.dir).state, "fresh");
  fs.writeFileSync(logPath(w.dir), "\n\n");
  assert.equal(readRegistry(w.dir).state, "fresh");
  assert.equal(registry(w).readOnly(), false);
});

test("a good sites.json is read, with or without a log that reads", () => {
  const w = world();
  const name = bind(registry(w), w, "r1/a");
  fs.writeFileSync(logPath(w.dir), "garbage\n");
  const reading = readRegistry(w.dir);
  assert.equal(reading.state === "read" && reading.from, "json");
  assert.deepEqual([...tableOf(reading).keys()], [name]);
});

test("a name sites.json has and the log lost is written to the log again, with its lists, once", () => {
  const w = world();
  const first = registry(w);
  const name = bind(first, w, "a/docs/x");
  first.addLinked(name, "r1", ["/linked.md"]);
  first.addMountFiles(name, ["/mounted.png"]);
  const lines = fs.readFileSync(logPath(w.dir), "utf8").split("\n");
  fs.writeFileSync(logPath(w.dir), ['{"at":"x","event":"gr' + String(lines[0]), ...lines.slice(1)].join("\n"));

  registry(w, [], true);
  assert.equal(fs.readFileSync(logPath(w.dir), "utf8").includes('"restore"'), false, "a reader writes nothing");
  registry(w);
  const healed = fs.readFileSync(logPath(w.dir), "utf8");
  registry(w);
  assert.equal(fs.readFileSync(logPath(w.dir), "utf8"), healed);

  fs.writeFileSync(jsonPath(w.dir), "{not json");
  const site = registry(w).get(name);
  assert.equal(site?.root, path.join(w.home, "a/docs/x"));
  assert.deepEqual(site.linked_files, { "/linked.md": ["r1"] });
  assert.deepEqual(site.mount_files, ["/mounted.png"]);
});

test("a name only list lines still tell of is taken: no other folder gets it, or its files", () => {
  const w = world();
  const lost = bind(registry(w), w, "a/docs/x");
  fs.writeFileSync(jsonPath(w.dir), "{not json");
  fs.writeFileSync(logPath(w.dir), "");
  appendLogLine(w.dir, { event: "linked", name: lost, review: "r1", add: ["/private.md"] }, 0);
  appendLogLine(w.dir, { event: "grant", name: "other", site: entry("/r") }, 0);
  const again = registry(w);
  assert.equal(again.get(lost), null);
  const given = bind(again, w, "z/a/docs/x");
  assert.notEqual(given, lost);
  const later = registry(w);
  assert.equal(later.get(lost), null);
  assert.equal(later.listed(given, "/private.md"), false);
  assert.notEqual(bind(later, w, "y/a/docs/x"), lost);
});

test("with a log that is there and cannot be read, no new name is made until it can", () => {
  const w = world();
  const first = registry(w);
  const one = bind(first, w, "ws/one");
  const behind = fs.readFileSync(jsonPath(w.dir), "utf8");
  const two = bind(first, w, "ws/two");
  fs.writeFileSync(jsonPath(w.dir), behind);
  const moved = logPath(w.dir) + ".moved";
  fs.renameSync(logPath(w.dir), moved);
  fs.mkdirSync(logPath(w.dir));

  const lines: string[] = [];
  const again = registry(w, lines);
  assert.equal(again.readOnly(), true);
  assert.ok(again.get(one), "the names sites.json holds still answer");
  assert.deepEqual(lines, ["sites: sites.log cannot be read; no new name will be made until it can"]);
  assert.throws(() => bind(again, w, "other/ws/two"), /registry cannot be read/);
  assert.equal(fs.readFileSync(jsonPath(w.dir), "utf8"), behind);

  fs.renameSync(logPath(w.dir), logPath(w.dir) + ".folder");
  fs.renameSync(moved, logPath(w.dir));
  assert.notEqual(bind(again, w, "other/ws/two"), two, "read again, without a restart");
  assert.equal(again.get(two)?.root, path.join(w.home, "ws/two"));
  assert.equal(again.readOnly(), false);
});

test("a missing or unreadable sites.json is rebuilt from the log, written back and said", () => {
  for (const broken of [null, "{not json", '{"version":2,"sites":{}}']) {
    const w = world();
    const first = registry(w);
    const a = bind(first, w, "r1/docs/a");
    const b = bind(first, w, "r2/docs/a");
    if (broken === null) fs.renameSync(jsonPath(w.dir), jsonPath(w.dir) + ".moved");
    else fs.writeFileSync(jsonPath(w.dir), broken);
    const lines: string[] = [];
    const again = registry(w, lines);
    assert.equal(again.readOnly(), false);
    assert.equal(again.get(a)?.root, path.join(w.home, "r1/docs/a"));
    assert.equal(again.get(b)?.root, path.join(w.home, "r2/docs/a"));
    assert.deepEqual(lines, ["sites: rebuilt sites.json from sites.log (2 names)"]);
    assert.match(fs.readFileSync(jsonPath(w.dir), "utf8"), new RegExp(a));
  }
});

test("when no name can be read, no new name is made and the files are left alone", () => {
  const cases: readonly { json: string | null; log: string | null }[] = [
    { json: null, log: "garbage\nmore garbage\n" },
    { json: "{not json", log: "garbage\n" },
    { json: "{not json", log: "" },
    { json: "{not json", log: null }
  ];
  for (const files of cases) {
    const w = world();
    if (files.json !== null) fs.writeFileSync(jsonPath(w.dir), files.json);
    if (files.log !== null) fs.writeFileSync(logPath(w.dir), files.log);
    const lines: string[] = [];
    const again = registry(w, lines);
    assert.equal(again.readOnly(), true, JSON.stringify(files));
    assert.deepEqual(lines, ["sites: neither sites.json nor sites.log can be read; no new name will be made until one can"]);
    assert.throws(() => bind(again, w, "r9/b"), {
      message: "the site registry cannot be read, so no new name is made; see " + jsonPath(w.dir)
    });
    assert.equal(fs.existsSync(jsonPath(w.dir)) ? fs.readFileSync(jsonPath(w.dir), "utf8") : null, files.json);
    assert.equal(fs.existsSync(logPath(w.dir)) ? fs.readFileSync(logPath(w.dir), "utf8") : null, files.log);
  }
});

test("a name in sites.log but not in sites.json survives the restart, and sites.json is written again", () => {
  const w = world();
  const first = registry(w);
  const one = bind(first, w, "ws/one");
  const before = fs.readFileSync(jsonPath(w.dir), "utf8");
  const two = bind(first, w, "ws/two");
  fs.writeFileSync(jsonPath(w.dir), before);
  const lines: string[] = [];
  const again = registry(w, lines);
  assert.ok(again.get(one));
  assert.equal(again.get(two)?.root, path.join(w.home, "ws/two"));
  assert.match(fs.readFileSync(jsonPath(w.dir), "utf8"), new RegExp(two));
  assert.deepEqual(lines, ["sites: 1 name(s) were in sites.log but not yet in sites.json; sites.json is written again"]);
});

test("a reader replays the log too, and writes nothing, not even a rebuild", () => {
  const w = world();
  const first = registry(w);
  bind(first, w, "ws/one");
  const before = fs.readFileSync(jsonPath(w.dir), "utf8");
  const two = bind(first, w, "ws/two");
  fs.writeFileSync(jsonPath(w.dir), before);
  const lines: string[] = [];
  assert.ok(registry(w, lines, true).get(two));
  assert.equal(fs.readFileSync(jsonPath(w.dir), "utf8"), before);
  fs.writeFileSync(jsonPath(w.dir), "{not json");
  assert.ok(registry(w, lines, true).get(two));
  assert.equal(fs.readFileSync(jsonPath(w.dir), "utf8"), "{not json");
  assert.deepEqual(lines, []);
});

test("the mount-files list is rebuilt from its log lines, and joined with what sites.json holds", () => {
  const w = world();
  const first = registry(w);
  const name = bind(first, w, "ws/one");
  first.addMountFiles(name, ["/a/one.png", "/a/two.png"]);
  first.addMountFiles(name, ["/a/three.png"]);
  fs.writeFileSync(jsonPath(w.dir), "{ not json");
  const all = ["/a/one.png", "/a/two.png", "/a/three.png"];
  assert.deepEqual(registry(w).get(name)?.mount_files, all);
  assert.match(fs.readFileSync(jsonPath(w.dir), "utf8"), /three\.png/);
  const data = fs.readFileSync(jsonPath(w.dir), "utf8").replace(/"\/a\/one\.png",?/, "").replace(/"\/a\/two\.png"/, '"/a/json-only.png"');
  fs.writeFileSync(jsonPath(w.dir), data);
  assert.deepEqual(registry(w).get(name)?.mount_files, ["/a/json-only.png", "/a/three.png", "/a/one.png", "/a/two.png"]);
});

test("a whole line or a linked line, the links loaded are the same, and only ever grow", () => {
  const w = world();
  const root = folder(w.home, "ws/one");
  const short = world();
  const at = 0;
  const whole = entry(root, { linked_files: { "/a.md": ["r1"] } });
  appendLogLine(w.dir, { event: "grant", name: "one", site: entry(root) }, at);
  appendLogLine(w.dir, { event: "update", name: "one", site: whole }, at);
  const oldStyle = JSON.stringify({ at: "x", event: "update", name: "one", site: { ...entry(root), linked_files: { "/b.md": ["r2"] } } });
  fs.appendFileSync(logPath(w.dir), oldStyle + "\n");
  appendLogLine(short.dir, { event: "grant", name: "one", site: entry(root) }, at);
  appendLogLine(short.dir, { event: "linked", name: "one", review: "r2", add: ["/b.md"] }, at);
  appendLogLine(short.dir, { event: "linked", name: "one", review: "r3", add: ["/b.md", "rel.md"] }, at);
  appendLogLine(short.dir, { event: "linked", name: "one", review: "../bad", add: ["/c.md"] }, at);
  assert.deepEqual(tableOf(readRegistry(w.dir)).get("one")?.linked_files, { "/b.md": ["r2"] });
  assert.deepEqual(tableOf(readRegistry(short.dir)).get("one")?.linked_files, { "/b.md": ["r2", "r3"] });
});

test("the whole lines older versions wrote keep their linked files through later shorter lines", () => {
  const w = world();
  const root = folder(w.home, "ws/one");
  const older = { at: "x", event: "update", name: "one", site: { ...entry(root), linked_files: { "/old.md": ["r1"] } } };
  fs.writeFileSync(logPath(w.dir), JSON.stringify(older) + "\n");
  appendLogLine(w.dir, { event: "update", name: "one", site: entry(root, { entry: "b.md" }) }, 0);
  appendLogLine(w.dir, { event: "linked", name: "one", review: "r2", add: ["/new.md"] }, 0);
  const site = tableOf(readRegistry(w.dir)).get("one");
  assert.equal(site?.entry, "b.md");
  assert.deepEqual(site.linked_files, { "/old.md": ["r1"], "/new.md": ["r2"] });
});

test("a list line for a name with no whole entry is skipped", () => {
  const w = world();
  appendLogLine(w.dir, { event: "linked", name: "ghost", review: "r1", add: ["/a.md"] }, 0);
  appendLogLine(w.dir, { event: "mount-files", name: "ghost", add: ["/a.png"] }, 0);
  assert.equal(readRegistry(w.dir).state, "unreadable");
  appendLogLine(w.dir, { event: "grant", name: "real", site: entry("/r") }, 0);
  assert.deepEqual([...tableOf(readRegistry(w.dir)).keys()], ["real"]);
});

test("the last whole entry for a name wins, and a line that does not parse is skipped", () => {
  const w = world();
  appendLogLine(w.dir, { event: "grant", name: "one", site: entry("/r", { entry: "a" }) }, 0);
  fs.appendFileSync(logPath(w.dir), 'garbage\n{"name":"one","site":{"mode":"folder"}}\n[]\n{"name":7}\n');
  appendLogLine(w.dir, { event: "update", name: "one", site: entry("/r", { entry: "b" }) }, 0);
  assert.equal(tableOf(readRegistry(w.dir)).get("one")?.entry, "b");
});

test("a torn last line is ended before the next, so a later name is not lost with sites.json", () => {
  const w = world();
  const first = registry(w);
  const one = bind(first, w, "ws/one");
  fs.appendFileSync(logPath(w.dir), '{"at":"x","event":"grant","na');
  const two = bind(first, w, "ws/two");
  fs.renameSync(jsonPath(w.dir), jsonPath(w.dir) + ".moved");
  assert.deepEqual([...tableOf(readRegistry(w.dir)).keys()], [one, two]);
});

test("a log cut at any byte of its last line loses at most that line", () => {
  const w = world();
  appendLogLine(w.dir, { event: "grant", name: "one", site: entry("/r/one") }, 0);
  const kept = fs.readFileSync(logPath(w.dir), "utf8");
  appendLogLine(w.dir, { event: "grant", name: "two", site: entry("/r/two") }, 0);
  const whole = fs.readFileSync(logPath(w.dir), "utf8");
  for (let cut = kept.length; cut <= whole.length; cut += 1) {
    fs.writeFileSync(logPath(w.dir), whole.slice(0, cut));
    appendLogLine(w.dir, { event: "grant", name: "three", site: entry("/r/three") }, 0);
    const got = [...tableOf(readRegistry(w.dir)).keys()];
    assert.deepEqual(got, cut >= whole.length - 1 ? ["one", "two", "three"] : ["one", "three"], String(cut));
  }
});

test("grant and update lines leave out both lists", () => {
  const w = world();
  const site = entry("/r", { linked_files: { "/a.md": ["r1"] }, mount_files: ["/b.png"] });
  appendLogLine(w.dir, { event: "grant", name: "one", site }, 0);
  assert.equal(
    fs.readFileSync(logPath(w.dir), "utf8"),
    '{"at":"1970-01-01T00:00:00.000Z","event":"grant","name":"one","site":{"root":"/r","mode":"folder","entry":"","mounts":{}}}\n'
  );
});

test("sites.json and sites.log are owner-only, and a link in their place is refused", () => {
  const w = world();
  writeRegistry(w.dir, new Map([["one", entry("/r")]]));
  appendLogLine(w.dir, { event: "grant", name: "one", site: entry("/r") }, 0);
  assert.equal(fs.statSync(jsonPath(w.dir)).mode & 0o777, 0o600);
  assert.equal(fs.statSync(logPath(w.dir)).mode & 0o777, 0o600);
  const outside = path.join(tempDir("lahe-reg-outside-"), "target");
  fs.writeFileSync(outside, "kept");
  fs.renameSync(logPath(w.dir), logPath(w.dir) + ".moved");
  fs.symlinkSync(outside, logPath(w.dir));
  assert.throws(() => {
    appendLogLine(w.dir, { event: "mount-files", name: "one", add: ["/x"] }, 0);
  }, /symlink/);
  assert.equal(fs.readFileSync(outside, "utf8"), "kept");
});
