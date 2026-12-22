/*
 * read-when: Changing the per-request checks the helper runs, or when a request is refused and you need to know which check refused it.
 */

// The per-request check block, and the named refusal in the helper log.
//
// Owner: 1A. Architecture D11: loopback is not a boundary, so the page proves
// itself on EVERY request, with no exceptions. Any page the browser has open can
// talk to a local port, and a preflight is a convention only browsers follow, so
// none of it is checked in the browser.
//
// THE CHECKS ARE NOT IMPLEMENTED HERE. They are one pure function in
// src/shared/protocol.js (checkRequest), which is where the wire is pinned. This
// module does the two things the helper adds on top:
//
//   1. It calls that function for every request, on every route, with no branch
//      that skips it. A helper that implements five checks and forgets the sixth
//      is the failure this arrangement exists to make impossible: there is one
//      call site and it either ran or it did not.
//   2. It appends a line to the helper log NAMING THE CHECK THAT FAILED. That
//      line is the whole reason AC8 (outside cannot get in) is judgeable by
//      someone reading a file rather than being asked to trust the code.
//
// Absent configuration fails closed: a review nobody registered has no token to
// check against, so it is refused rather than defaulted.
//
// Node-only.

"use strict";

var crypto = require("node:crypto");

var protocol = require("../shared/protocol.js");
var logModule = require("./log.js");

/**
 * The check block for one helper.
 *
 * @param {{log: object, reviews: object}} options
 *   `log` is log.js's event log (for helperLog), `reviews` is reviews.js's
 *   registry (for the token and origin configuration).
 */
