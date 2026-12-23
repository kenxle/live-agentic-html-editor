/*
 * read-when: Comments made at another address of the page are missing, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecordsReader } from "../../../../../src/browser/review-layer/review/sync/held-records.ts";
import type { Answer } from "../../../../../src/browser/review-layer/review/sync/requests.ts";

function rig(path: string | null = "/plan") {
  const asked: ((answer: Answer) => void)[] = [];
  const reader = createRecordsReader({
    review: "review-1",
    pagePath: () => path,
    requests: {
      send: () =>
        new Promise((resolve) => {
          asked.push(resolve);
        })
    }
  });
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  };
  return { reader, asked, settle };
}

test("asked twice it gives the same promise, and it resolves only with a good answer", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
  const r = rig();
  const first = r.reader.read();
  assert.equal(r.reader.read(), first);
  assert.equal(r.asked.length, 1);
  const bad: readonly Answer[] = [
    { kind: "failed", reason: "x" },
    { kind: "refused", status: 500, body: { records: [] } },
    { kind: "ok", status: 200, body: { records: {} } },
    { kind: "ok", status: 200, body: null }
  ];
  for (const answer of bad) {
    r.asked.at(-1)?.(answer);
    await r.settle();
    const before: number = r.asked.length;
    r.reader.askIfDue();
    assert.equal(r.asked.length, before, "not before its wait is over");
    t.mock.timers.tick(30000);
    r.reader.askIfDue();
    r.reader.askIfDue();
    assert.equal(r.asked.length, before + 1, "and one at a time");
  }
  assert.equal(r.reader.reads(), 0);
  r.asked.at(-1)?.({ kind: "ok", status: 200, body: { records: [{ id: "a" }], others: "no" } });
  assert.deepEqual(await first, { records: [{ id: "a" }], others: [] });
  assert.equal(r.reader.reads(), 1);
  const settled = r.asked.length;
  t.mock.timers.tick(60000);
  r.reader.askIfDue();
  assert.equal(r.asked.length, settled);
});

test("a page with no path of its own holds nothing elsewhere", async () => {
  const r = rig(null);
  assert.deepEqual(await r.reader.read(), { records: [], others: [] });
  assert.equal(r.asked.length, 0);
});
