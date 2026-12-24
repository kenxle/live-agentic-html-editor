/*
 * read-when: Changing whom lahe status hands a review's token to, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { runStatus } from "../../../../src/cli/status/run-status.ts";
import { parseStatus } from "../../../../src/cli/status/status-args.ts";
import { readyPath } from "../../../../src/server/store/state-dir.ts";
import { anotherProcess, limits, listening, record, STARTED } from "../server/rig.ts";
import { world } from "./rig.ts";

test("a program that took the port of a server that has ended gets no token, and what waits is read from the disk", async (t) => {
  limits(t, { identifyMs: 300 });
  const w = world(t);
  w.review("r_one", "s_one");
  w.item("r_one", "c1", "please");
  const tokens: unknown[] = [];
  const program = await listening(t, (response, asked, request) => {
    if (asked > 0 && request.headers["x-lahe-token"] !== undefined) tokens.push(request.headers["x-lahe-token"]);
    response.end(JSON.stringify({ ok: true, started_at: STARTED, pages: [], review: {} }));
  });
  const gone = anotherProcess(t);
  const reviews = { r_one: { token: "t".repeat(16), origins: ["null"] } };
  const ask = async (...argv: string[]): Promise<{ readonly code: number; readonly out: string }> => {
    const parsed = parseStatus(argv);
    assert.ok(parsed.state === "ok");
    let out = "";
    const streams = { out: (text: string): void => void (out += text), err: (): void => undefined };
    return { code: await runStatus(parsed.args, w.dir, streams, Date.now(), { platform: "linux" }), out };
  };
  record(w.dir, program.port, gone.pid, { reviews });
  await ask("--session", "s_one", "--json", "--quiet");
  assert.equal(tokens.length, 1, "while the recorded process runs, it is asked");

  await new Promise((resolve) => {
    gone.once("exit", resolve);
    gone.kill("SIGKILL");
  });
  tokens.length = 0;
  for (const argv of [["--session", "s_one", "--json", "--quiet"], ["--json"], [], ["--review", "r_one"]]) {
    const said = await ask(...argv);
    assert.equal(said.code, 0);
    assert.match(said.out, /c1/, argv.join(" "));
  }
  assert.deepEqual(tokens, []);
  assert.ok(fs.existsSync(readyPath(w.dir)));
});

test("a program that has the port and a live process number gets no token when it is not the recorded server", async (t) => {
  limits(t, { identifyMs: 300 });
  const w = world(t);
  w.review("r_one", "s_one");
  w.item("r_one", "c1", "please");
  const tokens: unknown[] = [];
  const program = await listening(t, (response, asked, request) => {
    if (asked > 0 && request.headers["x-lahe-token"] !== undefined) tokens.push(request.headers["x-lahe-token"]);
    response.end(JSON.stringify({ ok: true, started_at: "1999-01-01T00:00:00.000Z", pages: [], review: {} }));
  });
  const living = anotherProcess(t);
  record(w.dir, program.port, living.pid, { reviews: { r_one: { token: "t".repeat(16), origins: ["null"] } } });
  for (const argv of [["--session", "s_one", "--json", "--quiet"], ["--json"], [], ["--review", "r_one"]]) {
    const parsed = parseStatus(argv);
    assert.ok(parsed.state === "ok");
    let out = "";
    const streams = { out: (text: string): void => void (out += text), err: (): void => undefined };
    assert.equal(await runStatus(parsed.args, w.dir, streams, Date.now(), { platform: "linux" }), 0);
    assert.match(out, /c1/, argv.join(" "));
  }
  assert.deepEqual(tokens, []);
});
