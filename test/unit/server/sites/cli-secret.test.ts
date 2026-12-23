/*
 * read-when: Changing src/server/sites/cli-secret.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ensureCliSecret, readCliSecret, secretPath, createHeldSecret } from "../../../../src/server/sites/cli-secret.ts";
import { writeAtomic } from "../../../../src/server/store/state-dir.ts";

function tempState(): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-secret-")));
}

test("a missing or malformed secret reads as none", () => {
  const dir = tempState();
  assert.equal(readCliSecret(dir), null);
  fs.writeFileSync(secretPath(dir), "not a secret\n");
  assert.equal(readCliSecret(dir), null);
  fs.writeFileSync(secretPath(dir), "A".repeat(64) + "\n");
  assert.equal(readCliSecret(dir), null);
});

test("the secret is made once, 64 hex characters, owner-only, and then answered as it is", () => {
  const dir = path.join(tempState(), "state");
  const made = ensureCliSecret(dir);
  assert.match(made, /^[a-f0-9]{64}$/);
  assert.equal(fs.statSync(secretPath(dir)).mode & 0o777, 0o600);
  assert.equal(ensureCliSecret(dir), made);
  assert.equal(readCliSecret(dir), made);
});

test("a malformed secret is replaced", () => {
  const dir = tempState();
  fs.writeFileSync(secretPath(dir), "half");
  const made = ensureCliSecret(dir);
  assert.match(made, /^[a-f0-9]{64}$/);
  assert.equal(readCliSecret(dir), made);
});

test("the held secret is read again when its file moved, and not otherwise", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-held-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const held = createHeldSecret(dir);
  assert.equal(held(), null, "no file, no secret");
  const first = ensureCliSecret(dir);
  assert.equal(held(), first);
  const reads = t.mock.method(fs, "readFileSync");
  assert.equal(held(), first);
  assert.equal(reads.mock.callCount(), 0, "an unmoved file is only looked at");
  writeAtomic(secretPath(dir), "c".repeat(64) + "\n");
  assert.equal(held(), "c".repeat(64), "a replaced file is read at once");
  fs.writeFileSync(secretPath(dir), "not a secret");
  assert.equal(held(), null);
});
