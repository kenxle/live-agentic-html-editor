/*
 * read-when: Changing the rail's chrome, status line, failure chips or card API, or when the rail redraws and loses focus.
 * not-for: What a tab shows; see tab_active.js, tab_done.js and tab_edits.js.
 */

// The rail: the chrome, the card API, the status line, and the failure chips.
//
// Owner: 1B.
//
// This file holds THE RAIL CHROME ONLY: the tab shell, the status line, the
// failure chips, and the card API. TAB CONTENTS ARE NOT HERE. They live in
// three files with one owner each (tab_active.js is 1D's, tab_done.js is 3A's,
// tab_edits.js, the hand-edit rows, is 3D's), so five tasks stop writing one
// file. A tab owner fills
// tabBody(tab); a card's contents go in cardBody(id).
//
// ---------------------------------------------------------------------------
// The law this file owns: THE RAIL UPDATES IN PLACE, AND A CARD THAT HOLDS
// FOCUS IS NEVER RE-CREATED.
// ---------------------------------------------------------------------------
//
// The single largest in-page revert mechanism in the tool being replaced is a
// rail that rebuilds every card on every repaint: a half-reworded comment is
// destroyed because a removed node never fires blur. Replay makes repaints more
// frequent, not less. So this API has no render(items) that redraws everything.
// It has upsertCard and the mutators below, and that is deliberate: there is no
// function here whose implementation could reasonably be "rebuild the list".
//
// The law has three sharp edges, all of them enforced below rather than
// documented:
//
//   1. upsertCard on an id that exists MUTATES the existing node. It never
//      replaces it, and it never re-orders around it.
//   2. removeCard on a card holding focus returns false and removes nothing.
//   3. A card whose state moves it to another tab is NOT re-parented while it
//      holds focus: re-parenting blurs a focused element in every engine. The
//      move is held and flushed the moment focus leaves.
//
// ---------------------------------------------------------------------------
// All library UI is in a CLOSED shadow root (D8)
// ---------------------------------------------------------------------------
//
// The page's CSS cannot reach the library and the library's CSS cannot touch
// the page. That is also why the rail answers questions about its own focus:
// nothing outside can read a closed root's activeElement, and removeCard needs
// the answer anyway.
//
// The one page-level exception D8 names (the namespaced ::highlight() rules) is
// 1D's file, not this one. This file adds exactly one element to the page: the
// overlay host.
//
// ---------------------------------------------------------------------------
// How any task attaches something to a card
// ---------------------------------------------------------------------------
//
// Four carriers. A task picks by whether the reviewer has to do something.
//
//   setCardState(id, state)      the lifecycle chip: draft, ready, handled,
//                                not_handled. 3A drives it from folded replies
//   setCardBadge(id, failure)    a persistent state on the card, from a
//                                failures.js code: "cannot be placed here",
//                                "the content changed underneath you". Stays
//                                until the thing that set it clears it
//   setAgentMessage(id, reply)   what the agent said about this item (R34).
//                                A QUESTION IS THE LOUDEST THING ON A CARD, a
//                                distinct treatment and not a tinted label,
//                                because a question the reviewer scrolls past
//                                is a stalled agent
//   setCardNotice(id, text)      a passing message. Not persistent
//
// And separately, not on a card:
//
//   failures.add(failure)        the rail's dismissible chip list. Sync
//                                refusals, CSP refusals, a malformed reply
//                                line. Stays until dismissed (R11)
//   setStatusLine(state)         one line, always on screen, saying plainly
//                                what is happening to the reviewer's typing
//                                (R12): kept locally, stored, agent listening
//
// Dual-environment module. See docs/CONTRACTS.md, "How a shared module loads".
(function (root, factory) {
  "use strict";
  var browser = typeof window !== "undefined" && !!window.document;
  if (browser) {
    root.LAHE = root.LAHE || {};
    root.LAHE.overlay = factory(
      root.LAHE.markers,
      root.LAHE.failures,
      root.LAHE.record,
      root.LAHE.highlight,
      root.LAHE.protocol,
      root.LAHE.gestures,
      root.LAHE.normalize,
      root.LAHE.blocks,
      root.LAHE.styleSwitch
    );
  } else {
    module.exports = factory(
      require("../shared/markers.js"),
      require("../shared/failures.js"),
      require("../shared/record.js"),
      require("./highlight.js"),
      require("../shared/protocol.js"),
      require("../shared/gestures.js"),
      require("../shared/normalize.js"),
      require("./blocks.js"),
      require("./style_switch.js")
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  markers,
  failuresModule,
  record,
  highlightModule,
  protocol,
  gestures,
  normalize,
  blocksModule,
  styleSwitchModule
) {
  "use strict";

  // Two tabs: what still needs work, and what is finished. Hand edits sit in
  // Active as cards beside the comments, and the Active pane's filter is how a
  // reviewer sees only one or the other.
  var TAB = { ACTIVE: "active", DONE: "done" };
  var TABS = [TAB.ACTIVE, TAB.DONE];
  var TAB_LABEL = { active: "Active", done: "Done" };
  // The name of the hand-edit tab the rail used to have. selectTab answers it
  // with Active rather than throwing, so an old caller lands somewhere sensible.
  var LEGACY_EDITS_TAB = "edits";

  // What the Active pane shows. A view and nothing else: the tab counts, the
  // pill and every card's place are the same whichever one is picked.
  var FILTER = { ALL: "all", COMMENTS: "comments", EDITS: "edits" };
  var FILTERS = [FILTER.ALL, FILTER.COMMENTS, FILTER.EDITS];
  var FILTER_LABEL = { all: "All", comments: "Comments", edits: "Edits" };
  // What the pane says when the pick hides every card it holds. Without it the
  // reviewer sees a blank pane under a count that says there is work.
  var FILTER_EMPTY = {
    comments: "No comments here. Pick All to see your hand edits too.",
    edits: "No hand edits here. Pick All to see your comments too."
  };
  // The search box at the top of each pane. Case-insensitive "contains", over
  // the words a card shows (never its button labels), and a view only, like
  // the filter.
  var SEARCH_PLACEHOLDER = "Search";
  var SEARCH_LABEL = "Search the threads in this tab";
  var SEARCH_MISS_ATTR = "data-lahe-search-miss";
  function searchEmptyText(query) {
    return "Nothing here matches “" + query + "”.";
  }

  /**
   * Does this text contain the query, ignoring case and runs of whitespace?
   * Pure, so the matching rule is argued about in a unit test.
   */
  function searchMatches(text, query) {
    var q = String(query || "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!q) return true;
    return String(text || "").replace(/\s+/g, " ").toLowerCase().indexOf(q) !== -1;
  }

  // The card attribute the filter reads. paintCard sets it from the record's
  // kind, so no tab file has to say what a card is.
  var HAND_EDIT_ATTR = "data-lahe-hand-edit";

  // Edit, delete and format_only: what the reviewer made with their hands,
  // which the Active filter calls "Edits". From the kind alone, so a hand edit
  // waiting on a proofreading answer filters the same as every other one.
  function isHandEditKind(item) {
    var kind = item && item[record.FIELD.KIND];
    return kind === record.KIND.EDIT || kind === record.KIND.FORMAT_ONLY || kind === record.KIND.DELETE;
  }

  /**
   * Which pane a card belongs in, from the record alone.
   *
   * Module scope, and on both the module and every rail, because it is the ONE
   * pane rule. The Done tab has to know which tab a card sits in to badge that
   * tab rather than always Done, and a second copy of this rule in that file is
   * how the two drift apart. Pure: item in, tab name out, no card required, so
   * it answers for an item the rail has never been handed.
   */
  function paneForItem(item) {
    // The state the REVIEWER is shown, which is the state their card is placed
    // by. While a TOOL ROUND is open the record says ready and the reviewer is
    // not part of it, so the card stays in Done where they left it
    // (record.displayState, and Ken on 2026-09-15).
    var state = record.displayState(item);
    if (state === record.STATE.HANDLED) return TAB.DONE;
    // Everything else is still work, comments and hand edits alike, so it is
    // Active. A proofreading question on a run is here too, which is where it
    // has to be: it waits on the reviewer's answer.
    return TAB.ACTIVE;
  }

  // R12. The status line has states, not strings, so a test asserts the
  // TRANSITIONS rather than the presence of a sentence. The sentences live here
  // so two builders cannot write two wordings for the same state.
  var STATUS = {
    // Something FAILED: a request the helper refused, could not take, or never
    // answered. Saying the helper is away is a fact here.
    KEPT_LOCALLY: "kept_locally",
    // Nothing has failed and the helper has not confirmed anything yet. The work
    // is in this browser, which is true, and no outage is asserted, because
    // asserting one before a single request has failed is an invention (the
    // status line lied on every freshly loaded page; walkers, 2026-08-14).
    KEPT_UNCONFIRMED: "kept_unconfirmed",
    // STORED IS ABOUT STORAGE, and that is all this state machine decides. There
    // used to be a fourth state, `agent_connected`, which read "Stored · agent
    // reading" the moment the first reply of the session arrived. It never aged
    // out, so it kept saying an agent was reading for the rest of the session,
    // sitting directly above a second line that read "No agent watching · oldest
    // item 6m" (Ken, live, 2026-08-23). The page cannot know whether an agent is
    // reading; the helper can, from the machine. So the storage half stops here,
    // and the agent half is added by the one renderer below, from the helper's
    // answer.
    STORED: "stored",
    // R36: the agent rebuilt the page and the library is about to reload it.
    // A moment long, and it exists so the reload is something the reviewer was
    // told about rather than something that happened to them.
    PAGE_RELOADING: "page_reloading"
  };
  var STATUS_TEXT = {
    kept_locally: "Kept in this browser. Nothing is lost; it will be stored when the helper is back.",
    kept_unconfirmed: "Kept in this browser. It is stored the moment the helper confirms it.",
    stored: "Stored.",
    page_reloading: "Page updated. Reloading, your comments and edits come with it."
  };
  // The short form, for the one line that is always on screen. The long form
  // above is the title attribute, so the plain statement is never truncated
  // away entirely.
  var STATUS_SHORT = {
    kept_locally: "Kept in this browser",
    kept_unconfirmed: "Kept in this browser",
    stored: "Stored",
    page_reloading: "Page updated. Reloading..."
  };

  // Has anything come back from the agent? GROUND TRUTH FROM THE HELPER, which
  // reads it off the machine: the replies on this review, and whether anything
  // on this computer is holding the session's wake feed open. Never something an
  // agent said about itself. A reviewer used to be told "monitoring is active"
  // in a chat while seven items sat unanswered, and nothing on screen could
  // contradict it.
  //
  // IT IS HALF OF ONE LINE, not a line of its own. The rail had two, and they
  // contradicted each other in front of the reviewer: "Stored · agent reading"
  // over "No agent watching · oldest item 6m", both at once, while an agent was
  // demonstrably replying. One line cannot disagree with itself.
  //
  // WHAT IT SAYS IS AN ELAPSED TIME, in a reviewer's words. Either the agent
  // answered and it says how long ago, or work is waiting and it says how long
  // it has waited. It never mentions monitors, heartbeats or wake feeds: that is
  // our plumbing, and a reviewer cannot do anything with it.
  //
  // THE WORDS COME FROM protocol.js, which is already above this file in the
  // bundle. They used to be hand-copied here, which is two spellings of one wire
  // value: rename a state on the helper and the rail silently stopped
  // recognising it, which looks exactly like a healthy rail with nothing to say.
  var AGENT_STATE = protocol.AGENT_LIVENESS.STATE;
  var AGENT_FIELD = protocol.AGENT_LIVENESS.FIELD;
  // How often the line re-reads its own clock. The number on it is the one thing
  // on the rail that goes stale by itself: the helper repeats the same payload
  // for as long as nothing changes, while "nothing back yet, 1m" quietly becomes
  // a lie. 30 seconds is well inside the units the line prints, and it is what
  // makes a quiet line start speaking and a calm one go loud with no word from
  // the helper at all.
  var AGENT_AGE_TICK_MS = 30000;
  var AGENT_TEXT = protocol.AGENT_LIVENESS.TEXT;
  var AGENT_CONNECTION = protocol.AGENT_LIVENESS.CONNECTION;
  var AGENT_DETAIL = protocol.AGENT_LIVENESS.DETAIL;
  // Under AGENT_QUIET_MS the line says nothing about a wait; past the overdue
  // rule below it is loud about one. Both live in protocol.js beside the
  // states, for the same reason the words do.
  var AGENT_QUIET_MS = protocol.AGENT_LIVENESS.QUIET_MS;
  // THE ONE RULE for an overdue wait, and the words that go with it. The footer
  // going loud, a late card turning amber and the banner at the top of the rail
  // all read agentOverdue, so the three cannot disagree about when to speak up.
  var agentOverdue = protocol.livenessOverdue;
  var AGENT_PROMINENT = protocol.AGENT_LIVENESS.PROMINENT;
  // Ken's words for a page pandoc could not draw (2026-10-17). Exactly this.
  var RENDER_NOTE_TEXT = "Ask your agent to install pandoc to get the correct styles";

  var STATE_LABEL = {
    draft: "Draft",
    // The brand words (docs/ongoing/BRAND.md, Words we use): a thread is Open,
    // Question or Done. A refused thread is still open: the reviewer answers it
    // or marks it done, and its amber chip and the agent's reason say why.
    ready: "Open",
    handled: "Done",
    not_handled: "Open",
    // A rail-only display state (docs/features/20260917.01_hold_toggle): the
    // item itself is still `ready` in the record (Hold gates delivery, not
    // lifecycle); this is what the card shows while its ready event sits
    // queued in the outbox with Hold on.
    held: "Held"
  };
  // The chip on an open thread whose agent is asking the reviewer something.
  var QUESTION_CHIP = "Question";
  // MARK AS DONE (docs/features/20261012.01_rail_cleanup). The reviewer closes
  // an outstanding card themselves from its state chip. One spelling for the
  // menu item, the tip on the chip, and the chip a closed card wears.
  var MARK_DONE = {
    ACTION: "done",
    LABEL: "Mark as done",
    TIP: "Mark this thread as done without waiting for the agent",
    // The chip on a card the reviewer closed. The same word as an agent's
    // handled chip; the card's own line says who closed it.
    CLOSED_CHIP: "Done"
  };
  // The display states a card can be closed from. Held is ready waiting on the
  // reviewer's own Hold, and a refused item never reached the helper.
  var CLOSEABLE_CHIP_STATES = ["ready", "not_handled"];
  // The word the toggle and the toast both use. One spelling, so the button's
  // accessible name and anything announcing it never drift apart.
  var HOLD_LABEL = "Hold sending messages";
  // While held, the same button sends what is queued.
  function holdReleaseLabel(n) {
    if (n === 0) return "Send messages live";
    return "Send " + n + " held message" + (n === 1 ? "" : "s");
  }
  var HOLD_ZERO_TEXT = "Holding — nothing sends until you release";
  function holdCountText(n) {
    return "Holding, " + n + " queued";
  }
  // The state chip on an item the helper refused. Never "Ready", which reads as
  // sent (plan Task 3.2).
  var NOT_SENT_LABEL = "Not sent";
  var KIND_LABEL = {
    comment: "Comment",
    edit: "Edit",
    delete: "Deletion",
    format_only: "Formatting",
    note: "Note",
    choice: "Choice"
  };

  /**
   * What a choice card says the reviewer answered: the pressed button's own
   * label, read off the page, so the card uses the words the reviewer clicked.
   * The record stores only the value (the agent knows its own labels), so with
   * no single group of that name on the page it falls back to the value.
   *
   * @param {object} item a choice record
   * @param {Document} [doc]
   * @returns {string}
   */
  function choiceAnswerText(item, doc) {
    var press = item && item[record.FIELD.CHOICE];
    if (!press || typeof press.answer !== "string") return "";
    var d = doc || (typeof document !== "undefined" ? document : null);
    var M = record.CHOICE_MARKUP;
    if (d && typeof d.querySelectorAll === "function" && record.isChoiceToken(press.group)) {
      var groups = d.querySelectorAll("." + M.GROUP_CLASS + "[" + M.NAME_ATTR + '="' + press.group + '"]');
      if (groups.length === 1) {
        var buttons = groups[0].querySelectorAll("button");
        for (var i = 0; i < buttons.length; i += 1) {
          if (buttons[i].getAttribute("value") !== press.answer) continue;
          var words = String(buttons[i].textContent || "").replace(/\s+/g, " ").trim();
          if (words) return words;
        }
      }
    }
    return press.answer;
  }

  // Built once and reused. Building an Intl.DateTimeFormat is the expensive
  // part, and every card paint asks for several labels: per call, it was most
  // of a Done-tab refresh on a review with 300 done cards
  // (docs/ongoing/PERFORMANCE.md).
  var dateFormats = Object.create(null);

  function formatWith(name, options, date, fallback) {
    try {
      if (!dateFormats[name]) dateFormats[name] = new Intl.DateTimeFormat(undefined, options);
      return dateFormats[name].format(date);
    } catch (err) {
      return fallback();
    }
  }

  function timestampLabel(value) {
    if (!value) return "";
    var date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return formatWith("stamp", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }, date, function () {
      return date.toLocaleString();
    });
  }

  /**
   * The time on a turn's caption: just the time for today, the date as well
   * for anything older. The card head keeps the full date; repeating "Oct 12"
   * over every bubble of a conversation was noise to scan past. The full date
   * and time are always on the caption's hover.
   *
   * @param {string} value ISO time
   * @param {Date} [now] for tests
   */
  function captionTimeLabel(value, now) {
    if (!value) return "";
    var date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    var today = now instanceof Date ? now : new Date();
    var sameDay =
      date.getFullYear() === today.getFullYear() &&
      date.getMonth() === today.getMonth() &&
      date.getDate() === today.getDate();
    if (!sameDay) return timestampLabel(value);
    return formatWith("time", { hour: "numeric", minute: "2-digit" }, date, function () {
      return date.toLocaleTimeString();
    });
  }

  // Each file tip gets its own id, so the name that shows it can point at it
  // with aria-describedby inside the rail's one shadow root.
  var turnFilesSeq = 0;

  /**
   * One turn of a card's conversation: a caption (who, then when) over a
   * bubble. The one builder for every turn on every card, so the reviewer's
   * words and the agent's look the same wherever they are drawn.
   *
   * @param {Element} host the element that becomes the turn
   * @param {function(string, string=, string=): Element} make the caller's own
   *   element factory, so the nodes carry that caller's chrome marker
   * @param {object} opts
   *   side    "you" (the reviewer, on the right) or "agent" (on the left)
   *   who     the caption's name
   *   at      ISO time, or null for none
   *   text    the words, set as text, never markup
   *   bubble  an existing node to use as the bubble instead of a new one (the
   *           Active tab's editable note is its own bubble)
   *   files   paths the agent changed, shown under a hover on the name
   *   names   extra class names for {cap, who, time, text, files, file}, so
   *           older selectors keep finding the parts they always found
   * @returns {{cap: Element, who: Element, time: Element|null, bubble: Element, files: Element|null}}
   */
  function fillTurn(host, make, opts) {
    var o = opts || {};
    var names = o.names || {};
    var withName = function (base, extra) {
      return extra ? base + " " + extra : base;
    };
    var side = o.side === "agent" ? "agent" : "you";
    host.classList.add("turn");
    host.setAttribute("data-side", side);
    var cap = make("div", withName("turn__cap", names.cap));
    var files = Array.isArray(o.files)
      ? o.files.filter(function (one) {
          return typeof one === "string" && one !== "";
        })
      : [];
    var who;
    if (files.length) {
      who = make("button", withName("turn__who turn__who--files", names.who), o.who || "");
      who.setAttribute("type", "button");
    } else {
      who = make("span", withName("turn__who", names.who), o.who || "");
    }
    cap.appendChild(who);
    var time = null;
    if (o.at) {
      time = make("time", withName("turn__time", names.time), captionTimeLabel(o.at));
      time.setAttribute("datetime", o.at);
      var when = new Date(o.at);
      if (Number.isFinite(when.getTime())) time.setAttribute("title", when.toLocaleString());
    }
    if (time) cap.appendChild(time);
    var list = null;
    if (files.length) {
      turnFilesSeq += 1;
      list = make("div", withName("turn__files", names.files));
      list.id = "lahe-turn-files-" + turnFilesSeq;
      list.setAttribute("role", "tooltip");
      list.appendChild(
        make("div", "turn__fileshead", files.length === 1 ? "Changed 1 file" : "Changed " + files.length + " files")
      );
      files.forEach(function (name) {
        list.appendChild(make("div", withName("turn__file", names.file), name));
      });
      cap.appendChild(list);
      who.setAttribute("aria-describedby", list.id);
    }
    host.appendChild(cap);
    var bubble = o.bubble || make("div", withName("bubble", names.text), o.text === undefined ? "" : String(o.text));
    if (o.bubble) {
      bubble.classList.add("bubble");
      if (names.text) bubble.classList.add(names.text);
    }
    host.appendChild(bubble);
    return { cap: cap, who: who, time: time, bubble: bubble, files: list };
  }

  /**
   * Rewrite a caption's time in place, for a turn whose node outlives one
   * paint (the Active tab's note is never rebuilt under the reviewer's caret).
   */
  function setTurnTime(time, at) {
    if (!time) return;
    time.textContent = captionTimeLabel(at);
    if (at) {
      time.setAttribute("datetime", at);
      var when = new Date(at);
      if (Number.isFinite(when.getTime())) time.setAttribute("title", when.toLocaleString());
      else time.removeAttribute("title");
    } else {
      time.removeAttribute("datetime");
      time.removeAttribute("title");
    }
  }

  // The named limit from D5, said on the status line rather than claimed as
  // covered: two windows in separate storage with no helper running cannot be
  // refused by anything, so the rail says so out loud.
  // It is SHOWN ONLY IN THE STATE IT DESCRIBES (see renderStatus): a caveat
  // about there being no helper, printed under a status line that says the
  // helper is storing and an agent is reading, contradicts the line above it and
  // teaches the reviewer to stop reading the footer.
  var LIMIT_SEPARATE_STORAGE_NO_HELPER =
    "A second window in a separate browser profile cannot be detected.";

  // How a tab module's sheet names itself inside the rail's closed root, so
  // ensureStyleSheet can find the one it already put there instead of adding a
  // second copy on every remount.
  var SHEET_ATTR = "data-lahe-sheet";

  // ---------------------------------------------------------------------------
  // How wide the rail is
  // ---------------------------------------------------------------------------
  //
  // Ken: "some of these responses are getting quite thorough and long, so the
  // chat rail should be drag-expandable." An agent's answer is a piece of
  // reading now, and a column sized for a one-line status note is the wrong
  // shape for it. So the reviewer drags the rail's left edge and the rail
  // remembers where they left it.
  //
  // The default stays exactly what it was, expressed in CSS so a rail nobody
  // has touched has no inline width at all: clamp(320px, 26vw, 392px).
  //
  // Nothing about the PAGE changes when the rail grows (D8). The rail is
  // position:fixed inside a closed root, so its width is not part of any layout
  // the page can see.

  // The default width, as three numbers rather than a CSS string, so the one
  // place it is spelled is here and the stylesheet is built from it. A rail
  // nobody has dragged carries no inline width at all and wears this.
  var RAIL_DEFAULT_MIN = 320;
  var RAIL_DEFAULT_VW = 26;
  var RAIL_DEFAULT_MAX = 392;

  // The narrowest useful rail. Below this the cards' own controls start
  // wrapping, so there is nothing to gain by letting the drag go further.
  var RAIL_MIN_WIDTH = 280;
  // The widest, as a share of the viewport. A rail past this is not a panel
  // beside the page, it IS the page, and the reviewer can no longer see what
  // they are reviewing.
  var RAIL_MAX_FRACTION = 0.7;
  // ...and never closer than this to the left edge, which is what keeps the
  // fraction sane on a narrow window: 70% of a 480px phone would leave 144px of
  // page, and this leaves a usable strip instead.
  var RAIL_MAX_MARGIN = 48;
  // The gap the rail keeps from the right edge of the viewport. It matches the
  // `right` in the .rail rule, and it is the difference between the rail's own
  // width and the allowance everything else keeps clear of.
  var RAIL_EDGE_GAP = 16;
  // One press of an arrow key. Small enough to tune with, large enough that the
  // rail visibly moves.
  var RAIL_KEY_STEP = 16;
  // What the grip says it is, to a screen reader and to a test.
  var RAIL_GRIP_LABEL = "Resize the review panel";

  /**
   * The width the rail may actually take, given the viewport it is in.
   *
   * Pure, and exported, because this is the whole of the resize policy: a test
   * can state the rule without a browser, and the drag, the keyboard and the
   * restore-from-storage path all clamp through this ONE function rather than
   * each having its own idea of the bounds.
   *
   * The minimum wins a fight with the maximum. On a viewport too narrow for
   * both, a rail clamped to something under RAIL_MIN_WIDTH is a rail whose
   * cards have started wrapping, and a reviewer on a small window is better
   * served by a readable panel that covers more of the page.
   *
   * @param {number} width          the width being asked for, in CSS pixels
   * @param {number} [viewportWidth] the viewport's width, when there is one
   * @returns {number|null} the width to use, rounded, or null for "not a width"
   */
  function clampRailWidth(width, viewportWidth) {
    var want = Number(width);
    if (!isFinite(want) || want <= 0) return null;
    var view = Number(viewportWidth);
    var max = null;
    if (isFinite(view) && view > 0) {
      max = Math.max(RAIL_MIN_WIDTH, Math.min(view * RAIL_MAX_FRACTION, view - RAIL_MAX_MARGIN));
    }
    if (want < RAIL_MIN_WIDTH) want = RAIL_MIN_WIDTH;
    if (max !== null && want > max) want = max;
    return Math.round(want);
  }

  // ---------------------------------------------------------------------------
  // Folding a card down to one line
  // ---------------------------------------------------------------------------
  //
  // Ken, 2026-09-15: "I'm scrolling through comments a lot now. We should make
  // individual comments in a thread collapsible, so I can close them down to a
  // single line when I'm doing a lot of chatting across lots of different
  // things."
  //
  // A collapsed card is a card that is STILL THERE, not one that is hidden: it
  // keeps its place in the pane, its state chip, its time, and both of the marks
  // that say something on it is worth reading. What goes away is the reading:
  // the quote, the body, the agent's answer, the composer.
  //
  // THE ONE READING RULE THIS CHANGES. A collapsed card does not count as
  // looked at, so opening the tab it sits in does not mark its reply read.
  // Expanding it does. Everything else about unseen, badges, toasts and neglect
  // is untouched; see tab_done.js, which owns all of it.
  //
  // These four are declared above the stylesheet because the stylesheet is built
  // from them, and a var read before its line runs is `undefined` in a selector.

  // The plain chevron the disclosure controls wear, in the card head and on a
  // thread round. Drawn rather than vendored: it is two strokes, and shipping a
  // second icon file to say "there is more under here" is not worth the
  // provenance note it would need.
  var CHEVRON_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="M9 5l7 7-7 7"/>' +
    "</svg>";

  // The card attribute that says it is folded. On the CARD rather than on a
  // child, so one attribute puts away every block the rail and the three tab
  // owners draw inside it, and nothing has to be told.
  var CARD_COLLAPSED_ATTR = "data-lahe-collapsed";
  // The marks a folded card still has to show. tab_done.js SETS all three of
  // these; the rail only reads them, which is what lets a folded card say "1
  // new" without this file knowing what a reply is. Spelled here so there is one
  // spelling: tab_done.js takes its own constants from these.
  var CARD_UNSEEN_ATTR = "data-lahe-unseen";
  // The narrower of the two: a reply nobody has read yet, and nothing else.
  // CARD_UNSEEN_ATTR also stays on a card for the rest of the visit that
  // brought the reviewer to it, so the badge's "which ones?" has an answer on
  // screen. The "1 new" tag reads THIS one, so a card the reviewer opened, read
  // and folded again never says "1 new" (Ken, 2026-10-12: "I can read
  // something and then close that card with the accordion and it still says
  // new").
  var CARD_UNREAD_ATTR = "data-lahe-unread";
  var CARD_ASKING_ATTR = "data-lahe-asking";
  // A ready card nobody has picked up, past the overdue rule. Set by the rail
  // alone, off the item and the helper's liveness answer.
  var CARD_LATE_ATTR = "data-lahe-late";

  // How much of what a card is about fits on its folded line. Long enough to
  // recognize the passage, short enough that every folded card is one row at
  // rail width.
  var COLLAPSED_LINE_MAX = 60;

  var CSS = [
    // all: initial stops every inheritable property of the host page (font,
    // color, line-height, letter-spacing) from reaching the rail. A closed
    // shadow root blocks the page's SELECTORS, never its inheritance.
    ":host{all:initial;position:fixed;z-index:2147483000;top:0;right:0;bottom:0;width:0;height:0;",
    "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;",
    "--ink:#15171c;--ink-soft:#565e6d;--ink-faint:#868f9f;--paper:#fff;--surface:#f6f7f9;",
    "--sunken:#eef0f4;--line:#e2e5eb;--line-soft:#eceef2;--accent:#3c56a5;--accent-ink:#2c3f7d;",
    "--accent-wash:rgba(60,86,165,.09);--warn:#8d5715;--warn-wash:rgba(180,120,30,.12);--bad:#c4372c;",
    "--good:#2c6f52;--shadow:0 1px 2px rgba(18,20,26,.06),0 14px 34px rgba(18,20,26,.13);",
    // THE CARD'S STATE IS A COLOR AS WELL AS A WORD. A draft the reviewer has
    // not submitted wears a quiet warm wash, and a card an agent has HANDLED
    // wears green, because green means done. A card that is sent and waiting is
    // not done, so it is not green (Ken, 2026-09-16: a waiting card "is green,
    // signifying success"): it is the plain card with the accent border. They
    // are washes over the card's paper, not fills: the reviewer's own sentence
    // stays the strongest thing on the card.
    "--draft-wash:#fdf8ef;--draft-line:#ecdcbe;",
    // The reviewer's own chat bubble: the accent mixed into the card's paper,
    // opaque so it reads the same on a draft, a ready and a handled card.
    "--you-wash:color-mix(in srgb,var(--accent) 9%,var(--paper));",
    "--radius:14px;--radius-sm:10px}",
    // THE PAGE PICKS THE SCHEME, NOT THE OS. highlight.js samples the reviewed
    // page's own background and stamps data-lahe-scheme on this rail's host, so
    // a dark-mode OS over a light page leaves the rail light and the tool stays
    // a quiet object on someone else's page instead of a black slab.
    ":host([data-lahe-scheme='dark']){",
    // Dark keeps the same relationship light has: the card and the rail are the
    // lit surface, the pane behind them is the ground. Inverting that is what
    // makes a dark UI read as a stack of holes.
    "--ink:#e9ebf0;--ink-soft:#a8b0be;--ink-faint:#7b8496;--paper:#1c2028;--surface:#14171c;",
    "--sunken:#0f1216;--line:#2c313b;--line-soft:#242932;--accent:#93a7ea;",
    // Raised from .14: at the lower alpha the question block was barely
    // separable from the card behind it, so the block's loudness rested on the
    // rule alone and D10's promise (a question cannot be scrolled past) was
    // thinner in dark than in light. Same relationship, not the same alpha.
    "--accent-ink:#b7c4f2;--accent-wash:rgba(147,167,234,.22);--warn:#dfae6a;--bad:#ef7a6f;",
    "--warn-wash:rgba(223,174,106,.14);--good:#7fc4a2;",
    // The same two washes, derived the way every other dark token here is: the
    // same relationship to the card's paper, not the same numbers. A light tint
    // carried into dark reads as a lit panel; these are the dark paper with the
    // hue mixed into it.
    "--draft-wash:#26221b;--draft-line:#3b3327;",
    "--you-wash:color-mix(in srgb,var(--accent) 17%,var(--paper));",
    "--shadow:0 1px 2px rgba(0,0,0,.4),0 16px 40px rgba(0,0,0,.45)}",
    "*{box-sizing:border-box;margin:0;padding:0;font:inherit;color:inherit}",
    "button{background:none;border:0;cursor:pointer;font:inherit;color:inherit}",
    ":focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:6px}",

    // --- the rail -----------------------------------------------------------
    // pointer-events comes back on here: the ONE page-level host is
    // pointer-events:none so the page stays clickable through it, and the two
    // things the rail actually draws turn it back on.
    ".rail{position:fixed;top:16px;right:" + RAIL_EDGE_GAP + "px;bottom:16px;",
    "width:clamp(" + RAIL_DEFAULT_MIN + "px," + RAIL_DEFAULT_VW + "vw," + RAIL_DEFAULT_MAX + "px);",
    "pointer-events:auto;",
    "display:flex;flex-direction:column;background:var(--paper);color:var(--ink);",
    "border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);",
    "overflow:hidden;font-size:13px;line-height:1.45;letter-spacing:.005em}",
    ".rail[hidden]{display:none}",

    // --- the resize grip ------------------------------------------------------
    // The rail is fixed to the right edge, so its LEFT edge is the one that
    // moves. The grip is an 8px hit area along that edge: wide enough to catch
    // with a mouse, narrow enough that it is not stealing presses from the
    // cards beside it.
    //
    // Inside the rail rather than straddling its border, because .rail is
    // overflow:hidden and anything hanging outside it would simply be clipped.
    // The visible affordance is the 2px line, which is what the reviewer aims
    // at, and it only appears on hover, focus or during a drag: a permanent
    // line down the inside edge would read as a second border.
    //
    // NO TRANSITION ON WIDTH anywhere. A rail that eases toward the pointer
    // feels broken while you are dragging it.
    ".grip{position:absolute;left:0;top:0;bottom:0;width:8px;z-index:6;",
    "cursor:col-resize;touch-action:none;background:none;border:0;padding:0}",
    ".grip::after{content:'';position:absolute;left:3px;top:0;bottom:0;width:2px;background:transparent}",
    ".grip:hover::after,.grip:focus-visible::after{background:var(--line)}",
    ".grip[data-lahe-dragging]::after{background:var(--accent)}",
    // The drag must not select the words it passes over, and it must not land a
    // press on a card when the pointer is released. The grip itself keeps its
    // events: it is the thing being dragged.
    ".rail[data-lahe-resizing]{-webkit-user-select:none;user-select:none}",
    ".rail[data-lahe-resizing]>*:not(.grip){pointer-events:none}",

    // position/z-index so the head's menu can hang over the panes below it.
    ".head{position:relative;z-index:3;display:flex;align-items:center;gap:10px;padding:13px 14px 12px;",
    "border-bottom:1px solid var(--line-soft)}",
    // THE STATUS DOT. The head's dot is the status line's dot: one reading of
    // "is my work stored, and is an agent on it", drawn where the eye starts.
    // Shape as well as color, so it reads without color vision:
    //   circle         stored, and an agent is listening or nothing is waiting
    //   circle + halo  an agent is working on it
    //   ring           stored, but no agent is listening
    //   square         kept in this browser, not stored yet
    //   triangle       work has waited too long; the rail also says so in words
    // The words live in the dot's title and in the screen-reader status row.
    // Its words show at once on hover, drawn here rather than as a title,
    // which the browser shows late.
    ".markwrap{position:relative;display:flex;align-items:center;justify-content:center;",
    "width:17px;height:17px;margin:-4px;flex:none}",
    ".markwrap[data-lahe-copy='true']{cursor:pointer}",
    ".markwrap[data-lahe-tip]:hover::after{content:attr(data-lahe-tip);position:absolute;left:0;",
    "top:calc(100% + 6px);width:260px;padding:8px 10px;border-radius:7px;background:#15171c;color:#fff;",
    "font-size:11.5px;font-weight:500;line-height:1.45;white-space:pre-line;z-index:10;",
    "box-shadow:0 6px 18px rgba(0,0,0,.25);pointer-events:none}",
    ".mark{width:9px;height:9px;border-radius:50%;background:var(--ink-faint);flex:none;",
    "box-sizing:border-box;cursor:default}",
    ".mark[data-status='stored']{background:var(--good)}",
    ".mark[data-status='kept_unconfirmed']{border-radius:2px;width:8px;height:8px}",
    // The helper is down: a red octagon, the one stop sign on the rail.
    // A white bar across it, like a stop sign, so it does not read as a dot.
    ".mark[data-status='kept_locally']{background:linear-gradient(#fff,#fff) center/62% 2px no-repeat,var(--bad);",
    "border-radius:0;width:12px;height:12px;",
    "clip-path:polygon(30% 0,70% 0,100% 30%,100% 70%,70% 100%,30% 100%,0 70%,0 30%)}",
    // Working pulses: a halo that swells and fades while the agent is on it.
    ".mark[data-agent='working']{background:var(--accent);animation:lahe-mark-pulse 1.6s ease-out infinite}",
    "@keyframes lahe-mark-pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 55%,transparent)}",
    "70%{box-shadow:0 0 0 6px color-mix(in srgb,var(--accent) 0%,transparent)}",
    "100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 0%,transparent)}}",
    "@media (prefers-reduced-motion:reduce){.mark[data-agent='working']{animation:none;",
    "box-shadow:0 0 0 3px var(--accent-wash)}}",
    ".mark[data-agent='absent'],.mark[data-agent='no_agent']{background:transparent;border:1.5px solid var(--ink-faint)}",
    ".mark[data-loud='true']{background:var(--warn);border:0;border-radius:0;width:11px;height:10px;",
    "clip-path:polygon(50% 0,100% 100%,0 100%)}",
    ".title{font-size:13px;font-weight:600;letter-spacing:-.005em}",
    ".head .spacer{flex:1}",
    ".iconbtn{width:26px;height:26px;border-radius:7px;color:var(--ink-soft);",
    "display:flex;align-items:center;justify-content:center;font-size:14px}",
    ".iconbtn:hover{background:var(--surface);color:var(--ink)}",
    ".iconbtn[aria-expanded='true']{background:var(--surface);color:var(--ink)}",
    // The PDF button: the swatch's twin in size, drawn the same way.
    ".pdfwrap{position:relative;display:flex;flex:none}",
    ".pdfbtn svg{width:16px;height:16px;display:block}",
    ".pdfbtn:disabled{opacity:.4;cursor:default;background:none;color:var(--ink-soft)}",

    // --- the head's menu ------------------------------------------------------
    // Copy and Export are HERE now, not standing in the footer (D10, revised
    // from Ken's real use): reachable in one click, in the reviewer's face
    // never. The button is the collapse arrow's twin, same hit area and same
    // quiet register, so the head reads as two controls rather than as one
    // control and one advertisement.
    ".menuwrap{position:relative;display:flex;flex:none}",
    ".menu{position:absolute;top:calc(100% + 7px);right:0;min-width:172px;z-index:4;",
    "display:flex;flex-direction:column;gap:1px;padding:5px;background:var(--paper);",
    "border:1px solid var(--line);border-radius:var(--radius-sm);box-shadow:var(--shadow)}",
    ".menu[hidden]{display:none}",
    ".menuitem{display:block;width:100%;text-align:left;white-space:nowrap;font-size:12.5px;",
    "font-weight:500;color:var(--ink);padding:7px 10px;border-radius:7px}",
    ".menuitem:hover{background:var(--surface)}",
    ".menuitem[hidden]{display:none}",
    // A group flies out to the side on hover, the way a desktop menu does. To
    // the LEFT, because the rail is against the window's right edge.
    ".menugroup{position:relative}",
    ".menuitem--group{display:flex;align-items:center;justify-content:space-between;gap:12px}",
    ".menuitem--group::after{content:'›';font-size:14px;line-height:1;color:var(--ink-faint)}",
    ".menuitem--group[aria-expanded='true']{background:var(--surface)}",
    // Fixed, and placed by setMenuGroupOpen from the group's own rect: the rail
    // clips what overflows it, and a fly-out has to stand outside the rail.
    ".submenu{position:fixed;top:auto;right:auto;min-width:190px}",
    // A bridge over the gap between the group and its fly-out, so a pointer
    // crossing it never counts as leaving.
    ".submenu::before{content:'';position:absolute;top:0;bottom:0;right:-12px;width:12px}",
    ".submenu:not(:has(> .menuitem:not([hidden]))){display:none}",

    // --- tabs ---------------------------------------------------------------
    ".tabs{display:flex;gap:2px;padding:8px 10px 0;border-bottom:1px solid var(--line-soft)}",
    ".tab{position:relative;padding:6px 10px 10px;font-size:12px;font-weight:500;",
    "color:var(--ink-soft);display:flex;align-items:center;gap:6px}",
    ".tab:hover{color:var(--ink)}",
    ".tab[aria-selected='true']{color:var(--ink);font-weight:600}",
    ".tab[aria-selected='true']::after{content:'';position:absolute;left:8px;right:8px;bottom:-1px;",
    "height:2px;background:var(--accent);border-radius:2px}",
    ".count{font-variant-numeric:tabular-nums;font-size:11px;color:var(--ink-faint);",
    "background:var(--surface);border-radius:999px;padding:1px 6px;min-width:20px;text-align:center}",
    ".tab[aria-selected='true'] .count{color:var(--accent-ink);background:var(--accent-wash)}",
    // The unseen badge, next to (never instead of) the total count. The count
    // says how much is in the tab; this says how much of it is NEW since the
    // reviewer last looked. Accent-filled so it reads at a glance, small enough
    // that a question card is still the loudest thing in the rail.
    ".newmark{font-variant-numeric:tabular-nums;font-size:10px;font-weight:700;line-height:1;",
    "color:#fff;background:var(--accent);border-radius:999px;padding:2px 5px;min-width:14px;text-align:center}",
    ":host([data-lahe-scheme='dark']) .newmark{color:#12151a}",
    ".newmark[hidden]{display:none}",

    // --- panes --------------------------------------------------------------
    ".panes{flex:1;overflow:hidden;display:flex;background:var(--surface)}",
    ".pane{flex:1;overflow-y:auto;padding:12px;display:none;flex-direction:column;gap:10px}",
    ".pane[data-current='true']{display:flex}",
    ".empty{color:var(--ink-faint);font-size:12px;padding:18px 4px;text-align:center}",
    ".pane:not(:has(.card:not([data-lahe-blank]))) .empty{display:block}",
    ".pane:has(.card:not([data-lahe-blank])) .empty{display:none}",
    ".card[data-lahe-blank]{display:none}",
    // The empty-page lines: read left to right like the card text they stand in
    // for, with the first line as a small heading.
    ".empty[data-lahe-empty='page']{text-align:left;padding:14px 6px;flex-direction:column;gap:7px}",
    ".pane:not(:has(.card:not([data-lahe-blank]))) .empty[data-lahe-empty='page']{display:flex}",
    ".empty__title{margin:0;font-size:13px;font-weight:600;color:var(--ink)}",
    ".empty__line{margin:0;font-size:12.5px;line-height:1.45;color:var(--ink-soft)}",

    // --- the pane head: the Active filter and the search box ------------------
    // One row above the cards (order -1, so a card placed before it never lands
    // on top). Not drawn on a pane with no cards, where it would narrow nothing
    // and push the "how to start" lines down.
    ".panehead{order:-1;flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
    ".pane:not(:has(.card:not([data-lahe-blank]))) .panehead{display:none}",
    // The kind filter: a small segmented control in the tab strip's quiet
    // register. The picked segment is a paper chip on a sunken track, the rest
    // are plain text.
    // The kind filter: one small button beside the search box, so the box
    // takes most of the row (Ken, 2026-10-12). It opens a popover holding the
    // three picks; a pick other than All shows its name on the button.
    ".filterwrap{position:relative;flex:none}",
    ".filterbtn{display:flex;align-items:center;gap:5px;font:inherit;font-size:11.5px;font-weight:550;",
    "line-height:1.3;color:var(--ink-soft);background:var(--paper);border:1px solid var(--line);",
    "border-radius:7px;padding:4px 7px;cursor:pointer}",
    ".filterbtn svg{width:13px;height:13px;flex:none}",
    ".filterbtn:hover{color:var(--ink)}",
    ".filterbtn[data-lahe-filtering='true']{color:var(--accent-ink);border-color:var(--accent);",
    "background:var(--accent-wash)}",
    ".filterbtn:focus-visible{outline:2px solid var(--accent);outline-offset:0}",
    ".filterbtn__label:empty{display:none}",
    ".filter{position:absolute;right:0;top:calc(100% + 4px);z-index:5;display:flex;flex-direction:column;",
    "gap:1px;padding:4px;min-width:124px;background:var(--paper);border:1px solid var(--line);",
    "border-radius:8px;box-shadow:0 6px 18px rgba(18,20,26,.12)}",
    ".filter[hidden]{display:none}",
    ".filter__opt{font-size:12px;font-weight:500;color:var(--ink);padding:5px 10px;text-align:left;",
    "border-radius:5px;line-height:1.3;background:transparent;border:0;font-family:inherit;cursor:pointer}",
    ".filter__opt:hover,.filter__opt:focus-visible{background:var(--sunken);outline:0}",
    ".filter__opt[aria-pressed='true']{color:var(--accent-ink);font-weight:600}",
    ".filter__opt[aria-pressed='true']::before{content:'\\2713\\00a0';}",
    // The search box: the card-action outline at the card-action size, taking
    // whatever the row leaves after the filter.
    ".search{flex:1 1 110px;min-width:0;box-sizing:border-box;font:inherit;font-size:11.5px;",
    "line-height:1.3;color:var(--ink);background:var(--paper);border:1px solid var(--line);",
    "border-radius:7px;padding:4px 8px;margin:0}",
    ".search::placeholder{color:var(--ink-faint)}",
    ".search:focus-visible{outline:2px solid var(--accent);outline-offset:0}",
    // A card whose words do not contain the search is not drawn. Set by the
    // search pass, never by a tab owner.
    ".card[data-lahe-search-miss],.lahe-rail-othercard[data-lahe-search-miss]{display:none}",
    ".searchempty{color:var(--ink-faint);font-size:12px;padding:18px 4px;text-align:center;",
    "overflow-wrap:anywhere}",
    ".searchempty[hidden]{display:none}",
    // The pick hides cards and the filed-elsewhere comments with them. It never
    // touches what a card holds, only whether the card is drawn.
    ".pane[data-lahe-filter='edits'] .card:not([" + HAND_EDIT_ATTR + "]),",
    ".pane[data-lahe-filter='edits'] [data-lahe-others],",
    ".pane[data-lahe-filter='comments'] .card[" + HAND_EDIT_ATTR + "]{display:none}",
    // Said only when the pane HAS cards and the pick hides all of them. An empty
    // pane keeps its own "nothing here" line instead.
    ".filterempty{display:none;color:var(--ink-faint);font-size:12px;padding:18px 4px;text-align:center}",
    ".pane[data-lahe-filter='edits']:has(.card:not([data-lahe-blank]))",
    ":not(:has(.card[" + HAND_EDIT_ATTR + "]:not([data-lahe-blank]))) .filterempty,",
    ".pane[data-lahe-filter='comments']:has(.card:not([data-lahe-blank]))",
    ":not(:has(.card:not([" + HAND_EDIT_ATTR + "]):not([data-lahe-blank]))) .filterempty{display:block}",
    // While a search is typed, the search's own line speaks for an empty pane,
    // so the two are never stacked.
    ".pane[data-lahe-searching] .filterempty{display:none !important}",

    // --- cards --------------------------------------------------------------
    ".card{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius-sm);",
    "padding:11px 12px 12px;display:flex;flex-direction:column;gap:8px;",
    "box-shadow:0 1px 1px rgba(18,20,26,.03)}",
    // The state, in color. Draft is a quiet warm wash: unsent, and only the
    // reviewer can see it. Ready is the plain card with the accent border: sent,
    // and not done yet. Handled is the plain card with the plain border: the
    // green HANDLED chip says done. A green wash under the grey captions and
    // grey agent bubbles made the two fight (Ken, 2026-10-14).
    ".card[data-state='draft']{background:var(--draft-wash);border-color:var(--draft-line)}",
    ".card[data-state='ready']{background:var(--paper);border-color:var(--accent)}",
    ".card[data-state='handled']{background:var(--paper);border-color:var(--line)}",
    // HELD (docs/features/20260917.01_hold_toggle). Not a fifth meaning added to
    // the three colors above: green stays "handled", the warm wash stays
    // "draft", so held is neutral, built only from tokens this rail already
    // has (--surface, --line). A dashed line is the whole signal; no accent
    // stripe layered on top (Ken flagged exactly that pattern as a banned
    // single-side colored border on the overdue banner, commit 51bfd2a: this
    // rail's own border already carries the meaning, on all four sides).
    ".card[data-state='held']{background:var(--surface);border-color:var(--line);border-style:dashed}",
    // A READY CARD NOBODY HAS PICKED UP, past the overdue rule. The signal is a
    // strong amber border (drawn two pixels wide with a ring, so nothing moves)
    // and the "waiting 12m" label, on the plain card. It is deliberately NOT a
    // wash: a warm wash is what a draft wears, and the two must not blur. After
    // the state rules so it wins over the ready accent, and it goes the moment a
    // reply lands, because the reply takes the item out of waiting.
    ".card[" + CARD_LATE_ATTR + "='true']{background:var(--paper);border-color:var(--warn);",
    "box-shadow:0 0 0 1px var(--warn)}",
    ".card__wait{display:none;font-size:10px;font-weight:600;color:var(--warn);white-space:nowrap;",
    "font-variant-numeric:tabular-nums}",
    ".card[" + CARD_LATE_ATTR + "='true'] .card__wait{display:inline}",
    // The wait takes the timestamp's place rather than sitting beside it: at
    // rail width both together pushed the state chip off the card. The exact
    // time is still one hover away on the wait itself.
    ".card[" + CARD_LATE_ATTR + "='true'] .card__time{display:none}",
    ".card:focus-within{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-wash)}",
    ".card__top{display:flex;align-items:center;gap:8px}",
    ".card__kind{font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;",
    "color:var(--ink-faint)}",

    // --- folding a card to one line -----------------------------------------
    //
    // The chevron is the same quiet weight as the head it sits in, and its TAP
    // TARGET IS 44px while its drawn box is not: the negative margins pull the
    // hit area out over the card's own padding, which is space nothing else
    // wants, so a thumb gets a real target and the head keeps its height.
    ".carddisclose{flex:none;position:relative;z-index:1;display:inline-flex;",
    "align-items:center;justify-content:center;width:44px;height:44px;",
    "margin:-12px -10px -12px -12px;padding:0;border:0;background:none;",
    "color:var(--ink-faint);cursor:pointer}",
    ".carddisclose:hover{color:var(--ink-soft)}",
    ".carddisclose:focus-visible{outline:2px solid var(--accent);outline-offset:-10px;border-radius:7px}",
    // Pointing right when the card is folded, a quarter turn down when it is
    // open. 120ms, which is long enough to read as a turn and short enough that
    // it never delays the reading underneath it.
    ".carddisclose svg{width:13px;height:13px;transform:rotate(90deg);",
    "transition:transform 120ms ease}",
    ".card[" + CARD_COLLAPSED_ATTR + "='true'] .carddisclose svg{transform:rotate(0deg)}",
    "@media (prefers-reduced-motion:reduce){.carddisclose svg{transition:none}}",
    // The folded line itself. Drawn always, shown only when the card is folded,
    // so nothing is built at the moment of the click.
    ".card__line{display:none;align-items:baseline;gap:7px;min-width:0}",
    ".card[" + CARD_COLLAPSED_ATTR + "='true'] .card__line{display:flex}",
    ".card__linetext{flex:1;min-width:0;font-size:12.5px;color:var(--ink-soft);",
    "white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    // The tag that keeps a folded card honest: something on it is worth reading
    // and the words for it are off the screen. Driven entirely by the two marks
    // tab_done already sets on the card, so it can never disagree with them.
    ".card__tag{flex:none;display:none;font-size:10px;font-weight:700;line-height:1;",
    "letter-spacing:.06em;text-transform:uppercase;border-radius:999px;padding:3px 6px;",
    "color:#fff;background:var(--accent)}",
    ":host([data-lahe-scheme='dark']) .card__tag{color:#12151a}",
    ".card[" + CARD_COLLAPSED_ATTR + "='true'][" + CARD_UNREAD_ATTR + "='true'] .card__tag--new{display:inline-block}",
    ".card[" + CARD_COLLAPSED_ATTR + "='true'][" + CARD_ASKING_ATTR + "='true'] .card__tag--ask{display:inline-block}",
    // A card that is both is a question, which is the louder of the two.
    ".card[" + CARD_COLLAPSED_ATTR + "='true'][" + CARD_ASKING_ATTR + "='true'] .card__tag--new{display:none}",
    // Everything a folded card puts away. The card keeps its head (kind, time,
    // state chip) and gains the line above; the reading goes.
    ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .card__quote,",
    ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .card__body,",
    ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .card__badges,",
    ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .agent,",
    ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .card__continuation,",
    ".card[" + CARD_COLLAPSED_ATTR + "='true'] > .card__notice{display:none}",
    ".card[" + CARD_COLLAPSED_ATTR + "='true']{gap:6px;padding-bottom:10px}",
    ".card__top .spacer{flex:1}",
    ".card__time,.agent__time{font-size:10px;color:var(--ink-faint);font-variant-numeric:tabular-nums;white-space:nowrap}",
    ".card__state{font-size:10px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;",
    "padding:2px 7px;border-radius:999px;background:var(--surface);color:var(--ink-soft)}",
    ".card__state[data-state='ready']{background:var(--accent-wash);color:var(--accent-ink)}",
    ".card__state[data-state='handled']{color:var(--good);background:transparent;",
    "border:1px solid currentColor}",
    ".card__state[data-state='not_handled']{color:var(--warn);background:var(--warn-wash)}",
    ".card__state[data-state='refused']{color:var(--warn);background:var(--warn-wash)}",
    // The chip is a button on an outstanding card: it opens the card's own
    // one-item menu, "Mark as done". The tip is the status dot's, anchored to
    // the right because the chip sits at the card's right edge.
    ".statewrap{position:relative;display:inline-flex;flex:none}",
    ".card__state[role='button']{cursor:pointer}",
    ".card__state[role='button']:hover,.card__state[aria-expanded='true']{box-shadow:inset 0 0 0 1px currentColor}",
    ".card__state[role='button']:focus-visible{outline:2px solid var(--accent);outline-offset:2px}",
    ".statewrap[data-lahe-tip]:hover::after{content:attr(data-lahe-tip);position:absolute;right:0;",
    "top:calc(100% + 6px);width:200px;padding:8px 10px;border-radius:7px;background:#15171c;color:#fff;",
    "font-size:11.5px;font-weight:500;line-height:1.45;white-space:pre-line;z-index:10;text-transform:none;",
    "letter-spacing:normal;box-shadow:0 6px 18px rgba(0,0,0,.25);pointer-events:none}",
    ".statewrap[data-lahe-open='true']::after{display:none}",
    ".statemenu{min-width:150px;z-index:11}",
    // A quote rule, which is what a quote has looked like since print. It is
    // decoration, not a signal: it says "these are the page's words, not the
    // reviewer's," and it never means anything is new or unread.
    ".card__quote{font-size:12px;color:var(--ink-soft);border-left:3px solid var(--ink-faint);",
    "padding-left:9px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}",
    // A passage longer than two lines can be opened out: the quote itself is
    // the control, so there is no extra row on a card whose passage is short.
    ".card__quote[data-lahe-more='true']{cursor:pointer}",
    ".card__quote[data-lahe-more='true']:hover{color:var(--ink)}",
    ".card__quote[data-lahe-more='true']:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:3px}",
    ".card__quote[data-lahe-quote-open='true']{display:block;-webkit-line-clamp:unset;overflow:visible}",
    ".card__body{font-size:13.5px;line-height:1.5;color:var(--ink);display:flex;",
    "flex-direction:column;gap:8px}",
    ".card__body:empty{display:none}",
    ".card__continuation:empty{display:none}",
    // A text box a tab owner hosts in a card reads as part of the card rather
    // than as a form control dropped into one. 1D owns the box; the rail owns
    // how anything inside its own surface looks, and specificity this low is
    // overridable by the owner.
    ".card__body textarea,.card__body input[type='text']{width:100%;border:0;background:transparent;",
    "resize:none;min-height:3.2em;font:inherit;font-size:13.5px;line-height:1.5;color:var(--ink);",
    "outline:0;padding:0}",
    ".card__body textarea::placeholder{color:var(--ink-faint)}",
    // THE ONE QUIET ACTION REGISTER FOR ANYTHING INSIDE A CARD. Every tab owner
    // that puts a control on a card uses it, so the rail has one button voice
    // rather than one per file. It is deliberately small and outlined: these sit
    // under the reviewer's own sentence and must not compete with it.
    ".cardacts{display:flex;align-items:center;gap:7px;flex-wrap:wrap}",
    ".cardacts:not(:has(> :not([hidden]))){display:none}",
    ".cardact[hidden]{display:none}",
    // Send sits at the right end, like every other send in the rail, so its
    // held tip (anchored right) stays inside the card.
    ".cardact[data-lahe-act='send']{margin-left:auto}",
    ".cardacts:empty{display:none}",
    ".cardact{font-size:11.5px;font-weight:550;color:var(--ink-soft);border:1px solid var(--line);",
    "border-radius:7px;padding:3px 9px;background:var(--paper)}",
    ".cardact:hover{color:var(--ink);background:var(--surface)}",
    ".cardact--quiet{border-color:transparent;background:none;padding:3px 5px}",
    ".cardact--quiet:hover{background:var(--surface);border-color:var(--line-soft)}",

    // A HANDLED CARD IS NOT AN ACTIVE ONE, AND IT SAYS EACH THING ONCE. The
    // Active tab's row stays attached to a card that moved to Done (withdrawing
    // it would re-parent a node the reviewer may be in, which is the rail's own
    // law), so the pane it landed in decides what shows. On a handled card the
    // Done row carries the reviewer's words and Reopen, the rail's own .agent
    // block carries what the agent said and the files, and the Active row's copy
    // of the note and its Reword/Delete are not drawn.
    ".card[data-state='handled'] .card__body > [data-lahe-active-row]{display:none}",

    ".card__badges{display:flex;flex-direction:column;gap:5px}",
    ".card__badges:empty{display:none}",
    ".badge{font-size:12px;color:var(--warn);background:var(--warn-wash);border-radius:7px;",
    "padding:6px 8px}",
    ".card__notice{font-size:12px;color:var(--ink-faint)}",
    ".card__notice:empty{display:none}",

    // --- the conversation ------------------------------------------------------
    //
    // Ken, 2026-10-12: the threaded cards had been "designed by accretion of
    // new features". A card's exchange now reads like a chat: the reviewer's
    // turns sit on the right in a tinted bubble, the agent's on the left in a
    // plain one, each under one small caption (who, then when). Every turn on
    // every card is drawn by fillTurn (beside timestampLabel), in the Active and Done tabs alike,
    // so there is one bubble, one caption and one spacing step.
    //
    // THE SPACING SCALE. 3px from a caption to its bubble, and the card's own
    // 8px between one turn and the next, wherever the two turns live. Nothing
    // in a turn adds a margin of its own.
    //
    // THE GRAY RULE. Gray is for the caption and for the quoted page text, the
    // two things that are about the words rather than the words. Both the
    // reviewer's and the agent's words are full ink at the same size.
    //
    // A turn is 88% of the card wide and pushed to its own side; the bubble in
    // it is as wide as its words. The caption stretches the turn's width so the
    // file tip under the agent's name can be as wide as the card.
    ".turn{display:flex;flex-direction:column;gap:3px;width:88%;min-width:0}",
    ".turn[data-side='you']{align-self:flex-end;align-items:flex-end}",
    ".turn[data-side='agent']{align-self:flex-start;align-items:flex-start}",
    ".turn__cap{align-self:stretch;position:relative;display:flex;align-items:baseline;gap:6px;",
    "min-width:0;padding:0 2px;font-size:11px;line-height:1.35;color:var(--ink-faint)}",
    ".turn[data-side='you'] .turn__cap{justify-content:flex-end}",
    ".turn__who{font-weight:600;color:var(--ink-soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
    "min-width:0}",
    ".turn__time{flex:none;font-variant-numeric:tabular-nums;white-space:nowrap}",
    ".bubble{display:block;max-width:100%;min-width:0;padding:7px 11px;border-radius:12px;",
    "border:1px solid transparent;font-size:13.5px;line-height:1.5;color:var(--ink);",
    "white-space:pre-wrap;overflow-wrap:anywhere}",
    // The corner nearest the speaker is the tail, the way chat bubbles point.
    ".turn[data-side='you'] .bubble{background:var(--you-wash);border-bottom-right-radius:4px}",
    // Grey, not white: a white bubble reads as a box to type into, and the
    // follow-up box right below it is white. (Ken, 2026-10-12.)
    ".turn[data-side='agent'] .bubble{background:var(--sunken);",
    "border-bottom-left-radius:4px}",
    // THE FILES ARE ONE HOVER AWAY. The agent's name is a button when it
    // changed files: hovering it, focusing it, or clicking it (which focuses it,
    // so a touch screen gets it too) shows the list. The dotted underline is the
    // only sign that there is something under the name. The list stays in the
    // DOM, so a screen reader hears it through aria-describedby.
    ".turn__who--files{font-weight:600;color:var(--ink-soft);cursor:help;padding:0;",
    "text-decoration:underline dotted;text-decoration-color:var(--ink-faint);text-underline-offset:2px}",
    ".turn__who--files:hover,.turn__who--files:focus{color:var(--ink)}",
    ".turn__files{display:none;position:absolute;left:0;top:calc(100% + 4px);z-index:6;",
    "width:max-content;max-width:calc(100% / .88);flex-direction:column;gap:3px;",
    "padding:8px 10px;border-radius:7px;background:#15171c;color:#fff;",
    "box-shadow:0 6px 18px rgba(0,0,0,.25);pointer-events:none;",
    "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:1.4}",
    ":host([data-lahe-scheme='dark']) .turn__files{background:#0b0d11;border:1px solid var(--line)}",
    ".turn__who--files:hover~.turn__files,.turn__who--files:focus~.turn__files{display:flex}",
    ".turn__fileshead{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;",
    "font-size:10.5px;font-weight:600;color:rgba(255,255,255,.65)}",
    // One path per line, and it breaks: repo paths have no natural break
    // points, and the longest one still has to fit inside the card.
    ".turn__file{overflow-wrap:anywhere;word-break:break-word}",

    // The rail's own carrier for the agent's current answer is a turn like
    // any other. A loud one (an agent message the reviewer has not dealt with)
    // wears the accent on its bubble, all the way round.
    ".agent:empty{display:none}",
    ".agent.is-loud .bubble{background:var(--accent-wash);border:2px solid var(--accent)}",
    ".agent.is-loud .turn__who{color:var(--accent-ink)}",

    // --- the missing-pandoc line ---------------------------------------------
    //
    // A rendered Markdown page whose fenced divs (::: blocks) show as plain
    // text because the machine has no pandoc carries a meta tag
    // (markers.RENDER_NOTE_NAME). The rail says why, once, in quiet words under
    // the head. The text is the rail's own (RENDER_NOTE_TEXT); the page only
    // says that it happened. Ken's wording, docs/features/20261017.02_pandoc_render.
    ".render-note{margin:10px 10px 0;padding:9px 12px;border-radius:var(--radius-sm);",
    "background:var(--sunken);border:1px solid var(--line);font-size:12px;line-height:1.4;color:var(--ink-soft)}",
    ".render-note[hidden]{display:none}",

    // --- the overdue banner ---------------------------------------------------
    //
    // At the top of the rail, under the head, where it is read before any card.
    // Shown exactly while the footer line is loud, and gone when it is not.
    // A full border on --warn carries the signal on all four sides, matching
    // the late card's own ring (see CARD_LATE_ATTR below). No accent stripe on
    // one side alone: that reads as a single-side colored border, which this
    // rail's own style rules ban the same way the document style guide does.
    ".late{display:none;flex-direction:column;gap:7px;margin:10px 10px 0;padding:11px 12px;",
    "border-radius:var(--radius-sm);background:var(--warn-wash);border:1px solid var(--warn)}",
    ".late[data-shown='true']{display:flex}",
    ".late__title{font-size:12.5px;font-weight:700;color:var(--ink);line-height:1.4}",
    ".late__check{font-size:12px;color:var(--ink-soft);line-height:1.45}",
    ".late__btn{align-self:flex-start;font-size:12px;font-weight:600;padding:6px 12px;border-radius:8px;",
    "background:var(--accent);border:1px solid var(--accent);color:#fff;cursor:pointer}",
    ":host([data-lahe-scheme='dark']) .late__btn{color:#12151a}",
    ".late__btn:hover{filter:brightness(1.06)}",
    ".late__note{font-size:11.5px;color:var(--ink-soft);line-height:1.4}",
    ".late__note:empty{display:none}",
    ".late__message{display:none;font-size:11px;line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere;",
    "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--paper);",
    "border:1px solid var(--line);border-radius:7px;padding:7px 8px;user-select:text;-webkit-user-select:text}",
    ".late__message[data-shown='true']{display:block}",

    // --- the Document style button and its dropdown ---------------------------
    // The button is the head's third icon button, the menu's twin in size and
    // register: a swatch glyph, because a word does not fit beside "Review"
    // at the rail's narrowest and a palette is what the control changes.
    // While a preview is on (or a removed style is still to be read about),
    // a small dot sits on its corner, ringed in the rail's paper so it reads on
    // either scheme: accent for a preview, warn for a removed style. It says
    // the page is not in its own style with the dropdown closed.
    ".stylewrap{display:flex;flex:none}",
    ".stylewrap[hidden]{display:none}",
    ".stylebtn{position:relative}",
    ".stylebtn svg{width:16px;height:16px;display:block}",
    ".stylebtn[data-indicator]{color:var(--ink)}",
    ".stylebtn__dot{display:none;position:absolute;top:3px;right:3px;width:7px;height:7px;",
    "border-radius:50%;background:var(--accent);box-shadow:0 0 0 2px var(--paper)}",
    ".stylebtn[data-indicator] .stylebtn__dot{display:block}",
    ".stylebtn[data-indicator='removed'] .stylebtn__dot{background:var(--warn)}",
    // The dropdown hangs from the head under the button, on the menu's
    // surface, and over the panes below it. Open, it is a title row, the status
    // line with its actions, the list and its notes. The buttons are the rail's
    // own: .refusal__btn for the one primary action, .endpanel__no for Back and
    // Close. Nothing animates. Its height is held inside the rail, which clips.
    ".stylepanel{display:none;position:absolute;top:calc(100% - 4px);right:10px;z-index:4;",
    "width:min(340px,calc(100% - 20px));max-height:calc(100vh - 110px);overflow-y:auto;",
    "flex-direction:column;gap:9px;padding:11px 12px;",
    "border-radius:var(--radius-sm);background:var(--paper);border:1px solid var(--line);box-shadow:var(--shadow)}",
    ".stylepanel[data-shown='open']{display:flex}",
    ".keyspanel__list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:9px}",
    ".keyspanel__row{display:flex;flex-direction:column;gap:3px;font-size:12px;line-height:1.45;color:var(--ink-soft)}",
    ".keyspanel__row kbd{align-self:flex-start}",
    // Which key sends a comment: a two-part switch above the list, on a sunken
    // track with the picked part a paper chip.
    ".keyspanel__send{display:flex;align-items:center;justify-content:space-between;gap:8px;",
    "font-size:12px;color:var(--ink-soft);padding-bottom:10px;border-bottom:1px solid var(--line)}",
    ".sendkey{display:flex;gap:2px;padding:2px;border-radius:7px;background:var(--sunken)}",
    ".sendkey__opt{font:inherit;font-size:11.5px;font-weight:550;line-height:1.3;color:var(--ink-soft);",
    "background:transparent;border:0;border-radius:5px;padding:3px 9px;cursor:pointer}",
    ".sendkey__opt:hover{color:var(--ink)}",
    ".sendkey__opt[aria-pressed='true']{background:var(--paper);color:var(--ink);box-shadow:0 1px 2px rgba(18,20,26,.14)}",
    ".sendkey__opt:focus-visible{outline:2px solid var(--accent);outline-offset:0}",
    ".stylepanel__head{display:flex;align-items:center;justify-content:space-between;gap:8px}",
    ".stylepanel__title{font-size:12.5px;font-weight:700;color:var(--ink)}",
    // A column: the line, then its buttons. The words wrap rather than clip,
    // because the waiting sentence is the one a reviewer most needs to read
    // whole, and Back beside it left no room for it.
    ".stylepanel__line{display:flex;flex-direction:column;align-items:flex-start;gap:8px}",
    ".stylepanel__status{font-size:12px;color:var(--ink-soft);line-height:1.45;overflow-wrap:anywhere}",
    ".stylepanel__status:empty{display:none}",
    ".stylepanel__acts{display:flex;flex-wrap:wrap;align-items:center;gap:8px}",
    ".stylepanel__acts[hidden]{display:none}",
    ".stylepanel .refusal__btn{align-self:auto}",
    // Past eight rows the list scrolls. A name wraps; it is never clipped.
    ".stylepanel__list{display:flex;flex-direction:column;gap:1px;max-height:250px;overflow-y:auto;",
    "margin:0 -6px;padding:1px 6px}",
    ".stylepanel__row{display:flex;align-items:center;gap:9px;padding:6px 8px;border-radius:7px;",
    "cursor:pointer;font-size:12.5px;color:var(--ink)}",
    ".stylepanel__row:hover{background:var(--sunken)}",
    ".stylepanel__row:has(input:checked){background:var(--accent-wash)}",
    ".stylepanel__radio{flex:none;margin:0;width:14px;height:14px;accent-color:var(--accent);cursor:pointer}",
    ".stylepanel__label{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:baseline;gap:1px 7px}",
    ".stylepanel__name{font-weight:550;overflow-wrap:anywhere}",
    ".stylepanel__row:has(input:checked) .stylepanel__name{font-weight:650}",
    ".stylepanel__doc{font-size:11px;color:var(--ink-faint)}",
    ".stylepanel__doc[hidden]{display:none}",
    // Six 10px squares, right-aligned in a fixed width, so every row's strip
    // lines up and a style with no palette leaves the space empty.
    ".stylepanel__strip{flex:none;width:70px;display:flex;justify-content:flex-end;gap:2px}",
    ".stylepanel__swatch{width:10px;height:10px;border:1px solid var(--line);border-radius:2px}",
    ".stylepanel__notes{display:flex;flex-direction:column;gap:6px}",
    ".stylepanel__notes:empty{display:none}",
    ".stylepanel__note{font-size:11.5px;color:var(--ink-soft);line-height:1.55}",
    ".stylepanel__note code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;",
    "color:var(--ink)}",
    ".stylepanel__link{color:var(--accent-ink);font-weight:600;text-decoration:underline;",
    "text-underline-offset:2px}",
    ".stylepanel__link:hover{color:var(--accent)}",

    // --- footer -------------------------------------------------------------
    ".foot{border-top:1px solid var(--line-soft);background:var(--paper);",
    "padding:10px 12px 11px;display:flex;align-items:stretch;gap:10px}",
    ".chips{display:flex;flex-direction:column;gap:6px}",
    ".chips:empty{display:none}",
    ".chip{display:flex;align-items:flex-start;gap:8px;font-size:12px;line-height:1.4;",
    "background:var(--warn-wash);color:var(--ink);border-radius:8px;padding:7px 8px 7px 10px}",
    // min-width:0 and the wrap rules are load bearing: a chip is a flex item, a
    // flex item will not shrink below its content, and one long unbroken path in
    // the detail line pushed the whole chip wider than the rail so the first
    // sentence was clipped off the side, unreadable (Ken, live, 2026-08-18).
    ".chip__text{flex:1;min-width:0;overflow-wrap:anywhere;word-break:break-word}",
    // pre-line, so a detail that names several things one per line (the
    // broken choice groups) keeps its lines; a one-line detail is unchanged.
    ".chip__remedy{display:block;color:var(--ink-soft);font-size:11.5px;margin-top:2px;",
    "overflow-wrap:anywhere;word-break:break-word;white-space:pre-line}",
    // DETAILS. The technical half of a problem (addresses, ids, the browser's
    // error), closed until asked for, so the sentence above it stays short.
    ".details{margin-top:5px;font-size:11.5px;color:var(--ink-soft)}",
    ".details__label{cursor:pointer;width:fit-content}",
    ".details__label:hover{color:var(--ink)}",
    ".details__line{margin-top:3px;line-height:1.45;overflow-wrap:anywhere;white-space:pre-line}",
    ".refusal .details{margin-top:0}",
    ".chip__copy{display:block;margin-top:5px;padding:2px 8px;border-radius:6px;font-size:11.5px;",
    "background:var(--ink);color:var(--paper,#fff);cursor:pointer}",
    ".chip__action{display:block;margin-top:6px;padding:3px 10px;border-radius:7px;font-size:11.5px;font-weight:600;",
    "background:var(--accent);color:var(--paper,#fff);cursor:pointer}",
    ".chip__action[disabled]{opacity:.6;cursor:default}",
    ".chip__x{width:20px;height:20px;border-radius:5px;color:var(--ink-soft);flex:none;",
    "display:flex;align-items:center;justify-content:center;font-size:13px}",
    ".chip__x:hover{background:rgba(0,0,0,.06);color:var(--ink)}",
    ".chip__count{font-variant-numeric:tabular-nums;color:var(--ink-faint);font-size:11px}",

    // THE ONE STATUS LINE: is the work stored, and has anything come back. Two
    // rows here used to answer those separately and could contradict each other
    // in front of the reviewer. Calm by default, because the healthy reading is
    // most of the reviewer's session and a rail that shouts through it is a rail
    // nobody reads by the third comment.
    // The row is for screen readers now: the head's dot is what the eye reads,
    // and the row's words are the dot's title. Kept as a live region so a
    // change is still announced.
    ".statusline{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;",
    "clip:rect(0 0 0 0);white-space:nowrap;border:0}",
    ".status{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--ink-soft);flex:1;min-width:0}",
    // LOUD IS THE WAIT'S DOING. Last, so it wins over the calm rules above it:
    // an item nobody has answered in ten minutes, or one the machine can see
    // nothing has picked up, is the one thing on this line worth interrupting
    // for.
    ".status[data-loud='true']{color:var(--warn-ink,var(--ink));font-weight:600}",
    ".status__text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",

    // THE HOLD TOGGLE (docs/features/20260917.01_hold_toggle). Beside the
    // status line, not a new zone: this is already the rail's place for "state
    // of the conversation with the agent," and Hold is exactly that. A real
    // switch, drawn with the rail's own neutral tokens: pressed reads as a
    // filled pill on --sunken, the same surface the end-review panel's buttons
    // use for their own pressed state, never a new hue.
    // One full-width button that names what pressing it does: "Hold sending
    // messages", then, while held, "Send N held messages", drawn as the
    // primary action because that is the thing left to do.
    ".holdrow{display:flex;align-items:center;gap:6px 8px;flex-wrap:wrap}",
    ".holdbtn{display:flex;align-items:center;justify-content:center;width:100%;",
    "font-size:12px;font-weight:600;color:var(--ink-soft);padding:7px 10px;border-radius:var(--radius-sm);",
    "border:1px solid var(--line);background:var(--paper)}",
    ".holdbtn:hover{background:var(--surface);color:var(--ink)}",
    ".holdbtn[aria-pressed='true']{background:var(--accent);border-color:var(--accent);color:#fff}",
    ".holdbtn[aria-pressed='true']:hover{background:var(--accent-ink);border-color:var(--accent-ink);color:#fff}",
    // The count is said on the button now; this stays as the screen-reader
    // announcement of a change.
    ".holdcount{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);",
    "white-space:nowrap;border:0}",
    ".holdcount:empty{display:none}",

    ".limit{font-size:11.5px;color:var(--ink-faint);line-height:1.4}",
    ".limit:empty{display:none}",

    // The refusal panel (D5): shown when this window lost the claim and is
    // read-only. It carries the reason and the one control that undoes it,
    // "Review here instead", which moves the review to this window.
    ".refusal{display:none;flex-direction:column;gap:8px;padding:11px 12px;border-radius:var(--radius-sm);",
    "background:var(--warn-wash);border:1px solid rgba(180,120,30,.28);margin-bottom:2px}",
    ".refusal[data-shown='true']{display:flex}",
    ".refusal__title{font-size:12px;font-weight:700;color:var(--warn);line-height:1.4;",
    "display:flex;align-items:flex-start;justify-content:space-between;gap:8px}",
    ".refusal__x{border:0;background:transparent;color:var(--ink-soft);font-size:14px;line-height:1;",
    "cursor:pointer;padding:0 2px}",
    ".refusal__x:hover{color:var(--ink)}",
    ".refusal__reason{font-size:11.5px;color:var(--ink-soft);line-height:1.45;",
    "overflow-wrap:anywhere;white-space:pre-wrap}",
    ".refusal__btn{align-self:flex-start;font-size:12px;font-weight:600;padding:6px 12px;border-radius:8px;",
    "background:var(--accent);border:1px solid var(--accent);color:#fff;cursor:pointer}",
    ":host([data-lahe-scheme='dark']) .refusal__btn{color:#12151a}",
    ".refusal__btn:hover{filter:brightness(1.06)}",
    ".refusal__btn[disabled]{opacity:.6;cursor:default}",
    ".refusal__btn[hidden]{display:none}",
    // THE NUDGE. A click or keypress on a locked box in a read-only window
    // answers at once: the panel comes back if it was dismissed, and its
    // button pulses twice so the eye lands on the way out (board row
    // LAHE-readonly-click-feedback). One attribute, set for the length of the
    // animation and then taken off, so the next nudge can run it again.
    ".refusal[data-nudge='true']{animation:lahe-refusal-nudge .9s ease-out}",
    ".refusal[data-nudge='true'] .refusal__btn{animation:lahe-refusal-btn-nudge .9s ease-out}",
    "@keyframes lahe-refusal-nudge{0%,100%{box-shadow:0 0 0 0 rgba(180,120,30,0)}",
    "20%,60%{box-shadow:0 0 0 3px rgba(180,120,30,.45)}40%,80%{box-shadow:0 0 0 1px rgba(180,120,30,.2)}}",
    "@keyframes lahe-refusal-btn-nudge{0%,100%{transform:scale(1)}20%,60%{transform:scale(1.06)}40%,80%{transform:scale(1)}}",
    "@media (prefers-reduced-motion:reduce){.refusal[data-nudge='true'],.refusal[data-nudge='true'] .refusal__btn{animation:none}}",

    // The confirm before the door. There is no window.confirm anywhere in this
    // library: a browser dialog is the page's chrome, not the rail's, and it
    // cannot say what is unfinished. This can, which is the entire point of
    // asking (D10: ending is a deliberate act, and the reviewer should know
    // what they are ending on top of).
    ".endpanel{display:none;flex-direction:column;gap:7px;padding:11px 12px;border-radius:var(--radius-sm);",
    "background:var(--surface);border:1px solid var(--line);margin-bottom:2px}",
    ".endpanel[data-shown='true']{display:flex}",
    ".endpanel__title{font-size:12.5px;font-weight:700;color:var(--ink)}",
    ".endpanel__what{font-size:11.5px;color:var(--ink-soft);line-height:1.45}",
    ".endpanel__kept{font-size:11.5px;color:var(--ink-faint);line-height:1.45}",
    ".endpanel__kept:empty{display:none}",
    ".endpanel__acts{display:flex;align-items:center;gap:8px}",
    ".endpanel__go,.endpanel__no{font-size:12px;font-weight:550;padding:5px 11px;border-radius:7px;",
    "border:1px solid var(--line);background:var(--paper);color:var(--ink);cursor:pointer}",
    ".endpanel__go:hover,.endpanel__no:hover{background:var(--sunken)}",
    ".endpanel__go[disabled],.endpanel__no[disabled]{opacity:.6;cursor:default}",
    ".endpanel__go[hidden],.endpanel__no[hidden]{display:none}",

    "kbd{font-family:inherit;font-size:11px;font-weight:600;color:var(--ink);",
    "background:var(--sunken);border:1px solid var(--line);border-bottom-width:2px;",
    "border-radius:5px;padding:1px 5px;letter-spacing:.01em}",

    // THE DOOR, BESIDE THE HINTS. Ending a review is the one control that
    // closes the session, so it is standing UI rather than a menu item: a
    // reviewer looking for the way out should not have to open a menu to find
    // it. The row keeps the hints on flex:1 so they wrap exactly as they did,
    // and the button is a narrow strip beside them, spanning both hint rows.
    // Its register is deliberately quiet, and never readable as a submit
    // button under the reviewer's own words.
    // The door is as tall as the whole bottom bar, not just the hints. Ken asked
    // for that and it is also what makes it read as a way OUT rather than one more
    // control in a row of them: it is the full height of the thing it closes.
    // .foot is the row now and .footmain is the column that used to be .foot, so
    // everything the footer stacks keeps stacking and the door sits beside all of
    // it. align-items:stretch is what gives the button its height.
    ".footmain{flex:1;min-width:0;display:flex;flex-direction:column;gap:9px}",
    ".endbtn{flex:none;width:38px;display:flex;align-items:center;justify-content:center;",
    "border:1px solid var(--line);border-radius:7px;background:var(--paper);color:var(--ink-soft);cursor:pointer}",
    ".endbtn:hover{background:var(--surface);color:var(--ink)}",
    ".endbtn[disabled]{opacity:.55;cursor:default}",
    ".endbtn svg{width:18px;height:18px;display:block}",

    // --- the collapsed pill --------------------------------------------------
    // It never overlaps the open rail because it only exists while the rail is
    // hidden. Two elements that are never on screen together cannot overlap.
    // right/bottom are the DEFAULT corner, not the only one. A reviewer can drag
    // the pill off it (see "Moving the pill out of the page's way"), and the
    // inline offsets that lands write over these.
    //
    // touch-action:none is what makes that possible on the device that needs it.
    // Without it the browser claims a finger drag as a scroll before the layer
    // sees a second pointermove, so the pill cannot be moved on a phone at all,
    // which is the only place anyone wanted to move it.
    ".pill{position:fixed;right:16px;bottom:16px;pointer-events:auto;display:flex;align-items:center;gap:8px;",
    "height:38px;padding:0 14px;border-radius:999px;background:var(--paper);color:var(--ink);",
    "border:1px solid var(--line);box-shadow:var(--shadow);font-size:12.5px;font-weight:550;",
    "touch-action:none;-webkit-user-select:none;user-select:none;cursor:grab}",
    ".pill[data-lahe-dragging]{cursor:grabbing;box-shadow:var(--shadow),0 0 0 1px var(--accent)}",
    ".pill[hidden]{display:none}",
    ".pill:hover{background:var(--surface)}",
    // The pill's dot is the head's status dot, same shapes and colors (.mark),
    // so the rail closed says what the rail open says.
    ".pill__count{font-variant-numeric:tabular-nums;color:var(--ink-faint);font-weight:500}",
    ".pill__count[hidden]{display:none}",
    // THE PILL, LATE. The rail can be closed for most of a session, and the
    // banner is inside it. So the pill wears the late card's signal: the amber
    // border and ring, an amber dot, and the wait. No motion and no sound.
    ".pill__wait{display:none;font-variant-numeric:tabular-nums;font-weight:650;color:var(--warn)}",
    ".pill[data-lahe-late='true']{border-color:var(--warn);box-shadow:var(--shadow),0 0 0 1px var(--warn)}",
    ".pill[data-lahe-late='true'] .pill__wait{display:inline}",
    // THE PILL, HELD (docs/features/20260917.01_hold_toggle). Neutral, on the
    // same tokens as the held card, and never at the same time as late above:
    // renderStatus shows held whenever it applies, because held is the more
    // actionable of the two ("you did this on purpose") and a card only ever
    // reads as held while Hold suppresses it from the overdue clock entirely.
    ".pill[data-lahe-held='true']{border-color:var(--line);box-shadow:var(--shadow),0 0 0 1px var(--line)}",
    ".pill[data-lahe-held='true'] .pill__wait{display:inline;color:var(--ink-soft)}",
    // THE JEWEL: the same number the Done tab badge carries, on the one surface
    // that is still on screen once the rail is put away. A reviewer works with
    // the rail collapsed, and a question or a refusal was badging a tab strip
    // nobody could see. Same accent, same size, same restraint as .newmark: no
    // motion, no pulsing, and nothing at all when the count is zero.
    ".pill__jewel{font-variant-numeric:tabular-nums;font-size:10px;font-weight:700;line-height:1;",
    "color:#fff;background:var(--accent);border-radius:999px;padding:2px 5px;min-width:14px;text-align:center}",
    ":host([data-lahe-scheme='dark']) .pill__jewel{color:#12151a}",
    ".pill__jewel[hidden]{display:none}",

    // --- the toast ------------------------------------------------------------
    // TOP RIGHT. Bottom-left was where it started and Ken kept nearly missing
    // it: the eye is not down there, and a notification that has to be hunted
    // for is a notification that gets hunted for later, which is the whole
    // problem this exists to solve. Top right is where a person looks for one.
    // right:16px here is the COLLAPSED case, which is the one the toast exists
    // for: nothing else is on screen, so the corner is free. With the rail open
    // the column is moved left of it from JS (placeToasts), because a rail the
    // reviewer can drag to most of the window is no longer something a toast
    // can politely sit on top of for a few seconds. The collapsed pill is
    // bottom-right, so there is nothing to collide with either way.
    //
    // It borrows nothing new: the card's own paper, the card's own border. No
    // accent stripe down one edge on top of that. A stripe is how the layer
    // says "you have not seen this yet," and a toast does not need to say it:
    // it slides in, which is the loudest attention signal the layer has. Ken:
    // "the pop-up toast should not have it because that's gonna be seen
    // already by virtue of its movement, its animation."
    ".toasts{position:fixed;top:16px;right:16px;pointer-events:none;display:flex;",
    "flex-direction:column;align-items:flex-end;gap:8px;",
    "width:min(560px,calc(100vw - 32px))}",
    ".toasts[hidden]{display:none}",
    ".toast{pointer-events:auto;width:100%;display:flex;align-items:flex-start;gap:8px;",
    "padding:10px 11px;background:var(--paper);color:var(--ink);text-align:left;",
    "border:1px solid var(--line);",
    "border-radius:var(--radius-sm);box-shadow:var(--shadow);cursor:pointer;",
    // SWIPED, NOT SELECTED. Ken: "because the toasts slide in like a Mac
    // notification, my inclination is to grab them with the mouse and slide
    // them back away ... of course that just highlights text and then opens the
    // card instead." A toast is chrome, nobody has ever wanted to copy half of
    // one, and a press that starts a text selection is a press that cannot
    // start a gesture. touch-action keeps vertical scrolling the page's, and
    // takes the horizontal axis for the swipe.
    "-webkit-user-select:none;user-select:none;touch-action:pan-y}",
    ".toast:hover{background:var(--surface)}",
    ".toast[data-lahe-dragging='true']{cursor:grabbing;box-shadow:var(--shadow),0 0 0 1px var(--accent)}",

    // THE MOVEMENT IS THE POINT. A toast that fades in place is a thing that was
    // always there; a toast that arrives from the edge is a thing that just
    // happened, and the reviewer's eye goes to it without being asked to. It
    // slides in from the right, which is the edge it is anchored to, so the
    // motion reads as "this came in" rather than as decoration.
    //
    // Transform and opacity only: neither one costs a layout, so a page with its
    // own scroll and resize handlers is untouched by a toast arriving.
    "@keyframes lahe-toast-in{from{opacity:0;transform:translateX(24px)}to{opacity:1;transform:none}}",
    "@keyframes lahe-toast-fade{from{opacity:0}to{opacity:1}}",
    ".toast{animation:lahe-toast-in 200ms cubic-bezier(.2,.7,.3,1) both}",
    // Going: shorter than arriving, and pointer-events off the moment it starts,
    // so a half-faded toast can never eat a click meant for the page under it.
    // The node itself is removed when the fade ends (see dismissToast); this
    // never leaves a transparent box sitting over the page.
    ".toast[data-lahe-leaving='true']{opacity:0;transform:translateX(24px);pointer-events:none;",
    "transition:opacity 120ms ease-in,transform 120ms ease-in}",
    // Someone who asked their machine for less motion gets a plain fade, and
    // nothing slides. The toast still arrives and still leaves.
    "@media (prefers-reduced-motion:reduce){",
    ".toast{animation:lahe-toast-fade 160ms ease-out both}",
    ".toast[data-lahe-leaving='true']{transform:none;transition:opacity 120ms ease-in}}",
    ".toast__body{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}",
    ".toast__label{font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;",
    "color:var(--accent-ink)}",
    // The whole answer, not the first two lines of it. Ken's first day with the
    // toast: a clamped answer sent him to the rail anyway, which is the trip the
    // toast exists to save. The box grows down to fit; tab_done's TOAST_TEXT_MAX
    // is the ceiling that keeps an essay from becoming a wall.
    // 15px, up from 13: Ken read toasts from a laptop on his lap and had to
    // pull the screen to his face. A toast is read from farther away than the
    // rail, so it is set a size larger than the card text (2026-09-11).
    ".toast__text{font-size:15px;line-height:1.45;color:var(--ink);overflow-wrap:anywhere;",
    "white-space:pre-line}",
    // One line, quieter: this is what the answer is ABOUT, not the answer.
    // The passage the reply is about, drawn as the cards draw a quote: the
    // same rule down its left, so it reads as the page's words and not a dek.
    ".toast__about{font-size:12.5px;line-height:1.35;color:var(--ink-soft);",
    "border-left:3px solid var(--ink-faint);padding-left:9px;margin-top:2px;",
    "white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".toast__about:empty{display:none}",
    ".toast__x{flex:none;width:20px;height:20px;border-radius:6px;color:var(--ink-faint);",
    "display:flex;align-items:center;justify-content:center;font-size:13px;line-height:1}",
    ".toast__x:hover{background:var(--sunken);color:var(--ink)}",
    // pointer-events STAYS off: it is a count, there is nothing to press on it,
    // and a line of text that swallows clicks is exactly the kind of guest this
    // tool must not be on someone else's page.
    ".toast__more{pointer-events:none;font-size:11px;color:var(--ink-faint);padding:0 4px}",
    ".toast__more[hidden]{display:none}"
  ].join("");

  // How long a toast that is not a question stays on screen. ONE number, named
  // once: everything that auto-dismisses reads it, and a test shortens it
  // through the rail's toastDuration rather than by waiting ten seconds.
  var TOAST_MS = 10000;
  // How many stand at once before the rest collapse into a count. Four toasts
  // stacked up the side of a page is a second rail, which is the thing the
  // reviewer already closed.
  var TOAST_MAX = 3;
  // The gap the toast column keeps from the open rail's left edge, and the
  // narrowest the column may be squeezed to on the way to making that gap.
  var TOAST_RAIL_GAP = 8;
  var TOAST_MIN_WIDTH = 220;
  // Two presses of the grip closer together than this are one double press,
  // which puts the rail back to its default width.
  var GRIP_DOUBLE_MS = 400;
  // How long the going-away fade runs. The CSS owns the animation; JS knows this
  // number for one reason only, which is when to take the node out of the DOM.
  // It matches the transition in the .toast[data-lahe-leaving] rule above.
  var TOAST_OUT_MS = 120;
  // Why a toast left, told to whoever put it up. The reviewer pressing the X is
  // a decision about that message; the clock running out is not.
  var TOAST_GONE = { USER: "user", TIMEOUT: "timeout", REPLACED: "replaced" };

  // ---------------------------------------------------------------------------
  // Swipe to dismiss: the numbers, and the one decision
  // ---------------------------------------------------------------------------
  //
  // The toast arrives from the right edge like a notification, so a reviewer's
  // hand reaches to push it back the way it came. That gesture has to mean the
  // same thing the X means, or it is a trap: the reviewer thinks they have
  // dealt with the message and the tool thinks they have not.

  // How far a pointer travels before this is a drag rather than a press. Small
  // enough that a deliberate push is recognized at once, large enough that the
  // shake in a click still opens the card.
  var TOAST_SWIPE_SLOP = 6;
  // The far end of the throw: the smaller of a share of the toast's own width
  // and a flat ceiling, so a narrow toast is not harder to dismiss than a wide
  // one and a very wide one does not demand an arm's length of travel.
  var TOAST_SWIPE_FRACTION = 0.4;
  var TOAST_SWIPE_MAX_PX = 120;
  // A flick: rightward pixels per millisecond at the moment of release. Half a
  // pixel per millisecond is 500px a second, which is a deliberate throw and
  // not a slow drag that changed its mind.
  var TOAST_FLING_SPEED = 0.5;
  // And how far it has to have gone before speed is allowed to decide anything.
  //
  // The flick is a shortcut past the full throw, not a way to dismiss a message
  // with a twitch. A hand that moves twenty pixels and stops has changed its
  // mind, however fast those twenty pixels were, and reading that as a throw
  // loses an answer the reviewer never saw. Four times the dead zone is the
  // distance at which a push is plainly a push.
  var TOAST_FLING_MIN_PX = 24;
  // The shortest stretch of travel a speed can honestly be read off.
  //
  // Pointer moves do not arrive one per frame. They are coalesced, and how they
  // are coalesced is the engine's business: WebKit and Firefox both deliver
  // several inside the same millisecond. Dividing one of those deltas by the
  // millisecond it took says 4px per ms for a hand that moved 20px in total and
  // then stopped, which is how a drag a reviewer changed their mind about got
  // read as a throw. Measuring across a frame's worth of time instead makes the
  // number mean what it says, and a gesture too short to hold a frame simply
  // has no speed: the distance decides it, which is the honest answer.
  var SWIPE_VELOCITY_WINDOW_MS = 12;
  // The slide off the edge, matched to TOAST_OUT_MS so the node is taken out of
  // the DOM exactly as it finishes leaving.
  var TOAST_SPRING_MS = 160;

  /**
   * Fold one pointer move into the running speed of a swipe.
   *
   * Pure apart from the sampler it is handed: it keeps the last sample that was
   * far enough back in time to divide by, and leaves the speed alone until the
   * next one is. A sampler is { lastX, lastAt, velocity }.
   *
   * @param {object} sampler  carried across the moves of one gesture
   * @param {number} x        where the pointer is now, in client px
   * @param {number} at       when, in ms
   * @returns {number} the speed to judge the gesture by, px per ms
   */
  function sampleSwipeVelocity(sampler, x, at) {
    if (!sampler) return 0;
    var since = at - sampler.lastAt;
    if (!(since >= SWIPE_VELOCITY_WINDOW_MS)) return sampler.velocity || 0;
    sampler.velocity = (x - sampler.lastX) / since;
    sampler.lastX = x;
    sampler.lastAt = at;
    return sampler.velocity;
  }

  /** How far this toast has to travel to count as thrown away. */
  function toastSwipeThreshold(width) {
    var w = typeof width === "number" && width > 0 ? width : 0;
    return Math.max(TOAST_SWIPE_SLOP, Math.min(TOAST_SWIPE_MAX_PX, w * TOAST_SWIPE_FRACTION));
  }

  /**
   * Did that gesture mean "get rid of this"?
   *
   * Pure, and the whole of the decision, so the feel can be argued about in a
   * unit test rather than by dragging things in a browser. Two ways to say yes,
   * because two hands say it differently: the patient one drags it most of the
   * way across, and the quick one flicks it and lets go early.
   *
   * Rightward only. The toast came from the right edge and goes back to it;
   * a leftward drag is not a dismissal in any direction anyone means.
   *
   * @param {object} gesture
   * @param {number} gesture.dx        how far right of where it started, px
   * @param {number} gesture.velocity  px per ms at release, rightward positive
   * @param {number} gesture.width     the toast's own width
   */
  function shouldDismissSwipe(gesture) {
    var g = gesture || {};
    var dx = typeof g.dx === "number" ? g.dx : 0;
    if (dx <= TOAST_SWIPE_SLOP) return false;
    if (dx >= toastSwipeThreshold(g.width)) return true;
    if (dx < TOAST_FLING_MIN_PX) return false;
    var velocity = typeof g.velocity === "number" ? g.velocity : 0;
    return velocity >= TOAST_FLING_SPEED;
  }

  // The review-level actions, in the head's menu. They are the same two the
  // footer used to stand up as buttons, and they run through the same
  // runAction seam, so what they DO is still boot's business (D10, revised).
  //
  // The third is not one of those. Present is the rail's OWN state rather than
  // work for boot to do, so it is handled where it is drawn (see the menu item
  // click, and setPresenting). Its label carries the chord, because pressing it
  // takes every surface off the screen and the chord is the way back.
  var PRESENT = {
    ACTION: "present",
    KEYS: "Cmd-Shift-X",
    LABEL: "Hide for presenting",
    // What the rail's own footer teaches. The chord is the ONLY way back, and
    // the reviewer has to know that before they use it, not after.
    MENU_LABEL: "Hide chat bar for presenting (Cmd-Shift-X)"
  };

  // What the collapsed pill says on hover. It carries the chord for the same
  // reason the Present menu item does: the pill is the one control a reviewer
  // sees when the panel is away, so it is where they find out there is a key
  // for it.
  var PILL_TITLE = "Open the review panel (Cmd-Shift-1)";

  // Folding every card at once, like Present below, is the rail acting on
  // ITSELF: there is no work for boot to do and no action for a caller to
  // register, so these two are handled where they are drawn. They act on the
  // tab that is open, because that is the list the reviewer is looking at.
  var FOLD_ALL = { COLLAPSE: "collapse-cards", EXPAND: "expand-cards" };

  // THE STATUS DOT'S FIRST LINE, in Ken's words (the rail mockup's Status dot
  // section). The dot's shape already says the work is stored, so these drop
  // the "Stored ·" the footer line used to lead with. Where something may be
  // wrong, the dot copies a hand-off message when clicked, and says so.
  var DOT_COPY_HINT = "Click to copy a message you can send to an agent.";
  var DOT_WORDS = {
    connected: "Agent listening",
    working: "Agent is working, {age}",
    absent: "No agent listening. Your edits are saved in the browser but not in your files. " + DOT_COPY_HINT,
    waiting:
      "No response, {age}. Your edits are saved in the browser but not in your files. " +
      "You may need to check your agent isn't stuck. " + DOT_COPY_HINT,
    no_agent: "Nobody has picked this up, {age}. " + DOT_COPY_HINT,
    helper_down:
      "The Lahe program is down, so the page may stop working. Please ask an agent to restart Lahe. " + DOT_COPY_HINT
  };
  // What the dot copies when the helper is down: a request an agent can act on.
  var HELPER_RESTART_MESSAGE =
    "The Lahe helper on my computer is down, so my review page cannot save my comments. " +
    "Please restart it by running: lahe serve";
  // The states where clicking the dot copies the hand-off message.
  var DOT_COPIES = { absent: true, waiting: true, no_agent: true };
  var EXPORT_GROUP = "export-review";
  var MENU_LEAVE_GRACE_MS = 300;
  var VIEW_GROUP = "view";

  // The keyboard shortcuts, behind the menu rather than standing in the pane.
  // The menu item opens a panel that lists every gesture in gestures.js.
  var SHORTCUTS = { ACTION: "shortcuts", LABEL: "Keyboard shortcuts", CLOSE: "Close" };
  var SEND_KEY_WORDS = { LABEL: "Send a comment with" };

  // The Document style button (docs/features/20260930.01_style_switcher). It
  // has its own place in the head, beside the menu, and exists only on a page
  // that uses the house style, so it is built hidden and shown by
  // setStyleAvailable. Its words are style_switch.js's.
  var STYLE_WORDS = styleSwitchModule.WORDS;
  var DOCUMENT_STYLE = { LABEL: STYLE_WORDS.TITLE };

  var MENU_ITEMS = [
    // Copy and Export sit under one "Export review" item that opens in place.
    { action: EXPORT_GROUP, label: "Export review", group: true },
    { action: "copy", label: "Copy review to clipboard", parent: EXPORT_GROUP },
    { action: "export", label: "Export review to file", parent: EXPORT_GROUP },
    { action: VIEW_GROUP, label: "View", group: true },
    { action: FOLD_ALL.COLLAPSE, label: "Collapse all threads", parent: VIEW_GROUP },
    { action: FOLD_ALL.EXPAND, label: "Expand all threads", parent: VIEW_GROUP },
    { action: PRESENT.ACTION, label: PRESENT.MENU_LABEL, parent: VIEW_GROUP },
    { action: SHORTCUTS.ACTION, label: SHORTCUTS.LABEL }
  ];

  // The style button's glyph: Heroicons 2.2.0 `swatch`, MIT, vendored under
  // vendor/heroicons beside the exit door, inlined the same way and for the
  // same reasons (see EXIT_ICON_PATH below). A swatch fan says "colours and
  // look" at 16 pixels, where a text label would crowd "Review" off the head
  // of a narrow rail.
  var STYLE_ICON_PATH =
    "M4.09835 19.9017C5.56282 21.3661 7.93719 21.3661 9.40165 19.9017L15.8033 13.5M6.75 21C4.67893 21 3 " +
    "19.3211 3 17.25V4.125C3 3.50368 3.50368 3 4.125 3H9.375C9.99632 3 10.5 3.50368 10.5 4.125V8.1967M6.75 " +
    "21C8.82107 21 10.5 19.3211 10.5 17.25V8.1967M6.75 21H19.875C20.4963 21 21 20.4963 21 19.875V14.625C21 " +
    "14.0037 20.4963 13.5 19.875 13.5H15.8033M10.5 8.1967L13.3791 5.31757C13.8185 4.87823 14.5308 4.87823 " +
    "14.9701 5.31757L18.6824 9.02988C19.1218 9.46922 19.1218 10.1815 18.6824 10.6209L15.8033 13.5M6.75 " +
    "17.25H6.7575V17.2575H6.75V17.25Z";
  var STYLE_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="' + STYLE_ICON_PATH + '"/>' +
    "</svg>";

  // The PDF button (docs/features/20261008.01_pdf_button). It does not make a
  // PDF: it opens a small tray whose one item sends the agent the request a
  // reviewer would type, so a reviewer who never thought to ask for one sees
  // that they can. What the item DOES is boot's (the runAction seam, like Copy
  // and Export); the rail draws the button and its tray, and turns the button
  // off while the window is read-only.
  var PDF = {
    ACTION: "pdf",
    TITLE: "Ask the agent for a PDF",
    ITEM: "Save as PDF",
    // The note the agent gets, in the words a reviewer would type themselves.
    REQUEST: "Make a PDF of this page."
  };

  // Its glyph: Heroicons 2.2.0 `document-arrow-down`, MIT, vendored under
  // vendor/heroicons and inlined for the same reasons as the swatch above.
  var PDF_ICON_PATH =
    "M19.5 14.25V11.625C19.5 9.76104 17.989 8.25 16.125 8.25H14.625C14.0037 8.25 13.5 7.74632 13.5 " +
    "7.125V5.625C13.5 3.76104 11.989 2.25 10.125 2.25H8.25M9 14.25L12 17.25M12 17.25L15 14.25M12 " +
    "17.25L12 11.25M10.5 2.25H5.625C5.00368 2.25 4.5 2.75368 4.5 3.375V20.625C4.5 21.2463 5.00368 " +
    "21.75 5.625 21.75H18.375C18.9963 21.75 19.5 21.2463 19.5 20.625V11.25C19.5 6.27944 15.4706 " +
    "2.25 10.5 2.25Z";
  var PDF_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="' + PDF_ICON_PATH + '"/>' +
    "</svg>";

  // ---------------------------------------------------------------------------
  // The way out (D10: a review ends when the reviewer chooses End review)
  // ---------------------------------------------------------------------------
  //
  // The words live here with the rest of the rail's words, so a test can read
  // them without a browser and nothing spells them twice.
  //
  // The register is quiet, not a submit button. Ending a review is a
  // deliberate act, and the rail's job at that moment is to say what is
  // still unfinished, not to hurry the reviewer through it.
  var END_REVIEW = {
    // Both the tooltip and the accessible name, deliberately the same sentence.
    LABEL: "End this review, close it and show your hand edits",
    TITLE: "End this review?",
    ENDED_TITLE: "Review ended",
    NOTHING_PENDING: "Nothing is waiting on an agent.",
    // Always under the count, because the reviewer's real question at the door
    // is whether ending costs them anything.
    KEPT: "Your work is kept either way. Ending closes the review and shows your hand edits.",
    CONFIRM: "End review",
    CANCEL: "Keep reviewing",
    CLOSE: "Close",
    WORKING: "Ending…",
    // The heading already says "Review ended", so these do not repeat it. A panel
    // whose first two words restate its own title reads as filler and costs the
    // reviewer the one line that could have told them something (Ken, 2026-08-24).
    ENDED: "Your work is saved.",
    ENDED_WITH_LIST: "Your hand edits are listed under Active, and saved to a file.",
    ENDED_NO_EDITS: "You made no hand edits this session.",
    UNSENT:
      "Some of your typing had not reached the helper yet. It is kept in this browser and goes out on the next load.",
    FAILED: "The review was not ended: "
  };

  // The exit sign, drawn rather than typed: a figure stepping through a
  // doorway. An emoji would be the page's font at the page's size and reads
  // differently on every platform; this is the rail's own stroke weight and
  // the rail's own colour, and it is the one piece of iconography in the
  // footer, so it has to say what it is with no label beside it.
  // Heroicons 2.2.0 `arrow-right-start-on-rectangle`, MIT, vendored under
  // vendor/heroicons with its licence and the file the path came from. It is the
  // set's own exit glyph: a doorway with an arrow leaving through it.
  //
  // The path is inlined rather than loaded, because the library is one built file
  // with no runtime fetches, and it is a copy rather than a drawing so the next
  // person can diff it against a newer Heroicons release. The stroke is left to
  // the rail (currentColor, and the rail's own weight) instead of Heroicons'
  // slate, so the door matches the footer it sits in.
  var EXIT_ICON_PATH =
    "M15.75 9V5.25C15.75 4.00736 14.7426 3 13.5 3L7.5 3C6.25736 3 5.25 4.00736 " +
    "5.25 5.25L5.25 18.75C5.25 19.9926 6.25736 21 7.5 21H13.5C14.7426 21 15.75 " +
    "19.9926 15.75 18.75V15M18.75 15L21.75 12M21.75 12L18.75 9M21.75 12L9 12";
  var END_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="' + EXIT_ICON_PATH + '"/>' +
    "</svg>";

  /** One line: no newlines, no runs of spaces, nothing on either end. */
  function oneLine(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/\s+/g, " ")
      .trim();
  }

  /**
   * Cut a sentence to length, at a word.
   *
   * At a word because the alternative reads as a typo: "cut this to one senten"
   * looks like something went wrong, and the reviewer stops to work out what.
   * A single word longer than the whole line still has to end somewhere, so that
   * one case is cut where it lands.
   *
   * @param {string} text
   * @param {number} max the most characters to keep, before the ellipsis
   * @returns {string}
   */
  function clipAtWord(text, max) {
    var value = oneLine(text);
    var limit = typeof max === "number" && max > 0 ? max : COLLAPSED_LINE_MAX;
    if (value.length <= limit) return value;
    var head = value.slice(0, limit + 1);
    var space = head.lastIndexOf(" ");
    var kept = space > 0 ? head.slice(0, space) : value.slice(0, limit);
    return kept.replace(/[\s,.;:!?-]+$/, "") + "…";
  }

  // ---------------------------------------------------------------------------
  // A free-writing record, read the way a reviewer reads it
  // ---------------------------------------------------------------------------
  //
  // A run record's `change` is written for the agent ("Added 3 blocks after this
  // paragraph: h2, p, ul. Their words are in new_blocks."). The reviewer gets
  // the plan's pinned two lines instead: where the new text went, and its shape
  // by count. Both lines are counted by code, never typed by hand. Module scope
  // and pure, because the folded line (here) and the Edits row (tab_edits.js)
  // must say the same thing.

  // The first few words of a block on a card, as replay's card notes cut them.
  var RUN_FIRST_WORDS = 6;
  // A heading is named in full up to this many words.
  var RUN_HEADING_WORDS = 8;

  function wordsOfHtml(html) {
    return normalize.normalizeText(normalize.textOf(typeof html === "string" ? html : ""));
  }

  function firstWordsOf(text, max) {
    return normalize.firstWords(text, max, "...");
  }

  // The block menu's own labels, from gestures.js, so the card and the menu
  // cannot name a type two ways.
  function blockLabel(tag) {
    var types = gestures.BLOCK_TYPES;
    for (var i = 0; i < types.length; i += 1) if (types[i].tag === tag) return types[i].label;
    return gestures.OTHER_BLOCK_LABEL;
  }

  function listItemCount(html) {
    var found = String(html || "").match(/<li[\s>]/gi);
    return found ? found.length : 0;
  }

  // One block as a phrase in the shape line. Headings carry their words, a
  // list its item count; paragraphs are grouped by the caller.
  function shapePhrase(block) {
    var tag = block.tag;
    if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4") {
      // The menu's own names (gestures.BLOCK_TYPES); h1 reads as a heading.
      var name = blockLabel(tag === "h1" ? "h2" : tag).toLowerCase();
      return "a " + name + ", '" + firstWordsOf(wordsOfHtml(block.html), RUN_HEADING_WORDS) + "'";
    }
    if (tag === "ul" || tag === "ol") {
      return "a " + listItemCount(block.html) + "-item " + (tag === "ol" ? "numbered list" : "list");
    }
    return "a block";
  }

  function shapeLine(list) {
    var parts = [];
    var i = 0;
    while (i < list.length) {
      var b = list[i];
      if (b.from_anchor === true) {
        parts.push("a " + blockLabel(b.tag).toLowerCase() + " moved out of it");
        i += 1;
        continue;
      }
      if (b.tag === "p") {
        var n = 0;
        while (i < list.length && list[i].tag === "p" && list[i].from_anchor !== true) {
          n += 1;
          i += 1;
        }
        parts.push(n === 1 ? "a paragraph" : n + " paragraphs");
        continue;
      }
      parts.push(shapePhrase(b));
      i += 1;
    }
    if (!parts.length) return "";
    var head = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
    if (parts.length === 1) return head + ".";
    var rest = parts.slice(1);
    var tail = rest.length === 1 ? rest[0] : rest.slice(0, -1).join(", ") + " and " + rest[rest.length - 1];
    return head + ", then " + tail + ".";
  }

  /**
   * The pinned two-line summary of a run record, and its blocks by type.
   *
   * @param {Object} item a record
   * @returns {{first: string, second: string, blocks: Array<{label: string,
   *   moved: boolean, text: string}>}|null} null for a record with no
   *   new_blocks, whose row stays as it always was
   */
  function runSummary(item) {
    var F = record.FIELD;
    if (!item || !Array.isArray(item[F.NEW_BLOCKS]) || !item[F.NEW_BLOCKS].length) return null;
    var list = item[F.NEW_BLOCKS];
    var added = list.filter(function (b) {
      return b && b.from_anchor !== true;
    });
    var first;
    if (item[F.PLACEMENT] === record.PLACEMENT.START_OF_CONTAINER) {
      first = "New text at the start of the page";
    } else {
      var beforeHtml = typeof item[F.BEFORE_HTML] === "string" ? item[F.BEFORE_HTML] : item[F.BEFORE] || "";
      var anchorAfter = typeof item[F.ANCHOR_AFTER_HTML] === "string" ? item[F.ANCHOR_AFTER_HTML] : beforeHtml;
      var tagAfter = item[F.ANCHOR_TAG_AFTER];
      // A split changes the anchor: its paragraph is shorter than it was.
      var changed = wordsOfHtml(anchorAfter) !== wordsOfHtml(beforeHtml) || (typeof tagAfter === "string" && !!tagAfter);
      var quoted = "'" + firstWordsOf(wordsOfHtml(beforeHtml), RUN_FIRST_WORDS) + "'";
      if (!changed) first = "New text after " + quoted;
      else first = "Edit of " + quoted + (added.length ? " plus new text" : "");
    }
    return {
      first: first,
      second: shapeLine(list),
      blocks: list.map(function (b) {
        return {
          label: blockLabel(b.tag),
          moved: b.from_anchor === true,
          // A list's items one to a line, not a blank line apart.
          text: normalize
            .blockText(typeof b.html === "string" ? "<" + b.tag + ">" + b.html + "</" + b.tag + ">" : "")
            .replace(/\n{2,}/g, "\n")
        };
      })
    };
  }

  // ---------------------------------------------------------------------------
  // The empty page
  // ---------------------------------------------------------------------------
  //
  // An empty page opens ready to type (PQ1), and the session persists its
  // draft at open. That draft holds no words yet, and a card for it would hide
  // the lines below behind a card that says nothing. So a draft at the start of
  // the page with no words in it is not drawn and not counted, until the
  // reviewer types.
  function isBlankStartDraft(item) {
    var F = record.FIELD;
    if (!item || item[F.STATE] !== record.STATE.DRAFT) return false;
    if (item[F.PLACEMENT] !== record.PLACEMENT.START_OF_CONTAINER) return false;
    var list = Array.isArray(item[F.NEW_BLOCKS]) ? item[F.NEW_BLOCKS] : [];
    for (var i = 0; i < list.length; i += 1) if (wordsOfHtml(list[i] && list[i].html)) return false;
    return !normalize.normalizeText(String(item[F.AFTER] || ""));
  }

  /**
   * A draft that changes nothing yet: the reviewer opened a block and has not
   * typed. Its card showed the whole block struck through, which reads as a
   * deletion, and moved the hand-edit count before anything was typed (flow walk,
   * design problem 6). Such a draft is not drawn and not counted, like the
   * blank draft an empty page opens with. It is still a draft in the store;
   * the first keystroke that changes something draws its card.
   */
  function isUnchangedDraft(item) {
    var F = record.FIELD;
    if (!item || item[F.STATE] !== record.STATE.DRAFT) return false;
    if (item[F.KIND] !== record.KIND.EDIT && item[F.KIND] !== record.KIND.FORMAT_ONLY) return false;
    if (item[F.ANCHOR_TAG_AFTER]) return false;
    var list = Array.isArray(item[F.NEW_BLOCKS]) ? item[F.NEW_BLOCKS] : [];
    for (var i = 0; i < list.length; i += 1) if (list[i] && wordsOfHtml(list[i].html)) return false;
    if (Array.isArray(item[F.REMOVE_BLOCKS]) && item[F.REMOVE_BLOCKS].length) return false;
    // A draft persisted the moment a block opens has no after yet.
    var noAfter = item[F.AFTER] === null || item[F.AFTER] === undefined;
    var noAfterHtml = item[F.AFTER_HTML] === null || item[F.AFTER_HTML] === undefined;
    if (noAfter && noAfterHtml && typeof item[F.ANCHOR_AFTER_HTML] !== "string") return true;
    var before = normalize.normalizeText(String(item[F.BEFORE] || ""));
    var after = normalize.normalizeText(String(item[F.AFTER] || ""));
    if (before !== after) return false;
    var bh = typeof item[F.BEFORE_HTML] === "string" ? item[F.BEFORE_HTML] : null;
    var ah = typeof item[F.ANCHOR_AFTER_HTML] === "string" ? item[F.ANCHOR_AFTER_HTML] : typeof item[F.AFTER_HTML] === "string" ? item[F.AFTER_HTML] : null;
    if (bh === null || ah === null) return bh === ah;
    return JSON.stringify(normalize.emphasisRuns(bh)) === JSON.stringify(normalize.emphasisRuns(ah));
  }

  /** A draft the rail does not draw or count: blank, or changing nothing yet. */
  function isQuietDraft(item) {
    return isBlankStartDraft(item) || isUnchangedDraft(item);
  }
  //
  // A page with no content blocks (a brand-new notes page from `lahe write`)
  // has nothing for the Active tab to list, and a plain "nothing here" says
  // nothing about what to do. These are the plan's pinned lines. The file name is the
  // text of the marked file-name title; a page without one gets the
  // instruction alone.
  function emptyPageLines(fileName) {
    var name = typeof fileName === "string" ? fileName.trim() : "";
    return [
      "Nothing written yet",
      name ? "Start typing. Your notes go to " + name + "." : "Start typing.",
      "Each time you stop writing, everything you wrote in that sitting becomes one thread here, and the agent places it in the file.",
      "The agent only places your words. It organizes the notes when you ask it to."
    ];
  }

  /**
   * What a folded card says it is about, from the record alone.
   *
   * ONE SOURCE PER KIND, and the reason is that the reviewer is scanning:
   *
   *   a comment      the QUOTE. The passage is what they are looking for; their
   *                  own note is what they wrote about it, and they already know
   *                  what they wrote
   *   an edit        the CHANGE sentence, which is the edit said in words. The
   *                  before-and-after is the detail, and detail is what folding
   *                  puts away
   *   a page note    the NOTE, because a note tethered to nothing has no quote
   *                  to stand in for it
   *
   * Each falls through to the others rather than to nothing: a card with an
   * empty line is a card the reviewer cannot tell from the one above it.
   *
   * Pure: item in, one line out, no card and no document required.
   *
   * @param {object} item the record
   * @param {number} [max] characters, before the ellipsis
   * @returns {string}
   */
  function collapsedLineText(item, max) {
    if (!item) return "";
    // A run's change text is written for the agent; the reviewer's line is the
    // summary's first line.
    var run = runSummary(item);
    if (run) return clipAtWord(run.first, max);
    var kind = item[record.FIELD.KIND];
    var context = item[record.FIELD.CONTEXT] || {};
    var quote = oneLine(context.quote);
    var change = oneLine(item[record.FIELD.CHANGE]);
    // The reviewer's own words, never the tool's: see record.reviewerNote.
    var note = oneLine(record.reviewerNote(item));
    var picked;
    // A choice's line is the answer, not the question: every group on a
    // decision page may ask the same question, and the answer is what tells
    // two cards apart.
    if (kind === record.KIND.CHOICE) picked = oneLine(choiceAnswerText(item)) || quote;
    else if (kind === record.KIND.NOTE) picked = note || quote || change;
    else if (kind === record.KIND.EDIT || kind === record.KIND.FORMAT_ONLY || kind === record.KIND.DELETE) {
      picked = change || quote || note;
    } else picked = quote || note || change;
    return clipAtWord(picked, max);
  }

  /**
   * What is unfinished, counted off the reviewer's own records.
   *
   * Two numbers, because they are two different problems. An UNANSWERED item is
   * work an agent has not come back on. A DRAFT is worse in a quieter way: it
   * is invisible to every agent (R7), so a review that ends with drafts in it
   * ends with work nobody will ever see.
   */
  function endReviewCounts(items) {
    var out = { unanswered: 0, drafts: 0 };
    (items || []).forEach(function (item) {
      if (!item) return;
      if (item[record.FIELD.STATE] === record.STATE.DRAFT) out.drafts += 1;
      else if (record.isUnansweredReady(item)) out.unanswered += 1;
    });
    return out;
  }

  function plural(n, one, many) {
    return n === 1 ? one : many;
  }

  /** The one sentence the confirm panel leads with. Never silent about a count. */
  function unfinishedSentence(counts) {
    var c = counts || {};
    var unanswered = c.unanswered || 0;
    var drafts = c.drafts || 0;
    var waiting =
      unanswered +
      " " +
      plural(unanswered, "thread is", "threads are") +
      " still waiting on an agent";
    var unsent =
      drafts +
      " " +
      plural(drafts, "draft has", "drafts have") +
      " not been marked ready, so no agent has seen " +
      plural(drafts, "it", "them");
    if (unanswered && drafts) return waiting + ", and " + unsent + ".";
    if (unanswered) return waiting + ".";
    if (drafts) return unsent[0].toUpperCase() + unsent.slice(1) + ".";
    return END_REVIEW.NOTHING_PENDING;
  }

  /**
   * The page's own setInterval, bound to it, or null when there is no page.
   *
   * Bound because a bare `window.setInterval` called as a free function is an
   * illegal invocation in some engines, and taken from the document's own view
   * rather than a global so a rail mounted in another document uses that
   * document's clock.
   */
  function timersFrom(doc) {
    var view = doc && doc.defaultView ? doc.defaultView : null;
    if (!view || typeof view.setInterval !== "function") return null;
    return {
      setInterval: function (fn, ms) { return view.setInterval(fn, ms); },
      clearInterval: function (handle) { return view.clearInterval(handle); }
    };
  }

  function createRail(options) {
    var opts = options || {};
    var doc = opts.document || (typeof document !== "undefined" ? document : null);
    var store = opts.store || null;
    var reviewId = opts.reviewId || null;
    // The library's ONE page-level host is highlight.js's surface, and the rail
    // mounts inside it rather than adding a second element to the page. The
    // default is the shared instance for the same reason: two instances would
    // be two hosts.
    var highlights = opts.highlights || highlightModule.shared;
    // The clock and the timer source, as seams. A test drives the agent line's
    // age without sleeping for a minute, and a page with no document (Node) gets
    // no timers at all.
    var now = typeof opts.now === "function" ? opts.now : function () { return Date.now(); };
    var timers = opts.timers || timersFrom(doc);
    // Where the handoff message is copied to. A seam for the same reason the
    // clock is one: a test holds the write without a real clipboard.
    var clipboardOverride = opts.clipboard || null;
    // Where the notices already raised are remembered for this tab, so a reload,
    // a remount or the next page of a folder review does not raise them again.
    // A seam so a test can hand two rails the same storage.
    var sessionStorageOverride = opts.sessionStorage || null;
    // Was the banner up at the last repaint? A notice is raised only when this
    // goes from false to true.
    var overdueShown = false;
    // What the banner last said about the copy, so a repaint keeps it.
    var handoffNote = "";
    var handoffFailed = false;

    var cards = Object.create(null);
    var cardSequence = 0;
    // Who to ask whether the helper refused an item's run event (sync's
    // refusalFor, wired at boot). The refusal lives in sync, not on the record,
    // so the card asks every paint rather than being told once.
    var refusalSource = null;
    var chips = [];
    var dismissed = Object.create(null);
    // Code -> true for each chip whose Details the reviewer opened. The list is
    // rebuilt whenever any chip comes or goes, and that must not close them.
    var detailsOpen = Object.create(null);
    // The refusal that is standing (address, token or content policy), or null.
    // The status dot reads it, so it and the chip give one answer. Kept apart
    // from the chips because a dismissed chip leaves the refusal standing.
    var pageRefused = null;
    function setPageRefused(next) {
      if (next === pageRefused) return;
      pageRefused = next;
      renderStatus();
    }
    var status = null;
    var activeTab = TAB.ACTIVE;
    // tab -> how many things in it the reviewer has not looked at yet. Held as
    // state rather than painted imperatively, for the reason the refusal is: a
    // remount rebuilds the tab strip and an imperative badge would vanish with
    // the old dom while the fact it stood for was still true.
    var tabNewCounts = Object.create(null);
    // Who wants to know the reviewer moved to a tab. This is how the Done tab
    // learns to mark its replies seen without this file knowing what a reply is.
    var tabSelectHandlers = [];
    // Who wants to know the rail was collapsed or opened again. Same seam as
    // onTabSelect and for the same reason: collapsing the rail ENDS the visit to
    // whatever tab was open, and the Done tab has per-visit state to drop when
    // that happens. This file still knows nothing about replies.
    var collapseHandlers = [];
    // Who wants to know a card was clicked. The rail decides what counts as a
    // click on the CARD (rather than on a control inside it, or a text
    // selection); what to DO about it, which is finding the passage on the page,
    // belongs to whoever knows about anchors. See onCardActivate.
    var cardActivateHandlers = [];
    // Who wants to know a card was folded or opened. Same seam as onTabSelect,
    // and there for the same reason: EXPANDING A CARD IS READING IT, and the
    // Done tab is the file that knows what that means for a reply.
    var cardCollapseHandlers = [];
    // Who acts on "Mark as done" from a card's state chip. The rail draws the
    // chip and its menu; closing the record is the store's and the helper's,
    // so it belongs to whoever holds them (index.js). With nobody listening
    // the chip stays a plain label.
    var cardCloseHandlers = [];
    // The one open state-chip menu: the card id, or null. One at a time.
    var stateMenuId = null;
    var stateMenuOutside = null;
    var stateMenuShadow = null;
    // id -> true for the cards the reviewer folded to one line. Only the folded
    // ones are held; an absent id is an open card, which is also the right
    // answer for a card that does not exist yet. Read from the review's own
    // preferences, so a reload finds the same shape of list.
    var collapsedCards = readCardCollapsePreference();
    // Where the pointer went down, so a drag that ends inside a card is read as
    // a drag and not as a click.
    var pressPoint = null;
    // A person's choice, separate from the rail's momentary visibility. A
    // second-window refusal has to open the rail so its remedy is visible, but
    // that forced opening must not erase the choice to keep the rail collapsed.
    var preferredCollapsed = readCollapsedPreference();
    var collapsed = preferredCollapsed;
    // PRESENT MODE: the whole library off the screen, and still working.
    //
    // Ken: "sometimes during a presentation there will not be LAHE on there,
    // but during class it's nice if I can talk to the AI through the deck. I
    // might want a way to hide the pill for the chat rail."
    //
    // So this is HIDDEN, not off. Sync keeps polling and folding, the window
    // claim and its heartbeat carry on, and replies that arrive during the talk
    // are waiting as toasts the moment the reviewer comes back. What goes is
    // everything anyone in the room can see: the rail, the pill, the toasts,
    // the boxes, and every wash on the page (highlight.setHidden does both
    // halves in one call).
    //
    // The page starts hidden two ways: the reviewer chose it last time (the
    // preference below, so a reload mid-talk stays hidden), or the page always
    // wants to (data-lahe-start="hidden", which boot passes in).
    var presenting = opts.present === true || readPresentPreference();
    var presentHandlers = [];
    var sendKeyHandlers = [];
    // How wide the reviewer dragged the rail, or null while they have left it
    // at its default. Held UNCLAMPED: the clamp belongs to the viewport that is
    // on screen right now, and a window dragged narrow and then wide again
    // gives the reviewer their own width back rather than the one the small
    // window forced.
    var railWidth = readWidthPreference();
    // What the Active pane is showing: all cards, only comments, or only hand
    // edits. Per review, in the same preference bucket as the width, so a
    // reload finds the list the reviewer was reading.
    var activeFilter = readFilterPreference();
    // tab -> what is typed in that pane's search box. In memory only: a search
    // left over from yesterday that quietly hides cards after a reload is worse
    // than retyping a word. Kept across a remount, which rebuilds the boxes.
    var searchQueries = Object.create(null);
    // Watches the panes while any search is typed, so a card that arrives or
    // changes its words is matched again. Off when every box is empty.
    var searchObserver = null;
    // Who wants to know the rail's width changed. The surfaces that keep clear
    // of the rail read the published allowance instead (see publishRailAllowance);
    // this is for a caller that wants to hear about it rather than measure.
    var widthHandlers = [];
    // The drag in progress, or null. Holds the width the drag started from, so
    // Escape can put it back.
    var gripDrag = null;
    // When the grip was last pressed, for the double-press that resets the
    // width. Read from pointerdown rather than from a dblclick event: the drag
    // calls preventDefault on pointerdown, and what a browser does with the
    // compatibility mouse events after that is not something to bet a control on.
    var gripPressedAt = 0;
    var mounted = false;
    var limitText = null;
    // The whole agent_liveness object the helper last sent, or null before one
    // has arrived. Held rather than reduced to a string, because the unattended
    // line wants the oldest item's age too, and because that age is recomputed
    // on every paint rather than frozen into the text once.
    var agentLiveness = null;
    // The slow repaint for that age, running only while an age is on screen.
    var agentAgeTimer = null;
    // The refusal is STATE, not a one-shot paint. A Turbo app remounts the rail
    // on its first navigation, and a refusal painted imperatively vanished with
    // the old dom while the (stateful) chip survived: the reviewer read a chip
    // telling them to press a button that no longer existed (first-real-use
    // finding, 2026-08-14). Mount re-applies it like every other piece of state.
    var refusalInfo = null;
    // The end-review confirm. Deliberately NOT re-applied by mount, unlike the
    // refusal above: a rebuild of the page mid-question is the reviewer being
    // taken somewhere else, and a dialog that survives it is a dialog answering
    // a question they can no longer see. The button that raises it is chrome and
    // comes back with every mount.
    var endPrompt = null;
    var endResolve = null;
    var endRun = null;
    var endRunning = false;
    var actionHandlers = Object.create(null);
    // The head menu is OPEN or not, and open is a moment rather than a piece of
    // rail state: the button is chrome and comes back with every mount, the
    // open menu does not, which is what a transient overlay should do.
    var menuOpen = false;
    // Removed the moment the menu closes, so the page carries no listener of
    // ours while nothing is open.
    var menuOutsideListener = null;
    var menuShadowListener = null;
    // The Document style button and its dropdown. Whether the page uses the
    // house style, and what the dropdown shows, are STATE: a remount draws them
    // again, the way the refusal is drawn again. Open is a moment, like the
    // menu: a remount or a reload closes it, and what stays is the dot on the
    // button, which is state. The two listeners are the menu's pattern: on
    // while the dropdown is open, off the moment it closes.
    var styleAvailable = false;
    var styleView = null;
    var pdfEnabled = true;
    var pdfTrayOpen = false;
    var pdfOutsideListener = null;
    var pdfShadowListener = null;
    var stylePanelOpen = false;
    var shortcutsOpen = false;
    var shortcutsOutsideListener = null;
    var shortcutsShadowListener = null;
    var styleHandlers = {};
    var styleOutsideListener = null;
    var styleShadowListener = null;

    // The DOM, all of it, or all nulls when there is no document (Node).
    var dom = null;
    // The viewport clamp's two window listeners, held so unmount can take them
    // off again. They are the rail's, they are bound on mount, and a rail is
    // rebuilt every time the page throws the overlay root away (index.js's
    // ensureRoot): two more per rebuild, for the life of the page, was a real
    // accumulation on a page that rebuilds all session (the 2026-09-16 memory
    // audit). See mount, where it is bound, and unmount, where it goes.
    var viewportClamp = null;
    // Cards whose pane changed while they held focus. Re-parenting a focused
    // element blurs it, so the move waits for focus to leave.
    var pendingPlacement = Object.create(null);
    // Set while a mouse button or finger is down on a card, and the listener
    // that hears it come up. See placeCard.
    var press = null;
    var pressWatch = null;

    // -------------------------------------------------------------------------
    // Mount
    // -------------------------------------------------------------------------

    function el(tag, className, text) {
      var node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.textContent = text;
      return node;
    }

    function mount(mountOptions) {
      var mo = mountOptions || {};
      if (mounted) {
        // A remount over a rail that is already up still puts the menu away: a
        // menu is a moment, and the page under it has just been rebuilt. So is
        // the style dropdown.
        closeMenu(false);
        closeStylePanel(false);
        closeShortcuts(false);
        closePdfTray(false);
        return { rootId: markers.OVERLAY_ROOT_ID, remounted: false };
      }
      mounted = true;
      loadChips();
      if (!doc || !doc.body) return { rootId: markers.OVERLAY_ROOT_ID, headless: true };

      // The page-level host is highlight.js's, created once, id
      // markers.OVERLAY_ROOT_ID. This file adds NOTHING to the page: it mounts
      // its own scope element inside that surface's closed root, and the rail's
      // CSS (:host{all:initial}, the tokens) applies to that scope rather than
      // to the shared host it does not own.
      var surface = highlights.surface();
      var surfaceRoot = surface.root || surface.host;
      if (!surfaceRoot) return { rootId: markers.OVERLAY_ROOT_ID, headless: true };

      var host = doc.createElement("div");
      markers.markChrome(host);
      // The scheme the rail draws in, taken from the PAGE's own background
      // rather than the OS (highlight.js decides; the rail only wears it).
      host.setAttribute(highlightModule.SCHEME_ATTR, highlights.pageScheme());
      // CLOSED, per D8. Nothing outside the library can reach in, which is also
      // why this module answers holdsFocus and activeElementInfo itself.
      var shadow = host.attachShadow({ mode: "closed" });
      // The page's own keyboard shortcuts do not reach the rail's text fields:
      // the card's editable note, the follow-up composers, the page note. The
      // surface root outside this one is fenced too, and that is not enough,
      // because THIS root is closed as well: a listener out there sees the host
      // div as both target and composedPath()[0], never the field. The whole
      // reasoning, and the measurement, are at highlight.fenceTypingKeys.
      highlightModule.fenceTypingKeys(shadow);

      var style = doc.createElement("style");
      style.textContent = CSS + highlightModule.SEND_TIP_CSS;
      shadow.appendChild(style);

      var rail = el("aside", "rail");
      rail.setAttribute("aria-label", "Review");

      // The handle that widens the rail. A separator rather than a button: it
      // does not do a thing when it is pressed, it divides the page from the
      // panel, and a screen reader reading "Resize the review panel, separator,
      // 392" is reading what it actually is. Focusable so the same move is
      // available without a pointer.
      var grip = el("div", "grip");
      markers.markChrome(grip);
      grip.setAttribute("role", "separator");
      grip.setAttribute("aria-orientation", "vertical");
      grip.setAttribute("aria-label", RAIL_GRIP_LABEL);
      grip.setAttribute("aria-valuemin", String(RAIL_MIN_WIDTH));
      grip.tabIndex = 0;
      grip.title = RAIL_GRIP_LABEL;
      rail.appendChild(grip);

      var head = el("div", "head");
      // The dot sits in a wrap that carries its hover tip: the triangle's
      // clip-path would cut a tip drawn on the dot itself, and the wrap gives a
      // 9px dot a hit area a pointer can find.
      var statusDotWrap = el("span", "markwrap");
      statusDotWrap.addEventListener("click", function () {
        copyFromDot();
      });
      statusDotWrap.addEventListener("mouseleave", function () {
        if (!dotCopyNote) return;
        dotCopyNote = null;
        renderStatus();
      });
      var statusDot = el("span", "mark");
      statusDot.setAttribute("aria-hidden", "true");
      statusDotWrap.appendChild(statusDot);
      head.appendChild(statusDotWrap);
      head.appendChild(el("span", "title", "Lahe"));
      // No review id in the head: it only ever showed a hash, never a name.
      head.appendChild(el("span", "spacer"));

      // THE DOCUMENT STYLE BUTTON, and the dropdown that hangs from it. Built
      // once and drawn from state by renderStylePanel; the list rows are kept
      // by id and updated in place, so an arrow key that previews a style never
      // loses the focus it is moving. The dropdown is a group, not a menu: it
      // holds radios and buttons, and a screen reader walks it as such.
      var styleWrap = el("div", "stylewrap");
      styleWrap.hidden = !styleAvailable;
      var styleBtn = el("button", "iconbtn stylebtn");
      styleBtn.setAttribute("type", "button");
      styleBtn.setAttribute("aria-label", STYLE_WORDS.TITLE);
      styleBtn.setAttribute("aria-expanded", "false");
      styleBtn.title = STYLE_WORDS.TITLE;
      styleBtn.innerHTML = STYLE_ICON;
      var styleDot = el("span", "stylebtn__dot");
      styleDot.setAttribute("aria-hidden", "true");
      styleBtn.appendChild(styleDot);
      styleBtn.addEventListener("click", function () {
        toggleStylePanel();
      });
      var stylePanel = el("div", "stylepanel");
      stylePanel.setAttribute("role", "group");
      stylePanel.setAttribute("aria-label", STYLE_WORDS.TITLE);
      stylePanel.setAttribute("data-shown", "closed");
      var stylePanelId = "lahe-style-panel";
      stylePanel.id = stylePanelId;
      styleBtn.setAttribute("aria-controls", stylePanelId);
      var styleHead = el("div", "stylepanel__head");
      styleHead.appendChild(el("div", "stylepanel__title", STYLE_WORDS.TITLE));
      var styleClose = el("button", "endpanel__no", STYLE_WORDS.CLOSE);
      styleClose.setAttribute("type", "button");
      styleClose.addEventListener("click", function () {
        closeStylePanel(true);
      });
      styleHead.appendChild(styleClose);
      var styleLine = el("div", "stylepanel__line");
      var styleStatus = el("div", "stylepanel__status", "");
      // Each preview and the waiting state are announced.
      styleStatus.setAttribute("aria-live", "polite");
      styleStatus.setAttribute("role", "status");
      var styleActs = el("div", "stylepanel__acts");
      var styleAsk = el("button", "refusal__btn", "");
      styleAsk.setAttribute("type", "button");
      styleAsk.addEventListener("click", function () {
        var view = styleView || {};
        if (view.askId && typeof styleHandlers.ask === "function") styleHandlers.ask(view.askId);
      });
      var styleBack = el("button", "endpanel__no", STYLE_WORDS.BACK);
      styleBack.setAttribute("type", "button");
      styleBack.addEventListener("click", function () {
        if (typeof styleHandlers.back === "function") styleHandlers.back();
      });
      styleActs.appendChild(styleAsk);
      styleActs.appendChild(styleBack);
      styleLine.appendChild(styleStatus);
      styleLine.appendChild(styleActs);
      var styleList = el("div", "stylepanel__list");
      styleList.setAttribute("role", "radiogroup");
      styleList.setAttribute("aria-label", STYLE_WORDS.TITLE);
      var styleNotes = el("div", "stylepanel__notes");
      stylePanel.appendChild(styleHead);
      stylePanel.appendChild(styleLine);
      stylePanel.appendChild(styleList);
      stylePanel.appendChild(styleNotes);
      styleWrap.appendChild(styleBtn);
      styleWrap.appendChild(stylePanel);
      head.appendChild(styleWrap);

      // The PDF button and its tray, between the style button and the menu.
      // Shown on every page: asking for a PDF does not depend on the page's
      // style. The tray is the menu's twin, with one item.
      var pdfWrap = el("div", "pdfwrap");
      var pdfBtn = el("button", "iconbtn pdfbtn");
      pdfBtn.setAttribute("type", "button");
      pdfBtn.setAttribute("aria-label", PDF.TITLE);
      pdfBtn.setAttribute("aria-haspopup", "menu");
      pdfBtn.setAttribute("aria-expanded", "false");
      pdfBtn.title = PDF.TITLE;
      pdfBtn.innerHTML = PDF_ICON;
      pdfBtn.disabled = !pdfEnabled;
      var pdfTray = el("div", "menu");
      pdfTray.setAttribute("role", "menu");
      pdfTray.setAttribute("aria-label", PDF.TITLE);
      pdfTray.hidden = true;
      var pdfItem = el("button", "menuitem", PDF.ITEM);
      pdfItem.setAttribute("type", "button");
      pdfItem.setAttribute("role", "menuitem");
      pdfItem.setAttribute("data-action", PDF.ACTION);
      pdfItem.addEventListener("click", function () {
        closePdfTray(true);
        if (!pdfEnabled) return;
        runAction(PDF.ACTION);
      });
      pdfTray.appendChild(pdfItem);
      pdfBtn.addEventListener("click", function () {
        if (pdfTrayOpen) closePdfTray(true);
        else openPdfTray();
      });
      pdfWrap.appendChild(pdfBtn);
      pdfWrap.appendChild(pdfTray);
      head.appendChild(pdfWrap);

      // The review's own actions, behind one quiet control beside the collapse
      // arrow. Nothing here decides what Copy or Export DO: each item runs the
      // same runAction seam the footer's buttons ran, so boot's wiring is
      // untouched by the move.
      var menuWrap = el("div", "menuwrap");
      var menuBtn = el("button", "iconbtn", "⋯");
      menuBtn.setAttribute("type", "button");
      menuBtn.setAttribute("aria-label", "More actions");
      menuBtn.setAttribute("aria-haspopup", "menu");
      menuBtn.setAttribute("aria-expanded", "false");
      menuBtn.title = "More actions";
      var menuList = el("div", "menu");
      menuList.setAttribute("role", "menu");
      menuList.setAttribute("aria-label", "More actions");
      menuList.hidden = true;
      var menuGroups = {};
      var menuItems = MENU_ITEMS.map(function (entry) {
        var item = el("button", "menuitem", entry.label);
        item.setAttribute("type", "button");
        item.setAttribute("role", "menuitem");
        item.setAttribute("data-action", entry.action);
        item.tabIndex = -1;
        if (entry.group) {
          item.className = "menuitem menuitem--group";
          item.setAttribute("aria-expanded", "false");
          item.setAttribute("aria-haspopup", "menu");
          var groupWrap = el("div", "menugroup");
          var sub = el("div", "menu submenu");
          sub.setAttribute("role", "menu");
          sub.setAttribute("aria-label", entry.label);
          groupWrap.appendChild(item);
          groupWrap.appendChild(sub);
          menuGroups[entry.action] = sub;
          // A click opens it rather than toggling: the pointer that clicked
          // has already opened it by hovering.
          item.addEventListener("click", function () {
            setMenuGroupOpen(entry.action, true);
          });
          // Hover opens it and leaving the group shuts it. The fly-out is inside
          // the wrap, so moving onto it does not count as leaving.
          // Leaving shuts it after a short grace, the way desktop menus do,
          // so a pointer on its way to the fly-out does not lose it.
          var leaveTimer = null;
          groupWrap.addEventListener("mouseenter", function () {
            if (leaveTimer) clearTimeout(leaveTimer);
            leaveTimer = null;
            Object.keys(menuGroups).forEach(function (other) {
              if (other !== entry.action) setMenuGroupOpen(other, false);
            });
            setMenuGroupOpen(entry.action, true);
          });
          groupWrap.addEventListener("mouseleave", function () {
            if (leaveTimer) clearTimeout(leaveTimer);
            leaveTimer = setTimeout(function () {
              leaveTimer = null;
              setMenuGroupOpen(entry.action, false);
            }, MENU_LEAVE_GRACE_MS);
          });
          menuList.appendChild(groupWrap);
          return item;
        }
        if (entry.parent) {
          item.setAttribute("data-parent", entry.parent);
          item.hidden = true;
        }
        item.addEventListener("click", function () {
          // Closed first, so the reviewer's click leaves nothing hanging over
          // the rail while the work runs, and the focus goes back where they
          // left it.
          closeMenu(true);
          // Present is the rail putting ITSELF away, so there is no action for
          // a caller to register and none to forget: the two review-level items
          // beside it are work only boot knows how to do, and this one is not.
          if (entry.action === PRESENT.ACTION) {
            setPresenting(true);
            return;
          }
          if (entry.action === SHORTCUTS.ACTION) {
            openShortcuts();
            return;
          }
          if (entry.action === FOLD_ALL.COLLAPSE || entry.action === FOLD_ALL.EXPAND) {
            setCardsCollapsed(currentTab(), entry.action === FOLD_ALL.COLLAPSE);
            return;
          }
          runAction(entry.action);
        });
        (entry.parent ? menuGroups[entry.parent] : menuList).appendChild(item);
        return item;
      });
      var keysPanel = el("div", "stylepanel keyspanel");
      keysPanel.setAttribute("role", "group");
      keysPanel.setAttribute("aria-label", SHORTCUTS.LABEL);
      keysPanel.setAttribute("data-shown", "closed");
      var keysHead = el("div", "stylepanel__head");
      keysHead.appendChild(el("div", "stylepanel__title", SHORTCUTS.LABEL));
      var keysClose = el("button", "endpanel__no", SHORTCUTS.CLOSE);
      keysClose.setAttribute("type", "button");
      keysClose.addEventListener("click", function () {
        closeShortcuts(true);
      });
      keysHead.appendChild(keysClose);
      keysPanel.appendChild(keysHead);
      // Which key sends a comment. The reviewer's own setting, kept by the
      // store; picking one rewrites the list below and every send button's tip.
      var sendRow = el("div", "keyspanel__send");
      sendRow.appendChild(el("span", "keyspanel__sendlabel", SEND_KEY_WORDS.LABEL));
      var sendSwitch = el("div", "sendkey");
      sendSwitch.setAttribute("role", "group");
      sendSwitch.setAttribute("aria-label", SEND_KEY_WORDS.LABEL);
      var sendKeyButtons = {};
      [gestures.SEND_KEY.ENTER, gestures.SEND_KEY.MOD_ENTER].forEach(function (key) {
        var opt = el("button", "sendkey__opt", gestures.sendKeyLabel(key));
        opt.setAttribute("type", "button");
        opt.setAttribute("data-lahe-send-key", key);
        opt.addEventListener("click", function () {
          setSendKey(key);
        });
        sendKeyButtons[key] = opt;
        sendSwitch.appendChild(opt);
      });
      sendRow.appendChild(sendSwitch);
      keysPanel.appendChild(sendRow);
      var keysList = el("ul", "keyspanel__list");
      keysPanel.appendChild(keysList);

      menuBtn.addEventListener("click", function () {
        toggleMenu();
      });
      menuBtn.addEventListener("keydown", function (event) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          openMenu(event.key === "ArrowUp" ? -1 : 0);
        }
      });
      menuList.addEventListener("keydown", function (event) {
        onMenuKey(event);
      });
      menuWrap.appendChild(menuBtn);
      menuWrap.appendChild(menuList);
      head.appendChild(menuWrap);
      head.appendChild(keysPanel);

      var collapseBtn = el("button", "iconbtn", "→");
      collapseBtn.setAttribute("aria-label", "Collapse the chat bar");
      collapseBtn.title = "Collapse the chat bar";
      collapseBtn.addEventListener("click", function () {
        collapse(true);
      });
      head.appendChild(collapseBtn);
      rail.appendChild(head);

      // THE MISSING-PANDOC LINE, under the head. Shown when the page says its
      // fenced divs are plain text because pandoc is missing.
      var renderNote = el("div", "render-note", RENDER_NOTE_TEXT);
      renderNote.setAttribute("data-lahe-render-note", "true");
      renderNote.hidden = !pageNeedsPandoc();
      rail.appendChild(renderNote);

      // THE OVERDUE BANNER, at the top where it is read first. Built once and
      // shown or hidden by renderWaitBanner, like every other piece of chrome.
      var late = el("div", "late");
      late.setAttribute("role", "alert");
      late.setAttribute("data-lahe-late-banner", "true");
      var lateTitle = el("div", "late__title", "");
      var lateCheck = el("div", "late__check", AGENT_PROMINENT.CHECK);
      var lateBtn = el("button", "late__btn", AGENT_PROMINENT.HANDOFF_BUTTON);
      lateBtn.setAttribute("type", "button");
      lateBtn.addEventListener("click", function () {
        copyHandoff();
      });
      var lateNote = el("div", "late__note", "");
      lateNote.setAttribute("aria-live", "polite");
      var lateMessage = el("div", "late__message", "");
      late.appendChild(lateTitle);
      late.appendChild(lateCheck);
      late.appendChild(lateBtn);
      late.appendChild(lateNote);
      late.appendChild(lateMessage);
      rail.appendChild(late);

      var tabs = el("div", "tabs");
      tabs.setAttribute("role", "tablist");
      var tabButtons = Object.create(null);
      var counts = Object.create(null);
      var newmarks = Object.create(null);
      TABS.forEach(function (name) {
        var button = el("button", "tab");
        button.setAttribute("role", "tab");
        button.setAttribute("data-tab", name);
        button.appendChild(el("span", null, TAB_LABEL[name]));
        var count = el("span", "count", "0");
        button.appendChild(count);
        var newmark = el("span", "newmark", "");
        newmark.setAttribute("data-tab-new", name);
        newmark.hidden = true;
        button.appendChild(newmark);
        button.addEventListener("click", function () {
          selectTab(name);
        });
        tabs.appendChild(button);
        tabButtons[name] = button;
        counts[name] = count;
        newmarks[name] = newmark;
      });
      rail.appendChild(tabs);

      var panes = el("div", "panes");
      var paneNodes = Object.create(null);
      TABS.forEach(function (name) {
        var pane = el("div", "pane");
        pane.setAttribute("data-pane", name);
        pane.setAttribute("role", "tabpanel");
        pane.appendChild(el("div", "empty", emptyTextFor(name)));
        panes.appendChild(pane);
        paneNodes[name] = pane;
      });
      rail.appendChild(panes);

      // The kind filter: one popover per pane, behind a button beside the
      // search box. The pick is one value for both panes: Done holds handled
      // hand edits too, and a reviewer reading only edits wants that on both.
      var FUNNEL = "M3 5h18l-7 8v5l-4 2v-7L3 5z";
      var filterButtons = Object.create(null);
      var filterToggles = Object.create(null);
      var filterPops = Object.create(null);
      var filterEmpties = Object.create(null);
      var searchInputs = Object.create(null);
      var searchEmpties = Object.create(null);
      TABS.forEach(function (name) {
        var head = el("div", "panehead");
        head.setAttribute("data-lahe-pane-head", name);
        var input = el("input", "search");
        input.setAttribute("type", "search");
        input.setAttribute("placeholder", SEARCH_PLACEHOLDER);
        input.setAttribute("aria-label", SEARCH_LABEL);
        input.setAttribute("data-lahe-search", name);
        input.setAttribute("autocomplete", "off");
        input.setAttribute("spellcheck", "false");
        input.value = searchQueries[name] || "";
        input.addEventListener("input", function () {
          setSearch(name, input.value);
        });
        head.appendChild(input);

        var wrap = el("div", "filterwrap");
        var toggle = el("button", "filterbtn");
        toggle.setAttribute("type", "button");
        toggle.setAttribute("aria-haspopup", "true");
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-label", "Filter: show all, comments, or edits");
        toggle.title = "Show all, only comments, or only hand edits";
        toggle.setAttribute("data-lahe-filter-toggle", name);
        toggle.innerHTML =
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' +
          FUNNEL +
          '"></path></svg>';
        var toggleLabel = el("span", "filterbtn__label", "");
        toggle.appendChild(toggleLabel);
        toggle.addEventListener("click", function () {
          toggleFilterPopover(name);
        });
        wrap.appendChild(toggle);

        var filter = el("div", "filter");
        filter.setAttribute("role", "group");
        filter.setAttribute("aria-label", "Show");
        filter.setAttribute("data-lahe-filter-bar", name);
        filter.hidden = true;
        filterButtons[name] = Object.create(null);
        FILTERS.forEach(function (pick) {
          var option = el("button", "filter__opt", FILTER_LABEL[pick]);
          option.setAttribute("type", "button");
          option.setAttribute("data-lahe-filter-option", pick);
          option.addEventListener("click", function () {
            setActiveFilter(pick);
            closeFilterPopover(name, true);
          });
          filter.appendChild(option);
          filterButtons[name][pick] = option;
        });
        wrap.appendChild(filter);
        head.appendChild(wrap);
        filterToggles[name] = toggle;
        filterPops[name] = filter;

        var filterEmpty = el("div", "filterempty", "");
        filterEmpty.setAttribute("data-lahe-filter-empty", name);
        paneNodes[name].appendChild(filterEmpty);
        filterEmpties[name] = filterEmpty;

        paneNodes[name].insertBefore(head, paneNodes[name].firstChild);
        searchInputs[name] = input;
        var said = el("div", "searchempty", "");
        said.setAttribute("data-lahe-search-empty", name);
        said.hidden = true;
        paneNodes[name].appendChild(said);
        searchEmpties[name] = said;
      });

      var foot = el("div", "foot");
      var footMain = el("div", "footmain");
      var chipList = el("div", "chips");
      footMain.appendChild(chipList);

      // The refusal panel (D5, finding 12). Hidden until this window is refused;
      // its button re-claims the review with a takeover.
      var refusal = el("div", "refusal");
      refusal.setAttribute("role", "note");
      var refusalTitle = el("div", "refusal__title");
      var refusalWords = el("span");
      refusalTitle.appendChild(refusalWords);
      var refusalReason = el("div", "refusal__reason", "");
      var refusalMore = detailsBlock();
      var refusalBtn = el("button", "refusal__btn", "Review here instead");
      refusalBtn.setAttribute("type", "button");
      refusalBtn.addEventListener("click", function () {
        runAction("takeover");
      });
      // A WAY OUT. hideRefusal used to be reachable only from the way out of
      // read-only, so a panel painted on a window that was NOT read-only stood
      // there forever over a page the reviewer could still edit. The reviewer
      // gets to close it; a real refusal paints it again on the next claim.
      var refusalDismiss = el("button", "refusal__x", "×");
      refusalDismiss.setAttribute("type", "button");
      refusalDismiss.setAttribute("aria-label", "Dismiss");
      refusalDismiss.addEventListener("click", function () {
        dismissRefusal();
      });
      refusalTitle.appendChild(refusalDismiss);
      refusal.appendChild(refusalTitle);
      refusal.appendChild(refusalReason);
      refusal.appendChild(refusalBtn);
      refusal.appendChild(refusalMore);
      footMain.appendChild(refusal);

      // ONE ROW. There used to be a second one under it with its own claim about
      // agents, and the two contradicted each other in front of the reviewer
      // (Ken, live, 2026-08-23). Whether the work is stored and what the agent
      // has done with it are one sentence, because they are one question.
      var statusLineWrap = el("div", "statusline");
      var statusRow = el("div", "status");
      statusRow.setAttribute("role", "status");
      var statusText = el("span", "status__text", "Kept in this browser");
      statusRow.appendChild(statusText);
      statusLineWrap.appendChild(statusRow);
      footMain.appendChild(statusLineWrap);

      // HOLD (docs/features/20260917.01_hold_toggle). Beside the status line,
      // the rail's existing place for "state of the conversation with the
      // agent." A real switch: aria-pressed says whether it is on, and the
      // count beside it is an aria-live region so a screen-reader reviewer is
      // told the count changed without polling the button.
      var holdRow = el("div", "holdrow");
      var holdBtn = el("button", "holdbtn");
      holdBtn.setAttribute("type", "button");
      holdBtn.setAttribute("aria-pressed", "false");
      holdBtn.setAttribute("aria-label", HOLD_LABEL);
      holdBtn.title = HOLD_LABEL;
      var holdLabel = el("span", "holdbtn__label", HOLD_LABEL);
      holdBtn.appendChild(holdLabel);
      holdBtn.addEventListener("click", function () {
        toggleHeld();
      });
      holdRow.appendChild(holdBtn);
      var holdCount = el("span", "holdcount", "");
      holdCount.setAttribute("aria-live", "polite");
      holdRow.appendChild(holdCount);
      footMain.appendChild(holdRow);

      var limit = el("div", "limit");
      footMain.appendChild(limit);

      // The confirm before the door, built once and hidden. It is not in the
      // menu and it is not a window.confirm: it is the rail saying what is
      // still unfinished, which is the only reason to ask at all.
      var endPanel = el("div", "endpanel");
      endPanel.setAttribute("role", "group");
      endPanel.setAttribute("aria-label", END_REVIEW.TITLE);
      endPanel.setAttribute("data-shown", "false");
      var endTitle = el("div", "endpanel__title", END_REVIEW.TITLE);
      var endWhat = el("div", "endpanel__what", "");
      var endKept = el("div", "endpanel__kept", END_REVIEW.KEPT);
      var endActs = el("div", "endpanel__acts");
      var endGo = el("button", "endpanel__go", END_REVIEW.CONFIRM);
      endGo.setAttribute("type", "button");
      var endNo = el("button", "endpanel__no", END_REVIEW.CANCEL);
      endNo.setAttribute("type", "button");
      endGo.addEventListener("click", function () {
        confirmEndReview(endRun);
      });
      endNo.addEventListener("click", function () {
        // The same button is Close once the review has ended: nothing is left
        // to cancel, so both readings do the same thing, which is put the panel
        // away and answer whoever asked.
        if (endRunning) return;
        hideEndPanel();
        settleEndPrompt({ confirmed: false, result: null });
      });
      endPanel.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !endRunning) cancelEndReview();
      });
      endActs.appendChild(endGo);
      endActs.appendChild(endNo);
      endPanel.appendChild(endTitle);
      endPanel.appendChild(endWhat);
      endPanel.appendChild(endKept);
      endPanel.appendChild(endActs);
      footMain.appendChild(endPanel);

      // No action buttons here. Copy and Export moved into the head's menu
      // (D10, revised): they read as submit buttons under the reviewer's own
      // words, and the footer's job is the status line. The keycap hints that
      // sat here are gone too: the "All shortcuts" disclosure in the pane has
      // them, and the footer copy was noise.

      // The door sits beside the footer's column. Ken asked for the
      // way out here rather than in the menu: it is the control that closes the
      // session, and it should be where the reviewer's eye already is when they
      // are done. Same title and accessible name, because an icon with no label
      // has to say the whole thing on hover and to a screen reader alike.
      var endBtn = el("button", "endbtn");
      endBtn.setAttribute("type", "button");
      endBtn.setAttribute("aria-label", END_REVIEW.LABEL);
      endBtn.title = END_REVIEW.LABEL;
      endBtn.innerHTML = END_ICON;
      endBtn.addEventListener("click", function () {
        askEndReview();
      });
      foot.appendChild(footMain);
      foot.appendChild(endBtn);
      rail.appendChild(foot);

      var pill = el("button", "pill");
      pill.hidden = true;
      pill.setAttribute("type", "button");
      pill.setAttribute("aria-label", PILL_TITLE);
      pill.title = PILL_TITLE;
      var pillDot = el("span", "mark pill__dot");
      pillDot.setAttribute("aria-hidden", "true");
      pill.appendChild(pillDot);
      pill.appendChild(el("span", null, "Lahe"));
      var pillCount = el("span", "pill__count", "0");
      pill.appendChild(pillCount);
      // How long the oldest comment has waited, shown only while that is late.
      var pillWaitNode = el("span", "pill__wait", "");
      pill.appendChild(pillWaitNode);
      var pillJewel = el("span", "pill__jewel");
      pillJewel.hidden = true;
      pill.appendChild(pillJewel);
      pill.addEventListener("click", function (event) {
        // A drag ends with a click, because the pointer went down and up on the
        // same button. Without this the reviewer moves the pill out of the way
        // of the page's own bar and the rail opens on top of it for their
        // trouble.
        if (pillDrag && pillDrag.moved) {
          event.preventDefault();
          event.stopPropagation();
          pillDrag = null;
          return;
        }
        pillDrag = null;
        collapse(false);
      });

      // POINTER EVENTS, not mouse events. The reviewer who needs this is on a
      // phone, reaching past their own thumb bar. One set of handlers covers the
      // mouse and the finger, and setPointerCapture is what keeps the drag alive
      // when the finger outruns the pill.
      pill.addEventListener("pointerdown", function (event) {
        if (event.button !== undefined && event.button !== 0) return;
        var view = viewportOf(pill);
        if (!view) return;
        var rect = pill.getBoundingClientRect();
        pillDrag = {
          id: event.pointerId,
          moved: false,
          startX: event.clientX,
          startY: event.clientY,
          // Where inside the pill the finger landed, so it does not jump under
          // the touch on the first move.
          grabX: event.clientX - rect.left,
          grabY: event.clientY - rect.top
        };
        if (typeof pill.setPointerCapture === "function") {
          try { pill.setPointerCapture(event.pointerId); } catch (err) { /* not fatal */ }
        }
      });

      pill.addEventListener("pointermove", function (event) {
        if (!pillDrag || event.pointerId !== pillDrag.id) return;
        if (!pillDrag.moved) {
          var far =
            Math.abs(event.clientX - pillDrag.startX) > PILL_DRAG_SLOP ||
            Math.abs(event.clientY - pillDrag.startY) > PILL_DRAG_SLOP;
          if (!far) return;
          pillDrag.moved = true;
          pill.setAttribute("data-lahe-dragging", "true");
        }
        var view = viewportOf(pill);
        if (!view) return;
        // Held under the finger while it moves, in plain left/top, and turned
        // back into a corner and two offsets when it lands.
        var left = event.clientX - pillDrag.grabX;
        var top = event.clientY - pillDrag.grabY;
        var w = pill.offsetWidth || 0;
        var h = pill.offsetHeight || 0;
        left = Math.min(Math.max(left, PILL_EDGE_GAP), Math.max(PILL_EDGE_GAP, view.w - w - PILL_EDGE_GAP));
        top = Math.min(Math.max(top, PILL_EDGE_GAP), Math.max(PILL_EDGE_GAP, view.h - h - PILL_EDGE_GAP));
        pill.style.left = left + "px";
        pill.style.top = top + "px";
        pill.style.right = "auto";
        pill.style.bottom = "auto";
        event.preventDefault();
      });

      function endPillDrag(event) {
        if (!pillDrag || (event && event.pointerId !== pillDrag.id)) return;
        pill.removeAttribute("data-lahe-dragging");
        if (!pillDrag.moved) {
          pillDrag = null;
          return;
        }
        var view = viewportOf(pill);
        if (view) {
          pillSpot = spotFromRect(pill.getBoundingClientRect(), view);
          applyPillSpot();
          persistCollapsedPreference();
        }
        // Left set for the click handler that follows, and cleared there.
      }

      pill.addEventListener("pointerup", endPillDrag);
      pill.addEventListener("pointercancel", function (event) {
        endPillDrag(event);
        pillDrag = null;
      });

      // The toast stack. Bottom-left, so it is never under the rail and never
      // under the collapsed pill, which is the one control a reviewer working
      // with the rail closed has to be able to reach.
      var toastHost = el("div", "toasts");
      markers.markChrome(toastHost);
      toastHost.hidden = true;
      // Created once and kept last in the stack, so a toast arriving never has
      // to move it and moving a node never restarts somebody's animation.
      var toastMore = el("div", "toast__more", "");
      markers.markChrome(toastMore);
      toastMore.hidden = true;
      toastHost.appendChild(toastMore);

      shadow.appendChild(rail);
      shadow.appendChild(pill);
      shadow.appendChild(toastHost);
      surfaceRoot.appendChild(host);

      // A remembered offset outlives the viewport that produced it. Rotating a
      // phone, or an address bar sliding away, changes what "24px from the
      // bottom" reaches, so the spot is clamped again whenever the viewport
      // moves. Nothing is persisted here: the clamp is a presentation of the
      // reviewer's choice, not a new one made on their behalf.
      var pillView = doc && doc.defaultView;
      if (pillView && typeof pillView.addEventListener === "function") {
        // One handler for both events, held on the closure so unmount removes
        // exactly what this mount bound. Binding happens once per mount:
        // mount() returns early when the rail is already up, and unmount is the
        // only other way out, so there is no path that binds twice.
        viewportClamp = {
          view: pillView,
          handler: function () {
            if (pillSpot) applyPillSpot();
          }
        };
        pillView.addEventListener("resize", viewportClamp.handler);
        pillView.addEventListener("orientationchange", viewportClamp.handler);
      }

      // A held pane move lands the moment focus leaves the card, unless a press
      // is what moved the focus: then it lands when the press is over.
      shadow.addEventListener("focusout", function () {
        flushPendingPlacements();
      });
      watchCardPresses(shadow);

      dom = {
        host: host,
        // The library's ONE page-level host, kept because the rail's width is
        // published on it as a custom property for the other surfaces to read.
        surfaceHost: surface.host || null,
        shadow: shadow,
        rail: rail,
        grip: grip,
        tabButtons: tabButtons,
        counts: counts,
        newmarks: newmarks,
        panes: paneNodes,
        filterButtons: filterButtons,
        filterToggles: filterToggles,
        filterPops: filterPops,
        filterEmpties: filterEmpties,
        searchInputs: searchInputs,
        searchEmpties: searchEmpties,
        chipList: chipList,
        foot: foot,
        statusRow: statusRow,
        statusText: statusText,
        renderNote: renderNote,
        late: late,
        lateTitle: lateTitle,
        lateCheck: lateCheck,
        lateBtn: lateBtn,
        lateNote: lateNote,
        lateMessage: lateMessage,
        statusDot: statusDot,
        statusDotWrap: statusDotWrap,
        pillDot: pillDot,
        holdBtn: holdBtn,
        holdLabel: holdLabel,
        holdCount: holdCount,
        limit: limit,
        footMain: footMain,
        endBtn: endBtn,
        endPanel: endPanel,
        endTitle: endTitle,
        endWhat: endWhat,
        endKept: endKept,
        endGo: endGo,
        endNo: endNo,
        refusal: refusal,
        refusalWords: refusalWords,
        refusalReason: refusalReason,
        refusalMore: refusalMore,
        refusalBtn: refusalBtn,
        menuBtn: menuBtn,
        menuList: menuList,
        keysPanel: keysPanel,
        keysList: keysList,
        sendKeyButtons: sendKeyButtons,
        menuItems: menuItems,
        menuWrap: menuWrap,
        styleWrap: styleWrap,
        styleBtn: styleBtn,
        pdfWrap: pdfWrap,
        pdfBtn: pdfBtn,
        pdfTray: pdfTray,
        pdfItem: pdfItem,
        styleDot: styleDot,
        stylePanel: stylePanel,
        styleClose: styleClose,
        styleStatus: styleStatus,
        styleActs: styleActs,
        styleAsk: styleAsk,
        styleBack: styleBack,
        styleList: styleList,
        styleNotes: styleNotes,
        styleRows: Object.create(null),
        collapseBtn: collapseBtn,
        pill: pill,
        pillCount: pillCount,
        pillWait: pillWaitNode,
        pillJewel: pillJewel,
        toastHost: toastHost,
        toastMore: toastMore
      };

      // Everything already in state is painted once, here. This is the only
      // place that draws from scratch, and it runs when there are no cards.
      Object.keys(cards).forEach(function (id) {
        buildCardNode(cards[id]);
        placeCard(cards[id]);
        paintCard(cards[id]);
      });
      renderChips();
      renderStatus();
      renderAgent();
      renderTabs();
      renderCollapsed();
      // A remount closes the dropdown (open is a moment) and keeps the dot on
      // the button, which says the page is not in the document's own style.
      stylePanelOpen = false;
      renderStylePanel();
      renderShortcuts();
      // The surface exists now, so a rail mounted while the reviewer is
      // presenting comes up hidden rather than flashing onto the projector for
      // a frame. Remounts reach this too, which is the case that matters: a
      // deck that re-renders mid-talk must not put the rail back on screen.
      renderPresent();
      // A toast is state, not a paint: the nodes went with the old root on a
      // remount and the thing they were telling the reviewer about is still
      // true, so they are drawn again and their clocks start over.
      remountToasts();
      // A search typed before a remount still narrows the rebuilt panes.
      syncSearchObserver();
      applySearchAll();
      // The pill exists now, so the reviewer's own arrangement can go back on it.
      // Read here as well as in setReview because a rail built WITH a review id
      // never goes through setReview at all, which is how the fixture and the
      // library both make one.
      pillSpot = readPillPreference();
      applyPillSpot();
      // The width the reviewer dragged the rail to, back on the rail, and the
      // allowance published for everything that keeps clear of it. Read here as
      // well as in setReview for the same reason the pill is: a rail built WITH
      // a review id never goes through setReview at all.
      railWidth = readWidthPreference();
      bindGrip(grip, shadow);
      applyRailWidth();
      if (mo.hidden) setCollapsed(true, false);
      if (refusalInfo) showRefusal(refusalInfo);
      return { rootId: markers.OVERLAY_ROOT_ID, remounted: false };
    }

    // Is the page empty of content? Asked while it still is: once a page has a
    // content block it is not asked again on this mount (a rebuild reloads the
    // page, and a remount asks afresh), so a long page never pays for the walk.
    var pageHadContent = false;
    function pageIsEmpty() {
      if (pageHadContent || !doc || !doc.body || !blocksModule) return false;
      var any = blocksModule.leafWalk(doc.body).some(function (node) {
        return !markers.isInsideOverlay(node);
      });
      if (any) pageHadContent = true;
      return !any;
    }

    // Did the page say pandoc was missing for it? Read once at build: a page
    // that changes engine is a new render, which reloads the page.
    function pageNeedsPandoc() {
      if (!doc || typeof doc.querySelector !== "function") return false;
      return !!doc.querySelector("meta[name='" + markers.RENDER_NOTE_NAME + "']");
    }

    // The text of the marked file-name title, when the page has one.
    function fileTitleText() {
      if (!doc || typeof doc.querySelector !== "function") return null;
      var node = doc.querySelector("[" + markers.FILE_TITLE_ATTR + "='" + markers.FILE_TITLE_VALUE + "']");
      return node ? String(node.textContent || "").trim() || null : null;
    }

    // The Active pane on a page with nothing on it says how to start, in the
    // plan's pinned lines. Written into the pane's existing empty node.
    function paintEmptyPanes() {
      if (!dom) return;
      var empty = pageIsEmpty();
      [TAB.ACTIVE].forEach(function (name) {
        var node = dom.panes[name] && dom.panes[name].querySelector(".empty");
        if (!node) return;
        var want = empty ? "page" : "plain";
        if (node.getAttribute("data-lahe-empty") === want) return;
        node.setAttribute("data-lahe-empty", want);
        node.textContent = "";
        if (!empty) {
          node.textContent = emptyTextFor(name);
          return;
        }
        emptyPageLines(fileTitleText()).forEach(function (line, i) {
          var child = el(i === 0 ? "p" : "p", i === 0 ? "empty__title" : "empty__line", line);
          child.setAttribute("data-lahe-empty-line", "");
          node.appendChild(child);
        });
      });
    }

    function emptyTextFor(name) {
      if (name === TAB.ACTIVE) return "No unanswered or active threads. Check the done tab, or select some text and press Cmd-Shift-C.";
      return "Nothing done yet.";
    }

    // -------------------------------------------------------------------------
    // The Active filter
    // -------------------------------------------------------------------------
    //
    // A VIEW, painted from one value. The pane carries the pick as an attribute
    // and the stylesheet hides the cards it leaves out, so a card arriving while
    // "Edits" is picked is filtered on the frame it appears, with no list kept
    // here to fall out of step with the cards.

    // Write text into a node only when it differs. renderTabs and paintFilter
    // run on every focusout, and a focusout fires BETWEEN a press and its
    // release (WebKit blurs a script-focused button at mousedown). Rewriting
    // textContent with the same words still swaps the text node under the
    // pointer, and WebKit then drops the click: the second press on the filter
    // button did nothing after a pick had returned focus to it.
    function setTextIfChanged(node, text) {
      if (node.textContent !== text) node.textContent = text;
    }

    function paintFilter() {
      if (!dom || !dom.filterButtons) return;
      TABS.forEach(function (tab) {
        dom.panes[tab].setAttribute("data-lahe-filter", activeFilter);
        FILTERS.forEach(function (name) {
          dom.filterButtons[tab][name].setAttribute("aria-pressed", name === activeFilter ? "true" : "false");
        });
        var toggle = dom.filterToggles[tab];
        var filtering = activeFilter !== FILTER.ALL;
        toggle.setAttribute("data-lahe-filtering", filtering ? "true" : "false");
        setTextIfChanged(toggle.querySelector(".filterbtn__label"), filtering ? FILTER_LABEL[activeFilter] : "");
        setTextIfChanged(dom.filterEmpties[tab], FILTER_EMPTY[activeFilter] || "");
        // The kind filter decides what counts as shown, so a search's "nothing
        // matches" line is checked again with it.
        applySearch(tab);
      });
    }

    var filterPopoverOpen = null;
    var filterOutsideListener = null;
    var filterShadowListener = null;

    function filterPopoverIsOpen(tab) {
      return filterPopoverOpen === tab;
    }

    /**
     * Open one pane's filter popover. Closed the way the shortcuts panel is:
     * a press anywhere outside it, or Escape, puts it away.
     */
    function openFilterPopover(tab) {
      if (!dom || !dom.filterPops) return false;
      closeFilterPopover(filterPopoverOpen, false);
      var pop = dom.filterPops[tab];
      var toggle = dom.filterToggles[tab];
      pop.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
      filterPopoverOpen = tab;
      filterOutsideListener = function (event) {
        if (event.type === "keydown") {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          closeFilterPopover(tab, true);
          return;
        }
        if (fromOurTree(event)) return;
        closeFilterPopover(tab, false);
      };
      filterShadowListener = function (event) {
        if (pop.contains(event.target) || toggle.contains(event.target)) return;
        closeFilterPopover(tab, false);
      };
      doc.addEventListener("pointerdown", filterOutsideListener, true);
      doc.addEventListener("keydown", filterOutsideListener, true);
      dom.shadow.addEventListener("pointerdown", filterShadowListener, true);
      var pressed = dom.filterButtons[tab][activeFilter];
      if (pressed && typeof pressed.focus === "function") pressed.focus();
      return true;
    }

    function closeFilterPopover(tab, returnFocus) {
      if (!tab || filterPopoverOpen !== tab) return false;
      if (filterOutsideListener) {
        doc.removeEventListener("pointerdown", filterOutsideListener, true);
        doc.removeEventListener("keydown", filterOutsideListener, true);
        filterOutsideListener = null;
      }
      if (filterShadowListener) {
        if (dom) dom.shadow.removeEventListener("pointerdown", filterShadowListener, true);
        filterShadowListener = null;
      }
      filterPopoverOpen = null;
      if (dom && dom.filterPops) {
        dom.filterPops[tab].hidden = true;
        dom.filterToggles[tab].setAttribute("aria-expanded", "false");
        if (returnFocus) dom.filterToggles[tab].focus();
      }
      return true;
    }

    function toggleFilterPopover(tab) {
      return filterPopoverIsOpen(tab) ? closeFilterPopover(tab, true) : openFilterPopover(tab);
    }

    /**
     * Pick what the Active pane shows: "all", "comments" or "edits".
     *
     * Remembered for this review. The tab counts do not change: the count says
     * how much work is in the tab, and the filter only chooses which of it to
     * read.
     *
     * @param {string} name one of FILTERS
     * @returns {string} the filter now in force
     */
    function setActiveFilter(name) {
      if (FILTERS.indexOf(name) === -1) throw new Error("setActiveFilter: unknown filter " + String(name));
      if (activeFilter !== name) {
        activeFilter = name;
        persistCollapsedPreference();
      }
      paintFilter();
      return activeFilter;
    }

    function currentFilter() {
      return activeFilter;
    }

    /**
     * Make sure the filter is not hiding this card.
     *
     * For the paths that take the reviewer TO a card (a toast's way in, a
     * reopen): landing them on a card the filter hides is a jump to nothing.
     * The filter goes back to All only when it is in the way.
     *
     * @param {string} id item id
     * @returns {string} the filter now in force
     */
    function revealCard(id) {
      var card = cards[id];
      if (!card) return activeFilter;
      // A search that hides the card is cleared too, in the card's own pane.
      if (card.node && card.node.hasAttribute(SEARCH_MISS_ATTR) && TABS.indexOf(card.pane) !== -1) {
        setSearch(card.pane, "");
      }
      if (TABS.indexOf(card.pane) === -1 || activeFilter === FILTER.ALL) return activeFilter;
      var hand = isHandEditKind(card.item);
      if ((activeFilter === FILTER.EDITS && !hand) || (activeFilter === FILTER.COMMENTS && hand)) {
        setActiveFilter(FILTER.ALL);
      }
      return activeFilter;
    }

    // -------------------------------------------------------------------------
    // The search box
    // -------------------------------------------------------------------------
    //
    // Text is not something CSS can match, so this is the one part of the view
    // painted by a pass: each card in the pane is marked when its words do not
    // contain the search, and the stylesheet hides marked cards. The kind
    // filter still hides by kind on top of that, so the two combine.

    // Words that are on every card and say nothing about this one: control
    // labels, the time stamp, the state chip. Matching them would make "send"
    // or "oct" find every card.
    var SEARCH_SKIP = "button,textarea,input,select,style,time,.card__state,.statemenu";

    function searchTextOf(node) {
      if (!doc || typeof doc.createTreeWalker !== "function") return node.textContent || "";
      var parts = [];
      var walker = doc.createTreeWalker(node, 4 /* NodeFilter.SHOW_TEXT */, null);
      for (var t = walker.nextNode(); t; t = walker.nextNode()) {
        var parent = t.parentNode;
        if (parent && typeof parent.closest === "function" && parent.closest(SEARCH_SKIP)) continue;
        parts.push(t.nodeValue);
      }
      return parts.join(" ");
    }

    function passesKindFilter(tab, node) {
      if (TABS.indexOf(tab) === -1 || activeFilter === FILTER.ALL) return true;
      if (!node.classList.contains("card")) return activeFilter !== FILTER.EDITS;
      var hand = node.hasAttribute(HAND_EDIT_ATTR);
      return activeFilter === FILTER.EDITS ? hand : !hand;
    }

    function applySearch(tab) {
      if (!dom || !dom.panes || !dom.searchEmpties) return;
      var pane = dom.panes[tab];
      var query = searchQueries[tab] || "";
      // Nothing typed and nothing marked from before: nothing to do. This is
      // the path every repaint takes while nobody is searching.
      if (!query && !pane.hasAttribute("data-lahe-searching")) return;
      var anyCard = false;
      var shown = 0;
      Array.prototype.forEach.call(pane.querySelectorAll(".card, .lahe-rail-othercard"), function (node) {
        var miss = !!query && !searchMatches(searchTextOf(node), query);
        if (miss) {
          if (!node.hasAttribute(SEARCH_MISS_ATTR)) node.setAttribute(SEARCH_MISS_ATTR, "true");
        } else if (node.hasAttribute(SEARCH_MISS_ATTR)) {
          node.removeAttribute(SEARCH_MISS_ATTR);
        }
        var isCard = node.classList.contains("card");
        if (isCard && node.hasAttribute("data-lahe-blank")) return;
        if (isCard) anyCard = true;
        if (!miss && passesKindFilter(tab, node)) shown += 1;
      });
      if (query) pane.setAttribute("data-lahe-searching", "true");
      else pane.removeAttribute("data-lahe-searching");
      // Written only when it changes: the watcher below sees this node too, and
      // an unchanged write is what keeps it from calling itself forever.
      var said = dom.searchEmpties[tab];
      var want = query && anyCard && shown === 0 ? searchEmptyText(query.trim()) : "";
      if (said.textContent !== want) said.textContent = want;
      if (said.hidden !== !want) said.hidden = !want;
    }

    function applySearchAll() {
      TABS.forEach(applySearch);
    }

    function syncSearchObserver() {
      var wanted = !!dom && TABS.some(function (name) {
        return !!searchQueries[name];
      });
      if (!wanted) {
        if (searchObserver) searchObserver.disconnect();
        searchObserver = null;
        return;
      }
      if (searchObserver) return;
      var view = doc && doc.defaultView;
      var Observer = view && view.MutationObserver;
      if (typeof Observer !== "function") return;
      searchObserver = new Observer(function () {
        applySearchAll();
      });
      TABS.forEach(function (name) {
        // Attributes are left out on purpose: the pass writes them.
        searchObserver.observe(dom.panes[name], { childList: true, subtree: true, characterData: true });
      });
    }

    /**
     * Narrow a pane to the cards whose words contain this text, ignoring case.
     * Empty shows everything. A view only: counts do not change, and the kind
     * filter still applies on top.
     *
     * @param {string} tab one of TABS
     * @param {string} text what is typed
     * @returns {string} the search now in force for that tab ("" for none)
     */
    function setSearch(tab, text) {
      if (tab === LEGACY_EDITS_TAB) tab = TAB.ACTIVE;
      if (TABS.indexOf(tab) === -1) throw new Error("setSearch: unknown tab " + String(tab));
      var typed = text === null || text === undefined ? "" : String(text);
      searchQueries[tab] = typed.trim() ? typed : "";
      if (dom && dom.searchInputs && dom.searchInputs[tab].value !== typed) dom.searchInputs[tab].value = typed;
      syncSearchObserver();
      applySearch(tab);
      return searchQueries[tab];
    }

    function searchFor(tab) {
      return searchQueries[tab] || "";
    }

    function readFilterPreference() {
      if (!reviewId || !store || typeof store.readUiPreferences !== "function") return FILTER.ALL;
      try {
        var got = store.readUiPreferences(reviewId).filter;
        return FILTERS.indexOf(got) === -1 ? FILTER.ALL : got;
      } catch (err) {
        return FILTER.ALL;
      }
    }

    // Unmount drops the DOM and keeps every piece of state, which is what makes
    // a remount (2D's, on navigation) cheap and lossless. Chips that were
    // dismissed stay dismissed because dismissal is state, not markup.
    function unmount() {
      // Before the dom goes: the document-level listener the open menu installed
      // belongs to a menu that is about to stop existing. The style dropdown's
      // listeners go the same way.
      closeMenu(false);
      closeStateMenu(false);
      closeStylePanel(false);
      closeShortcuts(false);
      closePdfTray(false);
      // The search watcher watches panes that are about to go. The typed words
      // stay in searchQueries, and mount watches the new panes.
      if (searchObserver) searchObserver.disconnect();
      searchObserver = null;
      // An unanswered end-review question goes with the rail that asked it, and
      // whoever awaited it is told, rather than left holding a promise that can
      // never settle now the panel is gone.
      if (endPrompt) {
        endRunning = false;
        endRun = null;
        settleEndPrompt({ confirmed: false, result: null });
      }
      // The toast nodes go with the root. The toasts themselves are state, so
      // mount draws them again; what must not survive is their clocks, which
      // would otherwise dismiss a toast that no longer has a node.
      toasts.forEach(function (toast) {
        clearToastTimer(toast);
        toast.node = null;
      });
      // A node mid-fade belongs to a root that is going away with it.
      toastLeaving = [];
      // The viewport clamp is about a pill that is about to stop existing, and
      // mount binds it again for the pill that replaces it.
      releaseViewportClamp();
      releasePressWatch();
      if (dom && dom.host && dom.host.parentNode) dom.host.parentNode.removeChild(dom.host);
      Object.keys(cards).forEach(function (id) {
        cards[id].node = null;
        cards[id].bodyNode = null;
        cards[id].parts = null;
      });
      dom = null;
      mounted = false;
      // The age tick belongs to a rail that is on screen. A remount arms it
      // again from renderAgent, so nothing is lost by dropping it here, and a
      // page that navigates away leaves no interval of ours running.
      armAgentAgeTick();
    }

    /** Take the viewport clamp off the window it was bound to. */
    function releaseViewportClamp() {
      if (!viewportClamp) return false;
      var view = viewportClamp.view;
      if (view && typeof view.removeEventListener === "function") {
        view.removeEventListener("resize", viewportClamp.handler);
        view.removeEventListener("orientationchange", viewportClamp.handler);
      }
      viewportClamp = null;
      return true;
    }

    function isMounted() {
      return mounted;
    }

    /**
     * Install a tab module's stylesheet in the rail's own closed root.
     *
     * A tab module used to carry its sheet inside the first node it put on a
     * card. That node is removable: a question node goes when the question is
     * answered, a row goes when the item leaves the pane, and the whole root
     * goes on a remount. The sheet left with it and the module's one-shot flag
     * still said "installed", so everything drawn afterwards came out with no
     * CSS and no error. The rail's shadow root outlives every card in it, so
     * the sheet belongs here.
     *
     * Idempotent by key and by connectedness, so a remount replaces the sheet
     * rather than stacking a second copy of it.
     *
     * @param {string} key   the module's name, one sheet per key
     * @param {string} css   the rules
     * @returns {Element|null} the style element, or null with no rail on screen
     */
    function ensureStyleSheet(key, css) {
      if (!doc || !dom || !dom.shadow || !key) return null;
      var found = dom.shadow.querySelector("style[" + SHEET_ATTR + "='" + key + "']");
      if (found && found.isConnected) return found;
      if (found && found.parentNode) found.parentNode.removeChild(found);
      var style = doc.createElement("style");
      style.setAttribute(SHEET_ATTR, key);
      markers.markChrome(style);
      style.textContent = css;
      dom.shadow.appendChild(style);
      return style;
    }

    /**
     * Re-read the page's background and re-stamp the rail with the scheme it
     * asks for. Called after a remount: the page that comes back is not required
     * to have the background the page that left had.
     *
     * @returns {"light"|"dark"|null} null when there is nothing mounted
     */
    function refreshScheme() {
      if (!dom) return null;
      // Called on every remount, which is the moment the page under the rail was
      // rebuilt. A menu the reviewer opened before a navigation is not something
      // they still want open after it, so it goes away with the page it belonged
      // to. The BUTTON is chrome and stays; the open menu is a moment. The PDF
      // tray is the same kind of moment.
      closeMenu(false);
      closePdfTray(false);
      var next = highlights.refreshScheme();
      dom.host.setAttribute(highlightModule.SCHEME_ATTR, next);
      return next;
    }

    function setReview(id) {
      if (id !== reviewId) chips = [];
      reviewId = id;
      preferredCollapsed = readCollapsedPreference();
      pillSpot = readPillPreference();
      railWidth = readWidthPreference();
      collapsed = preferredCollapsed;
      // A rail told which review it is showing reads that review's own choice
      // about being hidden, the way it reads the other three.
      presenting = readPresentPreference();
      // Folds are per review as well, so a rail told it is showing a different
      // review does not carry the last one's folded list onto these cards.
      collapsedCards = readCardCollapsePreference();
      // And the Active filter, so one review's pick does not hide another's cards.
      activeFilter = readFilterPreference();
      loadChips();
      if (dom) {
        renderChips();
        renderCollapsed();
        renderPresent();
        paintFilter();
        Object.keys(cards).forEach(function (id) {
          applyCardCollapsed(cards[id]);
        });
        applyPillSpot();
        applyRailWidth();
        if (refusalInfo) setCollapsed(false, false);
      }
      return reviewId;
    }

    // -------------------------------------------------------------------------
    // Hold: queue several comments, release them to the agent at once
    // -------------------------------------------------------------------------
    //
    // docs/features/20260917.01_hold_toggle. Hold gates DELIVERY, not the item
    // lifecycle (docs/diagrams/item_lifecycle.md): an item is still `ready`,
    // durably, the moment the reviewer commits it. Everything below is a
    // RENDERING-layer question, the same kind record.displayState already
    // answers for handled/not_handled: is this ready item's own event still
    // sitting in this review's outbox because Hold is on? If so the card and
    // the pill say so; nothing about the record itself changes.

    function isHeldNow() {
      if (!store || !reviewId || typeof store.isHeld !== "function") return false;
      try {
        return store.isHeld(reviewId) === true;
      } catch (err) {
        return false;
      }
    }

    /**
     * How many comments the toggle's count is about.
     *
     * DISTINCT READY ITEMS, not store.pendingCount's raw event count. One
     * comment can sit in the outbox as more than one event (its creation, its
     * keystrokes, its ready), and a draft queues events too (drafts flow to
     * the helper for durability, R7 of the original brief) without ever being
     * something an agent could act on. "Holding, 3 queued" means three
     * comments, the way a reviewer reads it, not five wire events including a
     * draft nobody is waiting on.
     */
    function heldQueuedCount() {
      if (!store || !reviewId) return 0;
      if (typeof store.pendingEvents !== "function" || typeof store.readItem !== "function") return 0;
      try {
        var pending = store.pendingEvents(reviewId);
        var seen = Object.create(null);
        var n = 0;
        for (var i = 0; i < pending.length; i += 1) {
          var itemId = pending[i] && pending[i].item;
          if (!itemId || seen[itemId]) continue;
          seen[itemId] = true;
          var current = store.readItem(reviewId, itemId);
          if (current && current[record.FIELD.STATE] === record.STATE.READY) n += 1;
        }
        return n;
      } catch (err) {
        return 0;
      }
    }

    /**
     * Is THIS item's own event still queued, undelivered, while Hold is on?
     *
     * Checked per item, not just "is Hold on": an item sent and acknowledged
     * BEFORE Hold was turned on already reached the agent, so it stays a plain
     * ready card. Only an item whose event is still sitting in the outbox is
     * held back, which is the whole point of Requirement 9 (Hold suppresses
     * the outbox, not a fourth lifecycle state).
     */
    function isItemHeld(id) {
      if (!id || !isHeldNow()) return false;
      if (!store || typeof store.pendingEvents !== "function") return false;
      try {
        var pending = store.pendingEvents(reviewId);
        for (var i = 0; i < pending.length; i += 1) {
          if (pending[i] && pending[i].item === id) return true;
        }
      } catch (err) {
        /* best effort: an unreadable outbox reads as not held */
      }
      return false;
    }

    /**
     * Is the agent's current reply a question the reviewer has not answered?
     * Answering clears the reply (record.continueThread), so a reply that is
     * still a question is still waiting on the reviewer. A tool round's
     * question is between the tool and the agent, not the reviewer's.
     */
    function isAskingReviewer(card) {
      var reply = card.item && card.item[record.FIELD.REPLY];
      return (
        card.state === record.STATE.READY &&
        !!reply &&
        reply.status === record.REPLY_STATUS.QUESTION &&
        !record.toolRoundOf(card.item)
      );
    }

    /** record.displayState, with the rail's one display-only addition. */
    function cardDisplayState(item) {
      var base = record.displayState(item);
      if (base === record.STATE.READY && isItemHeld(item[record.FIELD.ID])) return "held";
      return base;
    }

    /**
     * Recompute one card's held-ness and repaint only if it changed.
     *
     * Called from renderStatus's per-card pass (the same pass that already
     * repaints every card's late/wait state each tick), which is what makes a
     * newly-ready item correct without a special case: upsertCard paints it
     * BEFORE sync.js has queued its event, so the very first paint reads
     * "ready"; the very next renderStatus (fired by sync's own recomputeStatus,
     * synchronously after the event is queued) corrects it to "held" before
     * the reviewer's eye has moved.
     */
    function paintCardHeld(card) {
      if (!card) return;
      var next = cardDisplayState(card.item);
      if (next === card.state) return;
      card.state = next;
      paintCard(card);
    }

    function renderHold() {
      if (!dom || !dom.holdBtn) return;
      var held = isHeldNow();
      dom.holdBtn.setAttribute("aria-pressed", held ? "true" : "false");
      var label = held ? holdReleaseLabel(heldQueuedCount()) : HOLD_LABEL;
      dom.holdLabel.textContent = label;
      dom.holdBtn.setAttribute("aria-label", label);
      dom.holdBtn.title = "";
      if (!held) {
        dom.holdCount.textContent = "";
        return;
      }
      var n = heldQueuedCount();
      // A ZERO-COUNT LABEL THAT ONLY MAKES SENSE ONCE SOMETHING HAS BEEN TYPED
      // reads as broken the moment Hold is turned on (R5, design review).
      dom.holdCount.textContent = n === 0 ? HOLD_ZERO_TEXT : holdCountText(n);
    }

    /**
     * The toggle's count and the collapsed pill's held reading, repainted
     * together. Called from renderStatus (the ordinary poll-driven refresh)
     * AND from upsertCard: sync.js's status line deliberately holds its
     * current reading steady rather than repainting on every queued event
     * (recomputeStatus, "HOLD the current reading rather than flickering"),
     * so a rail that only repainted Hold's own chrome from renderStatus would
     * leave the queued count reading stale for up to a poll interval after
     * each comment. upsertCard runs synchronously with every item change,
     * which is what makes this immediate instead.
     */
    function repaintHoldChrome() {
      renderHold();
      // Every send button, in the rail and in the comment boxes on the page,
      // says "Send to queue" while Hold is on.
      var heldNow = isHeldNow();
      if (dom && dom.shadow) highlightModule.paintSendButtons(dom.shadow, heldNow);
      var surfaceNow = highlights && highlights.surface ? highlights.surface() : null;
      if (surfaceNow) highlightModule.paintSendButtons(surfaceNow.root || surfaceNow.host, heldNow);
      if (!dom || !dom.pill) return;
      var heldQueued = isHeldNow() ? heldQueuedCount() : 0;
      // HELD, ON THE COLLAPSED PILL (R10), takes over the late pill's spot
      // rather than sitting beside it: while Hold is on with anything queued,
      // that is the more actionable fact ("you did this on purpose, release
      // it when you're ready"), and a held item is by construction never the
      // one making the late reading loud (cardWaitFor excludes it, R4).
      if (heldQueued > 0) {
        var heldTitle = heldQueued + " held. Nothing sends to the agent until you release Hold.";
        dom.pill.setAttribute("data-lahe-held", "true");
        dom.pill.removeAttribute("data-lahe-late");
        dom.pillWait.textContent = heldQueued + " held";
        dom.pill.title = heldTitle;
        dom.pill.setAttribute("aria-label", heldTitle);
      } else {
        dom.pill.removeAttribute("data-lahe-held");
        var pill = pillWait();
        dom.pill.setAttribute("data-lahe-late", pill.late ? "true" : "");
        dom.pillWait.textContent = pill.text;
        dom.pill.title = pill.title;
        dom.pill.setAttribute("aria-label", pill.title);
      }
    }

    /**
     * Flip Hold. Releasing it runs the "hold-release" action, which is the
     * seam index.js wires to sync.flush({force: true}): the flush is forced
     * PAST the same gate this store write sets, exactly like the takeover and
     * end-review actions already registered on this seam (onAction/runAction).
     * Nothing here posts to the network directly; overlay.js has no sync.
     */
    function setHeldState(next) {
      var want = !!next;
      if (!store || !reviewId || typeof store.setHeld !== "function") return false;
      try {
        store.setHeld(reviewId, want);
      } catch (err) {
        return false;
      }
      renderStatus();
      if (!want) runAction("hold-release");
      return true;
    }

    function toggleHeld() {
      return setHeldState(!isHeldNow());
    }

    // -------------------------------------------------------------------------
    // Cards
    // -------------------------------------------------------------------------

    function handleFor(id) {
      return {
        id: id,
        node: cards[id] ? cards[id].node : null,
        body: cards[id] ? cards[id].bodyNode : null,
        holdsFocus: function () {
          return holdsFocus(id);
        }
      };
    }

    // Creates the card if it does not exist, updates it in place if it does.
    // NEVER re-creates. Returns a handle.
    function upsertCard(item) {
      record.validateItem(item);
      var id = item[record.FIELD.ID];
      if (!cards[id]) {
        cards[id] = {
          id: id,
          node: null,
          bodyNode: null,
          parts: null,
          item: item,
          state: cardDisplayState(item),
          pane: paneForItem(item),
          badges: [],
          agentMessage: null,
          notice: null,
          attached: [],
          attachedBefore: [],
          attachedContinuation: [],
          sequence: (cardSequence += 1),
          created: true
        };
        buildCardNode(cards[id]);
        placeCard(cards[id]);
      } else {
        cards[id].item = item;
        cards[id].state = cardDisplayState(item);
        cards[id].pane = paneForItem(item);
        placeCard(cards[id]);
      }
      paintCard(cards[id]);
      // See repaintHoldChrome: the queued count has to move the instant a new
      // item lands, not on the next poll-driven renderStatus.
      railChanged(true);
      return handleFor(id);
    }

    // -------------------------------------------------------------------------
    // Rail-wide repaints, once per batch
    // -------------------------------------------------------------------------
    //
    // The tab counts and the Hold chrome (every Send button, the pill) are drawn
    // from every card. A tab's refresh touches every card it holds, so drawing
    // them after each card was work in the square of the card count: about
    // 300 ms a refresh on a review with 67 cards (docs/ongoing/PERFORMANCE.md).
    // Inside batchCards they are drawn once, when the outermost batch ends,
    // still synchronously, so a caller reading the rail after a refresh sees it
    // current. Outside a batch nothing changes: every call draws at once.
    var batchDepth = 0;
    var batchTabs = false;
    var batchHold = false;

    function railChanged(hold) {
      if (batchDepth > 0) {
        batchTabs = true;
        if (hold) batchHold = true;
        return;
      }
      renderTabs();
      if (hold) repaintHoldChrome();
    }

    /**
     * Run `fn` with the rail-wide repaints held until it returns.
     *
     * @param {function(): *} fn
     * @returns {*} what fn returned
     */
    function batchCards(fn) {
      batchDepth += 1;
      try {
        return fn();
      } finally {
        batchDepth -= 1;
        if (batchDepth === 0 && (batchTabs || batchHold)) {
          var hold = batchHold;
          batchTabs = false;
          batchHold = false;
          renderTabs();
          if (hold) repaintHoldChrome();
        }
      }
    }

    // -------------------------------------------------------------------------
    // Clicking a card to find its place on the page
    // -------------------------------------------------------------------------
    //
    // A card is a pointer at a passage, and the reviewer's question in front of
    // it is "where is this?". So the whole card is the gesture, in every tab.
    // Three things are NOT that gesture, and this is where they are ruled out:
    //
    //  - a control. Every button, link, box and composer inside a card does its
    //    own job, and a jump on top of it is the rail acting on a press that was
    //    meant for something else.
    //  - a text selection. Copying the agent's answer out of a card ends in a
    //    click, and that click must not throw the page somewhere.
    //  - a drag. Same reason, before the selection exists to be read.
    var CLICK_SKIP_TAGS = {
      button: 1,
      a: 1,
      input: 1,
      textarea: 1,
      select: 1,
      option: 1,
      label: 1,
      summary: 1
    };

    // How far the pointer may travel between down and up and still be a click.
    var CLICK_SLOP = 4;

    function isInteractiveTarget(node, cardNodeEl) {
      var current = node;
      while (current && current !== cardNodeEl) {
        if (current.nodeType === 1) {
          var tag = (current.tagName || "").toLowerCase();
          if (CLICK_SKIP_TAGS[tag]) return true;
          if (current.isContentEditable) return true;
          // The escape hatch for anything a tab owner attaches that is
          // interactive without being one of the tags above.
          if (current.getAttribute && current.getAttribute("data-lahe-no-jump") !== null) return true;
        }
        current = current.parentNode;
      }
      return false;
    }

    // The reviewer is holding a selection inside this card. Asked of the shadow
    // root first, because that is where the card lives and a closed root answers
    // for its own selection; the document is the fallback for engines that do
    // not implement ShadowRoot.getSelection.
    function selectionInside(cardNodeEl) {
      var roots = [];
      var root = cardNodeEl.getRootNode ? cardNodeEl.getRootNode() : null;
      if (root && typeof root.getSelection === "function") roots.push(root);
      var doc = cardNodeEl.ownerDocument;
      var view = doc && doc.defaultView;
      if (view && typeof view.getSelection === "function") {
        roots.push({ getSelection: function () { return view.getSelection(); } });
      }
      for (var i = 0; i < roots.length; i += 1) {
        var selection = null;
        try {
          selection = roots[i].getSelection();
        } catch (err) {
          selection = null;
        }
        if (!selection || selection.isCollapsed) continue;
        if (!String(selection).replace(/\s+/g, "")) continue;
        var anchor = selection.anchorNode;
        if (!anchor) continue;
        if (anchor === cardNodeEl || cardNodeEl.contains(anchor)) return true;
      }
      return false;
    }

    function activateCard(id) {
      cardActivateHandlers.forEach(function (fn) {
        try {
          fn(id);
        } catch (err) {
          // One bad listener must never make a card feel broken to click.
        }
      });
      return id;
    }

    /**
     * Tell me when the reviewer clicks a card (and means it).
     *
     * @param {function(string)} fn called with the card's item id
     * @returns {function} unsubscribe
     */
    function onCardActivate(fn) {
      if (typeof fn !== "function") throw new TypeError("onCardActivate: a function is required");
      cardActivateHandlers.push(fn);
      return function () {
        var at = cardActivateHandlers.indexOf(fn);
        if (at !== -1) cardActivateHandlers.splice(at, 1);
      };
    }

    // -------------------------------------------------------------------------
    // Folding a card to one line
    // -------------------------------------------------------------------------

    /** Was this click on the card's head strip rather than in its contents? */
    function withinHead(node, cardNodeEl) {
      var current = node;
      while (current && current !== cardNodeEl) {
        if (current.nodeType === 1 && current.getAttribute && current.getAttribute("data-lahe-card-head") !== null) {
          return true;
        }
        current = current.parentNode;
      }
      return false;
    }

    function isCardCollapsed(id) {
      return collapsedCards[id] === true;
    }

    /** The ids currently folded, for a caller that wants the whole list. */
    function collapsedCardIds() {
      return Object.keys(collapsedCards);
    }

    /**
     * Paint one card's fold. Writes attributes and text into nodes that already
     * exist; it never rebuilds anything, which is this file's own law.
     */
    function applyCardCollapsed(card) {
      if (!card || !card.node || !card.parts) return false;
      var folded = isCardCollapsed(card.id);
      if (folded) card.node.setAttribute(CARD_COLLAPSED_ATTR, "true");
      else card.node.removeAttribute(CARD_COLLAPSED_ATTR);
      card.parts.disclose.setAttribute("aria-expanded", folded ? "false" : "true");
      var label = folded ? "Expand this thread" : "Collapse this thread";
      card.parts.disclose.setAttribute("aria-label", label);
      card.parts.disclose.title = label;
      // Kept up to date whether the card is folded or not, so the line is
      // already right the instant it is shown.
      card.parts.lineText.textContent = collapsedLineText(card.item, COLLAPSED_LINE_MAX);
      return folded;
    }

    /**
     * Fold this card, or open it.
     *
     * @param {string} id item id
     * @param {boolean} collapsed true to fold it down to one line
     * @returns {object|null} the card handle, or null when there is no such card
     */
    function setCardCollapsed(id, collapsed) {
      if (!cards[id]) return null;
      var want = collapsed === true;
      if (isCardCollapsed(id) === want) return handleFor(id);
      if (want) collapsedCards[id] = true;
      else delete collapsedCards[id];
      applyCardCollapsed(cards[id]);
      persistCollapsedPreference();
      cardCollapseHandlers.forEach(function (fn) {
        try {
          fn(id, want);
        } catch (err) {
          // One bad listener must never make a chevron feel broken to press.
        }
      });
      return handleFor(id);
    }

    function toggleCardCollapsed(id) {
      return setCardCollapsed(id, !isCardCollapsed(id));
    }

    /**
     * Fold, or open, every card in one tab.
     *
     * The head menu's two items. A tab rather than the whole rail, because the
     * reviewer asking for this is looking at one list and means that one.
     *
     * @param {string} tab one of TABS
     * @param {boolean} collapsed
     * @returns {string[]} the ids that actually changed
     */
    function setCardsCollapsed(tab, collapsed) {
      var changed = [];
      Object.keys(cards).forEach(function (id) {
        if (tab && cards[id].pane !== tab) return;
        if (isCardCollapsed(id) === (collapsed === true)) return;
        setCardCollapsed(id, collapsed);
        changed.push(id);
      });
      return changed;
    }

    /**
     * Tell me when a card is folded or opened.
     *
     * @param {function(string, boolean)} fn called with the item id and whether
     *   it is now folded
     * @returns {function} unsubscribe
     */
    function onCardCollapse(fn) {
      if (typeof fn !== "function") throw new TypeError("onCardCollapse: a function is required");
      cardCollapseHandlers.push(fn);
      return function () {
        var at = cardCollapseHandlers.indexOf(fn);
        if (at !== -1) cardCollapseHandlers.splice(at, 1);
      };
    }

    /**
     * Is the passage longer than its two-line clamp? Sets data-lahe-more so the
     * quote reads as a control only when there is something more to show.
     * @param {HTMLElement} quote
     */
    function markQuoteOverflow(quote) {
      if (!quote.isConnected || quote.style.display === "none") return;
      var open = quote.getAttribute("data-lahe-quote-open") === "true";
      var more = open || quote.scrollHeight > quote.clientHeight + 1;
      if (more) {
        quote.setAttribute("data-lahe-more", "true");
        quote.setAttribute("role", "button");
        quote.setAttribute("tabindex", "0");
        quote.setAttribute("aria-expanded", open ? "true" : "false");
        quote.setAttribute("title", open ? "Click to shorten the passage" : "Click to show the whole passage");
      } else {
        quote.removeAttribute("data-lahe-more");
        quote.removeAttribute("role");
        quote.removeAttribute("tabindex");
        quote.removeAttribute("aria-expanded");
        quote.removeAttribute("title");
      }
    }

    /** Open a clamped passage out to its full length, or clamp it again. */
    function toggleQuote(quote) {
      if (quote.getAttribute("data-lahe-more") !== "true") return;
      var open = quote.getAttribute("data-lahe-quote-open") === "true";
      if (open) quote.removeAttribute("data-lahe-quote-open");
      else quote.setAttribute("data-lahe-quote-open", "true");
      markQuoteOverflow(quote);
    }

    // -------------------------------------------------------------------------
    // Mark as done: the state chip's menu
    // -------------------------------------------------------------------------

    /** Can the reviewer close this card from its chip right now? */
    function canCloseCard(card) {
      if (!card || !cards[card.id] || cardCloseHandlers.length === 0) return false;
      if (refusalOf(card.id)) return false;
      if (CLOSEABLE_CHIP_STATES.indexOf(card.state) === -1) return false;
      var item = card.item;
      if (!item) return false;
      return record.isOutstanding(item) && record.displayState(item) !== record.STATE.HANDLED;
    }

    // The chip is a button only on a card that can be closed. Everywhere else it
    // is the plain label it always was, and a click on it folds the card.
    function paintStateChip(card) {
      var p = card.parts;
      if (!p || !p.stateWrap) return;
      var can = canCloseCard(card);
      if (can) {
        p.state.setAttribute("role", "button");
        p.state.setAttribute("tabindex", "0");
        p.state.setAttribute("aria-haspopup", "menu");
        p.state.setAttribute("aria-expanded", stateMenuId === card.id ? "true" : "false");
        p.state.setAttribute("aria-label", (p.state.textContent || "") + ": thread actions");
        p.state.setAttribute("data-lahe-no-jump", "");
        p.stateWrap.setAttribute("data-lahe-tip", MARK_DONE.TIP);
        return;
      }
      ["role", "tabindex", "aria-haspopup", "aria-expanded", "aria-label", "data-lahe-no-jump"].forEach(function (name) {
        p.state.removeAttribute(name);
      });
      p.stateWrap.removeAttribute("data-lahe-tip");
      if (stateMenuId === card.id) closeStateMenu(false);
    }

    function openStateMenu(id, focusItem) {
      closeStateMenu(false);
      var card = cards[id];
      if (!dom || !card || !card.parts || !canCloseCard(card)) return false;
      stateMenuId = id;
      card.parts.stateMenu.hidden = false;
      card.parts.state.setAttribute("aria-expanded", "true");
      card.parts.stateWrap.setAttribute("data-lahe-open", "true");
      if (focusItem) card.parts.stateDone.focus();
      // The head menu's two listeners, for the head menu's reason: the root is
      // closed, so a click inside it reaches the document retargeted.
      stateMenuOutside = function (event) {
        if (event.type === "keydown") {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          closeStateMenu(true);
          return;
        }
        if (fromOurTree(event)) return;
        closeStateMenu(false);
      };
      stateMenuShadow = function (event) {
        var open = stateMenuId && cards[stateMenuId];
        if (open && open.parts && open.parts.stateWrap.contains(event.target)) return;
        closeStateMenu(false);
      };
      doc.addEventListener("pointerdown", stateMenuOutside, true);
      doc.addEventListener("keydown", stateMenuOutside, true);
      dom.shadow.addEventListener("pointerdown", stateMenuShadow, true);
      return true;
    }

    function closeStateMenu(returnFocus) {
      if (stateMenuOutside) {
        doc.removeEventListener("pointerdown", stateMenuOutside, true);
        doc.removeEventListener("keydown", stateMenuOutside, true);
        stateMenuOutside = null;
      }
      if (stateMenuShadow) {
        if (dom) dom.shadow.removeEventListener("pointerdown", stateMenuShadow, true);
        stateMenuShadow = null;
      }
      if (!stateMenuId) return false;
      var card = cards[stateMenuId];
      stateMenuId = null;
      if (card && card.parts && card.parts.stateMenu) {
        card.parts.stateMenu.hidden = true;
        card.parts.stateWrap.removeAttribute("data-lahe-open");
        if (card.parts.state.getAttribute("role") === "button") card.parts.state.setAttribute("aria-expanded", "false");
        if (returnFocus) card.parts.state.focus();
      }
      return true;
    }

    function chooseCardClose(id, action) {
      var card = cards[id];
      var can = canCloseCard(card);
      closeStateMenu(false);
      if (!can) return false;
      cardCloseHandlers.slice().forEach(function (fn) {
        fn(id, action);
      });
      return true;
    }

    /**
     * Who closes a card when the reviewer chooses "Mark as done" on its chip.
     * Called as fn(id, action), action being MARK_DONE.ACTION.
     */
    function onCardClose(fn) {
      if (typeof fn !== "function") throw new TypeError("onCardClose: a function is required");
      cardCloseHandlers.push(fn);
      if (dom) Object.keys(cards).forEach(function (id) { paintStateChip(cards[id]); });
      return function () {
        var at = cardCloseHandlers.indexOf(fn);
        if (at !== -1) cardCloseHandlers.splice(at, 1);
        if (dom) Object.keys(cards).forEach(function (id) { paintStateChip(cards[id]); });
      };
    }

    /**
     * Self-report for the closed root: the chip, whether it is a control, the
     * menu and its items, measured off the real nodes so a test clicks where
     * the reviewer would.
     */
    function cardStateInfo(id) {
      var card = cards[id];
      if (!dom || !card || !card.parts) return { present: false };
      var p = card.parts;
      function rectOf(node) {
        var r = node.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }
      return {
        present: true,
        label: (p.state.textContent || "").trim(),
        state: p.state.getAttribute("data-state"),
        closedBy: p.state.getAttribute("data-lahe-closed-by"),
        closeable: canCloseCard(card),
        role: p.state.getAttribute("role"),
        tip: p.stateWrap.getAttribute("data-lahe-tip"),
        expanded: p.state.getAttribute("aria-expanded"),
        focused: dom.shadow.activeElement === p.state,
        open: stateMenuId === id && !p.stateMenu.hidden,
        chipRect: rectOf(p.state),
        items: p.stateMenu.hidden
          ? []
          : Array.prototype.map.call(p.stateMenu.querySelectorAll(".menuitem"), function (node) {
              return {
                action: node.getAttribute("data-action"),
                label: (node.textContent || "").trim(),
                focused: dom.shadow.activeElement === node,
                rect: rectOf(node)
              };
            })
      };
    }

    function buildCardNode(card) {
      if (!dom || card.node) return card.node;
      var node = el("article", "card");
      node.setAttribute("data-card-id", card.id);
      markers.markChrome(node);
      node.addEventListener("mousedown", function (event) {
        pressPoint = { x: event.clientX, y: event.clientY };
      });
      node.addEventListener("click", function (event) {
        var press = pressPoint;
        pressPoint = null;
        if (isInteractiveTarget(event.target, node)) return;
        if (press && Math.abs(event.clientX - press.x) + Math.abs(event.clientY - press.y) > CLICK_SLOP) return;
        if (selectionInside(node)) return;
        // THE HEAD FOLDS, THE BODY JUMPS. The rules above are untouched: a
        // control, a drag and a selection are still not a gesture at all. This
        // only splits what is left in two, and the head is the half that was
        // doing the least: a kind label, a time and a state chip are things to
        // read rather than things to press, so the strip they sit on is where
        // the fold belongs.
        if (withinHead(event.target, node)) {
          toggleCardCollapsed(card.id);
          return;
        }
        activateCard(card.id);
      });

      var top = el("div", "card__top");
      top.setAttribute("data-lahe-card-head", "true");
      // The disclosure, first in the head, so the chevrons line up down the pane
      // whatever the cards under them say.
      var disclose = el("button", "carddisclose");
      disclose.setAttribute("type", "button");
      disclose.innerHTML = CHEVRON_ICON;
      disclose.addEventListener("click", function () {
        toggleCardCollapsed(card.id);
      });
      top.appendChild(disclose);
      var kind = el("span", "card__kind");
      top.appendChild(kind);
      top.appendChild(el("span", "spacer"));
      // How long a late card has waited. Hidden unless the card is late.
      var wait = el("span", "card__wait", "");
      top.appendChild(wait);
      var time = el("time", "card__time");
      top.appendChild(time);
      var stateWrap = el("span", "statewrap");
      var state = el("span", "card__state");
      stateWrap.appendChild(state);
      // MARK AS DONE: the chip's menu. Built once with the card, hidden, and
      // only reachable while paintStateChip says the card can be closed.
      var stateMenu = el("div", "menu statemenu");
      stateMenu.setAttribute("role", "menu");
      stateMenu.hidden = true;
      var stateDone = el("button", "menuitem", MARK_DONE.LABEL);
      stateDone.setAttribute("type", "button");
      stateDone.setAttribute("role", "menuitem");
      stateDone.setAttribute("data-action", MARK_DONE.ACTION);
      stateDone.addEventListener("click", function () {
        chooseCardClose(card.id, MARK_DONE.ACTION);
      });
      stateMenu.appendChild(stateDone);
      stateWrap.appendChild(stateMenu);
      state.addEventListener("click", function () {
        if (!canCloseCard(card)) return;
        if (stateMenuId === card.id) closeStateMenu(false);
        else openStateMenu(card.id, false);
      });
      state.addEventListener("keydown", function (event) {
        if (event.key !== "Enter" && event.key !== " ") return;
        if (!canCloseCard(card)) return;
        event.preventDefault();
        event.stopPropagation();
        if (stateMenuId === card.id) closeStateMenu(true);
        else openStateMenu(card.id, true);
      });
      top.appendChild(stateWrap);
      node.appendChild(top);

      // The one line a folded card shows. Built once with the card, like every
      // other part: nothing here is created at the moment of a click.
      var line = el("div", "card__line");
      var lineText = el("span", "card__linetext");
      line.appendChild(lineText);
      line.appendChild(el("span", "card__tag card__tag--new", "1 new"));
      line.appendChild(el("span", "card__tag card__tag--ask", "question"));
      node.appendChild(line);

      var quote = el("div", "card__quote");
      quote.addEventListener("click", function () { toggleQuote(quote); });
      quote.addEventListener("keydown", function (event) {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        toggleQuote(quote);
      });
      quote.addEventListener("mouseenter", function () { markQuoteOverflow(quote); });
      node.appendChild(quote);

      // What a tab-content owner fills. Nothing in this file writes into it.
      var body = el("div", "card__body");
      node.appendChild(body);

      var badges = el("div", "card__badges");
      node.appendChild(badges);
      var agent = el("div", "agent");
      node.appendChild(agent);
      var continuation = el("div", "card__continuation");
      node.appendChild(continuation);
      var notice = el("div", "card__notice");
      notice.setAttribute("role", "status");
      notice.setAttribute("aria-live", "polite");
      node.appendChild(notice);

      card.node = node;
      card.bodyNode = body;
      card.continuationNode = continuation;
      card.parts = {
        head: top,
        disclose: disclose,
        line: line,
        lineText: lineText,
        kind: kind,
        wait: wait,
        time: time,
        state: state,
        stateWrap: stateWrap,
        stateMenu: stateMenu,
        stateDone: stateDone,
        quote: quote,
        badges: badges,
        agent: agent,
        continuation: continuation,
        notice: notice
      };
      applyCardCollapsed(card);
      // A remount rebuilds the card's node, so anything a tab owner attached
      // goes back into the new body rather than being silently dropped.
      (card.attachedBefore || []).forEach(function (attachedNode) {
        body.appendChild(attachedNode);
      });
      (card.attached || []).forEach(function (attachedNode) {
        body.appendChild(attachedNode);
      });
      (card.attachedContinuation || []).forEach(function (attachedNode) {
        continuation.appendChild(attachedNode);
      });
      return node;
    }

    // Puts the card in the pane its state says it belongs in. A card holding
    // focus is NEVER re-parented: moving a focused element blurs it in every
    // engine, which would be this file's own law broken by its own tidying.
    //
    // Nor does any card move while a press is down on one. A browser sends no
    // click to a button whose card left the page between the press and the
    // release, and putting a node back where it already is counts as leaving. A
    // neighbor that moves slides the button out from under the pointer, which
    // loses the click just the same. Only a card not on the page yet goes in.
    //
    // Being in the right pane is not enough to stay put: newest activity sits
    // on top, and a reply or a reworded note changes a card's place inside a
    // pane it never left. A card already in its exact place is not written.
    function placeCard(card) {
      if (!dom || !card.node) return;
      var pane = dom.panes[card.pane];
      if ((press && card.node.parentNode) || holdsFocus(card.id)) {
        pendingPlacement[card.id] = true;
        return;
      }
      // Order is DOM position in every pane, hand edits included: nothing
      // stamps an inline flex order on a card, so a hand edit and a comment
      // sort by the same newest-activity rule below.
      var before = null;
      var at = activityAt(card.item);
      Array.prototype.some.call(pane.children, function (node) {
        var other = cards[node.getAttribute && node.getAttribute("data-card-id")];
        if (!other || other === card) return false;
        var otherAt = activityAt(other.item);
        if (at > otherAt || (at === otherAt && card.sequence > other.sequence)) {
          before = node;
          return true;
        }
        return false;
      });
      if (card.node.parentNode !== pane || card.node.nextSibling !== before) pane.insertBefore(card.node, before);
      delete pendingPlacement[card.id];
    }

    // The release is heard on the document, because a press can end anywhere.
    // The click follows it in the same turn of the event loop, so the held move
    // waits for the next one.
    function watchCardPresses(shadow) {
      shadow.addEventListener("pointerdown", function (event) {
        var onCard = event.button === 0 && event.target.closest && event.target.closest("[data-card-id]");
        press = onCard ? {} : null;
      }, true);
      if (!doc) return;
      var released = function () {
        var ended = press;
        if (!ended) return;
        setTimeout(function () {
          // A second press may already be down on a slow machine; it is its own.
          if (press !== ended) return;
          press = null;
          if (dom) flushPendingPlacements();
        }, 0);
      };
      pressWatch = released;
      doc.addEventListener("pointerup", released, true);
      doc.addEventListener("pointercancel", released, true);
    }

    function releasePressWatch() {
      if (!pressWatch) return;
      doc.removeEventListener("pointerup", pressWatch, true);
      doc.removeEventListener("pointercancel", pressWatch, true);
      pressWatch = null;
      press = null;
    }

    function activityAt(item) {
      if (!item) return -Infinity;
      var reply = item[record.FIELD.REPLY] || {};
      var parsed = Date.parse(reply.at || item[record.FIELD.UPDATED_AT] || item[record.FIELD.CREATED_AT] || "");
      return Number.isFinite(parsed) ? parsed : -Infinity;
    }

    function flushPendingPlacements() {
      if (press) return;
      Object.keys(pendingPlacement).forEach(function (id) {
        if (!cards[id]) {
          delete pendingPlacement[id];
          return;
        }
        if (holdsFocus(id)) return;
        delete pendingPlacement[id];
        placeCard(cards[id]);
      });
      renderTabs();
    }

    // Updates the parts of a card that changed. It writes text into existing
    // nodes; it never replaces one.
    function paintCard(card) {
      if (!dom || !card.node) return;
      var item = card.item;
      var p = card.parts;
      p.kind.textContent = KIND_LABEL[item[record.FIELD.KIND]] || item[record.FIELD.KIND];
      var reviewerAt = item[record.FIELD.UPDATED_AT] || item[record.FIELD.CREATED_AT] || null;
      p.time.textContent = timestampLabel(reviewerAt);
      if (reviewerAt) {
        p.time.setAttribute("datetime", reviewerAt);
        p.time.setAttribute("title", new Date(reviewerAt).toLocaleString());
      } else {
        p.time.removeAttribute("datetime");
        p.time.removeAttribute("title");
      }
      var refused = refusalOf(card.id);
      var closedByReviewer = card.state === record.STATE.HANDLED && record.isClosedByReviewer(item);
      p.state.textContent = refused
        ? NOT_SENT_LABEL
        : closedByReviewer
          ? MARK_DONE.CLOSED_CHIP
          : isAskingReviewer(card)
            ? QUESTION_CHIP
            : STATE_LABEL[card.state] || card.state;
      p.state.setAttribute("data-state", refused ? "refused" : card.state);
      if (closedByReviewer) p.state.setAttribute("data-lahe-closed-by", record.CLOSED_BY_REVIEWER);
      else p.state.removeAttribute("data-lahe-closed-by");
      paintStateChip(card);
      // On the card itself too, so anything a tab owner attached can be shown or
      // withdrawn by the card's own state without a second file being told.
      card.node.setAttribute("data-state", card.state);
      if (isQuietDraft(item)) card.node.setAttribute("data-lahe-blank", "true");
      else card.node.removeAttribute("data-lahe-blank");
      // What the Active filter reads. From the kind, every paint, so a card is
      // filtered correctly however it got into the pane.
      if (isHandEditKind(item)) card.node.setAttribute(HAND_EDIT_ATTR, "true");
      else card.node.removeAttribute(HAND_EDIT_ATTR);
      paintCardWait(card);
      var quote = (item[record.FIELD.CONTEXT] && item[record.FIELD.CONTEXT].quote) || "";
      if (p.quote.textContent !== quote) {
        p.quote.textContent = quote;
        p.quote.removeAttribute("data-lahe-quote-open");
      }
      p.quote.style.display = quote ? "" : "none";
      // Measured after layout: at fill time the card may not be drawn yet.
      requestAnimationFrame(function () { markQuoteOverflow(p.quote); });

      p.badges.textContent = "";
      cardBadges(card.id).forEach(function (badge) {
        var row = el("div", "badge", badge.message || badge.code);
        p.badges.appendChild(row);
      });

      if (!p.previousReplies) {
        p.previousReplies = el("div", "agent-history");
        p.agent.parentNode.insertBefore(p.previousReplies, p.agent);
      }
      p.previousReplies.textContent = "";
      var currentReply = item[record.FIELD.REPLY];
      ((currentReply && currentReply.previous) || []).forEach(function (prior) {
        var turn = el("div", "agent");
        fillTurn(turn, el, { side: "agent", who: prior.agent || "agent", at: prior.at, text: [prior.text, prior.reason !== prior.text ? prior.reason : null].filter(Boolean).join("\n\n") || prior.status, files: prior.files });
        p.previousReplies.appendChild(turn);
      });
      p.agent.textContent = "";
      p.agent.className = "agent";
      p.agent.removeAttribute("data-side");
      if (card.agentMessage) {
        var who = card.agentMessage.agent || "agent";
        var label =
          card.agentMessage.status === record.REPLY_STATUS.QUESTION
            ? "Question from " + who
            : who;
        // A turn like every other on the card. The older class names ride
        // along so anything reading the carrier by them still finds it.
        fillTurn(p.agent, el, {
          side: "agent",
          who: label,
          at: card.agentMessage.at || null,
          text: card.agentMessage.text || card.agentMessage.reason || "",
          files: card.agentMessage.files,
          names: { cap: "agent__head", who: "agent__who", time: "agent__time", files: "agent__files", file: "agent__file" }
        });
        if (card.agentMessage.loud) p.agent.classList.add("is-loud");
      }

      p.notice.textContent = card.notice || "";

      // Last, so the folded line is written from the item this paint just used.
      applyCardCollapsed(card);
    }

    function getCard(id) {
      return cards[id] || null;
    }

    function cardNode(id) {
      return cards[id] ? cards[id].node : null;
    }

    // The element a tab-content owner fills for this card.
    function cardBody(id) {
      return cards[id] ? cards[id].bodyNode : null;
    }

    /**
     * Put a tab owner's node inside a card, so the card really holds it.
     *
     * This is what makes holdsFocus(id) true for contents a tab file rendered:
     * the text box the reviewer is typing into is inside the card's own node,
     * which is the guard that stops a focused card being removed or re-parented.
     * A tab owner that renders its rows somewhere else keeps the rail's model in
     * sync while the rail holds no node, and the guard can never fire.
     *
     * The law holds here too: a node already in the card is left where it is,
     * and nothing is moved into a card that currently holds focus, because
     * re-parenting blurs a focused element in every engine.
     *
     * @returns {object|null} the card handle, or null when there is no such
     *   card, no node, or the move would have blurred the reviewer
     */
    function attachCardNode(id, node) {
      if (!cards[id] || !node) return null;
      var body = cards[id].bodyNode;
      cards[id].attached = cards[id].attached || [];
      if (cards[id].attached.indexOf(node) === -1) cards[id].attached.push(node);
      if (!body) return handleFor(id);
      if (node.parentNode === body) return handleFor(id);
      // Only a node that HOLDS the focus would be blurred by the move. A node
      // that does not (a question block built a moment ago, while the caret is
      // still in the card from the follow-up the reviewer just sent) is added
      // without touching the focused element. Refusing it left the agent's
      // newest question off the card until something rebuilt the card, so the
      // reply box sat under the reviewer's message instead of under the agent's.
      if (holdsFocus(id) && nodeHoldsFocus(node)) return null;
      body.appendChild(node);
      return handleFor(id);
    }

    function nodeHoldsFocus(node) {
      if (!dom) return false;
      var active = dom.shadow.activeElement;
      return !!active && (node === active || (typeof node.contains === "function" && node.contains(active)));
    }

    // Earlier completed rounds belong before the current tab-owned turn.
    function prependCardNode(id, node) {
      if (!cards[id] || !node) return null;
      var card = cards[id];
      card.attachedBefore = card.attachedBefore || [];
      if (card.attachedBefore.indexOf(node) === -1) card.attachedBefore.push(node);
      if (!card.bodyNode) return handleFor(id);
      if (node.parentNode === card.bodyNode && node === card.bodyNode.firstChild) return handleFor(id);
      card.bodyNode.insertBefore(node, card.bodyNode.firstChild);
      return handleFor(id);
    }

    // A continuation composer reads after the current agent response, whose
    // carrier sits outside card__body.
    function attachCardContinuation(id, node) {
      if (!cards[id] || !node) return null;
      var card = cards[id];
      card.attachedContinuation = card.attachedContinuation || [];
      if (card.attachedContinuation.indexOf(node) === -1) card.attachedContinuation.push(node);
      if (card.continuationNode && node.parentNode !== card.continuationNode) card.continuationNode.appendChild(node);
      return handleFor(id);
    }

    function detachCardNode(id, node) {
      if (!cards[id] || !node) return false;
      ["attached", "attachedBefore", "attachedContinuation"].forEach(function (field) {
        cards[id][field] = (cards[id][field] || []).filter(function (each) {
          return each !== node;
        });
      });
      if (node.parentNode) node.parentNode.removeChild(node);
      return true;
    }

    // The element a tab owner fills with that tab's contents.
    function tabBody(tab) {
      if (TABS.indexOf(tab) === -1) throw new Error("tabBody: unknown tab " + String(tab));
      return dom ? dom.panes[tab] : null;
    }

    function removeCard(id) {
      if (!cards[id]) return false;
      // The one guard that matters. A card holding focus is not removed, even
      // when the caller thinks it should be; the caller is told no.
      if (holdsFocus(id)) return false;
      if (stateMenuId === id) closeStateMenu(false);
      if (cards[id].node && cards[id].node.parentNode) {
        cards[id].node.parentNode.removeChild(cards[id].node);
      }
      delete cards[id];
      delete pendingPlacement[id];
      railChanged(false);
      return true;
    }

    /**
     * A tab is finished with its own row for this card. The CARD goes only when
     * nobody else owns it.
     *
     * The card is shared: the Active tab's comment rows, the hand-edit rows
     * (tab_edits.js) and the Done tab all draw inside the same card node, and
     * exactly one pane owns it at a time (paneForItem says which). A tab that removed the card
     * whenever its own row went away deleted a card another tab was still
     * showing. That is how a handled reply vanished: the item folds to handled,
     * its card moves to the Done pane, then closing the still-open comment box
     * re-runs the Active tab's refresh, the handled item is not outstanding
     * any more, and the Active tab dropped the card out from under Done. The
     * reply was still in the store, so a reload brought it back, which is
     * exactly what the reviewer reported ("I got the update but I had to
     * reload").
     *
     * So: remove the card when this tab is still the card's pane, or when the
     * record is gone from the store entirely. Otherwise leave the card standing
     * and let the owning tab keep its contents.
     *
     * @param {string} id item id
     * @param {string} tab the calling tab, one of TABS
     * @returns {boolean} true when the card itself was removed
     */
    function releaseCard(id, tab) {
      if (TABS.indexOf(tab) === -1) throw new Error("releaseCard: unknown tab " + String(tab));
      if (!cards[id]) return false;
      if (cards[id].pane === tab) return removeCard(id);
      if (!itemIsStored(id)) return removeCard(id);
      return false;
    }

    /**
     * Does the store still hold this record?
     *
     * A rail built with no store (the standalone shape, and some tests) cannot
     * ask, and answers yes: keeping a card another pane owns is the safe way to
     * be wrong, because the reviewer can still see it and a stale card is not
     * what anyone reported.
     */
    function itemIsStored(id) {
      if (!store || !reviewId || typeof store.readItem !== "function") return true;
      return !!store.readItem(reviewId, id);
    }

    function setCardState(id, state) {
      if (record.STATES.indexOf(state) === -1) {
        throw new Error("setCardState: unknown state " + String(state));
      }
      if (!cards[id]) return null;
      // HELD IS A DRAWING OF READY, so it survives a caller naming "ready". The
      // Active tab's refresh calls this right after upsertCard for every row,
      // and stamping the raw lifecycle state here undid the held reading
      // upsertCard had just drawn. Nothing repainted it until the agent line
      // next changed, which on a slow machine was not soon.
      cards[id].state = state === record.STATE.READY && isItemHeld(id) ? "held" : state;
      cards[id].item = Object.assign({}, cards[id].item);
      cards[id].item[record.FIELD.STATE] = state;
      cards[id].pane = paneForItem(cards[id].item);
      placeCard(cards[id]);
      paintCard(cards[id]);
      railChanged(false);
      return handleFor(id);
    }

    // failure comes from failures.failure(code, detail). Adding the same code
    // twice replaces the existing badge rather than stacking duplicates.
    /**
     * The RUN_EVENT_REFUSED failure the helper raised for this item, or null.
     *
     * A refused item is never shown as sent: its state chip reads "Not sent",
     * the refusal is drawn as a badge, and the late-card clock does not run on
     * it, because nobody is being slow about work that never arrived.
     */
    function refusalOf(id) {
      if (typeof refusalSource !== "function") return null;
      try {
        var got = refusalSource(id);
        return got && got.code ? got : null;
      } catch (err) {
        return null;
      }
    }

    function setRefusalSource(fn) {
      refusalSource = typeof fn === "function" ? fn : null;
      Object.keys(cards).forEach(function (id) {
        paintCard(cards[id]);
      });
    }

    /** Repaint one card from what it already holds. */
    function refreshCard(id) {
      if (!cards[id]) return null;
      paintCard(cards[id]);
      return handleFor(id);
    }

    function setCardBadge(id, failure) {
      if (!cards[id]) return null;
      if (!failure || !failure.code) throw new TypeError("setCardBadge expects a failure object");
      clearCardBadge(id, failure.code);
      cards[id].badges.push(failure);
      paintCard(cards[id]);
      return handleFor(id);
    }

    function clearCardBadge(id, code) {
      if (!cards[id]) return false;
      var before = cards[id].badges.length;
      cards[id].badges = cards[id].badges.filter(function (b) {
        return b.code !== code;
      });
      var changed = cards[id].badges.length !== before;
      if (changed) paintCard(cards[id]);
      return changed;
    }

    function cardBadges(id) {
      if (!cards[id]) return [];
      var out = cards[id].badges.slice();
      var refused = refusalOf(id);
      if (refused && !out.some(function (b) { return b.code === refused.code; })) out.unshift(refused);
      return out;
    }

    // R34. reply is {status, agent, reason, text, files, at}. The card is where
    // a not-handled item gets answered, so the reply is part of the item and
    // never a toast. The agent's name comes from the reply itself; absent one,
    // the card says "agent", and that is the whole of agent detection (D10).
    function setAgentMessage(id, reply) {
      if (!cards[id]) return null;
      if (!reply) {
        cards[id].agentMessage = null;
        paintCard(cards[id]);
        return handleFor(id);
      }
      cards[id].agentMessage = {
        status: reply.status || null,
        agent: reply.agent || "agent",
        reason: reply.reason || null,
        text: reply.text || null,
        files: reply.files || [],
        at: reply.at || null,
        // A question is the loudest thing on the card. Stated as data so the
        // treatment cannot quietly become a tinted label.
        loud: reply.status === record.REPLY_STATUS.QUESTION
      };
      paintCard(cards[id]);
      return handleFor(id);
    }

    // A passing message. Explicitly not persistent, so nothing important can be
    // routed here by accident: the persistent carriers are badges and chips.
    function setCardNotice(id, text) {
      if (!cards[id]) return null;
      cards[id].notice = text ? String(text) : null;
      paintCard(cards[id]);
      return handleFor(id);
    }

    // Answered from the closed shadow root, which is the only place that can
    // see it. removeCard and placeCard are the callers that matter.
    function holdsFocus(id) {
      if (!dom || !cards[id] || !cards[id].node) return false;
      var active = dom.shadow.activeElement;
      if (!active) return false;
      return cards[id].node === active || cards[id].node.contains(active);
    }

    function focusedCardId() {
      if (!dom) return null;
      var ids = Object.keys(cards);
      for (var i = 0; i < ids.length; i += 1) {
        if (holdsFocus(ids[i])) return ids[i];
      }
      return null;
    }

    // A closed root's activeElement is unreadable from outside, so the rail
    // describes it. Used by 1B's own specs and by anything that has to know
    // whether the reviewer is mid-sentence before it acts.
    function activeElementInfo() {
      if (!dom) return { isCardInput: false, cardId: null, tag: null, selectionStart: null, value: null };
      var active = dom.shadow.activeElement;
      var id = focusedCardId();
      var isInput = !!active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT" || active.isContentEditable);
      return {
        isCardInput: isInput && !!id,
        cardId: id,
        tag: active ? active.tagName : null,
        selectionStart: active && typeof active.selectionStart === "number" ? active.selectionStart : null,
        value: active && typeof active.value === "string" ? active.value : null
      };
    }

    function cardIds() {
      return Object.keys(cards);
    }

    function countFor(tab) {
      return Object.keys(cards).filter(function (id) {
        return cards[id].pane === tab && !isQuietDraft(cards[id].item);
      }).length;
    }

    function countIncomplete() {
      return Object.keys(cards).filter(function (id) {
        if (isQuietDraft(cards[id].item)) return false;
        // Lifecycle, not pane: anything not handled is work for the agent,
        // hand edits as much as comments, until a handled reply lands.
        return cards[id].state !== record.STATE.HANDLED;
      }).length;
    }

    // -------------------------------------------------------------------------
    // The dismissible failure chips (R11)
    // -------------------------------------------------------------------------
    //
    // Chips and their dismissals live in browser storage, not in the DOM, so
    // they survive a remount and a navigation (ranked test 33). DISMISSED STAYS
    // DISMISSED: a code the reviewer waved away does not come back the next
    // time the same thing fails, because a chip that reappears every poll is
    // the reviewer's own dismissal not working. The underlying state is still
    // on the status line, so dismissing hides the chip and never the truth.
    //
    // A STANDING CHIP IS NOT READ BACK. It says how things are now ("Lahe isn't
    // answering"), and what storage holds is how they were on some other page
    // load. Whoever raised it raises it again if it is still true. One left
    // from last week used to greet the reviewer on a page that was working.
    // One this rail already holds stays: that is a remount inside one page.

    function loadChips() {
      if (!store || !reviewId || typeof store.readChips !== "function") return;
      var got = store.readChips(reviewId);
      chips = chips
        .filter(function (chip) { return failuresModule.isStanding(chip.code); })
        .concat((got.chips || []).filter(function (chip) { return !failuresModule.isStanding(chip.code); }));
      dismissed = Object.create(null);
      (got.dismissed || []).forEach(function (code) {
        dismissed[code] = true;
      });
    }

    function saveChips() {
      if (!store || !reviewId || typeof store.writeChips !== "function") return;
      // A chip that survives a remount is the nice half. The chip ON SCREEN is
      // the half that matters, and one of the codes this list carries is
      // STORAGE_QUOTA: the write below is into the very storage that is full, so
      // without this the rail throws while trying to say so and the reviewer
      // sees nothing at all.
      failuresModule.tolerateStorageQuota(function () {
        store.writeChips(reviewId, { chips: chips, dismissed: Object.keys(dismissed) });
      });
    }

    // -------------------------------------------------------------------------
    // What a chip is allowed to offer
    // -------------------------------------------------------------------------
    //
    // Two closed lists, both opt in by failure code, because the generic version
    // (any chip with a detail gets a Copy button) put the wrong control on the
    // wrong failure. They live in src/shared/failures.js, next to the code
    // definitions, so a new code cannot be added without being asked what its
    // chip may offer: failuresModule.chipAction and failuresModule.isCopyable.

    /** A closed "Details" the reviewer can open. Its lines are set by fillDetails. */
    function detailsBlock() {
      var block = el("details", "details");
      block.appendChild(el("summary", "details__label", "Details"));
      return block;
    }

    function fillDetails(block, lines) {
      while (block.children.length > 1) block.removeChild(block.lastChild);
      var said = lines.filter(Boolean);
      said.forEach(function (line) {
        block.appendChild(el("div", "details__line", line));
      });
      block.hidden = said.length === 0;
      return block;
    }

    function renderChips() {
      if (!dom) return;
      dom.chipList.textContent = "";
      chips.forEach(function (chip) {
        var row = el("div", "chip");
        var text = el("div", "chip__text");
        text.appendChild(el("span", null, chip.message || chip.code));
        // A FOLDED code's sentence says all a reviewer needs, so its remedy and
        // its detail (addresses, ids, the error) wait behind Details. Every
        // other chip shows both on their own lines.
        var more = null;
        if (failuresModule.isFolded(chip.code)) {
          more = fillDetails(detailsBlock(), [chip.remedy, chip.detail]);
          more.open = detailsOpen[chip.code] === true;
          more.addEventListener("toggle", function () {
            detailsOpen[chip.code] = more.open;
          });
        } else {
          if (chip.remedy) text.appendChild(el("span", "chip__remedy", chip.remedy));
          if (chip.detail) text.appendChild(el("span", "chip__remedy", chip.detail));
        }
        // The chip's OWN action, for the failures the reviewer fixes here rather
        // than by asking an agent. A second window is the one that matters: the
        // fix is one button, so the chip carries it.
        var action = failuresModule.chipAction(chip.code);
        if (action) {
          var actionBtn = el("button", "chip__action", action.label);
          actionBtn.setAttribute("type", "button");
          actionBtn.addEventListener("click", function () {
            // ONE CLAIM AT A TIME. A double-click posted two takeovers, and the
            // out-of-order answer stored the older session secret, which the
            // next heartbeat presented and the helper refused: the reviewer's
            // own window locked out by pressing its own fix twice. The button
            // says it is working and cannot be pressed again until the claim
            // it started has answered.
            if (actionBtn.disabled) return;
            actionBtn.disabled = true;
            var label = actionBtn.textContent;
            actionBtn.textContent = "Working…";
            var done = function () {
              actionBtn.disabled = false;
              actionBtn.textContent = label;
            };
            var ran = runAction(action.action);
            if (ran && typeof ran.then === "function") ran.then(done, done);
            else done();
          });
          text.appendChild(actionBtn);
        }
        // Copy-for-your-agent is OPT IN, per failure code, and never on a chip
        // that has its own action. It went on every chip with a detail, which
        // put it on the second-window chip and displaced the one button that
        // actually fixes that failure (Ken, live, 2026-08-18). A copy button
        // earns its place only where handing the line to an agent IS the
        // remedy, which is what COPYABLE_CODES lists.
        if (chip.detail && failuresModule.isCopyable(chip.code)) {
          var copy = el("button", "chip__copy", "Copy for your agent");
          copy.addEventListener("click", function () {
            var nav = typeof navigator !== "undefined" ? navigator : null;
            var wrote =
              nav && nav.clipboard && nav.clipboard.writeText
                ? nav.clipboard.writeText(chip.detail)
                : Promise.reject(new Error("no clipboard"));
            wrote.then(
              function () {
                copy.textContent = "Copied";
              },
              function () {
                // No clipboard access: put the text on screen to select.
                if (more) more.open = true;
                copy.textContent = more ? "Select the text below" : "Select the line above";
              }
            );
          });
          text.appendChild(copy);
        }
        if (more) text.appendChild(more);
        row.appendChild(text);
        if (chip.count > 1) row.appendChild(el("span", "chip__count", "×" + chip.count));
        var x = el("button", "chip__x", "×");
        x.setAttribute("aria-label", "Dismiss");
        x.addEventListener("click", function () {
          failuresApi.dismiss(chip.code);
        });
        row.appendChild(x);
        dom.chipList.appendChild(row);
      });
    }

    /**
     * What each chip is OFFERING the reviewer right now: its code, the label on
     * every button it drew (its own action, the copy button, or neither), the
     * words on show, and its Details: open or not, the words in it, and where
     * its label is on screen to be clicked. `details` is null without one.
     *
     * The chips live in a closed shadow root, so a spec cannot reach them with a
     * selector, and "the second-window chip has a Review here button and no Copy
     * button" is exactly the claim that broke live. This is how it is asserted.
     *
     * @returns {Array<{code: string, buttons: Array<string>, shown: string, details: object|null}>}
     */
    function chipControls() {
      if (!dom) return [];
      var out = [];
      var rows = dom.chipList.children;
      for (var i = 0; i < rows.length; i += 1) {
        var buttons = [];
        var found = rows[i].querySelectorAll("button");
        for (var b = 0; b < found.length; b += 1) {
          // The dismiss × is chrome on every chip, never an offer.
          if (found[b].className !== "chip__x") buttons.push(found[b].textContent);
        }
        out.push({
          code: chips[i] ? chips[i].code : null,
          buttons: buttons,
          shown: Array.prototype.filter
            .call(rows[i].querySelectorAll(".chip__text > span"), function (line) { return line.checkVisibility(); })
            .map(function (line) { return line.textContent; })
            .join("\n"),
          details: detailsReading(rows[i].querySelector("details"))
        });
      }
      return out;
    }

    function detailsReading(block) {
      if (!block || block.hidden) return null;
      var label = block.firstChild.getBoundingClientRect();
      return {
        open: block.open,
        text: Array.prototype.slice.call(block.children, 1).map(function (line) { return line.textContent; }).join("\n"),
        rect: { x: label.x, y: label.y, width: label.width, height: label.height }
      };
    }

    var failuresApi = {
      add: function (failure) {
        if (!failure || !failure.code) throw new TypeError("failures.add expects a failure object");
        if (failuresModule.isFolded(failure.code) && failuresModule.isCopyable(failure.code)) setPageRefused(failure);
        if (dismissed[failure.code]) return null;
        var existing = chips.filter(function (f) {
          return f.code === failure.code;
        })[0];
        if (existing) {
          // A standing failure re-raised means "still true", never "again":
          // its chip updates in place and never counts (failures.js STANDING).
          // With nothing new to say it is left alone: a save and a rebuild of
          // the list once a poll would be work for no change on screen.
          if (failure.standing && existing.detail === failure.detail) return existing;
          if (!failure.standing && !existing.standing) {
            existing.count = (existing.count || 1) + 1;
          }
          existing.at = failure.at;
          existing.detail = failure.detail;
          saveChips();
          renderChips();
          return existing;
        }
        var entry = Object.assign({}, failure, { count: 1, dismissed: false });
        chips.push(entry);
        saveChips();
        renderChips();
        return entry;
      },
      dismiss: function (code) {
        var n = chips.length;
        chips = chips.filter(function (f) {
          return f.code !== code;
        });
        dismissed[code] = true;
        saveChips();
        renderChips();
        return chips.length !== n;
      },
      // Remove a chip because its condition ENDED, without the dismissed mark
      // that would suppress the code forever. A window that just took the
      // review over must not keep wearing "another window is reviewing this
      // page", and a page whose helper just answered must not keep wearing "the
      // local helper is not reachable"; the next real failure still gets a chip.
      //
      // With no code, every chip goes. It used to be TWO clear functions in this
      // one object literal, so the no-argument one silently won and clearing one
      // standing chip wiped the whole list.
      //
      // CLEARING NOTHING CHANGES NOTHING. A save is a browser-storage write and
      // a render tears the whole chip list down and rebuilds it, so a caller
      // that clears a code with no chip on it (the sync client does, on every
      // successful poll) was destroying and recreating the OTHER chips' buttons
      // once a second: the "Copy for your agent" button lost its "Copied"
      // confirmation, and a click straddling a rebuild landed on a detached
      // node (review, 2026-08-17).
      clear: function (code) {
        var every = code === undefined || code === null;
        if (pageRefused && (every || pageRefused.code === code)) setPageRefused(null);
        var n = chips.length;
        chips = chips.filter(function (f) {
          return every ? false : f.code !== code;
        });
        if (chips.length === n) return false;
        saveChips();
        renderChips();
        return true;
      },
      isDismissed: function (code) {
        return dismissed[code] === true;
      },
      list: function () {
        return chips.slice();
      },
      count: function () {
        return chips.length;
      }
    };

    // -------------------------------------------------------------------------
    // The rest of the chrome
    // -------------------------------------------------------------------------

    // R12: one line on screen at all times saying what is happening to the
    // reviewer's typing. Takes a STATE, not a sentence.
    function setStatusLine(state) {
      if (state === null || state === undefined) {
        status = null;
        renderStatus();
        return null;
      }
      if (!Object.prototype.hasOwnProperty.call(STATUS_TEXT, state)) {
        throw new Error(
          "setStatusLine: unknown status " + String(state) + "; expected one of " + Object.keys(STATUS_TEXT).join(", ")
        );
      }
      status = state;
      renderStatus();
      return status;
    }

    function getStatusLine() {
      return status;
    }

    function statusText() {
      return status ? STATUS_TEXT[status] : null;
    }

    /**
     * The helper's answer to "is an agent listening?".
     *
     * Takes the whole `agent_liveness` object from `replies.poll`, or null to
     * clear the line. An unknown state clears it too rather than throwing: this
     * comes off the wire, and a rail that breaks on an unfamiliar string is
     * worse than a rail that says nothing about a state it does not know.
     *
     * EVERY DELIVERY REPAINTS. The sync client no longer calls this only when
     * the state string changes, and the line is redrawn from the object each
     * time rather than trusted to be what it already said.
     */
    function setAgentLiveness(liveness) {
      agentLiveness = liveness && typeof liveness === "object" ? liveness : null;
      renderAgent();
      return agentLiveness;
    }

    function getAgentState() {
      return agentLiveness && typeof agentLiveness[AGENT_FIELD.STATE] === "string"
        ? agentLiveness[AGENT_FIELD.STATE]
        : null;
    }

    /** "12m" for a timestamp, or null. The rail's units, not a clock. */
    function agentAge(iso, atMs) {
      if (typeof iso !== "string" || !iso) return null;
      var then = Date.parse(iso);
      if (Number.isNaN(then)) return null;
      var seconds = Math.max(0, Math.round(((typeof atMs === "number" ? atMs : now()) - then) / 1000));
      if (seconds < 60) return seconds + "s";
      if (seconds < 3600) return Math.round(seconds / 60) + "m";
      if (seconds < 86400) return Math.round(seconds / 3600) + "h";
      return Math.round(seconds / 86400) + "d";
    }

    /** Milliseconds since a timestamp on the liveness object, or null. */
    function sinceMs(field, atMs) {
      var iso = agentLiveness ? agentLiveness[field] : null;
      if (typeof iso !== "string" || !iso) return null;
      var then = Date.parse(iso);
      if (Number.isNaN(then)) return null;
      return Math.max(0, (typeof atMs === "number" ? atMs : now()) - then);
    }

    /**
     * The agent half of the status line: a quiet indicator most of the time, and
     * one escalation when the reviewer's feedback has gone unanswered.
     *
     * THE QUIET HALF is a convenience, and it is deliberately two words with no
     * verb in them. A reviewer looks at it twice: when they start ("will my
     * comments actually reach the agent?") and when they come back from a break
     * ("did anything die while I was away?"). Both are the same question, is the
     * chain intact, so it gets a glanceable answer and nothing more. Everything
     * else the tool knows about the connection is in the hover text.
     *
     * THE ESCALATION is the part that matters, and its job is to hand the
     * reviewer a way OUT rather than to diagnose anything. Feedback that has sat
     * unanswered past QUIET_MS gets: what has happened (nothing), how long, and
     * the export path right there beside it, because the reviewer's real problem
     * at that moment is getting their work to an agent some other way.
     *
     * THE NUMBER IS COMPUTED HERE, on every paint, from the timestamp. The
     * helper repeats an unchanged payload for as long as nothing changes, so a
     * number baked in by the helper would sit there saying 1m an hour later.
     */
    function agentLine() {
      var state = getAgentState();
      var waitedMs = sinceMs(AGENT_FIELD.OLDEST_UNANSWERED_AT);
      // Speaking: something the reviewer submitted has gone unanswered long
      // enough to be worth saying. A state we do not recognise never speaks: it
      // comes off the wire, and a rail that invents a sentence for an unfamiliar
      // string is worse than a rail that stays quiet.
      var speaking =
        !!state &&
        Object.prototype.hasOwnProperty.call(AGENT_TEXT, state) &&
        waitedMs !== null &&
        waitedMs >= AGENT_QUIET_MS;
      if (speaking) {
        return {
          state: state,
          text: fillAge(AGENT_TEXT[state], waitedMs),
          // LOUD IS THE WAIT'S DOING, and only where the wait means something is
          // wrong. An agent that is mid-task stays calm however long the queue
          // behind it has grown, because the wait is explained. Nothing coming
          // back for ten minutes is not, and neither is nobody having picked it
          // up: a file tail can be armed all afternoon over an agent that
          // stopped reading, so no amount of listening buys quiet here.
          loud: agentOverdue(state, waitedMs),
          speaking: true,
          waitedMs: waitedMs
        };
      }
      // Quiet: the connection, in two words, or nothing at all when the machine
      // cannot be asked. A shrug is not a status.
      var listening = agentLiveness ? agentLiveness[AGENT_FIELD.LISTENING] : null;
      if (listening !== true && listening !== false) return null;
      return {
        state: listening ? "connected" : "absent",
        text: listening ? AGENT_CONNECTION.connected : AGENT_CONNECTION.absent,
        loud: false,
        speaking: false,
        waitedMs: waitedMs
      };
    }

    /**
     * The hover text: everything the tool actually knows about the connection.
     *
     * Assembled rather than picked, so a reviewer who is curious or worried gets
     * the whole picture in one place while the line itself stays short. The
     * order is the order someone would ask: is the helper there, is an agent on
     * this, when did it last say anything, how long has my thing been sitting,
     * and where is my work.
     */
    function statusTitle(line) {
      var parts = [];
      parts.push(status === STATUS.STORED ? AGENT_DETAIL.helper_up : AGENT_DETAIL.helper_down);
      if (status === STATUS.STORED) {
        var listening = agentLiveness ? agentLiveness[AGENT_FIELD.LISTENING] : null;
        if (listening === true) parts.push(AGENT_DETAIL.agent_connected);
        else if (listening === false) parts.push(AGENT_DETAIL.agent_absent);
        else parts.push(AGENT_DETAIL.agent_unknown);
        var agentName = sessionName();
        if (agentName) parts.push(fillName(AGENT_DETAIL.agent_named, agentName));

        var repliedMs = sinceMs(AGENT_FIELD.LAST_REPLY_AT);
        parts.push(
          repliedMs === null
            ? AGENT_DETAIL.never_replied
            : AGENT_DETAIL.replied.replace("{reply}", ageLabel(repliedMs))
        );

        var waitedMs = sinceMs(AGENT_FIELD.OLDEST_UNANSWERED_AT);
        if (waitedMs !== null) parts.push(fillAge(AGENT_DETAIL.waiting, waitedMs));
      }
      parts.push(AGENT_DETAIL.stored);
      if (line && line.speaking) parts.push(AGENT_DETAIL.save);
      return parts.join(" ");
    }

    /** "40s", "6m", "2h". The rail's units, not a clock. */
    function ageLabel(ms) {
      var seconds = Math.max(0, Math.round(ms / 1000));
      if (seconds < 60) return seconds + "s";
      if (seconds < 3600) return Math.round(seconds / 60) + "m";
      if (seconds < 86400) return Math.round(seconds / 3600) + "h";
      return Math.round(seconds / 86400) + "d";
    }

    function fillAge(template, ms) {
      return String(template).replace("{age}", ageLabel(ms));
    }

    /** The dot's first line: DOT_WORDS for the agent state, else the storage word. */
    function dotHeadline(line) {
      if (line && line.status === STATUS.KEPT_LOCALLY) {
        return pageRefused ? pageRefused.message + " " + DOT_COPY_HINT : DOT_WORDS.helper_down;
      }
      var words = line && line.agentState ? DOT_WORDS[line.agentState] : null;
      if (!words) return line ? line.text : "";
      return words.indexOf("{age}") === -1 ? words : fillAge(words, line.agedMs || 0);
    }

    // "Message copied to clipboard:" and the message's first words, so the
    // reviewer sees what they are about to paste.
    function copiedNote(text) {
      var words = String(text || "").replace(/\s+/g, " ").trim();
      var start = words.length > 70 ? words.slice(0, 70).replace(/\s+\S*$/, "") + "..." : words;
      return "Message copied to clipboard: " + start;
    }

    // After a click copies the hand-off message, the tip says so until the
    // pointer leaves the dot.
    var dotCopyNote = null;
    function copyFromDot() {
      if (!dom || dom.statusDotWrap.getAttribute("data-lahe-copy") !== "true") return null;
      var copying =
        status === STATUS.KEPT_LOCALLY
          ? copyText((pageRefused && pageRefused.detail) || HELPER_RESTART_MESSAGE)
          : copyHandoff();
      return copying.then(function (result) {
        dotCopyNote = result.ok ? copiedNote(result.text) : AGENT_PROMINENT.COPY_FAILED;
        if (dom) dom.statusDotWrap.setAttribute("data-lahe-tip", dotCopyNote);
        return result;
      });
    }

    // -------------------------------------------------------------------------
    // Making an overdue wait prominent
    // -------------------------------------------------------------------------
    //
    // Ken, 2026-09-16: "active boxes should change color if they haven't been
    // picked up after a certain amount of time. something with more prominence
    // should tell you to go check your agent or assign a new one to this doc."
    //
    // Two surfaces, and neither has a rule of its own. The banner shows exactly
    // while the footer line is loud. A card is late when it is itself waiting
    // (ready, no reply) and ITS OWN wait passes agentOverdue under the review's
    // current state. A reply lands on the item, so the card goes back at once.

    /**
     * A name, filled in literally. A function replacer, because a string one
     * reads $& and $' in the name as patterns and mangles it.
     */
    function fillName(template, name) {
      return String(template).replace("{name}", function () {
        return name;
      });
    }

    /** Is this card late, and how long has it waited? Works with no document. */
    function cardWaitFor(card, agentState) {
      var item = card && card.item;
      var none = { overdue: false, waitedMs: null, text: "" };
      if (!item || status !== STATUS.STORED || !record.isUnansweredReady(item)) return none;
      // Refused by the helper: the agent has not seen it, so no clock runs.
      if (refusalOf(item[record.FIELD.ID])) return none;
      // AN ANSWER THE PAGE DID NOT BEAR OUT IS STILL AN ANSWER. An item the
      // handled check held open counts as unanswered above, because it belongs
      // on the agent's drain list. It must not also run this clock: the card
      // would go amber, then loud, and offer to hand the work to another agent,
      // on a card that says in the line below that the agent reported it done.
      // That contradiction is the thing this whole change exists to remove.
      // Nobody is being slow here; the answer arrived and did not land.
      if (item[record.FIELD.HANDLED_NOT_ON_PAGE] === true) return none;
      // R4: a held item never turns amber. This clock is computed off the
      // item's OWN local timestamp, not off anything the helper has said, so
      // an item that has never reached the helper would otherwise start
      // counting anyway. isItemHeld is the one thing standing between "the
      // helper has never heard of this" and a client clock that does not know
      // that.
      if (isItemHeld(item[record.FIELD.ID])) return none;
      var at = item[record.FIELD.UPDATED_AT] || item[record.FIELD.CREATED_AT] || null;
      var then = typeof at === "string" ? Date.parse(at) : NaN;
      if (Number.isNaN(then)) return none;
      var waitedMs = Math.max(0, now() - then);
      var state = agentState === undefined ? getAgentState() : agentState;
      if (!agentOverdue(state, waitedMs)) return { overdue: false, waitedMs: waitedMs, text: "" };
      return { overdue: true, waitedMs: waitedMs, text: fillAge(AGENT_PROMINENT.CARD, waitedMs) };
    }

    function cardWait(id) {
      return cardWaitFor(cards[id]);
    }

    function paintCardWait(card, agentState) {
      if (!dom || !card || !card.node || !card.parts) return;
      var wait = cardWaitFor(card, agentState);
      if (wait.overdue) card.node.setAttribute(CARD_LATE_ATTR, "true");
      else card.node.removeAttribute(CARD_LATE_ATTR);
      card.parts.wait.textContent = wait.text;
      var sentAt = card.parts.time.getAttribute("title");
      if (wait.overdue && sentAt) card.parts.wait.setAttribute("title", sentAt);
      else card.parts.wait.removeAttribute("title");
    }

    /** What the banner says, and whether it is up. Works with no document. */
    function waitBanner(line) {
      var current = line || statusLine();
      var sessionId = agentLiveness ? agentLiveness[AGENT_FIELD.SESSION_ID] : null;
      // A name read off a page's title is shown on the rail but never put in the
      // hand-off message: that text is a new agent's first prompt.
      var name = agentLiveness && agentLiveness[AGENT_FIELD.NAME_FROM_PAGE] === true ? null : sessionName();
      var message = protocol.handoffMessage({
        from: "rail",
        sessionId: typeof sessionId === "string" ? sessionId : null,
        name: name,
        stateDirFlagNeeded: !!(agentLiveness && agentLiveness[AGENT_FIELD.STATE_DIR_FLAG] === true)
      });
      var shown = !!current.loud;
      var state = shown ? current.agentState : null;
      var template =
        state && AGENT_PROMINENT.BANNER[state] ? AGENT_PROMINENT.BANNER[state] : AGENT_PROMINENT.BANNER.waiting;
      return {
        shown: shown,
        state: state,
        text: shown ? fillAge(template, current.agedMs || 0) : "",
        check: name ? fillName(AGENT_PROMINENT.CHECK_NAMED, name) : AGENT_PROMINENT.CHECK,
        agedMs: current.agedMs || 0,
        name: name,
        button: AGENT_PROMINENT.HANDOFF_BUTTON,
        message: message
      };
    }

    /** The human's name for the owning session, off the wire, or null. */
    function sessionName() {
      var value = agentLiveness ? agentLiveness[AGENT_FIELD.NAME] : null;
      return typeof value === "string" && value.trim() ? value.trim() : null;
    }

    /**
     * The collapsed pill, on the same rule. Late exactly while the banner is up,
     * showing the wait, with the banner's sentence as its hover text. Works with
     * no document.
     */
    function pillWait(banner) {
      var b = banner || waitBanner();
      if (!b.shown) return { late: false, text: "", title: PILL_TITLE };
      return {
        late: true,
        text: ageLabel(b.agedMs),
        title: b.text + " " + b.check + " " + PILL_TITLE
      };
    }

    /**
     * ONE NOTICE PER CROSSING.
     *
     * Raised only when the banner goes from not shown to shown, so answering
     * the oldest late item while another is still late raises nothing: the
     * banner never left. The key is the review, the oldest waiting item the
     * helper names, and that item's wait-start, so a follow-up that puts the
     * same item back into waiting is a new wait with a new notice. Keys already
     * raised are kept in sessionStorage, so a reload, a remount or the next page
     * of a folder review does not raise the same one again. Without storage the
     * toast system's own memory still stops repeats within this page.
     */
    function raiseOverdueToast(banner) {
      // Not while presenting, and the crossing is not counted either: the
      // notice would be spent on nobody. The first repaint after the talk
      // raises it.
      if (presenting) return null;
      var was = overdueShown;
      overdueShown = banner.shown;
      if (!banner.shown || was) return null;
      var itemId = agentLiveness ? agentLiveness[AGENT_FIELD.OLDEST_ITEM] : null;
      var waitStart = agentLiveness ? agentLiveness[AGENT_FIELD.OLDEST_UNANSWERED_AT] : null;
      if (typeof itemId !== "string" || !itemId || typeof waitStart !== "string" || !waitStart) return null;
      var key = "overdue:" + String(reviewId || "") + ":" + itemId + ":" + waitStart;
      if (overdueSeen(key)) return null;
      rememberOverdue(key);
      var check = banner.name
        ? fillName(AGENT_PROMINENT.TOAST_CHECK_NAMED, banner.name)
        : AGENT_PROMINENT.TOAST_CHECK;
      return showToast({
        key: key,
        label: AGENT_PROMINENT.TOAST_LABEL,
        text: banner.text + " " + check + " " + AGENT_PROMINENT.TOAST_OPEN,
        onOpen: function () {
          collapse(false);
        }
      });
    }

    var OVERDUE_SEEN_PREFIX = "lahe:overdue-notices:";
    var OVERDUE_SEEN_MAX = 50;

    function overdueStorage() {
      if (sessionStorageOverride) return sessionStorageOverride;
      try {
        var view = doc && doc.defaultView;
        return view && view.sessionStorage ? view.sessionStorage : null;
      } catch (err) {
        return null;
      }
    }

    function overdueSeenList() {
      try {
        var storage = overdueStorage();
        if (!storage) return [];
        var parsed = JSON.parse(storage.getItem(OVERDUE_SEEN_PREFIX + String(reviewId || "")) || "[]");
        return Array.isArray(parsed) ? parsed : [];
      } catch (err) {
        return [];
      }
    }

    function overdueSeen(key) {
      return overdueSeenList().indexOf(key) !== -1;
    }

    function rememberOverdue(key) {
      try {
        var storage = overdueStorage();
        if (!storage) return false;
        var list = overdueSeenList().concat([key]).slice(-OVERDUE_SEEN_MAX);
        storage.setItem(OVERDUE_SEEN_PREFIX + String(reviewId || ""), JSON.stringify(list));
        return true;
      } catch (err) {
        return false;
      }
    }

    /** Self-report for the closed root: what the pill renders. */
    function pillWaitInfo() {
      if (!dom || !dom.pill) return { present: false };
      var view = dom.pill.ownerDocument ? dom.pill.ownerDocument.defaultView : null;
      var computed = view ? view.getComputedStyle(dom.pill) : null;
      var waitComputed = view ? view.getComputedStyle(dom.pillWait) : null;
      var box = dom.pill.getBoundingClientRect();
      return {
        present: true,
        visible: !!computed && computed.display !== "none",
        late: dom.pill.getAttribute("data-lahe-late") === "true",
        held: dom.pill.getAttribute("data-lahe-held") === "true",
        waitText: dom.pillWait.textContent || "",
        waitVisible: !!waitComputed && waitComputed.display !== "none",
        border: computed ? computed.borderTopColor : null,
        title: dom.pill.title || "",
        box: { x: box.left, y: box.top, width: box.width, height: box.height }
      };
    }

    /** Self-report for the closed root: what the Hold toggle renders. */
    function holdInfo() {
      if (!dom || !dom.holdBtn) return { present: false };
      var view = dom.holdBtn.ownerDocument ? dom.holdBtn.ownerDocument.defaultView : null;
      var computed = view ? view.getComputedStyle(dom.holdBtn) : null;
      return {
        present: true,
        visible: !!computed && computed.display !== "none",
        pressed: dom.holdBtn.getAttribute("aria-pressed") === "true",
        label: dom.holdBtn.getAttribute("aria-label") || "",
        countText: dom.holdCount.textContent || "",
        countLive: dom.holdCount.getAttribute("aria-live") || ""
      };
    }

    function renderWaitBanner(banner) {
      if (!dom || !dom.late) return;
      dom.late.setAttribute("data-shown", banner.shown ? "true" : "");
      dom.lateTitle.textContent = banner.text;
      // textContent, never innerHTML: the agent's name is display text.
      dom.lateCheck.textContent = banner.check;
      if (!banner.shown) {
        handoffNote = "";
        handoffFailed = false;
      }
      dom.lateNote.textContent = handoffNote;
      dom.lateMessage.textContent = banner.message;
      dom.lateMessage.setAttribute("data-shown", handoffFailed ? "true" : "");
    }

    /** Put text on the clipboard; the same no-false-success rule as copyHandoff. */
    function copyText(text) {
      var target = clipboardTarget();
      var write =
        target && typeof target.writeText === "function"
          ? Promise.resolve().then(function () {
              return target.writeText(text);
            })
          : Promise.reject(new Error("this browser gave the page no clipboard to write to"));
      return write.then(
        function () {
          return { ok: true, text: text };
        },
        function (error) {
          return { ok: false, text: text, error: String((error && error.message) || error) };
        }
      );
    }

    function clipboardTarget() {
      if (clipboardOverride) return clipboardOverride;
      var view = doc && doc.defaultView;
      if (view && view.navigator && view.navigator.clipboard) return view.navigator.clipboard;
      return null;
    }

    /**
     * Copy the handoff message. No false success: a clipboard that refused
     * says so on the banner and shows the message to copy by hand.
     *
     * @returns {Promise<{ok: boolean, text: string, error?: string}>}
     */
    function copyHandoff() {
      var text = waitBanner().message;
      var target = clipboardTarget();
      var write =
        target && typeof target.writeText === "function"
          ? Promise.resolve().then(function () {
              return target.writeText(text);
            })
          : Promise.reject(new Error("this browser gave the page no clipboard to write to"));
      return write.then(
        function () {
          handoffNote = AGENT_PROMINENT.COPIED;
          handoffFailed = false;
          renderStatus();
          return { ok: true, text: text };
        },
        function (error) {
          handoffNote = AGENT_PROMINENT.COPY_FAILED;
          handoffFailed = true;
          renderStatus();
          return { ok: false, text: text, error: String((error && error.message) || error) };
        }
      );
    }

    /** Self-report for the closed root: what the banner renders, and where. */
    function waitBannerInfo() {
      if (!dom || !dom.late) return { present: false };
      var view = dom.late.ownerDocument ? dom.late.ownerDocument.defaultView : null;
      var computed = view ? view.getComputedStyle(dom.late) : null;
      var railBox = dom.rail.getBoundingClientRect();
      var box = dom.late.getBoundingClientRect();
      var tabsNode = dom.rail.querySelector(".tabs");
      var tabsBox = tabsNode ? tabsNode.getBoundingClientRect() : null;
      return {
        present: true,
        visible: !!computed && computed.display !== "none",
        text: dom.lateTitle.textContent || "",
        check: dom.lateCheck.textContent || "",
        // Elements inside the check line. A name is text, so this stays 0 even
        // for a name written as markup.
        checkElements: dom.lateCheck.children.length,
        buttonText: dom.lateBtn.textContent || "",
        note: dom.lateNote.textContent || "",
        background: computed ? computed.backgroundColor : null,
        messageVisible: dom.lateMessage.getAttribute("data-shown") === "true",
        // Where the button is, so a test can press it like a person would.
        button: (function () {
          var b = dom.lateBtn.getBoundingClientRect();
          return { x: b.left, y: b.top, width: b.width, height: b.height };
        })(),
        railBox: { x: railBox.left, y: railBox.top, width: railBox.width, height: railBox.height },
        topInRail: box.top - railBox.top,
        aboveTabs: !!tabsBox && box.bottom <= tabsBox.top + 0.5
      };
    }

    /** Self-report for the closed root: whether a card is drawn late. */
    function cardWaitInfo(id) {
      var card = cards[id];
      if (!dom || !card || !card.node) return { present: false };
      var view = card.node.ownerDocument ? card.node.ownerDocument.defaultView : null;
      var computed = view ? view.getComputedStyle(card.node) : null;
      var waitComputed = view ? view.getComputedStyle(card.parts.wait) : null;
      return {
        present: true,
        late: card.node.getAttribute(CARD_LATE_ATTR) === "true",
        background: computed ? computed.backgroundColor : null,
        border: computed ? computed.borderTopColor : null,
        waitText: card.parts.wait.textContent || "",
        waitVisible: !!waitComputed && waitComputed.display !== "none"
      };
    }

    /**
     * ONE LINE, and this is where the two halves become it.
     *
     * Storage first, because a reviewer whose work is not stored yet does not
     * need to hear about agents: nothing has reached one. Then the agent half,
     * which is only ever added to "Stored", because that is the only state in
     * which an agent could have had the work at all.
     */
    function statusLine() {
      var storage = status ? STATUS_SHORT[status] : "Kept in this browser";
      // The agent half only rides a line that says the work IS stored. A
      // reviewer whose work has not reached the helper does not need to hear
      // about agents: nothing has reached one.
      var agent = status === STATUS.STORED ? agentLine() : null;
      return {
        status: status,
        agentState: agent ? agent.state : null,
        text: agent ? storage + " · " + agent.text : storage,
        title: statusTitle(agent),
        loud: !!(agent && agent.loud),
        speaking: !!(agent && agent.speaking),
        agedMs: agent ? agent.waitedMs : null
      };
    }

    function renderAgent() {
      armAgentAgeTick();
      renderStatus();
    }

    /**
     * The one timer this file owns, and it runs only while it has to.
     *
     * The helper sends the same payload for as long as nothing changes, so
     * "nothing back yet, 1m" would sit there saying 1m an hour later. This
     * re-reads the clock.
     *
     * It is armed by THERE BEING AN ELAPSED TIME ON THE LINE, in any state. That
     * is what lets a calm line go loud on its own, and what lets a quiet one
     * start speaking: an item that crosses two minutes has to start saying so,
     * and one that crosses ten has to go loud, without one further word from the
     * helper. A line with no clock in it, and an unmounted rail, hold no timer.
     */
    function armAgentAgeTick() {
      var needed = mounted && waitingSoon();
      if (needed === !!agentAgeTimer) return agentAgeTimer;
      if (!needed) {
        if (timers) timers.clearInterval(agentAgeTimer);
        agentAgeTimer = null;
        return null;
      }
      if (!timers) return null;
      agentAgeTimer = timers.setInterval(function () {
        renderStatus();
        armAgentAgeTick();
      }, AGENT_AGE_TICK_MS);
      return agentAgeTimer;
    }

    /**
     * Is there an unanswered item whose age the line is counting?
     *
     * The timer has to be running BEFORE the line has anything to say, or the
     * moment a wait crosses the threshold would arrive with nothing to notice it
     * and the line would sit on the quiet indicator until the helper next
     * changed its mind. A rail with nothing waiting, and an unmounted rail, hold
     * no timer at all.
     */
    function waitingSoon() {
      var state = getAgentState();
      if (!state || !Object.prototype.hasOwnProperty.call(AGENT_TEXT, state)) return false;
      return sinceMs(AGENT_FIELD.OLDEST_UNANSWERED_AT) !== null;
    }

    /**
     * How many status rows the FOOTER actually paints.
     *
     * The shadow root is closed, so this is the only way a test can hold the
     * footer to ONE line. It counts role="status" rows, which is also what a
     * screen reader announces: two of them was two announcements that could
     * disagree with each other. Scoped to the footer, because a card's own
     * notice is a status too and is nobody's contradiction.
     */
    function statusRowCount() {
      if (!dom || !dom.foot) return 0;
      return dom.foot.querySelectorAll('[role="status"]').length;
    }

    /**
     * Self-report for the closed root: what the one status line actually renders.
     *
     * The shadow root is closed, so a browser test cannot query it. It reads
     * COMPUTED style rather than the attribute, because "the state is set" was
     * true the whole time the row could have been display:none, and the whole
     * point of the line is that a reviewer sees it.
     */
    function statusLineInfo() {
      if (!dom) return { present: false };
      var view = dom.statusRow.ownerDocument ? dom.statusRow.ownerDocument.defaultView : null;
      var computed = view ? view.getComputedStyle(dom.statusRow) : null;
      var dotComputed = view ? view.getComputedStyle(dom.statusDot) : null;
      // What a reviewer sees is the head's dot; the row is screen-reader text.
      return {
        present: true,
        status: dom.statusRow.getAttribute("data-status") || "",
        agentState: dom.statusRow.getAttribute("data-agent") || "",
        loud: dom.statusRow.getAttribute("data-loud") === "true",
        text: dom.statusText.textContent || "",
        title: dom.statusRow.title || "",
        display: dotComputed ? dotComputed.display : null,
        visible: !!dotComputed && dotComputed.display !== "none",
        weight: computed ? computed.fontWeight : null,
        dotColor: dotComputed ? dotComputed.backgroundColor : null,
        dotTip: dom.statusDotWrap.getAttribute("data-lahe-tip") || "",
        dotCopies: dom.statusDotWrap.getAttribute("data-lahe-copy") === "true",
        dotRect: (function () {
          var r = dom.statusDotWrap.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        })()
      };
    }

    // The one case nothing can refuse (D5): two windows, separate storage, no
    // helper. It is said here rather than claimed as covered anywhere.
    function setLimitNote(text) {
      limitText = text || null;
      renderStatus();
      return limitText;
    }

    // D5's refusal panel and its "Review here instead" button (finding 12). The
    // click is wired through onAction("takeover"), the same seam Copy and Export
    // use, so boot owns what the button actually does.
    function showRefusal(info) {
      var i = info || {};
      // Remembered before the dom check on purpose: a refusal that arrives
      // before mount (or between remounts) is re-applied by mount, not lost.
      refusalInfo = { reason: i.reason || null, refusedBy: i.refusedBy || null };
      if (!dom) return false;
      // Two refusals, two sentences. An older helper is not another window, and
      // its reason is the whole message, so that one stays on show.
      var older = refusalInfo.refusedBy === "contract";
      dom.refusalWords.textContent = older
        ? "This page is read-only"
        : failuresModule.describe("SECOND_WINDOW_REFUSED").message;
      dom.refusalReason.textContent = older ? i.reason || "" : "";
      dom.refusalReason.hidden = !older;
      fillDetails(dom.refusalMore, older ? [] : [i.reason]);
      // Opened for the reviewer only when they pressed the button and it did
      // not work: then the reason is the answer to what they just did.
      if (i.tried) dom.refusalMore.open = true;
      dom.refusalBtn.disabled = false;
      dom.refusalBtn.textContent = "Review here instead";
      // Taking the review over cannot fix an older helper: the refusal is about
      // the helper's version, not another window holding the review. The button
      // would only promise something it cannot do.
      dom.refusalBtn.hidden = older;
      dom.refusal.setAttribute("data-shown", "true");
      // A refusal behind the collapsed pill is invisible, and a reviewer who
      // cannot type and is told nothing reads it as "broken" (Ken hit exactly
      // this on first real use). Expanding is safe here: a refused window is
      // read-only, so there is no focused card for the expand to disturb.
      setCollapsed(false, false);
      return true;
    }

    // THE REVIEWER CLOSED THE PANEL, but the window is still refused. The
    // reason is kept so a nudge (a click in a locked box) can bring the panel
    // back with the same words. Only the real way out (hideRefusal, on the
    // takeover or on the other window letting go) forgets the refusal.
    var dismissedRefusal = null;

    function dismissRefusal() {
      var kept = refusalInfo;
      var out = hideRefusal();
      dismissedRefusal = kept;
      return out;
    }

    /**
     * The answer to a click, focus or keypress on something a read-only window
     * cannot do: the panel is shown again if it was dismissed, the rail opens,
     * the panel scrolls into view and its button pulses. Nothing happens in a
     * window that is not refused, so every caller can call it without asking.
     *
     * @returns {boolean} whether this window was refused and the panel was nudged
     */
    function nudgeRefusal() {
      var info = refusalInfo || dismissedRefusal;
      if (!info) return false;
      if (!refusalInfo) showRefusal(info);
      else setCollapsed(false, false);
      if (!dom) return true;
      if (typeof dom.refusal.scrollIntoView === "function") {
        try {
          dom.refusal.scrollIntoView({ block: "nearest" });
        } catch (err) {
          // An old engine without the options form; the panel is already open.
        }
      }
      // Restart the animation on a repeated nudge: taking the attribute off
      // and putting it back in the same frame does not restart it, so the
      // attribute goes back on in the next frame.
      dom.refusal.removeAttribute("data-nudge");
      var raf = typeof requestAnimationFrame === "function"
        ? requestAnimationFrame
        : function (fn) { fn(); };
      raf(function () {
        if (!dom) return;
        dom.refusal.setAttribute("data-nudge", "true");
      });
      clearTimeout(nudgeTimer);
      nudgeTimer = setTimeout(function () {
        if (dom) dom.refusal.removeAttribute("data-nudge");
      }, NUDGE_MS);
      return true;
    }
    var nudgeTimer = null;
    var NUDGE_MS = 950;

    function hideRefusal() {
      refusalInfo = null;
      dismissedRefusal = null;
      if (!dom) return false;
      // The button that was just pressed still has focus, and a browser takes
      // focus off a hidden control only at its next drawing. Until then every
      // key counts as the rail's own, so Cmd-Shift-C on words the reviewer had
      // selected was dropped.
      var active = dom.shadow.activeElement;
      if (active && dom.refusal.contains(active)) active.blur();
      dom.refusal.removeAttribute("data-shown");
      dom.refusalMore.open = false;
      // Reset the button out of its "Moving the review here…" pending state,
      // so the next refusal (or a probe) never meets a stuck disabled button.
      dom.refusalBtn.disabled = false;
      dom.refusalBtn.hidden = false;
      dom.refusalBtn.textContent = "Review here instead";
      // Put the rail back where the reviewer chose to keep it. If they changed
      // that choice while the refusal was visible, preferredCollapsed already
      // carries the newer answer.
      setCollapsed(preferredCollapsed, false);
      return true;
    }

    // While the takeover request is in flight, the button says so and cannot be
    // pressed twice.
    function markRefusalPending() {
      if (!dom) return false;
      dom.refusalBtn.disabled = true;
      dom.refusalBtn.textContent = "Moving the review here…";
      return true;
    }

    function refusalShown() {
      return !!(dom && dom.refusal.getAttribute("data-shown") === "true");
    }

    // Self-report for the closed root: the missing-pandoc line, its words and
    // whether it is really on screen.
    function renderNoteInfo() {
      if (!dom || !dom.renderNote) return { present: false };
      var rect = dom.renderNote.getBoundingClientRect();
      return {
        present: true,
        text: dom.renderNote.textContent,
        visible: !dom.renderNote.hidden && rect.width > 0 && rect.height > 0
      };
    }

    // Self-report for the closed root: is the Review-here button really on
    // screen, pressable, and labeled? The panel showing while its button is
    // missing was a real failure mode (a chip told the reviewer to press a
    // button that did not exist), so tests and probes ask for the geometry,
    // not just the flag.
    /** Self-report for the closed root: the refusal panel's words, and its Details. */
    function refusalWordsInfo() {
      if (!dom || !refusalShown()) return null;
      return {
        title: dom.refusalWords.textContent,
        reason: dom.refusalReason.hidden ? "" : dom.refusalReason.textContent,
        details: detailsReading(dom.refusalMore)
      };
    }

    function refusalButtonInfo() {
      if (!dom || !dom.refusalBtn) return { present: false };
      var rect = dom.refusalBtn.getBoundingClientRect();
      return {
        present: true,
        label: dom.refusalBtn.textContent,
        disabled: !!dom.refusalBtn.disabled,
        visible: refusalShown() && rect.width > 0 && rect.height > 0,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      };
    }

    // -------------------------------------------------------------------------
    // End review (D10): ask, then hand the click on
    // -------------------------------------------------------------------------
    //
    // The rail owns the asking and the words; what ending DOES is boot's, wired
    // through the same runAction seam Copy, Export and the takeover use. The
    // panel's confirm button follows the failure chip's rule: an action that
    // returns a promise disables its own control and says it is working, so a
    // double press cannot post twice.

    function askEndReview() {
      if (endRunning) return null;
      return runAction("end");
    }

    /**
     * Ask before ending, and stay up while the ending runs.
     *
     * @param {{unanswered?: number, drafts?: number, run?: function(): Promise}} options
     *   `run` is the work: it resolves to {ok, message}. The panel disables its
     *   own buttons while it runs and then paints the message, so the reviewer
     *   never watches a control they pressed do nothing.
     * @returns {Promise<{confirmed: boolean, result: ?object}>}
     */
    function promptEndReview(options) {
      var o = options || {};
      if (!dom || !dom.endPanel) return Promise.resolve({ confirmed: false, result: null });
      if (endPrompt) return endPrompt;

      dom.endTitle.textContent = END_REVIEW.TITLE;
      dom.endWhat.textContent = unfinishedSentence({ unanswered: o.unanswered || 0, drafts: o.drafts || 0 });
      dom.endKept.textContent = END_REVIEW.KEPT;
      dom.endGo.textContent = END_REVIEW.CONFIRM;
      dom.endGo.hidden = false;
      dom.endGo.disabled = false;
      dom.endNo.textContent = END_REVIEW.CANCEL;
      dom.endNo.disabled = false;
      dom.endPanel.setAttribute("data-shown", "true");
      // A question behind the collapsed pill is a question nobody answers.
      setCollapsed(false, false);
      // The keyboard lands on the way BACK, not on the door: this panel is a
      // pause, and a confirm button under a stray Enter is not a pause.
      dom.endNo.focus();

      endRun = typeof o.run === "function" ? o.run : null;
      endPrompt = new Promise(function (resolve) {
        endResolve = resolve;
      });
      return endPrompt;
    }

    function settleEndPrompt(answer) {
      var resolve = endResolve;
      endPrompt = null;
      endResolve = null;
      if (resolve) resolve(answer);
    }

    function cancelEndReview() {
      if (endRunning) return false;
      hideEndPanel();
      settleEndPrompt({ confirmed: false, result: null });
      return true;
    }

    function hideEndPanel() {
      if (!dom || !dom.endPanel) return false;
      dom.endPanel.setAttribute("data-shown", "false");
      setCollapsed(preferredCollapsed, false);
      return true;
    }

    function confirmEndReview(run) {
      if (!dom || endRunning) return null;
      endRunning = true;
      dom.endGo.disabled = true;
      dom.endNo.disabled = true;
      dom.endGo.textContent = END_REVIEW.WORKING;
      var ran = typeof run === "function" ? run() : null;
      var settled = ran && typeof ran.then === "function" ? ran : Promise.resolve(ran || { ok: true, message: END_REVIEW.ENDED });
      return settled.then(paintEndResult, function (error) {
        return paintEndResult({ ok: false, message: END_REVIEW.FAILED + String((error && error.message) || error) });
      });
    }

    function paintEndResult(result) {
      var r = result || {};
      endRunning = false;
      if (dom) {
        dom.endTitle.textContent = r.ok === false ? END_REVIEW.TITLE : END_REVIEW.ENDED_TITLE;
        dom.endWhat.textContent = r.message || (r.ok === false ? END_REVIEW.FAILED : END_REVIEW.ENDED);
        // The second line was about what ending would cost; it has happened, so
        // it has nothing left to say.
        dom.endKept.textContent = "";
        // A failure leaves the door pressable: the helper may be back in a
        // second, and the reviewer should not have to hunt for the control
        // again.
        dom.endGo.hidden = r.ok !== false;
        dom.endGo.disabled = false;
        dom.endGo.textContent = END_REVIEW.CONFIRM;
        dom.endNo.disabled = false;
        dom.endNo.textContent = END_REVIEW.CLOSE;
      }
      settleEndPrompt({ confirmed: true, result: r });
      return r;
    }

    /**
     * The door and its panel, for a spec that cannot reach into a closed root.
     * Geometry rather than flags where a flag could be true while the control
     * is nowhere on screen.
     */
    function endInfo() {
      if (!dom || !dom.endBtn) return { present: false };
      var rect = dom.endBtn.getBoundingClientRect();
      var columnRect = dom.footMain.getBoundingClientRect();
      var panelRect = dom.endPanel.getBoundingClientRect();
      return {
        present: true,
        label: dom.endBtn.getAttribute("aria-label"),
        title: dom.endBtn.title,
        text: (dom.endBtn.textContent || "").trim(),
        icon: !!dom.endBtn.querySelector("svg"),
        inMenu: dom.menuItems.some(function (node) {
          return node.getAttribute("data-action") === "end";
        }),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom },
        columnRect: {
          x: columnRect.x,
          y: columnRect.y,
          width: columnRect.width,
          height: columnRect.height,
          right: columnRect.right,
          bottom: columnRect.bottom
        },
        running: endRunning,
        panel: {
          open: dom.endPanel.getAttribute("data-shown") === "true",
          title: dom.endTitle.textContent || "",
          what: dom.endWhat.textContent || "",
          kept: dom.endKept.textContent || "",
          rect: { x: panelRect.x, y: panelRect.y, width: panelRect.width, height: panelRect.height },
          confirm: buttonReading(dom.endGo),
          cancel: buttonReading(dom.endNo)
        }
      };
    }

    function buttonReading(node) {
      var rect = node.getBoundingClientRect();
      return {
        label: (node.textContent || "").trim(),
        disabled: !!node.disabled,
        hidden: !!node.hidden,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      };
    }

    function renderStatus() {
      // ONE READING PER REPAINT. The line, the banner, the pill, the notice and
      // every late card below read these two, rather than each working the
      // status out again.
      var line = statusLine();
      var banner = waitBanner(line);
      // Before the document check: the notice is state the toast list holds,
      // and it must be raised whether or not a rail is drawn yet.
      raiseOverdueToast(banner);
      if (!dom) return;
      dom.statusRow.setAttribute("data-status", status || "");
      dom.statusRow.setAttribute("data-agent", line.agentState || "");
      dom.statusRow.setAttribute("data-loud", line.loud ? "true" : "");
      dom.statusText.textContent = line.text;
      dom.statusRow.title = line.title;
      [dom.statusDot, dom.pillDot].forEach(function (dot) {
        dot.setAttribute("data-status", status || "");
        dot.setAttribute("data-agent", line.agentState || "");
        dot.setAttribute("data-loud", line.loud ? "true" : "");
      });
      var headline = dotHeadline(line);
      // A refused page's own sentence is the whole of it: the storage line under
      // it would say the work goes "when the helper is back".
      var under = pageRefused && line.status === STATUS.KEPT_LOCALLY ? "" : line.title;
      if (!dotCopyNote) dom.statusDotWrap.setAttribute("data-lahe-tip", under ? headline + "\n\n" + under : headline);
      dom.statusDotWrap.setAttribute(
        "data-lahe-copy",
        DOT_COPIES[line.agentState] || line.status === STATUS.KEPT_LOCALLY ? "true" : "false"
      );
      // The banner and the late cards run off the same clock and the same
      // liveness answer as this line, so they are repainted with it.
      renderWaitBanner(banner);
      repaintHoldChrome();
      var agentState = getAgentState();
      Object.keys(cards).forEach(function (id) {
        paintCardHeld(cards[id]);
        paintCardWait(cards[id], agentState);
      });
      // ONLY IN THE STATE IT DESCRIBES. The limit is about there being no helper
      // to see across two storage buckets, so it is on screen exactly while the
      // rail is saying nothing reaches one. Under "Stored" it was a permanent
      // sentence contradicting the line above it, and a caveat that is always
      // on screen is a caveat nobody reads. Nor while a new page is waiting for
      // its first answer: a short gap says nothing anywhere on the rail.
      var showLimit = status === STATUS.KEPT_LOCALLY;
      dom.limit.textContent = showLimit && limitText ? limitText : "";
    }

    function renderTabs() {
      if (!dom) return;
      paintEmptyPanes();
      paintFilter();
      TABS.forEach(function (name) {
        dom.tabButtons[name].setAttribute("aria-selected", name === activeTab ? "true" : "false");
        dom.panes[name].setAttribute("data-current", name === activeTab ? "true" : "false");
        setTextIfChanged(dom.counts[name], String(countFor(name)));
        // ZERO UNSEEN IS NO BADGE, not a badge reading 0. A permanent little
        // dot saying "nothing new" is noise the reviewer learns to ignore, and
        // then the one that means something does not register either.
        var fresh = tabNewCounts[name] || 0;
        setTextIfChanged(dom.newmarks[name], fresh ? String(fresh) : "");
        dom.newmarks[name].hidden = fresh === 0;
      });
      // THE COLLAPSED PILL'S COUNT: still to handle, then the all-time total in
      // parentheses, "3 (7)". A finished review reads "0 (7)", which is the
      // burn-down a reviewer wants to see rather than a blank pill. The rail can be
      // collapsed for most of a session, and with only the open count on it a
      // reviewer who had answered everything saw the same empty pill as one who
      // had never written anything: no sense of how much is on the page and no
      // sign the tool was alive. The total is every card the rail is holding for
      // this page, whatever tab it sits under, so a finished review reads 0/7
      // rather than blank.
      //
      // An empty pill still invites on an untouched page: "Review 0/0" prints
      // the one number that is not information.
      // The left number is lifecycle truth, not the Active tab's layout count,
      // and never the filtered view: a ready hand edit stays incomplete until
      // the agent reports it handled, whichever filter is picked.
      var open = countIncomplete();
      var total = Object.keys(cards).length;
      setTextIfChanged(dom.pillCount, total ? String(open) + " (" + String(total) + ")" : "");
      dom.pillCount.hidden = total === 0;
      // The jewel is a VIEW of the tab badges, never a second tally. It reads
      // whatever setTabNewCount was last told, so opening Done and clearing the
      // badge clears the jewel in the same call: there is one number and two
      // places it shows.
      var fresh = pillNewCount();
      setTextIfChanged(dom.pillJewel, fresh ? String(fresh) : "");
      dom.pillJewel.hidden = fresh === 0;
    }

    /**
     * The number the collapsed pill's jewel shows.
     *
     * Every tab's unseen count, added up. Today only Done fills one (replies the
     * reviewer needs to read), so this IS the Done badge's number; a second tab
     * that starts counting gets carried to the pill for free rather than needing
     * this to be taught about it.
     */
    function pillNewCount() {
      var total = 0;
      TABS.forEach(function (name) {
        total += tabNewCounts[name] || 0;
      });
      return total;
    }

    function selectTab(tab) {
      // The hand-edit tab is gone; its cards are in Active. An old caller asking
      // for it gets Active rather than an exception mid-gesture.
      if (tab === LEGACY_EDITS_TAB) tab = TAB.ACTIVE;
      if (TABS.indexOf(tab) === -1) throw new Error("selectTab: unknown tab " + String(tab));
      activeTab = tab;
      // Handlers run BEFORE the paint, so a listener that clears its own badge
      // (the Done tab does exactly that) lands in the same frame the tab opens
      // in. Painting first would show the badge for one frame and then drop it.
      tabSelectHandlers.forEach(function (fn) {
        try {
          fn(tab);
        } catch (err) {
          // One bad listener must never leave the reviewer on a tab that did
          // not finish switching.
        }
      });
      renderTabs();
      return activeTab;
    }

    /** Tell me when the reviewer moves to a tab. Returns an unsubscribe. */
    function onTabSelect(fn) {
      if (typeof fn !== "function") throw new TypeError("onTabSelect: a function is required");
      tabSelectHandlers.push(fn);
      return function () {
        var at = tabSelectHandlers.indexOf(fn);
        if (at !== -1) tabSelectHandlers.splice(at, 1);
      };
    }

    /**
     * How many things in this tab the reviewer has not seen yet.
     *
     * The rail owns the badge; WHAT counts as unseen belongs to whoever fills
     * the tab. Zero removes it.
     */
    function setTabNewCount(tab, count) {
      if (TABS.indexOf(tab) === -1) throw new Error("setTabNewCount: unknown tab " + String(tab));
      var n = typeof count === "number" && count > 0 ? Math.floor(count) : 0;
      if (tabNewCounts[tab] === n) return n;
      tabNewCounts[tab] = n;
      renderTabs();
      return n;
    }

    function tabNewCount(tab) {
      return tabNewCounts[tab] || 0;
    }

    function currentTab() {
      return activeTab;
    }

    // Copy and Export are always one click away, in the head's menu; who does
    // the work is 3C's. The rail holds the controls and hands the click on, and
    // this seam did not move when they did.
    function onAction(name, fn) {
      actionHandlers[name] = fn;
      return function () {
        delete actionHandlers[name];
      };
    }

    function runAction(name) {
      if (typeof actionHandlers[name] === "function") return actionHandlers[name]();
      return null;
    }

    // -------------------------------------------------------------------------
    // The head's menu
    // -------------------------------------------------------------------------
    //
    // It closes on every way out a reviewer might take: choosing an item, Esc,
    // a click anywhere else (on the page or elsewhere in the rail), collapsing,
    // and unmounting. A menu that survives one of those is a menu that hangs
    // over someone's page after they have moved on.

    function readSendKey() {
      return store && typeof store.readSendKey === "function" ? store.readSendKey() : gestures.SEND_KEY.ENTER;
    }

    // The list and the switch, as the reviewer's send key spells them.
    function renderShortcuts() {
      if (!dom || !dom.keysList) return;
      var current = readSendKey();
      Object.keys(dom.sendKeyButtons).forEach(function (key) {
        dom.sendKeyButtons[key].setAttribute("aria-pressed", key === current ? "true" : "false");
      });
      while (dom.keysList.firstChild) dom.keysList.removeChild(dom.keysList.firstChild);
      gestures.panelLines(current).forEach(function (line) {
        var row = el("li", "keyspanel__row");
        row.appendChild(el("kbd", null, line.keys));
        row.appendChild(el("span", null, line.hint));
        dom.keysList.appendChild(row);
      });
      highlightModule.setSendTip(gestures.sendKeyLabel(current));
    }

    /**
     * Change which key sends a comment. Every box reads the setting on each
     * key press, so nothing else needs telling; what is drawn (this panel and
     * every send button's tip) is repainted here.
     */
    function setSendKey(key) {
      var next = store && typeof store.writeSendKey === "function" ? store.writeSendKey(key) : gestures.normalizeSendKey(key);
      renderShortcuts();
      repaintHoldChrome();
      sendKeyHandlers.slice().forEach(function (fn) {
        try {
          fn(next);
        } catch (err) {
          // One listener failing must not stop the rest hearing it.
        }
      });
      return next;
    }

    // The keyboard shortcuts panel. It hangs from the head like the style
    // dropdown and closes the same ways: Close, Esc, or a click anywhere else.
    function openShortcuts() {
      if (!dom) return false;
      if (shortcutsOpen) return true;
      closeMenu(false);
      closeStylePanel(false);
      closePdfTray(false);
      // Drawn fresh: another window of this document may have changed the key.
      renderShortcuts();
      shortcutsOpen = true;
      dom.keysPanel.setAttribute("data-shown", "open");
      shortcutsOutsideListener = function (event) {
        if (event.type === "keydown") {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          closeShortcuts(true);
          return;
        }
        if (fromOurTree(event)) return;
        closeShortcuts(false);
      };
      shortcutsShadowListener = function (event) {
        if (dom.keysPanel.contains(event.target)) return;
        closeShortcuts(false);
      };
      doc.addEventListener("pointerdown", shortcutsOutsideListener, true);
      doc.addEventListener("keydown", shortcutsOutsideListener, true);
      dom.shadow.addEventListener("pointerdown", shortcutsShadowListener, true);
      return true;
    }

    function closeShortcuts(returnFocus) {
      if (shortcutsOutsideListener) {
        doc.removeEventListener("pointerdown", shortcutsOutsideListener, true);
        doc.removeEventListener("keydown", shortcutsOutsideListener, true);
        shortcutsOutsideListener = null;
      }
      if (shortcutsShadowListener) {
        if (dom) dom.shadow.removeEventListener("pointerdown", shortcutsShadowListener, true);
        shortcutsShadowListener = null;
      }
      if (!shortcutsOpen) return false;
      shortcutsOpen = false;
      if (dom) dom.keysPanel.setAttribute("data-shown", "closed");
      if (returnFocus && dom) dom.menuBtn.focus();
      return true;
    }

    function openMenu(index) {
      if (!dom || menuOpen) return menuOpen;
      // One thing hangs from the head at a time.
      closeStylePanel(false);
      closeShortcuts(false);
      closePdfTray(false);
      menuOpen = true;
      dom.menuList.hidden = false;
      dom.menuBtn.setAttribute("aria-expanded", "true");
      focusMenuItem(index || 0);
      // TWO listeners, because the root is CLOSED. A closed root hides its own
      // nodes from composedPath(), so a click on a menu item arrives at the
      // document retargeted to the host and looks exactly like a click on the
      // page: the document listener alone closed the menu before the item's own
      // click handler ever ran, and Export silently did nothing.
      //
      // So the document listener only handles what really came from outside our
      // tree, and the listener inside the shadow root, which can see real
      // targets, decides for everything within it.
      menuOutsideListener = function (event) {
        if (event.type === "keydown") {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          closeMenu(true);
          return;
        }
        if (fromOurTree(event)) return;
        closeMenu(false);
      };
      menuShadowListener = function (event) {
        if (dom.menuWrap.contains(event.target)) return;
        closeMenu(false);
      };
      doc.addEventListener("pointerdown", menuOutsideListener, true);
      doc.addEventListener("keydown", menuOutsideListener, true);
      dom.shadow.addEventListener("pointerdown", menuShadowListener, true);
      return menuOpen;
    }

    /**
     * Did this event start inside the library's own (closed) tree?
     *
     * A closed root retargets everything to its host, and the rail lives inside
     * a second closed root (the highlight surface's), so the honest test is the
     * chain of hosts from the rail's own host outwards.
     */
    function fromOurTree(event) {
      if (!dom) return false;
      var path = typeof event.composedPath === "function" ? event.composedPath() : [];
      if (path.indexOf(dom.menuWrap) !== -1) return true;
      var node = dom.host;
      while (node) {
        if (node === event.target || path.indexOf(node) !== -1) return true;
        var root = typeof node.getRootNode === "function" ? node.getRootNode() : null;
        node = root && root.host ? root.host : null;
      }
      return false;
    }

    function closeMenu(returnFocus) {
      if (menuOutsideListener) {
        doc.removeEventListener("pointerdown", menuOutsideListener, true);
        doc.removeEventListener("keydown", menuOutsideListener, true);
        menuOutsideListener = null;
      }
      if (menuShadowListener) {
        if (dom) dom.shadow.removeEventListener("pointerdown", menuShadowListener, true);
        menuShadowListener = null;
      }
      if (!menuOpen) return false;
      menuOpen = false;
      if (!dom) return true;
      dom.menuList.hidden = true;
      dom.menuBtn.setAttribute("aria-expanded", "false");
      setMenuGroupOpen(EXPORT_GROUP, false);
      setMenuGroupOpen(VIEW_GROUP, false);
      if (returnFocus) dom.menuBtn.focus();
      return true;
    }

    // Open or shut a group inside the menu: its own items show under it.
    function setMenuGroupOpen(group, open) {
      if (!dom) return false;
      var groupNode = null;
      dom.menuItems.forEach(function (node) {
        if (node.getAttribute("data-action") === group) {
          groupNode = node;
          node.setAttribute("aria-expanded", open ? "true" : "false");
        }
        if (node.getAttribute("data-parent") === group) node.hidden = !open;
      });
      var sub = groupNode && groupNode.parentNode ? groupNode.parentNode.querySelector(".submenu") : null;
      var subView = doc && doc.defaultView;
      if (open && sub && subView) {
        var r = groupNode.getBoundingClientRect();
        sub.style.top = Math.max(8, r.top - 6) + "px";
        sub.style.right = Math.max(8, subView.innerWidth - r.left + 2) + "px";
      }
      return open;
    }

    function toggleMenu() {
      return menuOpen ? closeMenu(true) : openMenu(0);
    }

    // The items on screen. The keys walk past any item that is hidden.
    function visibleMenuItems() {
      if (!dom) return [];
      return dom.menuItems.filter(function (node) {
        return !node.hidden;
      });
    }

    function focusMenuItem(index) {
      var items = visibleMenuItems();
      if (!items.length) return -1;
      var count = items.length;
      var next = ((index % count) + count) % count;
      items[next].focus();
      return next;
    }

    function focusedMenuIndex() {
      if (!dom) return -1;
      var active = dom.shadow.activeElement;
      return visibleMenuItems().indexOf(active);
    }

    function onMenuKey(event) {
      if (!dom) return;
      var index = focusedMenuIndex();
      if (event.key === "ArrowDown") {
        event.preventDefault();
        focusMenuItem(index + 1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        focusMenuItem(index - 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        focusMenuItem(0);
      } else if (event.key === "End") {
        event.preventDefault();
        focusMenuItem(-1);
      } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        // Into and out of a group, the way a submenu works.
        var focused = visibleMenuItems()[index];
        if (!focused) return;
        var group = focused.getAttribute("aria-expanded") !== null ? focused.getAttribute("data-action") : focused.getAttribute("data-parent");
        if (!group) return;
        event.preventDefault();
        setMenuGroupOpen(group, event.key === "ArrowRight");
        var items = visibleMenuItems();
        var groupNode = items.filter(function (node) {
          return node.getAttribute("data-action") === group;
        })[0];
        focusMenuItem(items.indexOf(groupNode) + (event.key === "ArrowRight" ? 1 : 0));
      } else if (event.key === "Tab") {
        closeMenu(false);
      }
    }

    function menuIsOpen() {
      return menuOpen;
    }

    /**
     * Self-report for the closed root: where the menu button is, whether it is
     * open, and where each item is. A test cannot query a closed root, and a
     * click that lands at the wrong coordinates is the failure this exists to
     * make impossible to fake, so the geometry comes from the rail itself the
     * way the refusal button's does.
     */
    function menuInfo() {
      if (!dom || !dom.menuBtn) return { present: false, open: false, items: [] };
      var rect = dom.menuBtn.getBoundingClientRect();
      var collapse = dom.collapseBtn.getBoundingClientRect();
      return {
        present: true,
        label: dom.menuBtn.getAttribute("aria-label"),
        title: dom.menuBtn.title,
        expanded: dom.menuBtn.getAttribute("aria-expanded"),
        open: menuOpen,
        buttonFocused: dom.shadow.activeElement === dom.menuBtn,
        focusedIndex: focusedMenuIndex(),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right },
        collapseRect: { x: collapse.x, y: collapse.y, width: collapse.width, height: collapse.height },
        items: visibleMenuItems().map(function (node) {
          var r = node.getBoundingClientRect();
          return {
            action: node.getAttribute("data-action"),
            label: (node.textContent || "").trim(),
            rect: { x: r.x, y: r.y, width: r.width, height: r.height }
          };
        })
      };
    }

    // -------------------------------------------------------------------------
    // The PDF button and its tray
    // -------------------------------------------------------------------------

    // Off while the window cannot write to the review: a note sent from there
    // would be refused, so the tray does not open and an open one closes.
    function setPdfEnabled(enabled) {
      pdfEnabled = enabled !== false;
      if (!pdfEnabled) closePdfTray(false);
      if (dom && dom.pdfBtn) dom.pdfBtn.disabled = !pdfEnabled;
      return pdfEnabled;
    }

    // The menu's open and close, for the one-item tray, with the menu's two
    // listeners for the same reason (see openMenu): the root is closed.
    function openPdfTray() {
      if (!dom || !pdfEnabled || pdfTrayOpen) return pdfTrayOpen;
      // One thing hangs from the head at a time.
      closeMenu(false);
      closeStylePanel(false);
      closeShortcuts(false);
      pdfTrayOpen = true;
      dom.pdfTray.hidden = false;
      dom.pdfBtn.setAttribute("aria-expanded", "true");
      dom.pdfItem.focus();
      pdfOutsideListener = function (event) {
        if (event.type === "keydown") {
          // Tab moves focus off the one item, so the tray goes, as the menu does.
          if (event.key === "Tab") {
            closePdfTray(false);
            return;
          }
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          closePdfTray(true);
          return;
        }
        if (fromOurTree(event)) return;
        closePdfTray(false);
      };
      pdfShadowListener = function (event) {
        if (dom.pdfWrap.contains(event.target)) return;
        closePdfTray(false);
      };
      doc.addEventListener("pointerdown", pdfOutsideListener, true);
      doc.addEventListener("keydown", pdfOutsideListener, true);
      dom.shadow.addEventListener("pointerdown", pdfShadowListener, true);
      return true;
    }

    function closePdfTray(returnFocus) {
      if (pdfOutsideListener) {
        doc.removeEventListener("pointerdown", pdfOutsideListener, true);
        doc.removeEventListener("keydown", pdfOutsideListener, true);
        pdfOutsideListener = null;
      }
      if (pdfShadowListener) {
        if (dom) dom.shadow.removeEventListener("pointerdown", pdfShadowListener, true);
        pdfShadowListener = null;
      }
      if (!pdfTrayOpen) return false;
      pdfTrayOpen = false;
      if (!dom) return true;
      dom.pdfTray.hidden = true;
      dom.pdfBtn.setAttribute("aria-expanded", "false");
      if (returnFocus) dom.pdfBtn.focus();
      return true;
    }

    // The PDF button, as the specs read it from outside the closed root.
    function pdfInfo() {
      if (!dom || !dom.pdfBtn) return { present: false };
      var rect = dom.pdfBtn.getBoundingClientRect();
      return {
        present: true,
        label: dom.pdfBtn.getAttribute("aria-label"),
        title: dom.pdfBtn.title,
        disabled: !!dom.pdfBtn.disabled,
        expanded: dom.pdfBtn.getAttribute("aria-expanded"),
        open: pdfTrayOpen,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        items: pdfTrayOpen
          ? [dom.pdfItem].map(function (node) {
              var r = node.getBoundingClientRect();
              return {
                action: node.getAttribute("data-action"),
                label: (node.textContent || "").trim(),
                rect: { x: r.x, y: r.y, width: r.width, height: r.height }
              };
            })
          : []
      };
    }

    // -------------------------------------------------------------------------
    // The Document style button and its dropdown
    // -------------------------------------------------------------------------
    //
    // The rail draws; it decides nothing. What the dropdown says, and what the
    // button's dot means, come whole from style_switch.panelView, handed in by
    // boot through setStyleView, and every press goes back out through
    // onStylePanel's handlers: open (fetch the list), pick (preview), back, ask
    // (the keep request), dismiss, close.
    //
    // The dropdown closes the way the menu does: the button again, Esc, Close,
    // a click anywhere else (on the page or elsewhere in the rail), the menu
    // opening, collapsing, presenting, and unmounting. It does NOT close when a
    // pick lands, so arrows and clicks can walk the list.

    function setStyleAvailable(available) {
      styleAvailable = available === true;
      if (!styleAvailable) closeStylePanel(false);
      renderStylePanel();
      return styleAvailable;
    }

    function setStyleView(view) {
      styleView = view || null;
      renderStylePanel();
      return styleView;
    }

    function onStylePanel(handlers) {
      styleHandlers = handlers || {};
      return function () {
        styleHandlers = {};
      };
    }

    function openStylePanel() {
      if (!dom || !styleAvailable) return false;
      if (stylePanelOpen) return true;
      closeMenu(false);
      closePdfTray(false);
      stylePanelOpen = true;
      renderStylePanel();
      // The menu's two listeners, for the same reason: the root is closed, so
      // the document sees a click in the rail as a click on the host, and only
      // the listener inside the root can tell the dropdown from the rest.
      styleOutsideListener = function (event) {
        if (event.type === "keydown") {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          closeStylePanel(true, true);
          return;
        }
        if (fromOurTree(event)) return;
        closeStylePanel(false);
      };
      styleShadowListener = function (event) {
        if (dom.styleWrap.contains(event.target)) return;
        closeStylePanel(false);
      };
      doc.addEventListener("pointerdown", styleOutsideListener, true);
      doc.addEventListener("keydown", styleOutsideListener, true);
      dom.shadow.addEventListener("pointerdown", styleShadowListener, true);
      if (typeof styleHandlers.open === "function") styleHandlers.open();
      focusCheckedStyle();
      return true;
    }

    function closeStylePanel(returnFocus, byKeyboard) {
      if (styleOutsideListener) {
        doc.removeEventListener("pointerdown", styleOutsideListener, true);
        doc.removeEventListener("keydown", styleOutsideListener, true);
        styleOutsideListener = null;
      }
      if (styleShadowListener) {
        if (dom) dom.shadow.removeEventListener("pointerdown", styleShadowListener, true);
        styleShadowListener = null;
      }
      if (!stylePanelOpen) return false;
      stylePanelOpen = false;
      // The removed line has been read in the open dropdown, so closing it is
      // the acknowledgement, and the warn dot goes with it.
      var shownRemoved = styleView && styleView.indicator && styleView.indicator.state === "removed";
      renderStylePanel();
      if (shownRemoved && typeof styleHandlers.dismiss === "function") styleHandlers.dismiss();
      if (typeof styleHandlers.close === "function") styleHandlers.close();
      // After Esc the ring has to show. Firefox does not count a focus move made
      // by script as keyboard focus (:focus-visible stays false), so ask for it.
      // A click on the button must not draw one, so only Esc asks.
      if (returnFocus && dom) dom.styleBtn.focus(byKeyboard ? { focusVisible: true } : undefined);
      return true;
    }

    function toggleStylePanel() {
      return stylePanelOpen ? closeStylePanel(true) : openStylePanel();
    }

    /** Opening the panel puts focus on the checked radio. */
    function focusCheckedStyle() {
      if (!dom || !stylePanelOpen) return false;
      var radios = Array.prototype.slice.call(dom.styleList.querySelectorAll("input"));
      var target =
        radios.filter(function (input) {
          return input.checked;
        })[0] || radios[0];
      if (!target) return false;
      target.focus();
      return true;
    }

    function stylePanelMode() {
      if (!dom || !styleAvailable) return "closed";
      return stylePanelOpen ? "open" : "closed";
    }

    /** The button's mark: null, or "preview", "waiting" or "removed". */
    function styleIndicator() {
      if (!styleAvailable || !styleView || !styleView.indicator) return null;
      return styleView.indicator;
    }

    function renderStylePanel() {
      if (!dom || !dom.stylePanel) return;
      var mode = stylePanelMode();
      var view = styleView || { status: "", indicator: null, ask: null, back: false, rows: [], notes: [] };
      dom.styleWrap.hidden = !styleAvailable;
      dom.stylePanel.setAttribute("data-shown", mode);
      dom.styleBtn.setAttribute("aria-expanded", mode === "open" ? "true" : "false");
      // The dot, and the hover line that says what it means. The accessible
      // name stays "Document style"; the hover line is its description.
      var indicator = styleIndicator();
      if (indicator) dom.styleBtn.setAttribute("data-indicator", indicator.state);
      else dom.styleBtn.removeAttribute("data-indicator");
      var title = indicator && indicator.text ? STYLE_WORDS.TITLE + ": " + indicator.text : STYLE_WORDS.TITLE;
      if (dom.styleBtn.title !== title) dom.styleBtn.title = title;
      var text = view.status || "";
      // Written only when it changes, so the live region announces a change
      // and not every repaint.
      if (dom.styleStatus.textContent !== text) dom.styleStatus.textContent = text;
      dom.styleAsk.hidden = !view.ask;
      if (view.ask && dom.styleAsk.textContent !== view.ask) dom.styleAsk.textContent = view.ask;
      var backShown = view.back === true;
      dom.styleBack.hidden = !backShown;
      dom.styleActs.hidden = !view.ask && !backShown;
      renderStyleRows(view.rows || []);
      renderStyleNotes(view.notes || []);
    }

    function swatchesKey(palette) {
      return (palette || []).join(",");
    }

    function buildStyleRow(id) {
      var row = el("label", "stylepanel__row");
      row.setAttribute("data-style-id", id);
      var input = el("input", "stylepanel__radio");
      input.type = "radio";
      input.name = "lahe-document-style";
      input.value = id;
      input.addEventListener("change", function () {
        if (input.checked && typeof styleHandlers.pick === "function") styleHandlers.pick(id);
      });
      var label = el("span", "stylepanel__label");
      var name = el("span", "stylepanel__name", "");
      var inDoc = el("span", "stylepanel__doc", STYLE_WORDS.IN_DOCUMENT);
      label.appendChild(name);
      label.appendChild(inDoc);
      var strip = el("span", "stylepanel__strip");
      strip.setAttribute("aria-hidden", "true");
      row.appendChild(input);
      row.appendChild(label);
      row.appendChild(strip);
      return { node: row, input: input, name: name, inDoc: inDoc, strip: strip, swatches: null };
    }

    function renderStyleRows(rows) {
      var known = dom.styleRows;
      var wanted = Object.create(null);
      rows.forEach(function (entry, index) {
        wanted[entry.id] = true;
        var row = known[entry.id] || (known[entry.id] = buildStyleRow(entry.id));
        // Names and descriptions reach the rail as text, never as markup.
        if (row.name.textContent !== entry.name) row.name.textContent = entry.name;
        row.node.title = entry.description || "";
        row.inDoc.hidden = entry.inDocument !== true;
        if (row.input.checked !== (entry.checked === true)) row.input.checked = entry.checked === true;
        var key = swatchesKey(entry.palette);
        if (row.swatches !== key) {
          while (row.strip.firstChild) row.strip.removeChild(row.strip.firstChild);
          (entry.palette || []).forEach(function (colour) {
            // Checked again here, so nothing but a colour ever reaches a style.
            if (!styleSwitchModule.isHexColour(colour)) return;
            var swatch = el("span", "stylepanel__swatch");
            swatch.style.backgroundColor = colour;
            row.strip.appendChild(swatch);
          });
          row.swatches = key;
        }
        var at = dom.styleList.children[index] || null;
        if (at !== row.node) dom.styleList.insertBefore(row.node, at);
      });
      Object.keys(known).forEach(function (id) {
        if (wanted[id]) return;
        if (known[id].node.parentNode) known[id].node.parentNode.removeChild(known[id].node);
        delete known[id];
      });
    }

    function renderStyleNotes(notes) {
      var key = JSON.stringify(notes);
      if (dom.styleNotes.getAttribute("data-key") === key) return;
      dom.styleNotes.setAttribute("data-key", key);
      while (dom.styleNotes.firstChild) dom.styleNotes.removeChild(dom.styleNotes.firstChild);
      notes.forEach(function (parts) {
        var line = el("div", "stylepanel__note");
        (parts || []).forEach(function (part) {
          if (part.link) {
            // A link out of the rail: the styles page. Opened in a new tab so
            // the review page stays where it is.
            var out = el("a", "stylepanel__link", String(part.text || part.link));
            out.setAttribute("href", part.link);
            out.setAttribute("target", "_blank");
            out.setAttribute("rel", "noopener noreferrer");
            line.appendChild(out);
          } else if (part.kbd) line.appendChild(el("kbd", null, part.kbd));
          else if (part.code) line.appendChild(el("code", null, part.code));
          else line.appendChild(doc.createTextNode(String(part.text || "")));
        });
        dom.styleNotes.appendChild(line);
      });
    }

    function rectOf(node) {
      if (!node || node.hidden) return null;
      var r = node.getBoundingClientRect();
      if (!r.width && !r.height) return null;
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    }

    /**
     * Self-report for the closed root: what the panel says, where each control
     * is, and what holds focus. A spec clicks at this geometry and presses real
     * keys; it cannot reach in.
     */
    function stylePanelInfo() {
      if (!dom || !dom.stylePanel) return { present: false, available: styleAvailable, mode: "closed" };
      var active = dom.shadow.activeElement;
      var rows = Array.prototype.slice.call(dom.styleList.children).map(function (node) {
        var id = node.getAttribute("data-style-id");
        var row = dom.styleRows[id];
        return {
          id: id,
          name: row.name.textContent,
          inDocument: !row.inDoc.hidden,
          checked: row.input.checked,
          focused: active === row.input,
          palette: Array.prototype.slice.call(row.strip.children).map(function (swatch) {
            return swatch.style.backgroundColor;
          }),
          rect: rectOf(node),
          nameRect: rectOf(row.name)
        };
      });
      var lateRect = rectOf(dom.late);
      var view = doc.defaultView;
      var btnStyle = view ? view.getComputedStyle(dom.styleBtn) : null;
      var dotStyle = view ? view.getComputedStyle(dom.styleDot) : null;
      var indicator = styleIndicator();
      return {
        present: true,
        // The button in the head, measured from the rail itself so a spec
        // clicks where it really is.
        button: {
          shown: !dom.styleWrap.hidden && !!rectOf(dom.styleBtn),
          rect: rectOf(dom.styleBtn),
          label: dom.styleBtn.getAttribute("aria-label"),
          title: dom.styleBtn.title,
          expanded: dom.styleBtn.getAttribute("aria-expanded"),
          controls: dom.styleBtn.getAttribute("aria-controls"),
          focused: active === dom.styleBtn,
          outline: btnStyle ? { style: btnStyle.outlineStyle, width: btnStyle.outlineWidth, color: btnStyle.outlineColor } : null,
          indicator: indicator ? indicator.state : null,
          dot: {
            shown: !!dotStyle && dotStyle.display !== "none",
            colour: dotStyle ? dotStyle.backgroundColor : null,
            rect: rectOf(dom.styleDot)
          }
        },
        menuItemActions: dom.menuItems.map(function (node) {
          return node.getAttribute("data-action");
        }),
        available: styleAvailable,
        mode: stylePanelMode(),
        open: stylePanelOpen,
        status: dom.styleStatus.textContent,
        statusLive: dom.styleStatus.getAttribute("aria-live"),
        ask: { shown: !dom.styleAsk.hidden && !!rectOf(dom.styleAsk), label: dom.styleAsk.textContent, rect: rectOf(dom.styleAsk) },
        back: { shown: !dom.styleBack.hidden && !!rectOf(dom.styleBack), label: dom.styleBack.textContent, rect: rectOf(dom.styleBack) },
        close: { rect: rectOf(dom.styleClose), focused: active === dom.styleClose },
        rows: rows,
        notes: Array.prototype.slice.call(dom.styleNotes.children).map(function (line) {
          return line.textContent;
        }),
        focusedId: (function () {
          var hit = rows.filter(function (r) {
            return r.focused;
          })[0];
          return hit ? hit.id : null;
        })(),
        buttonFocused: active === dom.styleBtn,
        menuOpen: menuOpen,
        rect: rectOf(dom.stylePanel),
        statusRect: rectOf(dom.styleStatus),
        listRect: rectOf(dom.styleList),
        listScrolls: dom.styleList.scrollHeight > dom.styleList.clientHeight + 1,
        lateRect: lateRect,
        scheme: dom.host.getAttribute(highlightModule.SCHEME_ATTR)
      };
    }

    // The collapsed pill never overlaps the open rail (D10), and the mechanism
    // is that the two are never on screen at the same time.
    function readCollapsedPreference() {
      if (!reviewId || !store || typeof store.readUiPreferences !== "function") return false;
      try {
        return store.readUiPreferences(reviewId).collapsed === true;
      } catch (err) {
        return false;
      }
    }

    function readPresentPreference() {
      if (!reviewId || !store || typeof store.readUiPreferences !== "function") return false;
      try {
        return store.readUiPreferences(reviewId).present === true;
      } catch (err) {
        return false;
      }
    }

    /**
     * Which cards this review had folded last time, as an id -> true map.
     *
     * Best effort, like every other read in this bucket: a denied or corrupt
     * storage costs the reviewer their folds, which come back with one click,
     * and never a word of their own work.
     */
    function readCardCollapsePreference() {
      var out = Object.create(null);
      if (!reviewId || !store || typeof store.readUiPreferences !== "function") return out;
      try {
        var got = store.readUiPreferences(reviewId).cards || {};
        Object.keys(got).forEach(function (id) {
          if (got[id] === true) out[id] = true;
        });
      } catch (err) {
        return Object.create(null);
      }
      return out;
    }

    /** The folded ids as a plain object, which is what the store writes. */
    function collapsedCardsValue() {
      var out = {};
      Object.keys(collapsedCards).forEach(function (id) {
        out[id] = true;
      });
      return out;
    }

    function persistCollapsedPreference() {
      if (!reviewId || !store || typeof store.writeUiPreferences !== "function") return false;
      try {
        // EVERY FIELD, ALWAYS. The bucket is written whole, so writing one and
        // omitting another is how a reviewer collapses the rail and finds the
        // pill back in the corner they dragged it out of, or drags the rail
        // wider and finds it narrow again after collapsing it once.
        store.writeUiPreferences(reviewId, {
          collapsed: preferredCollapsed,
          pill: pillSpot,
          width: railWidth,
          present: presenting,
          cards: collapsedCardsValue(),
          filter: activeFilter
        });
        return true;
      } catch (err) {
        return false;
      }
    }

    // -------------------------------------------------------------------------
    // Moving the pill out of the page's way
    // -------------------------------------------------------------------------
    //
    // The pill sits bottom-right because that is out of the way of most pages.
    // It is not out of the way of ALL pages: Ken, on a site with its own bottom
    // bar for thumb reach, "it's covering the buttons and i need to drag it to a
    // different location". The tool is a guest on somebody else's page and it
    // cannot know what is underneath it, so the reviewer moves it.
    //
    // A CORNER AND TWO OFFSETS, not a point. See store.readPillSpot: a phone
    // rotates, an address bar slides away, a window gets dragged narrower, and a
    // remembered x/y is off screen after any of them.

    // How far a pointer travels before this is a drag rather than a press. Small
    // enough that a deliberate move is recognized at once, large enough that a
    // thumb tap, which never lands perfectly still, still opens the rail.
    var PILL_DRAG_SLOP = 5;
    var PILL_EDGE_GAP = 8;

    var pillSpot = null;
    var pillDrag = null;

    function readPillPreference() {
      if (!reviewId || !store || typeof store.readUiPreferences !== "function") return null;
      try {
        return store.readUiPreferences(reviewId).pill || null;
      } catch (err) {
        return null;
      }
    }

    /** The viewport, asked of the document the rail is actually in. */
    function viewportOf(node) {
      var view = node && node.ownerDocument ? node.ownerDocument.defaultView : null;
      if (!view) return null;
      return { w: view.innerWidth, h: view.innerHeight };
    }

    /**
     * Put the pill where the reviewer left it, clamped so it is always reachable.
     *
     * Clamped on every apply rather than only on drag: the offsets outlive the
     * viewport that produced them, and a pill three quarters off a rotated phone
     * is a pill the reviewer cannot drag back.
     */
    function applyPillSpot() {
      var node = dom && dom.pill;
      if (!node) return false;
      if (!pillSpot) {
        node.style.left = "";
        node.style.top = "";
        node.style.right = "";
        node.style.bottom = "";
        return false;
      }
      var view = viewportOf(node);
      var size = { w: node.offsetWidth || 0, h: node.offsetHeight || 0 };
      var maxX = view ? Math.max(0, view.w - size.w - PILL_EDGE_GAP) : pillSpot.x;
      var maxY = view ? Math.max(0, view.h - size.h - PILL_EDGE_GAP) : pillSpot.y;
      var x = Math.min(Math.max(pillSpot.x, PILL_EDGE_GAP), maxX);
      var y = Math.min(Math.max(pillSpot.y, PILL_EDGE_GAP), maxY);
      // "auto", not "". Clearing the inline value hands the side back to the
      // stylesheet, and the stylesheet still says right:16px and bottom:16px.
      // A pill with an inline left AND a stylesheet right has no free side to
      // move on: it stretches between the two instead of going anywhere.
      node.style.left = pillSpot.h === "left" ? x + "px" : "auto";
      node.style.right = pillSpot.h === "right" ? x + "px" : "auto";
      node.style.top = pillSpot.v === "top" ? y + "px" : "auto";
      node.style.bottom = pillSpot.v === "bottom" ? y + "px" : "auto";
      return true;
    }

    /** The nearest corner, and the distance to it, from a viewport rectangle. */
    function spotFromRect(rect, view) {
      var fromLeft = rect.left;
      var fromRight = Math.max(0, view.w - rect.right);
      var fromTop = rect.top;
      var fromBottom = Math.max(0, view.h - rect.bottom);
      return {
        h: fromLeft <= fromRight ? "left" : "right",
        x: Math.round(Math.max(0, Math.min(fromLeft, fromRight))),
        v: fromTop <= fromBottom ? "top" : "bottom",
        y: Math.round(Math.max(0, Math.min(fromTop, fromBottom)))
      };
    }

    function setCollapsed(next, persist) {
      var wasCollapsed = collapsed;
      collapsed = next === undefined ? !collapsed : !!next;
      // Measured before the switch, for the morph between rail and pill.
      var railBefore = dom && !dom.rail.hidden ? dom.rail.getBoundingClientRect() : null;
      var pillBefore = dom && !dom.pill.hidden ? dom.pill.getBoundingClientRect() : null;
      var ghost = collapsed && !wasCollapsed && railBefore ? dom.rail.cloneNode(true) : null;
      var opening = !collapsed && wasCollapsed;
      if (persist !== false) {
        preferredCollapsed = collapsed;
        persistCollapsedPreference();
      }
      // A menu hanging where the rail used to be is the reviewer's page wearing
      // a fragment of a tool they just put away.
      if (collapsed) {
        closeMenu(false);
        closeStylePanel(false);
        closeShortcuts(false);
        closePdfTray(false);
      }
      renderCollapsed();
      // Opening copies the rail once it is laid out, so the copy is what grows
      // and the real rail is never measured mid-animation at the wrong size.
      if (opening && dom && !dom.rail.hidden) ghost = dom.rail.cloneNode(true);
      if (collapsed !== wasCollapsed) morphRail(!collapsed, ghost, railBefore, pillBefore);
      collapseHandlers.forEach(function (fn) {
        try {
          fn(collapsed);
        } catch (err) {
          // One bad listener must never leave the rail half collapsed.
        }
      });
      return collapsed;
    }

    // THE MORPH between the rail and the pill, 0.3 seconds end to end (Ken).
    // State changes at once: the rail is hidden or shown the moment the call
    // returns, so nothing waits on the animation. Opening scales the real rail
    // up out of the pill; closing shrinks a copy of it into the pill while the
    // pill fades in. Off for anyone who asked their system for less motion.
    var MORPH_MS = 300;
    function morphRail(opening, ghost, railBefore, pillBefore) {
      if (!dom || typeof dom.rail.animate !== "function") return false;
      var view = doc && doc.defaultView;
      if (view && view.matchMedia && view.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
      function toward(from, to) {
        return (
          "translate(" + (to.left - from.left) + "px," + (to.top - from.top) + "px) " +
          "scale(" + to.width / Math.max(1, from.width) + "," + to.height / Math.max(1, from.height) + ")"
        );
      }
      function placeGhost() {
        ghost.hidden = false;
        ghost.removeAttribute("id");
        Array.prototype.forEach.call(ghost.querySelectorAll("[id],[role]"), function (node) {
          node.removeAttribute("id");
          node.removeAttribute("role");
        });
        ghost.setAttribute("aria-hidden", "true");
        ghost.setAttribute("data-lahe-ghost", "");
        ghost.inert = true;
        ghost.style.pointerEvents = "none";
        // After the rail, so anything that looks the rail up finds the real one.
        dom.rail.parentNode.insertBefore(ghost, dom.rail.nextSibling);
      }
      function dropWhenDone(anim) {
        var drop = function () {
          if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
        };
        anim.onfinish = drop;
        anim.oncancel = drop;
      }
      if (opening && pillBefore && ghost) {
        var railNow = dom.rail.getBoundingClientRect();
        if (!railNow.width) return false;
        placeGhost();
        dropWhenDone(
          ghost.animate(
            [
              { transformOrigin: "0 0", transform: toward(railNow, pillBefore), opacity: 0.3 },
              { transformOrigin: "0 0", transform: "none", opacity: 1 }
            ],
            { duration: MORPH_MS, easing: "cubic-bezier(.2,.8,.2,1)" }
          )
        );
        // The real rail is in place and measurable at once; it shows when the
        // copy arrives.
        dom.rail.animate([{ opacity: 0 }, { opacity: 0, offset: 0.9 }, { opacity: 1 }], { duration: MORPH_MS });
        return true;
      }
      if (!opening && ghost && railBefore) {
        var pillNow = dom.pill.getBoundingClientRect();
        if (!pillNow.width) return false;
        placeGhost();
        var shrink = ghost.animate(
          [
            { transformOrigin: "0 0", transform: "none", opacity: 1 },
            { transformOrigin: "0 0", transform: toward(railBefore, pillNow), opacity: 0 }
          ],
          { duration: MORPH_MS, easing: "cubic-bezier(.4,0,.2,1)" }
        );
        dropWhenDone(shrink);
        dom.pill.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { duration: MORPH_MS });
        return true;
      }
      return false;
    }

    /**
     * Hide the whole library, or bring it back.
     *
     * The rail owns this because the rail owns what is on screen and the
     * preference bucket it is written into. What it does NOT own is the
     * gestures: hiding the tool has to disarm commenting and hand-editing, and
     * that is boot's, through onPresent below.
     *
     * @param {boolean} [next] undefined toggles
     * @param {boolean} [persist] false leaves the reviewer's stored choice alone
     * @returns {boolean} whether the library is hidden now
     */
    function setPresenting(next, persist) {
      var want = next === undefined ? !presenting : !!next;
      if (want === presenting) return presenting;
      presenting = want;
      // A menu hanging over the page while the rail goes invisible is a
      // fragment of a tool the reviewer just put away.
      if (presenting) {
        closeMenu(false);
        closeStylePanel(false);
        closeShortcuts(false);
        closePdfTray(false);
        // Let go of the keyboard. A reviewer who chose Present mode from the
        // menu has the focus on a control in the rail, and hiding the rail does
        // not move it: the browser takes the focus off a hidden control at its
        // next rendering update, which under load can come after the reviewer
        // has already pressed the chord to bring the library back. Until then
        // the page reports the library's own host as holding the keyboard, so
        // the comment chord pressed in that gap is taken for a key inside the
        // library and ignored (present_mode.spec.js, WebKit, 2026-10).
        releaseFocus();
      }
      if (persist !== false) persistCollapsedPreference();
      renderPresent();
      presentHandlers.forEach(function (fn) {
        try {
          fn(presenting);
        } catch (err) {
          // One bad listener must never leave the library half hidden.
        }
      });
      return presenting;
    }

    function isPresenting() {
      return presenting;
    }

    /** Tell me when the library is hidden or brought back. Returns an unsubscribe. */
    function onSendKey(fn) {
      if (typeof fn !== "function") throw new TypeError("onSendKey: a function is required");
      sendKeyHandlers.push(fn);
      return function () {
        var at = sendKeyHandlers.indexOf(fn);
        if (at !== -1) sendKeyHandlers.splice(at, 1);
      };
    }

    function onPresent(fn) {
      if (typeof fn !== "function") throw new TypeError("onPresent: a function is required");
      presentHandlers.push(fn);
      return function () {
        var at = presentHandlers.indexOf(fn);
        if (at !== -1) presentHandlers.splice(at, 1);
      };
    }

    /**
     * One call, both halves: the surface goes display:none (so the rail, the
     * pill, the toasts and the boxes go with it) and every page wash is
     * unregistered. Nothing here is torn down, so coming back is the same call
     * with the other argument.
     */
    function renderPresent() {
      if (typeof highlights.setHidden === "function") highlights.setHidden(presenting);
    }

    /** Tell me when the rail collapses or opens. Returns an unsubscribe. */
    function onCollapse(fn) {
      if (typeof fn !== "function") throw new TypeError("onCollapse: a function is required");
      collapseHandlers.push(fn);
      return function () {
        var at = collapseHandlers.indexOf(fn);
        if (at !== -1) collapseHandlers.splice(at, 1);
      };
    }

    function collapse(next) {
      return setCollapsed(next, true);
    }

    function renderCollapsed() {
      if (!dom) return;
      dom.rail.hidden = collapsed;
      dom.pill.hidden = !collapsed;
      // The toast column stands beside an open rail and in the corner with the
      // rail closed, so putting the rail away moves it back.
      publishRailAllowance();
    }

    function isCollapsed() {
      return collapsed;
    }

    // -------------------------------------------------------------------------
    // Putting the keyboard in the rail
    // -------------------------------------------------------------------------
    //
    // A reviewer who opened the panel with a chord never touched the mouse, so
    // leaving the focus out on the page would hand them a panel they then have
    // to Tab their way into past everything the page has. The first focusable
    // control in the OPEN TAB is the answer rather than the first in the whole
    // rail: the tab strip and the head sit above every pane, so focusing the
    // rail's first control at all would land on the same button whichever list
    // the reviewer was reading. The pane comes first, and the rail as a whole is
    // the fallback for a pane with nothing in it yet.
    var FOCUSABLE = [
      "a[href]",
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      '[contenteditable="true"]',
      '[tabindex]:not([tabindex="-1"])'
    ].join(",");

    /** Is this node actually on screen, rather than inside something hidden? */
    function isShown(node) {
      if (!node || node.hidden === true) return false;
      if (typeof node.getClientRects !== "function") return true;
      return node.getClientRects().length > 0;
    }

    // skipFilter: pass over the pane head (filter, search). It is the header, like
    // the tab strip, and the reviewer opened the rail to reach a card.
    function firstFocusableIn(root, skipFilter) {
      if (!root || typeof root.querySelectorAll !== "function") return null;
      var found = root.querySelectorAll(FOCUSABLE);
      for (var i = 0; i < found.length; i += 1) {
        if (skipFilter && typeof found[i].closest === "function" && found[i].closest(".panehead")) continue;
        if (isShown(found[i]) && typeof found[i].focus === "function") return found[i];
      }
      return null;
    }

    /**
     * Put the keyboard on the first control in the open tab.
     *
     * A no-op while the rail is away, because there is nothing to focus and
     * focusing the pill instead would be the tool answering a question the
     * reviewer did not ask.
     *
     * @returns {boolean} whether anything took the focus
     */
    function focusFirstControl() {
      if (!dom || collapsed || presenting) return false;
      var pane = dom.panes ? dom.panes[activeTab] : null;
      var node = firstFocusableIn(pane, true) || firstFocusableIn(dom.rail);
      if (!node) return false;
      try {
        node.focus();
      } catch (err) {
        return false;
      }
      return dom.shadow.activeElement === node;
    }

    /**
     * What inside the rail holds the keyboard right now, as plain data.
     *
     * A closed root has no selector from outside, so a test (and anyone
     * debugging) can only ask the rail. Same shape as gripInfo and menuInfo and
     * for the same reason.
     *
     * THE RAIL, not the whole surface. The pill, the toasts and the anchored
     * comment boxes share this root, and a reviewer typing into a comment box is
     * not a reviewer with the keyboard in the panel: the caller that closes the
     * panel from a chord reads this to decide whether it has focus to hand back,
     * and a comment box mid-sentence must not have it taken away.
     *
     * @returns {(object|null)} null when the rail holds no focus at all
     */
    /**
     * Take the keyboard out of the rail, by name.
     *
     * Hiding the rail usually blurs whatever was inside it, and "usually" is the
     * whole problem. Firefox leaves the focus where it was while its own window
     * is in the background, and a closed root reports its HOST as the page's
     * activeElement, so the caller that puts the panel away cannot even tell
     * that the keyboard is still in it: the reviewer's next keystroke goes to
     * the library rather than to the page. The root itself names the node that
     * holds the focus, so blurring that node is the one reading that does not
     * depend on the engine.
     *
     * @returns {boolean} true when this actually took the focus off something
     */
    function releaseFocus() {
      if (!dom || !dom.shadow) return false;
      var node = dom.shadow.activeElement;
      if (!node || typeof node.blur !== "function") return false;
      try {
        node.blur();
      } catch (err) {
        return false;
      }
      return dom.shadow.activeElement !== node;
    }

    function focusedControl() {
      if (!dom || !dom.shadow) return null;
      var node = dom.shadow.activeElement;
      if (!node || !dom.rail.contains(node)) return null;
      return {
        tag: node.tagName,
        className: typeof node.className === "string" ? node.className : "",
        label: node.getAttribute ? node.getAttribute("aria-label") : null,
        inPane: !!(dom.panes && dom.panes[activeTab] && dom.panes[activeTab].contains(node))
      };
    }

    // -------------------------------------------------------------------------
    // Dragging the rail wider
    // -------------------------------------------------------------------------
    //
    // Ken: "some of these responses are getting quite thorough and long, so the
    // chat rail should be drag-expandable: you should be able to drag the edge
    // of it to expand it horizontally so you can read more."
    //
    // The rail is fixed to the right edge of the viewport, so widening it moves
    // its LEFT edge and changes nothing about the page underneath (D8). What it
    // does change is how much room the other surfaces have to leave: the
    // anchored comment box, the selection pill and the toast column all keep
    // clear of the rail, and until now they did it against a number typed into
    // comments.js. The rail publishes the number instead; see
    // publishRailAllowance.

    function readWidthPreference() {
      if (!reviewId || !store || typeof store.readUiPreferences !== "function") return null;
      try {
        return store.readUiPreferences(reviewId).width || null;
      } catch (err) {
        return null;
      }
    }

    /** The default width, in pixels, for a viewport. The stylesheet's clamp. */
    function defaultRailWidth(viewWidth) {
      if (!isFinite(viewWidth) || viewWidth <= 0) return RAIL_DEFAULT_MAX;
      var want = (viewWidth * RAIL_DEFAULT_VW) / 100;
      return Math.min(RAIL_DEFAULT_MAX, Math.max(RAIL_DEFAULT_MIN, want));
    }

    /** The viewport width the rail is in, or null with nothing on screen. */
    function railViewWidth() {
      var view = dom ? viewportOf(dom.rail) : null;
      return view ? view.w : null;
    }

    /**
     * How wide the rail is RIGHT NOW, measured where that is possible.
     *
     * Measured rather than computed, because the default width is a CSS clamp
     * and the browser is the only thing that knows what it came out as. A
     * collapsed rail cannot be measured (it is display:none), so its width is
     * computed from the same numbers the stylesheet was built from.
     */
    function currentRailWidth() {
      if (dom && !dom.rail.hidden) {
        var rect = dom.rail.getBoundingClientRect();
        if (rect && rect.width > 0) return rect.width;
      }
      var view = railViewWidth();
      var chosen = clampRailWidth(railWidth, view);
      return chosen === null ? defaultRailWidth(view === null ? NaN : view) : chosen;
    }

    /**
     * Tell everything that has to keep clear of the rail how much room it takes.
     *
     * ONE NUMBER, ONE PLACE. It goes on the library's one page-level host as a
     * custom property (highlight.RAIL_ALLOWANCE_PROP), which is the only thing
     * the rail's closed root and the comment boxes' closed root both touch.
     * comments.js reads it back for the anchored box and the selection pill;
     * the toast column is the rail's own, so it is moved here.
     */
    function publishRailAllowance() {
      if (!dom) return null;
      var allowance = Math.round(currentRailWidth() + RAIL_EDGE_GAP);
      if (dom.surfaceHost && dom.surfaceHost.style) {
        dom.surfaceHost.style.setProperty(highlightModule.RAIL_ALLOWANCE_PROP, allowance + "px");
      }
      placeToasts(allowance);
      widthHandlers.forEach(function (fn) {
        try {
          fn(allowance);
        } catch (err) {
          // One bad listener must never leave a drag half applied.
        }
      });
      return allowance;
    }

    /**
     * The toast column, clear of the rail it used to sit on top of.
     *
     * It was top-right and overlapped the open rail deliberately: a toast is on
     * screen for seconds and the rail was a known width. A rail the reviewer
     * can drag to most of the window makes that a toast landing on the card it
     * is telling them about, so with the rail OPEN the column now stands beside
     * it. With the rail collapsed nothing is in the way and the column goes
     * back to the corner, which is the case the toast exists for.
     */
    function placeToasts(allowance) {
      if (!dom || !dom.toastHost) return;
      if (collapsed) {
        dom.toastHost.style.right = "";
        dom.toastHost.style.maxWidth = "";
        return;
      }
      var view = railViewWidth();
      var right = allowance + TOAST_RAIL_GAP;
      dom.toastHost.style.right = right + "px";
      // The stylesheet's own min(480px, 100vw - 32px) does not know about the
      // offset, so a wide rail would push the column off the left edge.
      if (view !== null) {
        dom.toastHost.style.maxWidth = Math.max(TOAST_MIN_WIDTH, view - right - RAIL_EDGE_GAP) + "px";
      }
    }

    /** What the grip says about itself, once the width is known. */
    function paintGrip() {
      if (!dom || !dom.grip) return;
      var view = railViewWidth();
      var width = Math.round(currentRailWidth());
      var max = clampRailWidth(view === null ? RAIL_MIN_WIDTH : view, view);
      dom.grip.setAttribute("aria-valuenow", String(width));
      dom.grip.setAttribute("aria-valuemax", String(max === null ? width : max));
      dom.grip.setAttribute("aria-valuetext", width + " pixels wide");
    }

    /**
     * Put the chosen width on the rail.
     *
     * Clamped HERE rather than when it was stored, so a window that shrank
     * gives back a rail that fits and a window that grows again gives back the
     * width the reviewer actually chose.
     */
    function applyRailWidth() {
      if (!dom) return null;
      var want = clampRailWidth(railWidth, railViewWidth());
      // "" and not a number: an untouched rail keeps the stylesheet's clamp,
      // which is the thing a reset goes back to.
      dom.rail.style.width = want === null ? "" : want + "px";
      publishRailAllowance();
      paintGrip();
      return want;
    }

    /**
     * Set the rail's width. null is "back to the default".
     *
     * @param {number|null} next    the width in pixels, or null for the default
     * @param {Object} [options]    persist:false for a width mid-drag
     */
    function setRailWidth(next, options) {
      var opts = options || {};
      railWidth = next === null || next === undefined ? null : clampRailWidth(next, railViewWidth());
      var applied = applyRailWidth();
      if (opts.persist !== false) persistCollapsedPreference();
      return applied;
    }

    /** The rail's own width in pixels, measured. */
    function width() {
      return dom ? Math.round(currentRailWidth()) : null;
    }

    /** How much room from the right edge is the rail's, in pixels. */
    function railAllowance() {
      return Math.round(currentRailWidth() + RAIL_EDGE_GAP);
    }

    /** Tell me when the rail's width changes. Returns an unsubscribe. */
    function onWidth(fn) {
      if (typeof fn !== "function") throw new TypeError("onWidth: a function is required");
      widthHandlers.push(fn);
      return function () {
        var at = widthHandlers.indexOf(fn);
        if (at !== -1) widthHandlers.splice(at, 1);
      };
    }

    function endGripDrag(event) {
      if (!gripDrag) return;
      if (event && event.pointerId !== undefined && event.pointerId !== gripDrag.id) return;
      if (dom && dom.grip) {
        dom.grip.removeAttribute("data-lahe-dragging");
        try {
          if (typeof dom.grip.releasePointerCapture === "function") {
            dom.grip.releasePointerCapture(gripDrag.id);
          }
        } catch (err) {
          // The capture is already gone, which is the state we wanted.
        }
      }
      if (dom) dom.rail.removeAttribute("data-lahe-resizing");
      gripDrag = null;
      persistCollapsedPreference();
    }

    /** Escape: the width goes back to what it was when the drag started. */
    function cancelGripDrag() {
      if (!gripDrag) return false;
      railWidth = gripDrag.was;
      applyRailWidth();
      endGripDrag();
      return true;
    }

    function stepRailWidth(by) {
      setRailWidth(currentRailWidth() + by);
    }

    function onGripKey(event) {
      var key = event.key;
      if (key === "ArrowLeft") {
        // LEFT GROWS. The rail's left edge is the one that moves, so left is
        // the direction the reviewer drags to make it wider.
        stepRailWidth(RAIL_KEY_STEP);
      } else if (key === "ArrowRight") {
        stepRailWidth(-RAIL_KEY_STEP);
      } else if (key === "Home") {
        setRailWidth(RAIL_MIN_WIDTH);
      } else if (key === "End") {
        var view = railViewWidth();
        setRailWidth(view === null ? RAIL_MIN_WIDTH : view);
      } else if (key === "Escape") {
        if (!cancelGripDrag()) return;
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    }

    function bindGrip(grip, shadow) {
      // POINTER EVENTS AND CAPTURE, and nothing bound on the page's document.
      // The library is a guest here (D8): the drag has to survive the pointer
      // outrunning an 8px strip without the page carrying a listener of ours.
      grip.addEventListener("pointerdown", function (event) {
        if (event.button !== undefined && event.button !== 0) return;
        if (!dom) return;
        var at = now();
        var doubled = at - gripPressedAt < GRIP_DOUBLE_MS;
        gripPressedAt = at;
        if (doubled) {
          // The second press of a double press: back to the default width, and
          // no drag, so the reviewer does not resize by a pixel on the way.
          endGripDrag();
          setRailWidth(null);
          event.preventDefault();
          return;
        }
        gripDrag = { id: event.pointerId, from: event.clientX, was: railWidth, width: currentRailWidth() };
        try {
          if (typeof grip.setPointerCapture === "function") grip.setPointerCapture(event.pointerId);
        } catch (err) {
          // No capture is a worse drag, not a broken one: the moves that land
          // on the grip still resize.
        }
        grip.setAttribute("data-lahe-dragging", "");
        dom.rail.setAttribute("data-lahe-resizing", "");
        // Stops the press becoming a text selection that runs across the page
        // the moment the pointer leaves the rail.
        event.preventDefault();
        // ...which also stops the press focusing the grip, so the focus is
        // moved by hand. Escape has to reach a keydown handler of ours to
        // abandon the drag, and a keyboard left on the page reaches none.
        try {
          grip.focus();
        } catch (err) {
          // A grip that cannot take focus still drags.
        }
      });

      grip.addEventListener("pointermove", function (event) {
        if (!gripDrag || event.pointerId !== gripDrag.id) return;
        // Leftwards is wider: the distance the pointer has travelled from where
        // the press landed, added to the width the rail had then.
        setRailWidth(gripDrag.width + (gripDrag.from - event.clientX), { persist: false });
        event.preventDefault();
      });

      grip.addEventListener("pointerup", endGripDrag);
      grip.addEventListener("pointercancel", endGripDrag);
      grip.addEventListener("keydown", onGripKey);
      // A browser that does deliver a dblclick here gets the same answer. Both
      // paths end at one width, so arriving twice costs nothing.
      grip.addEventListener("dblclick", function (event) {
        setRailWidth(null);
        event.preventDefault();
      });

      // Escape anywhere in the rail's own root ends a drag, because the pointer
      // is down on the grip and the keyboard is wherever the reviewer left it.
      shadow.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        if (cancelGripDrag()) {
          event.preventDefault();
          event.stopPropagation();
        }
      });
    }

    /**
     * What the grip is, for a caller outside the closed root: the specs' way in,
     * and the coordinates a real press uses.
     */
    function gripInfo() {
      if (!dom || !dom.grip) return { present: false, dragging: false, rect: null };
      var rect = dom.grip.getBoundingClientRect();
      return {
        present: true,
        dragging: !!gripDrag,
        label: dom.grip.getAttribute("aria-label"),
        role: dom.grip.getAttribute("role"),
        orientation: dom.grip.getAttribute("aria-orientation"),
        valueNow: Number(dom.grip.getAttribute("aria-valuenow")),
        valueMin: Number(dom.grip.getAttribute("aria-valuemin")),
        valueMax: Number(dom.grip.getAttribute("aria-valuemax")),
        focused: dom.shadow.activeElement === dom.grip,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      };
    }

    /** Put the keyboard on the grip, for a caller that cannot reach into it. */
    function focusGrip() {
      if (!dom || !dom.grip) return false;
      dom.grip.focus();
      return dom.shadow.activeElement === dom.grip;
    }

    // -------------------------------------------------------------------------
    // Toasts
    // -------------------------------------------------------------------------
    //
    // WHY THERE IS A TOAST AT ALL. Ken works with the rail collapsed, because
    // the rail is in the way of the page he is reviewing. That is the tool
    // working as designed, and it has one cost: an answer arriving on a card
    // behind a closed rail is an answer nobody reads. He told us what that cost
    // is in practice: "I forget to go look for answers and end up asking the
    // same questions again."
    //
    // So this file draws a small thing on the page when something arrives that
    // is worth stopping for. It knows nothing about replies: WHAT is worth
    // stopping for is decided in tab_done.js, by the same rule the tab badge
    // already uses, so there is one notion of important and not two.
    //
    // Three rules it will not bend:
    //
    //   ONE PER KEY     a toast is shown once. The caller passes the key (an
    //                   item plus which reply it is), so a reload replaying the
    //                   same folded reply cannot toast it a second time.
    //   THREE AT MOST   the rest collapse into "+N more". A column of toasts is
    //                   a second rail, which is the thing the reviewer closed.
    //   A QUESTION WAITS  sticky toasts have no timer at all. Everything else
    //                   leaves on its own after toastMs.
    //
    // -------------------------------------------------------------------------
    // WHAT THIS PROMISES THE PAGE UNDERNEATH
    // -------------------------------------------------------------------------
    //
    // Ken: "we need to be careful of it interacting with and preventing other
    // JavaScript on the page in a website." The tool is a guest, and a guest
    // that eats clicks or steals focus on somebody's real application is worse
    // than no notification at all. Six promises, each with the thing that keeps
    // it true, because a promise with no mechanism is a comment:
    //
    //  1. THE PAGE STAYS CLICKABLE. `.toasts` is pointer-events:none and only
    //     `.toast` turns it back on, so every pixel of the container that is not
    //     a toast box passes clicks straight through. `.toast__more` is a count
    //     with nothing to press, so it stays none too, and a toast mid-fade is
    //     set pointer-events:none the moment it starts leaving.
    //  2. FOCUS IS NEVER TAKEN. Nothing here calls focus(). A toast appearing
    //     leaves document.activeElement exactly where it was, so a half-typed
    //     form field on the page keeps the caret. Focus reaches a toast only if
    //     the reviewer tabs or clicks into one.
    //  3. NO DOCUMENT OR WINDOW LISTENERS. Every handler (click, keydown,
    //     mouseenter, mouseleave) is bound on the toast node itself. Escape is
    //     the one worth naming: the handler is on the toast, so it can only run
    //     with focus inside a toast, and the page's own Escape and an open
    //     comment box's Escape never reach it. preventDefault and
    //     stopPropagation are called only on events that started inside a toast.
    //  4. NO LAYOUT, NO SCROLL, NO OBSERVER. The container is position:fixed
    //     inside the closed shadow root, and the animation moves opacity and
    //     transform only. Nothing here scrolls anything, resizes anything, or
    //     touches the page host's size or attributes, so the page's own resize
    //     handlers and MutationObservers never see a toast arrive.
    //  5. NOTHING IS TOUCHED OUTSIDE THE SHADOW ROOT. Every node created and
    //     removed here is a child of dom.toastHost, which is inside the rail's
    //     own closed root.
    //  6. A DISMISSED TOAST IS GONE. It is removed from the DOM at the end of
    //     its fade (TOAST_OUT_MS), never left sitting at opacity 0 over page
    //     content.
    //  7. A SWIPE NEVER REACHES THE PAGE. All four pointer handlers are on the
    //     toast node, and the gesture is held with setPointerCapture on that
    //     same node, so a drag that outruns the toast still belongs to the
    //     toast and never becomes a drag, a selection, or a click on whatever
    //     is underneath. Nothing is bound to the document for it. The "+N more"
    //     line has no handlers at all and is pointer-events:none, so a swipe
    //     across it does nothing to anything.

    var toasts = [];
    var toastSeq = 0;
    var toastKeys = Object.create(null);
    // Nodes part way through their going-away fade. They are out of `toasts`
    // already, so they count for nothing; they are held only so the render pass
    // leaves them where they are instead of yanking them out mid-fade.
    var toastLeaving = [];
    // The live duration, so a test can shorten it. TOAST_MS is the only place
    // the real number is written.
    var toastMs = TOAST_MS;

    /**
     * Put a toast on the page.
     *
     * @param {object} spec
     * @param {string} spec.key     shown once per key, for the life of the rail
     * @param {string} spec.label   the short status word ("Question")
     * @param {string} spec.text    what the agent said, already bounded
     * @param {string} [spec.about] the words the item is about, one line
     * @param {boolean} [spec.sticky] true stays until clicked or dismissed
     * @param {function} [spec.onOpen] run when the reviewer clicks the toast
     * @returns {string|null} the toast id, or null when the key was already used
     */
    function showToast(spec) {
      var s = spec || {};
      toastSeq += 1;
      var key = s.key ? String(s.key) : "toast-" + String(toastSeq);
      if (toastKeys[key]) return null;
      toastKeys[key] = true;
      var toast = {
        id: "toast-" + String(toastSeq),
        key: key,
        label: String(s.label || ""),
        text: String(s.text || ""),
        about: String(s.about || ""),
        sticky: s.sticky === true,
        onOpen: typeof s.onOpen === "function" ? s.onOpen : null,
        // Told WHY it left, because the caller cares about the difference: a
        // reviewer who presses the X has dealt with it, and a toast that ran
        // out of time has not been dealt with by anyone.
        onGone: typeof s.onGone === "function" ? s.onGone : null,
        node: null,
        timer: null,
        paused: false,
        // The swipe: the gesture in progress, and whether the last press turned
        // into one (which is how the click handler knows not to open the card).
        drag: null,
        dragged: false
      };
      // Newest first, which is newest on top.
      toasts.unshift(toast);
      // The clock starts when it is VISIBLE, not when it is created (see
      // renderToasts), so a toast waiting its turn behind three others cannot
      // expire before anyone has laid eyes on it.
      renderToasts();
      return toast.id;
    }

    function toastById(id) {
      for (var i = 0; i < toasts.length; i += 1) {
        if (toasts[i].id === id) return toasts[i];
      }
      return null;
    }

    function clearToastTimer(toast) {
      var view = doc && doc.defaultView;
      if (toast.timer && view && typeof view.clearTimeout === "function") view.clearTimeout(toast.timer);
      toast.timer = null;
    }

    function armToast(toast) {
      clearToastTimer(toast);
      if (toast.sticky || toast.paused) return null;
      var view = doc && doc.defaultView;
      if (!view || typeof view.setTimeout !== "function") return null;
      // harness-allow-timer: a toast's own life, pinned at TOAST_MS. It is the
      // duration itself rather than a wait for something to happen, so there is
      // no condition to poll instead.
      toast.timer = view.setTimeout(function () {
        toast.timer = null;
        dismissToast(toast.id, TOAST_GONE.TIMEOUT);
      }, toastMs);
      return toast.timer;
    }

    /** The toast follows the pointer, and fades as it goes. */
    function paintToastDrag(node, dx) {
      node.style.transform = "translateX(" + Math.round(dx) + "px)";
      // Gone by about the point it would be released as a dismissal, so the
      // gesture tells the reviewer what it is going to do before they let go.
      var span = Math.max(1, toastSwipeThreshold(node.offsetWidth || 0));
      var fade = dx > 0 ? Math.min(0.75, dx / (span * 1.4)) : 0;
      node.style.opacity = String(1 - fade);
    }

    function releaseToastPointer(node, pointerId) {
      if (typeof node.releasePointerCapture !== "function") return false;
      try {
        node.releasePointerCapture(pointerId);
        return true;
      } catch (err) {
        return false;
      }
    }

    /** Not far enough, and not fast enough: it goes back where it was. */
    function springToastBack(node) {
      node.style.transition = reducedMotion()
        ? "none"
        : "transform " + String(TOAST_SPRING_MS) + "ms cubic-bezier(.2,.7,.3,1), opacity " +
          String(TOAST_SPRING_MS) + "ms ease-out";
      node.style.transform = "";
      node.style.opacity = "";
      return true;
    }

    /**
     * Thrown away: off the right edge it came in from, and gone.
     *
     * The SAME meaning as the X, deliberately. A reviewer who pushes a message
     * off the screen has dealt with it; if the tool treated that as "ignored"
     * the reply would come back later as neglect, which is the tool arguing
     * with a decision it just watched them make.
     */
    function flingToast(toast) {
      var node = toast.node;
      if (node && !reducedMotion()) {
        node.style.transition =
          "transform " + String(TOAST_OUT_MS) + "ms ease-out, opacity " + String(TOAST_OUT_MS) + "ms ease-out";
        node.style.transform = "translateX(" + String(Math.round((node.offsetWidth || 0) + 48)) + "px)";
        node.style.opacity = "0";
      }
      return dismissToast(toast.id, TOAST_GONE.USER);
    }

    /** Has this machine asked for less movement? */
    function reducedMotion() {
      var view = doc && doc.defaultView;
      if (!view || typeof view.matchMedia !== "function") return false;
      try {
        return view.matchMedia("(prefers-reduced-motion: reduce)").matches === true;
      } catch (err) {
        return false;
      }
    }

    /** Hovering holds it. The reviewer reading it is not the reviewer ignoring it. */
    function pauseToast(toast) {
      toast.paused = true;
      clearToastTimer(toast);
    }

    function resumeToast(toast) {
      if (!toast.paused) return;
      toast.paused = false;
      armToast(toast);
    }

    function dismissToast(id, reason) {
      var toast = toastById(id);
      if (!toast) return false;
      var why = reason || TOAST_GONE.USER;
      clearToastTimer(toast);
      var at = toasts.indexOf(toast);
      if (at !== -1) toasts.splice(at, 1);
      var node = toast.node;
      toast.node = null;
      if (toast.onGone) {
        try {
          toast.onGone(why);
        } catch (err) {
          // A bad listener must never leave a toast stuck on the page.
        }
      }
      // Out of the count at once, off the screen a fade later. The node stops
      // taking clicks the instant it starts leaving (the CSS sets
      // pointer-events:none), so the page under it is clickable through the
      // whole fade, and it is REMOVED at the end rather than left transparent.
      fadeOutNode(node);
      renderToasts();
      return true;
    }

    function fadeOutNode(node) {
      if (!node) return false;
      if (!node.parentNode) return false;
      var view = doc && doc.defaultView;
      if (!view || typeof view.setTimeout !== "function") {
        node.parentNode.removeChild(node);
        return true;
      }
      node.setAttribute("data-lahe-leaving", "true");
      toastLeaving.push(node);
      // harness-allow-timer: the going-away fade, pinned at TOAST_OUT_MS to
      // match the CSS transition. It is when to take the node out of the DOM,
      // not a wait for anything to happen.
      view.setTimeout(function () {
        dropLeavingNode(node);
      }, TOAST_OUT_MS);
      return true;
    }

    function dropLeavingNode(node) {
      var at = toastLeaving.indexOf(node);
      if (at !== -1) toastLeaving.splice(at, 1);
      if (node.parentNode) node.parentNode.removeChild(node);
      // The container hides itself again once the last node has actually gone,
      // so an emptied stack leaves nothing at all over the page.
      renderToasts();
      return true;
    }

    /** The reviewer pressed it: run what it was for, then take it away. */
    function openToast(id) {
      var toast = toastById(id);
      if (!toast) return false;
      var run = toast.onOpen;
      dismissToast(id);
      if (run) {
        try {
          run();
        } catch (err) {
          // A toast that cannot navigate must still go away when pressed.
        }
      }
      return true;
    }

    function clearToasts() {
      toasts.slice().forEach(function (toast) {
        clearToastTimer(toast);
        if (toast.node && toast.node.parentNode) toast.node.parentNode.removeChild(toast.node);
        toast.node = null;
      });
      toasts = [];
      toastLeaving.slice().forEach(dropLeavingNode);
      renderToasts();
      return true;
    }

    /** The dom went with the old root; the toasts did not. Draw them again. */
    function remountToasts() {
      toastLeaving = [];
      toasts.forEach(function (toast) {
        toast.node = null;
        toast.paused = false;
      });
      // renderToasts arms what is visible and leaves the queue cold, so there
      // is nothing to arm by hand here.
      renderToasts();
      return toasts.length;
    }

    function toastNodeFor(toast) {
      if (toast.node) return toast.node;
      var node = el("div", "toast");
      markers.markChrome(node);
      node.setAttribute("role", "status");
      node.setAttribute("data-lahe-toast", toast.id);
      node.setAttribute("data-lahe-sticky", toast.sticky ? "true" : "false");
      node.tabIndex = 0;

      var body = el("span", "toast__body");
      body.appendChild(el("span", "toast__label", toast.label));
      body.appendChild(el("span", "toast__text", toast.text));
      body.appendChild(el("span", "toast__about", toast.about));
      node.appendChild(body);

      var close = el("button", "toast__x", "×");
      close.setAttribute("type", "button");
      close.setAttribute("aria-label", "Dismiss");
      close.addEventListener("click", function (event) {
        event.stopPropagation();
        dismissToast(toast.id);
      });
      node.appendChild(close);

      node.addEventListener("click", function () {
        // A swipe ends in a click, because the pointer went down and up on the
        // same element. Without this the reviewer pushes the toast away and the
        // rail opens on the card for their trouble. The flag is cleared on the
        // NEXT pointerdown rather than here, so nothing else can clear it early.
        if (toast.dragged) return;
        openToast(toast.id);
      });

      // --- the swipe ----------------------------------------------------------
      //
      // Pointer events, so the mouse and the finger are one set of handlers,
      // and all four of them are on THIS node. Capture keeps the gesture alive
      // when the pointer outruns the toast; nothing is ever bound to the
      // document, so a swipe cannot reach the page underneath.
      node.addEventListener("pointerdown", function (event) {
        if (event.button !== undefined && event.button !== 0) return;
        // The X is a button and stays one. A press on it is not a gesture.
        if (event.target && typeof event.target.closest === "function" && event.target.closest(".toast__x")) return;
        toast.dragged = false;
        toast.drag = {
          id: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          dx: 0,
          lastX: event.clientX,
          lastAt: now(),
          velocity: 0,
          moved: false
        };
        if (typeof node.setPointerCapture === "function") {
          try {
            node.setPointerCapture(event.pointerId);
          } catch (err) {
            // Not fatal: without capture a fast drag off the node simply ends.
          }
        }
      });

      node.addEventListener("pointermove", function (event) {
        var drag = toast.drag;
        if (!drag || event.pointerId !== drag.id) return;
        var dx = event.clientX - drag.startX;
        var dy = event.clientY - drag.startY;
        if (!drag.moved) {
          if (Math.abs(dx) <= TOAST_SWIPE_SLOP) return;
          // A mostly vertical drag is the reviewer scrolling the page with the
          // pointer over a toast. The page keeps it.
          if (Math.abs(dy) > Math.abs(dx)) {
            toast.drag = null;
            return;
          }
          drag.moved = true;
          toast.dragged = true;
          // The arrival animation fills forwards, and a filled animation beats
          // an inline transform, so it has to be out of the way before the
          // toast can follow the pointer at all.
          node.style.animation = "none";
          node.style.transition = "none";
          node.setAttribute("data-lahe-dragging", "true");
          // A toast being handled is not a toast being ignored.
          pauseToast(toast);
        }
        sampleSwipeVelocity(drag, event.clientX, now());
        // Rightward is the gesture. Leftward gives a little and no more, so the
        // toast feels attached to the pointer rather than nailed down, without
        // ever suggesting there is something to find over there.
        drag.dx = dx > 0 ? dx : Math.max(-14, dx * 0.2);
        paintToastDrag(node, drag.dx);
        if (typeof event.preventDefault === "function") event.preventDefault();
      });

      node.addEventListener("pointerup", function (event) {
        var drag = toast.drag;
        if (!drag || event.pointerId !== drag.id) return;
        toast.drag = null;
        releaseToastPointer(node, event.pointerId);
        node.removeAttribute("data-lahe-dragging");
        // Never past the dead zone: that was a click, and the click handler is
        // about to run and open the card, which is what it has always done.
        if (!drag.moved) return;
        if (shouldDismissSwipe({ dx: drag.dx, velocity: drag.velocity, width: node.offsetWidth || 0 })) {
          flingToast(toast);
          return;
        }
        springToastBack(node);
        resumeToast(toast);
      });

      node.addEventListener("pointercancel", function (event) {
        var drag = toast.drag;
        if (!drag || event.pointerId !== drag.id) return;
        toast.drag = null;
        releaseToastPointer(node, event.pointerId);
        node.removeAttribute("data-lahe-dragging");
        springToastBack(node);
        resumeToast(toast);
      });

      node.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openToast(toast.id);
          return;
        }
        // ESCAPE IS THE PAGE'S FIRST. This handler is on the toast, so it only
        // ever runs with focus inside one: a comment box's Escape and the
        // page's own Escape never reach here.
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          dismissToast(toasts.length ? toasts[0].id : toast.id);
        }
      });
      node.addEventListener("mouseenter", function () {
        pauseToast(toast);
      });
      node.addEventListener("mouseleave", function () {
        resumeToast(toast);
      });

      toast.node = node;
      return node;
    }

    /**
     * Put the stack in order, moving as little as possible.
     *
     * A NODE ALREADY IN PLACE IS NEVER MOVED. Re-parenting an element restarts
     * its CSS animation, so a rebuild-everything render made every standing
     * toast slide in again each time a new one arrived, and it would rip a
     * toast out from under its own fade. Newest first, inserted ahead of the
     * one it is newer than; everything else stays put.
     *
     * Everything this touches is a child of dom.toastHost, inside the closed
     * root. Nothing outside the shadow root is read or written.
     */
    function renderToasts() {
      if (!dom || !dom.toastHost) return false;
      var host = dom.toastHost;
      var shown = toasts.slice(0, TOAST_MAX);
      // THE STACK CYCLES. A toast queued behind the cap has no clock, and gets
      // one the moment it comes into view, so every message is eventually seen
      // rather than three being shown and the rest quietly expiring off screen.
      toasts.forEach(function (toast, index) {
        if (index < TOAST_MAX) {
          if (!toast.timer && !toast.sticky && !toast.paused) armToast(toast);
        } else {
          clearToastTimer(toast);
        }
      });
      var live = [];
      // The count line is created once and lives at the end, so it is the thing
      // the oldest visible toast is inserted before.
      var anchor = dom.toastMore;
      for (var i = shown.length - 1; i >= 0; i -= 1) {
        var node = toastNodeFor(shown[i]);
        if (node.parentNode !== host) host.insertBefore(node, anchor);
        anchor = node;
        live.push(node);
      }
      // Anything left that is neither live, nor fading, nor the count line is a
      // toast that has been pushed past the cap.
      Array.prototype.slice.call(host.childNodes).forEach(function (child) {
        if (child === dom.toastMore) return;
        if (live.indexOf(child) !== -1) return;
        if (toastLeaving.indexOf(child) !== -1) return;
        host.removeChild(child);
      });
      var hidden = toasts.length - shown.length;
      dom.toastMore.textContent = hidden > 0 ? "+" + String(hidden) + " more" : "";
      dom.toastMore.hidden = hidden < 1;
      host.hidden = toasts.length === 0 && toastLeaving.length === 0;
      return true;
    }

    /**
     * What is on screen, for a spec that cannot reach into a closed root.
     *
     * Geometry as well as text, so a test clicks the real thing at real
     * coordinates rather than calling openToast and proving nothing about
     * whether the toast was clickable.
     */
    function toastInfo() {
      return {
        count: toasts.length,
        more: Math.max(0, toasts.length - TOAST_MAX),
        toasts: toasts.map(function (toast, index) {
          var rect = toast.node && typeof toast.node.getBoundingClientRect === "function"
            ? toast.node.getBoundingClientRect()
            : null;
          // The close control's own geometry. A spec presses the X the way a
          // reviewer does, at real coordinates, rather than calling the
          // dismissal and proving nothing about whether the button was there.
          var closeNode = toast.node ? toast.node.querySelector(".toast__x") : null;
          var closeRect = closeNode ? closeNode.getBoundingClientRect() : null;
          return {
            closeRect: closeRect
              ? { x: closeRect.x, y: closeRect.y, width: closeRect.width, height: closeRect.height }
              : null,
            id: toast.id,
            key: toast.key,
            label: toast.label,
            text: toast.text,
            about: toast.about,
            sticky: toast.sticky,
            paused: toast.paused,
            armed: !!toast.timer,
            visible: index < TOAST_MAX,
            rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null
          };
        })
      };
    }

    /** Read the auto-dismiss duration, or set it. A test shortens it; nothing else does. */
    function toastDuration(ms) {
      if (typeof ms === "number" && ms > 0) toastMs = ms;
      return toastMs;
    }

    // -------------------------------------------------------------------------
    // Carrying the rail across a reload the tool itself started
    // -------------------------------------------------------------------------
    //
    // Ken clicked a toast, the rail opened on the card, and two seconds later
    // the agent rebuilt the page for a different review. LAHE reloaded, the rail
    // came back in its default state, and the card he was reading "disappeared
    // out from in front of me".
    //
    // The reload is right and the scroll position is already carried (see
    // sync.js's viewport marker). This is the same promise for the rail: what
    // was open stays open, on the same tab, scrolled to the same place, with the
    // same card focused. It is the LIVE state, not the stored preference: a rail
    // opened by a toast is open whatever the reviewer's usual choice is.
    //
    // A reviewer's own reload is untouched. Only the marker sync.js writes on
    // the way out is consumed, and only once.

    /** What is on screen right now, as plain data. */
    function railState() {
      var pane = dom && dom.panes ? dom.panes[activeTab] : null;
      return {
        collapsed: collapsed,
        tab: activeTab,
        scroll: pane && typeof pane.scrollTop === "number" ? Math.round(pane.scrollTop) : 0,
        focused: focusedCardId()
      };
    }

    /**
     * Put it back, exactly.
     *
     * The collapse is applied WITHOUT persisting: this is restoring what was on
     * screen, not recording a new decision, and writing it back as a preference
     * would turn "a toast opened the rail once" into "the rail is open now".
     *
     * @param {object} state from railState, across a reload
     * @returns {object} what could actually be applied
     */
    function applyRailState(state) {
      var s = state || {};
      var done = { collapsed: false, tab: null, scroll: false, focused: null };
      if (typeof s.collapsed === "boolean") {
        setCollapsed(s.collapsed, false);
        done.collapsed = true;
      }
      if (s.tab && TABS.indexOf(s.tab) !== -1) {
        selectTab(s.tab);
        done.tab = s.tab;
      }
      var pane = dom && dom.panes ? dom.panes[activeTab] : null;
      if (pane && typeof s.scroll === "number" && s.scroll >= 0) {
        pane.scrollTop = s.scroll;
        done.scroll = true;
      }
      if (s.focused) {
        var node = cardNode(s.focused);
        if (node && typeof node.focus === "function") {
          node.tabIndex = -1;
          if (typeof node.scrollIntoView === "function") node.scrollIntoView({ block: "nearest" });
          node.focus();
          done.focused = s.focused;
        }
      }
      return done;
    }

    // Rects for both, plus the overlap answer, because "never overlaps" is a
    // geometric claim and a test should be able to check it as one.
    function geometry() {
      if (!dom) {
        return {
          railVisible: false,
          pillVisible: false,
          pillTitle: "",
          pillCount: "",
          pillJewel: "",
          overlap: false,
          rail: null,
          pill: null
        };
      }
      var railRect = dom.rail.hidden ? null : dom.rail.getBoundingClientRect();
      var pillRect = dom.pill.hidden ? null : dom.pill.getBoundingClientRect();
      var overlap = false;
      if (railRect && pillRect) {
        overlap =
          railRect.left < pillRect.right &&
          pillRect.left < railRect.right &&
          railRect.top < pillRect.bottom &&
          pillRect.top < railRect.bottom;
      }
      return {
        railVisible: !!railRect,
        pillVisible: !!pillRect,
        // What the pill says on hover, which is where the chord is taught to a
        // reviewer looking at a page with the panel away.
        pillTitle: dom.pill.title || "",
        // The burn-down the pill shows, as the reviewer reads it: "3 (7)", or
        // "" on a page nothing has been written on yet.
        pillCount: dom.pillCount.hidden ? "" : dom.pillCount.textContent,
        // The jewel, as the reviewer reads it: "2", or "" when there is nothing
        // waiting. Empty is the honest answer for a hidden jewel and for a pill
        // that is not on screen at all.
        pillJewel: dom.pill.hidden || dom.pillJewel.hidden ? "" : dom.pillJewel.textContent,
        overlap: overlap,
        rail: railRect ? { top: railRect.top, right: railRect.right, bottom: railRect.bottom, left: railRect.left } : null,
        pill: pillRect ? { top: pillRect.top, right: pillRect.right, bottom: pillRect.bottom, left: pillRect.left } : null
      };
    }

    return {
      TAB: TAB,
      TABS: TABS,
      FILTER: FILTER,
      FILTERS: FILTERS,
      setActiveFilter: setActiveFilter,
      currentFilter: currentFilter,
      openFilterPopover: openFilterPopover,
      closeFilterPopover: closeFilterPopover,
      filterPopoverIsOpen: filterPopoverIsOpen,
      revealCard: revealCard,
      setSearch: setSearch,
      searchFor: searchFor,
      STATUS: STATUS,
      STATUS_TEXT: STATUS_TEXT,
      STATUS_SHORT: STATUS_SHORT,
      AGENT_STATE: AGENT_STATE,
      AGENT_TEXT: AGENT_TEXT,
      setAgentLiveness: setAgentLiveness,
      agentState: getAgentState,
      agentLine: agentLine,
      statusLine: statusLine,
      statusLineInfo: statusLineInfo,
      // The overdue wait, made prominent: the banner, the late cards, and the
      // one button that copies a handoff message for a new agent.
      waitBanner: function () {
        return waitBanner();
      },
      waitBannerInfo: waitBannerInfo,
      cardWait: cardWait,
      cardWaitInfo: cardWaitInfo,
      pillWait: function () {
        return pillWait();
      },
      pillWaitInfo: pillWaitInfo,
      copyHandoff: copyHandoff,
      // Hold: queue several comments, release them to the agent at once
      // (docs/features/20260917.01_hold_toggle). isHeld/setHeld read and
      // write through the store, exactly like isCollapsed/collapse above;
      // setHeld(false) is what runs the "hold-release" action a host wires to
      // sync.flush({force: true}).
      isHeld: isHeldNow,
      setHeld: setHeldState,
      heldCount: heldQueuedCount,
      holdInfo: holdInfo,
      statusRowCount: statusRowCount,
      LIMIT_SEPARATE_STORAGE_NO_HELPER: LIMIT_SEPARATE_STORAGE_NO_HELPER,
      SHEET_ATTR: SHEET_ATTR,
      mount: mount,
      unmount: unmount,
      isMounted: isMounted,
      ensureStyleSheet: ensureStyleSheet,
      refreshScheme: refreshScheme,
      setReview: setReview,
      collapse: collapse,
      isCollapsed: isCollapsed,
      onCollapse: onCollapse,
      focusFirstControl: focusFirstControl,
      focusedControl: focusedControl,
      releaseFocus: releaseFocus,
      // Present mode: the whole library off the screen, and still working.
      PRESENT: PRESENT,
      setPresenting: setPresenting,
      isPresenting: isPresenting,
      onPresent: onPresent,
      onSendKey: onSendKey,
      // The rail's width, and the room everything else leaves for it.
      width: width,
      setWidth: setRailWidth,
      railAllowance: railAllowance,
      onWidth: onWidth,
      gripInfo: gripInfo,
      focusGrip: focusGrip,
      geometry: geometry,
      // What is on screen, and putting it back after a reload the tool started.
      railState: railState,
      applyRailState: applyRailState,
      selectTab: selectTab,
      currentTab: currentTab,
      onTabSelect: onTabSelect,
      onCardActivate: onCardActivate,
      activateCard: activateCard,
      // Folding a card to one line, and the seam that says it happened.
      isCardCollapsed: isCardCollapsed,
      setCardCollapsed: setCardCollapsed,
      toggleCardCollapsed: toggleCardCollapsed,
      setCardsCollapsed: setCardsCollapsed,
      collapsedCardIds: collapsedCardIds,
      onCardCollapse: onCardCollapse,
      onCardClose: onCardClose,
      cardStateInfo: cardStateInfo,
      setTabNewCount: setTabNewCount,
      tabNewCount: tabNewCount,
      pillNewCount: pillNewCount,
      tabBody: tabBody,
      upsertCard: upsertCard,
      batchCards: batchCards,
      paneForItem: paneForItem,
      getCard: getCard,
      cardNode: cardNode,
      cardBody: cardBody,
      attachCardNode: attachCardNode,
      prependCardNode: prependCardNode,
      attachCardContinuation: attachCardContinuation,
      detachCardNode: detachCardNode,
      removeCard: removeCard,
      releaseCard: releaseCard,
      setCardState: setCardState,
      setCardBadge: setCardBadge,
      setRefusalSource: setRefusalSource,
      refreshCard: refreshCard,
      clearCardBadge: clearCardBadge,
      cardBadges: cardBadges,
      setAgentMessage: setAgentMessage,
      setCardNotice: setCardNotice,
      holdsFocus: holdsFocus,
      focusedCardId: focusedCardId,
      activeElementInfo: activeElementInfo,
      cardIds: cardIds,
      countFor: countFor,
      chipControls: chipControls,
      failures: failuresApi,
      onAction: onAction,
      menuInfo: menuInfo,
      menuIsOpen: menuIsOpen,
      // The Document style button and its dropdown
      // (docs/features/20260930.01_style_switcher).
      DOCUMENT_STYLE: DOCUMENT_STYLE,
      setStyleAvailable: setStyleAvailable,
      setPdfEnabled: setPdfEnabled,
      pdfInfo: pdfInfo,
      setStyleView: setStyleView,
      onStylePanel: onStylePanel,
      openStylePanel: openStylePanel,
      closeStylePanel: closeStylePanel,
      toggleStylePanel: toggleStylePanel,
      stylePanelInfo: stylePanelInfo,
      // The primary button, pressed even while it is hidden, for a caller
      // proving a second press sends nothing (V13).
      clickStyleAsk: function () {
        if (!dom || !dom.styleAsk) return null;
        dom.styleAsk.click();
        return true;
      },
      // End review (D10). promptEndReview is what boot calls once it knows what
      // is unfinished; the door on the rail runs the registered "end" action,
      // which is what calls it.
      promptEndReview: promptEndReview,
      cancelEndReview: cancelEndReview,
      endInfo: endInfo,
      // The door, pressed, for a caller with no on-screen geometry to click.
      clickEnd: function () {
        if (!dom || !dom.endBtn) return null;
        dom.endBtn.click();
        return true;
      },
      // The toast surface. What is worth toasting is not decided here; see the
      // Toasts section above.
      showToast: showToast,
      dismissToast: dismissToast,
      openToast: openToast,
      clearToasts: clearToasts,
      toastInfo: toastInfo,
      toastDuration: toastDuration,
      TOAST_MS: TOAST_MS,
      TOAST_MAX: TOAST_MAX,
      TOAST_OUT_MS: TOAST_OUT_MS,
      TOAST_GONE: TOAST_GONE,
      openMenu: openMenu,
      closeMenu: closeMenu,
      showRefusal: showRefusal,
      hideRefusal: hideRefusal,
      markRefusalPending: markRefusalPending,
      refusalShown: refusalShown,
      refusalButtonInfo: refusalButtonInfo,
      refusalWordsInfo: refusalWordsInfo,
      dismissRefusal: dismissRefusal,
      nudgeRefusal: nudgeRefusal,
      // Self-report for the closed root: is the panel mid-nudge right now?
      refusalNudged: function () {
        return !!(dom && dom.refusal.getAttribute("data-nudge") === "true");
      },
      renderNoteInfo: renderNoteInfo,
      setStatusLine: setStatusLine,
      getStatusLine: getStatusLine,
      statusText: statusText,
      setLimitNote: setLimitNote
    };
  }

  var shared = createRail();

  return {
    PRESENT: PRESENT,
    PDF: PDF,
    MARK_DONE: MARK_DONE,
    // Folding a card to one line: the attributes the rule is written in, the
    // icon both disclosures wear, and the pure line builder.
    FOLD_ALL: FOLD_ALL,
    CARD_COLLAPSED_ATTR: CARD_COLLAPSED_ATTR,
    CARD_UNSEEN_ATTR: CARD_UNSEEN_ATTR,
    CARD_UNREAD_ATTR: CARD_UNREAD_ATTR,
    CARD_ASKING_ATTR: CARD_ASKING_ATTR,
    DOT_WORDS: DOT_WORDS,
    HELPER_RESTART_MESSAGE: HELPER_RESTART_MESSAGE,
    paintSendButton: highlightModule.paintSendButton,
    paintSendForField: highlightModule.paintSendForField,
    setLocked: highlightModule.setLocked,
    isLocked: highlightModule.isLocked,
    isTypingKey: highlightModule.isTypingKey,
    COLLAPSED_LINE_MAX: COLLAPSED_LINE_MAX,
    CHEVRON_ICON: CHEVRON_ICON,
    collapsedLineText: collapsedLineText,
    runSummary: runSummary,
    emptyPageLines: emptyPageLines,
    isBlankStartDraft: isBlankStartDraft,
    isUnchangedDraft: isUnchangedDraft,
    isQuietDraft: isQuietDraft,
    clipAtWord: clipAtWord,
    TAB: TAB,
    TABS: TABS,
    FILTER: FILTER,
    FILTERS: FILTERS,
    FILTER_LABEL: FILTER_LABEL,
    FILTER_EMPTY: FILTER_EMPTY,
    HAND_EDIT_ATTR: HAND_EDIT_ATTR,
    isHandEditKind: isHandEditKind,
    choiceAnswerText: choiceAnswerText,
    SEARCH_PLACEHOLDER: SEARCH_PLACEHOLDER,
    searchMatches: searchMatches,
    searchEmptyText: searchEmptyText,
    STATUS: STATUS,
    STATUS_TEXT: STATUS_TEXT,
    STATUS_SHORT: STATUS_SHORT,
    AGENT_STATE: AGENT_STATE,
    AGENT_TEXT: AGENT_TEXT,
    LIMIT_SEPARATE_STORAGE_NO_HELPER: LIMIT_SEPARATE_STORAGE_NO_HELPER,
    TOAST_MS: TOAST_MS,
    TOAST_MAX: TOAST_MAX,
    TOAST_OUT_MS: TOAST_OUT_MS,
    TOAST_GONE: TOAST_GONE,
    // Swipe to dismiss: the numbers, and the one decision, pure so the feel can
    // be argued about in a unit test rather than by dragging things.
    TOAST_SWIPE_SLOP: TOAST_SWIPE_SLOP,
    TOAST_FLING_MIN_PX: TOAST_FLING_MIN_PX,
    SWIPE_VELOCITY_WINDOW_MS: SWIPE_VELOCITY_WINDOW_MS,
    sampleSwipeVelocity: sampleSwipeVelocity,
    TOAST_SWIPE_FRACTION: TOAST_SWIPE_FRACTION,
    TOAST_SWIPE_MAX_PX: TOAST_SWIPE_MAX_PX,
    TOAST_FLING_SPEED: TOAST_FLING_SPEED,
    toastSwipeThreshold: toastSwipeThreshold,
    shouldDismissSwipe: shouldDismissSwipe,
    END_REVIEW: END_REVIEW,
    endReviewCounts: endReviewCounts,
    unfinishedSentence: unfinishedSentence,
    SHEET_ATTR: SHEET_ATTR,
    RAIL_MIN_WIDTH: RAIL_MIN_WIDTH,
    RAIL_MAX_FRACTION: RAIL_MAX_FRACTION,
    RAIL_MAX_MARGIN: RAIL_MAX_MARGIN,
    RAIL_EDGE_GAP: RAIL_EDGE_GAP,
    RAIL_KEY_STEP: RAIL_KEY_STEP,
    RAIL_GRIP_LABEL: RAIL_GRIP_LABEL,
    clampRailWidth: clampRailWidth,
    timestampLabel: timestampLabel,
    captionTimeLabel: captionTimeLabel,
    fillTurn: fillTurn,
    setTurnTime: setTurnTime,
    paneForItem: paneForItem,
    createRail: createRail,
    shared: shared,
    OVERLAY_ROOT_ID: markers.OVERLAY_ROOT_ID,
    failureFor: failuresModule.failure
  };
});
