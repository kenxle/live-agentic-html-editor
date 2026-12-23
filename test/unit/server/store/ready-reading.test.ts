/*
 * read-when: Changing src/server/store/ready-reading.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { findReady, readyOrNull } from "../../../../src/server/store/ready-reading.ts";

function folder(t: TestContext): { dir: string; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-ready-reading-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, file: path.join(dir, "service.json") };
}

const LEAST = { port: 7817, pid: 12, started_at: "2026-12-23T00:00:00.000Z" };

test("a whole file is read, and what an old one leaves out has a plain value", (t) => {
  const { dir, file } = folder(t);
  fs.writeFileSync(file, JSON.stringify(LEAST));
  assert.deepEqual(findReady(dir), {
    state: "read",
    value: { ...LEAST, service_contract: 0, always_on: false, state_dir: null, pages: null, install: null }
  });
  const pages = {
    port: 1483,
    printed_port: 80,
    printed_ending: "lahe.localhost",
    printed_ending_reason: "it works",
    port_free: { on: true },
    lahe_names: { on: false },
    lahe_proved_on: 7853
  };
  const install = { system: "macos", label: "lahe-helper" };
  fs.writeFileSync(file, JSON.stringify({ ...LEAST, service_contract: 17, always_on: true, state_dir: dir, pages, install: { ...install, login_item: "x" } }));
  assert.deepEqual(readyOrNull(dir), { ...LEAST, service_contract: 17, always_on: true, state_dir: dir, pages, install });
  fs.writeFileSync(file, JSON.stringify({ ...LEAST, pages: { port: 1483 }, install: { system: "linux" } }));
  assert.deepEqual(readyOrNull(dir)?.pages, {
    port: 1483,
    printed_port: 1483,
    printed_ending: null,
    printed_ending_reason: null,
    port_free: {},
    lahe_names: {},
    lahe_proved_on: null
  });
  assert.deepEqual(readyOrNull(dir)?.install, { system: "linux", label: "" });
});

test("a file that is torn, or names no server, is damaged", (t) => {
  const { dir, file } = folder(t);
  for (const text of ["", '{"port": 78', "[]", "null", '{"port": 7817}', JSON.stringify({ ...LEAST, pid: "12" })]) {
    fs.writeFileSync(file, text);
    assert.deepEqual(findReady(dir), { state: "damaged" }, text);
    assert.equal(readyOrNull(dir), null);
  }
});

test("no file is told from a file that cannot be read", (t) => {
  const { dir, file } = folder(t);
  assert.deepEqual(findReady(dir), { state: "none" });
  fs.mkdirSync(file);
  assert.equal(findReady(dir).state, "unreadable");
  assert.equal(readyOrNull(dir), null);
});
