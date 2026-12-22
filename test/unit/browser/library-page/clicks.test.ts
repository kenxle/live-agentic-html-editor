/*
 * read-when: Changing src/browser/library-page/clicks.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { decide } from "../../../../src/browser/library-page/clicks.ts";
import type { Choice, Decision } from "../../../../src/browser/library-page/clicks.ts";
import { beginOpen } from "../../../../src/browser/library-page/answers.ts";
import type { ClickAction, PageState } from "../../../../src/browser/library-page/state.ts";
import { freshList, okState, read, reviewIn, sessionIn } from "./support/list.ts";

function click(list: unknown, id: string, action: ClickAction, choice: Choice = {}, state: PageState = okState()): Decision {
  return decide(read(list), state, id, action, choice);
}

function opened(id: string): PageState {
  return beginOpen(okState(), read(freshList()), id, { tab: true, handoff: true });
}

test("Open on a servable row opens a tab and asks for a hand-over to the attached agent", () => {
  assert.deepEqual(click(freshList(), "r_stale", "open"), { kind: "open", tab: true, body: { review: "r_stale", handoff: true, confirmed: false } });
});

test("Open with no agent still opens, and asks for no hand-over", () => {
  const list = freshList();
  list.attached = null;
  assert.deepEqual(click(list, "r_mounted", "open"), { kind: "open", tab: true, body: { review: "r_mounted", handoff: false, confirmed: false } });
});

test("Open on a via-agent row goes through the agent and opens no tab", () => {
  assert.deepEqual(click(freshList(), "r_dev", "open"), { kind: "open", tab: false, body: { review: "r_dev", handoff: true, confirmed: false } });
});

test("Open on a via-agent row with no agent shows the hand-off message", () => {
  const list = freshList();
  list.attached = null;
  assert.deepEqual(click(list, "r_dev", "open"), { kind: "handoff" });
});

test("a click on a missing row, an unknown one or with no list does nothing", () => {
  assert.deepEqual(click(freshList(), "r_deleted", "open"), { kind: "none" });
  assert.deepEqual(click(freshList(), "r_deleted", "pickup"), { kind: "none" });
  assert.deepEqual(click(freshList(), "r_nothing", "open"), { kind: "none" });
  assert.deepEqual(decide(null, okState(), "r_brief", "open"), { kind: "none" });
});

test("Open while a request waits opens to read, and asks no second time", () => {
  assert.deepEqual(click(freshList(), "r_brief", "open"), { kind: "open", tab: true, body: { review: "r_brief", handoff: false, confirmed: false } });
  reviewIn(freshList(), "r_brief");
});

test("Open on a via-agent row with a request waiting says it is already waiting", () => {
  const list = freshList();
  reviewIn(list, "r_dev")["request"] = { id: "q", state: "waiting", action: "pickup", by_name: null, at: "" };
  assert.deepEqual(click(list, "r_dev", "open"), { kind: "already", text: "Already waiting for document index." });
});

test("Pick this up and Launch queue a request for the attached agent", () => {
  for (const action of ["pickup", "launch"] as const) {
    assert.deepEqual(click(freshList(), "r_old4", action), { kind: "request", body: { review: "r_old4", action, confirmed: false } });
  }
});

test("a second click while a request waits does nothing and says so", () => {
  assert.deepEqual(click(freshList(), "r_brief", "launch"), { kind: "already", text: "Already waiting for document index." });
});

test("with no agent, Pick this up and Launch show the hand-off panel instead of asking", () => {
  const list = freshList();
  list.attached = null;
  assert.deepEqual(click(list, "r_mounted", "pickup"), { kind: "handoff" });
  assert.deepEqual(click(list, "r_mounted", "launch"), { kind: "handoff" });
});

test("a watched session asks before a hand-over", () => {
  for (const action of ["open", "pickup", "launch"] as const) {
    assert.deepEqual(click(freshList(), "r_mounted", action), { kind: "confirm", action });
  }
});

test("Move the session sends the confirmation; Just open it to read sends no hand-over", () => {
  assert.deepEqual(click(freshList(), "r_mounted", "pickup", { confirmed: true }), { kind: "request", body: { review: "r_mounted", action: "pickup", confirmed: true } });
  assert.deepEqual(click(freshList(), "r_mounted", "open", { confirmed: true }), { kind: "open", tab: true, body: { review: "r_mounted", handoff: true, confirmed: true } });
  assert.deepEqual(click(freshList(), "r_mounted", "open", { read: true }), { kind: "open", tab: true, body: { review: "r_mounted", handoff: false, confirmed: false } });
});

test("a second click on Open while the first is in flight sends nothing", () => {
  const state = opened("r_mounted");
  for (const choice of [{}, { read: true }, { confirmed: true }]) {
    assert.deepEqual(click(freshList(), "r_mounted", "open", choice, state), { kind: "none" });
  }
  assert.notEqual(click(freshList(), "r_old4", "open", {}, state).kind, "none", "another row is not blocked");
  const viaAgent = beginOpen(okState(), read(freshList()), "r_dev", { tab: false, handoff: true });
  assert.deepEqual(click(freshList(), "r_dev", "open", {}, viaAgent), { kind: "none" }, "nor one that went through the agent");
});

test("an agent that is neither listening nor working does not block Open or Pick this up", () => {
  const list = freshList();
  Object.assign(sessionIn(list, "s_coach"), { watching: null, away: { session: "s_other", name: "other agent", last_active: null } });
  assert.deepEqual(click(list, "r_mounted", "open"), { kind: "open", tab: true, body: { review: "r_mounted", handoff: true, confirmed: false } });
  assert.equal(click(list, "r_mounted", "pickup").kind, "request");
});

test("a helper that launches itself needs no attached agent, and asks first if any agent is watching", () => {
  const list = freshList();
  list.attached = null;
  list["launch"] = { direct: true, host: "claude" };
  assert.deepEqual(click(list, "r_mounted", "launch"), { kind: "confirm", action: "launch" });
  assert.deepEqual(click(list, "r_mounted", "launch", { confirmed: true }), { kind: "request", body: { review: "r_mounted", action: "launch", confirmed: true } });
  assert.equal(click(list, "r_stale", "launch").kind, "request");
  assert.equal(click(list, "r_brief", "launch").kind, "already");
});
