/*
 * read-when: Changing src/cli/server/ensure-server.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { ensureServer, ourServerElsewhere, replaceServer, START_WAIT_MS } from "../../../../src/cli/server/ensure-server.ts";
import type { Ensured } from "../../../../src/cli/server/ensure-server.ts";
import { lookOnce } from "../../../../src/cli/server/find-server.ts";
import { SERVICE_CONTRACT } from "../../../../src/contract/service-contract.ts";
import type { Health } from "../../../../src/server/system/health-probe.ts";
import { anotherProcess, folder, sharedPort, helperLog, limits, listening, record, says, serversOn, STARTED, until } from "./rig.ts";

const NOBODY = { found: { state: "none" } } as const;
const AGAIN = "It may still be starting: run the same command again";

function why(ensured: Ensured): string {
  assert.equal(ensured.state, "failed");
  return ensured.why;
}

function slowNode(t: TestContext, ms: number): void {
  const file = path.join(folder(t), "slow.cjs");
  fs.writeFileSync(file, "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, " + String(ms) + ");\n");
  const before = process.env["NODE_OPTIONS"];
  process.env["NODE_OPTIONS"] = "--require " + file;
  t.after(() => {
    if (before === undefined) delete process.env["NODE_OPTIONS"];
    else process.env["NODE_OPTIONS"] = before;
  });
}

function install(dir: string, port: number, more: Record<string, unknown> = {}): void {
  fs.writeFileSync(path.join(dir, "install.json"), JSON.stringify({ system: "linux", label: "lahe-test-1", port, state_dir: dir, ...more }));
}

function hold(dir: string): void {
  fs.writeFileSync(path.join(dir, "stopped.json"), JSON.stringify({ by: "menu bar", at: STARTED }));
}

describe("a start", () => {
  test("gets forty seconds", () => {
    assert.equal(START_WAIT_MS, 40000);
  });

  test("a server that comes up answers, and is left alone by the next command", async (t) => {
    const dir = folder(t);
    const port = await sharedPort();
    const first = await ensureServer(dir, port);
    assert.equal(first.state === "running" ? first.change : first.why, "started");
    const second = await ensureServer(dir, port);
    assert.equal(second.state === "running" ? second.change : second.why, "none");
    assert.equal(serversOn(dir).length, 1);
  });

  test("a slow one is left running when the time is up, and the same command finds it", async (t) => {
    slowNode(t, 1500);
    const dir = folder(t);
    const port = await sharedPort();
    const first = await ensureServer(dir, port, { waitMs: 200 });
    assert.deepEqual(first, { state: "failed", why: "the helper has not answered within 0 seconds. " + AGAIN, because: "unanswered" });
    const [pid] = serversOn(dir);
    assert.ok(pid !== undefined, "it was not ended");
    const second = await ensureServer(dir, port);
    assert.equal(second.state, "running");
    await until(() => serversOn(dir).length === 1, "a second one, started before the first had the port, to end");
  });

  test("one that says it is starting is waited for longer than one that says nothing", async (t) => {
    limits(t, { startingMs: 60000 });
    const dir = folder(t);
    let ready = false;
    const server = await listening(t, (response, nth, request) => {
      says(dir, ready ? {} : { starting: true })(response, nth, request);
    });
    const ensuring = ensureServer(dir, server.port, { ...NOBODY, waitMs: 100 });
    await until(() => server.asked() > 10, "looks at ten times the limit");
    record(dir, server.port, process.pid);
    ready = true;
    assert.equal((await ensuring).state, "running");
  });

  test("one that never stops starting is said to be starting", async (t) => {
    limits(t, { startingMs: 500 });
    const dir = folder(t);
    const server = await listening(t, says(dir, { starting: true }));
    const ensured = await ensureServer(dir, server.port, { ...NOBODY, waitMs: 100 });
    assert.match(why(ensured), /is still starting\. It was left running, so run the same command again$/);
  });

  test("an answer is not enough: the server must be the one that service.json names", async (t) => {
    const dir = folder(t);
    const squatter = await listening(t, (response) => {
      response.end('{"ok":true}');
    });
    const ensured = await ensureServer(dir, squatter.port, { ...NOBODY, waitMs: 1500 });
    assert.match(why(ensured), new RegExp(AGAIN));
  });

  test("a process that ends is known at once, with how it ended", async (t) => {
    const dir = folder(t);
    fs.mkdirSync(path.join(dir, "cli-secret"));
    const port = await sharedPort();
    const said = why(await ensureServer(dir, port));
    assert.match(said, /^the helper exited \(1\) before it answered on 127\.0\.0\.1:\d+\. Run `lahe serve --port \d+` yourself to see why$/);
  });

  test("two commands that start one at once have one, and both go on", async (t) => {
    const dir = folder(t);
    const port = await sharedPort();
    const both = await Promise.all([ensureServer(dir, port), ensureServer(dir, port)]);
    assert.deepEqual(both.map((one) => one.state), ["running", "running"]);
    await until(() => serversOn(dir).length === 1, "the second one to end");
  });

  test("a stranger on the port is named at once, before a start and when it took the port after the look", async (t) => {
    const dir = folder(t);
    const stranger = await listening(t, (response) => {
      response.writeHead(500).end();
    });
    const taken = "port " + String(stranger.port) + " is taken by something that is not a lahe helper. Free it, or use --port <n>";
    assert.equal(why(await ensureServer(dir, stranger.port)), taken);
    assert.equal(serversOn(dir).length, 0);
    assert.equal(why(await ensureServer(dir, stranger.port, NOBODY)), taken);
    await until(() => serversOn(dir).length === 0, "the refused one to be gone");
  });

  test("something silent on the port starts nothing", async (t) => {
    limits(t, { tryMs: 100, totalMs: 300 });
    const dir = folder(t);
    const silent = await listening(t, () => undefined);
    const spawns = t.mock.method(childProcess, "spawn");
    const ensured = await ensureServer(dir, silent.port);
    assert.match(why(ensured), /is there and did not answer/);
    assert.equal(ensured.state === "failed" ? ensured.because : null, "unanswered");
    assert.equal(spawns.mock.callCount(), 0);
  });

  test("another folder's server that took the port ends the wait, and the process that was started", async (t) => {
    slowNode(t, 1500);
    const dir = folder(t);
    const others = says(folder(t));
    const other = await listening(t, (response, nth, request) => {
      response.on("finish", () => void other.close());
      others(response, nth, request);
    });
    assert.match(why(await ensureServer(dir, other.port, NOBODY)), /uses a different state folder than/);
    await until(() => serversOn(dir).length === 0, "the started process to end");
    assert.equal(fs.existsSync(path.join(dir, "service.json")), false, "it did not take the port that is free again");
  });

  test("the menu's Stop holds: nothing is started, and an old server is not stopped first", async (t) => {
    const dir = folder(t);
    hold(dir);
    assert.match(why(await ensureServer(dir, await sharedPort())), /^Lahe is stopped: /);
    const its = anotherProcess(t);
    const old = await listening(t, says(dir, { service_contract: SERVICE_CONTRACT - 1 }));
    record(dir, old.port, its.pid);
    assert.match(why(await ensureServer(dir, old.port)), /^Lahe is stopped: /);
    assert.equal(its.signalCode, null);
    assert.equal(helperLog(dir), "");
    assert.equal(serversOn(dir).length, 0);
  });
});

describe("the folder's server is on another port", () => {
  test("a second one is not started, and the sentence says which port to use", async (t) => {
    const dir = folder(t);
    const first = await listening(t, says(dir));
    record(dir, first.port, anotherProcess(t).pid);
    const ensured = await ensureServer(dir, await sharedPort());
    const at = String(first.port);
    assert.equal(
      why(ensured),
      "the helper for this state folder is already running on port " +
        at +
        ", so a second one was not started: two would write the same files. Run the same command with --port " +
        at +
        " to use it"
    );
    assert.equal(serversOn(dir).length, 0);
  });

  test("nor beside one that is silent, or still starting: it is slow and not gone", async (t) => {
    limits(t, { tryMs: 100, totalMs: 300, startingMs: 500 });
    const dir = folder(t);
    const its = anotherProcess(t);
    for (const answer of [(): void => undefined, says(dir, { starting: true })]) {
      const first = await listening(t, answer);
      record(dir, first.port, its.pid);
      const ensured = await ensureServer(dir, await sharedPort());
      assert.ok(why(ensured).startsWith("the helper on 127.0.0.1:" + String(first.port) + " is "));
      assert.equal(ensured.state === "failed" ? ensured.because : null, "unanswered");
    }
    assert.equal(serversOn(dir).length, 0);
  });

  test("a file that proves nothing keeps nobody from starting", async (t) => {
    limits(t, { tryMs: 100, totalMs: 300 });
    const dir = folder(t);
    const asked = await sharedPort();
    const silent = await listening(t, () => undefined);
    record(dir, silent.port, 2 ** 22 + 1);
    assert.equal(await ourServerElsewhere(dir, asked), null, "the process is gone and something else is silent on its port");
    record(dir, await sharedPort(), anotherProcess(t).pid);
    assert.equal(await ourServerElsewhere(dir, asked), null, "the number is another program's and nobody is on the port");
    const first = await listening(t, says(dir));
    record(dir, first.port, process.pid, { state_dir: "/the/folder/this/is/a/copy/of" });
    assert.equal(await ourServerElsewhere(dir, asked), null, "a copied folder");
    record(dir, first.port, process.pid);
    assert.equal(await ourServerElsewhere(dir, first.port), null, "the same port");
    record(dir, first.port, 2 ** 22 + 1);
    assert.equal(await ourServerElsewhere(dir, asked), null, "the process is gone and a program that claims to be it is on its port");
    record(dir, first.port, process.pid, { started_at: "2026-12-22T00:00:00.000Z" });
    assert.equal(await ourServerElsewhere(dir, asked), null, "the server there is not the one on record");
  });

  test("one that answers once and is gone keeps nobody from starting", async (t) => {
    const dir = folder(t);
    const ending = await listening(t, (response, nth, request) => {
      response.on("finish", () => void ending.close());
      says(dir)(response, nth, request);
    });
    record(dir, ending.port, anotherProcess(t).pid);
    assert.equal(await ourServerElsewhere(dir, await sharedPort()), null);
  });
});

describe("a server that answers", () => {
  test("a newer contract is refused, and an older one behind another clone's login item too", async (t) => {
    const dir = folder(t);
    const newer = await listening(t, says(dir, { service_contract: SERVICE_CONTRACT + 1 }));
    const refused = await ensureServer(dir, newer.port);
    assert.match(why(refused), /uses newer service contract \d+; update this clone/);
    const older = await listening(t, says(dir, { service_contract: SERVICE_CONTRACT - 1 }));
    const clone = folder(t);
    install(dir, older.port, { clone });
    assert.ok(why(await ensureServer(dir, older.port)).startsWith("the login item runs " + clone + ", whose helper is older"));
  });

  test("an older contract is replaced, and what is said of it goes to the log as well", async (t) => {
    const dir = folder(t);
    const old = await listening(t, says(dir, { service_contract: SERVICE_CONTRACT - 1 }));
    const its = anotherProcess(t);
    record(dir, old.port, its.pid);
    its.once("exit", () => void old.close());
    const ensured = await ensureServer(dir, old.port, { session: "s_1" });
    assert.ok(ensured.state === "running" && ensured.change === "replaced", JSON.stringify(ensured));
    assert.equal(ensured.why, "older-contract");
    assert.ok(helperLog(dir).includes("agent session s_1) asked, because " + ensured.sentence));
    assert.notEqual(ensured.health.started_at, STARTED);
  });

  test("one that answers and then goes silent is left running", async (t) => {
    limits(t, { tryMs: 100, totalMs: 300 });
    const dir = folder(t);
    const old = await listening(t, (response, nth, request) => {
      if (nth === 1) says(dir, { service_contract: SERVICE_CONTRACT - 1 })(response, nth, request);
    });
    const its = anotherProcess(t);
    record(dir, old.port, its.pid);
    const ensured = await ensureServer(dir, old.port);
    assert.match(why(ensured), /did not answer/);
    assert.equal(its.signalCode, null);
    assert.equal(serversOn(dir).length, 0);
  });

  test("one whose process cannot be told is not replaced", async (t) => {
    const dir = folder(t);
    const old = await listening(t, says(dir, { state_id: undefined, service_contract: SERVICE_CONTRACT - 1 }));
    const ensured = await ensureServer(dir, old.port);
    assert.equal(why(ensured), "refusing to replace an older helper whose process identity cannot be verified");
    assert.equal(ensured.state === "failed" ? ensured.because : null, "unidentified");
  });

  const old: Health = { ok: true, started_at: "2026-12-22T00:00:00.000Z" };

  test("when another command has replaced it meanwhile, the new one stays", async (t) => {
    const dir = folder(t);
    const its = anotherProcess(t);
    const fresh = await listening(t, says(dir));
    record(dir, fresh.port, its.pid);
    const replaced = await replaceServer(dir, fresh.port, old, "x");
    assert.equal(replaced.state === "running" ? replaced.change : replaced.why, "none");
    assert.equal(its.signalCode, null);
  });

  test("when it has ended by itself meanwhile, a new one is started", async (t) => {
    const dir = folder(t);
    const replaced = await replaceServer(dir, await sharedPort(), old, "x");
    assert.equal(replaced.state === "running" ? replaced.change : replaced.why, "started");
  });
});

describe("a program that claims to be the server, and service.json says otherwise", () => {
  const IDENTIFY = "did not identify itself as this state folder's helper";
  const NEWER_THAN_THE_CODE = "2099-01-01T00:00:00.000Z";

  test("one that took the port after the command had looked is not taken for the server", async (t) => {
    limits(t, { identifyMs: 300 });
    const dir = folder(t);
    const claims = await listening(t, says(dir, { state_id: undefined, started_at: NEWER_THAN_THE_CODE }));
    assert.match(why(await ensureServer(dir, claims.port)), new RegExp(IDENTIFY), "no server is on record");
    record(dir, claims.port, anotherProcess(t).pid);
    assert.match(why(await ensureServer(dir, claims.port)), new RegExp(IDENTIFY), "another one is on record");
  });

  test("one with another start time at each answer has not replaced the old server", async (t) => {
    limits(t, { identifyMs: 300 });
    const dir = folder(t);
    const its = anotherProcess(t);
    const shifting = await listening(t, (response, nth, request) => {
      says(dir, { state_id: undefined, service_contract: undefined, started_at: new Date(nth * 1000).toISOString() })(response, nth, request);
    });
    record(dir, shifting.port, its.pid);
    const ensured = await ensureServer(dir, shifting.port);
    assert.equal(why(ensured), "refusing to stop an unverified pid from service.json");
    assert.equal(its.signalCode, null);
  });

  test("the server itself is waited for while it writes a damaged service.json again", async (t) => {
    limits(t, { identifyMs: 60000 });
    const dir = folder(t);
    const its = anotherProcess(t);
    fs.writeFileSync(path.join(dir, "service.json"), "{");
    const ours = await listening(t, (response, nth, request) => {
      if (nth === 3) record(dir, ours.port, its.pid, { started_at: NEWER_THAN_THE_CODE });
      says(dir, { started_at: NEWER_THAN_THE_CODE })(response, nth, request);
    });
    const ensured = await ensureServer(dir, ours.port);
    assert.equal(ensured.state === "running" ? ensured.change : ensured.why, "none");
    assert.ok(ours.asked() >= 3);
  });
});

describe("a login item runs the server", () => {
  test("it is asked, and what it starts is waited for beyond the limit while it says it is starting", async (t) => {
    const dir = folder(t);
    const port = await sharedPort();
    install(dir, port);
    let ready = false;
    let asked = 0;
    const ran: string[] = [];
    const ensuring = ensureServer(dir, port, {
      waitMs: 300,
      runner: (command) => {
        ran.push(command);
        void listening(
          t,
          (response, nth, request) => {
            asked = nth;
            says(dir, ready ? {} : { starting: true })(response, nth, request);
          },
          port
        );
        return { status: 0, output: "" };
      }
    });
    await until(() => asked > 20, "looks that go on after the limit of the item");
    record(dir, port, process.pid);
    ready = true;
    const ensured = await ensuring;
    assert.equal(ensured.state === "running" ? ensured.change : ensured.why, "started");
    assert.deepEqual(ran, ["systemctl"]);
    assert.equal(serversOn(dir).length, 0);
  });

  test("one that does not come is not taken for one that failed, and nothing is started beside it", async (t) => {
    const dir = folder(t);
    const port = await sharedPort();
    install(dir, port);
    const ensured = await ensureServer(dir, port, { waitMs: 100, runner: () => ({ status: 0, output: "" }) });
    assert.match(why(ensured), new RegExp(AGAIN));
    assert.equal(ensured.state === "failed" ? ensured.because : null, "unanswered");
    assert.deepEqual(await lookOnce(dir, port), { state: "none" });
    assert.equal(serversOn(dir).length, 0);
  });

  test("another folder's server on its port is not taken for it", async (t) => {
    const dir = folder(t);
    const port = await sharedPort();
    install(dir, port);
    const other = folder(t);
    const runner = (): { status: number; output: string } => {
      void listening(t, says(other), port);
      return { status: 0, output: "" };
    };
    assert.match(why(await ensureServer(dir, port, { runner })), /uses a different state folder than/);
  });
});
