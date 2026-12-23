/*
 * read-when: Changing src/server/store/review-owners.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createReviewOwners } from "../../../../src/server/store/review-owners.ts";
import { ensureReviewDir, metaPath } from "../../../../src/server/store/state-dir.ts";

test("owners answers every session that owns one, and ownedBy the session's own", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-owners-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const write = (id: string, meta: string): void => {
    ensureReviewDir(dir, id);
    fs.writeFileSync(metaPath(dir, id), meta);
  };
  write("a", '{"agent_session_id":"s_one"}');
  write("b", '{"agent_session_id":"s_two"}');
  write("c", "not json");
  write("d", '{"agent_session_id":7}');
  const owners = createReviewOwners();
  const ids = ["a", "b", "c", "d"];
  assert.deepEqual([...owners.owners(dir, ids)].sort(), ["s_one", "s_two"]);
  assert.deepEqual(owners.ownedBy(dir, "s_one", ids), ["a"]);
  assert.deepEqual(owners.ownedBy(dir, "legacy", ids, null), ["c", "d"]);
});
