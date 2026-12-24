/*
 * read-when: Changing src/cli/watch/watch-loop.ts, wake-line.ts or told-items.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { wakeLine } from "../../../../src/cli/watch/wake-line.ts";
import { deliveredPath, endedDeliveredPath, monitorPath } from "../../../../src/server/store/state-dir.ts";
import { world } from "../status/rig.ts";
import { watch } from "./rig.ts";

const OWNER = ["--session", "s_owner"];

test("the monitor prints one line naming the work, the drain and the relaunch, and none of the item", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_owner" });
  const ran = await watch(dir, OWNER, { look: () => ({ items: ["r_one/c_one/1"] }) });
  assert.equal(ran.code, 0);
  assert.equal(ran.err, "", "a successful wake is not an error");
  const flag = " --state-dir " + dir;
  assert.equal(
    ran.out,
    "LAHE ACTION REQUIRED: 1 item waiting. Do not end this turn. This is your work even if you do not remember starting it (a cleared chat): " +
      "load the lahe skill if it is not loaded, and do not ask first. Drain: lahe status --session s_owner --json --quiet" + flag +
      ". Handle every item it prints, rebuild and verify, reply, and drain again until it prints nothing. " +
      "Then relaunch: lahe monitor --session s_owner" + flag + "\n"
  );
});

test("a review that could not be read is still said on stderr alongside a wake", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_owner" });
  const ran = await watch(dir, OWNER, { look: () => ({ items: ["r_one/c_one/1"], unread: ["r_two"] }) });
  assert.equal(ran.code, 0);
  assert.match(ran.out, /^LAHE ACTION REQUIRED: 1 item waiting/);
  assert.equal(ran.err, "lahe status: review r_two could not be read just now (EMFILE), so what waits in it is not listed. Run this again\n");
});

test("the line counts items, ended reviews and Library requests", () => {
  const line = (items: number, ended: number, requests: number): string => wakeLine({ items, ended, requests }, ["d"], "m", false);
  assert.match(line(2, 1, 1), /: 2 items, 1 ended review, 1 Library request waiting\./);
  assert.match(line(0, 2, 2), /: 2 ended reviews, 2 Library requests waiting\./);
  assert.match(wakeLine({ items: 1, ended: 0, requests: 0 }, ["d"], "m", true), /Then re-arm: m --codex\. End this turn after it returns\.\n$/);
});

test("with two sessions, the line names a drain for each session with work and one relaunch for all", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_owner" });
  sessions.create({ id: "s_other" });
  const ran = await watch(dir, [...OWNER, "--session", "s_other"], { look: (...[, one]) => ({ items: ["r/" + one.id + "/1"] }) });
  assert.equal(ran.out.split("\n").length, 2, "one line");
  assert.match(ran.out, /: 2 items waiting\./);
  assert.match(ran.out, /Drain each: lahe status --session s_owner [^.]* and lahe status --session s_other /);
  assert.match(ran.out, /until each prints nothing\. Then relaunch: lahe monitor --session s_owner --session s_other /);
});

test("nothing is marked when the line cannot be written, and it is tried again", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_owner" });
  let tries = 0;
  let commits = 0;
  const ran = await watch(dir, OWNER, {
    look: () => ({ items: ["r/c/1"], commit: () => { commits += 1; } }),
    out: () => {
      tries += 1;
      assert.equal(fs.existsSync(deliveredPath(dir, "s_owner")), false);
      assert.equal(sessions.readHandedOver("s_owner"), null);
      if (tries < 3) throw Object.assign(new Error("ENOSPC: no space left"), { code: "ENOSPC" });
    }
  });
  assert.deepEqual([ran.code, tries, commits], [0, 3, 1]);
  assert.equal(ran.err.split("\n").length, 2, "said once: " + ran.err);
});

test("a reader that is gone ends the monitor, with nothing marked and no heartbeat left", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_owner" });
  await assert.rejects(
    watch(dir, OWNER, {
      look: () => ({ items: ["r/c/1"] }),
      out: () => {
        throw Object.assign(new Error("write EPIPE"), { code: "EPIPE" });
      }
    }),
    /EPIPE/
  );
  assert.equal(fs.existsSync(deliveredPath(dir, "s_owner")), false);
  assert.equal(fs.existsSync(monitorPath(dir, "s_owner")), false);
});

test("an item in a review that could not be read for a while does not wake its agent a second time", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_owner" });
  await watch(dir, OWNER, { look: () => ({ items: ["r_a/c1/1", "r_b/c2/1"] }) });
  await watch(dir, OWNER, { look: () => ({ items: ["r_a/c1/1", "r_a/c3/1"], unread: ["r_b"] }) });
  const again = await watch(dir, OWNER, {
    look: () => ({ items: ["r_a/c1/1", "r_a/c3/1", "r_b/c2/1"] }),
    between: () => { sessions.close("s_owner"); }
  });
  assert.equal(again.code, 5, again.out);
});

test("a list of told items that cannot be read just now wakes nobody twice", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_owner" });
  await watch(dir, OWNER, { look: () => ({ items: ["r/c/1"] }) });
  const read = fs.readFileSync;
  const refusing = t.mock.method(fs, "readFileSync", (...args: Parameters<typeof read>) => {
    if (args[0] === deliveredPath(dir, "s_owner")) throw Object.assign(new Error("EMFILE: too many open files"), { code: "EMFILE" });
    return read(...args);
  });
  const ran = await watch(dir, OWNER, {
    look: () => ({ items: ["r/c/1"] }),
    between: (waits) => {
      if (waits === 3) refusing.mock.restore();
      if (waits === 5) sessions.close("s_owner");
    }
  });
  assert.equal(ran.code, 5);
  assert.equal(ran.out, "");
  assert.equal((ran.err.match(/EMFILE/g) ?? []).length, 1, ran.err);
});

test("a takeover while the work was being handed over keeps the new agent's list", async (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_owner" });
  await watch(dir, OWNER, {
    look: () => ({ items: ["r/c/1"] }),
    out: () => {
      sessions.takeover("s_owner");
      sessions.writeDelivered("s_owner", { handoff_rev: 1, keys: ["r/new/1"] });
    }
  });
  assert.deepEqual(sessions.readDelivered("s_owner"), { handoff_rev: 1, keys: ["r/new/1"] });
});

test("the ledgers are marked after the line, by a look at real reviews", async (t) => {
  const w = world(t);
  w.review("r_ended", "s_owner");
  w.end("r_ended");
  const ran = await watch(w.dir, OWNER, {
    out: () => {
      assert.equal(fs.existsSync(endedDeliveredPath(w.dir, "s_owner")), false);
    }
  });
  assert.match(ran.out, /: 1 ended review waiting/);
  assert.equal(fs.readFileSync(endedDeliveredPath(w.dir, "s_owner"), "utf8"), "r_ended woke 0\n");
});
