/*
 * read-when: Changing src/cli/watch/codex-queue.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { canQueue, createAttempts, probeDaemon, QUEUE_LIMIT_MS, queueWake } from "../../../../src/cli/watch/codex-queue.ts";
import type { Queued } from "../../../../src/cli/watch/codex-queue.ts";
import { tempFolder } from "../file-calls.ts";

const skip = process.platform === "win32";
const THREAD = "11111111-2222-3333-4444-555555555555";
const TAKEN = path.join(import.meta.dirname, "never-written");

function codexThat(t: TestContext, script: string): NodeJS.ProcessEnv {
  const bin = tempFolder(t);
  fs.writeFileSync(path.join(bin, "codex"), "#!/bin/sh\n" + script + "\n", { mode: 0o755 });
  return { ...process.env, PATH: bin + path.delimiter + String(process.env["PATH"]) };
}

describe("a wake in Codex's queue", { skip }, () => {
  test("Codex has a minute to take it", () => {
    assert.equal(QUEUE_LIMIT_MS, 60000);
  });

  test("taken: the message is one argument, and slow is not refused", async (t) => {
    const file = path.join(tempFolder(t), "args");
    const env = codexThat(t, 'sleep 0.3; for a in "$@"; do echo "[$a]"; done > ' + file);
    assert.deepEqual(await queueWake(THREAD, "one; $(two) 'three'", env), { state: "taken" });
    assert.equal(fs.readFileSync(file, "utf8"), "[queue]\n[--remote]\n[unix://]\n[--thread]\n[" + THREAD + "]\n[--message]\n[one; $(two) 'three']\n");
    assert.equal(fs.existsSync(TAKEN), false);
  });

  test("refused: with Codex's own words, or why it did not start", async (t) => {
    assert.deepEqual(await queueWake(THREAD, "m", codexThat(t, "echo daemon is restarting >&2; exit 1")), { state: "refused", why: "daemon is restarting" });
    assert.deepEqual(await queueWake(THREAD, "m", codexThat(t, "exit 3")), { state: "refused", why: "codex queue ended with code 3" });
    const nowhere = await queueWake(THREAD, "m", { PATH: tempFolder(t) });
    assert.equal(nowhere.state, "refused");
  });

  test("cut off by the limit, or ended from outside: nobody can tell", async (t) => {
    const deaf = await queueWake(THREAD, "m", codexThat(t, "trap '' TERM; i=0; while [ $i -lt 20 ]; do sleep 0.1; i=$((i+1)); done"), 200);
    assert.deepEqual(deaf, { state: "cannot-tell", why: "no answer within 0.2 seconds" });
    const killed = await queueWake(THREAD, "m", codexThat(t, "kill -9 $$"));
    assert.deepEqual(killed, { state: "cannot-tell", why: "it was ended by SIGKILL" });
  });
});

function asksInAnHour(answer: Queued): readonly number[] {
  const attempts = createAttempts();
  const at: number[] = [];
  for (let second = 0; second < 3600; second += 15) {
    if (!attempts.isDue(second * 1000)) continue;
    at.push(second);
    attempts.note(answer, second * 1000);
  }
  return at;
}

test("a refusal is asked about again after 15 seconds, 30, and so on up to 5 minutes", () => {
  const at = asksInAnHour({ state: "refused", why: "" });
  assert.deepEqual(at.slice(0, 8), [0, 15, 45, 105, 225, 465, 765, 1065]);
  assert.equal(at.length, 16);
});

test("a wake nobody can tell about is given again after 5 minutes, not every 15 seconds", () => {
  assert.deepEqual(asksInAnHour({ state: "cannot-tell", why: "" }), Array.from({ length: 12 }, (...[, n]) => n * 300));
});

describe("what Codex must have", { skip }, () => {
  test("a queue command with a thread and a message", async (t) => {
    assert.equal(await canQueue(codexThat(t, "echo 'codex queue --thread <id> --message <text>'")), null);
    assert.equal(await canQueue(codexThat(t, "echo 'codex: a coding agent'")), "this Codex CLI does not support codex queue");
    assert.equal(await canQueue(codexThat(t, "echo no such command >&2; exit 2")), "Command failed: codex queue --help\nno such command");
    assert.match(String(await canQueue({ PATH: tempFolder(t) })), /ENOENT/);
  });

  test("a slow one is not called an old one", async (t) => {
    assert.equal(await canQueue(codexThat(t, "sleep 1"), 100), "codex queue --help timed out: no answer within 0.1 seconds");
  });

  test("a daemon that takes a connection", async (t) => {
    const home = tempFolder(t);
    await assert.rejects(probeDaemon({ CODEX_HOME: home }), /ENOENT/);
    fs.mkdirSync(path.join(home, "app-server-control"));
    const server = net.createServer((socket) => socket.end());
    await new Promise<void>((resolve) => {
      server.listen(path.join(home, "app-server-control", "app-server-control.sock"), resolve);
    });
    t.after(() => server.close());
    await probeDaemon({ CODEX_HOME: home });
  });
});
