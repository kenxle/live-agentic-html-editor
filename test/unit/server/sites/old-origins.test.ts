/*
 * read-when: Changing src/server/sites/old-origins.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { aliasesFor, aliasMap, oldServersOf, oldSpellings } from "../../../../src/server/sites/old-origins.ts";
import { activate, deactivate, registryFor } from "../../../../src/server/sites/site-registry.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";

interface World {
  readonly state: string;
  readonly root: string;
  readonly record: (session: string, meta: Record<string, unknown>) => void;
  readonly name: string;
}

function world(t: TestContext): World {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-old-")));
  const state = path.join(dir, "state");
  const root = path.join(dir, "docs");
  fs.mkdirSync(state);
  fs.mkdirSync(root);
  const sites = createSites({ dir: state });
  const { name } = sites.bind({ root, mode: "folder", entry: "a.md" });
  activate(state, { sites, pagesPort: 1483, printedPort: () => 80 });
  t.after(() => {
    deactivate(state);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let count = 0;
  const record = (session: string, meta: Record<string, unknown>): void => {
    count += 1;
    const folder = path.join(state, "agent-sessions", session, "static-servers");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "ss_" + String(count) + ".json"), JSON.stringify({ schema: 1, ...meta }));
  };
  return { state, root, record, name };
}

test("a port that is not one is left out, and the newest ports come first, at most sixteen origins", (t) => {
  const w = world(t);
  const ports = [...Array(20).keys()].map((i) => 53000 + i);
  w.record("s_one", { root: w.root, ports: ['51002"><script>', 0, 70000, -1, 51001.5], started_at: "2026-01-01" });
  w.record("s_two", { root: w.root, ports, port: 53019, started_at: "2026-02-01" });
  const origins = aliasesFor(registryFor(w.state), { root: w.root });
  assert.equal(origins.length, 16);
  assert.deepEqual(origins.slice(0, 2), ["http://127.0.0.1:53019", "http://localhost:53019"]);
  assert.ok(!origins.includes("http://127.0.0.1:53000"));
  assert.deepEqual(aliasesFor(registryFor(w.state), { root: path.join(w.root, "no") }), []);
});

test("an old server's records are read once while a registry is held", (t) => {
  const w = world(t);
  w.record("s_one", { root: w.root, ports: [51001] });
  const first = oldServersOf(registryFor(w.state));
  w.record("s_one", { root: w.root, ports: [52002] });
  assert.equal(oldServersOf(registryFor(w.state)), first);
});

test("a Markdown review's rendered page keeps its old path and the origins of its folder's server", (t) => {
  const w = world(t);
  const out = path.join(w.root, "..", "out");
  fs.mkdirSync(out);
  w.record("s_one", { root: path.resolve(out), ports: [51005] });
  const source = path.join(w.root, "a.md");
  fs.writeFileSync(source, "a");
  const review = { source_path: source, target_path: path.join(path.resolve(out), "a.html") };
  assert.deepEqual(oldSpellings(registryFor(w.state), { root: w.root }, source, review), {
    origins: ["http://127.0.0.1:51005", "http://localhost:51005"],
    paths: ["/a.html"]
  });
  assert.deepEqual(oldSpellings(registryFor(w.state), { root: w.root }, path.join(w.root, "b.md"), review), { origins: [], paths: [] });
});

test("aliasMap maps each old origin to its site's printed address", (t) => {
  const w = world(t);
  w.record("s_one", { root: w.root, ports: [51001] });
  assert.deepEqual(aliasMap(w.state), {
    "http://127.0.0.1:51001": "http://" + w.name + ".lahe.localhost",
    "http://localhost:51001": "http://" + w.name + ".lahe.localhost"
  });
  deactivate(w.state);
  assert.deepEqual(aliasMap(w.state), {});
});
