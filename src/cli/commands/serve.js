/*
 * read-when: Changing lahe serve, or when the helper will not start or restart, or reports its port busy.
 */

// `lahe serve`: run the helper until something stops it.
//
// Owner: 1A.
//
//   lahe serve [--port <n>] [--state-dir <path>] [--review <id>]... [--origin <origin>]...
//
// `lahe serve` runs the helper in the foreground. `lahe serve --restart` stops
// the running helper, starts the new one detached and returns once it answers.
//
// SERVE IS IDEMPOTENT. `add` (3B) starts the helper when it is not already up,
// which is what makes the install one command rather than two, so a second
// `serve` against a port a helper is already answering on reports that and exits
// 0 rather than dying on EADDRINUSE. A port answering with something that is NOT
// a lahe helper is a different thing entirely and exits non-zero, because
// silently doing nothing there would leave the reviewer waiting on a helper that
// never arrives.
//
// Node-only.

"use strict";

var childProcess = require("node:child_process");
var path = require("node:path");
var protocol = require("../../shared/protocol.js");
var service = require("../../service/index.js");
var sourceStamp = require("../../service/source_stamp.js");
var stateDirModule = require("../../service/state_dir.js");
var reviewsModule = require("../../service/reviews.js");
var askHelper = require("../ask_helper.js");
var sessionCommand = require("./session.js");
var loginItem = require("../../service/login_item.js");
var selfStop = require("../../service/self_stop.js");

var BIN = path.join(__dirname, "..", "..", "..", "bin", "lahe.js");
var RESTART_WAIT_MS = 15000;
// The signals that stop the helper, and the exit code when one ends it at once.
var STOP_SIGNALS = { SIGTERM: 143, SIGINT: 130, SIGHUP: 129 };

var USAGE = [
  "usage: lahe serve [--restart] [--always-on] [--port <n>] [--state-dir <path>] [--review <id>] [--origin <origin>]",
  "",
  "  --restart    replace a helper that is already answering on the port, even when somebody has a",
  "               review page open on it. This is the deliberate override: every other command leaves",
  "               a helper with a live reviewer alone and tells you to run this when they are done.",
  "",
  "  --always-on  never stop when quiet. The login item `lahe install` writes runs the helper this way;",
  "               it still stops if its state directory is removed.",
  "",
  "  --port       the port to bind on 127.0.0.1. Default " + protocol.DEFAULT_PORT + ", which is fixed on",
  "               purpose: the page has the port in its script tag and no way to learn a new one.",
  "  --state-dir  where the helper keeps its data. Default $LAHE_STATE_DIR, then",
  "               $XDG_STATE_HOME/lahe, then ~/.local/state/lahe. It must sit outside any checkout.",
  "  --review     a review id to open before the listener answers. Repeatable.",
  "  --origin     an origin to register on those reviews. Repeatable. One review may hold several,",
  "               which is how localhost and 127.0.0.1 stay one review."
].join("\n");

/**
 * @param {string[]} argv the arguments after the command name
 * @returns {{ok: true, options: object} | {ok: false, message: string}}
 */
function parseArgs(argv) {
  var list = argv || [];
  var options = { reviews: [], origins: [] };
  var index = 0;

  function takeValue(name, inline) {
    if (inline !== null) return inline;
    index += 1;
    var value = list[index];
    if (value === undefined) throw new Error(name + " takes a value");
    return value;
  }

  try {
    for (; index < list.length; index += 1) {
      var arg = list[index];
      var name = arg;
      var inline = null;
      var eq = arg.indexOf("=");
      if (arg.indexOf("--") === 0 && eq !== -1) {
        name = arg.slice(0, eq);
        inline = arg.slice(eq + 1);
      }

      if (name === "--help" || name === "-h") {
        return { ok: false, help: true, message: USAGE };
      }
      if (name === "--restart") {
        options.restart = true;
      } else if (name === "--always-on") {
        options.alwaysOn = true;
      } else if (name === "--port") {
        var port = Number(takeValue("--port", inline));
        if (!Number.isInteger(port) || port < 0 || port > 65535) {
          return { ok: false, message: "--port takes a port number" };
        }
        options.port = port;
      } else if (name === "--state-dir") {
        options.stateDir = takeValue("--state-dir", inline);
      } else if (name === "--review") {
        var id = takeValue("--review", inline);
        if (!protocol.isSafeId(id)) {
          return {
            ok: false,
            message:
              "--review takes a safe id, because a review id is a path component. The rule is " +
              String(protocol.SAFE_ID) +
              " and the value was " +
              JSON.stringify(id)
          };
        }
        options.reviews.push(id);
      } else if (name === "--origin") {
        options.origins.push(takeValue("--origin", inline));
      } else {
        return { ok: false, message: "unknown option " + arg + "\n\n" + USAGE };
      }
    }
  } catch (err) {
    return { ok: false, message: err.message + "\n\n" + USAGE };
  }
  return { ok: true, options: options };
}

