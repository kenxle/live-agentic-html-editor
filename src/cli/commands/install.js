/*
 * read-when: Changing lahe install or uninstall, or when the helper does not start at login.
 */

// `lahe install` and `lahe uninstall`: the helper starts at login and
// restarts if it stops (stable addresses, brief requirement 7).
//
//   lahe install   [--menu-bar | --no-menu-bar] [--port <n>] [--state-dir <path>]
//   lahe uninstall [--port <n>] [--state-dir <path>]
//
// WITHOUT THE INSTALL NOTHING CHANGES. A clone keeps starting the helper on
// demand, and the helper keeps stopping itself when quiet. The install is the
// switch: it writes the login item (src/service/login_item.js), records
// install.json in the state folder, and from then on the CLI asks the login
// item for a helper instead of spawning one.
//
// A PERSON RUNS IT, NOT AN AGENT. Both commands refuse without a terminal, so
// an agent asks the human to type `! lahe install`. Both refuse to run as
// root: a login item belongs to one user, and a root-owned state folder would
// lock that user out of it.
//
// MORE THAN ONE ACCOUNT. An always-on helper can be reached by other accounts
// on the same computer (architecture, "Always-on exposure"). Install warns when
// there is more than one, and goes on.
//
// THE MENU BAR ICON (macOS only; src/service/menubar.js). Install asks once
// whether to add it; --menu-bar and --no-menu-bar answer without asking. An
// existing install plus --menu-bar adds only the icon and leaves the helper
// alone. A later plain install keeps an icon already there without touching
// it, so a hidden icon stays hidden (menu bar brief R17). No Apple command
// line tools: the icon is skipped with the one command that installs them,
// and the rest of the install completes.
//
// STOP ENDS HERE. `lahe install` removes the menu bar Stop's marker
// (stopped.json), since running it is one of the two ways a person starts a
// stopped Lahe again.
//
// Node-only. Service-manager commands run as argument arrays, never a shell.

"use strict";

var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var childProcess = require("node:child_process");
var net = require("node:net");
var readline = require("node:readline");

var protocol = require("../../shared/protocol.js");
var stateDirModule = require("../../service/state_dir.js");
var loginItem = require("../../service/login_item.js");
var menubar = require("../../service/menubar.js");
var asking = require("../server/ask-server.ts");
var clone = require("../server/clone.ts");
var ensure = require("../server/ensure-server.ts");
var finding = require("../server/find-server.ts");
var stopping = require("../server/stop-server.ts");

var CLONE = clone.CLONE;
var ENTRY = clone.BIN;

var USAGE = [
  "usage: lahe install [--menu-bar | --no-menu-bar] [--port-80] [--lahe-names] [--port <n>] [--state-dir <path>]",
  "       lahe uninstall [--port <n>] [--state-dir <path>]",
  "",
  "  install    start the helper at login and restart it if it stops, so a document's address",
  "             keeps working after a session closes, after idle time, and after a reboot.",
  "             Run it yourself in a terminal; an agent asks you to type `! lahe install`.",
  "  uninstall  remove that. `lahe review` goes back to starting the helper on demand.",
  "",
  "  --port-80     macOS: forward this computer's own port 80 to the pages port, so addresses",
  "                print without :" + protocol.PAGES.PORT + ". One admin password. Skipped when something holds port 80.",
  "  --lahe-names  macOS: let every page also answer at <name>.lahe. One admin password.",
  "                On Linux and Windows these record a step you do by hand (docs/INSTALL.md), and the",
  "                helper checks it. .lahe is not available on Windows yet.",
  "                A later `lahe install` keeps whichever of these is already set up.",
  "  --menu-bar    macOS: add the Lahe icon to the menu bar, built here from the clone with Apple's",
  "                command line tools. Already installed? This adds only the icon.",
  "  --no-menu-bar macOS: no icon, and no question. Removes an icon already installed.",
  "                With neither, install asks once.",
  "",
  "  --port       the helper's port. Default " + protocol.DEFAULT_PORT + ".",
  "  --state-dir  the state folder the login item pins. Default $LAHE_STATE_DIR, then",
  "               $XDG_STATE_HOME/lahe, then ~/.local/state/lahe."
].join("\n");

