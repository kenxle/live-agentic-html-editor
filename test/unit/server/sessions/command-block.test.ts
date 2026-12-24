/*
 * read-when: Changing src/server/sessions/command-block.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { commandBlock } from "../../../../src/server/sessions/command-block.ts";
import { stateDir } from "../../../../src/server/store/state-dir.ts";

function expected(wake: string, flag: string): string {
  return (
    "  wake      tail -n 0 -f " + wake + "\n" +
    "            one line per wake. Wait on it with the monitor below, not a tail of your own.\n" +
    "  monitor   lahe monitor --session s_one" + flag + "\n" +
    "            Claude Code: one Bash call in the background, timeout 86400000. It waits until there is\n" +
    "            new work, so launch it again after each drain.\n" +
    "            Codex: add --codex. It starts a local watcher and returns; end the turn.\n" +
    "            Real feedback arrives through codex queue in this conversation. Antigravity: a\n" +
    "            background terminal task, never the native schedule timer. It prints work and exits.\n" +
    "  drain     lahe status --session s_one --json --quiet" + flag + "\n" +
    "            handle every item it prints, append replies, repeat until it prints nothing\n" +
    "  close     lahe session close s_one" + flag + "\n" +
    "  exits     monitor: 0 work printed, 5 session closed, 6 taken over. 5 and 6 mean stop relaunching.\n"
  );
}

test("the commands for an agent, in the usual state folder", () => {
  const dir = stateDir({ allowInsideCheckout: true });
  assert.equal(commandBlock({ dir, session: "s_one" }), expected(path.join(dir, "agent-sessions", "s_one", "wake.log"), ""));
});

test("elsewhere, every command names the state folder", () => {
  const dir = path.resolve("/nowhere/else");
  assert.equal(
    commandBlock({ dir, session: "s_one" }),
    expected(path.join(dir, "agent-sessions", "s_one", "wake.log"), " --state-dir " + dir)
  );
});

test("a state folder with a space or a quote is one word of the wake command", () => {
  for (const [folder, word] of [["/no where/x", "'/no where/x/agent-sessions/s_one/wake.log'"], ["/it's/x", "'/it'\\''s/x/agent-sessions/s_one/wake.log'"]] as const) {
    const [first] = commandBlock({ dir: folder, session: "s_one" }).split("\n");
    assert.equal(first, "  wake      tail -n 0 -f " + word);
  }
});

test("a folder and a session are both required", () => {
  for (const input of [{ dir: "", session: "s" }, { dir: "/d", session: "" }]) {
    assert.throws(() => commandBlock(input), /agent_sessions\.commandBlock: dir and session are required/);
  }
  assert.throws(() => Reflect.apply(commandBlock, undefined, [{}]), /are required/);
});
