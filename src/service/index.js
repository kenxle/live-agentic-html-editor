/*
 * read-when: Changing how the helper starts, listens and shuts down, or when serve fails.
 */

// The helper: `lahe serve`.
//
// Owner: 1A. Architecture D5 (the append-only log), D11 (loopback is not a
// boundary, so the page proves itself), and the Data and state section.
//
// ZERO RUNTIME DEPENDENCIES. node:http and node:fs and nothing else, because a
// user installs this by cloning a repo and the install promise is one command.
//
// THE PORT IS FIXED BY DEFAULT (7817, configurable with --port). An ephemeral
// port makes the reconnect promise false the first time the helper restarts: the
// page has a port baked into its script tag and no way to learn a new one.
//
// EVERY REQUEST GOES THROUGH auth.check. There is one call site below and no
// branch around it. Two routes ask for no credential, health and library.get
// (the built library, which is public code with no review data in it), and both
// exemptions are protocol.js's (AUTH.NONE), not this file's.
//
// ORDER OF WORK IN A REQUEST:
//
//   1. Match the method and path to a route on the wire. No match, 404.
//   2. OPTIONS is answered as a preflight, and it is allowed only for an origin
//      some review has registered. A preflight gates the browser and nothing
//      else, so the real request behind it is still fully checked.
//   3. Read the body, under a hard cap.
//   4. Resolve the review id from the query string, falling back to the body.
//   5. ONE call to auth.check. It either passed or the request is refused with a
//      line in the helper log naming the check that failed.
//   6. Dispatch to the handler, which receives the VERIFIED review id.
//
// Node-only.

"use strict";

var http = require("node:http");
var crypto = require("node:crypto");
var fs = require("node:fs");
var path = require("node:path");

var protocol = require("../shared/protocol.js");
var manifest = require("../shared/manifest.js");
var stateDirModule = require("./state_dir.js");
var logModule = require("./log.js");
var reviewsModule = require("./reviews.js");
var reviewFiles = require("./review_files.js");
var requestDoor = require("./request_door.js");
var authModule = require("./auth.js");
var routes = require("./routes.js");
var projection = require("./projection.js");
var agentSessionsModule = require("./agent_sessions.js");
var catalogPage = require("./catalog_page.js");
var catalogReader = require("./catalog_reader.js");
var catalogStore = require("./catalog_store.js");
var catalogRequests = require("./catalog_requests.js");
var catalogActions = require("./catalog_actions.js");
var summaryModule = require("./summary.js");
var catalogSites = require("./catalog_sites.js");
var stallClockModule = require("../server/system/stall-clock.ts");
var staticServers = require("./static_servers.js");
var selfStopModule = require("./self_stop.js");
var loginItemModule = require("./login_item.js");
var menubarModule = require("./menubar.js");
var addressesModule = require("./addresses.js");
var sitesModule = require("./sites.js");
var pageRoutesModule = require("./page_routes.js");

// Read from package.json rather than restated here, so the version the helper
// reports cannot drift from the version the repo ships.
var VERSION = require("../../package.json").version;

// A body larger than this is refused before it is parsed. The library's own
// largest post is an unload flush, which the browser already caps near 64KB
// (protocol.FLUSH.KEEPALIVE_MAX_BYTES); a megabyte is generous for a re-post
// backlog and still bounded.
var MAX_BODY_BYTES = 8 * 1024 * 1024;

// summary.open's body is {review, summary_version}: a few dozen bytes. Its cap
// is small so no caller, a page included, can make the helper hold more.
var SUMMARY_BODY_MAX_BYTES = 4 * 1024;

// The built library, which the helper serves at GET /lahe-layer.js so the
// script line on a page can be one absolute URL rather than a relative path
// that 404s the moment the page is served from another folder.
var BUNDLE_PATH = path.join(__dirname, "..", "..", manifest.BUNDLE_OUTPUT);

/**
 * The built library, re-read whenever the file on disk changes.
 *
 * FAIL LOUD AT START: a helper with no library to serve would hand every page a
 * 404 that looks like a broken page rather than a missing build, so it refuses
 * to start and says which command builds it.
 *
 * AFTER START IT FOLLOWS THE FILE. The bytes used to be read once, so a rebuilt
 * bundle was not served until somebody restarted the helper, and the whole point
 * of the review.write route is that helpers do not restart mid-review. One stat
 * per request is the same cheap trigger targetMtime uses.
 *
 * A file that goes missing later keeps serving the last good bytes rather than
 * failing a page that is in the middle of a review: the build is momentarily
 * absent during a rebuild, and a reviewer's page must not die on that window.
 */
function loadLibrary(bundlePath) {
  // The parameter is for the unit test, which must not rewrite the real dist
  // file to prove the helper follows it. serve() always passes nothing.
  var file = bundlePath || BUNDLE_PATH;
  var source;
  try {
    source = fs.readFileSync(file, "utf8");
  } catch (err) {
    throw new Error(
      "the built library is missing (" + file + "). Build it once with `npm run build:layer`, then serve again."
    );
  }
  var signature = bundleSignature();

  function bundleSignature() {
    try {
      var stat = fs.statSync(file);
      return String(stat.mtimeMs) + ":" + String(stat.size);
    } catch (err) {
      return null;
    }
  }

  function current() {
    var now = bundleSignature();
    if (now === null || now === signature) return source;
    try {
      source = fs.readFileSync(file, "utf8");
      signature = now;
    } catch (err) {
      // Mid-rewrite, or gone. Keep what we have.
    }
    return source;
  }

  var library = { path: file };
  Object.defineProperty(library, "source", {
    enumerable: true,
    get: current
  });
  Object.defineProperty(library, "bytes", {
    enumerable: true,
    get: function () {
      return Buffer.byteLength(current(), "utf8");
    }
  });
  return library;
}

/** A positive number of milliseconds from the environment, or undefined. */
function envMs(name) {
  var value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;
    var done = false;
    req.on("data", function (chunk) {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        reject(Object.assign(new Error("body too large"), { code: "BODY_TOO_LARGE" }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", function () {
      if (!done) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", function (err) {
      if (!done) reject(err);
    });
  });
}

/**
 * The port the pages listener asks for.
 *
 * An explicit option wins (tests pass 0 for any free port), then
 * LAHE_PAGES_PORT, then PAGES.PORT (1483).
 */
function pagesPortFrom(opts) {
  if (typeof opts.pagesPort === "number") return opts.pagesPort;
  // A helper asked for a free API port is a test's: it takes a free pages
  // port too, so a test run without LAHE_PAGES_PORT=0 never binds 1483.
  if (opts.port === 0) return 0;
  var fromEnv = process.env[protocol.PAGES.PORT_ENV];
  if (fromEnv !== undefined && fromEnv !== "" && Number.isInteger(Number(fromEnv))) return Number(fromEnv);
  return protocol.PAGES.PORT;
}

// How many reviews are read before other work gets a turn.
var LOAD_SLICE = 50;
// The log names each review a helper holds, up to this many.
var REVIEWS_NAMED = 20;

function nextTurn() {
  return new Promise(function (resolve) { setImmediate(resolve); });
}

function reviewsHeld(ids) {
  if (ids.length > REVIEWS_NAMED) return ids.length + " held";
  return ids.join(", ") || "none";
}

/**
 * Start the helper.
 *
 * @param {{port?: number, host?: string, stateDir?: string, reviews?: string[],
 *          origins?: string[], quiet?: boolean, now?: function(): number,
 *          pidAlive?: function, uid?: number, schedule?: function,
 *          launch?: {env?: object, ppid?: number}}} [options]
 *   `now`, `pidAlive`, `uid` and `schedule` are for tests of the Library: the
 *   clock every Library action and the sweep of its own sessions read, the
 *   liveness seam for monitor pids, the user a file Open restarts must belong
 *   to, and a stand-in for setInterval that runs the sweep's timer. `launch`
 *   stands in for launchd's environment and parent pid, so a test can start
 *   the helper the way the login item does (login_item.startedByLoginItem).
 * @returns {Promise<object>} a handle with port, url, close, and the pieces the
 *   tests and `add` reach for: log, reviews, dir.
 */
