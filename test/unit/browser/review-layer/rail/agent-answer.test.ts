/*
 * read-when: A test of reading what the server says about the agent fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { readAgentAnswer } from "../../../../../src/browser/review-layer/rail/agent-answer.ts";

const AT = "2026-08-23T09:00:00.000Z";
const LATER = "2026-08-23T09:00:30.000Z";

test("anything that is not an object is no answer", () => {
  for (const value of [null, undefined, "waiting", 4, true, []]) assert.equal(readAgentAnswer(value), null);
});

test("every field is read once, with the times as numbers", () => {
  assert.deepEqual(
    readAgentAnswer({
      state: "waiting",
      listening: false,
      oldest_unanswered_at: AT,
      oldest_unanswered_item: "itm_a",
      last_reply_at: LATER,
      monitor_at: AT,
      activity_at: LATER,
      session_id: "s_1",
      session_name: "  lahe updates  ",
      session_name_from_page: true,
      state_dir_flag_needed: true,
      token: "not read"
    }),
    {
      state: "waiting",
      listening: false,
      oldestUnansweredAt: Date.parse(AT),
      oldestUnansweredText: AT,
      oldestItem: "itm_a",
      lastReplyAt: Date.parse(LATER),
      lastHeardAt: Date.parse(LATER),
      sessionId: "s_1",
      name: "lahe updates",
      nameFromPage: true,
      stateDirFlagNeeded: true
    }
  );
});

test("a state it does not know says nothing, and a time that is not a date counts as none", () => {
  const answer = readAgentAnswer({
    state: "hibernating",
    listening: "yes",
    oldest_unanswered_at: "soon",
    last_reply_at: 12,
    monitor_at: "",
    session_id: 7,
    session_name: "   "
  });
  assert.ok(answer);
  assert.deepEqual(
    [answer.state, answer.listening, answer.oldestUnansweredAt, answer.oldestUnansweredText],
    [null, null, null, "soon"]
  );
  assert.deepEqual(
    [answer.lastReplyAt, answer.lastHeardAt, answer.sessionId, answer.name, answer.nameFromPage, answer.stateDirFlagNeeded],
    [null, null, null, null, false, false]
  );
});
