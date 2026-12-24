/*
 * read-when: A test of when lahe status says that the helper did not answer for a review, or that the pages port is taken, fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import { test } from "node:test";
import { pagesLines } from "../../../../src/cli/status/machine-lines.ts";
import { runStatus } from "../../../../src/cli/status/run-status.ts";
import { parseStatus } from "../../../../src/cli/status/status-args.ts";
import { PAGES } from "../../../../src/contract/site-addresses.ts";
import { readyPath } from "../../../../src/server/store/state-dir.ts";
import { sharedPort } from "../server/rig.ts";
import { world } from "./rig.ts";
import type { World } from "./rig.ts";

async function printed(w: World): Promise<string> {
  const parsed = parseStatus([]);
  assert.ok(parsed.state === "ok");
  let out = "";
  await runStatus(parsed.args, w.dir, { out: (text) => void (out += text), err: () => undefined }, Date.now());
  return out;
}

test("with no helper, a review is not said to have gone unanswered", async (t) => {
  const w = world(t);
  w.review("r1", "s1");
  const port = await sharedPort();
  fs.writeFileSync(readyPath(w.dir), JSON.stringify({ port, reviews: { r1: { token: "t", origins: [] } } }));
  assert.match(await printed(w), /^review r1$/m);
});

test("a pages port held by Lahe's own starting server is not another program's", async (t) => {
  const holder = net.createServer();
  const port = await sharedPort();
  await new Promise<void>((resolve) => {
    holder.listen(port, "127.0.0.1", resolve);
  });
  const prior = process.env[PAGES.PORT_ENV];
  process.env[PAGES.PORT_ENV] = String(port);
  t.after(() => {
    if (prior === undefined) Reflect.deleteProperty(process.env, PAGES.PORT_ENV);
    else process.env[PAGES.PORT_ENV] = prior;
    holder.close();
  });
  assert.match((await pagesLines(null, "none")).join("\n"), /is taken by another program/);
  const ours = (await pagesLines(null, "none", () => Promise.resolve(true))).join("\n");
  assert.doesNotMatch(ours, /another program/);
  assert.match(ours, /did not answer just now/);
});
