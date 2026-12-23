/*
 * read-when: Changing src/server/sites/cli-secret.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ensureCliSecret, readCliSecret, secretPath } from "../../../../src/server/sites/cli-secret.ts";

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
