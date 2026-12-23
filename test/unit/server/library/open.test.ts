/*
 * read-when: Changing src/server/library/open.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { openReview } from "../../../../src/server/library/open.ts";
import type { OpenBody } from "../../../../src/server/library/action-bodies.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import { ME, T0, watching, world } from "./action-world.ts";
import type { World } from "./action-world.ts";

function body(over: Partial<Omit<OpenBody, "review">> = {}, review = "r_doc"): OpenBody {
  assert.ok(isSafeId(review));
  return { review, handoff: false, confirmed: false, ...over };
}

async function open(w: World, over: Partial<Omit<OpenBody, "review">> = {}) {
  return openReview(w.parts, body(over), T0);
}

function codeOf(out: Awaited<ReturnType<typeof openReview>>): string {
  return "error" in out ? out.error.code : "";
}

function detailOf(out: Awaited<ReturnType<typeof openReview>>): string {
  return "error" in out ? String(out.error.detail) : "";
}

function opened(out: Awaited<ReturnType<typeof openReview>>) {
  assert.ok("body" in out, JSON.stringify(out));
  return out.body;
}

const HANDOFF = { handoff: true };

test("an unknown review is refused", async (t) => {
  const w = world(t);
  const out = await open(w);
  assert.equal(codeOf(out), "PROTO_NOT_OPENABLE");
  assert.equal(detailOf(out), "unknown review");
});

test("missing is refused before anything about a hand-over or the files", async (t) => {
  const w = world(t);
  w.described({ openable: "missing", watching: watching("s_other") });
  w.owners.set(w.root, ME + 1);
  const out = await open(w, HANDOFF);
  assert.equal(detailOf(out), "missing");
  assert.deepEqual(w.writes(), []);
});

test("via-agent with no hand-over asked for is refused, though no agent is listening", async (t) => {
  const w = world(t);
  w.described({ openable: "via-agent", site: null });
  w.sessions.writeMonitor("s_attached", { pid: 1, handoff_rev: 9, at: new Date(T0).toISOString() });
  const out = await open(w);
  assert.match(detailOf(out), /^via-agent: /);
});

test("via-agent with a hand-over and no listening agent answers PROTO_NO_AGENT before the confirm question", async (t) => {
  const w = world(t);
  w.described({ openable: "via-agent", site: null, watching: watching("s_other") });
  w.sessions.writeMonitor("s_attached", { pid: 1, handoff_rev: 9, at: new Date(T0).toISOString() });
  assert.equal(codeOf(await open(w, HANDOFF)), "PROTO_NO_AGENT");
  assert.deepEqual(w.writes(), []);
});

test("via-agent, another agent on the session and not confirmed: asked first, nothing queued", async (t) => {
  const w = world(t);
  w.described({ openable: "via-agent", site: null, watching: watching("s_other") });
  assert.equal(codeOf(await open(w, HANDOFF)), "PROTO_CONFIRM_NEEDED");
  assert.deepEqual(w.writes(), []);
});

test("via-agent queues a pick-up and answers no address", async (t) => {
  const w = world(t);
  w.described({ openable: "via-agent", site: null, watching: watching("s_other") });
  const out = opened(await open(w, { handoff: true, confirmed: true }));
  assert.equal(out.url, null);
  assert.match(String(out.request_id), /^cq_/);
  assert.deepEqual(w.writes(), ["queue pickup for s_attached"]);
  assert.deepEqual(w.lines, ["catalog open review=r_doc age_days=0"]);
});

test("via-agent with a pick-up that cannot be written down fails, since nothing opened", async (t) => {
  const w = world(t);
  w.described({ openable: "via-agent", site: null });
  w.queue.append = () => {
    throw new Error("ENOSPC: full");
  };
  await assert.rejects(() => open(w, HANDOFF), /ENOSPC/);
  assert.deepEqual(w.lines, []);
});

test("files that are not this user's are refused before the confirm question, and nothing is named", async (t) => {
  const w = world(t);
  w.described({ watching: watching("s_other") });
  w.owners.set(w.root, ME + 1);
  const out = await open(w, HANDOFF);
  assert.equal(codeOf(out), "PROTO_NOT_OPENABLE");
  assert.equal(detailOf(out), "not owned by the current user, or not on disk");
  assert.deepEqual(w.writes(), []);
  assert.deepEqual(w.lines, []);
});

test("a recorded file that is not on disk is refused", async (t) => {
  const w = world(t);
  w.described({ served_path: path.join(w.root, "gone.html") });
  assert.equal(codeOf(await open(w)), "PROTO_NOT_OPENABLE");
  assert.deepEqual(w.writes(), []);
});

test("another agent on the session: the confirm question comes before anything is named or stamped", async (t) => {
  const w = world(t);
  w.described({ watching: watching("s_other") });
  assert.equal(codeOf(await open(w, HANDOFF)), "PROTO_CONFIRM_NEEDED");
  assert.deepEqual(w.writes(), []);
  assert.deepEqual(w.lines, []);
  const out = opened(await open(w, { handoff: true, confirmed: true }));
  assert.match(String(out.request_id), /^cq_/);
  assert.deepEqual(w.writes(), ["bind " + w.root, "stamp r_doc", "queue pickup for s_attached"]);
});

test("an Open with no hand-over asks nothing about who is on the session", async (t) => {
  const w = world(t);
  w.described({ watching: watching("s_other") });
  const out = opened(await open(w));
  assert.equal(out.url, "http://docs.lahe.localhost:1483/page.html");
  assert.deepEqual([out.request_id, out.not_asked, out.held_by, out.retired], [null, null, null, false]);
});

test("the file's holder is this review: stamped", async (t) => {
  const w = world(t);
  w.described();
  w.state.holder = { known: true, review: "r_doc" };
  opened(await open(w));
  assert.deepEqual(w.writes(), ["bind " + w.root, "stamp r_doc"]);
});

test("a retired review is never stamped, and the answer says it is retired", async (t) => {
  const w = world(t);
  w.described({ retired: true });
  const out = opened(await open(w));
  assert.equal(out.retired, true);
  assert.deepEqual(w.writes(), ["bind " + w.root]);
});

test("another review holds the file: its own site, its name, and nothing stamped", async (t) => {
  const w = world(t);
  const otherRoot = path.join(w.dir);
  w.described();
  w.described({
    review: "r_other",
    display_name: "Other",
    site: { mode: "folder", root: otherRoot, file: w.file, url_path: "/docs/page.html", name: null, address: null, worktree: false }
  });
  w.state.holder = { known: true, review: "r_other" };
  const out = opened(await open(w));
  assert.deepEqual(out.held_by, { review: "r_other", name: "Other" });
  assert.equal(out.url, "http://" + path.basename(otherRoot) + ".lahe.localhost:1483/docs/page.html");
  assert.deepEqual(w.writes(), ["bind " + otherRoot]);
});

test("the holder's site does not hold the file: the file's own address", async (t) => {
  const w = world(t);
  const elsewhere = path.join(w.dir, "elsewhere");
  fs.mkdirSync(elsewhere);
  w.described();
  w.described({
    review: "r_other",
    path: null,
    served_path: null,
    site: { mode: "folder", root: elsewhere, file: elsewhere, url_path: "/", name: null, address: null, worktree: false }
  });
  w.state.holder = { known: true, review: "r_other" };
  const out = opened(await open(w));
  assert.equal(out.url, "http://docs.lahe.localhost:1483/page.html");
  assert.deepEqual(w.writes(), ["bind " + elsewhere, "bind " + w.root]);
});

test("the holder's site is used only when it is this user's", async (t) => {
  const w = world(t);
  w.described();
  const theirs = w.dir;
  w.described({
    review: "r_other",
    path: null,
    served_path: null,
    site: { mode: "folder", root: theirs, file: w.file, url_path: "/", name: null, address: null, worktree: false }
  });
  w.owners.set(theirs, ME + 1);
  w.state.holder = { known: true, review: "r_other" };
  opened(await open(w));
  assert.deepEqual(w.writes(), ["bind " + w.root]);
});

test("a holder that cannot be described still holds the file: nothing stamped", async (t) => {
  const w = world(t);
  w.described();
  w.state.holder = { known: true, review: "r_new" };
  const out = opened(await open(w));
  assert.deepEqual(out.held_by, { review: "r_new", name: "r_new" });
  assert.deepEqual(w.writes(), ["bind " + w.root]);
});

test("cannot tell who holds the file: the file's own address, nothing stamped, and one log line", async (t) => {
  const w = world(t);
  w.described({ site: { mode: "folder", root: w.root, file: w.file, url_path: "/page.html", name: null, address: null, worktree: false, moved: true } });
  w.state.holder = { known: false, why: "no file handles" };
  const out = opened(await open(w));
  assert.equal(out.url, "http://docs.lahe.localhost:1483/page.html");
  assert.equal(out.held_by, null);
  assert.deepEqual(w.writes(), ["bind " + w.root]);
  assert.deepEqual(w.lines, [
    "Library Open of review r_doc: could not tell which review holds its file (no file handles). Nothing was stamped",
    "catalog open review=r_doc age_days=0"
  ]);
});

test("a moved document is stamped and its main path recorded", async (t) => {
  const w = world(t);
  w.described({ site: { mode: "folder", root: w.root, file: w.file, url_path: "/page.html", name: null, address: null, worktree: false, moved: true } });
  opened(await open(w));
  assert.deepEqual(w.writes(), ["bind " + w.root, "stamp r_doc", "recorded r_doc " + w.file]);
});

test("while the pages port is not bound, Open is refused and logs nothing", async (t) => {
  const w = world(t);
  w.described();
  w.state.port = null;
  assert.equal(detailOf(await open(w)), "the helper is not serving pages");
  assert.deepEqual(w.lines, []);
});

test("a read-only worktree copy is opened at its own address, with no owner check, name or stamp", async (t) => {
  const w = world(t);
  w.described({
    path: path.join(w.root, "gone.html"),
    served_path: null,
    kind: "worktree",
    site: { mode: null, root: null, file: null, url_path: "/p", name: "n", address: "http://n.lahe.localhost:1/p", worktree: true }
  });
  const out = opened(await open(w));
  assert.equal(out.url, "http://n.lahe.localhost:1/p");
  assert.deepEqual(w.writes(), []);
  assert.deepEqual(w.events.filter((one) => one === "holderOf"), []);
});

test("nothing is asked when the attached agent already owns the session, or is on it", async (t) => {
  const w = world(t);
  w.described({ session: "s_attached" });
  const owned = opened(await open(w, HANDOFF));
  assert.deepEqual([owned.request_id, owned.not_asked], [null, null]);
  w.described({ watching: watching("s_attached") });
  const on = opened(await open(w, HANDOFF));
  assert.deepEqual([on.request_id, on.not_asked], [null, null]);
  assert.deepEqual(w.writes().filter((one) => one.startsWith("queue")), []);
});

test("no agent, a full queue and a waiting request each say why nobody was asked, and the address is answered", async (t) => {
  const w = world(t);
  w.described();
  w.sessions.writeMonitor("s_attached", { pid: 1, handoff_rev: 9, at: new Date(T0).toISOString() });
  const none = opened(await open(w, HANDOFF));
  assert.equal(none.not_asked, "no_agent");
  assert.ok(none.url);
  w.sessions.writeMonitor("s_attached", { pid: 1, handoff_rev: 0, at: new Date(T0).toISOString() });
  const first = opened(await open(w, HANDOFF));
  assert.match(String(first.request_id), /^cq_/);
  const second = opened(await open(w, HANDOFF));
  assert.deepEqual([second.request_id, second.not_asked, second.url !== null], [null, "request_pending", true]);
  for (const review of ["r_1", "r_2", "r_3", "r_4"]) w.real.append({ action: "pickup", review, session: "s_doc", for: "s_attached" }, T0);
  w.described({ review: "r_five" });
  const full = opened(await openReview(w.parts, body(HANDOFF, "r_five"), T0));
  assert.equal(full.not_asked, "queue_full");
});

test("a hand-over that cannot be written down does not fail the Open", async (t) => {
  const w = world(t);
  w.described();
  w.queue.append = () => {
    throw new Error("ENOSPC: full");
  };
  const out = opened(await open(w, HANDOFF));
  assert.deepEqual([out.request_id, out.not_asked, out.url], [null, "not_written", "http://docs.lahe.localhost:1483/page.html"]);
  assert.deepEqual(w.lines, [
    "Library Open of review r_doc: its hand-over could not be written down (ENOSPC: full)",
    "catalog open review=r_doc age_days=0"
  ]);
});

test("the server gets a turn between describing, asking who holds the file, and binding", async (t) => {
  const w = world(t);
  w.described();
  w.state.holder = { known: true, review: "r_doc" };
  opened(await open(w));
  assert.deepEqual(w.events.filter((one) => !one.startsWith("stamp")), [
    "describe r_doc",
    "turn",
    "holderOf",
    "turn",
    "bind " + w.root
  ]);
});

test("a read-only worktree copy asks before a hand-over too", async (t) => {
  const w = world(t);
  w.described({
    kind: "worktree",
    watching: watching("s_other"),
    site: { mode: null, root: null, file: null, url_path: "/p", name: "n", address: "http://n.lahe.localhost:1/p", worktree: true }
  });
  assert.equal(codeOf(await open(w, HANDOFF)), "PROTO_CONFIRM_NEEDED");
  assert.deepEqual(w.writes(), []);
});

test("an agent that starts on the session while Open runs is asked about too", async (t) => {
  const w = world(t);
  w.described();
  const opening = open(w, { handoff: true });
  w.described({ watching: watching("s_other") });
  assert.equal(codeOf(await opening), "PROTO_CONFIRM_NEEDED");
  assert.deepEqual(w.writes(), []);
});

test("a review retired while a hand-over's Open runs is not stamped", async (t) => {
  const w = world(t);
  w.described();
  const opening = open(w, { handoff: true });
  w.described({ retired: true });
  assert.equal(opened(await opening).retired, true);
  assert.deepEqual(w.writes().filter((one) => one.startsWith("stamp")), []);
});
