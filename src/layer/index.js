/*
 * read-when: Changing how the review layer boots and wires its parts together, or when the rail does not appear.
 */

// The review layer's entry point: boot, the version stamp, and the one place
// the library's pieces are wired to each other.
//
// Owner: 2D (living in the page).
//
// Loaded LAST in the bundle, because it calls into everything above it. See
// src/shared/manifest.js.
//
// ---------------------------------------------------------------------------
// What boot does, and why it is here rather than in a page's own script
// ---------------------------------------------------------------------------
//
// A reviewed page adds ONE script tag (the architecture's D1), carrying
// protocol.js's three attributes:
//
//   <script src="/lahe-layer.js"
//           data-lahe-review="rev-abc"
//           data-lahe-token="..."
//           data-lahe-helper="http://127.0.0.1:7817"></script>
//
// Everything after that is this file: the store, the rail, the comment surface,
// the Active tab inside the rail, sync, the remount contract, and the first
// replay pass. Until this landed, the CP1 walk's fixture did that wiring by
// hand in test/fixtures/assets/cp1-boot.js. That file now calls boot() and does
// nothing else but expose what the walk reads.
//
// ---------------------------------------------------------------------------
// The refusal that used to live here, and why it is gone
// ---------------------------------------------------------------------------
//
// This file used to refuse to initialize on a non-loopback origin. That refusal
// is removed: a built document opened from disk has a `file://` URL and an
// opaque origin, that case is a supported primary one (1A's spike proved it
// works), and the refusal broke it. The local-only controls that remain are the
// real ones: the helper serves loopback only, it checks the per-review token on
// every request, and it registers the origins a review accepts.
//
// The layer is never FETCHED from the helper either. It ships as one
// concatenated file copied into the host application's own static assets, so a
// stopped helper still means a working layer.
//
// Dual-environment module. See docs/CONTRACTS.md, "How a shared module loads".
(function (root, factory) {
  "use strict";
  var browser = typeof window !== "undefined" && !!window.document;
  if (browser) {
    root.LAHE = root.LAHE || {};
    root.LAHE.layer = factory(root.LAHE, typeof document !== "undefined" ? document.currentScript : null);
  } else {
    // Node has no page to boot. The namespace is assembled from the same
    // modules so the pure parts (reading a script tag's config, the shape boot
    // returns) are unit-testable without a browser.
    module.exports = factory(
      Object.assign({
        markers: require("../shared/markers.js"),
        failures: require("../shared/failures.js"),
        gestures: require("../shared/gestures.js"),
        lifecycle: require("../shared/lifecycle.js"),
        protocol: require("../shared/protocol.js"),
        record: require("../shared/record.js")
      }, {
        listeners: require("./listeners.js"),
        replay: require("./replay.js"),
        inject: require("./inject.js"),
        store: require("./store.js"),
        styleSwitch: require("./style_switch.js"),
        overlay: require("./overlay.js"),
        highlight: require("./highlight.js"),
        comments: require("./comments.js"),
        tabActive: require("./tab_active.js"),
        tabEdits: require("./tab_edits.js"),
        tabDone: require("./tab_done.js"),
        conflictToast: require("./conflict_toast.js"),
        sync: require("./sync.js"),
        editing: require("./editing.js"),
        zoom: require("./zoom.js"),
        protect: require("./protect.js"),
        exporter: require("./export.js")
      }),
      null
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (ns, ownScript) {
  "use strict";

  // Replaced by scripts/build-layer.js at concatenation time.
  var VERSION = "0.0.0-dev";

  var protocol = ns.protocol;
  var record = ns.record;
  var markers = ns.markers;
  var failures = ns.failures;

  // The global the library publishes about itself. The browser test harness
  // reads counters off it (test/helpers/README.md, "the counter contract"), and
  // so does anyone debugging a page. It is published unconditionally: the layer
  // is a development tool that only ever runs on a page whose author added its
  // script tag, so there is nothing here to hide behind a flag.
  var GLOBAL = "__lahe";

  // How long after the reviewer last touched anything a LAHE reload waits.
  //
  // Ken clicked a toast, the rail opened on the card, and two seconds later a
  // rebuild reloaded the page: the card "disappeared out from in front of me".
  // The open-edit and open-box checks did not catch it, because reading is not
  // typing. A reload is never urgent, and ten seconds of stillness is a cheap
  // way to be sure nobody is mid-thought. The reload is deferred, not
  // cancelled: every poll re-asks, so it lands as soon as they stop.
  var INTERACTION_BUSY_MS = 10000;

  // How long boot waits for a restored document style preview to load before
  // it puts the reader back anyway (docs/features/20260930.01_style_switcher).
  // A page server answers a local stylesheet in milliseconds; this bounds the
  // case where it never answers at all.
  var STYLE_RESTORE_WAIT_MS = 1500;

  // ---------------------------------------------------------------------------
  // Configuration
  // ---------------------------------------------------------------------------

  /**
   * The script tag's config, read the way protocol.js specifies: the running
   * script first, then the selector, which is what covers `defer` and any case
   * where currentScript is null by the time boot is called.
   *
   * @param {Document} doc
   * @param {HTMLScriptElement} [script]
   * @returns {{review: string|null, token: string|null, helper: string|null, from: string|null}}
   */
  function readScriptConfig(doc, script) {
    var attr = protocol.SCRIPT_ATTR;
    var tag = script && script.getAttribute && script.getAttribute(attr.REVIEW) ? script : null;
    var from = tag ? "currentScript" : null;
    if (!tag && doc && typeof doc.querySelector === "function") {
      tag = doc.querySelector(protocol.SCRIPT_SELECTOR);
      from = tag ? "selector" : null;
    }
    if (!tag) return { review: null, token: null, helper: null, frames: null, start: null, notes: null, documentPage: null, from: null };
    var config = {
      review: tag.getAttribute(attr.REVIEW) || null,
      token: tag.getAttribute(attr.TOKEN) || null,
      helper: tag.getAttribute(attr.HELPER) || null,
      // The two opt-ins (protocol.SCRIPT_ATTR): boot in a frame anyway, and
      // start with nothing of the library's on screen.
      frames: tag.getAttribute(attr.FRAMES) || null,
      start: tag.getAttribute(attr.START) || null,
      // A `lahe write` notes review: the one value protocol.NOTES_ON, or null.
      notes: tag.getAttribute(attr.NOTES) || null,
      // A page the helper serves itself (choice buttons): the one value
      // protocol.DOCUMENT_ON, or null.
      documentPage: tag.getAttribute(attr.DOCUMENT) || null,
      from: from
    };
    // Only a tag on a stable address carries aliases, so only then is the
    // key there at all.
    if (tag.getAttribute(attr.ALIASES)) config.aliases = parseAliases(tag.getAttribute(attr.ALIASES));
    if (tag.getAttribute(attr.PATH_ALIASES)) config.pathAliases = parsePathAliases(tag.getAttribute(attr.PATH_ALIASES));
    if (tag.getAttribute(attr.SPELLINGS)) config.spellings = parseSpellings(tag.getAttribute(attr.SPELLINGS));
    return config;
  }

  /**
   * The old origins of this page's stable address (protocol.SCRIPT_ATTR.ALIASES),
   * or []. Only plain loopback origins, at most protocol.ALIAS_MAX: the helper
   * writes nothing else, so anything else was not the helper's.
   */
  function parseAliases(value) {
    if (!value) return [];
    var list;
    try { list = JSON.parse(value); } catch (err) { return []; }
    if (!Array.isArray(list) || list.length > protocol.ALIAS_MAX) return [];
    return list.filter(function (alias) {
      return typeof alias === "string" && /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/.test(alias);
    });
  }

  /**
   * The old paths of this page (protocol.SCRIPT_ATTR.PATH_ALIASES), or []. Only
   * absolute paths, at most protocol.ALIAS_MAX, as the helper writes them.
   */
  function parsePathAliases(value) {
    if (!value) return [];
    var list;
    try { list = JSON.parse(value); } catch (err) { return []; }
    if (!Array.isArray(list) || list.length > protocol.ALIAS_MAX) return [];
    return list.filter(protocol.isPathAlias);
  }

  /** This page's other addresses in its review ("origin path"), or []. */
  function parseSpellings(value) {
    if (!value) return [];
    var list;
    try { list = JSON.parse(value); } catch (err) { return []; }
    if (!Array.isArray(list) || list.length > protocol.ALIAS_MAX) return [];
    return list.filter(protocol.isSpelling);
  }

  /** Explicit options win over the tag; the tag is the default, not the law. */
  function resolveConfig(doc, options, script) {
    var opts = options || {};
    var fromTag = readScriptConfig(doc, script);
    return {
      review: opts.review || fromTag.review,
      token: opts.token !== undefined ? opts.token : fromTag.token,
      helper: opts.helper || fromTag.helper || protocol.DEFAULT_HELPER_ORIGIN,
      frames: opts.frames !== undefined ? opts.frames : fromTag.frames,
      start: opts.start !== undefined ? opts.start : fromTag.start,
      // True only on a notes review (design call 2). Editing reads it to open
      // an empty page for typing; every other empty page stays in reading.
      notes: opts.notes !== undefined ? opts.notes === true : fromTag.notes === protocol.NOTES_ON,
      // True only on a page the helper serves itself. choices.js arms choice
      // groups only then; a dev server's page never carries the attribute.
      documentPage:
        opts.documentPage !== undefined ? opts.documentPage === true : fromTag.documentPage === protocol.DOCUMENT_ON,
      aliases: Array.isArray(opts.aliases) ? opts.aliases : fromTag.aliases || [],
      pathAliases: Array.isArray(opts.pathAliases) ? opts.pathAliases : fromTag.pathAliases || [],
      spellings: Array.isArray(opts.spellings) ? opts.spellings : fromTag.spellings || [],
      from: opts.review ? "options" : fromTag.from
    };
  }

  // ---------------------------------------------------------------------------
  // A page inside a frame is not a page to review
  // ---------------------------------------------------------------------------
  //
  // reveal.js's speaker-notes window is what found this. Pressing S on a deck
  // opens a second window whose job is to show the notes, and the way it shows
  // the current slide is to embed THE SAME DECK in an iframe (older versions
  // load plugin/notes/notes.html, newer ones write an inline document; both
  // frame the deck with a `?receiver` style query and talk to the real window
  // over postMessage). That embedded copy carries the deck's own script tags,
  // so the library booted a second time, on the same review, in a window the
  // reviewer never asked to review anything in.
  //
  // What the reviewer then saw was the two windows fighting over the review's
  // window claim: refusal panels, a read-only rail, and a heartbeat churning
  // between them. Ken, presenting: "something is happening when I pull up
  // speaker notes where LAHE is trying to interact with them."
  //
  // So a framed document boots NOTHING: no rail, no pill, no sync, no
  // listeners, no storage writes. It is not an error and it is not announced on
  // the page, because the page is the notes window's business and the reviewer
  // is looking at the real one. The decision is readable afterwards as
  // LAHE.layer.skipped, which is how a test and a curious developer tell "the
  // library was framed" from "the script tag is wrong".
  //
  // A page that genuinely wants to review an embedded document opts back in
  // with data-lahe-frames="allow" on the script tag.

  var SKIPPED_FRAMED = "framed";

  var FRAMED_REASON =
    "this document is inside a frame, so the library did not boot. The window that framed it owns the review. " +
    'Add ' + protocol.SCRIPT_ATTR.FRAMES + '="' + protocol.FRAMES_ALLOW + '" to the script tag to review a framed document anyway.';

  /**
   * Are we inside a frame?
   *
   * Pure over a window-shaped object, so the rule is unit-testable with no
   * browser. A cross-origin top THROWS on access, and that throw is itself the
   * answer: only a framed document can have a top it is not allowed to read.
   *
   * @param {Object} win anything with a `top`
   * @returns {boolean}
   */
  function isFramed(win) {
    if (!win) return false;
    try {
      if (!win.top) return false;
      return win.top !== win;
    } catch (error) {
      return true;
    }
  }

  /**
   * Should this document boot?
   *
   * @param {Object} win
   * @param {string|null} [frames] the script tag's data-lahe-frames value
   * @returns {{framed: boolean, skip: boolean, reason: (string|null)}}
   */
  function frameDecision(win, frames) {
    var framed = isFramed(win);
    if (!framed) return { framed: false, skip: false, reason: null };
    if (String(frames || "").toLowerCase() === protocol.FRAMES_ALLOW) {
      return { framed: true, skip: false, reason: null };
    }
    return { framed: true, skip: true, reason: SKIPPED_FRAMED };
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------

  var current = null;
  // Set once, by a boot that decided not to boot. Published on the module's own
  // handle (LAHE.layer.skipped) rather than on the page global, because the page
  // global is the library reporting on a review it is running and there is none.
  var skipped = null;
  // Assigned at the bottom of this file. Named here because boot() may run
  // before it exists (nothing does today) and writing to a missing binding is a
  // ReferenceError in strict mode.
  var api = null;

  /**
   * Wire the library onto this page.
   *
   * @param {Object} [options]
   * @param {string} [options.review]  the review id; the script tag's otherwise
   * @param {string} [options.token]
   * @param {string} [options.helper]
   * @param {boolean} [options.startSync]  default true. The CP1 walk starts sync
   *        itself, because the walk is about what happens either side of it.
   * @returns {Object} the boot handle
   */
  function boot(options) {
    var opts = options || {};
    var doc = opts.document || (typeof document !== "undefined" ? document : null);
    var win = opts.window || (typeof window !== "undefined" ? window : null);
    if (!doc || !win) {
      return { booted: false, reason: "no document: the layer needs a page", version: VERSION };
    }

    var config = resolveConfig(doc, opts, opts.script || ownScript);

    // BEFORE the missing-review throw, and before anything is bound, mounted or
    // written: a framed document is not this library's business at all, and a
    // frame with no review id on it should be silent rather than loud.
    var frames = frameDecision(win, config.frames);
    if (frames.skip) {
      skipped = frames.reason;
      if (api) api.skipped = frames.reason;
      return { booted: false, skipped: frames.reason, reason: FRAMED_REASON, version: VERSION };
    }

    if (!config.review) {
      // Fails closed and LOUD. A page with the library on it and no review id
      // is a misconfiguration, and a quiet no-op here is a reviewer typing into
      // a rail that never appears.
      throw new Error(
        "LAHE.layer.boot: no review id. The script tag needs " +
          protocol.SCRIPT_ATTR.REVIEW +
          ', as in <script src="..." ' +
          protocol.SCRIPT_ATTR.REVIEW +
          '="rev-abc" ' +
          protocol.SCRIPT_ATTR.TOKEN +
          '="...">'
      );
    }
    if (current) return current;

    var reviewId = config.review;

    // THE DOCUMENT STYLE PREVIEW, put back first (docs/features/
    // 20260930.01_style_switcher). A kept preview survives the agent's rebuild,
    // and it goes on BEFORE the reading position is restored just below, so the
    // reader lands where they were in the style they are about to see. A
    // preview the document now carries (the agent applied it) is dropped here
    // instead. Everything else about the switch is wired after the rail exists.
    var styleSwitch =
      opts.styleSwitch ||
      ns.styleSwitch.createStyleSwitch({
        document: doc,
        window: win,
        reviewId: reviewId,
        // The page's identity as records spell it, read at call time. pageNow
        // is a declaration further down and is hoisted.
        pagePath: function () {
          return pageNow().path;
        },
        blocks: function () {
          return ns.sync.blockCandidates(doc);
        },
        nameOf: function (id) {
          return styleNameOf(id);
        }
      });
    var restoredStyle = styleSwitch.restore();

    // LAHE's hashless auto-reload leaves one exact, one-shot viewport marker.
    // Consume it before mounting the rail, merging records, or replaying edits,
    // all of which are avoidable layout work. This call only lives on boot, so
    // an SPA/Turbo remount and a bfcache restore never apply numeric scrolling.
    //
    // A restored style preview changes the layout once its stylesheet and fonts
    // land, so the reader is put back after that, not before: the block would
    // otherwise be placed against the document's own style and then move. The
    // wait is bounded, so a stylesheet that never answers cannot hold the
    // reader at the top of the page.
    if (restoredStyle && restoredStyle.landed && typeof win.setTimeout === "function") {
      var putBack = false;
      var putReaderBack = function () {
        if (putBack) return;
        putBack = true;
        restoreReadingPosition();
      };
      restoredStyle.landed.then(putReaderBack, putReaderBack);
      win.setTimeout(putReaderBack, STYLE_RESTORE_WAIT_MS);
    } else {
      restoreReadingPosition();
    }

    function restoreReadingPosition() {
      if (ns.sync.restoreViewportAfterReload(win, reviewId)) {
        // The restore put the reviewer's block back under their eye. The page is
        // not finished arriving yet, though: mermaid has not drawn, images with no
        // dimensions have not reserved their space, and a webfont may still swap.
        // Each of those moves the layout after the restore, which is the jump the
        // reviewer sees. So the block is re-asserted across the same window replay
        // defers a lost verdict over, and the page is held invisible for the first
        // few hundred milliseconds of it so the correcting does not read as jitter.
        var landing = ns.sync.lastReloadRestore();
        if (landing && landing.byBlock) {
          ns.sync.steadyAfterReload(win, {
            text: landing.text,
            offset: landing.offset,
            settleMs: ns.replay.SETTLE_MS
          });
        }
      }
    }

    var store = opts.store || ns.store.createStore();
    var rail =
      opts.rail ||
      ns.overlay.createRail({
        store: store,
        reviewId: reviewId,
        // data-lahe-start="hidden": a page that is presented more often than it
        // is reviewed comes up with nothing of the library's on screen. The
        // reviewer's own stored choice does the same job on an ordinary page;
        // the rail reads that one itself.
        present: String(config.start || "").toLowerCase() === protocol.START_HIDDEN
      });
    rail.mount();

    // The page in front of the reviewer RIGHT NOW, re-read rather than pinned at
    // boot. An SPA or a Turbo app changes the document under one boot: inject.js
    // remounts on pushState, turbo:load and popstate, and a `page` computed once
    // kept stamping the OLD path onto records made after the navigation. The
    // record then belonged to a page the reviewer was no longer on, and the
    // scope filter hid it on the next real load: their own comment, gone.
    function pageNow() {
      return record.pageFrom(
        { origin: win.location.origin, pathname: win.location.pathname, href: win.location.href, title: doc.title },
        { seq: 1, aliases: config.aliases, path_aliases: config.pathAliases, spellings: config.spellings }
      );
    }

    var page = pageNow();

    // Called on every remount (inject.js's rebind), which is the moment the
    // document may have become a different page. Everything downstream reads
    // `page` at call time: the scoped store's filter, comments.bind, and the
    // handle the tests read.
    /**
     * Re-read which page this is, and say whether it CHANGED.
     *
     * The boolean matters. Everything downstream reads `page` at call time, so a
     * new page identity is enough to make the next read correct, and that is
     * where this stopped. What it never did was tell anything that the reads
     * already on screen were now wrong.
     */
    function refreshPage() {
      var next = pageNow();
      if (record.pageKeyFor(next) === record.pageKeyFor(page)) return false;
      page = next;
      if (handle) handle.page = page;
      return true;
    }

    /**
     * Drop what the page we just left had on screen.
     *
     * A FULL LOAD NEVER NEEDED THIS, which is why it was missing. A new document
     * boots with an empty rail and fills it from the scoped store, so page A's
     * cards are gone because nothing ever drew them. A client-side navigation
     * (Turbo, and every Rails app does this) keeps the document: the URL changes,
     * the body is swapped, and the rail is still holding every card it drew for
     * the page that is no longer here.
     *
     * The scoped store was right the whole time and so were the records: they
     * carry the path they were made on, and the next read filters correctly. It
     * was only the rail that kept showing them, which is the half a reviewer
     * actually looks at (Ken, live, 2026-08-25, walking a Rails app).
     *
     * Each tab drops its own rows for items it can no longer see, and dropping a
     * row releases the card, so this is the tabs' own refresh and no new rule
     * about what belongs on screen.
     */
    function forgetThePageWeLeft() {
      if (tab && typeof tab.refresh === "function") tab.refresh();
      if (done && typeof done.refresh === "function") done.refresh();
      if (editsTab && typeof editsTab.refresh === "function") editsTab.refresh();
    }

    // -------------------------------------------------------------------------
    // THIS PAGE'S RECORDS, AND NOBODY ELSE'S
    // -------------------------------------------------------------------------
    //
    // A review MAY span pages: the records carry page_origin and page_path,
    // review.json groups by page, and `lahe add` re-attaches a second page to an
    // existing review on purpose. But browser storage is keyed by REVIEW ID (it
    // has to be, so one page's rail is one review), so store.read hands back
    // every record the review holds, whichever page made it.
    //
    // The layer can only act on the ONE document it is loaded into, so anything
    // from another page is filtered out HERE, at the single read boundary, and
    // every surface below is handed the scoped store: replay and anchoring, the
    // rail's Active and Done lists, the count pill, and the highlights. A
    // second page attached to a live review otherwise inherited all 78 of the
    // first page's items, tried to re-anchor them here, and listed them in the
    // rail (Ken, live, 2026-08-17).
    //
    // FILTERED, NEVER DELETED. A foreign record is another page's outstanding
    // work: it is not removed, not acknowledged, not re-posted, and not touched
    // in any way. It is simply not this page's business. `lahe status` and
    // review.json still show the whole review, which is where an agent looks.
    //
    // record.samePage carries the rule, including what file:// does to it.
    // Export keeps the UNSCOPED store deliberately: Copy and Export are the
    // reviewer handing over the review, not this page's slice of it.
    var scopedStore = pageScoped(store);

    // Reads `page` at call time, never a copy: after a navigation the filter has
    // to answer for the page the reviewer is on now (see refreshPage).
    function pageScoped(inner) {
      var wrapper = Object.create(null);
      Object.keys(inner).forEach(function (name) {
        wrapper[name] = inner[name];
      });
      wrapper.read = function (id) {
        return inner.read(id).filter(function (item) {
          return record.samePage(item, page);
        });
      };
      wrapper.readItem = function (id, itemId) {
        var got = inner.readItem(id, itemId);
        return got && record.samePage(got, page) ? got : null;
      };
      return wrapper;
    }

    // A failure the comment surface cannot act on, most of all a browser storage
    // that is full while the reviewer is typing, goes to the rail's own failure
    // list. Without somewhere to put it the write path would have to throw, out
    // of the textarea's input handler, which is what it used to do.
    var comments =
      opts.comments ||
      ns.comments.createComments({
        store: scopedStore,
        reviewId: reviewId,
        page: page,
        onFailure: function (failure) {
          rail.failures.add(failure);
        },
        // Leaving a comment box sends its draft past the 10 second floor.
        // `sync` is built further down; by the time a reviewer can leave a box
        // it exists.
        onLeave: function () {
          if (sync && typeof sync.flushNow === "function") sync.flushNow("blur");
        }
      });
    comments.bind({ page: page });

    // -------------------------------------------------------------------------
    // Is the reviewer in the middle of something?
    // -------------------------------------------------------------------------
    //
    // One timestamp, four event types, bound once on the document in the
    // capture phase. Capture on the document is enough for both halves of the
    // question: an event inside the rail's closed shadow root still propagates
    // out to the document (retargeted, which does not matter here, since only
    // the TIME is wanted), so this sees a click on a card and a click on the
    // page through the same handler, with no listener inside the rail at all.
    //
    // isTrusted is the whole of "not our own synthetic events": every event the
    // library dispatches itself is untrusted by construction, so nothing the
    // tool does to the page can make the tool think the reviewer is busy.
    var lastInteractionAt = 0;
    var interactionBusyMs = INTERACTION_BUSY_MS;

    function noteInteraction(event) {
      if (event && event.isTrusted === false) return;
      lastInteractionAt = Date.now();
    }

    function sinceInteraction() {
      if (!lastInteractionAt) return Infinity;
      return Date.now() - lastInteractionAt;
    }

    ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (type) {
      ns.listeners.shared.on(doc, type, noteInteraction, { capture: true, passive: true }, ns.listeners.GROUP.INTERACTION);
    });

    // The Active tab's contents live INSIDE the rail's own Active pane, so
    // there is one rail on the page and one host under it.
    var tab = createTab();
    // The Done tab, wired the same way: 3A's file draws what the Done pane
    // holds, and it is also what an agent's answer reaches when the reply poll
    // brings one back.
    var done = createDoneTab();

    function createTab() {
      var made = ns.tabActive.createActiveTab({
        store: scopedStore,
        reviewId: reviewId,
        comments: comments,
        overlay: rail,
        host: rail.tabBody(ns.overlay.TAB.ACTIVE),
        // The same answer the Done tab gets: a refused window locks its
        // add-another-message boxes, and a click on one gets the way out.
        isReadOnly: function () {
          return readOnlyActive;
        }
      });
      made.mount();
      return made;
    }

    function createDoneTab() {
      var made = ns.tabDone.createDoneTab({
        store: scopedStore,
        // The whole review, for the one question that is not about this page:
        // whether a record it already announced is still in the review at all.
        allStore: store,
        reviewId: reviewId,
        comments: comments,
        overlay: rail,
        host: rail.tabBody(ns.overlay.TAB.DONE),
        sync: function () {
          return sync;
        },
        onContinued: function (next) {
          tab.refresh();
          // The Edits row reads the record too: after "Use the fixes" its block
          // list has to show the fixed words.
          if (editsTab && typeof editsTab.refresh === "function") editsTab.refresh();
          // A continuation that leaves the record waiting for the agent has
          // to reach the page now, and replay reads the items CACHE, so the
          // cache is refreshed first. Two cases need it: "Use the fixes" on a
          // placed run (branch three rewrites the blocks in place), and a
          // refused card the reviewer sends back (a reply, or Keep mine on its
          // clash). Replay skips a refused card, so without this its words
          // stay off the page until the next reload (spec 20261011.01).
          if (next && ns.record.isReplayable(next)) {
            refreshItems();
            ns.replay.schedule(ns.replay.REASON.REPLY, { immediate: true });
          }
        },
        isReadOnly: function () {
          return readOnlyActive;
        },
        // Present mode. A reply that folds while the reviewer is presenting
        // must not toast over a slide, and must still be waiting for them when
        // they come back: see the onPresent handler below, which asks the Done
        // tab for exactly that on the way out.
        isHidden: function () {
          return rail.isPresenting();
        }
      });
      made.mount();
      return made;
    }

    // Every status the line has shown, newest last, for the browser harness to
    // assert on. One entry per TRANSITION, and the status line deliberately
    // holds its reading while work is queued and in flight, so an ordinary
    // session adds a handful and only a helper going away and coming back adds
    // more. Capped so an afternoon of that does not grow it without end, the
    // same way sync.js caps repliesSeen (the 2026-09-16 memory audit).
    var statusLog = [];
    var STATUS_KEPT = 200;
    // revertChecks counts the check having RUN on this load, which is what a
    // test waits on: "the check ran and reopened nothing" is a real result and
    // an arbitrary sleep is the only other way to observe it.
    var counters = { merges: 0, cardsDrawn: 0, revertChecks: 0, revertReopens: 0, changesPainted: 0, adopted: 0, othersShown: 0 };

    // The window-session state machine's boot half (D5, findings 1/12, NEW-2). A
    // window that loses the claim goes READ-ONLY: its edit and comment handlers
    // are torn down so it writes nothing to the shared bucket, and the refusal
    // panel is shown. Its button re-claims with a takeover, and on success the
    // handlers are re-installed and the panel hidden.
    var readOnlyActive = false;
    // The choice groups on this page (choice buttons). Made after the rail,
    // sync and replay are wired; the hooks above read it when they fire.
    var choices = null;

    function enterReadOnly(info) {
      if (readOnlyActive) {
        rail.showRefusal(info);
        return;
      }
      readOnlyActive = true;
      // The panel carries the whole message (what happened, the takeover
      // button), so the chip saying the same two sentences beside it is
      // clutter, not information: one surface per fact (Ken, 2026-08-18).
      // exitReadOnly's clear stays for the panel-less paths; this clear covers
      // entering read-only with the chip already standing.
      rail.failures.clear("SECOND_WINDOW_REFUSED");
      comments.closeAll();
      // unbind, NEVER comments.teardown(): teardown also tears down the SHARED
      // highlight surface the rail lives in, and the next gesture after a
      // takeover then died on highlight.surface's second-host guard. The
      // reviewer pressed "Review here instead", the helper granted it, and the
      // window still could not comment (first-real-use bug two, 2026-08-14).
      comments.unbind();
      editing.teardown();
      done.setReadOnly();
      if (tab && typeof tab.setReadOnly === "function") tab.setReadOnly();
      rail.setPdfEnabled(false);
      rail.showRefusal(info);
    }

    function exitReadOnly() {
      if (!readOnlyActive) return;
      readOnlyActive = false;
      // NOT WHILE PRESENTING. Getting the claim back is not a reason to put
      // comment and edit handlers back on a page the reviewer is showing a
      // room; leaving present mode re-arms them (see applyPresent).
      if (!rail.isPresenting()) {
        comments.bind({ page: page });
        editing.bind({ page: page });
        if (tab && typeof tab.ensureNoteBox === "function") tab.ensureNoteBox();
      }
      done.setReadOnly();
      if (tab && typeof tab.setReadOnly === "function") tab.setReadOnly();
      rail.setPdfEnabled(true);
      rail.hideRefusal();
      // The condition ended, so its chip goes too (clear, not dismiss: dismiss
      // would suppress every future refusal's chip).
      rail.failures.clear("SECOND_WINDOW_REFUSED");
      // This window is now the review's holder, so it does what boot does for
      // a holder: commit what a dead window left as a draft. After a crash the
      // helper still names the dead window for a while, so the next load
      // starts read-only and only gets here once it takes the review back.
      if (typeof editing.recoverWithdrawn === "function" && editing.recoverWithdrawn().length) {
        ns.replay.schedule(ns.replay.REASON.BOOT);
      }
      // A collision flagged while this window was refused was held, not spent.
      // The reviewer has taken the review back, so tell it now.
      if (conflictToasts) conflictToasts.sync();
    }

    var sync = opts.sync || ns.sync.createSync({
      review: reviewId,
      token: config.token,
      helperOrigin: config.helper || undefined,
      store: store,
      onStatus: function (state) {
        statusLog = statusLog.concat([state]).slice(-STATUS_KEPT);
        rail.setStatusLine(state);
        // A choice group reads "kept" until the helper stores its press. The
        // status line moves when a post lands, so that is when it is read again.
        if (choices) ns.replay.paintChoices();
      },
      // Whether an agent is actually listening, from the helper's own files
      // rather than from anything the agent said. The rail shows it under the
      // status line, calm for watching and working, loud only for unattended.
      onAgentLiveness: function (liveness) {
        rail.setAgentLiveness(liveness);
      },
      // The helper's first word on whether this page's source can carry a
      // stamp. The page check declines to run its stamp half until it has
      // this, so the first answer is the moment to run the check once.
      onStampCarriable: function () {
        // Only after the settle pass has run: before it, the pass itself will
        // read the answer (it arrives within the settle window on any live
        // helper). Running the check early, ahead of replay's boot pass, is
        // not the fix for a check that ran on a guess.
        if (!settledOnce || typeof win.setTimeout !== "function") return;
        win.setTimeout(function () {
          if (!handle || current !== handle) return;
          runRevertCheck();
        }, 0);
      },
      onFailure: function (failure) {
        rail.failures.add(failure);
      },
      // A standing failure whose condition ended: the chip goes (clear, not
      // dismiss, so the next real failure of that code still gets one).
      onRecovered: function (code) {
        rail.failures.clear(code);
      },
      onLimit: function (text) {
        rail.setLimitNote(text);
      },
      // A choice group shows "kept" until the helper stores its press, and
      // "open" from then on.
      onAcknowledged: function () {
        if (choices) {
          refreshItems();
          ns.replay.paintChoices();
        }
      },
      // The helper refused a run event (record.validateRun), so the agent has
      // not seen it. The refusal lives in sync; the card asks for it through
      // the source set below and repaints now, so a refused item is never shown
      // as sent (free writing, plan Task 3.2).
      onItemRefused: function (itemId) {
        rail.refreshCard(itemId);
      },
      onRefused: function (info) {
        enterReadOnly(info);
      },
      onHeld: function () {
        exitReadOnly();
      },
      onReplies: function (events) {
        // An answer to a change the reviewer undid before this page heard it.
        events.forEach(function (event) {
          if (event.event !== ns.protocol.EVENT.REPLY_FOLDED || event.accepted !== true) return;
          editing.replyAfterUndo(event.item, event.rev, event.reply && event.reply.status);
        });
        // 1B's poll loop brings folded replies and rejected lines back; 3A's
        // file decides what each one does to a card.
        done.applyReplies(events);
        // A reply moves a choice group's state (open to done, question, not
        // handled) without a repaint of the page. Replay reads the items
        // cache, so the cache is read again from the store first.
        if (choices) {
          refreshItems();
          ns.replay.paintChoices();
        }
        // The Active tab's rows depend on the reply too, and nothing else tells
        // them it arrived. Two things on an outstanding row turn on "has this
        // been answered yet": the note's own editability, and the box for adding
        // another message. Both were reading a record from before the fold, so
        // an answered comment kept offering an input that its own write path
        // then refused, which is a control that looks live and does nothing.
        if (tab && typeof tab.refresh === "function") tab.refresh();
        // Any reply to a style request ends its waiting line.
        if (typeof refreshStylePanel === "function") refreshStylePanel();
      },
      // R36's reload, the two halves boot owns. Mid-work means an open edit
      // session or a comment box on screen: the reload waits for both, because a
      // page that swaps under a half-typed sentence is worse than a late reload.
      isBusy: function () {
        if (editing && typeof editing.isEditing === "function" && editing.isEditing()) return true;
        // busyBoxes, not openBoxes: the rail's page-note box is open for the
        // whole session, and counting it deferred the reload forever.
        if (comments && typeof comments.busyBoxes === "function" && comments.busyBoxes().length > 0) return true;
        // READING IS WORK TOO. See INTERACTION_BUSY_MS: a reviewer who just
        // clicked a card is looking at it, and swapping the page under them is
        // the same injury as swapping it under a half-typed sentence.
        if (sinceInteraction() < interactionBusyMs) return true;
        return false;
      },
      // What the rail is showing, read at the last moment before the document
      // goes away, so the page that replaces it can put it back.
      railState: function () {
        return rail.railState();
      },
      // Said before the document goes away, so the reload is announced rather
      // than a surprise. The reviewer's outstanding work is replayed onto the
      // new page by D7's pass, which is why this sentence can promise it.
      onPageChanged: function () {
        // The reload saves its reading next, so a reading still owed is taken
        // first, or the reviewer's own change would count as the page's.
        owedScan.take();
        rail.setStatusLine(ns.overlay.STATUS.PAGE_RELOADING);
      }
    });

    rail.setRefusalSource(function (itemId) {
      return sync && typeof sync.refusalFor === "function" ? sync.refusalFor(itemId) : null;
    });

    // The refusal panel's "Review here instead" button (finding 12), through the
    // same action seam Copy and Export use.
    rail.onAction("takeover", function () {
      rail.markRefusalPending();
      // BOTH REFUSALS, not just the helper's. The two shapes fail differently
      // (D5): the helper refuses a window it cannot see the storage of, and the
      // client Web Lock refuses a second tab in the same browser profile. This
      // button only ever posted to the helper, so on a helperless local refusal
      // the one fix offered to the reviewer could never work. The lock claim
      // runs first and its answer is honest: it succeeds once the other tab is
      // gone and it says so while the other tab is alive.
      var reclaimLock =
        store && typeof store.claimWindow === "function"
          ? store.claimWindow(reviewId).catch(function () {
              return null;
            })
          : Promise.resolve(null);

      return reclaimLock.then(function (claimed) {
        return sync.takeover().then(function (result) {
          if (result && result.ok) return result;
          // Still refused. On a READ-ONLY window the panel is the right place to
          // say so and the button goes back to pressable. On a window that is
          // NOT read-only the panel must not appear at all: it was only ever
          // reachable from a stale chip, hideRefusal only runs on the way out of
          // read-only, and the reviewer was left with a permanent panel over a
          // page they could still edit. The chip says it instead, and it has an
          // X.
          var reason =
            (result && result.reason) ||
            (claimed && claimed.acquired === false && claimed.reason) ||
            "The review is still open in another window.";
          if (readOnlyActive) rail.showRefusal({ reason: reason, tried: true });
          // No answer says nothing about who holds the review, and this window
          // still does. A chip here once said that another window had it.
          else if (!result || result.why !== "no_answer") rail.failures.add(failures.failure("SECOND_WINDOW_REFUSED", reason));
          return result;
        });
      });
    });

    // Copy and Export (3C). The rail holds the buttons and hands the click on;
    // this is where the click meets the work. Both controls are visible at all
    // times (D10), so both are wired at all times: a handler registered only
    // when the helper is missing is a button that does nothing on the day the
    // reviewer needs it.
    var exporter = opts.exporter || ns.exporter.createExport({
      review: reviewId,
      token: config.token,
      helperOrigin: config.helper,
      store: store,
      sync: sync,
      rail: rail,
      document: doc,
      window: win
    });
    ns.exporter.configure(exporter);
    rail.onAction("copy", exporter.copyReview);
    // "Save as PDF" in the PDF button's tray sends the agent the note a
    // reviewer would type, ready at once, and shows the tab its card lands in
    // (docs/features/20261008.01_pdf_button). The note box is left alone.
    rail.onAction(ns.overlay.PDF.ACTION, function () {
      if (readOnlyActive) return null;
      var asked = comments.mintReadyNote(ns.overlay.PDF.REQUEST, page);
      rail.selectTab(ns.overlay.TAB.ACTIVE);
      return asked;
    });
    rail.onAction("export", exporter.exportReview);
    // Hold (docs/features/20260917.01_hold_toggle): releasing it flushes the
    // queue immediately, in one pass, past the same gate sync.js's flush()
    // checks store.isHeld against. force:true is what gets it past that gate;
    // an ordinary flush() called the instant after setHeld(false) writes would
    // still see the old value if the store write and this read ever raced.
    rail.onAction("hold-release", function () {
      return sync.flush({ force: true });
    });

    // The reading of the page's blocks that a commit, an undo or a deletion owes
    // (the handler below). It reads every block on the page, so it runs in its
    // own task, a moment after the last of them.
    var owedScan = ns.reloadParts.createOwedScan({
      clock: win,
      scan: function () {
        ns.sync.noteStableBlocks(ns.sync.blockTextsIn(doc));
      }
    });

    // The editing surface. It is handed sync, because a record is posted by the
    // same act that writes it, and it is bound to the document the way the
    // comment surface is: through the listener registry, under its own group, so
    // a remount clears exactly what it re-registers.
    var editing = opts.editing || ns.editing.createEditing({
      store: scopedStore,
      reviewId: reviewId,
      page: page,
      sync: sync,
      // The review's notes flag (design call 2): only a notes review opens an
      // empty page for typing.
      notes: config.notes === true,
      // Cmd-Shift-E from the rail returns focus to the page, unless the
      // reviewer is typing in one of the rail's own fields.
      railTextFocus: function () {
        var info = rail && typeof rail.activeElementInfo === "function" ? rail.activeElementInfo() : null;
        return !!info && (info.tag === "TEXTAREA" || info.tag === "INPUT" || info.isCardInput === true);
      },
      // Same reason as the comment surface above: a full browser storage during
      // typing is said on the rail rather than thrown at the input handler.
      onFailure: function (failure) {
        rail.failures.add(failure);
      }
    });
    editing.bind({ page: page });

    // The zoom viewer: a magnifier button on graphs and large images, opening a
    // full-screen view to zoom and pan (docs/features/20261007.01_zoom_viewer).
    // It reads the page and draws only in the library's own surface, so it is
    // bound once for the life of the page and a remount leaves it alone. The
    // three gates are handed in as one question, so the file knows nothing
    // about editing, pick mode or presenting: no button while any is on.
    var zoom = opts.zoom || ns.zoom.createZoom({
      document: doc,
      window: win,
      highlights: comments.highlights,
      blocked: function () {
        if (rail.isPresenting()) return true;
        if (comments.pickMode().active === true) return true;
        if (editing.isEditing()) return true;
        return typeof editing.isInEditState === "function" && editing.isInEditState();
      },
      // The button keeps clear of the rail only while the rail is open.
      railOpen: function () {
        return !rail.isCollapsed() && !rail.isPresenting();
      }
    });
    zoom.bind();

    // The hand-edit rows, drawn into each hand edit's card. Those cards sit in
    // the Active pane beside the comments (Done once handled), and the Active
    // filter separates the two. Created after the edit surface because it
    // subscribes to it: a hand edit becomes a row on the same act that writes
    // the record.
    var editsTab = makeEditsTab();

    // The Done tab mounted BEFORE this one existed, and its Reopen button moves
    // into the Edits row's footer only if that row is on the card when it paints
    // (tab_done.homeReopen). On a cold load with a handled hand edit already in
    // storage, Done painted first, found no Edits row, and left Reopen at the
    // top of the card: the relocation only ever showed up after a remount, which
    // is why the tests saw it and the reviewer did not. One refresh once both
    // rows can exist puts it where it belongs on the first paint the reviewer
    // sees.
    done.refresh();

    // R36's reload already gives the reviewer their scroll position back. This
    // gives them the RAIL back: open or closed as it actually was, the same
    // tab, the same scroll offset, the same card focused. Consumed once, and
    // only when this tool wrote it on its own way out, so a reload the reviewer
    // asked for themselves is untouched. Here, because every tab has drawn its
    // cards by now and the card to focus exists to be focused.
    var railBack = ns.sync.restoreRailAfterReload(win, reviewId);
    if (railBack) rail.applyRailState(railBack);

    // -------------------------------------------------------------------------
    // Present mode
    // -------------------------------------------------------------------------
    //
    // Ken: "sometimes during a presentation there will not be LAHE on there, but
    // during class it's nice if I can talk to the AI through the deck. I might
    // want a way to hide the pill for the chat rail."
    //
    // HIDDEN, NOT OFF, and the difference is the whole design. The rail owns
    // what is on screen (rail.setPresenting hides the surface and every wash on
    // the page in one call). This is the other half: the gestures.
    //
    //   hidden   commenting and hand-editing are disarmed, so a stray
    //            Cmd-Shift-C in front of a room does nothing
    //   still on sync keeps polling and folding, so no reply is lost; the
    //            window claim and its heartbeat carry on, so present mode is
    //            never mistaken for a window that went away; the reload guard
    //            still holds a rebuild off while the reviewer is mid-work
    //   coming back  the handlers are re-armed, the reviewer's marks are
    //            painted again, and anything that answered during the talk is
    //            put in front of them through the ordinary waiting path (up to
    //            three as messages, a bigger pile as one count)
    //
    // The way out is one chord, gestures.TOGGLE_PRESENT, bound below. It is the
    // only listener of ours a hidden library leaves armed, which is why it is
    // bound in its own group that no remount clears.

    function applyPresent(presenting) {
      if (presenting) {
        zoom.close();
        zoom.hideButton();
        comments.closeAll();
        comments.unbind();
        editing.teardown();
        return;
      }
      if (readOnlyActive) return;
      comments.bind({ page: page });
      editing.bind({ page: page });
      if (tab && typeof tab.ensureNoteBox === "function") tab.ensureNoteBox();
    }

    // A card announces the send key, so it hears when the reviewer changes it.
    rail.onSendKey(function () {
      comments.refreshSendKeyLabels();
    });

    rail.onPresent(function (presenting) {
      applyPresent(presenting);
      if (presenting) return;
      // Back on screen: the reviewer's own marks first (nothing repainted them
      // while they were unregistered), then whatever answered during the talk.
      repaintHighlights(refreshItems());
      if (!done) return;
      // Two different piles, and both of them are the reviewer's:
      //   toastWaiting    answers that arrived during the talk and have never
      //                   been on screen
      //   sweepNeglected  answers that were on screen before the talk and timed
      //                   out unread while the library was hidden, which the
      //                   sweep could not report at the time
      if (typeof done.toastWaiting === "function") done.toastWaiting();
      if (typeof done.sweepNeglected === "function") done.sweepNeglected();
      // And a collision flagged during the talk, held until now.
      if (conflictToasts) conflictToasts.sync();
    });

    // -------------------------------------------------------------------------
    // Opening and closing the panel from the keyboard
    // -------------------------------------------------------------------------
    //
    // Ken: "we need a hotkey to toggle the rail. Ideally left hand only, that
    // doesn't conflict with common hotkeys." Which key, and why that one, is
    // argued out in the gesture table; this is what the press does.
    //
    // THE SAME SEAM THE PILL AND THE COLLAPSE ARROW USE, preference and all.
    // rail.collapse persists the choice, and that is the point: a reviewer who
    // pressed a key made a decision, unlike a toast that opened the panel to
    // show them something. Present mode refuses the chord entirely, because a
    // panel sliding out in front of a room is the thing present mode exists to
    // stop, and Cmd-Shift-X is the way back. A read-only window still toggles:
    // the panel is what carries the refusal, so hiding it would hide the
    // explanation.
    //
    // WHERE THE KEYBOARD GOES. Opening lands it on the first control in the open
    // tab, so the reviewer who never touched the mouse can work. Closing gives
    // it back to whatever on the page held it when they opened the panel, and to
    // the body when that element is gone.

    /** Who had the keyboard on the page before the chord opened the panel. */
    var railFocusReturn = null;

    function pageFocusHolder() {
      var node = doc.activeElement;
      if (!node || node === doc.body || node === doc.documentElement) return null;
      // The library's own surfaces are not the page. A closed shadow root
      // reports its HOST as the page's activeElement, so without this the panel
      // remembers itself as the place the keyboard came from and hands it
      // straight back to itself on the way out.
      if (markers.isInsideOverlay(node)) return null;
      return node;
    }

    function returnFocusToPage() {
      var back = railFocusReturn;
      railFocusReturn = null;
      // FIRST, and unconditionally. Hiding the rail is not the same thing as
      // blurring what was inside it: Firefox leaves the focus on the hidden
      // control while its window is in the background, and from out here that
      // reads as the library's own host holding the keyboard. The rail takes
      // the focus off its own control by name, and only then is there a page to
      // give it back to.
      rail.releaseFocus();
      if (back && back.isConnected === true && typeof back.focus === "function") {
        try {
          back.focus();
          return;
        } catch (err) {
          // A node that refuses the focus falls through to the body below.
        }
      }
      var held = doc.activeElement;
      if (held && held !== doc.body && typeof held.blur === "function") held.blur();
      if (doc.body && typeof doc.body.focus === "function") doc.body.focus();
    }

    function toggleRail() {
      if (rail.isCollapsed()) {
        railFocusReturn = pageFocusHolder();
        rail.collapse(false);
        rail.focusFirstControl();
        return;
      }
      // Only the keyboard that was IN the panel is handed back. A reviewer who
      // put the panel away while writing a comment on the page keeps their
      // caret exactly where it was.
      var hadFocus = !!rail.focusedControl();
      rail.collapse(true);
      if (hadFocus) returnFocusToPage();
      else railFocusReturn = null;
    }

    // The two chords, in the capture phase on the document, in one listener
    // group. Capture matters twice: it beats the page's own handlers to the key
    // on a deck that binds everything, and it sees a press inside the rail's
    // closed root before the root's own typing fence stops it. The fence is on
    // the bubbling phase, so a reviewer mid-sentence in a comment box still gets
    // both chords and the page still gets neither.
    function isReviewChord(gesture) {
      var G = ns.gestures.GESTURE;
      return (
        gesture === G.COMMENT_ON_SELECTION ||
        gesture === G.ENTER_ELEMENT_PICK ||
        gesture === G.EDIT_BLOCK ||
        gesture === G.ENTER_EDIT_STATE
      );
    }
    ns.listeners.shared.on(
      doc,
      "keydown",
      function (event) {
        var decided = ns.gestures.gestureFor({
          type: "keydown",
          key: event.key,
          // The physical key, which is what makes the digit chord survive Shift
          // and the keyboard layout.
          code: event.code,
          metaKey: event.metaKey === true,
          ctrlKey: event.ctrlKey === true,
          shiftKey: event.shiftKey === true
        });
        // EXACTLY THESE TWO CHORDS AND NOTHING ELSE. Every other key, in either
        // mode, is the page's, which is what makes leaving this listener armed
        // while the library is hidden honest.
        if (decided.gesture === ns.gestures.GESTURE.TOGGLE_PRESENT) {
          if (decided.preventDefault) event.preventDefault();
          rail.setPresenting(!rail.isPresenting());
          return;
        }
        // A READ-ONLY WINDOW ANSWERS THE COMMENT AND EDIT CHORDS. Their own
        // handlers are unbound while the review is open in another window, so
        // without this the chord did nothing at all, and nothing is what Ken
        // read as broken (board row LAHE-readonly-click-feedback). The chord is
        // taken (it would have been taken in a writable window too) and the
        // refusal panel is shown and pulsed.
        if (readOnlyActive && !rail.isPresenting() && isReviewChord(decided.gesture)) {
          if (decided.preventDefault) event.preventDefault();
          if (typeof rail.nudgeRefusal === "function") rail.nudgeRefusal();
          return;
        }
        if (decided.gesture !== ns.gestures.GESTURE.TOGGLE_RAIL) return;
        // Hidden means hidden. The press is the page's while the reviewer is
        // presenting, so it is not even taken from them.
        if (rail.isPresenting()) return;
        if (decided.preventDefault) event.preventDefault();
        toggleRail();
      },
      { capture: true },
      ns.listeners.GROUP.PRESENT
    );

    // A page that boots hidden (the reviewer's own stored choice, or
    // data-lahe-start="hidden") has to have its gestures disarmed too: the
    // surfaces above were mounted and bound before this line.
    if (rail.isPresenting()) applyPresent(true);

    // -------------------------------------------------------------------------
    // End review (D10)
    // -------------------------------------------------------------------------
    //
    // The rail holds the door and asks the question; this is where the answer
    // meets the work. Three things happen in a fixed order, and the order is
    // the whole correctness of it:
    //
    //   1. the outbox is drained, so the reviewer's last keystrokes reach the
    //      helper BEFORE the archive event does. sync.endReview does this
    //      itself, so no caller can forget it,
    //   2. the archive event lands,
    //   3. the hand-edit list is put in front of the reviewer.
    //
    // Step 3 is not decoration. R39's list exists so style-guide patterns can be
    // spotted, and the hand-edit cards have held it all along; what they never
    // had was the MOMENT. A list always on screen is one a reviewer stops seeing
    // by the third comment, so the payoff happens at the close, which is when a
    // session's worth of edits reads as a pattern rather than as a row.
    rail.onAction("end", function () {
      // The whole review, not this page's slice: ending ends every page of it,
      // so the count has to be honest about the pages the reviewer is not
      // looking at.
      var counts = ns.overlay.endReviewCounts(store.read(reviewId));
      return rail.promptEndReview({
        unanswered: counts.unanswered,
        drafts: counts.drafts,
        run: function () {
          return sync.endReview().then(function (result) {
            var words = ns.overlay.END_REVIEW;
            if (!result.ok) {
              return { ok: false, message: words.FAILED, detail: result.reason };
            }
            return surfaceHandEdits().then(function (surfaced) {
              var message = surfaced.count === 0 ? words.ENDED_NO_EDITS : surfaced.saved ? words.ENDED_WITH_LIST : words.ENDED;
              // Said out loud rather than assumed: anything still queued is in
              // browser storage and goes out on the next load, which is not
              // obvious to someone who just closed their review.
              if (result.unsent) message += " " + words.UNSENT;
              return {
                ok: true,
                message: message,
                endedAt: result.endedAt,
                outstandingKept: result.outstandingKept,
                handEdits: surfaced.count,
                saved: surfaced.saved
              };
            });
          });
        }
      });
    });

    /**
     * The closing step: the session's hand edits, in front of the reviewer.
     *
     * It reuses the hand-edit rows' own export seam rather than formatting a
     * second list. Two lists of one thing is how the two of them start
     * disagreeing. On screen, the Active pane is filtered to hand edits, so the
     * list the file holds is the list the reviewer is looking at.
     */
    function surfaceHandEdits() {
      var count = editsTab && typeof editsTab.rowCount === "function" ? editsTab.rowCount() : 0;
      rail.selectTab(ns.overlay.TAB.ACTIVE);
      if (count && typeof rail.setActiveFilter === "function") rail.setActiveFilter(ns.overlay.FILTER.EDITS);
      if (!count || !editsTab || typeof editsTab.exportList !== "function") {
        return Promise.resolve({ count: count, saved: false });
      }
      return editsTab.exportList().then(
        function (out) {
          return { count: count, saved: !!(out && out.ok) };
        },
        function () {
          // A file that would not save is not a reason to leave the review
          // open: the list is on screen either way, and the message says which
          // of the two happened.
          return { count: count, saved: false };
        }
      );
    }

    function makeEditsTab() {
      var made = ns.tabEdits.createEditsTab({
        store: scopedStore,
        reviewId: reviewId,
        overlay: rail,
        host: rail.tabBody(ns.overlay.TAB.ACTIVE),
        editing: editing,
        // The commit wash reads these three; named here, not fished out of the
        // page's namespace by the tab.
        washModules: { anchor: ns.anchor, blocks: ns.blocks, highlight: ns.highlight }
      });
      made.mount();
      return made;
    }

    // The records replay runs over. Read from the store and CACHED between
    // changes, not re-read per pass: replay stamps a lost region on the object
    // it was handed, and a fresh copy every pass would throw that stamp away and
    // re-stamp it, which turns "this record was untouched" into a diff on every
    // pass. Every write refreshes the cache.
    var items = scopedStore.read(reviewId);

    function refreshItems() {
      items = scopedStore.read(reviewId);
      return items;
    }

    // The load-merge. Everything browser storage holds for this review comes
    // back as a card, drafts included. It runs on boot AND after every remount:
    // a page restored from the back/forward cache never re-ran boot, and its
    // rail would otherwise show whatever it showed before the reviewer left.
    function merge() {
      var merged = refreshItems();
      merged.forEach(function (item) {
        rail.upsertCard(item);
        counters.cardsDrawn += 1;
      });
      repaintHighlights(merged);
      counters.merges += 1;
      return merged;
    }

    // The kinds that carry a mark on the page. An edit is not one of them: its
    // mark IS the changed text, which replay puts back.
    var PAINTED_KINDS = [record.KIND.COMMENT, record.KIND.NOTE];

    /**
     * Put the reviewer's marks back on the page.
     *
     * A highlight is DOM, so it dies with the page and it is not restored by
     * anything else here: the records come back from browser storage, the cards
     * are redrawn above, replay puts committed edits back, and until this
     * existed the passages themselves came back bare (found on a reload,
     * 2026-08-14). The reviewer's marks are their map of what they have already
     * looked at, so a reload that erases them is a reviewer reading the page
     * twice.
     *
     * comments.repaint resolves the record's own anchor against the page as it
     * is now and paints nothing when it does not bind, which is the honest
     * answer and the same one replay gives: a passage the agent deleted stays
     * unpainted and keeps its lost state.
     *
     * A HANDLED item is skipped, because a handled item having no highlight is
     * the rule (R37), not an accident. An item whose box is open is skipped too:
     * its paint is the louder ACTIVE one, and repainting would quietly downgrade
     * the passage the reviewer is looking at right now.
     */
    function repaintHighlights(merged) {
      // Every open highlight is found again against the same page, so they
      // share one reading of its text (anchor.withPageReading). The stylesheet
      // goes on first: added by the first paint, it would change the page in
      // the middle of that reading and throw it away.
      if (comments.highlights && comments.highlights.ensureStylesheet) comments.highlights.ensureStylesheet();
      ns.anchor.withPageReading(doc, function () {
        merged.forEach(function (item) {
          if (PAINTED_KINDS.indexOf(item[record.FIELD.KIND]) === -1) return;
          if (item[record.FIELD.STATE] === record.STATE.HANDLED) return;
          var id = item[record.FIELD.ID];
          if (comments.boxFor(id)) return;
          comments.repaint(id);
        });
      });
    }

    merge();

    // Ken's copy, on the card the reviewer just took back.
    var TOOK_BACK_NOTICE = "You took this back. The agent is asked to remove it from the source.";

    editing.onChange(function (item, event) {
      // The reviewer just changed a block, so the reading this page compares
      // against has to include it. Without this their own edit looks like a
      // block the page changed by itself, it lands in the exclusion set, and
      // whatever occupies that position after the rebuild is silently not
      // painted: the agent's new paragraph, most often, which is the one thing
      // they most need to see.
      //
      // Not per keystroke: this reads the text of every block on the page, and
      // on a large page that was a long task per key (docs/ongoing/PERFORMANCE.md).
      // While they type, their block is protected and the change painter skips
      // it (blockIsBusy), and the commit that ends the edit owes the reading.
      if (event !== "typed") owedScan.owe();
      // No sync call here: editing posts through the sync it was handed, on the
      // same act that wrote the record, and posts the delete on the act that
      // removes one (edit-records.ts, reached from undo and retire). And NO replay pass here either. The pass
      // that follows a commit comes out of protect.release(), once, through the
      // ordinary scheduler; a second one scheduled from this callback would run
      // against the same page for no reason and would hide a regression in the
      // one that matters.
      refreshItems();
      // The record may be GONE: undo reverts the region and removes the record,
      // and it emits the item it removed. Upserting it put the card back that
      // the store had just dropped, so an undone hand edit left a ghost card
      // with no row in any tab. Ask the store what is true rather than trusting
      // the event's payload.
      var id = item[record.FIELD.ID];
      var still = scopedStore.readItem(reviewId, id);
      if (still) rail.upsertCard(still);
      else rail.removeCard(id);
      // A TAKE-BACK arrives as a new record, and the card it takes back says so.
      // Undoing a handled hand edit keeps that record (R38) and mints the work
      // of removing the change from the source, so the Done card would otherwise
      // sit there reading "I made this change" with no sign the reviewer had
      // just undone it and a new row appearing elsewhere for no visible reason.
      if (record.isRevert(item)) {
        rail.setCardNotice(item[record.FIELD.REVERTS], TOOK_BACK_NOTICE);
      }
      // And the Done tab has to hear about it. A HANDLED hand edit's Reopen
      // button lives in the Edits row's footer, so when undo drops that row the
      // button goes with it and the Done row is left on a card with no controls
      // at all. Done's own refresh drops the row for a record that is no longer
      // there, which is the whole repair.
      //
      // Not on a keystroke: typing changes the words of an open record, never
      // which records are done, and Done's refresh repaints every card it
      // holds. Run per key on a review with dozens of done cards, it made
      // typing lag seconds behind (test/browser/typing_cost.spec.js).
      if (event !== "typed") done.refresh();
    });

    // MARK AS DONE (docs/features/20261012.01_rail_cleanup). The reviewer
    // closes an outstanding card from its state chip, without waiting for an
    // agent: a leftover comment, a refused edit, or a handled claim the page
    // check held open. The record moves to handled with the reviewer named as
    // the one who closed it, the helper hears an explicit item.closed for
    // this revision, and every tab repaints from the record.
    rail.onCardClose(function (id, action) {
      if (action !== ns.overlay.MARK_DONE.ACTION) return;
      if (readOnlyActive) return;
      var item = scopedStore.readItem(reviewId, id);
      if (!item || !ns.lifecycle.canClose(item)) return;
      var closed = ns.lifecycle.closeItem(item, new Date().toISOString());
      scopedStore.write(reviewId, closed);
      sync.closeItem(closed);
      refreshItems();
      rail.upsertCard(closed);
      rail.setCardState(id, record.STATE.HANDLED);
      if (tab && typeof tab.refresh === "function") tab.refresh();
      if (editsTab && typeof editsTab.refresh === "function") editsTab.refresh();
      // Done draws the closed card, says the reviewer closed it, and takes the
      // highlight off the page.
      done.refresh();
      // A closed choice shows done on its group.
      if (choices) ns.replay.paintChoices();
    });

    comments.onChange(function (item, event, createdOnElement, meta) {
      // The reviewer deleted their own item. The card goes, and so does the
      // helper's copy: an item left in review.json after the browser dropped it
      // is work the agent would do that nobody is asking for. sync posts
      // nothing for an item it never sent (a draft deleted before its first
      // flush), so the log stays honest either way.
      if (event === "removed") {
        rail.removeCard(item[record.FIELD.ID]);
        sync.deleteItem(item);
        // A deleted press takes its mark off its group.
        if (record.isChoice(item)) {
          refreshItems();
          ns.replay.paintChoices();
        }
        return;
      }
      // "closed" is not a change to the record: the state it would post was
      // already posted by the keystroke or by ready.
      if (event === "closed") return;
      // The cache first, and before the binding below. A record the cache has
      // not picked up yet is a record the next pass cannot see, and a pass that
      // cannot see a record used to drop what it holds for it. Replay asks the
      // store rather than the cache now (its `hasItem`), so this is no longer
      // load-bearing; it stays because a rail, a replay pass and an exporter
      // reading a list that is one item behind the store is its own small class
      // of bug.
      refreshItems();
      // Creation is a binding: hand replay the node the item was made on, so
      // the still-bound rule covers element picks the text matcher can never
      // re-find (comments loads before replay, so the bridge is here).
      if (createdOnElement) ns.replay.bindElement(item[ns.record.FIELD.ID], createdOnElement);
      // sync.recordItem BEFORE rail.upsertCard, on purpose (docs/features/
      // 20260917.01_hold_toggle): the card's own paint reads whether this
      // item's event is sitting in the outbox (store.pendingEvents) to decide
      // "held" vs "ready", and recordItem is what puts it there. Painting
      // first read a "ready" card for one tick and only ever self-corrected
      // when something else happened to trigger a repaint (sync.js holds its
      // status line steady on purpose and does not repaint on every queued
      // event, see recomputeStatus), which is what the reviewer's own comment
      // count is: it stops moving after this many.
      sync.recordItem(
        item,
        event === "ready"
          ? { immediate: "ready" }
          : meta && meta.withdrawnFromReady
            ? { withdrawnFromReady: true }
            : undefined
      );
      rail.upsertCard(item);
    });

    // -------------------------------------------------------------------------
    // The Document style panel (docs/features/20260930.01_style_switcher)
    // -------------------------------------------------------------------------
    //
    // The style switch (rail/style-*.ts) does the page work and owns the words, overlay.js draws
    // the panel, comments.js mints the keep request. This is where they meet.
    // The list is fetched each time the panel opens, never on boot, except to
    // name a preview that came back with the page.
    var styleList = { loaded: false, styles: [] };
    // Every name this page has seen in a list, kept after a style leaves it,
    // so a style removed while the page is open is still named by its name.
    var knownStyleNames = Object.create(null);

    function styleNameOf(id) {
      if (id === ns.styleSwitch.HOUSE_ID) return ns.styleSwitch.HOUSE_NAME;
      var styles = styleList ? styleList.styles : [];
      for (var i = 0; i < styles.length; i += 1) if (styles[i].id === id) return styles[i].name;
      return knownStyleNames ? knownStyleNames[id] || null : null;
    }

    function refreshStylePanel() {
      if (!rail) return null;
      if (!styleSwitch.usesHouseStyle()) {
        rail.setStyleAvailable(false);
        return null;
      }
      var shown = styleSwitch.shown();
      rail.setStyleAvailable(true);
      return rail.setStyleView(
        ns.styleSwitch.panelView({
          shown: shown,
          documentId: styleSwitch.documentStyle(),
          list: styleList.styles,
          listLoaded: styleList.loaded,
          // Only a preview can be waiting, and reading the records copies all of them.
          waiting: styleSwitch.isPreviewing() && ns.styleSwitch.isWaiting(scopedStore.read(reviewId), shown),
          removed: styleSwitch.removed(),
          knownNames: knownStyleNames
        })
      );
    }

    function loadStyleList() {
      return styleSwitch.fetchList().then(function (got) {
        // A helper that is restarting has not removed any style, so the list on
        // screen, the preview and its stored choice all stay.
        if (got.answer === "unanswered") return got;
        styleList = { loaded: true, styles: got.styles };
        got.styles.forEach(function (entry) {
          knownStyleNames[entry.id] = entry.name;
        });
        // A preview of a style the list no longer has: it was removed while the
        // page was open. End it the way a failed load ends, which also drops the
        // stored choice so the next reload does not try it again.
        var shownId = styleSwitch.shown();
        if (
          styleSwitch.isPreviewing() &&
          shownId !== ns.styleSwitch.HOUSE_ID &&
          !got.styles.some(function (entry) {
            return entry.id === shownId;
          })
        ) {
          styleSwitch.dropMissing(knownStyleNames[shownId] || null);
        }
        refreshStylePanel();
        return got;
      });
    }

    // ONE request. A press while one for this style is still waiting sends
    // nothing new. Named, so a spec can prove the guard by calling it.
    function askForStyle(id) {
      if (id !== styleSwitch.shown()) return null;
      if (ns.styleSwitch.isWaiting(scopedStore.read(reviewId), id)) return null;
      var words = ns.styleSwitch.noteWords(id, styleNameOf(id) || id);
      if (!words) return null;
      var asked = comments.mintReadyNote(words, page);
      refreshStylePanel();
      return asked;
    }

    // A switch has landed: the open boxes follow their passages, and the rail
    // follows the page's ground (a style with a dark ground gets a dark rail).
    styleSwitch.onSettled(function () {
      if (comments && typeof comments.replaceOpenBoxes === "function") comments.replaceOpenBoxes();
      if (rail) rail.refreshScheme();
    });
    styleSwitch.onChange(refreshStylePanel);
    // A note reworded or deleted, or a reply folded in (onReplies, below), can
    // end the waiting line.
    // This runs on every keystroke in a comment box, so it does nothing while
    // there is no preview for a note to be waiting on.
    comments.onChange(function () {
      if (styleSwitch.isPreviewing()) refreshStylePanel();
    });
    rail.onStylePanel({
      open: loadStyleList,
      pick: function (id) {
        return styleSwitch.preview(id, { name: styleNameOf(id) });
      },
      back: function () {
        return styleSwitch.back();
      },
      dismiss: function () {
        return styleSwitch.dismissRemoved();
      },
      ask: askForStyle
    });
    // A preview that came back with the page brought its name from storage, so
    // the line names it before the list has answered.
    if (styleSwitch.isPreviewing() && styleSwitch.previewName()) {
      knownStyleNames[styleSwitch.shown()] = styleSwitch.previewName();
    }
    refreshStylePanel();
    if (styleSwitch.isPreviewing()) loadStyleList();

    // -------------------------------------------------------------------------
    // Protection, and replay
    // -------------------------------------------------------------------------
    //
    // The four modules wire to each other exactly as CP2-mid proved them on
    // test/fixtures/assets/cp2-mid-boot.js: editing marks and releases
    // protection, protection runs the commit pass, replay asks protection before
    // it writes, and protection's restore hands the rebuilt block back to
    // editing. That last one is the seam with no symptom of its own: when layer
    // three puts the reviewer's words back into a node the repaint built, the
    // open session has to move onto that node, or the text on screen is right
    // and the next keystroke goes nowhere.

    var protect = ns.protect;
    protect.install({
      document: doc,
      onRestore: function (el) {
        editing.rebind(el);
      }
    });

    // The conflict toast. A collision replay flags (branch four) writes nothing
    // to the page, so the reviewer's words vanish from where they were typing
    // and live only on the card. This tells them so, once per conflict. See
    // conflict_toast.js for the rules; replay tells it after every pass and
    // after every resolution.
    var conflictToasts = ns.conflictToast.createConflictToasts({
      rail: rail,
      reviewId: reviewId,
      storage: (function () {
        try {
          return win.sessionStorage || null;
        } catch (err) {
          return null;
        }
      })(),
      conflictIds: function () {
        return ns.replay.conflictIds();
      },
      itemById: function (id) {
        return store.readItem(reviewId, id) || null;
      },
      isHidden: function () {
        return rail.isPresenting() || readOnlyActive;
      }
    });

    // Finding 30: folding replies, merging the store, retiring handled items and
    // refreshing the rail run on their own schedules (replies on the sync poll,
    // merge on remount, rail on onChange), so a replay pass may raise a
    // provisional collision that a later fold clears. That is the intended trade.
    ns.replay.configure({
      root: doc.body || doc,
      items: function () {
        return items;
      },
      cards: rail,
      protect: protect,
      document: doc,
      // For one thing only: the conflict card's "take the page's" button, which
      // retires a record and writes nothing. See replay's `context`.
      editing: editing,
      // Keep mine on a refused card's clash: the card goes back to ready
      // through the Done tab's own reopen, the same path a reviewer's reply
      // takes. `done` is read when pressed, since a remount replaces it.
      reopen: function (id) {
        return done.reopen(id, { notice: "Your version is back in front of the agent." });
      },
      onPass: function () {
        conflictToasts.sync();
        // After every repaint the page's choice groups are judged again: a
        // rebuild can add, fix or break one (choice buttons).
        if (choices) choices.arm();
      },
      // A press is "kept" on its group until the helper has stored it: while
      // its own ready event for this revision is still in the outbox, held for
      // the quiet spell or waiting on a helper that is down. Only that event:
      // a read mark queued by opening a card that carries the agent's question,
      // or a lost stamp's content post, says nothing about whether the press
      // itself was stored.
      isKept: function (item) {
        var id = item && item[record.FIELD.ID];
        var rev = item && item[record.FIELD.REV];
        var pending = store.pendingEvents(reviewId);
        for (var i = 0; i < pending.length; i += 1) {
          var ev = pending[i];
          if (ev && ev.item === id && ev.event === protocol.EVENT.ITEM_READY && ev.rev === rev) return true;
        }
        return false;
      },
      onResolved: function (id) {
        conflictToasts.resolved(id);
      },
      // Is this record still in the review at all? Replay asks before it lets
      // go of anything it holds per record, and the answer comes from the
      // UNSCOPED store rather than from `items` above. `items` is a page-scoped
      // cache that a change updates afterwards, so it answers "no" for a record
      // made a moment ago and for every record made on another page of the same
      // review, and neither of those is gone. See replay's releaseRetired.
      hasItem: function (id) {
        return !!store.readItem(reviewId, id);
      },
      // How a record replay changed gets written down. `items` above is a
      // CACHE, and merge() replaces it from the store on every remount, so a
      // change replay only made in memory dies at the next morph. That is what
      // made "Keep mine" a one-shot: the accepted page state it recorded was
      // gone before the pass that needed it (2026-08-14).
      persist: function (item) {
        // Storage is full: the card still says what replay found, the chip says
        // why it will not last, and nothing goes out that this browser does not
        // hold. The next pass tries again.
        var refused = ns.failures.tolerateStorageQuota(function () {
          store.write(reviewId, item);
        }, rail.failures.add);
        if (refused) {
          rail.upsertCard(item);
          return;
        }
        refreshItems();
        rail.upsertCard(item);
        // AND THE HELPER HEARS IT TOO. The lost stamp is the reviewer's answer
        // on the card and the AGENT'S answer in review.json, and until this
        // call the second half never left the browser: a record replay knew it
        // could not place read as healthy in the file the agent works from
        // (RF19, and the quiet failure Ken named on 2026-09-11). Replay only
        // persists on a transition, never per pass, so this is one post when
        // something actually changed.
        // `existing` because this record is never new here: replay only ever
        // re-stamps a record it found in the store. Without it the post reads
        // as item.created after every reload (sync's seenItems is in-memory),
        // or as item.ready, which wakes the agent for a field the reviewer
        // never typed. Both were live on 2026-09-14.
        if (sync && typeof sync.recordItem === "function") sync.recordItem(item, { existing: true });
      }
    });

    // -------------------------------------------------------------------------
    // Choice buttons (docs/features/20261013.01_choice_buttons)
    // -------------------------------------------------------------------------
    //
    // An agent's choice groups, armed only on a page the helper serves itself.
    // A press is decided by the gesture table and minted by choices.js; this is
    // where it meets the rail, the cache replay reads, and the paint.
    choices = ns.choices.createChoices({
      document: doc,
      window: win,
      isDocument: config.documentPage === true,
      store: scopedStore,
      reviewId: reviewId,
      page: function () {
        return page;
      },
      sync: sync,
      rail: rail,
      gate: function () {
        return {
          pickMode: comments.pickMode().active === true,
          editing: editing.isEditing(),
          editState: typeof editing.isInEditState === "function" && editing.isInEditState(),
          mayWrite: !readOnlyActive && !(typeof sync.isReadOnly === "function" && sync.isReadOnly()),
          presenting: rail.isPresenting()
        };
      },
      headingFor: function (element) {
        return ns.comments.headingTextFor(element, doc);
      },
      listeners: { registry: ns.listeners.shared, group: ns.listeners.GROUP.CHOICES },
      onPress: function (item) {
        refreshItems();
        rail.upsertCard(item);
        if (tab && typeof tab.refresh === "function") tab.refresh();
        done.refresh();
        ns.replay.paintChoices();
      }
    });
    choices.arm();
    choices.bind();

    // -------------------------------------------------------------------------
    // Clicking a card to find its place on the page
    // -------------------------------------------------------------------------
    //
    // The rail decides what counts as a click on a card (not a control, not a
    // selection, not a drag). This is the other half: where the card points, and
    // saying so on the page. Three answers, and all three are honest:
    //
    //  - a live highlight. The passage is painted, so its own range is the
    //    target: scroll it to the middle and wash it for a moment.
    //  - no highlight. A handled item's paint is gone by rule (R37), so the
    //    region is re-found through the SAME anchoring replay uses, and the
    //    element it binds to is emphasized instead.
    //  - nowhere. A page-level note points at nothing and a lost anchor points
    //    at nothing findable. Both do nothing, quietly: no jump, no error. The
    //    lost card already carries its notice.
    function jumpToItem(id) {
      var range = comments.highlights ? comments.highlights.rangeFor(id) : null;
      if (range && rangeIsLive(range)) {
        scrollToNode(nodeOf(range));
        comments.highlights.emphasize(range);
        return true;
      }
      var element = ns.replay.locate(id);
      if (!element || !element.isConnected) return false;
      scrollToNode(element);
      if (comments.highlights && typeof doc.createRange === "function") {
        var over = doc.createRange();
        over.selectNodeContents(element);
        // Weighed against the reviewer's words like any whole-element paint,
        // so a jump to a one-line comment bound to a container of every
        // paragraph scrolls there without washing all of them.
        comments.highlights.emphasize(over, quoteOfItem(id));
      }
      return true;
    }

    function quoteOfItem(id) {
      return record.paintQuoteOf(scopedStore.readItem(reviewId, id));
    }

    function rangeIsLive(range) {
      var node = range.startContainer;
      return !!(node && node.isConnected !== false);
    }

    function nodeOf(range) {
      var node = range.startContainer;
      if (node && node.nodeType !== 1) node = node.parentElement;
      return node;
    }

    // Centered, so the passage is not left under the reviewer's own rail or off
    // the top edge, and smooth, so they can see the page move rather than
    // arriving somewhere new with no idea how.
    function scrollToNode(node) {
      if (!node || typeof node.scrollIntoView !== "function") return false;
      node.scrollIntoView({ block: "center", behavior: "smooth" });
      return true;
    }

    rail.onCardActivate(jumpToItem);

    // "The page changed, so replay gets a pass."
    //
    // -------------------------------------------------------------------------
    // What the agent changed, lit up for a moment
    // -------------------------------------------------------------------------
    //
    // Ken, on the reload: "New things appearing or disappearing in a doc should
    // use the highlight and fade micro interaction so that we can see them
    // better... When text changes on the page, give it a highlight and fade. Not
    // the grey-blue highlight that the cursor does, but a highlighter attention
    // highlight."
    //
    // The reviewer asked for something, the agent edited the source, the page
    // rebuilt, and LAHE reloaded it under them. Without this they are looking at
    // a page that is different in a way they cannot see, and finding the change
    // is their job. This makes it the tool's job: the blocks whose words are new
    // or different wear a highlighter mark for a couple of seconds and then it
    // is gone.
    //
    // WHY THE COMPARISON IS FAIR. The reviewer's own outstanding edits are on
    // both sides of it. The page that left had replay's records applied to it,
    // and the snapshot here is taken after replay's boot pass has applied them
    // to the page that arrived, so a re-applied edit is identical on both sides
    // and cancels. What is left is what the agent did.

    // A MUTATING PAGE IS NOT AN AGENT EDIT, and this mark only ever means the
    // agent. An earlier version of this also painted changes that landed with
    // no reload, on the theory that a dev server hot-swapping a block was the
    // same event. It is not, and a reveal.js deck showed why: a countdown timer
    // and a slide number both rewrite themselves every second, and both lit up.
    // There is no way to tell a self-changing element from a hot swap from
    // inside the page, so the whole path is gone. The comparison runs once, on
    // the reload LAHE fired because the agent rebuilt the file.

    /**
     * Is the reviewer in this block right now?
     *
     * Two ways they can be, and both mean hands off: the block is protected
     * (2B has it open for an edit), or a comment box is open on words inside it.
     * A mark over text someone is working in is noise at best, and at worst it
     * reads as the tool having changed what they were typing.
     */
    function blockIsBusy(el) {
      try {
        if (protect && typeof protect.isProtected === "function" && protect.isProtected(el)) return true;
        var boxes = typeof comments.openBoxes === "function" ? comments.openBoxes() : [];
        for (var i = 0; i < boxes.length; i += 1) {
          var range = comments.highlights ? comments.highlights.rangeFor(boxes[i].id) : null;
          var node = range ? range.commonAncestorContainer : null;
          if (node && (el === node || (typeof el.contains === "function" && el.contains(node)))) return true;
        }
      } catch (error) {
        // A check that throws is not a licence to paint over someone's work.
        return true;
      }
      return false;
    }

    /**
     * Paint every block whose text is new or different, against the snapshot the
     * page that left wrote down.
     *
     * @param {Object|null} before the snapshot from sync.takeBlockSnapshot,
     *        which carries the old page's texts AND the blocks it was already
     *        changing on its own
     * @returns {number} how many blocks were marked
     */
    function paintWhatChanged(before) {
      if (!comments.highlights || typeof doc.createRange !== "function") return 0;
      var entries = ns.sync.blockCandidates(doc);
      // Over the cap the scan is truncated, so the list is not a description of
      // this page and comparing it would light up everything past the cut. The
      // feature sits this page out, which is what the cap is for.
      if (entries.length > ns.sync.SNAPSHOT_MAX_BLOCKS) return 0;
      var texts = entries.map(function (entry) {
        return entry.text;
      });
      var changed = ns.sync.diffBlockTexts(before, texts);
      var marked = 0;
      changed.forEach(function (index) {
        var el = entries[index].el;
        if (!el || !el.isConnected) return;
        // The page's own moving parts: a clock, a slide number, a status line
        // that rewrites itself. The old page said which ones those were, by
        // where they sit and by the text they wore. See sync.isExcludedBlock.
        if (ns.sync.isExcludedBlock(before, entries[index].text, ns.sync.blockPath(el))) return;
        // The screen-reader copy, checked here rather than in the scan because
        // it is a layout read: one per block about to be painted, not one per
        // block on the page. See sync.isVisuallyHidden.
        if (ns.sync.isVisuallyHidden(el)) return;
        if (blockIsBusy(el)) return;
        var range = doc.createRange();
        range.selectNodeContents(el);
        // Keyed by position and text together, so two blocks that now say the
        // same thing are two marks rather than one overwriting the other.
        if (comments.highlights.markChanged(index + ":" + entries[index].text, range)) marked += 1;
      });
      // This page's reading, for the snapshot it will write down if it is
      // reloaded. Taken after the settling window, so what it holds is the page
      // standing still rather than the page still arriving.
      ns.sync.noteStableBlocks(texts);
      counters.changesPainted += marked;
      return marked;
    }

    // The ORDINARY coalescing path, deliberately: no {immediate: true} anywhere
    // in this file. replay.schedule races the frame against a 50ms timer, so a
    // page that is not painting still runs its pass; forcing a pass immediate
    // would hide a regression in that race rather than reporting it. Replay's
    // own writes never land here, because schedule() refuses while the write
    // epoch is open.
    //
    // The batch goes to replay's gate rather than straight to schedule: a batch
    // made only of changes inside an svg, a canvas, a script or a style (a live
    // chart redrawing on hover) arms one quiet pass instead of a pass per
    // frame. Any other batch reaches schedule exactly as before. See
    // replay.noteMutations.
    var pageObserver = null;
    if (typeof win.MutationObserver === "function" && doc.body) {
      pageObserver = new win.MutationObserver(function (records) {
        ns.replay.noteMutations(records);
      });
      pageObserver.observe(doc.body, { childList: true, characterData: true, subtree: true });
    }

    // -------------------------------------------------------------------------
    // The remount contract
    // -------------------------------------------------------------------------

    // The host element the whole library draws into. Held by reference, and
    // that reference is the difference between a cheap remount and a lossy one.
    var hostNode = doc.getElementById(markers.OVERLAY_ROOT_ID);

    /**
     * Put the overlay root back when a morph took it.
     *
     * RE-ATTACH THE SAME NODE rather than building a new one. The node holds a
     * closed shadow root, and every piece of the library caches something
     * inside it: the rail's DOM, the comment surface's root, the Active tab's
     * pane, the box stylesheets. Removing an element from the document does not
     * destroy it, so appending the same node back leaves every one of those
     * references valid, keeps the reviewer's open box open, and costs one DOM
     * insertion. Building a fresh host instead leaves those caches pointing
     * into a detached root, which looks like the library working (records are
     * still written) while nothing the reviewer types is on screen.
     *
     * The rebuild path stays for the case where there is no node to re-attach.
     *
     * @returns {boolean} true when this call put a root back
     */
    function ensureRoot() {
      if (doc.getElementById(markers.OVERLAY_ROOT_ID)) return false;

      if (hostNode && !hostNode.isConnected) {
        (doc.body || doc.documentElement).appendChild(hostNode);
        return true;
      }

      // Nothing to re-attach: build the surface again from the rail down. Every
      // box the reviewer had open died with the old root, so they are closed
      // first; their text is already durable, because a draft is written on the
      // keystroke and not on the close.
      comments.closeAll();
      tab.unmount();
      editsTab.unmount();
      done.unmount();
      rail.unmount();
      rail.mount();
      // The tab holds the pane node it was given, and that node went with the
      // old root, so the tab is built again against the new one.
      tab = createTab();
      editsTab = makeEditsTab();
      done = createDoneTab();
      hostNode = doc.getElementById(markers.OVERLAY_ROOT_ID);
      merge();
      return !!hostNode;
    }

    var injector = ns.inject.install({
      document: doc,
      window: win,
      ensureRoot: ensureRoot,
      rebind: function () {
        // The document may be a different page now (an SPA navigation is what
        // brought us here), so the page identity is re-read BEFORE anything is
        // bound to it: a record made after this stamps the page it was made on.
        var movedPages = refreshPage();
        // A remount must not resurrect the gestures in a refused window: Ken's
        // read-only tab re-armed Cmd-Shift-C on its first Turbo navigation and
        // opened comment boxes that could do nothing (first-real-use bug,
        // 2026-08-14). exitReadOnly re-binds when the window becomes holder.
        if (!readOnlyActive && !rail.isPresenting()) {
          comments.bind({ page: page });
          editing.bind({ page: page });
        }
        // The rail is the one surface that survives a client-side navigation
        // with its contents intact, so it is the one that has to be told.
        if (movedPages) forgetThePageWeLeft();
        // The page that comes back from a navigation or a morph is not required
        // to have the background the page that left had, and the library wears
        // the PAGE's scheme rather than the OS's.
        rail.refreshScheme();
        // Nor is it required to use the house style.
        refreshStylePanel();
      },
      merge: merge,
      onRemount: opts.onRemount || null
    });
    injector.start();

    // Counted here for the page's own status. The chip is sync's to raise: it
    // reads the same event, and the connection chips are one at a time.
    injector.watchForCspRefusal({ helperOrigin: config.helper });

    if (opts.startSync !== false) {
      var started = sync.start();
      // The claim is answered: this window knows whether it may read and post.
      started.then(function () { done.readOpenTab(); });
      // A committed edit a crashed page left withdrawn (the reviewer was
      // rewording it) is committed now, once this window holds the review, so
      // a read-only window writes nothing. Then replay puts it back on the page
      // (spec 20260922.01, requirement 6).
      if (started && typeof started.then === "function" && typeof editing.recoverWithdrawn === "function") {
        started.then(function (lock) {
          if (!lock || !lock.acquired || readOnlyActive) return;
          var recovered = editing.recoverWithdrawn();
          if (recovered.length) ns.replay.schedule(ns.replay.REASON.BOOT);
        });
      }
    } else {
      done.readOpenTab();
    }

    // The first pass. Replay is what puts committed edits back on a page that
    // was reloaded, so it runs on boot and not only on a later repaint.
    ns.replay.schedule(ns.replay.REASON.BOOT);

    // V31: COMMENTS FROM THIS PAGE'S OLD ADDRESS. Browser storage belongs to one
    // origin, so a comment made at 127.0.0.1:<old port> is in that origin's
    // storage and never in this one's. The helper holds it. On a stable address
    // whose tag names old origins, the boot asks the helper for this page's
    // records (sync.readRecords, which goes on until it has them), and
    // store.adopt takes in the ones this browser does not hold: as
    // acknowledged, never into the outbox, through merge.js unchanged. The first
    // merge above drew what browser storage held; this one draws what came over,
    // and replay anchors it. A read-only window takes nothing in: it writes
    // nothing.
    //
    // EACH PAGE CARRIES ITS OWN COMMENTS. The same read runs on every page at a
    // stable address: it also brings this page's comments made under its other
    // addresses in this review (a link address), and, read-only, comments on
    // this file already filed in another review. Those go to the Active tab's
    // own list, never into the store or the outbox.
    var adopting = null;
    var onSite = !!(win.location && /\.lahe(\.localhost)?$/.test(String(win.location.hostname || "")));
    var hasOldSpellings = (config.aliases && config.aliases.length) || (config.spellings && config.spellings.length);
    if (opts.startSync !== false && (hasOldSpellings || onSite) &&
        typeof sync.readRecords === "function" && typeof store.adopt === "function") {
      adopting = sync.readRecords().then(function (answer) {
        if (tab && typeof tab.showOthers === "function") counters.othersShown = tab.showOthers(answer.others);
        if (readOnlyActive || (typeof sync.isReadOnly === "function" && sync.isReadOnly())) return [];
        var mine = answer.records.filter(function (item) {
          return item && record.samePage(item, page);
        });
        var adopted = [];
        failures.tolerateStorageQuota(function () {
          adopted = store.adopt(reviewId, mine);
        }, function (failure) {
          rail.failures.add(failure);
        });
        counters.adopted += adopted.length;
        if (adopted.length) {
          merge();
          ns.replay.schedule(ns.replay.REASON.BOOT);
        }
        return adopted;
      });
    }

    // The first reading of this page's blocks, so that a rebuild landing before
    // the settling window closes still has something to compare the reload-time
    // reading against. The settled reading replaces it below; this is the one a
    // fast rebuild falls back to. Two readings of the same page are what tells a
    // countdown timer from an agent's edit.
    ns.sync.noteStableBlocks(ns.sync.blockTextsIn(doc));

    // The reviewer's marks get the same second chance replay's lost verdicts
    // get. A page that finishes drawing itself after load (mermaid rendering a
    // diagram over a section, a chart library swapping a figure in) throws away
    // the nodes the highlights were painted on, and the paint above already
    // ran, so those passages come back bare. Replay defers a lost verdict
    // until its settling window closes; this paints again right after that,
    // which is the moment the anchors resolve against the finished page.
    //
    // What the first paint can no longer do is wash the whole document. On a
    // half-drawn page the passage's own block does not exist yet, so the
    // innermost element holding its words can be a container holding the whole
    // page; painting that container is what "everything is highlighted" was.
    // comments.repaint now paints the reviewer's own words rather than the
    // resolved element, and declines a whole-element paint that is far larger
    // than the region. See "What a repaint is allowed to cover" in comments.js.
    ns.replay.onSettled(function () {
      // A torn-down library paints nothing: teardown drops `current`.
      if (!handle || current !== handle) return;
      repaintHighlights(refreshItems());
      settledOnce = true;
      runRevertCheck();
      // And what the agent changed, now that the page has finished drawing
      // itself and replay has put the reviewer's own records back. Both sides
      // of the comparison therefore include those records, which is what
      // keeps a re-applied edit from being reported as news.
      paintWhatChanged(ns.sync.takeBlockSnapshot(win, reviewId));
    });

    /**
     * The page check, run ONCE per page load: the stamp round, and nothing
     * else.
     *
     * After the agent answers handled, the page is the file. A handled card
     * whose words, blocks, tag, bold or italic are no longer on the page is
     * left alone: the reviewer sees the page as it is and edits or comments
     * again, as in any document (spec
     * docs/features/20261011.01_stuck_replayed_blocks). What stays is the
     * request for a data-lahe-id the agent did not carry into an HTML source.
     * It is a tool round: the rail draws nothing for it, and replay writes
     * nothing for it (record.isReplayable).
     *
     * ONCE PER ITEM PER LOAD, and never a loop. On 2026-09-10 the check and
     * an agent answered each other thirteen times in thirty six minutes. Three
     * things hold it now:
     *
     *   the stamp     the record remembers which revision the check created,
     *                 so a handled reply answering that revision is left alone
     *                 (record.answeredPageCheckReopen)
     *   the cooldown  no item is reopened by the check twice inside a minute
     *                 (replay.CHECK_REOPEN_COOLDOWN_MS)
     *   this set      and no item is reopened twice in one page load,
     *                 however many times this function is called
     */
    var checkReopened = {};
    // Set by the settle pass; the first stamp_carriable answer runs the page
    // check only once this is true (see onStampCarriable in the sync options).
    var settledOnce = false;

    function runRevertCheck() {
      if (readOnlyActive) return [];
      var body = doc && doc.body;
      if (!body) return [];
      var pageText = ns.replay.pageTextOf(body);
      // The helper's answer about the SOURCE. A Markdown review renders to
      // HTML, so the page cannot tell on its own that its source has nowhere
      // to put a data-lahe-id, and a check that assumed it could reopened
      // every handled edit of every Markdown review once (2026-09-14).
      var options = ns.replay.pageCheckOptions(body, {
        stampCarriable: typeof sync.stampCarriable === "function" ? sync.stampCarriable() : null
      });
      var items = refreshItems();
      var ids = ns.replay.pageCheckIds(items, pageText, options).filter(function (id) {
        return !checkReopened[id];
      });
      counters.revertChecks += 1;
      ids.forEach(function (id) {
        checkReopened[id] = true;
        done.reopen(id, {
          note: ns.replay.STAMP_LOST_NOTE,
          notice: null,
          tool: ns.record.TOOL_ROUND.PAGE_CHECK_STAMP,
          pageCheck: true
        });
        counters.revertReopens += 1;
      });
      // No replay pass is scheduled: a stamp round writes nothing on the page.
      if (ids.length) refreshItems();
      return ids;
    }

    var handle = {
      booted: true,
      version: VERSION,
      review: reviewId,
      config: config,
      page: page,
      // The PAGE-SCOPED store: everything the layer draws, replays and counts is
      // this page's records. The unscoped one is on the handle as `allStore` for
      // the two callers that legitimately want the whole review (export, and a
      // test asserting another page's items were left alone).
      store: scopedStore,
      allStore: store,
      rail: rail,
      comments: comments,
      // The zoom viewer. info() and probe() are how a spec reads a closed root.
      zoom: zoom,
      // The document style switch, and a way to fetch its list again.
      styleSwitch: styleSwitch,
      // The keep request's own handler, the one the panel's button runs.
      askForStyle: askForStyle,
      styleList: function () {
        return styleList;
      },
      tab: function () {
        return tab;
      },
      editsTab: function () {
        return editsTab;
      },
      doneTab: function () {
        return done;
      },
      // The revert check the settling window runs on its own. Exposed so a test
      // can run it at a known moment rather than racing the timer.
      revertCheck: runRevertCheck,
      /** Hidden for a presentation? Read it, or set it, the way the chord does. */
      present: function (next) {
        if (next !== undefined) rail.setPresenting(!!next);
        return rail.isPresenting();
      },
      /**
       * How long a LAHE reload waits after the reviewer last touched anything.
       *
       * Read it, or set it. A browser test shortens it rather than sitting out
       * ten real seconds; INTERACTION_BUSY_MS is the only place the real number
       * is written.
       */
      interactionBusy: function (ms) {
        if (typeof ms === "number" && ms >= 0) interactionBusyMs = ms;
        return interactionBusyMs;
      },
      /** How long ago that was, so a spec can see the guard is actually armed. */
      sinceInteraction: sinceInteraction,
      /** Has the boot's settling window closed and its repaint run? A spec waits on it rather than on a clock. */
      settled: function () {
        return settledOnce;
      },
      // The change marks, as the library sees them: the keys wearing one right
      // now, and a way to run the comparison at a known moment.
      changedBlocks: function () {
        return comments.highlights ? comments.highlights.changedKeys() : [];
      },
      paintWhatChanged: paintWhatChanged,
      sync: sync,
      exporter: exporter,
      editing: editing,
      choices: choices,
      protect: protect,
      injector: injector,
      merge: merge,
      items: function () {
        return items;
      },
      remount: injector.remount,
      statusLog: function () {
        return statusLog.slice();
      },
      counters: counters,
      teardown: function () {
        // sync.stop() first (finding 13): it clears the poll timer, the
        // heartbeat and liveness timers, and releases the window lock and the
        // window-registered unload listeners, all of which used to leak.
        sync.stop();
        if (choices) choices.unbind();
        injector.teardown();
        if (pageObserver) pageObserver.disconnect();
        pageObserver = null;
        // And the quiet pass it may have left held (replay.noteMutations).
        ns.replay.cancelQuietPass();
        owedScan.cancel();
        protect.uninstall();
        editing.teardown();
        zoom.teardown();
        comments.teardown();
        tab.unmount();
        editsTab.unmount();
        done.unmount();
        rail.unmount();
        if (win[GLOBAL] && win[GLOBAL].handle === handle) delete win[GLOBAL];
        current = null;
      }
    };

    current = handle;
    publish(win, handle);
    return handle;
  }

  // ---------------------------------------------------------------------------
  // What the page can read about the library
  // ---------------------------------------------------------------------------
  //
  // The counter names are the harness's contract (test/helpers/README.md):
  // replayPasses increments on a pass that wrote nothing, regionsWritten only
  // when replay actually wrote. They are GETTERS over the live counters rather
  // than a copy, because a snapshot taken at boot is a number that never moves.

  function publish(win, handle) {
    var counters = {};
    function live(name, read) {
      Object.defineProperty(counters, name, { enumerable: true, get: read });
    }

    live("replayPasses", function () {
      return ns.replay.counters.passes;
    });
    live("regionsWritten", function () {
      return ns.replay.counters.regionsWritten;
    });
    live("regionsSkippedProtected", function () {
      return ns.replay.counters.regionsSkippedProtected;
    });
    live("regionsLost", function () {
      return ns.replay.counters.regionsLost;
    });
    // The diagnostic names, spelled the way CP2-mid's fixture spelled them, so a
    // test that moves from that fixture to the real boot reads the same counter
    // under the same name.
    live("regionsSkippedIdentical", function () {
      return ns.replay.counters.regionsSkippedEqual;
    });
    live("regionsBlockedChanged", function () {
      return ns.replay.counters.regionsConflicted;
    });
    live("regionsEarlierRevision", function () {
      return ns.replay.counters.regionsEarlierRevision;
    });
    ["remounts", "rootsRecreated", "handlersCleared", "mutationFallbacks", "bfcacheRestores", "historyHooks", "cspRefusals"].forEach(
      function (name) {
        live(name, function () {
          return handle.injector.counters[name];
        });
      }
    );
    live("merges", function () {
      return handle.counters.merges;
    });
    live("revertChecks", function () {
      return handle.counters.revertChecks;
    });
    live("revertReopens", function () {
      return handle.counters.revertReopens;
    });
    // 2B's, published here so a test reads one counters object whichever module
    // owns the number.
    if (ns.protect && ns.protect.counters) {
      Object.keys(ns.protect.counters).forEach(function (name) {
        live(name, function () {
          return ns.protect.counters[name];
        });
      });
    }

    win[GLOBAL] = {
      booted: true,
      version: VERSION,
      review: handle.review,
      rootId: markers.OVERLAY_ROOT_ID,
      handle: handle,
      counters: counters,

      // The store, and what is in it right now.
      store: function () {
        return handle.store;
      },
      page: function () {
        return handle.page;
      },
      items: function () {
        return handle.store.read(handle.review);
      },
      itemById: function (id) {
        return handle.store.readItem(handle.review, id);
      },
      // Every record the review holds in this browser, this page's and every
      // other page's. The one read that is deliberately NOT page-scoped, so a
      // test can prove the foreign items are still there, untouched.
      allItems: function () {
        return handle.allStore.read(handle.review);
      },
      merge: handle.merge,

      // The listener registry's self-report. Ranked test 4's first half.
      listenerCount: function (group) {
        return ns.listeners.count(group);
      },
      listenerGroups: function () {
        return ns.listeners.shared.groups();
      },

      // The rail, which is inside a closed shadow root and cannot be reached
      // with a selector.
      rail: handle.rail,
      // The document style switch: what the page shows, and what the panel
      // says. Both are closed to a selector for the same reason.
      style: function () {
        return handle.styleSwitch.info();
      },
      stylePanel: function () {
        return handle.rail.stylePanelInfo();
      },
      // Present mode, read or set: a spec (and a reviewer's own console) asks
      // the same way the chord and the menu item do.
      present: handle.present,
      // The reload guard's clock: a spec shortens the window rather than
      // sitting out ten real seconds, and can see how long ago the reviewer
      // last touched anything.
      interactionBusy: handle.interactionBusy,
      sinceInteraction: handle.sinceInteraction,
      settled: handle.settled,
      status: function () {
        return handle.rail.getStatusLine();
      },
      statusLog: handle.statusLog,
      failures: function () {
        return handle.rail.failures.list();
      },
      cardIds: function () {
        return handle.rail.cardIds();
      },

      // The editing surface, and what replay decided. Both are inside the
      // library; a spec on a real application page has no other way to ask.
      isEditing: function () {
        return handle.editing.isEditing();
      },
      editState: function () {
        return handle.editing.state();
      },
      itemForElement: function (selector) {
        var el = handle.page && typeof document !== "undefined" ? document.querySelector(selector) : null;
        return el ? handle.editing.itemFor(el) : null;
      },
      flaggedIds: function () {
        return ns.replay.conflictIds();
      },
      // What the short-lived "here it is" wash is on right now, as text, or ""
      // when nothing is emphasized. A paint has no node to select, so this is
      // the only way a spec can see it.
      emphasizedText: function () {
        var range = handle.comments.highlights ? handle.comments.highlights.emphasisRange() : null;
        return range ? String(range) : "";
      },
      lastPass: function () {
        var summary = ns.replay.lastPass();
        if (!summary) return null;
        return {
          reason: summary.reason,
          wrote: summary.wrote,
          conflicts: summary.conflicts,
          lost: summary.lost,
          results: summary.results.map(function (r) {
            var region = r.item[record.FIELD.REGION] || {};
            return {
              id: r.item[record.FIELD.ID],
              label: region.label || null,
              branch: r.branch,
              wrote: r.wrote,
              reason: r.reason
            };
          })
        };
      },

      // The comment surface, for the gesture waits.
      focusedBoxQuote: function () {
        var box = handle.comments.focusedBox();
        return box ? box.item.context.quote || box.id : null;
      },
      // What is actually typed in the focused box. A spec that presses a chord
      // while a comment is half written has to be able to prove the chord's own
      // character did not land in the words.
      focusedBoxText: function () {
        var box = handle.comments.focusedBox();
        if (!box || !box.input) return null;
        // A box is a textarea on the page and an editable node in the rail, so
        // both shapes answer.
        if (typeof box.input.value === "string") return box.input.value;
        return box.input.textContent || "";
      },
      pickMode: function () {
        return handle.comments.pickMode().active;
      },

      // Choice buttons: which groups armed, which were refused and why, and
      // what a press would store. The groups are on the page; this is what the
      // library decided about them.
      choices: {
        armed: function () {
          return handle.choices ? handle.choices.armedNames() : [];
        },
        refused: function () {
          return handle.choices ? handle.choices.refused() : [];
        },
        arm: function () {
          return handle.choices ? handle.choices.arm() : null;
        },
        isDocument: function () {
          return handle.choices ? handle.choices.isDocument() : false;
        },
        counters: function () {
          return handle.choices ? Object.assign({}, handle.choices.counters) : null;
        },
        paint: function () {
          return ns.replay.paintChoices();
        }
      },

      // Copy and Export. The buttons are the reviewer's path; this is here so a
      // spec can read what the last click actually did, which is the only way
      // to tell a copy that worked from one that quietly did not.
      exporter: handle.exporter,

      // The remount contract, observable. Ranked test 24 asserts the remount
      // RAN on a bfcache restore, which is a different claim from the rail
      // happening to be present.
      remount: handle.remount,
      remountLog: function () {
        return handle.injector.log();
      },
      lastRemount: function () {
        return handle.injector.last();
      },

      // The harness's replay hook.
      replayNow: function () {
        return ns.replay.schedule(ns.replay.REASON.MANUAL, { immediate: true });
      },
      startSync: function () {
        return handle.sync.start();
      },
      teardown: handle.teardown
    };
    return win[GLOBAL];
  }

  // ---------------------------------------------------------------------------
  // Auto-boot
  // ---------------------------------------------------------------------------
  //
  // One script tag is the whole of what a page adds, so the tag booting itself
  // is the contract. A page with the bundle on it and NO config tag (a test
  // loading the modules, a build that concatenates it early) boots nothing and
  // says nothing: that is not a misconfiguration, it is a page that has not
  // asked for a review yet.

  function autoBoot() {
    if (typeof document === "undefined" || typeof window === "undefined") return null;
    var config = readScriptConfig(document, ownScript);
    if (!config.review) return null;
    return boot({ script: ownScript });
  }

  api = {
    VERSION: VERSION,
    GLOBAL: GLOBAL,
    // Why this page has no rail on it, or null when it has one. The ONLY value
    // it takes today is SKIPPED_FRAMED, and it is static: nothing sets it back.
    skipped: skipped,
    SKIPPED_FRAMED: SKIPPED_FRAMED,
    isFramed: isFramed,
    frameDecision: frameDecision,
    boot: boot,
    booted: function () {
      return current;
    },
    readScriptConfig: readScriptConfig,
    resolveConfig: resolveConfig
  };

  // Runs at the bottom of the concatenated bundle, which is the bottom of the
  // page's <body> in the ordinary case, so the document is already parsed.
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        autoBoot();
      });
    } else {
      autoBoot();
    }
  }

  return api;
});
