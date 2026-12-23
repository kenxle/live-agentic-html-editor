/*
 * read-when: Changing how a lahe command sends the running helper a request and retries it, or when a command says the helper did not confirm something.
 */

// How a command asks the running helper for something.
//
// One request that fails says nothing about the helper: the connection can be
// dropped, or the machine can be too busy to answer in time. So a request is
// tried again, each try on its own new connection with its own time limit, and
// every failed try is written to the helper log with its reason. What a command
// does when no try is answered is the command's decision, and stopping the
// helper is never it.
//
// ONLY REPEATABLE REQUESTS GO THROUGH HERE. A try that timed out may still have
// been carried out, so the same request may be done twice.
//
// Node-only.

"use strict";

var http = require("node:http");
var path = require("node:path");

var protocol = require("../shared/protocol.js");
var logModule = require("../service/log.js");
var reviewsModule = require("../service/reviews.js");

// A background caller allows a command a minute, and `lahe review` can make up
// to three of these in a row, so three totals stay well under that. The total
// decides whether another try may start. A try that has started always gets its
// full time: cutting the last one short on a busy machine drops an answer that
// was on its way, and logs a timeout in place of the real reason.
//
// A helper that says it is starting does answer, so a command that needs it
// waits longer for that: reading every review takes a slow machine a minute.
//
// The one place these are set: read at each ask, so a test can shorten them.
var LIMITS = { tryMs: 4000, totalMs: 12000, startingMs: 120000 };
var FIRST_PAUSE_MS = 250;
var MAX_PAUSE_MS = 2000;
// The helper looks on disk for a review it does not hold at most once per
// RESCAN_INTERVAL_MS, so asking again sooner gets the same "unknown".
var UNKNOWN_REVIEW_PAUSE_MS = reviewsModule.RESCAN_INTERVAL_MS + 100;

/** Nothing is listening on the port, so there is no helper there at all. */
var NOBODY_LISTENING = "ECONNREFUSED";
var TIMED_OUT = "TIMEOUT";
var STILL_STARTING = "it is still starting";

/** Which command this is, for the helper log. Never its arguments: they hold paths. */
function caller(session) {
  var entry = path.basename(String(process.argv[1] || "")) === "lahe.js";
  var command = entry && /^[a-z]+$/.test(String(process.argv[2])) ? " " + process.argv[2] : "";
  return "`lahe" + command + "` (pid " + process.pid + (session ? ", agent session " + session : "") + ")";
}

function note(dir, line) {
  try {
    logModule.createEventLog({ dir: dir }).helperLog(line);
  } catch (err) { /* the log is for finding causes; the command goes on */ }
}

/** One request on its own connection: {status, body}, or {error: <code>}. */
function askOnce(spec, timeoutMs) {
  return new Promise(function (resolve) {
    var timer = null;
    function finish(answer) {
      clearTimeout(timer);
      resolve(answer);
    }
    var route = protocol.route(spec.route);
    var payload = spec.body === undefined ? null : Buffer.from(JSON.stringify(spec.body));
    var headers = Object.assign({}, spec.headers);
    headers[protocol.HEADER.CLIENT] = protocol.CLIENT_CLI;
    if (payload) {
      headers[protocol.HEADER.CONTENT_TYPE] = protocol.JSON_CONTENT_TYPE;
      headers["content-length"] = payload.length;
    }
    var req = http.request({
      host: protocol.DEFAULT_HOST,
      port: spec.port,
      method: route.method,
      path: route.path + (spec.query || ""),
      headers: headers,
      agent: false
    }, function (res) {
      var chunks = [];
      res.on("data", function (chunk) { chunks.push(chunk); });
      res.on("error", function (err) { finish({ error: err.code || err.message }); });
      res.on("end", function () {
        var body = null;
        try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (err) { body = null; }
        finish({ status: res.statusCode, body: body });
      });
    });
    req.on("error", function (err) { finish({ error: err.code || err.message }); });
    timer = setTimeout(function () {
      finish({ error: TIMED_OUT });
      req.destroy();
    }, timeoutMs);
    req.end(payload || undefined);
  });
}

