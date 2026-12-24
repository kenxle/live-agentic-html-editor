// read-when: Changing `lahe monitor` (when it prints, waits and exits), or when its tests fail.
// not-for: How a monitor starts, beats and ends, or several sessions at once; see test/unit/cli/watch/run-watch.test.ts.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const monitor = require("../../src/cli/commands/monitor.ts");
const protocol = Object.assign({}, require("../../src/contract/events.ts"), require("../../src/contract/agent-commands.ts"));
const agentSessions = require("../../src/server/sessions/agent-sessions.ts");
const record = Object.assign({}, require("../../src/contract/record.ts"), require("../../src/domain/item-revisions.ts"));
const logModule = require("../../src/server/store/event-log.ts");
const reviewsModule = require("../../src/server/store/reviews.ts");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-monitor-"));
}

test("the monitor's line carries no contract block and none of the work", async () => {
  // The monitor prints one line of its own and none of what its drain printed.
  // So this runs the REAL status command, not a stub, because a stub would
  // only prove the monitor handles a string.
  const dir = tempDir();
  const sessions = agentSessions.createStore({ dir: dir });
  sessions.create({ id: "s_monitor" });
  const log = logModule.createEventLog({ dir: dir });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  reviews.create({ id: "r_monitor", agent_session_id: "s_monitor" });
  const item = record.newItem({
    kind: record.KIND.COMMENT,
    state: record.STATE.READY,
    note: "fix the footer",
    page_origin: "http://127.0.0.1:8000",
    page_path: "/report.html",
    page_seq: 1
  });
  log.append("r_monitor", [
    protocol.newEvent({
      event: protocol.EVENT.ITEM_READY,
      event_id: "ev_monitor_item",
      review: "r_monitor",
      item: item[record.FIELD.ID],
      rev: item[record.FIELD.REV],
      page_path: item[record.FIELD.PAGE_PATH],
      page_seq: item[record.FIELD.PAGE_SEQ],
      payload: { draft: false, record: item }
    })
  ]);

  const stdout = [];
  const code = await monitor.run(["--session", "s_monitor", "--state-dir", dir], {
    stdout: (text) => stdout.push(text),
    stderr: () => {},
    wait: async () => {}
  });

  assert.equal(code, protocol.CLI_EXIT.OK);
  const printed = stdout.join("");
  assert.match(printed, /^LAHE ACTION REQUIRED: 1 item waiting\./, "the line says the work is there");
  assert.equal(printed.includes("fix the footer"), false, "and leaves the work to the drain");
  assert.equal(printed.includes("contract_in"), false, "no pointer line");
  assert.equal(printed.includes("field_classes"), false, "and no field-class table");
  assert.equal(printed.includes("This file is the whole contract"), false);
});

test("the real monitor wakes once on an ended review, and the drain it hands over still says why", async () => {
  // Runs the real status command, because the point is that the monitor and a
  // hand drain share one ledger, not that a stub forwards a string.
  const dir = tempDir();
  const sessions = agentSessions.createStore({ dir: dir });
  sessions.create({ id: "s_ended" });
  const log = logModule.createEventLog({ dir: dir });
  const reviews = reviewsModule.createReviews({ dir: dir, log: log });
  reviews.create({ id: "r_ended", agent_session_id: "s_ended" });
  log.append("r_ended", [
    protocol.newEvent({ event: protocol.EVENT.REVIEW_ARCHIVED, event_id: "ev_end_r_ended", review: "r_ended" })
  ]);

  const woke = [];
  const code = await monitor.run(["--session", "s_ended", "--state-dir", dir], {
    stdout: (text) => woke.push(text),
    stderr: () => {},
    wait: async () => {}
  });
  assert.equal(code, protocol.CLI_EXIT.OK);
  assert.match(woke.join(""), /LAHE ACTION REQUIRED: 1 ended review waiting/, "the monitor wakes on the ending");

  // The relaunched monitor stays quiet. The session is closed on its first
  // idle wait, which is the only way this loop ends when nothing is printed.
  const relaunched = [];
  const again = await monitor.run(["--session", "s_ended", "--state-dir", dir], {
    stdout: (text) => relaunched.push(text),
    stderr: () => {},
    wait: async () => { sessions.close("s_ended"); }
  });
  assert.equal(again, protocol.CLI_EXIT.SESSION_CLOSED);
  assert.equal(relaunched.join(""), "", "a relaunch does not wake on the same ending");

  // The agent's own drain, by hand: told once, then silent. The session was
  // closed only to end that loop, and a closed session refuses a drain, so
  // reopen it first.
  sessions.reopen("s_ended");
  const status = require("../../src/cli/commands/status.ts");
  const drain = async () => {
    const out = [];
    await status.run(["--session", "s_ended", "--json", "--quiet"], {
      stateDir: dir, stdout: (t) => out.push(t), stderr: () => {}
    });
    return out.join("");
  };
  assert.match(await drain(), /"review":"r_ended"/, "the woken agent's first drain says which review ended");
  assert.equal(await drain(), "", "and its next drain prints nothing");
});

