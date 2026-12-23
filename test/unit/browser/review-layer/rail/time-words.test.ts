/*
 * read-when: A test of how the rail writes a time fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { captionTimeLabel, fullTime, timestampLabel } from "../../../../../src/browser/review-layer/rail/time-words.ts";

test("a turn's caption says just the time for today and the date as well for older days", () => {
  const now = new Date(2026, 9, 12, 15, 0, 0);
  const today = new Date(2026, 9, 12, 11, 38, 0).toISOString();
  const older = new Date(2026, 9, 10, 11, 38, 0).toISOString();
  const short = captionTimeLabel(today, now);
  assert.equal(short, new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(today)));
  assert.equal(captionTimeLabel(older, now), timestampLabel(older));
  assert.equal(captionTimeLabel(null, now), "");
  assert.equal(captionTimeLabel("not a time", now), "");
});

test("a card's time is the month, day and time, and nothing for no time", () => {
  const at = new Date(2026, 9, 10, 11, 38, 0).toISOString();
  const expected = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  assert.equal(timestampLabel(at), expected.format(new Date(at)));
  assert.equal(timestampLabel(undefined), "");
  assert.equal(timestampLabel("not a time"), "");
});

test("the full time is the local date and time, or nothing for a time that is not one", () => {
  const at = new Date(2026, 9, 10, 11, 38, 0).toISOString();
  assert.equal(fullTime(at), new Date(at).toLocaleString());
  assert.equal(fullTime("not a time"), null);
});
