/*
 * read-when: A count of the files a quiet monitor touches goes up.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { ensureReviewDir, eventsPath, metaPath } from "../../../../src/server/store/state-dir.ts";
import { tempFolder } from "../file-calls.ts";
import { watch } from "./rig.ts";

const PER_SESSION = 8;
const COUNTED = ["readFileSync", "openSync", "statSync", "lstatSync", "readdirSync", "writeFileSync"] as const;
type Counts = Readonly<Record<(typeof COUNTED)[number], number>>;

function folder(t: TestContext, reviews: number): string {
  const dir = tempFolder(t);
  const sessions = createStore({ dir });
  for (let n = 0; n < reviews; n += 1) {
    const id = "r" + String(n).padStart(5, "0");
    const session = "s" + String(Math.floor(n / PER_SESSION));
    if (n % PER_SESSION === 0) sessions.create({ id: session });
    ensureReviewDir(dir, id);
    fs.writeFileSync(metaPath(dir, id), JSON.stringify({ id, token: "t", agent_session_id: session }));
    fs.writeFileSync(eventsPath(dir, id), "");
  }
  return dir;
}

async function quietLook(t: TestContext, reviews: number): Promise<{ readonly counts: Counts; readonly metas: readonly string[] }> {
  const dir = folder(t, reviews);
  const metas: string[] = [];
  let isCounting = false;
  const counts = { readFileSync: 0, openSync: 0, statSync: 0, lstatSync: 0, readdirSync: 0, writeFileSync: 0 };
  for (const name of COUNTED) {
    const real = fs[name];
    t.mock.method(fs, name, (...args: unknown[]): unknown => {
      if (isCounting) {
        counts[name] += 1;
        if (name === "readFileSync" && path.basename(String(args[0])) === "meta.json") metas.push(String(args[0]));
      }
      const answer: unknown = Reflect.apply(real, fs, args);
      return answer;
    });
  }
  await watch(dir, ["--session", "s0"], {
    between: (waits) => {
      isCounting = waits === 2;
      if (waits === 3) createStore({ dir }).close("s0");
    }
  });
  t.mock.restoreAll();
  return { counts, metas };
}

describe("a quiet look of a session with eight reviews", () => {
  test("costs the same among 500 reviews and among 5,000, and opens no other session's meta.json", async (t) => {
    const small = await quietLook(t, 500);
    const large = await quietLook(t, 5000);
    t.diagnostic(JSON.stringify({ 500: small.counts, 5000: large.counts }));
    const { lstatSync: smallLooks, ...rest } = small.counts;
    const { lstatSync: largeLooks, ...others } = large.counts;
    assert.deepEqual(others, rest);
    assert.ok(Math.abs(largeLooks - smallLooks) <= PER_SESSION, String(smallLooks) + " and " + String(largeLooks));
    assert.equal(rest.readdirSync, 1, "one listing");
    assert.equal(rest.writeFileSync, 1, "the heartbeat");
    assert.equal(rest.readFileSync, 31);
    for (const { metas } of [small, large]) {
      assert.deepEqual(metas.map((file) => path.basename(path.dirname(file))), Array.from({ length: PER_SESSION }, (...[, n]) => "r0000" + String(n)));
    }
  });
});