function stateDirOf(options) {
  return options.stateDir
    ? stateDirModule.stateDir({ dir: options.stateDir, allowInsideCheckout: options.allowInsideCheckout })
    : stateDirModule.stateDir();
}

/**
 * Stop the helper answering on this port so this process can take its place.
 *
 * @returns {Promise<true|number>} true when the port is free (including when
 *   nothing was on it), otherwise the exit code to return
 */
async function replaceRunningHelper(options) {
  var port = options.port === undefined ? protocol.DEFAULT_PORT : options.port;
  var dir;
  try {
    dir = stateDirOf(options);
    if (!(await askHelper.findAnswering(dir, port))) return true;
  } catch (err) {
    process.stderr.write("lahe serve: " + err.message + "\n");
    return 1;
  }
  // Say what is about to be interrupted. The whole reason this flag exists is
  // that the other commands refuse to do this silently, so doing it silently
  // here would put the problem back.
  var holders = reviewsModule.readLiveHolders(dir, reviewsModule.LIVE_WINDOW_MS);
  if (holders.length > 0) {
    process.stdout.write("lahe serve: " + reviewsModule.liveReviewerSentence(holders, { forced: true }) + "\n");
  }
  try {
    var replaced = await sessionCommand.stopVerifiedHelper(dir, "a person ran it with --restart");
    if (!replaced) {
      process.stderr.write(
        "lahe serve: something is answering on " + protocol.DEFAULT_HOST + ":" + port +
          " that this state directory cannot identify as its own helper. Stop it yourself, then run serve again.\n"
      );
      return 1;
    }
  } catch (err) {
    process.stderr.write("lahe serve: " + err.message + "\n");
    return 1;
  }
  return true;
}

function installedHere(options) {
  var dir;
  try {
    dir = options.stateDir ? stateDirModule.stateDir({ dir: options.stateDir }) : stateDirModule.stateDir();
  } catch (err) {
    return null;
  }
  return loginItem.installedFor(dir, options.port === undefined ? protocol.DEFAULT_PORT : options.port);
}

/**
 * The stop line while the menu's Stop holds (stopped.json), or null. Checked
 * before anything is stopped or started, so `--restart` does not stop a
 * helper it then may not start. The login item's own start at login is the
 * one that goes ahead; service.serve applies the same rule as it starts.
 */
function stopHold(options) {
  var dir;
  try {
    dir = options.stateDir ? stateDirModule.stateDir({ dir: options.stateDir }) : stateDirModule.stateDir();
  } catch (err) {
    return null;
  }
  var marker = loginItem.readStopMarker(dir);
  if (!marker) return null;
  var record = loginItem.installedFor(dir, options.port === undefined ? protocol.DEFAULT_PORT : options.port);
  if (options.alwaysOn && loginItem.startedByLoginItem(record)) return null;
  return loginItem.stopMessage(marker);
}