function createAuth(options) {
  var opts = options || {};
  if (!opts.log) throw new Error("createAuth: log is required");
  if (!opts.reviews) throw new Error("createAuth: reviews is required");
  var log = opts.log;
  var reviews = opts.reviews;
  var now = typeof opts.now === "function" ? opts.now : function () { return Date.now(); };
  // The CLI proof's nonces, each until its timestamp leaves the window. They
  // are in memory only, so a proof signed before this helper started is
  // refused outright: a proof captured just before a restart cannot replay
  // against the new helper's empty cache. The app's first poll after a start
  // may be refused once; its next one is signed after the start.
  var proofNonces = createNonceCache();
  var proofNotBefore = now();
  // One line per distinct refusal, capped: any web page can send requests that
  // are refused, as many and as varied as it likes.
  // An identical refusal is logged up to REFUSAL_REPEATS times: a page's
  // no-cors fetch and its beacon are the same request, and each is evidence.
  var refusals = logModule.createNoteOnce(log, "further refusals are not logged until the helper restarts", {
    repeats: logModule.REFUSAL_REPEATS
  });

  /**
   * Check one request.
   *
   * @param {{routeName: string, headers: object, review: string|null,
   *          method: string, requestId: string}} request
   * @returns {{ok: true, review: string|null, origin: string|null}} or
   *          {{ok: false, check: string, code: string, log: string, status: number}}
   */
  function check(request) {
    var req = request || {};

    // The Library's routes run their own check block (the D11 amendment): a
    // different credential, and the per-route table in protocol.CATALOG_ROUTES.
    // Still this one call site, so no route reaches a handler unchecked.
    if (protocol.route(req.routeName).auth === protocol.AUTH.CATALOG_TOKEN) {
      var catalogResult = checkCatalogRequest(req, opts.catalog || null);
      if (catalogResult.ok) return catalogResult;
      return refused(req, catalogResult);
    }

    // The menu bar's summary routes: a signed request, never a page.
    if (protocol.route(req.routeName).auth === protocol.AUTH.CLI_PROOF) {
      var proofResult = checkProofRequest(
        req,
        typeof opts.cliSecret === "function" ? opts.cliSecret() : null,
        now(),
        proofNonces,
        proofNotBefore
      );
      if (proofResult.ok) return proofResult;
      return refused(req, proofResult);
    }

    // site.bind (stable addresses): the CLI secret, never a page.
    if (protocol.route(req.routeName).auth === protocol.AUTH.CLI_SECRET) {
      var siteResult = checkSiteRequest(req, typeof opts.cliSecret === "function" ? opts.cliSecret() : null);
      if (siteResult.ok) return siteResult;
      return refused(req, siteResult);
    }

    // A review this helper does not hold may still be one `add` minted on disk a
    // moment ago, after the helper started. Look for it once before the check
    // block refuses it, so a second review does not cost a restart of a helper
    // that may be holding someone else's live review. The look is free when the
    // review is already held, and reviews.js bounds it for every other case.
    // Nothing is widened by it: the token and origin checks below are unchanged
    // and still decide the request.
    reviews.ensureKnown(req.review);

    var result = protocol.checkRequest(
      { routeName: req.routeName, headers: req.headers, review: req.review },
      reviews.configOf(req.review)
    );

    if (result.ok) return result;
    // A PAGE ON A STABLE ADDRESS. Its origin is a site's name, which no review
    // lists: the registry decides instead, and only for the review the site's
    // page rule could hand that page (src/service/page_routes.js). Every other
    // check above has already passed by the time the origin is the one left.
    if (result.check === protocol.CHECK.ORIGIN && typeof opts.siteOriginAllowed === "function") {
      var origin = headerOf(req.headers, protocol.HEADER.ORIGIN);
      if (typeof origin === "string" && opts.siteOriginAllowed(req.review, origin)) {
        return { ok: true, review: req.review, origin: origin };
      }
    }
    return refused(req, result);
  }

  /**
   * Would the origin check pass for a page at this origin, on this review?
   * What health tells a page about its own address (address_known), by the
   * same two rules check() applies. A review nobody registered, and one whose
   * list does not hold the origin, answer the same.
   */
  function addressKnown(review, origin) {
    if (protocol.originRegistered(reviews.configOf(review), review, origin)) return true;
    return typeof opts.siteOriginAllowed === "function" && opts.siteOriginAllowed(review, origin) === true;
  }

  function refused(req, result) {
    // THE NAMED REFUSAL. protocol.checkRequest builds the sentence, because the
    // check names belong to the wire and not to the helper; this adds who asked.
    //
    // The request-supplied values (path, method, request id, origin) are
    // attacker-controlled, so each is JSON.stringify'd and capped before it joins
    // the line (finding 8). helperLog neutralizes control characters as a second
    // layer, including in result.log, which carries the review id built upstream.
    var what = field(String(req.method || "-") + " " + String(req.path || req.routeName || "-"));
    var from = field(headerOrNone(req.headers, protocol.HEADER.ORIGIN));
    // The same request again (same refusal, path, origin and headers) is
    // logged up to REFUSAL_REPEATS times; a request that differs in any header
    // is its own line. The key is a hash, so no token is held in memory by it.
    refusals.say(
      crypto.createHash("sha256").update(result.log + "\u0000" + what + "\u0000" + from + "\u0000" + headerKey(req.headers)).digest("hex"),
      result.log + " [request " + field(req.requestId) + ", " + what + ", origin " + from + "]"
    );

    return {
      ok: false,
      check: result.check,
      code: result.code,
      log: result.log,
      status: protocol.statusFor(result.code)
    };
  }

  function headerKey(headers) {
    if (!headers || typeof headers !== "object") return "";
    return Object.keys(headers).sort().map(function (name) { return name + "=" + String(headers[name]); }).join("\u0000");
  }

  function headerOrNone(headers, name) {
    if (!headers) return "none";
    var value = headers[name];
    if (value === undefined || value === null || value === "") return "none";
    return value;
  }

  // One attacker-controlled value, delimited and capped for the helper log
  // (finding 8). JSON.stringify quotes and escapes it; the cap keeps a runaway
  // value from flooding the line even before helperLog's own cap.
  var FIELD_MAX = 200;
  function field(value) {
    return JSON.stringify(String(value === undefined || value === null ? "-" : value).slice(0, FIELD_MAX));
  }

  /** Anything the helper refuses for a reason that is not a wire check. */
  function refuse(request, code, detail) {
    var req = request || {};
    log.helperLog(
      "refused " +
        field(req.routeName || req.path || "-") +
        ": " +
        code +
        (detail ? " (" + field(detail) + ")" : "") +
        " [request " +
        field(req.requestId) +
        "]"
    );
    return { ok: false, check: null, code: code, status: protocol.statusFor(code), log: null };
  }

  return { check: check, addressKnown: addressKnown, refuse: refuse };
}

