/*
 * read-when: Changing hand editing in the page, or when an edit is lost, commits wrong, or moves the caret.
 */

// Edit state: one block at a time, entered deliberately, committed once.
//
// Owner: 2A. Implements architecture D3 (edit is entered deliberately, per
// region; browse is the page untouched) and D4 (the edit record).
//
// ---------------------------------------------------------------------------
// What a reviewer does, and what happens
// ---------------------------------------------------------------------------
//
//   Cmd-Shift-E           the block under the caret becomes editable, that one
//                         block and nothing else, visibly framed
//   typing                every keystroke is durable, synchronously
//   Esc, or the pointer   the edit commits, protection lifts, and the block
//   going down outside    rejoins the page. Outside means outside: the rest of
//   the block            the page, AND the library's own rail, AND the window
//                         losing focus altogether. An edit left in `draft`
//                         reaches no agent at all, so every way of leaving the
//                         block has to end the same way.
//   navigating away       the open edit commits on the way out, and the event
//                         is durable in browser storage whether or not the
//                         keepalive post makes it (R1: navigation cannot be a
//                         losing move)
//   Bold / Italic         the two formatting commands R24 allows, each of them
//                         going both ways. A formatting-only change is still a
//                         change (R31), including taking a format OFF
//   Delete block          its own record kind, which reads as a deletion rather
//                         than as an empty edit (R27)
//   undo                  reverts THAT record's region to its `before` and
//                         retires the record, in the browser AND in the
//                         helper's copy, touching no other record (R28). On a
//                         HANDLED edit the record is kept and the undo mints
//                         the work of taking the change back out of the source
//
// ---------------------------------------------------------------------------
// Five rules this file must not lose
// ---------------------------------------------------------------------------
//
//  1. `before` IS PINNED AT FIRST TOUCH and never recaptured, however many
//     times the reviewer retypes (R29). If it drifts to the last committed
//     wording, replay's branch two never matches the source again and the agent
//     gets a diff that is a no-op against the file, silently, while everything
//     on screen looks right.
//
//  2. A COMMIT IS THE REVIEWER LEAVING THE REGION. Esc, a click outside,
//     navigation. It is never the framework yanking the node out from under
//     them: a repaint that destroys the focused block must not commit anything
//     (that is 2B's protection domain), and a draft stays a draft.
//
//  3. EXACTLY ONE COMMIT PER SESSION. Clearing edit state removes
//     contenteditable, which fires blur. A blur handler that commits would
//     commit a second time and bump the revision, and one edit would reach the
//     agent as a rewording that never happened. So the session is cleared
//     BEFORE the DOM is touched, and there is no blur handler at all: the
//     gesture table's `when` column says COMMIT_EDIT applies only while a block
//     is in edit state.
//
//  4. `after` IS NEVER TRUNCATED AND NEVER CLEANED UP (R3). The text stored is
//     the block's own text, exactly as typed. Normalization is a COMPARISON
//     rule and happens at compare time, in replay, never on the way into a
//     record. The markup is the one exception, and only in one direction: it
//     goes through cleanMarkup so nothing the library added can reach a record
//     (R23, R33).
//
//  5. NOTHING THE LIBRARY DRAWS IS WRITTEN TO THE PAGE. The frame is a
//     rectangle in the library's own closed shadow root, over the block's
//     bounding box. The only things this file puts on a reviewed element are
//     the editing attributes below, and they come off at commit.
//
// A revision is a COMMITTED wording, not a keystroke. Typing inside a session
// writes the record every time and leaves `rev` where it is; the commit bumps
// it exactly once. The other reading (bump per keystroke) turns one edit into
// forty revisions and makes every agent reply stale on arrival.
//
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Where the rules live
// ---------------------------------------------------------------------------
//
// What each key means, the edit's own undo, and every write to an open block
// are in src/browser/review-layer/editing/ (key-rules.ts, step-history.ts,
// block-writes.ts, block-types.ts, format-words.ts), and the why is in
// docs/ongoing/code/browser-review-layer-editing.md. This file listens, asks
// them, and draws.
//
// Dual-environment module. See docs/CONTRACTS.md, "How a shared module loads".
(function (root, factory) {
  "use strict";
  var browser = typeof window !== "undefined" && !!window.document;
  if (browser) {
    root.LAHE = root.LAHE || {};
    root.LAHE.editing = factory(
      root.LAHE.markers,
      root.LAHE.normalize,
      root.LAHE.record,
      root.LAHE.epoch,
      root.LAHE.gestures,
      root.LAHE.selection,
      root.LAHE.store,
      root.LAHE.highlight,
      root.LAHE.listeners,
      root.LAHE.protect,
      root.LAHE.blocks,
      root.LAHE.editRules,
      // replay.js loads AFTER this file (it depends on everything), so it is
      // resolved when a pass is scheduled rather than when this module loads.
      function () {
        return root.LAHE.replay;
      }
    );
  } else {
    module.exports = factory(
      require("../shared/markers.js"),
      require("../shared/normalize.js"),
      require("../shared/record.js"),
      require("../shared/epoch.js"),
      require("../shared/gestures.js"),
      require("./selection.js"),
      require("./store.js"),
      require("./highlight.js"),
      require("./listeners.js"),
      require("./protect.js"),
      require("./blocks.js"),
      Object.assign(
        {},
        require("../browser/review-layer/editing/edit-records.ts"),
        require("../browser/review-layer/editing/edit-session.ts"),
        require("../browser/review-layer/editing/edit-record.ts"),
        require("../browser/review-layer/editing/run-fields.ts"),
        require("../browser/review-layer/editing/moved-words.ts"),
        require("../browser/review-layer/editing/size-limit.ts"),
        require("../browser/review-layer/editing/draft-clock.ts"),
        require("../browser/review-layer/editing/edit-origin.ts"),
        require("../browser/review-layer/editing/record-finder.ts"),
        require("../browser/review-layer/editing/take-back.ts"),
        require("../browser/review-layer/editing/key-rules.ts"),
        require("../browser/review-layer/editing/step-history.ts"),
        require("../browser/review-layer/editing/open-blocks.ts"),
        require("../browser/review-layer/editing/edit-caret.ts"),
        require("../browser/review-layer/editing/block-reading.ts"),
        require("../browser/review-layer/editing/block-writes.ts"),
        require("../browser/review-layer/editing/block-types.ts"),
        require("../browser/review-layer/editing/format-words.ts")
      ),
      function () {
        return require("./replay.js");
      }
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  markers,
  normalize,
  record,
  epoch,
  gestures,
  selection,
  storeModule,
  highlightModule,
  listeners,
  protect,
  blocks,
  editRules,
  replayRef
) {
  "use strict";

  var FRAME_CLASS = "lahe-edit-frame";
  var BAR_CLASS = "lahe-edit-bar";
  // The registry group, from the one place both this file and inject.js read it.
  var LISTENER_GROUP = listeners.GROUP.EDITING;

  // Ken's copy, one spelling, used on the frame.
  var LABEL_EDITING = "Editing";
  var HINT_FINISH = "Cmd-Enter or Esc to finish";

  // ---------------------------------------------------------------------------
  // Free writing (docs/features/20260928.01_free_writing): the pinned words and
  // the numbers the plan sets for this file.
  // ---------------------------------------------------------------------------

  // Which kind of session is open. RUN is free writing: an anchor plus the
  // blocks written after it. LEGACY is today's single-block session, kept for
  // a record from before free writing and for a block that cannot hold a run
  // (a table cell, a caption).
  var MODE = { RUN: "run", LEGACY: "legacy" };

  var HINT_EDIT_STATE = "Click + Write here to add text. Esc to finish.";
  var INSERT_LINE_LABEL = "+ Write here";
  var DELETE_BLOCK_LABEL = "Delete block";
  var DELETE_ITEM_LABEL = "Delete item";
  var PLACEHOLDER = "Start writing";
  var CEILING_WARN = "This edit is getting long. Press Esc to send it. Once the agent places it, you can keep writing.";
  var CEILING_FULL = "This edit is full. Press Esc to send it. Once the agent places it, you can keep writing.";
  var ANNOUNCE = {
    AFTER: "Writing after: {words}",
    START_OF_PAGE: "Writing at the start of the page",
    COMMIT: "Sent to the agent"
  };
  // How many of the anchor's words the screen reader line quotes.
  var FIRST_WORDS = 6;
  // The frame's look. Quiet on purpose: the reviewer is reading their own
  // sentence, not the tool. One accent, the rail's, used for the outline and
  // the bar; a wash light enough to leave the page's own text the loudest thing
  // inside it. It lives in the closed shadow root, so nothing here can leak
  // into the page and the page cannot restyle it.
  var FRAME_STYLE = [
    ":host, * { box-sizing: border-box; }",
    "." + FRAME_CLASS + " {",
    "  position: fixed;",
    "  pointer-events: none;",
    "  border-radius: 7px;",
    "  border: 1.5px solid #3c56a5;",
    "  box-shadow: 0 0 0 4px rgba(60, 86, 165, 0.10), 0 6px 20px rgba(17, 17, 17, 0.10);",
    "  background: rgba(60, 86, 165, 0.045);",
    "  transition: opacity 120ms ease;",
    "  z-index: 1;",
    "}",
    "." + BAR_CLASS + " {",
    "  position: fixed;",
    "  pointer-events: auto;",
    "  display: flex;",
    "  align-items: center;",
    "  gap: 8px;",
    "  padding: 5px 8px;",
    "  border-radius: 7px;",
    "  border: 1px solid rgba(17, 17, 17, 0.10);",
    "  background: #ffffff;",
    "  box-shadow: 0 6px 20px rgba(17, 17, 17, 0.14), 0 1px 2px rgba(17, 17, 17, 0.08);",
    "  font: 12px/1.4 ui-sans-serif, system-ui, -apple-system, sans-serif;",
    "  color: #111111;",
    "  z-index: 2;",
    "}",
    ".lahe-edit-bar__label {",
    "  font-size: 10.5px;",
    "  letter-spacing: 0.08em;",
    "  text-transform: uppercase;",
    "  color: #2c3f7d;",
    "  white-space: nowrap;",
    "}",
    ".lahe-edit-bar__sep { width: 1px; height: 16px; background: rgba(17, 17, 17, 0.12); }",
    ".lahe-edit-bar__btn {",
    "  border: 1px solid transparent;",
    "  background: transparent;",
    "  border-radius: 5px;",
    "  padding: 3px 7px;",
    "  font: inherit;",
    "  color: inherit;",
    "  cursor: pointer;",
    "}",
    ".lahe-edit-bar__btn:hover { background: rgba(60, 86, 165, 0.09); }",
    ".lahe-edit-bar__btn:focus-visible { outline: 2px solid #3c56a5; outline-offset: 1px; }",
    ".lahe-edit-bar__btn[data-lahe-command='bold'] { font-weight: 700; }",
    ".lahe-edit-bar__btn[data-lahe-command='italic'] { font-style: italic; }",
    ".lahe-edit-bar__hint { color: rgba(17, 17, 17, 0.5); white-space: nowrap; }",
    // The PAGE picks the scheme, not the OS: highlight.js samples the reviewed
    // page's own background and stamps it on the surface host. A dark-mode OS
    // over a light page used to turn this bar into a black card floating on a
    // white document.
    ":host([data-lahe-scheme='dark']) ." + FRAME_CLASS + " { border-color: #93a7ea; background: rgba(147, 167, 234, 0.10);",
    "    box-shadow: 0 0 0 4px rgba(147, 167, 234, 0.14), 0 6px 20px rgba(0, 0, 0, 0.4); }",
    ":host([data-lahe-scheme='dark']) ." + BAR_CLASS + " { background: #1b1b1d; color: #f2f2f2; border-color: rgba(255,255,255,0.16); }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__label { color: #b7c4f2; }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__hint { color: rgba(242,242,242,0.55); }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__sep { background: rgba(255,255,255,0.16); }",
    // Free writing. The block-type menu is the rail's "More actions" menu in
    // the bar's own register; the line and the placeholder use the frame's
    // accent and its 120ms opacity transition, and nothing else moves.
    ".lahe-edit-bar__typewrap { position: relative; display: inline-flex; }",
    ".lahe-edit-bar__type { border-color: rgba(17, 17, 17, 0.14); min-width: 92px; text-align: left; }",
    ".lahe-edit-bar__type::after { content: ''; display: inline-block; margin-left: 6px; vertical-align: 2px;",
    "  border-left: 3.5px solid transparent; border-right: 3.5px solid transparent; border-top: 4px solid currentColor; opacity: 0.6; }",
    ".lahe-edit-bar__type[aria-expanded='true'] { background: rgba(60, 86, 165, 0.09); border-color: #3c56a5; }",
    ".lahe-edit-bar__type:disabled { cursor: default; color: rgba(17, 17, 17, 0.45); }",
    ".lahe-edit-bar__type:disabled::after { display: none; }",
    ".lahe-edit-bar__btn:disabled { cursor: default; opacity: 0.45; }",
    ".lahe-edit-bar__btn:disabled:hover { background: transparent; }",
    ".lahe-edit-bar__menu { position: absolute; top: calc(100% + 7px); left: 0; min-width: 236px; z-index: 3;",
    "  display: flex; flex-direction: column; gap: 1px; padding: 5px; background: #ffffff;",
    "  border: 1px solid rgba(17, 17, 17, 0.10); border-radius: 7px;",
    "  box-shadow: 0 6px 20px rgba(17, 17, 17, 0.14), 0 1px 2px rgba(17, 17, 17, 0.08); }",
    ".lahe-edit-bar__menu[hidden] { display: none; }",
    ".lahe-edit-bar__menu--up { top: auto; bottom: calc(100% + 7px); }",
    ".lahe-edit-bar__row { display: grid; grid-template-columns: 1fr auto 2.2em; gap: 10px; align-items: baseline;",
    "  width: 100%; text-align: left; white-space: nowrap; font: inherit; font-size: 12.5px; color: inherit;",
    "  padding: 6px 9px; border: 0; border-radius: 5px; background: transparent; cursor: pointer; }",
    ".lahe-edit-bar__row:hover, .lahe-edit-bar__row:focus-visible { background: rgba(60, 86, 165, 0.09); outline: none; }",
    ".lahe-edit-bar__row[aria-checked='true'] .lahe-edit-bar__rowname { font-weight: 600; color: #2c3f7d; }",
    ".lahe-edit-bar__row[aria-disabled='true'] { cursor: default; color: rgba(17, 17, 17, 0.38); background: transparent; }",
    ".lahe-edit-bar__rowkey, .lahe-edit-bar__rowmd { font: 11px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: rgba(17, 17, 17, 0.5); }",
    ".lahe-edit-bar__hint[data-lahe-notice='true'] { color: #2c3f7d; white-space: normal; max-width: 420px; }",
    // 28px tall: a comfortable pointer target (the flow walk missed a 20px one
    // and the session closed with the typing going nowhere).
    ".lahe-insert-line { position: fixed; height: 28px; pointer-events: auto; cursor: text; opacity: 0;",
    "  transition: opacity 120ms ease; z-index: 1; }",
    ".lahe-insert-line[data-lahe-show='true'] { opacity: 1; }",
    ".lahe-insert-line:not([data-lahe-show='true']) { pointer-events: none; }",
    ".lahe-insert-line__rule { position: absolute; left: 0; right: 0; top: 13px; border-top: 1.5px solid #3c56a5; }",
    ".lahe-insert-line__label { position: absolute; left: 0; top: 5px; padding: 0 7px 0 0; background: #ffffff;",
    "  font: 600 11px/18px ui-sans-serif, system-ui, -apple-system, sans-serif; color: #3c56a5; }",
    ".lahe-edit-placeholder { position: fixed; pointer-events: none; color: rgba(17, 17, 17, 0.38); display: none;",
    "  white-space: nowrap; overflow: hidden; }",
    ".lahe-edit-live { position: fixed; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0);",
    "  clip-path: inset(50%); white-space: nowrap; }",
    "@media (prefers-reduced-motion: reduce) { ." + FRAME_CLASS + ", .lahe-insert-line { transition: none; } }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__type { border-color: rgba(255,255,255,0.18); }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__type[aria-expanded='true'] { background: rgba(147, 167, 234, 0.14); border-color: #93a7ea; }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__type:disabled { color: rgba(242,242,242,0.45); }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__menu { background: #1b1b1d; border-color: rgba(255,255,255,0.16);",
    "  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.4); }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__row:hover, :host([data-lahe-scheme='dark']) .lahe-edit-bar__row:focus-visible { background: rgba(147, 167, 234, 0.14); }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__row[aria-checked='true'] .lahe-edit-bar__rowname { color: #b7c4f2; }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__row[aria-disabled='true'] { color: rgba(242,242,242,0.38); }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__rowkey, :host([data-lahe-scheme='dark']) .lahe-edit-bar__rowmd { color: rgba(242,242,242,0.5); }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__hint[data-lahe-notice='true'] { color: #b7c4f2; }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-bar__btn:hover, :host([data-lahe-scheme='dark']) .lahe-edit-bar__btn:focus-visible { outline-color: #93a7ea; }",
    ":host([data-lahe-scheme='dark']) .lahe-insert-line__rule { border-top-color: #93a7ea; }",
    ":host([data-lahe-scheme='dark']) .lahe-insert-line__label { background: #1b1b1d; color: #93a7ea; }",
    ":host([data-lahe-scheme='dark']) .lahe-edit-placeholder { color: rgba(242,242,242,0.4); }"
  ].join("\n");

  // ---------------------------------------------------------------------------
  // The surface
  // ---------------------------------------------------------------------------

  function createEditing(options) {
    var opts = options || {};
    var store = opts.store || storeModule.shared;
    var reviewId = opts.reviewId || null;
    var hasDoc = Object.prototype.hasOwnProperty.call(opts, "document");
    var doc = hasDoc ? opts.document : typeof document !== "undefined" ? document : null;
    var win = opts.window || (typeof window !== "undefined" ? window : null);
    var sync = opts.sync || null;
    var isRealDocument = doc && typeof document !== "undefined" && doc === document;
    var highlights =
      opts.highlights ||
      (isRealDocument ? highlightModule.shared : doc ? highlightModule.createHighlights({ document: doc }) : null);
    var defaultPage = opts.page || null;
    var onFailure = typeof opts.onFailure === "function" ? opts.onFailure : null;
    // Is this a notes review (`lahe write`)? See setNotes.
    var notesReview = opts.notes === true;
    // Does a text field in the rail hold focus (a comment being written)? The
    // rail's root is closed, so the rail answers. Cmd-Shift-E from there is
    // left alone: the writer is mid-sentence in the rail.
    var railTextFocus = typeof opts.railTextFocus === "function" ? opts.railTextFocus : null;

    // The one open session, or null. Edit state is per region and there is one
    // of it: a second Cmd-Shift-E commits the first.
    var session = null;
    var listenerHandles = [];
    var commandsReady = false;
    var frameNode = null;
    var barNode = null;
    var frameRaf = null;
    // The records, where they are on the page, and undoing them. The rules are
    // in src/browser/review-layer/editing/; this file reads and writes the page.
    var records = editRules.createEditRecords({
      store: store,
      reviewId: reviewId,
      sync: sync && {
        recordItem: function (item, postOptions) {
          return typeof sync.recordItem === "function" ? sync.recordItem(item, postOptions) : null;
        },
        deleteItem: function (item) {
          return typeof sync.deleteItem === "function" ? sync.deleteItem(item) : null;
        }
      },
      onFailure: onFailure
    });
    var finder = editRules.createRecordFinder({ document: doc, records: records });
    var takeBack = editRules.createTakeBack({
      reviewId: reviewId,
      records: records,
      finder: finder,
      undone: store,
      originOf: originFor,
      leaveSession: function (id) {
        if (session && session.itemId === id) dropSession();
      },
      replay: scheduleReplay
    });
    var draftClock = {
      now: Date.now,
      setTimeout: function (run, ms) {
        return (win || globalThis).setTimeout(run, ms);
      },
      clearTimeout: function (timer) {
        (win || globalThis).clearTimeout(timer);
      }
    };

    function originFor(element) {
      return editRules.originOf(element, doc, defaultPage);
    }

    function setPage(page) {
      defaultPage = page;
      return defaultPage;
    }

    // ------------------------------------------------------------------------
    // Free writing: the run session
    // ------------------------------------------------------------------------
    //
    // docs/features/20260928.01_free_writing, architecture "The editing host".
    // A run session edits an ANCHOR block plus a RUN of new sibling blocks
    // written after it. The host (blocks.hostFor) is the element made
    // editable; a beforeinput guard refuses every edit outside the anchor and
    // the run, and the layer writes every edit that crosses a block edge
    // itself, so all three engines produce the same structure.
    //
    // Words:
    //   block  the anchor, or one run element (p, h2, h3, h4, ul, ol)
    //   unit   one line the caret can be on: a block, or one li of a list block

    function tagOf(el) {
      return el && typeof el.tagName === "string" ? el.tagName.toLowerCase() : "";
    }

    function isRun() {
      return !!session && session.mode === MODE.RUN;
    }

    // The block the edit was opened on: the anchor, or the single block.
    function openBlock() {
      return session.blocks.anchor();
    }

    // Every block of the open edit, in document order.
    function sessionBlocks() {
      return session ? session.blocks.all() : [];
    }

    function inSession(node) {
      return !!session && !!node && session.blocks.blockAt(node) !== null;
    }

    // A single block is one unit, whatever is in it.
    function unitAt(node) {
      return isRun() ? session.blocks.unitAt(node) : session.blocks.blockAt(node);
    }

    function liveRange() {
      return win ? editRules.liveRange(win) : null;
    }

    // Where the caret is, or was before the bar took the focus.
    function caretUnit() {
      var range = liveRange();
      var unit = range ? unitAt(range.startContainer) : null;
      if (unit) return unit;
      return session.caretUnit && session.caretUnit.isConnected ? session.caretUnit : null;
    }

    function noteCaretUnit() {
      var range = liveRange();
      var unit = range ? unitAt(range.startContainer) : null;
      if (unit) session.caretUnit = unit;
    }

    // The blocks the browser itself changed: the ones the selection touches, or
    // all of them when it does not say.
    function touchSelected() {
      var range = liveRange();
      var first = range && unitAt(range.startContainer);
      var last = range && unitAt(range.endContainer);
      if (!first || !last) return session.blocks.touchAll();
      session.blocks.touch(first);
      session.blocks.touch(last);
      if (first !== last) session.blocks.unitsBetween(first, last).forEach(session.blocks.touch);
    }

    // After a write of ours: protection, the record and the bar catch up. A
    // cancelled event sends no input event, so nothing else would tell them.
    function afterWrite() {
      showProtection();
      captureTyping({ now: true });
      refreshBar();
    }

    // Protection reads the blocks that changed since it last looked, and no other.
    function showProtection() {
      var changed = session.unprotected;
      session.blocks.touched().forEach(changed.add, changed);
      session.unprotected = new Set();
      protect.snapshotAfterTyping(session.host.element, function () {
        return changed;
      });
    }

    // ---- the ceiling ---------------------------------------------------------

    // The bytes of the record this sitting would commit, as the helper
    // measures it.
    function measureCommitted() {
      var item = session.record.item();
      var committed = editRules.committedEdit(item, session.reader.read(), "run", editRules.wasCommitted(item));
      return record.recordBytes(committed || item);
    }

    function noteSize() {
      session.blocks.touched().forEach(session.unprotected.add, session.unprotected);
      var size = session.reader.size();
      if (isRun()) session.size.note(size);
      return size;
    }

    // Would this much more (blocks, bytes) take the run over a ceiling?
    function overCeiling(moreBlocks, moreBytes) {
      return isRun() && !session.size.allows({ blocks: moreBlocks, bytes: moreBytes });
    }

    function refuseAtCeiling() {
      session.ceilingRefused = true;
      refreshBar();
    }

    function utf8Length(text) {
      return new TextEncoder().encode(text).length;
    }

    // ---- the live region -----------------------------------------------------

    var liveNode = null;
    var announced = [];

    function announce(text) {
      announced.push(text);
      if (announced.length > 50) announced.shift();
      var host = surface();
      if (!host) return text;
      if (!liveNode) {
        liveNode = doc.createElement("div");
        liveNode.className = "lahe-edit-live";
        liveNode.setAttribute("role", "status");
        liveNode.setAttribute("aria-live", "polite");
        markers.markChrome(liveNode);
        host.appendChild(liveNode);
      }
      // Cleared first, so saying the same line twice is still heard twice.
      liveNode.textContent = "";
      liveNode.textContent = text;
      return text;
    }

    function firstWords(text) {
      return normalize.firstWords(text, FIRST_WORDS);
    }

    // ---- opening --------------------------------------------------------------

    function isContainerTag(el) {
      return blocks.isContainerAnchor(el);
    }

    /**
     * What both kinds of session hold. `run` is false for a single block.
     */
    function startSession(item, options) {
      var open = editRules.createOpenBlocks({
        anchor: options.anchor,
        placement: options.placement,
        added: options.added || []
      });
      var before = { text: item[record.FIELD.BEFORE], html: item[record.FIELD.BEFORE_HTML] };
      var reader = editRules.createSittingReader(open, options.anchorTag);
      var at = { blocks: open, view: win, anchorBefore: before.text };
      session = {
        mode: options.mode,
        blocks: open,
        reader: reader,
        at: at,
        host: null,
        itemId: item[record.FIELD.ID],
        before: before,
        composing: false,
        stray: null,
        // The last key seen while this block was open. An input event carries no
        // modifier state, and WebKit reports Shift-Enter with the same
        // inputType as a bare Enter.
        lastKey: null,
        caretUnit: null,
        isFormatting: false,
        wasNew: options.isNew,
        unprotected: new Set(),
        ceilingRefused: false,
        history: editRules.createStepHistory({
          clock: draftClock,
          take: function () {
            return Object.assign({ caret: editRules.caretIn(open, liveRange()) }, reader.markup());
          },
          put: function (step) {
            editRules.writeStep(at, reader.markup(), step);
          }
        })
      };
      return reader.read();
    }

    /**
     * Opens a run session.
     *
     * @param {Element} anchorEl the anchor (a container for an empty page)
     * @param {Object} opts {existing, run, placement, caretEl}
     */
    function openRun(anchorEl, opts) {
      var o = opts || {};
      var existing = o.existing || null;
      var placement = o.placement || (isContainerTag(anchorEl) ? record.PLACEMENT.START_OF_CONTAINER : record.PLACEMENT.AFTER_ANCHOR);
      var container = placement === record.PLACEMENT.START_OF_CONTAINER;
      var saved = liveRange() ? liveRange().cloneRange() : null;
      prepareCommands();

      var item = existing;
      if (!item) {
        item = editRules.openedEdit(container ? { text: "", html: "" } : editRules.versionOf(anchorEl), originFor(anchorEl));
        records.open(item);
      }

      var ref = item[record.FIELD.REGION] && item[record.FIELD.REGION].ref;
      var mintedTag = ref && ref.fingerprint && ref.fingerprint.tag ? String(ref.fingerprint.tag).toLowerCase() : tagOf(anchorEl);
      var opened = startSession(item, {
        mode: MODE.RUN,
        anchor: anchorEl,
        placement: placement,
        added: o.added,
        anchorTag: container ? tagOf(anchorEl) : mintedTag,
        isNew: !existing
      });
      session.record = editRules.createEditSession({
        item: item,
        isNew: !existing,
        start: {
          before: session.before,
          anchorTag: container ? tagOf(anchorEl) : mintedTag,
          isContainer: container,
          hadRunFields: !!existing && record.hasRunFields(existing),
          hasUnseenRun: !!existing && record.isRunRecord(existing) && !session.blocks.added().length
        },
        opened: opened,
        records: records
      });
      session.openedAnchorHtml = opened.anchor.html;
      session.size = editRules.createSizeLimit(measureCommitted);
      noteSize();
      var owner = session;
      session.draft = editRules.createDraftClock(draftClock, function () {
        if (session === owner) owner.record.key(owner.reader.read());
      });

      var host = session.blocks.host();
      session.host = editRules.makeEditable(host, { isRunHost: true });
      protect.mark(anchorEl, {
        reason: "edit",
        item: item[record.FIELD.ID],
        blocks: function () {
          return sessionBlocks();
        },
        host: function () {
          return session ? session.host.element : null;
        },
        // A repaint that rebuilt the anchor without an attribute protection
        // can find it by: the anchor engine finds it by its words.
        refind: function () {
          return session ? finder.placeOf(session.record.item()) : null;
        },
        container: container,
        placement: placement
      });
      rememberSession();
      bindBlock(host);
      drawFrame(anchorEl);
      if (typeof host.focus === "function") {
        try {
          host.focus({ preventScroll: true });
        } catch (err) {
          host.focus();
        }
      }
      if (o.caretEl) editRules.caretTo(win, o.caretEl, 0);
      else if (saved && inSession(saved.startContainer)) {
        var sel = win.getSelection();
        sel.removeAllRanges();
        sel.addRange(saved);
      } else if (!container) {
        editRules.caretToEnd(win, anchorEl);
      }
      protect.snapshot();
      announce(
        container ? ANNOUNCE.START_OF_PAGE : ANNOUNCE.AFTER.replace("{words}", firstWords(anchorEl.textContent))
      );
      refreshBar();
      return sessionInfo();
    }

    function rememberSession() {
      finder.remember(session.itemId, openBlock(), addedElements());
    }

    function addedElements() {
      return session.blocks.added().map(function (block) {
        return block.element;
      });
    }

    // ---- Enter, joins, and plain text ---------------------------------------------

    function pressEnter(isLine) {
      var range = liveRange();
      if (!isRun()) {
        session.history.change();
        breakBlock(range, isLine);
        afterWrite();
        return;
      }
      var spans = unitAt(range.startContainer) !== unitAt(range.endContainer);
      if (spans) {
        session.history.change();
        editRules.deleteSpan(session.at, range);
        range = liveRange();
      }
      var intent = enterIntent(range, isLine);
      if (intent && editRules.growsEdit(intent) && overCeiling(1, 0)) {
        refuseAtCeiling();
        intent = null;
      }
      if (intent) {
        if (!spans) session.history.change();
        editRules.writeEnter(session.at, range, intent);
      }
      if (intent || spans) afterWrite();
    }

    function enterIntent(range, isLine) {
      var unit = unitAt(range.startContainer);
      return editRules.enterFor({
        isLine: isLine,
        tag: tagOf(unit),
        atStart: editRules.isAtStart(range, unit),
        atEnd: editRules.isAtEnd(range, unit),
        isEmpty: !editRules.hasWords(unit),
        isLastItem: !unit.nextElementSibling
      });
    }

    // Enter as a single block and a paste use it: no step of its own, no limit asked.
    function breakBlock(range, isLine) {
      if (!isRun()) {
        editRules.writeBreakIn(openBlock(), range, isLine, win);
        session.blocks.touchAll();
        return;
      }
      var unit = unitAt(range.startContainer);
      var splits = editRules.isAtEnd(range, unit) ? gestures.ENTER.SIBLING : gestures.ENTER.SPLIT;
      var intent = tagOf(unit) === "li" ? gestures.ENTER.NEW_ITEM : splits;
      editRules.writeEnter(session.at, range, isLine ? gestures.ENTER.LINE : intent);
    }

    function join(side) {
      var unit = unitAt(liveRange().startContainer);
      var beside = session.blocks.unitBeside(unit, side);
      session.history.change();
      if (side === "previous") editRules.mergeUnits(session.at, beside, unit);
      else editRules.mergeUnits(session.at, unit, beside);
      afterWrite();
    }

    function deleteSelected() {
      session.history.change();
      editRules.deleteSpan(session.at, liveRange());
    }

    function typeOver(words) {
      deleteSelected();
      if (words) editRules.writeText(session.at, liveRange(), words);
      afterWrite();
    }

    /**
     * Plain text at the caret: a blank line starts a new block, a line end is
     * a line break. What the limit has no room for is left out.
     */
    function insertPlain(text) {
      session.history.change();
      if (isRun() && !liveRange().collapsed) editRules.deleteSpan(session.at, liveRange());
      writePieces(editRules.plainPieces(text));
      afterWrite();
    }

    function writePieces(pieces) {
      for (var i = 0; i < pieces.length; i += 1) {
        if (i > 0) {
          if (overCeiling(1, 0)) return refuseAtCeiling();
          breakBlock(liveRange(), false);
          noteSize();
        }
        for (var l = 0; l < pieces[i].length; l += 1) {
          if (l > 0) breakBlock(liveRange(), true);
          var line = pieces[i][l];
          if (!line) continue;
          if (overCeiling(0, utf8Length(line))) return refuseAtCeiling();
          editRules.writeText(session.at, liveRange(), line);
          noteSize();
        }
      }
    }

    // ---- block types -------------------------------------------------------------

    /** What the menu, the hotkeys and the shortcuts may do for the caret's unit. */
    function typeState() {
      return editRules.typeStateAt(session.at, isRun() ? caretUnit() : null);
    }

    /**
     * The one function every block type goes through: the menu, the hotkeys and
     * the Markdown shortcuts.
     *
     * @returns {boolean} true when the block changed
     */
    function setBlockType(tag) {
      if (!isRun()) return false;
      var state = typeState();
      if (!state.allowed.has(tag) || state.tag === tag) return false;
      session.history.change();
      writeBlockType(tag);
      return true;
    }

    function writeBlockType(tag) {
      movingAnchor(function () {
        editRules.writeType(session.at, caretUnit(), tag);
      });
      afterWrite();
      announce(gestures.blockTypeLabel(tag));
    }

    // A type change or an undo step can put a new element in the anchor's place.
    function movingAnchor(change) {
      var was = openBlock();
      var result = change();
      if (openBlock() !== was) protect.rebindTo(openBlock());
      noteCaretUnit();
      rememberSession();
      return result;
    }

    // "# " and the rest, typed at the start of a block. Its own step, so one
    // Cmd-Z gives back the typed characters.
    function maybeShortcut() {
      var range = liveRange();
      var unit = range && range.collapsed ? unitAt(range.startContainer) : null;
      if (!isRun() || !unit || tagOf(unit) === "li") return false;
      var head = doc.createRange();
      head.setStart(unit, 0);
      head.setEnd(range.startContainer, range.startOffset);
      var tag = gestures.markdownShortcutFor(head.toString());
      var state = typeState();
      if (!tag || !state.allowed.has(tag)) return false;
      session.history.change();
      editRules.deleteSpan(session.at, head);
      editRules.caretTo(win, unit.firstChild.nodeType === 3 ? unit.firstChild : unit, 0);
      if (state.tag === tag) afterWrite();
      else writeBlockType(tag);
      return true;
    }

    // ---- the edit's own undo -------------------------------------------------------

    function historyStep(intent) {
      var didStep = movingAnchor(intent === gestures.HISTORY.UNDO ? session.history.undo : session.history.redo);
      if (didStep) afterWrite();
    }

    // ---- the guard --------------------------------------------------------------

    function rangeInSession(range) {
      if (!range) return false;
      return inSession(range.startContainer) && inSession(range.endContainer);
    }

    function targetRange(event) {
      if (typeof event.getTargetRanges === "function") {
        var ranges = event.getTargetRanges();
        if (ranges && ranges.length) return ranges[0];
      }
      return liveRange();
    }

    // Firefox names a selection of whole blocks by their place in the host, or
    // by the blank text beside them, which is outside every block. What the
    // target covers is asked then.
    function isTargetInSession(target) {
      return (
        (inSession(target.startContainer) || inSession(nodeAt(target.startContainer, target.startOffset, "nextSibling"))) &&
        (inSession(target.endContainer) || inSession(nodeAt(target.endContainer, target.endOffset - 1, "previousSibling")))
      );
    }

    function nodeAt(container, index, onward) {
      var node = container.nodeType === 1 ? container.childNodes[index] : container;
      while (node && node.nodeType === 3 && !/\S/.test(node.data)) node = node[onward];
      return node;
    }

    // What the rules ask about one input event (key-rules.ts).
    function inputFacts(event) {
      var range = liveRange();
      var target = targetRange(event);
      var facts = {
        inputType: String(event.inputType || ""),
        isComposing: session.composing,
        isInSession: rangeInSession(range) && (range.collapsed ? rangeInSession(target) : isTargetInSession(target)),
        isShiftEnter: !!(session.lastKey && session.lastKey.key === "Enter" && session.lastKey.shiftKey),
        spansUnits: false,
        isCollapsed: !range || range.collapsed,
        atUnitStart: false,
        atUnitEnd: false,
        isFirstUnit: true,
        isLastUnit: true
      };
      if (facts.isComposing || !facts.isInSession) return facts;
      var unit = unitAt(range.startContainer);
      var last = unitAt(range.endContainer);
      if (!unit || !last) return Object.assign(facts, { isInSession: false });
      // Left to the browser, a target outside the blocks would take the block itself.
      facts.spansUnits = last !== unit || !rangeInSession(target);
      facts.atUnitStart = editRules.isAtStart(range, unit);
      facts.atUnitEnd = editRules.isAtEnd(range, unit);
      if (isRun()) {
        facts.isFirstUnit = !session.blocks.unitBeside(unit, "previous");
        facts.isLastUnit = !session.blocks.unitBeside(unit, "next");
      }
      return facts;
    }

    /**
     * Every change the browser is about to make in the open edit comes through
     * here first, and key-rules.ts says whose it is.
     */
    function onBeforeInput(event) {
      if (!session || markers.isInsideOverlay(event.target)) return;
      var facts = inputFacts(event);
      var decision = editRules.decideInput(facts);
      var words = typeof event.data === "string" ? event.data : "";
      if (decision.kind === "browser") {
        if (!facts.isComposing && /^format/.test(facts.inputType) && !facts.isCollapsed && !session.isFormatting) session.history.change();
        return;
      }
      var isTyped = decision.kind === "typing" || decision.kind === "type over";
      if (isTyped && words && overCeiling(0, utf8Length(words))) {
        event.preventDefault();
        refuseAtCeiling();
        return;
      }
      if (decision.kind === "typing") {
        session.history.key();
        session.blocks.touch(targetRange(event).startContainer);
        return;
      }
      event.preventDefault();
      if (decision.kind === "history") historyStep(decision.step);
      else if (decision.kind === "enter") pressEnter(decision.isLine);
      else if (decision.kind === "merge") join(decision.with);
      else if (decision.kind === "delete span") typeOver("");
      else if (decision.kind === "type over") typeOver(words);
      else if (decision.kind === "insert plain") insertPlain(plainTextOf(event.dataTransfer) || words);
    }

    // Only the plain text of a clipboard or a drop is ever asked for.
    function plainTextOf(transfer) {
      return transfer ? transfer.getData("text/plain") : "";
    }

    function onPaste(event) {
      if (!session || markers.isInsideOverlay(event.target)) return;
      event.preventDefault();
      var text = plainTextOf(event.clipboardData);
      if (text && rangeInSession(liveRange())) insertPlain(text);
    }

    function onDrop(event) {
      if (!session || markers.isInsideOverlay(event.target)) return;
      event.preventDefault();
      var text = plainTextOf(event.dataTransfer);
      var point = null;
      if (typeof doc.caretRangeFromPoint === "function") point = doc.caretRangeFromPoint(event.clientX, event.clientY);
      else if (typeof doc.caretPositionFromPoint === "function") {
        var pos = doc.caretPositionFromPoint(event.clientX, event.clientY);
        if (pos) {
          point = doc.createRange();
          point.setStart(pos.offsetNode, pos.offset);
        }
      }
      if (!point || !inSession(point.startContainer) || !text) return;
      editRules.caretTo(win, point.startContainer, point.startOffset);
      insertPlain(text);
    }

    // A cut that reaches outside the session copies nothing and deletes
    // nothing; one inside it is deleted by the guard like any spanning delete.
    function onCut(event) {
      if (!session || markers.isInsideOverlay(event.target)) return;
      if (!rangeInSession(liveRange())) event.preventDefault();
    }

    // A composition cannot be cancelled. One that starts outside the session
    // has the block it lands in put back when it ends.
    function onCompositionStart() {
      if (!session) return;
      var range = liveRange();
      if (range && !inSession(range.startContainer)) {
        var el = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
        var block = selection.blockFor(el) || el;
        session.stray = { el: block, html: block.innerHTML };
        return;
      }
      session.history.key();
      session.composing = true;
    }

    function onCompositionEnd() {
      if (!session) return;
      if (session.stray) {
        var stray = session.stray;
        session.stray = null;
        epoch.write("editing.stray_composition", function () {
          stray.el.innerHTML = stray.html;
        });
        commit({ reason: "composition outside" });
        return;
      }
      session.composing = false;
      touchSelected();
      showProtection();
      captureTyping();
    }

    function onInput(event) {
      if (!session || session.isFormatting) return;
      touchSelected();
      if (session.composing) {
        // A word an input method has not finished is kept in this browser only: a
        // crash loses nothing, and nobody is sent half a word.
        session.record.keyWhileComposing(session.reader.read());
        return;
      }
      if (event.inputType === "insertText" && event.data === " " && maybeShortcut()) return;
      captureTyping();
      // Protection heard this event before we did.
      session.unprotected.clear();
      refreshBar();
    }

    // Cmd-A inside a session selects the session, not the host.
    function selectSession() {
      var list = sessionBlocks();
      if (!list.length) return;
      var last = editRules.unitsOf(list[list.length - 1]);
      editRules.selectFrom(win, editRules.unitsOf(list[0])[0], last[last.length - 1]);
    }

    function platform() {
      var nav = win && win.navigator ? win.navigator : null;
      var p = nav ? String(nav.platform || nav.userAgent || "") : "";
      return /Mac|iPhone|iPad/.test(p) ? "mac" : "other";
    }

    /**
     * The open edit's own keys, asked before the gesture table. True when the
     * key was the edit's.
     */
    function onEditKeydown(event) {
      var mod = event.metaKey === true || event.ctrlKey === true;
      var chord = isRun() && gestures.blockTypeChord({
        code: event.code,
        key: event.key,
        metaKey: event.metaKey === true,
        ctrlKey: event.ctrlKey === true,
        altKey: event.altKey === true,
        shiftKey: event.shiftKey === true,
        altGraph: typeof event.getModifierState === "function" && event.getModifierState("AltGraph") === true,
        platform: platform()
      });
      if (chord) {
        event.preventDefault();
        setBlockType(chord);
        return true;
      }
      var history = gestures.historyIntentFor({
        code: event.code,
        key: event.key,
        metaKey: event.metaKey === true,
        ctrlKey: event.ctrlKey === true,
        shiftKey: event.shiftKey === true,
        altKey: event.altKey === true,
        editing: true,
        platform: platform()
      });
      if (history) {
        event.preventDefault();
        historyStep(history);
        return true;
      }
      if (!isRun()) return false;
      if (mod && !event.shiftKey && !event.altKey && (event.code === "KeyA" || String(event.key).toLowerCase() === "a")) {
        event.preventDefault();
        selectSession();
        return true;
      }
      if (event.key === "Tab" && !event.shiftKey && !mod) {
        event.preventDefault();
        focusMenuButton();
        return true;
      }
      return false;
    }

    // An arrow key that takes the caret out of the session ends it.
    function onRunKeyup(event) {
      if (!isRun()) return;
      if (!/^(Arrow|Page|Home|End)/.test(String(event.key || ""))) return;
      var range = liveRange();
      if (!range) return;
      var sel = win.getSelection();
      var focus = sel && sel.focusNode ? sel.focusNode : range.endContainer;
      if (!inSession(focus)) commit({ reason: "arrow out" });
      else refreshBar();
    }

    function onRunSelectionChange() {
      notePageCaret();
      if (!isRun()) return;
      noteCaretUnit();
      if (win && !session.barRaf && win.requestAnimationFrame) {
        session.barRaf = win.requestAnimationFrame(function () {
          if (session) session.barRaf = null;
          refreshBar();
        });
      }
    }

    // ------------------------------------------------------------------------
    // Entering edit state
    // ------------------------------------------------------------------------

    function prepareCommands() {
      if (commandsReady || typeof doc.execCommand !== "function") return;
      commandsReady = true;
      // The library's one page-level stylesheet says what <not-bold> means, and
      // it is otherwise only installed the first time a comment is painted. A
      // reviewer who un-bolds something before commenting on anything would
      // then get a record and no visible change, so it is asked for here.
      if (highlights && typeof highlights.ensureStylesheet === "function") {
        try {
          highlights.ensureStylesheet();
        } catch (err) {
          // An engine without the Highlight API fails loud on paint, not here:
          // a missing rule costs the reset its rendering and nothing else.
          void err;
        }
      }
      editRules.prepareCommands(doc);
    }

    /**
     * Cmd-Shift-E. Makes the block under the caret editable, that one block and
     * nothing else.
     *
     * @returns {null|Object} the session
     */
    function editBlockAtCaret() {
      var block = selection.blockFor(null);
      if (!block && selection.selectedRange()) {
        var range = selection.selectedRange();
        block = selection.blockFor(
          range.commonAncestorContainer.nodeType === 1
            ? range.commonAncestorContainer
            : range.commonAncestorContainer.parentElement
        );
      }
      return editBlock(block);
    }

    /**
     * Puts one block into edit state.
     *
     * @param {Element} block
     * @returns {null|Object} {itemId, block, before, kind}
     */
    function editBlock(block, options) {
      if (!block || markers.isInsideOverlay(block)) return null;
      if (session && (inSession(block) || openBlock() === block)) return sessionInfo();
      if (session) commit({ reason: "another block" });
      if (session) return null;
      leaveEditState();

      var caretEl = (options || {}).caretEl;
      var found = editOn(block);
      var existing = found ? found.item : null;
      // A record from before free writing, or one anchored on a single list
      // item, keeps today's session and break rule.
      if (existing && (editRules.isNestedShape(existing) || tagOf(found.anchor) === "li")) return openLegacy(block, existing);
      if (existing && record.hasRunFields(existing)) {
        return openRun(found.anchor, {
          existing: existing,
          added: found.added,
          placement: existing[record.FIELD.PLACEMENT] || undefined,
          caretEl: caretEl
        });
      }
      var anchorEl = found ? found.anchor : editRules.anchorBlockFor(block);
      if (!blocks.canHoldRun(anchorEl)) return openLegacy(block, existing);
      return openRun(anchorEl, { existing: existing, caretEl: caretEl });
    }

    // The outstanding edit a block belongs to: its own, or its whole list's.
    function editOn(block) {
      if (!reviewId || !block) return null;
      var whole = editRules.anchorBlockFor(block);
      return finder.editOn(block) || (whole === block ? null : finder.editOn(whole));
    }

    /** One block that takes no new blocks: a table cell, a caption, an old record. */
    function openLegacy(block, existing) {
      prepareCommands();
      // RE-ENTRY. `before` comes off the record, never off the page: the page
      // now says the reviewer's last committed wording, and capturing it here
      // is exactly the drift R29 forbids.
      var item = existing;
      if (!item) {
        item = editRules.openedEdit(editRules.versionOf(block), originFor(block));
        // The draft exists the moment edit state does, so the first keystroke
        // is not the first durable thing. It is removed again if the reviewer
        // leaves without changing anything.
        records.open(item);
      }
      var opened = startSession(item, {
        mode: MODE.LEGACY,
        anchor: block,
        placement: record.PLACEMENT.AFTER_ANCHOR,
        anchorTag: tagOf(block),
        isNew: !existing
      });
      // No tag: a single block never writes the fields of an edit with blocks.
      session.record = editRules.createEditSession({
        item: item,
        isNew: !existing,
        start: { before: session.before, anchorTag: "", isContainer: false, hadRunFields: false, hasUnseenRun: false },
        opened: opened,
        records: records
      });
      rememberSession();

      session.host = editRules.makeEditable(block, { isRunHost: false });
      announce(ANNOUNCE.AFTER.replace("{words}", firstWords(block.textContent)));
      // The record goes on the mark. Protection is then able to answer "which
      // record is the reviewer in" for replay, instead of replay inferring it
      // from the node it last bound that record to (2C's CP2-mid ask).
      protect.mark(block, { reason: "edit", item: item[record.FIELD.ID] });
      bindBlock(block);
      drawFrame(block);
      if (typeof block.focus === "function") block.focus();
      return sessionInfo();
    }

    /**
     * The open block came back as a NEW element and the session has to move
     * onto it. This is the seam 2B's protection asked for: layer three restores
     * the reviewer's words into a node the repaint built, and everything this
     * file holds about the block (the input listener, the editing attributes,
     * the element-to-record memory) is attached to the node that was destroyed.
     * Without this the text on screen is right and the next keystroke goes
     * nowhere: nothing records it, and the reviewer only finds out later.
     *
     * It is NOT a commit and not a re-entry. `before` is untouched, the record
     * is untouched, and edit state stays exactly as open as it was.
     *
     * @param {Element} el the element the block came back as
     * @returns {boolean} true when the session moved
     */
    function rebind(el) {
      if (!session || !el) return false;
      var built = isRun() ? protect.protectedBlocks() : null;
      var isSame = !built && openBlock() === el;
      if (built) session.blocks.adopt(built.anchor, built.run);
      else session.blocks.adopt(session.blocks.isContainer ? openBlock() : el, addedElements());
      if (!isRun() && isSame) return false; // same node, same listeners
      var host = isRun() ? session.blocks.host() : el;
      if (host !== session.host.element || (isRun() && !host.hasAttribute(markers.EDIT_HOST_ATTR))) {
        session.host = editRules.makeEditable(host, { isRunHost: isRun() });
        bindBlock(host);
      }
      rememberSession();
      positionFrame();
      return true;
    }

    function sessionInfo() {
      if (!session) {
        return { open: false, itemId: null, blockId: null, before: null, editState: !!editState, mode: null };
      }
      var info = {
        open: true,
        mode: session.mode,
        itemId: session.itemId,
        blockId: openBlock().id || null,
        before: session.before ? session.before.text : null,
        editState: false
      };
      if (isRun()) {
        var t = typeState();
        info.anchorTag = session.blocks.isContainer ? null : tagOf(openBlock());
        info.placement = session.blocks.placement;
        info.runTags = addedElements().map(tagOf);
        info.menuLabel = t.label;
        info.menuDisabled = t.allowed.size === 0;
        info.enabledTypes = {};
        gestures.BLOCK_TYPES.forEach(function (type) {
          info.enabledTypes[type.tag] = t.allowed.has(type.tag);
        });
        info.ceilingRatio = session.size.ratio();
        var steps = session.history.report();
        info.historyDepth = steps.undo;
        info.redoDepth = steps.redo;
        info.historyChars = steps.chars;
      }
      return info;
    }

    // ------------------------------------------------------------------------
    // Typing
    // ------------------------------------------------------------------------

    var blockHandles = [];

    function bindBlock(block) {
      unbindBlock();
      // Typing and pasting ask for the caret's line to be kept in view (fix
      // H2). The scroll itself waits for the next frame, after the change is
      // laid out: see revealCaret. beforeinput too, because the layer cancels
      // it and writes the change itself (Enter, and a paste in Firefox), and a
      // cancelled beforeinput sends no input event.
      blockHandles.push(listeners.on(block, "beforeinput", askReveal, false, LISTENER_GROUP));
      blockHandles.push(listeners.on(block, "input", askReveal, false, LISTENER_GROUP));
      blockHandles.push(listeners.on(block, "paste", askReveal, false, LISTENER_GROUP));
      // beforeinput is the only one of these that can still say no.
      blockHandles.push(listeners.on(block, "beforeinput", onBeforeInput, false, LISTENER_GROUP));
      blockHandles.push(listeners.on(block, "input", onInput, false, LISTENER_GROUP));
      blockHandles.push(listeners.on(block, "paste", onPaste, false, LISTENER_GROUP));
      blockHandles.push(listeners.on(block, "drop", onDrop, false, LISTENER_GROUP));
      blockHandles.push(listeners.on(block, "cut", onCut, false, LISTENER_GROUP));
      blockHandles.push(listeners.on(block, "compositionstart", onCompositionStart, false, LISTENER_GROUP));
      blockHandles.push(listeners.on(block, "compositionend", onCompositionEnd, false, LISTENER_GROUP));
      // Deliberately NO blur handler. A commit is the reviewer leaving the
      // region, not the framework yanking the node: see rule 2 at the top.
    }

    function unbindBlock() {
      blockHandles.forEach(function (handle) {
        handle.off();
      });
      blockHandles = [];
    }

    // Every keystroke, synchronously, before anything else. What a key does to
    // the record's state is edit-session.ts. A long run's keystroke is written
    // on a pause (draft-clock.ts); a block change, and the keystroke that takes
    // a ready record back, write at once.
    function captureTyping(options) {
      if (!isRun()) {
        session.record.key(session.reader.read());
        positionFrame();
        return;
      }
      var isBlockChange = !!(options && options.now);
      var size = noteSize();
      // Near a limit, what a deletion freed counts at once.
      if (isBlockChange && session.size.ratio() >= editRules.CEILING_WARN_RATIO) {
        session.size = editRules.createSizeLimit(measureCommitted);
        noteSize();
      }
      var isSent = session.record.item()[record.FIELD.STATE] === record.STATE.READY;
      session.draft.key(size.bytes, isBlockChange || isSent);
      positionFrame();
    }

    /**
     * Edits a page left as drafts when it died, or lost the review, in the
     * middle of one. The words are all in browser storage, so the page that next
     * holds the review commits them, as leaving would have. Boot calls this once
     * the window holds the review, so a read-only window never writes. The edit
     * open in this page right now is left alone.
     *
     * @returns {Object[]} the records it committed
     */
    function recoverWithdrawn() {
      if (!reviewId) return [];
      return records.all().flatMap(function (item) {
        if (session && session.itemId === item[record.FIELD.ID]) return [];
        var recovered = editRules.recoveredEdit(item);
        if (!recovered) return [];
        records.save(recovered, "committed", { immediate: "ready" });
        return [recovered];
      });
    }

    // ------------------------------------------------------------------------
    // Committing
    // ------------------------------------------------------------------------

    /**
     * Ends the open edit. The session is cleared before anything else happens,
     * so a second call, a blur fired by removing contenteditable, or a stray
     * Escape does nothing. The record is saved before the page is touched, and
     * an edit whose end cannot be saved stays open: its words are nowhere else.
     *
     * Protection lifts last, on the saved record: lifting it runs replay's commit
     * pass, which compares that record against what the page tried to put there
     * meanwhile. Lifted earlier, the pass would read a draft and skip it.
     *
     * @param {{reason?: string}} [options] "navigation" and "teardown" cannot wait
     * @returns {null|Object} the committed record, or null
     */
    function commit(options) {
      if (!session) return null;
      var reason = (options || {}).reason;
      var isLeaving = reason === "navigation" || reason === "teardown";
      var open = session;
      var sitting = open.reader.read();
      if (open.draft) open.draft.cancel();
      session = null;
      var outcome = open.record.commit(sitting, { isLeaving: isLeaving });
      if (outcome.kind === "refused" && !isLeaving) {
        session = open;
        refreshBar();
        return null;
      }
      open.history.endBurst();
      if (open.barRaf && win && win.cancelAnimationFrame) win.cancelAnimationFrame(open.barRaf);
      unbindBlock();
      open.host.restore();
      if (open.mode === MODE.RUN) editRules.takeOutEmpty(open.blocks);
      hidePlaceholder();
      hideFrame();
      if (outcome.kind === "unchanged" && open.wasNew) finder.forget(open.itemId);
      else {
        finder.remember(
          open.itemId,
          open.blocks.anchor(),
          open.blocks.added().flatMap(function (block) {
            return block.element.parentNode ? [block.element] : [];
          })
        );
      }
      records.retry();
      if (outcome.kind === "committed" && open.mode === MODE.RUN) announce(ANNOUNCE.COMMIT);
      protect.release(open.blocks.anchor());
      return outcome.kind === "committed" ? outcome.item : null;
    }

    // ------------------------------------------------------------------------
    // Deleting a block (R27)
    // ------------------------------------------------------------------------

    /**
     * Deletes a block as its own record kind, so it reads as a deletion rather
     * than as an edit to nothing.
     *
     * @param {Element} block
     * @returns {null|Object} the record
     */
    function deleteBlock(block) {
      if (!block && isRun()) {
        // In a run session, Delete block takes the caret's run block out of
        // the run. On the anchor it is today's delete, and only while the run
        // is empty: a deleted anchor has nowhere for the run to go.
        var range = liveRange();
        var unit = caretUnit();
        // A bullet with others beside it: only that bullet goes. The list is
        // one block, so taking the block would take every bullet with it.
        var item = session.blocks.itemToDelete(range && unitAt(range.startContainer) ? range.startContainer : unit);
        if (item) {
          session.history.change();
          editRules.deleteItem(session.at, item);
          noteCaretUnit();
          afterWrite();
          return null;
        }
        var target = session.blocks.blockAt(unit);
        if (target && target !== openBlock()) {
          session.history.change();
          editRules.deleteAdded(session.at, target);
          afterWrite();
          return null;
        }
        if (session.blocks.added().length || session.blocks.isContainer) return null;
      }
      if (!reviewId) return null;
      var el = block || (session ? openBlock() : null);
      if (!el) return null;
      if (session && openBlock() === el) {
        if (session.blocks.added().length || session.blocks.isContainer) return null;
        // Leaving edit state without committing an edit: the deletion IS the
        // record. What waits is saved first, for a delete that is refused.
        if (session.draft) session.draft.flush();
        return takeBack.deleteBlock(el, records.current(session.itemId) || session.record.item());
      }
      return takeBack.deleteBlock(el, itemFor(el));
    }

    // ------------------------------------------------------------------------
    // Formatting (R24, R31): format-words.ts
    // ------------------------------------------------------------------------

    /**
     * Bold or italic, on or off, on the selected words of the open edit.
     *
     * @param {string} command one of gestures.FORMAT_COMMANDS
     * @returns {(Object|null)} {command, applied, intent}, or null with no edit open
     */
    function format(command) {
      if (!session) return null;
      var range = liveRange();
      if (range && !range.collapsed) session.history.change();
      touchSelected();
      // The engine's own events for this command are part of it, not a change of their own.
      session.isFormatting = true;
      var result = editRules.writeFormat(win, caretUnit() || openBlock(), command);
      session.isFormatting = false;
      touchSelected();
      afterWrite();
      return result;
    }

    // ------------------------------------------------------------------------
    // Per-record undo (R28)
    // ------------------------------------------------------------------------

    // Undo, retire, and an answer that comes after the undo: take-back.ts.

    // Close the open session without committing: an undo or a retire is the
    // decision.
    function dropSession() {
      if (!session) return null;
      var open = session;
      session = null;
      open.history.endBurst();
      if (open.draft) open.draft.cancel();
      unbindBlock();
      open.host.restore();
      protect.release(open.blocks.anchor());
      hideFrame();
      hidePlaceholder();
      return open;
    }

    // The outstanding record for this block, if it has one.
    function itemFor(el) {
      var found = reviewId && el ? finder.editOn(el) : null;
      return found ? found.item : null;
    }

    // ------------------------------------------------------------------------
    // The frame: drawn over the page, never on it
    // ------------------------------------------------------------------------

    function surface() {
      if (!doc || !highlights) return null;
      var got = highlights.surface();
      highlights.addSurfaceStyle("editing", FRAME_STYLE);
      return got.root || got.host;
    }

    // ------------------------------------------------------------------------
    // Free writing: edit state with no block open, "+ Write here", and the
    // placeholder (plan Task 2.3)
    // ------------------------------------------------------------------------

    var editState = false;
    var lineNode = null;
    var lineTarget = null;
    var lineRaf = null;
    var linePoint = null;
    // Where the line's block sat when the line was drawn. The line is fixed to
    // the window, so a scroll, a reflow, a replay or a rebuild that moves the
    // block leaves it floating over text (Ken's two leftovers, fix H3). A watch
    // runs only while the line shows and re-places it when the block moves.
    var lineAt = null;
    var lineWatch = null;
    var placeholderNode = null;
    var emptyPageChecked = false;

    /**
     * Cmd-Shift-E with the caret in no block: the same edit state with nothing
     * selected. The bar shows near the top with its hint; the lines show on
     * hover; a click on a block opens that block; Esc, or the rail, leaves.
     */
    function enterEditState() {
      if (session) commit({ reason: "edit state" });
      if (session) return sessionInfo();
      editState = true;
      drawFrame(null);
      positionStateBar();
      refreshBar();
      return sessionInfo();
    }

    function leaveEditState() {
      if (!editState) return false;
      editState = false;
      if (!session) {
        if (barNode) barNode.style.display = "none";
        if (frameRaf && win && win.cancelAnimationFrame) {
          win.cancelAnimationFrame(frameRaf);
          frameRaf = null;
        }
        removeLine();
      }
      return true;
    }

    function positionStateBar() {
      if (!barNode || !win) return;
      var main = doc.querySelector("main") || doc.body;
      var r = main.getBoundingClientRect();
      var left = Math.round(Math.max(8, r.left));
      barNode.style.top = "12px";
      barNode.style.bottom = "auto";
      barNode.style.left = left + "px";
      fitBar(left);
    }

    function isEditOpen() {
      return !!session || editState;
    }

    function lineStyleHost() {
      var host = surface();
      if (!host) return null;
      // A morph can replace the layer's root; a line left in the old one is
      // never drawn again, so a new one is made in the root that is there now.
      if (lineNode && !lineNode.isConnected) lineNode = null;
      if (!lineNode) {
        lineNode = doc.createElement("div");
        lineNode.className = "lahe-insert-line";
        lineNode.setAttribute("role", "button");
        lineNode.setAttribute("aria-label", INSERT_LINE_LABEL);
        markers.markChrome(lineNode);
        var rule = doc.createElement("span");
        rule.className = "lahe-insert-line__rule";
        var text = doc.createElement("span");
        text.className = "lahe-insert-line__label";
        text.textContent = INSERT_LINE_LABEL;
        lineNode.appendChild(rule);
        lineNode.appendChild(text);
        lineNode.addEventListener("mousedown", function (event) {
          event.preventDefault();
        });
        lineNode.addEventListener("click", function (event) {
          event.preventDefault();
          if (lineTarget) openAfter(lineTarget);
        });
        host.appendChild(lineNode);
      }
      return lineNode;
    }

    function hideLine() {
      lineTarget = null;
      lineAt = null;
      stopLineWatch();
      if (lineNode) lineNode.removeAttribute("data-lahe-show");
    }

    // Edit state ended: the line comes out of the layer's root, not just
    // hidden, so nothing of it can stay on screen with no edit open.
    function removeLine() {
      hideLine();
      linePoint = null;
      if (lineRaf && win && win.cancelAnimationFrame) win.cancelAnimationFrame(lineRaf);
      lineRaf = null;
      if (lineNode && lineNode.parentNode) lineNode.parentNode.removeChild(lineNode);
      lineNode = null;
    }

    // Is the line's block still where it was when the line was drawn?
    function lineInPlace() {
      if (!lineTarget || !lineAt || !lineTarget.isConnected) return false;
      var r = lineTarget.getBoundingClientRect();
      return Math.abs(r.bottom - lineAt.bottom) <= 1 && Math.abs(r.left - lineAt.left) <= 1;
    }

    function stopLineWatch() {
      if (lineWatch && win && win.cancelAnimationFrame) win.cancelAnimationFrame(lineWatch);
      lineWatch = null;
    }

    // One check a frame, only while the line shows: edit state gone removes
    // it; its block moved (scroll, typing, replay, rebuild) places it again
    // from the pointer, which hides it when the pointer is no longer in a gap.
    function watchLine() {
      if (lineWatch || !win || !win.requestAnimationFrame) return;
      var tick = function () {
        lineWatch = null;
        if (!isEditOpen()) return removeLine();
        if (!lineTarget) return;
        if (!lineInPlace()) placeLine();
        if (lineTarget) lineWatch = win.requestAnimationFrame(tick);
      };
      lineWatch = win.requestAnimationFrame(tick);
    }

    // The gap under the pointer: between two blocks, or below the last one.
    // Returns the block above it and where to draw the line.
    // `strict` is the click rule: only the gap itself, never the slack over
    // a block's own edge, so a click on a last line's descenders still puts
    // the caret there.
    function gapAt(x, y, strict) {
      var leaves = blocks.leafWalk(doc.body).filter(function (el) {
        return !markers.isInsideOverlay(el) && el.getClientRects().length > 0;
      });
      if (!leaves.length) return null;
      var slack = strict ? 0 : LINE_SLACK;
      for (var i = 0; i < leaves.length; i += 1) {
        var a = leaves[i].getBoundingClientRect();
        var next = leaves[i + 1] ? leaves[i + 1].getBoundingClientRect() : null;
        var inColumn = x >= a.left - 40 && x <= a.right + 40;
        if (!inColumn) continue;
        if (next && next.top >= a.bottom - 1) {
          var inGap = strict ? y > a.bottom && y < next.top : y >= a.bottom - slack && y <= next.top + slack;
          if (inGap) {
            return {
              block: leaves[i],
              y: (a.bottom + next.top) / 2,
              top: a.bottom,
              bottom: next.top,
              left: Math.min(a.left, next.left),
              right: Math.max(a.right, next.right)
            };
          }
        } else if (!next && (strict ? y > a.bottom : y >= a.bottom - slack) && y <= a.bottom + 64) {
          return { block: leaves[i], y: a.bottom + 14, top: a.bottom, bottom: a.bottom + 64, left: a.left, right: a.right };
        }
      }
      return null;
    }

    var LINE_SLACK = 10;
    var LINE_HALF = 14;

    // Is the pointer on the line where it is drawn now? The line stays put
    // while the pointer is on it, even past the gap's own edge, so reaching
    // for it never makes it vanish under the pointer.
    function onShownLine(x, y) {
      if (!lineNode || !lineTarget || lineNode.getAttribute("data-lahe-show") !== "true") return false;
      var r = lineNode.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }

    function onLineMove(event) {
      if (!win) return;
      if (!isEditOpen()) {
        if (lineNode) removeLine();
        return;
      }
      if (markers.isInsideOverlay(event.target)) {
        // On the layer: the rail, the bar, or the line itself. Only the line
        // keeps it; moving onto the rail takes it away.
        if (!onShownLine(event.clientX, event.clientY)) hideLine();
        return;
      }
      linePoint = { x: event.clientX, y: event.clientY };
      if (lineRaf) return;
      var run = function () {
        lineRaf = null;
        placeLine();
      };
      lineRaf = win.requestAnimationFrame ? win.requestAnimationFrame(run) : (run(), null);
    }

    function placeLine() {
      if (!isEditOpen()) return removeLine();
      if (!linePoint) return hideLine();
      if (onShownLine(linePoint.x, linePoint.y) && lineInPlace()) return;
      var gap = gapAt(linePoint.x, linePoint.y);
      if (!gap) return hideLine();
      var node = lineStyleHost();
      if (!node) return;
      var limit = (win.innerWidth || 1024) - railAllowance() - 8;
      var right = Math.min(gap.right, limit);
      lineTarget = gap.block;
      // Below an open frame, the gap's middle can sit on the frame's bottom
      // border (flow walk shot 44). The line then goes just under the frame.
      var y = gap.y;
      var frame = frameRect();
      if (frame && gap.y - LINE_HALF < frame.y + frame.height && gap.y > frame.y) {
        y = frame.y + frame.height + LINE_HALF;
      }
      node.style.top = Math.round(y - LINE_HALF) + "px";
      // The bar can sit in the same gap (below the frame, when there is no
      // room above it). The line then starts just past the bar, so its label
      // is never hidden under it.
      var lineLeft = gap.left;
      if (barNode && barNode.style.display !== "none") {
        var bar = barNode.getBoundingClientRect();
        if (bar.width && bar.top < y + LINE_HALF && bar.bottom > y - LINE_HALF && bar.right + 8 < right - 40) {
          lineLeft = Math.max(lineLeft, bar.right + 8);
        }
      }
      node.style.left = Math.round(lineLeft) + "px";
      node.style.width = Math.max(40, Math.round(right - lineLeft)) + "px";
      var at = gap.block.getBoundingClientRect();
      lineAt = { bottom: at.bottom, left: at.left };
      node.setAttribute("data-lahe-show", "true");
      watchLine();
    }

    // The pointer left the window, the window lost focus, or the rail took
    // focus: the pointer is not in a gap any more.
    function onLineAway(event) {
      if (!lineNode) return;
      if (event && event.type === "mouseout" && event.relatedTarget) return;
      if (event && event.type === "focusin" && !markers.isInsideOverlay(event.target)) return;
      if (isEditOpen()) hideLine();
      else removeLine();
    }

    function lineInfo() {
      if (!lineNode || lineNode.getAttribute("data-lahe-show") !== "true") return null;
      var r = lineNode.getBoundingClientRect();
      return {
        rect: { x: r.x, y: r.y, width: r.width, height: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 },
        label: lineNode.textContent,
        opacity: win.getComputedStyle(lineNode).opacity,
        transition: win.getComputedStyle(lineNode).transitionDuration,
        after: lineTarget ? normalize.normalizeText(lineTarget.textContent || "").slice(0, 80) : null
      };
    }

    /**
     * "+ Write here": commits any open session and opens a new one anchored
     * on the block above, with an empty first paragraph.
     */
    function openAfter(block) {
      hideLine();
      if (session) commit({ reason: "write here" });
      if (session) return null;
      leaveEditState();
      if (!block || !block.isConnected) return null;
      var info = editBlock(block);
      if (!info || !isRun()) return info;
      var holder = session.blocks.blockAt(block) || openBlock();
      session.history.change();
      session.caretUnit = editRules.addParagraphAfter(session.at, holder);
      afterWrite();
      return sessionInfo();
    }

    // The placeholder is drawn in the layer's own root over the empty block,
    // never in the page, and it goes on the first keystroke.
    function updatePlaceholder(unit) {
      var show = !!unit && session.blocks.blockAt(unit) !== openBlock() && !editRules.hasWords(unit);
      if (!show) return hidePlaceholder();
      var host = surface();
      if (!host) return;
      if (!placeholderNode) {
        placeholderNode = doc.createElement("div");
        placeholderNode.className = "lahe-edit-placeholder";
        placeholderNode.setAttribute("aria-hidden", "true");
        placeholderNode.textContent = PLACEHOLDER;
        markers.markChrome(placeholderNode);
        host.appendChild(placeholderNode);
      }
      var r = unit.getBoundingClientRect();
      var cs = win.getComputedStyle(unit);
      placeholderNode.style.top = r.top + "px";
      placeholderNode.style.left = r.left + (parseFloat(cs.paddingLeft) || 0) + "px";
      placeholderNode.style.height = r.height + "px";
      placeholderNode.style.fontSize = cs.fontSize;
      placeholderNode.style.lineHeight = cs.lineHeight;
      placeholderNode.style.fontFamily = cs.fontFamily;
      placeholderNode.style.display = "block";
    }

    function hidePlaceholder() {
      if (placeholderNode) placeholderNode.style.display = "none";
    }

    function placeholderInfo() {
      if (!placeholderNode || placeholderNode.style.display === "none") return null;
      var r = placeholderNode.getBoundingClientRect();
      return { text: placeholderNode.textContent, rect: { x: r.x, y: r.y, width: r.width, height: r.height } };
    }

    // An empty page opens ready to type (PQ1): a session in an empty
    // paragraph at the start of the page's one main (or body), after any
    // leading chrome such as the marked file-name title.
    function hasContent() {
      return blocks.leafWalk(doc.body).some(function (el) {
        if (markers.isInsideOverlay(el)) return false;
        // The rendered front matter is metadata, not something the reviewer wrote.
        return !(el.closest && el.closest("details.frontmatter"));
      });
    }

    function containerOfPage() {
      var mains = doc.getElementsByTagName("main");
      return mains.length === 1 ? mains[0] : doc.body;
    }

    function openEmptyPage() {
      if (!notesReview || !doc || !doc.body || !reviewId || session || hasContent()) return null;
      var outstanding = records.all().some(function (item) {
        // Replayable, not outstanding: a run the agent refused is not on the
        // page, so a notes page whose only run was refused is empty and
        // opens ready to type.
        return item[record.FIELD.PLACEMENT] === record.PLACEMENT.START_OF_CONTAINER && record.isReplayable(item);
      });
      if (outstanding) return null;
      return openAtStart(containerOfPage());
    }

    function openAtStart(container) {
      openRun(container, { placement: record.PLACEMENT.START_OF_CONTAINER });
      session.caretUnit = editRules.addParagraphAfter(session.at, container);
      afterWrite();
      return sessionInfo();
    }

    // Only a notes review opens its empty page ready to type (design call
    // 2, code_reviewer 1). Any other page with no content blocks, such as an
    // app shell still loading, stays in reading state.
    function scheduleEmptyPage() {
      if (!notesReview || emptyPageChecked || !win || !listenerHandles.length) return;
      emptyPageChecked = true;
      win.setTimeout(openEmptyPage, 0);
    }

    /**
     * Says whether this review is a notes review (`lahe write`). The one input
     * the empty-page session reads. Boot passes it as `notes` when it knows at
     * construction, or calls this when the answer arrives later (from the
     * helper). Setting it true on a bound surface runs the empty-page check.
     */
    function setNotes(flag) {
      notesReview = flag === true;
      scheduleEmptyPage();
      return notesReview;
    }

    function drawFrame(block) {
      var host = surface();
      if (!host) return null;
      if (!frameNode) {
        frameNode = doc.createElement("div");
        frameNode.className = FRAME_CLASS;
        markers.markChrome(frameNode);
        host.appendChild(frameNode);
      }
      if (!barNode) {
        barNode = buildBar();
        host.appendChild(barNode);
      }
      frameNode.style.display = block ? "block" : "none";
      barNode.style.display = "flex";
      barNode.setAttribute("data-lahe-edit-state", block ? "block" : "none");
      refreshBar();
      positionFrame();
      watchFrame();
      return frameNode;
    }

    var barParts = null;
    var menuOpen = false;
    var menuSavedRange = null;

    function buildBar() {
      var bar = doc.createElement("div");
      bar.className = BAR_CLASS;
      markers.markChrome(bar);
      barParts = {};

      var label = doc.createElement("span");
      label.className = "lahe-edit-bar__label";
      label.textContent = LABEL_EDITING;
      bar.appendChild(label);

      var firstSep = separator();
      bar.appendChild(firstSep);

      // The block-type menu, before B and I (wireframe direction A). Built from
      // the rail's "More actions" menu: role=menu, aria-haspopup,
      // aria-expanded, arrow keys, and focus returned on close.
      var wrap = doc.createElement("span");
      wrap.className = "lahe-edit-bar__typewrap";
      var typeBtn = doc.createElement("button");
      typeBtn.type = "button";
      typeBtn.className = "lahe-edit-bar__btn lahe-edit-bar__type";
      typeBtn.setAttribute("data-lahe-command", "block-type");
      typeBtn.setAttribute("aria-haspopup", "menu");
      typeBtn.setAttribute("aria-expanded", "false");
      typeBtn.textContent = "Paragraph";
      var menu = doc.createElement("div");
      menu.className = "lahe-edit-bar__menu";
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-label", "Block type");
      menu.hidden = true;
      var rows = gestures.BLOCK_TYPES.map(function (t) {
        var row = doc.createElement("button");
        row.type = "button";
        row.className = "lahe-edit-bar__row";
        row.setAttribute("role", "menuitem");
        row.setAttribute("data-lahe-type", t.tag);
        row.tabIndex = -1;
        var name = doc.createElement("span");
        name.className = "lahe-edit-bar__rowname";
        name.textContent = t.label;
        var chord = doc.createElement("span");
        chord.className = "lahe-edit-bar__rowkey";
        chord.textContent = gestures.chordLabelFor(t.tag, platform());
        var md = doc.createElement("span");
        md.className = "lahe-edit-bar__rowmd";
        md.textContent = t.shortcuts.length > 0 ? t.shortcuts[0].trim() : "";
        row.appendChild(name);
        row.appendChild(chord);
        row.appendChild(md);
        row.addEventListener("click", function () {
          if (row.getAttribute("aria-disabled") === "true") return;
          closeMenu(true);
          setBlockType(t.tag);
        });
        menu.appendChild(row);
        return row;
      });
      typeBtn.addEventListener("click", function () {
        if (menuOpen) closeMenu(true);
        else openMenu(0);
      });
      typeBtn.addEventListener("keydown", function (event) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openMenu(event.key === "ArrowUp" ? rows.length - 1 : 0);
        } else if (event.key === "Escape" || (event.key === "Tab" && event.shiftKey)) {
          event.preventDefault();
          returnFocusToCaret();
        }
      });
      menu.addEventListener("keydown", onMenuKey);
      wrap.appendChild(typeBtn);
      wrap.appendChild(menu);
      bar.appendChild(wrap);
      var typeSep = separator();
      bar.appendChild(typeSep);

      var formatButtons = [];
      gestures.FORMAT_COMMANDS.forEach(function (command) {
        var button = doc.createElement("button");
        button.type = "button";
        button.className = "lahe-edit-bar__btn";
        button.setAttribute("data-lahe-command", command);
        button.textContent = command === "bold" ? "B" : "I";
        button.setAttribute("aria-label", command === "bold" ? "Bold" : "Italic");
        button.addEventListener("click", function () {
          format(command);
        });
        bar.appendChild(button);
        formatButtons.push(button);
      });

      var remove = doc.createElement("button");
      remove.type = "button";
      remove.className = "lahe-edit-bar__btn";
      remove.setAttribute("data-lahe-command", "delete");
      remove.textContent = DELETE_BLOCK_LABEL;
      remove.addEventListener("click", function () {
        deleteBlock(null);
      });
      bar.appendChild(remove);

      var lastSep = separator();
      bar.appendChild(lastSep);

      var hint = doc.createElement("span");
      hint.className = "lahe-edit-bar__hint";
      hint.textContent = HINT_FINISH;
      bar.appendChild(hint);

      // Pressing a button must not take focus out of the block: the caret is
      // what execCommand applies to, and a bar that stole it would format
      // nothing and look broken.
      bar.addEventListener("mousedown", function (event) {
        event.preventDefault();
      });
      barParts = {
        typeWrap: wrap,
        typeBtn: typeBtn,
        typeSep: typeSep,
        menu: menu,
        rows: rows,
        formatButtons: formatButtons,
        remove: remove,
        hint: hint,
        firstSep: firstSep,
        lastSep: lastSep
      };
      return bar;
    }

    function separator() {
      var sep = doc.createElement("span");
      sep.className = "lahe-edit-bar__sep";
      return sep;
    }

    function show(el, on) {
      if (el) el.style.display = on ? "" : "none";
    }

    /** Brings the bar's words and controls in line with the session. */
    function refreshBar() {
      if (!barNode || !barParts) return;
      var run = isRun();
      var noBlock = !!editState && !session;
      show(barParts.typeWrap, run);
      show(barParts.typeSep, run);
      barParts.formatButtons.forEach(function (b) {
        show(b, !noBlock);
      });
      show(barParts.remove, !noBlock);
      show(barParts.firstSep, !noBlock);
      barNode.setAttribute("data-lahe-edit-state", noBlock ? "none" : "block");
      var hintText = noBlock ? HINT_EDIT_STATE : HINT_FINISH;
      var notice = false;
      var oneItem = false;
      if (run) {
        var t = typeState();
        var isOther = t.allowed.size === 0;
        barParts.typeBtn.textContent = t.label;
        barParts.typeBtn.disabled = isOther;
        barParts.typeBtn.setAttribute("aria-disabled", isOther ? "true" : "false");
        barParts.rows.forEach(function (row) {
          var tag = row.getAttribute("data-lahe-type");
          row.setAttribute("aria-disabled", t.allowed.has(tag) ? "false" : "true");
          row.setAttribute("aria-checked", tag === t.tag ? "true" : "false");
        });
        var ratio = session.size.ratio();
        if (session.ceilingRefused || ratio >= 1) {
          hintText = CEILING_FULL;
          notice = true;
        } else if (ratio >= editRules.CEILING_WARN_RATIO) {
          hintText = CEILING_WARN;
          notice = true;
        }
        var range = liveRange();
        var unit = range ? unitAt(range.startContainer) : null;
        var inAnchor = unit && session.blocks.blockAt(unit) === openBlock();
        oneItem = !!session.blocks.itemToDelete(range ? range.startContainer : null);
        barParts.remove.disabled = !!inAnchor && session.blocks.added().length > 0 && !oneItem;
        updatePlaceholder(unit);
      }
      // Outside a run session Delete always takes the whole block.
      var removeLabel = oneItem ? DELETE_ITEM_LABEL : DELETE_BLOCK_LABEL;
      if (barParts.remove.textContent !== removeLabel) barParts.remove.textContent = removeLabel;
      if (barParts.hint.textContent !== hintText) barParts.hint.textContent = hintText;
      barParts.hint.setAttribute("data-lahe-notice", notice ? "true" : "false");
      barParts.hint.setAttribute("role", notice ? "status" : "presentation");
    }

    function openMenu(index) {
      if (!barParts || menuOpen || barParts.typeBtn.disabled) return false;
      var range = liveRange();
      if (range && inSession(range.startContainer)) menuSavedRange = range.cloneRange();
      menuOpen = true;
      barParts.menu.hidden = false;
      barParts.typeBtn.setAttribute("aria-expanded", "true");
      // Opens upward when there is no room below the bar.
      barParts.menu.classList.remove("lahe-edit-bar__menu--up");
      var bar = barNode.getBoundingClientRect();
      var menuHeight = barParts.menu.getBoundingClientRect().height;
      if (win && bar.bottom + menuHeight + 8 > (win.innerHeight || 768)) barParts.menu.classList.add("lahe-edit-bar__menu--up");
      focusRow(index || 0);
      return true;
    }

    function focusRow(index) {
      var rows = barParts.rows;
      var n = rows.length;
      var next = ((index % n) + n) % n;
      rows[next].focus();
      return next;
    }

    function closeMenu(returnFocus) {
      if (!menuOpen) return false;
      menuOpen = false;
      barParts.menu.hidden = true;
      barParts.typeBtn.setAttribute("aria-expanded", "false");
      if (returnFocus) returnFocusToCaret();
      return true;
    }

    // Focus back where the reviewer was typing: the host, with the caret the
    // menu opened on.
    function returnFocusToCaret() {
      if (!session || !isRun()) return false;
      var host = session.host.element;
      if (host && typeof host.focus === "function") {
        try {
          host.focus({ preventScroll: true });
        } catch (err) {
          host.focus();
        }
      }
      if (menuSavedRange && inSession(menuSavedRange.startContainer)) {
        var sel = win.getSelection();
        sel.removeAllRanges();
        sel.addRange(menuSavedRange);
      }
      return true;
    }

    function focusMenuButton() {
      if (!barParts || barParts.typeBtn.disabled) return false;
      var range = liveRange();
      if (range && inSession(range.startContainer)) menuSavedRange = range.cloneRange();
      barParts.typeBtn.focus();
      return true;
    }

    function onMenuKey(event) {
      var root = barParts.menu.getRootNode();
      var index = barParts.rows.indexOf(root.activeElement);
      var got = gestures.gestureFor({ type: "keydown", key: event.key, blockMenuOpen: true, editing: true });
      if (got.gesture === gestures.GESTURE.CLOSE_MENU) {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        focusRow(index + 1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        focusRow(index - 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        focusRow(0);
      } else if (event.key === "End") {
        event.preventDefault();
        focusRow(barParts.rows.length - 1);
      } else if (event.key === "Tab") {
        closeMenu(false);
      }
    }

    // The blocks the frame wraps, in document order: every block the sitting
    // created or changed, plus the caret's block. An untouched anchor stays
    // outside it.
    function framedElements() {
      if (!session) return [];
      var added = addedElements();
      if (session.blocks.isContainer) return added;
      var range = liveRange();
      var isFramed = !added.length || (!!range && session.blocks.blockAt(range.startContainer) === openBlock()) || isAnchorChanged();
      return isFramed ? [openBlock()].concat(added) : added;
    }

    function isAnchorChanged() {
      var sitting = session.reader.read();
      return sitting.anchorTagAfter !== null || sitting.anchor.html !== session.openedAnchorHtml;
    }

    // The box round the framed blocks. The ones between the first and the last
    // move with them, so while the list stays the same only its ends and the
    // caret's block are measured: an edit can hold hundreds.
    function unionRect(list) {
      if (!list.length) return null;
      var first = list[0].getBoundingClientRect();
      var last = list[list.length - 1].getBoundingClientRect();
      if (!session.extent || !extentStands(session.extent, list, first, last)) session.extent = measureExtent(list, first, last);
      var kept = session.extent;
      if (!kept.isStacked) return kept;
      var range = liveRange();
      var typedIn = range ? session.blocks.blockAt(range.startContainer) : null;
      var own = typedIn ? typedIn.getBoundingClientRect() : first;
      return { top: first.top, bottom: last.bottom, left: Math.min(kept.left, own.left), right: Math.max(kept.right, own.right) };
    }

    function extentStands(kept, list, first, last) {
      if (!kept.isStacked || kept.list.length !== list.length) return false;
      if (kept.first.left !== first.left || kept.first.right !== first.right) return false;
      if (kept.last.left !== last.left || kept.last.right !== last.right) return false;
      return kept.list.every(function (el, i) {
        return el === list[i];
      });
    }

    // Blocks in columns do not stand one under the other, and are measured each time.
    function measureExtent(list, first, last) {
      var boxes = [first, last].concat(
        list.slice(1, -1).map(function (el) {
          return el.getBoundingClientRect();
        })
      );
      var box = { list: list, first: first, last: last, top: Infinity, left: Infinity, right: -Infinity, bottom: -Infinity };
      boxes.forEach(function (each) {
        box.top = Math.min(box.top, each.top);
        box.left = Math.min(box.left, each.left);
        box.right = Math.max(box.right, each.right);
        box.bottom = Math.max(box.bottom, each.bottom);
      });
      box.isStacked = box.top === first.top && box.bottom === last.bottom;
      return box;
    }

    function positionFrame() {
      if (!barNode || !win) return null;
      if (!session) {
        if (editState) positionStateBar();
        return frameNode;
      }
      if (!frameNode) return null;
      keepRoom();
      if (revealPending) {
        revealPending = false;
        revealCaret();
      }
      var framed = framedElements();
      var rect = unionRect(framed) || openBlock().getBoundingClientRect();
      var pad = 6;
      frameNode.style.top = rect.top - pad + "px";
      frameNode.style.left = rect.left - pad + "px";
      frameNode.style.width = rect.right - rect.left + pad * 2 + "px";
      frameNode.style.height = rect.bottom - rect.top + pad * 2 + "px";

      // WHERE THE BAR GOES (flow walk, design problem 1). It used to sit over
      // whatever was above the frame: the line before the anchor, a heading,
      // the byline, which is exactly the sentence a writer reads back while
      // continuing it. Now it goes in the page's own gap above the frame when
      // the gap is tall enough for it, and below the frame when it is not.
      // When above, it is pinned by its BOTTOM edge, so a height read as zero
      // on the first frame in some engines cannot make it jump.
      var viewport = win.innerHeight || 768;
      var barHeight = barNode.getBoundingClientRect().height || BAR_ROOM;
      var frameTop = rect.top - pad;
      var frameBottom = rect.bottom + pad;
      var above = contentBottomAbove(framed, frameTop);
      var ceiling = Math.max(0, above === null ? 0 : above);
      var room = frameTop - ceiling;
      var left = Math.round(Math.max(8, rect.left - pad));
      barNode.style.left = left + "px";
      if (room >= barHeight + BAR_GAP * 2) {
        barNode.style.bottom = Math.round(viewport - (frameTop - BAR_GAP)) + "px";
        barNode.style.top = "auto";
        barNode.setAttribute("data-lahe-bar-side", "above");
      } else {
        // Below the frame. When the space under it is empty (the end of the
        // page, or a tall gap), the bar leaves the first line of that space to
        // "+ Write here", so writing one more block below is still in reach.
        var below = contentTopBelow(framed, frameBottom);
        var spaceBelow = below === null ? Infinity : below - frameBottom;
        var skip = spaceBelow >= LINE_HALF * 2 + barHeight + BAR_GAP * 3 ? LINE_HALF * 2 + BAR_GAP : 0;
        var barTop = Math.max(0, Math.min(frameBottom + BAR_GAP + skip, viewport - barHeight - BAR_GAP));
        // THE BAR NEVER COVERS THE LINE BEING TYPED (fix H2). When the frame
        // runs past the bottom of the window, the bar is pinned to the
        // window's bottom edge, which is where the caret's line goes after an
        // Enter. revealCaret scrolls that line above the bar while typing; if
        // the writer has scrolled it under the bar by hand, the bar moves to
        // the top of the window instead, or just under the line when the line
        // is at the top.
        var line = caretLineRect();
        if (line && line.top < barTop + barHeight + BAR_GAP && line.bottom + BAR_GAP > barTop) {
          barTop = line.top >= barHeight + BAR_GAP * 3 ? BAR_GAP : line.bottom + BAR_GAP;
        }
        barNode.style.top = Math.round(barTop) + "px";
        barNode.style.bottom = "auto";
        barNode.setAttribute("data-lahe-bar-side", "below");
      }
      fitBar(left);
      return frameNode;
    }

    // ---- Room at the bottom, and the caret kept in view (fix H2) ---------------
    //
    // Ken, on a real notes page: at the bottom he could not scroll, the line
    // Enter made went below the window, and the bar sat over it. So while a
    // session is open the page gets blank room after its end (highlight.js's
    // setPageRoom, a rule in the one page stylesheet, never a node), every key,
    // input and paste scrolls the caret's line up above the bar when it would
    // fall under it, and the bar moves off that line (positionFrame).
    //
    // When the session ends the room is not taken away at once: that would
    // pull the page up under a writer sitting at its end. It shrinks to what
    // the current scroll position still needs, and goes on shrinking as the
    // writer scrolls up, until none is left.

    // The room, as a share of the window's height.
    var ROOM_SHARE = 0.45;
    // How far above the bar the caret's line is kept.
    var REVEAL_MARGIN = 24;

    var revealPending = false;
    var roomRelease = null;

    function askReveal() {
      if (session) revealPending = true;
    }

    function canRoom() {
      return !!(win && doc && highlights && typeof highlights.setPageRoom === "function");
    }

    function keepRoom() {
      if (!canRoom()) return;
      stopRoomRelease();
      var viewport = win.innerHeight || 768;
      var want = Math.round(Math.max(viewport * ROOM_SHARE, BAR_ROOM + BAR_GAP * 2 + REVEAL_MARGIN * 3));
      if (highlights.pageRoom() !== want) highlights.setPageRoom(want);
    }

    // The room the current scroll position still needs: how far the bottom of
    // the window reaches past the page's own end.
    function roomStillNeeded() {
      var el = doc.scrollingElement || doc.documentElement;
      var room = highlights.pageRoom();
      var natural = el.scrollHeight - room;
      var reach = (win.scrollY || win.pageYOffset || 0) + (win.innerHeight || el.clientHeight);
      return Math.max(0, Math.min(room, Math.ceil(reach - natural)));
    }

    function releaseRoom() {
      if (!canRoom() || !highlights.pageRoom()) return;
      var shrink = function () {
        var need = roomStillNeeded();
        if (need !== highlights.pageRoom()) highlights.setPageRoom(need);
        if (!need) stopRoomRelease();
      };
      shrink();
      if (!highlights.pageRoom() || roomRelease) return;
      roomRelease = listeners.on(win, "scroll", shrink, { passive: true }, LISTENER_GROUP);
    }

    function stopRoomRelease() {
      if (roomRelease) roomRelease.off();
      roomRelease = null;
    }

    function dropRoom() {
      stopRoomRelease();
      if (canRoom() && highlights.pageRoom()) highlights.setPageRoom(0);
    }

    // The caret's line on screen: the text box at the caret, or, on an empty
    // line (a fresh paragraph holding only a <br>), the block the caret is in.
    function caretLineRect() {
      if (!session || !win) return null;
      var range = liveRange();
      if (!range || !inSession(range.startContainer)) return null;
      var rects = range.getClientRects();
      for (var i = rects.length - 1; i >= 0; i -= 1) {
        if (rects[i].height) return { top: rects[i].top, bottom: rects[i].bottom };
      }
      var node = range.startContainer;
      if (node.nodeType === 1 && node.childNodes[range.startOffset] && node.childNodes[range.startOffset].nodeType === 1) {
        node = node.childNodes[range.startOffset];
      }
      var el = node.nodeType === 1 ? node : node.parentElement;
      while (el && el !== doc.body && typeof win.getComputedStyle === "function" && /^inline/.test(win.getComputedStyle(el).display)) {
        el = el.parentElement;
      }
      if (!el || typeof el.getBoundingClientRect !== "function") return null;
      var r = el.getBoundingClientRect();
      if (!r.height && !r.width) return null;
      return { top: r.top, bottom: r.bottom };
    }

    // Scrolls the caret's line up above the bar, with a margin, when it sits
    // below that point; and down into the window when it is above the top.
    function revealCaret() {
      var line = caretLineRect();
      if (!line) return;
      var viewport = win.innerHeight || 768;
      var barHeight = (barNode && barNode.getBoundingClientRect().height) || BAR_ROOM;
      var limit = viewport - barHeight - BAR_GAP * 2 - REVEAL_MARGIN;
      var by = 0;
      if (line.bottom > limit) by = line.bottom - limit;
      else if (line.top < 0) by = line.top - REVEAL_MARGIN;
      if (!by) return;
      var x = win.scrollX || win.pageXOffset || 0;
      var y = (win.scrollY || win.pageYOffset || 0) + by;
      try {
        win.scrollTo({ left: x, top: y, behavior: "instant" });
      } catch (err) {
        win.scrollTo(x, y);
      }
    }

    // The bar's height before it has been laid out, and the space it keeps
    // from the frame and from the text above it.
    var BAR_ROOM = 40;
    var BAR_GAP = 4;

    // The bottom of the nearest page text above `top`, outside the frame, or
    // null when there is none. It reads the lines themselves (text node
    // rects), walking back from the first framed block, so a page's margins
    // and padding count as gap and its words never do.
    function contentBottomAbove(list, top) {
      if (!doc || !doc.body || !list.length) return null;
      var first = list[0];
      var walker = doc.createTreeWalker(doc.body, 4, null);
      walker.currentNode = first;
      var looked = 0;
      for (var n = walker.previousNode(); n && looked < 200; n = walker.previousNode()) {
        looked += 1;
        if (!/\S/.test(n.nodeValue || "")) continue;
        var parent = n.parentElement;
        if (!parent || markers.isInsideOverlay(parent)) continue;
        var r = doc.createRange();
        r.selectNodeContents(n);
        var rects = r.getClientRects();
        var best = null;
        for (var k = 0; k < rects.length; k += 1) {
          var box = rects[k];
          if (!box.width && !box.height) continue;
          if (box.bottom <= top + 1 && (best === null || box.bottom > best)) best = box.bottom;
        }
        if (best !== null) return best;
      }
      return null;
    }

    // The top of the nearest page text below `bottom`, after the frame, or
    // null when there is none.
    function contentTopBelow(list, bottom) {
      if (!doc || !doc.body || !list.length) return null;
      var last = list[list.length - 1];
      var walker = doc.createTreeWalker(doc.body, 4, null);
      walker.currentNode = last;
      var looked = 0;
      for (var n = walker.nextNode(); n && looked < 200; n = walker.nextNode()) {
        if (last.contains(n)) continue;
        looked += 1;
        if (!/\S/.test(n.nodeValue || "")) continue;
        var parent = n.parentElement;
        if (!parent || markers.isInsideOverlay(parent)) continue;
        var r = doc.createRange();
        r.selectNodeContents(n);
        var rects = r.getClientRects();
        var best = null;
        for (var k = 0; k < rects.length; k += 1) {
          var box = rects[k];
          if (!box.width && !box.height) continue;
          if (box.top >= bottom - 1 && (best === null || box.top < best)) best = box.top;
        }
        if (best !== null) return best;
      }
      return null;
    }

    // On a narrow window the bar drops its hint first.
    function fitBar(left) {
      if (!barParts || !win) return;
      var room = (win.innerWidth || 1024) - left - 8 - railAllowance();
      barParts.hint.style.display = "";
      barParts.lastSep.style.display = "";
      if (barNode.getBoundingClientRect().width > room && barParts.hint.getAttribute("data-lahe-notice") !== "true") {
        barParts.hint.style.display = "none";
        barParts.lastSep.style.display = "none";
      }
    }

    function railAllowance() {
      if (!doc || !win || typeof win.getComputedStyle !== "function") return 0;
      var host = doc.getElementById(highlightModule.SURFACE_ID);
      if (!host) return 0;
      var px = parseFloat(win.getComputedStyle(host).getPropertyValue(highlightModule.RAIL_ALLOWANCE_PROP));
      return isFinite(px) && px > 0 ? px : 0;
    }

    function watchFrame() {
      if (frameRaf || !win) return;
      var tick = function () {
        if (!session && !editState) {
          frameRaf = null;
          return;
        }
        positionFrame();
        frameRaf = win.requestAnimationFrame ? win.requestAnimationFrame(tick) : null;
      };
      frameRaf = win.requestAnimationFrame ? win.requestAnimationFrame(tick) : null;
    }

    function hideFrame() {
      revealPending = false;
      // Every way a session closes comes through here. With no edit open after
      // it, the "+ Write here" line goes too (fix H3: it stayed on screen after
      // Esc with the pointer resting in a gap).
      if (!isEditOpen()) removeLine();
      releaseRoom();
      if (menuOpen) closeMenu(false);
      if (frameNode) frameNode.style.display = "none";
      if (barNode && !editState) barNode.style.display = "none";
      if (frameRaf && win && win.cancelAnimationFrame && !editState) {
        win.cancelAnimationFrame(frameRaf);
        frameRaf = null;
      }
      return true;
    }

    function frameRect() {
      if (!frameNode || frameNode.style.display === "none") return null;
      var r = frameNode.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }

    function frameLabel() {
      if (!barNode || barNode.style.display === "none") return null;
      return barNode.textContent;
    }

    // What the bar shows, for a spec: a closed root cannot be queried.
    function barInfo() {
      if (!barNode || barNode.style.display === "none" || !barParts) return null;
      var r = barNode.getBoundingClientRect();
      var root = barNode.getRootNode();
      var active = root && root.activeElement ? root.activeElement : null;
      return {
        rect: { x: r.x, y: r.y, width: r.width, height: r.height },
        label: barNode.querySelector(".lahe-edit-bar__label").textContent,
        hint: barParts.hint.style.display === "none" ? null : barParts.hint.textContent,
        notice: barParts.hint.getAttribute("data-lahe-notice") === "true",
        typeVisible: barParts.typeWrap.style.display !== "none",
        typeLabel: barParts.typeBtn.textContent,
        typeDisabled: barParts.typeBtn.disabled,
        formatVisible: barParts.formatButtons[0].style.display !== "none",
        deleteVisible: barParts.remove.style.display !== "none",
        menuOpen: menuOpen,
        menuUp: barParts.menu.classList.contains("lahe-edit-bar__menu--up"),
        menuRect: menuOpen ? rectOf(barParts.menu) : null,
        typeRect: rectOf(barParts.typeBtn),
        focused: active === barParts.typeBtn ? "type" : barParts.rows.indexOf(active) !== -1 ? "row:" + barParts.rows[barParts.rows.indexOf(active)].getAttribute("data-lahe-type") : null,
        rows: barParts.rows.map(function (row) {
          return {
            tag: row.getAttribute("data-lahe-type"),
            label: row.querySelector(".lahe-edit-bar__rowname").textContent,
            chord: row.querySelector(".lahe-edit-bar__rowkey").textContent,
            markdown: row.querySelector(".lahe-edit-bar__rowmd").textContent,
            disabled: row.getAttribute("aria-disabled") === "true",
            rect: menuOpen ? rectOf(row) : null
          };
        })
      };
    }

    function rectOf(el) {
      var r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 };
    }

    function buttonNode(name) {
      if (!barNode) return null;
      return barNode.querySelector('[data-lahe-command="' + String(name) + '"]');
    }

    // ------------------------------------------------------------------------
    // Replay
    // ------------------------------------------------------------------------

    function scheduleReplay(reason) {
      var replay = typeof replayRef === "function" ? replayRef() : replayRef;
      if (!replay || typeof replay.schedule !== "function") return false;
      // After the write epoch closes, which is a microtask away: a pass
      // scheduled while the epoch is open is swallowed by design.
      var run = function () {
        replay.schedule(reason);
      };
      if (typeof queueMicrotask === "function") queueMicrotask(run);
      else Promise.resolve().then(run);
      return true;
    }

    // ------------------------------------------------------------------------
    // Wiring the gestures
    // ------------------------------------------------------------------------
    //
    // Every decision comes from the pure table in shared/gestures.js. This
    // function's only job is to describe the world to it and then do what it
    // says.

    function bind(input) {
      var src = input || {};
      var target = src.document || doc;
      if (!target) return { bound: false, reason: "no document" };
      if (src.page) setPage(src.page);
      unbind();

      listenerHandles.push(listeners.on(target, "keydown", onKeydown, true, LISTENER_GROUP));
      listenerHandles.push(listeners.on(target, "click", onClick, true, LISTENER_GROUP));
      // Pointerdown, in capture, so a click that lands on the rail (or on
      // anything that stops the click from propagating) still commits the open
      // edit. mousedown as well, because a synthetic click in a test and an
      // engine without pointer events both still produce one; commit() is
      // idempotent, so the pair costs nothing.
      listenerHandles.push(listeners.on(target, "pointerdown", onPointerDown, true, LISTENER_GROUP));
      listenerHandles.push(listeners.on(target, "mousedown", onPointerDown, true, LISTENER_GROUP));
      // Free writing: an arrow out of the session ends it, the caret's block
      // drives the menu, and the pointer over a gap shows "+ Write here".
      listenerHandles.push(listeners.on(target, "keyup", onRunKeyup, true, LISTENER_GROUP));
      listenerHandles.push(listeners.on(target, "selectionchange", onRunSelectionChange, true, LISTENER_GROUP));
      listenerHandles.push(listeners.on(target, "mousemove", onLineMove, true, LISTENER_GROUP));
      listenerHandles.push(listeners.on(target, "mouseout", onLineAway, true, LISTENER_GROUP));
      listenerHandles.push(listeners.on(target, "focusin", onLineAway, true, LISTENER_GROUP));

      if (win) {
        // The window losing focus is the reviewer leaving too.
        listenerHandles.push(listeners.on(win, "blur", onWindowBlur, false, LISTENER_GROUP));
      }

      if (win) {
        // Navigation cannot be a losing move (R1). Both events are bound
        // because engines disagree about which one fires on which navigation,
        // and commit() is idempotent so the second one is free.
        listenerHandles.push(listeners.on(win, "pagehide", onUnload, false, LISTENER_GROUP));
        listenerHandles.push(listeners.on(win, "beforeunload", onUnload, false, LISTENER_GROUP));
      }
      // A remount de-registers this whole group before it calls back in here,
      // and the open block's own input handlers are in that group. Without this
      // line the reviewer's block is still contenteditable and still on screen
      // after a morph, and every keystroke into it is recorded nowhere.
      if (session) bindBlock(session.host.element);
      records.retry();
      scheduleEmptyPage();
      return { bound: true, listeners: listenerHandles.length };
    }

    function unbind() {
      listenerHandles.forEach(function (handle) {
        handle.off();
      });
      listenerHandles = [];
    }

    /**
     * Did this press land on a scrollbar rather than on content?
     *
     * A scrollbar drag fires pointerdown and no click, so the commit-outside
     * rule read the reviewer scrolling as the reviewer leaving and stripped
     * contenteditable out from under their pointer (review, 2026-08-17).
     *
     * This function only MEASURES. gestures.isScrollbarPress decides, so the
     * rule is unit-testable with no browser, the way every other gesture rule
     * is. Two measurements, because a page has two kinds of scrollbar: the
     * root's, which sits outside the document element with the viewport as its
     * outer edge, and an element's own, which sits in the gutter between its
     * content box and its border box.
     *
     * @param {Object} event a pointerdown or mousedown
     * @returns {boolean}
     */
    function pressedOnScrollbar(event) {
      var node = event.target;
      if (!node || node.nodeType !== 1) return false;
      if (typeof event.clientX !== "number" || typeof event.clientY !== "number") return false;

      var docEl = doc && doc.documentElement ? doc.documentElement : null;
      if (docEl && win && (node === docEl || node === doc.body)) {
        var onRootBar = gestures.isScrollbarPress({
          x: event.clientX,
          y: event.clientY,
          contentWidth: docEl.clientWidth,
          contentHeight: docEl.clientHeight,
          boxWidth: win.innerWidth || docEl.clientWidth,
          boxHeight: win.innerHeight || docEl.clientHeight
        });
        if (onRootBar) return true;
      }

      if (typeof node.getBoundingClientRect !== "function") return false;
      var rect = node.getBoundingClientRect();
      return gestures.isScrollbarPress({
        x: event.clientX - rect.left - (node.clientLeft || 0),
        y: event.clientY - rect.top - (node.clientTop || 0),
        contentWidth: node.clientWidth,
        contentHeight: node.clientHeight,
        boxWidth: rect.width,
        boxHeight: rect.height
      });
    }

    function describe(event) {
      return {
        type: event.type,
        // Which mouse button, and whether the press was on a scrollbar. Both
        // exist for the commit-outside rule: only a primary press on content is
        // the reviewer leaving the block.
        button: typeof event.button === "number" ? event.button : undefined,
        onScrollbar:
          event.type === "pointerdown" || event.type === "mousedown" ? pressedOnScrollbar(event) : false,
        key: event.key,
        metaKey: event.metaKey === true,
        ctrlKey: event.ctrlKey === true,
        shiftKey: event.shiftKey === true,
        hasSelection: selection.hasSelection(),
        inOverlay: markers.isInsideOverlay(event.target),
        pickMode: false,
        editing: !!session,
        editState: !!editState && !session,
        blockMenuOpen: menuOpen,
        inBlock: event.type === "keydown" && !session ? caretInBlock() : undefined,
        inEditedBlock: inSession(event.target)
      };
    }

    // Is the caret in a block Cmd-Shift-E can open? No caret, or a caret
    // sitting straight in body or main, is "in no block".
    // The reviewer's last caret on the page itself, so a chord pressed while
    // the rail holds focus can put it back (flow walk, design problem 8).
    var lastPageCaret = null;
    function notePageCaret() {
      var range = liveRange();
      if (!range) return;
      var node = range.startContainer;
      var el = node && node.nodeType === 1 ? node : node && node.parentElement;
      if (!el || !el.isConnected || markers.isInsideOverlay(el)) return;
      if (!doc.body || !doc.body.contains(el)) return;
      lastPageCaret = range.cloneRange();
    }

    /**
     * Cmd-Shift-E pressed while the rail holds focus. Before this the chord
     * and the typing after it both went nowhere until the writer clicked the
     * page, and writers move between the rail and the page all the time. The
     * focus comes back to the page, the last caret there is put back, and the
     * chord then does what it does on the page.
     *
     * @returns {boolean} true when the chord was handled
     */
    function chordFromRail(event) {
      var got = gestures.gestureFor(describe(event));
      if (got.gesture !== gestures.GESTURE.EDIT_BLOCK && got.gesture !== gestures.GESTURE.ENTER_EDIT_STATE) return false;
      if (railTextFocus && railTextFocus()) return false;
      if (typeof event.preventDefault === "function") event.preventDefault();
      var active = doc.activeElement;
      if (active && markers.isInsideOverlay(active) && typeof active.blur === "function") active.blur();
      if (lastPageCaret && lastPageCaret.startContainer.isConnected && win) {
        var sel = win.getSelection();
        sel.removeAllRanges();
        sel.addRange(lastPageCaret.cloneRange());
      }
      if (session) {
        // An edit is already open: the chord goes back into it.
        session.host.element.focus({ preventScroll: true });
        return true;
      }
      if (caretInBlock()) {
        leaveEditState();
        editBlockAtCaret();
      } else {
        enterEditState();
      }
      return true;
    }

    function caretInBlock() {
      var el = selection.caretContainer();
      if (!el || markers.isInsideOverlay(el)) return false;
      return !!selection.blockFor(el);
    }

    function onKeydown(event) {
      // An input method's key is its own: Escape closes its list of words, and
      // Enter takes one. WebKit says 229 for the key that ended the word.
      if (editRules.isInputMethodKey(event)) return;
      if (markers.isInsideOverlay(event.target)) {
        chordFromRail(event);
        return;
      }
      // Parked for onBeforeInput, which fires next and cannot see the modifiers
      // that produced it. Every key, not only Enter, so a stale Shift from an
      // earlier press cannot turn a later paragraph break into a line break.
      if (session) session.lastKey = { key: event.key, shiftKey: event.shiftKey === true };
      if (session && !event.metaKey && !event.ctrlKey && !event.altKey) askReveal();
      if (session && onEditKeydown(event)) return;
      var got = gestures.gestureFor(describe(event));
      if (got.gesture === gestures.GESTURE.EDIT_BLOCK) {
        if (got.preventDefault) event.preventDefault();
        leaveEditState();
        editBlockAtCaret();
      } else if (got.gesture === gestures.GESTURE.ENTER_EDIT_STATE) {
        if (got.preventDefault) event.preventDefault();
        enterEditState();
      } else if (got.gesture === gestures.GESTURE.COMMIT_EDIT) {
        if (got.preventDefault) event.preventDefault();
        if (session) commit({ reason: event.key === "Escape" ? "escape" : "primary enter" });
        else leaveEditState();
      } else if (got.gesture === gestures.GESTURE.CLOSE_MENU) {
        if (got.preventDefault) event.preventDefault();
        closeMenu(true);
      }
    }

    /**
     * The pointer went down somewhere. If an edit is open and this is outside
     * it, that is the reviewer leaving the block, so it commits.
     *
     * DELIBERATELY NOT SKIPPED FOR THE OVERLAY. onClick below returns early on
     * anything inside the library's own rail, and a click on the rail retargets
     * to the overlay host, so an edit the reviewer finished by clicking the rail
     * stayed in `draft` forever. Status never offers drafts to an agent, so no
     * agent ever saw it and the reviewer had no way to tell (Ken's session,
     * 2026-08-16). Nothing is prevented and nothing is stopped here: the rail
     * and the page both still get their event.
     *
     * This is not the blur hazard rule 3 warns about. That hazard is the ELEMENT
     * blur that firing when contenteditable comes off would commit a second
     * time; commit() clears the session before it touches the DOM, so a second
     * call is a no-op, and this handler never runs while no session is open.
     */
    function onPointerDown(event) {
      if (writeInGap(event)) return;
      if (!session) {
        // Edit state with no block open: a press on the rail leaves it. The
        // bar and the "+ Write here" line are the edit state's own.
        if (editState && markers.isInsideOverlay(event.target) && !onOwnFrame(event)) leaveEditState();
        return;
      }
      // THE ONE EXEMPTION: the edit frame's own bar (Bold, Italic, Delete
      // block). Those buttons act ON the open edit, so a pointer landing on one
      // is the reviewer still editing, not leaving. The bar lives in the
      // library's closed shadow root, so the event's target as the document
      // sees it is the overlay host and is no help; composedPath is what can
      // tell the frame's bar from the rest of the rail.
      if (onOwnFrame(event)) return;
      var got = gestures.gestureFor(describe(event));
      if (got.gesture !== gestures.GESTURE.COMMIT_EDIT) return;
      commit({ reason: "pointer outside" });
    }

    /**
     * The whole window lost focus: another window, another tab, the desktop.
     *
     * The reviewer has left the block by any reading, and leaving an edit open
     * across a tab switch is how one comes back to a page whose edit never
     * reached the agent. Guarded to the window's own blur: element blur does not
     * bubble, but a stray retarget must not be read as the reviewer leaving.
     */
    /**
     * Did this pointer land on the frame's own bar, which belongs to this edit?
     *
     * BY GEOMETRY, not by node identity. The bar lives in the library's CLOSED
     * shadow root, and a closed root is exactly what composedPath refuses to
     * reveal to a listener outside it, so from the document the target is the
     * overlay host and nothing distinguishes the bar from the rail. The bar's
     * rectangle does.
     */
    function onOwnFrame(event) {
      if (typeof event.clientX !== "number") return false;
      var inside = function (node) {
        if (!node || node.style.display === "none" || node.hidden) return false;
        var r = node.getBoundingClientRect();
        if (!r || (r.width === 0 && r.height === 0)) return false;
        return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
      };
      if (lineNode && lineNode.getAttribute("data-lahe-show") === "true" && inside(lineNode)) return true;
      if (menuOpen && barParts && inside(barParts.menu)) return true;
      if (!barNode) return false;
      var rect = barNode.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) return false;
      return (
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      );
    }

    function onWindowBlur(event) {
      if (event && event.target && win && event.target !== win && event.target !== doc) return;
      onLineAway(null);
      if (!session) return;
      commit({ reason: "window blur" });
    }

    // A press that missed "+ Write here" but landed in the page's own gap
    // between two blocks (or just below the last one) starts writing there,
    // as the line would have. Before this, a near miss read as a click
    // outside: the session closed and the typing went nowhere (flow walk,
    // design problem 7). Only a press on the page's containers counts, never
    // one on content (an image, a rule), and only while an edit is open.
    var swallowClick = false;
    var gapPress = null;
    function writeInGap(event) {
      // pointerdown and its compatibility mousedown are one press: the second
      // is swallowed, never a second opening.
      if (event.type === "mousedown" && gapPress && gapPress.x === event.clientX && gapPress.y === event.clientY) {
        gapPress = null;
        if (typeof event.preventDefault === "function") event.preventDefault();
        return true;
      }
      gapPress = null;
      swallowClick = false;
      if (!isEditOpen() || typeof event.clientX !== "number") return false;
      if (typeof event.button === "number" && event.button !== 0) return false;
      if (markers.isInsideOverlay(event.target) || pressedOnScrollbar(event)) return false;
      var gap = gapAt(event.clientX, event.clientY, true);
      if (!gap) return false;
      var target = event.target;
      if (!target || target.nodeType !== 1 || !target.contains(gap.block)) return false;
      if (typeof event.preventDefault === "function") event.preventDefault();
      swallowClick = true;
      if (event.type === "pointerdown") gapPress = { x: event.clientX, y: event.clientY };
      openAfter(gap.block);
      return true;
    }

    function onClick(event) {
      if (swallowClick) {
        // The press already started writing in the gap; its click is not a
        // click outside the new session.
        swallowClick = false;
        return;
      }
      if (markers.isInsideOverlay(event.target)) return;
      if (editState && !session) {
        // Edit state with no block open: a click on a block opens it.
        var clicked = selection.blockFor(event.target);
        if (clicked) {
          leaveEditState();
          editBlock(clicked);
        }
        return;
      }
      var got = gestures.gestureFor(describe(event));
      if (got.gesture !== gestures.GESTURE.COMMIT_EDIT) return;
      // The click still reaches the page. Browse is native, so clicking a link
      // while an edit is open both commits the edit and follows the link.
      commit({ reason: "click outside" });
    }

    function hasLostReview() {
      return !!sync && typeof sync.isReadOnly === "function" && sync.isReadOnly();
    }

    function onUnload(event) {
      var committed = commit({ reason: "navigation" });
      // The record and its event are already durable in browser storage by the
      // time this line runs. The post is an attempt, not the guarantee: a body
      // over the keepalive cap, or an engine that drops the request, costs
      // latency and never the edit, because the next page load re-posts
      // anything the helper never acknowledged.
      // beforeunload only says the page may leave: a click on a mail or download
      // link fires it and the page stays, still holding the review.
      // The goodbye itself is sync's, which hears pagehide for itself.
      if (sync && typeof sync.sendBeforeLeaving === "function") sync.sendBeforeLeaving();
      return committed;
    }

    function teardown() {
      if (session && hasLostReview()) {
        // This window may no longer send anything, so a commit would never
        // leave it. The words stay a draft, which the window that holds the
        // review next commits (recoverWithdrawn).
        if (session.draft) session.draft.flush();
        dropSession();
      }
      commit({ reason: "teardown" });
      unbind();
      unbindBlock();
      editState = false;
      hideFrame();
      dropRoom();
      removeLine();
      hidePlaceholder();
      [frameNode, barNode, lineNode, placeholderNode, liveNode].forEach(function (node) {
        if (node && node.parentNode) node.parentNode.removeChild(node);
      });
      frameNode = null;
      barNode = null;
      barParts = null;
      lineNode = null;
      placeholderNode = null;
      liveNode = null;
      menuOpen = false;
      return true;
    }

    return {
      FRAME_CLASS: FRAME_CLASS,
      BAR_CLASS: BAR_CLASS,
      LABEL_EDITING: LABEL_EDITING,
      HINT_FINISH: HINT_FINISH,
      setPage: setPage,
      setNotes: setNotes,
      isNotes: function () {
        return notesReview;
      },
      onChange: records.onChange,
      bind: bind,
      unbind: unbind,
      rebind: rebind,
      teardown: teardown,
      editBlock: editBlock,
      editBlockAtCaret: editBlockAtCaret,
      commit: commit,
      deleteBlock: deleteBlock,
      format: format,
      undo: takeBack.undo,
      replyAfterUndo: function (itemId, rev, status) {
        // A window that lost the review cannot send the take-back.
        return hasLostReview() ? null : takeBack.answeredAfterUndo(itemId, rev, status);
      },
      retire: takeBack.retire,
      recoverWithdrawn: recoverWithdrawn,
      itemFor: itemFor,
      elementFor: finder.placeOf,
      isEditing: function () {
        return !!session;
      },
      state: sessionInfo,
      frameRect: frameRect,
      frameLabel: frameLabel,
      buttonNode: buttonNode,
      barInfo: barInfo,
      // The anchor (unless it is a container) and the run, in order.
      sessionElements: function () {
        return session ? sessionBlocks() : [];
      },
      lineInfo: lineInfo,
      placeholderInfo: placeholderInfo,
      announcements: function () {
        return announced.slice();
      },
      liveText: function () {
        return liveNode ? liveNode.textContent : null;
      },
      enterEditState: enterEditState,
      leaveEditState: leaveEditState,
      isInEditState: function () {
        return !!editState && !session;
      },
      openAfter: openAfter,
      openEmptyPage: openEmptyPage,
      openMenu: function () {
        return openMenu(0);
      },
      closeMenu: closeMenu,
      setBlockType: setBlockType,
      items: function () {
        return store.read(reviewId);
      }
    };
  }

  return {
    FRAME_CLASS: FRAME_CLASS,
    BAR_CLASS: BAR_CLASS,
    FRAME_STYLE: FRAME_STYLE,
    LABEL_EDITING: LABEL_EDITING,
    HINT_FINISH: HINT_FINISH,
    MODE: MODE,
    HINT_EDIT_STATE: HINT_EDIT_STATE,
    INSERT_LINE_LABEL: INSERT_LINE_LABEL,
    PLACEHOLDER: PLACEHOLDER,
    CEILING_WARN: CEILING_WARN,
    CEILING_FULL: CEILING_FULL,
    ANNOUNCE: ANNOUNCE,
    FIRST_WORDS: FIRST_WORDS,
    TOOL_ATTR: markers.TOOL_ATTR,
    createEditing: createEditing
  };
});
