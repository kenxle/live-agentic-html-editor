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
  agesByItself,
  bannerView,
  standingMessage,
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
      "Lahe cannot tell whether an agent has this review open. " +
      "The agent has not replied on this review yet. " +
      "Your comments and edits are stored in this browser and in the helper's log on disk."
  );
  assert.equal(
    view({ state: "waiting", listening: true }, STATUS.KEPT_LOCALLY).title,
    "The helper is not answering right now, so your work is being kept in this browser until it is."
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

test("while nothing answers the dot says that, and not that a program is down", () => {
  for (const standing of [null, { code: "HELPER_UNREACHABLE", message: "Lahe isn't answering.", copy: null }]) {
    const down = view(null, STATUS.KEPT_LOCALLY, standing);
    assert.equal(down.title, "The helper is not answering right now, so your work is being kept in this browser until it is.");
    assert.equal(down.tip, "Lahe isn't answering. Your work is kept in this browser and will send when it's back. " + HINT);
    assert.equal(down.copies, "standing");
  }
});

test("the dot copies the standing failure's own detail, or a request to check first", () => {
  const check =
    "Lahe isn't answering my review page, so it cannot save my comments. " +
    "Please check it with: lahe status. If it is not running, start it with: lahe serve";
  assert.equal(standingMessage(null), check);
  assert.equal(standingMessage({ code: "HELPER_UNREACHABLE", message: "x", copy: "HTTP 0" }), check);
  assert.equal(standingMessage({ code: "CSP_REFUSED", message: "x", copy: "connect-src" }), "connect-src");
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

const KEPT = "Kept in this browser. It is stored the moment the helper confirms it.";
const LAST_HEARD = { state: "no_agent", listening: false, oldest_unanswered_at: ago(150000), monitor_at: ago(50000) };

test("R113: before anything has failed, the hover says the work is stored the moment the helper confirms it", () => {
  for (const status of [null, STATUS.KEPT_UNCONFIRMED]) {
    for (const standing of [null, { code: "CSP_REFUSED", message: "Blocked.", copy: null }]) {
      const line = view({ state: "waiting", listening: true }, status, standing);
      assert.deepEqual([line.title, line.tip, line.copies], [KEPT, KEPT, null]);
    }
  }
});

test("R114: a standing failure, or a refused window, is the whole of the dot's tip", () => {
  const address = { code: "SYNC_ORIGIN_NOT_ALLOWED", message: "Lahe doesn't know this page's address.", copy: "Register it." };
  const known = view(null, STATUS.KEPT_LOCALLY, address);
  assert.deepEqual([known.tip, known.copies], ["Lahe doesn't know this page's address. " + HINT, "standing"]);
  assert.equal(known.title, "Lahe doesn't know this page's address.");
  const refused = { code: "SECOND_WINDOW_REFUSED", message: "This review is open in another window, so this one is read-only.", copy: null };
  const lost = view(null, STATUS.KEPT_LOCALLY, refused);
  assert.deepEqual([lost.tip, lost.copies], [refused.message, null], "nothing is copied for a second window");
  assert.equal(view({ state: "none", listening: true }, STATUS.STORED, address).tip.startsWith("Agent listening"), true);
});

test("R116: the helper's log on disk is named only while the status is stored", () => {
  for (const status of [null, ...Object.values(STATUS)]) {
    const line = view({ state: "waiting", listening: true }, status);
    assert.equal(/log on disk/.test(line.title + line.tip), status === STATUS.STORED, String(status));
  }
});

test("R117: while the page reloads the hover says it is reloading", () => {
  const line = view({ state: "none", listening: true }, STATUS.PAGE_RELOADING);
  const says = "Page updated. Reloading, your comments and edits come with it.";
  assert.deepEqual([line.title, line.tip, line.text], [says, says, "Page updated. Reloading..."]);
});

test("R118: a recent sign from a server that says nobody listens reads as last heard from", () => {
  const line = view(LAST_HEARD);
  assert.equal(line.text, "Stored · agent last heard from 50s ago");
  assert.equal(line.tip.split("\n\n")[0], "Agent last heard from 50s ago. It may be busy.");
  assert.deepEqual([line.agentState, line.loud, line.copies], ["absent", false, null]);
  assert.equal(line.title.includes("No agent has this review open."), false);
  assert.equal(view({ state: "none", listening: false, activity_at: ago(100000) }).text, "Stored · agent last heard from 2m ago");
  assert.equal(bannerView(line, answer(LAST_HEARD)).shown, false);
});

test("after three quiet minutes, or with no sign at all, the server is believed", () => {
  const quiet = view({ ...LAST_HEARD, monitor_at: ago(180000) });
  assert.deepEqual([quiet.text, quiet.loud, quiet.copies], ["Stored · nobody has picked this up, 3m", true, "handoff"]);
  assert.equal(view({ ...LAST_HEARD, monitor_at: ago(179000) }).loud, false);
  assert.equal(view({ ...LAST_HEARD, monitor_at: null }).loud, true);
  assert.equal(view(LAST_HEARD, STATUS.STORED, null, NOW + 130000).loud, true, "the same answer, three minutes later");
});

test("a wait of ten minutes is loud with a recent sign too, as it is with someone listening", () => {
  const line = view({ ...LAST_HEARD, oldest_unanswered_at: ago(720000) });
  assert.deepEqual([line.text, line.loud, line.agentState], ["Stored · nothing back yet, 12m", true, "waiting"]);
});

test("a server that says someone works or waits is not second-guessed by an old sign", () => {
  assert.equal(view({ state: "working", listening: true, oldest_unanswered_at: ago(60000), monitor_at: ago(1000) }).text, "Stored · agent is working, 1m");
  assert.equal(view({ state: "none", listening: true, monitor_at: ago(1000) }).text, "Stored · agent listening");
});

test("the line needs the clock while something waits or was heard from lately, and not otherwise", () => {
  const needs = (fields: Readonly<Record<string, unknown>>): boolean => agesByItself(answer(fields), NOW);
  assert.equal(needs({ state: "waiting", oldest_unanswered_at: ago(1000) }), true);
  assert.equal(needs({ state: "none", listening: false, monitor_at: ago(60000) }), true);
  assert.equal(needs({ state: "none", listening: false, monitor_at: ago(180000) }), false);
  assert.equal(needs({ state: "none", listening: true, monitor_at: ago(1000) }), false);
  assert.equal(needs({ state: "hibernating", oldest_unanswered_at: ago(1000) }), false);
  assert.equal(agesByItself(null, NOW), false);
});

test("nothing says that Lahe is down, or not answering unless it is not answering", () => {
  const states = [null, "none", "working", "waiting", "no_agent"];
  const failures: readonly (Standing | null)[] = [
    null,
    ...["HELPER_UNREACHABLE", "CSP_REFUSED", "SYNC_UNAUTHORIZED", "SYNC_ORIGIN_NOT_ALLOWED", "SECOND_WINDOW_REFUSED", "HELPER_CONTRACT_OLDER"].map(
      (code) => ({ code, message: "What " + code + " says.", copy: null })
    )
  ];
  let looked = 0;
  for (const status of [null, ...Object.values(STATUS)]) {
    for (const state of states) {
      for (const standing of failures) {
        for (const heard of [null, ago(1000), ago(170000), ago(600000)]) {
          const fields = { state, listening: state === null ? null : state !== "no_agent", oldest_unanswered_at: ago(700000), monitor_at: heard };
          const line = view(fields, status, standing);
          const silent = status === STATUS.KEPT_LOCALLY && (standing === null || standing.code === "HELPER_UNREACHABLE");
          const banner = bannerView(line, answer(fields));
          const said = [line.text, line.title, line.tip, banner.text, banner.check].join(" ");
          assert.doesNotMatch(said, /\bdown\b/);
          assert.equal(/not answering|isn't answering/.test(said), silent, JSON.stringify([status, state, standing?.code, heard]));
          looked += 1;
        }
      }
    }
  }
  assert.equal(looked, 5 * 5 * 7 * 4);
});
