/*
 * read-when: A test of what the rail says about the connection or the agent fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { readAgentAnswer } from "../../../../../src/browser/review-layer/rail/agent-answer.ts";
import type { AgentAnswer } from "../../../../../src/browser/review-layer/rail/agent-answer.ts";
import { STATUS } from "../../../../../src/browser/review-layer/rail/rail-names.ts";
import type { StorageStatus } from "../../../../../src/browser/review-layer/rail/rail-names.ts";
import {
  LIMIT_SEPARATE_STORAGE_NO_HELPER,
  STATUS_SHORT,
  STATUS_TEXT,
  ageLabel,
  agentLine,
  bannerView,
  statusView
} from "../../../../../src/browser/review-layer/rail/status-words.ts";
import type { Standing, StatusView } from "../../../../../src/browser/review-layer/rail/status-words.ts";

const NOW = Date.parse("2026-08-23T09:00:00.000Z");
const ago = (ms: number): string => new Date(NOW - ms).toISOString();
const HINT = "Click to copy a message you can send to an agent.";

function answer(fields: Readonly<Record<string, unknown>>): AgentAnswer {
  const read = readAgentAnswer(fields);
  assert.ok(read);
  return read;
}

function view(
  fields: Readonly<Record<string, unknown>> | null,
  status: StorageStatus | null = STATUS.STORED,
  standing: Standing | null = null,
  now: number = NOW
): StatusView {
  return statusView({ status, answer: fields === null ? null : answer(fields), standing, now });
}

test("the rail's ages are short units, not a clock", () => {
  assert.deepEqual(
    [0, 40000, 59499, 59500, 360000, 3600000, 7200000, 172800000, -5].map(ageLabel),
    ["0s", "40s", "59s", "1m", "6m", "1h", "2h", "2d", "0s"]
  );
});

test("each storage status has its short line and its long one, in today's words", () => {
  assert.deepEqual(STATUS_SHORT, {
    kept_locally: "Kept in this browser",
    kept_unconfirmed: "Kept in this browser",
    stored: "Stored",
    page_reloading: "Page updated. Reloading..."
  });
  assert.deepEqual(STATUS_TEXT, {
    kept_locally: "Kept in this browser. Nothing is lost; it will be stored when the helper is back.",
    kept_unconfirmed: "Kept in this browser. It is stored the moment the helper confirms it.",
    stored: "Stored.",
    page_reloading: "Page updated. Reloading, your comments and edits come with it."
  });
  assert.equal(LIMIT_SEPARATE_STORAGE_NO_HELPER, "A second window in a separate browser profile cannot be detected.");
  assert.equal(view(null, null).text, "Kept in this browser");
});

test("the quiet indicator answers one question: is the chain intact", () => {
  const connected = view({ state: "none", listening: true });
  assert.deepEqual([connected.text, connected.loud], ["Stored · agent listening", false]);
  assert.equal(view({ state: "none", listening: false }).text, "Stored · no agent listening");
  assert.equal(view({ state: "none", listening: null }).text, "Stored");
});

test("the hover text carries everything the tool knows about the connection", () => {
  const title = view({
    state: "waiting",
    listening: true,
    oldest_unanswered_at: ago(45000),
    last_reply_at: ago(240000),
    session_name: "lahe updates"
  }).title;
  assert.equal(
    title,
    "The helper is answering this page, so comments and edits reach it as you make them. " +
      "An agent has this review open. The agent on this review is named lahe updates. " +
      "The agent last replied 4m ago. Your oldest unanswered item has been waiting 45s. " +
      "Your comments and edits are stored in this browser and in the helper's log on disk. " +
      "You can get your own copy any time: use Copy review or Export review to file in the menu."
  );
  const bare = view({ state: "none", listening: null }).title;
  assert.equal(
    bare,
    "The helper is answering this page, so comments and edits reach it as you make them. " +
      "Whether an agent has this review open cannot be checked on this computer. " +
      "The agent has not replied on this review yet. " +
      "Your comments and edits are stored in this browser and in the helper's log on disk."
  );
  assert.equal(
    view({ state: "waiting", listening: true }, STATUS.KEPT_LOCALLY).title,
    "The helper is not answering right now, so your work is being kept in this browser until it is. " +
      "Your comments and edits are stored in this browser and in the helper's log on disk."
  );
});

test("one line, and it never contradicts itself", () => {
  const line = view({ state: "waiting", listening: true, oldest_unanswered_at: ago(360000), last_reply_at: ago(900000) });
  assert.equal(line.text, "Stored · nothing back yet, 6m");
});

test("work that is not stored yet says nothing about agents", () => {
  const line = view({ state: "no_agent", listening: false, oldest_unanswered_at: ago(600000) }, STATUS.KEPT_LOCALLY);
  assert.deepEqual([line.text, line.agentState, line.loud, line.agedMs], ["Kept in this browser", null, false, null]);
});

test("the line stays quiet for the first half minute, then says how long, and gets loud by the one rule", () => {
  const cases: readonly (readonly [string, number, string, boolean])[] = [
    ["waiting", 10000, "Stored", false],
    ["waiting", 31000, "Stored · nothing back yet, 31s", false],
    ["working", 300000, "Stored · agent is working, 5m", false],
    ["working", 3600000, "Stored · agent is working, 1h", false],
    ["waiting", 599000, "Stored · nothing back yet, 10m", false],
    ["waiting", 601000, "Stored · nothing back yet, 10m", true],
    ["no_agent", 31000, "Stored · nobody has picked this up, 31s", false],
    ["no_agent", 121000, "Stored · nobody has picked this up, 2m", true]
  ];
  for (const [state, waited, text, loud] of cases) {
    const line = view({ state, oldest_unanswered_at: ago(waited) });
    assert.deepEqual([line.text, line.loud], [text, loud], state + " " + String(waited));
  }
  assert.equal(view({ state: "none", oldest_unanswered_at: null }).text, "Stored");
});

test("the line ages on the clock it is given, with the server saying nothing new", () => {
  const fields = { state: "waiting", oldest_unanswered_at: ago(10000) };
  assert.equal(view(fields).text, "Stored");
  const later = view(fields, STATUS.STORED, null, NOW + 600000);
  assert.deepEqual([later.text, later.loud, later.speaking], ["Stored · nothing back yet, 10m", true, true]);
});

test("a state the rail has never heard of says nothing rather than inventing a sentence", () => {
  const read = answer({ state: "hibernating", oldest_unanswered_at: ago(600000) });
  assert.equal(agentLine(read, NOW), null);
  assert.equal(agentLine(null, NOW), null);
  assert.equal(statusView({ status: STATUS.STORED, answer: read, standing: null, now: NOW }).text, "Stored");
});

test("the dot's tip leads with today's words for each state, over the hover line", () => {
  const tip = (fields: Readonly<Record<string, unknown>>): string => view(fields).tip.split("\n\n")[0] ?? "";
  assert.equal(tip({ state: "none", listening: true }), "Agent listening");
  assert.equal(
    tip({ state: "none", listening: false }),
    "No agent listening. Your edits are saved in the browser but not in your files. " + HINT
  );
  assert.equal(tip({ state: "working", oldest_unanswered_at: ago(300000) }), "Agent is working, 5m");
  assert.equal(
    tip({ state: "waiting", oldest_unanswered_at: ago(720000) }),
    "No response, 12m. Your edits are saved in the browser but not in your files. " +
      "You may need to check your agent isn't stuck. " +
      HINT
  );
  assert.equal(tip({ state: "no_agent", oldest_unanswered_at: ago(120000) }), "Nobody has picked this up, 2m. " + HINT);
  assert.equal(tip({ state: "none", listening: null }), "Stored");
});

test("while the work is only kept here the dot says the program is down, or the refusal's own words", () => {
  const down = view(null, STATUS.KEPT_LOCALLY);
  assert.equal(
    down.tip,
    "The Lahe program is down, so the page may stop working. Please ask an agent to restart Lahe. " +
      HINT +
      "\n\n" +
      down.title
  );
  const refused = view(null, STATUS.KEPT_LOCALLY, { code: "X", message: "Turned away.", copy: null });
  assert.equal(refused.tip, "Turned away. " + HINT);
});

test("the dot says it copies only when there is something to hand on", () => {
  const copies = (fields: Readonly<Record<string, unknown>>, status: StorageStatus = STATUS.STORED): StatusView["copies"] =>
    view(fields, status).copies;
  assert.equal(copies({ state: "none", listening: true }), null);
  assert.equal(copies({ state: "working", oldest_unanswered_at: ago(60000) }), null);
  assert.equal(copies({ state: "none", listening: false }), "handoff");
  assert.equal(copies({ state: "waiting", oldest_unanswered_at: ago(60000) }), "handoff");
  assert.equal(copies({ state: "no_agent", oldest_unanswered_at: ago(60000) }), "handoff");
  assert.equal(copies({ state: "none" }, STATUS.KEPT_LOCALLY), "standing");
  assert.equal(copies({ state: "none" }, STATUS.KEPT_UNCONFIRMED), null);
});

test("the banner is up exactly while the line is loud, and says how long", () => {
  const fields = { state: "no_agent", listening: false, oldest_unanswered_at: ago(1200000) };
  const banner = bannerView(view(fields), answer(fields));
  assert.deepEqual(
    [banner.shown, banner.state, banner.text, banner.check, banner.button],
    [
      true,
      "no_agent",
      "Nobody has picked up your comments in 20m.",
      "Check your agent's window first. It may have stopped, or it may be waiting on you.",
      "Copy a message for a new agent"
    ]
  );
  const waiting = { state: "waiting", oldest_unanswered_at: ago(660000) };
  assert.equal(bannerView(view(waiting), answer(waiting)).text, "Nothing has come back on your comments in 11m.");
  const unsent = bannerView(view(fields, STATUS.KEPT_LOCALLY), answer(fields));
  assert.deepEqual([unsent.shown, unsent.state, unsent.text], [false, null, ""]);
});

test("the banner names the agent, filling the name in literally, but never a name read off the page", () => {
  const name = "fix $& bug $` and $'";
  const fields = { state: "no_agent", oldest_unanswered_at: ago(300000), session_id: "s_dollar", session_name: name };
  const banner = bannerView(view(fields), answer(fields));
  assert.equal(banner.check, "Check the agent named " + name + " first. It may have stopped, or it may be waiting on you.");
  assert.ok(banner.message.includes(JSON.stringify(name)));
  assert.ok(view(fields).title.includes("named " + name + "."));
  const fromPage = { ...fields, session_name_from_page: true };
  const quiet = bannerView(view(fromPage), answer(fromPage));
  assert.equal(quiet.name, null);
  assert.equal(quiet.message.includes(name), false);
});

test("the message holds the takeover command and no token, secret or path", () => {
  const fields = {
    state: "no_agent",
    oldest_unanswered_at: ago(300000),
    session_id: "s_7f3a",
    state_dir_flag_needed: true,
    token: "tok_do_not_leak",
    state_dir: "/Users/someone/private"
  };
  const message = bannerView(view(fields), answer(fields)).message;
  assert.ok(message.includes("lahe session takeover s_7f3a"));
  assert.equal(message.includes("tok_do_not_leak"), false);
  assert.equal(message.includes("/Users/"), false);
});

test("R113: before anything has failed, the hover says the work is stored the moment the helper confirms it", { todo: true });
test("R114: a standing failure, or a refused window, is the whole of the dot's tip", { todo: true });
test("R115: with no standing failure the dot says Lahe isn't answering, never that it is down", { todo: true });
test("R116: the helper's log on disk is named only while the status is stored", { todo: true });
test("R117: while the page reloads the hover says it is reloading", { todo: true });
test("R118: a recent sign from a server that says nobody listens reads as last heard from", { todo: true });
