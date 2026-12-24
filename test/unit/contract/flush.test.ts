/*
 * read-when: Changing src/contract/flush.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { FLUSH } from "../../../src/contract/flush.ts";

test("the flush policy is exactly these numbers and these immediate triggers", () => {
  assert.deepEqual(FLUSH, {
    SERVER_DEBOUNCE_MS: 750,
    DRAFT_FLOOR_MS: 10000,
    RUN_DRAFT_FLOOR_MS: 30000,
    PRESS_QUIET_MS: 3000,
    PRESS_CAP_MS: 10000,
    IMMEDIATE_ON: ["blur", "hide", "ready", "navigation", "unload"],
    KEEPALIVE_MAX_BYTES: 65536
  });
});

test("run records wait longer between drafts than other items do", () => {
  assert.equal(FLUSH.RUN_DRAFT_FLOOR_MS, 30000);
  assert.equal(FLUSH.DRAFT_FLOOR_MS, 10000);
});
