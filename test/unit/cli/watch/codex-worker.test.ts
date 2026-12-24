/*
 * read-when: Changing src/cli/watch/codex-worker.ts, or when one of these tests fails.
 * not-for: The real, detached watcher; see test/unit/codex_monitor.test.js.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { CLONE } from "../../../../src/cli/server/clone.ts";
import { runStatus } from "../../../../src/cli/status/run-status.ts";
import type { Queued } from "../../../../src/cli/watch/codex-queue.ts";
import { codexRegistry } from "../../../../src/cli/watch/codex-registry.ts";
import { codexWorker, queueHandOver } from "../../../../src/cli/watch/codex-worker.ts";
import type { QueuedWatch } from "../../../../src/cli/watch/run-watch.ts";
import type { Watched } from "../../../../src/cli/watch/watch-set.ts";
import { writeAttach } from "../../../../src/server/library/attach.ts";
import { createQueue } from "../../../../src/server/library/requests.ts";
import type { SessionStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { catalogDeliveredPath, deliveredPath, endedDeliveredPath } from "../../../../src/server/store/state-dir.ts";
import { world } from "../status/rig.ts";
import { watch } from "./rig.ts";

const THREAD = "11111111-2222-3333-4444-555555555555";
const S = ["--session", "s_codex"];
const TAKEN: Queued = { state: "taken" };
const REFUSED: Queued = { state: "refused", why: "daemon is restarting" };
const UNTOLD: Queued = { state: "cannot-tell", why: "no answer within 60 seconds" };

function given(handOver: QueuedWatch["handOver"], extra: Partial<QueuedWatch> = {}): QueuedWatch {
  return { thread: THREAD, expected: new Map(), more: () => [], onReady: () => undefined, handOver, ...extra };
}

async function agentDrains(dir: string, handoffRev: number): Promise<{ readonly code: number; readonly out: string }> {
  let out = "";
  const args = { session: "s_codex", review: null, json: true, seenFile: null, quiet: true, stateDir: null, handoffRev };
  const code = await runStatus(args, dir, { out: (text) => { out += text; }, err: () => undefined }, Date.now());
  return { code, out };
}

test("Codex delivery retries locally, commits only after acceptance, and fences a queued drain", async (t) => {
  const w = world(t);
  w.review("r_codex", "s_codex");
  w.end("r_codex");
  let attempts = 0;
  const ran = await watch(w.dir, S, {
    queued: given((line) => {
      attempts += 1;
      assert.match(line, /1 ended review/);
      assert.match(line, /Drain: lahe status --session s_codex [^.]*--handoff-rev 0\./);
      assert.match(line, /--session s_codex --handoff-rev 0 .*--codex\. End this turn/);
      assert.equal(fs.existsSync(endedDeliveredPath(w.dir, "s_codex")), false);
      assert.equal(w.sessions.readHandedOver("s_codex"), null);
      return Promise.resolve(attempts === 2);
    })
  });
  assert.deepEqual([ran.code, attempts, ran.out], [0, 2, ""], "push mode does not print a second wake");
  assert.equal(fs.readFileSync(endedDeliveredPath(w.dir, "s_codex"), "utf8"), "r_codex woke 0\n");
  assert.equal(w.sessions.readMonitor("s_codex"), null);
  const accepted = await agentDrains(w.dir, 0);
  assert.equal(accepted.code, 0);
  assert.match(accepted.out, /ended_reviews/);
  w.sessions.takeover("s_codex");
  assert.deepEqual(await agentDrains(w.dir, 0), { code: 6, out: "" });
});

test("a failed push does not consume a Library request", async (t) => {
  const w = world(t);
  w.review("r_codex", "s_codex");
  w.review("r_other", "s_other");
  writeAttach(w.dir, "s_codex", Date.now());
  createQueue({ dir: w.dir, writeExpired: true }).append({ action: "pickup", review: "r_other", session: "s_other", for: "s_codex" }, Date.now());
  let attempts = 0;
  await watch(w.dir, S, {
    queued: given((line) => {
      attempts += 1;
      assert.match(line, /1 Library request/);
      assert.equal(fs.existsSync(catalogDeliveredPath(w.dir, "s_codex")), false);
      return Promise.resolve(attempts === 2);
    })
  });
  assert.equal(attempts, 2);
  assert.ok(fs.existsSync(catalogDeliveredPath(w.dir, "s_codex")));
  assert.ok(w.sessions.readActivity("s_codex"), "an accepted delivery keeps the Library request alive until the agent drains");
  assert.match((await agentDrains(w.dir, 0)).out, /catalog_requests/);
});

test("a worker independently refuses a changed startup revision", async (t) => {
  const w = world(t);
  w.sessions.create({ id: "s_codex" });
  w.sessions.takeover("s_codex");
  const ran = await watch(w.dir, S, { queued: given(() => Promise.resolve(true), { expected: new Map([["s_codex", 0]]) }) });
  assert.equal(ran.code, 6);
  assert.equal(w.sessions.readMonitor("s_codex"), null);
});

test("a watcher that was replaced ends, and one whose file cannot be read just now does not", async (t) => {
  const w = world(t);
  w.sessions.create({ id: "s_codex" });
  let asked = 0;
  const ran = await watch(w.dir, S, {
    look: () => ({}),
    queued: given(() => Promise.resolve(true), {
      more: () => {
        asked += 1;
        if (asked < 3) throw new Error("could not read it: EMFILE");
        return asked === 5 ? "replaced" : [];
      }
    })
  });
  assert.equal(ran.code, 4);
  assert.equal(asked, 5);
  assert.equal(ran.err, "lahe monitor: could not read it: EMFILE. Still watching; this is said once.\nlahe monitor: this Codex watcher was replaced\n");
  assert.equal(w.sessions.readMonitor("s_codex"), null);
});

test("a session added at another handoff is not watched, and one added at its own is, also when the last one closes", async (t) => {
  const w = world(t);
  for (const id of ["s_codex", "s_stale", "s_added"]) w.sessions.create({ id });
  w.sessions.takeover("s_stale");
  const more: readonly Watched[] = [{ id: "s_stale", handoffRev: 0 }, { id: "s_added", handoffRev: 0 }];
  let looks = 0;
  const ran = await watch(w.dir, S, {
    look: () => {
      looks += 1;
      if (looks === 1) w.sessions.close("s_codex");
      return looks === 2 ? { items: ["r/c/1"] } : {};
    },
    queued: given((line) => Promise.resolve(line.includes("Drain: lahe status --session s_added ")), { more: () => (looks === 0 ? [] : more) })
  });
  assert.equal(ran.code, 0);
  assert.deepEqual(ran.looked, ["s_codex", "s_added"]);
  assert.match(ran.err, /s_codex is closed; no longer watching it; still watching s_added/);
});

test("arguments that name no conversation start nothing", async () => {
  assert.equal(await codexWorker(["../x", ...S]), 4);
  assert.equal(await codexWorker([THREAD]), 4);
});

interface Hand {
  readonly give: (watched?: readonly Watched[]) => Promise<boolean>;
  readonly asked: () => number;
  readonly err: () => string;
  readonly lock: () => boolean;
  readonly release: () => void;
  readonly dir: string;
  readonly sessions: SessionStore;
  nowMs: number;
}

const ONE: Watched = { id: "s_codex", handoffRev: 0 };

function hand(t: TestContext, answers: readonly Queued[], during: (sessions: SessionStore) => void = () => undefined): Hand {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_codex" });
  const registry = codexRegistry(dir, THREAD);
  registry.write({ pid: process.pid, sessions: [ONE] });
  let asked = 0;
  let err = "";
  const made: Hand = {
    dir,
    sessions,
    nowMs: 0,
    asked: () => asked,
    err: () => err,
    lock: () => fs.existsSync(path.join(dir, "codex-monitors", THREAD + ".json.lock")),
    give: (watched = [ONE]) => queue.handOver("line\n", watched),
    release: () => { queue.release(); }
  };
  const queue = queueHandOver(registry, sessions, { out: () => undefined, err: (text) => { err += text; } }, {
    queue: (message) => {
      assert.equal(message, "line");
      asked += 1;
      during(sessions);
      return Promise.resolve(answers[asked - 1] ?? TAKEN);
    },
    nowMs: () => made.nowMs
  });
  return made;
}

describe("handing a wake to Codex", () => {
  test("taken: the lock stays until the watcher has ended, so nobody registers with a watcher that is leaving", async (t) => {
    const h = hand(t, [TAKEN]);
    assert.equal(await h.give(), true);
    assert.equal(h.lock(), true);
    h.release();
    assert.equal(h.lock(), false);
  });

  test("refused: said once, nothing held, and asked again after 15 seconds and then 30", async (t) => {
    const h = hand(t, [REFUSED, REFUSED]);
    const answers: boolean[] = [];
    for (const second of [0, 14, 15, 30, 44, 45]) {
      h.nowMs = second * 1000;
      answers.push(await h.give());
    }
    assert.deepEqual(answers, [false, false, false, false, false, true]);
    assert.equal(h.asked(), 3);
    assert.equal(h.err(), "Codex queue failed; feedback remains pending and will be retried locally: daemon is restarting\n");
  });

  test("nobody can tell: it says so, keeps the wake, and asks again after 5 minutes", async (t) => {
    const h = hand(t, [UNTOLD]);
    assert.equal(await h.give(), false);
    assert.equal(h.lock(), false);
    assert.match(h.err(), /nobody can tell whether it took it \(no answer within 60 seconds\)\. Feedback remains pending, and Codex is asked again in 5 minutes\./);
    h.nowMs = 299999;
    assert.equal(await h.give(), false);
    assert.equal(h.asked(), 1);
    h.nowMs = 300000;
    assert.equal(await h.give(), true);
  });

  test("not asked for a session that changed hands, one that was added meanwhile, or by a watcher that was replaced", async (t) => {
    const h = hand(t, []);
    const registry = codexRegistry(h.dir, THREAD);
    h.sessions.create({ id: "s_added" });
    registry.write({ pid: process.pid, sessions: [ONE, { id: "s_added", handoffRev: 0 }] });
    assert.equal(await h.give(), false, "it looks again with both");
    registry.write({ pid: process.pid + 1, sessions: [ONE] });
    assert.equal(await h.give(), false);
    registry.write({ pid: process.pid, sessions: [ONE] });
    h.sessions.takeover("s_codex");
    assert.equal(await h.give(), false);
    assert.equal(h.asked(), 0);
    assert.equal(fs.existsSync(deliveredPath(h.dir, "s_codex")), false);
  });
});

test("the watcher starts when its file is run", () => {
  const env = { ...process.env };
  delete env["CODEX_THREAD_ID"];
  delete env["CODEX_SESSION_ID"];
  const entry = path.join(CLONE, "src", "cli", "watch", "codex-worker.ts");
  const ran = childProcess.spawnSync(process.execPath, [entry], { encoding: "utf8", env, timeout: 60000 });
  assert.equal(ran.status, 4, ran.stderr);
  assert.notEqual(ran.stderr, "");
});
