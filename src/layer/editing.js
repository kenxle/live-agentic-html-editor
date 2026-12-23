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
// The formatting mechanism decision (kept from the file this reworks)
// ---------------------------------------------------------------------------
//
// DECIDED: document.execCommand, with normalization on capture.
//
//  - execCommand is deprecated and still implemented in every target engine,
//    and it handles the selection cases that are the actual work: a selection
//    that starts inside a <strong> and ends outside it, a partial selection
//    across an inline boundary. Manual range surgery is a week of edge cases,
//    and the ones it gets wrong are silent.
//  - Its known defect is dirty markup: <b> where you wanted <strong>, nested
//    spans, inline styles. cleanMarkup already normalizes every one of those,
//    because it has to normalize the page author's markup anyway.
//  - The one setting that matters: document.execCommand("styleWithCSS", false,
//    false) once per document, so tags are emitted rather than style
//    attributes. R35 forbids the tool writing a style attribute onto a reviewed
//    element, and styleWithCSS true would do exactly that on every bold.
//
// AMENDED 2026-08-23, and the amendment is the same one Enter got. The layer
// now says WHICH WAY the button is going before the engine touches anything
// (gestures.formatIntentFor), and writes the reset itself. styleWithCSS off is
// not enough on its own: it decides how bold is APPLIED, and there is no tag
// for the other direction, so taking bold off words a page stylesheet made bold
// got a style attribute out of all three engines anyway. The record could keep
// none of it and the change was thrown away in silence (Ken, 2026-08-23). What
// the engine is still trusted with is the tag surgery it was chosen for; what
// it no longer decides is what the gesture meant. See FORMAT_SHAPE.
//
// What changed from the file this reworks: its Chromium-only reasoning (the
// tool ships on three engines now) and its entry gesture. Click-to-edit is
// dead. It fought the page for every click, which is the inversion this design
// exists to remove.
//
// Composition events are deferred to composition end, so a post during IME
// composition cannot ship half-composed text as the reviewer's exact wording.
// IME itself is a MANUAL CHECK on the acceptance walk (4A): composition is not
// reliably drivable from Playwright, and a test that drove it would be
// asserting the harness rather than the browser.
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
        require("../browser/review-layer/editing/take-back.ts")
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

  var FORMATTING_MECHANISM = "execCommand";

  var FRAME_CLASS = "lahe-edit-frame";
  var BAR_CLASS = "lahe-edit-bar";
  // The registry group, from the one place both this file and inject.js read it.
  var LISTENER_GROUP = listeners.GROUP.EDITING;

  // The commands R24 allows for v1, closed to bold and italic (the
  // architecture's list). An enum rather than a pass-through string, so a
  // builder cannot reach a command this tool never decided to support.
  var COMMANDS = {
    bold: "bold",
    italic: "italic"
  };

  // Run once per document, before any formatting command.
  var BOOT_COMMANDS = [
    { command: "styleWithCSS", value: false, why: "emit tags, never style attributes. R35" },
    { command: "defaultParagraphSeparator", value: "p", why: "Enter makes a paragraph, not a div" }
  ];

  // Set on the block in edit state. The platform must not be able to rewrite a
  // word and have it recorded as the reviewer's intent (D4).
  var EDITABLE_ATTRS = {
    contenteditable: "true",
    spellcheck: "false",
    autocorrect: "off",
    autocapitalize: "off",
    // Honored by Chromium on contenteditable, and it removes the third-party
    // format bar that would otherwise appear over the reviewed page.
    "data-gramm": "false"
  };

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
  var NOT_SAVED = "Not saved yet: this browser's storage is full. Keep this page open.";
  var ANNOUNCE = {
    AFTER: "Writing after: {words}",
    START_OF_PAGE: "Writing at the start of the page",
    COMMIT: "Sent to the agent"
  };
  // How many of the anchor's words the screen reader line quotes.
  var FIRST_WORDS = 6;
  // Session undo steps kept, changed blocks only.
  var SESSION_HISTORY_MAX = 100;
  // The pause that ends a typing burst, which is one undo step.
  var TYPING_BURST_IDLE_MS = 1000;
  // And a cap on what the session history holds, in characters of block
  // markup. Steps share every block they did not change (stateNow), so this
  // is a guard for a pathological session, not the everyday limit.
  var SESSION_HISTORY_MAX_CHARS = 4000000;

  // Counters the draft-cost script and the specs read. blocksCaptured counts
  // run blocks rebuilt through cleanBlock, so a spec can prove a keystroke
  // rebuilds only the caret's block.
  var counters = { blocksCaptured: 0, refused: 0 };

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
  // The break the reviewer typed
  // ---------------------------------------------------------------------------
  //
  // gestures.breakIntentFor says WHICH break Enter meant. This says what that
  // break is spelled as in the block, and it is the whole reason the three
  // engines now record the same thing: the layer cancels the engine's own
  // insertion and writes this shape instead.
  //
  // The vocabulary is the normalizer's, not a new one (D9's one normalizer):
  //
  //   paragraph  a real block boundary, so blockTextFromNode reads a blank
  //              line off the STRUCTURE rather than off a newline count. <p>
  //              because BOOT_COMMANDS already decided that Enter makes a
  //              paragraph and not a div.
  //   line       a <br>, which is the one tag the normalizer reads as a single
  //              newline.
  //
  // Both shapes were measured byte-for-byte identical in Chromium, Firefox and
  // WebKit on 2026-08-23, typed into and left alone, which is what the engines
  // themselves are not.
  var BREAK_SHAPE = {};
  BREAK_SHAPE[gestures.BREAK.PARAGRAPH] = { tag: "p", text: normalize.PARAGRAPH_BREAK };
  BREAK_SHAPE[gestures.BREAK.LINE] = { tag: "br", text: normalize.LINE_BREAK };

  /**
   * The markup shape one break writes, or null when the intent is not a break.
   *
   * @param {string} intent a gestures.BREAK value
   * @returns {({tag: string, text: string}|null)}
   */
  function breakShapeFor(intent) {
    return Object.prototype.hasOwnProperty.call(BREAK_SHAPE, intent) ? BREAK_SHAPE[intent] : null;
  }

  // ---------------------------------------------------------------------------
  // The formatting the reviewer asked for
  // ---------------------------------------------------------------------------
  //
  // gestures.formatIntentFor says WHICH WAY the B or I button is going. This
  // says what that is spelled as, and it is the same move the break shapes
  // above make: the vocabulary is the normalizer's, so the record reads back
  // through the one comparison that decides whether anything changed.
  //
  //   apply   <strong> or <em>, which is what execCommand emits anyway once
  //           styleWithCSS is off, so the engine still does the hard part
  //           (splitting a selection that starts inside a tag and ends outside)
  //   remove  <not-bold> or <not-italic> when the words would still look bold
  //           or italic after the tags come off, because the page's own
  //           stylesheet says so. HTML has no tag for that and every engine
  //           reaches for a style attribute, which is the one thing R35 forbids
  //           the tool putting on a reviewed element. The reset tags are the
  //           normalizer's answer; see the mint note in normalize.js.
  //
  // A removal that has a tag to take off needs no marker at all: taking the
  // <strong> away IS the change, and the structural comparison sees it.
  var FORMAT_SHAPE = { bold: {}, italic: {} };
  FORMAT_SHAPE.bold[gestures.FORMAT.APPLY] = "strong";
  FORMAT_SHAPE.bold[gestures.FORMAT.REMOVE] = normalize.RESET_TAGS.bold;
  FORMAT_SHAPE.italic[gestures.FORMAT.APPLY] = "em";
  FORMAT_SHAPE.italic[gestures.FORMAT.REMOVE] = normalize.RESET_TAGS.italic;

  /**
   * The tag one formatting gesture writes, or null when the pair is not one
   * this tool has.
   *
   * @param {string} command one of COMMANDS
   * @param {string} intent a gestures.FORMAT value
   * @returns {(string|null)}
   */
  function formatShapeFor(command, intent) {
    var shape = Object.prototype.hasOwnProperty.call(FORMAT_SHAPE, command) ? FORMAT_SHAPE[command] : null;
    if (!shape) return null;
    return Object.prototype.hasOwnProperty.call(shape, intent) ? shape[intent] : null;
  }

  // ---------------------------------------------------------------------------
  // Capture
  // ---------------------------------------------------------------------------

  /**
   * A region's text and markup, as a record carries them.
   *
   * The text is the block's own words, exactly as it READS: the breaks the
   * reviewer typed are in it, and the whitespace the source happens to carry
   * because someone wrapped a line is not. Nothing else about the wording is
   * touched. R3's named failure is helpfulness that changes a reviewer's words,
   * and neither half of this does that.
   *
   * textContent is deliberately NOT the text here, and this is the bug Ken
   * reported on 2026-08-20. Press Enter in the middle of a paragraph and Chrome
   * writes "Hello<p>&nbsp;world.</p>" into the block. textContent reads that as
   * "Hello world.", character for character what the block said before, so the
   * commit compares equal to its own before, the edit is dropped as a no-op,
   * and the break the reviewer is looking at is gone at the next rebuild.
   * normalize.blockText reads the break off the markup instead, so the record
   * says "Hello\n\nworld." and the agent can see there are two paragraphs.
   *
   * The markup goes through cleanMarkup, which is the one direction that is
   * required rather than forbidden: it is what stops anything the library added
   * from reaching a record (R23, R33).
   *
   * @param {Element} regionEl
   * @returns {{text: (string|null), html: (string|null)}}
   */
  function capture(regionEl) {
    if (!regionEl) return { text: null, html: null };
    if (typeof regionEl.innerHTML === "string") return editRules.versionOfMarkup(regionEl.innerHTML);
    return { text: typeof regionEl.textContent === "string" ? normalize.blockTextFromNode(regionEl) : null, html: null };
  }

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
    var booted = false;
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

    var LIST_TAGS = { ul: 1, ol: 1 };
    var TYPE_LABELS = {};
    gestures.BLOCK_TYPES.forEach(function (t) {
      TYPE_LABELS[t.tag] = t.label;
    });

    function tagOf(el) {
      return el && typeof el.tagName === "string" ? el.tagName.toLowerCase() : "";
    }

    function isRun() {
      return !!session && session.mode === MODE.RUN;
    }

    // The anchor, unless it is a container (main or body on an empty page),
    // then every run block, in document order.
    function sessionBlocks() {
      if (!isRun()) return session ? [session.block] : [];
      var out = session.container ? [] : [session.anchor];
      session.run.forEach(function (r) {
        out.push(r.el);
      });
      return out;
    }

    function unitsOf(block) {
      if (LIST_TAGS[tagOf(block)]) {
        var items = [];
        for (var c = block.firstElementChild; c; c = c.nextElementSibling) if (tagOf(c) === "li") items.push(c);
        return items.length ? items : [block];
      }
      return [block];
    }

    function sessionUnits() {
      var out = [];
      sessionBlocks().forEach(function (b) {
        out.push.apply(out, unitsOf(b));
      });
      return out;
    }

    function contains(el, node) {
      return !!el && !!node && (el === node || (typeof el.contains === "function" && el.contains(node)));
    }

    function inSession(node) {
      if (!session || !node) return false;
      var list = sessionBlocks();
      for (var i = 0; i < list.length; i += 1) if (contains(list[i], node)) return true;
      return false;
    }

    function blockOf(node) {
      var list = sessionBlocks();
      for (var i = 0; i < list.length; i += 1) if (contains(list[i], node)) return list[i];
      return null;
    }

    function unitOf(node) {
      var units = sessionUnits();
      for (var i = 0; i < units.length; i += 1) if (contains(units[i], node)) return units[i];
      return null;
    }

    // What Delete item takes when the caret is at `node`: the nearest list item
    // around it, when its list holds another item. A lone nested item takes its
    // nested list with it. Null when the caret is not in a bullet, or that bullet
    // is the only one in a session block (then the whole block goes).
    function deletableItemAt(node) {
      if (!session || !node) return null;
      var blocks = sessionBlocks();
      var el = node.nodeType === 1 ? node : node.parentNode;
      while (el && tagOf(el) !== "li") {
        if (blocks.indexOf(el) !== -1) return null;
        el = el.parentNode;
      }
      if (!el || !inSession(el)) return null;
      var list = el.parentNode;
      if (!list || !LIST_TAGS[tagOf(list)]) return null;
      if (unitsOf(list).length > 1) return el;
      if (blocks.indexOf(list) === -1 && tagOf(list.parentNode) === "li") return list;
      return null;
    }

    function runEntryOf(el) {
      for (var i = 0; i < session.run.length; i += 1) if (session.run[i].el === el) return session.run[i];
      return null;
    }

    // ---- which words moved (flow walk: the from_anchor bug) ---------------------
    //
    // A block split off the anchor with Enter holds the page's own words, which
    // the agent must not add again. But the reviewer can then type into that
    // tail, or press Enter inside it again, and before this fix every block of
    // that lineage kept from_anchor: a literal agent dropped the reviewer's own
    // sentence. So a lineage entry remembers `moved`, the page's words it
    // carried at the split, and the record's rules decide from the words
    // (moved-words.ts, run-fields.ts).
    //
    // The whole tail as new is right for a literal agent: anchor_after_html
    // already leaves the moved words out of the anchor, so adding the tail as
    // one new block puts every word back exactly once, and the page keeps the
    // one paragraph the reviewer wrote (coordinator decision on the split
    // trade-off; splitting it in two made two paragraphs after the rebuild).

    // What a split tail carries, decided at the split.
    function markSplit(block, tail) {
      var entry = runEntryOf(tail);
      if (!entry) return;
      if (block === session.anchor) {
        entry.moved = editRules.movedOffAnchor(session.before.text, tail.textContent);
        return;
      }
      var parent = runEntryOf(block);
      var halves = editRules.movedOnSplit(parent ? parent.moved : null, block.textContent, tail.textContent);
      if (parent) parent.moved = halves.head;
      entry.moved = halves.tail;
    }

    function liveRange() {
      if (!win || typeof win.getSelection !== "function") return null;
      var sel = win.getSelection();
      if (!sel || sel.rangeCount === 0) return null;
      return sel.getRangeAt(0);
    }

    function setCaret(node, offset) {
      if (!win || !doc) return null;
      var r = doc.createRange();
      r.setStart(node, offset);
      r.collapse(true);
      var sel = win.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      return r;
    }

    function textNodes(el) {
      var out = [];
      if (!el) return out;
      var walker = doc.createTreeWalker(el, 4, null);
      for (var n = walker.nextNode(); n; n = walker.nextNode()) out.push(n);
      return out;
    }

    // A caret as {block index, unit index, character offset}: the measurement
    // that survives any node the layer rebuilds.
    function caretSpot(node, offset) {
      var unit = unitOf(node);
      if (!unit) return null;
      var units = sessionUnits();
      var r = doc.createRange();
      r.selectNodeContents(unit);
      try {
        r.setEnd(node, offset);
      } catch (err) {
        return { unit: units.indexOf(unit), offset: 0 };
      }
      return { unit: units.indexOf(unit), offset: r.toString().length };
    }

    function saveCaret() {
      var range = liveRange();
      if (!range) return null;
      var start = caretSpot(range.startContainer, range.startOffset);
      var end = caretSpot(range.endContainer, range.endOffset);
      return start ? { start: start, end: end || start } : null;
    }

    function pointAt(spot) {
      var units = sessionUnits();
      var unit = units[Math.max(0, Math.min(units.length - 1, spot.unit))];
      if (!unit) return null;
      var nodes = textNodes(unit);
      var left = spot.offset;
      for (var i = 0; i < nodes.length; i += 1) {
        var len = nodes[i].nodeValue.length;
        if (left <= len) return { node: nodes[i], offset: left };
        left -= len;
      }
      if (nodes.length) return { node: nodes[nodes.length - 1], offset: nodes[nodes.length - 1].nodeValue.length };
      return { node: unit, offset: 0 };
    }

    function restoreCaret(saved) {
      if (!saved || !win) return false;
      var a = pointAt(saved.start);
      var b = pointAt(saved.end);
      if (!a) return false;
      var r = doc.createRange();
      r.setStart(a.node, a.offset);
      if (b) {
        try {
          r.setEnd(b.node, b.offset);
        } catch (err) {
          r.collapse(true);
        }
      }
      var sel = win.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      return true;
    }

    // An element with nothing in it is not a line the caret can be on, so
    // every empty block or item gets the placeholder break the engines use.
    // It normalizes away.
    function ensureLine(el) {
      if (!hasAnyContent(el)) el.appendChild(doc.createElement("br"));
      return el;
    }

    function isEmptyUnit(el) {
      return String(el.textContent || "").replace(/[\s ​]/g, "") === "";
    }

    // Is there any word after (or before) the caret inside this unit?
    function atUnitEnd(range, unit) {
      var r = doc.createRange();
      r.setStart(range.endContainer, range.endOffset);
      r.setEnd(unit, unit.childNodes.length);
      return r.toString() === "";
    }

    function atUnitStart(range, unit) {
      var r = doc.createRange();
      r.setStart(unit, 0);
      r.setEnd(range.startContainer, range.startOffset);
      return r.toString() === "";
    }

    // Where a new run block after `block` goes. After the anchor it is the one
    // insert-point rule (blocks.insertPointAfter climbs out of a sheet-head);
    // after a run block it is right after that block.
    function insertAfterBlock(block, el, moved) {
      var point;
      var index;
      if (block === session.anchor) {
        point = session.container ? blocks.startPointIn(session.anchor) : blocks.insertPointAfter(session.anchor);
        index = 0;
      } else {
        point = { parent: block.parentNode, before: block.nextSibling };
        var entry = runEntryOf(block);
        index = session.run.indexOf(entry) + 1;
      }
      point.parent.insertBefore(el, point.before);
      session.run.splice(index, 0, { el: el, moved: moved || null, stored: null, dirty: true });
      return el;
    }

    function removeRunBlock(el) {
      var entry = runEntryOf(el);
      if (entry) session.run.splice(session.run.indexOf(entry), 1);
      if (el.parentNode) el.parentNode.removeChild(el);
    }

    function markAllDirty() {
      session.run.forEach(function (r) {
        r.dirty = true;
      });
      session.anchorDirty = true;
    }

    function markDirtyAt(node) {
      var block = blockOf(node);
      if (!block) return;
      if (block === session.anchor) session.anchorDirty = true;
      var entry = runEntryOf(block);
      if (entry) entry.dirty = true;
    }

    // One structural change: written inside a write epoch, then everything that
    // reads the blocks catches up at once (protection, the record, the frame).
    function structural(label, fn) {
      var result = epoch.write("editing.run:" + label, fn);
      afterStructural();
      return result;
    }

    function afterStructural() {
      markAllDirty();
      if (protect && typeof protect.snapshot === "function") protect.snapshot();
      // A block change is written at once.
      if (session && isRun()) captureRunTyping({ now: true });
      else captureTyping();
      refreshBar();
    }

    // ---- capture ------------------------------------------------------------

    function escapeText(text) {
      return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }


    // The markup a run block's words carry, spelled only with what cleanBlock
    // keeps: text, strong, em, br and the reset tags, and li in a list. Any
    // other element (a link in a split tail) gives up its tag and keeps its
    // words. cleanBlock then has the last word.
    function inlineMarkup(node) {
      var out = "";
      for (var child = node.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3 || child.nodeType === 4) {
          out += escapeText(child.nodeValue);
          continue;
        }
        if (child.nodeType !== 1 || markers.isInsideOverlay(child)) continue;
        var tag = tagOf(child);
        var inline = normalize.inlineTagFor(tag);
        if (tag === "br") out += "<br>";
        else if (tag === "li") out += "<li>" + inlineMarkup(child) + "</li>";
        else if (inline) out += "<" + inline + ">" + inlineMarkup(child) + "</" + inline + ">";
        else if (tag !== "script" && tag !== "style" && tag !== "template") out += inlineMarkup(child);
      }
      return out;
    }

    // The words of a block, with a line for each block or break inside it.
    function wordsIn(node) {
      var out = "";
      for (var child = node.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3 || child.nodeType === 4) {
          out += child.nodeValue.replace(/\s+/g, " ");
          continue;
        }
        if (child.nodeType !== 1 || markers.isInsideOverlay(child)) continue;
        var tag = tagOf(child);
        if (tag === "br") out += "\n";
        else if (tag === "script" || tag === "style" || tag === "template") continue;
        else out += normalize.isBlockTag(tag) ? "\n" + wordsIn(child) + "\n" : wordsIn(child);
      }
      return out;
    }

    function anchorVersion() {
      if (session.container) return { text: "", html: "" };
      if (session.anchorDirty || !session.anchorNow) {
        session.anchorNow = capture(session.anchor);
        session.anchorDirty = false;
      }
      return session.anchorNow;
    }

    // The sitting as the record's rules take it. Reading rebuilds only the
    // blocks marked dirty: on a keystroke that is the caret's block, and only a
    // structural change marks them all.
    function readSitting() {
      if (!isRun()) {
        return { anchor: capture(session.block), anchorTagAfter: null, blocks: [], placement: record.PLACEMENT.AFTER_ANCHOR };
      }
      session.run.forEach(function (r) {
        if (!r.dirty) return;
        r.stored = editRules.storedBlock({ tag: tagOf(r.el), markup: inlineMarkup(r.el), words: wordsIn(r.el), moved: r.moved });
        r.dirty = false;
        counters.blocksCaptured += 1;
      });
      var tag = tagOf(session.anchor);
      return {
        anchor: anchorVersion(),
        anchorTagAfter: !session.container && tag !== session.anchorTag ? tag : null,
        blocks: session.run.flatMap(function (r) {
          return r.stored ? [r.stored] : [];
        }),
        placement: session.placement
      };
    }

    // ---- the ceiling ---------------------------------------------------------

    // The bytes of the record this sitting would commit, as the helper
    // measures it.
    function measureCommitted() {
      var item = session.record.item();
      var committed = editRules.committedEdit(item, readSitting(), "run", editRules.wasCommitted(item));
      return record.recordBytes(committed || item);
    }

    function noteSize(sitting) {
      session.bytes = record.blocksBytes(sitting.blocks);
      session.size.note({ blocks: sitting.blocks.length, bytes: session.bytes });
    }

    // Would this much more (blocks, bytes) take the run over a ceiling?
    function overCeiling(moreBlocks, moreBytes) {
      return !session.size.allows({ blocks: moreBlocks, bytes: moreBytes });
    }

    function refuseAtCeiling() {
      session.ceilingRefused = true;
      refreshBar();
    }

    function utf8Length(text) {
      var s = String(text || "");
      if (typeof TextEncoder === "function") return new TextEncoder().encode(s).length;
      return s.length;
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

    /**
     * The block a gesture on `el` anchors a sitting on: the whole list for a
     * list item, otherwise the block itself.
     */
    function anchorBlockFor(el) {
      var node = el;
      while (node && node.nodeType === 1) {
        if (LIST_TAGS[tagOf(node)]) return node;
        if (tagOf(node) === "li") {
          node = node.parentElement;
          continue;
        }
        break;
      }
      return el;
    }

    function isContainerTag(el) {
      return blocks.isContainerAnchor(el);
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
      bootCommands();

      var item = existing;
      if (!item) {
        item = editRules.openedEdit(container ? { text: "", html: "" } : capture(anchorEl), originFor(anchorEl));
        records.open(item);
      }
      var before = { text: item[record.FIELD.BEFORE], html: item[record.FIELD.BEFORE_HTML] };

      var ref = item[record.FIELD.REGION] && item[record.FIELD.REGION].ref;
      var mintedTag = ref && ref.fingerprint && ref.fingerprint.tag ? String(ref.fingerprint.tag).toLowerCase() : tagOf(anchorEl);
      var host = blocks.hostFor(anchorEl, placement);

      session = {
        mode: MODE.RUN,
        block: anchorEl,
        anchor: anchorEl,
        anchorTag: container ? tagOf(anchorEl) : mintedTag,
        container: container,
        placement: placement,
        host: host,
        run: (o.added || []).map(function (block) {
          return { el: block.element, moved: block.moved, stored: null, dirty: true };
        }),
        itemId: item[record.FIELD.ID],
        before: before,
        composing: false,
        lastKey: null,
        wasNew: !existing,
        anchorDirty: true,
        anchorNow: null,
        bytes: 0,
        ceilingRefused: false,
        history: { undo: [], redo: [], burst: null },
        hostAttrs: {},
        startedAt: Date.now()
      };
      var opened = readSitting();
      session.record = editRules.createEditSession({
        item: item,
        isNew: !existing,
        start: {
          before: before,
          anchorTag: session.anchorTag,
          isContainer: container,
          hadRunFields: !!existing && record.hasRunFields(existing),
          hasUnseenRun: !!existing && record.isRunRecord(existing) && !session.run.length
        },
        opened: opened,
        records: records
      });
      session.openedAnchorHtml = opened.anchor.html;
      session.size = editRules.createSizeLimit(measureCommitted);
      noteSize(opened);
      var owner = session;
      session.draft = editRules.createDraftClock(draftClock, function () {
        if (session === owner) owner.record.key(readSitting());
      });

      applyHostAttrs(host);
      protect.mark(anchorEl, {
        reason: "edit",
        item: item[record.FIELD.ID],
        blocks: function () {
          return sessionBlocks();
        },
        host: function () {
          return session ? session.host : null;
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
      if (o.caretEl) setCaret(o.caretEl, 0);
      else if (saved && inSession(saved.startContainer)) {
        var sel = win.getSelection();
        sel.removeAllRanges();
        sel.addRange(saved);
      } else if (!container) {
        var last = textNodes(anchorEl).pop();
        if (last) setCaret(last, last.nodeValue.length);
        else setCaret(anchorEl, 0);
      }
      if (protect && typeof protect.snapshot === "function") protect.snapshot();
      announce(
        container ? ANNOUNCE.START_OF_PAGE : ANNOUNCE.AFTER.replace("{words}", firstWords(anchorEl.textContent))
      );
      refreshBar();
      return sessionInfo();
    }

    function rememberSession() {
      if (!session) return;
      finder.remember(
        session.itemId,
        session.block,
        (session.run || []).map(function (r) {
          return r.el;
        })
      );
    }

    function applyHostAttrs(host) {
      epoch.write("editing.enter", function () {
        var all = Object.assign({}, EDITABLE_ATTRS);
        all[markers.EDIT_HOST_ATTR] = "true";
        Object.keys(all).forEach(function (name) {
          if (!Object.prototype.hasOwnProperty.call(session.hostAttrs, name)) {
            session.hostAttrs[name] = host.hasAttribute(name) ? host.getAttribute(name) : null;
          }
          host.setAttribute(name, all[name]);
        });
      });
    }

    function clearHostAttrs(open) {
      var host = open.host;
      if (!host) return;
      epoch.write("editing.leave", function () {
        Object.keys(open.hostAttrs).forEach(function (name) {
          var was = open.hostAttrs[name];
          if (was === null) host.removeAttribute(name);
          else host.setAttribute(name, was);
        });
      });
    }

    // ---- Enter -------------------------------------------------------------------

    function newParagraph() {
      return ensureLine(doc.createElement("p"));
    }

    // The tag of the second half of a split. A block that cannot be written as
    // a new block (h1, a quote, pre) is split into itself and a paragraph: a
    // second one of its kind is refused by the record, and its words were lost.
    function tailTagFor(unit) {
      return normalize.isWritableBlockTag(tagOf(unit)) ? tagOf(unit) : "p";
    }

    function extractTail(range, unit, tag) {
      var tail = doc.createElement(tag);
      var rest = doc.createRange();
      rest.setStart(range.endContainer, range.endOffset);
      rest.setEnd(unit, unit.childNodes.length);
      tail.appendChild(rest.extractContents());
      // The space at a split point goes with the split, as in every editor:
      // the head does not end in one and the tail does not start with one.
      trimEdgeSpace(unit, false);
      trimEdgeSpace(tail, true);
      ensureLine(tail);
      ensureLine(unit);
      return tail;
    }

    function trimEdgeSpace(el, leading) {
      var nodes = textNodes(el);
      if (!nodes.length) return;
      var n = leading ? nodes[0] : nodes[nodes.length - 1];
      n.nodeValue = leading ? n.nodeValue.replace(/^[ \u00a0]+/, "") : n.nodeValue.replace(/[ \u00a0]+$/, "");
    }

    /**
     * Enter inside a run session, decided by gestures.enterIntentFor.
     *
     * @returns {boolean} true when the layer wrote the change
     */
    function runEnter(shiftKey) {
      var range = liveRange();
      if (!range) return false;
      var unit = unitOf(range.startContainer);
      if (!unit || unit !== unitOf(range.endContainer)) {
        if (!deleteSpan()) return false;
        range = liveRange();
        unit = unitOf(range.startContainer);
        if (!unit) return false;
      }
      var block = blockOf(unit);
      var inItem = tagOf(unit) === "li";
      var intent = gestures.enterIntentFor({
        shiftKey: shiftKey,
        atEnd: atUnitEnd(range, unit),
        inListItem: inItem,
        itemEmpty: inItem && isEmptyUnit(unit),
        lastItem: inItem && !unit.nextElementSibling,
        runAllowed: true
      });
      // A new block can only follow the anchor, so a title cannot be pushed down.
      if (intent === gestures.ENTER.SPLIT && !normalize.isWritableBlockTag(tagOf(unit)) && atUnitStart(range, unit)) return true;
      var grows = intent === gestures.ENTER.SIBLING || intent === gestures.ENTER.SPLIT || intent === gestures.ENTER.END_LIST;
      if (grows && overCeiling(1, 0)) {
        refuseAtCeiling();
        return true;
      }
      pushHistory();
      if (intent === gestures.ENTER.LINE) {
        epoch.write("editing.run:line", function () {
          range.deleteContents();
          var caret = writeLineBreak(range, unit);
          win.getSelection().removeAllRanges();
          win.getSelection().addRange(caret);
        });
        markDirtyAt(unit);
        afterStructural();
        return true;
      }
      structural("enter", function () {
        range.deleteContents();
        if (intent === gestures.ENTER.NEW_ITEM) {
          var li = extractTail(range, unit, "li");
          unit.parentNode.insertBefore(li, unit.nextSibling);
          setCaret(li, 0);
        } else if (intent === gestures.ENTER.END_LIST) {
          var list = unit.parentNode;
          list.removeChild(unit);
          var p = newParagraph();
          if (!list.firstElementChild && list !== session.anchor) {
            list.parentNode.replaceChild(p, list);
            var entry = runEntryOf(list);
            entry.el = p;
            entry.moved = null;
          } else {
            insertAfterBlock(list, p);
          }
          setCaret(p, 0);
        } else if (intent === gestures.ENTER.SIBLING) {
          var sib = newParagraph();
          insertAfterBlock(block, sib);
          setCaret(sib, 0);
        } else {
          var tail = extractTail(range, unit, tailTagFor(unit));
          insertAfterBlock(block, tail);
          markSplit(block, tail);
          setCaret(tail, 0);
        }
      });
      return true;
    }

    // ---- deletes across a block edge ----------------------------------------------

    // Merge unit `b` into the end of unit `a`, and remove `b` (and its block,
    // when that leaves the block with nothing).
    function mergeUnits(a, b) {
      var at = textNodes(a).pop();
      var spot = at ? { node: at, offset: at.nodeValue.length } : null;
      // A trailing placeholder break in `a` goes: the words after it are real.
      var lastEl = a.lastChild;
      while (lastEl && lastEl.nodeType === 3 && lastEl.nodeValue === "") lastEl = lastEl.previousSibling;
      if (lastEl && tagOf(lastEl) === "br") a.removeChild(lastEl);
      var firstMoved = null;
      while (b.firstChild) {
        var child = b.firstChild;
        if (!firstMoved) firstMoved = child;
        if (tagOf(child) === "br" && !child.nextSibling) {
          b.removeChild(child);
          continue;
        }
        a.appendChild(child);
      }
      var bBlock = blockOf(b) || b;
      if (bBlock === b) removeRunBlock(b);
      else {
        b.parentNode.removeChild(b);
        if (!bBlock.firstElementChild && bBlock !== session.anchor) removeRunBlock(bBlock);
      }
      ensureLine(a);
      if (spot && spot.node.parentNode) setCaret(spot.node, spot.offset);
      else setCaret(a, 0);
    }

    // Delete a selection that spans units, keeping the head of the first and
    // the tail of the last as one unit. Every unit in between goes.
    function deleteSpan() {
      var range = liveRange();
      if (!range || range.collapsed) return false;
      var first = unitOf(range.startContainer);
      var last = unitOf(range.endContainer);
      if (!first || !last) return false;
      if (first === last) {
        epoch.write("editing.run:delete", function () {
          range.deleteContents();
          ensureLine(first);
        });
        markDirtyAt(first);
        return true;
      }
      var units = sessionUnits();
      var from = units.indexOf(first);
      var to = units.indexOf(last);
      epoch.write("editing.run:delete_span", function () {
        var head = doc.createRange();
        head.setStart(range.startContainer, range.startOffset);
        head.setEnd(first, first.childNodes.length);
        head.deleteContents();
        var tail = doc.createRange();
        tail.setStart(last, 0);
        tail.setEnd(range.endContainer, range.endOffset);
        tail.deleteContents();
        for (var i = from + 1; i < to; i += 1) {
          var u = units[i];
          var ub = blockOf(u);
          if (ub === u) removeRunBlock(u);
          else {
            u.parentNode.removeChild(u);
            if (!ub.firstElementChild && ub !== session.anchor) removeRunBlock(ub);
          }
        }
        mergeUnits(first, last);
      });
      afterStructural();
      return true;
    }

    function runEdgeDelete(key) {
      var range = liveRange();
      if (!range) return null;
      var unit = unitOf(range.startContainer);
      if (!unit) return null;
      var units = sessionUnits();
      var index = units.indexOf(unit);
      var spans = !range.collapsed && unitOf(range.endContainer) !== unit;
      var intent = gestures.edgeDeleteFor({
        key: key,
        collapsed: range.collapsed,
        spansBlocks: spans,
        atBlockStart: range.collapsed && atUnitStart(range, unit),
        atBlockEnd: range.collapsed && atUnitEnd(range, unit),
        firstBlock: index === 0,
        lastBlock: index === units.length - 1
      });
      if (!intent) return null;
      if (intent === gestures.EDGE.REFUSE) return intent;
      pushHistory();
      if (intent === gestures.EDGE.DELETE_SELECTION) {
        deleteSpan();
        return intent;
      }
      structural("merge", function () {
        if (intent === gestures.EDGE.MERGE_PREVIOUS) mergeUnits(units[index - 1], unit);
        else mergeUnits(unit, units[index + 1]);
      });
      return intent;
    }

    // ---- plain text in: typing over a span, paste, drop -------------------------

    function insertTextAtCaret(text) {
      var range = liveRange();
      if (!range) return false;
      var node = doc.createTextNode(text);
      range.deleteContents();
      range.insertNode(node);
      // A placeholder break right after the new words is no longer needed.
      var next = node.nextSibling;
      if (next && tagOf(next) === "br" && !next.nextSibling && text) next.parentNode.removeChild(next);
      setCaret(node, node.nodeValue.length);
      markDirtyAt(node);
      return true;
    }

    /**
     * Plain text into the session at the caret: a blank line starts a new
     * paragraph, a single newline is a line break. Rich paste waits on board
     * row LAHE-rich-paste.
     */
    function insertPlain(text) {
      var paragraphs = String(text || "").replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/);
      pushHistory();
      if (liveRange() && !liveRange().collapsed) deleteSpan();
      for (var i = 0; i < paragraphs.length; i += 1) {
        if (i > 0) {
          if (overCeiling(1, 0)) {
            refuseAtCeiling();
            break;
          }
          runEnterRaw();
        }
        var lines = paragraphs[i].split("\n");
        for (var l = 0; l < lines.length; l += 1) {
          if (l > 0) {
            var r = liveRange();
            epoch.write("editing.run:paste_line", function () {
              var caret = writeLineBreak(r, unitOf(r.startContainer));
              win.getSelection().removeAllRanges();
              win.getSelection().addRange(caret);
            });
          }
          if (!lines[l]) continue;
          if (overCeiling(0, utf8Length(lines[l]))) {
            refuseAtCeiling();
            i = paragraphs.length;
            break;
          }
          epoch.write("editing.run:paste", insertTextAtCaret.bind(null, lines[l]));
          noteSize(readSitting());
        }
      }
      afterStructural();
      return true;
    }

    // Enter as paste uses it: no history step of its own, no ceiling check.
    function runEnterRaw() {
      var range = liveRange();
      var unit = unitOf(range.startContainer);
      var block = blockOf(unit);
      epoch.write("editing.run:paste_break", function () {
        if (tagOf(unit) === "li") {
          var li = extractTail(range, unit, "li");
          unit.parentNode.insertBefore(li, unit.nextSibling);
          setCaret(li, 0);
          return;
        }
        if (atUnitEnd(range, unit)) {
          var p = newParagraph();
          insertAfterBlock(block, p);
          setCaret(p, 0);
          return;
        }
        var tail = extractTail(range, unit, tailTagFor(unit));
        insertAfterBlock(block, tail);
        markSplit(block, tail);
        setCaret(tail, 0);
      });
      markDirtyAt(unit);
      noteSize(readSitting());
    }

    // ---- block types -------------------------------------------------------------

    /**
     * What the menu, the hotkeys and the shortcuts may do for the caret's unit.
     *
     * @returns {{label: string, other: boolean, enabled: Object}}
     */
    function typeState() {
      var enabled = {};
      gestures.BLOCK_TYPES.forEach(function (t) {
        enabled[t.tag] = false;
      });
      if (!isRun()) return { label: gestures.OTHER_BLOCK_LABEL, other: true, enabled: enabled, tag: null };
      var range = liveRange();
      var unit = range ? unitOf(range.startContainer) : null;
      if (!unit && session.caretUnit && session.caretUnit.isConnected) unit = session.caretUnit;
      if (!unit) return { label: gestures.OTHER_BLOCK_LABEL, other: true, enabled: enabled, tag: null };
      var block = blockOf(unit);
      var tag = tagOf(block);
      if (!Object.prototype.hasOwnProperty.call(TYPE_LABELS, tag)) {
        return { label: gestures.OTHER_BLOCK_LABEL, other: true, enabled: enabled, tag: tag };
      }
      if (LIST_TAGS[tag]) {
        enabled.ul = true;
        enabled.ol = true;
        enabled.p = tagOf(unit) === "li" && !unit.nextElementSibling;
      } else {
        Object.keys(enabled).forEach(function (k) {
          enabled[k] = true;
        });
      }
      return { label: TYPE_LABELS[tag], other: false, enabled: enabled, tag: tag };
    }

    function replaceBlock(oldEl, nextEl) {
      if (oldEl === session.anchor) {
        session.anchor = nextEl;
        session.block = nextEl;
        if (protect && typeof protect.rebindTo === "function") protect.rebindTo(nextEl);
      } else {
        var entry = runEntryOf(oldEl);
        if (entry) entry.el = nextEl;
      }
      rememberSession();
      return nextEl;
    }

    /**
     * The one function every block type goes through. The menu, the hotkeys
     * and the Markdown shortcuts each call typeActions[tag], which lands here.
     *
     * @returns {boolean} true when the block changed
     */
    function applyType(tag) {
      var state = typeState();
      if (state.other || !state.enabled[tag]) return false;
      var range = liveRange();
      var unit = range ? unitOf(range.startContainer) : session.caretUnit;
      if (!unit) return false;
      var block = blockOf(unit);
      var current = tagOf(block);
      if (current === tag && !(tag === "p" && tagOf(unit) === "li")) return false;
      var caret = saveCaret();
      pushHistory();
      var caretBlockIndex = sessionBlocks().indexOf(block);
      var moved = null;
      structural("type:" + tag, function () {
        if (LIST_TAGS[current] && LIST_TAGS[tag]) {
          replaceBlock(block, blocks.swapTag(block, tag));
        } else if (LIST_TAGS[current] && tag === "p") {
          var items = unitsOf(block);
          if (items.length === 1) {
            var p = replaceBlock(block, blocks.swapTag(block, "p"));
            var only = p.firstElementChild;
            while (only.firstChild) p.insertBefore(only.firstChild, only);
            p.removeChild(only);
            ensureLine(p);
          } else {
            var para = doc.createElement("p");
            while (unit.firstChild) para.appendChild(unit.firstChild);
            ensureLine(para);
            block.removeChild(unit);
            insertAfterBlock(block, para);
            markSplit(block, para);
            moved = para;
          }
        } else if (LIST_TAGS[tag]) {
          var list = replaceBlock(block, blocks.swapTag(block, tag));
          var li = doc.createElement("li");
          while (list.firstChild) li.appendChild(list.firstChild);
          ensureLine(li);
          list.appendChild(li);
        } else {
          replaceBlock(block, blocks.swapTag(block, tag));
        }
      });
      if (moved) setCaret(moved, 0);
      else if (caret) {
        void caretBlockIndex;
        restoreCaret(caret);
      }
      if (protect && typeof protect.snapshot === "function") protect.snapshot();
      announce(TYPE_LABELS[tag]);
      refreshBar();
      return true;
    }

    var typeActions = {};
    gestures.BLOCK_TYPES.forEach(function (t) {
      typeActions[t.tag] = function () {
        return applyType(t.tag);
      };
    });

    // "# " and the rest, typed at the start of a block. Its own history step,
    // so Cmd-Z gives back the typed characters (brief R6).
    function maybeShortcut() {
      var range = liveRange();
      if (!range || !range.collapsed) return false;
      var unit = unitOf(range.startContainer);
      if (!unit || tagOf(unit) === "li") return false;
      var head = doc.createRange();
      head.setStart(unit, 0);
      head.setEnd(range.startContainer, range.startOffset);
      var tag = gestures.markdownShortcutFor(head.toString().replace(/ /g, " "));
      if (!tag || !typeState().enabled[tag]) return false;
      closeBurst();
      pushHistory(true);
      epoch.write("editing.run:shortcut", function () {
        head.deleteContents();
        ensureLine(unit);
      });
      setCaret(unit.firstChild && unit.firstChild.nodeType === 3 ? unit.firstChild : unit, 0);
      markDirtyAt(unit);
      var changed = applyTypeNoHistory(tag);
      return changed;
    }

    function applyTypeNoHistory(tag) {
      var saved = session.history.suspend;
      session.history.suspend = true;
      try {
        return applyType(tag);
      } finally {
        session.history.suspend = saved;
      }
    }

    // ---- session history (Task 2.4) --------------------------------------------

    // One step of the session history. Each block's markup is SHARED with
    // the step before it when that block did not change: the new string is
    // compared, then dropped in favour of the one already held, so a step
    // costs only the blocks it changed (code_lead 11). `cost` is what this
    // step added.
    function stateNow() {
      var h = session.history;
      var prev = h.undo.length ? h.undo[h.undo.length - 1] : null;
      var cost = 0;
      function share(held, now) {
        if (typeof held === "string" && held === now) return held;
        cost += now ? now.length : 0;
        return now;
      }
      var anchorHtml = session.container ? null : share(prev && prev.anchorHtml, session.anchor.innerHTML);
      var run = session.run.map(function (r, i) {
        var was = prev && prev.run[i];
        return { tag: tagOf(r.el), html: share(was && was.html, r.el.innerHTML), moved: r.moved };
      });
      return {
        anchorTag: session.container ? null : tagOf(session.anchor),
        anchorHtml: anchorHtml,
        run: run,
        caret: saveCaret(),
        cost: cost
      };
    }

    // Keep the undo stack within SESSION_HISTORY_MAX steps and, as a guard,
    // SESSION_HISTORY_MAX_CHARS of markup. The newest step always stays.
    function trimHistory(h) {
      var total = 0;
      h.undo.forEach(function (st) {
        total += st.cost || 0;
      });
      while (h.undo.length > 1 && (h.undo.length > SESSION_HISTORY_MAX || total > SESSION_HISTORY_MAX_CHARS)) {
        total -= h.undo.shift().cost || 0;
      }
    }

    /** The characters of markup the session history holds, each string once. */
    function historyChars() {
      if (!session || !session.history) return 0;
      var seen = new Set();
      var total = 0;
      function add(str) {
        if (typeof str !== "string" || seen.has(str)) return;
        seen.add(str);
        total += str.length;
      }
      session.history.undo.concat(session.history.redo).forEach(function (st) {
        add(st.anchorHtml);
        st.run.forEach(function (b) {
          add(b.html);
        });
      });
      return total;
    }

    function pushHistory(force) {
      if (!isRun() || session.history.suspend) return;
      var h = session.history;
      if (h.burst && !force) closeBurst();
      h.undo.push(stateNow());
      trimHistory(h);
      h.redo = [];
    }

    // A typing burst is one step: its state before the first keystroke goes on
    // the stack, and a pause of TYPING_BURST_IDLE_MS ends it.
    function noteTyping() {
      if (!isRun() || session.history.suspend) return;
      var h = session.history;
      if (!h.burst) {
        h.undo.push(stateNow());
        trimHistory(h);
        h.redo = [];
        h.burst = { timer: null };
      }
      if (h.burst.timer && win) win.clearTimeout(h.burst.timer);
      if (win) {
        h.burst.timer = win.setTimeout(function () {
          if (session && session.history === h) closeBurst();
        }, TYPING_BURST_IDLE_MS);
      }
    }

    function closeBurstOf(open) {
      if (open && open.history && open.history.burst && open.history.burst.timer && win) win.clearTimeout(open.history.burst.timer);
    }

    function closeBurst() {
      if (!session) return;
      var h = session.history;
      if (h.burst && h.burst.timer && win) win.clearTimeout(h.burst.timer);
      h.burst = null;
    }

    function applyState(state) {
      epoch.write("editing.run:history", function () {
        if (!session.container) {
          if (tagOf(session.anchor) !== state.anchorTag) replaceBlock(session.anchor, blocks.swapTag(session.anchor, state.anchorTag));
          session.anchor.innerHTML = state.anchorHtml;
        }
        session.run.slice().forEach(function (r) {
          removeRunBlock(r.el);
        });
        var prev = session.anchor;
        state.run.forEach(function (b) {
          var el = doc.createElement(b.tag);
          el.innerHTML = b.html;
          insertAfterBlock(prev, el, b.moved);
          prev = el;
        });
      });
      rememberSession();
      restoreCaret(state.caret);
      afterStructural();
    }

    function historyStep(intent) {
      if (!isRun()) return false;
      closeBurst();
      var h = session.history;
      var from = intent === gestures.HISTORY.UNDO ? h.undo : h.redo;
      var to = intent === gestures.HISTORY.UNDO ? h.redo : h.undo;
      if (!from.length) return false;
      var target = from.pop();
      to.push(stateNow());
      applyState(target);
      return true;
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

    var ALLOWED_FORMATS = { formatBold: 1, formatItalic: 1 };

    /**
     * Every edit in the host comes through here first. Anything outside the
     * anchor and the run is refused; anything that crosses a block edge is
     * cancelled and written by the layer.
     */
    function onRunBeforeInput(event) {
      if (!isRun() || markers.isInsideOverlay(event.target)) return;
      var type = String(event.inputType || "");
      if (session.composing || type === "insertCompositionText") return;
      var refuse = function () {
        if (typeof event.preventDefault === "function") event.preventDefault();
        counters.refused += 1;
      };
      var sel = liveRange();
      if (!rangeInSession(sel) || !rangeInSession(targetRange(event))) {
        // A Backspace at the anchor's start reaches into the page block before
        // it; that is the refused edge, not a guard hit worth more than that.
        refuse();
        return;
      }
      if (type === "historyUndo" || type === "historyRedo") {
        refuse();
        historyStep(type === "historyUndo" ? gestures.HISTORY.UNDO : gestures.HISTORY.REDO);
        return;
      }
      if (type === "insertParagraph" || type === "insertLineBreak") {
        refuse();
        var shift =
          type === "insertLineBreak" ||
          !!(session.lastKey && session.lastKey.key === "Enter" && session.lastKey.shiftKey);
        runEnter(shift);
        return;
      }
      if (/^delete/.test(type)) {
        var key = /Forward$/.test(type) ? "Delete" : "Backspace";
        var spans = sel && !sel.collapsed && unitOf(sel.startContainer) !== unitOf(sel.endContainer);
        if (spans) {
          refuse();
          pushHistory();
          deleteSpan();
          return;
        }
        if (type === "deleteContentBackward" || type === "deleteContentForward") {
          var edge = runEdgeDelete(key);
          if (edge) refuse();
          else noteTyping();
        } else noteTyping();
        return;
      }
      if (type === "insertFromPaste" || type === "insertFromDrop" || type === "insertFromPasteAsQuotation" || type === "insertFromYank") {
        refuse();
        var data = event.dataTransfer && typeof event.dataTransfer.getData === "function" ? event.dataTransfer.getData("text/plain") : null;
        if (data === null || data === undefined) data = typeof event.data === "string" ? event.data : "";
        if (data && !session.pasteHandled) insertPlain(data);
        session.pasteHandled = false;
        return;
      }
      if (/^format/.test(type)) {
        if (!ALLOWED_FORMATS[type]) refuse();
        return;
      }
      if (type === "insertText" || type === "insertReplacementText") {
        var text = typeof event.data === "string" ? event.data : "";
        if (text && overCeiling(0, utf8Length(text))) {
          refuse();
          refuseAtCeiling();
          return;
        }
        if (sel && !sel.collapsed && unitOf(sel.startContainer) !== unitOf(sel.endContainer)) {
          refuse();
          pushHistory();
          deleteSpan();
          if (text) {
            epoch.write("editing.run:type_over", insertTextAtCaret.bind(null, text));
            afterStructural();
          }
          return;
        }
        noteTyping();
        return;
      }
      // Anything else an engine may send (insertOrderedList, insertHorizontalRule,
      // and the rest): not a gesture this tool has, so it does nothing.
      if (/^insert/.test(type) && type !== "insertText") refuse();
    }

    function onRunPaste(event) {
      if (!isRun() || markers.isInsideOverlay(event.target)) return;
      if (typeof event.preventDefault === "function") event.preventDefault();
      if (!rangeInSession(liveRange())) return;
      var cd = event.clipboardData;
      var text = cd && typeof cd.getData === "function" ? cd.getData("text/plain") : "";
      session.pasteHandled = true;
      if (text) insertPlain(text);
      if (win) {
        win.setTimeout(function () {
          if (session) session.pasteHandled = false;
        }, 0);
      }
    }

    function onRunDrop(event) {
      if (!isRun() || markers.isInsideOverlay(event.target)) return;
      if (typeof event.preventDefault === "function") event.preventDefault();
      var dt = event.dataTransfer;
      var text = dt && typeof dt.getData === "function" ? dt.getData("text/plain") : "";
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
      setCaret(point.startContainer, point.startOffset);
      session.pasteHandled = true;
      insertPlain(text);
      if (win) {
        win.setTimeout(function () {
          if (session) session.pasteHandled = false;
        }, 0);
      }
    }

    // A cut that reaches outside the session copies nothing and deletes
    // nothing; one inside it is deleted by the guard like any spanning delete.
    function onRunCut(event) {
      if (!isRun() || markers.isInsideOverlay(event.target)) return;
      if (!rangeInSession(liveRange()) && typeof event.preventDefault === "function") event.preventDefault();
    }

    // A composition cannot be cancelled. One that starts outside the session
    // has the block it lands in put back when it ends.
    function onRunCompositionStart(event) {
      if (!isRun()) return;
      var range = liveRange();
      if (range && !inSession(range.startContainer)) {
        var el = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
        var block = selection.blockFor(el) || el;
        session.stray = { el: block, html: block.innerHTML };
        return;
      }
      session.composing = true;
    }

    function onRunCompositionEnd() {
      if (!isRun()) return;
      if (session.stray) {
        var stray = session.stray;
        session.stray = null;
        epoch.write("editing.run:stray_composition", function () {
          stray.el.innerHTML = stray.html;
        });
        commit({ reason: "composition outside" });
        return;
      }
      session.composing = false;
      markDirtyAt(liveRange() ? liveRange().startContainer : null);
      if (protect && typeof protect.snapshot === "function") protect.snapshot();
      captureTyping();
    }

    function onRunInput(event) {
      if (!isRun()) return;
      if (session.composing) {
        keepUnfinishedWord();
        return;
      }
      var type = String((event && event.inputType) || "");
      var range = liveRange();
      if (range) markDirtyAt(range.startContainer);
      if (type === "insertText" && event.data === " " && maybeShortcut()) return;
      captureTyping();
      refreshBar();
    }

    // A word an input method has not finished is kept in this browser only: a
    // crash loses nothing, and nobody is sent half a word.
    function keepUnfinishedWord() {
      var range = liveRange();
      if (isRun() && range) markDirtyAt(range.startContainer);
      session.record.keyWhileComposing(readSitting());
    }

    // Cmd-A inside a session selects the session, not the host.
    function selectSession() {
      var units = sessionUnits();
      if (!units.length) return false;
      var r = doc.createRange();
      r.setStart(units[0], 0);
      var last = units[units.length - 1];
      r.setEnd(last, last.childNodes.length);
      var sel = win.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      return true;
    }

    function platform() {
      var nav = win && win.navigator ? win.navigator : null;
      var p = nav ? String(nav.platform || nav.userAgent || "") : "";
      return /Mac|iPhone|iPad/.test(p) ? "mac" : "other";
    }

    /**
     * The run session's own keys, asked before the gesture table. True when
     * the key was the session's.
     */
    function onRunKeydown(event) {
      if (!isRun()) return false;
      var mod = event.metaKey === true || event.ctrlKey === true;
      var chord = gestures.blockTypeChord({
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
        typeActions[chord]();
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
      var range = liveRange();
      if (range) {
        var unit = unitOf(range.startContainer);
        if (unit) session.caretUnit = unit;
      }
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

    function bootCommands() {
      if (booted || !doc || typeof doc.execCommand !== "function") return false;
      booted = true;
      // The library's one page-level stylesheet says what <not-bold> means, and
      // it is otherwise only installed the first time a comment is painted. A
      // reviewer who un-bolds something before commenting on anything would
      // then get a record and no visible change, so it is asked for here, where
      // the first formatting command in this document goes through.
      if (highlights && typeof highlights.ensureStylesheet === "function") {
        try {
          highlights.ensureStylesheet();
        } catch (err) {
          // An engine without the Highlight API fails loud on paint, not here:
          // a missing rule costs the reset its rendering and nothing else.
          void err;
        }
      }
      BOOT_COMMANDS.forEach(function (row) {
        try {
          doc.execCommand(row.command, false, row.value);
        } catch (err) {
          // Not every engine implements every boot command, and none of them
          // is load-bearing on its own: styleWithCSS is a preference about the
          // markup execCommand emits, and cleanMarkup canonicalizes the output
          // either way.
          void err;
        }
      });
      return true;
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
      if (session && (session.block === block || (isRun() && inSession(block)))) return sessionInfo();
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
      var anchorEl = found ? found.anchor : anchorBlockFor(block);
      if (!blocks.canHoldRun(anchorEl)) return openLegacy(block, existing);
      return openRun(anchorEl, { existing: existing, caretEl: caretEl });
    }

    // The outstanding edit a block belongs to: its own, or its whole list's.
    function editOn(block) {
      if (!reviewId || !block) return null;
      var whole = anchorBlockFor(block);
      return finder.editOn(block) || (whole === block ? null : finder.editOn(whole));
    }

    /** Today's single-block session. */
    function openLegacy(block, existing) {
      bootCommands();
      // RE-ENTRY. `before` comes off the record, never off the page: the page
      // now says the reviewer's last committed wording, and capturing it here
      // is exactly the drift R29 forbids.
      var item = existing;
      if (!item) {
        item = editRules.openedEdit(capture(block), originFor(block));
        // The draft exists the moment edit state does, so the first keystroke
        // is not the first durable thing. It is removed again if the reviewer
        // leaves without changing anything.
        records.open(item);
      }
      var before = { text: item[record.FIELD.BEFORE], html: item[record.FIELD.BEFORE_HTML] };

      session = {
        mode: MODE.LEGACY,
        block: block,
        itemId: item[record.FIELD.ID],
        before: before,
        composing: false,
        // The last key seen while this block was open. onBeforeInput reads it
        // because an input event carries no modifier state and WebKit reports
        // Shift-Enter with the same inputType as a bare Enter.
        lastKey: null,
        wasNew: !existing,
        startedAt: Date.now()
      };
      // No tag: a single block never writes the fields of an edit with blocks.
      session.record = editRules.createEditSession({
        item: item,
        isNew: !existing,
        start: { before: before, anchorTag: "", isContainer: false, hadRunFields: false, hasUnseenRun: false },
        opened: readSitting(),
        records: records
      });
      rememberSession();

      applyEditableAttrs(block);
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

    function applyEditableAttrs(block) {
      epoch.write("editing.enter", function () {
        Object.keys(EDITABLE_ATTRS).forEach(function (name) {
          block.setAttribute(name, EDITABLE_ATTRS[name]);
        });
      });
    }

    function clearEditableAttrs(block) {
      epoch.write("editing.leave", function () {
        Object.keys(EDITABLE_ATTRS).forEach(function (name) {
          block.removeAttribute(name);
        });
      });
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
      if (isRun()) return rebindRun(el);
      if (session.block === el) return false; // same node, same listeners
      session.block = el;
      applyEditableAttrs(el);
      bindBlock(el);
      rememberSession();
      positionFrame();
      return true;
    }

    /**
     * Protection rebuilt the run after a repaint: the session moves onto the
     * blocks it built, and the host (which the repaint may have replaced) is
     * made editable again.
     */
    function rebindRun(el) {
      var built = protect && typeof protect.protectedBlocks === "function" ? protect.protectedBlocks() : null;
      if (!built) {
        if (el !== session.anchor && !session.container) {
          session.anchor = el;
          session.block = el;
        }
      } else {
        session.anchor = built.anchor;
        session.block = built.anchor;
        var old = session.run;
        session.run = built.run.map(function (b, i) {
          return { el: b, moved: (old[i] && old[i].moved) || null, stored: null, dirty: true };
        });
      }
      var host = blocks.hostFor(session.anchor, session.placement);
      if (host !== session.host || !host.hasAttribute(markers.EDIT_HOST_ATTR)) {
        session.host = host;
        session.hostAttrs = {};
        applyHostAttrs(host);
        bindBlock(host);
      }
      markAllDirty();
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
        blockId: session.block.id || null,
        before: session.before ? session.before.text : null,
        editState: false
      };
      if (isRun()) {
        var t = typeState();
        info.anchorTag = session.container ? null : tagOf(session.anchor);
        info.placement = session.placement;
        info.runTags = session.run.map(function (r) {
          return tagOf(r.el);
        });
        info.menuLabel = t.label;
        info.menuDisabled = t.other;
        info.enabledTypes = t.enabled;
        info.ceilingRatio = session.size.ratio();
        info.historyDepth = session.history.undo.length;
        info.redoDepth = session.history.redo.length;
        info.historyChars = historyChars();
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
      if (isRun()) {
        blockHandles.push(listeners.on(block, "beforeinput", onRunBeforeInput, false, LISTENER_GROUP));
        blockHandles.push(listeners.on(block, "input", onRunInput, false, LISTENER_GROUP));
        blockHandles.push(listeners.on(block, "paste", onRunPaste, false, LISTENER_GROUP));
        blockHandles.push(listeners.on(block, "drop", onRunDrop, false, LISTENER_GROUP));
        blockHandles.push(listeners.on(block, "cut", onRunCut, false, LISTENER_GROUP));
        blockHandles.push(listeners.on(block, "compositionstart", onRunCompositionStart, false, LISTENER_GROUP));
        blockHandles.push(listeners.on(block, "compositionend", onRunCompositionEnd, false, LISTENER_GROUP));
        return;
      }
      // beforeinput comes FIRST because it is the only one of these that can
      // still say no. The break the reviewer typed is written by this file, not
      // by the engine: see onBeforeInput.
      blockHandles.push(listeners.on(block, "beforeinput", onBeforeInput, false, LISTENER_GROUP));
      blockHandles.push(listeners.on(block, "input", onInput, false, LISTENER_GROUP));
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

    function onCompositionStart() {
      if (session) session.composing = true;
    }

    function onCompositionEnd() {
      if (!session) return;
      session.composing = false;
      captureTyping();
    }

    function onInput() {
      // During IME composition the block holds half-composed text. Recording it
      // would ship it as the reviewer's exact wording, so the capture waits for
      // compositionend, which is one event away.
      if (!session) return;
      if (session.composing) keepUnfinishedWord();
      else captureTyping();
    }

    /**
     * Enter, before the engine gets it.
     *
     * THE BUG THIS EXISTS FOR. A reviewer put a paragraph into edit state, put
     * the caret mid-sentence and pressed Enter meaning "new paragraph". The
     * record said line break. Not always: only in Firefox. A <p> cannot legally
     * contain a <p>, so every engine improvises, and they improvise differently
     * (the measurements are in gestures.breakIntentFor). Left alone, which
     * break reached the agent depended on which browser the reviewer opened.
     *
     * The normalizer is not the place to paper over this. A nested block really
     * is a paragraph break and a <br> really is a line break, and the contract,
     * AGENTS.md and the Markdown writing rules all lean on that holding. What
     * was missing was upstream: the layer never said what Enter meant, so each
     * engine decided. It says so here.
     *
     * Nothing else is intercepted. Every other inputType is the engine's, the
     * way typing has always been.
     */
    function onBeforeInput(event) {
      // Mid-composition the IME owns the block, and Enter there is the IME
      // accepting a candidate rather than the reviewer asking for a break.
      if (!session || session.composing) return;
      var intent = gestures.breakIntentFor({
        inputType: event.inputType,
        // WebKit calls Shift-Enter `insertParagraph` too, so the input event
        // cannot tell the two apart on its own. The Enter keydown that produced
        // it can, and onKeydown parked it on the session one event ago.
        shiftKey: !!(session.lastKey && session.lastKey.key === "Enter" && session.lastKey.shiftKey)
      });
      if (!intent) return;
      if (typeof event.preventDefault === "function") event.preventDefault();
      if (!insertBreak(intent)) return;
      // TWO THINGS THE ENGINE'S OWN `input` EVENT WOULD HAVE DONE, AND CANNOT
      // NOW: cancelling beforeinput cancels the input event with it.
      //
      //  1. Protection's layer three snapshots the block on every input and
      //     keyup, which is what keeps its mutation observer from reading the
      //     reviewer's own typing as a repaint and restoring it away. Without
      //     this line the break goes in, the observer fires one microtask
      //     later, and layer three writes the unbroken paragraph back over it.
      //     Synchronously, and before the capture, for that ordering.
      //  2. The record is written on every keystroke (R1: every keystroke is
      //     durable). Without this the break is on the page and in no record.
      if (protect && typeof protect.snapshot === "function") protect.snapshot(session.block);
      captureTyping();
    }

    /**
     * Writes one break into the open block and leaves the caret after it.
     *
     * @param {string} intent a gestures.BREAK value
     * @returns {boolean} true when the block changed
     */
    function insertBreak(intent) {
      var shape = breakShapeFor(intent);
      if (!shape || !session || !win || !doc) return false;
      if (typeof win.getSelection !== "function" || typeof doc.createRange !== "function") return false;
      var sel = win.getSelection();
      if (!sel || sel.rangeCount === 0) return false;
      var range = sel.getRangeAt(0);
      var block = session.block;
      var inside = range.commonAncestorContainer;
      if (inside !== block && !(typeof block.contains === "function" && block.contains(inside))) return false;

      range.deleteContents();
      var caret = shape.tag === "br" ? writeLineBreak(range, block) : writeParagraphBreak(range, block, shape.tag);
      if (!caret) return false;
      sel.removeAllRanges();
      sel.addRange(caret);
      return true;
    }

    /**
     * A line break: one <br>, plus the padding <br> the engines all insist on.
     *
     * A <br> that ends a block has no line of its own to sit on, so every
     * engine writes a second one behind it and eats that second one again on
     * the next character typed. Doing the same thing here is what makes the
     * reviewer's new line visible at all, and it costs nothing in the record:
     * a trailing break normalizes away.
     */
    function writeLineBreak(range, block) {
      var br = doc.createElement("br");
      range.insertNode(br);
      if (atEndOfBlock(br, block)) {
        br.parentNode.insertBefore(doc.createElement("br"), br.nextSibling);
      }
      var caret = doc.createRange();
      caret.setStartAfter(br);
      caret.collapse(true);
      return caret;
    }

    /**
     * A paragraph break: the words from the caret to the end of the block the
     * caret is in move into a new block of their own.
     *
     * The block the caret is in, not the region: a second Enter inside a
     * paragraph this file already split has to split THAT paragraph, or every
     * break nests one level deeper than the last.
     *
     * An empty side gets a <br> for the same reason writeLineBreak does: an
     * empty block is not a line the caret can be on. It normalizes away too, so
     * an Enter with nothing typed after it is still not a change to the
     * document.
     */
    function writeParagraphBreak(range, block, tag) {
      var container = nearestBlockIn(range.startContainer, block);
      var tail = doc.createElement(tag);
      var rest = doc.createRange();
      rest.setStart(range.startContainer, range.startOffset);
      rest.setEnd(container, container.childNodes.length);
      tail.appendChild(rest.extractContents());
      if (!hasAnyContent(tail)) tail.appendChild(doc.createElement("br"));
      if (!hasAnyContent(container)) container.appendChild(doc.createElement("br"));
      if (container === block) block.appendChild(tail);
      else container.parentNode.insertBefore(tail, container.nextSibling);
      var caret = doc.createRange();
      caret.setStart(tail, 0);
      caret.collapse(true);
      return caret;
    }

    // The nearest block-level element the node sits in, stopping at the region.
    // The tag vocabulary is the normalizer's, because the normalizer is what
    // reads the result back as a paragraph break (D9's one normalizer).
    function nearestBlockIn(node, region) {
      var el = node && node.nodeType === 1 ? node : node ? node.parentNode : null;
      while (el && el !== region) {
        var tag = typeof el.tagName === "string" ? el.tagName.toLowerCase() : "";
        if (normalize.isBlockTag(tag)) return el;
        el = el.parentNode;
      }
      return region;
    }

    // Is there anything after this node, anywhere up to the region's edge?
    // An empty text node is not anything: inserting into the middle of a text
    // node splits it and leaves one behind.
    function atEndOfBlock(node, block) {
      var walk = node;
      while (walk && walk !== block) {
        for (var sib = walk.nextSibling; sib; sib = sib.nextSibling) {
          if (isContentNode(sib)) return false;
        }
        walk = walk.parentNode;
      }
      return true;
    }

    function hasAnyContent(el) {
      for (var child = el.firstChild; child; child = child.nextSibling) {
        if (isContentNode(child)) return true;
      }
      return false;
    }

    function isContentNode(node) {
      if (!node) return false;
      if (node.nodeType === 3 || node.nodeType === 4) return String(node.nodeValue || "") !== "";
      return node.nodeType === 1;
    }

    // Every keystroke, synchronously, before anything else. What a key does to
    // the record's state is edit-session.ts.
    function captureTyping() {
      if (!session) return;
      if (isRun()) captureRunTyping();
      else session.record.key(readSitting());
      if (session && session.endRefused) refreshBar();
      positionFrame();
    }

    // The run session's keystroke: the whole sitting into the record, every
    // time, with only the dirty blocks rebuilt. A long run's keystroke is
    // written on a pause (draft-clock.ts); a block change, and the keystroke
    // that takes a ready record back, write at once.
    function captureRunTyping(options) {
      var isBlockChange = !!(options && options.now);
      // A block change measures the record afresh; a key only estimates.
      if (isBlockChange) session.size = editRules.createSizeLimit(measureCommitted);
      noteSize(readSitting());
      var isSent = session.record.item()[record.FIELD.STATE] === record.STATE.READY;
      session.draft.key(session.bytes, isBlockChange || isSent);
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
      var sitting = readSitting();
      if (open.draft) open.draft.cancel();
      session = null;
      var outcome = open.record.commit(sitting, { isLeaving: isLeaving });
      if (outcome.kind === "refused" && !isLeaving) {
        session = open;
        session.endRefused = true;
        refreshBar();
        return null;
      }
      closeBurstOf(open);
      if (open.barRaf && win && win.cancelAnimationFrame) win.cancelAnimationFrame(open.barRaf);
      unbindBlock();
      if (open.mode === MODE.RUN) {
        clearHostAttrs(open);
        removeEmptyBlocks(open);
        hidePlaceholder();
      } else clearEditableAttrs(open.block);
      hideFrame();
      if (outcome.kind === "unchanged" && open.wasNew) finder.forget(open.itemId);
      else {
        finder.remember(
          open.itemId,
          open.block,
          (open.run || []).flatMap(function (r) {
            return r.el.parentNode ? [r.el] : [];
          })
        );
      }
      records.retry();
      if (outcome.kind === "committed" && open.mode === MODE.RUN) announce(ANNOUNCE.COMMIT);
      protect.release(open.block);
      return outcome.kind === "committed" ? outcome.item : null;
    }

    // Nothing the layer added stays on the page without words: an empty new
    // block, and an empty item in a list, never reached the record.
    function removeEmptyBlocks(open) {
      epoch.write("editing.run:tidy", function () {
        open.run.forEach(function (r) {
          if (!r.el.parentNode) return;
          if (LIST_TAGS[tagOf(r.el)]) {
            unitsOf(r.el).forEach(function (li) {
              if (tagOf(li) === "li" && isEmptyUnit(li)) li.parentNode.removeChild(li);
            });
          }
          if (r.stored === null) r.el.parentNode.removeChild(r.el);
        });
      });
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
        var unit = range ? unitOf(range.startContainer) : session.caretUnit;
        // A bullet with others beside it: only that bullet goes. The list is
        // one block, so taking the block would take every bullet with it.
        var item = deletableItemAt(range ? range.startContainer : unit);
        if (item) {
          pushHistory();
          var nested = tagOf(item) !== "li";
          var above = nested ? item.parentNode : item.previousElementSibling;
          var below = nested ? null : item.nextElementSibling;
          structural("delete_item", function () {
            item.parentNode.removeChild(item);
          });
          var tail = above ? textNodes(above).pop() : null;
          if (tail) setCaret(tail, tail.nodeValue.length);
          else if (above) setCaret(above, above.childNodes.length);
          else if (below) setCaret(below, 0);
          var after = liveRange();
          session.caretUnit = (after && unitOf(after.startContainer)) || session.caretUnit;
          return null;
        }
        var target = unit ? blockOf(unit) : null;
        if (target && target !== session.anchor) {
          pushHistory();
          var prev = sessionBlocks()[sessionBlocks().indexOf(target) - 1];
          structural("delete_block", function () {
            removeRunBlock(target);
          });
          var last = prev ? textNodes(prev).pop() : null;
          if (last) setCaret(last, last.nodeValue.length);
          else if (prev) setCaret(prev, 0);
          return null;
        }
        if (session.run.length || session.container) return null;
      }
      if (!reviewId) return null;
      var el = block || (session ? session.block : null);
      if (!el) return null;
      if (session && session.block === el) {
        if (isRun() && (session.run.length || session.container)) return null;
        // Leaving edit state without committing an edit: the deletion IS the
        // record. What waits is saved first, for a delete that is refused.
        if (session.draft) session.draft.flush();
        return takeBack.deleteBlock(el, records.current(session.itemId) || session.record.item());
      }
      return takeBack.deleteBlock(el, itemFor(el));
    }

    // ------------------------------------------------------------------------
    // Formatting (R24, R31)
    // ------------------------------------------------------------------------

    /**
     * Applies one formatting command inside a write epoch. The wrapper is not
     * optional: execCommand mutates the DOM, and an unwrapped mutation
     * schedules a replay pass that then sees its own change.
     *
     * THE BUG THIS WAS REWORKED FOR. A reviewer selected a phrase that is bold
     * through the page's own stylesheet and pressed B. Every engine wrote
     * <span style="font-weight: normal">, cleanMarkup dropped the style
     * attribute on the way into the record, the leftover bare span is not a
     * structural difference, and the commit compared equal to its own before.
     * The page changed under the reviewer's cursor and no row appeared in the
     * rail (Ken, 2026-08-23). Widening the comparison to keep the style
     * attribute is not available: replay would then write one back onto the
     * reviewer's page, which is what R35 exists to prevent.
     *
     * So the layer says which way the button is going and writes the markup
     * itself, exactly as it now does for Enter. What the engine is still
     * trusted with is the tag surgery it was chosen for: splitting a selection
     * that starts inside a <strong> and ends outside it.
     *
     * @param {string} command one of COMMANDS
     * @returns {Object} {command, applied, intent}
     */
    function format(command, value) {
      if (!Object.prototype.hasOwnProperty.call(COMMANDS, command)) {
        throw new Error("editing.format: " + String(command) + " is not one of the commands R24 allows");
      }
      if (!doc || typeof doc.execCommand !== "function") {
        return { command: command, applied: false, reason: "no execCommand in this environment" };
      }
      bootCommands();
      // Read BEFORE anything moves: after the command has run, "is it bold" is
      // a question about the result rather than about what the reviewer meant.
      var intent = gestures.formatIntentFor({ command: command, active: commandActive(command) });
      var applied = epoch.write("editing.format:" + command, function () {
        if (intent === gestures.FORMAT.REMOVE) return removeFormat(command, value);
        return applyFormat(command, value);
      });
      // A formatting change is a change, so it is captured the same way a
      // keystroke is: the record's markup moves, its text does not, and the
      // commit reads that as kind format_only.
      if (isRun()) {
        markAllDirty();
        if (protect && typeof protect.snapshot === "function") protect.snapshot();
      }
      captureTyping();
      return { command: command, applied: applied === true, intent: intent };
    }

    /**
     * Does the selection already carry this format?
     *
     * queryCommandState answers off the COMPUTED style, so it says yes for text
     * that is bold through a <strong> and for text that is bold through a rule
     * in the page's stylesheet. That is the right question: the reviewer is
     * looking at the words, not at the markup. Measured true in all three
     * engines for both, on 2026-08-23.
     */
    // The block a formatting command acts in: the open block, or in a run
    // session the unit the caret is in.
    function formatScope() {
      if (!session) return null;
      if (!isRun()) return session.block;
      var range = liveRange();
      return (range && unitOf(range.startContainer)) || session.caretUnit || session.anchor;
    }

    function commandActive(command) {
      if (!doc || typeof doc.queryCommandState !== "function") return false;
      try {
        return doc.queryCommandState(command) === true;
      } catch (err) {
        // Some engines throw rather than answer when there is no selection to
        // ask about. No selection is not "already formatted".
        return false;
      }
    }

    /**
     * Bold, on words that are not bold yet.
     *
     * A reset the reviewer put there earlier is them having said these words
     * are NOT bold. Asking for bold again is them taking that back, and taking
     * it back is the whole change: the words go straight back to inheriting
     * whatever the page says, and the markup returns to what it was before the
     * un-bold. So bold, un-bold, bold leaves no record, which is right, because
     * nothing about the document is different.
     *
     * Only when there is no marker to take back does the engine get the job.
     * It is still the right tool for it: a selection that starts inside a
     * <strong> and ends outside it is the case this file kept execCommand for.
     *
     * @returns {boolean} true when the block changed
     */
    function applyFormat(command, value) {
      if (unwrapResets(command)) return true;
      return doc.execCommand(command, false, value === undefined ? null : value) === true;
    }

    /**
     * Removes every reset marker for this command that the selection touches.
     *
     * @returns {boolean} true when one was there
     */
    function unwrapResets(command) {
      var tag = formatShapeFor(command, gestures.FORMAT.REMOVE);
      var block = formatScope();
      if (!tag || !block || typeof block.querySelectorAll !== "function") return false;
      var range = selectionRange(block);
      if (!range) return false;
      var found = block.querySelectorAll(tag);
      var changed = false;
      for (var i = found.length - 1; i >= 0; i -= 1) {
        if (!coversContents(range, found[i])) continue;
        if (unwrap(found[i])) changed = true;
      }
      return changed;
    }

    /**
     * Does the selection cover ALL of this element's words?
     *
     * All of them, deliberately. Taking the marker out is taking back a
     * statement about the whole run, so it is only the right answer when the
     * reviewer selected the whole run. A selection of half a marked phrase
     * falls through to the engine instead, which nests the emphasis inside the
     * marker, and that reads correctly both ways: the marked run is still not
     * bold, and the half inside it now is.
     */
    function coversContents(range, el) {
      if (typeof range.compareBoundaryPoints !== "function") return false;
      var contents = doc.createRange();
      contents.selectNodeContents(el);
      // Down to the same kind of boundary a selection has, which is a position
      // inside a text node. selectNodeContents leaves the boundary on the
      // element, and "before the first child" sorts BEFORE "at character 0 of
      // that child", so an untouched comparison reports a selection of exactly
      // these words as not covering them.
      var first = edgeNode(el, "firstChild");
      var last = edgeNode(el, "lastChild");
      if (first) contents.setStart(first, 0);
      if (last) contents.setEnd(last, endOffsetOf(last));
      try {
        return (
          range.compareBoundaryPoints(range.START_TO_START, contents) <= 0 &&
          range.compareBoundaryPoints(range.END_TO_END, contents) >= 0
        );
      } catch (err) {
        // Two ranges in different documents cannot be compared. Neither can be
        // this one and a marker in the block the session is open on.
        return false;
      }
    }

    // The deepest first or last descendant, so a boundary can be put where a
    // selection would put one.
    function edgeNode(el, which) {
      var node = el;
      while (node && node[which]) node = node[which];
      return node === el ? null : node;
    }

    function endOffsetOf(node) {
      if (node.nodeType === 3 || node.nodeType === 4) return String(node.nodeValue || "").length;
      return node.childNodes ? node.childNodes.length : 0;
    }

    // The reviewer's selection, when it is inside the block. Null otherwise:
    // a command with nothing selected has nothing to act on.
    function selectionRange(block) {
      if (!win || typeof win.getSelection !== "function") return null;
      var sel = win.getSelection();
      if (!sel || sel.rangeCount === 0) return null;
      var range = sel.getRangeAt(0);
      var inside = range.commonAncestorContainer;
      if (inside !== block && !(typeof block.contains === "function" && block.contains(inside))) return null;
      return range;
    }

    /**
     * Bold, on words that already look bold. Whatever the engine reached for,
     * the page and the record get this tool's one spelling.
     *
     * Two things have to be true when this returns, and the engines leave
     * neither of them true on their own:
     *
     *  1. No style attribute is on the reviewed element (R35). Chromium,
     *     Firefox and WebKit all write one here, because HTML has no tag that
     *     means "not bold".
     *  2. Something in the markup SAYS the words are not bold, or the commit
     *     compares equal to its own before and the reviewer's change is thrown
     *     away. Firefox writes nothing at all when it is italic that has to
     *     come off text a stylesheet made italic, so the marker is the only
     *     thing that records that gesture at all.
     *
     * @returns {boolean} true when the block changed
     */
    function removeFormat(command, value) {
      // Whose style attribute is whose. A page author may already have written
      // one of these on their own markup, and this tool does not rewrite markup
      // nobody touched; taking the list first is what tells the engine's new
      // ones from theirs, exactly rather than by guessing.
      var authors = resetStyled(command);
      var ran = doc.execCommand(command, false, value === undefined ? null : value) === true;
      var converted = convertResets(command, authors);
      if (converted) return true;
      // Nothing to convert: either the engine took a tag off (a real change the
      // structural comparison can already see) or it did nothing. Either way,
      // if the words STILL look bold, the page's stylesheet is what is doing it
      // and only the marker can say otherwise.
      if (!commandActive(command)) return ran;
      return wrapSelection(command) || ran;
    }

    /**
     * The engine's <span style="font-weight: normal"> becomes <not-bold>.
     *
     * The declaration is read off the element and then removed, so the page
     * never keeps a style attribute this tool's command caused. A span that
     * said nothing else is replaced outright; one that carries a class of the
     * page author's own keeps its tag inside the marker, because nothing here
     * is allowed to throw away the page's markup.
     *
     * @returns {number} how many elements were converted
     */
    function convertResets(command, skip) {
      var tag = formatShapeFor(command, gestures.FORMAT.REMOVE);
      var block = formatScope();
      if (!tag) return 0;
      var styled = resetStyled(command);
      var property = command === COMMANDS.bold ? "font-weight" : "font-style";
      var converted = 0;
      var last = null;
      for (var i = 0; i < styled.length; i += 1) {
        var el = styled[i];
        if (skip && skip.indexOf(el) !== -1) continue;
        el.style.removeProperty(property);
        if (!String(el.getAttribute("style") || "").trim()) el.removeAttribute("style");
        var marker = doc.createElement(tag);
        el.parentNode.insertBefore(marker, el);
        if (el.tagName.toLowerCase() === "span" && el.attributes.length === 0) {
          while (el.firstChild) marker.appendChild(el.firstChild);
          el.parentNode.removeChild(el);
        } else {
          marker.appendChild(el);
        }
        converted += 1;
        last = marker;
      }
      // Moving nodes leaves the selection where the engine put it in some
      // engines and collapses it in others. The words the reviewer just changed
      // are what they expect to still be selected.
      if (last) selectContents(last);
      return converted;
    }

    // Every element in the block whose own style attribute says this format is
    // off, in document order.
    function resetStyled(command) {
      var block = formatScope();
      if (!block || typeof block.querySelectorAll !== "function") return [];
      var styled = block.querySelectorAll("[style]");
      var out = [];
      for (var i = 0; i < styled.length; i += 1) {
        if (declaresReset(styled[i], command)) out.push(styled[i]);
      }
      return out;
    }

    // Does this element's own style attribute say the format is off?
    function declaresReset(el, command) {
      if (!el || !el.style) return false;
      if (command === COMMANDS.bold) return normalize.isNotBoldWeight(el.style.fontWeight);
      return normalize.isNotItalicStyle(el.style.fontStyle);
    }

    /**
     * Wraps the selection in the reset tag. The last resort, and the only thing
     * that records the gesture when the engine declined to do anything.
     *
     * extractContents rather than surroundContents: a selection that starts
     * inside an <em> and ends outside it is not surroundable, and it is exactly
     * the selection execCommand was kept for. It is the same technique the
     * paragraph break above uses.
     *
     * @returns {boolean} true when the block changed
     */
    function wrapSelection(command) {
      var tag = formatShapeFor(command, gestures.FORMAT.REMOVE);
      var block = formatScope();
      if (!tag || !block || !doc) return false;
      var range = selectionRange(block);
      if (!range || range.collapsed) return false;
      // Already marked, by a conversion a moment ago or by an earlier gesture.
      // A second marker around the first would change nothing and read as
      // noise in the markup the agent is handed.
      if (closestTag(range.commonAncestorContainer, tag, block)) return false;
      var marker = doc.createElement(tag);
      marker.appendChild(range.extractContents());
      range.insertNode(marker);
      selectContents(marker);
      return true;
    }

    // The nearest ancestor with this tag name, stopping at the region's edge.
    function closestTag(node, tag, block) {
      var el = node && node.nodeType === 1 ? node : node ? node.parentNode : null;
      while (el) {
        if (typeof el.tagName === "string" && el.tagName.toLowerCase() === tag) return el;
        if (el === block) return null;
        el = el.parentNode;
      }
      return null;
    }

    // The element's children take its place. Returns false when there was
    // nothing to unwrap.
    function unwrap(el) {
      if (!el || !el.parentNode) return false;
      var parent = el.parentNode;
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
      if (typeof parent.normalize === "function") parent.normalize();
      return true;
    }

    function selectContents(el) {
      if (!win || !doc || typeof win.getSelection !== "function") return false;
      var sel = win.getSelection();
      if (!sel) return false;
      var range = doc.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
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
      closeBurstOf(open);
      if (open.draft) open.draft.cancel();
      unbindBlock();
      if (open.mode === MODE.RUN) clearHostAttrs(open);
      else clearEditableAttrs(open.block);
      protect.release(open.block);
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
      var holder = inSession(block) ? blockOf(block) : session.anchor;
      pushHistory();
      var p = newParagraph();
      structural("write_here", function () {
        insertAfterBlock(holder, p);
        setCaret(p, 0);
      });
      setCaret(p, 0);
      refreshBar();
      return sessionInfo();
    }

    // The placeholder is drawn in the layer's own root over the empty block,
    // never in the page, and it goes on the first keystroke.
    function updatePlaceholder(unit) {
      var show = !!session && isRun() && !!unit && unit !== session.anchor && blockOf(unit) !== session.anchor && isEmptyUnit(unit);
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
      var p = newParagraph();
      structural("start_of_page", function () {
        insertAfterBlock(container, p);
      });
      setCaret(p, 0);
      refreshBar();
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
          typeActions[t.tag]();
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
      Object.keys(COMMANDS).forEach(function (command) {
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
        barParts.typeBtn.textContent = t.label;
        barParts.typeBtn.disabled = t.other;
        barParts.typeBtn.setAttribute("aria-disabled", t.other ? "true" : "false");
        barParts.rows.forEach(function (row) {
          var tag = row.getAttribute("data-lahe-type");
          var on = !!t.enabled[tag];
          row.setAttribute("aria-disabled", on ? "false" : "true");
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
        var unit = range ? unitOf(range.startContainer) : null;
        var inAnchor = unit && blockOf(unit) === session.anchor;
        oneItem = !!deletableItemAt(range ? range.startContainer : null);
        barParts.remove.disabled = !!inAnchor && session.run.length > 0 && !oneItem;
        updatePlaceholder(unit);
      }
      // An end was refused, and the words are still in this page only.
      if (session && session.endRefused && records.waiting().indexOf(session.itemId) !== -1) {
        hintText = NOT_SAVED;
        notice = true;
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
      var host = session.host;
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

    // The blocks the frame wraps: every block the sitting created or changed,
    // plus the caret's block. An untouched anchor stays outside it.
    function framedElements() {
      if (!session) return [];
      if (!isRun()) return [session.block];
      var out = [];
      var anchorChanged =
        !session.container &&
        (tagOf(session.anchor) !== session.anchorTag || anchorVersion().html !== session.openedAnchorHtml);
      if (anchorChanged) out.push(session.anchor);
      session.run.forEach(function (r) {
        out.push(r.el);
      });
      var range = liveRange();
      var unit = range ? unitOf(range.startContainer) : null;
      var caretBlock = unit ? blockOf(unit) : null;
      if (!caretBlock && !out.length && !session.container) caretBlock = session.anchor;
      if (caretBlock && out.indexOf(caretBlock) === -1) out.push(caretBlock);
      return out;
    }

    function unionRect(list) {
      var box = null;
      list.forEach(function (el) {
        if (!el || typeof el.getBoundingClientRect !== "function") return;
        var r = el.getBoundingClientRect();
        if (!box) box = { top: r.top, left: r.left, right: r.right, bottom: r.bottom };
        else {
          box.top = Math.min(box.top, r.top);
          box.left = Math.min(box.left, r.left);
          box.right = Math.max(box.right, r.right);
          box.bottom = Math.max(box.bottom, r.bottom);
        }
      });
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
      var rect = unionRect(framedElements()) || session.block.getBoundingClientRect();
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
      var above = contentBottomAbove(framedElements(), frameTop);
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
        var below = contentTopBelow(framedElements(), frameBottom);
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
      for (var i = 1; i < list.length; i += 1) {
        if (list[i] && first.compareDocumentPosition(list[i]) & 2) first = list[i];
      }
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
      var last = list[0];
      for (var i = 1; i < list.length; i += 1) {
        if (list[i] && last.compareDocumentPosition(list[i]) & 4) last = list[i];
      }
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
      if (session && session.block) bindBlock(isRun() ? session.host : session.block);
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
        inEditedBlock:
          !!session &&
          !!event.target &&
          (isRun() ? inSession(event.target) : session.block === event.target || session.block.contains(event.target))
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
        if (session.host && typeof session.host.focus === "function") session.host.focus({ preventScroll: true });
        else if (session.block && typeof session.block.focus === "function") session.block.focus({ preventScroll: true });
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
      if (event.isComposing || event.keyCode === 229) return;
      if (markers.isInsideOverlay(event.target)) {
        chordFromRail(event);
        return;
      }
      // Parked for onBeforeInput, which fires next and cannot see the modifiers
      // that produced it. Every key, not only Enter, so a stale Shift from an
      // earlier press cannot turn a later paragraph break into a line break.
      if (session) session.lastKey = { key: event.key, shiftKey: event.shiftKey === true };
      if (session && !event.metaKey && !event.ctrlKey && !event.altKey) askReveal();
      if (isRun() && onRunKeydown(event)) return;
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
      if (sync && event && event.type === "beforeunload" && typeof sync.mayLeave === "function") sync.mayLeave();
      else if (sync && typeof sync.commitOnUnload === "function") sync.commitOnUnload();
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
      EDITABLE_ATTRS: EDITABLE_ATTRS,
      COMMANDS: COMMANDS,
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
      capture: capture,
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
      setBlockType: function (tag) {
        return typeActions[tag] ? typeActions[tag]() : false;
      },
      typeActions: typeActions,
      historyStep: historyStep,
      counters: counters,
      items: function () {
        return store.read(reviewId);
      }
    };
  }

  return {
    FORMATTING_MECHANISM: FORMATTING_MECHANISM,
    FRAME_CLASS: FRAME_CLASS,
    BAR_CLASS: BAR_CLASS,
    FRAME_STYLE: FRAME_STYLE,
    COMMANDS: COMMANDS,
    BOOT_COMMANDS: BOOT_COMMANDS,
    EDITABLE_ATTRS: EDITABLE_ATTRS,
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
    SESSION_HISTORY_MAX: SESSION_HISTORY_MAX,
    TYPING_BURST_IDLE_MS: TYPING_BURST_IDLE_MS,
    SESSION_HISTORY_MAX_CHARS: SESSION_HISTORY_MAX_CHARS,
    counters: counters,
    TOOL_ATTR: markers.TOOL_ATTR,
    BREAK_SHAPE: BREAK_SHAPE,
    breakShapeFor: breakShapeFor,
    FORMAT_SHAPE: FORMAT_SHAPE,
    formatShapeFor: formatShapeFor,
    capture: capture,
    createEditing: createEditing
  };
});
