/*
 * read-when: Changing src/server/system/login-item.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  describe,
  helperArgs,
  isInstalledText,
  knownLabel,
  LABEL,
  LOG_FILE,
  MENUBAR_LABEL,
  parseLabel,
  plistText,
  startCommands,
  stateDirIn,
  systemFor,
  windowsQuote,
  writeItem
} from "../../../../src/server/system/login-item.ts";

const SPACED = {
  node: "/Users/Jo Smith/.nvm/versions/node/v20.19.0/bin/node",
  entry: "/Users/Jo Smith/code/lahe clone/bin/lahe.js",
  port: 47817,
  stateDir: "/Users/Jo Smith/Lahe State/lahe"
} as const;

const WINDOWS = {
  system: "windows",
  home: "C:\\Users\\Jo Smith",
  label: "lahe-helper",
  user: "JO-PC\\Jo Smith",
  node: "C:\\Program Files\\nodejs\\node.exe",
  entry: "C:\\Users\\Jo Smith\\lahe clone\\bin\\lahe.js",
  port: 47817,
  stateDir: "C:\\state dir",
  now: new Date(2026, 0, 2, 3, 4, 5)
} as const;

function tempHome(t: TestContext): string {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-login-item-")));
  t.after(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });
  return home;
}

test("each system has one name, and any other platform has no login item", () => {
  assert.equal(systemFor("darwin"), "macos");
  assert.equal(systemFor("linux"), "linux");
  assert.equal(systemFor("win32"), "windows");
  assert.equal(systemFor("freebsd"), null);
  assert.equal(systemFor("toString"), null);
});

test("the helper is started with --always-on, the port, and the state folder", () => {
  assert.deepEqual(helperArgs(SPACED), [
    SPACED.node,
    SPACED.entry,
    "serve",
    "--always-on",
    "--port",
    "47817",
    "--state-dir",
    SPACED.stateDir
  ]);
});

test("a label is plain file-name characters, and anything else is refused", () => {
  assert.equal(LABEL, "lahe-helper");
  assert.equal(MENUBAR_LABEL, "lahe-menubar");
  assert.equal(LOG_FILE, "login-item.log");
  assert.equal(parseLabel("com.apple.Finder"), "com.apple.Finder");
  for (const bad of ["../x", "a b", "", ".hidden", 7, null]) {
    assert.throws(() => parseLabel(bad), { message: "not a login item label: " + JSON.stringify(bad) });
  }
});

test("only Lahe's own labels and test labels are known", () => {
  for (const label of ["lahe-helper", "lahe-menubar", "lahe-test", "lahe-spike", "lahe-test-12", "lahe-spike-ab_c-1"]) {
    assert.equal(knownLabel(label), label);
  }
  for (const label of ["com.apple.Finder", "lahe-testing", "lahe-test-a.b"]) {
    assert.throws(() => knownLabel(label), {
      message: "install.json names " + JSON.stringify(label) + ", which is not a label lahe install writes; run `lahe install` again"
    });
  }
  assert.throws(() => knownLabel("a b"), /not a login item label/);
});

function plistLines(keepAlive: readonly string[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>Label</key>",
    "  <string>lahe-helper</string>",
    "  <key>ProgramArguments</key>",
    "  <array>",
    "    <string>/n</string>",
    "    <string>/h/a&amp;b&lt;c&gt;&quot;d</string>",
    "  </array>",
    "  <key>RunAtLoad</key>",
    "  <true/>",
    ...keepAlive,
    "  <key>ProcessType</key>",
    "  <string>Interactive</string>",
    "  <key>StandardOutPath</key>",
    "  <string>/log &amp; more</string>",
    "  <key>StandardErrorPath</key>",
    "  <string>/log &amp; more</string>",
    "</dict>",
    "</plist>",
    ""
  ].join("\n");
}

test("the item asks macOS to run the helper like an app, not as throttled background work", () => {
  const item = describe({ system: "macos", home: "/Users/Jo Smith", uid: 501, ...SPACED });
  assert.match(item.contents, /<key>ProcessType<\/key>\n {2}<string>Interactive<\/string>/);
});

test("Windows: the task runs at normal priority, not the scheduler's default below it", () => {
  assert.match(describe(WINDOWS).contents, /<Priority>5<\/Priority>/);
});

test("an item installed before the process type was written is still ours, and an edited one is not", () => {
  const item = describe({ system: "macos", home: "/Users/Jo Smith", uid: 501, ...SPACED });
  const earlier = item.contents.replace("  <key>ProcessType</key>\n  <string>Interactive</string>\n", "");
  assert.notEqual(earlier, item.contents);
  assert.equal(isInstalledText(item, item.contents), true);
  assert.equal(isInstalledText(item, earlier), true);
  assert.equal(isInstalledText(item, earlier.replace("serve", "serve-other")), false);
  assert.equal(isInstalledText(item, item.contents.replace("Interactive", "Background")), false);
});

test("the plist's bytes are the ones installed machines hold", () => {
  const args = ["/n", '/h/a&b<c>"d'];
  assert.equal(plistText(parseLabel(LABEL), args, "/log & more"), plistLines(["  <key>KeepAlive</key>", "  <true/>"]));
  assert.equal(
    plistText(parseLabel(LABEL), args, "/log & more", { keepAliveOnCrash: true }),
    plistLines(["  <key>KeepAlive</key>", "  <dict>", "    <key>SuccessfulExit</key>", "    <false/>", "  </dict>"])
  );
});

test("macOS: the item's file, domain, commands and contents", () => {
  const item = describe({ system: "macos", home: "/Users/Jo Smith", uid: 501, ...SPACED });
  const file = "/Users/Jo Smith/Library/LaunchAgents/lahe-helper.plist";
  assert.equal(item.path, file);
  assert.ok(item.system === "macos");
  assert.equal(item.domain, "gui/501");
  assert.deepEqual(item.load, [["launchctl", "bootstrap", "gui/501", file]]);
  assert.deepEqual(item.start, [["launchctl", "kickstart", "gui/501/lahe-helper"]]);
  assert.deepEqual(item.unload, [["launchctl", "bootout", "gui/501/lahe-helper"]]);
  assert.equal(item.contents, plistText(item.label, helperArgs(SPACED), path.join(SPACED.stateDir, "login-item.log")));
});

test("Linux: the whole unit, each argument quoted for systemd", () => {
  const item = describe({ system: "linux", home: "/home/jo", ...SPACED, stateDir: '/home/jo/50% "odd" $dir\\x' });
  assert.equal(item.path, "/home/jo/.config/systemd/user/lahe-helper.service");
  assert.equal(
    item.contents,
    [
      "[Unit]",
      "Description=Lahe helper: serves review pages at stable addresses",
      "",
      "[Service]",
      'ExecStart="' + SPACED.node + '" "' + SPACED.entry + '" "serve" "--always-on" "--port" "47817" "--state-dir" ' +
        '"/home/jo/50%% \\"odd\\" $$dir\\\\x"',
      "Restart=always",
      "RestartSec=2",
      "",
      "[Install]",
      "WantedBy=default.target",
      ""
    ].join("\n")
  );
  assert.deepEqual(item.load, [
    ["systemctl", "--user", "daemon-reload"],
    ["systemctl", "--user", "enable", "--now", "lahe-helper.service"]
  ]);
  assert.deepEqual(item.start, [["systemctl", "--user", "start", "lahe-helper.service"]]);
  assert.deepEqual(item.unload, [["systemctl", "--user", "disable", "--now", "lahe-helper.service"]]);
});

test("Linux: XDG_CONFIG_HOME moves the unit folder", () => {
  const item = describe({ system: "linux", home: "/home/jo", configHome: "/home/jo/cfg", ...SPACED });
  assert.equal(item.path, "/home/jo/cfg/systemd/user/lahe-helper.service");
});

test("Windows: the task's XML, byte for byte, and its commands", () => {
  const item = describe(WINDOWS);
  assert.equal(item.path, path.join("C:\\state dir", "login-item.xml"));
  assert.equal(
    createHash("sha256").update(item.contents).digest("hex"),
    "5e5b263ea026c7b4cd6889a2739b18570511e70c710466cf31628ade062f9d1b"
  );
  assert.match(item.contents, /<StartBoundary>2026-01-02T03:04:05<\/StartBoundary>/);
  assert.match(item.contents, /<Arguments>--headless &quot;C:\\Program Files\\nodejs\\node\.exe&quot; /);
  assert.deepEqual(item.load, [
    ["schtasks", "/Create", "/TN", "lahe-helper", "/XML", item.path, "/F"],
    ["schtasks", "/Run", "/TN", "lahe-helper"]
  ]);
  assert.deepEqual(item.start, [["schtasks", "/Run", "/TN", "lahe-helper"]]);
  assert.deepEqual(item.unload, [
    ["schtasks", "/End", "/TN", "lahe-helper"],
    ["schtasks", "/Delete", "/TN", "lahe-helper", "/F"]
  ]);
});

test("Windows: a path with a quote character is refused rather than quoted into a task", () => {
  assert.throws(() => describe({ ...WINDOWS, stateDir: 'C:\\a"b' }), {
    message: 'refusing a path with a quote character: C:\\a"b'
  });
});

test("Windows argument quoting leaves plain words bare and doubles backslashes only before a quote", () => {
  const table: readonly (readonly [string, string])[] = [
    ["serve", "serve"],
    ["C:\\a b\\c", '"C:\\a b\\c"'],
    ['a\\"b', '"a\\\\\\"b"'],
    ["trail\\ ", '"trail\\ "'],
    ["end\\", "end\\"],
    ["sp end\\", '"sp end\\\\"'],
    ["", '""']
  ];
  for (const [arg, quoted] of table) assert.equal(windowsQuote(arg), quoted, arg);
});

test("a label that could leave its folder is refused", () => {
  assert.throws(() => describe({ system: "macos", home: "/h", uid: 501, label: "../x", ...SPACED }), /not a login item label/);
  assert.throws(() => startCommands({ system: "linux", label: "a b" }), /not a login item label/);
});

test("start commands are built from the record's system and a known label", () => {
  assert.deepEqual(startCommands({ system: "macos", label: LABEL, uid: 501 }), [
    ["launchctl", "kickstart", "gui/501/lahe-helper"]
  ]);
  assert.deepEqual(startCommands({ system: "macos", label: "lahe-spike-abc123" }), [
    ["launchctl", "kickstart", "gui/" + String(process.getuid?.()) + "/lahe-spike-abc123"]
  ]);
  assert.deepEqual(startCommands({ system: "linux", label: LABEL }), [["systemctl", "--user", "start", "lahe-helper.service"]]);
  assert.deepEqual(startCommands({ system: "windows", label: LABEL }), [["schtasks", "/Run", "/TN", "lahe-helper"]]);
  assert.throws(() => startCommands({ system: "beos", label: LABEL }), {
    message: 'install.json names no system this clone knows: "beos"'
  });
  assert.throws(() => startCommands({ system: "beos", label: "com.apple.Finder" }), /not a label lahe install writes/);
});

test("write puts the file where the item says, and Windows XML as UTF-16 with a byte-order mark", (t) => {
  const home = tempHome(t);
  const mac = describe({ system: "macos", home, label: "lahe-test", uid: 501, ...SPACED });
  writeItem(mac);
  assert.equal(fs.readFileSync(mac.path, "utf8"), mac.contents);
  assert.equal(fs.statSync(mac.path).mode & 0o777 & ~0o644, 0, "never wider than 0644");

  const win = describe({ ...WINDOWS, home, label: "lahe-test", stateDir: path.join(home, "state") });
  writeItem(win);
  const bytes = fs.readFileSync(win.path);
  assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0xfe]);
  assert.equal(bytes.subarray(2).toString("utf16le"), win.contents);
  assert.match(win.contents, /^<\?xml version="1\.0" encoding="UTF-16"\?>/);
});

test("the state folder is read back from an item's text as it was written", () => {
  const program = { node: "/n", entry: "/e", port: 1 };
  for (const stateDir of ["/Users/Jo Smith/state", '/a/50% "odd" $dir\\x', "/a/<b>&amp;'c'"]) {
    for (const item of [
      describe({ system: "macos", home: "/h", uid: 501, ...program, stateDir }),
      describe({ system: "linux", home: "/h", ...program, stateDir })
    ]) {
      assert.equal(stateDirIn(item, item.contents), stateDir, item.system);
    }
  }
  const windows = describe(WINDOWS);
  assert.equal(stateDirIn(windows, windows.contents), null, "its file is in the state folder");
  const mac = describe({ system: "macos", home: "/h", uid: 501, ...program, stateDir: "/s" });
  for (const text of ["", "somebody's", mac.contents.slice(0, 200)]) assert.equal(stateDirIn(mac, text), null);
});