async function serveInstalled(options, installed, deps) {
  var out = deps.stdout || function (text) { process.stdout.write(text); };
  var err = deps.stderr || function (text) { process.stderr.write(text); };
  var port = installed.port;
  if (!options.restart) {
    err(
      "lahe serve: the login item " + installed.label + " runs the helper on this port (lahe install).\n" +
        "  `lahe serve --restart` restarts it through the login item; `lahe uninstall` goes back to serving by hand.\n"
    );
    return 1;
  }
  var stopped = await replaceRunningHelper(options);
  if (stopped !== true) return stopped;
  try {
    await loginItem.startThroughItem(installed, function () {
      return service.probeHealth(protocol.DEFAULT_HOST, port);
    }, { runner: deps.runner });
  } catch (error) {
    err("lahe serve: " + error.message + "\n");
    return 1;
  }
  out("lahe serve: restarted through the login item " + installed.label + " on " + protocol.DEFAULT_HOST + ":" + port + ".\n");
  return 0;
}

/**
 * Start `lahe serve` with the same arguments, minus --restart, as a detached
 * process, and wait for it to answer.
 *
 * @returns {Promise<number>} the exit code
 */
async function startDetached(argv, options) {
  var port = options.port === undefined ? protocol.DEFAULT_PORT : options.port;
  var dir = stateDirOf(options);
  var child = childProcess.spawn(
    process.execPath,
    // By name, so `--restart=1` is dropped too: a child that still restarts
    // would find the port free and spawn another, without end.
    [BIN, "serve"].concat((argv || []).filter(function (arg) { return arg.split("=")[0] !== "--restart"; })),
    { detached: true, stdio: "ignore" }
  );
  // A start that fails (the port taken by something else, the pages port, the
  // stop hold) exits at once; say so then, not after the whole wait.
  var exited = null;
  child.on("exit", function (code, signal) { exited = signal || code; });
  child.unref();
  var deadline = Date.now() + RESTART_WAIT_MS;
  for (;;) {
    if (exited !== null) {
      process.stderr.write(
        "lahe serve: the new helper exited (" + exited + ") before it answered on " + protocol.DEFAULT_HOST + ":" + port +
          ". Run `lahe serve` yourself to see why.\n"
      );
      return 1;
    }
    var live = await service.probeHealth(protocol.DEFAULT_HOST, port, { timeoutMs: service.HEALTH_PROBE_TIMEOUT_MS });
    // Another state folder's helper can take the port before this child binds.
    // The child is stopped, or it would bind later, when nobody is waiting.
    if (live && selfStop.stateFolderMismatch(dir, live)) {
      child.kill("SIGTERM");
      process.stderr.write("lahe serve: " + selfStop.differentFolderSentence(protocol.DEFAULT_HOST, port, dir) + "\n");
      return 1;
    }
    if (live) {
      process.stdout.write(
        "lahe serve: restarted the helper on " + protocol.DEFAULT_HOST + ":" + port +
          ". It runs in the background; `lahe status` shows it.\n"
      );
      return 0;
    }
    if (Date.now() >= deadline) break;
    await new Promise(function (resolve) { setTimeout(resolve, 100); });
  }
  process.stderr.write(
    "lahe serve: the new helper did not answer on " + protocol.DEFAULT_HOST + ":" + port + " within " +
      RESTART_WAIT_MS / 1000 + " seconds. Run `lahe serve` yourself to see why.\n"
  );
  return 1;
}

/**
 * @param {string[]} argv the arguments after the command name
 * @param {{runner?: function, stdout?: function, stderr?: function}} [deps]
 *   the login item's command runner and output, for tests
 * @returns {Promise<number>} the process exit code
 */
