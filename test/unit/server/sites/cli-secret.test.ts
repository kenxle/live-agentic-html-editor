/*
 * read-when: Changing src/server/sites/cli-secret.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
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
  assert.match(made ?? "", /^[a-f0-9]{64}$/);
  assert.equal(fs.statSync(secretPath(dir)).mode & 0o777, 0o600);
  assert.equal(ensureCliSecret(dir), made);
  assert.equal(readCliSecret(dir), made);
});

test("a malformed secret is replaced", () => {
  const dir = tempState();
  fs.writeFileSync(secretPath(dir), "half");
  const made = ensureCliSecret(dir);
  assert.match(made ?? "", /^[a-f0-9]{64}$/);
  assert.equal(readCliSecret(dir), made);
});

function refuseToRead(t: TestContext, file: string): () => void {
  const read = fs.readFileSync;
  const mock = t.mock.method(fs, "readFileSync", (target: fs.PathOrFileDescriptor) => {
    if (target === file) throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    return read(target, "utf8");
  });
  return () => {
    mock.mock.restore();
  };
}

test("a secret that is there and cannot be read is left as it is, and answered as none", (t) => {
  const dir = tempState();
  const made = ensureCliSecret(dir);
  const free = refuseToRead(t, secretPath(dir));
  assert.equal(ensureCliSecret(dir), null);
  assert.equal(readCliSecret(dir), null);
  free();
  assert.equal(readCliSecret(dir), made);
});

test("a folder where the secret goes is not a secret that cannot be read: making one fails, as it always has", () => {
  const dir = tempState();
  fs.mkdirSync(secretPath(dir));
  assert.equal(readCliSecret(dir), null);
  assert.throws(() => ensureCliSecret(dir), /EISDIR/);
  assert.equal(fs.statSync(secretPath(dir)).isDirectory(), true);
});