// ---------------------------------------------------------------------------
// The Library token (the D11 amendment)
// ---------------------------------------------------------------------------

/**
 * The helper's Library state: the token, the port it answers on, and the last
 * authenticated catalog.list.
 *
 * The token is minted here, in memory, once per helper start. It is never
 * written to disk: the served page is the only place it exists, so a helper
 * restart refuses the old page's token and the page asks for a reload.
 *
 * `port` is set by serve() once the listener is bound; until then every catalog
 * request fails the Host check, which is the closed default.
 */
function createCatalogState() {
  var seenAt = null;
  return {
    token: crypto.randomBytes(32).toString("hex"),
    port: null,
    // The pages port, set by serve() once it is bound. Until then
    // library.lahe.localhost fails the Host check.
    pagesPort: null,
    /** Task 2.1's list handler calls this on an authenticated list. */
    markSeen: function (now) {
      seenAt = (now instanceof Date ? now : new Date(now)).toISOString();
    },
    seenAt: function () {
      return seenAt;
    }
  };
}

// Node lowercases incoming header names; a test or caller passing an object
// with other casing still gets the same answer.
function headerOf(headers, name) {
  if (!headers) return null;
  var lower = String(name).toLowerCase();
  var keys = Object.keys(headers);
  for (var i = 0; i < keys.length; i += 1) {
    if (keys[i].toLowerCase() === lower) return headers[keys[i]];
  }
  return null;
}

