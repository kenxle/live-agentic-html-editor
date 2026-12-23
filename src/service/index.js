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
// A REQUEST is handled by src/server/http/: dispatch.ts decides which kind of
// route it is, and every kind goes through the one auth.check. This file
// starts the server, keeps its timers and stops it.
//
// Node-only.

"use strict";

var http = require("node:http");
var fs = require("node:fs");
var path = require("node:path");

var protocol = require("../shared/protocol.js");
var manifest = require("../shared/manifest.js");
var stateDirModule = require("./state_dir.js");
var logModule = require("./log.js");
var reviewsModule = require("./reviews.js");
var reviewFiles = require("./review_files.js");
var dispatchModule = require("../server/http/dispatch.ts");
var bodiesModule = require("../server/http/bodies.ts");
var pageAddressesModule = require("../server/http/page-addresses.ts");
var cliSecretModule = require("../server/sites/cli-secret.ts");
var authModule = require("./auth.js");
var projection = require("./projection.js");
var agentSessionsModule = require("./agent_sessions.js");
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
  var stallClock = stallClockModule.createStallClock({ onStall: function (late) { reviews.stalled(late); } });
  function laheNamesVerified() { return !!addresses && addresses.laheNamesVerified(); }
  var dispatch = dispatchModule.createDispatch({
    log: log,
    starting: { version: VERSION, startedAt: startedAt, alwaysOn: alwaysOn, stateId: stateId },
    pagesPort: function () { return boundPagesPort; },
    laheNames: laheNamesVerified,
    beforeEach: function () { stallClock.look(); }
  });
  var door = dispatch.door;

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
    var created = http.createServer(dispatch.answer(kind));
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

  var pageAddresses = pageAddressesModule.createPageAddresses({
    dir: dir,
    reviews: reviews,
    sites: sites,
    pagesPort: boundPagesPort,
    addresses: { laheNamesVerified: laheNamesVerified }
  });
  // The Library token (the D11 amendment), minted in memory for this helper's
  // life only. library.lahe.localhost answers at the pages port.
  var catalog = authModule.createCatalogState();
  catalog.port = boundPort;
  catalog.pagesPort = boundPagesPort;
  // The clock every Library action, the sweep and the CLI proof's window read.
  var now = typeof opts.now === "function" ? opts.now : function () { return Date.now(); };
  // The CLI secret, read again only when its file moved. The menu bar signs
  // every poll with it and every answer is signed back.
  var cliSecret = cliSecretModule.createHeldSecret(dir);
  var auth = authModule.createAuth({
    log: log,
    reviews: reviews,
    catalog: catalog,
    cliSecret: cliSecret,
    siteOriginAllowed: pageAddresses.siteOriginAllowed,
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
    laheNamesVerified: laheNamesVerified
  };

  dispatch.ready({
    auth: auth,
    addresses: pageAddresses,
    deps: deps,
    log: log,
    cliSecret: cliSecret,
    alwaysOn: alwaysOn,
    stateId: stateId,
    pages: pageRoutes
  });

  // 3A's projector: it folds every review's reply files on protocol.REPLY_POLL's
  // interval and rewrites review.json whenever a review's log moves. One line,
  // here, because the agent loop has to run for the life of the helper rather
  // than only while a page happens to be asking something.
  projection.startWatching(deps);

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
    laheNames: laheNamesVerified,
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
    // Request bodies read so far: a test's proof that a refused post is
    // turned away before its body is.
    bodiesBegun: dispatch.bodiesBegun,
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
  MAX_BODY_BYTES: bodiesModule.BODY_MAX_BYTES,
  serve: serve,
  pagesPortFrom: pagesPortFrom,
  probeHealth: probeHealth,
  HEALTH_PROBE_TIMEOUT_MS: HEALTH_PROBE_TIMEOUT_MS
};
