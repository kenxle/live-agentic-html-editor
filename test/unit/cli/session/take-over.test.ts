/*
 * read-when: A test of a takeover that did not hold, or of one refused, fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { holdTakeover, listenerHolds, takeOver } from "../../../../src/cli/session/take-over.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { handoffRev } from "../../../../src/server/sessions/liveness.ts";
import { agentSessionPath } from "../../../../src/server/store/state-dir.ts";
import { world } from "../status/rig.ts";

test("a rename that read the record before a takeover does not put the old number back", (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s1" });
  const write = fs.writeFileSync;
  let taken = false;
  t.mock.method(fs, "writeFileSync", (...args: Parameters<typeof write>) => {
    write(...args);
    if (taken || !String(args[0]).startsWith(agentSessionPath(dir, "s1") + ".")) return;
    taken = true;
    sessions.takeover("s1");
  });
  sessions.setName("s1", "renamed");
  const after = sessions.read("s1");
  assert.equal(handoffRev(after), 1);
  assert.equal(after?.name, "renamed");
});

test("a takeover that was written over is taken again, and one that holds is left", (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s1" });
  const before = fs.readFileSync(agentSessionPath(dir, "s1"), "utf8");
  const taken = sessions.takeover("s1");
  assert.equal(holdTakeover(sessions, taken), sessions.read("s1") === null ? null : taken);
  fs.writeFileSync(agentSessionPath(dir, "s1"), before);
  assert.equal(handoffRev(holdTakeover(sessions, taken)), 2, "a number is given once");
  assert.equal(handoffRev(sessions.read("s1")), 2);
});

test("a session with a listener is not taken, and a request of another session does not lift that", (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s1" });
  sessions.touchActivity("s1");
  const nowMs = Date.now();
  assert.equal(listenerHolds(dir, sessions, { id: "s1", request: "cq_0000" }, nowMs), true);
  assert.deepEqual(takeOver(dir, sessions, { id: "s1", name: null, request: null }, nowMs), { state: "listening" });
  assert.equal(handoffRev(sessions.read("s1")), 0);
  const later = nowMs + 60 * 60 * 1000;
  const result = takeOver(dir, sessions, { id: "s1", name: "mine", request: null }, later);
  assert.ok(result.state === "taken");
  assert.equal(result.session.name, "mine");
});

test("two takeovers from the same record get two numbers, and the later one stays", (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s1" });
  let other: number | null = null;
  const first = createStore({
    dir,
    now: () => {
      if (other === null) {
        other = 0;
        other = handoffRev(sessions.takeover("s1", { name: "other" }));
      }
      return new Date().toISOString();
    }
  });
  const mine = handoffRev(first.takeover("s1", { name: "mine" }));
  assert.notEqual(mine, other);
  assert.equal(handoffRev(sessions.read("s1")), Math.max(mine, Number(other)));
});

test("a takeover that is taken again keeps the name that was given with it", (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s1" });
  const before = fs.readFileSync(agentSessionPath(dir, "s1"), "utf8");
  const taken = sessions.takeover("s1", { name: "mine" });
  fs.writeFileSync(agentSessionPath(dir, "s1"), before);
  assert.equal(holdTakeover(sessions, taken, "mine").name, "mine");
  assert.equal(sessions.read("s1")?.name, "mine");
});