async function run(argv, deps) {
  var parsed = parseArgs(argv);
  if (!parsed.ok) {
    process[parsed.help ? "stdout" : "stderr"].write(parsed.message + "\n");
    return parsed.help ? protocol.CLI_EXIT.OK : protocol.CLI_EXIT.BAD_USAGE;
  }

  var held = stopHold(parsed.options);
  if (held) {
    process.stderr.write("lahe serve: " + held + "\n");
    return 1;
  }

  // INSTALLED (lahe install): the login item owns this port. A helper bound by
  // hand beside it would hold the port while the service manager's restarts
  // fail on it, so serve by hand refuses, and --restart goes through the item.
  if (!parsed.options.alwaysOn) {
    var installed = installedHere(parsed.options);
    if (installed) return serveInstalled(parsed.options, installed, deps || {});
  }

  // --restart is the one path that replaces a helper a reviewer is using. It
  // happens BEFORE the bind, because the bind is what would fail with the port
  // still held. Everything else about serve is unchanged: without the flag a
  // port a helper already answers on is reported and left alone.
  if (parsed.options.restart) {
    var stopped = await replaceRunningHelper(parsed.options);
    if (stopped !== true) return stopped;
    // The new helper runs detached, like every other start, and the command
    // returns once it answers. Run in the foreground, it lived inside the shell
    // that ran the command, and went down with it: an agent's background shell
    // being stopped or reaped took every review page with it
    // (LAHE-serve-restart-foreground). --always-on stays in the foreground: a
    // service manager runs that one and watches the process it started.
    if (!parsed.options.alwaysOn) return startDetached(argv, parsed.options);
  }

  var helper;
  // The helper can stop itself (src/service/self_stop.js). It has closed its
  // listener by the time this is called, so the command just returns.
  var selfStopped = null;
  var onSelfStop = new Promise(function (resolve) { selfStopped = resolve; });
  try {
    helper = await service.serve(Object.assign({}, parsed.options, {
      onSelfStop: function () { selfStopped(0); }
    }));
  } catch (err) {
    if (err && typeof err.pagesPort === "number") {
      // The pages port, not the API port: say which one, so nobody goes
      // looking for what holds the API port.
      process.stderr.write(
        "lahe serve: " + err.message + ". Free port " + err.pagesPort + ", or set " +
          protocol.PAGES.PORT_ENV + " to another port.\n"
      );
      return 1;
    }
    if (err && err.code === "EADDRINUSE") {
      var port = parsed.options.port === undefined ? protocol.DEFAULT_PORT : parsed.options.port;
      var already;
      try {
        already = await askHelper.findAnswering(stateDirOf(parsed.options), port);
      } catch (silent) {
        process.stderr.write("lahe serve: " + silent.message + "\n");
        return 1;
      }
      if (already) {
        process.stdout.write(
          "lahe serve: a helper is already answering on " +
            protocol.DEFAULT_HOST +
            ":" +
            port +
            " (api " +
            already.api +
            "). Nothing to do.\n"
        );
        // Say it, do not act on it. `serve` starts the helper; deciding to
        // replace a shared one belongs to the commands that are about to use it
        // (`lahe review` and `lahe session`), which do it with the reviewer told
        // why. Staying quiet here is how a two-day-old helper goes unnoticed.
        if (sourceStamp.helperPredatesSource(already.started_at).stale) {
          process.stdout.write(
            "  " + sourceStamp.reasonSentence(".") + "\n" +
              "  The next `lahe review` replaces it and says so, unless somebody has a review page open on\n" +
              "  it, in which case it is left alone and `lahe serve --restart` is how you replace it anyway.\n"
          );
        }
        return 0;
      }
      process.stderr.write(
        "lahe serve: port " +
          port +
          " is taken by something that is not a lahe helper. Free it, or run with --port <n> and put that port on the script tag.\n"
      );
      return 1;
    }
    process.stderr.write("lahe serve: " + (err && err.message ? err.message : String(err)) + "\n");
    return 1;
  }

  // Nothing left to do here. The listener keeps the event loop alive. Each of
  // these signals closes it politely and a kill -9 does not, and the log
  // survives either.
  return new Promise(function (resolve) {
    var stopping = false;
    Object.keys(STOP_SIGNALS).forEach(function (signal) {
      process.on(signal, function () {
        if (!stopping) {
          stopping = true;
          helper.close().then(function () { resolve(0); }, function () { resolve(1); });
          return;
        }
        // Whoever asks twice does not want to wait. A terminal that closes says
        // SIGHUP more than once by itself, so that one is not somebody asking.
        if (signal !== "SIGHUP") process.exit(STOP_SIGNALS[signal]);
      });
    });
    onSelfStop.then(resolve);
  });
}

module.exports = { USAGE: USAGE, parseArgs: parseArgs, run: run };
