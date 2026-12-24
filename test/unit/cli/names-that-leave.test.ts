/*
 * read-when: Renaming anything with "helper" in it, or when one of these tests fails: each name here is on somebody's disk, in their HTML or in a program that reads Lahe's answers.
 * not-for: The helper option of LAHE.layer.boot and the helper_code of a kept chip; see boot/script-config.test.ts and review/refusals.test.ts under test/unit/browser/review-layer/.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { run } from "../../../src/cli/commands/status.ts";
import { openLibrary } from "../../../src/cli/library/open-library.ts";
import { CLI_EXIT } from "../../../src/contract/agent-commands.ts";
import { AGENT_LIVENESS } from "../../../src/contract/agent-liveness.ts";
import { CODE_NAMES } from "../../../src/contract/failure-codes.ts";
import { isJsonObject } from "../../../src/contract/json-object.ts";
import { isSafeId } from "../../../src/contract/safe-id.ts";
import { SCRIPT_ATTR, scriptTag } from "../../../src/contract/script-tag.ts";
import { LAUNCHER_FOR } from "../../../src/server/library/requests.ts";
import { createServerLog } from "../../../src/server/store/server-log.ts";
import { readyPath } from "../../../src/server/store/state-dir.ts";
import { describe, isInstalledText } from "../../../src/server/system/login-item.ts";
import { world } from "./status/rig.ts";

function lastJson(printed: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(printed.trim().split("\n").at(-1) ?? "");
  assert.ok(isJsonObject(parsed));
  return parsed;
}

test("the script line in people's own HTML says data-lahe-helper, from the option helper", () => {
  const review = "r1";
  assert.ok(isSafeId(review));
  assert.equal(SCRIPT_ATTR.HELPER, "data-lahe-helper");
  assert.match(scriptTag({ src: "/l.js", review, token: "t", helper: "http://127.0.0.1:9000" }), /data-lahe-helper="http:\/\/127\.0\.0\.1:9000"/);
});

test("the failure codes a page from before asks for, and the drain's exit code", () => {
  assert.ok(CODE_NAMES.includes("HELPER_UNREACHABLE"));
  assert.ok(CODE_NAMES.includes("HELPER_CONTRACT_OLDER"));
  assert.equal(CLI_EXIT.HELPER_UNREACHABLE, 2);
});

test("a drain says helper and helper_up, and the words for the two states are helper_up and helper_down", async (t) => {
  const w = world(t);
  w.review("r1", "s1");
  w.item("r1", "it_1", "a note");
  let printed = "";
  await run(["--json", "--state-dir", w.dir], { stdout: (text) => { printed += text; }, stderr: () => undefined });
  const summary = lastJson(printed);
  assert.equal(summary["helper"], null, "no server runs, under the key a drain has always had");
  const { liveness } = summary;
  assert.ok(isJsonObject(liveness) && isJsonObject(liveness["r1"]));
  assert.equal(liveness["r1"]["helper_up"], false);
  assert.ok(Object.hasOwn(AGENT_LIVENESS.DETAIL, "helper_up"));
  assert.ok(Object.hasOwn(AGENT_LIVENESS.DETAIL, "helper_down"));
});

test("lahe library --json says helper_started", async (t) => {
  const w = world(t);
  fs.writeFileSync(readyPath(w.dir), JSON.stringify({ port: 47817, pid: process.pid, started_at: new Date().toISOString() }));
  let printed = "";
  const streams = { out: (text: string) => { printed += text; }, err: () => undefined };
  const args = { action: "print", stateDir: w.dir, session: null, name: null, json: true, port: null } as const;
  const code = await openLibrary(args, w.dir, streams, Date.now(), () => Promise.resolve({ state: "running", change: "started", health: { ok: true } }));
  assert.equal(code, CLI_EXIT.OK);
  assert.equal(lastJson(printed)["helper_started"], true);
});

test("the log is the file helper.log", (t) => {
  const w = world(t);
  createServerLog({ dir: w.dir })("a line");
  assert.match(fs.readFileSync(path.join(w.dir, "helper.log"), "utf8"), / a line\n$/);
});

test("the Library's launch request is for \"helper\"", () => {
  assert.equal(LAUNCHER_FOR, "helper");
});

const PROGRAM = { node: "/usr/bin/node", entry: "/clone/bin/lahe.js", port: 7817, stateDir: "/state", home: "/home/jo" };

test("an item installed before this version is still known as Lahe's own, to the letter", () => {
  const installed = [
    "[Unit]",
    "Description=Lahe helper: serves review pages at stable addresses",
    "",
    "[Service]",
    'ExecStart="/usr/bin/node" "/clone/bin/lahe.js" "serve" "--always-on" "--port" "7817" "--state-dir" "/state"',
    "Restart=always",
    "RestartSec=2",
    "",
    "[Install]",
    "WantedBy=default.target",
    ""
  ].join("\n");
  const linux = describe({ system: "linux", ...PROGRAM });
  assert.equal(isInstalledText(linux, installed), true);
  assert.equal(linux.path, "/home/jo/.config/systemd/user/lahe-helper.service");
  const windows = describe({ system: "windows", user: "jo", ...PROGRAM });
  assert.match(windows.contents, /<Description>Lahe helper: serves review pages at stable addresses<\/Description>/);
  assert.deepEqual(windows.start, [["schtasks", "/Run", "/TN", "lahe-helper"]]);
  assert.equal(describe({ system: "macos", uid: 501, ...PROGRAM }).path, "/home/jo/Library/LaunchAgents/lahe-helper.plist");
});
