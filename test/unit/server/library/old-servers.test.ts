/*
 * read-when: Changing src/server/library/old-servers.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { covering, createOldServers } from "../../../../src/server/library/old-servers.ts";
import { staticServerPath } from "../../../../src/server/store/state-dir.ts";

function world(t: TestContext): { readonly dir: string; record(id: string, fields?: object): string } {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-oldservers-")));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    dir,
    record(id, fields = {}) {
      const file = staticServerPath(dir, "s1", id);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ schema: 1, id, session_id: "s1", root: "/srv/a", ...fields }));
      return file;
    }
  };
}

test("a session's records are read once, and again only when asked", (t) => {
  const w = world(t);
  w.record("ss_a");
  const servers = createOldServers(w.dir);
  const first = servers.of("s1");
  assert.equal(first.records.length, 1);
  w.record("ss_b");
  assert.equal(servers.of("s1"), first);
  servers.again("s1");
  assert.equal(servers.of("s1").records.length, 2);
  assert.equal(servers.certain("s1"), true);
});

test("nothing changed on disk keeps the same object, so a kept review can tell", (t) => {
  const w = world(t);
  w.record("ss_a");
  const servers = createOldServers(w.dir);
  const first = servers.of("s1");
  servers.again("s1");
  assert.equal(servers.of("s1"), first);
});

test("a record that is damaged, linked or another session's marks the set bad and is left out", (t) => {
  const w = world(t);
  w.record("ss_a", { session_id: "s2" });
  fs.writeFileSync(w.record("ss_b"), "{");
  const outside = path.join(w.dir, "outside.json");
  fs.writeFileSync(outside, JSON.stringify({ schema: 1, id: "ss_c", session_id: "s1", root: "/srv/c" }));
  fs.symlinkSync(outside, staticServerPath(w.dir, "s1", "ss_d"));
  const found = createOldServers(w.dir).of("s1");
  assert.deepEqual(found.records, []);
  assert.equal(found.bad, true);
});

test("a folder that cannot be listed just now is not an empty set for good", (t) => {
  const w = world(t);
  w.record("ss_a");
  const servers = createOldServers(w.dir);
  const refused = t.mock.method(fs, "readdirSync", () => {
    throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
  });
  assert.deepEqual(servers.of("s1").records, []);
  assert.equal(servers.certain("s1"), false);
  refused.mock.restore();
  assert.equal(servers.of("s1").records.length, 1);
  assert.equal(servers.certain("s1"), true);
});

test("legacy and an unsafe session id have no records", (t) => {
  const servers = createOldServers(world(t).dir);
  assert.deepEqual(servers.of("legacy").records, []);
  assert.deepEqual(servers.of("../x").records, []);
});

test("the record that would serve a file: a running one first, then the newest", () => {
  const old = { root: "/srv", started_at: "2026-01-01", stopped_at: "2026-02-01" };
  const stopped = { root: "/srv", started_at: "2026-03-01", stopped_at: "2026-04-01" };
  const running = { root: "/srv", started_at: "2026-02-01" };
  assert.equal(covering([old, stopped, running], "/srv/a.html"), running);
  assert.equal(covering([old, stopped], "/srv/a.html"), stopped);
  assert.equal(covering([running], "/elsewhere/a.html"), null);
});
