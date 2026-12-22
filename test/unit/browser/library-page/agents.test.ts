/*
 * read-when: Changing src/browser/library-page/agents.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { handoffFor, headerView, liveAgent, watchText } from "../../../../src/browser/library-page/agents.ts";
import type { SentencePlace } from "../../../../src/browser/library-page/agents.ts";
import { timeFormatter } from "../../../../src/browser/library-page/times.ts";
import { handoffMessage } from "../../../../src/contract/agent-liveness.ts";
import { NOW, freshList, read, sessionIn } from "./support/list.ts";
import type { RawList } from "./support/list.ts";

const AT_1558 = "2026-09-28T15:58:00.000Z";
const AT_1548 = "2026-09-28T15:48:00.000Z";

function withWatcher(list: RawList, id: string, watching: unknown, away: unknown = null): RawList {
  Object.assign(sessionIn(list, id), { watching, away });
  return list;
}

function watch(list: RawList, id: string, place: SentencePlace = "middle"): string {
  const library = read(list);
  const card = library.cards.find((c) => c.id === id);
  assert.ok(card);
  return watchText(card.session, card.title, library, timeFormatter(NOW, "UTC"), place);
}

test("the header names the attached agent before any click", () => {
  assert.deepEqual(headerView(read(freshList())), { attached: true, text: "Hand-overs go to: document index" });
});

test("an attached agent with no name is named by its session id", () => {
  const list = freshList();
  list.attached = { session: "s_index", name: null, watching: true, closed: false };
  assert.equal(headerView(read(list)).text, "Hand-overs go to: s_index");
});

test("with no agent attached the header says so", () => {
  const list = freshList();
  list.attached = null;
  assert.deepEqual(headerView(read(list)), { attached: false, text: "No agent attached. Open still works; hand-overs give you a message to paste." });
  assert.equal(headerView(null).text, "No agent attached. Open still works; hand-overs give you a message to paste.");
});

test("an attached agent that stopped watching is not offered hand-overs", () => {
  const list = freshList();
  list.attached = { session: "s_index", name: "document index", watching: false, closed: false };
  assert.equal(liveAgent(read(list).attached), null);
  assert.deepEqual(headerView(read(list)), {
    attached: false,
    text: "document index is attached but has stopped watching. Open still works; hand-overs give you a message to paste."
  });
});

test("the header says no agent attached when the attached session is closed", () => {
  const list = freshList();
  list.attached = { session: "s_index", name: "document index", watching: true, closed: true };
  assert.equal(liveAgent(read(list).attached), null);
  assert.equal(headerView(read(list)).text, "No agent attached. Open still works; hand-overs give you a message to paste.");
});

test("when the helper launches agents itself, both no-agent sentences say Launch works", () => {
  const list = freshList();
  list["launch"] = { direct: true, host: "claude" };
  list.attached = null;
  assert.match(headerView(read(list)).text, /Open and Launch a new agent still work/);
  list.attached = { session: "s", name: "n", watching: false, closed: false };
  assert.match(headerView(read(list)).text, /^n is attached but has stopped watching. Open and Launch/);
});

test("the card names the Library's own agent when it is the watcher", () => {
  assert.equal(watch(freshList(), "s_ops"), "document index (the agent that opened this Library) is listening");
});

test("a watcher with no name is named by its session id on the card", () => {
  assert.equal(watch(withWatcher(freshList(), "s_coach", { session: "s_coach", name: null }), "s_coach"), "s_coach is listening");
});

test("a card watched by its own agent does not repeat the card's title", () => {
  const list = freshList();
  assert.equal(watch(list, "s_coach"), "its own agent is listening");
  sessionIn(list, "s_coach")["name"] = "Feature Brief: Coach Activity";
  withWatcher(list, "s_coach", { session: "s_coach", name: "Feature Brief: Coach Activity" });
  assert.equal(watch(list, "s_coach"), "its own agent is listening");
  withWatcher(list, "s_coach", { session: "s_other", name: "other agent" });
  assert.equal(watch(list, "s_coach"), "other agent is listening");
});

test("a card whose agent's monitor is live says it is listening", () => {
  const list = withWatcher(freshList(), "s_coach", { session: "s_other", name: "other agent", state: "listening", last_active: AT_1558 });
  assert.equal(watch(list, "s_coach"), "other agent is listening");
});

test("a card whose agent ran a lahe command inside the working window says it is working, and when", () => {
  const list = withWatcher(freshList(), "s_coach", { session: "s_other", name: "other agent", state: "working", last_active: AT_1558 });
  assert.equal(watch(list, "s_coach"), "other agent is working, last active 3:58 PM");
});

test("a card whose agent is neither says when it was last active", () => {
  const list = withWatcher(freshList(), "s_coach", null, { session: "s_other", name: "other agent", last_active: AT_1548 });
  assert.equal(watch(list, "s_coach"), "other agent last active 3:48 PM, not listening");
  withWatcher(list, "s_coach", null, { session: "s_other", name: "other agent", last_active: null });
  assert.equal(watch(list, "s_coach"), "other agent is not listening");
});

test("a card with no agent at all says nobody is listening", () => {
  assert.equal(watch(withWatcher(freshList(), "s_coach", null), "s_coach"), "no agent listening");
});

test("the card's own agent and the Library's agent keep their short names in each state", () => {
  const list = withWatcher(freshList(), "s_coach", { session: "s_coach", name: "coach activity", state: "working", last_active: AT_1558 });
  assert.equal(watch(list, "s_coach"), "its own agent is working, last active 3:58 PM");
  assert.equal(watch(list, "s_coach", "start"), "Its own agent is working, last active 3:58 PM");
  withWatcher(list, "s_coach", null, { session: "s_coach", name: "coach activity", last_active: AT_1548 });
  assert.equal(watch(list, "s_coach"), "its own agent last active 3:48 PM, not listening");
  withWatcher(list, "s_ops", { session: "s_index", name: "document index", state: "listening", last_active: null });
  assert.equal(watch(list, "s_ops"), "document index (the agent that opened this Library) is listening");
});

test("the hand-off message takes the session over, and leaves out a name read off a page", () => {
  const list = freshList();
  const session = (): ReturnType<typeof read>["cards"][number]["session"] => {
    const card = read(list).cards.find((c) => c.id === "s_coach");
    assert.ok(card);
    return card.session;
  };
  const expected = (name: string | null, stateDir: string | null): string =>
    handoffMessage({ from: "library", sessionId: "s_coach", name, stateDir, request: null });
  assert.equal(handoffFor(session(), null), expected("coach activity", null));
  assert.equal(handoffFor(session(), "/tmp/state"), expected("coach activity", "/tmp/state"));
  assert.equal(handoffFor(session(), ""), expected("coach activity", null));
  sessionIn(list, "s_coach")["name_from_page"] = true;
  assert.equal(handoffFor(session(), null), expected(null, null));
});

test("a legacy session has no id or name to hand over", () => {
  const card = read(freshList()).cards.find((c) => c.id === "legacy");
  assert.ok(card);
  assert.equal(handoffFor(card.session, null), handoffMessage({ from: "library", sessionId: null, name: null, stateDir: null, request: null }));
});
