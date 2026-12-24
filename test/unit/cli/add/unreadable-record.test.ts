/*
 * read-when: Changing what lahe add says when service.json stays unreadable beside this folder's own helper, or when this test fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { limits, listening, says } from "../server/rig.ts";
import { add, PAGE, reviewsIn, said, world } from "./rig.ts";

const NEWER = { started_at: "2099-01-01T00:00:00.000Z" };

test("the file is what could not be read, and the helper is not called somebody else's", async (t) => {
  limits(t, { identifyMs: 200 });
  const w = world(t);
  const server = await listening(t, says(w.dir, NEWER));
  fs.writeFileSync(path.join(w.dir, "service.json"), "{");
  const out = said();
  assert.deepEqual(await add(w, server.port, out), { code: 1, review: null, unanswered: true });
  assert.equal(
    out.wrong(),
    "lahe add: service.json could not be read; the helper writes it again within 15 seconds, so run the same command again\n"
  );
  assert.equal(fs.readFileSync(w.page, "utf8"), PAGE);
  assert.deepEqual(reviewsIn(w), []);
});
