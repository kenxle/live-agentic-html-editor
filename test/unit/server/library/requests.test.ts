/*
 * read-when: Changing src/server/library/requests.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { AGENT_LIVENESS, MONITOR } from "../../../../src/contract/agent-liveness.ts";
import { CATALOG } from "../../../../src/contract/library.ts";
import { writeAttach } from "../../../../src/server/library/attach.ts";
import { createQueue, LAUNCHER_FOR, LAUNCHER_NAME } from "../../../../src/server/library/requests.ts";
import type { RequestQueue } from "../../../../src/server/library/requests.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { activityPath, catalogAttachPath, catalogRequestsPath } from "../../../../src/server/store/state-dir.ts";

const T0 = Date.parse("2026-09-28T16:00:00.000Z");
const ALIVE_PID = 4242;
const GONE_PID = 99999;

interface WorldOptions {
  readonly heartbeat?: boolean;
  readonly writeExpired?: boolean;
  readonly bootedAtMs?: number;
}

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-requests-"));
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function world(options: WorldOptions = {}) {
  const dir = tempDir();
  const store = createStore({ dir });
  store.create({ id: "s_attached", name: "document index" });
  store.create({ id: "s_doc" });
  store.create({ id: "s_other" });
  const beat = (ms: number, pid = ALIVE_PID) => {
    store.writeMonitor("s_attached", { pid, handoff_rev: 0, at: iso(ms) });
  };
  if (options.heartbeat !== false) beat(T0);
  writeAttach(dir, "s_attached", T0);
  const logged: string[] = [];
  const reads: string[] = [];
  const queueWith = (writeExpired: boolean) =>
    createQueue({
      dir,
      writeExpired,
      bootedAtMs: options.bootedAtMs ?? 0,
      pidAlive: (pid) => pid === ALIVE_PID,
      log: (line) => logged.push(line),
      readFile: (from, encoding) => {
        reads.push(from);
        return fs.readFileSync(from, encoding);
      }
    });
  const ran = (ms: number) => {
    fs.writeFileSync(activityPath(dir, "s_attached"), JSON.stringify({ at: iso(ms) }));
  };
  return { dir, store, queue: queueWith(options.writeExpired === true), queueWith, logged, reads, beat, ran };
}

type World = ReturnType<typeof world>;

function lines(dir: string): string[] {
  const file = catalogRequestsPath(dir);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
}

function expiryLines(dir: string): string[] {
  return lines(dir).filter((line) => line.includes('"expired_at"'));
}

function ask(queue: RequestQueue, review: string, nowMs: number, action = "pickup", forWhom = "s_attached"): string {
  const made = queue.append({ action, review, session: "s_doc", for: forWhom }, nowMs);
  assert.ok(made.ok, JSON.stringify(made));
  return made.request.id;
}

function answer(w: World, id: string, nowMs: number, text = "ok", status = "done", by = "s_attached") {
  return w.queue.answer({ id, by, status, text }, nowMs);
}

function pendingIds(w: World, nowMs: number): string[] {
  return w.queue.pending(nowMs).map((request) => request.id);
}

test("a stored request line holds the six keys in order, and nothing else it was given", () => {
  const w = world();
  const given = { action: "pickup", review: "r_one", session: "s_doc", for: "s_attached", title: "<b>x</b>", path: "/etc/passwd" };
  const made = w.queue.append(given, T0);
  assert.ok(made.ok);
  assert.match(made.request.id, /^cq_[a-f0-9]{16}$/);
  const { id } = made.request;
  const stored = { id, at: iso(T0), action: "pickup", review: "r_one", session: "s_doc", for: "s_attached" };
  assert.deepEqual(lines(w.dir), [JSON.stringify(stored)]);
});

test("append refuses a wrong action, then an unsafe review, session and for, in that order", () => {
  const w = world();
  const refused = (input: Parameters<RequestQueue["append"]>[0]) => {
    const out = w.queue.append(input, T0);
    assert.ok(!out.ok && out.code === "BAD_REQUEST", JSON.stringify(out));
    return out.message;
  };
  assert.equal(refused({ action: "delete", review: "../x" }), "action must be one of pickup, launch");
  assert.equal(refused({ action: "pickup", review: "../x", session: "" }), "review must be a safe id");
  assert.equal(refused({ action: "pickup", review: "r_one", session: "../x", for: "" }), "session must be a safe id");
  assert.equal(refused({ action: "launch", review: "r_one", session: "s_doc", for: "" }), "for must be a safe id");
  assert.deepEqual(lines(w.dir), []);
});

test("one waiting request for each review, and that is checked before the cap", () => {
  const w = world();
  for (let i = 0; i < CATALOG.QUEUE_CAP; i += 1) ask(w.queue, "r_" + String(i), T0 + i);
  const second = w.queue.append({ action: "launch", review: "r_0", session: "s_doc", for: "s_attached" }, T0 + 100);
  assert.deepEqual(second, { ok: false, code: "PROTO_REQUEST_PENDING" });
  const over = w.queue.append({ action: "pickup", review: "r_over", session: "s_doc", for: "s_attached" }, T0 + 100);
  assert.deepEqual(over, { ok: false, code: "PROTO_QUEUE_FULL" });
  assert.equal(w.queue.pending(T0 + 100).length, CATALOG.QUEUE_CAP);
});

test("an answered request frees its review's slot and its share of the cap", () => {
  const w = world();
  const ids: string[] = [];
  for (let i = 0; i < CATALOG.QUEUE_CAP; i += 1) ids.push(ask(w.queue, "r_" + String(i), T0));
  assert.equal(answer(w, ids[0] ?? "", T0 + 10, "watching it").ok, true);
  ask(w.queue, "r_0", T0 + 20);
  const extra = w.queue.append({ action: "pickup", review: "r_extra", session: "s_doc", for: "s_attached" }, T0 + 30);
  assert.deepEqual(extra, { ok: false, code: "PROTO_QUEUE_FULL" });
});

test("an expired request frees its review's slot and its share of the cap", () => {
  const w = world();
  for (let i = 0; i < CATALOG.QUEUE_CAP; i += 1) ask(w.queue, "r_" + String(i), T0);
  const later = T0 + CATALOG.REQUEST_EXPIRY_MS;
  w.beat(later);
  assert.deepEqual(pendingIds(w, later), []);
  const id = ask(w.queue, "r_0", later);
  assert.deepEqual(pendingIds(w, later), [id]);
});

test("timeout: waiting one millisecond inside the limit, expired at it", () => {
  const w = world();
  const id = ask(w.queue, "r_one", T0);
  assert.deepEqual(pendingIds(w, T0 + CATALOG.REQUEST_EXPIRY_MS - 1), [id]);
  const at = T0 + CATALOG.REQUEST_EXPIRY_MS;
  assert.deepEqual(pendingIds(w, at), []);
  const row = w.queue.requestFor("r_one", at);
  assert.equal(row?.state, "expired");
  assert.equal(row.reason, "timeout");
});

test("a request whose time cannot be read has timed out", () => {
  const w = world();
  const stored = { id: "cq_1", at: "soon", action: "pickup", review: "r_one", session: "s_doc", for: "s_attached" };
  fs.writeFileSync(catalogRequestsPath(w.dir), JSON.stringify(stored) + "\n");
  assert.equal(w.queue.requestFor("r_one", T0)?.reason, "timeout");
});

test("a live monitor process holds the request, however old its heartbeat", () => {
  const w = world();
  const id = ask(w.queue, "r_one", T0);
  const fresh = MONITOR.HEARTBEAT_FRESH_MS;
  for (const age of [fresh - 1, fresh, fresh + 1, 20 * 60000]) {
    assert.deepEqual(pendingIds(w, T0 + age), [id], String(age));
  }
  assert.equal(w.queue.requestFor("r_one", T0 + 20 * 60000)?.state, "waiting");
});

test("monitor dead: a process that is gone holds the request until ten minutes after the ask, and no longer", () => {
  const w = world();
  ask(w.queue, "r_one", T0);
  w.beat(T0, GONE_PID);
  const limit = T0 + AGENT_LIVENESS.RECENT_COMMAND_MS;
  assert.equal(w.queue.requestFor("r_one", T0 + 1)?.state, "waiting");
  assert.equal(w.queue.requestFor("r_one", limit - 1)?.state, "waiting");
  assert.equal(w.queue.requestFor("r_one", limit)?.reason, "monitor_dead");
  assert.equal(w.queue.readAttached(T0 + 1)?.watching, false);
});

test("a monitor that stopped for other work just before the ask keeps the request waiting", () => {
  const w = world({ heartbeat: false });
  w.ran(T0 - 2 * AGENT_LIVENESS.RECENT_COMMAND_MS);
  const id = ask(w.queue, "r_one", T0);
  assert.deepEqual(pendingIds(w, T0 + 2000), [id]);
});

test("a lahe command in the last ten minutes holds the request while the monitor is down", () => {
  const w = world({ heartbeat: false });
  const id = ask(w.queue, "r_one", T0);
  w.ran(T0 + 1000);
  assert.deepEqual(pendingIds(w, T0 + 2000), [id]);
  assert.deepEqual(pendingIds(w, T0 + 1000 + AGENT_LIVENESS.RECENT_COMMAND_MS), [id]);
  assert.deepEqual(pendingIds(w, T0 + 1001 + AGENT_LIVENESS.RECENT_COMMAND_MS), []);
});

test("a heartbeat from before the computer started is nobody's, whatever its number", () => {
  const w = world({ bootedAtMs: T0 + 1 });
  ask(w.queue, "r_one", T0);
  assert.equal(w.queue.requestFor("r_one", T0 + AGENT_LIVENESS.RECENT_COMMAND_MS)?.reason, "monitor_dead");
  assert.equal(w.queue.readAttached(T0 + 2)?.watching, false);
});

test("without being told, the computer's start is worked out from the time given", () => {
  const w = world();
  const id = ask(w.queue, "r_one", T0);
  const own = createQueue({ dir: w.dir, pidAlive: () => true, log: () => {} });
  w.beat(T0 - os.uptime() * 1000 + 60000);
  assert.deepEqual(
    own.pending(T0 + 1).map((request) => request.id),
    [id]
  );
  w.beat(T0 - os.uptime() * 1000 - 60000);
  assert.deepEqual(own.pending(T0 + AGENT_LIVENESS.RECENT_COMMAND_MS), []);
});

test("a closed session ends the request at once", () => {
  const w = world();
  ask(w.queue, "r_one", T0);
  w.ran(T0);
  w.store.close("s_attached");
  assert.equal(w.queue.requestFor("r_one", T0 + 1)?.reason, "monitor_dead");
});

test("an attach to another session, or a missing record, ends the request; the same session again does not", () => {
  const w = world();
  const id = ask(w.queue, "r_one", T0);
  writeAttach(w.dir, "s_attached", T0 + 1000);
  assert.deepEqual(pendingIds(w, T0 + 2000), [id]);
  writeAttach(w.dir, "s_other", T0 + 3000);
  assert.equal(w.queue.requestFor("r_one", T0 + 4000)?.reason, "attach_changed");
  fs.writeFileSync(catalogAttachPath(w.dir), "{not json");
  assert.equal(w.queue.requestFor("r_one", T0 + 4000)?.reason, "attach_changed");
});

test("a launch the server runs itself ends only by time", () => {
  const w = world({ heartbeat: false });
  const id = ask(w.queue, "r_one", T0, "launch", LAUNCHER_FOR);
  writeAttach(w.dir, "s_other", T0);
  assert.deepEqual(pendingIds(w, T0 + CATALOG.REQUEST_EXPIRY_MS - 1), [id]);
  assert.deepEqual(pendingIds(w, T0 + CATALOG.REQUEST_EXPIRY_MS), []);
  assert.equal(w.queue.requestFor("r_one", T0 + 1)?.by_name, LAUNCHER_NAME);
});

test("the expiry line is appended once, by a queue that records expiry", () => {
  const w = world({ writeExpired: true });
  const id = ask(w.queue, "r_one", T0);
  const at = T0 + CATALOG.REQUEST_EXPIRY_MS;
  w.queue.pending(at);
  w.queue.pending(at + 1);
  w.queue.requestFor("r_one", at + 2);
  assert.deepEqual(expiryLines(w.dir), [JSON.stringify({ id, expired_at: iso(at), reason: "timeout" })]);
});

test("a queue that does not record expiry never writes one", () => {
  const w = world();
  ask(w.queue, "r_one", T0);
  assert.deepEqual(pendingIds(w, T0 + CATALOG.REQUEST_EXPIRY_MS), []);
  assert.deepEqual(expiryLines(w.dir), []);
});

test("a recorded expiry stands after the rule that caused it no longer holds", () => {
  const w = world({ writeExpired: true });
  ask(w.queue, "r_one", T0);
  writeAttach(w.dir, "s_other", T0 + 10);
  w.queue.pending(T0 + 20);
  writeAttach(w.dir, "s_attached", T0 + 30);
  assert.deepEqual(pendingIds(w, T0 + 40), []);
  assert.equal(w.queue.requestFor("r_one", T0 + 40)?.reason, "attach_changed");
});

test("an expiry that cannot be written: the list answers, one log line, and it is written at a later read", (t) => {
  const w = world({ writeExpired: true });
  ask(w.queue, "r_one", T0);
  const full = t.mock.method(fs, "appendFileSync", () => {
    throw new Error("ENOSPC: no space left on device");
  });
  const at = T0 + CATALOG.REQUEST_EXPIRY_MS;
  assert.equal(w.queue.requestFor("r_one", at)?.state, "expired");
  assert.deepEqual(pendingIds(w, at + 1), []);
  assert.equal(w.logged.length, 1, w.logged.join("\n"));
  assert.match(w.logged[0] ?? "", /catalog-requests\.jsonl: .*ENOSPC/);
  full.mock.restore();
  w.queue.pending(at + 2);
  assert.equal(expiryLines(w.dir).length, 1);
});

test("an answer is written with its five keys in order and shown on the row", () => {
  const w = world();
  const id = ask(w.queue, "r_one", T0);
  const result = answer(w, id, T0 + 5000, "watching it");
  assert.ok(result.ok);
  assert.equal(result.request.id, id);
  const line = { id, answered_at: iso(T0 + 5000), by: "s_attached", status: "done", text: "watching it" };
  assert.equal(lines(w.dir)[1], JSON.stringify(line));
  assert.deepEqual(w.queue.requestFor("r_one", T0 + 6000), {
    id,
    action: "pickup",
    at: iso(T0),
    state: "done",
    by_name: "document index",
    text: "watching it",
    answered_at: iso(T0 + 5000),
    reason: null
  });
  assert.deepEqual(pendingIds(w, T0 + 6000), []);
});

test("answer refuses a bad status, an unknown id, another session and a second answer", () => {
  const w = world();
  const id = ask(w.queue, "r_one", T0);
  const reason = (out: ReturnType<typeof answer>) => (out.ok ? "ok" : out.reason);
  assert.equal(reason(answer(w, "cq_nope", T0, "x".repeat(501), "maybe")), "bad_status");
  assert.equal(reason(answer(w, "cq_nope", T0, "x".repeat(501))), "too_long");
  assert.equal(reason(answer(w, "cq_nope", T0)), "unknown");
  assert.equal(reason(answer(w, id, T0, "", "done", "s_other")), "not_for");
  assert.equal(answer(w, id, T0 + 1, "first", "refused").ok, true);
  assert.equal(reason(answer(w, id, T0 + 2, "", "done", "s_other")), "not_for");
  const second = answer(w, id, T0 + 2, "second");
  assert.ok(!second.ok && second.reason === "answered");
  assert.equal(second.first.text, "first");
  assert.equal(second.first.status, "refused");
});

test("an expired request is still answered, once, by the session it was for, and the answer shows", () => {
  const w = world({ writeExpired: true });
  const id = ask(w.queue, "r_two", T0);
  const late = T0 + CATALOG.REQUEST_EXPIRY_MS + 60000;
  assert.deepEqual(pendingIds(w, late), []);
  assert.equal(w.queue.requestFor("r_two", late)?.state, "expired");
  const wrong = answer(w, id, late, "", "done", "s_other");
  assert.ok(!wrong.ok && wrong.reason === "not_for");
  assert.equal(answer(w, id, late, "served it").ok, true);
  const row = w.queue.requestFor("r_two", late + 1);
  assert.equal(row?.state, "done");
  assert.equal(row.text, "served it");
  assert.equal(row.reason, null);
  assert.deepEqual(pendingIds(w, late + 1), []);
  assert.equal(w.queue.confirms(id, "s_doc", late + 1), false);
  const again = answer(w, id, late + 2);
  assert.ok(!again.ok && again.reason === "answered");
});

test("answer text: the limit is counted in code points, and one more is refused", () => {
  const w = world();
  const first = ask(w.queue, "r_one", T0);
  const second = ask(w.queue, "r_two", T0);
  const over = answer(w, first, T0, "\u{1F600}".repeat(CATALOG.ANSWER_TEXT_MAX + 1));
  assert.ok(!over.ok && over.reason === "too_long");
  assert.equal(answer(w, second, T0, "\u{1F600}".repeat(CATALOG.ANSWER_TEXT_MAX)).ok, true);
});

test("the row shows the latest request, and an answer or an expiry for one day", () => {
  const w = world();
  assert.equal(w.queue.requestFor("r_one", T0), null);
  const first = ask(w.queue, "r_one", T0);
  assert.equal(w.queue.requestFor("r_one", T0 + 1)?.state, "waiting");
  answer(w, first, T0 + 10);
  assert.equal(w.queue.requestFor("r_one", T0 + 10 + CATALOG.ANSWER_SHOWN_MS - 1)?.state, "done");
  assert.equal(w.queue.requestFor("r_one", T0 + 10 + CATALOG.ANSWER_SHOWN_MS), null);
  const second = ask(w.queue, "r_one", T0 + 20, "launch");
  const row = w.queue.requestFor("r_one", T0 + 30);
  assert.equal(row?.id, second);
  assert.equal(row.action, "launch");
  const expiredAt = T0 + 20 + CATALOG.REQUEST_EXPIRY_MS;
  const later = createQueue({ dir: w.dir, writeExpired: true, pidAlive: () => true, log: () => {} });
  later.pending(expiredAt);
  assert.equal(w.queue.requestFor("r_one", expiredAt + CATALOG.ANSWER_SHOWN_MS - 1)?.state, "expired");
  assert.equal(w.queue.requestFor("r_one", expiredAt + CATALOG.ANSWER_SHOWN_MS), null);
});

test("a row names a session with no name by its id", () => {
  const w = world();
  writeAttach(w.dir, "s_other", T0);
  w.store.writeMonitor("s_other", { pid: ALIVE_PID, handoff_rev: 0, at: iso(T0) });
  ask(w.queue, "r_one", T0, "pickup", "s_other");
  assert.equal(w.queue.requestFor("r_one", T0 + 1)?.by_name, "s_other");
});

test("readAttached: the session, its name, and whether it is listening, by the queue's rule", () => {
  const w = world();
  const expected = { session: "s_attached", name: "document index", at: iso(T0), watching: true, closed: false };
  assert.deepEqual(w.queue.readAttached(T0 + 1), expected);
  assert.equal(w.queue.readAttached(T0 + 20 * 60000)?.watching, true);
  w.beat(T0, GONE_PID);
  assert.equal(w.queue.readAttached(T0 + 1)?.watching, false);
});

test("readAttached: a closed session is closed and not watching", () => {
  const w = world();
  w.store.close("s_attached");
  const attached = w.queue.readAttached(T0 + 1);
  assert.equal(attached?.closed, true);
  assert.equal(attached.watching, false);
});

test("readAttached: no record, a broken one, or a session not on disk is no agent", () => {
  const w = world();
  writeAttach(w.dir, "s_ghost", T0);
  assert.equal(w.queue.readAttached(T0), null);
  writeAttach(w.dir, "legacy", T0);
  assert.equal(w.queue.readAttached(T0), null);
  fs.writeFileSync(catalogAttachPath(w.dir), "{not json");
  assert.equal(w.queue.readAttached(T0), null);
  assert.equal(createQueue({ dir: tempDir() }).readAttached(T0), null);
});

test("pendingFor holds only the requests for that session, oldest first", () => {
  const w = world();
  const first = ask(w.queue, "r_one", T0);
  const second = ask(w.queue, "r_two", T0 + 1);
  ask(w.queue, "r_three", T0 + 2, "launch", LAUNCHER_FOR);
  assert.deepEqual(
    w.queue.pendingFor("s_attached", T0 + 3).map((request) => request.id),
    [first, second]
  );
  assert.deepEqual(w.queue.pendingFor("s_other", T0 + 3), []);
});

test("confirms names one request and one session, while it waits", () => {
  const w = world();
  const id = ask(w.queue, "r_one", T0);
  assert.equal(w.queue.confirms(id, "s_doc", T0 + 1), true);
  assert.equal(w.queue.confirms(id, "s_other", T0 + 1), false);
  assert.equal(w.queue.confirms("../x", "s_doc", T0 + 1), false);
  assert.equal(w.queue.confirms("cq_nope", "s_doc", T0 + 1), false);
  assert.equal(w.queue.confirms(id, "s_doc", T0 + CATALOG.REQUEST_EXPIRY_MS), false);
});

test("an answered pick-up confirms nothing", () => {
  const w = world();
  const id = ask(w.queue, "r_one", T0);
  answer(w, id, T0 + 1);
  assert.equal(w.queue.confirms(id, "s_doc", T0 + 2), false);
});

test("a launch of the server's own confirms after done until thirty minutes from the ask, and not after refused", () => {
  const w = world();
  const done = ask(w.queue, "r_one", T0, "launch", LAUNCHER_FOR);
  answer(w, done, T0 + 1, "", "done", LAUNCHER_FOR);
  assert.equal(w.queue.confirms(done, "s_doc", T0 + CATALOG.REQUEST_EXPIRY_MS - 1), true);
  assert.equal(w.queue.confirms(done, "s_doc", T0 + CATALOG.REQUEST_EXPIRY_MS), false);
  assert.equal(w.queue.confirms(done, "s_other", T0 + 2), false);
  const refused = ask(w.queue, "r_two", T0, "launch", LAUNCHER_FOR);
  answer(w, refused, T0 + 1, "", "refused", LAUNCHER_FOR);
  assert.equal(w.queue.confirms(refused, "s_doc", T0 + 2), false);
});

function history(count: number): World {
  const w = world();
  const stored: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const session = "s_old" + String(i);
    w.store.create({ id: session });
    const id = "cq_old" + String(i);
    const at = iso(T0 - 3 * CATALOG.ANSWER_SHOWN_MS);
    stored.push(JSON.stringify({ id, at, action: "pickup", review: "r_old" + String(i), session: "s_doc", for: session }));
    stored.push(JSON.stringify({ id, expired_at: at, reason: "timeout" }));
  }
  fs.writeFileSync(catalogRequestsPath(w.dir), stored.join("\n") + "\n");
  return w;
}

function fileCalls(t: { mock: typeof import("node:test").mock }, run: () => void): number {
  const names = ["readFileSync", "statSync", "lstatSync", "openSync", "existsSync", "readdirSync"] as const;
  const spies = names.map((name) => t.mock.method(fs, name));
  run();
  const calls = spies.reduce((sum, spy) => sum + spy.mock.callCount(), 0);
  for (const spy of spies) spy.mock.restore();
  return calls;
}

function poll(w: World): void {
  const lookup = w.queue.requestsAt(T0);
  for (let i = 0; i < 300; i += 1) lookup("r_old" + String(i));
  w.queue.readAttached(T0);
}

test("a second poll with nothing changed opens the queue file zero times", () => {
  const w = history(10);
  ask(w.queue, "r_now", T0);
  poll(w);
  const opened = w.reads.length;
  poll(w);
  assert.equal(w.reads.length, opened);
});

test("a poll over 300 old requests makes no more file calls than one over 10", (t) => {
  const counts = [10, 300].map((count) => {
    const w = history(count);
    ask(w.queue, "r_now", T0);
    poll(w);
    return fileCalls(t, () => {
      poll(w);
    });
  });
  assert.equal(counts[1], counts[0]);
});

test("append after a read does not read the file again", () => {
  const w = history(10);
  w.queue.pending(T0);
  const opened = w.reads.length;
  ask(w.queue, "r_now", T0);
  assert.equal(w.reads.length, opened);
});

test("an answered or expired request is not read again for its session", (t) => {
  const w = history(300);
  const counted = fileCalls(t, () => {
    w.queue.pending(T0);
  });
  assert.ok(counted < 20, String(counted));
});
