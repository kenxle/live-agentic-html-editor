/*
 * read-when: Changing src/server/sessions/handed-over.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { AGENT_LIVENESS } from "../../../../src/contract/agent-liveness.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { HANDED_OVER_FILE, handedOverWithin, noteHandOver, readHandedOver } from "../../../../src/server/sessions/handed-over.ts";
import { isListening, livenessFrom } from "../../../../src/server/sessions/liveness.ts";
import { agentSessionDir } from "../../../../src/server/store/state-dir.ts";

const NOW = Date.parse("2026-08-18T12:00:00.000Z");
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const { STATE, PRESENCE } = AGENT_LIVENESS;

function folder(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-handed-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("the note holds the time and the handoff, and counts for that handoff only", (t) => {
  const dir = folder(t);
  assert.equal(readHandedOver(dir, "s1"), null);
  noteHandOver(dir, "s1", 2, NOW);
  const note = readHandedOver(dir, "s1");
  assert.deepEqual(note, { at: new Date(NOW).toISOString(), handoff_rev: 2 });
  assert.equal(handedOverWithin(note, 2, NOW + MINUTE, MINUTE), true);
  assert.equal(handedOverWithin(note, 2, NOW + MINUTE + 1, MINUTE), false);
  assert.equal(handedOverWithin(note, 3, NOW, MINUTE), false, "after a takeover");
  assert.equal(handedOverWithin(null, 0, NOW, MINUTE), false);
  assert.equal(readHandedOver(dir, "../s1"), null);
});

test("a note that is damaged, or is a link to another file, says nothing", (t) => {
  const dir = folder(t);
  noteHandOver(dir, "s1", 0, NOW);
  const file = path.join(agentSessionDir(dir, "s1"), HANDED_OVER_FILE);
  for (const text of ["{", "[]", '{"at":1,"handoff_rev":0}', '{"at":"2026-08-18T12:00:00.000Z"}']) {
    fs.writeFileSync(file, text);
    assert.equal(readHandedOver(dir, "s1"), null, text);
  }
  fs.renameSync(file, file + ".real");
  fs.writeFileSync(file + ".real", JSON.stringify({ at: new Date(NOW).toISOString(), handoff_rev: 0 }));
  fs.symlinkSync(file + ".real", file);
  assert.equal(readHandedOver(dir, "s1"), null);
});

const waiting = { session: { handoff_rev: 0 }, nowMs: NOW, bootedAtMs: 0, unanswered: 1, listening: false, monitor: null, activity: null };
const given = (agoMs: number, rev = 0) => ({ handedOver: { at: new Date(NOW - agoMs).toISOString(), handoff_rev: rev } });

test("the rail says an agent is listening for two minutes after it was handed work, and never that it works", () => {
  for (const ago of [0, 119 * SECOND]) {
    const told = livenessFrom({ ...waiting, ...given(ago) });
    assert.equal(told.listening, true);
    assert.equal(told.state, STATE.WAITING);
  }
  const later = livenessFrom({ ...waiting, ...given(121 * SECOND) });
  assert.equal(later.listening, false);
  assert.equal(later.state, STATE.NO_AGENT);
  assert.equal(livenessFrom({ ...waiting, ...given(0, 1) }).listening, false, "work of another handoff");
});

test("the Library counts it as working for ten minutes", () => {
  assert.equal(livenessFrom({ ...waiting, ...given(9 * MINUTE) }).presence, PRESENCE.WORKING);
  assert.equal(livenessFrom({ ...waiting, ...given(11 * MINUTE) }).presence, PRESENCE.AWAY);
  assert.equal(livenessFrom({ ...waiting, ...given(MINUTE, 1) }).presence, PRESENCE.AWAY);
});

test("work answered since is an agent at work, as before", () => {
  const at = new Date(NOW - 5 * SECOND).toISOString();
  assert.equal(livenessFrom({ ...waiting, ...given(MINUTE), lastReplyAt: at }).state, STATE.WORKING);
});

test("a session does not move without a question for ten minutes after its agent was handed work", (t) => {
  const dir = folder(t);
  const store = createStore({ dir });
  store.create({ id: "s1" });
  assert.equal(isListening(store, "s1", NOW, 0), false);
  noteHandOver(dir, "s1", 0, NOW);
  assert.equal(isListening(store, "s1", NOW + 9 * MINUTE, 0), true);
  assert.equal(isListening(store, "s1", NOW + 11 * MINUTE, 0), false);
  assert.equal(store.liveness("s1", { unanswered: 1, listening: false, nowMs: NOW + MINUTE }).listening, true);
  store.takeover("s1");
  assert.equal(isListening(store, "s1", NOW + MINUTE, 0), false, "the note was the old agent's");
});
