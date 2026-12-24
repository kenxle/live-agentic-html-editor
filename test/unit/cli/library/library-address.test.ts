/*
 * read-when: Changing the address lahe library prints, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { libraryUrl } from "../../../../src/cli/library/library-address.ts";
import { readyOrNull } from "../../../../src/server/store/ready-reading.ts";
import { folder, record } from "../server/rig.ts";

function addressFor(t: TestContext, more: Record<string, unknown>): string {
  const dir = folder(t);
  record(dir, 7817, process.pid, more);
  const ready = readyOrNull(dir);
  assert.ok(ready !== null);
  return libraryUrl(ready);
}

test("the port is the one the helper has proved: 80 once the forward is checked, else the pages port", (t) => {
  assert.equal(addressFor(t, { pages: { port: 1483, printed_port: 80 } }), "http://library.lahe.localhost/catalog");
  assert.equal(addressFor(t, { pages: { port: 1483, printed_port: 1483 } }), "http://library.lahe.localhost:1483/catalog");
  assert.equal(
    addressFor(t, { pages: { port: 51234, printed_port: 51234, port_free: { on: true, verified: false, reason: "not checked yet" } } }),
    "http://library.lahe.localhost:51234/catalog",
    "installed but not yet proved"
  );
  assert.equal(addressFor(t, { pages: { port: 1483 } }), "http://library.lahe.localhost:1483/catalog", "a report with no printed port");
});

test("a helper that reports no pages block is reached at its loopback address", (t) => {
  assert.equal(addressFor(t, {}), "http://127.0.0.1:7817/catalog");
  assert.equal(addressFor(t, { pages: {} }), "http://127.0.0.1:7817/catalog");
});
