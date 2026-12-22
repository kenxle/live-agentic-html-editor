/*
 * read-when: Changing src/browser/library-page/times.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { timeFormatter } from "../../../../src/browser/library-page/times.ts";
import { NOW } from "./support/list.ts";

test("today is the clock alone, this year carries its day, another year its year", () => {
  const time = timeFormatter(NOW, "UTC");
  assert.equal(time("2026-09-28T15:40:00.000Z"), "3:40 PM");
  assert.equal(time("2026-09-27T16:00:00.000Z"), "Sun Sep 27, 4:00 PM");
  assert.equal(time("2025-09-27T16:00:00.000Z"), "Sep 27, 2025");
});

test("a time that cannot be read is unknown", () => {
  const time = timeFormatter(NOW, "UTC");
  assert.equal(time(null), "unknown time");
  assert.equal(time("yesterday-ish"), "unknown time");
});

test("today is judged in the given zone", () => {
  assert.equal(timeFormatter(NOW, "Asia/Kathmandu")("2026-09-28T15:40:00.000Z"), "9:25 PM");
  assert.equal(timeFormatter(NOW, "Pacific/Auckland")("2026-09-28T03:00:00.000Z"), "Mon Sep 28, 4:00 PM");
});

test("one date formatter is made per zone, however often a time is worded", (t) => {
  timeFormatter(NOW, "America/Lima");
  const made = t.mock.method(Intl, "DateTimeFormat");
  for (let i = 0; i < 5; i += 1) timeFormatter(NOW, "America/Lima")("2026-09-27T16:00:00.000Z");
  assert.equal(made.mock.callCount(), 0);
});
