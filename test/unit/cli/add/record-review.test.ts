/*
 * read-when: Changing who writes a review that lahe add makes or changes, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { SERVICE_CONTRACT } from "../../../../src/contract/service-contract.ts";
import { limits, record, says, sharedPort, until } from "../server/rig.ts";
import type { Answer } from "../server/rig.ts";
import { add, metaOf, onDisk, PAGE, realServer, reviewsIn, said, secretKeeper, world } from "./rig.ts";

process.env["LAHE_PAGES_PORT"] = "0";

const NEWER = { started_at: "2099-01-01T00:00:00.000Z" };
const yes: Answer = (response) => {
  response.end(JSON.stringify({ ok: true, origins: [], items: [] }));
};

describe("a review that is on disk and that the server does not hold", () => {
  test("is changed by the server, and its log is written by nobody else", async (t) => {
    const w = world(t);
    const port = await realServer(w);
    const review = onDisk(w, { target_path: w.page, origins: ["null"] });
    const appended = t.mock.method(fs, "appendFileSync");
    const out = said();
    const added = await add(w, port, out, "--origin", "http://127.0.0.1:5000", "--source", "a.md", "--only");
    assert.deepEqual(added, { code: 0, review: review.id, unanswered: false }, out.wrong());
    assert.match(out.text(), /did the writing itself: no bounce/);
    const byUs = appended.mock.calls.map((call) => path.basename(String(call.arguments[0])));
    assert.deepEqual(byUs.filter((name) => name === "events.jsonl" || name === "meta-writes.log"), []);
    const meta = metaOf(w, review.id);
    assert.deepEqual(meta["origins"], ["null", "http://127.0.0.1:5000", "http://localhost:5000"]);
    assert.equal(meta["only_recorded_pages"], true);
    const seqs = fs.readFileSync(path.join(w.dir, "reviews", review.id, "events.jsonl"), "utf8").trim().split("\n")
      .map((line) => /"seq":(\d+)/.exec(line)?.[1]);
    assert.deepEqual(seqs, Array.from(seqs.keys(), (at) => String(at + 1)), "no number was given twice");
    assert.ok(fs.readFileSync(w.page, "utf8").includes(review.token));
  });

  test("a second run changes nothing, and still asks the server before the page is written", async (t) => {
    const w = world(t);
    const port = await realServer(w);
    assert.equal((await add(w, port, said())).code, 0);
    const [id = ""] = reviewsIn(w);
    const log = path.join(w.dir, "reviews", id, "events.jsonl");
    const [page, events] = [fs.readFileSync(w.page, "utf8"), fs.readFileSync(log, "utf8")];
    const out = said();
    assert.equal((await add(w, port, out)).code, 0, out.wrong());
    assert.match(out.text(), /helper {4}http:\/\/127\.0\.0\.1:\d+ {2}\(already running\)\n/);
    assert.equal(fs.readFileSync(w.page, "utf8"), page);
    assert.equal(fs.readFileSync(log, "utf8"), events);
  });
});

describe("a program on the port that is not this folder's server gets no token", () => {
  const programs: readonly (readonly [string, Answer])[] = [
    ["says ok", (response) => response.end('{"ok":true}')],
    ["copies the contract number and starts late", (response) =>
      response.end(JSON.stringify({ ok: true, service_contract: SERVICE_CONTRACT, started_at: "2030-01-01T00:00:00.000Z" }))]
  ];
  for (const [name, health] of programs) {
    test("one that " + name + ", with a file on record and without", async (t) => {
      limits(t, { identifyMs: 300 });
      for (const hasRecord of [true, false]) {
        const w = world(t);
        const there = onDisk(w, { target_path: w.page, origins: ["null"] });
        const program = await secretKeeper(t, health, yes);
        if (hasRecord) record(w.dir, program.port, process.pid, NEWER);
        const out = said();
        assert.equal((await add(w, program.port, out)).code, 1);
        assert.equal((await add(w, program.port, out, "--new")).code, 1);
        assert.match(out.wrong(), /^(?:lahe add: .*(?:did not identify itself|refusing to).*\n){2}$/);
        assert.deepEqual(program.secrets, []);
        assert.equal(fs.readFileSync(w.page, "utf8"), PAGE);
        assert.deepEqual(reviewsIn(w), [there.id], "no review was written beside it");
      }
    });
  }

  test("one that takes the port after the first look", async (t) => {
    limits(t, { identifyMs: 300 });
    const w = world(t);
    let looks = 0;
    const program = await secretKeeper(t, (response, nth, request) => {
      looks += 1;
      if (looks <= 3) says(w.dir, NEWER)(response, nth, request);
      else response.end('{"ok":true}');
    }, yes);
    record(w.dir, program.port, process.pid, NEWER);
    const out = said();
    const added = await add(w, program.port, out);
    assert.equal(added.code, 1);
    assert.equal(added.unanswered, true, "it may be the server, so nobody ends it");
    assert.match(out.wrong(), /did not confirm review \w+ \(it did not identify itself as this state folder's helper\)\. It was left running/);
    assert.deepEqual(program.secrets, []);
    assert.equal(fs.readFileSync(w.page, "utf8"), PAGE);
  });
});

test("a server that is writing a damaged service.json again is waited for", async (t) => {
  const w = world(t);
  const port = await realServer(w);
  const file = path.join(w.dir, "service.json");
  const good = fs.readFileSync(file);
  fs.writeFileSync(file, "{");
  const out = said();
  const adding = add(w, port, out);
  await new Promise((resolve) => {
    setTimeout(resolve, 600);
  });
  fs.writeFileSync(file, good);
  assert.equal((await adding).code, 0, out.wrong());
});

test("what another program says is escaped before it is printed", async (t) => {
  const w = world(t);
  const program = await secretKeeper(t, says(w.dir, NEWER), (response) => {
    response.writeHead(400).end(JSON.stringify({ error: { code: "PROTO_BAD_REQUEST", detail: "no\u001b[2J\nlahe add: done" } }));
  });
  record(w.dir, program.port, process.pid, NEWER);
  const out = said();
  assert.equal((await add(w, program.port, out)).code, 1);
  assert.match(out.wrong(), /refused review \w+: no\\x1b\[2J\\x0alahe add: done\. It was left running\./);
  assert.equal(out.wrong().includes("\u001b"), false);
});

test("a page gets no line for a review that needs no change and that the server does not take", async (t) => {
  const w = world(t);
  const review = onDisk(w, { target_path: w.page, origins: ["null"] });
  const program = await secretKeeper(t, says(w.dir, NEWER), (response) => {
    response.writeHead(410).end(JSON.stringify({ error: { code: "PROTO_REVIEW_RETIRED", detail: "it is retired" } }));
  });
  record(w.dir, program.port, process.pid, NEWER);
  const out = said();
  assert.equal((await add(w, program.port, out)).code, 1);
  assert.match(out.wrong(), new RegExp("^lahe add: the helper refused review " + review.id + ": it is retired\\. It was left running\\."));
  assert.equal(fs.readFileSync(w.page, "utf8"), PAGE);
});

describe("a page that changes while the server starts", { concurrency: 2 }, () => {
  test("keeps what was written into it", async (t) => {
    const w = world(t);
    const adding = add(w, await sharedPort(), said());
    await until(() => reviewsIn(w).length === 1, "the review");
    fs.writeFileSync(w.page, PAGE.replace("One", "Another"));
    assert.equal((await adding).code, 0);
    assert.match(fs.readFileSync(w.page, "utf8"), /Another paragraph[\s\S]*data-lahe-review/);
  });

  test("and gets the line of another review keeps that line", async (t) => {
    const w = world(t);
    const out = said();
    const adding = add(w, await sharedPort(), out);
    await until(() => reviewsIn(w).length === 1, "the review");
    const theirs = PAGE.replace("</body>", '<script src="x" data-lahe-review="r_theirs"></script></body>');
    fs.writeFileSync(w.page, theirs);
    assert.equal((await adding).code, 1);
    assert.match(out.wrong(), /was given another script line while this ran, so nothing was written into it\. Run the same command again\./);
    assert.equal(fs.readFileSync(w.page, "utf8"), theirs);
    assert.equal(fs.existsSync(path.join(w.docs, "lahe-layer.js")), false);
  });

  test("and is moved away is said in one sentence, and is not made again", async (t) => {
    const w = world(t);
    const out = said();
    const adding = add(w, await sharedPort(), out);
    await until(() => reviewsIn(w).length === 1, "the review");
    fs.renameSync(w.page, w.page + ".moved");
    assert.deepEqual(await adding, { code: 1, review: null, unanswered: false });
    assert.match(out.wrong(), /^lahe add: the script line could not be written into .*page\.html \(ENOENT: [^\n]*\)\. Run the same command again\.\n$/);
    assert.equal(fs.existsSync(w.page), false);
  });
});

test("two runs for one page make one review", async (t) => {
  const w = world(t);
  const port = await realServer(w);
  const outs = [said(), said()];
  await Promise.all(outs.map(async (out) => add(w, port, out)));
  assert.equal(reviewsIn(w).length, 1, outs.map((out) => out.text() + out.wrong()).join("\n"));
});
