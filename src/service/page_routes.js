/*
 * read-when: Changing how the helper serves pages by site name, or when a page, image or link does not load.
 */

// Pages served by the helper itself, at http://<name>.lahe.localhost:<port>/<path>.
//
// Architecture: docs/features/20261011.02_stable_addresses/02_architecture_stable_addresses.md,
// "Serving a request" and "Which review answers on a page". A SITE (sites.js)
// is what one page server served before: one root folder, or one notes page.
// Paths under a site are the paths that page server used, so every link,
// image and recorded page path keeps working; only the origin changes.
//
// THE SERVING HALF OF static_servers.js LIVES HERE. The pieces both need while
// page servers still exist (the script tag, the MIME table, the library path)
// are defined here and static_servers.js reads them from this file.
//
// A GET NEVER MAKES A NAME AND NEVER CHANGES A REVIEW. The only thing a request
// may write is the site's own mount and linked-file tables, when a rendered
// Markdown page links to a new folder: the same thing a page server wrote to
// its own record before.
//
// Node-only.

"use strict";

var fs = require("node:fs");
var stream = require("node:stream");
var path = require("node:path");

var protocol = require("../shared/protocol.js");
var markers = require("../shared/markers.js");
var record = require("../shared/record.js");
var scriptLine = require("../shared/script_line.js");
var stateDir = require("./state_dir.js");
var markdown = require("./markdown.js");
var pandoc = require("./pandoc.js");
var markdownLinks = require("./markdown_links.js");
var reviewFiles = require("./review_files.js");
var siteIndex = require("./site_index.js");
var siteRegistry = require("../server/sites/site-registry.ts");
var pagePaths = require("../server/sites/page-paths.ts");
var recordedFilesModule = require("../server/sites/recorded-files.ts");
var goneWorktree = require("../server/sites/gone-worktree.ts");
var movedPage = require("../server/sites/moved-page.ts");
var oldOrigins = require("../server/sites/old-origins.ts");
var pageFiles = require("../server/sites/page-files.ts");
var fileReview = require("../server/sites/file-review.ts");
var pageRecordsModule = require("../server/sites/page-records.ts");
var namedFiles = require("../server/sites/named-files.ts");
var styles = require("./styles.js");
var tabIcon = require("./tab_icon.js");
var heal = require("./heal.js");
var manifest = require("../shared/manifest.js");
var logModule = require("./log.js");

var MOUNT_ROOT = pagePaths.MOUNT_ROOT;
var activeFor = siteRegistry.activeFor;
var registryFor = siteRegistry.registryFor;
var decodePath = pagePaths.decodePath;
var locate = pagePaths.locate;
var candidateOf = pagePaths.candidateOf;
var urlDirOf = pagePaths.urlDirOf;
var recordedFiles = recordedFilesModule.recordedFiles;
var movedCopyOnSite = goneWorktree.movedCopyOnSite;
var pairOf = movedPage.pairOf;
var oldSpellings = oldOrigins.oldSpellings;
var siteForFile = pageFiles.siteForFile;
var pickReview = fileReview.pickReview;
var hasOwnReview = fileReview.hasOwnReview;
var committedRecords = fileReview.committedRecords;
var spellingsFor = pageRecordsModule.spellingsFor;
var filesUnderMounts = namedFiles.filesUnderMounts;

var LIBRARY_PREFIX = "/.lahe-library/";
var BUNDLE = path.join(__dirname, "..", "..", manifest.BUNDLE_OUTPUT);
var LIBRARY_PATH = LIBRARY_PREFIX + path.basename(manifest.BUNDLE_OUTPUT);

// A CSV or TSV is sent as plain text, not text/csv: browsers download a
// text/csv response rather than show it, and a reviewer following an evidence
// link wants to read the rows in the tab.
var MIME = {
  ".css": "text/css; charset=utf-8",
  ".csv": "text/plain; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".tsv": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2"
};

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (err) { return null; }
}

// .native, as site.bind and the Library make roots: it returns the case on
// disk, so two spellings of one folder on a case-insensitive disk compare equal.
function realOrNull(target) {
  try { return fs.realpathSync.native(target); } catch (err) { return null; }
}