function parse(argv) {
  var list = argv || [];
  var out = { port: protocol.DEFAULT_PORT, stateDir: null };
  for (var i = 0; i < list.length; i += 1) {
    if (list[i] === "--help" || list[i] === "-h") return { help: true };
    if (list[i] === "--port" && list[i + 1] !== undefined) {
      out.port = Number(list[(i += 1)]);
      out.portGiven = true;
      if (!Number.isInteger(out.port) || out.port < 1 || out.port > 65535) return { error: "--port takes a port number" };
    } else if (list[i] === "--state-dir" && list[i + 1] !== undefined) {
      out.stateDir = list[(i += 1)];
    } else if (list[i] === "--port-80") {
      out.port80 = true;
    } else if (list[i] === "--lahe-names") {
      out.laheNames = true;
    } else if (list[i] === "--menu-bar" || list[i] === "--no-menu-bar") {
      var wanted = list[i] === "--menu-bar";
      if (out.menuBar !== undefined && out.menuBar !== wanted) return { error: "--menu-bar and --no-menu-bar answer the same question; pass one" };
      out.menuBar = wanted;
    } else {
      return { error: "unknown or incomplete option " + JSON.stringify(list[i]) };
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Who else has an account here
// ---------------------------------------------------------------------------

var interactiveUsers = {
  /** `dscl . -list /Users UniqueID`: real accounts start at 501; _names are system. */
  fromDscl: function (text) {
    return String(text).split("\n").map(function (line) { return line.trim().split(/\s+/); })
      .filter(function (parts) { return parts.length === 2 && parts[0][0] !== "_" && Number(parts[1]) >= 501; })
      .map(function (parts) { return parts[0]; });
  },
  /** /etc/passwd: uid 1000 up to nobody, with a login shell. */
  fromPasswd: function (text) {
    return String(text).split("\n").map(function (line) { return line.split(":"); })
      .filter(function (f) {
        var uid = Number(f[2]);
        return f.length >= 7 && uid >= 1000 && uid < 65534 && !/(nologin|false)$/.test(f[6]);
      })
      .map(function (f) { return f[0]; });
  },
  /** C:\Users: one folder per account, less the shared ones. */
  fromUsersFolder: function (names) {
    var shared = ["Public", "Default", "Default User", "All Users", "desktop.ini"];
    return names.filter(function (name) { return shared.indexOf(name) === -1; });
  }
};

function defaultUsers(platform) {
  try {
    if (platform === "darwin") {
      return interactiveUsers.fromDscl(childProcess.execFileSync("dscl", [".", "-list", "/Users", "UniqueID"], { encoding: "utf8" }));
    }
    if (platform === "linux") return interactiveUsers.fromPasswd(fs.readFileSync("/etc/passwd", "utf8"));
    if (platform === "win32") {
      return interactiveUsers.fromUsersFolder(fs.readdirSync(path.join(process.env.SystemDrive || "C:", "\\Users")));
    }
  } catch (err) {
    /* cannot tell: no warning, rather than a wrong one */
  }
  return [];
}

// ---------------------------------------------------------------------------
// The shared start of both commands
// ---------------------------------------------------------------------------

function environment(argv, given, name) {
  var d = given || {};
  var env = {
    out: d.stdout || function (text) { process.stdout.write(text); },
    err: d.stderr || function (text) { process.stderr.write(text); },
    isTTY: d.isTTY !== undefined ? d.isTTY : !!(process.stdin.isTTY && process.stdout.isTTY),
    uid: d.uid !== undefined ? d.uid : typeof process.getuid === "function" ? process.getuid() : null,
    platform: d.platform || process.platform,
    home: d.home || os.homedir(),
    node: d.node || process.execPath,
    runner: d.runner,
    label: d.label,
    // The menu bar seams. The real label is menubar.LABEL; a test passes its
    // own, a clone holding the app's source, and the build's architecture.
    menubarLabel: d.menubarLabel,
    clone: d.clone || CLONE,
    arch: d.arch,
    ask: d.ask || defaultAsk,
    canAsk: d.canAsk !== undefined ? d.canAsk : !!process.stdin.isTTY,
    users: d.users,
    waitMs: d.waitMs,
    noticeMs: d.noticeMs,
    // launchd's pauses while an item loads; a test takes them at once.
    wait: d.wait,
    portHolder: d.portHolder || defaultPortHolder,
    // The name server's port in install.json. Tests pass a free one.
    nameServerPort: typeof d.nameServerPort === "number" ? d.nameServerPort : loginItem.NAME_SERVER_PORT,
    // The port pages are served on. Tests pass their own.
    pagesPort: typeof d.pagesPort === "number" ? d.pagesPort : protocol.PAGES.PORT,
    rootPaths: d.rootPaths || {
      resolver: loginItem.RESOLVER_PATH,
      rule: loginItem.FORWARD_RULE_PATH,
      daemon: loginItem.FORWARD_DAEMON_PATH
    }
  };
  var args = parse(argv);
  if (args.help) {
    env.out(USAGE + "\n");
    return { done: protocol.CLI_EXIT.OK };
  }
  if (args.error) {
    env.err("lahe " + name + ": " + args.error + "\n\n" + USAGE + "\n");
    return { done: protocol.CLI_EXIT.BAD_USAGE };
  }
  if (!env.isTTY) {
    env.err(
      "lahe " + name + " needs a terminal: it changes what starts when you log in, so a person runs it.\n" +
        "An agent asks the human to type `! lahe " + name + "`.\n"
    );
    return { done: 1 };
  }
  if (env.uid === 0) {
    env.err("lahe " + name + ": refusing to run as root. Run it as the account that uses Lahe.\n");
    return { done: 1 };
  }
  env.system = loginItem.systemFor(env.platform);
  if (!env.system) {
    env.err("lahe " + name + ": there is no login item for " + env.platform + ". `lahe review` starts the helper on demand.\n");
    return { done: 1 };
  }
  try {
    env.dir = args.stateDir ? stateDirModule.stateDir({ dir: args.stateDir }) : stateDirModule.stateDir();
  } catch (error) {
    env.err("lahe " + name + ": " + error.message + "\n");
    return { done: 1 };
  }
  env.port = args.port;
  env.portGiven = args.portGiven === true;
  env.menuBar = args.menuBar;
  env.port80 = args.port80 === true;
  env.laheNames = args.laheNames === true;
  if (env.laheNames && env.system === "windows") {
    env.err(
      "lahe " + name + ": .lahe is not available on Windows yet. Windows sends a name ending to a name server\n" +
        "  only on port 53, and Lahe's name server answers on port " + loginItem.NAME_SERVER_PORT + ". Nothing was changed.\n" +
        "  <name>.lahe.localhost addresses work on Windows with no setup.\n"
    );
    return { done: 1 };
  }
  // The label an earlier install recorded, so a reinstall or an uninstall
  // finds the same item.
  env.record = loginItem.readInstall(env.dir);
  // A label passed in (the spike's unique one) wins; else the one an earlier
  // install recorded; else the default.
  var label = env.label || (env.record && env.record.system === env.system ? env.record.label : undefined);
  try {
    env.item = describeItem(env, label);
  } catch (error) {
    env.err("lahe " + name + ": " + error.message + "\n");
    return { done: 1 };
  }
  return { env: env };
}

function describeItem(env, label) {
  return loginItem.describe({
    system: env.system,
    label: label,
    home: env.home,
    uid: env.uid,
    user: (process.env.USERDOMAIN ? process.env.USERDOMAIN + "\\" : "") + (process.env.USERNAME || os.userInfo().username),
    configHome: process.env.XDG_CONFIG_HOME || null,
    node: env.node,
    entry: ENTRY,
    port: env.port,
    stateDir: env.dir
  });
}

// Why the helper stops here, for the helper log.
var INSTALLING = "a person ran install, and the login item starts a new one";
var UNINSTALLING = "a person ran uninstall";
var ROLLING_BACK = "the login item did not start the helper, so the install was undone";

// A busy computer can take this long to start a program, and giving up early
// undoes an install the person typed a password for.
var INSTALL_WAIT_MS = 120000;
var INSTALL_NOTICE_MS = 15000;

// After the unload the service manager ends the helper, by force if it must:
// launchd does that after 20 seconds, and a busy computer adds to it.
var UNLOADED_WAIT_MS = 60000;

/**
 * Stop this state folder's server, on whichever port it runs: two on one folder
 * write the same files, so the new one would refuse to start beside it.
 *
 * @param {boolean} unloaded the login item was just unloaded, so a server that
 *   does not answer is most likely ending: it is waited for
 * @returns {Promise<boolean>} false when something else is on the port
 */
async function stopOurHelper(env, why, unloaded) {
  var ends = Date.now() + UNLOADED_WAIT_MS;
  for (;;) {
    var found = await finding.findServer(env.dir, env.port, { startingMs: asking.LIMITS.startingMs });
    if (found.state === "other-folder" || found.state === "stranger") return false;
    var silent = found.state === "silent" || found.state === "starting" ? found : null;
    if (!silent) {
      var stopped = await stopping.stopServer(env.dir, why);
      if (stopped.state === "failed") throw new Error(stopped.why);
      if (stopped.state === "silent") silent = stopped;
      else if (found.state === "none") return true;
      else if (stopped.state === "not-ours") throw new Error("refusing to stop an unverified pid from service.json");
      else if (stopped.state === "stopped") return true;
      else return (await finding.lookOnce(env.dir, env.port)).state === "none";
    }
    if (!unloaded || Date.now() >= ends) throw new Error(finding.whyUnusable(env.dir, silent.port || env.port, silent));
  }
}

async function waitForInstalledHelper(env) {
  var started = Date.now();
  var deadline = started + (typeof env.waitMs === "number" ? env.waitMs : INSTALL_WAIT_MS);
  var noticeAt = started + (typeof env.noticeMs === "number" ? env.noticeMs : INSTALL_NOTICE_MS);
  var said = false;
  for (;;) {
    var seen = await finding.lookOnce(env.dir, env.port);
    // Up, and done starting: service.json names this same helper, so a later
    // command can stop it by its pid.
    if (seen.state === "ours" && seen.health.always_on === true && finding.isOnRecord(env.dir, env.port, seen.health)) return true;
    if (!said && Date.now() >= noticeAt) {
      env.out("lahe install: still waiting for the helper to start. A busy computer can take a minute or two.\n");
      said = true;
    }
    if (Date.now() >= deadline) return false;
    await new Promise(function (resolve) { setTimeout(resolve, 100); });
  }
}

/** Is there a login item of this state folder, which runs its helper? */
function hasLoginItem(env) {
  return !!env.record || fs.existsSync(env.item.path);
}

/**
 * The port this state folder's server runs on, or null for none. One that does
 * not answer counts when a login item runs it: the service manager can end it,
 * which makes a new install the way out of a server that is stuck. Without a
 * login item nothing here may stop it, so this throws before anything is
 * changed. So it does when the port is somebody else's.
 */
async function portOfOurs(env) {
  var found = await finding.findServer(env.dir, env.port, { startingMs: asking.LIMITS.startingMs });
  if (found.state === "ours") return env.port;
  if (found.state === "silent" || found.state === "starting") {
    if (hasLoginItem(env)) return env.port;
    throw new Error(finding.whyUnusable(env.dir, env.port, found));
  }
  if (found.state !== "none") throw new Error(notOurs(env));
  var elsewhere = await ensure.ourServerElsewhere(env.dir, env.port);
  if (elsewhere && !elsewhere.answers && !hasLoginItem(env)) throw new Error(elsewhere.why);
  return elsewhere ? elsewhere.port : null;
}

function notOurs(env) {
  return "something on " + protocol.DEFAULT_HOST + ":" + env.port +
    " is not this state folder's helper. Stop it, or install with --port <n>.";
}

/** The end of a rolled-back install: the server is left as it was found. */
async function afterRollback(env, wasOn, rootLeft) {
  if (rootLeft.length) {
    env.err("lahe install: still in place, because removing it failed: " + rootLeft.join(", ") + ". Run `lahe uninstall` to try again.\n");
  }
  if (wasOn === null) {
    if (!rootLeft.length) env.err("lahe install: nothing is left installed. `lahe review` starts the helper on demand, as before.\n");
    return;
  }
  if (!rootLeft.length) env.err("lahe install: nothing is left installed.\n");
  var ensured = await ensure.ensureServer(env.dir, wasOn);
  env.err(
    ensured.state === "failed"
      ? "lahe install: the helper could not be started on demand (" + ensured.why + "). `lahe review` starts it when it is next needed.\n"
      : "lahe install: the helper is running on demand again, as it does without a login item.\n"
  );
}

function removeFile(file) {
  try { fs.unlinkSync(file); } catch (err) { if (err.code !== "ENOENT") throw err; }
}

/** Unload the login item and remove its file. Failures to unload are said, not fatal. */
async function removeItem(env, item, why) {
  // Before the unload: the service manager stops the helper this item runs.
  asking.note(env.dir, "unloading the login item, which stops the helper it runs: " + asking.caller() + " asked, because " + why);
  var unloaded = await loginItem.runCommands(item.unload, env.runner);
  removeFile(item.path);
  if (env.system === "linux") await loginItem.runCommands([["systemctl", "--user", "daemon-reload"]], env.runner);
  return unloaded;
}

// ---------------------------------------------------------------------------
// The macOS admin steps: --port-80 and --lahe-names
// ---------------------------------------------------------------------------

/** "<command> (pid N)" for whatever listens on loopback port 80, or null. */
function defaultPortHolder() {
  return new Promise(function (resolve) {
    var socket = net.connect({ host: "127.0.0.1", port: 80 });
    socket.setTimeout(1000);
    socket.once("connect", function () {
      socket.destroy();
      var name = "a program";
      try {
        var out = childProcess.execFileSync("lsof", ["-nP", "-iTCP:80", "-sTCP:LISTEN", "-Fpc"], { encoding: "utf8" });
        var pid = /^p(\d+)$/m.exec(out);
        var command = /^c(.+)$/m.exec(out);
        if (command) name = command[1] + (pid ? " (pid " + pid[1] + ")" : "");
      } catch (err) { /* another account's program: lsof cannot name it */ }
      resolve(name);
    });
    socket.once("error", function () { resolve(null); });
    socket.once("timeout", function () { socket.destroy(); resolve(null); });
  });
}

/** Write the step's files into a fresh private folder, and run its one sudo call. */
async function rootStep(env, script, port) {
  env.out("lahe install: your admin password sets this up (one sudo call).\n");
  return loginItem.runCommands([loginItem.rootCommand(script, port)], env.runner);
}

/**
 * The two options, as install.json records them. A flag runs its step; with
 * no flag, what an earlier install set up is kept as it was.
 */
async function adminSteps(env) {
  var before = env.record || {};
  var out = {
    port_80: before.port_80 === true,
    forward_rule: before.port_80 === true ? before.forward_rule || loginItem.FORWARD_RULE_PATH : null,
    port_80_reason: before.port_80_reason || null,
    lahe_names: before.lahe_names === true,
    resolver: before.lahe_names === true ? before.resolver || loginItem.RESOLVER_PATH : null,
    name_server_port: before.lahe_names === true ? before.name_server_port || env.nameServerPort : null
  };
  if (env.port80) {
    // With Lahe's own forward in place, port 80 answers because it reaches the
    // helper; that is not another program holding it.
    var holder = before.port_80 === true ? null : await env.portHolder();
    if (holder) {
      out.port_80 = false;
      out.forward_rule = null;
      out.port_80_reason = "port 80 is held by " + holder;
      env.out(
        "lahe install: port-free addresses skipped: " + out.port_80_reason + ". Addresses keep :" + env.pagesPort + ".\n"
      );
    } else {
      var forward = await rootStep(env, "installForward", env.pagesPort);
      out.port_80 = forward.ok;
      out.forward_rule = forward.ok ? loginItem.FORWARD_RULE_PATH : null;
      out.port_80_reason = forward.ok ? null : "the admin step failed";
      if (forward.ok) env.out("lahe install: port 80 forwards to " + env.pagesPort + " on this computer, reloaded at boot.\n");
      else env.err("lahe install: port-free addresses were not set up (" + forward.failed + ").\n");
    }
  }
  if (env.laheNames) {
    var resolver = await rootStep(env, "installResolver", env.nameServerPort);
    out.lahe_names = resolver.ok;
    out.resolver = resolver.ok ? loginItem.RESOLVER_PATH : null;
    out.name_server_port = resolver.ok ? env.nameServerPort : null;
    if (resolver.ok) env.out("lahe install: .lahe lookups on this Mac go to the helper's name server.\n");
    else env.err("lahe install: .lahe was not set up (" + resolver.failed + ").\n");
  }
  return out;
}

/**
 * Linux and Windows: the options are steps a person does by hand
 * (docs/INSTALL.md). Install records them, so the helper starts its name
 * server and runs the same checks it runs on macOS, and runs no sudo itself.
 * A step not done yet simply fails the check, and addresses keep :1483 and
 * .lahe.localhost.
 */
function handSteps(env) {
  var before = env.record || {};
  var port80 = env.port80 || before.port_80 === true;
  var names = env.laheNames || before.lahe_names === true;
  if (env.port80 || env.laheNames) {
    env.out(
      "lahe install: on " + (env.system === "linux" ? "Linux" : "Windows") + " " +
        [env.port80 ? "the port 80 forward" : null, env.laheNames ? ".lahe" : null].filter(Boolean).join(" and ") +
        " is set up by hand: follow docs/INSTALL.md. The helper checks it at start and every five minutes,\n" +
        "  and uses it only once the check passes.\n"
    );
  }
  return {
    by_hand: port80 || names,
    port_80: port80,
    forward_rule: null,
    port_80_reason: null,
    lahe_names: names,
    resolver: names ? loginItem.LINUX_RESOLVER_PATH : null,
    name_server_port: names ? env.nameServerPort : null
  };
}

/** Does anything accept a connection on this loopback port? */
function portAnswers(port) {
  return new Promise(function (resolve) {
    var socket = net.connect({ host: "127.0.0.1", port: port });
    socket.setTimeout(1000);
    socket.once("connect", function () { socket.destroy(); resolve(true); });
    socket.once("error", function () { resolve(false); });
    socket.once("timeout", function () { socket.destroy(); resolve(false); });
  });
}

function readOrNull(file) {
  try { return fs.readFileSync(file, "utf8"); } catch (err) { return null; }
}

/** Remove the admin steps' files that carry Lahe's marker; say which were left. */
async function removeAdminSteps(env, only) {
  var pick = only || { resolver: true, forward: true };
  var p = env.rootPaths;
  var resolver = pick.resolver ? readOrNull(p.resolver) : null;
  var forwardFiles = (pick.forward ? [p.rule, p.daemon] : []).map(function (file) { return { file: file, text: readOrNull(file) }; });
  var leftAlone = [{ file: p.resolver, text: resolver }].concat(forwardFiles).filter(function (f) {
    return f.text !== null && !loginItem.hasMarker(f.text);
  });
  var steps = [];
  if (resolver !== null && loginItem.hasMarker(resolver)) steps.push("removeResolver");
  if (forwardFiles.some(function (f) { return f.text !== null && loginItem.hasMarker(f.text); })) steps.push("removeForward");
  leftAlone.forEach(function (f) {
    env.out("lahe uninstall: " + f.file + " was not written by Lahe; left alone.\n");
  });
  var failed = [];
  for (var i = 0; i < steps.length; i += 1) {
    var what = steps[i] === "removeResolver" ? "the .lahe setup" : "the port 80 forward";
    env.out("lahe uninstall: your admin password removes Lahe's " + (steps[i] === "removeResolver" ? ".lahe setup" : "port 80 forward") + ".\n");
    var done = await loginItem.runCommands([loginItem.rootCommand(steps[i])], env.runner);
    if (!done.ok) {
      failed.push(what);
      env.err("lahe uninstall: that admin step failed (" + done.failed + ").\n");
    }
  }
  if (steps.length > failed.length) env.out("  .lahe.localhost addresses keep working whenever the helper runs.\n");
  return failed;
}

// ---------------------------------------------------------------------------
// The menu bar icon (macOS)
// ---------------------------------------------------------------------------

var ICON_QUESTION = "Add the Lahe icon to the menu bar? It shows what is waiting on you. [y/N] ";
var ICON_HOW = "lahe install: no menu bar icon. `lahe install --menu-bar` adds it later.\n";

function defaultAsk(question) {
  return new Promise(function (resolve) {
    var prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    prompt.question(question, function (answer) {
      prompt.close();
      resolve(answer);
    });
  });
}

/** The menubar module's options for this run; the clone is install.json's. */
function menubarOptions(env, record) {
  return {
    clone: record && record.clone ? record.clone : env.clone,
    stateDir: env.dir,
    home: env.home,
    uid: env.uid,
    label: env.menubarLabel,
    runner: env.runner,
    arch: env.arch
  };
}

/**
 * An install already in place, and all this run asks for is the icon: add
 * only the icon. A stopped helper is not "in place": the whole install runs,
 * which is what brings it back.
 */
function iconOnly(env) {
  var record = env.record;
  return env.system === "macos" && env.menuBar === true && !!record && record.system === "macos" &&
    (!env.portGiven || record.port === env.port) && !env.port80 && !env.laheNames &&
    fs.existsSync(env.item.path) && !loginItem.readStopMarker(env.dir);
}

/** Build and load the icon; say what happened. True when it is installed. */
async function addIcon(env) {
  var record = loginItem.readInstall(env.dir);
  var result = await menubar.installApp(menubarOptions(env, record));
  if (!result.ok) {
    env.err(
      "lahe install: no menu bar icon: " + result.message +
        (result.code === menubar.FAILED.NO_TOOLS ? "" : " Its log is " + path.join(env.dir, menubar.LOG_FILE) + ".") +
        "\n  The rest of Lahe is installed and works without the icon.\n"
    );
    return false;
  }
  env.out(
    [
      "lahe install: the Lahe icon is in the menu bar, and starts at login.",
      "  app         " + result.app,
      "  login item  " + result.item.path,
      "  Hide it from its menu; `lahe menubar show` brings it back. The helper rebuilds it when its source changes.",
      ""
    ].join("\n")
  );
  if (!result.loaded.ok) env.err("lahe install: launchd did not start the icon yet (" + result.loaded.failed + "). It starts at the next login.\n");
  return true;
}

/**
 * The icon's part of a whole install, after the helper is up. A flag answers;
 * with none, an icon already installed is kept as it is, and otherwise a
 * person at a terminal is asked once.
 */
async function iconStep(env) {
  if (env.system !== "macos") return;
  var installed = !!(env.record && env.record.menubar);
  if (env.menuBar === false) {
    if (installed) {
      await menubar.removeApp(menubarOptions(env, env.record));
      env.out("lahe install: the menu bar icon is removed.\n");
    }
    return;
  }
  if (env.menuBar === undefined) {
    // Kept without a rebuild or a restart: a hidden icon stays hidden (R17).
    if (installed) return;
    if (!env.canAsk) {
      env.out(ICON_HOW);
      return;
    }
    var answer = await env.ask(ICON_QUESTION);
    if (!/^\s*y(es)?\s*$/i.test(String(answer || ""))) {
      env.out(ICON_HOW);
      return;
    }
  }
  await addIcon(env);
}

// ---------------------------------------------------------------------------
// lahe install
// ---------------------------------------------------------------------------

async function run(argv, deps) {
  var start = environment(argv, deps, "install");
  if (start.done !== undefined) return start.done;
  var env = start.env;
  var item = env.item;

  if (env.menuBar === true && env.system !== "macos") {
    env.out("lahe install: the menu bar icon is macOS only; installing the rest.\n");
  }
  if (iconOnly(env)) return (await addIcon(env)) ? protocol.CLI_EXIT.OK : 1;

  if (env.system === "linux") {
    var bus = await loginItem.runCommands([["systemctl", "--user", "show-environment"]], env.runner);
    if (!bus.ok) {
      env.err(
        "lahe install: this machine has no user systemd to start the helper at login (" + bus.failed + ").\n" +
          "Nothing was installed. `lahe review` starts the helper on demand, as before.\n"
      );
      return 1;
    }
  }

  var users = (env.users || defaultUsers)(env.platform);
  if (users.length > 1) {
    env.out(
      "lahe install: note, " + users.length + " people have accounts on this computer. With the helper always on,\n" +
        "  other accounts can reach its pages on this computer. Each page carries its review's key, so another\n" +
        "  account can open the pages and read and write every review, and what it writes reaches your agent.\n" +
        "  Websites cannot do this.\n"
    );
  }

  // Asked before anything is unloaded, so a rollback knows what to put back.
  var wasOn;
  try {
    wasOn = await portOfOurs(env);
  } catch (error) {
    env.err("lahe install: " + error.message + "\n");
    return 1;
  }

  // Again on purpose: replace the item rather than add a second one.
  var unloaded = hasLoginItem(env);
  if (unloaded) await removeItem(env, item, INSTALLING);
  try {
    if (!(await stopOurHelper(env, INSTALLING, unloaded))) {
      env.err("lahe install: " + notOurs(env) + "\n");
      return 1;
    }
  } catch (error) {
    env.err("lahe install: " + error.message + "\n");
    return 1;
  }

  // The admin steps before the login item loads, so the helper it starts
  // already finds them in install.json.
  var admin = env.system === "macos" ? await adminSteps(env) : handSteps(env);

  var record = {
    system: env.system,
    label: item.label,
    login_item: item.path,
    node: env.node,
    clone: env.clone,
    entry: ENTRY,
    port: env.port,
    state_dir: env.dir,
    pages_port: env.pagesPort,
    lahe_names: admin ? admin.lahe_names : false,
    resolver: admin ? admin.resolver : null,
    name_server_port: admin ? admin.name_server_port : null,
    port_80: admin ? admin.port_80 : false,
    forward_rule: admin ? admin.forward_rule : null,
    port_80_reason: admin ? admin.port_80_reason : null,
    by_hand: admin ? admin.by_hand === true : false,
    installed_at: new Date().toISOString()
  };
  // An icon already installed stays recorded; iconStep decides what happens to it.
  if (env.system === "macos" && env.record && env.record.menubar) record.menubar = env.record.menubar;
  // install.json first: the helper reads it as it starts, to say in
  // service.json that a login item runs it.
  loginItem.writeInstall(env.dir, record);
  // A person running install is one of the ways a stopped Lahe starts again.
  loginItem.clearStopMarker(env.dir);
  loginItem.writeItem(item);
  var loaded = await loginItem.loadItem(item, { runner: env.runner, wait: env.wait });
  var up = loaded.ok && (await waitForInstalledHelper(env));
  if (!up) {
    var blocked = (await portAnswers(env.pagesPort)) ? " The pages port " + env.pagesPort + " is taken by another program, so the helper could not start." : "";
    env.err(
      "lahe install: the login item did not start the helper" +
        (loaded.failed ? " (" + loaded.failed + ")" : "") + "." + blocked +
        " Its log is " + path.join(env.dir, loginItem.LOG_FILE) + ".\n"
    );
    await removeItem(env, item, ROLLING_BACK);
    removeFile(loginItem.installPath(env.dir));
    // What this run set up as root comes out too, through the same
    // marker-guarded removal uninstall uses.
    var rootLeft = env.system === "macos"
      ? await removeAdminSteps(env, { resolver: !!(admin && env.laheNames && admin.lahe_names), forward: !!(admin && env.port80 && admin.port_80) })
      : [];
    await afterRollback(env, wasOn, rootLeft);
    return 1;
  }

  env.out(
    [
      "lahe install: the helper now starts at login and restarts if it stops.",
      "  login item  " + item.path,
      "  node        " + env.node,
      "  clone       " + env.clone,
      "  port        " + env.port,
      "  state       " + env.dir,
      "  The login item runs this Node and this clone. If either moves or is removed, run `lahe install` again.",
      "  Remove it with `lahe uninstall`.",
      ""
    ].join("\n")
  );
  await iconStep(env);
  return protocol.CLI_EXIT.OK;
}

// ---------------------------------------------------------------------------
// lahe uninstall
// ---------------------------------------------------------------------------

async function runUninstall(argv, deps) {
  var start = environment(argv, deps, "uninstall");
  if (start.done !== undefined) return start.done;
  var env = start.env;
  var record = env.record;
  var item = env.item;

  if (env.system === "macos") await removeAdminSteps(env);
  if (record && record.by_hand) {
    var undo = [record.port_80 ? "the port 80 forward" : null, record.lahe_names ? "the .lahe setup" : null].filter(Boolean);
    if (undo.length) env.out("lahe uninstall: undo " + undo.join(" and ") + " by hand, as docs/INSTALL.md describes.\n");
  }
  var iconRemoved = false;
  if (env.system === "macos") {
    var options = menubarOptions(env, record);
    if ((record && record.menubar) || fs.existsSync(menubar.describeApp({ home: env.home, uid: env.uid, label: env.menubarLabel, stateDir: env.dir }).path)) {
      await menubar.removeApp(options);
      iconRemoved = true;
      env.out("lahe uninstall: the menu bar icon is removed.\n");
    }
  }
  // With no login item, nothing reads the hold any more.
  loginItem.clearStopMarker(env.dir);
  if (!record && !fs.existsSync(item.path)) {
    if (!iconRemoved) env.out("lahe uninstall: nothing to uninstall for " + env.dir + ".\n");
    return protocol.CLI_EXIT.OK;
  }
  var unloaded = await removeItem(env, item, UNINSTALLING);
  try {
    // Ending the task need not end node on Windows; stop it by its verified pid.
    await stopOurHelper(env, UNINSTALLING, true);
  } catch (error) {
    env.err("lahe uninstall: " + error.message + "\n");
  }
  removeFile(loginItem.installPath(env.dir));
  env.out(
    "lahe uninstall: the helper no longer starts at login. `lahe review` starts it on demand, as before.\n" +
      (unloaded.ok ? "" : "  (the service manager said: " + unloaded.failed + ")\n")
  );
  return protocol.CLI_EXIT.OK;
}

module.exports = {
  USAGE: USAGE,
  INSTALL_WAIT_MS: INSTALL_WAIT_MS,
  interactiveUsers: interactiveUsers,
  run: run,
  uninstall: { run: runUninstall }
};
