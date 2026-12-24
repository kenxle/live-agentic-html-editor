/*
 * read-when: A count of the files lahe status or lahe session list reads goes up.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { drain } from "../../../../src/cli/status/drain.ts";
import { createReviewIndex } from "../../../../src/cli/status/which-reviews.ts";
import { sessionRows } from "../../../../src/cli/session/session-rows.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { ensureReviewDir, eventsPath, metaPath, reviewJsonPath } from "../../../../src/server/store/state-dir.ts";

const PER_SESSION = 8;

function folder(t: TestContext, reviews: number): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-cli-cost-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const sessions = createStore({ dir });
  for (let n = 0; n < reviews; n += 1) {
    const id = "r" + String(n).padStart(5, "0");
    const session = "s" + String(Math.floor(n / PER_SESSION));
    if (n % PER_SESSION === 0) sessions.create({ id: session });
    ensureReviewDir(dir, id);
    fs.writeFileSync(metaPath(dir, id), JSON.stringify({ id, token: "t", agent_session_id: session }));
    fs.writeFileSync(eventsPath(dir, id), "");
    fs.writeFileSync(reviewJsonPath(dir, id), JSON.stringify({ review: { id }, pages: [] }));
  }
  return dir;
}

async function reads(t: TestContext, dir: string, run: () => unknown): Promise<Record<string, number>> {
  const read = fs.readFileSync;
  const counts: Record<string, number> = {};
  const mocked = t.mock.method(fs, "readFileSync", (...args: Parameters<typeof read>) => {
    const file = String(args[0]);
    if (file.startsWith(dir)) counts[path.basename(file)] = (counts[path.basename(file)] ?? 0) + 1;
    return read(...args);
  });
  await run();
  mocked.mock.restore();
  return counts;
}

for (const size of [500, 5000]) {
  describe(String(size) + " reviews, eight in the session", () => {
    test("a drain reads each meta.json once and only its own logs", async (t) => {
      const dir = folder(t, size);
      const counts = await reads(t, dir, () => {
        const index = createReviewIndex(dir);
        return drain({ dir, session: "s0", handoffRev: 0, reader: "drain", nowMs: Date.now(), owned: index, index });
      });
      assert.equal(counts["meta.json"], size);
      assert.equal(counts["events.jsonl"], PER_SESSION);
      assert.equal(counts["review.json"], undefined);
    });

    test("session list reads each meta.json once and review.json, not the logs", async (t) => {
      const dir = folder(t, size);
      const counts = await reads(t, dir, () => sessionRows({ dir, nowMs: Date.now() }));
      assert.equal(counts["meta.json"], size);
      assert.equal(counts["review.json"], size);
      assert.equal(counts["events.jsonl"], undefined);
    });
  });
}
