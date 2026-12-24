/*
 * read-when: A test of the exit codes of lahe status fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { runStatus } from "../../../../src/cli/status/run-status.ts";
import { parseStatus } from "../../../../src/cli/status/status-args.ts";
import { writeAttach } from "../../../../src/server/library/attach.ts";
import { createQueue } from "../../../../src/server/library/requests.ts";
import { world } from "./rig.ts";

test("--review of a review that is not there is exit 3, also with a Library request waiting", async (t) => {
  const w = world(t);
  w.sessions.create({ id: "s_lib" });
  w.sessions.touchActivity("s_lib");
  writeAttach(w.dir, "s_lib", Date.now());
  assert.ok(createQueue({ dir: w.dir }).append({ action: "pickup", review: "r_doc", session: "s_doc", for: "s_lib" }, Date.now()).ok);
  for (const extra of [[], ["--json"]]) {
    const parsed = parseStatus(["--review", "nope", ...extra]);
    assert.ok(parsed.state === "ok");
    let out = "";
    const streams = { out: (text: string): void => void (out += text), err: (): void => undefined };
    assert.equal(await runStatus(parsed.args, w.dir, streams, Date.now()), 3);
    assert.equal(out, "");
  }
});