async function serve(options) {
  // A START THAT FAILS GIVES BACK WHAT IT TOOK. One that kept its ports stayed
  // alive answering `starting`, and every command that asked waited with it.
  var taken = [];
  try {
    return await start(options || {}, function (giveBack) { taken.push(giveBack); });
  } catch (err) {
    while (taken.length) {
      try { await taken.pop()(); } catch (failed) { /* the start's own error is the one to report */ }
    }
    throw err;
  }
}

/** @param {function(function(): *)} took is told how to give back each thing the start takes */
async function start(opts, took) {
  var host = opts.host || protocol.DEFAULT_HOST;
  var port = typeof opts.port === "number" ? opts.port : protocol.DEFAULT_PORT;
  // An explicit stateDir runs through the same in-checkout refusal as the
  // env-derived default (finding 19). allowInsideCheckout is reserved for the
  // test harness, which serves from a temp directory it controls.
  var dir = opts.stateDir
    ? stateDirModule.stateDir({ dir: opts.stateDir, allowInsideCheckout: opts.allowInsideCheckout })
    : stateDirModule.stateDir();
  var startedAt = new Date().toISOString();

  stateDirModule.ensureDir(dir);

  // Stable addresses, install: a login item runs the helper with --always-on,
  // and then it never stops itself when quiet (self_stop.js). /health reports
  // that, and the state folder's id, so a CLI pointed at another folder can say
  // so instead of failing on the port.
  var alwaysOn = opts.alwaysOn === true;
  var stateId = selfStopModule.stateToken(dir);
  var installed = loginItemModule.installedFor(dir, port);
  // STOP HOLDS (menu bar brief R14, security review SR7). While the menu's
  // Stop marker stands, no helper starts on this state folder, on any port,
  // whoever asks: `lahe serve --always-on` and a spawn on another port refuse
  // here too, not only the CLI's paths. The one start that goes ahead is the
  // login item's own at login (or launchd's restart of it), and only that
  // start ends the hold. `opts.launch` is the tests' stand-in for launchd.
  var atLogin = alwaysOn && loginItemModule.startedByLoginItem(installed, opts.launch);
  if (!atLogin) loginItemModule.refuseWhileStopped(dir);
  // Read before a port is bound: a helper with no layer to serve never starts.
  var library = loadLibrary();
  // The two address options install may have set up (port-free, .lahe),
  // each used only once proved (addresses.js). Made once the pages listener
  // is bound; null until then and with no pages listener.
  var addresses = null;

  // The summary (below) keeps its answer in memory: every append the helper
  // makes is how it learns which review to rebuild.
  var summary = null;
  var catalogReaderInstance = null;
  var log = logModule.createEventLog({
    dir: dir,
    onAppend: function (reviewId) {
      if (summary) summary.touched(reviewId);
      if (catalogReaderInstance) catalogReaderInstance.touched(reviewId);
    }
  });
  var reviews = reviewsModule.createReviews({ dir: dir, log: log });
  // Filled in once the pages listener is bound.
  var boundPagesPort = null;

  // STABLE ADDRESSES (docs/features/20261011.02_stable_addresses). The helper
  // serves every page Lahe serves, at <name>.lahe.localhost:<pages port>, from
  // a name registry it alone writes. There are no per-session page servers.
  var pagesPortWanted = pagesPortFrom(opts);
  var sites = sitesModule.createSites({
    dir: dir,
    home: opts.sitesHome,
    log: function (line) { log.helperLog(line); }
  });

  // IT LISTENS BEFORE IT READS (docs/ongoing/PERFORMANCE.md). Reading every
  // review and site takes seconds on a machine with thousands, and a helper
  // that is not on its port for that long looks dead: commands start another,
  // and every open page says it is not reachable. So the listeners are bound
  // first, a command asking `health` hears `starting`, and every other request
  // waits at the door until everything an answer needs has been read.
  //
  // A port that is taken is also found out before anything is touched.
  var door = requestDoor.createDoor({
    whileStarting: function (req, res) {
      var health = protocol.route("health");
      var plain = req.method === health.method && req.url === health.path && req.headers[protocol.HEADER.ORIGIN] === undefined;
      if (!plain || protocol.classifyHost(req.headers[protocol.HEADER.HOST], { pagesPort: boundPagesPort, laheNames: false }).family !== protocol.HOST_FAMILY.API) return false;
      respond(res, 200, {
        ok: true,
        starting: true,
        version: VERSION,
        api: protocol.API_VERSION,
        service_contract: protocol.SERVICE_CONTRACT,
        started_at: startedAt,
        catalog_seen_at: null,
        always_on: alwaysOn,
        state_id: stateId
      }, null, null);
      return true;
    },
    arriving: function (req) { startReading(req); }
  });

  // HOST DISPATCH COMES FIRST, on every listener, before the preflight and
  // before any route is matched. Each family answers a closed set of Hosts:
  //
  //   api      loopback names, on either port: today's handling, unchanged
  //   library  library.lahe.localhost: the Library's routes only
  //   page     a registered name, on the pages port only
  //   anything else is a 400, and a page name on the API port is too
  var stallClock = stallClockModule.createStallClock({ onStall: function (late) { reviews.stalled(late); } });
  function dispatch(listener) {
    return function (req, res) {
      door.admit(req, res, function () {
        stallClock.look();
        route(listener, req, res);
      });
    };
  }

  function familyOf(req) {
    return protocol.classifyHost(req.headers[protocol.HEADER.HOST], {
      pagesPort: boundPagesPort,
      laheNames: !!addresses && addresses.laheNamesVerified()
    });
  }

  /** Do the API's routes answer this Host, for this path? */
  function isForTheApi(family, req) {
    return family.family === protocol.HOST_FAMILY.API ||
      (family.family === protocol.HOST_FAMILY.LIBRARY && routes.isCatalogPath(req.url));
  }

  // How many summary bodies were read: a test's proof that a refused post is
  // turned away before its body is.
  var summaryCounters = { bodiesRead: 0 };

  // A POST's body, being read since the request arrived: request -> a promise.
  // It waits in memory until the request's turn, under the cap its route has.
  var bodies = new WeakMap();

  /**
   * Read the body of a request now, if its route will want it. A Host nothing
   * answers, a path with no route, and a menu bar post its headers alone refuse
   * are not read.
   */
  function startReading(req) {
    if (req.method !== "POST" || !isForTheApi(familyOf(req), req)) return;
    var pathname;
    try { pathname = new URL(req.url, "http://" + protocol.DEFAULT_HOST).pathname; } catch (err) { return; }
    var summaryRoute = routes.matchSummaryRoute(req.method, pathname);
    if (!summaryRoute && !routes.matchSiteRoute(req.method, pathname) && !routes.matchCatalogRoute(req.method, req.url) &&
        !routes.matchRoute(req.method, pathname)) return;
    if (summaryRoute && !authModule.checkProofRequest({ routeName: summaryRoute.name, headers: req.headers, headersOnly: true }).ok) return;
    var body = summaryRoute ? readCappedBody(req, SUMMARY_BODY_MAX_BYTES) : readBody(req, MAX_BODY_BYTES);
    // A body that breaks off is answered on its turn, by whoever asks for it.
    body.catch(function () {});
    bodies.set(req, body);
  }

  /** The body startReading began, or begins now for a Host it could not place when the request came. */
  function bodyOf(req) {
    if (!bodies.has(req) && req.destroyed) return Promise.reject(new Error("the connection closed before the body was read"));
    if (!bodies.has(req)) startReading(req);
    return bodies.get(req);
  }

  /** A 500 says nothing of what failed: the reason can name a path, and it is in the log. */
  function serverError(requestId) {
    return protocol.errorBody("PROTO_SERVER_ERROR", null, requestId, null);
  }

  /** The origin that may read a fault: the one the preflight would let ask. */
  function readableBy(req) {
    var origin = req.headers[protocol.HEADER.ORIGIN];
    if (routes.isCatalogPath(req.url)) return null;
    try {
      return anyReviewRegistered(origin) ? String(origin) : null;
    } catch (err) {
      return null;
    }
  }

  function route(listener, req, res) {
    var host = req.headers[protocol.HEADER.HOST];
    var family = familyOf(req);
    if (isForTheApi(family, req)) {
      handle(req, res).catch(function (err) {
        log.helperLog("unhandled error serving " + req.method + " " + req.url + ": " + err.message);
        if (res.headersSent) return res.end();
        respond(res, 500, serverError(null), readableBy(req));
      });
      return;
    }
    if (family.family === protocol.HOST_FAMILY.PAGE && listener === "pages") {
      try {
        pageRoutes.handle(req, res, family.name);
      } catch (err) {
        log.helperLog("unhandled error serving a page of " + family.name + ": " + err.message);
        if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
        res.end("could not serve this page\n");
      }
      return;
    }
    refuseHost(req, res, host, listener);
  }

  // One line per refusal, naming the Host and the port it came in on and
  // nothing about the page asked for.
  // One line per distinct Host, capped: any web page can send random Hosts.
  var refusedHosts = logModule.createNoteOnce(log, "further refused Hosts are not logged until the helper restarts");

  var listeners = [];

  // A ::1 twin that fails for one of these reasons means the machine has no
  // IPv6 loopback: the helper serves on 127.0.0.1 alone. Any other failure,
  // EADDRINUSE above all, means another program holds [::1] at this port, and
  // a browser that tries ::1 first would load that program at a Lahe address.
  var NO_IPV6 = ["EADDRNOTAVAIL", "EAFNOSUPPORT"];
  // "::1". In-process tests name an address this machine does not have, to
  // see the no-IPv6 path; nothing outside serve()'s options sets it.
  var ipv6Loopback = typeof opts.ipv6Loopback === "string" ? opts.ipv6Loopback : "::1";

  /**
   * One listener. `required` listeners reject on failure. The ::1 twins log
   * and resolve null when the machine has no IPv6 loopback, and reject on any
   * other failure.
   */
  function listenOn(kind, listenPort, listenHost, required) {
    var created = http.createServer(dispatch(kind));
    return new Promise(function (resolve, reject) {
      created.once("error", function (err) {
        if (required) return reject(err);
        if (NO_IPV6.indexOf(err && err.code) === -1) {
          var taken = new Error(
            "[" + listenHost + "]:" + listenPort + " (the " + kind + " port on IPv6) is taken by another program" +
              (err && err.code && err.code !== "EADDRINUSE" ? " (" + err.code + ")" : "") +
              ", so the helper did not start: a browser that tries ::1 first would reach that program"
          );
          taken.code = "LAHE_IPV6_TAKEN";
          if (kind === "pages") taken.pagesPort = listenPort;
          return reject(taken);
        }
        log.helperLog(
          "could not listen on " + (listenHost.indexOf(":") !== -1 ? "[" + listenHost + "]" : listenHost) + ":" +
            listenPort + " for the " + kind + " port (" + (err && err.code ? err.code : String(err)) + "); still serving on 127.0.0.1"
        );
        resolve(null);
      });
      created.listen(listenPort, listenHost, function () {
        listeners.push({ kind: kind, server: created });
        resolve(created);
      });
    });
  }

  function closeListeners() {
    return Promise.all(listeners.map(function (entry) {
      return new Promise(function (resolve) {
        entry.server.close(function () { resolve(); });
        // server.close() stops accepting and then waits for every open
        // connection to end on its own. The library polls on keep-alive
        // connections, so a page left open holds the socket and close() never
        // calls back: SIGTERM hung, `add`'s restart fallback timed out after ten
        // seconds, and the unit suite flaked on teardown. closeAllConnections()
        // is the one API that ends them.
        if (typeof entry.server.closeAllConnections === "function") entry.server.closeAllConnections();
      });
    })).then(function () {});
  }

  // LISTENERS. The API on 127.0.0.1 (or the host asked for) and, for the
  // default host, on ::1 at the same port: a browser tries ::1 first for a
  // .localhost name. No IPv6 loopback is a log line; a ::1 that another
  // program holds stops the start (listenOn).
  took(closeListeners);
  var server = await listenOn("api", port, host, true);
  var boundPort = server.address().port;
  if (host === protocol.DEFAULT_HOST) {
    try {
      await listenOn("api", boundPort, ipv6Loopback, false);
    } catch (err) {
      log.helperLog(err.message);
      throw err;
    }
  }
  var pagesServer;
  try {
    pagesServer = await listenOn("pages", pagesPortWanted, protocol.DEFAULT_HOST, true);
  } catch (err) {
    var why = err && err.code === "EADDRINUSE"
      ? "the pages port " + pagesPortWanted + " is taken by another program, so the helper did not start"
      : "could not listen for pages on port " + pagesPortWanted + ": " + (err && err.message);
    log.helperLog(why);
    throw Object.assign(new Error(why), { code: err && err.code, pagesPort: pagesPortWanted });
  }
  boundPagesPort = pagesServer.address().port;
  try {
    await listenOn("pages", boundPagesPort, ipv6Loopback, false);
  } catch (err) {
    log.helperLog(err.message);
    throw err;
  }

  // Everything an answer can depend on, a slice at a time so `health` is
  // answered in between: the reviews, the old page servers' records, the
  // sites, and the window each page holds.
  reviewFiles.hold(dir);
  took(function () { reviewFiles.release(dir); });
  var loading = reviews.loading(LOAD_SLICE);
  while (!loading.next().done) await nextTurn();
  var oldServers = [];
  var oldServersHeld = new Map();
  var recording = staticServers.recordsInto(oldServers, dir, LOAD_SLICE, oldServersHeld);
  while (!recording.next().done) await nextTurn();
  sites.load();
  await nextTurn();
  sitesModule.ensureCliSecret(dir);
  var pageRoutes = pageRoutesModule.createPageRoutes({
    dir: dir,
    sites: sites,
    log: log,
    printedPort: function () { return addresses ? addresses.printedPort() : boundPagesPort; }
  });

  /** A page's request to the API: is its site origin good for this review? */
  function siteOriginAllowed(reviewId, origin) {
    if (boundPagesPort === null) return false;
    var name = protocol.siteNameFromOrigin(origin, boundPagesPort, !!addresses && addresses.laheNamesVerified());
    var site = name ? sites.get(name) : null;
    var review = site ? reviews.get(reviewId) : null;
    return !!review && answersOn(site, review);
  }

  // A review that followed its document out of a removed worktree answers at
  // the main copy (spec 20261015.01 R6); the moves are read only when the
  // direct match fails.
  function answersOn(site, review) {
    return pageRoutesModule.reviewAnswersOnSite(site, review, function () { return pageRoutesModule.registryFor(dir); });
  }

  /**
   * Is this retired review asked about from an address that would be good but
   * for the retirement? Only that page is told, so another website learns
   * nothing about which ids are real.
   */
  function retiredAtItsAddress(reviewId, origin, known) {
    if (!reviews.isRetired(reviewId)) return false;
    if (known) return true;
    if (boundPagesPort === null) return false;
    var name = protocol.siteNameFromOrigin(origin, boundPagesPort, !!addresses && addresses.laheNamesVerified());
    var site = name ? sites.get(name) : null;
    return !!site && answersOn(site, Object.assign({}, reviews.get(reviewId), { retired_at: undefined }));
  }

  /** The preflight's question for a site origin: is it a registered site? */
  function siteOriginKnown(origin) {
    if (boundPagesPort === null) return false;
    var name = protocol.siteNameFromOrigin(origin, boundPagesPort, !!addresses && addresses.laheNamesVerified());
    return !!name && !!sites.get(name);
  }
  // The Library token (the D11 amendment), minted in memory for this helper's
  // life only. library.lahe.localhost answers at the pages port.
  var catalog = authModule.createCatalogState();
  catalog.port = boundPort;
  catalog.pagesPort = boundPagesPort;
  // The clock every Library action, the sweep and the CLI proof's window read.
  var now = typeof opts.now === "function" ? opts.now : function () { return Date.now(); };
  // The CLI secret, read again only when its file moved. The menu bar signs
  // every poll with it and every answer is signed back, so an open, a read
  // and a close twice a poll become one stat each; a replaced file is read at
  // once, which is how the app recovers from a new secret.
  var secretFile = sitesModule.secretPath(dir);
  var secretHeld = { key: null, value: null };
  function cliSecret() {
    var stat = fs.statSync(secretFile, { throwIfNoEntry: false });
    var key = stat ? stat.size + ":" + stat.mtimeMs + ":" + stat.ino : null;
    if (key === null) return null;
    if (key !== secretHeld.key) secretHeld = { key: key, value: sitesModule.readCliSecret(dir) };
    return secretHeld.value;
  }
  var auth = authModule.createAuth({
    log: log,
    reviews: reviews,
    catalog: catalog,
    cliSecret: cliSecret,
    siteOriginAllowed: siteOriginAllowed,
    now: now
  });
  // Created here rather than down with the rest of `deps` (below) because the
  // review-creation loop right after this needs it too: a review named on the
  // command line can also name the agent session that owns it (opts.reviewSessions,
  // the test harness's way of standing up a review whose wake feed is real,
  // rather than "legacy" and therefore silent by construction).
  var agentSessions = agentSessionsModule.createStore({ dir: dir });

  // Reviews named on the command line (or by the harness) exist before the
  // listener does, so a page that loads the instant the port answers already has
  // a review to post to.
  (opts.reviews || []).forEach(function (id) {
    var sessionId = opts.reviewSessions && opts.reviewSessions[id];
    if (sessionId) {
      try {
        agentSessions.create({ id: sessionId });
      } catch (err) {
        /* already exists: a second review naming the same session is fine */
      }
    }
    reviews.create({ id: id, origins: opts.origins || [], agent_session_id: sessionId || undefined });
  });
  // Origins named without a review are registered on every review the helper
  // holds. This is what `add` does when it points a second dev-server origin at
  // a review that already exists.
  if ((opts.origins || []).length > 0 && (opts.reviews || []).length === 0) {
    reviews.list().forEach(function (id) {
      (opts.origins || []).forEach(function (origin) {
        reviews.registerOrigin(id, origin);
      });
    });
  }

  // THE LIBRARY (LAHE Library 2.1). One of each piece, built here and nowhere
  // else, so the list, Open and the sweep all read the same queue, the same
  // store and the same registry:
  //
  //   the queue       the helper's own, the one that records an expired line
  //   the site tools  the Library's side of the site registry: a row's address,
  //                   and Open binding a site and stamping the review
  //   the reader      joined with the queue's attach and per-review requests
  var catalogQueue = catalogRequests.createQueue({
    dir: dir,
    writeExpired: true,
    pidAlive: opts.pidAlive,
    log: function (line) { log.helperLog(line); }
  });
  // The Library reads a row's address from the registry, with the port an
  // address prints with (80 once the forward is proved), and Open binds a site.
  var catalogSiteTools = catalogSites.createCatalogSites({
    dir: dir,
    sites: sites,
    reviews: reviews,
    port: function () { return addresses ? addresses.printedPort() : boundPagesPort; },
    log: function (line) { log.helperLog(line); }
  });
  catalogReaderInstance = catalogReader.createReader({
    dir: dir,
    pidAlive: opts.pidAlive,
    pages: catalogSiteTools,
    queue: catalogQueue
  });
  var catalogActionsInstance = catalogActions.createCatalogActions({
    dir: dir,
    reader: catalogReaderInstance,
    queue: catalogQueue,
    store: catalogStore.createCatalogStore({ dir: dir }),
    sessions: agentSessions,
    pages: catalogSiteTools,
    pidAlive: opts.pidAlive,
    uid: opts.uid,
    alwaysOn: alwaysOn,
    log: function (line, atMs) { log.helperLog(line, atMs); }
  });

  // The menu bar's summary (docs/features/20261012.01_menu_bar_app): the same
  // reader the Library lists with, this helper's window holders, and the
  // Library's printed address.
  summary = summaryModule.createSummary({
    log: function (line) { log.helperLog(line); },
    // Reply lines on a document no page has open are folded by nothing else.
    foldReplies: function (reviewId) { return projection.foldOnce(deps, reviewId); },
    dir: dir,
    reader: catalogReaderInstance,
    reviews: reviews,
    now: now,
    version: VERSION,
    startedAt: startedAt,
    alwaysOn: alwaysOn,
    // Always an address: before the pages listener is bound (a request that
    // lands in that moment), the port it is about to bind.
    libraryUrl: function () {
      var printed = addresses ? addresses.printedPort() : boundPagesPort;
      return pageRoutesModule.libraryAddress(typeof printed === "number" ? printed : pagesPortWanted);
    }
  });

  var deps = {
    // The state folder, for a route that asks the page registry (records.read).
    dir: dir,
    log: log,
    reviews: reviews,
    projection: projection,
    // The session store, so a route can answer two questions server-side: which
    // agent session owns this review, and is that session's monitor alive. Both
    // used to be things the reviewer could only get by asking the agent.
    agentSessions: agentSessions,
    library: library,
    catalog: catalog,
    catalogActions: catalogActionsInstance,
    catalogQueue: catalogQueue,
    summary: summary,
    sites: sites,
    now: now,
    version: VERSION,
    startedAt: startedAt,
    // The port a printed address carries (80 once the forward is proved), and
    // whether .lahe Hosts are answered. Both from addresses.js.
    printedPort: function () { return addresses ? addresses.printedPort() : boundPagesPort; },
    laheNamesVerified: function () { return !!addresses && addresses.laheNamesVerified(); }
  };

  // 3A's projector: it folds every review's reply files on protocol.REPLY_POLL's
  // interval and rewrites review.json whenever a review's log moves. One line,
  // here, because the agent loop has to run for the life of the helper rather
  // than only while a page happens to be asking something.
  projection.startWatching(deps);

  function refuseHost(req, res, host, listener) {
    var requestId = crypto.randomBytes(8).toString("hex");
    var shown = JSON.stringify(String(host === undefined ? "none" : host).slice(0, 200));
    refusedHosts.say(listener + "\u0000" + shown,
      "refused Host " + shown + " on the " + listener + " port: check " + protocol.CHECK.HOST +
        " failed [request " + requestId + "]");
    var body = protocol.errorBody("PROTO_BAD_HOST", null, requestId, protocol.CHECK.HOST);
    if (routes.isCatalogPath(req.url)) {
      respondCatalogJson(res, protocol.statusFor("PROTO_BAD_HOST"), body, requestId);
      return;
    }
    respond(res, protocol.statusFor("PROTO_BAD_HOST"), body, null, requestId);
  }

  /** What service.json says about pages, for the CLI to follow. */
  function pagesReport() {
    return {
      mode: protocol.PAGES.MODE_SITES,
      port: boundPagesPort,
      printed_ending: protocol.PAGES.PRINTED_ENDING,
      printed_ending_reason: protocol.PAGES.PRINTED_ENDING_REASON,
      port_free: addresses ? addresses.report().port_free : { on: false, verified: false, reason: protocol.PAGES.PORT_FREE_OFF_REASON },
      lahe_names: addresses ? addresses.report().lahe_names : { on: false, verified: false, reason: protocol.PAGES.LAHE_NAMES_OFF_REASON },
      // The port `lahe review` prints: 80 once the forward is proved.
      printed_port: addresses ? addresses.printedPort() : boundPagesPort
    };
  }

  function respond(res, status, body, origin, requestId) {
    var headers = {
      "Content-Type": protocol.JSON_CONTENT_TYPE,
      "Cache-Control": "no-store",
      Vary: "Origin"
    };
    if (requestId) headers[protocol.HEADER.REQUEST_ID] = requestId;
    if (origin) {
      // The exact origin, echoed. No wildcard and no reflection of whatever
      // asked: this is only ever set from an origin the check block already
      // matched against the review's registered set. The literal string "null"
      // is what a page opened from disk sends, and it is a legitimate value here
      // (see the 1A file:// spike, architecture D11).
      headers["Access-Control-Allow-Origin"] = origin;
    }
    res.writeHead(status, headers);
    res.end(body === null || body === undefined ? "" : JSON.stringify(body));
  }

  // A handler that answers with bytes rather than JSON (the library route).
  // Separate from respond() so the JSON content type stays the one thing every
  // other route can count on. Any origin may load it: it is a script tag on a
  // page, it carries no review data, and a browser loading a <script> does not
  // send an Origin header at all.
  function respondRaw(res, status, raw, requestId) {
    var headers = {
      "Content-Type": raw.contentType,
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*"
    };
    if (requestId) headers[protocol.HEADER.REQUEST_ID] = requestId;
    res.writeHead(status, headers);
    res.end(raw.text);
  }

  // Every catalog response, refusals included: the page's policies, and no CORS
  // header of any kind. The Library is same-origin only.
  function respondCatalog(res, status, contentType, bytes, requestId) {
    var headers = catalogPage.securityHeaders();
    headers["Content-Type"] = contentType;
    if (requestId) headers[protocol.HEADER.REQUEST_ID] = requestId;
    res.writeHead(status, headers);
    res.end(bytes);
  }

  function respondCatalogJson(res, status, body, requestId) {
    respondCatalog(
      res,
      status,
      protocol.JSON_CONTENT_TYPE,
      body === null || body === undefined ? "" : JSON.stringify(body),
      requestId
    );
  }

  /** Every origin any review has registered, for the preflight answer. */
  function anyReviewRegistered(origin) {
    if (!origin) return false;
    return siteOriginKnown(origin) || reviews.originHeld(origin);
  }

  async function handle(req, res) {
    var requestId = crypto.randomBytes(8).toString("hex");
    var url = new URL(req.url, "http://" + protocol.DEFAULT_HOST);
    var origin = req.headers[protocol.HEADER.ORIGIN];
    var effectiveOrigin = origin === undefined || origin === null || origin === "" ? "null" : String(origin);

    // The preflight. It carries no token and names no review by design, so the
    // only thing it can be judged on is whether some review registered the
    // origin. It grants the browser permission to SEND the real request; the
    // real request is then checked in full, which is where a refusal happens.
    if (req.method === "OPTIONS") {
      // Nor a summary route: a program the person runs never preflights.
      if (routes.isSummaryPath(url.pathname)) {
        respondSigned(res, protocol.statusFor("AUTH_REFUSED"), { error: { code: "AUTH_REFUSED", detail: "a preflight is refused" } }, "", requestId);
        return;
      }
      // The preflight never approves a catalog route, whatever origin asks. The
      // Library's own page is same-origin and never preflights; anything that
      // does is another page, including a document on another loopback port
      // whose origin a review registered.
      if (routes.isCatalogPath(req.url)) {
        log.helperLog(
          "refused preflight: catalog path, origin " + JSON.stringify(effectiveOrigin.slice(0, 200)) + " [request " + requestId + "]"
        );
        respondCatalogJson(
          res,
          protocol.statusFor("PROTO_CROSS_SITE"),
          protocol.errorBody("PROTO_CROSS_SITE", null, requestId, protocol.CHECK.SEC_FETCH_SITE),
          requestId
        );
        return;
      }
      if (!anyReviewRegistered(effectiveOrigin)) {
        log.helperLog(
          "refused preflight: origin " + effectiveOrigin + " is registered on no review [request " + requestId + "]"
        );
        respond(res, protocol.statusFor("PROTO_FORBIDDEN_ORIGIN"), protocol.errorBody("PROTO_FORBIDDEN_ORIGIN", effectiveOrigin, requestId, protocol.CHECK.ORIGIN), null, requestId);
        return;
      }
      res.writeHead(204, {
        "Access-Control-Allow-Origin": effectiveOrigin,
        "Access-Control-Allow-Headers": [
          protocol.HEADER.CONTENT_TYPE,
          protocol.HEADER.CLIENT,
          protocol.HEADER.TOKEN
        ].join(","),
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Max-Age": "600",
        Vary: "Origin"
      });
      res.end();
      return;
    }

    // The menu bar's summary: a signed request, and a signed answer.
    var summaryRoute = routes.matchSummaryRoute(req.method, url.pathname);
    if (summaryRoute) {
      await handleSummary(req, res, summaryRoute, url, requestId);
      return;
    }

    // site.bind: the CLI secret and no Origin, checked by the one call site.
    var siteRoute = routes.matchSiteRoute(req.method, url.pathname);
    if (siteRoute) {
      await handleSite(req, res, siteRoute, url, requestId);
      return;
    }

    // The Library's routes match on the RAW path, before URL normalization, so a
    // `../` in an asset name stays inside the asset name (see matchCatalogRoute).
    var catalogMatch = routes.matchCatalogRoute(req.method, req.url);
    if (catalogMatch) {
      await handleCatalog(req, res, catalogMatch, url, requestId);
      return;
    }

    var route = routes.matchRoute(req.method, url.pathname);
    if (!route) {
      respond(res, 404, protocol.errorBody("PROTO_BAD_REQUEST", "no route for " + req.method + " " + url.pathname, requestId, null), null, requestId);
      return;
    }

    var rawBody = "";
    if (req.method === "POST") {
      try {
        rawBody = await bodyOf(req);
      } catch (err) {
        auth.refuse({ routeName: route.name, requestId: requestId }, "PROTO_BAD_REQUEST", err.message);
        respond(res, 400, protocol.errorBody("PROTO_BAD_REQUEST", err.message, requestId, null), null, requestId);
        return;
      }
    }

    var body = null;
    if (rawBody) {
      try {
        body = JSON.parse(rawBody);
      } catch (err) {
        // Left as null. The check block runs first either way, so a hostile page
        // never learns the difference between bad JSON and a bad token.
        body = null;
      }
    }

    // The review id: the query string, then the body. The ORIGIN is never read
    // from either one; it comes from the request's own header, which a page
    // cannot forge, and that is what makes the allowlist the real control.
    var reviewId = url.searchParams.get("review");
    if (!reviewId && body && typeof body.review === "string") reviewId = body.review;

    // THE ONE CALL SITE.
    var checked = auth.check({
      routeName: route.name,
      headers: req.headers,
      review: reviewId,
      method: req.method,
      path: url.pathname,
      requestId: requestId
    });

    if (!checked.ok) {
      respond(
        res,
        checked.status,
        protocol.errorBody(checked.code, null, requestId, checked.check),
        null,
        requestId
      );
      return;
    }

    // The page checked in. Any authenticated route from the LIBRARY counts (a
    // read, an event post, a reply poll), which is what lets `lahe status` tell
    // an agent truthfully whether the reviewer's page is connected. A CLI
    // request never counts; see reviews.touch.
    if (checked.review) reviews.touch(checked.review, req.headers[protocol.HEADER.CLIENT]);

    var query = {};
    url.searchParams.forEach(function (value, key) {
      query[key] = value;
    });

    var handler = routes.handlerFor(route.name);
    var outcome;
    try {
      outcome = await handler(
        {
          routeName: route.name,
          review: checked.review,
          origin: checked.origin,
          query: query,
          body: body,
          requestId: requestId
        },
        deps
      );
    } catch (err) {
      log.helperLog("route " + route.name + " failed: " + err.message + " [request " + requestId + "]");
      respond(res, 500, serverError(requestId), checked.origin, requestId);
      return;
    }

    if (route.name === "health" && outcome && outcome.body) {
      outcome.body.always_on = alwaysOn;
      // The state-folder id goes only to a caller with no Origin: the CLI.
      // /health answers any page, and a permanent random value every website
      // can read is a tracking ID (security review S1).
      if (origin === undefined) outcome.body.state_id = stateId;
      // A page that names its review is told whether its own address is good
      // for it. The browser hides every refusal from a page, so this is the
      // one place it can find out (sync.js, "What a failed request means").
      else if (reviewId) {
        var known = auth.addressKnown(reviewId, origin);
        outcome.body[protocol.HEALTH_FIELD.ADDRESS_KNOWN] = known;
        if (retiredAtItsAddress(reviewId, origin, known)) outcome.body[protocol.HEALTH_FIELD.REVIEW_RETIRED] = true;
      }
    }

    if (outcome && outcome.raw) {
      respondRaw(res, outcome.status || 200, outcome.raw, requestId);
      return;
    }

    if (outcome && outcome.error) {
      respond(
        res,
        outcome.status || protocol.statusFor(outcome.error.code),
        protocol.errorBody(outcome.error.code, outcome.error.detail, requestId, null),
        checked.origin,
        requestId
      );
      return;
    }
    respond(res, (outcome && outcome.status) || 200, outcome ? outcome.body : null, checked.origin, requestId);
  }

  // One site.bind request. Its response carries no CORS header: no page may
  // read it, and the check block refuses any request with an Origin anyway.
  async function handleSite(req, res, route, url, requestId) {
    var body = null;
    try {
      var rawBody = await bodyOf(req);
      body = rawBody ? JSON.parse(rawBody) : null;
    } catch (err) {
      body = null;
    }
    var checked = auth.check({
      routeName: route.name,
      headers: req.headers,
      review: null,
      method: req.method,
      path: url.pathname,
      requestId: requestId
    });
    if (!checked.ok) {
      respond(res, checked.status, protocol.errorBody(checked.code, null, requestId, checked.check), null, requestId);
      return;
    }
    var outcome;
    try {
      outcome = await routes.handlerFor(route.name)(
        { routeName: route.name, review: null, origin: null, query: {}, body: body, requestId: requestId },
        deps
      );
    } catch (err) {
      log.helperLog("route " + route.name + " failed: " + err.message + " [request " + requestId + "]");
      respond(res, 500, serverError(requestId), null, requestId);
      return;
    }
    if (outcome && outcome.error) {
      respond(res, outcome.status || protocol.statusFor(outcome.error.code), protocol.errorBody(outcome.error.code, outcome.error.detail, requestId, null), null, requestId);
      return;
    }
    respond(res, (outcome && outcome.status) || 200, outcome ? outcome.body : null, null, requestId);
  }

  /**
   * A summary answer, always signed: x-lahe-proof-reply over the request's
   * nonce, the status and the body, keyed by the CLI secret, so the app can
   * tell the helper's answer (a 409 included) from a squatter's. No CORS
   * header: no page may read it.
   */
  function respondSigned(res, status, body, nonce, requestId) {
    var bytes = Buffer.from(JSON.stringify(body), "utf8");
    var headers = { "Content-Type": protocol.JSON_CONTENT_TYPE, "Cache-Control": "no-store" };
    if (requestId) headers[protocol.HEADER.REQUEST_ID] = requestId;
    var secret = cliSecret();
    if (secret) headers[protocol.HEADER.PROOF_REPLY] = authModule.replyProof(secret, nonce, status, bytes);
    res.writeHead(status, headers);
    res.end(bytes);
  }

  /**
   * At most `cap` bytes of a summary request's body: {bytes}, or {tooLarge}
   * without buffering more than the cap. A declared length past it is refused
   * unread; a longer stream is read to its end and dropped, so the answer
   * still reaches the caller on the same connection.
   */
  function readCappedBody(req, cap) {
    summaryCounters.bodiesRead += 1;
    var declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > cap) return Promise.resolve({ tooLarge: true });
    return new Promise(function (resolve, reject) {
      var chunks = [];
      var size = 0;
      var over = false;
      req.on("data", function (chunk) {
        if (over) return;
        size += chunk.length;
        if (size > cap) {
          over = true;
          chunks = null;
          resolve({ tooLarge: true });
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", function () {
        if (!over) resolve({ bytes: Buffer.concat(chunks) });
      });
      req.on("error", function (err) {
        if (!over) reject(err);
      });
    });
  }

  // One summary request. The header checks run before the body is read, so a
  // page's post is refused without the helper buffering a byte of it; then
  // the body, capped (the proof covers its bytes); then the whole check,
  // proof included, at the one auth.check call site; then the handler. Every
  // answer goes out through respondSigned, refusals included, and a 5xx says
  // only that it failed: the reason, which can name a path, stays in the log.
  async function handleSummary(req, res, route, url, requestId) {
    var given = req.headers[protocol.HEADER.PROOF_NONCE];
    var nonce = typeof given === "string" && protocol.PROOF.NONCE_PATTERN.test(given) ? given : "";
    var request = {
      routeName: route.name,
      headers: req.headers,
      review: null,
      method: req.method,
      path: url.pathname,
      target: req.url,
      body: Buffer.alloc(0),
      requestId: requestId
    };
    function refused(checked) {
      respondSigned(
        res,
        protocol.statusFor("AUTH_REFUSED"),
        { error: { code: "AUTH_REFUSED", detail: checked.check === protocol.CHECK.PROOF ? "the proof did not check" : "check " + checked.check + " failed" } },
        nonce,
        requestId
      );
    }
    function failed(err) {
      log.helperLog("route " + route.name + " failed: " + err.message + " [request " + requestId + "]");
      respondSigned(res, 500, { error: { code: "PROTO_SERVER_ERROR", detail: "the helper could not answer; its log says why" } }, nonce, requestId);
    }
    var headersChecked = auth.check(Object.assign({}, request, { headersOnly: true }));
    if (!headersChecked.ok) return refused(headersChecked);
    if (req.method === "POST") {
      var read;
      try {
        read = await bodyOf(req);
      } catch (err) {
        return failed(err);
      }
      if (read.tooLarge) {
        auth.refuse({ routeName: route.name, requestId: requestId }, "BODY_TOO_LARGE", "over " + SUMMARY_BODY_MAX_BYTES + " bytes");
        respondSigned(res, 413, { error: { code: "BODY_TOO_LARGE", detail: "the body is over " + SUMMARY_BODY_MAX_BYTES + " bytes" } }, nonce, requestId);
        return;
      }
      request.body = read.bytes;
    }
    var checked = auth.check(request);
    if (!checked.ok) return refused(checked);
    var body = null;
    if (request.body.length) {
      try {
        body = JSON.parse(request.body.toString("utf8"));
      } catch (err) {
        body = null;
      }
    }
    var query = {};
    url.searchParams.forEach(function (value, key) {
      query[key] = value;
    });
    var outcome;
    try {
      outcome = await routes.handlerFor(route.name)(
        { routeName: route.name, review: null, origin: null, query: query, body: body, requestId: requestId },
        deps
      );
    } catch (err) {
      return failed(err);
    }
    if (outcome && outcome.error) {
      respondSigned(res, outcome.status || protocol.statusFor(outcome.error.code), { error: { code: outcome.error.code, detail: outcome.error.detail } }, nonce, requestId);
      return;
    }
    respondSigned(res, (outcome && outcome.status) || 200, outcome ? outcome.body : null, nonce, requestId);
  }

  // One catalog request: body, the one auth.check call site's catalog branch,
  // then the handler. Every response goes out through respondCatalog, so no
  // path here can send a CORS header or leave off the page's policies.
  async function handleCatalog(req, res, match, url, requestId) {
    var route = match.route;
    var body = null;
    if (req.method === "POST") {
      var rawBody;
      try {
        rawBody = await bodyOf(req);
      } catch (err) {
        auth.refuse({ routeName: route.name, requestId: requestId }, "PROTO_BAD_REQUEST", err.message);
        respondCatalogJson(res, 400, protocol.errorBody("PROTO_BAD_REQUEST", err.message, requestId, null), requestId);
        return;
      }
      try {
        body = rawBody ? JSON.parse(rawBody) : null;
      } catch (err) {
        body = null;
      }
    }

    var checked = auth.check({
      routeName: route.name,
      headers: req.headers,
      review: null,
      method: req.method,
      path: url.pathname,
      requestId: requestId
    });
    if (!checked.ok) {
      respondCatalogJson(res, checked.status, protocol.errorBody(checked.code, null, requestId, checked.check), requestId);
      return;
    }

    var query = {};
    url.searchParams.forEach(function (value, key) {
      query[key] = value;
    });

    var outcome;
    try {
      outcome = await routes.handlerFor(route.name)(
        { routeName: route.name, review: null, origin: null, query: query, assetName: match.assetName, body: body, requestId: requestId },
        deps
      );
    } catch (err) {
      log.helperLog("route " + route.name + " failed: " + err.message + " [request " + requestId + "]");
      respondCatalogJson(res, 500, serverError(requestId), requestId);
      return;
    }

    if (outcome && outcome.catalogRaw) {
      respondCatalog(res, outcome.status || 200, outcome.catalogRaw.contentType, outcome.catalogRaw.bytes, requestId);
      return;
    }
    if (outcome && outcome.error) {
      respondCatalogJson(
        res,
        outcome.status || protocol.statusFor(outcome.error.code),
        protocol.errorBody(outcome.error.code, outcome.error.detail, requestId, null),
        requestId
      );
      return;
    }
    respondCatalogJson(res, (outcome && outcome.status) || 200, outcome ? outcome.body : null, requestId);
  }

  // The two optional checks: the port-80 forward and the .lahe names
  // (src/service/addresses.js). Each one proves itself before it is used.
  addresses = addressesModule.createAddresses(Object.assign({
    installed: installed,
    stateDir: dir,
    pagesPort: boundPagesPort,
    pagesServers: listeners.filter(function (entry) { return entry.kind === "pages"; }).map(function (entry) { return entry.server; }),
    log: function (line) { log.helperLog(line); },
    onChange: function () { reviews.writeReadyFile(readyDetails()); }
  }, opts.addresses || {}));
  took(function () { return addresses.close(); });
  // The name server binds now; the checks run on their own. A check can take
  // seconds (a lookup that times out), and the helper must not answer /health
  // for that long with no service.json: a CLI that sees /health and then reads
  // service.json for the pid would find nothing. Each check's result rewrites
  // service.json when it lands; until then nothing is proved.
  await addresses.listen();
  addresses.schedule();
  addresses.verifyNow().catch(function (err) { log.helperLog("address check failed: " + err.message); });
  // The helper modules that map a page to a file (the healer, the reload
  // check, rebuild, the handled check, the projection) ask the registry from
  // here on, for this state folder.
  pageRoutesModule.activate(dir, {
    sites: sites,
    pagesPort: boundPagesPort,
    printedPort: function () { return addresses ? addresses.printedPort() : boundPagesPort; },
    laheNames: function () { return !!addresses && addresses.laheNamesVerified(); },
    oldServers: oldServersHeld,
    // A review's records off the projector's kept fold, for "which file was
    // this record made on" (page_routes.fileOfItem) without reading the log.
    items: function (reviewId) { return projection.currentItems(deps, reviewId); }
  });
  took(function () { pageRoutesModule.deactivate(dir); });

  // Page-server processes from before stable addresses are stopped on every
  // start, each only after its own health probe proves it is the recorded
  // process (static_servers.stopLeftovers). Not awaited: the helper serves
  // while they go.
  staticServers.stopLeftovers(dir, { records: oldServers }).then(function (stopped) {
    if (stopped > 0) log.helperLog("stopped " + stopped + " page server" + (stopped === 1 ? "" : "s") + " left over from before stable addresses");
  }).catch(function (err) {
    log.helperLog("could not check for leftover page servers: " + err.message);
  });

  // The menu bar's summary looks at every review once, a slice at a time
  // between other work (summary.js, budgetMs), so the app's first poll after
  // a restart does not hold the helper for every review in one go.
  took(function () { summary.stop(); });
  summary.warm().catch(function (err) { log.helperLog("summary: could not look at the reviews ahead of the menu bar: " + err.message); });

  // The sweep of the Library's own idle sessions (architecture, Helper
  // lifetime). One beat at a time: a slow close must not overlap the next.
  // unref'd, so it never holds a process open on its own.
  function sweepLibrarySessions(atMs) {
    return catalogActionsInstance.sweepLibrarySessions(typeof atMs === "number" ? atMs : now());
  }
  // THE BEAT: one after the other, each caught by itself, so one that fails
  // costs only itself and the next beat runs all of them.
  var beatSteps = [
    ["Library sweep failed", function () { return sweepLibrarySessions(); }],
    ["the look at the reviews again failed", function () { return reviewFiles.tick(dir); }],
    // The menu bar app's rebuild-on-change check. It does nothing off macOS,
    // without the icon installed, or while a rebuild is already running, and
    // only an always-on helper owns an install to keep current.
    ["menu bar rebuild check failed", function () { return alwaysOn ? menubarModule.tick({ stateDir: dir }) : null; }]
  ];
  var beatFailures = logModule.createNoteOnce(log, "further failures on the 15-second beat are not logged until the helper restarts");
  var beating = false;
  async function beat() {
    if (beating) return;
    beating = true;
    for (var i = 0; i < beatSteps.length; i += 1) {
      try {
        await beatSteps[i][1]();
      } catch (err) {
        var line = beatSteps[i][0] + ": " + (err && err.message);
        beatFailures.say(line, line);
      }
    }
    beating = false;
  }
  // `opts.schedule` stands in for setInterval in a test, which then runs the
  // beat itself instead of waiting POLL_MS. This is the helper's one
  // 15-second timer; any other work on that beat is another step above.
  var schedule = typeof opts.schedule === "function" ? opts.schedule : setInterval;
  took(function () { if (!opts.schedule) clearInterval(sweepTimer); });
  var sweepTimer = schedule(beat, protocol.CATALOG.POLL_MS);
  if (sweepTimer && typeof sweepTimer.unref === "function") sweepTimer.unref();

  // The readiness file goes out once the helper is ready. Until then the last
  // helper's stays: it names a process that is gone, and a command that reads
  // it asks this port and hears `starting`.
  function readyDetails() {
    return {
      port: boundPort,
      started_at: startedAt,
      pages: pagesReport(),
      always_on: alwaysOn,
      install: installed && alwaysOn
        ? { system: installed.system, label: installed.label, login_item: installed.login_item || null }
        : null
    };
  }
  reviews.writeReadyFile(readyDetails());
  // The login item's start at login ends the hold the menu's Stop wrote. It
  // ends here, and not earlier: a start that fails on a taken port must not
  // end it. Every other start refused above while the marker stood, and the
  // menu's Start and `lahe install` remove it themselves.
  if (atLogin) loginItemModule.clearStopMarker(dir);
  // The windows the LAST helper was holding, read here so their 30 seconds
  // start when requests do (window-holders.ts).
  reviews.loadSessions();
  door.open();
  took(function () { stallClock.stop(); });
  stallClock.start();
  log.helperLog(
    "serving on http://" + host + ":" + boundPort + ", state directory " + dir + ", reviews " + reviewsHeld(reviews.list())
  );
  // What `lahe status` reports, said once at start for the log (V71): the
  // port, the ending printed and why, and whether addresses carry the port.
  var report = pagesReport();
  log.helperLog(
    "pages on port " + boundPagesPort + "; addresses print as <name>." + report.printed_ending +
      " because " + report.printed_ending_reason + "; " +
      (report.port_free.verified ? "printed without the port" : "printed with :" + boundPagesPort + " (port-80 forward: " + report.port_free.reason + ")")
  );
  log.helperLog(
    installed && alwaysOn
      ? "login item " + installed.label + " (" + installed.system + ") runs this helper; it does not stop when quiet"
      : alwaysOn
        ? "always on, with no install.json for this port"
        : "no login item: started on demand, and stops itself when nothing needs it"
  );
  if (!opts.quiet) {
    process.stdout.write("lahe serve listening on http://" + host + ":" + boundPort + "\n");
  }

  // The helper stops itself once nothing needs it (self_stop.js): after a
  // deferred last close once everything is quiet, and at once when its state
  // directory is gone. The two env knobs are for tests only.
  var selfStop = selfStopModule.createSelfStop({
    dir: dir,
    agentSessions: agentSessions,
    reviews: reviews,
    catalog: catalog,
    now: now,
    log: log,
    // service.json names this helper by these two; a state dir that still
    // does is ours, whatever its token says (a restored backup, a synced copy).
    owner: { pid: process.pid, started_at: startedAt },
    alwaysOn: alwaysOn,
    graceMs: typeof opts.selfStopGraceMs === "number" ? opts.selfStopGraceMs : envMs("LAHE_SELF_STOP_GRACE_MS"),
    sweepMs: typeof opts.selfStopSweepMs === "number" ? opts.selfStopSweepMs : envMs("LAHE_SELF_STOP_SWEEP_MS"),
    onStop: function (reason) {
      if (reason === selfStopModule.REASON.STATE_DIR_GONE) {
        // Said on stderr, not in helper.log: writing the log would make the
        // directory again.
        process.stderr.write("lahe serve: the state directory " + dir + " is gone; stopping\n");
      }
      helperHandle.close().then(function () {
        if (typeof opts.onSelfStop === "function") opts.onSelfStop(reason);
      });
    }
  });
  selfStop.start();

  var closing = null;
  var helperHandle = {
    port: boundPort,
    host: host,
    url: "http://" + host + ":" + boundPort,
    dir: dir,
    log: log,
    reviews: reviews,
    // The Library state (token, port, last list). Tests and Task 2.1 reach it
    // here; it is never written anywhere.
    catalog: catalog,
    // The summary routes' body reads, for tests.
    summaryCounters: summaryCounters,
    // The sweep, run by hand: the helper runs it every POLL_MS on its own, and
    // tests drive it with the time they choose.
    sweepLibrarySessions: sweepLibrarySessions,
    server: server,
    // Stable addresses: the bound pages port, the
    // registry, and every listener's address.
    pagesPort: boundPagesPort,
    sites: sites,
    listeners: function () {
      return listeners.map(function (entry) {
        var a = entry.server.address();
        return { kind: entry.kind, address: a.address, port: a.port };
      });
    },
    close: function () {
      // Once: a self-stop and the caller's own close may both ask.
      if (closing) return closing;
      if (!opts.schedule) clearInterval(sweepTimer);
      selfStop.stop();
      stallClock.stop();
      summary.stop();
      pageRoutesModule.deactivate(dir);
      reviewFiles.release(dir);
      closing = Promise.all([closeListeners(), addresses ? addresses.close() : null]).then(function () { reviews.stop(); });
      return closing;
    },
    // The address options' proofs (addresses.js), for tests to run by hand.
    addresses: function () { return addresses; },
    // The self-stop's own look, run by hand. Tests only.
    checkSelfStop: function () { return selfStop.check(); }
  };
  return helperHandle;
}

