/*
 * read-when: A test of who was told that a review ended, or of a Library request told twice, fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { endedReport } from "../../../../src/cli/status/ended-ledger.ts";
import { requestReport } from "../../../../src/cli/status/library-requests.ts";
import { createReader } from "../../../../src/server/library/reader.ts";
import { writeAttach } from "../../../../src/server/library/attach.ts";
import { createQueue } from "../../../../src/server/library/requests.ts";
import { catalogDeliveredPath, endedDeliveredPath } from "../../../../src/server/store/state-dir.ts";
import { world } from "./rig.ts";

const ended = (kept: number): { review: string; agent_session_id: string; ended_at: string; unanswered_kept: number } => ({
  review: "r1",
  agent_session_id: "s1",
  ended_at: "2026-12-01T00:00:00.000Z",
  unanswered_kept: kept
});

test("nothing is marked until commit, and then only the reader that saw it is quiet", (t) => {
  const { dir } = world(t);
  const first = endedReport(dir, "s1", 0, [ended(0)], "monitor");
  assert.equal(first.tell.length, 1);
  assert.equal(fs.existsSync(endedDeliveredPath(dir, "s1")), false);
  first.commit();
  assert.equal(fs.readFileSync(endedDeliveredPath(dir, "s1"), "utf8"), "r1 woke 0\n");
  assert.equal(endedReport(dir, "s1", 0, [ended(0)], "monitor").tell.length, 0);
  assert.equal(endedReport(dir, "s1", 0, [ended(0)], "drain").tell.length, 1);
});

test("a drain marks an ending only when nothing is left in it, and a takeover forgets the marks", (t) => {
  const { dir } = world(t);
  endedReport(dir, "s1", 0, [ended(2)], "drain").commit();
  assert.equal(fs.existsSync(endedDeliveredPath(dir, "s1")), false);
  endedReport(dir, "s1", 0, [ended(0)], "drain").commit();
  assert.equal(fs.readFileSync(endedDeliveredPath(dir, "s1"), "utf8"), "r1 drained 0\n");
  assert.equal(endedReport(dir, "s1", 0, [ended(0)], "drain").tell.length, 0);
  assert.equal(endedReport(dir, "s1", 0, [ended(0)], "monitor").tell.length, 0);
  assert.equal(endedReport(dir, "s1", 1, [ended(0)], "drain").tell.length, 1);
});

test("a monitor hears of a Library request once for each handoff, marked only on commit", (t) => {
  const { dir, sessions } = world(t);
  sessions.create({ id: "s_lib" });
  sessions.touchActivity("s_lib");
  const nowMs = Date.now();
  writeAttach(dir, "s_lib", nowMs);
  const added = createQueue({ dir }).append({ action: "pickup", review: "r_doc", session: "s_doc", for: "s_lib" }, nowMs);
  assert.ok(added.ok);
  const ask = (onlyNew: { handoffRev: number } | null): ReturnType<typeof requestReport> =>
    requestReport({ dir, session: "s_lib", nowMs, onlyNew, reader: () => createReader({ dir }), ownedBy: () => [] });
  const first = ask({ handoffRev: 0 });
  assert.equal(first.entries.length, 1);
  assert.equal(first.answerer.get(added.request.id), "s_lib");
  assert.equal(fs.existsSync(catalogDeliveredPath(dir, "s_lib")), false);
  first.commit();
  assert.equal(fs.readFileSync(catalogDeliveredPath(dir, "s_lib"), "utf8"), added.request.id + " 0\n");
  assert.equal(ask({ handoffRev: 0 }).entries.length, 0);
  assert.equal(ask({ handoffRev: 1 }).entries.length, 1);
  assert.equal(ask(null).entries.length, 1);
});
