/*
 * read-when: Changing src/cli/install/install-parts.ts, or when lahe install is refused, or not refused, before it starts.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { prepare, shown } from "../../../../src/cli/install/install-parts.ts";
import type { InstallParts, InstallSeams } from "../../../../src/cli/install/install-parts.ts";
import { tempFolder } from "../file-calls.ts";

const MAC: InstallSeams = { isTTY: true, uid: 501, platform: "darwin", home: "/Users/jo" };

function prepared(argv: readonly string[], seams: InstallSeams = MAC, command: "install" | "uninstall" = "install"): InstallParts | string {
  let said = "";
  const say = (text: string): void => {
    said += text;
  };
  const result = prepare(command, argv, { out: say, err: say }, seams);
  return result.state === "go" ? result.parts : String(result.code) + " " + said;
}

function refusal(argv: readonly string[], seams: InstallSeams = MAC): string {
  const result = prepared(argv, seams);
  assert.ok(typeof result === "string", "not refused");
  return result;
}

test("the checks come in one order: the options, a terminal, not root, a known system, the state folder", () => {
  const all = { isTTY: false, uid: 0, platform: "sunos" } as const;
  const inside = ["--state-dir", path.join(import.meta.dirname, "x")];
  assert.match(refusal([...inside, "--port", "0"], all), /^4 lahe install: --port takes a port number\n\nusage: /);
  assert.match(refusal(inside, all), /^1 lahe install needs a terminal: /);
  assert.match(refusal(inside, { ...all, isTTY: true }), /^1 lahe install: refusing to run as root\./);
  assert.match(refusal(inside, { ...all, isTTY: true, uid: 501 }), /^1 lahe install: there is no login item for sunos\./);
  assert.match(refusal(inside), /^1 lahe install: the helper's state directory must sit outside any checkout/);
  assert.match(refusal(["--help"], all), /^0 usage: lahe install/);
});

test("a port is a whole number from 1 to 65535 and nothing else, for it goes to a login item", () => {
  for (const port of ["0", "65536", "1.5", "-1", "80; reboot", "$(id)", ""]) {
    assert.match(refusal(["--port", port]), /^4 lahe install: --port takes a port number/, port);
  }
  assert.match(refusal(["--port"]), /unknown or incomplete option "--port"/);
});

test("uninstall uses the recorded port when none is given; install goes to the usual one", (t) => {
  const dir = tempFolder(t);
  fs.writeFileSync(path.join(dir, "install.json"), JSON.stringify({ system: "macos", label: "lahe-helper", port: 9123 }));
  const portOf = (argv: readonly string[], command: "install" | "uninstall"): unknown => {
    const parts = prepared(["--state-dir", dir, ...argv], MAC, command);
    return typeof parts === "string" ? parts : parts.port;
  };
  assert.deepEqual([portOf([], "uninstall"), portOf([], "install"), portOf(["--port", "8000"], "uninstall")], [9123, 7817, 8000]);
});

test("a recorded port that is no port is passed over", (t) => {
  const dir = tempFolder(t);
  for (const port of [99999, 0, -1, 1.5, "80"]) {
    fs.writeFileSync(path.join(dir, "install.json"), JSON.stringify({ system: "macos", label: "lahe-helper", port }));
    const parts = prepared(["--state-dir", dir], MAC, "uninstall");
    assert.equal(typeof parts === "string" ? parts : parts.port, 7817, String(port));
  }
});

test("text of another program is shown with its lines, and without what a terminal acts on", () => {
  assert.equal(shown("one\ntwo\u001b[2J\u0007"), "one\ntwo\\x1b[2J\\x07");
});
