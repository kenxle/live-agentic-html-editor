/*
 * read-when: Changing src/cli/server/port-holder.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import net from "node:net";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { portTaken } from "../../../../src/cli/server/port-holder.ts";
import { sharedPort, listening } from "./rig.ts";

function connectionsHang(t: TestContext): void {
  t.mock.method(net, "connect", () => new net.Socket());
}

test("a port that takes a connection is taken, and one that refuses it is free", async (t) => {
  const held = await listening(t, () => undefined);
  assert.equal(await portTaken(held.port), true);
  assert.equal(await portTaken(await sharedPort()), false);
});

test("looking binds nothing, so a server that starts in that instant finds its port free", async (t) => {
  const port = await sharedPort();
  const bound = t.mock.method(net, "createServer");
  assert.equal(await portTaken(port), false);
  assert.equal(bound.mock.callCount(), 0);
});

test("when a connection hangs, as it does behind the port-80 forward, the port itself says whether it is taken", async (t) => {
  const held = await listening(t, () => undefined);
  const free = await sharedPort();
  connectionsHang(t);
  assert.equal(await portTaken(held.port, 20), true);
  assert.equal(await portTaken(free, 20), false);
});
