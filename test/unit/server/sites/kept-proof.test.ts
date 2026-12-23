/*
 * read-when: Changing src/server/sites/kept-proof.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import type { JsonObject } from "../../../../src/contract/json-object.ts";
import { provedByLastServer } from "../../../../src/server/sites/kept-proof.ts";
import { resolverText } from "../../../../src/server/system/admin-steps.ts";

const PORT = 7853;

interface World {
  readonly dir: string;
  readonly resolver: string;
  readonly installed: JsonObject;
  readonly last: (pages: JsonObject, more?: JsonObject) => void;
}

function world(t: TestContext): World {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-kept-proof-")));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const dir = path.join(root, "state");
  fs.mkdirSync(dir);
  const resolver = path.join(root, "resolver");
  fs.writeFileSync(resolver, resolverText(PORT));
  const last = (pages: JsonObject, more: JsonObject = {}): void => {
    const ready = { port: 7817, pid: 1, started_at: "2026-12-01T00:00:00.000Z", state_dir: dir, pages: { port: 1483, ...pages }, ...more };
    fs.writeFileSync(path.join(dir, "service.json"), JSON.stringify(ready));
  };
  last({ lahe_proved_on: PORT });
  return { dir, resolver, installed: { resolver, name_server_port: PORT, lahe_names: true }, last };
}

test("the last server's own proof for this port counts while Lahe's resolver file is in place, on a Mac and on Linux", (t) => {
  const w = world(t);
  assert.equal(provedByLastServer(w.dir, w.installed), true);
  fs.writeFileSync(w.resolver, "# lahe-managed: remove this file to undo.\n[Resolve]\nDNS=127.0.0.1:7853\nDomains=~lahe\n");
  assert.equal(provedByLastServer(w.dir, w.installed), true);
});

test("anything that could have changed since ends it", (t) => {
  const w = world(t);
  const never = (why: string, installed: JsonObject | null = w.installed): void => {
    assert.equal(provedByLastServer(w.dir, installed), false, why);
  };
  never("no install", null);
  never("another name server port", { ...w.installed, name_server_port: PORT + 1 });
  never("no port at all", { ...w.installed, name_server_port: null });
  never("no resolver", { ...w.installed, resolver: null });
  w.last({ lahe_names: { on: true, verified: true, reason: null } });
  never("the last server never proved it itself");
  w.last({ lahe_proved_on: PORT }, { state_dir: path.dirname(w.dir) });
  never("the file is a copy of another folder's");
  fs.writeFileSync(path.join(w.dir, "service.json"), "{");
  never("a torn file");
  w.last({ lahe_proved_on: PORT });
  fs.writeFileSync(w.resolver, "nameserver 127.0.0.1\nport 7853\n");
  never("a resolver file without Lahe's mark");
  fs.writeFileSync(w.resolver, resolverText(17853));
  never("a resolver file that sends the names to another port");
  fs.rmSync(w.resolver);
  never("no resolver file");
});
