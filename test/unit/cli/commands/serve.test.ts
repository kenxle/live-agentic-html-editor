/*
 * read-when: Changing lahe serve, or when one of these tests fails.
 * not-for: Restarting a running server; see test/unit/always_on.test.js and commands_on_a_silent_server.test.js.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { parseArgs, run, USAGE } from "../../../../src/cli/commands/serve.ts";
import { STOP_FILE } from "../../../../src/server/system/stop-hold.ts";
import { BIN } from "../../../../src/cli/server/clone.ts";
import { lookOnce, serverPort } from "../../../../src/cli/server/find-server.ts";
import { folder, listening, until } from "../server/rig.ts";

async function serve(argv: readonly string[]): Promise<{ readonly code: number; readonly out: string; readonly err: string }> {
  let out = "";
  let err = "";
  const code = await run(argv, { stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  return { code, out, err };
}

function pagesAnywhere(t: TestContext): void {
  const kept = process.env["LAHE_PAGES_PORT"];
  process.env["LAHE_PAGES_PORT"] = "0";
  t.after(() => {
    if (kept === undefined) delete process.env["LAHE_PAGES_PORT"];
    else process.env["LAHE_PAGES_PORT"] = kept;
  });
}

describe("the options of lahe serve", () => {
  test("every option, with its value beside it or after an equals sign", () => {
    assert.deepEqual(
      parseArgs(["--port=4000", "--state-dir", "/x", "--review", "r_a", "--review=r_b", "--origin", "http://a", "--restart", "--always-on"]),
      { ok: true, options: { port: 4000, stateDir: "/x", reviews: ["r_a", "r_b"], origins: ["http://a"], restart: true, alwaysOn: true } }
    );
    assert.deepEqual(parseArgs([]), { ok: true, options: { reviews: [], origins: [] } });
  });

  test("a bad value is refused with its reason", () => {
    for (const [argv, words] of [
      [["--port", "70000"], "--port takes a port number"],
      [["--port"], "--port takes a value\n\n" + USAGE],
      [["--review", "../x"], "--review takes a safe id"],
      [["--nope"], "unknown option --nope\n\n" + USAGE]
    ] as const) {
      const parsed = parseArgs(argv);
      assert.ok(!parsed.ok && parsed.message.startsWith(words), JSON.stringify(parsed));
    }
  });

  test("--help prints the usage on standard output", async () => {
    assert.deepEqual(await serve(["--help"]), { code: 0, out: USAGE + "\n", err: "" });
  });

  test("a bad option prints on standard error and exits 4", async () => {
    const ran = await serve(["--port", "x"]);
    assert.deepEqual(ran, { code: 4, out: "", err: "--port takes a port number\n" });
  });
});

describe("a port that is taken", () => {
  test("text in another program's answer reaches the terminal escaped", async (t) => {
    pagesAnywhere(t);
    const dir = folder(t);
    const server = await listening(t, (response) => {
      response.end(JSON.stringify({ ok: true, api: "v1\u001b]0;owned\u0007\u009b2J", started_at: new Date().toISOString() }));
    });
    const ran = await serve(["--port", String(server.port), "--state-dir", dir]);
    assert.equal(ran.code, 0, ran.err);
    assert.ok(ran.out.includes("(api v1\\x1b]0;owned\\x07\\x9b2J). Nothing to do.\n"), JSON.stringify(ran.out));
  });

  test("a program that is no lahe server is named", async (t) => {
    pagesAnywhere(t);
    const server = await listening(t, (response) => {
      response.end("hello");
    });
    const ran = await serve(["--port", String(server.port), "--state-dir", folder(t)]);
    assert.equal(ran.code, 1);
    assert.match(ran.err, /is taken by something that is not a lahe helper/);
  });
});

test("the menu's Stop keeps serve from starting", async (t) => {
  const dir = folder(t);
  fs.writeFileSync(path.join(dir, STOP_FILE), JSON.stringify({ stopped_at: new Date().toISOString() }));
  const ran = await serve(["--state-dir", dir]);
  assert.equal(ran.code, 1);
  assert.match(ran.err, /^lahe serve: /);
  assert.equal(ran.out, "");
});

test("the menu's Stop is read before --restart stops the running server", async (t) => {
  pagesAnywhere(t);
  const dir = folder(t);
  const child = childProcess.spawn(process.execPath, [BIN, "serve", "--port", "0", "--state-dir", dir], { stdio: "ignore" });
  t.after(() => child.kill("SIGKILL"));
  await until(() => fs.existsSync(path.join(dir, "service.json")), "the server to write service.json");
  const port = serverPort(dir, null);
  fs.writeFileSync(path.join(dir, STOP_FILE), JSON.stringify({ stopped_at: new Date().toISOString() }));
  const ran = await serve(["--restart", "--always-on", "--port", String(port), "--state-dir", dir]);
  assert.equal(ran.code, 1);
  assert.equal((await lookOnce(dir, port)).state, "ours", "the running server was left alone");
});
