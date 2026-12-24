/*
 * read-when: Changing src/cli/reviews/review-index.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { createReviewIndex } from "../../../../src/cli/reviews/review-index.ts";

function folder(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-review-index-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function meta(dir: string, id: string, fields: Record<string, unknown>): void {
  const at = path.join(dir, "reviews", id);
  fs.mkdirSync(at, { recursive: true });
  fs.writeFileSync(path.join(at, "meta.json"), JSON.stringify({ id, token: "t_" + id, ...fields }));
}

function metaReads(t: TestContext): () => number {
  const spy = t.mock.method(fs, "readFileSync");
  return () => spy.mock.calls.filter((call) => String(call.arguments[0]).endsWith("meta.json")).length;
}

const PAGE = "/pages/one.html";

describe("the review of a file", () => {
  test("is the newest one of this session, by any path it recorded", (t) => {
    const dir = folder(t);
    meta(dir, "r_old", { agent_session_id: "s_one", target_path: PAGE, created_at: "2026-01-01" });
    meta(dir, "r_new", { agent_session_id: "s_one", target_path: "/other", target_paths: [PAGE], created_at: "2026-02-01" });
    meta(dir, "r_retired", { agent_session_id: "s_one", target_path: PAGE, created_at: "2026-03-01", retired_at: "2026-03-02" });
    meta(dir, "r_theirs", { agent_session_id: "s_two", target_path: PAGE, created_at: "2026-04-01" });
    meta(dir, "r_legacy", { target_path: PAGE, created_at: "2026-05-01" });
    const index = createReviewIndex(dir);
    assert.equal(index.matching(PAGE, "s_one"), "r_new");
    assert.equal(index.matching(PAGE, "legacy"), "r_legacy");
    assert.equal(index.matching("/nowhere", "s_one"), null);
  });

  test("may be known by its source, but not as a target", (t) => {
    const dir = folder(t);
    meta(dir, "r_md", { agent_session_id: "s_one", target_path: "/art/a.html", source_path: "/docs/a.md" });
    const index = createReviewIndex(dir);
    assert.equal(index.matching("/docs/a.md", "s_one"), "r_md");
    assert.equal(index.newestTarget("s_one", "/docs/a.md"), null);
    assert.equal(index.newestTarget("s_one", "/art/a.html"), "r_md");
  });
});

describe("the session of a file", () => {
  test("is found by target and by source, and never the one from before sessions", (t) => {
    const dir = folder(t);
    meta(dir, "r_a", { agent_session_id: "s_one", target_path: PAGE });
    meta(dir, "r_b", { agent_session_id: "s_one", source_path: PAGE });
    meta(dir, "r_c", { target_path: PAGE });
    meta(dir, "r_d", { agent_session_id: "s_two", target_path: PAGE, retired_at: "2026-01-01" });
    const index = createReviewIndex(dir);
    assert.equal(index.sessionOf(PAGE), "s_one");
    assert.equal(index.sessionOf("/nowhere"), null);
  });

  test("two sessions with one file is a question for the person", (t) => {
    const dir = folder(t);
    meta(dir, "r_two", { agent_session_id: "s_two", target_path: PAGE });
    meta(dir, "r_one", { agent_session_id: "s_one", target_path: PAGE });
    assert.throws(() => createReviewIndex(dir).sessionOf(PAGE), /more than one agent session \(s_one, s_two\); rerun with --session <id>/);
  });
});

describe("what is read", () => {
  test("every meta.json once, however much is asked", (t) => {
    const dir = folder(t);
    for (let n = 0; n < 40; n += 1) meta(dir, "r_" + String(n), { agent_session_id: "s_one", target_path: "/p/" + String(n) });
    const reads = metaReads(t);
    const index = createReviewIndex(dir);
    index.matching(PAGE, "s_one");
    index.sessionOf(PAGE);
    index.newestTarget("s_one", PAGE);
    assert.equal(index.get("r_7")?.token, "t_r_7");
    assert.equal(index.ownerOf("r_7"), "s_one");
    assert.equal(reads(), 40);
  });

  test("one, when only one is asked for", (t) => {
    const dir = folder(t);
    for (let n = 0; n < 40; n += 1) meta(dir, "r_" + String(n), {});
    const reads = metaReads(t);
    const index = createReviewIndex(dir);
    assert.equal(index.ownerOf("r_7"), "legacy");
    assert.equal(index.get("r_7")?.id, "r_7");
    assert.equal(index.get("r_nobody"), null);
    assert.equal(index.get("../r_7"), null);
    assert.equal(reads(), 1);
  });

  test("looking again finds a review made since, and reads no other", (t) => {
    const dir = folder(t);
    for (let n = 0; n < 40; n += 1) meta(dir, "r_" + String(n), { agent_session_id: "s_one" });
    const index = createReviewIndex(dir);
    assert.equal(index.matching(PAGE, "s_one"), null);
    meta(dir, "r_late", { agent_session_id: "s_one", target_path: PAGE });
    const reads = metaReads(t);
    assert.equal(index.matching(PAGE, "s_one"), null);
    index.again();
    assert.equal(index.matching(PAGE, "s_one"), "r_late");
    assert.equal(reads(), 1);
  });
});