// Constant-time comparison. Lengths differ only for a wrong token, and the
// token is a fixed-length mint, so length carries nothing.
function sameToken(presented, expected) {
  var a = Buffer.from(presented, "utf8");
  var b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function refusal(name, detail, routeName) {
  var c = protocol.CHECKS.filter(function (entry) {
    return entry.name === name;
  })[0];
  return {
    ok: false,
    check: name,
    code: c.code,
    log: "refused " + routeName + ": check " + name + " failed" + (detail ? " (" + detail + ")" : "")
  };
}

/**
 * Is this Host one the Library answers to? The loopback names at the helper's
 * own port, compared in lower case as they always were. The library name is
 * compared exactly as sent: a Host with capitals never passed dispatch, and
 * "library" is the only name that reaches the Library.
 */
function catalogHostAllowed(host, hostLower, port, catalog) {
  if (port !== null && (hostLower === "127.0.0.1:" + port || hostLower === "localhost:" + port)) return true;
  var pagesPort = catalog && typeof catalog.pagesPort === "number" ? catalog.pagesPort : null;
  var library = protocol.PAGES.LIBRARY_NAME + "." + protocol.PAGES.SUFFIX;
  // No port is the port-free address: the port 80 forward delivers it to the
  // pages port. A *.localhost name cannot be rebound, so it is as safe as the
  // form with the port.
  return pagesPort !== null && (host === library + ":" + pagesPort || host === library);
}

/**
 * The Library's check block, one pure function, per the route's `checks`.
 *
 * Order: Host, Sec-Fetch-Site, client header, content type, token, Origin.
 *
 * - Host is exactly 127.0.0.1:<port> or localhost:<port> at the helper's actual
 *   port, on every catalog route, or library.lahe.localhost:<pages port> (or
 *   with no port, through the port 80 forward). The page carries the token, so
 *   a DNS-rebound name must not be able to load it, and no other name, a
 *   document's included, ever matches.
 * - Sec-Fetch-Site is set by the browser, never by a script. The API routes take
 *   exactly same-origin: a document under review on another loopback port sends
 *   same-site and is refused. A missing value is refused. The Library page
 *   alone (top_level_navigation) opens for any top-level navigation, from any
 *   site: Sec-Fetch-Mode navigate with Sec-Fetch-Dest document, whatever
 *   Sec-Fetch-Site says, or no Sec-Fetch header at all. It is still refused to
 *   a fetch or an iframe. That is safe because a cross-site navigation cannot
 *   read the page it loads, and the page cannot be framed, cuts off its opener
 *   (Cross-Origin-Opener-Policy) and reads nothing from its URL.
 * - The client header must be CLIENT_CATALOG, which the per-review routes do not
 *   accept, and the token is compared in full.
 * - Origin on a POST must equal "http://" + the request's own Host.
 *
 * The token never enters a log line or a detail.
 *
 * @param {{routeName: string, headers: object}} request
 * @param {{token: string, port: number}|null} catalog
 */
function checkCatalogRequest(request, catalog) {
  var req = request || {};
  var r = protocol.route(req.routeName);
  var checks = r.checks || {};
  var headers = req.headers || {};

  var host = headerOf(headers, protocol.HEADER.HOST);
  var hostLower = typeof host === "string" ? host.toLowerCase() : "";
  var port = catalog && typeof catalog.port === "number" ? catalog.port : null;
  if (!catalogHostAllowed(host, hostLower, port, catalog)) {
    return refusal(protocol.CHECK.HOST, String(host), r.name);
  }

  var site = headerOf(headers, protocol.HEADER.SEC_FETCH_SITE);
  var siteOk = typeof site === "string" && (checks.sec_fetch_site || []).indexOf(site) !== -1;
  if (!siteOk && checks.top_level_navigation) {
    var mode = headerOf(headers, protocol.HEADER.SEC_FETCH_MODE);
    var dest = headerOf(headers, protocol.HEADER.SEC_FETCH_DEST);
    var navigation = mode === "navigate" && dest === "document";
    var noMetadata = site === null && mode === null && dest === null;
    siteOk = navigation || noMetadata;
  }
  if (!siteOk) {
    return refusal(protocol.CHECK.SEC_FETCH_SITE, site ? String(site) : "none", r.name);
  }

  if (checks.token) {
    if (headerOf(headers, protocol.HEADER.CLIENT) !== protocol.CLIENT_CATALOG) {
      return refusal(protocol.CHECK.CUSTOM_HEADER, null, r.name);
    }
  }
  if (checks.json_body) {
    var ct = String(headerOf(headers, protocol.HEADER.CONTENT_TYPE) || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (ct !== protocol.JSON_CONTENT_TYPE) return refusal(protocol.CHECK.CONTENT_TYPE, ct || "none", r.name);
  }
  if (checks.token) {
    var presented = headerOf(headers, protocol.HEADER.TOKEN);
    if (
      !catalog ||
      typeof catalog.token !== "string" ||
      !catalog.token ||
      typeof presented !== "string" ||
      !sameToken(presented, catalog.token)
    ) {
      return refusal(protocol.CHECK.TOKEN, null, r.name);
    }
  }
  if (checks.origin === "exact") {
    var origin = headerOf(headers, protocol.HEADER.ORIGIN);
    if (typeof origin !== "string" || origin !== "http://" + host) {
      return refusal(protocol.CHECK.ORIGIN, origin ? String(origin) : "none", r.name);
    }
  }

  // No origin is handed back: nothing on a catalog route echoes one, so no
  // response can grow a CORS header from it.
  return { ok: true, review: null, origin: null };
}

/**
 * site.bind's check block (stable addresses). Order: Host, Origin, client
 * header, content type, the CLI secret.
 *
 * - Host is a loopback name, as for every API route.
 * - ANY Origin header is refused. A browser sends one on every cross-origin
 *   fetch and on every POST, so a page can never reach this route, whatever
 *   token it holds. The CLI sends none.
 * - The client header is CLIENT_CLI.
 * - The secret is read from the state folder's owner-only file, so only a
 *   process that can read that folder can name a folder to serve.
 *
 * The secret never enters a log line or a detail.
 *
 * @param {{routeName: string, headers: object}} request
 * @param {string|null} secret
 */
function checkSiteRequest(request, secret) {
  var req = request || {};
  var r = protocol.route(req.routeName);
  var headers = req.headers || {};
  var host = headerOf(headers, protocol.HEADER.HOST);
  if (!protocol.hostAllowed(host)) return refusal(protocol.CHECK.HOST, String(host), r.name);
  var origin = headerOf(headers, protocol.HEADER.ORIGIN);
  if (origin !== null && origin !== undefined) {
    return refusal(protocol.CHECK.ORIGIN, String(origin).slice(0, 200), r.name);
  }
  if (headerOf(headers, protocol.HEADER.CLIENT) !== protocol.CLIENT_CLI) {
    return refusal(protocol.CHECK.CUSTOM_HEADER, null, r.name);
  }
  var ct = String(headerOf(headers, protocol.HEADER.CONTENT_TYPE) || "").split(";")[0].trim().toLowerCase();
  if (ct !== protocol.JSON_CONTENT_TYPE) return refusal(protocol.CHECK.CONTENT_TYPE, ct || "none", r.name);
  var presented = headerOf(headers, protocol.HEADER.CLI_SECRET);
  if (typeof secret !== "string" || !secret || typeof presented !== "string" || !sameToken(presented, secret)) {
    return refusal(protocol.CHECK.TOKEN, null, r.name);
  }
  return { ok: true, review: null, origin: null };
}

// ---------------------------------------------------------------------------
// The CLI proof (the menu bar app)
// ---------------------------------------------------------------------------
//
// The wire is docs/CONTRACTS.md's, and test/fixtures/menubar/proof_vectors.json
// pins every intermediate value: the fake helper and the Swift app assert the
// same vectors, so the three cannot drift apart.

/** Lowercase hex SHA-256 of bytes (a Buffer) or of a string's UTF-8. */
function sha256Hex(bytes) {
  return crypto.createHash("sha256").update(bytes === undefined || bytes === null ? "" : bytes).digest("hex");
}

/** Lowercase hex HMAC-SHA256 of `text`, keyed by the secret's UTF-8 bytes. */
function hmacHex(secret, text) {
  return crypto.createHmac("sha256", Buffer.from(secret, "utf8")).update(text, "utf8").digest("hex");
}

/** What a request's proof signs. */
function proofSignedString(method, target, ts, nonce, bodySha256) {
  return [protocol.PROOF.REQUEST_PREFIX, String(method), String(target), String(ts), String(nonce), bodySha256].join("\n");
}

/** What an answer's proof signs. */
function replySignedString(nonce, status, bodySha256) {
  return [protocol.PROOF.REPLY_PREFIX, String(nonce), String(status), bodySha256].join("\n");
}

/** The x-lahe-proof-reply value for an answer. */
function replyProof(secret, nonce, status, bodyBytes) {
  return hmacHex(secret, replySignedString(nonce, status, sha256Hex(bodyBytes)));
}

/**
 * Nonces seen inside the window, each kept until its own timestamp leaves the
 * window, after which the timestamp check refuses a replay anyway. Only a
 * proof that checked is ever added, so nobody without the key can fill it.
 */
function createNonceCache() {
  var held = new Map();
  return {
    seen: function (nonce, nowMs) {
      held.forEach(function (until, key) {
        if (until < nowMs) held.delete(key);
      });
      return held.has(nonce);
    },
    add: function (nonce, tsMs) {
      held.set(nonce, tsMs + protocol.PROOF.WINDOW_MS);
    }
  };
}

/**
 * The summary routes' check block, one function. Order: Host, Sec-Fetch,
 * Origin (where the route refuses one), the raw secret, content type, then
 * the proof: well formed, not signed before the helper started, within the
 * window, signed by the key, and a nonce not seen in the window.
 *
 * `headersOnly` stops before the proof. The helper asks that first, so a
 * request a header refuses is turned away before its body is read.
 *
 * The secret never enters a log line or a detail.
 *
 * @param {{routeName: string, headers: object, method: string, target: string,
 *          body?: Buffer, headersOnly?: boolean}} request `target` is the path
 *   with its query exactly as sent; `body` the raw bytes
 * @param {string|null} secret the trimmed cli-secret
 * @param {number} nowMs
 * @param {object} nonces a createNonceCache()
 * @param {number} [notBeforeMs] the helper's start: an earlier proof is refused
 */
function checkProofRequest(request, secret, nowMs, nonces, notBeforeMs) {
  var req = request || {};
  var r = protocol.route(req.routeName);
  var headers = req.headers || {};
  var host = headerOf(headers, protocol.HEADER.HOST);
  if (!protocol.hostAllowed(host)) return refusal(protocol.CHECK.HOST, String(host), r.name);
  var fetchHeader = [protocol.HEADER.SEC_FETCH_SITE, protocol.HEADER.SEC_FETCH_MODE, protocol.HEADER.SEC_FETCH_DEST].filter(function (name) {
    return headerOf(headers, name) !== null;
  })[0];
  if (fetchHeader) return refusal(protocol.CHECK.SEC_FETCH, fetchHeader + " is a browser's", r.name);
  var origin = headerOf(headers, protocol.HEADER.ORIGIN);
  if (r.refuse_origin && origin !== null) return refusal(protocol.CHECK.ORIGIN, String(origin).slice(0, 200), r.name);
  if (headerOf(headers, protocol.HEADER.CLI_SECRET) !== null) {
    return refusal(protocol.CHECK.PROOF, "the raw secret is refused here", r.name);
  }
  if (r.mutating) {
    var ct = String(headerOf(headers, protocol.HEADER.CONTENT_TYPE) || "").split(";")[0].trim().toLowerCase();
    if (ct !== protocol.JSON_CONTENT_TYPE) return refusal(protocol.CHECK.CONTENT_TYPE, ct || "none", r.name);
  }
  if (req.headersOnly === true) return { ok: true, review: null, origin: null };
  var ts = headerOf(headers, protocol.HEADER.PROOF_TS);
  var nonce = headerOf(headers, protocol.HEADER.PROOF_NONCE);
  var mac = headerOf(headers, protocol.HEADER.PROOF);
  if (
    typeof ts !== "string" || !protocol.PROOF.TS_PATTERN.test(ts) ||
    typeof nonce !== "string" || !protocol.PROOF.NONCE_PATTERN.test(nonce) ||
    typeof mac !== "string" || !protocol.PROOF.MAC_PATTERN.test(mac)
  ) {
    return refusal(protocol.CHECK.PROOF, "no proof", r.name);
  }
  if (typeof secret !== "string" || !secret) return refusal(protocol.CHECK.PROOF, "no cli-secret to check against", r.name);
  var tsMs = Number(ts);
  if (typeof notBeforeMs === "number" && tsMs < notBeforeMs) return refusal(protocol.CHECK.PROOF, "signed before the helper started", r.name);
  if (Math.abs(nowMs - tsMs) > protocol.PROOF.WINDOW_MS) return refusal(protocol.CHECK.PROOF, "outside the window", r.name);
  var expected = hmacHex(secret, proofSignedString(req.method, req.target, ts, nonce, sha256Hex(req.body)));
  if (!sameToken(mac, expected)) return refusal(protocol.CHECK.PROOF, "the signature does not check", r.name);
  if (nonces.seen(nonce, nowMs)) return refusal(protocol.CHECK.PROOF, "a nonce already used", r.name);
  nonces.add(nonce, tsMs);
  return { ok: true, review: null, origin: null };
}

module.exports = {
  checkSiteRequest: checkSiteRequest,
  checkProofRequest: checkProofRequest,
  createNonceCache: createNonceCache,
  sha256Hex: sha256Hex,
  hmacHex: hmacHex,
  proofSignedString: proofSignedString,
  replySignedString: replySignedString,
  replyProof: replyProof,
  createAuth: createAuth,
  createCatalogState: createCatalogState,
  checkCatalogRequest: checkCatalogRequest
};
