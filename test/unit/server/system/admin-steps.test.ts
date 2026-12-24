/*
 * read-when: Changing src/server/system/admin-steps.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  FORWARD_DAEMON_PATH,
  FORWARD_RULE_PATH,
  forwardDaemonText,
  forwardRuleText,
  hasMarker,
  LINUX_RESOLVER_PATH,
  MARKER,
  NAME_SERVER_PORT,
  RESOLVER_PATH,
  resolverText,
  ROOT_SCRIPTS,
  ROOT_TEXT_FUNCTIONS,
  rootCommand
} from "../../../../src/server/system/admin-steps.ts";

function sha(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function shell(script: string, arg: string): string {
  return execFileSync("/bin/sh", ["-c", ROOT_TEXT_FUNCTIONS + "\n" + script + ' "$1"', "lahe", arg], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"]
  });
}

test("the marker and the fixed paths", () => {
  assert.equal(MARKER, "# lahe-managed");
  assert.equal(hasMarker("a\n# lahe-managed: x\n"), true);
  assert.equal(hasMarker("nameserver 127.0.0.1"), false);
  assert.equal(RESOLVER_PATH, "/etc/resolver/lahe");
  assert.equal(FORWARD_RULE_PATH, "/etc/pf.anchors/lahe");
  assert.equal(FORWARD_DAEMON_PATH, "/Library/LaunchDaemons/lahe-port80.plist");
  assert.equal(LINUX_RESOLVER_PATH, "/etc/systemd/resolved.conf.d/lahe.conf");
  assert.equal(NAME_SERVER_PORT, 7853);
});

test("the resolver file is fixed text with the marker and an integer port", () => {
  assert.equal(
    resolverText(7853),
    "# lahe-managed: .lahe names, written by lahe install. lahe uninstall removes it.\nnameserver 127.0.0.1\nport 7853\n"
  );
  for (const bad of [70000, 0, 1.5]) {
    assert.throws(() => resolverText(bad), { message: "not a port number: " + JSON.stringify(bad) });
  }
});

test("the forward rule is fixed text with the marker, and covers only loopback port 80", () => {
  assert.equal(
    forwardRuleText(1483),
    "# lahe-managed: port-free addresses, written by lahe install. lahe uninstall removes it.\n" +
      "rdr pass on lo0 inet proto tcp from any to 127.0.0.1 port 80 -> 127.0.0.1 port 1483\n" +
      "rdr pass on lo0 inet6 proto tcp from any to ::1 port 80 -> ::1 port 1483\n"
  );
  assert.throws(() => forwardRuleText(0), { message: "not a port number: 0" });
});

test("the boot item that reloads the forward is the same bytes, marked, with no double dash in its comment", () => {
  const plist = forwardDaemonText();
  assert.equal(sha(plist), "372cb77a0ed742f6a293178a89bec2b6db8a27f3edc47a8532bcfb527a2b9e60");
  assert.ok(hasMarker(plist));
  assert.match(plist, /<string>lahe-port80<\/string>/);
  assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(plist, /pfctl -E 2&gt;\/dev\/null; \/sbin\/pfctl -a com\.apple\/lahe -f \/etc\/pf\.anchors\/lahe/);
  const comments = plist.match(/<!--[\s\S]*?-->/g) ?? [];
  assert.equal(comments.length, 1);
  for (const comment of comments) assert.ok(!comment.slice(4, -3).includes("--"), comment);
});

test("each install step is one sudo call of a constant script, and its only argument is a port number", () => {
  assert.deepEqual(rootCommand("installResolver", 7853), [
    "sudo",
    "/bin/sh",
    "-c",
    ROOT_SCRIPTS.installResolver,
    "lahe",
    "7853"
  ]);
  assert.deepEqual(rootCommand("removeResolver"), ["sudo", "/bin/sh", "-c", ROOT_SCRIPTS.removeResolver, "lahe"]);
  assert.throws(() => rootCommand("installForward", 70000), { message: "not a port number: 70000" });
  for (const [name, script] of Object.entries(ROOT_SCRIPTS)) {
    assert.ok(!/\$\{|`|\$\(/.test(script), name + " has no substitution beyond $1");
    assert.ok(!/\$1\//.test(script), name + " reads no file from a folder the user owns");
    assert.ok(script.startsWith("PATH=/usr/bin:/bin:/usr/sbin:/sbin\n"), name + " runs no program that the user's PATH names");
  }
});

test("root runs the same scripts as before the move, after a line that names where programs are", () => {
  const scripts = {
    installResolver: ROOT_SCRIPTS.installResolver,
    removeResolver: ROOT_SCRIPTS.removeResolver,
    installForward: ROOT_SCRIPTS.installForward,
    removeForward: ROOT_SCRIPTS.removeForward
  };
  assert.equal(
    sha(JSON.stringify(scripts).replaceAll("PATH=/usr/bin:/bin:/usr/sbin:/sbin\\n", "") + ROOT_TEXT_FUNCTIONS),
    "c13f50ce0bd91818ad33cf8adc4b32598c16edfcbf4f3ad971fb9c5f9ad04628"
  );
});

test("root builds each file itself, from constants, byte for byte what Lahe expects", () => {
  assert.equal(shell("lahe_resolver_text", "7853"), resolverText(7853));
  assert.equal(shell("lahe_rule_text", "1483"), forwardRuleText(1483));
  assert.equal(shell("lahe_daemon_text", "0"), forwardDaemonText());
});

test("the root scripts refuse an argument that is not a port number, before anything else", () => {
  for (const bad of ["", "80; echo gone", "1483\nnameserver 8.8.8.8", "-1", "70000", "0", "0x50", "../x"]) {
    assert.throws(() => shell("lahe_port_ok", bad), Error, JSON.stringify(bad));
  }
  shell("lahe_port_ok", "1483");
  for (const script of [ROOT_SCRIPTS.installResolver, ROOT_SCRIPTS.installForward]) {
    const check = script.indexOf('lahe_port_ok "$1" || {');
    assert.ok(check !== -1 && check < script.indexOf("chown"));
    assert.match(script, /was not written by Lahe; leaving it" >&2; exit 3/);
  }
});

test("the removal scripts delete a file only when it carries the marker", () => {
  const { removeResolver, removeForward, installResolver } = ROOT_SCRIPTS;
  assert.match(removeResolver, /grep -qF '# lahe-managed' \/etc\/resolver\/lahe && rm -f \/etc\/resolver\/lahe/);
  assert.match(removeForward, /grep -qF '# lahe-managed' \/etc\/pf\.anchors\/lahe/);
  assert.match(removeForward, /grep -qF '# lahe-managed' \/Library\/LaunchDaemons\/lahe-port80\.plist/);
  assert.equal(removeForward.match(/rm -f/g)?.length, 2);
  assert.match(installResolver, /grep -qF '# lahe-managed' \/etc\/resolver\/lahe/);
});
