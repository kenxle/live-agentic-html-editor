/*
 * read-when: Changing src/cli/hook/stop-decision.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { blockReason, decideStop, DEFAULT_MAX_TIMEOUT_MS } from "../../../../src/cli/hook/stop-decision.ts";
import type { StopBlock } from "../../../../src/cli/hook/stop-decision.ts";
import { CLONE } from "../../../../src/cli/server/clone.ts";
import { monitorCommand } from "../../../../src/contract/agent-commands.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { addReviews, fileCalls, tempFolder } from "../file-calls.ts";

const OURS = "s_0123456789abcdef";

interface World {
  readonly dir: string;
  readonly store: ReturnType<typeof createStore>;
  decide(): StopBlock | null;
}

function world(t: TestContext): World {
  const dir = tempFolder(t);
  const store = createStore({ dir });
  store.create({ id: OURS });
  const transcript = path.join(tempFolder(t), "session.jsonl");
  fs.writeFileSync(transcript, "lahe monitor --session " + OURS + "\n");
  return {
    dir,
    store,
    decide: () => decideStop({ stop_hook_active: false, transcript_path: transcript }, { env: {}, stateDir: dir })
  };
}

test("the block reason is exactly the text the docs show", () => {
  assert.equal(
    blockReason([{ id: OURS, stateDir: null }], 86400000),
    "Lahe: nothing is watching your review session " + OURS + ", so the reviewer's next comment will go unanswered. " +
      "Before you end this turn, start the watcher again with the Bash tool, run_in_background true and timeout 86400000:\n\n" +
      "  lahe monitor --session " + OURS + "\n\n" +
      "Run only that one command; there is no need to message the reviewer first. " +
      "If the watcher's last line said work is waiting and you have not drained since, drain first: the new watcher waits on work it already woke you for. " +
      "One launch waits until there is work, so add no timer or loop. " +
      "If the human has said this review is over, close the session instead with lahe session close " + OURS + ". " +
      "If the session is not yours, say so in one line and end your turn."
  );
});

test("sessions in two folders get a command each", () => {
  assert.equal(
    blockReason([{ id: "s_a", stateDir: null }, { id: "s_b", stateDir: "/x y" }, { id: "s_c", stateDir: null }], 86400000),
    "Lahe: nothing is watching your review sessions s_a, s_b, s_c, so the reviewer's next comment will go unanswered. " +
      "Before you end this turn, start the watcher again with the Bash tool, run_in_background true and timeout 86400000:\n\n" +
      "  lahe monitor --session s_a --session s_c\n  lahe monitor --session s_b --state-dir '/x y'\n\n" +
      "Run only those commands; there is no need to message the reviewer first. " +
      "If the watcher's last line said work is waiting and you have not drained since, drain first: the new watcher waits on work it already woke you for. " +
      "One launch waits until there is work, so add no timer or loop. " +
      "If the human has said a review is over, close that session instead with lahe session close <id>. " +
      "If the session is not yours, say so in one line and end your turn."
  );
});

test("every step the block reason states is stated the same way in the skill", () => {
  const flat = (text: string): string => text.replace(/\s+/g, " ");
  const reason = flat(blockReason([{ id: OURS, stateDir: null }], DEFAULT_MAX_TIMEOUT_MS));
  const skillDir = path.join(CLONE, "skills", "lahe");
  const references = fs.readdirSync(path.join(skillDir, "references")).map((name) => path.join(skillDir, "references", name));
  const skill = flat([path.join(skillDir, "SKILL.md"), ...references].map((file) => fs.readFileSync(file, "utf8")).join("\n"));
  const steps: readonly { readonly step: string; readonly reason: string; readonly skill: string | null }[] = [
    { step: "the monitor command", reason: monitorCommand([OURS], null), skill: null },
    { step: "the Bash timeout", reason: "timeout " + String(DEFAULT_MAX_TIMEOUT_MS), skill: String(DEFAULT_MAX_TIMEOUT_MS) },
    { step: "run in the background", reason: "run_in_background true", skill: "in the background" },
    {
      step: "run only that command",
      reason: "Run only that one command",
      skill: "Run that command in the background, and nothing else"
    },
    {
      step: "drain first when a wake went undrained",
      reason: "said work is waiting and you have not drained since, drain first",
      skill: "said work is waiting and you have not drained since, drain first"
    },
    { step: "no timer", reason: "add no timer or loop", skill: "timer" },
    { step: "no message to the reviewer", reason: "no need to message the reviewer", skill: "Send no message to the reviewer" },
    { step: "a session that is not yours", reason: "If the session is not yours, say so in one line", skill: "say so in one line" }
  ];
  for (const one of steps) {
    assert.ok(reason.includes(one.reason), "the block reason no longer says: " + one.step);
    if (one.skill !== null) assert.ok(skill.includes(one.skill), "the skill no longer says: " + one.step);
  }
  assert.doesNotMatch(reason, /no need to drain|do not drain|no drain/i);
  assert.doesNotMatch(skill, /no drain, no message/);
});

test("a file that cannot be read just now keeps nobody's turn open", (t) => {
  const w = world(t);
  addReviews(w.dir, 1, OURS, true);
  w.store.writeMonitor(OURS, { pid: process.pid, handoff_rev: 0 });
  assert.equal(w.decide(), null, "it is watched");
  const { readFileSync, readdirSync } = fs;
  const refuse = (what: string): (() => void) => {
    const check = (file: unknown): void => {
      if (String(file).endsWith(what)) throw Object.assign(new Error("EMFILE: made up"), { code: "EMFILE" });
    };
    const read = t.mock.method(fs, "readFileSync", (file: string) => {
      check(file);
      return readFileSync(file, "utf8");
    });
    const list = t.mock.method(fs, "readdirSync", (folder: string) => {
      check(folder);
      return readdirSync(folder);
    });
    return () => {
      read.mock.restore();
      list.mock.restore();
    };
  };
  let restore = refuse("monitor.json");
  assert.equal(w.decide(), null, "the monitor's file");
  restore();
  w.store.clearMonitor(OURS);
  for (const what of ["review.json", "meta.json", "reviews", "session.json"]) {
    restore = refuse(what);
    assert.equal(w.decide(), null, what);
    restore();
  }
  assert.equal(w.decide(), null, "its one review has ended");
  fs.rmSync(path.join(w.dir, "reviews"), { recursive: true });
  assert.equal(w.decide()?.decision, "block", "no reviews at all: a session of the Library is watched");
});

test("the hook stops at the session's first open review, and reads no meta.json twice, with 500 reviews and with 5,000", async (t) => {
  for (const [others, before] of [
    ["s_other", 0],
    ["s_-before", 1]
  ] as const) {
    const reads = [];
    for (const reviews of [500, 5000]) {
      const w = world(t);
      addReviews(w.dir, 1, OURS, false);
      addReviews(w.dir, reviews, others, false);
      const calls = await fileCalls(t, () => {
        assert.equal(w.decide()?.decision, "block");
      });
      assert.equal(calls.readdirSync, 1);
      reads.push(calls.readFileSync - before * reviews);
    }
    assert.deepEqual(reads, [4, 4], "session.json, monitor.json, meta.json and review.json; others " + others);
  }
});
