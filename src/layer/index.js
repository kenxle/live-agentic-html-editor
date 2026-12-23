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
        exporter: require("./export.js"),
        bootRules: Object.assign(
          {},
          require("../browser/review-layer/boot/script-config.ts"),
          require("../browser/review-layer/boot/frame-rule.ts"),
          require("../browser/review-layer/boot/this-page.ts"),
          require("../browser/review-layer/storage/page-store.ts"),
          require("../browser/review-layer/review/record-book.ts"),
          require("../browser/review-layer/review/after-save.ts"),
          require("../browser/review-layer/boot/access.ts"),
          require("../browser/review-layer/boot/reader-activity.ts"),
          require("../browser/review-layer/rail/rail-chords.ts"),
          require("../browser/review-layer/rail/style-desk.ts"),
          require("../browser/review-layer/review/review-ends.ts"),
          require("../browser/review-layer/review/show-place.ts"),
          require("../browser/review-layer/review/reload/changed-marks.ts"),
          require("../browser/review-layer/review/check-once.ts"),
          require("../browser/review-layer/boot/old-address.ts"),
          require("../browser/review-layer/boot/reader-place.ts"),
          require("../browser/review-layer/boot/surface-keeper.ts"),
          require("../browser/review-layer/boot/loading.ts"),
          require("../browser/review-layer/boot/page-breath.ts"),
          require("../browser/review-layer/rail/cards-by-name.ts")
        )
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
  // What the script tag says, the frame rule, which page this is, and the
  // records of this page: src/browser/review-layer/boot/ and beside it.
  var rules = ns.bootRules;

  // The global the library publishes about itself. The browser test harness
  // reads counters off it (test/helpers/README.md, "the counter contract"), and
  // so does anyone debugging a page. It is published unconditionally: the layer
  // is a development tool that only ever runs on a page whose author added its
  // script tag, so there is nothing here to hide behind a flag.
  var GLOBAL = "__lahe";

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

    var config = rules.resolveConfig(doc, opts, opts.script || ownScript);

    // BEFORE the missing-review throw, and before anything is bound, mounted or
    // written: a framed document is not this library's business at all, and a
    // frame with no review id on it should be silent rather than loud.
    var frames = rules.frameDecision(win, config.frames);
    if (frames.skip) {
      skipped = frames.reason;
      if (api) api.skipped = frames.reason;
      return { booted: false, skipped: frames.reason, reason: rules.FRAMED_REASON, version: VERSION };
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

    // The page in front of the reviewer. Everything reads `page` when it is
    // called, and only a remount moves it (refreshPage).
    var thisPage = rules.createThisPage({
      location: function () {
        return win.location;
      },
      title: function () {
        return doc.title;
      },
      addresses: config
    });
    var page = thisPage.now();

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
        // The page's identity as records spell it, read at call time.
        pagePath: function () {
          return thisPage.look().path;
        },
        blocks: function () {
          return ns.sync.blockCandidates(doc);
        },
        nameOf: function (id) {
          return styleDesk ? styleDesk.nameOf(id) : null;
        }
      });
    // The kept style, then the reader's place, before anything else costs the page
    // a layout. Only here, so a remount or a restore from the browser's page
    // cache never scrolls.
    rules.putReaderBack(win, reviewId, styleSwitch);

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
        present: config.startsHidden
      });
    rail.mount();

    // Called on every remount (inject.js's rebind), which is the moment the
    // document may have become a different page.
    function refreshPage() {
      if (!thisPage.moved()) return;
      page = thisPage.now();
      if (handle) handle.page = page;
      // As at a start, the open rows go on a new card before Done's question does.
      readRecords();
      tab.refresh();
    }

    // The list of this page's records as storage has it now. A load that is under
    // way goes on with it, and the rail hears whose cards are still to come.
    function readRecords() {
      book.reread();
      rail.expectCards(loading.again());
    }

    // This page's records only. The rail, sync, Copy and Export get the whole
    // store: they answer for the review, not for this page.
    var scopedStore = rules.createPageStore(store, thisPage.holds);

    // The list replay reads, one record changed at a time.
    var book = rules.createRecordBook({ store: scopedStore, whole: store, reviewId: reviewId });

    // The Done tab also writes on its own, when an answer or a follow-up that a
    // full storage refused lands later. Its writes tell the book themselves.
    var doneStore = Object.assign({}, scopedStore, {
      write: function (review, item) {
        var written = scopedStore.write(review, item);
        book.took(item.id);
        return written;
      }
    });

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

    // Whether someone just touched the page, which holds a reload off.
    var activity = rules.createReaderActivity({
      document: doc,
      listeners: ns.listeners.shared,
      now: function () {
        return Date.now();
      }
    });

    // Who may write. Made before the tabs, which ask it as they mount. The comment
    // keys are bound by access.arm(), once everything they reach is made, and the
    // edit keys by access.placed(), once the saved edits are back.
    var access = rules.createAccess({
      isPresenting: rail.isPresenting,
      armComments: function () {
        comments.bind({ page: page });
        tab.ensureNoteBox();
      },
      armEdits: function () {
        editing.bind({ page: page });
      },
      disarmGestures: function () {
        comments.closeAll();
        comments.unbind();
        editing.teardown();
      },
      lockCards: function () {
        rail.failures.clear("SECOND_WINDOW_REFUSED");
        done.setReadOnly();
        tab.setReadOnly();
        rail.setPdfEnabled(!access.isReadOnly());
      },
      showRefusal: function (info) {
        rail.showRefusal(info);
      },
      hideRefusal: function () {
        rail.hideRefusal();
      },
      heldAgain: function () {
        // This window holds the review now, so it does what a start does for a
        // holder: commit what a dead window left as a draft.
        if (editing.recoverWithdrawn().length) ns.replay.schedule(ns.replay.REASON.BOOT);
        if (settledOnce) checkPage();
        conflictToasts.sync();
      }
    });

    // The load in pieces (boot/loading.ts): what a start does after its first
    // task. Made before the tabs, which draw only the records that are in.
    var loading = rules.createLoading(rules.pageBreath(win), {
      records: book.all,
      readPage: ns.replay.beginReading,
      placeEdits: firstPass,
      placeAll: firstPass,
      readBlocks: function () {
        // A rebuild that lands before the page has settled compares with this one.
        // Two readings are what tells a countdown from an agent's edit.
        ns.sync.noteStableBlocks(ns.sync.blockTextsIn(doc));
      },
      paint: function (items, hasTime) {
        return rules.repaintOpen(items, { document: doc, comments: comments, hasTime: hasTime });
      },
      // The open rows go on a new card before Done's question, and the edit rows
      // after what Done puts there.
      drawCards: function (items) {
        rail.batchCards(function () {
          tab.drawNew(items);
          done.drawNew(items);
          if (editsTab) editsTab.drawNew(items);
        });
      },
      // Once, at the end: what a piece that failed left out.
      refreshCards: function () {
        rail.batchCards(function () {
          tab.refresh();
          done.refresh();
          editsTab.refresh();
        });
      },
      failed: function (error) {
        queueMicrotask(function () {
          throw error;
        });
      }
    });
    rail.expectCards(loading.coming());

    // Everything a pass says about cards that are not in yet is said at its end:
    // a hundred clashes are one drawing.
    function firstPass() {
      cardsByName.together(function () {
        ns.replay.schedule(ns.replay.REASON.BOOT, { immediate: true });
      });
    }

    // The rail for whoever names one record: its card is drawn first.
    var cardsByName = rules.createCardsByName(rail, loading);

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
        comments: Object.create(comments, {
          outstanding: {
            value: function () {
              return loading.admitted(comments.outstanding());
            }
          }
        }),
        overlay: rail,
        host: rail.tabBody(ns.overlay.TAB.ACTIVE),
        // The same answer the Done tab gets: a refused window locks its
        // add-another-message boxes, and a click on one gets the way out.
        isReadOnly: access.isReadOnly
      });
      made.mount();
      return made;
    }

    function createDoneTab() {
      var made = ns.tabDone.createDoneTab({
        store: doneStore,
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
          // to reach the page now. Two cases need it: "Use the fixes" on a
          // placed run (branch three rewrites the blocks in place), and a
          // refused card the reviewer sends back (a reply, or Keep mine on its
          // clash). Replay skips a refused card, so without this its words
          // stay off the page until the next reload (spec 20261011.01).
          if (next && ns.record.isReplayable(next)) {
            ns.replay.schedule(ns.replay.REASON.REPLY, { immediate: true });
          }
        },
        isReadOnly: access.isReadOnly,
        // It draws the cards that are in, and reads every record: its read marks
        // and its counts are about the whole page.
        coming: loading,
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
    var counters = { merges: 0, revertChecks: 0, revertReopens: 0, changesPainted: 0, adopted: 0, othersShown: 0 };

    // The choice groups on this page (choice buttons). Made after the rail,
    // sync and replay are wired; the hooks below read it when they fire.
    var choices = null;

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
        // Before the page has settled, the settle handler reads this answer. A
        // microtask, so that the replies in the same answer are folded first.
        if (settledOnce) queueMicrotask(checkPage);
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
        if (choices) ns.replay.paintChoices();
      },
      // The helper refused a run event (record.validateRun), so the agent has
      // not seen it. The refusal lives in sync; the card asks for it through
      // the source set below and repaints now, so a refused item is never shown
      // as sent (free writing, plan Task 3.2).
      onItemRefused: function (itemId) {
        rail.refreshCard(itemId);
      },
      onRefused: access.lost,
      onHeld: access.held,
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
        // handled) without a repaint of the page.
        if (choices) ns.replay.paintChoices();
        // The Active tab's rows depend on the reply too, and nothing else tells
        // them it arrived. Two things on an outstanding row turn on "has this
        // been answered yet": the note's own editability, and the box for adding
        // another message. Both were reading a record from before the fold, so
        // an answered comment kept offering an input that its own write path
        // then refused, which is a control that looks live and does nothing.
        if (tab && typeof tab.refresh === "function") tab.refresh();
        // Any reply to a style request ends its waiting line.
        styleDesk.refresh();
      },
      // R36's reload, the two halves boot owns. Mid-work means an open edit
      // session or a comment box on screen: the reload waits for both, because a
      // page that swaps under a half-typed sentence is worse than a late reload.
      isBusy: function () {
        if (editing && typeof editing.isEditing === "function" && editing.isEditing()) return true;
        // busyBoxes, not openBoxes: the rail's page-note box is open for the
        // whole session, and counting it deferred the reload forever.
        if (comments && typeof comments.busyBoxes === "function" && comments.busyBoxes().length > 0) return true;
        // Reading is work too: a reviewer who just clicked a card is looking at it.
        return activity.isRecent();
      },
      // What the rail is showing, read at the last moment before the document
      // goes away, so the page that replaces it can put it back.
      railState: function () {
        return railState();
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
      return rules.takeReviewHere({
        reviewId: reviewId,
        store: store,
        sync: sync,
        rail: rail,
        isReadOnly: access.isReadOnly,
        onFailure: rail.failures.add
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
      if (access.isReadOnly()) return null;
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
    var owedScan = ns.sync.createOwedScan({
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

    // The chords that hide, show and open the rail. Bound before the page's own
    // keys are, so that they come first, and in a group no remount clears: while
    // the review is hidden this is the only way back.
    rules.bindRailChords({
      document: doc,
      listeners: ns.listeners.shared,
      rail: rail,
      isReadOnly: access.isReadOnly,
      isLahes: markers.isInsideOverlay,
      bringBack: function () {
        keeper.bringBack();
      }
    });
    access.arm();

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
    // asked for themselves is untouched. The scroll and the focus wait for the
    // last card (boot/reader-place.ts).
    var railState = rules.putRailBack(ns.sync.restoreRailAfterReload(win, reviewId), {
      rail: rail,
      loading: loading,
      hasActed: function () {
        return activity.since() < Infinity;
      }
    });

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

    // A card announces the send key, so it hears when the reviewer changes it.
    rail.onSendKey(function () {
      comments.refreshSendKeyLabels();
    });

    rail.onPresent(function (presenting) {
      if (presenting) {
        zoom.close();
        zoom.hideButton();
      }
      access.present(presenting);
      if (presenting) return;
      // Back on screen: the reviewer's own marks first (nothing repainted them
      // while they were unregistered), then whatever answered during the talk.
      repaintMarks();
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

    // A page that boots hidden (the reviewer's own stored choice, or
    // data-lahe-start="hidden") never bound its keys. Its note box closes too.
    if (rail.isPresenting()) access.present(true);

    // End review (D10): the whole review, not this page's part of it.
    rail.onAction("end", function () {
      return rules.endReview({
        records: function () {
          return store.read(reviewId);
        },
        sync: sync,
        rail: rail,
        // The list of hand edits is the whole page's.
        edits: function () {
          loading.finishNow();
          return editsTab;
        }
      });
    });

    function makeEditsTab() {
      var made = ns.tabEdits.createEditsTab({
        store: {
          read: function (review) {
            return loading.admitted(scopedStore.read(review));
          }
        },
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

    // The load-merge: what browser storage holds for this page is what the rail
    // and the page show. It runs after every remount; a start is loading's. Each
    // tab draws what changed and lets go of what is not here, so a remount on the
    // same page names no card, and a move leaves none of the page that was left.
    // While a load is under way it goes over what the load has done; the load
    // reads the book at every piece and goes on with the page that is here now.
    function merge() {
      readRecords();
      done.refresh();
      tab.refresh();
      editsTab.refresh();
      rules.clearOthers(book.all(), comments);
      repaintMarks();
      counters.merges += 1;
    }

    // The marks of open comments, found again on the page as it is now.
    function repaintMarks() {
      rules.repaintOpen(loading.marked(book.all()), { document: doc, comments: comments });
    }

    // The keys for editing wait until the saved edits are back on the page: words
    // typed before that would be saved over them. With none to put back they are
    // bound here. Every piece is a later task, so what it reaches is made by then.
    loading.whenPlaced(access.placed);
    loading.whenIn(function () {
      rail.expectCards([]);
    });
    loading.start();

    // What follows a saved change: queue it, then draw it, in the order
    // review/after-save.ts gives for each kind. It listens after the tabs do: the
    // Done tab folds an answer that waited before anything here draws the record.
    var after = rules.createAfterSave({
      book: book,
      rail: Object.assign({
        removeCard: function (id) {
          return rail.removeCard(id);
        }
      }, cardsByName),
      sync: sync,
      write: function (item) {
        var refused = failures.tolerateStorageQuota(function () {
          store.write(reviewId, item);
        }, rail.failures.add);
        return refused ? "refused" : "saved";
      },
      bindElement: ns.replay.bindElement,
      paintChoices: function () {
        ns.replay.paintChoices();
      },
      refreshOpen: function () {
        tab.refresh();
        editsTab.refresh();
      },
      refreshDone: function () {
        done.refresh();
      },
      oweScan: owedScan.owe
    });

    editing.onChange(after.edit);

    // MARK AS DONE (docs/features/20261012.01_rail_cleanup). The reviewer
    // closes an outstanding card from its state chip, without waiting for an
    // agent: a leftover comment, a refused edit, or a handled claim the page
    // check held open. The record moves to handled with the reviewer named as
    // the one who closed it, the helper hears an explicit item.closed for
    // this revision, and every tab repaints from the record.
    rail.onCardClose(function (id, action) {
      if (action !== ns.overlay.MARK_DONE.ACTION) return;
      if (access.isReadOnly()) return;
      var item = scopedStore.readItem(reviewId, id);
      if (!item || !ns.lifecycle.canClose(item)) return;
      after.closed(ns.lifecycle.closeItem(item, new Date().toISOString()));
    });

    comments.onChange(after.comment);

    // -------------------------------------------------------------------------
    // The Document style panel (docs/features/20260930.01_style_switcher)
    // -------------------------------------------------------------------------
    //
    // The style switch (rail/style-*.ts) does the page work, the desk owns the
    // panel's list, names and one request, and comments.js mints the request.
    var styleDesk = rules.createStyleDesk({
      styles: styleSwitch,
      rail: rail,
      records: book.all,
      mintNote: function (words) {
        return comments.mintReadyNote(words, page);
      }
    });
    // A switch has landed: the open boxes follow their passages, and the rail
    // follows the page's ground (a style with a dark ground gets a dark rail).
    styleSwitch.onSettled(function () {
      comments.replaceOpenBoxes();
      rail.refreshScheme();
    });
    // A note reworded or deleted can end the waiting line. This runs on every
    // keystroke in a comment box, so it does nothing while there is no preview
    // for a note to be waiting on.
    comments.onChange(function () {
      if (styleSwitch.isPreviewing()) styleDesk.refresh();
    });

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
        return rail.isPresenting() || access.isReadOnly();
      }
    });

    // Finding 30: folding replies, merging the store, retiring handled items and
    // refreshing the rail run on their own schedules (replies on the sync poll,
    // merge on remount, rail on onChange), so a replay pass may raise a
    // provisional collision that a later fold clears. That is the intended trade.
    ns.replay.configure({
      // The document, not the body of this moment: a page can swap its body.
      root: doc,
      // Until the saved edits are back, only the records that write to the page.
      items: function () {
        return loading.forPass(book.all());
      },
      // Replay asks each open record's card for the badges it put there itself.
      // rail.cardBadges adds a refusal by the helper, which costs a storage read
      // for each card at every pass, and replay has no use for it.
      cards: Object.assign(Object.create(rail), cardsByName, {
        cardBadges: function (id) {
          var card = rail.getCard(id);
          return card ? card.badges : [];
        }
      }),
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
      // go of anything it holds per record, and the answer is for the whole
      // review, not for this page's list: a record made on another page of the
      // same review is not gone. See replay's releaseRetired.
      hasItem: book.isInReview,
      // How a record replay changed gets written down, queued and drawn.
      persist: after.placed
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
          mayWrite: !access.isReadOnly() && !(typeof sync.isReadOnly === "function" && sync.isReadOnly()),
          presenting: rail.isPresenting()
        };
      },
      headingFor: function (element) {
        return ns.comments.headingTextFor(element, doc);
      },
      listeners: { registry: ns.listeners.shared, group: ns.listeners.GROUP.CHOICES },
      onPress: after.pressed
    });
    choices.arm();
    choices.bind();

    // A click on a card shows its place on the page.
    rail.onCardActivate(function (id) {
      rules.showOnPage(id, {
        document: doc,
        highlights: comments.highlights,
        locate: ns.replay.locate,
        item: function (itemId) {
          return scopedStore.readItem(reviewId, itemId);
        }
      });
    });

    // "The page changed, so replay gets a pass."
    //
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
    if (typeof win.MutationObserver === "function") {
      pageObserver = new win.MutationObserver(function (records) {
        ns.replay.noteMutations(records);
      });
      pageObserver.observe(doc, { childList: true, characterData: true, subtree: true });
    }

    // -------------------------------------------------------------------------
    // The remount contract
    // -------------------------------------------------------------------------

    // The host, kept on the page: always the same node, with the pane's scroll
    // and the focus it had (boot/surface-keeper.ts).
    var keeper = rules.createSurfaceKeeper({
      document: doc,
      surface: comments.highlights.surface,
      rail: {
        // The rail draws in a closed root of its own inside the host.
        root: rail.tabBody(ns.overlay.TAB.ACTIVE).getRootNode(),
        read: rail.railState,
        restore: function (state) {
          rail.applyRailState({ scroll: state.scroll });
        }
      },
      clock: {
        now: function () {
          return Date.now();
        },
        setTimeout: function (run, ms) {
          return win.setTimeout(run, ms);
        },
        clearTimeout: function (timer) {
          win.clearTimeout(timer);
        }
      },
      again: function () {
        injector.remount("mutation");
      }
    });

    var injector = ns.inject.install({
      document: doc,
      window: win,
      isHostOnPage: keeper.isOnPage,
      isHostWaiting: keeper.isWaiting,
      ensureRoot: function () {
        return keeper.putBack() === "put back";
      },
      rebind: function () {
        // The document may be a different page now (an SPA navigation is what
        // brought us here), so the page identity is re-read BEFORE anything is
        // bound to it: a record made after this stamps the page it was made on.
        refreshPage();
        // Never in a refused window or while presenting: a read-only tab once got
        // its keys back at its first Turbo visit and opened boxes that did nothing.
        access.arm();
        // The page that comes back from a navigation or a morph is not required
        // to have the background the page that left had, and the library wears
        // the PAGE's scheme rather than the OS's.
        rail.refreshScheme();
        // Nor is it required to use the house style.
        styleDesk.refresh();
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
          if (!lock || !lock.acquired || access.isReadOnly()) return;
          var recovered = editing.recoverWithdrawn();
          if (recovered.length) ns.replay.schedule(ns.replay.REASON.BOOT);
        });
      }
    } else {
      done.readOpenTab();
    }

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
    if (opts.startSync !== false && rules.asksForOldRecords(win.location.hostname, config)) {
      rules.bringOldRecords({
        read: sync.readRecords,
        mayWrite: function () {
          return !access.isReadOnly() && !sync.isReadOnly();
        },
        isHere: thisPage.holds,
        adopt: function (records) {
          var adopted = [];
          failures.tolerateStorageQuota(function () {
            adopted = store.adopt(reviewId, records);
          }, rail.failures.add);
          return adopted;
        },
        showOthers: function (groups) {
          counters.othersShown = tab.showOthers(groups);
        },
        adopted: function (items) {
          counters.adopted += items.length;
          merge();
          ns.replay.schedule(ns.replay.REASON.BOOT);
        }
      });
    }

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
    // On a slow machine the window can close before the load is in, and the pass
    // over every record opens it again. So both are asked for.
    ns.replay.onSettled(function whenSettled() {
      loading.whenIn(function () {
        if (ns.replay.isSettling()) ns.replay.onSettled(whenSettled);
        else afterSettled();
      });
    });

    function afterSettled() {
      // A torn-down library paints nothing: teardown drops `current`.
      if (!handle || current !== handle) return;
      try {
        repaintMarks();
      } finally {
        settledOnce = true;
      }
      checkPage();
      // And what the agent changed, now that the page has finished drawing
      // itself and replay has put the reviewer's own records back, so that a
      // re-applied edit is on both sides of the comparison and is no news.
      var painted = rules.markWhatChanged(ns.sync.takeBlockSnapshot(win, reviewId), {
        document: doc,
        comments: comments,
        isProtected: protect.isProtected
      });
      counters.changesPainted += painted.marked;
      if (painted.texts) ns.sync.noteStableBlocks(painted.texts);
    }

    // The page check: once for each record in a load (review/check-once.ts).
    var checkOnce = rules.createCheckOnce({
      body: function () {
        return doc.body;
      },
      records: book.all,
      stampCarriable: sync.stampCarriable,
      mayWrite: function () {
        return !access.isReadOnly();
      },
      reopen: function (id) {
        done.reopen(id, {
          note: ns.replay.STAMP_LOST_NOTE,
          notice: null,
          tool: ns.record.TOOL_ROUND.PAGE_CHECK_STAMP,
          pageCheck: true
        });
        counters.revertReopens += 1;
      }
    });
    // Set once the settling window has closed. The server's first word on whether
    // the source can hold an id runs the check only after that.
    var settledOnce = false;

    function checkPage() {
      if (current !== handle || access.isReadOnly()) return;
      counters.revertChecks += 1;
      checkOnce.run();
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
      askForStyle: styleDesk.ask,
      styleList: styleDesk.list,
      tab: function () {
        return tab;
      },
      editsTab: function () {
        return editsTab;
      },
      doneTab: function () {
        return done;
      },
      /** Hidden for a presentation? Read it, or set it, the way the chord does. */
      present: function (next) {
        if (next !== undefined) rail.setPresenting(!!next);
        return rail.isPresenting();
      },
      /**
       * How long a LAHE reload waits after the reviewer last touched anything.
       *
       * Read it, or set it. A browser test shortens it rather than sitting out
       * ten real seconds.
       */
      interactionBusy: activity.busyMs,
      /** How long ago that was, so a spec can see the guard is actually armed. */
      sinceInteraction: activity.since,
      /** Has the boot's settling window closed and its repaint run? A spec waits on it rather than on a clock. */
      settled: function () {
        return settledOnce;
      },
      // The change marks, as the library sees them: the keys wearing one right
      // now, and a way to run the comparison at a known moment.
      changedBlocks: function () {
        return comments.highlights ? comments.highlights.changedKeys() : [];
      },
      sync: sync,
      // Which piece the load has reached, and a way to end it at once.
      loading: loading,
      // What a reload would keep of the rail now.
      railState: railState,
      exporter: exporter,
      editing: editing,
      choices: choices,
      protect: protect,
      injector: injector,
      merge: merge,
      items: book.all,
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
        loading.stop();
        if (choices) choices.unbind();
        injector.teardown();
        keeper.stop();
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
        ns.listeners.shared.offGroup(ns.listeners.GROUP.INTERACTION);
        ns.listeners.shared.offGroup(ns.listeners.GROUP.PRESENT);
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
    var config = rules.readScriptConfig(document, ownScript);
    if (!config.review) return null;
    return boot({ script: ownScript });
  }

  api = {
    VERSION: VERSION,
    GLOBAL: GLOBAL,
    // Why this page has no rail on it, or null when it has one. The ONLY value
    // it takes today is SKIPPED_FRAMED, and it is static: nothing sets it back.
    skipped: skipped,
    SKIPPED_FRAMED: rules.SKIPPED_FRAMED,
    isFramed: rules.isFramed,
    frameDecision: rules.frameDecision,
    boot: boot,
    booted: function () {
      return current;
    },
    readScriptConfig: rules.readScriptConfig,
    resolveConfig: rules.resolveConfig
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