function errorOf(answer) {
  return answer.body && answer.body.error && typeof answer.body.error === "object" ? answer.body.error : {};
}

function reasonFor(answer) {
  if (answer.error) return answer.error;
  var code = errorOf(answer).code;
  return "status " + answer.status + (typeof code === "string" && /^[A-Z_]+$/.test(code) ? " " + code : "");
}

/**
 * Ask the helper, and ask again until it answers or the time is up.
 *
 * A 4xx is the helper's answer, so it is not asked again. The one exception is
 * an unknown review, which the helper may find on disk at its next look. With
 * `anyAnswer` every status is the answer, a 404 and a 5xx too: for a command that
 * did not just write the review, and for one that may be asking a program that is
 * not a helper at all.
 *
 * @param {{dir: string, port: number, route: string, query?: string,
 *          headers?: object, body?: object, about: string, session?: string,
 *          totalMs?: number, anyAnswer?: boolean}} spec
 *   `about` says what was asked, for the helper log. No token goes in it.
 * @returns {Promise<{ok: boolean, status: number|null, body: object|null, gone: boolean,
 *   refusal: string|null, unanswered: boolean, why: string|null}>}
 *   `status`: of the last answer, null when the last try got none.
 *   `gone`: nothing is listening on the port. `refusal`: the helper said no, and
 *   why. `unanswered`: no try got an answer to go by. `why`: the tries, for a
 *   sentence.
 */
async function ask(spec) {
  var deadline = Date.now() + (spec.totalMs || LIMITS.totalMs);
  var reasons = [];
  for (;;) {
    var began = Date.now();
    var answer = await askOnce(spec, LIMITS.tryMs);
    var label = caller(spec.session) + " asked the helper for " + spec.about + ": ";
    if (answer.status === 200) {
      if (reasons.length) note(spec.dir, label + "answered on try " + (reasons.length + 1));
      return { ok: true, status: 200, body: answer.body, gone: false, refusal: null, unanswered: false, why: null };
    }
    var gone = answer.error === NOBODY_LISTENING;
    reasons.push(reasonFor(answer));
    if (!gone) note(spec.dir, label + "try " + reasons.length + " failed after " + (Date.now() - began) + " ms: " + reasonFor(answer));

    var unknownReview = !spec.anyAnswer && errorOf(answer).code === "PROTO_UNKNOWN_REVIEW";
    var refused = answer.status !== undefined && (answer.status < 500 || spec.anyAnswer === true) && !unknownReview;
    var pause = unknownReview
      ? UNKNOWN_REVIEW_PAUSE_MS
      : Math.min(MAX_PAUSE_MS, FIRST_PAUSE_MS * Math.pow(2, reasons.length - 1));
    if (gone || refused || Date.now() + pause >= deadline) {
      return {
        ok: false,
        status: answer.status === undefined ? null : answer.status,
        body: answer.body || null,
        gone: gone,
        refusal: refused ? errorOf(answer).detail || reasonFor(answer) : null,
        unanswered: !gone && !refused,
        why: reasons.length === 1 ? reasons[0] : reasons.length + " tries, the last one " + reasons[reasons.length - 1]
      };
    }
    await new Promise(function (resolve) { setTimeout(resolve, pause); });
  }
}

/**
 * Is a helper on this port? A health check that is dropped or times out is not
 * a "no": only a port nobody listens on, or a server that answers and is not a
 * helper, is.
 *
 * @param {{totalMs?: number, startingMs?: number, anyAnswer?: boolean}} [options]
 *   `startingMs` is how long to wait while it answers that it is starting
 *   (default: `totalMs`). `anyAnswer` as `ask` takes it
 * @returns {Promise<{live: object|null, silent: string|null}>} `live` is its
 *   /health. `silent` is set when something is there and never answered.
 */
