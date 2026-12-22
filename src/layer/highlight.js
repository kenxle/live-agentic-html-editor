/*
 * read-when: Changing how comment highlights are painted, or when a highlight is missing or alters the page.
 */

// Highlights that do not change the page, and the library's one contact
// surface with the page's own document.
//
// Owner: 1D. Implements architecture D8 (highlights that do not change the
// page), which grounds R14 (the library does not change how the page looks) and
// part of R15 (it keeps working while the page changes underneath).
//
// ---------------------------------------------------------------------------
// The rule: NO WRAPPER ELEMENTS, EVER
// ---------------------------------------------------------------------------
//
// A comment highlight paints through the CSS Custom Highlight API, which colors
// a Range without putting anything in the DOM. The alternative, wrapping the
// range in a span, fails twice over: it mutates the DOM the page's own
// framework is diffing, and the wrapper leaks into any markup a record carries.
// So there is no code path here that creates an element inside reviewed
// content, and ranked test 18 scores it from the outside: every block's
// bounding rectangle and the page's scrollHeight are identical with and without
// the library.
//
// This is the one capability with a browser floor. Current Chrome, Edge,
// Safari, and Firefox all have the API; anything older fails loud here rather
// than silently leaving comments unpainted.
//
// ---------------------------------------------------------------------------
// D8's ONE named exception, and it lives in this file
// ---------------------------------------------------------------------------
//
// ::highlight() rules only work from a stylesheet in the page's own document; a
// shadow root cannot provide them. So the library adds exactly one page-level
// stylesheet, marked as the library's, and removed on teardown. That is the
// only page-level stylesheet the library ever adds, and ranked test 18 asserts
// the count rather than asserting zero.
//
// It holds the namespaced highlight rules and, since 2026-08-23, two more:
// what <not-bold> and <not-italic> mean. They are here for the same reason the
// highlight rules are, which is that a page-level rule is the only place they
// can work from, and they are safe here for a reason of their own: they can
// only ever match an element the library itself put on the page at the
// reviewer's request. The reasoning is beside them, at STYLE_TEXT.
//
// The highlight names are namespaced (`lahe-`) so a page using the API itself
// cannot collide with ours, and ours cannot quietly overwrite theirs.
//
// The library's UI (boxes, rail, pick-mode outline) does NOT go here in the
// page's document: it goes inside one closed shadow root, which this file also
// owns because it is the same question. One host element, created once, marked
// as the library's, holding everything the library draws. The page's CSS cannot
// reach into it and its CSS cannot reach the page.
//
// Print: the whole shadow surface (the rail, the boxes, the pick outline, the
// tab panes, all of it) is one host, so hiding it for print is one `:host`
// rule scoped to `@media print`, added inside the shadow root when the surface
// is built. The wash the highlight rules above paint is scoped the other way,
// to `@media not print`, for the same reason: a printed page is the document
// changing hands, not the document plus what a reviewer marked up on it.
//
// Dual-environment module. See docs/CONTRACTS.md, "How a shared module loads".
(function (root, factory) {
  "use strict";
  var browser = typeof window !== "undefined" && !!window.document;
  if (browser) {
    root.LAHE = root.LAHE || {};
    root.LAHE.highlight = factory(root.LAHE.markers, root.LAHE.normalize, root.LAHE.anchor);
  } else {
    module.exports = factory(
      require("../shared/markers.js"),
      require("../shared/normalize.js"),
      require("./anchor.js")
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (markers, normalize, anchor) {
  "use strict";

  // The namespace. Every name the library registers starts with this, so a page
  // that uses the Custom Highlight API for its own purposes is untouched.
  var PREFIX = "lahe-";

  var NAME = {
    // A passage a comment is attached to.
    COMMENT: PREFIX + "comment",
    // The one whose box is open. Quieter than a selection, louder than the rest.
    ACTIVE: PREFIX + "comment-active",
    // "Here it is": the passage a card was just clicked to find. It lasts about
    // a second and a half and then it is gone, so it never becomes a third
    // permanent state a reviewer has to learn.
    EMPHASIS: PREFIX + "emphasis",
    // "This is what just changed." Painted on a block whose words are new or
    // different after the agent's rebuild, and gone a couple of seconds later.
    // The two names after it are the same mark, fading: see CHANGED_STEPS.
    CHANGED: PREFIX + "changed",
    CHANGED_FADING: PREFIX + "changed-fading",
    CHANGED_FAINT: PREFIX + "changed-faint",
    // "This is probably where your comment went." The point ladder's best
    // guess, when the words a comment was made on are no longer on the page and
    // no stamp identifies the element. It is a guess, so it must not look like
    // a find: see the rule beside its style below.
    PROBABLE: PREFIX + "comment-probable"
  };
  var NAMES = [
    NAME.COMMENT,
    NAME.ACTIVE,
    NAME.EMPHASIS,
    NAME.CHANGED,
    NAME.CHANGED_FADING,
    NAME.CHANGED_FAINT,
    NAME.PROBABLE
  ];

  // How long the "here it is" wash stays up. Long enough to find with the eye
  // after a smooth scroll, short enough that it cannot be mistaken for state.
  var EMPHASIS_MS = 1500;

  // How long a changed block stays lit. Long enough to find with the eye on a
  // page that just replaced itself, short enough that it is gone before the
  // reviewer starts reading and cannot be mistaken for a state of the record.
  var CHANGED_MS = 2500;

  // The fade, as steps rather than as a transition.
  //
  // A ::highlight() rule is not an element and engines do not animate one
  // reliably, so the mark is moved between three rules of decreasing strength
  // and then removed. Three steps read as a fade at this duration; more would be
  // more timers for something nobody is watching closely.
  //
  // Each entry is {at: fraction of the hold, name}. Under
  // prefers-reduced-motion the steps are skipped: the mark holds at full
  // strength for the same time and then goes, so the information is identical
  // and nothing moves.
  var CHANGED_STEPS = [
    { at: 0.55, name: NAME.CHANGED_FADING },
    { at: 0.8, name: NAME.CHANGED_FAINT }
  ];

  // Changed marks live under their own key prefix, so a block's change paint
  // and a record's comment paint are separate entries and clearing one never
  // disturbs the other. No record id can collide with it.
  var CHANGED_PREFIX = "__lahe_changed__:";

  // The one reserved key in the painted map. An item's own paint is keyed by its
  // record id, so the emphasis rides on a key no record can have: emphasizing a
  // passage must not disturb the comment highlight already on it.
  var EMPHASIS_KEY = "__lahe_emphasis__";

  // The marked page-level stylesheet. Both attributes matter: `data-lahe` is
  // the one spelling of "this node is ours" that the normalizer strips, and
  // `data-lahe-highlight` is what ranked test 18 identifies the ONE allowed
  // page-level addition by.
  var STYLE_ID = "lahe-highlight-styles";
  var STYLE_ATTR = "data-lahe-highlight";

  // The shadow host. Fixed and zero-weight in layout terms: a fixed element is
  // out of flow, so it cannot move a block or change scrollHeight, and pointer
  // events pass through it except where the library actually draws something.
  //
  // The id is markers.OVERLAY_ROOT_ID, not a second spelling of the same idea.
  // There is ONE host on the page and this module owns it: the rail mounts
  // inside this root rather than creating a host of its own, which is also the
  // one host 2D's remount contract re-creates.
  var SURFACE_ID = markers.OVERLAY_ROOT_ID;

  // Hides the whole surface for print. Lives inside the surface's own closed
  // root and reads :host, which from in there means "the element this shadow
  // root belongs to": the one div at SURFACE_ID, so the rail, the comment
  // boxes, the pick-mode outline and everything else the library ever draws
  // goes with it, without naming any of them.
  var PRINT_HOST_STYLE_TEXT = ["@media print {", "  :host { display: none !important; }", "}"].join("\n");

  // Present mode, and the same one-rule trick as print for the same reason: the
  // rail, the collapsed pill, the toast column, the comment boxes, the selection
  // pill and the pick outline are all descendants of the one host, so hiding the
  // host hides every one of them without this module naming any of them. The
  // reviewer is presenting the page and nothing of the tool's belongs on the
  // screen behind them. See setHidden.
  var HIDDEN_ATTR = "data-lahe-hidden";
  var HIDDEN_HOST_STYLE_TEXT = [":host([" + HIDDEN_ATTR + "]) { display: none !important; }"].join("\n");

  // Highlight colors, as light a touch as a highlight can be and still read.
  // Written with color-mix-free plain rgba so a page-level stylesheet cannot
  // depend on anything the host page defines.
  //
  // THE PAGE-SIDE MARKS ARE THE ACCENT, NOT THE AMBER. The rail spends amber on
  // one thing only, "this needs you", and a commented passage does not need
  // anyone: it is a selection the reviewer made. An amber wash on the page and
  // an amber pill in the rail inches away are two languages for one colour, and
  // the reviewer has to learn which is which. So the wash is the same indigo the
  // rail's accent is, and it reads as ours rather than as a warning.
  // Wrapped in one `@media not print` condition rather than left bare: a
  // printed page is the document changing hands, and a reviewer's wash over
  // someone else's sentence does not belong in what gets handed over. Printing
  // the page is also the moment the wash would be least useful even to the
  // reviewer, since nothing on paper is clickable back to the comment it marks.
  // Wrapping is deliberate over deleting the rules outright: under screen media
  // the three rules are unchanged, and this is still the one page-level
  // stylesheet holding only namespaced highlight rules (D8), just scoped to
  // when they should paint.
  var STYLE_TEXT = [
    "@media not print {",
    "::highlight(" + NAME.COMMENT + ") {",
    "  background-color: rgba(60, 86, 165, 0.15);",
    "  color: inherit;",
    "}",
    "::highlight(" + NAME.ACTIVE + ") {",
    "  background-color: rgba(60, 86, 165, 0.26);",
    "  color: inherit;",
    "}",
    // The same accent again, at its strongest, and NOTHING that moves: no
    // animation, no outline, no border. A wash cannot shift the page's layout,
    // which is D8's whole point, and a flashing page is not an answer to "where
    // is this comment".
    "::highlight(" + NAME.EMPHASIS + ") {",
    "  background-color: rgba(60, 86, 165, 0.38);",
    "  color: inherit;",
    "}",
    // THE CHANGED MARK IS THE ONE YELLOW, and it is yellow on purpose. The
    // indigo above is the reviewer's own language: I selected this, I commented
    // here. A change is not theirs, it is the agent answering them, and it has
    // to be legible as something else at a glance. A highlighter yellow is what
    // a person reaches for when they mark what moved, it cannot be confused
    // with the indigo wash an inch away, and it still reads as a mark over text
    // rather than as an alarm.
    //
    // Translucent, like the rest: the words underneath are the point, and a
    // wash never changes a single measurement on the page (D8).
    "::highlight(" + NAME.CHANGED + ") {",
    "  background-color: rgba(250, 204, 21, 0.55);",
    "  color: inherit;",
    "}",
    "::highlight(" + NAME.CHANGED_FADING + ") {",
    "  background-color: rgba(250, 204, 21, 0.32);",
    "  color: inherit;",
    "}",
    "::highlight(" + NAME.CHANGED_FAINT + ") {",
    "  background-color: rgba(250, 204, 21, 0.14);",
    "  color: inherit;",
    "}",
    // A GUESS MUST NOT LOOK LIKE A FIND. This is the comment wash at less than
    // half its strength with a dashed underline through it, so a reviewer
    // scanning the page can tell at a glance which marks the tool is sure of.
    // The card says the word "probable" beside it; this is the same statement
    // made on the page.
    //
    // Two properties and no more. A ::highlight() rule only honours a short
    // list, and the list is not the same in every engine: background-color and
    // text-decoration are the two that Chromium, Firefox and WebKit all paint,
    // so the whole treatment is built from those. Anything else (a border, an
    // outline, a box-shadow) is ignored by at least one of them and would leave
    // the guess looking exactly like a find there.
    //
    // No dark-scheme twin, for the same reason none of the rules above has one:
    // these are translucent washes over the page's own text, and the text keeps
    // its own colour, so the mark reads the same over a white page and a black
    // one. The scheme switch (SCHEME_ATTR) is for the surfaces the library
    // draws itself, which have their own backgrounds to get wrong.
    "::highlight(" + NAME.PROBABLE + ") {",
    "  background-color: rgba(60, 86, 165, 0.06);",
    "  text-decoration: underline dashed rgba(60, 86, 165, 0.7);",
    "  color: inherit;",
    "}",
    "}",
    // D8's exception, second half, added 2026-08-23.
    //
    // These two rules are the only thing in this file that is not a highlight,
    // and they are here because they are the same question: a page-level rule
    // is the only place they can work from. HTML has no element that means "not
    // bold", so a reviewer taking bold off a phrase that a page stylesheet made
    // bold has nothing to say it with. The layer writes <not-bold> (see the
    // mint note in normalize.js) and these rules are what make it true on the
    // page. Without them the reviewer presses B, a record appears in the rail,
    // and the words in front of them do not change.
    //
    // D8's guarantee is intact: the page still renders exactly as it does
    // without the library, because these can only match an element the library
    // itself put there at the reviewer's request. They go with the sheet on
    // teardown, like everything else here.
    normalize.NOT_BOLD_TAG + " { font-weight: normal; }",
    normalize.NOT_ITALIC_TAG + " { font-style: normal; }"
  ].join("\n");

  // Free writing's one rule (docs/features/20260928.01_free_writing, plan
  // Task 2.1), in the same page-level sheet after STYLE_TEXT. A writing session
  // makes the anchor's parent editable, and the edit frame is the focus
  // indicator, so the host's own focus ring is hidden. It matches only the
  // attribute the layer sets on the host and takes off at commit, so it never
  // matches the page's own markup (D8). Kept apart from STYLE_TEXT, which is
  // the highlight rules and the two reset rules and nothing else.
  var EDIT_HOST_RULE =
    "[" + markers.EDIT_HOST_ATTR + "]:focus, [" + markers.EDIT_HOST_ATTR + "]:focus-visible { outline: none; }";

  // ---------------------------------------------------------------------------
  // Which scheme the library draws in
  // ---------------------------------------------------------------------------
  //
  // THE PAGE DECIDES, NOT THE OS. The system preference is the right signal for
  // an application that owns its window and the wrong one for a tool sitting
  // over someone else's page: with the OS in dark and the reviewed page in light
  // (the common case, because most apps ship no dark stylesheet), every surface
  // the library draws becomes a black slab on a white page, which is the loudest
  // possible way to be a polite overlay.
  //
  // So the page's own effective background is sampled and the scheme matched to
  // it. The system preference is the tiebreak, used only when the page says
  // nothing readable, which is what a transparent body over a transparent root
  // amounts to.
  var SCHEME_ATTR = "data-lahe-scheme";

  // How wide a berth everything else has to give the rail, in CSS pixels,
  // published on the ONE page-level host as a custom property.
  //
  // The rail is resizable, so its width is no longer a number another file can
  // hardcode. The rail writes this whenever its width changes (overlay.js) and
  // the other surfaces read it back (comments.js: the anchored box and the
  // selection pill). It lives HERE because the host it is written on is this
  // file's, and because a property name spelled twice is a property name that
  // will eventually be spelled two ways.
  //
  // It is the rail's width PLUS the gap it keeps from the viewport edge, so a
  // reader can treat it as "distance from the right edge that is spoken for".
  var RAIL_ALLOWANCE_PROP = "--lahe-rail-allowance";

  /** rgb()/rgba() as {r,g,b,a}, or null for anything else (including keywords). */
  function parseColor(value) {
    if (!value || typeof value !== "string") return null;
    var m = value.replace(/\s+/g, "").match(/^rgba?\((\d+),(\d+),(\d+)(?:,([\d.]+))?\)$/i);
    if (!m) return null;
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] === undefined ? 1 : Number(m[4])
    };
  }

  /** Perceived lightness, 0 (black) to 1 (white). The sRGB luma weights. */
  function luminance(color) {
    return (0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b) / 255;
  }

  // ---------------------------------------------------------------------------
  // The typing fence
  // ---------------------------------------------------------------------------

  /**
   * True for the things a person types into: the fields the fence is for.
   *
   * @param {any} node the event's real target, inside the closed root
   * @returns {boolean}
   */
  function isTypingTarget(node) {
    if (!node || node.nodeType !== 1) return false;
    var tag = node.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    return node.isContentEditable === true;
  }

  /**
   * Keys typed into the library's own text fields stay in the library.
   *
   * A keyboard-driven page decides "is someone typing" by reading
   * document.activeElement and asking whether it is an input, a textarea, or
   * contenteditable. reveal.js is the one that caught this, and any deck or app
   * with document-level hotkeys does the same thing. Everything the library
   * draws lives inside a CLOSED shadow root, and the browser retargets focus
   * across a shadow boundary: from the page's side the active element is the
   * plain host div, which is not editable. So the page decides nobody is typing
   * and handles the key, and a space pressed mid-sentence in a comment advances
   * the slide.
   *
   * CALL THIS ON EVERY SHADOW ROOT THE LIBRARY OPENS, not just the outermost
   * one. Retargeting happens at each boundary, and a CLOSED root hides its
   * nodes from listeners outside it on composedPath() as well as on target.
   * Measured in Chromium with a field in a closed root nested inside another
   * closed root: at the inner root's own listener both target and
   * composedPath()[0] are the TEXTAREA, and at the OUTER root's listener both
   * are the inner host DIV. That is why the first version of this fence, which
   * sat only on the surface root, held for a comment box anchored on the page
   * and did nothing at all for the rail's own fields (the card's editable note,
   * the follow-up composers, the page note), which live in the rail's nested
   * root. Ken found it by correcting a comment in the rail on a reveal deck and
   * watching the deck change slides.
   *
   * The fence sits on the roots rather than in each box because a root is a
   * boundary the page can see across: every text field the library grows inside
   * one is covered without anyone remembering to cover it, and there is one
   * place to read when this behavior is in question.
   *
   * Stopping at the innermost root also stops the event completely, so a page
   * that listens on window rather than on document is covered by the same line.
   *
   * Bubbling phase, so the field's own handlers at the target have already run:
   * Cmd-Enter still commits a comment and Escape still closes a box. Never
   * preventDefault, because typing must still type.
   *
   * The library's own document-level handlers are unaffected. comments.js and
   * editing.js both register their keydown in the CAPTURE phase
   * (listeners.on(target, "keydown", fn, true, ...)), so they run on the way
   * down, before this listener ever sees the event.
   *
   * Keys aimed at non-text chrome pass through untouched: a reviewer who
   * clicked a rail button and then pressed an arrow key still expects the page
   * to move.
   *
   * Hand edits are out of scope by construction. They happen in the page's own
   * DOM, where a contenteditable block is exactly what the page already checks
   * for.
   *
   * @param {ShadowRoot} root a closed shadow root the library owns
   * @returns {void}
   */
  function fenceTypingKeys(root) {
    if (!root || typeof root.addEventListener !== "function") return;
    var stop = function (event) {
      var path = typeof event.composedPath === "function" ? event.composedPath() : null;
      var target = (path && path[0]) || event.target;
      if (isTypingTarget(target)) event.stopPropagation();
    };
    root.addEventListener("keydown", stop);
    root.addEventListener("keyup", stop);
    root.addEventListener("keypress", stop);
  }

  function systemScheme(win) {
    if (win && typeof win.matchMedia === "function") {
      try {
        if (win.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
      } catch (e) {
        // A window with no media-query support says nothing, which is light.
      }
    }
    return "light";
  }

  /**
   * The scheme the library should draw in on THIS page.
   *
   * @returns {"light"|"dark"}
   */
  function schemeForPage(doc, win) {
    if (!doc || typeof win === "undefined" || !win || typeof win.getComputedStyle !== "function") {
      return systemScheme(win);
    }
    var candidates = [doc.body, doc.documentElement];
    for (var i = 0; i < candidates.length; i += 1) {
      if (!candidates[i]) continue;
      var color = parseColor(win.getComputedStyle(candidates[i]).backgroundColor);
      // A fully transparent background is the page declining to answer, so the
      // next candidate is asked and the system preference is the last word.
      if (!color || color.a < 0.5) continue;
      return luminance(color) < 0.5 ? "dark" : "light";
    }
    return systemScheme(win);
  }

  // How much bigger than the reviewer's own words a whole-element paint of a
  // container may be. The same number, for the same reason, as comments.js's
  // PAINT_MAX_TEXT_RATIO: a legitimate whole-element paint is about the size
  // of what the reviewer chose (they picked the element, so its words ARE the
  // quote), and the failure refused here is categorical, a one-line quote
  // against a container of every paragraph on the page.
  var WHOLE_PAINT_MAX_RATIO = 2;

  /**
   * Should this paint be refused because it covers far more than the
   * reviewer's words?
   *
   * Only a range over the WHOLE contents of one element is judged, and only
   * when the element is a container of two or more blocks with words. A single
   * block is always a passage, however short the quote inside it: a reworded
   * paragraph is still painted whole. A range the reviewer drew over their own
   * words starts and ends inside text, and is never judged at all.
   *
   * The yardstick is the quote, not "is this the whole page". A <main> stops
   * being the whole page the moment a header outside it has words, and it is
   * still every paragraph a one-line comment should not wash
   * (docs/features/20260928.03_oversized_records, cause 3, and its review).
   *
   * @param {Range} range
   * @param {string|null|undefined} quote the item's own words; no quote, no
   *   judgment (a changed-block mark, a jump's emphasis with nothing to compare)
   */
  function refusesWholePaint(range, quote) {
    if (typeof quote !== "string" || !range) return false;
    var start = range.startContainer;
    if (!start || start !== range.endContainer || start.nodeType !== 1) return false;
    if (range.startOffset !== 0) return false;
    var count = start.childNodes ? start.childNodes.length : 0;
    if (range.endOffset !== count) return false;
    return refusesWholeElement(start, quote);
  }

  /**
   * Would a paint over this element's whole contents be refused for this
   * quote? The element half of refusesWholePaint, for a caller that has the
   * element and not yet a range: replay asks it before taking a stamp as a
   * certain place (replay.js, stampedPlace), so a record the highlighter would
   * never paint is reported lost rather than found and bare.
   *
   * @param {Element} element
   * @param {string|null|undefined} quote as for refusesWholePaint
   * @returns {boolean}
   */
  function refusesWholeElement(element, quote) {
    if (typeof quote !== "string" || !element) return false;
    if (!anchor || typeof anchor.isContainerOfBlocks !== "function") return false;
    if (!anchor.isContainerOfBlocks(element)) return false;
    var have = normalize.normalizeText(anchor.wordsOf(element) || "").length;
    var want = normalize.normalizeText(quote).length;
    return have > want * WHOLE_PAINT_MAX_RATIO;
  }

  function createHighlights(options) {
    var opts = options || {};
    var doc = opts.document || (typeof document !== "undefined" ? document : null);

    // id -> {name, range}. One entry per item, so clearing one item's paint is
    // a lookup rather than a re-scan.
    var painted = Object.create(null);
    // Present mode. While it is on, the surface is display:none and NOTHING is
    // registered in CSS.highlights, so the page behind the presenter carries no
    // wash of any kind. The ranges themselves are kept, so coming back puts
    // every mark back where it was rather than re-resolving anchors.
    var hidden = false;
    var styleNode = null;
    var surfaceHost = null;
    var surfaceRoot = null;
    var surfaceStyles = Object.create(null);

    function global() {
      return typeof window !== "undefined" ? window : null;
    }

    // The API, or an honest answer about why not. Checked as a function rather
    // than remembered as a flag so a test can ask.
    function supported() {
      var g = global();
      if (!g || !doc) return false;
      return !!(g.CSS && g.CSS.highlights && typeof g.Highlight === "function");
    }

    function requireSupport() {
      if (!supported()) {
        throw new Error(
          "highlight: this browser has no CSS Custom Highlight API (CSS.highlights and Highlight). " +
            "Comment highlights need it, and wrapping the range in an element instead is exactly what D8 forbids. " +
            "Current Chrome, Edge, Safari, and Firefox all have it."
        );
      }
    }

    // ------------------------------------------------------------------------
    // D8's named exception: one page-level stylesheet
    // ------------------------------------------------------------------------

    function ensureStylesheet() {
      if (!doc) return null;
      if (styleNode && styleNode.parentNode) return styleNode;
      var existing = doc.getElementById(STYLE_ID);
      if (existing) {
        styleNode = existing;
        return styleNode;
      }
      var el = doc.createElement("style");
      el.id = STYLE_ID;
      el.setAttribute(STYLE_ATTR, "");
      markers.markChrome(el);
      el.textContent = STYLE_TEXT + "\n" + EDIT_HOST_RULE;
      (doc.head || doc.documentElement).appendChild(el);
      styleNode = el;
      return styleNode;
    }

    function removeStylesheet() {
      if (styleNode && styleNode.parentNode) styleNode.parentNode.removeChild(styleNode);
      styleNode = null;
      roomRule = null;
      roomPx = 0;
    }

    // ROOM TO WRITE AT THE BOTTOM OF THE PAGE (free writing, fix H2). While a
    // writing session is open, the page needs to scroll far enough that the
    // line being typed sits above the edit bar. The room is one rule in the
    // stylesheet above, a blank `:root::after` box of a set height: it comes
    // after everything the page draws, it is not a node (so nothing in the
    // page's own markup changes and capture never sees it), and with no
    // session the rule is not in the sheet at all, so the page's own layout is
    // exactly its own. The height is set through the CSSOM rather than by
    // rewriting the sheet's text, so shrinking it on every scroll is cheap.
    var roomRule = null;
    var roomPx = 0;

    function setPageRoom(px) {
      var want = Math.max(0, Math.round(Number(px) || 0));
      var node = ensureStylesheet();
      var sheet = node && node.sheet;
      if (!sheet) return 0;
      var rules = sheet.cssRules;
      var at = -1;
      for (var i = 0; roomRule && i < rules.length; i += 1) if (rules[i] === roomRule) at = i;
      if (!want) {
        if (at !== -1) sheet.deleteRule(at);
        roomRule = null;
        roomPx = 0;
        return 0;
      }
      if (at === -1) {
        var index = sheet.insertRule(
          "@media not print { :root::after { content: \"\"; display: block; height: " +
            want +
            "px; pointer-events: none; } }",
          rules.length
        );
        roomRule = sheet.cssRules[index];
      } else if (roomRule.cssRules && roomRule.cssRules[0]) {
        roomRule.cssRules[0].style.height = want + "px";
      }
      roomPx = want;
      return roomPx;
    }

    function pageRoom() {
      return roomRule ? roomPx : 0;
    }

    // ------------------------------------------------------------------------
    // Painting
    // ------------------------------------------------------------------------

    function registryFor(name) {
      var g = global();
      var current = g.CSS.highlights.get(name);
      if (!current) {
        current = new g.Highlight();
        g.CSS.highlights.set(name, current);
      }
      return current;
    }

    // Rebuilds one name's Highlight from the ranges we still hold. Rebuilding
    // rather than deleting is deliberate: a Highlight whose last range is
    // removed stays registered and empty, so `CSS.highlights` keeps a stable
    // set of names and a test can tell "nothing painted" from "never ran".
    function rebuild(name) {
      var g = global();
      var highlight = registryFor(name);
      highlight.clear();
      // Hidden means hidden: the entries stay in `painted` and none of them is
      // handed to the registry, so a paint made while presenting (a reply
      // folding, a repaint after a morph) is remembered and drawn on the way
      // back rather than appearing on the projector.
      if (!hidden) {
        Object.keys(painted).forEach(function (id) {
          if (painted[id].name === name && painted[id].range) highlight.add(painted[id].range);
        });
      }
      g.CSS.highlights.set(name, highlight);
      return highlight;
    }

    /**
     * Paints one item's range. Nothing enters the DOM.
     *
     * @param {string} id    the record's id
     * @param {Range} range  a live Range over reviewed content
     * @param {string} [name] one of NAMES; defaults to the comment paint
     * @param {string} [quote] the item's own words. When given, a paint over a
     *   whole container far bigger than them is refused. See refusesWholePaint.
     * @returns {Object|null} the painted entry, or null when refused. A refusal
     *   also clears this item's earlier paint: the record now points somewhere
     *   it may not be painted, and a paint left over from before is a wash in
     *   the wrong place.
     */
    function paint(id, range, name, quote) {
      requireSupport();
      if (!id) throw new TypeError("highlight.paint: an item id is required");
      if (!range || typeof range.cloneRange !== "function") {
        throw new TypeError("highlight.paint: a live Range is required");
      }
      // Refused, and said so with null: the record, the card and the agent's
      // copy are untouched; only the wash is withheld.
      if (refusesWholePaint(range, quote)) {
        clear(id);
        return null;
      }
      var which = NAMES.indexOf(name) === -1 ? NAME.COMMENT : name;
      ensureStylesheet();
      var previous = painted[id];
      painted[id] = { name: which, range: range };
      if (previous && previous.name !== which) rebuild(previous.name);
      rebuild(which);
      return painted[id];
    }

    // Moves one item between the two paints (open box versus the rest) without
    // touching its range.
    function setActive(id, isActive) {
      var entry = painted[id];
      if (!entry) return null;
      return paint(id, entry.range, isActive ? NAME.ACTIVE : NAME.COMMENT);
    }

    function clear(id) {
      var entry = painted[id];
      if (!entry) return false;
      delete painted[id];
      if (supported()) rebuild(entry.name);
      return true;
    }

    function clearAll() {
      Object.keys(painted).forEach(function (id) {
        delete painted[id];
      });
      if (supported()) NAMES.forEach(rebuild);
    }

    function rangeFor(id) {
      return painted[id] ? painted[id].range : null;
    }

    // ------------------------------------------------------------------------
    // "Here it is": the short-lived emphasis
    // ------------------------------------------------------------------------
    //
    // Clicking a card scrolls the page to where the card points and washes the
    // passage for a moment. It is a paint and nothing else: no wrapper, no
    // style on the page's own nodes, no layout touched.

    var emphasisTimer = null;

    /**
     * Wash one range, briefly.
     *
     * @param {Range} range a live Range over reviewed content
     * @param {number} [ms] how long to hold it; EMPHASIS_MS by default
     * @param {string} [quote] the item's own words, judged as paint() does
     * @returns {Range|null} the range now emphasized, or null when there is none
     */
    function emphasize(range, ms, quote) {
      if (!range || typeof range.cloneRange !== "function") return null;
      if (!supported()) return null;
      // A second click replaces the first rather than stacking two washes and
      // two timers, so the last thing clicked is the thing lit.
      clearEmphasis();
      if (!paint(EMPHASIS_KEY, range, NAME.EMPHASIS, quote)) return null;
      var g = global();
      var hold = typeof ms === "number" && ms > 0 ? ms : EMPHASIS_MS;
      if (g && typeof g.setTimeout === "function") {
        emphasisTimer = g.setTimeout(function () {
          emphasisTimer = null;
          clearEmphasis();
        }, hold);
      }
      return range;
    }

    function clearEmphasis() {
      var g = global();
      if (emphasisTimer && g && typeof g.clearTimeout === "function") g.clearTimeout(emphasisTimer);
      emphasisTimer = null;
      return clear(EMPHASIS_KEY);
    }

    /** The range wearing the emphasis right now, or null. For tests and probes. */
    function emphasisRange() {
      return rangeFor(EMPHASIS_KEY);
    }

    function paintedIds() {
      return Object.keys(painted);
    }

    // ------------------------------------------------------------------------
    // "This is what just changed": the attention mark
    // ------------------------------------------------------------------------
    //
    // The agent edits the source, the page rebuilds, LAHE reloads it, and the
    // reviewer is looking at a page that is different in a way they asked for
    // and cannot see. This is what puts their eye on it: a highlighter mark over
    // the words that are new or different, which fades out and is gone.
    //
    // Same rules as every other paint here. Nothing enters the DOM, nothing is
    // styled on the page's own nodes, and the mark is removed on a timer whether
    // or not anything else happens.

    // key -> the timers still owed to it.
    var changedTimers = Object.create(null);

    function changedKeyFor(key) {
      return CHANGED_PREFIX + String(key);
    }

    function reducedMotion() {
      var g = opts.window || global();
      try {
        if (!g || typeof g.matchMedia !== "function") return false;
        return !!g.matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch (error) {
        return false;
      }
    }

    /**
     * Mark one range as changed, and let it fade.
     *
     * @param {string} key   anything unique for this block; its own text does
     *                       nicely, since two identical blocks are one mark
     * @param {Range} range  a live Range over the changed words
     * @param {number} [ms]  how long to hold it; CHANGED_MS by default
     * @returns {boolean} true when the mark went on
     */
    function markChanged(key, range, ms) {
      if (!key) return false;
      if (!range || typeof range.cloneRange !== "function") return false;
      if (!supported()) return false;
      var id = changedKeyFor(key);
      clearChanged(key);
      if (!paint(id, range, NAME.CHANGED)) return false;
      var hold = typeof ms === "number" && ms > 0 ? ms : CHANGED_MS;
      var g = global();
      if (!g || typeof g.setTimeout !== "function") return true;
      var timers = [];
      if (!reducedMotion()) {
        CHANGED_STEPS.forEach(function (step) {
          timers.push(
            g.setTimeout(function () {
              if (painted[id]) paint(id, painted[id].range, step.name);
            }, Math.round(hold * step.at))
          );
        });
      }
      timers.push(
        g.setTimeout(function () {
          clearChanged(key);
        }, hold)
      );
      changedTimers[id] = timers;
      return true;
    }

    function clearChanged(key) {
      var id = changedKeyFor(key);
      var g = global();
      var timers = changedTimers[id];
      if (timers && g && typeof g.clearTimeout === "function") timers.forEach(g.clearTimeout.bind(g));
      delete changedTimers[id];
      return clear(id);
    }

    function clearAllChanged() {
      Object.keys(changedTimers).forEach(function (id) {
        clearChanged(id.slice(CHANGED_PREFIX.length));
      });
      // A mark whose timers are already spent but whose paint is still up.
      Object.keys(painted).forEach(function (id) {
        if (id.indexOf(CHANGED_PREFIX) === 0) clear(id);
      });
      return true;
    }

    /** The keys wearing a changed mark right now. For tests and probes. */
    function changedKeys() {
      return Object.keys(painted)
        .filter(function (id) {
          return id.indexOf(CHANGED_PREFIX) === 0;
        })
        .map(function (id) {
          return id.slice(CHANGED_PREFIX.length);
        });
    }

    // ------------------------------------------------------------------------
    // The library's one shadow surface
    // ------------------------------------------------------------------------
    //
    // Closed, so the page's own scripts cannot reach in and the library's DOM
    // cannot be styled by the page. The root is kept in this closure because a
    // closed root is not readable from the element, which is the point.

    function surface() {
      if (!doc) return { host: null, root: null };
      if (surfaceRoot && surfaceHost && surfaceHost.isConnected) {
        return { host: surfaceHost, root: surfaceRoot };
      }
      // The cached host is gone from the document, so a new one is about to be
      // built. Every style node in surfaceStyles belongs to the OLD closed root:
      // kept, they make addSurfaceStyle a no-op that returns a detached node, and
      // the comment boxes come back unstyled with nothing to see in the DOM.
      surfaceStyles = Object.create(null);
      // ONE HOST, and it fails loud rather than quietly becoming two. A second
      // host means two closed roots, two rails, and a remount that re-creates
      // one of them; none of that is diagnosable from the outside, because a
      // closed root cannot be read back off the element.
      var already = doc.getElementById(SURFACE_ID);
      if (already) {
        throw new Error(
          "highlight.surface: the page already holds " +
            SURFACE_ID +
            ", so this would be the second one. Everything the library draws goes in the ONE surface: " +
            "pass the same highlights instance around (highlight.shared), or call teardown() first."
        );
      }
      var host = doc.createElement("div");
      host.id = SURFACE_ID;
      markers.markChrome(host);
      // Inline, not from a stylesheet: the page-level stylesheet budget is one
      // and it is spent on the highlight rules. A style attribute on the
      // library's own host is not a page-level addition and never reaches a
      // record, because the whole node is chrome.
      host.setAttribute(
        "style",
        [
          "position:fixed",
          "inset:0",
          "pointer-events:none",
          "z-index:2147483000",
          "border:0",
          "margin:0",
          "padding:0",
          "background:transparent"
        ].join(";")
      );
      var root = host.attachShadow ? host.attachShadow({ mode: "closed" }) : null;
      (doc.body || doc.documentElement).appendChild(host);
      surfaceHost = host;
      surfaceRoot = root;
      // Print: everything the library draws is a descendant of this one host,
      // so hiding it for print is one rule against :host, from inside its own
      // closed root rather than as a second page-level stylesheet (D8 allows
      // exactly one, spent on the highlight rules). !important beats nothing:
      // the host's own inline style (above) never sets `display`, so there is
      // no inline value for this rule to lose to.
      if (root) {
        var printStyle = doc.createElement("style");
        printStyle.textContent = PRINT_HOST_STYLE_TEXT + "\n" + HIDDEN_HOST_STYLE_TEXT;
        root.appendChild(printStyle);
        fenceTypingKeys(root);
      }
      // A surface built while the library is hidden (a remount during a talk)
      // comes up hidden, rather than flashing the rail onto the projector.
      if (hidden) host.setAttribute(HIDDEN_ATTR, "true");
      // Stamped on the host, so every stylesheet inside the closed root selects
      // its dark rules with :host([data-lahe-scheme='dark']) instead of a media
      // query. The page decides; see schemeForPage.
      refreshScheme();
      return { host: surfaceHost, root: surfaceRoot };
    }

    /**
     * Re-read the page's background and re-stamp the surface.
     *
     * Called when the surface is built and again on every remount, because the
     * page that comes back from a navigation or a morph is not required to have
     * the background the page that left it had.
     *
     * @returns {"light"|"dark"} the scheme now in force
     */
    function refreshScheme() {
      var next = pageScheme();
      if (surfaceHost) surfaceHost.setAttribute(SCHEME_ATTR, next);
      return next;
    }

    function pageScheme() {
      return schemeForPage(doc, opts.window || (typeof window !== "undefined" ? window : null));
    }

    // Adds a stylesheet INSIDE the shadow root, once per key. Every caller's
    // styles land here rather than in the page, which is what keeps the
    // page-level count at one.
    function addSurfaceStyle(key, cssText) {
      var s = surface();
      if (!s.root) return null;
      // Connectedness, not a cache hit. A remembered element whose root was torn
      // down and rebuilt is not in any tree, and returning it would leave the
      // caller's rules with nothing behind them.
      var known = surfaceStyles[key];
      var knownRoot = known && typeof known.getRootNode === "function" ? known.getRootNode() : s.root;
      if (known && known.isConnected !== false && knownRoot === s.root) return known;
      var el = doc.createElement("style");
      el.textContent = cssText;
      s.root.appendChild(el);
      surfaceStyles[key] = el;
      return el;
    }

    /**
     * Put the whole library out of sight, or bring it back.
     *
     * Two halves, and both are needed: the surface host goes display:none (so
     * the rail, the pill, the toasts and the boxes go with it), and every
     * CSS.highlights entry is emptied (so the page's own words carry no wash).
     * Nothing is torn down and nothing is forgotten.
     *
     * @param {boolean} next
     * @returns {boolean} whether the library is hidden now
     */
    function setHidden(next) {
      var want = next !== false;
      if (want === hidden) return hidden;
      hidden = want;
      if (surfaceHost) {
        if (hidden) surfaceHost.setAttribute(HIDDEN_ATTR, "true");
        else surfaceHost.removeAttribute(HIDDEN_ATTR);
      }
      if (supported()) NAMES.forEach(rebuild);
      return hidden;
    }

    function isHidden() {
      return hidden;
    }

    function teardown() {
      clearAllChanged();
      clearEmphasis();
      clearAll();
      removeStylesheet();
      if (surfaceHost && surfaceHost.parentNode) surfaceHost.parentNode.removeChild(surfaceHost);
      surfaceHost = null;
      surfaceRoot = null;
      surfaceStyles = Object.create(null);
    }

    return {
      NAME: NAME,
      NAMES: NAMES,
      STYLE_ID: STYLE_ID,
      STYLE_ATTR: STYLE_ATTR,
      SURFACE_ID: SURFACE_ID,
      supported: supported,
      ensureStylesheet: ensureStylesheet,
      setPageRoom: setPageRoom,
      pageRoom: pageRoom,
      paint: paint,
      setActive: setActive,
      clear: clear,
      clearAll: clearAll,
      rangeFor: rangeFor,
      paintedIds: paintedIds,
      emphasize: emphasize,
      clearEmphasis: clearEmphasis,
      emphasisRange: emphasisRange,
      markChanged: markChanged,
      clearChanged: clearChanged,
      clearAllChanged: clearAllChanged,
      changedKeys: changedKeys,
      surface: surface,
      setHidden: setHidden,
      isHidden: isHidden,
      addSurfaceStyle: addSurfaceStyle,
      pageScheme: pageScheme,
      refreshScheme: refreshScheme,
      SCHEME_ATTR: SCHEME_ATTR,
      teardown: teardown
    };
  }

  var shared = createHighlights();

  // SEND, AND SEND WHILE HELD. Every send button shows its key on
  // hover. With Hold on, nothing a reviewer sends reaches the agent until they
  // release it, so every send button says where its words go and explains why
  // on hover instead. Both tips show at once, not after the browser's delay.
  // Every button that sends carries SEND_ATTR; whoever builds one paints it,
  // and the rail repaints them all when Hold flips.
  var SEND_ATTR = "data-lahe-send";
  var SEND_WORDS = {
    LABEL: "Send",
    TIP: "Enter",
    HELD_LABEL: "Send to queue",
    HELD_TIP: "Messages are being held until you release them to the agent in a batch."
  };
  var SEND_TIP_CSS =
    "[" + SEND_ATTR + "]{position:relative}" +
    "[" + SEND_ATTR + "][data-lahe-tip]:hover::after{content:attr(data-lahe-tip);position:absolute;" +
    "right:0;bottom:calc(100% + 6px);width:max-content;max-width:220px;padding:7px 9px;border-radius:7px;background:#15171c;" +
    "color:#fff;font-size:11.5px;font-weight:500;line-height:1.4;text-align:left;white-space:normal;" +
    "letter-spacing:0;text-transform:none;box-shadow:0 6px 18px rgba(0,0,0,.25);z-index:10;pointer-events:none}";

  // The send key the tip names: the reviewer's setting, which the rail sets at
  // boot and again when the reviewer changes it.
  var sendTip = SEND_WORDS.TIP;

  function setSendTip(words) {
    if (typeof words === "string" && words) sendTip = words;
    return sendTip;
  }

  /**
   * Label one send button for the Hold state.
   *
   * @param {Element} button a button carrying SEND_ATTR
   * @param {boolean} held whether Hold is on for this review
   * @param {string} [label] the button's own word when not held ("Send" by default)
   */
  // Every write below is skipped when the button already says it. The rail
  // repaints every Send button each time any card changes, and typing in an
  // edit changes a card per keystroke: rewriting identical attributes and text
  // on every button was a DOM mutation per button per key, which made typing
  // lag seconds behind on a review with seventy cards.
  function setIfChanged(button, name, value) {
    if (button.getAttribute(name) !== value) button.setAttribute(name, value);
  }

  function paintSendButton(button, held, label) {
    if (!button) return;
    if (label) setIfChanged(button, "data-lahe-label", label);
    var own = button.getAttribute("data-lahe-label") || SEND_WORDS.LABEL;
    setIfChanged(button, SEND_ATTR, "");
    // The tip is drawn by SEND_TIP_CSS at once, so no native title: it would
    // show late and say it twice.
    if (button.title !== "") button.title = "";
    var tip = held ? SEND_WORDS.HELD_TIP : sendTip;
    var text = held ? SEND_WORDS.HELD_LABEL : own;
    if (held) setIfChanged(button, "data-lahe-held", "true");
    else if (button.getAttribute("data-lahe-held") !== null) button.removeAttribute("data-lahe-held");
    setIfChanged(button, "data-lahe-tip", tip);
    setIfChanged(button, "aria-description", tip);
    if (button.textContent !== text) button.textContent = text;
  }

  /** Repaint every send button under a root (a shadow root or a document). */
  function paintSendButtons(root, held) {
    if (!root || typeof root.querySelectorAll !== "function") return 0;
    var buttons = root.querySelectorAll("[" + SEND_ATTR + "]");
    for (var i = 0; i < buttons.length; i += 1) paintSendButton(buttons[i], held);
    return buttons.length;
  }

  // ---------------------------------------------------------------------------
  // Locked controls (board row LAHE-readonly-click-feedback)
  // ---------------------------------------------------------------------------
  //
  // A window that is read-only because the review is open in another window
  // used to `disabled` its boxes and Send buttons. A disabled control swallows
  // the click, so a reviewer who had dismissed the refusal panel got a dead box
  // that said nothing: Ken "just kept clicking going WHY CAN'T I TYPE IN THIS
  // BOX". A LOCKED control keeps its events, so its owner can answer the click
  // with the way out (rail.nudgeRefusal), and it says where the review is in
  // its own placeholder before anyone clicks.
  var LOCKED_ATTR = "data-lahe-locked";
  var LOCKED_WORDS = {
    PLACEHOLDER: "Open in another window",
    TIP: "This review is open in another window. Press “Review here instead” in the panel above to work here."
  };
  var LOCKED_CSS =
    "[" + LOCKED_ATTR + "='true']{opacity:.55;cursor:not-allowed}" +
    "textarea[" + LOCKED_ATTR + "='true']{background:var(--surface,transparent)}";

  /**
   * Mark a textarea or button as locked, or unlock it. Idempotent: calling it
   * twice with the same value changes nothing, and unlocking puts the control's
   * own placeholder back.
   *
   * @param {Element} control a textarea, input or button
   * @param {boolean} locked
   */
  function setLocked(control, locked) {
    if (!control || typeof control.setAttribute !== "function") return;
    var isField = "readOnly" in control && typeof control.value === "string";
    var was = control.getAttribute(LOCKED_ATTR) === "true";
    if (locked && !was) {
      control.setAttribute(LOCKED_ATTR, "true");
      control.setAttribute("aria-disabled", "true");
      // The tip rides on the field only: a Send button's tip is paintSendButton's.
      if (isField) {
        control.setAttribute("title", LOCKED_WORDS.TIP);
        control.setAttribute("data-lahe-placeholder", control.getAttribute("placeholder") || "");
        control.setAttribute("placeholder", LOCKED_WORDS.PLACEHOLDER);
        control.readOnly = true;
      }
    } else if (!locked && was) {
      control.removeAttribute(LOCKED_ATTR);
      control.removeAttribute("aria-disabled");
      if (isField) {
        control.removeAttribute("title");
        control.setAttribute("placeholder", control.getAttribute("data-lahe-placeholder") || "");
        control.removeAttribute("data-lahe-placeholder");
        control.readOnly = false;
      }
    }
  }

  function isLocked(control) {
    return !!(control && typeof control.getAttribute === "function" && control.getAttribute(LOCKED_ATTR) === "true");
  }

  /**
   * A key that would have typed into the box or sent it: a printable key,
   * Enter, Backspace or Delete, with no Cmd, Ctrl or Alt. Tab, Escape and the
   * arrows are how a keyboard reviewer moves through the rail, and a chord is
   * the document's, so none of those is a reason to nudge (review finding 4).
   */
  function isTypingKey(event) {
    if (!event || event.metaKey || event.ctrlKey || event.altKey) return false;
    var key = typeof event.key === "string" ? event.key : "";
    return key.length === 1 || key === "Enter" || key === "Backspace" || key === "Delete";
  }

  /**
   * Send is offered only when there is something to send. Disabled on a blank
   * or whitespace-only box, and on the states the caller passes (answered,
   * held is not one: a held Send still sends, into the queue). A LOCKED Send
   * is never disabled, so the click can be answered (board row
   * LAHE-send-disabled-when-empty).
   *
   * @param {Element} send the button
   * @param {Element} field the box it sends
   * @param {boolean} [off] another reason the button is off (answered, say)
   */
  function paintSendForField(send, field, off) {
    if (!send) return;
    if (isLocked(send)) {
      send.disabled = false;
      return;
    }
    var text = field && typeof field.value === "string" ? field.value : "";
    send.disabled = !!off || !text.trim();
  }

  return {
    SEND_ATTR: SEND_ATTR,
    SEND_WORDS: SEND_WORDS,
    SEND_TIP_CSS: SEND_TIP_CSS,
    LOCKED_ATTR: LOCKED_ATTR,
    LOCKED_WORDS: LOCKED_WORDS,
    LOCKED_CSS: LOCKED_CSS,
    setLocked: setLocked,
    isLocked: isLocked,
    isTypingKey: isTypingKey,
    paintSendForField: paintSendForField,
    paintSendButton: paintSendButton,
    paintSendButtons: paintSendButtons,
    setSendTip: setSendTip,
    refusesWholePaint: refusesWholePaint,
    refusesWholeElement: refusesWholeElement,
    WHOLE_PAINT_MAX_RATIO: WHOLE_PAINT_MAX_RATIO,
    PREFIX: PREFIX,
    NAME: NAME,
    NAMES: NAMES,
    STYLE_ID: STYLE_ID,
    STYLE_ATTR: STYLE_ATTR,
    SURFACE_ID: SURFACE_ID,
    SCHEME_ATTR: SCHEME_ATTR,
    HIDDEN_ATTR: HIDDEN_ATTR,
    RAIL_ALLOWANCE_PROP: RAIL_ALLOWANCE_PROP,
    EDIT_HOST_RULE: EDIT_HOST_RULE,
    STYLE_TEXT: STYLE_TEXT,
    PRINT_HOST_STYLE_TEXT: PRINT_HOST_STYLE_TEXT,
    HIDDEN_HOST_STYLE_TEXT: HIDDEN_HOST_STYLE_TEXT,
    EMPHASIS_MS: EMPHASIS_MS,
    EMPHASIS_KEY: EMPHASIS_KEY,
    CHANGED_MS: CHANGED_MS,
    CHANGED_STEPS: CHANGED_STEPS,
    CHANGED_PREFIX: CHANGED_PREFIX,
    schemeForPage: schemeForPage,
    fenceTypingKeys: fenceTypingKeys,
    createHighlights: createHighlights,
    shared: shared
  };
});
