/*
 * read-when: Changing src/server/system/install-record.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  INSTALL_FILE,
  installedFor,
  installedView,
  installPath,
  readInstall,
  reinstallReason,
  writeInstall
} from "../../../../src/server/system/install-record.ts";

function tempDir(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-install-record-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("the record round-trips whole, owner-only, through a temp file", (t) => {
  const dir = path.join(tempDir(t), "state");
  assert.equal(INSTALL_FILE, "install.json");
  assert.equal(installPath(dir), path.join(dir, "install.json"));
  const record = { system: "macos", port: 47817, menubar: { label: "x" }, something_new: [1] };
  const spy = t.mock.method(fs, "renameSync");
  writeInstall(dir, record);
  const renamed: readonly unknown[] = spy.mock.calls[0]?.arguments ?? [];
  assert.deepEqual(renamed, [installPath(dir) + ".tmp-" + String(process.pid), installPath(dir)]);
  assert.equal(fs.readFileSync(installPath(dir), "utf8"), JSON.stringify(record, null, 2) + "\n");
  assert.equal(fs.statSync(installPath(dir)).mode & 0o777, 0o600);
  assert.deepEqual(readInstall(dir), record);
  assert.deepEqual(fs.readdirSync(dir), ["install.json"]);
});

test("a missing file, a broken one, or anything but an object reads as no install", (t) => {
  const dir = tempDir(t);
  assert.equal(readInstall(dir), null);
  for (const text of ["{broken", "[]", "null", "7", '"x"']) {
    fs.writeFileSync(installPath(dir), text);
    assert.equal(readInstall(dir), null, text);
  }
});

test("installedFor answers only for the port the record names", (t) => {
  const dir = tempDir(t);
  assert.equal(installedFor(dir, 47817), null);
  writeInstall(dir, { system: "macos", port: 47817 });
  assert.deepEqual(installedFor(dir, 47817), { system: "macos", port: 47817 });
  assert.equal(installedFor(dir, 47818), null);
  writeInstall(dir, { system: "macos", port: "47817" });
  assert.equal(installedFor(dir, 47817), null);
});

test("the view narrows each field, and a field of the wrong type reads as null", () => {
  const record = {
    system: "linux",
    label: "lahe-helper",
    port: 1,
    state_dir: "/s",
    node: "/n",
    clone: "/c",
    entry: "/e",
    uid: 501
  };
  assert.deepEqual(installedView(record), {
    system: "linux",
    label: "lahe-helper",
    port: 1,
    stateDir: "/s",
    node: "/n",
    clone: "/c",
    entry: "/e",
    uid: 501
  });
  const wrong = { system: "beos", label: 1, port: "1", state_dir: null, node: {}, clone: [], entry: true, uid: "501" };
  assert.deepEqual(installedView(wrong), {
    system: null,
    label: null,
    port: null,
    stateDir: null,
    node: null,
    clone: null,
    entry: null,
    uid: null
  });
});

test("a reinstall is due when the recorded Node or clone is gone", (t) => {
  const dir = tempDir(t);
  const node = path.join(dir, "node");
  const clone = path.join(dir, "clone");
  assert.equal(reinstallReason(null), null);
  assert.equal(reinstallReason({}), null);
  assert.equal(reinstallReason({ node, clone }), "the Node at " + node + " is gone; run `lahe install` again");
  fs.writeFileSync(node, "");
  assert.equal(
    reinstallReason({ node, clone }),
    "the clone at " + clone + " is gone; run `lahe install` again from the clone you use"
  );
  fs.mkdirSync(clone);
  assert.equal(reinstallReason({ node, clone }), null);
});
