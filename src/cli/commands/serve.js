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

var protocol = require("../../shared/protocol.js");
var service = require("../../service/index.js");
var sourceStamp = require("../../service/source_stamp.js");
var stateDirModule = require("../../service/state_dir.js");
var reviewsModule = require("../../service/reviews.js");
var loginItem = require("../../service/login_item.js");
var asking = require("../server/ask-server.ts");
var command = require("../server/command.ts");
var ensure = require("../server/ensure-server.ts");
var finding = require("../server/find-server.ts");
var helperLog = require("../../server/store/helper-log.ts");
var stopping = require("../server/stop-server.ts");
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

function portOf(options) {
  return options.port === undefined ? protocol.DEFAULT_PORT : options.port;
}

var UNIDENTIFIED = " that this state directory cannot identify as its own helper. Stop it yourself, then run serve again.";

/**
 * Say what is about to be interrupted. The whole reason --restart exists is
 * that the other commands refuse to do this silently, so doing it silently
 * here would put the problem back.
 */
function sayWhoIsInterrupted(dir, out) {
  var holders = reviewsModule.readLiveHolders(dir, reviewsModule.LIVE_WINDOW_MS);
  if (holders.length > 0) out("lahe serve: " + reviewsModule.liveReviewerSentence(holders, { forced: true }) + "\n");
}

/** --restart: replace the server on this port, whoever has a page open on it, or start one. */
async function restart(options, installed, streams, runner) {
  var port = portOf(options);
  var at = protocol.DEFAULT_HOST + ":" + port;
  var because = "a person ran it with --restart";
  var dir;
  try {
    dir = stateDirOf(options);
  } catch (err) {
    streams.err("lahe serve: " + err.message + "\n");
    return 1;
  }
  var found = await finding.findServer(dir, port, { startingMs: asking.LIMITS.startingMs });
  if (found.state === "ours") sayWhoIsInterrupted(dir, streams.out);

  // A service manager runs --always-on and watches the process it started, so
  // that one goes on in this process. Every other start is detached: run in the
  // foreground it lived inside the shell that ran the command, and an agent's
  // shell being reaped took every review page with it.
  if (options.alwaysOn) {
    var stopped = found.state === "ours" ? await stopping.stopServer(dir, because) : found;
    if (stopped.state === "stopped" || found.state === "none") return null;
    streams.err("lahe serve: " + (
      found.state !== "ours" ? finding.whyUnusable(dir, port, found)
        : stopped.state === "silent" ? finding.whyUnusable(dir, port, stopped)
          : stopped.state === "failed" ? stopped.why
            : stopped.state === "not-ours" ? "refusing to stop an unverified pid from service.json"
              : "something is answering on " + at + UNIDENTIFIED
    ) + "\n");
    return 1;
  }

  var how = {
    found: found,
    runner: runner,
    serveArgs: options.reviews.reduce(function (args, id) { return args.concat("--review", id); }, [])
      .concat(options.origins.reduce(function (args, origin) { return args.concat("--origin", origin); }, []))
  };
  var ensured = found.state === "ours"
    ? await ensure.replaceServer(dir, port, found.health, because, how)
    : await ensure.ensureServer(dir, port, how);
  if (ensured.state === "failed") {
    streams.err("lahe serve: " + (ensured.because === "unidentified" ? "something is answering on " + at + UNIDENTIFIED : ensured.why) + "\n");
    return 1;
  }
  streams.out(
    installed
      ? "lahe serve: restarted through the login item " + installed.label + " on " + at + ".\n"
      : "lahe serve: restarted the helper on " + at + ". It runs in the background; `lahe status` shows it.\n"
  );
  return 0;
}

function installedHere(options) {
  var found = command.stateDirFrom(options.stateDir);
  return found.ok ? loginItem.installedFor(found.dir, portOf(options)) : null;
}

/**
 * The stop line while the menu's Stop holds (stopped.json), or null. Checked
 * before anything is stopped or started, so `--restart` does not stop a
 * helper it then may not start. The login item's own start at login is the
 * one that goes ahead; service.serve applies the same rule as it starts.
 */
function stopHold(options) {
  var found = command.stateDirFrom(options.stateDir);
  var marker = found.ok ? loginItem.readStopMarker(found.dir) : null;
  if (!marker) return null;
  if (options.alwaysOn && loginItem.startedByLoginItem(installedHere(options))) return null;
  return loginItem.stopMessage(marker);
}

/** The port is taken: a server that is there already is no failure. */
async function whoHasThePort(options, streams) {
  var port = portOf(options);
  var dir = stateDirOf(options);
  var found = await finding.findServer(dir, port, { startingMs: asking.LIMITS.startingMs });
  if (found.state === "silent" || found.state === "starting") {
    streams.err("lahe serve: " + finding.whyUnusable(dir, port, found) + "\n");
    return 1;
  }
  if (found.state === "ours" || found.state === "other-folder") {
    streams.out(
      "lahe serve: a helper is already answering on " + protocol.DEFAULT_HOST + ":" + port +
        " (api " + helperLog.visible(found.health.api) + "). Nothing to do.\n"
    );
    // Say it, do not act on it. `serve` starts the helper; deciding to
    // replace a shared one belongs to the commands that are about to use it
    // (`lahe review` and `lahe session`), which do it with the reviewer told
    // why. Staying quiet here is how a two-day-old helper goes unnoticed.
    if (sourceStamp.helperPredatesSource(found.health.started_at).stale) {
      streams.out(
        "  " + sourceStamp.reasonSentence(".") + "\n" +
          "  The next `lahe review` replaces it and says so, unless somebody has a review page open on\n" +
          "  it, in which case it is left alone and `lahe serve --restart` is how you replace it anyway.\n"
      );
    }
    return 0;
  }
  streams.err(
    "lahe serve: port " + port + " is taken by something that is not a lahe helper. Free it, or run with --port <n> and put that port on the script tag.\n"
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
  var streams = command.streamsOf(deps);
  var parsed = parseArgs(argv);
  if (!parsed.ok) {
    streams[parsed.help ? "out" : "err"](parsed.message + "\n");
    return parsed.help ? protocol.CLI_EXIT.OK : protocol.CLI_EXIT.BAD_USAGE;
  }

  var held = stopHold(parsed.options);
  if (held) {
    streams.err("lahe serve: " + held + "\n");
    return 1;
  }

  // INSTALLED (lahe install): the login item owns this port. A helper bound by
  // hand beside it would hold the port while the service manager's restarts
  // fail on it, so serve by hand refuses, and --restart goes through the item.
  var installed = parsed.options.alwaysOn ? null : installedHere(parsed.options);
  if (installed && !parsed.options.restart) {
    streams.err(
      "lahe serve: the login item " + installed.label + " runs the helper on this port (lahe install).\n" +
        "  `lahe serve --restart` restarts it through the login item; `lahe uninstall` goes back to serving by hand.\n"
    );
    return 1;
  }
  if (parsed.options.restart) {
    var restarted = await restart(parsed.options, installed, streams, deps && deps.runner);
    if (restarted !== null) return restarted;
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
      streams.err(
        "lahe serve: " + err.message + ". Free port " + err.pagesPort + ", or set " +
          protocol.PAGES.PORT_ENV + " to another port.\n"
      );
      return 1;
    }
    if (err && err.code === "EADDRINUSE") {
      return whoHasThePort(parsed.options, streams);
    }
    streams.err("lahe serve: " + (err && err.message ? err.message : String(err)) + "\n");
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
