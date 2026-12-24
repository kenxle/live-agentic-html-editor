/*
 * read-when: Changing which document lahe library serve may serve, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { serveRequest, serveTarget } from "../../../../src/cli/library/serve-request.ts";
import type { DescribedForServe, ServeTarget } from "../../../../src/cli/library/serve-request.ts";
import { isSafeId } from "../../../../src/contract/safe-id.ts";
import { writeAttach } from "../../../../src/server/library/attach.ts";
import { createQueue } from "../../../../src/server/library/requests.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { said } from "../add/rig.ts";
import { folder } from "../server/rig.ts";

function why(target: ServeTarget): string {
  assert.equal(target.state, "refused");
  return target.why;
}

describe("the document of a request", () => {
  test("of a review from before sessions: there, with its own script line, and the person's own", (t) => {
    const file = path.join(folder(t), "a.html");
    fs.writeFileSync(file, "x");
    const { uid } = fs.statSync(file);
    const row: DescribedForServe = { kind: "legacy", path: file, verified_path: file, review: "r_old", candidate: null };
    assert.deepEqual(serveTarget(row, uid), { state: "serve", target: file, adopt: "r_old" });
    assert.deepEqual(serveTarget(row, null), { state: "serve", target: file, adopt: "r_old" }, "a system without user numbers");
    assert.match(why(serveTarget(row, uid + 1)), /^its document belongs to another user/);
    assert.match(why(serveTarget({ ...row, verified_path: null }, uid)), /does not hold this review's script line/);
    assert.match(why(serveTarget({ ...row, verified_path: "/other" }, uid)), /does not hold this review's script line/);
    assert.match(why(serveTarget({ ...row, path: file + ".gone" }, uid)), /^its document is gone/);
    assert.match(why(serveTarget({ ...row, path: null }, uid)), /^its document is gone/);
    assert.match(why(serveTarget(null, uid)), /^its review is gone/);
  });

  test("of a removed worktree: the copy that passed the checks; no other kind is served", () => {
    const row: DescribedForServe = { kind: "worktree", path: "/gone", verified_path: null, review: "r_w", candidate: "/repo/a.md" };
    assert.deepEqual(serveTarget(row, 0), { state: "serve", target: "/repo/a.md", adopt: null });
    assert.match(why(serveTarget({ ...row, candidate: null }, 0)), /no main-repo copy passes the checks/);
    assert.match(why(serveTarget({ ...row, kind: "static" }, 0)), /kind static: .*Take the session over instead$/);
    assert.match(why(serveTarget({ ...row, kind: "dev-server" }, 0)), /kind dev-server: .*Answer refused$/);
  });
});

test("only a pick-up of this session is served, and not a launch", async (t) => {
  const dir = folder(t);
  const store = createStore({ dir });
  for (const id of ["s_me", "s_them"]) store.create({ id });
  store.touchActivity("s_me");
  writeAttach(dir, "s_me", Date.now());
  const asked = createQueue({ dir }).append({ action: "launch", review: "r_a", session: "legacy", for: "s_me" }, Date.now());
  assert.ok(asked.ok);
  const [request, session, other]: readonly string[] = [asked.request.id, "s_me", "s_them"];
  assert.ok(isSafeId(request) && isSafeId(session) && isSafeId(other));
  const out = said();
  const args = { action: "serve", request, port: null, stateDir: dir } as const;
  assert.equal(await serveRequest({ ...args, session }, dir, out, Date.now()), 4);
  assert.equal(await serveRequest({ ...args, session: other }, dir, out, Date.now()), 4);
  assert.match(out.wrong(), /^lahe library serve: request cq_\w+ is a launch, not a pickup\nlahe library serve: no pending Library request cq_\w+ for agent session s_them\n$/);
});
