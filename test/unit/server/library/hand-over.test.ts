/*
 * read-when: Changing src/server/library/hand-over.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import type { RequestBody } from "../../../../src/server/library/action-bodies.ts";
import { createOwedAnswers, requestReview } from "../../../../src/server/library/hand-over.ts";
import type { OwedAnswers } from "../../../../src/server/library/hand-over.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import { ME, T0, watching, world } from "./action-world.ts";
import type { World } from "./action-world.ts";

function body(action: "pickup" | "launch", confirmed = false, review = "r_doc"): RequestBody {
  assert.ok(isSafeId(review));
  return { review, action, confirmed };
}

function send(w: World, action: "pickup" | "launch", confirmed = false, owed: OwedAnswers = createOwedAnswers(w.parts)) {
  return requestReview(w.parts, owed, body(action, confirmed), T0);
}

type Out = Awaited<ReturnType<typeof requestReview>>;

function codeOf(out: Out): string {
  return "error" in out ? out.error.code : "";
}

function answered(out: Out): unknown {
  assert.ok("body" in out, JSON.stringify(out));
  return out.body;
}

function movedSite(w: World) {
  return { mode: "folder", root: w.root, file: w.file, url_path: "/page.html", name: null, address: null, worktree: false, moved: true } as const;
}

function unconnected(w: World): void {
  w.sessions.writeMonitor("s_attached", { pid: 1, handoff_rev: 9, at: new Date(T0).toISOString() });
}

test("an unknown review, then missing, are refused first", async (t) => {
  const w = world(t);
  unconnected(w);
  assert.equal(codeOf(await send(w, "launch")), "PROTO_NOT_OPENABLE");
  w.described({ openable: "missing", kind: "legacy" });
  const out = await send(w, "launch");
  assert.equal(codeOf(out), "PROTO_NOT_OPENABLE");
  assert.ok("error" in out && out.error.detail === "missing");
});

test("a launch needs a session, and a worktree row a main copy, before an agent is asked for", async (t) => {
  const w = world(t);
  unconnected(w);
  w.described({ kind: "legacy", session: "legacy" });
  assert.equal(codeOf(await send(w, "launch")), "PROTO_NO_LAUNCH");
  w.described({ kind: "worktree", candidate: null });
  assert.equal(codeOf(await send(w, "launch")), "PROTO_NO_LAUNCH");
  w.described({ kind: "worktree", candidate: null });
  assert.equal(codeOf(await send(w, "pickup")), "PROTO_NO_AGENT", "a pick-up of such a row is not a launch");
});

test("for a launch the server runs, somebody on the session asks first, and no window opens", async (t) => {
  const w = world(t);
  unconnected(w);
  w.state.launcherThere = true;
  w.described({ watching: watching("s_other") });
  assert.equal(codeOf(await send(w, "launch")), "PROTO_CONFIRM_NEEDED");
  assert.deepEqual(w.launches, []);
  assert.deepEqual(w.writes(), []);
});

test("otherwise no agent is said before the confirm question, and an agent that has it already is asked for nothing", async (t) => {
  const w = world(t);
  w.described({ watching: watching("s_other") });
  unconnected(w);
  assert.equal(codeOf(await send(w, "pickup")), "PROTO_NO_AGENT");
  w.sessions.writeMonitor("s_attached", { pid: 1, handoff_rev: 0, at: new Date(T0).toISOString() });
  assert.equal(codeOf(await send(w, "pickup")), "PROTO_CONFIRM_NEEDED");
  assert.equal(codeOf(await send(w, "launch")), "PROTO_CONFIRM_NEEDED");
  assert.deepEqual(w.writes(), []);
  w.described({ session: "s_attached" });
  assert.deepEqual(answered(await send(w, "pickup")), { request_id: null });
  assert.deepEqual(w.writes(), []);
});

test("a row that only an agent can open is still asked for, though that agent owns it", async (t) => {
  const w = world(t);
  w.described({ session: "s_attached", openable: "via-agent", site: null });
  const out = answered(await send(w, "pickup"));
  assert.match(JSON.stringify(out), /cq_/);
});

test("confirmed, the pick-up is queued with ids only and one log line", async (t) => {
  const w = world(t);
  w.described({ watching: watching("s_other") });
  const out = answered(await send(w, "pickup", true));
  assert.match(JSON.stringify(out), /^\{"request_id":"cq_[0-9a-f]+"\}$/);
  assert.deepEqual(w.writes(), ["queue pickup for s_attached"]);
  assert.deepEqual(w.lines, ["catalog pickup review=r_doc age_days=0"]);
  const [queued] = w.real.pending(T0);
  assert.deepEqual([queued?.review, queued?.session, queued?.for], ["r_doc", "s_doc", "s_attached"]);
});

test("a second click while one waits, and a sixth waiting request, are refused", async (t) => {
  const w = world(t);
  w.described();
  answered(await send(w, "pickup"));
  assert.equal(codeOf(await send(w, "pickup")), "PROTO_REQUEST_PENDING");
  for (const review of ["r_1", "r_2", "r_3", "r_4"]) w.real.append({ action: "pickup", review, session: "s_doc", for: "s_attached" }, T0);
  w.described({ review: "r_five" });
  const sixth = await requestReview(w.parts, createOwedAnswers(w.parts), body("pickup", false, "r_five"), T0);
  assert.equal(codeOf(sixth), "PROTO_QUEUE_FULL");
});

test("a pick-up that cannot be written down is a fault of the server, as it was", async (t) => {
  const w = world(t);
  w.described();
  w.queue.append = () => {
    throw new Error("ENOSPC: full");
  };
  await assert.rejects(() => send(w, "pickup"), /ENOSPC/);
  assert.deepEqual(w.lines, []);
});

test("a moved document is given its address and stamped before it is handed over", async (t) => {
  const w = world(t);
  w.described({ site: movedSite(w) });
  answered(await send(w, "pickup"));
  assert.deepEqual(w.writes(), ["bind " + w.root, "stamp r_doc", "recorded r_doc " + w.file, "queue pickup for s_attached"]);
});

test("a moved document another review holds, or nobody can tell about, is not stamped", async (t) => {
  const w = world(t);
  w.described({ site: movedSite(w) });
  w.state.holder = { known: true, review: "r_other" };
  answered(await send(w, "pickup"));
  assert.deepEqual(w.writes(), ["bind " + w.root, "queue pickup for s_attached"]);
  w.events.length = 0;
  w.lines.length = 0;
  w.described({ review: "r_two", site: movedSite(w) });
  w.state.holder = { known: false, why: "no file handles" };
  answered(await requestReview(w.parts, createOwedAnswers(w.parts), body("pickup", false, "r_two"), T0));
  assert.deepEqual(w.writes(), ["bind " + w.root, "queue pickup for s_attached"]);
  assert.equal(w.lines[0], "Library Open of review r_two: could not tell which review holds its file (no file handles). Nothing was stamped");
});

test("a retired review's moved document gets its address and is not stamped", async (t) => {
  const w = world(t);
  w.described({ site: movedSite(w), retired: true });
  answered(await send(w, "pickup"));
  assert.deepEqual(w.writes(), ["bind " + w.root, "queue pickup for s_attached"]);
});

test("a moved document whose main copy is not this user's is refused, and nothing is named or queued", async (t) => {
  const w = world(t);
  w.described({ site: movedSite(w) });
  w.owners.set(w.file, ME + 1);
  assert.equal(codeOf(await send(w, "pickup")), "PROTO_NOT_OPENABLE");
  assert.deepEqual(w.writes(), []);
});

test("a launch writes the request, names the session, opens the window and answers launched", async (t) => {
  const w = world(t);
  w.state.launcherThere = true;
  w.described({ display_name: "Coach brief" });
  const out = answered(await send(w, "launch"));
  assert.match(JSON.stringify(out), /"launched":true/);
  assert.equal(w.sessions.read("s_doc")?.name, "Coach brief");
  assert.equal(w.launches.length, 1);
  assert.ok(!String(w.launches[0]?.handoff).includes("Coach brief"), "a name read off a page is not in the hand-off");
  const row = w.real.requestsAt(T0)("r_doc");
  assert.deepEqual([row?.state, row?.action, row?.text], ["done", "launch", "Launched claude in a new Terminal window."]);
});

test("a window that did not open is a refused request", async (t) => {
  const w = world(t);
  w.state.launcherThere = true;
  w.state.launched = { ok: false, text: "Couldn't open a Terminal window: no" };
  w.described();
  assert.match(JSON.stringify(answered(await send(w, "launch"))), /"launched":false/);
  assert.equal(w.real.requestsAt(T0)("r_doc")?.state, "refused");
});

test("a row with no hand-off message is refused and the request answered", async (t) => {
  const w = world(t);
  w.state.launcherThere = true;
  w.described({ session: "legacy", kind: "static" });
  assert.equal(codeOf(await send(w, "launch")), "PROTO_NO_LAUNCH");
  assert.equal(w.real.requestsAt(T0)("r_doc")?.state, "refused");
  assert.deepEqual(w.launches, []);
});

test("two clicks at once open one window", async (t) => {
  const w = world(t);
  w.state.launcherThere = true;
  w.described();
  const owed = createOwedAnswers(w.parts);
  const [one, two] = await Promise.all([send(w, "launch", false, owed), send(w, "launch", false, owed)]);
  assert.equal(w.launches.length, 1);
  assert.deepEqual([codeOf(one), codeOf(two)], ["", "PROTO_REQUEST_PENDING"]);
});

test("an answer that cannot be written is still launched, is tried again, and logs once", async (t) => {
  const w = world(t);
  w.state.launcherThere = true;
  w.described();
  let full = true;
  const answer = w.queue.answer;
  w.queue.answer = (input, nowMs) => {
    if (full) throw new Error("ENOSPC: full");
    return answer(input, nowMs);
  };
  const owed = createOwedAnswers(w.parts);
  const out = answered(await send(w, "launch", false, owed));
  assert.match(JSON.stringify(out), /"launched":true/);
  assert.equal(w.real.requestsAt(T0)("r_doc")?.state, "waiting");
  owed.settle(T0 + 1000);
  owed.settle(T0 + 2000);
  const owedLines = w.lines.filter((line) => line.includes("could not be written"));
  assert.equal(owedLines.length, 1);
  assert.match(String(owedLines[0]), /^catalog launch cq_[0-9a-f]+: its answer could not be written \(ENOSPC: full\)\. It is tried again$/);
  full = false;
  owed.settle(T0 + 40 * 60 * 1000);
  const row = w.real.requestsAt(T0 + 40 * 60 * 1000)("r_doc");
  assert.deepEqual([row?.state, row?.answered_at], ["done", new Date(T0).toISOString()]);
  assert.equal(row?.by_name, "the Library");
});

test("the owed answer is tried again at the next request", async (t) => {
  const w = world(t);
  w.state.launcherThere = true;
  w.described();
  let full = true;
  const answer = w.queue.answer;
  w.queue.answer = (input, nowMs) => {
    if (full) throw new Error("ENOSPC: full");
    return answer(input, nowMs);
  };
  const owed = createOwedAnswers(w.parts);
  answered(await send(w, "launch", false, owed));
  full = false;
  w.described({ review: "r_two", path: path.join(w.root, "page.html") });
  await requestReview(w.parts, owed, body("pickup", false, "r_two"), T0);
  assert.equal(w.real.requestsAt(T0)("r_doc")?.state, "done");
});