/**
 * Is a helper already answering on this port?
 *
 * `serve` is idempotent (0A-wire's Q1: `add` starts the helper when it is not
 * already up), and idempotent means the second call reports the running one
 * rather than dying on EADDRINUSE.
 */
// One probe's limit. Without one, a port that accepts and never answers holds a
// wait-for-start loop past its own deadline, which once held a unit run for a
// day (LAHE-unit-run-timeout). Only a loop that reads null as "no answer yet,
// keep waiting" may use this: a command that has to know whether there is a
// helper asks findHelper (src/cli/ask_helper.js), which tells "none" from "busy".
var HEALTH_PROBE_TIMEOUT_MS = 5000;
// Between two asks of a helper that says it is starting.
var STARTING_PAUSE_MS = 100;

async function probeHealth(host, port, options) {
  var signal = AbortSignal.timeout((options && options.timeoutMs) || HEALTH_PROBE_TIMEOUT_MS);
  for (;;) {
    try {
      var res = await fetch("http://" + host + ":" + port + protocol.BASE + "/health", {
        headers: { host: host + ":" + port },
        signal: signal
      });
      if (!res.ok) return null;
      var body = await res.json();
      if (!body || !body.ok) return null;
      // Still reading its reviews: there is a helper, and its service.json is
      // not written yet. Every caller goes on to use both, so wait for it.
      if (body.starting !== true) return body;
    } catch (err) {
      return null;
    }
    await new Promise(function (resolve) { setTimeout(resolve, STARTING_PAUSE_MS); });
  }
}

