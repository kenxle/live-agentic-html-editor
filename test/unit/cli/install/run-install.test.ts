/*
 * read-when: Changing what lahe install or lahe uninstall leaves on the computer when one of its steps fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { isJsonObject } from "../../../../src/contract/json-object.ts";
import type { JsonObject } from "../../../../src/contract/json-object.ts";
import { ensureServer } from "../../../../src/cli/server/ensure-server.ts";
import { lookOnce } from "../../../../src/cli/server/find-server.ts";
import { STOP_FILE } from "../../../../src/server/system/stop-hold.ts";
import { folder, limits, until } from "../server/rig.ts";
import { failure, mac } from "./rig.ts";
import type { Mac } from "./rig.ts";

const BACK = "lahe install: the login item that was there before is back, and it starts the helper.\n";
const ON_DEMAND = "lahe install: the helper is running on demand again, as it does without a login item.\n";

function recordOf(its: Mac): JsonObject | null {
  if (!fs.existsSync(its.recordPath)) return null;
  const parsed: unknown = JSON.parse(fs.readFileSync(its.recordPath, "utf8"));
  assert.ok(isJsonObject(parsed));
  return parsed;
}

async function helper(its: Mac): Promise<"always on" | "on demand" | "none"> {
  const seen = await lookOnce(its.dir, its.port);
  if (seen.state !== "ours") return "none";
  return seen.health.always_on === true ? "always on" : "on demand";
}

async function installed(t: TestContext, options: readonly string[] = []): Promise<{ readonly its: Mac; readonly stillAsBefore: () => void }> {
  const its = await mac(t);
  const first = await its.install(options);
  assert.equal(first.code, 0, first.err);
  const item = fs.readFileSync(its.itemPath, "utf8");
  const record = recordOf(its);
  const files = its.rootFiles();
  its.rootRuns.length = 0;
  its.calls.length = 0;
  return {
    its,
    stillAsBefore: () => {
      assert.equal(fs.readFileSync(its.itemPath, "utf8"), item, "the login item's file");
      assert.equal(its.launchd.loaded, item, "launchd has that item loaded");
      assert.deepEqual(recordOf(its), record, "install.json");
      assert.deepEqual(its.rootFiles(), files, "the files that root wrote");
    }
  };
}

function refuseToWrite(t: TestContext, what: string): void {
  const { writeFileSync } = fs;
  let isDone = false;
  t.mock.method(fs, "writeFileSync", (file: string, data: string | Uint8Array, options?: fs.WriteFileOptions) => {
    if (!isDone && file.includes(what)) {
      isDone = true;
      throw failure("ENOSPC");
    }
    writeFileSync(file, data, options);
  });
}

test("a helper that gives no answer, with no login item that could end it: nothing is touched, and one line says why", async (t) => {
  const its = await mac(t);
  limits(t, { tryMs: 100, totalMs: 200 });
  const silent = net.createServer();
  await new Promise<void>((resolve) => silent.listen(its.port, "127.0.0.1", resolve));
  t.after(() => silent.close());
  const said = await its.install(["--port-80"]);
  assert.equal(said.code, 1);
  assert.match(said.err, /^lahe install: the helper on 127\.0\.0\.1:\d+ is there and did not answer .*so run the same command again\n$/);
  assert.deepEqual([its.calls, recordOf(its), its.rootFiles()], [[], null, []]);
});

describe("a step that fails before the new login item runs leaves the old one", () => {
  test("install.json cannot be written, or the item's own file: what this run set up as root comes out too", async (t) => {
    const { its, stillAsBefore } = await installed(t, ["--port-80"]);
    for (const what of ["install.json", ".plist"]) {
      refuseToWrite(t, what);
      const said = await its.install(["--port-80", "--lahe-names"]);
      t.mock.restoreAll();
      assert.equal(said.code, 1, what);
      assert.equal(said.err, "lahe install: the login item could not be written (ENOSPC: made up).\n" + BACK);
      stillAsBefore();
    }
    assert.deepEqual(its.rootFiles(), ["rule", "daemon"], "port 80 is an earlier install's, .lahe was this one's");
  });

  test("somebody takes the port in the moment the old item is out", async (t) => {
    const { its, stillAsBefore } = await installed(t);
    const stranger = http.createServer((request, response) => {
      request.resume();
      response.end("hello");
    });
    t.after(() => {
      stranger.closeAllConnections();
      stranger.close();
    });
    const { unlinkSync } = fs;
    t.mock.method(fs, "unlinkSync", (file: string) => {
      unlinkSync(file);
      if (file === its.itemPath) stranger.listen(its.port, "127.0.0.1");
    });
    const said = await its.install();
    assert.equal(said.code, 1);
    assert.match(said.err, /^lahe install: something on 127\.0\.0\.1:\d+ is not this state folder's helper\./);
    assert.ok(said.err.endsWith(BACK), said.err);
    stillAsBefore();
  });

  test("the old item cannot be put back: it says so, and what to do", async (t) => {
    const { its } = await installed(t);
    refuseToWrite(t, "install.json");
    its.launchd.refusesToLoad = true;
    const said = await its.install();
    assert.equal(said.code, 1);
    assert.match(
      said.err,
      /the login item that was there before could not be put back \(launchctl bootstrap .* exited 78: no \\x1b\[31mthanks\nsecond line\)\. Run `lahe install` again, or `lahe uninstall` to start the helper on demand\.\n$/
    );
  });

  test("with no login item before, a helper that ran on demand runs again and nothing is left", async (t) => {
    const its = await mac(t);
    assert.equal((await ensureServer(its.dir, its.port)).state, "running");
    refuseToWrite(t, ".plist");
    const said = await its.install(["--port-80"]);
    assert.equal(said.code, 1);
    assert.ok(said.err.endsWith("lahe install: nothing is left installed.\n" + ON_DEMAND), said.err);
    assert.deepEqual([fs.existsSync(its.itemPath), recordOf(its), its.rootFiles(), its.launchd.loaded], [false, null, [], null]);
    assert.equal(await helper(its), "on demand");
  });
});

test("the person presses Ctrl-C at the password, or closes the window while the helper starts", async (t) => {
  const { its, stillAsBefore } = await installed(t);
  its.onRootRun = () => {
    its.password = "refused";
    process.emit("SIGINT");
  };
  const atPassword = await its.install(["--port-80", "--lahe-names"]);
  assert.equal(atPassword.code, 1);
  assert.match(atPassword.err, /^lahe install: stopped half way\. Putting back what was there before\.\n/);
  assert.ok(atPassword.err.endsWith(BACK), atPassword.err);
  assert.deepEqual(its.rootRuns, ["installForward"], "no second password was asked for");
  stillAsBefore();

  its.password = "given";
  its.onRootRun = () => undefined;
  its.launchd.startsHelpers = false;
  its.onLoad = () => {
    its.onLoad = () => undefined;
    process.emit("SIGHUP");
  };
  const whileStarting = await its.install(["--lahe-names"], { waitMs: 3600000 });
  assert.equal(whileStarting.code, 1);
  assert.equal(whileStarting.err, "lahe install: stopped half way. Putting back what was there before.\n" + BACK);
  assert.deepEqual(its.rootRuns.slice(1), ["installResolver", "removeResolver"]);
  stillAsBefore();
  assert.deepEqual([process.listenerCount("SIGINT"), process.listenerCount("SIGHUP")], [0, 0]);
});

describe("Ctrl-C puts back what was there, and starts only what ran before", () => {
  const interrupt = (its: Mac): void => {
    its.onRootRun = () => {
      its.password = "refused";
      process.emit("SIGINT");
    };
  };

  test("the menu's Stop still holds, at the password and once the new item is loaded", async (t) => {
    const { its } = await installed(t);
    const item = fs.readFileSync(its.itemPath, "utf8");
    const record = recordOf(its);
    const marker = await its.stopFromMenu();
    const stoppedAsBefore = async (said: { readonly code: number; readonly err: string }): Promise<void> => {
      assert.equal(said.code, 1);
      assert.ok(said.err.endsWith("lahe install: the login item that was there before is back. Lahe was stopped from the menu bar, and it still is.\n"), said.err);
      assert.equal(its.launchd.loaded, null, "nothing is loaded");
      assert.equal(fs.readFileSync(its.itemPath, "utf8"), item);
      assert.equal(fs.readFileSync(path.join(its.dir, STOP_FILE), "utf8"), marker);
      assert.deepEqual(recordOf(its), record);
      assert.equal(await helper(its), "none");
    };
    interrupt(its);
    await stoppedAsBefore(await its.install(["--port-80"]));
    its.onLoad = () => {
      process.emit("SIGINT");
    };
    await stoppedAsBefore(await its.install());
  });

  test("a file in the item's place that was not loaded is put back, and not loaded", async (t) => {
    const its = await mac(t);
    fs.mkdirSync(path.dirname(its.itemPath), { recursive: true });
    fs.writeFileSync(its.itemPath, "somebody's");
    interrupt(its);
    const said = await its.install(["--port-80"]);
    assert.equal(said.code, 1);
    assert.ok(said.err.endsWith("lahe install: the login item that was there before is back. It was not running, so it was not started.\n"), said.err);
    assert.equal(fs.readFileSync(its.itemPath, "utf8"), "somebody's");
    assert.deepEqual(its.calls.filter((call) => call.startsWith("launchctl bootstrap")), []);
    assert.equal(recordOf(its), null);
  });

  test("it is not lost when the new helper already answers", async (t) => {
    const { its, stillAsBefore } = await installed(t);
    its.onLoaded = async () => {
      its.onLoaded = () => Promise.resolve();
      let isUp = false;
      const looking = setInterval(() => {
        void helper(its).then((now) => {
          isUp = now === "always on" && fs.existsSync(path.join(its.dir, "service.json"));
        });
      }, 50);
      await until(() => isUp, "the new helper");
      clearInterval(looking);
      process.emit("SIGINT");
    };
    const said = await its.install(["--port-80", "--lahe-names"]);
    assert.equal(said.code, 1, said.out);
    assert.equal(said.err, "lahe install: stopped half way. Putting back what was there before.\n" + BACK);
    stillAsBefore();
  });
});

describe("the new login item does not start a helper", { concurrency: 2 }, () => {
  test("D31: port 80 of an earlier install stays, is named, and the next plain install uses it with no password", async (t) => {
    const { its } = await installed(t, ["--port-80", "--lahe-names"]);
    its.launchd.startsHelpers = false;
    const failed = await its.install([], { waitMs: 1 });
    assert.equal(failed.code, 1);
    assert.match(
      failed.err,
      /nothing of this install is left\. Still there from an earlier one: the port 80 forward, the \.lahe setup\. `lahe uninstall` takes that out\.\n/
    );
    assert.doesNotMatch(failed.err, /nothing is left installed/);
    assert.ok(failed.err.endsWith(ON_DEMAND), failed.err);
    assert.deepEqual([fs.existsSync(its.itemPath), recordOf(its), its.launchd.loaded], [false, null, null]);
    assert.deepEqual(its.rootFiles(), ["resolver", "rule", "daemon"]);
    assert.equal(await helper(its), "on demand");

    its.launchd.startsHelpers = true;
    const again = await its.install([], { nameServerPort: 7999 });
    assert.equal(again.code, 0, again.err);
    const { port_80, forward_rule, lahe_names, resolver, name_server_port } = recordOf(its) ?? {};
    assert.deepEqual({ port_80, forward_rule, lahe_names, resolver, name_server_port }, {
      port_80: true,
      forward_rule: "/etc/pf.anchors/lahe",
      lahe_names: true,
      resolver: "/etc/resolver/lahe",
      name_server_port: 7853
    });
    assert.deepEqual(its.rootRuns, [], "no admin password in any of it");
    assert.equal(await helper(its), "always on");
  });

  test("what this run set up as root comes out, and when that fails it is named", async (t) => {
    const its = await mac(t);
    its.launchd.startsHelpers = false;
    const clean = await its.install(["--port-80", "--lahe-names"], { waitMs: 1 });
    assert.equal(clean.code, 1);
    assert.ok(clean.err.endsWith("lahe install: nothing is left installed. `lahe review` starts the helper on demand, as before.\n"), clean.err);
    assert.deepEqual([its.rootFiles(), recordOf(its), fs.existsSync(its.itemPath), await helper(its)], [[], null, false, "none"]);

    its.rootRuns.length = 0;
    its.onRootRun = () => {
      if (its.rootRuns.at(-1)?.startsWith("remove") === true) its.password = "refused";
    };
    const left = await its.install(["--port-80", "--lahe-names"], { waitMs: 1 });
    assert.equal(left.code, 1);
    assert.match(left.err, /still in place, because removing it failed: the \.lahe setup, the port 80 forward\. Run `lahe uninstall` to try again\.\n$/);
    assert.deepEqual(its.rootFiles(), ["resolver", "rule", "daemon"]);
  });

  test("an item that launchd refuses is not waited for", async (t) => {
    const its = await mac(t);
    its.launchd.refusesToLoad = true;
    const said = await its.install([], { waitMs: 3600000 });
    assert.equal(said.code, 1);
    assert.match(said.err, /^lahe install: the login item did not start the helper \(launchctl bootstrap [^)]*\)\. Its log is /);
    assert.deepEqual([fs.existsSync(its.itemPath), recordOf(its)], [false, null]);
  });
});

describe("the admin steps", { concurrency: 2 }, () => {
  test("one that fails half way is taken out again, and the rest is installed", async (t) => {
    const its = await mac(t);
    its.password = "half way";
    const said = await its.install(["--port-80"]);
    assert.equal(said.code, 0, said.err);
    assert.match(said.err, /port-free addresses were not set up \(sudo .*Bootstrap failed: 5\)\.\n$/s);
    assert.deepEqual(its.rootRuns, ["installForward", "removeForward"]);
    assert.deepEqual(its.rootFiles(), []);
    const { port_80, port_80_reason } = recordOf(its) ?? {};
    assert.deepEqual([port_80, port_80_reason], [false, "the admin step failed"]);
  });

  test("a wrong password does not turn off what an earlier install set up", async (t) => {
    const { its } = await installed(t, ["--port-80", "--lahe-names"]);
    its.password = "refused";
    const said = await its.install(["--port-80", "--lahe-names"]);
    assert.equal(said.code, 0, said.err);
    const { port_80, lahe_names } = recordOf(its) ?? {};
    assert.deepEqual([port_80, lahe_names, its.rootFiles()], [true, true, ["resolver", "rule", "daemon"]]);
  });

  test("a file without Lahe's mark is never removed as root, nor taken for Lahe's", async (t) => {
    const its = await mac(t);
    fs.writeFileSync(its.paths.resolver, "nameserver 127.0.0.1\nport 7853\n");
    fs.writeFileSync(its.paths.rule, "rdr pass on lo0 inet proto tcp from any to 127.0.0.1 port 80 -> 127.0.0.1 port " + String(its.pagesPort) + "\n");
    assert.equal((await its.install()).code, 0);
    const { port_80, lahe_names } = recordOf(its) ?? {};
    assert.deepEqual([port_80, lahe_names], [false, false]);
    const said = await its.uninstall();
    assert.equal(said.code, 0, said.err);
    assert.match(said.out, /resolver was not written by Lahe; left alone/);
    assert.match(said.out, /rule was not written by Lahe; left alone/);
    assert.deepEqual(its.rootRuns, []);
    assert.deepEqual(its.rootFiles(), ["resolver", "rule"]);
  });

  test("a forward to another pages port is not this one's", async (t) => {
    const { its } = await installed(t, ["--port-80"]);
    fs.unlinkSync(its.recordPath);
    assert.equal((await its.install([], { pagesPort: its.pagesPort + 1 })).code, 0);
    assert.equal(recordOf(its)?.["port_80"], false);
  });
});

describe("lahe uninstall", () => {
  test("a file that cannot be removed is named, and the command fails; the same command again finishes", async (t) => {
    const { its } = await installed(t);
    const { unlinkSync } = fs;
    t.mock.method(fs, "unlinkSync", (file: string) => {
      if (file === its.itemPath) throw failure("EPERM");
      unlinkSync(file);
    });
    const said = await its.uninstall();
    assert.equal(said.code, 1);
    assert.equal(
      said.err,
      "lahe uninstall: still in place, because removing it failed: " + its.itemPath + " (EPERM: made up). Run `lahe uninstall` to try again.\n"
    );
    assert.doesNotMatch(said.out, /no longer starts at login/);
    assert.equal(await helper(its), "none");
    t.mock.restoreAll();
    assert.equal((await its.uninstall()).code, 0);
    assert.deepEqual([fs.existsSync(its.itemPath), recordOf(its)], [false, null]);
  });

  test("what root wrote is named when the password is refused, and the command fails; the same command again finishes", async (t) => {
    const { its } = await installed(t, ["--port-80", "--lahe-names"]);
    its.password = "refused";
    const said = await its.uninstall();
    assert.equal(said.code, 1);
    assert.ok(
      said.err.endsWith(
        "lahe uninstall: still in place, because removing it failed: the .lahe setup, the port 80 forward. Run `lahe uninstall` to try again.\n"
      ),
      said.err
    );
    assert.doesNotMatch(said.out, /no longer starts at login/);
    its.password = "given";
    const again = await its.uninstall();
    assert.equal(again.code, 0, again.err);
    assert.deepEqual([its.rootFiles(), fs.existsSync(its.itemPath), recordOf(its)], [[], false, null]);
  });

  test("for one state folder leaves the login item, port 80 and .lahe of another", async (t) => {
    const { its, stillAsBefore } = await installed(t, ["--port-80", "--lahe-names"]);
    const other = folder(t);
    const leftAlone = "lahe uninstall: the login item " + its.itemPath + " starts the helper of another state folder; left alone.\n" +
      "  `lahe uninstall --state-dir " + its.dir + "` removes it.\n";
    const nothing = await its.uninstall(["--state-dir", other]);
    assert.deepEqual([nothing.code, nothing.err], [0, ""]);
    assert.equal(nothing.out, leftAlone + "lahe uninstall: nothing to uninstall for " + other + ".\n");
    const record = path.join(other, "install.json");
    fs.copyFileSync(its.recordPath, record);
    const recorded = await its.uninstall(["--state-dir", other]);
    assert.deepEqual([recorded.code, recorded.err], [0, ""]);
    assert.equal(recorded.out, leftAlone + "lahe uninstall: what " + other + " still said of an install is removed.\n");
    assert.equal(fs.existsSync(record), false);
    assert.deepEqual([its.calls, its.rootRuns], [[], []]);
    stillAsBefore();
    assert.equal(await helper(its), "always on");
  });

  test("a label in install.json that Lahe does not write names nobody else's login item", async (t) => {
    const its = await mac(t);
    const other = its.itemPath.replace(/[^/]+$/, "com.example.other.plist");
    fs.mkdirSync(its.itemPath.replace(/\/[^/]+$/, ""), { recursive: true });
    fs.writeFileSync(other, "somebody's");
    fs.writeFileSync(its.recordPath, JSON.stringify({ system: "macos", label: "com.example.other", port: its.port }));
    const said = await its.uninstall([], { label: undefined });
    assert.equal(said.code, 0, said.err);
    assert.equal(fs.readFileSync(other, "utf8"), "somebody's");
    assert.deepEqual(its.calls, ["launchctl bootout gui/501/lahe-helper"]);
  });
});

test("an icon that cannot be built does not undo the install", async (t) => {
  const its = await mac(t);
  const said = await its.install(["--menu-bar"], { clone: its.dir });
  assert.equal(said.code, 0);
  assert.match(said.err, /^lahe install: no menu bar icon: /);
  assert.match(said.err, /The rest of Lahe is installed and works without the icon\.\n$/);
  assert.equal(await helper(its), "always on");
  assert.equal(recordOf(its)?.["menubar"], undefined);
});
