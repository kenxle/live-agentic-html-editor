/*
 * read-when: Changing src/cli/add/pick-review.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { parseAdd } from "../../../../src/cli/add/add-options.ts";
import { pickReview } from "../../../../src/cli/add/pick-review.ts";
import type { Picked } from "../../../../src/cli/add/pick-review.ts";
import { createReviewIndex } from "../../../../src/cli/reviews/review-index.ts";
import { writeAttach } from "../../../../src/server/library/attach.ts";
import { createQueue } from "../../../../src/server/library/requests.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { folder } from "../server/rig.ts";

const PAGE = "/pages/one.html";

function world(t: TestContext, reviews: Readonly<Record<string, Record<string, unknown>>>): string {
  const dir = folder(t);
  for (const [id, fields] of Object.entries(reviews)) {
    fs.mkdirSync(path.join(dir, "reviews", id), { recursive: true });
    fs.writeFileSync(path.join(dir, "reviews", id, "meta.json"), JSON.stringify({ id, token: "t", ...fields }));
  }
  return dir;
}

function pick(dir: string, carried: string | null, ...argv: string[]): Picked {
  const parsed = parseAdd([PAGE, ...argv]);
  assert.equal(parsed.state, "ok");
  return pickReview(parsed.options, { dir, target: PAGE, carried, index: createReviewIndex(dir), nowMs: Date.now() });
}

function why(picked: Picked): string {
  assert.equal(picked.state, "refused", JSON.stringify(picked));
  return picked.why;
}

const MINE = { agent_session_id: "s_me" };
const ME = ["--session", "s_me"];

describe("the order", () => {
  test("--review, then the line in the page, then the path; --new skips them", (t) => {
    const dir = world(t, { r_named: MINE, r_line: MINE, r_path: { ...MINE, target_path: PAGE } });
    const reused = (id: string, because: string): Picked => {
      const wanted = pick(dir, null, ...ME, "--review", id);
      assert.equal(wanted.state, "reuse");
      return { ...wanted, why: because };
    };
    assert.deepEqual(pick(dir, "r_line", ...ME, "--review", "r_named"), reused("r_named", "reused, named with --review"));
    assert.deepEqual(pick(dir, "r_line", ...ME), reused("r_line", "reused, already on this page"));
    assert.deepEqual(pick(dir, null, ...ME), reused("r_path", "reused, matched by path"));
    assert.deepEqual(pick(dir, "r_line", ...ME, "--new"), { state: "new" });
  });

  test("a line whose review is gone or retired is dead, and the path is not asked", (t) => {
    const dir = world(t, { r_done: { ...MINE, retired_at: "2026-01-01" }, r_path: { ...MINE, target_path: PAGE } });
    assert.deepEqual(pick(dir, "r_gone", ...ME), { state: "new" });
    assert.deepEqual(pick(dir, "r_done", ...ME), { state: "new" });
    assert.deepEqual(pick(dir, "../r_path", ...ME), { state: "new" });
    assert.match(why(pick(dir, null, ...ME, "--review", "r_done")), /^there is no review r_done in .*reviews\.\nRun `lahe status`/);
  });
});

describe("another session's review", () => {
  test("is refused by name and by the line in the page, and never found by path", (t) => {
    const dir = world(t, { r_theirs: { agent_session_id: "s_them", target_path: PAGE } });
    const refusal = "review r_theirs belongs to agent session s_them, not s_me. Start a new review or use the owning session.";
    assert.equal(why(pick(dir, null, ...ME, "--review", "r_theirs")), refusal);
    assert.equal(why(pick(dir, "r_theirs", ...ME)), refusal);
    assert.equal(why(pick(dir, "r_theirs")), refusal.replace("not s_me", "not legacy"));
    assert.deepEqual(pick(dir, null, ...ME), { state: "new" });
  });

  test("is not taken by --adopt, pick-up or not", (t) => {
    const dir = world(t, { r_theirs: { agent_session_id: "s_them" } });
    assert.match(why(pick(dir, null, ...ME, "--review", "r_theirs", "--adopt")), /belongs to agent session s_them/);
  });

  test("one from before sessions needs --adopt and a pick-up of it that waits for this session", (t) => {
    const dir = world(t, { r_old: {}, r_other: {} });
    const store = createStore({ dir });
    store.create({ id: "s_me" });
    store.touchActivity("s_me");
    const adopt = (): Picked => pick(dir, null, ...ME, "--review", "r_old", "--adopt");
    const none = "--adopt needs a Library pick-up of review r_old pending for agent session s_me, and there is none.";
    assert.match(why(pick(dir, null, ...ME, "--review", "r_old")), /belongs to agent session legacy/);
    assert.equal(why(adopt()), none);
    writeAttach(dir, "s_me", Date.now());
    const queue = createQueue({ dir });
    const ask = (review: string, action: string): void => {
      assert.equal(queue.append({ action, review, session: "legacy", for: "s_me" }, Date.now()).ok, true);
    };
    ask("r_other", "pickup");
    assert.equal(why(adopt()), none, "a pick-up of another review does not count");
    ask("r_old", "launch");
    assert.equal(why(adopt()), none, "nor does a launch");
    const [, launch] = queue.pending(Date.now());
    assert.ok(launch !== undefined);
    assert.equal(queue.answer({ id: launch.id, by: "s_me", status: "done", text: "" }, Date.now()).ok, true);
    ask("r_old", "pickup");
    const picked = adopt();
    assert.equal(picked.state === "reuse" && picked.adopt, true);
  });
});
