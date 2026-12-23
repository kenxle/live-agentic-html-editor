/*
 * read-when: Changing the rail's Done tab, or how an agent's answer or question appears on a card.
 */

// The Done tab's contents, what an agent's answer does to a card, and the
// treatment a question gets.
//
// Owner: 3A. The rail CHROME (the tab shell, the status line, the failure
// chips, the card API) is 1B's, in overlay.js, and nothing here edits it. This
// file is what the Done pane holds, plus the one thing that has to happen on
// the page when an agent answers: the reviewer finds out, on the item's own
// card, without reading a chat window (R34).
//
// ---------------------------------------------------------------------------
// Three rules, in the order they matter
// ---------------------------------------------------------------------------
//
//  1. AN AGENT'S QUESTION IS THE LOUDEST THING ON A CARD. Not a tinted label.
//     A question the reviewer scrolls past is a stalled agent: the agent is
//     blocked, the work is not moving, and nothing about a small colored word
//     says so. The treatment is below, and its rules are stated where they are
//     drawn rather than left to the CSS to imply.
//
//  2. A HANDLED ITEM IS KEPT AND REOPENABLE (R38). It loses its highlight and
//     moves to the Done tab; it is never deleted. Reopening is a lifecycle
//     transition the REVIEWER makes (handled -> ready, lifecycle.js's actor
//     column). It archives the completed exchange and posts the new revision
//     through the ordinary ready-item path.
//
//  3. AGENT TEXT IS ITS OWN TRUST CLASS. Plain text, bounded by
//     review_format's own bound with the marker visible, labelled with the name
//     from the reply itself (absent one, "agent"), and written with
//     textContent. It is never markup, never a link, and never presented as an
//     instruction to the reviewer.
//
// ---------------------------------------------------------------------------
// The question treatment, stated as design
// ---------------------------------------------------------------------------
//
// It borrows nothing new: one accent, the rail's own tokens, the rail's own
// type scale. What makes it loud is placement, size and a demand:
//
//   PLACEMENT   the card is pulled to the top of its pane (flex order) and
//               marked, so a question cannot sit below three finished items
//   RULE        a 3px accent rule down the whole block, full bleed to the
//               card's padding, which is the only element in the rail with one
//   NAME        an eyebrow that says WHO is asking, in the accent ink, because
//               "an agent" is not who the reviewer is answering
//   SIZE        the question is the largest text in the rail, one step above
//               the reviewer's own words, which are otherwise the largest
//   BOX         the follow-up composer, already on the card: every replied item
//               gets one. The block deliberately adds no button of its own,
//               because the only thing one could do is focus a textarea the
//               reviewer is already looking at
//
// Dual-environment module. See docs/CONTRACTS.md, "How a shared module loads".
(function (root, factory) {
  "use strict";
  var browser = typeof window !== "undefined" && !!window.document;
  if (browser) {
    root.LAHE = root.LAHE || {};
    root.LAHE.tabDone = factory(
      root.LAHE.markers,
      root.LAHE.record,
      root.LAHE.lifecycle,
      root.LAHE.protocol,
      root.LAHE.failures,
      root.LAHE.review_format,
      root.LAHE.overlay,
      root.LAHE.gestures
    );
  } else {
    module.exports = factory(
      require("../shared/markers.js"),
      require("../shared/record.js"),
      require("../shared/lifecycle.js"),
      require("../shared/protocol.js"),
      require("../shared/failures.js"),
      require("../shared/review_format.js"),
      require("./overlay.js"),
      require("../shared/gestures.js")
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (markers, record, lifecycle, protocol, failures, reviewFormat, overlayModule, gestures) {
  "use strict";

  var ROW_CLASS = "lahe-done-row";
  var ASK_CLASS = "lahe-ask";
  // The two marks this file puts on a card. Taken from the rail rather than
  // typed again: a folded card shows a "question" or "1 new" tag off these same
  // attributes, so a second spelling here would be a tag that silently stops
  // appearing.
  var ASKING_ATTR = overlayModule.CARD_ASKING_ATTR;
  // A card holding a reply the reviewer has not read yet.
  var UNSEEN_ATTR = overlayModule.CARD_UNSEEN_ATTR;
  // The narrower mark: a reply not read yet, and nothing else. The folded
  // card's "1 new" tag reads this one, never the visit-long mark above.
  var UNREAD_ATTR = overlayModule.CARD_UNREAD_ATTR;

  /**
   * Which reply this is, as one string.
   *
   * A boolean cannot carry this. An item that is answered, reopened, and
   * answered again has to read as new the second time, so the mark has to name
   * WHICH reply was read: the time it landed, plus the revision it answered.
   * Returns null when there is no reply to have seen.
   *
   * Spelled in record.js, because the page check stamps the same string onto the
   * record and the two must not drift.
   */
  function replyStamp(item) {
    return record.replyStamp(item);
  }

  // THE UNREAD RULE lives in record.js (needsToSeeReply, unseenReplyIds), so
  // the rail's "1 new" and the menu bar's "waiting on you" are one function
  // over the same records. These names stay here for this file's call sites.
  var needsToSeeReply = record.needsToSeeReply;
  var hasWords = record.hasWords;

  /**
   * Does this round of a thread start open?
   *
   * A long exchange is the thing Ken was scrolling through, so an old thread
   * opens with its older rounds behind one "Show earlier messages" line (see
   * foldedRoundCount) and the last one showing. Three rules, in this order:
   *
   *   THE NEWEST IS OPEN     it is what the reviewer came back for
   *   A SHORT THREAD IS OPEN two rounds is not a scroll, and folding half of a
   *                          two-round exchange hides one turn to save one line
   *   A ROUND THAT NEEDS AN  a question and a refusal are the two things the
   *   ANSWER IS OPEN         reviewer has to read to act, so they are never
   *                          folded away by a rule about length
   *
   * Pure: a round, its place, and how many there are. No DOM, no storage. Round
   * state is NOT persisted anywhere; every draw works it out again from this.
   *
   * @param {object} round one entry of record.chronologicalThread(item)
   * @param {number} index its place, oldest first
   * @param {number} total how many rounds the thread has
   * @returns {boolean}
   */
  function roundStartsExpanded(round, index, total) {
    if (index === total - 1) return true;
    if (total <= 2) return true;
    var agent = (round && round.agent) || {};
    if (agent.status === record.REPLY_STATUS.QUESTION) return true;
    if (agent.status === record.REPLY_STATUS.NOT_HANDLED) return true;
    return false;
  }

  /**
   * How many of a thread's rounds, from the oldest, sit behind the one
   * "Show earlier messages" line.
   *
   * The rounds roundStartsExpanded would fold, up to the first one it keeps
   * open. Only a leading run folds, so the earlier line holds one unbroken
   * stretch of the past and everything below it reads in order: a round that
   * needs an answer, and every round after it, stays on the card.
   *
   * @param {object[]} rounds record.chronologicalThread(item), tool rounds out
   * @returns {number}
   */
  function foldedRoundCount(rounds) {
    var list = rounds || [];
    var count = 0;
    while (count < list.length && !roundStartsExpanded(list[count], count, list.length)) count += 1;
    return count;
  }

  // What an agent turn says when the agent sent a status and no words.
  var STATUS_WORDS = {
    handled: "Did this.",
    not_handled: "Did not do this.",
    question: "Asked a question."
  };

  /**
   * The ids whose reply the reviewer has not read: record.unseenReplyIds, with
   * this browser's marks. A record carrying the helper's reply_seen for its
   * current reply reads as read here too, so a reply read in another browser
   * clears in this one.
   *
   * @param {object[]} items every record this review holds
   * @param {object} marks id -> the stamp of the reply already read
   * @returns {string[]}
   */
  var unseenReplyIds = record.unseenReplyIds;

  /**
   * The unseen ids, grouped by the tab their card actually sits in.
   *
   * THE BADGE GOES WHERE THE CARD IS. A question or a refusal keeps its card on
   * the ACTIVE side, deliberately: the work is not finished, so it
   * stays where unfinished work lives. Badging Done for it sent the reviewer to
   * a tab the thing was not in. The pane rule is not restated here; `paneOf` is
   * the rail's own paneForItem, passed in.
   *
   * @param {object[]} items every record this review holds
   * @param {object} marks id -> the stamp of the reply already read
   * @param {function} paneOf item -> the tab name its card lives in
   * @returns {object} tab -> ids, tabs with nothing unseen simply absent
   */
  function unseenByTab(items, marks, paneOf) {
    var byId = Object.create(null);
    (items || []).forEach(function (item) {
      byId[item[record.FIELD.ID]] = item;
    });
    // A plain object, so a caller can compare it with a literal.
    var out = {};
    unseenReplyIds(items, marks).forEach(function (id) {
      var tab = paneOf(byId[id]);
      if (!out[tab]) out[tab] = [];
      out[tab].push(id);
    });
    return out;
  }

  // ---------------------------------------------------------------------------
  // The toast: telling the reviewer an answer arrived, on the page
  // ---------------------------------------------------------------------------
  //
  // The rail is where answers live, and Ken works with the rail closed, because
  // an open rail covers the page he came to review. That is the tool working as
  // intended, and the cost is real: "I forget to go look for answers and end up
  // asking the same questions again."
  //
  // So an answer worth stopping for says so on the page. Three things keep this
  // from becoming noise, and they are the whole design:
  //
  //   ONE NOTION OF IMPORTANT   needsToSeeReply, unchanged, is the test. The
  //                             badge and the toast agree by construction, and
  //                             a routine "carried this into the source" gets
  //                             neither.
  //   NOT IF THEY ARE LOOKING   a reply landing on the tab the reviewer already
  //                             has open is on screen. A toast would be telling
  //                             them about something they can see.
  //   NOT WHEN THEY CANNOT ACT  a refused (read-only) window writes nothing and
  //                             answers nothing, so it interrupts with nothing.
  //
  // ---------------------------------------------------------------------------
  // THE MESSAGE, NOT A COUNT (Ken, after a day of using it)
  // ---------------------------------------------------------------------------
  //
  // "toasts that just say one message is waiting, and then another toast comes
  // up while it's still there and says two messages are waiting. I don't want
  // those. I want the message."
  //
  // He was right twice over. A count is a notification about a notification: it
  // costs the same interruption and carries none of the information, so the
  // reviewer still has to go and look. And the counts multiplied, because the
  // summary was keyed by the set of ids it named: every remount recomputed that
  // set, a set that had grown by one produced a brand-new key, the rail's
  // per-key dedupe saw a key it had never met, and a second count stood up
  // beside the first. On an SPA that remounts on every hash change, that is a
  // fresh count every few seconds.
  //
  // The rules now:
  //
  //   1. A LIVE REPLY IS ITS OWN TOAST, with its words. Always. Ten arriving at
  //      once is ten toasts through the stack (three visible, the rest queued
  //      with no clock until they come into view), never one count.
  //   2. THE X MEANS READ. Dismissing a toast marks that reply seen, exactly as
  //      clicking through to the card does. It never comes back, in a toast or
  //      in a summary. Timing out is NOT dismissing: nobody decided anything.
  //   3. NEGLECT BRINGS THE WORDS BACK, NOT A NUMBER. A reply that was toasted,
  //      was neither opened nor dismissed, timed out, and is still unread
  //      NEGLECT_MS later comes back as itself, sticky. Only when more than a
  //      stackful are waiting does it become a count, because that is the one
  //      case where the words will not fit. A new count REPLACES the standing
  //      one rather than joining it.
  //   4. AFTER A RELOAD, recent unread replies are toasted as themselves, and
  //      the ones already older than NEGLECT_MS come back under rule 3.
  //   5. ONCE PER PAGE LIFE. What has been announced is remembered across
  //      remounts (see pageLife below), so a hash navigation announces nothing
  //      a second time.

  // How long a reply the reviewer never touched has to sit unread before the
  // tool says so with a count. Two minutes: long enough that it is neglect
  // rather than "they are reading it", short enough to still be the same piece
  // of work. One number, named once.
  var NEGLECT_MS = 120000;

  // What has already been said on this page, per review, kept OUTSIDE
  // createDoneTab on purpose.
  //
  // A client-side navigation tears the Done tab down and builds a new one
  // (index.js's remount), so anything held in the factory's closure is
  // forgotten several times a session, and "have I already announced this?"
  // then answers no every time. The module outlives every remount and dies with
  // the page, which is exactly the lifetime this question has.
  var pageLife = Object.create(null);

  function lifeFor(reviewId) {
    var key = String(reviewId);
    if (!pageLife[key]) {
      pageLife[key] = {
        // id -> true, every reply this page has already put on screen
        announced: Object.create(null),
        // id -> true, toasted and then ignored until it timed out
        neglected: Object.create(null),
        // the standing count, so a new one can replace it rather than join it
        summaryToast: null
      };
    }
    return pageLife[key];
  }

  /** Only the tests need this: a fresh page, without a fresh browser. */
  function forgetPageLife(reviewId) {
    if (reviewId === undefined) pageLife = Object.create(null);
    else delete pageLife[String(reviewId)];
    return true;
  }

  // The plain note is labeled with who said it ("claude says"), because "Note"
  // told Ken nothing about where the words came from. The name is the reply's
  // own agent field, the same one the card shows.
  var TOAST_LABEL = {
    question: "Question",
    not_handled: "Not done",
    says: " says"
  };

  // The whole answer, and one line of context. The toast grows to fit the text,
  // so this is not a display clamp; it is the ceiling on what is CARRIED, so a
  // very long agent answer cannot turn the toast into a wall. An answer longer
  // than this is cut on a word, and the card has the rest.
  var TOAST_TEXT_MAX = 1200;
  var TOAST_ABOUT_MAX = 120;

  /** The short word at the top of the toast. */
  function toastLabelFor(reply) {
    var status = reply && reply.status;
    if (status === record.REPLY_STATUS.QUESTION) return TOAST_LABEL.question;
    if (status === record.REPLY_STATUS.NOT_HANDLED) return TOAST_LABEL.not_handled;
    return ((reply && reply.agent) || "agent") + TOAST_LABEL.says;
  }

  /** Cut to length on a word where it can, with the ellipsis saying it was cut. */
  function clip(text, max) {
    var value = String(text === undefined || text === null ? "" : text).replace(/\s+/g, " ").trim();
    if (value.length <= max) return value;
    var cut = value.slice(0, max);
    var space = cut.lastIndexOf(" ");
    if (space > max * 0.6) cut = cut.slice(0, space);
    return cut + "...";
  }

  /**
   * Should this reply interrupt the reviewer?
   *
   * Pure, and the whole decision: given the reply, whether the reviewer is
   * already looking at the tab its card is in, whether this window can act at
   * all, and whether this browser had already folded this same reply before
   * (a reload re-delivers the backlog, and an answer read yesterday is not news
   * today).
   *
   * @param {object} options
   * @param {object} options.reply       the reply as it sits on the record
   * @param {boolean} [options.watching] the rail is open on the card's own tab
   * @param {boolean} [options.readOnly] this window is refused
   * @param {boolean} [options.known]    this browser already held this reply
   */
  function shouldToastReply(options) {
    var o = options || {};
    if (o.readOnly === true) return false;
    if (o.known === true) return false;
    if (o.watching === true) return false;
    return needsToSeeReply(o.reply);
  }

  /** How many replies are waiting, and how many of those are questions. */
  function replyWaitCounts(items, marks) {
    var byId = Object.create(null);
    (items || []).forEach(function (item) {
      byId[item[record.FIELD.ID]] = item;
    });
    var counts = { total: 0, questions: 0 };
    unseenReplyIds(items, marks).forEach(function (id) {
      var reply = byId[id] && byId[id][record.FIELD.REPLY];
      counts.total += 1;
      if (reply && reply.status === record.REPLY_STATUS.QUESTION) counts.questions += 1;
    });
    return counts;
  }

  /**
   * The one sentence a summary toast says. Plain words, and no jargon: it is
   * read at a glance by someone who was doing something else.
   */
  function waitingSentence(counts) {
    var c = counts || {};
    var total = c.total || 0;
    var questions = c.questions || 0;
    if (total < 1) return "";
    if (total === 1) {
      return questions ? "1 reply is waiting, and it is a question." : "1 reply is waiting.";
    }
    var head = String(total) + " replies are waiting";
    if (!questions) return head + ".";
    if (questions === 1) return head + ", 1 of them is a question.";
    if (questions === total) return head + ", and they are all questions.";
    return head + ", " + String(questions) + " of them are questions.";
  }

  /**
   * The marks after the reviewer has looked at a set of replies.
   *
   * Built fresh from the items rather than merged into the old map, so an item
   * that no longer has a reply drops out and the bucket cannot grow forever.
   *
   * `includes` narrows WHICH replies this reading covers, which is how opening
   * one tab marks that tab's replies read and leaves another tab's badge
   * standing. An item the filter excludes keeps whatever mark it already had
   * (from `prior`), so reading Active cannot un-read Done.
   *
   * @param {object[]} items every record this review holds
   * @param {object} [prior] the marks as they stand now
   * @param {function} [includes] item -> is this one of the replies just read
   */
  function seenMarksFor(items, prior, includes) {
    var had = prior && typeof prior === "object" ? prior : {};
    var next = {};
    (items || []).forEach(function (item) {
      var stamp = replyStamp(item);
      if (!stamp) return;
      var id = item[record.FIELD.ID];
      if (!includes || includes(item)) next[id] = stamp;
      else if (Object.prototype.hasOwnProperty.call(had, id)) next[id] = had[id];
    });
    return next;
  }

  // What the reviewer reads when their own rewording outran an agent's answer.
  // A constant, so the test asserts the sentence the reviewer sees.
  var STALE_NOTICE = "answered an older version of this, so it is still open. Nothing was lost.";

  // THE AGENT SAID DONE AND THE PAGE DOES NOT SHOW IT. The helper compared the
  // words of this edit against the page in front of the reviewer and did not
  // find them, so the item did not retire. The sentence says what the reviewer
  // can see for themselves and stops there: no rebuild, no render, no reply
  // file, nothing about how the page got here. They are looking at a document.
  var NOT_ON_PAGE_NOTICE = "says this is done, but I could not find the change on your page. It is still open.";

  // MARK AS DONE. The Done card of an item the reviewer closed says who closed
  // it, so it never reads as an agent's work.
  var CLOSED_NOTICE = "You marked this done.";

  // The name this file's sheet answers to inside the rail's closed root.
  var SHEET_KEY = "tab_done";

  // Injected once, into the rail's closed shadow root, through the rail's own
  // ensureStyleSheet. The rail's own stylesheet is 1B's and is not edited;
  // these rules add the things this file draws.
  var STYLE = [
    "." + ROW_CLASS + "{display:flex;flex-direction:column;gap:8px}",
    // Reopen wears the rail's own card-action register (`.cardact`), so every
    // control that sits on a card has one voice rather than one per file.
    // On a hand-edit card this row draws nothing at all: the reviewer's words
    // are empty and Reopen has moved into the Edits row's own footer, so both
    // slots are hidden rather than left as two blank gaps in the card.
    "." + ROW_CLASS + " .lahe-done-said:empty{display:none}",
    "." + ROW_CLASS + " .cardacts:empty{display:none}",
    // The Done row is a column so the reviewer's turn can sit on its own side.
    // A turn with nothing in its bubble (a hand edit carries no note) is not
    // drawn at all, rather than left as an empty bubble.
    "." + ROW_CLASS + " .turn:has(> .lahe-done-said:empty){display:none}",
    // --- the earlier exchanges -------------------------------------------------
    //
    // Every turn is a turn (overlay.js's fillTurn), so the thread is just more
    // of the conversation above the current exchange, at the card's own 8px.
    // No rule under it: the bubbles already say where one message ends.
    ".lahe-thread{display:flex;flex-direction:column;gap:8px}",
    ".lahe-thread-round,.lahe-round-turns,.lahe-thread-pending{display:flex;flex-direction:column;gap:8px}",
    ".lahe-thread-round[data-lahe-open='false']{display:none}",
    // ONE FOLD FOR THE OLD PART OF A LONG THREAD, the way chat apps do it. A
    // row per round, each with its own chevron, put a header between every
    // pair of bubbles and spaced the card unevenly. Now the older rounds sit
    // behind one quiet line at the top, and the newest is always open.
    ".lahe-thread-earlier{align-self:center;display:inline-flex;align-items:center;gap:5px;",
    "min-height:24px;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:550;",
    "color:var(--ink-faint);background:none;border:0;cursor:pointer}",
    ".lahe-thread-earlier:hover{color:var(--ink-soft);background:var(--sunken)}",
    ".lahe-thread-earlier:focus-visible{outline:2px solid var(--accent);outline-offset:1px}",
    ".lahe-thread-earlier svg{width:10px;height:10px;transform:rotate(0deg);transition:transform 120ms ease}",
    ".lahe-thread-earlier[aria-expanded='true'] svg{transform:rotate(90deg)}",
    "@media (prefers-reduced-motion:reduce){.lahe-thread-earlier svg{transition:none}}",
    ".lahe-followup{display:flex;flex-direction:column;gap:7px;padding-top:8px}",
    ".lahe-followup textarea{box-sizing:border-box;width:100%;min-height:72px;resize:vertical;border:1px solid var(--line);border-radius:7px;padding:8px 9px;background:var(--paper);color:var(--ink);font:inherit;line-height:1.4}",
    ".lahe-followup textarea:focus{outline:2px solid var(--accent);outline-offset:1px}",
    // A read-only window's composer: locked, not disabled, so a click still
    // gets its answer (highlight.js setLocked).
    ".lahe-followup [data-lahe-locked='true']{opacity:.55;cursor:not-allowed}",
    ".lahe-followup .cardacts{justify-content:flex-end}",

    // The question. An agent turn like any other, on the agent's side, made
    // loud by what only it wears: the accent wash, an accent edge all the way
    // round the bubble, the asking line in accent ink with a dot, and words a
    // step larger than anything else on the card. It does not move or animate.
    "." + ASK_CLASS + " .lahe-ask-who{color:var(--accent-ink)}",
    "." + ASK_CLASS + " .lahe-ask-name{color:var(--accent-ink);font-weight:650}",
    "." + ASK_CLASS + " .lahe-ask-dot{width:6px;height:6px;border-radius:50%;background:var(--accent);",
    "flex:none;align-self:center}",
    "." + ASK_CLASS + ".turn .lahe-ask-text.bubble{font-size:14.5px;line-height:1.45;background:var(--accent-wash);",
    "border:2px solid var(--accent)}",
    // The proofreading fixes and their two answers run the turn's full width.
    "." + ASK_CLASS + " .lahe-ask-fixes,." + ASK_CLASS + " .lahe-ask-acts{align-self:stretch}",
    // The card carrying a question is pulled to the top of its pane and given
    // the accent border, so it is the first thing in the tab and reads as one
    // object with the block inside it.
    ".card[" + ASKING_ATTR + "='true']{order:-1;border-color:var(--accent)}",
    // The proofreading answers sit under the question, two at equal weight.
    "." + ASK_CLASS + " .lahe-ask-acts{justify-content:flex-start}",
    // The fixes "Use the fixes" would apply, as from and to, one per row.
    "." + ASK_CLASS + " .lahe-ask-fixes{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}",
    "." + ASK_CLASS + " .lahe-fix{font-size:13px;line-height:1.4;color:var(--ink);overflow-wrap:anywhere;",
    "border-top:1px solid var(--rule,rgba(128,128,128,.25));padding-top:6px}",
    "." + ASK_CLASS + " .lahe-fix-where{display:block;font-size:11px;font-weight:600;color:var(--ink-faint)}",
    "." + ASK_CLASS + " .lahe-fix-from{text-decoration:line-through;color:var(--ink-faint);white-space:pre-wrap}",
    "." + ASK_CLASS + " .lahe-fix-to{white-space:pre-wrap}",
    "." + ASK_CLASS + " .lahe-ask-acts [hidden]{display:none}",

    // The unseen mark. A reply the agent flagged (or a question, or a refusal)
    // that folded while the reviewer was looking at another tab is the only
    // sign they get that an answer arrived, so the card carries one: its own
    // border, on all four sides, turns the accent color. Not a stripe down the
    // left edge: Ken (2026-10-14) called that one-sided colored edge, curving
    // round the card's corner, slop. It costs no layout, and a card that is
    // also a question already wears the same accent border.
    //
    // The mark OUTLIVES the badge by one visit. Opening the tab clears the
    // count, and the cards that were unread when the reviewer got there keep
    // this rule until they leave the tab. Otherwise the badge says four and the
    // tab it sends them to has no way of saying which four.
    ".card[" + UNSEEN_ATTR + "='true']{border-color:var(--accent)}"
  ].join("");

  // ---------------------------------------------------------------------------
  // The proofreading question (free writing, plan Task 3.3)
  // ---------------------------------------------------------------------------
  //
  // After placing a long hand-written run, the agent may reply with a question
  // marked proofread, listing {block, from, to} fixes. That question has only
  // two answers, so only that question gets two buttons. Any other question,
  // including a placement question on a run record, keeps today's treatment and
  // is answered in the follow-up box. The words are pinned in the plan (PQ5).
  var PROOFREAD = {
    USE_LABEL: "Use the fixes",
    USE_TEXT: "Use the fixes you listed. Change nothing else.",
    KEEP_LABEL: "Keep mine",
    KEEP_TEXT: "Keep mine as written. No changes.",
    // What the card says after either answer, until the agent replies. It
    // never says the fixes were applied before the agent says so.
    WAITING: "Waiting on the agent"
  };

  function isProofreadQuestion(item) {
    var reply = item && item[record.FIELD.REPLY];
    return (
      !!reply &&
      reply.status === record.REPLY_STATUS.QUESTION &&
      reply.proofread === true &&
      record.isRunRecord(item)
    );
  }

  /**
   * The answered question, archived, and the reviewer's next turn: the same
   * move as a follow-up (record.continueThread), onto a revision that may
   * already carry new words. `base` is either the record itself or the record
   * applySuggestions produced, which is one revision on already; either way
   * the result is exactly one revision past `item`.
   */
  function answerOnto(item, base, text) {
    var F = record.FIELD;
    // record.continueOnto owns the archive-and-continue steps and keeps the
    // change text of `base` (the fixed revision).
    if (typeof record.continueOnto === "function") return record.continueOnto(item, base, { note: text });
    var turn = {
      note: text,
      change:
        typeof base[F.CHANGE] === "string"
          ? base[F.CHANGE]
          : typeof item[F.CHANGE] === "string"
          ? item[F.CHANGE]
          : null
    };
    var next = record.continueThread(item, turn);
    if (base === item) return next;
    var moved = {};
    moved[F.REV] = moved[F.THREAD] = moved[F.NOTE] = moved[F.CHANGE] = moved[F.STATE] = moved[F.REPLY] = true;
    moved[F.UPDATED_AT] = true;
    Object.keys(base).forEach(function (key) {
      if (moved[key] || base[key] === item[key]) return;
      next[key] = base[key];
    });
    return next;
  }

  /** "Keep mine": the pinned reply, and not a word changed. */
  function keepMineRecord(item) {
    return answerOnto(item, item, PROOFREAD.KEEP_TEXT);
  }

  /**
   * What the two buttons would do, or null when this is not a proofread.
   *
   * `useFixes` is the next revision with the fixed words, or null when
   * record.applySuggestions refuses one of them: then the button is not shown
   * and the reviewer answers in the follow-up box.
   */
  // A fix aimed at a from_anchor block would rewrite the page's own words, not
  // the reviewer's. record.applySuggestions refuses those too (F3); the card
  // does not offer the button for them either way.
  function touchesAnchorTail(item, suggestions) {
    var blocks = item[record.FIELD.NEW_BLOCKS] || [];
    return suggestions.some(function (sg) {
      var b = sg && blocks[sg.block];
      return !!b && b.from_anchor === true;
    });
  }

  function proofreadOffer(item) {
    if (!isProofreadQuestion(item)) return null;
    var suggestions = item[record.FIELD.REPLY].suggestions;
    var useFixes = null;
    if (Array.isArray(suggestions) && suggestions.length && !touchesAnchorTail(item, suggestions)) {
      var fixed = record.applySuggestions(item, suggestions);
      if (fixed && !fixed.code) useFixes = answerOnto(item, fixed, PROOFREAD.USE_TEXT);
    }
    return { keepMine: true, useFixes: useFixes };
  }

  // Is this record waiting on the agent after a proofreading answer? Read off
  // the record, so a reload says it too.
  function answeredProofread(item) {
    var F = record.FIELD;
    if (!item || item[F.REPLY] || item[F.STATE] !== record.STATE.READY) return false;
    var thread = record.threadOf(item);
    if (!thread.length) return false;
    // The marker is on the answered turn itself: the last round's agent reply
    // was a proofread question. The pinned sentence typed into an ordinary
    // follow-up does not qualify (code lead 21).
    var lastAgent = thread[thread.length - 1] && thread[thread.length - 1].agent;
    if (!lastAgent || lastAgent.proofread !== true) return false;
    return item[F.NOTE] === PROOFREAD.USE_TEXT || item[F.NOTE] === PROOFREAD.KEEP_TEXT;
  }

  function createDoneTab(options) {
    var opts = options || {};
    var rail = opts.overlay || overlayModule.shared;
    var store = opts.store || null;
    // The whole review, every page of it. `store` above is scoped to the page
    // the reviewer is on, which is right for everything this tab DRAWS and
    // wrong for the one question that is about the review rather than the page:
    // is this record still here at all? See forgetGoneItems.
    var allStore = opts.allStore || null;
    var reviewId = opts.reviewId || null;
    var comments = opts.comments || null;
    var sync = opts.sync || null;
    var onContinued = typeof opts.onContinued === "function" ? opts.onContinued : function () {};
    var isReadOnly = typeof opts.isReadOnly === "function" ? opts.isReadOnly : function () { return false; };
    // Present mode: the library is hidden while the reviewer presents the page.
    // Replies still arrive and still fold; what must not happen is a toast
    // appearing over a slide. They are not lost: nothing announced while hidden
    // is marked announced, so the ordinary waiting path (toastWaiting) puts
    // them back the moment the reviewer comes out of it.
    var isHidden = typeof opts.isHidden === "function" ? opts.isHidden : function () { return false; };
    var doc = Object.prototype.hasOwnProperty.call(opts, "document")
      ? opts.document
      : typeof document !== "undefined"
      ? document
      : null;
    if (!store) throw new TypeError("createDoneTab: a store is required; the Done tab reads the reviewer's own records");
    if (!reviewId) throw new TypeError("createDoneTab: a review id is required; storage is keyed by it");

    var mounted = false;
    // The sheet itself, not a boolean. See ensureStyle.
    var styleNode = null;
    // id -> row node, and id -> question node. Created once, updated in place,
    // removed only when the item leaves the state that drew them. The rail's
    // own law, applied to this file's nodes.
    var rows = Object.create(null);
    var asks = Object.create(null);
    var threads = Object.create(null);
    // id -> {total, earlierOpen}: whether the reviewer opened the "Show earlier
    // messages" line BY HAND this session. Never persisted: a reload folds the
    // old rounds again (foldedRoundCount). It exists only so a repaint, which
    // redraws the whole thread, does not shut what they opened mid-read.
    var roundState = Object.create(null);
    var composers = Object.create(null);
    // id -> the Reopen button. Held separately from its row because on a
    // hand-edit card the button does not live in that row: it moves next to
    // Undo. Whoever removes the row still has to remove the button.
    var counters = { folded: 0, refused: 0, rejected: 0, reopened: 0, questions: 0 };
    // Accepted answers to items the reviewer is rewording right now.
    var waitingAnswers = [];
    // id -> true for the replies the reviewer genuinely has not read. This is
    // what the tab badges count. The durable truth is in storage.
    var unseenNow = Object.create(null);
    // id -> true for the cards that were unread at the moment the reviewer
    // arrived on this tab. See "the two-step decay" below.
    var freshNow = Object.create(null);
    // Which tab that visit is to, so a paint can tell a real visit from none.
    var freshTab = null;
    // id -> true for the cards currently wearing the mark on screen, so a paint
    // knows which ones to take it back off. Unseen or fresh, both wear it.
    var markedNow = Object.create(null);
    // id -> stamp: marks written before the page had a client to post through.
    var untold = Object.create(null);
    var dropTabWatch = null;
    var dropCollapseWatch = null;
    var dropCardCollapseWatch = null;
    // What this PAGE has already said, which outlives this tab: a remount
    // builds a new Done tab and must not start announcing from scratch.
    var life = lifeFor(reviewId);
    // The live neglect delay, so a test can shorten it. NEGLECT_MS is the only
    // place the real number is written.
    var neglectMs = NEGLECT_MS;
    var neglectTimer = null;

    function el(tag, className, text) {
      var node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.textContent = text;
      markers.markChrome(node);
      return node;
    }

    /**
     * The one stylesheet this file adds, inside the rail's own closed root.
     *
     * Connectedness, not a boolean, and the rail's root rather than a card.
     * The sheet used to ride inside the first node this file attached, which
     * was usually the question block. Answering the question removes that
     * block, so the sheet went with it while the old flag still said
     * "installed": the thread and the follow-up composer drawn a moment later
     * came out with no CSS and no error, which is why the history read as one
     * run-on line and the textarea sat on top of its own label.
     *
     * `node` is the fallback host for a rail that is not on screen (a headless
     * stub in a unit test). A real rail takes the sheet into its shadow root.
     */
    function ensureStyle(node) {
      if (!doc) return;
      if (styleNode && styleNode.isConnected) return;
      if (rail && typeof rail.ensureStyleSheet === "function") {
        styleNode = rail.ensureStyleSheet(SHEET_KEY, STYLE);
        if (styleNode) return;
      }
      if (!node) return;
      var style = doc.createElement("style");
      style.setAttribute("data-lahe-sheet", SHEET_KEY);
      style.textContent = STYLE;
      node.appendChild(style);
      styleNode = style;
    }

    function itemsNow() {
      return store.read(reviewId);
    }

    function itemById(id) {
      return store.readItem(reviewId, id);
    }

    // -------------------------------------------------------------------------
    // The Done pane
    // -------------------------------------------------------------------------

    function mount() {
      if (mounted) return api;
      mounted = true;
      // OPENING THE TAB IS THE READING. The rail owns the tab strip and knows
      // nothing about replies, so it says "the reviewer moved here" and this
      // file decides what that means.
      // Every tab, not only Done: an unseen reply is badged on the tab its card
      // sits in, so the tab that clears it is that same tab.
      if (!dropTabWatch && typeof rail.onTabSelect === "function") {
        dropTabWatch = rail.onTabSelect(function (tab) {
          visitTab(tab);
        });
      }
      // OPENING THE RAIL IS ALSO THE READING, and missing that is what kept
      // toasting Ken about answers he had already read (2026-09-09). He works
      // with the rail collapsed, expands it onto the tab it was already on,
      // reads every card, and puts it away. No tab was ever SELECTED in that,
      // so nothing was ever marked read, and the next reload found the same
      // replies "unseen" and announced them again. On an SPA that rebuilds
      // often, that is every few minutes.
      //
      // Collapsing still ends the visit, so the cards the reviewer was given a
      // second look at go back to ordinary.
      if (!dropCollapseWatch && typeof rail.onCollapse === "function") {
        dropCollapseWatch = rail.onCollapse(function (collapsed) {
          if (collapsed === false) {
            // A refused window has the rail forced open so its remedy is
            // visible. That is the tool talking, not the reviewer reading.
            if (!isReadOnly()) visitTab(rail.currentTab());
            return;
          }
          clearFresh();
        });
      }
      // OPENING A FOLDED CARD IS THE READING. A card folded to one line keeps
      // its unseen mark through a tab visit (see markRepliesSeen), so this is
      // where that reply finally gets marked read: the reviewer pressed the
      // chevron and the words are now on the screen.
      if (!dropCardCollapseWatch && typeof rail.onCardCollapse === "function") {
        dropCardCollapseWatch = rail.onCardCollapse(function (id, folded) {
          if (folded) {
            // FOLDING A CARD THE REVIEWER HAS READ ENDS ITS VISIT MARK. The mark
            // answered "which of these did the badge mean"; they opened it,
            // read it and put it away, so it has nothing left to point at.
            // Only an unread card keeps its marks (and its "1 new") folded.
            if (!unseenNow[id]) delete freshNow[id];
            paintUnseen();
            return;
          }
          if (isReadOnly() || isHidden()) return;
          markOneSeen(id);
        });
      }
      refresh();
      // A rail that is ALREADY open on this load is being read too, for the
      // same reason. Nothing selects a tab on boot and nothing collapses, so
      // without this the one state the reviewer spends most of a session in
      // (rail open, one tab, reading) writes no marks at all.
      // A HIDDEN RAIL IS NOT A RAIL ANYONE IS READING. Present mode leaves the
      // rail "open" in its own state while the whole surface is off the screen,
      // so without this a remount mid-talk would mark every waiting reply read
      // and the reviewer would come back to a badge of nothing.
      if (!isReadOnly() && !isHidden() && typeof rail.isCollapsed === "function" && rail.isCollapsed() !== true) {
        visitTab(rail.currentTab());
      }
      // A load that arrives with answers already waiting says so once. See
      // toastWaiting: recent answers get their words, an old backlog gets one
      // count, and nothing this page already said is said again.
      toastWaiting();
      // A remount cancelled the pending sweep on the way out; the neglect it
      // was going to report is still neglect.
      if (Object.keys(life.neglected).length) scheduleNeglect();
      return api;
    }

    // -------------------------------------------------------------------------
    // Replies the reviewer has not read yet
    // -------------------------------------------------------------------------
    //
    // An agent's reply used to move an item to Done and say nothing. The
    // reviewer, who is on the Active tab writing the next comment, got no signal
    // that an answer had arrived, and no way to tell the answers they had read
    // from the ones they had not. The mark below is that signal. It lives in
    // browser storage, and each reply it newly marks read is also posted to the
    // helper as a reply.seen event, so the menu bar's count and a second
    // browser clear with it (see postReadMarks). No agent acts on it.

    function readSeen() {
      return typeof store.readSeenReplies === "function" ? store.readSeenReplies(reviewId) : {};
    }

    function writeSeen(marks) {
      var before = readSeen();
      if (typeof store.writeSeenReplies === "function") store.writeSeenReplies(reviewId, marks);
      postReadMarks(before, marks);
      return marks;
    }

    /**
     * Tell the helper which replies were just read.
     *
     * ONCE PER STAMP, at the moment the mark is written, never per paint. A
     * reply counts only when the rule called it unread a moment ago and the new
     * marks name its stamp: a routine reply stamped read as it folded was never
     * unread, and a mark already standing is not news. A reply only exists on an
     * item the helper holds, so there is no "has the helper heard of it" check.
     *
     * @param {object} before the marks as they stood
     * @param {object} after the marks just written
     * @returns {number} how many reply.seen events were queued
     */
    function postReadMarks(before, after) {
      var client = typeof sync === "function" ? sync() : sync;
      if (!client && typeof sync !== "function") return 0;
      if (client && typeof client.markReplySeen !== "function") return 0;
      var posted = 0;
      itemsNow().forEach(function (item) {
        var id = item[record.FIELD.ID];
        var stamp = after[id];
        if (!stamp || before[id] === stamp) return;
        if (!record.isUnreadReply(item, before[id])) return;
        // A page that loads with its rail open marks that tab read before there
        // is a client to post through: told by tellReadMarks.
        if (!client) untold[id] = stamp;
        else if (client.markReplySeen(item)) posted += 1;
      });
      return posted;
    }

    /**
     * Post the marks written before this window could post. Called once the
     * claim is answered. A window that was refused cannot tell the helper, so
     * it takes those marks back: a reply is read here and there, or in neither.
     *
     * @returns {number} how many reply.seen events were queued
     */
    function tellReadMarks() {
      var ids = Object.keys(untold);
      if (!ids.length) return 0;
      var client = typeof sync === "function" ? sync() : sync;
      if (!client || typeof client.markReplySeen !== "function") return 0;
      var refused = isReadOnly();
      var marks = readSeen();
      var posted = 0;
      ids.forEach(function (id) {
        var stamp = untold[id];
        var item = itemById(id);
        if (marks[id] !== stamp || !item || replyStamp(item) !== stamp) return;
        if (refused) delete marks[id];
        else if (client.markReplySeen(item)) posted += 1;
      });
      untold = Object.create(null);
      if (refused) {
        if (typeof store.writeSeenReplies === "function") store.writeSeenReplies(reviewId, marks);
        paintUnseen();
      }
      return posted;
    }

    /**
     * A reply read in another browser, as the reply poll reports it: the
     * reply.seen event the helper holds. It is taken into this browser's marks
     * only when it names the reply this record holds now, and written straight
     * to storage, so nothing is posted back.
     *
     * @param {object} event a reply.seen event, {item, stamp}
     * @returns {object|null} what was adopted, or null
     */
    function adoptReadMark(event) {
      var id = event[protocol.EVENT_FIELD.ITEM];
      var item = id ? itemById(id) : null;
      var stamp = event.stamp;
      if (!item || typeof stamp !== "string" || replyStamp(item) !== stamp) return null;
      var marks = readSeen();
      if (marks[id] === stamp) return null;
      marks[id] = stamp;
      if (typeof store.writeSeenReplies === "function") store.writeSeenReplies(reviewId, marks);
      delete life.neglected[id];
      return { kind: "seen", item: id, toast: false };
    }

    /**
     * The card wears the marks, so they survive whatever this file draws inside
     * it. `marked` is the visit-long accent rule (unread, or unread when the
     * reviewer arrived); `unread` is only the first, and drives "1 new".
     */
    function markUnseenCard(id, marked, unread) {
      var node = rail.cardNode(id);
      if (!node) return false;
      if (marked) node.setAttribute(UNSEEN_ATTR, "true");
      else node.removeAttribute(UNSEEN_ATTR);
      if (marked && unread) node.setAttribute(UNREAD_ATTR, "true");
      else node.removeAttribute(UNREAD_ATTR);
      return true;
    }

    /**
     * Which tab this item's card is in, asked of the rail.
     *
     * The rail owns the pane rule; this file only needs the answer. It asks
     * with the ITEM rather than reading a card's stored pane, so an item the
     * rail has not been handed yet still answers, and a card that moved tabs
     * answers with where it is now.
     */
    function paneOf(item) {
      if (!item) return overlayModule.TAB.DONE;
      if (typeof rail.paneForItem === "function") return rail.paneForItem(item);
      var card = typeof rail.getCard === "function" ? rail.getCard(item[record.FIELD.ID]) : null;
      return (card && card.pane) || overlayModule.TAB.DONE;
    }

    /** Recompute from storage, repaint the cards, and hand each tab its count. */
    function paintUnseen() {
      var grouped = unseenByTab(itemsNow(), readSeen(), paneOf);
      var ids = [];
      var next = Object.create(null);
      Object.keys(grouped).forEach(function (tab) {
        grouped[tab].forEach(function (id) {
          ids.push(id);
          next[id] = true;
        });
      });
      // Unseen OR fresh wears the mark. The badge counts only the unseen ones,
      // which is what makes the count clear on arrival while the cards under it
      // stay pointed out for the length of the visit.
      var marked = Object.create(null);
      ids.forEach(function (id) {
        marked[id] = true;
      });
      Object.keys(freshNow).forEach(function (id) {
        marked[id] = true;
      });
      Object.keys(markedNow).forEach(function (id) {
        if (!marked[id]) markUnseenCard(id, false, false);
      });
      Object.keys(marked).forEach(function (id) {
        markUnseenCard(id, true, next[id] === true);
      });
      markedNow = marked;
      unseenNow = next;
      // Every tab is told, including the ones with nothing: a card that moved
      // out of a tab has to take its badge with it.
      if (typeof rail.setTabNewCount === "function") {
        overlayModule.TABS.forEach(function (tab) {
          rail.setTabNewCount(tab, (grouped[tab] || []).length);
        });
      }
      // The standing "N replies are waiting" is about unread replies. There are
      // none, so it is about nothing, and a reminder that outlives the thing it
      // reminds you of is how a surface stops being believed.
      if (!ids.length && life.summaryToast && typeof rail.dismissToast === "function") {
        rail.dismissToast(life.summaryToast, "replaced");
      }
      dismissReadWaiting(next);
      return ids;
    }

    /**
     * Take away a sticky "still waiting" toast once its reply has been read.
     *
     * These do not time out, so nothing else ever removes them, and a reminder
     * about an answer the reviewer has now read is the surface lying. The
     * arrival toasts are left alone: they are transient and already going.
     *
     * @param {object} unread id -> true, as the paint just worked it out
     */
    function dismissReadWaiting(unread) {
      if (typeof rail.toastInfo !== "function" || typeof rail.dismissToast !== "function") return 0;
      var gone = 0;
      rail.toastInfo().toasts.forEach(function (toast) {
        var parts = String(toast.key || "").split(":");
        // reply:<id>:<stamp>:waiting, and the stamp carries colons of its own,
        // so the suffix is read off the end rather than by position.
        if (parts[0] !== "reply" || parts[parts.length - 1] !== "waiting") return;
        if (unread[parts[1]]) return;
        rail.dismissToast(toast.id, "replaced");
        gone += 1;
      });
      return gone;
    }

    /**
     * The reviewer arrived on a tab. Two things decay, at two different speeds.
     *
     * THE BADGE CLEARS AT ONCE. It said "there are four things here", the
     * reviewer came to look, and a count that keeps standing while they read is
     * a count that stops meaning anything. The seen marks go to storage in the
     * same breath, so a reload does not resurrect them as unread.
     *
     * THE CARDS KEEP THEIR MARK FOR THE VISIT. This is the half that was
     * missing: the badge said four, the reviewer opened the tab, and every card
     * looked the same, so the one question the badge had raised ("which four?")
     * had no answer anywhere on screen (reported live on 2026-08-18). The ids
     * that were unread at the moment of arrival are held here, in memory only,
     * and the card treatment reads unseen OR fresh. Leaving the tab drops them,
     * so the next visit shows ordinary cards.
     *
     * @param {string} tab the tab the reviewer just opened
     */
    function visitTab(tab) {
      // Captured BEFORE the marks are written, because writing them is exactly
      // what makes these ids stop being unseen.
      var arriving = unseenByTab(itemsNow(), readSeen(), paneOf)[tab] || [];
      freshNow = Object.create(null);
      freshTab = tab;
      arriving.forEach(function (id) {
        freshNow[id] = true;
      });
      return markRepliesSeen(tab);
    }

    /**
     * The visit is over: another tab, a collapsed rail, or an unmount.
     *
     * Session memory only, so there is nothing to erase in storage and nothing
     * a reload could bring back.
     */
    function clearFresh() {
      if (!freshTab && !Object.keys(freshNow).length) return false;
      freshNow = Object.create(null);
      freshTab = null;
      paintUnseen();
      return true;
    }

    /**
     * The replies in front of the reviewer right now count as read.
     *
     * Called when the reviewer selects a tab, and when a reply folds while they
     * are already sitting on the tab its card lands in: in both cases the answer
     * is in front of them, so a badge would be telling them about something they
     * can see. With no tab named, everything answered counts as read.
     *
     * A READ-ONLY WINDOW MARKS NOTHING. It cannot post, so a mark it wrote would
     * never reach the helper: the menu bar and the other browsers would go on
     * counting a reply this one calls read, for good. The same check stands in
     * markOneSeen and watchingTab.
     *
     * @param {string} [tab] the tab the reviewer just opened
     */
    function markRepliesSeen(tab) {
      if (isReadOnly()) return paintUnseen();
      var read = function (item) {
        // A FOLDED CARD IS NOT A CARD ANYONE HAS READ. Its words are off the
        // screen, so arriving on the tab it sits in says nothing about them.
        // The card still wears its unseen mark and still carries its "1 new"
        // tag, and opening it is what marks it read (see the onCardCollapse
        // watch in mount). This is the ONLY thing folding changes about reading
        // state: the badge, the toasts and the neglect sweep are untouched.
        if (cardIsFolded(item[record.FIELD.ID])) return false;
        if (!tab) return true;
        return paneOf(item) === tab;
      };
      writeSeen(seenMarksFor(itemsNow(), readSeen(), read));
      return paintUnseen();
    }

    /** Is this card folded down to one line? Asked of the rail, which owns it. */
    function cardIsFolded(id) {
      return typeof rail.isCardCollapsed === "function" ? rail.isCardCollapsed(id) === true : false;
    }

    /** Is the reviewer looking at this tab as the reply lands? */
    function watchingTab(tab) {
      if (isReadOnly()) return false;
      if (typeof rail.currentTab !== "function") return false;
      if (rail.currentTab() !== tab) return false;
      // A collapsed rail is not being looked at, whatever tab it would open on.
      return typeof rail.isCollapsed === "function" ? rail.isCollapsed() !== true : true;
    }

    // A refresh touches every card it holds, so the rail's own repaints (tab
    // counts, every Send button) wait for its end and run once
    // (overlay.batchCards; docs/ongoing/PERFORMANCE.md).
    function refresh() {
      applyWaitingAnswers();
      return typeof rail.batchCards === "function" ? rail.batchCards(refreshNow) : refreshNow();
    }

    function refreshNow() {
      if (!mounted) return api;
      forgetGoneItems();
      // The unseen count is RECORD truth, not DOM truth. A headless rail (no
      // document, which is the shape the unit tests run in) draws nothing and
      // still has to know how many replies are waiting to be read.
      if (!doc) {
        paintUnseen();
        return api;
      }
      // Every paint, not only the paints that build a node. A remount throws the
      // rail's root away, and the sheet is in that root.
      ensureStyle(null);
      var seen = Object.create(null);

      itemsNow().forEach(function (item) {
        var tool = record.toolRoundOf(item);
        // Historical rounds and a current response can exist in either pane.
        // Ensure the card exists before attaching their nodes on a cold load.
        if (record.threadOf(item).length || item[record.FIELD.REPLY]) {
          rail.upsertCard(item);
          rail.setCardState(item[record.FIELD.ID], shownState(item));
        }
        if (record.threadOf(item).length) drawThread(item);
        else clearThread(item[record.FIELD.ID]);
        // After a proofreading answer the card says what was sent and that the
        // agent has not answered yet, from the record, so a reload says it too.
        if (answeredProofread(item)) rail.setCardNotice(item[record.FIELD.ID], PROOFREAD.WAITING);
        if (tool) {
          // THE TOOL'S OWN ROUND. The reviewer's card carries on saying what it
          // said when they last looked at it. The only thing that can appear is
          // a refusal, as one quiet line.
          rail.setAgentMessage(item[record.FIELD.ID], null);
          clearQuestion(item[record.FIELD.ID]);
          rail.setCardNotice(item[record.FIELD.ID], toolRoundNotice(item));
        } else if (item[record.FIELD.REPLY]) {
          drawComposer(item);
          // A cold load reads the record out of storage rather than replaying a
          // fold, so the sentence is put back here too. Otherwise the card that
          // said the change had not arrived says nothing after a refresh, which
          // is the silence this whole change exists to remove.
          if (item[record.FIELD.HANDLED_NOT_ON_PAGE] === true) {
            rail.setCardNotice(
              item[record.FIELD.ID],
              agentName(item[record.FIELD.REPLY]) + " " + NOT_ON_PAGE_NOTICE
            );
          }
          if (item[record.FIELD.REPLY].status === record.REPLY_STATUS.QUESTION) {
            rail.setAgentMessage(item[record.FIELD.ID], null);
            drawQuestion(item);
          } else {
            rail.setAgentMessage(item[record.FIELD.ID], agentMessageFor(item));
          }
        } else {
          clearComposer(item[record.FIELD.ID]);
          clearQuestion(item[record.FIELD.ID]);
        }
        if (shownState(item) !== record.STATE.HANDLED) return;
        var id = item[record.FIELD.ID];
        seen[id] = true;
        rail.upsertCard(item);
        rail.setCardState(id, record.STATE.HANDLED);
        // From the record, so a reload says it too.
        if (record.isClosedByReviewer(item)) rail.setCardNotice(id, CLOSED_NOTICE);
        // R37, the half that is on the PAGE: a handled item loses its highlight.
        // Here rather than only in the fold path, because an item can arrive
        // handled from storage on a fresh load too, and the page it lands on has
        // the same right not to be covered in marks on finished passages.
        unpaintHandled(id);
        if (item[record.FIELD.REPLY] && !tool) rail.setAgentMessage(id, agentMessageFor(item));
        if (!rows[id]) {
          rows[id] = buildRow(item);
          ensureStyle(rows[id]);
          rail.attachCardNode(id, rows[id]);
        }
        updateRow(rows[id], item);
      });

      Object.keys(rows).forEach(function (id) {
        if (seen[id]) return;
        dropRow(id);
      });

      // Last, because it reads the cards this paint just created.
      paintUnseen();

      return api;
    }

    function dropRow(id) {
      var row = rows[id];
      if (row && row.parentNode) row.parentNode.removeChild(row);
      delete rows[id];
    }

    // ONE CARRIER PER FACT. A handled card used to say the reviewer's note
    // twice, the agent's sentence twice and the file list twice: the Active
    // tab's row, this row, and the rail's own `.agent` block all drew the same
    // three things. The rail's `.agent` block is the good one, so it keeps the
    // agent's sentence and the files; this row keeps the reviewer's own words
    // and Reopen; and the Active row is not drawn on a card in the Done pane
    // (the rail hides it by the card's state). Six blocks for three facts
    // becomes three.
    //
    // A handled HAND EDIT was the same defect one layer down: the Edits row is
    // also on this card, and both rows printed the change summary, once above
    // the before-and-after and once below it. This row no longer says it (see
    // saidBy),
    // so a handled edit reads as one summary, the exact wording, and the two
    // things the reviewer can do about it.
    function buildRow(item) {
      var row = el("div", ROW_CLASS);
      row.setAttribute("data-lahe-item", item[record.FIELD.ID]);
      // The reviewer's latest words, as their own turn on the right.
      var turn = el("div", "lahe-done-turn");
      overlayModule.fillTurn(turn, el, {
        side: "you",
        who: "You",
        at: reviewerAt(item),
        bubble: el("div", "lahe-done-said", "")
      });
      row.appendChild(turn);

      // NO BUTTONS. Ken: "in a completed comment we have buttons for follow up
      // and reopen and then below a text field to follow up. this all seems very
      // redundant and cluttered ... reopening without a comment isn't useful,
      // and the follow up button just focuses the existing follow up field."
      //
      // Both were true. Follow up called focusComposer on a composer that is
      // drawn for every replied item anyway, so it moved the caret into a box
      // already on screen. Reopen sent the same request back untouched, and it
      // had to be DISABLED whenever the field held a draft, which is the tell:
      // the two controls were alternatives, and the one with words is the one
      // worth having.
      //
      // Reopening did not go away with the button. Sending from the field ends
      // the handled state (continueItem sets READY and posts item.ready), so
      // R38's handled -> ready transition is still here, now always carrying
      // the reason it happened. The page check's stamp round keeps its own
      // path: index.js calls reopen() with a note when the agent did not carry
      // a data-lahe-id into an HTML source.
      return row;
    }

    /**
     * What the reviewer asked for, in their own words.
     *
     * A hand edit's change summary is NOT said here. The Edits row on the same
     * card heads its before-and-after with that one sentence, so printing
     * `change` again put the same words above the diff and below it, with the
     * diff in between saying it a third time. One carrier per fact: the Edits
     * row owns the change, this row owns the reviewer's own note, and a hand
     * edit usually carries none. The Active tab's row already reads only the
     * note, so this is also the two panes finally agreeing.
     */
    function saidBy(item) {
      // The reviewer's own words, never the tool's: see record.reviewerNote.
      var note = record.reviewerNote(item);
      // A choice: the decided answer, as the button said it, then any words
      // the reviewer added on the card (choice buttons).
      if (record.isChoice(item)) {
        var answer = overlayModule.choiceAnswerText(item, doc);
        return note ? answer + "\n" + note : answer;
      }
      if (record.isHandEdit(item)) return note || "";
      var change = item[record.FIELD.CHANGE];
      if (note && change && note !== change) return note + "\n" + change;
      return note || change || item[record.FIELD.AFTER] || "";
    }

    function updateRow(row, item) {
      row.querySelector(".lahe-done-said").textContent = saidBy(item);
      var cap = row.querySelector(".turn__cap");
      var time = cap && cap.querySelector(".turn__time");
      var at = reviewerAt(item);
      if (at && !time && cap) {
        time = el("time", "turn__time", "");
        cap.appendChild(time);
      }
      overlayModule.setTurnTime(time, at);
    }

    /** When the reviewer last said something on this item: the card head's own time. */
    function reviewerAt(item) {
      return item[record.FIELD.UPDATED_AT] || item[record.FIELD.CREATED_AT] || null;
    }

    /**
     * The one line a tool round is allowed to put in front of the reviewer.
     *
     * Nothing, when the agent did what was asked. A REFUSAL is different: the
     * agent is saying the id cannot go into the source, and whether that is
     * acceptable is a human's call, so it reaches the card as its quiet notice
     * rather than as a thread round, a badge or a toast.
     */
    function toolRoundNotice(item) {
      if (!record.toolRoundOf(item)) return null;
      var reply = item[record.FIELD.REPLY];
      if (!reply || reply.status !== record.REPLY_STATUS.NOT_HANDLED) return null;
      var why = hasWords(reply.reason) ? reply.reason : hasWords(reply.text) ? reply.text : null;
      if (!why) return "The agent could not carry the id into the source.";
      return "The agent could not carry the id into the source: " + boundedText(why);
    }

    /** The state the REVIEWER is shown. One rule, in record.js. */
    function shownState(item) {
      return record.displayState(item);
    }

    /**
     * What the rail's own agent carrier says on a handled card.
     *
     * The reply as stored, with `reason` folded into `text` when the agent gave
     * a reason and nothing else, so the one carrier says the one sentence
     * whichever field the agent used. Bounded here, once, because this is the
     * only path a handled reply reaches the card by now.
     */
    function agentMessageFor(item) {
      var reply = item[record.FIELD.REPLY];
      if (!reply) return null;
      var said = reply.text || reply.reason;
      // NO INVENTED CONFIRMATION UNDER A NOTICE THAT SAYS THE OPPOSITE. The
      // wordless fallback below puts "carried this change into the source" on
      // the card. When the helper has just looked at the page and not found the
      // change, that sentence sits directly above a notice saying it is not
      // there, and the reviewer has to decide which half of their own rail to
      // believe. An agent that wrote real words still gets them drawn.
      if (!said && item[record.FIELD.HANDLED_NOT_ON_PAGE] === true) return null;
      return {
        status: reply.status || null,
        // Agent name and reason are agent-controlled and reach the rail, so they
        // are bounded here the way reply.text already is (finding 22).
        agent: reviewFormat.boundData(agentName(reply), reviewFormat.CONTEXT_MAX),
        // The reply's own fields are kept as they came, so nothing reading the
        // card's model loses what the agent actually said in which field. Only
        // `text` is what gets DRAWN, which is what makes it one carrier.
        reason: reviewFormat.boundData(reply.reason, reviewFormat.REPLY_TEXT_MAX),
        // The wordless fallback is kind-aware: "made this change" was written
        // for hand edits and read strangely under a handled COMMENT, where the
        // agent made a change the card never shows (Ken, 2026-08-18).
        text: said
          ? boundedText(said)
          : agentName(reply) +
            (record.isHandEdit(item) ? " carried this change into the source." : " did this."),
        files: Array.isArray(reply.files) ? reply.files : [],
        at: reply.at || null
      };
    }

    // R37's page half. The paint is 1D's, so this file says WHEN and never how:
    // a retired item drops its highlight, a reopened one gets it back with its
    // anchor resolved against the page as it is now (the agent's change is
    // usually what retired it, so the old range is stale by construction).
    function unpaintHandled(id) {
      if (comments && typeof comments.unpaint === "function") comments.unpaint(id);
    }

    function repaintReopened(id) {
      if (comments && typeof comments.repaint === "function") comments.repaint(id);
    }

    // The name comes from the reply itself, and absent one the card says
    // "agent". That is the whole of agent detection (D10).
    function agentName(reply) {
      return (reply && reply.agent) || "agent";
    }

    function drawThread(item) {
      var id = item[record.FIELD.ID];
      if (!doc) return null;
      if (!threads[id]) {
        threads[id] = el("section", "lahe-thread");
        threads[id].setAttribute("aria-label", "Earlier exchanges");
        rail.prependCardNode(id, threads[id]);
      }
      var node = threads[id];
      while (node.firstChild) node.removeChild(node.firstChild);
      ensureStyle(node);
      // A TOOL ROUND IS NOT AN EXCHANGE THE REVIEWER HAD. The page check asking
      // the agent for a data-lahe-id, and the agent's answer to it, are drawn
      // nowhere: see record.TOOL_ROUND.
      var rounds = record.chronologicalThread(item).filter(function (round) {
        return !record.isToolRound(round);
      });
      // A thread whose length changed is a different thread, so the reviewer's
      // "show earlier" from the old one does not apply to it.
      if (!roundState[id] || roundState[id].total !== rounds.length) {
        roundState[id] = { total: rounds.length, earlierOpen: false };
      }
      var folded = foldedRoundCount(rounds);
      var built = rounds.map(function (round, index) {
        return buildRound(id, round, index);
      });
      if (folded > 0) {
        var hidden = 0;
        built.slice(0, folded).forEach(function (pair) {
          hidden += pair.querySelectorAll(".lahe-thread-turn").length;
        });
        node.appendChild(buildEarlier(id, node, hidden, folded));
      }
      built.forEach(function (pair, index) {
        node.appendChild(pair);
        applyRound(pair, index >= folded || roundState[id].earlierOpen === true);
      });
      // The reviewer's proofreading answer, sent and not yet answered. It is
      // the current turn rather than a round, so it follows the rounds.
      if (answeredProofread(item)) {
        var pending = el("div", "lahe-thread-pending");
        appendTurn(pending, "You", item[record.FIELD.NOTE], item[record.FIELD.UPDATED_AT] || null, "reviewer");
        node.appendChild(pending);
      }
      return node;
    }

    /**
     * The one line that holds a long thread's older rounds.
     *
     * @param {string} id the item
     * @param {Element} thread the thread section the rounds live in
     * @param {number} hidden how many turns sit behind it
     * @param {number} folded how many rounds, from the oldest, it holds
     */
    function buildEarlier(id, thread, hidden, folded) {
      var button = el("button", "lahe-thread-earlier");
      button.setAttribute("type", "button");
      var chev = el("span", "lahe-thread-earlier-chev");
      chev.innerHTML = overlayModule.CHEVRON_ICON;
      button.appendChild(chev);
      var label = el("span", "lahe-thread-earlier-label", "");
      button.appendChild(label);
      var paint = function (open) {
        button.setAttribute("aria-expanded", open ? "true" : "false");
        label.textContent = open
          ? "Hide earlier messages"
          : hidden === 1
          ? "Show 1 earlier message"
          : "Show " + hidden + " earlier messages";
      };
      paint(roundState[id].earlierOpen === true);
      button.addEventListener("click", function () {
        // SESSION MEMORY, NOT STORAGE. Every draw starts folded again by the
        // rule; this only stops a repaint shutting what the reviewer opened.
        var open = roundState[id].earlierOpen !== true;
        roundState[id].earlierOpen = open;
        Array.prototype.forEach.call(thread.querySelectorAll(".lahe-thread-round"), function (pair, index) {
          if (index < folded) applyRound(pair, open);
        });
        paint(open);
      });
      return button;
    }

    /**
     * One completed exchange: the reviewer's turn, then the agent's.
     */
    function buildRound(id, round, index) {
      var pair = el("div", "lahe-thread-round");
      pair.setAttribute("data-lahe-round", String(index));
      var turns = el("div", "lahe-round-turns");

      var reviewer = round.reviewer || {};
      // A run's change text is written for the agent, and the card already
      // leads with the reviewer's own two lines for it, so a round on a run
      // record does not print it again.
      var runCard = !!overlayModule.runSummary(itemById(id));
      var said = [];
      if (reviewer.note) said.push(reviewer.note);
      if (reviewer.change && !runCard && reviewer.change !== reviewer.note) said.push(reviewer.change);
      if (said.length) appendTurn(turns, "You", said.join("\n"), reviewer.at, "reviewer");
      appendPrevious(turns, round.agent);
      var agent = round.agent || {};
      var name = agent.agent || "agent";
      var answer = [];
      if (agent.text) answer.push(agent.text);
      if (agent.reason && agent.reason !== agent.text) answer.push(agent.reason);
      if (!answer.length) answer.push(STATUS_WORDS[agent.status] || agent.status || "");
      appendTurn(turns, name, answer.join("\n\n"), agent.at, "agent", agent.files);

      pair.appendChild(turns);
      return pair;
    }

    function applyRound(pair, open) {
      pair.setAttribute("data-lahe-open", open ? "true" : "false");
      return open;
    }

    function appendPrevious(host, reply) {
      ((reply && reply.previous) || []).forEach(function (prior) {
        var words = [prior.text, prior.reason !== prior.text ? prior.reason : null].filter(Boolean).join("\n\n");
        appendTurn(host, prior.agent || "agent", words || STATUS_WORDS[prior.status] || prior.status || "", prior.at, "agent", prior.files);
      });
    }

    function appendTurn(host, who, text, at, side, files) {
      var turn = el("div", "lahe-thread-turn");
      turn.setAttribute("data-lahe-turn", side === "agent" ? "agent" : "reviewer");
      overlayModule.fillTurn(turn, el, {
        side: side === "agent" ? "agent" : "you",
        who: who,
        at: at || null,
        text: String(text || ""),
        files: files,
        names: { cap: "lahe-thread-head", time: "lahe-thread-time", text: "lahe-thread-text" }
      });
      host.appendChild(turn);
    }

    function clearThread(id) {
      var node = threads[id];
      if (node) rail.detachCardNode(id, node);
      delete threads[id];
      delete roundState[id];
    }

    function drawComposer(item) {
      var id = item[record.FIELD.ID];
      if (!doc) return null;
      if (!composers[id]) {
        var node = el("section", "lahe-followup");
        node.setAttribute("data-lahe-followup", id);
        // No label above the box: the placeholder says what it is for.
        var input = el("textarea", "lahe-followup-input");
        input.id = "lahe-followup-" + id;
        input.setAttribute("aria-label", "Follow up");
        input.setAttribute("rows", "3");
        input.setAttribute("placeholder", "Add a new message");
        input.value = store.readFollowupDraft(reviewId, id);
        input.addEventListener("input", function () {
          if (isReadOnly()) return;
          store.writeFollowupDraft(reviewId, id, input.value);
          paintComposer(node);
        });
        input.addEventListener("keydown", function (event) {
          if (isReadOnly()) {
            // Nothing types in a locked box; a key that would have typed or
            // sent still gets the way out. Tab, the arrows, Escape and every
            // chord are left alone (highlight.js isTypingKey).
            if (overlayModule.isTypingKey(event)) nudgeRefusal();
            return;
          }
          if (gestures.isSendEvent(event, store && store.readSendKey ? store.readSendKey() : undefined)) {
            event.preventDefault();
            submitFollowup(id, input.value);
          }
        });
        // A press on a locked composer answers at once (board row
        // LAHE-readonly-click-feedback). Focus alone does not, so tabbing
        // through the rail is quiet; the first key typed answers instead.
        node.addEventListener("pointerdown", function () {
          if (isReadOnly()) nudgeRefusal();
        });
        node.appendChild(input);
        var actions = el("div", "cardacts");
        var send = el("button", "cardact", "Send");
        send.setAttribute("type", "button");
        overlayModule.paintSendButton(send, !!(store && typeof store.isHeld === "function" && store.isHeld(reviewId)), "Send");
        send.addEventListener("click", function () {
          submitFollowup(id, input.value);
        });
        actions.appendChild(send);
        node.appendChild(actions);
        composers[id] = node;
        paintComposer(node);
        ensureStyle(node);
        rail.attachCardContinuation(id, node);
      } else {
        var saved = store.readFollowupDraft(reviewId, id);
        var field = composers[id].querySelector("textarea");
        if (field && field !== field.getRootNode().activeElement && field.value !== saved) field.value = saved;
        paintComposer(composers[id]);
      }
      return composers[id];
    }

    /**
     * The composer's Send and lock. Send is off while the box is blank or
     * whitespace only (board row LAHE-send-disabled-when-empty), and comes back
     * on input, including a restored draft. In a read-only window both controls
     * are locked rather than disabled, so a click still gets the way out.
     */
    function paintComposer(node) {
      if (!node) return;
      var field = node.querySelector("textarea");
      var send = node.querySelector("button");
      if (!field || !send) return;
      var locked = isReadOnly();
      overlayModule.setLocked(field, locked);
      overlayModule.setLocked(send, locked);
      overlayModule.paintSendForField(send, field, false);
    }

    function nudgeRefusal() {
      if (rail && typeof rail.nudgeRefusal === "function") rail.nudgeRefusal();
    }

    function focusComposer(id) {
      if (isReadOnly()) return null;
      var item = itemById(id);
      var node = composers[id] || (item && item[record.FIELD.REPLY] ? drawComposer(item) : null);
      var input = node && node.querySelector("textarea");
      if (input && typeof input.focus === "function") input.focus();
      return input || null;
    }

    function clearComposer(id) {
      var node = composers[id];
      if (node) rail.detachCardNode(id, node);
      delete composers[id];
    }

    /**
     * @param {Object} item the record as it stood
     * @param {Object} next the new revision
     * @param {string|null} notice the line the card shows, or null for none
     * @param {{quiet?: boolean}} [options] `quiet` is a TOOL round: no notice,
     *   no tab switch, no focus, and the card keeps the state and the pane the
     *   reviewer last saw. See record.TOOL_ROUND.
     */
    function continueItem(item, next, notice, options) {
      if (isReadOnly() || !next || next === item) return item;
      // The full-record event is durable before any record, draft, or UI
      // mutation. A storage refusal therefore leaves the answer and draft
      // intact; a later record failure remains recoverable from the outbox.
      var event = postReady(next);
      if (!event) return item;
      store.write(reviewId, next);
      try {
        store.clearFollowupDraft(reviewId, item[record.FIELD.ID]);
      } catch (err) {
        if (err && err.failure) rail.failures.add(err.failure);
      }
      var quiet = !!(options && options.quiet);
      rail.upsertCard(next);
      rail.setCardState(next[record.FIELD.ID], quiet ? record.STATE.HANDLED : record.STATE.READY);
      rail.setAgentMessage(next[record.FIELD.ID], null);
      rail.setCardNotice(next[record.FIELD.ID], quiet ? null : notice || null);
      clearQuestion(next[record.FIELD.ID]);
      clearComposer(next[record.FIELD.ID]);
      onContinued(next);
      refresh();
      // A TOOL ROUND ENDS HERE. Repainting the passage, pulling the reviewer to
      // another tab and taking their focus are all ways of saying "look at
      // this", and there is nothing here for them to look at.
      if (quiet) return next;
      repaintReopened(next[record.FIELD.ID]);
      // A proofreading answer is made on a hand edit's card; stayInPane keeps
      // the reviewer in whichever pane the rail now places that card in,
      // rather than assuming one.
      rail.selectTab(options && options.stayInPane ? overlayModule.paneForItem(next) : rail.TAB.ACTIVE);
      if (typeof rail.revealCard === "function") rail.revealCard(next[record.FIELD.ID]);
      var card = rail.cardNode(next[record.FIELD.ID]);
      if (card && typeof card.focus === "function") {
        card.tabIndex = -1;
        card.focus();
      }
      return next;
    }

    /**
     * The reviewer's answer to what the agent said, and now the only way a
     * handled item goes back to ready by hand.
     *
     * THE TRANSITION IS ASSERTED, not assumed. It used to be enough for
     * reopenItem alone to check this, because Reopen was the button that ended
     * the handled state and a follow-up merely rode the same helper. With the
     * button gone this is the manual path R38 travels, so a transition the
     * lifecycle table forbids has to fail loudly here rather than leave the rail
     * and the log disagreeing about what state the item is in.
     */
    function submitFollowup(id, text) {
      var item = itemById(id);
      // A read-only window answers the press with the way out, whatever is in
      // the box (board row LAHE-readonly-click-feedback).
      if (isReadOnly()) {
        nudgeRefusal();
        return item;
      }
      if (!item || !item[record.FIELD.REPLY] || !String(text || "").trim()) return item;
      lifecycle.assertTransition(item[record.FIELD.STATE], record.STATE.READY, lifecycle.ACTOR.REVIEWER);
      return continueItem(item, record.followUp(item, String(text)), "Follow-up sent. It is back in front of the agent.");
    }

    /** Agent text, bounded by review_format's own bound, marker visible. */
    function boundedText(text) {
      return reviewFormat.boundData(text, reviewFormat.REPLY_TEXT_MAX);
    }

    // -------------------------------------------------------------------------
    // Reopening (R38)
    // -------------------------------------------------------------------------

    /**
     * Put a handled item back in front of the agent.
     *
     * The transition is asserted rather than assumed, so a reopen from a state
     * the table does not allow fails loud here instead of leaving the rail and
     * the log disagreeing.
     *
     * `options.note` adds one tool-generated sentence to the carried note, and
     * `options.notice` replaces the line the card shows. The page check's
     * stamp round passes the note (replay.pageCheckReasonFor), and Keep mine
     * on a refused card's clash passes a notice. The button in this file
     * passes neither, so the reviewer's own reopen is unchanged: same rev
     * bump, same event, same rail behavior.
     *
     * TWO THINGS THE CHECK'S REOPEN DOES THAT THE BUTTON DOES NOT, both from
     * the loop of 2026-09-10 (see record.js, "The page check's stamp"):
     *
     *   the sentence lands at most once   record.appendNoteOnce. Thirteen
     *                                     reopens appended thirteen copies of
     *                                     the same sentence to one note.
     *   the reopen is stamped             `options.pageCheck` records which
     *                                     revision the check created, so the
     *                                     check can recognize its own reopen
     *                                     coming back and stay quiet.
     */
    function reopenItem(id, options) {
      var opts = options || {};
      var item = itemById(id);
      if (!item) return null;
      if (isReadOnly()) return item;
      var draft = store.readFollowupDraft(reviewId, id);
      if (draft && draft.trim()) return item;
      lifecycle.assertTransition(item[record.FIELD.STATE], record.STATE.READY, lifecycle.ACTOR.REVIEWER);

      // Reopen issue archives the answered round and bumps the rev once. Two things depend on
      // it: a stale or duplicate reply.folded still naming the old rev now fails
      // the revision rule and cannot send the just-reopened item back to Done;
      // and an offline reopen arrives at a rev the store has never seen, so
      // merge's BROWSER_NEWER_REV protects it instead of it being discarded at
      // equal rev (STATE/REPLY are not content fields).
      var reopened;
      if (opts.pageCheck) {
        reopened = record.pageCheckReopenOf(item, opts.note, null, opts.tool || null);
      } else {
        reopened = record.reopenIssue(item);
        if (typeof opts.note === "string" && opts.note.trim()) {
          reopened[record.FIELD.NOTE] = record.appendNoteOnce(reopened[record.FIELD.NOTE], opts.note);
        }
      }
      counters.reopened += 1;
      var quiet = !!record.toolRoundOf(reopened);
      return continueItem(
        item,
        reopened,
        opts.notice || "Issue reopened. The unchanged request is back in front of the agent.",
        { quiet: quiet }
      );
    }

    /**
     * Queue the new ready revision through the ordinary item path.
     *
     * The revision already moved, so the helper's usual projection rule drops
     * the old current reply while retaining it inside the carried thread.
     */
    function postReady(item) {
      var client = typeof sync === "function" ? sync() : sync;
      if (client && typeof client.recordItem === "function") {
        return client.recordItem(item, { immediate: "ready" });
      }
      if (!store || typeof store.queueEvent !== "function") return null;
      var event = protocol.newEvent({
        event: protocol.EVENT.ITEM_READY,
        event_id: record.randomId("evt"),
        review: reviewId,
        item: item[record.FIELD.ID],
        rev: item[record.FIELD.REV],
        page_path: item[record.FIELD.PAGE_PATH],
        page_title: item[record.FIELD.PAGE_TITLE],
        page_seq: item[record.FIELD.PAGE_SEQ],
        payload: { record: item }
      });
      store.queueEvent(reviewId, event);
      if (client && typeof client.flush === "function") client.flush();
      return event;
    }

    // -------------------------------------------------------------------------
    // What arrives from the helper
    // -------------------------------------------------------------------------

    /**
     * Apply folded replies, rejected lines and other browsers' read marks from
     * 1B's poll loop.
     *
     * This file never reads a reply file and never edits sync.js: the helper is
     * the single reader of reply files, and the library sees only what it
     * folded.
     *
     * @param {object[]} events reply.folded, reply.rejected and reply.seen events
     */
    // AN ANSWER NEVER TAKES A COMMENT OUT FROM UNDER A REWORDING. An answer sent
    // before the helper heard the first keystroke is accepted there and arrives
    // here in the middle of a sentence. Applying it closed the card, saved the
    // half sentence as sent, or marked words done that no agent saw. So it waits
    // until the item is no longer a draft. Typed back to the old words, it is the
    // answer; sent at a new revision, it is an answer to the older words, and the
    // card says so. A reload needs nothing kept: the helper delivers it again.
    function mustWait(event) {
      var item = itemById(event[protocol.EVENT_FIELD.ITEM]);
      return !!item && record.isDraft(item) && event.accepted === true;
    }

    function applyWaitingAnswers() {
      if (!waitingAnswers.length) return;
      var due = waitingAnswers.filter(function (event) {
        return !mustWait(event);
      });
      if (!due.length) return;
      waitingAnswers = waitingAnswers.filter(mustWait);
      due.map(foldedReply).forEach(function (result) {
        if (result && result.toast === true) toastReply(result.item);
      });
    }

    function applyReplies(events) {
      var applied = [];
      (events || []).forEach(function (event) {
        var type = event[protocol.EVENT_FIELD.EVENT];
        if (type === protocol.EVENT.REPLY_REJECTED) {
          applied.push(rejectedLine(event));
          return;
        }
        if (type === protocol.EVENT.REPLY_SEEN) {
          applied.push(adoptReadMark(event));
          return;
        }
        if (type !== protocol.EVENT.REPLY_FOLDED) return;
        if (mustWait(event)) {
          waitingAnswers.push(event);
          return;
        }
        applied.push(foldedReply(event));
      });
      refresh();
      var settled = applied.filter(Boolean);
      // EVERY ANSWER GETS ITS WORDS. A batch used to collapse into "3 replies
      // are waiting", which is an interruption that tells the reviewer nothing
      // and still makes them go and look. The stack is what handles a crowd:
      // three stand at a time and the rest wait their turn with no clock
      // running, so a batch of ten is ten messages read one after another.
      settled.forEach(function (result) {
        if (result.toast === true) toastReply(result.item);
      });
      return settled;
    }

    // -------------------------------------------------------------------------
    // What the toast says, and what pressing it does
    // -------------------------------------------------------------------------

    function canToast() {
      return typeof rail.showToast === "function" && !isReadOnly() && !isHidden();
    }

    /** The words the item is about: the passage, or the edit's own sentence. */
    function aboutWords(item) {
      if (!item) return "";
      var context = item[record.FIELD.CONTEXT] || {};
      // A run's change text is written for the agent; the reviewer's line is
      // the run summary's first line, as on the folded card.
      var run = overlayModule.runSummary(item);
      if (run) return run.first;
      if (record.isHandEdit(item)) return item[record.FIELD.CHANGE] || context.quote || "";
      return context.quote || item[record.FIELD.NOTE] || item[record.FIELD.CHANGE] || "";
    }

    /**
     * What the agent said, bounded as agent text always is before it is drawn.
     *
     * A question or a refusal can arrive with no words at all (the status alone
     * is the signal, which is why needsToSeeReply lets them through). The toast
     * still has to say something, so it says what happened.
     */
    function toastText(item) {
      var reply = item[record.FIELD.REPLY] || {};
      var said = reply.text || reply.reason;
      if (hasWords(said)) return clip(boundedText(said), TOAST_TEXT_MAX);
      if (reply.status === record.REPLY_STATUS.QUESTION) return agentName(reply) + " has a question about this.";
      if (reply.status === record.REPLY_STATUS.NOT_HANDLED) return agentName(reply) + " did not do this one.";
      return agentName(reply) + " answered this.";
    }

    /**
     * One reply, on its own toast, with what the agent actually said.
     *
     * The key is the item plus WHICH reply, so the rail's own dedupe stops the
     * same answer being shown twice however many times a remount or a replayed
     * backlog asks for it.
     */
    function toastReply(id, options) {
      if (!canToast()) return null;
      var o = options || {};
      var item = itemById(id);
      if (!item || !item[record.FIELD.REPLY]) return null;
      var reply = item[record.FIELD.REPLY];
      var shown = rail.showToast({
        key: "reply:" + id + ":" + String(replyStamp(item)) + (o.keySuffix || ""),
        label: toastLabelFor(reply),
        text: toastText(item),
        about: clip(aboutWords(item), TOAST_ABOUT_MAX),
        // A QUESTION WAITS. An agent asking is an agent stopped, so the one
        // thing on screen that says so does not time out. So does a reply the
        // reviewer has already let time out once: see showWaiting.
        sticky: o.sticky === true || reply.status === record.REPLY_STATUS.QUESTION,
        onOpen: function () {
          jumpToCard(id);
        },
        onGone: function (why) {
          // THE X MEANS READ. The reviewer looked at the words, decided they
          // needed nothing, and put them away: that is a decision about this
          // reply, and it must not come back as a toast or inside a count.
          // Timing out is the opposite: nobody decided anything, so it starts
          // the neglect clock instead.
          if (why === "timeout") noteNeglected(id);
          else if (why === "user") markOneSeen(id);
        }
      });
      if (shown) life.announced[id] = true;
      return shown;
    }

    /**
     * What a reviewer who has not read these should see, now that waiting is
     * the point rather than arrival.
     *
     * IF IT FITS ON SCREEN, IT IS THE MESSAGE. Ken, looking at a sticky "1 reply
     * is waiting" he could not dismiss by reading it: "if we're going to have a
     * persistent toast on the page that doesn't go away and there's only one
     * message, then why wouldn't it just be that message? Just tell me what it
     * is." A count that costs the same space as the answer and the same
     * permanence, and carries none of the words, is the worst of both.
     *
     * So up to a stackful (TOAST_MAX) come back as themselves, sticky, with
     * their words: the X still means read and pressing one still jumps to its
     * card. Only a pile too big for the stack collapses into a number, because
     * that is the one case where the words genuinely will not fit.
     *
     * @param {string[]} ids the unread replies to put back in front of them
     */
    function showWaiting(ids) {
      if (!canToast() || !ids || !ids.length) return null;
      if (ids.length > toastRoom()) return showSummary(ids);
      ids.forEach(function (id) {
        // A suffixed key, because this same reply already had its arrival toast
        // and the rail shows one toast per key for the life of the page. This
        // is a second, different thing to say about it: it is still waiting.
        toastReply(id, { sticky: true, keySuffix: ":waiting" });
      });
      return ids.length;
    }

    /** How many messages the stack can hold at once. The rail owns the number. */
    function toastRoom() {
      return typeof overlayModule.TOAST_MAX === "number" ? overlayModule.TOAST_MAX : 3;
    }

    /**
     * The count, and the ONLY thing that is ever a count: replies the reviewer
     * was shown, did not touch, and has still not read NEGLECT_MS later.
     *
     * One at a time. A second neglected reply REPLACES the standing summary,
     * because "1 waiting" sitting next to "2 waiting" is exactly the pile Ken
     * asked us to take away. No key is passed: this file owns the one-at-a-time
     * rule, so the rail's per-key dedupe must not also refuse a legitimately
     * new count.
     */
    function showSummary(ids) {
      if (!canToast() || !ids || !ids.length) return null;
      var wanted = Object.create(null);
      ids.forEach(function (id) {
        wanted[id] = true;
      });
      var counts = { total: 0, questions: 0 };
      itemsNow().forEach(function (item) {
        if (!wanted[item[record.FIELD.ID]]) return;
        var reply = item[record.FIELD.REPLY];
        counts.total += 1;
        if (reply && reply.status === record.REPLY_STATUS.QUESTION) counts.questions += 1;
      });
      if (!counts.total) return null;
      if (life.summaryToast && typeof rail.dismissToast === "function") {
        rail.dismissToast(life.summaryToast, "replaced");
      }
      life.summaryToast = rail.showToast({
        label: "Waiting",
        text: waitingSentence(counts),
        about: "Open the review to read them.",
        // IT DOES NOT TIME OUT. This toast exists because a message already
        // timed out unread; letting the reminder do the same thing is the tool
        // forgetting on the reviewer's behalf. It carries an X, and reading the
        // replies takes it away (see paintUnseen).
        sticky: true,
        onOpen: function () {
          openTabFor(ids);
        },
        onGone: function () {
          life.summaryToast = null;
        }
      });
      return life.summaryToast;
    }

    /**
     * On boot: recent answers get their words, old ones get a count.
     *
     * A reply that landed a minute before the reload is news the reviewer has
     * not had yet, and Ken wants the message. One that has been sitting unread
     * since yesterday is a backlog, and a backlog replayed one toast at a time
     * is a stack of things they already know about.
     *
     * Anything already announced on this page is skipped, whatever a remount
     * thinks. Replies on the tab the reviewer is looking at are skipped for the
     * same reason a live one is: they are on screen.
     */
    function toastWaiting() {
      if (!canToast()) return null;
      var now = Date.now();
      var recent = [];
      var stale = [];
      unseenReplyIds(itemsNow(), readSeen()).forEach(function (id) {
        if (life.announced[id]) return;
        var item = itemById(id);
        if (!item || watchingTab(paneOf(item))) return;
        if (replyAge(item, now) >= neglectMs) stale.push(id);
        else recent.push(id);
      });
      recent.forEach(function (id) {
        toastReply(id);
      });
      if (stale.length) {
        stale.forEach(function (id) {
          life.announced[id] = true;
        });
        showWaiting(stale);
      }
      return recent.length + (stale.length ? 1 : 0);
    }

    /** How long this reply has been sitting there. Unknown counts as brand new. */
    function replyAge(item, atMs) {
      var reply = item && item[record.FIELD.REPLY];
      var at = reply && reply.at ? Date.parse(reply.at) : NaN;
      if (isNaN(at)) return 0;
      return Math.max(0, atMs - at);
    }

    // -------------------------------------------------------------------------
    // Neglect
    // -------------------------------------------------------------------------

    /**
     * Forget the records that are no longer in the review.
     *
     * The page's memory is two maps keyed by item id, and they are the right
     * shape for what they answer ("have I already said this?", "did anyone read
     * it?"). What they had no answer for is an item that GOES: the reviewer
     * deletes it, undoes it, or answers a collision with "take the page's". The
     * key then sits there for the life of the page with no record behind it
     * (the 2026-09-16 memory audit).
     *
     * GONE IS ASKED OF THE REVIEW, NOT OF THIS PAGE. A review spans pages and
     * this tab is handed a page-scoped store, so page A's records read as absent
     * the moment the reviewer clicks through to page B. Forgetting them there
     * would re-announce the whole backlog on every round trip, which is exactly
     * the pile rule 5 (once per page life) exists to prevent. With no unscoped
     * store to ask, nothing is forgotten: keeping a stale key is a bounded cost
     * and re-toasting a read reply is not.
     *
     * A HANDLED item is not gone either: it is in Done, it is reopenable (R38),
     * and it must still count as announced.
     */
    function forgetGoneItems() {
      if (!allStore || typeof allStore.read !== "function") return false;
      var live = Object.create(null);
      allStore.read(reviewId).forEach(function (item) {
        live[item[record.FIELD.ID]] = true;
      });
      Object.keys(life.announced).forEach(function (id) {
        if (!live[id]) delete life.announced[id];
      });
      Object.keys(life.neglected).forEach(function (id) {
        if (!live[id]) delete life.neglected[id];
      });
      return true;
    }

    /** This reply was shown, ignored, and ran out of time. Start the clock. */
    function noteNeglected(id) {
      life.neglected[id] = true;
      return scheduleNeglect();
    }

    /**
     * One pending sweep at a time.
     *
     * A second reply that times out while a sweep is already pending joins that
     * sweep rather than booking its own, which is a little early for it and is
     * the right trade: two sweeps a few seconds apart would put up two counts,
     * and one count is the whole point.
     */
    function scheduleNeglect() {
      var view = doc && doc.defaultView;
      if (!view || typeof view.setTimeout !== "function") return null;
      if (neglectTimer) return neglectTimer;
      // harness-allow-timer: how long neglect has to last before the tool says
      // so, pinned at NEGLECT_MS. It is a duration, not a wait on a condition.
      neglectTimer = view.setTimeout(function () {
        neglectTimer = null;
        sweepNeglected();
      }, neglectMs);
      return neglectTimer;
    }

    /** Which of the ignored replies are still unread, and still off screen. */
    function sweepNeglected() {
      if (!canToast()) return null;
      var unread = unseenReplyIds(itemsNow(), readSeen());
      var onScreen = toastedIdsOnScreen();
      var ids = Object.keys(life.neglected).filter(function (id) {
        return unread.indexOf(id) !== -1 && onScreen.indexOf(id) === -1;
      });
      if (!ids.length) return null;
      return showWaiting(ids);
    }

    /**
     * The item ids whose own toast is standing right now.
     *
     * A count must never talk about something the reviewer can read in full a
     * few pixels away. The toast keys carry the id, which is the only thing the
     * rail knows about a reply and all this needs.
     */
    function toastedIdsOnScreen() {
      if (typeof rail.toastInfo !== "function") return [];
      return rail.toastInfo().toasts.reduce(function (out, toast) {
        var parts = String(toast.key || "").split(":");
        if (parts[0] === "reply" && parts[1]) out.push(parts[1]);
        return out;
      }, []);
    }

    /** One reply, read, durably. The same path a tab visit writes through. */
    function markOneSeen(id) {
      if (isReadOnly()) return false;
      writeSeen(
        seenMarksFor(itemsNow(), readSeen(), function (candidate) {
          return candidate[record.FIELD.ID] === id;
        })
      );
      delete life.neglected[id];
      paintUnseen();
      return true;
    }

    /**
     * The way in, from the toast: open the rail, go to the card, and count the
     * reply as read, because the reviewer is now looking at it.
     *
     * It uses the rail's own seams and adds none: collapse, selectTab (which is
     * what tells this file to mark the tab's replies seen) and the card node.
     */
    function jumpToCard(id) {
      var item = itemById(id);
      if (!item) return false;
      var tab = paneOf(item);
      if (typeof rail.collapse === "function") rail.collapse(false);
      if (typeof rail.selectTab === "function") rail.selectTab(tab);
      // The Active filter may be hiding this card; pressing the toast is asking
      // to see it.
      if (typeof rail.revealCard === "function") rail.revealCard(id);
      // A folded card is opened on the way in. Pressing a toast is the reviewer
      // saying "show me that one", and landing them on a one-line card they then
      // have to press again is the trip this path exists to save.
      if (typeof rail.setCardCollapsed === "function") rail.setCardCollapsed(id, false);
      var node = rail.cardNode(id);
      if (node) {
        if (typeof node.scrollIntoView === "function") node.scrollIntoView({ block: "nearest" });
        node.tabIndex = -1;
        if (typeof node.focus === "function") node.focus();
      }
      markRepliesSeen(tab);
      return true;
    }

    /** The summary toast's way in: the tab holding the most of what is waiting. */
    function openTabFor(ids) {
      var grouped = Object.create(null);
      (ids || []).forEach(function (id) {
        var item = itemById(id);
        if (!item) return;
        var tab = paneOf(item);
        grouped[tab] = (grouped[tab] || 0) + 1;
      });
      var best = null;
      Object.keys(grouped).forEach(function (tab) {
        if (!best || grouped[tab] > grouped[best]) best = tab;
      });
      if (typeof rail.collapse === "function") rail.collapse(false);
      if (best && typeof rail.selectTab === "function") rail.selectTab(best);
      return best;
    }

    /**
     * A line the helper could not read.
     *
     * A dismissible chip naming the FILE and the LINE, because that is what the
     * person fixing it needs and a message saying "a reply was malformed" is
     * not something anyone can act on. Dismissal is 1B's, and it sticks.
     */
    function rejectedLine(event) {
      counters.rejected += 1;
      var detail =
        String(event.file || "a reply file") +
        " line " +
        String(event.line === undefined || event.line === null ? "?" : event.line) +
        ": " +
        String(event.reason || "unreadable");
      rail.failures.add(failures.failure("REPLY_LINE_MALFORMED", detail));
      return { kind: "rejected", detail: detail };
    }

    /**
     * A HANDLED FIX IS EXPECTED TO CHANGE ITS OWN PASSAGE.
     *
     * The agent rewrites the passage the item pointed at, the page reloads,
     * replay cannot re-anchor the record (correctly: those words are gone), and
     * the card gets the lost-anchor badge. Then the reply folds and the same
     * card says both "I made the change" and "this could not be matched to this
     * version of the page". The reviewer read it as the tool contradicting
     * itself, and they were right: reported live on 2026-08-18.
     *
     * So a fold to HANDLED ends the anchor's claim on the card. The stamp is
     * cleared on the record too, not just the badge, because the stamp is what
     * review.json projects: leaving it would keep telling agents the region is
     * lost for work that is finished. Nothing reads the stamp on the way back
     * out (a reopen bumps the revision and returns the item to ready, and the
     * next replay pass re-evaluates the anchor from scratch), so clearing it
     * costs the reopen path nothing and a genuinely lost region is stamped
     * again on that pass.
     *
     * Only HANDLED. A not_handled reply or a question leaves work in front of
     * the reviewer, the anchor still matters, and the badge stays honest.
     */
    function forgetLostAnchor(item) {
      var region = item[record.FIELD.REGION];
      if (!region || !region.lost) return false;
      var nextRegion = Object.assign({}, region);
      nextRegion.lost = null;
      item[record.FIELD.REGION] = nextRegion;
      return true;
    }

    function clearAnchorBadges(id) {
      if (typeof rail.clearCardBadge !== "function") return;
      failures.ANCHOR_FAILURE_CODES.forEach(function (code) {
        rail.clearCardBadge(id, code);
      });
    }

    function foldedReply(event) {
      var id = event[protocol.EVENT_FIELD.ITEM];
      var item = id ? itemById(id) : null;
      // A reply for something this browser does not hold. The helper still has
      // it; there is nothing to draw here and nothing to be wrong about.
      if (!item) return null;

      var reply = event.reply || {};
      var replyRev = event[protocol.EVENT_FIELD.REV];

      // A CARD THE REVIEWER CLOSED TAKES NO REPLY. Every load re-delivers the
      // answers folded before the close, and the helper refuses any after it;
      // neither may move the card, word it, toast it, or put a notice on it.
      if (record.isClosedByReviewer(item)) {
        return { kind: "closed", item: id, state: item[record.FIELD.STATE], toast: false };
      }

      // The refusal, on the card. Two ways to get here: the helper refused the
      // line, or the reviewer reworded in THIS browser while the helper was
      // down, so the fold looked current when it happened and does not now.
      // Both mean the same thing to the reviewer and say the same sentence.
      if (event.accepted !== true || !lifecycle.replyApplies(item, replyRev)) {
        counters.refused += 1;
        rail.upsertCard(item);
        rail.setCardNotice(id, agentName(reply) + " " + STALE_NOTICE);
        return { kind: "refused", item: id, state: item[record.FIELD.STATE] };
      }

      counters.folded += 1;
      // WHAT THIS BROWSER ALREADY KNEW. The reply cursor starts at zero on
      // every load, so a reload re-delivers every folded reply the helper has.
      // Re-applying them is harmless and correct; toasting them again is the
      // reviewer being told about yesterday's answers every time they refresh.
      // The stamp names WHICH reply, so an identical one is not news.
      var hadStamp = replyStamp(item);
      // A SUPERSEDED DUPLICATE IS NOT NEWS EITHER. An agent can answer the same
      // revision twice (rde58be04d90e, 2026-09-10: two lines for one item,
      // fifteen seconds apart). Every load replays both folds in order, and the
      // older one differs from the stamp this browser holds, so it read as a
      // fresh reply and toasted an answer Ken had read half an hour before, on
      // every reload. A fold for the revision this record already answers,
      // carrying an older timestamp than the reply it holds, is left exactly as
      // it is: not applied, not announced.
      var heldReply = item[record.FIELD.REPLY];
      var foldAt = event[protocol.EVENT_FIELD.TS] || null;
      if (
        heldReply &&
        heldReply.at &&
        foldAt &&
        Number(replyRev) === Number(item[record.FIELD.REV]) &&
        foldAt < heldReply.at
      ) {
        return { kind: "superseded", item: id, state: item[record.FIELD.STATE], toast: false };
      }
      var next = Object.assign({}, item);
      next[record.FIELD.STATE] = event.state || item[record.FIELD.STATE];
      next[record.FIELD.REPLY] = {
        status: reply.status || null,
        agent: reply.agent || null,
        reason: reply.reason || null,
        text: reply.text || null,
        files: Array.isArray(reply.files) ? reply.files.slice() : [],
        at: event[protocol.EVENT_FIELD.TS] || null,
        user_needs_to_see_reply: reply.user_needs_to_see_reply === true
      };
      // A proofread question keeps its fixes: the card's "Use the fixes" is
      // built from them. Only on a reply that has them.
      if (reply.proofread === true) {
        next[record.FIELD.REPLY].proofread = true;
        next[record.FIELD.REPLY].suggestions = Array.isArray(reply.suggestions)
          ? reply.suggestions.map(function (sg) {
              return { block: sg.block, from: sg.from, to: sg.to };
            })
          : [];
      }
      next[record.FIELD.REPLY] = record.retainReplies(item, next[record.FIELD.REPLY]);
      var notOnPage = event.handled_not_on_page === true;
      next[record.FIELD.HANDLED_NOT_ON_PAGE] = notOnPage;
      // An accepted answer means no close stands at this revision.
      delete next[record.FIELD.CLOSED_BY];
      delete next[record.FIELD.CLOSED_AT];
      if (next[record.FIELD.STATE] === record.STATE.HANDLED) forgetLostAnchor(next);
      store.write(reviewId, next);

      rail.upsertCard(next);
      rail.setCardState(id, shownState(next));
      // The one sentence that is not "the agent answered": the answer arrived
      // and the change did not. The card keeps saying it, because the item is
      // still the reviewer's outstanding work.
      rail.setCardNotice(id, notOnPage ? agentName(reply) + " " + NOT_ON_PAGE_NOTICE : null);
      if (next[record.FIELD.STATE] === record.STATE.HANDLED) clearAnchorBadges(id);

      // THE ANSWER TO A TOOL ROUND. The tool asked, the agent answered, and the
      // reviewer is in neither half of that, so the card says nothing new. The
      // one exception is a refusal, which is a decision that may need a person.
      var toolAnswer = !!record.toolRoundOf(next);
      if (toolAnswer) {
        rail.setAgentMessage(id, null);
        clearQuestion(id);
        rail.setCardNotice(id, toolRoundNotice(next));
      } else if (reply.status === record.REPLY_STATUS.QUESTION) {
        // A QUESTION IS NOT AN AGENT MESSAGE. The rail's own carrier is the
        // quiet one, and it is right for "I made the change" and for "I could
        // not, and here is why". A question gets the block below instead, and
        // only that block: the same sentence in two places on one card is how
        // the loud one stops reading as loud.
        rail.setAgentMessage(id, null);
        drawQuestion(next);
      } else {
        rail.setAgentMessage(id, agentMessageFor(next));
        clearQuestion(id);
      }

      // IT ARRIVED IN FRONT OF THEM, OR IT NEVER NEEDED THEM. Two replies are
      // stamped read the moment they fold: one that lands on the tab the
      // reviewer is already sitting on (it is on screen, and a badge would flash
      // on and back off around something they can see), and one the agent did
      // not flag on a handled item (a routine confirmation, which belongs on the
      // card for the record and nowhere else). Stamped here, before applyReplies
      // repaints, so neither can turn up unread later. Every other case leaves
      // it unseen and the badge appears on the next paint, on the tab the card
      // is in.
      var watching = watchingTab(paneOf(next));
      // A FOLDED CARD ON THE TAB BEING WATCHED IS STILL NOT READ: its words are
      // off the screen, so it keeps "1 new" until the reviewer opens it.
      var watchingOpen = watching && !cardIsFolded(id);
      if (watchingOpen || toolAnswer || !needsToSeeReply(next[record.FIELD.REPLY])) {
        // DURABLE, not just quiet. Suppressing the toast and the badge is only
        // half of "the reviewer has seen this": the mark has to reach storage,
        // or the next load finds it unread and announces it all over again.
        // Scoped to this one item, so nothing else's mark is touched.
        writeSeen(
          seenMarksFor(itemsNow(), readSeen(), function (candidate) {
            return candidate[record.FIELD.ID] === id;
          })
        );
      }

      return {
        kind: "folded",
        item: id,
        state: next[record.FIELD.STATE],
        status: reply.status,
        // Decided here, where the "was the reviewer watching" answer is true,
        // and acted on in applyReplies once every event in the batch is folded.
        toast: shouldToastReply({
          reply: next[record.FIELD.REPLY],
          // A tool round is never toasted, whatever the agent put on its reply.
          watching: watching || toolAnswer,
          readOnly: isReadOnly(),
          known: hadStamp === replyStamp(next)
        })
      };
    }

    // -------------------------------------------------------------------------
    // The question
    // -------------------------------------------------------------------------

    function drawQuestion(item) {
      var id = item[record.FIELD.ID];
      var reply = item[record.FIELD.REPLY] || {};
      if (!doc) return null;
      if (!asks[id]) {
        asks[id] = buildQuestion(id);
        ensureStyle(asks[id]);
        rail.attachCardNode(id, asks[id]);
        counters.questions += 1;
      }
      var node = asks[id];
      node.querySelector(".lahe-ask-name").textContent = agentName(reply) + " is asking";
      var time = node.querySelector(".lahe-ask-time");
      if (reply.at) {
        time.textContent = overlayModule.captionTimeLabel(reply.at);
        time.setAttribute("datetime", reply.at);
        time.setAttribute("title", new Date(reply.at).toLocaleString());
      } else {
        time.textContent = "";
        time.removeAttribute("datetime");
        time.removeAttribute("title");
      }
      node.querySelector(".lahe-ask-text").textContent = boundedText(reply.text || "");
      paintProofread(node, item);
      markCard(id, true);
      return node;
    }

    /**
     * The proofreading question's two answers, on the question block.
     *
     * Only a question marked proofread gets them, because its answer is always
     * one of two. They wear the conflict card's register (`cardact`, two at
     * equal weight). "Use the fixes" is left out when a fix cannot apply; the
     * reviewer then answers in the follow-up box below, as for any question.
     */
    function paintProofread(node, item) {
      var acts = node.querySelector("[data-lahe-proofread]");
      var offer = proofreadOffer(item);
      if (!offer) {
        if (acts) acts.parentNode.removeChild(acts);
        return null;
      }
      paintFixes(node, item);
      if (!acts) {
        acts = el("div", "cardacts lahe-ask-acts");
        acts.setAttribute("data-lahe-proofread", "");
        var use = el("button", "cardact", PROOFREAD.USE_LABEL);
        use.setAttribute("type", "button");
        use.setAttribute("data-lahe-act", "use-fixes");
        use.addEventListener("click", function () {
          answerProofread(item[record.FIELD.ID], "use");
        });
        var keep = el("button", "cardact", PROOFREAD.KEEP_LABEL);
        keep.setAttribute("type", "button");
        keep.setAttribute("data-lahe-act", "keep-mine");
        keep.addEventListener("click", function () {
          answerProofread(item[record.FIELD.ID], "keep");
        });
        acts.appendChild(use);
        acts.appendChild(keep);
        node.appendChild(acts);
      }
      var useBtn = acts.querySelector("[data-lahe-act='use-fixes']");
      useBtn.hidden = !offer.useFixes;
      var readOnly = isReadOnly();
      useBtn.disabled = readOnly;
      acts.querySelector("[data-lahe-act='keep-mine']").disabled = readOnly;
      return acts;
    }

    /**
     * The fixes, drawn as from and to from the same list proofreadOffer
     * applies, so what the reviewer reads is what the button does. Every
     * word is set with textContent; the agent wrote them.
     */
    function paintFixes(node, item) {
      var list = node.querySelector(".lahe-ask-fixes");
      var suggestions = item[record.FIELD.REPLY].suggestions;
      if (!Array.isArray(suggestions) || !suggestions.length) {
        if (list) list.parentNode.removeChild(list);
        return null;
      }
      if (!list) {
        list = el("ol", "lahe-ask-fixes");
        list.setAttribute("data-lahe-fixes", "");
        var anchorNode = node.querySelector("[data-lahe-proofread]");
        node.insertBefore(list, anchorNode);
      }
      while (list.firstChild) list.removeChild(list.firstChild);
      var blocks = item[record.FIELD.NEW_BLOCKS] || [];
      suggestions.forEach(function (sg) {
        var row = el("li", "lahe-fix");
        row.setAttribute("data-lahe-fix", "");
        var block = blocks[sg.block];
        var start = block && typeof block.html === "string" ? plainStart(block.html) : "";
        row.appendChild(el("span", "lahe-fix-where", "Block " + (Number(sg.block) + 1) + (start ? ": " + start : "")));
        var from = el("span", "lahe-fix-from", boundedText(String(sg.from)));
        from.setAttribute("data-lahe-fix-from", "");
        var to = el("span", "lahe-fix-to", boundedText(String(sg.to)));
        to.setAttribute("data-lahe-fix-to", "");
        row.appendChild(from);
        row.appendChild(doc.createTextNode(" \u2192 "));
        row.appendChild(to);
        list.appendChild(row);
      });
      return list;
    }

    /** The block's first words as plain text, for the row's label. */
    function plainStart(html) {
      // A template's content is inert: nothing loads and no handler runs.
      var probe = doc.createElement("template");
      probe.innerHTML = String(html).slice(0, 2000);
      var text = (probe.content.textContent || "").replace(/\s+/g, " ").trim();
      return text.length > 40 ? text.slice(0, 40) + "..." : text;
    }

    /**
     * Answer the proofreading question from its button. Read off the record as
     * it stands at the press, not as it stood when the button was drawn.
     */
    function answerProofread(id, which) {
      var item = itemById(id);
      var offer = item ? proofreadOffer(item) : null;
      if (!offer || isReadOnly()) return item;
      var next = which === "use" ? offer.useFixes : keepMineRecord(item);
      if (!next) return item;
      lifecycle.assertTransition(item[record.FIELD.STATE], record.STATE.READY, lifecycle.ACTOR.REVIEWER);
      return continueItem(item, next, PROOFREAD.WAITING, { stayInPane: true });
    }

    function buildQuestion(id) {
      var node = el("aside", ASK_CLASS);
      node.setAttribute("data-lahe-item", id);
      node.setAttribute("role", "note");

      // An agent turn: the asking line is its caption, the question its bubble.
      var parts = overlayModule.fillTurn(node, el, {
        side: "agent",
        who: "",
        at: null,
        bubble: el("p", "lahe-ask-text", ""),
        names: { cap: "lahe-ask-who", who: "lahe-ask-name" }
      });
      parts.cap.insertBefore(el("span", "lahe-ask-dot"), parts.cap.firstChild);
      // Always present, so drawQuestion can fill or empty it in place.
      parts.cap.appendChild(el("time", "turn__time lahe-ask-time", ""));

      // NO BUTTON HERE. There was an Answer button, on the theory that a
      // question with nothing to press is a notification. It could never do
      // anything: drawComposer runs for every item that has a reply, above,
      // before the question is drawn, so the box to answer in is already on the
      // card. Pressing Answer moved the caret into a textarea the reviewer was
      // already looking at, which is no visible change at all, and it spent the
      // most valuable strip in the block saying so.
      return node;
    }

    function clearQuestion(id) {
      var node = asks[id];
      if (node && node.parentNode) node.parentNode.removeChild(node);
      delete asks[id];
      markCard(id, false);
      return true;
    }

    /** The card itself carries the mark, so it sorts to the top of its pane. */
    function markCard(id, asking) {
      var node = rail.cardNode(id);
      if (!node) return false;
      if (asking) node.setAttribute(ASKING_ATTR, "true");
      else node.removeAttribute(ASKING_ATTR);
      return true;
    }

    function unmount() {
      if (dropTabWatch) dropTabWatch();
      dropTabWatch = null;
      if (dropCollapseWatch) dropCollapseWatch();
      dropCollapseWatch = null;
      if (dropCardCollapseWatch) dropCardCollapseWatch();
      dropCardCollapseWatch = null;
      // The pending neglect sweep belongs to this tab. The page's memory of
      // what it has announced does not, and stays where it is (see pageLife).
      if (neglectTimer && doc && doc.defaultView && typeof doc.defaultView.clearTimeout === "function") {
        doc.defaultView.clearTimeout(neglectTimer);
      }
      neglectTimer = null;
      Object.keys(markedNow).forEach(function (id) {
        markUnseenCard(id, false, false);
      });
      unseenNow = Object.create(null);
      // A remount is a new visit. Nothing is fresh in it: the cards were already
      // pointed out once, in the visit this unmount ended.
      freshNow = Object.create(null);
      freshTab = null;
      markedNow = Object.create(null);
      Object.keys(rows).forEach(dropRow);
      Object.keys(asks).forEach(clearQuestion);
      Object.keys(threads).forEach(clearThread);
      roundState = Object.create(null);
      Object.keys(composers).forEach(clearComposer);
      rows = Object.create(null);
      asks = Object.create(null);
      threads = Object.create(null);
      composers = Object.create(null);
      styleNode = null;
      mounted = false;
      return true;
    }

    var api = {
      ROW_CLASS: ROW_CLASS,
      ASK_CLASS: ASK_CLASS,
      ASKING_ATTR: ASKING_ATTR,
      UNSEEN_ATTR: UNSEEN_ATTR,
      STALE_NOTICE: STALE_NOTICE,
      NOT_ON_PAGE_NOTICE: NOT_ON_PAGE_NOTICE,
      mount: mount,
      unmount: unmount,
      refresh: refresh,
      applyReplies: applyReplies,
      reopen: reopenItem,
      followUp: submitFollowup,
      focusFollowup: focusComposer,
      setReadOnly: function () {
        Object.keys(composers).forEach(function (id) {
          paintComposer(composers[id]);
        });
      },
      followup: function (id) {
        return composers[id] || null;
      },
      thread: function (id) {
        return threads[id] || null;
      },
      question: function (id) {
        return asks[id] || null;
      },
      questionIds: function () {
        return Object.keys(asks);
      },
      unseenIds: function () {
        return Object.keys(unseenNow);
      },
      /** The ids still pointed out on screen: unseen, or fresh this visit. */
      markedIds: function () {
        return Object.keys(markedNow);
      },
      /** The ids that were unread when the reviewer arrived on the open tab. */
      freshIds: function () {
        return Object.keys(freshNow);
      },
      freshTab: function () {
        return freshTab;
      },
      clearFresh: clearFresh,
      /** tab -> the unseen ids badged on it, as the last paint worked them out. */
      unseenByTab: function () {
        return unseenByTab(itemsNow(), readSeen(), paneOf);
      },
      markRepliesSeen: markRepliesSeen,
      tellReadMarks: tellReadMarks,
      // The toast seams, for boot and for a spec: what a load found waiting,
      // the jump a pressed toast makes, and the neglect sweep.
      toastWaiting: toastWaiting,
      jumpToCard: jumpToCard,
      sweepNeglected: sweepNeglected,
      /** Read the neglect delay, or set it. A test shortens it; nothing else does. */
      neglectDelay: function (ms) {
        if (typeof ms === "number" && ms > 0) neglectMs = ms;
        return neglectMs;
      },
      /** What this page has already put on screen, for a spec that asks. */
      announcedIds: function () {
        return Object.keys(life.announced);
      },
      neglectedIds: function () {
        return Object.keys(life.neglected);
      },
      rowCount: function () {
        return Object.keys(rows).length;
      },
      isMounted: function () {
        return mounted;
      },
      counters: counters
    };

    return api;
  }

  return {
    ROW_CLASS: ROW_CLASS,
    ASK_CLASS: ASK_CLASS,
    ASKING_ATTR: ASKING_ATTR,
    UNSEEN_ATTR: UNSEEN_ATTR,
    STALE_NOTICE: STALE_NOTICE,
    NOT_ON_PAGE_NOTICE: NOT_ON_PAGE_NOTICE,
    CLOSED_NOTICE: CLOSED_NOTICE,
    PROOFREAD: PROOFREAD,
    proofreadOffer: proofreadOffer,
    keepMineRecord: keepMineRecord,
    STYLE: STYLE,
    TOAST_LABEL: TOAST_LABEL,
    NEGLECT_MS: NEGLECT_MS,
    forgetPageLife: forgetPageLife,
    TOAST_TEXT_MAX: TOAST_TEXT_MAX,
    TOAST_ABOUT_MAX: TOAST_ABOUT_MAX,
    toastLabelFor: toastLabelFor,
    shouldToastReply: shouldToastReply,
    replyWaitCounts: replyWaitCounts,
    waitingSentence: waitingSentence,
    clip: clip,
    replyStamp: replyStamp,
    needsToSeeReply: needsToSeeReply,
    roundStartsExpanded: roundStartsExpanded,
    foldedRoundCount: foldedRoundCount,
    unseenReplyIds: unseenReplyIds,
    unseenByTab: unseenByTab,
    seenMarksFor: seenMarksFor,
    createDoneTab: createDoneTab
  };
});
