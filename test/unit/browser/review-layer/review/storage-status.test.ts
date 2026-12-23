/*
 * read-when: Changing when the rail says that work is stored, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { STATUS } from "../../../../../src/browser/review-layer/rail/rail-names.ts";
import type { StorageStatus } from "../../../../../src/browser/review-layer/rail/rail-names.ts";
import { createStatusLine, storageStatus } from "../../../../../src/browser/review-layer/review/sync/storage-status.ts";
import type { StorageFacts } from "../../../../../src/browser/review-layer/review/sync/storage-status.ts";

const NOW = 1000000;
const FACTS: StorageFacts = {
  now: NOW,
  shown: STATUS.STORED,
  connectionFailed: false,
  heard: true,
  queued: 1,
  dueSince: null
};

const ROWS: readonly (readonly [string, Partial<StorageFacts>, StorageStatus])[] = [
  ["nothing queued and the server heard", { queued: 0, shown: null }, STATUS.STORED],
  ["nothing queued and the server not heard", { queued: 0, shown: null, heard: false }, STATUS.KEPT_UNCONFIRMED],
  ["a first word before any answer", { shown: null, heard: false }, STATUS.KEPT_UNCONFIRMED],
  ["a connection chip stands", { connectionFailed: true, queued: 0 }, STATUS.KEPT_LOCALLY],
  ["the chip went and words are queued", { shown: STATUS.KEPT_LOCALLY }, STATUS.KEPT_UNCONFIRMED],
  ["a draft in its wait, or held work: not due", {}, STATUS.STORED],
  ["due for less than ten seconds", { dueSince: NOW - 9999 }, STATUS.STORED],
  ["due for ten seconds", { dueSince: NOW - 10000 }, STATUS.KEPT_UNCONFIRMED],
  ["unconfirmed stays so until the queue is empty", { shown: STATUS.KEPT_UNCONFIRMED, dueSince: NOW }, STATUS.KEPT_UNCONFIRMED]
];

for (const [name, facts, expected] of ROWS) {
  test(expected + ": " + name, () => {
    assert.equal(storageStatus({ ...FACTS, ...facts }), expected);
  });
}

test("the line is told once per change, turns by itself ten seconds after work was due, and not after stop", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
  const facts: { queued: number; dueSince: number | null } = { queued: 0, dueSince: null };
  const told: StorageStatus[] = [];
  const line = createStatusLine({
    facts: () => ({ connectionFailed: false, heard: true, ...facts }),
    onStatus: (status) => {
      told.push(status);
      throw new Error("listener");
    }
  });
  line.again();
  assert.deepEqual(told, []);
  line.refresh();
  line.refresh();
  assert.deepEqual(told, [STATUS.STORED]);
  line.again();
  assert.deepEqual(told.splice(1), [STATUS.STORED]);
  facts.queued = 1;
  facts.dueSince = NOW;
  line.refresh();
  t.mock.timers.tick(9999);
  assert.deepEqual(told, [STATUS.STORED]);
  t.mock.timers.tick(1);
  assert.deepEqual(told, [STATUS.STORED, STATUS.KEPT_UNCONFIRMED]);
  assert.equal(line.now(), STATUS.KEPT_UNCONFIRMED);
  facts.queued = 0;
  facts.dueSince = null;
  line.refresh();
  facts.queued = 1;
  facts.dueSince = NOW + 10000;
  line.refresh();
  line.stop();
  t.mock.timers.tick(20000);
  assert.equal(line.now(), STATUS.STORED);
});