function within(candidate, base) {
  return candidate === base || candidate.indexOf(base + path.sep) === 0;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ---------------------------------------------------------------------------
// The script tag, shared with static_servers.js until page servers retire
// ---------------------------------------------------------------------------

/** The helper's own origin, read fresh off service.json so a custom `--port` is honored. */
function currentHelperOrigin(dir) {
  var ready = readJson(stateDir.readyPath(dir));
  var port = ready && typeof ready.port === "number" ? ready.port : protocol.DEFAULT_PORT;
  return "http://" + protocol.DEFAULT_HOST + ":" + port;
}

/**
 * `html`, with `match`'s script tag put in if it is missing, or `null` when
 * nothing needs to change: the tag is already this review's, or a DIFFERENT
 * review's tag is present and is left alone on purpose, exactly as heal.js does.
 *
 * THE LIBRARY COMES FROM THE PAGE'S OWN SERVER, and the helper is the fallback.
 * A root-absolute path resolves back to whatever served the page, which cannot
 * be down: it just answered. Nothing is written into the reviewer's folder.
 */
// One capped note logger per state folder, for the "not injecting" line.
var notInjecting = new Map();

function notInjectingNotes(dir) {
  var key = realOrNull(dir) || path.resolve(dir);
  var held = notInjecting.get(key);
  if (held) return held;
  var log;
  try { log = logModule.createEventLog({ dir: dir }); } catch (err) { log = null; }
  held = logModule.createNoteOnce(log, "pages: further not-injecting notes are not logged until the helper restarts");
  notInjecting.set(key, held);
  return held;
}

/**
 * `html` with data-lahe-document added to this review's own script tag, or
 * null when the tag already carries it (choice buttons). Only the served copy
 * changes: the file on disk keeps the line `lahe add` or heal wrote, which
 * never carries the attribute.
 */
function markServedAsDocument(html) {
  var found = scriptLine.EXISTING_TAG.exec(html);
  if (!found) return null;
  var tag = found[0];
  if (tag.indexOf(protocol.SCRIPT_ATTR.DOCUMENT + "=") !== -1) return null;
  var marked = tag.replace(/^<script\b/i, "<script " + protocol.SCRIPT_ATTR.DOCUMENT + '="' + protocol.DOCUMENT_ON + '"');
  return html.slice(0, found.index) + marked + html.slice(found.index + tag.length);
}

function injectForMatch(dir, match, target, html, aliases, pathAliases, spellings) {
  var carried = scriptLine.reviewAlreadyInFile(html);
  // A file that already carries this review's own tag (a `lahe add` line, or
  // one heal put back) is served with it, plus the document mark: the helper
  // is serving this page itself, so its choice groups arm.
  if (carried === match.review) return markServedAsDocument(html);
  if (carried) {
    // Once per review, file and carried review, and capped: a page's image
    // requests can ask for this file again and again.
    notInjectingNotes(dir).say(match.review + "\u0000" + target + "\u0000" + carried,
      "review " + match.review + ": not injecting at serve time into " + target +
        ", it carries review " + carried + " now, so it was re-attached somewhere else on purpose");
    return null;
  }
  var helperOrigin = currentHelperOrigin(dir);
  var tag = protocol.scriptTag({
    src: LIBRARY_PATH,
    review: match.review,
    token: match.token,
    helper: helperOrigin,
    fallback: helperOrigin + protocol.route("library.get").path,
    // pickReview carries the notes flag from the meta.json it already read.
    notes: typeof match.notes === "boolean" ? match.notes : stateDir.isNotesReview(dir, match.review),
    // The helper is serving this page itself, so it is a document and its
    // choice groups arm (choice buttons). add.js and heal.js never pass this.
    document: true,
    aliases: Array.isArray(aliases) && aliases.length ? aliases : undefined,
    // Only with an old origin: a path alias alone is never read (samePage).
    pathAliases: Array.isArray(aliases) && aliases.length && Array.isArray(pathAliases) && pathAliases.length ? pathAliases : undefined,
    spellings: Array.isArray(spellings) && spellings.length ? spellings : undefined
  });
  return scriptLine.placeScriptLine(html, tag).html;
}

/** `html` with a visible note placed just inside <body>, or at the top. */
function placeNote(html, note) {
  var text = String(html);
  var body = text.match(/<body\b[^>]*>/i);
  if (!body) return note + text;
  var at = body.index + body[0].length;
  return text.slice(0, at) + note + text.slice(at);
}

// ---------------------------------------------------------------------------
// The Markdown render, cached by file time
// ---------------------------------------------------------------------------
//
// ONE RENDER PER PAGE, its latest. The page a site serves, the reload check,
// rebuild and the handled check all read this, so the words an agent is judged
// against are the words the reviewer was shown. An entry answers while its
// version does: the file's size and modification time plus everything else the
// render depends on.
//
// A CHANGED SOURCE'S OLD RENDER STAYS until the new one is drawn. pandoc runs
// beside the helper and can take many seconds on a loaded machine, so a render
// may not be ready (pandoc.js, "not yet"). Then a page load gets the last good
// render, the reload check says nothing, and the handled check waits.

var RENDER_CACHE_MAX = 64;
var renderCache = new Map();
// How long a page load waits for a new render before it takes the last good
// one. On a quiet machine pandoc is done well inside it.
var KEPT_AFTER_MS = 1000;

/**
 * @param {string} file the Markdown source
 * @param {{assetPrefix: string, mounts: object, siteRoot?: string|null, noFollow: boolean, note: string|null}} options
 *   `note` null is the read-only note; "" is none (a page under review)
 * @returns {{html: string, note: string|null, added: object[], linked: string[], files: string[], over: number}}
 *   `note` is the helper-log line when pandoc did not render a page that needed it.
 *   `files` are the real paths under mounts the finished page names, and `over`
 *   how many more it names than a page may (markdownLinks.FILE_LIMIT). The
 *   cache keeps the page and its links; the files are read off the page again
 *   on every call, since a file it names may appear after the page was cached.
 * @throws pandoc.js's pending error when the render is not ready, with `kept`
 *   on it: this page's last good render, or null
 */
function renderMarkdown(file, options) {
  var stat = fs.statSync(file);
  var mounts = Object.assign({}, options.mounts || {});
  if (options.siteRoot) mounts["/"] = options.siteRoot;
  var key = [file, options.assetPrefix, options.noFollow ? 1 : 0,
    options.note === null ? "\u0001readonly" : options.note].join("\u0000");
  var hit = renderCache.get(key);
  try {
    var version = [stat.mtimeMs, stat.size, JSON.stringify(mounts), pandoc.engineKey({ background: file })].join("\u0000");
    if (!hit || hit.version !== version) hit = draw();
  } catch (err) {
    // A page marked drew is not a good one to hold on to: its pandoc is what
    // is being waited for.
    if (err.pending) err.kept = hit && hit.engine === "pandoc" ? withFiles(hit) : null;
    throw err;
  }
  renderCache.delete(key);
  renderCache.set(key, hit);
  if (renderCache.size > RENDER_CACHE_MAX) renderCache.delete(renderCache.keys().next().value);
  return withFiles(hit);

  function draw() {
    var registry = markdownLinks.createRegistry({
      mounts: mounts,
      follow: !options.noFollow,
      inMount: String(options.assetPrefix).indexOf(MOUNT_ROOT) === 0
    });
    var renderOptions = { assetPrefix: options.assetPrefix, links: registry, noFollow: !!options.noFollow, background: true };
    if (options.note === null) renderOptions.readOnlyNote = true;
    else renderOptions.note = options.note;
    var page = markdown.renderPage(file, renderOptions);
    return {
      version: version, file: file, real: realOrNull(file), mtimeMs: stat.mtimeMs, drawnFrom: stat.mtime.toISOString(),
      noFollow: !!options.noFollow, engine: page.engine, html: page.html, note: page.note,
      added: registry.added.slice(), linked: registry.linked.slice(), past: registry.past
    };
  }

  function withFiles(render) {
    var served = Object.assign({}, mounts);
    render.added.forEach(function (entry) { served[entry.prefix] = entry.dir; });
    var named = filesUnderMounts(render.html, options.assetPrefix, served, { css: true });
    return {
      html: render.html,
      note: render.note,
      added: render.added,
      linked: render.linked,
      files: named.files,
      over: render.past + named.over,
      drawnFrom: render.drawnFrom
    };
  }
}

/**
 * True while a page of `file` is showing an earlier version and the current
 * one is not drawn yet, so the reload check has nothing to reload it onto.
 * Asking starts that render. A file whose current version some page already
 * has, or none has, is answered from the cache alone.
 */
function stillDrawing(file) {
  var stat;
  try { stat = fs.statSync(file); } catch (err) { return false; }
  var kept = null;
  var current = false;
  renderCache.forEach(function (render) {
    if (render.engine !== "pandoc" || (render.file !== file && render.real !== file)) return;
    if (render.mtimeMs === stat.mtimeMs) current = true;
    else kept = render;
  });
  if (current || !kept) return false;
  try {
    markdown.prepare(file, { noFollow: kept.noFollow });
  } catch (err) {
    return err.pending === true;
  }
  return false;
}

/**
 * A rendered page, saying which version of its source it shows. The page's
 * reload check starts from that, so a page that is already behind, or falls
 * behind before it first asks, is reloaded.
 */
function datedPage(render) {
  return render.html.replace("</head>", function (end) {
    return "<meta name=\"" + markers.DRAWN_FROM_NAME + "\" content=\"" + render.drawnFrom + "\">" + end;
  });
}

/**
 * Render a Markdown page of a site as it is served under review, and fold the
 * mounts its links need into the site. Shared by the server and by rebuild.
 */
function renderSitePage(sites, name, site, file, base, prefix) {
  var out = renderMarkdown(file, {
    assetPrefix: urlDirOf(prefix, base, file),
    mounts: site.mounts || {},
    siteRoot: site.mode === "folder" ? site.root : null,
    noFollow: site.mode === "page-only",
    note: ""
  });
  if (out.added.length) {
    var added = {};
    out.added.forEach(function (entry) { added[entry.prefix] = entry.dir; });
    sites.addMounts(name, added);
  }
  if (out.files.length) sites.addMountFiles(name, out.files);
  return out;
}

/**
 * The page a Markdown source is shown as on its site, or null when no active
 * site serves it under its root. What rebuild and the handled check read.
 * Never an earlier version: a render that is not ready throws.
 */
function renderForFile(dir, file) {
  var entry = activeFor(dir);
  var found = entry && markdown.isMarkdown(file) ? siteForFile(entry.sites, file) : null;
  if (!found) return null;
  var real = realOrNull(file);
  if (!real) return null;
  var site = found.site;
  var base = site.mode === "page-only" ? path.dirname(site.root) : site.root;
  if (!within(real, base)) return null;
  try {
    return renderSitePage(entry.sites, found.name, site, real, base, "/").html;
  } catch (err) {
    if (err.pending) throw err;
    return null;
  }
}

/**
 * Record on its site that `reviewId`'s render of `file` links to `linked`.
 * Rebuild calls this after a re-render, so a link an agent just added carries
 * the rail the moment the reviewer follows it.
 */
function recordLinkedFor(dir, file, reviewId, linked) {
  var entry = activeFor(dir);
  var found = entry && linked && linked.length ? siteForFile(entry.sites, file) : null;
  if (found) entry.sites.addLinked(found.name, reviewId, linked);
}

// ---------------------------------------------------------------------------
// The pages Lahe writes itself: an unknown name, a file that is gone
// ---------------------------------------------------------------------------

// The house document style, with a dark ground for a reader whose system asks
// for one. These two pages are Lahe's own, so the override is ours to make.
var STATUS_DARK = "@media (prefers-color-scheme: dark){:root{" +
  "--surface:#1f1e1a;--surface-raised:#2a2924;--on-surface:#f7f7f5;--on-surface-soft:#d9d7d1;" +
  "--on-surface-faint:#b3b0a8;--border:#4a4842;--rule:#4a4842;--link:#c4b5fd;--accent-tint:#2a2924}}";

function statusPage(title, paragraphs) {
  return [
    "<!doctype html>",
    "<html lang=\"en\"><head><meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
    "<meta name=\"color-scheme\" content=\"light dark\">",
    "<title>" + escapeHtml(title) + "</title>",
    tabIcon.TAB_ICON_LINK,
    "<style>" + markdown.styleSheet() + STATUS_DARK + "</style>",
    "</head><body><main data-lahe-status=\"page\">",
    "<div class=\"hero\"><h1>" + escapeHtml(title) + "</h1>",
    paragraphs.join("\n"),
    "</div></main></body></html>"
  ].join("\n");
}

/**
 * The Library's address as a document page links to it: library.lahe.localhost
 * at the printed port, or with no port through the port-80 forward. From a
 * <name>.lahe.localhost page that click is a top-level navigation, which the
 * Library page accepts from any site; its Host would need the Library's name,
 * so the address names it.
 *
 * @param {number} printedPort
 */
function libraryAddress(printedPort) {
  return "http://" + protocol.PAGES.LIBRARY_NAME + "." + protocol.PAGES.SUFFIX +
    (printedPort === 80 ? "" : ":" + printedPort) + protocol.route("catalog.page").path;
}

function libraryLink(href) {
  return "<p><a href=\"" + escapeHtml(href) + "\">Open the Library</a> to find the document you meant.</p>";
}

/** R14: a name Lahe does not know. */
function unknownNamePage(name, libraryHref) {
  return statusPage("No document by that name", [
    "<p class=\"lede\">Lahe has no document at <code>" + escapeHtml(name + "." + protocol.PAGES.SUFFIX) +
      "</code>. The address may be mistyped, or it may come from another computer or another state folder.</p>",
    libraryLink(libraryHref)
  ]);
}

/** R14: a file that is gone, with no main-checkout copy to show instead. */
function gonePage(file, libraryHref) {
  return statusPage("This file is gone", [
    "<p class=\"lede\">Lahe served <code>" + escapeHtml(file) +
      "</code> at this address, and it is not on disk any more. It may have been moved, renamed, or deleted.</p>",
    libraryLink(libraryHref)
  ]);
}

/**
 * R13: the note on a worktree file shown from the main checkout. One statement
 * per line: two long paths in one run of prose were hard to read. Shown only
 * when the main copy's own page does not carry this file's review (spec
 * 20261015.01 R11); Library Open gives the copy its address and that rail.
 * `heldBy` names another review that holds the copy, by title.
 */
function movedNote(goneFile, shownFile, libraryHref, heldBy) {
  // No command is printed: a path can hold shell text (spec 20261015.01 R11).
  return "<p class=\"lahe-readonly-note lahe-moved-note\">This file's worktree is gone.<br>" +
    "This is the copy in the main checkout, read-only.<br>" +
    "This copy: <code>" + escapeHtml(shownFile) + "</code><br>" +
    "It was served from: <code>" + escapeHtml(goneFile) + "</code><br>" +
    (heldBy ? "This copy has its own review now: <b>" + escapeHtml(heldBy) + "</b>.<br>" : "") +
    "To keep commenting, open it from <a href=\"" + escapeHtml(libraryHref) + "\">the Library</a>. Its comments come with it.</p>";
}

// ---------------------------------------------------------------------------
// The request handler
// ---------------------------------------------------------------------------

/**
 * @param {{dir: string, sites: object, log?: object}} options `sites` is the
 *   helper's registry (sites.createSites)
 */
function createPageRoutes(options) {
  var opts = options || {};
  var dir = opts.dir;
  var sites = opts.sites;
  var log = opts.log || null;
  // THE STATE FOLDER IS NEVER SERVED. rootProblem refuses a root inside it,
  // but a root above it would reach it: the CLI secret, every review's token
  // in meta.json, every event log. Any file whose path or real path is inside
  // the state folder is a 404, whatever site or link led there.
  var stateDirs = [path.resolve(dir)];
  var realState = realOrNull(dir);
  if (realState && stateDirs.indexOf(realState) === -1) stateDirs.push(realState);
  function inStateDir(file) {
    return stateDirs.some(function (state) { return within(file, state); });
  }

  var printedPort = typeof opts.printedPort === "function" ? opts.printedPort : function () { return null; };

  /** The Library link on the not-found pages; the API port's Library when no pages port is known. */
  function libraryHref() {
    var port = printedPort();
    return typeof port === "number" ? libraryAddress(port) : currentHelperOrigin(dir) + protocol.route("catalog.page").path;
  }

  var notes = logModule.createNoteOnce(log, "pages: further notes of this kind are not logged until the helper restarts");

  function sayOnce(key, line) {
    notes.say(key, line);
  }

  // Refused files get a cap of their own, so a scan for files that are not
  // there cannot use up the budget the other notes share, and the keys held in
  // memory stay bounded.
  var refusals = logModule.createNoteOnce(log, "pages: further refused files are not logged until the helper restarts");

  function headers(type, length) {
    var out = {
      "cache-control": "no-store",
      "content-type": type,
      "cross-origin-resource-policy": protocol.PAGES.CORP,
      // Only the page's own site may frame it. A reveal.js speaker-notes
      // window frames the same deck, which is same-origin; any other page
      // framing a reviewed page, and its token, is refused by the browser.
      // Only this one directive, so a page's own policy is untouched.
      "content-security-policy": "frame-ancestors 'self'",
      "x-content-type-options": "nosniff"
    };
    if (typeof length === "number") out["content-length"] = length;
    return out;
  }

  function sendText(req, res, status, text, type) {
    var body = Buffer.from(String(text), "utf8");
    res.writeHead(status, headers(type || "text/plain; charset=utf-8", body.length));
    if (req.method === "HEAD") return res.end();
    res.end(body);
  }

  function sendHtml(req, res, status, html) {
    sendText(req, res, status, html, "text/html; charset=utf-8");
  }

  function notFound(req, res) {
    sendText(req, res, 404, "not found\n");
  }

  function streamFile(req, res, file, size) {
    res.writeHead(200, headers(MIME[path.extname(file).toLowerCase()] || "application/octet-stream", size));
    if (req.method === "HEAD") return res.end();
    // pipeline, not pipe: an aborted transfer closes the file too.
    stream.pipeline(fs.createReadStream(file), res, function () { /* an aborted or failed transfer is already closed */ });
  }

  function streamPackaged(req, res, file) {
    var stat;
    try { stat = fs.statSync(file); } catch (err) { return notFound(req, res); }
    streamFile(req, res, file, stat.size);
  }

  function sendStyle(req, res, rest) {
    var out;
    try { out = styles.answer(dir, rest); }
    catch (err) {
      // A 404 to the page, and one log line per style path and cause, so
      // "my style does not show" can be traced without a line per request.
      var why = styles.clean((err && (err.code || err.message)) || String(err));
      sayOnce("style-error\u0000" + rest.join("/") + "\u0000" + why,
        "pages: could not answer " + styles.SEGMENT + "/" + styles.clean(rest.join("/")) + ": " + why);
      out = { status: 404, refused: [] };
    }
    (out.refused || []).forEach(function (refusal) {
      sayOnce("style\u0000" + refusal.id + "\u0000" + refusal.reason, "pages: refused style " + refusal.id + ": " + refusal.reason);
    });
    if (out.status !== 200) return notFound(req, res);
    res.writeHead(200, headers(out.type, out.body.length));
    if (req.method === "HEAD") return res.end();
    res.end(out.body);
  }

  /**
   * Lahe's own files, answered before anything on disk is looked at, from the
   * clone or the state folder and never from the served folder. True when the
   * request was one of them.
   */
  function servePackaged(req, res, decoded) {
    if (decoded === LIBRARY_PATH) {
      streamPackaged(req, res, BUNDLE);
      return true;
    }
    var styleRest = styles.reservedRest(decoded);
    if (styleRest !== null) {
      sendStyle(req, res, styleRest);
      return true;
    }
    var segments = decoded.split("/");
    var base = segments[segments.length - 1];
    if (base === markdown.DOC_STYLE_ASSET) {
      var css;
      try { css = markdown.styleSheet(); } catch (err) { notFound(req, res); return true; }
      sendText(req, res, 200, css, MIME[".css"]);
      return true;
    }
    if (base === markdown.MERMAID_ASSET) {
      streamPackaged(req, res, markdown.MERMAID_SOURCE);
      return true;
    }
    if (segments[segments.length - 2] === markdown.FONT_ASSET_DIR && markdown.FONT_ASSETS.indexOf(base) !== -1) {
      streamPackaged(req, res, path.join(markdown.FONT_SOURCE_DIR, base));
      return true;
    }
    return false;
  }

  function filePathsFor(candidate, real) {
    return real && real !== candidate ? [candidate, real] : [candidate];
  }

  /**
   * The files a linked HTML page names, listed on the site: the page's `href`,
   * `src`, `srcset` and CSS `url()`, and the `url()` in its stylesheets, from
   * its own folder and its own mount only. A file another mount holds, or one
   * above the page's folder, is left to whatever lists it.
   */
  function listNamedBy(ctx, candidate, html, urlDir) {
    var prefix = /^(\/\.lahe-source\/[a-f0-9]+\/)/.exec(urlDir);
    var folder = realOrNull(path.dirname(candidate));
    if (!prefix || !folder || !ctx.site.mounts) return;
    var named = filesUnderMounts(html, urlDir, ctx.site.mounts, { within: { prefix: prefix[1], dir: folder }, css: true });
    if (named.files.length) sites.addMountFiles(ctx.name, named.files);
    sayOverLimit(candidate, named.over);
  }

  /** One helper-log line for a page that names more files than a page may. */
  function sayOverLimit(file, over) {
    if (over > 0) {
      sayOnce("limit\u0000" + file, "pages: " + file + " names more than " + markdownLinks.FILE_LIMIT +
        " files under mounts; the " + over + " past the limit are not listed and show broken");
    }
  }

  function serveHtmlPage(req, res, ctx, candidate, real, mounted, urlDir) {
    var html;
    try { html = fs.readFileSync(candidate, "utf8"); } catch (err) { return notFound(req, res); }
    if (mounted) listNamedBy(ctx, candidate, html, urlDir);
    var match = pickReview(dir, ctx.site, { paths: filePathsFor(candidate, real), real: real, mounted: mounted });
    if (match) {
      var htmlSpellings = oldSpellings(registryFor(dir), ctx.site, real, match.meta);
      var injected = injectForMatch(dir, match, candidate, html, htmlSpellings.origins, htmlSpellings.paths,
        spellingsFor(dir, ctx.name, ctx.pagePath, real, match));
      if (injected !== null) html = injected;
    }
    sendHtml(req, res, 200, tabIcon.withTabIcon(html));
  }

  /**
   * Answer this request again once pandoc has drawn the page, from the top:
   * the file, its site or its review may have changed meanwhile. A page with a
   * last good render waits only KEPT_AFTER_MS for a newer one.
   */
  function serveLater(req, res, ctx, pending) {
    (pending.kept ? pandoc.within(pending.ready, KEPT_AFTER_MS) : pending.ready).then(function () {
      if (!res.destroyed) handle(req, res, ctx.name, !!pending.kept);
    }).catch(function (err) {
      if (log) log.helperLog("unhandled error serving a page of " + ctx.name + ": " + err.message);
      if (res.headersSent) res.end();
      else sendText(req, res, 500, "could not serve this page\n");
    });
  }

  /** pandoc ran out of time and there is no earlier render to show. Never a marked page: slow is not failed. */
  function serveNotDrawn(req, res, file) {
    sayOnce("slow\u0000" + file, "pages: pandoc did not finish " + file + " in time; the page asks again by itself");
    res.setHeader("refresh", "15");
    sendText(req, res, 503, "Lahe is still drawing " + path.basename(file) + ". This page tries again by itself.\n");
  }

  /**
   * A Markdown page, rendered from its source through the shared cache.
   * Relative links stay under the page's own folder on this site; links out of
   * it become mounts stored on this site, the way a page server stored them on
   * its record.
   */
  function serveMarkdown(req, res, ctx, candidate, real, urlDir, extra) {
    var site = ctx.site;
    var mounted = !!(extra && extra.mounted);
    var match = extra && extra.readOnly
      ? null
      : pickReview(dir, site, { paths: filePathsFor(candidate, real), real: real, mounted: mounted });
    var out;
    try {
      out = renderMarkdown(candidate, {
        assetPrefix: urlDir,
        mounts: site.mounts || {},
        siteRoot: site.mode === "folder" ? site.root : null,
        noFollow: site.mode === "page-only",
        note: extra && typeof extra.note === "string" ? extra.note : (match ? "" : null)
      });
    } catch (err) {
      if (!err.pending) return sendText(req, res, 500, "could not render " + path.basename(candidate) + "\n");
      if (!err.kept && err.stalled) return serveNotDrawn(req, res, candidate);
      if (!err.kept || !(ctx.waited || err.stalled)) return serveLater(req, res, ctx, err);
      out = err.kept;
    }
    if (out.note) sayOnce("render-note\u0000" + out.note, "pages: " + out.note);
    if (out.added.length) {
      var added = {};
      out.added.forEach(function (entry) { added[entry.prefix] = entry.dir; });
      sites.addMounts(ctx.name, added);
    }
    if (out.files.length) sites.addMountFiles(ctx.name, out.files);
    sayOverLimit(candidate, out.over);
    var html = datedPage(out);
    if (match) {
      if (out.linked.length) sites.addLinked(ctx.name, match.review, out.linked);
      var spellings = oldSpellings(registryFor(dir), site, real, match.meta);
      var injected = injectForMatch(dir, match, candidate, html, spellings.origins, spellings.paths,
        spellingsFor(dir, ctx.name, ctx.pagePath, real, match));
      if (injected !== null) html = injected;
    }
    sendHtml(req, res, 200, html);
  }

  function isPage(file) {
    return markdown.isMarkdown(file) || heal.isStaticPage(file);
  }

  /**
   * R13: a file under a site whose worktree is gone, from the main checkout,
   * read-only. Null when there is no such copy.
   */
  function mainCheckoutCopy(site, candidate) {
    // The one rule (spec 20261015.01 R4), not a second copy of it.
    return movedCopyOnSite(registryFor(dir), site, candidate);
  }

  /** Both Fetch Metadata headers of a top-level page load. Absent on .lahe, so never there. */
  function topLevel(req) {
    var dest = req.headers["sec-fetch-dest"];
    var mode = req.headers["sec-fetch-mode"];
    return dest === "document" && mode === "navigate";
  }

  /**
   * A review, not retired, that recorded this exact file: the file's own
   * review. The tier-1 rule holderOfFile uses, so a file whose review followed
   * it out of a worktree counts too (spec 20261015.01 R6).
   */
  function ownReviewOf(real) {
    var metas = reviewFiles.read(dir).filter(function (each) { return typeof each.meta.retired_at !== "string"; });
    return hasOwnReview(registryFor(dir), real, metas);
  }

  /**
   * The file's own address, from the registry only: the deepest folder site
   * whose root holds the file (or a notes site that is the file), the printed
   * port, and the file's path under that root, re-encoded segment by segment.
   * Null when no site holds it. Never makes a site.
   */
  function ownAddressOf(real) {
    var own = ownSiteOf(real);
    return own ? own.url : null;
  }

  /** The site ownAddressOf names, with its address: {name, site, url}, or null. */
  function ownSiteOf(real) {
    var best = null;
    siteIndex.indexOf(sites).containing(real).forEach(function (each) {
      var root = each.site.root;
      if (each.site.mode === "page-only") {
        if (root === real && (!best || root.length > best.root.length)) best = { name: each.name, root: path.dirname(root), rel: path.basename(root) };
        return;
      }
      if (!within(real, root) || real === root) return;
      if (!best || root.length > best.root.length) best = { name: each.name, root: root, rel: path.relative(root, real) };
    });
    if (!best) return null;
    var port = printedPort();
    var origin = protocol.siteOrigin(best.name, typeof port === "number" ? port : protocol.PAGES.PORT);
    return { name: best.name, site: sites.get(best.name), url: origin + "/" + best.rel.split(path.sep).map(encodeURIComponent).join("/") };
  }

  /**
   * Does `match` hold the gone file `gone`, served at `ctx`? It recorded the
   * file, or it holds a committed record made at this very address.
   */
  function holdsGoneFile(match, gone, ctx) {
    var meta = reviewFiles.metaOf(dir, match.review);
    if (!meta) return false;
    if (recordedFiles(meta).some(function (one) { return path.resolve(one) === gone; })) return true;
    var registry = registryFor(dir);
    return committedRecords(dir, registry, match.review).some(function (item) {
      var origin = item[record.FIELD.PAGE_ORIGIN];
      var name = siteRegistry.siteNamed(registry, origin);
      return name === ctx.name && item[record.FIELD.PAGE_PATH] === ctx.pagePath;
    });
  }

  /** A review's title for a note: its name, else the file's name. Page text, escaped by the caller. */
  function titleOfReview(reviewId, file) {
    var meta = reviewFiles.metaOf(dir, reviewId);
    return meta && typeof meta.name === "string" && meta.name ? meta.name : path.basename(file);
  }

  function redirectTo(res, location) {
    res.writeHead(302, {
      location: location,
      "cache-control": "no-store",
      "cross-origin-resource-policy": protocol.PAGES.CORP,
      "content-security-policy": "frame-ancestors 'self'",
      "content-length": 0
    });
    res.end();
  }

  /** A linked page that has its own review, shown here read-only, with where to comment. */
  function serveElsewhere(req, res, ctx, candidate, real, urlDir) {
    var note = "<p class=\"lahe-readonly-note lahe-own-review-note\">This document has its own review.<br>" +
      "Open it at its own address to comment on it: <code>" + escapeHtml(real) + "</code></p>";
    if (markdown.isMarkdown(candidate)) {
      return serveMarkdown(req, res, ctx, candidate, real, urlDir, { readOnly: true, mounted: true, note: note });
    }
    var html;
    try { html = fs.readFileSync(candidate, "utf8"); } catch (err) { return notFound(req, res); }
    listNamedBy(ctx, candidate, html, urlDir);
    var stripped = scriptLine.removeScriptLine(html);
    sendHtml(req, res, 200, tabIcon.withTabIcon(placeNote(stripped ? stripped.html : html, note)));
  }

  /**
   * THE OLD ADDRESS OF A PAGE THAT MOVED (spec 20261017.01 R5): the new file's
   * own address, when a review that recorded this gone page pairs it with a
   * new file and that file's page carries the same review. The address comes
   * from the registry (ownSiteOf), never from recorded text, and no site is
   * made for it. Null otherwise. The caller has judged `gone` gone.
   */
  function pairedAddressOf(gone) {
    var entry = registryFor(dir);
    var found = null;
    reviewFiles.read(dir).some(function (each) {
      if (typeof each.meta.retired_at === "string") return false;
      var paired = pairOf(entry, each.meta, gone);
      if (!paired || !isPage(paired) || inStateDir(paired)) return false;
      var own = ownSiteOf(paired);
      var match = own && own.site ? pickReview(dir, own.site, { paths: [paired], real: paired, mounted: false }) : null;
      if (!match || match.review !== each.id) return false;
      found = own.url;
      return true;
    });
    return found;
  }

  function serveGone(req, res, ctx, candidate) {
    var site = ctx.site;
    var copy = mainCheckoutCopy(site, candidate);
    if (copy && inStateDir(copy)) return notFound(req, res);
    if (copy) {
      // THE OLD ADDRESS (spec 20261015.01 R11). When the main copy has an
      // address of its own and its page carries the review that holds this
      // file, a page load goes there. The Location is built by ownAddressOf
      // from the registry, never from the request. Otherwise the copy is
      // shown here read-only, naming the review that holds it, if one does.
      var heldBy = null;
      if (isPage(copy)) {
        var own = ownSiteOf(copy);
        var match = own && own.site ? pickReview(dir, own.site, { paths: [copy], real: copy, mounted: false }) : null;
        if (match && holdsGoneFile(match, candidate, ctx)) {
          if (topLevel(req)) return redirectTo(res, own.url);
        } else if (match) {
          heldBy = titleOfReview(match.review, copy);
        }
      }
      sayOnce("moved\u0000" + candidate, "pages: " + candidate + " is gone with its worktree; showing " + copy + " read-only");
      var note = movedNote(candidate, copy, libraryHref(), heldBy);
      if (markdown.isMarkdown(copy)) {
        var copyBase = path.join(site.main_checkout, path.relative(site.worktree_root, site.root));
        return serveMarkdown(req, res, ctx, copy, copy, urlDirOf("/", site.mode === "page-only" ? path.dirname(copyBase) : copyBase, copy), {
          readOnly: true,
          note: note
        });
      }
      if (heal.isStaticPage(copy)) {
        var html;
        try { html = fs.readFileSync(copy, "utf8"); } catch (err) { return notFound(req, res); }
        var stripped = scriptLine.removeScriptLine(html);
        return sendHtml(req, res, 200, tabIcon.withTabIcon(placeNote(stripped ? stripped.html : html, note)));
      }
      var stat = fs.statSync(copy);
      return streamFile(req, res, copy, stat.size);
    }
    if (!isPage(candidate)) return notFound(req, res);
    var moved = topLevel(req) ? pairedAddressOf(candidate) : null;
    if (moved) return redirectTo(res, moved);
    sayOnce("gone\u0000" + candidate, "pages: " + candidate + " is gone; served the file-is-gone page");
    sendHtml(req, res, 410, gonePage(candidate, libraryHref()));
  }

  /**
   * Answer one request whose Host named the site `name`.
   *
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   * @param {string} name a name the Host grammar accepted
   * @param {boolean} [waited] the second time round (serveLater): take the last good render
   */
  function handle(req, res, name, waited) {
    var site = sites.get(name);
    var rawPath = String(req.url || "").split("?")[0].split("#")[0];
    var decoded = decodePath(rawPath);
    if (!site) {
      // Lahe's own fonts and style still answer, so the page that says so
      // looks like every other Lahe page. Nothing else does.
      if (decoded !== null && servePackaged(req, res, decoded)) return;
      sayOnce("unknown\u0000" + name, "pages: no document by the name " + name);
      return sendHtml(req, res, 404, unknownNamePage(name, libraryHref()));
    }
    if (req.method !== "GET" && req.method !== "HEAD") return sendText(req, res, 405, "method not allowed\n");
    if (rawPath.charAt(0) !== "/") return sendText(req, res, 400, "bad request\n");
    // DOT SEGMENTS, ENCODED SLASHES AND NUL, in every spelling (decodePath).
    // Hidden files are served like any other; Lahe's reserved names are
    // answered by servePackaged and locate, never from the folder.
    if (decoded === null) return notFound(req, res);
    if (servePackaged(req, res, decoded)) return;
    var where = locate(site, decoded, rawPath);
    if (!where) return notFound(req, res);
    var ctx = { name: name, site: site, pagePath: rawPath, waited: waited === true };
    var candidate = where.page ? site.root : candidateOf(where, decoded);
    if (!candidate || inStateDir(candidate)) return notFound(req, res);
    var stat;
    try { stat = fs.statSync(candidate); } catch (err) {
      if (where.mounted) return notFound(req, res);
      return serveGone(req, res, ctx, candidate);
    }
    var real = realOrNull(candidate);
    var realBase = realOrNull(where.base);
    if (!real || !realBase || !within(real, realBase) || !stat.isFile() || inStateDir(real)) {
      // A LINK LEFT AT A MOVED PAGE'S OLD PATH leads out of the site: still a
      // 404, except a page load whose review followed the file (R5).
      var leftAt = real && realBase && !within(real, realBase) && !where.mounted && topLevel(req) && isPage(candidate)
        ? pairedAddressOf(candidate)
        : null;
      if (leftAt) return redirectTo(res, leftAt);
      return notFound(req, res);
    }
    // TWO REFUSALS, BY REAL PATH, before anything else is read or redirected.
    // A secret file (markdownLinks.isSecretPath) is never served, from a mount
    // or from a site's own root, whatever lists it. And a mount serves only the
    // files a page of the site names (sites.listed). Not in locate: the helpers
    // that map a stored comment's address to its file use locate and must keep
    // working for a file nothing lists yet.
    if (markdownLinks.isSecretPath(real)) {
      refusals.say("secret\u0000" + name + "\u0000" + real, "pages: refused " + real + " on " + name + ": it is a secret path");
      return notFound(req, res);
    }
    if (where.mounted && !sites.listed(name, real)) {
      refusals.say("unlisted\u0000" + name + "\u0000" + real, "pages: refused " + real + " on " + name + ": no page on the site links to it");
      return notFound(req, res);
    }
    // A LINK ADDRESS TO A FILE WITH ITS OWN REVIEW (each page carries its own
    // comments, Part 2). A top-level page load goes to the file's own address;
    // anything else gets the page read-only with no rail, so a new comment is
    // never filed in the linking review.
    if (where.mounted && isPage(candidate) && ownReviewOf(real)) {
      var target = topLevel(req) ? ownAddressOf(real) : null;
      if (target) return redirectTo(res, target);
      return serveElsewhere(req, res, ctx, candidate, real, urlDirOf(where.prefix, where.base, candidate));
    }
    if (markdown.isMarkdown(candidate)) {
      return serveMarkdown(req, res, ctx, candidate, real, urlDirOf(where.prefix, where.base, candidate), { mounted: where.mounted });
    }
    if (heal.isStaticPage(candidate)) {
      return serveHtmlPage(req, res, ctx, candidate, real, where.mounted, urlDirOf(where.prefix, where.base, candidate));
    }
    streamFile(req, res, candidate, stat.size);
  }

  return { handle: handle };
}

module.exports = Object.assign({},
  siteRegistry, pagePaths, recordedFilesModule, goneWorktree, movedPage, oldOrigins, pageFiles, fileReview,
  pageRecordsModule, namedFiles, {
  LIBRARY_PATH: LIBRARY_PATH,
  MIME: MIME,
  currentHelperOrigin: currentHelperOrigin,
  injectForMatch: injectForMatch,
  markServedAsDocument: markServedAsDocument,
  placeNote: placeNote,
  libraryAddress: libraryAddress,
  unknownNamePage: unknownNamePage,
  gonePage: gonePage,
  renderForFile: renderForFile,
  stillDrawing: stillDrawing,
  recordLinkedFor: recordLinkedFor,
  createPageRoutes: createPageRoutes,
  registryEntry: registryFor,
  movesFor: registryFor,
  pickReview: function (dir, site, asked) {
    return fileReview.pickReview(dir, site, { paths: asked.filePaths, real: asked.realFile, mounted: asked.mounted });
  },
  aliasesFor: function (dir, site) {
    return site ? oldOrigins.aliasesFor(registryFor(dir), site) : [];
  },
  LOG_NOTE_CAP: logModule.LOG_NOTE_CAP
});