// Started directly (the harness spawns this file), so read the environment the
// harness sets and serve. `LAHE_PORT` and `--port` both work; 0 means "any", and
// only tests ask for that.
if (require.main === module) {
  var argv = process.argv.slice(2);
  var portArg = null;
  for (var i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--port" && argv[i + 1] !== undefined) portArg = Number(argv[i + 1]);
    else if (argv[i].indexOf("--port=") === 0) portArg = Number(argv[i].slice("--port=".length));
  }
  if (portArg === null && process.env.LAHE_PORT) portArg = Number(process.env.LAHE_PORT);

  var splitList = function (value) {
    return String(value || "")
      .split(",")
      .map(function (entry) {
        return entry.trim();
      })
      .filter(Boolean);
  };

  // Test-only: a JSON map of {reviewId: agentSessionId}, so a browser test can
  // stand up a review whose wake feed is real (the ordinary LAHE_REVIEWS
  // shortcut leaves every review owned by the synthetic "legacy" session,
  // which has no feed and no owner, so a wake-line assertion against it would
  // pass whether or not the code under test does anything at all).
  var reviewSessions = null;
  if (process.env.LAHE_REVIEW_SESSIONS) {
    try {
      reviewSessions = JSON.parse(process.env.LAHE_REVIEW_SESSIONS);
    } catch (err) {
      reviewSessions = null;
    }
  }

  serve({
    port: portArg === null || Number.isNaN(portArg) ? protocol.DEFAULT_PORT : portArg,
    stateDir: process.env.LAHE_STATE_DIR,
    reviews: splitList(process.env.LAHE_REVIEWS),
    origins: splitList(process.env.LAHE_ALLOWED_ORIGINS),
    reviewSessions: reviewSessions,
    // Stopped itself (self_stop.js): the listener is already closed.
    onSelfStop: function () { process.exit(0); }
  })
    .then(function (helper) {
      // Test workers spawn the service with one IPC descriptor. That channel
      // is the worker's ownership lease: when the worker is interrupted or
      // crashes, close this test-only helper too. Ordinary product helpers are
      // launched without IPC, so their lifetime remains controlled by agent
      // sessions and explicit shutdown.
      if (typeof process.send === "function") {
        process.once("disconnect", function () {
          helper.close().then(function () {
            process.exit(0);
          });
        });
      }
    })
    .catch(function (err) {
      process.stderr.write("lahe serve: " + (err && err.stack ? err.stack : String(err)) + "\n");
      process.exit(1);
    });
}

module.exports = {
  VERSION: VERSION,
  loadLibrary: loadLibrary,
  MAX_BODY_BYTES: MAX_BODY_BYTES,
  serve: serve,
  pagesPortFrom: pagesPortFrom,
  probeHealth: probeHealth,
  HEALTH_PROBE_TIMEOUT_MS: HEALTH_PROBE_TIMEOUT_MS
};