async function findHelper(dir, port, options) {
  var totalMs = (options && options.totalMs) || LIMITS.totalMs;
  var startingMs = (options && options.startingMs) || 0;
  var deadline = Date.now() + totalMs;
  var startingEnds = Date.now() + Math.max(totalMs, startingMs);
  var asked;
  for (;;) {
    asked = await ask({
      dir: dir,
      port: port,
      route: "health",
      about: "health",
      anyAnswer: !!(options && options.anyAnswer),
      totalMs: Math.max(1, deadline - Date.now())
    });
    // A helper that is still reading its reviews has not written service.json,
    // which every caller reads next.
    if (!asked.ok || !asked.body || asked.body.starting !== true) break;
    if (Date.now() + FIRST_PAUSE_MS >= startingEnds) return { live: null, silent: STILL_STARTING };
    if (startingMs) deadline = Date.now() + totalMs;
    await new Promise(function (resolve) { setTimeout(resolve, FIRST_PAUSE_MS); });
  }
  return {
    live: asked.ok && asked.body && asked.body.ok ? asked.body : null,
    silent: asked.unanswered ? asked.why : null
  };
}

/** "the helper on ... is there and did not answer (...)": true of a busy one, and of one that is stuck. */
function silence(port, why) {
  var at = "the helper on " + protocol.DEFAULT_HOST + ":" + port;
  return why === STILL_STARTING ? at + " is still starting" : at + " is there and did not answer (" + why + ")";
}

/**
 * What ends a command that needs a helper which gives no answer. It is never
 * stopped, nothing is started or written beside it, and `silent` lets a caller
 * tell this from any other failure.
 */
function silentError(port, why) {
  return Object.assign(new Error(silence(port, why) + ". It was left running, so run the same command again"), { silent: why });
}

/** The helper a command is about to use: its /health, or null when there is none. Throws silentError. */
async function findAnswering(dir, port) {
  var found = await findHelper(dir, port, { startingMs: LIMITS.startingMs, anyAnswer: true });
  if (found.silent) throw silentError(port, found.silent);
  return found.live;
}

/** Why a fetch got no answer, or null when that is not what went wrong. */
function noAnswer(error) {
  if (error && error.name === "TimeoutError") return TIMED_OUT;
  var code = error && error.cause && error.cause.code;
  return typeof code === "string" && code !== NOBODY_LISTENING ? code : null;
}

/**
 * Many reads by one command, with one allowance for all of them. A helper that
 * is slow and answers is asked for every read. Once `totalMs` went by without an
 * answer, counted over the whole command, `silent` says why and nothing more is
 * asked: hundreds of reviews must not each wait it out.
 */
function createPatience() {
  var left = LIMITS.totalMs;
  var patience = {
    silent: null,
    /**
     * @param {function(AbortSignal): Promise} read one try. It must be a read that may be done twice.
     * @returns {Promise<*>} its answer, or null when the allowance ran out
     */
    ask: async function (read) {
      for (var pause = FIRST_PAUSE_MS; ; pause = Math.min(MAX_PAUSE_MS, pause * 2)) {
        var began = Date.now();
        try {
          return await read(AbortSignal.timeout(LIMITS.tryMs));
        } catch (error) {
          var why = noAnswer(error);
          if (why === null) throw error;
          left -= Date.now() - began + pause;
          if (left <= 0) {
            patience.silent = why;
            return null;
          }
        }
        await new Promise(function (resolve) { setTimeout(resolve, pause); });
      }
    }
  };
  return patience;
}

module.exports = {
  LIMITS: LIMITS,
  caller: caller,
  note: note,
  ask: ask,
  findHelper: findHelper,
  findAnswering: findAnswering,
  silence: silence,
  silentError: silentError,
  createPatience: createPatience
};