test("the usage text names every exit code a host has to act on", () => {
  assert.match(monitor.USAGE, new RegExp("\\s" + protocol.CLI_EXIT.SESSION_CLOSED + "\\s+the agent session is closed"));
  assert.match(monitor.USAGE, new RegExp("\\s" + protocol.CLI_EXIT.SESSION_TAKEN_OVER + "\\s+another agent took"));
  assert.doesNotMatch(monitor.USAGE, /--seen-file/, "the usage no longer teaches a ledger");
});

// THE RELAUNCH LOOP (2026-10-11). A monitor started while an item it already
// printed is still unanswered used to print it again and exit at once. An
// agent still working that item (waiting on CI, say) relaunched, the monitor
// died, the Stop hook fired, and each round was a wasted model turn: 99 of 109
// Stop hook alarms in four days came within a minute of a launch. A printed
// item at the same revision is not new work, so the monitor waits instead.
function scriptedRun(dir, looks, extra) {
  const stdout = [];
  let poll = 0;
  const opts = Object.assign({
    stateDir: dir,
    stdout: (text) => stdout.push(text),
    stderr: () => {},
    pid: process.pid,
    wait: async () => {},
    drain: async () => {
      const look = looks[Math.min(poll, looks.length - 1)];
      poll += 1;
      return look;
    }
  }, extra || {});
  return { stdout, opts, polls: () => poll };
}

/** What one look finds: the drain's answer, as src/cli/status/drain.ts shapes it. */
function found(keys, ended) {
  return {
    reviews: 1, read: 1, items: keys.map((key) => ({ key, line: {} })), ended: ended || [], requests: [],
    unread: [], silent: null, requestsFailed: null, summary: {}, commit: () => {}
  };
}

const ITEM_ONE = "r/c_one/1";
const ITEM_TWO = "r/c_two/1";

test("a relaunch waits on work it already printed, and wakes when something new lands", async () => {
  const dir = tempDir();
  const store = agentSessions.createStore({ dir: dir });
  store.create({ id: "s_loop" });

  const first = scriptedRun(dir, [found([ITEM_ONE])]);
  assert.equal(await monitor.run(["--session", "s_loop"], first.opts), protocol.CLI_EXIT.OK);
  assert.match(first.stdout.join(""), /1 item waiting/);

  // Relaunched with c_one still unanswered: two quiet polls, then c_two lands.
  const second = scriptedRun(dir, [found([ITEM_ONE]), found([ITEM_ONE]), found([ITEM_ONE, ITEM_TWO])], { pid: process.pid + 1 });
  assert.equal(await monitor.run(["--session", "s_loop"], second.opts), protocol.CLI_EXIT.OK);
  assert.equal(second.polls(), 3, "it kept polling past the item it had already printed");
  const printed = second.stdout.join("");
  // The line counts the whole drain, old item included; the drain prints them.
  assert.match(printed, /2 items waiting/, "the wake counts everything the drain will print");
});

test("the same item at a new revision is new work", async () => {
  const dir = tempDir();
  const store = agentSessions.createStore({ dir: dir });
  store.create({ id: "s_rev" });

  await monitor.run(["--session", "s_rev"], scriptedRun(dir, [found([ITEM_ONE])]).opts);
  const reworded = scriptedRun(dir, [found(["r/c_one/2"])], { pid: process.pid + 1 });
  assert.equal(await monitor.run(["--session", "s_rev"], reworded.opts), protocol.CLI_EXIT.OK);
  assert.equal(reworded.polls(), 1, "a reworded item wakes the agent on the first poll");
});

test("after a takeover the new agent is woken on everything still unanswered", async () => {
  const dir = tempDir();
  const store = agentSessions.createStore({ dir: dir });
  store.create({ id: "s_handed" });

  await monitor.run(["--session", "s_handed"], scriptedRun(dir, [found([ITEM_ONE])]).opts);
  store.takeover("s_handed");
  const fresh = scriptedRun(dir, [found([ITEM_ONE])], { pid: process.pid + 1 });
  assert.equal(await monitor.run(["--session", "s_handed"], fresh.opts), protocol.CLI_EXIT.OK);
  assert.equal(fresh.polls(), 1, "the old agent's printed list does not hide work from the new one");
});

test("an ended review or a Library request is new work even when every item was printed", async () => {
  const dir = tempDir();
  const store = agentSessions.createStore({ dir: dir });
  store.create({ id: "s_ended" });

  await monitor.run(["--session", "s_ended"], scriptedRun(dir, [found([ITEM_ONE])]).opts);
  const ended = scriptedRun(dir, [found([ITEM_ONE], [{ review: "r" }])], { pid: process.pid + 1 });
  assert.equal(await monitor.run(["--session", "s_ended"], ended.opts), protocol.CLI_EXIT.OK);
  assert.equal(ended.polls(), 1);
});
