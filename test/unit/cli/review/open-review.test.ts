/*
 * read-when: Changing the order in which lahe review opens a document, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { bindSite } from "../../../../src/cli/review/bind-site.ts";
import { nameAction, openReview } from "../../../../src/cli/review/open-review.ts";
import { retireReview } from "../../../../src/cli/review/retire.ts";
import { parseReview } from "../../../../src/cli/review/review-options.ts";
import { fileSite } from "../../../../src/cli/review/site-plan.ts";
import type { Streams } from "../../../../src/cli/server/command.ts";
import { createStore } from "../../../../src/server/sessions/agent-sessions.ts";
import { ensureCliSecret } from "../../../../src/server/sites/cli-secret.ts";
import { add, onDisk, PAGE, realServer, reviewsIn, said, secretKeeper, world } from "../add/rig.ts";
import type { World } from "../add/rig.ts";
import { limits, listening, record, says } from "../server/rig.ts";
import type { Answer } from "../server/rig.ts";

process.env["LAHE_PAGES_PORT"] = "0";

const NEWER = { started_at: "2099-01-01T00:00:00.000Z" };
const yes: Answer = (response) => {
  response.end(JSON.stringify({ url: "http://x", retired_at: "now" }));
};

async function review(w: World, port: number, streams: Streams, target: string, ...argv: string[]): Promise<number> {
  const parsed = parseReview([target, "--port", String(port), "--state-dir", w.dir, ...argv]);
  assert.equal(parsed.state, "ok", JSON.stringify(parsed));
  return openReview(parsed.options, { kind: "document" }, streams);
}

test("--name names a session this call made or was handed, and nobody else's", () => {
  assert.deepEqual(nameAction({ name: "mine", mayName: true, session: "s_a" }), { apply: true, note: null });
  assert.deepEqual(nameAction({ name: null, mayName: false, session: "s_a" }), { apply: false, note: null });
  const inferred = nameAction({ name: "mine", mayName: false, session: "s_other" });
  assert.equal(inferred.apply, false);
  assert.match(inferred.note ?? "", /^lahe review: --name was not applied.*lahe session name s_other "mine"$/);
});

describe("the CLI secret", () => {
  test("without one, no site is asked for", async (t) => {
    const w = world(t);
    const server = await listening(t, says(w.dir));
    const bound = await bindSite(w.dir, server.port, "r_a", fileSite(w.page));
    assert.equal(bound.state === "failed" && bound.unanswered, false);
    assert.match(bound.state === "failed" ? bound.why : "", /^the helper has not written its CLI secret into /);
    assert.equal(server.asked(), 0);
  });

  test("goes to no program that only says ok: not for an address, and not to retire a review", async (t) => {
    limits(t, { identifyMs: 300 });
    const w = world(t);
    ensureCliSecret(w.dir);
    const program = await secretKeeper(t, (response) => response.end('{"ok":true}'), yes);
    record(w.dir, program.port, process.pid);
    const bound = await bindSite(w.dir, program.port, "r_a", fileSite(w.page));
    assert.equal(bound.state === "failed" && bound.unanswered, true);
    const out = said();
    assert.equal(await retireReview(["r_a", "--session", "s_a", "--port", String(program.port), "--state-dir", w.dir], out), 2);
    assert.match(out.wrong(), /^lahe review retire: the helper on .*did not identify itself.*run the same command again\n$/);
    assert.deepEqual(program.secrets, []);
  });

  test("goes to the server on record, and its answer is escaped before it is printed", async (t) => {
    const w = world(t);
    const secret = ensureCliSecret(w.dir);
    const server = await secretKeeper(t, says(w.dir, NEWER), (response) => {
      response.end(JSON.stringify({ url: "http://a\u001b[2J", root: "/r\nopen", retired_at: "x\u0007" }));
    });
    record(w.dir, server.port, process.pid, NEWER);
    assert.deepEqual(await bindSite(w.dir, server.port, "r_a", fileSite(w.page)), { state: "bound", url: "http://a\\x1b[2J", root: "/r\\x0aopen" });
    const out = said();
    assert.equal(await retireReview(["r_a", "--session", "s_a", "--port", String(server.port), "--state-dir", w.dir], out), 0);
    assert.match(out.text(), /retired at x\\x07\. /);
    assert.deepEqual(server.secrets, [secret, secret]);
  });
});

test("a review of the file that another session made while this command was busy is opened, and no second one is made", async (t) => {
  const w = world(t);
  const port = await realServer(w);
  createStore({ dir: w.dir }).create({ id: "s_them" });
  const document = path.join(w.docs, "a.md");
  fs.writeFileSync(document, "# A\n");
  let made: string | null = null;
  const rename = fs.renameSync;
  t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
    rename(from, to);
    if (made !== null || !String(to).endsWith(".html")) return;
    made = "";
    made = onDisk(w, { target_path: "/art/a.html", source_path: document, agent_session_id: "s_them" }).id;
  });
  const out = said();
  assert.equal(await review(w, port, out, document), 0, out.wrong());
  assert.match(out.text(), /This file already has a review, so this command opened it and made no second one\./);
  assert.match(out.text(), /agent session s_them/);
  assert.deepEqual(reviewsIn(w), [made]);
  assert.deepEqual(createStore({ dir: w.dir }).openSessions().map((one) => one.id), ["s_them"], "the session it made is closed again");
});

function filled(w: World, count: number): void {
  for (let n = 0; n < count; n += 1) {
    const at = path.join(w.dir, "reviews", "r_" + String(n));
    fs.mkdirSync(at, { recursive: true, mode: 0o700 });
    const meta = { id: "r_" + String(n), token: "t", origins: ["null"], agent_session_id: "s_" + String(n % 60), target_path: "/none/" + String(n) + ".html" };
    fs.writeFileSync(path.join(at, "meta.json"), JSON.stringify(meta));
  }
}

interface Reads {
  readonly all: number;
  readonly metas: number;
  readonly twice: readonly string[];
}

async function readsOf(t: TestContext, work: () => Promise<unknown>): Promise<Reads> {
  const spy = t.mock.method(fs, "readFileSync");
  await work();
  const files = spy.mock.calls.map((call) => String(call.arguments[0]));
  spy.mock.restore();
  const metas = files.filter((file) => /\/r_\d+\/meta\.json$/.test(file));
  return { all: files.length, metas: metas.length, twice: metas.filter((file, at) => metas.indexOf(file) !== at) };
}

test("lahe add and lahe review of a new page read each review once, at 500 reviews and at 5,000", async (t) => {
  const costs: Reads[][] = [];
  for (const count of [500, 5000]) {
    const w = world(t);
    filled(w, count);
    const port = await realServer(w);
    const other = path.join(w.docs, "other.html");
    fs.writeFileSync(other, PAGE);
    const added = await readsOf(t, async () => add(w, port, said()));
    const reviewed = await readsOf(t, async () => {
      const out = said();
      assert.equal(await review(w, port, out, other), 0, out.wrong());
    });
    for (const reads of [added, reviewed]) {
      assert.deepEqual(reads.twice, []);
      assert.equal(reads.metas, count);
    }
    costs.push([added, reviewed]);
  }
  const [small = [], large = []] = costs;
  for (const [at, reads] of large.entries()) {
    const grown = reads.all - (small[at]?.all ?? 0);
    assert.ok(grown <= 4500 + 20, "4,500 more reviews cost " + String(grown) + " more reads");
  }
});
