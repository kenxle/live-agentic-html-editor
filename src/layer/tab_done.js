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
// What an answer does, says and marks is decided in
// src/browser/review-layer/rail/tabs/, with no page behind it. This file calls
// those rules, and makes and writes every node.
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
      root.LAHE.protocol,
      root.LAHE.failures,
      root.LAHE.overlay,
      root.LAHE.gestures,
      root.LAHE.doneWords
    );
  } else {
    module.exports = factory(
      require("../shared/markers.js"),
      require("../shared/record.js"),
      require("../shared/protocol.js"),
      require("../shared/failures.js"),
      require("./overlay.js"),
      require("../shared/gestures.js"),
      Object.assign(
        {},
        require("../browser/review-layer/rail/tabs/reply-fold.ts"),
        require("../browser/review-layer/rail/tabs/reply-events.ts"),
        require("../browser/review-layer/rail/tabs/record-keeper.ts"),
        require("../browser/review-layer/rail/tabs/read-marks.ts"),
        require("../browser/review-layer/rail/tabs/visits.ts"),
        require("../browser/review-layer/rail/tabs/reply-words.ts"),
        require("../browser/review-layer/rail/tabs/reply-toasts.ts"),
        require("../browser/review-layer/rail/tabs/thread-view.ts"),
        require("../browser/review-layer/rail/tabs/proofread.ts"),
        require("../browser/review-layer/rail/tabs/continuing.ts"),
        require("../browser/review-layer/rail/tabs/record-memory.ts")
      )
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (markers, record, protocol, failures, overlayModule, gestures, doneWords) {
  "use strict";

  var ROW_CLASS = "lahe-done-row";
  var ASK_CLASS = "lahe-ask";
  // The marks on a card are the rail's names: a folded card shows its tags off
  // these same attributes.
  var ASKING_ATTR = overlayModule.CARD_ASKING_ATTR;
  var UNSEEN_ATTR = overlayModule.CARD_UNSEEN_ATTR;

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
    // left edge: the owner called that one-sided colored edge, curving
    // round the card's corner, slop. It costs no layout, and a card that is
    // also a question already wears the same accent border.
    //
    // The mark OUTLIVES the badge by one visit. Opening the tab clears the
    // count, and the cards that were unread when the reviewer got there keep
    // this rule until they leave the tab. Otherwise the badge says four and the
    // tab it sends them to has no way of saying which four.
    ".card[" + UNSEEN_ATTR + "='true']{border-color:var(--accent)}"
  ].join("");

  // What must not be lost while the page lives: the answers that wait for a
  // rewording to end, and the records a full storage refused. A remount builds a
  // new tab, and the poll never delivers an answer twice to one page, so this is
  // held by the store and not by the tab.
  var pages = new WeakMap();

  function pageFor(store, reviewId) {
    if (!pages.has(store)) pages.set(store, Object.create(null));
    var reviews = pages.get(store);
    if (!reviews[reviewId]) {
      var page = { waiting: [], refused: Object.create(null), report: function () {} };
      page.records = doneWords.createRecordKeeper(store, reviewId, function (failure) {
        page.report(failure);
      });
      reviews[reviewId] = page;
    }
    return reviews[reviewId];
  }

  function createDoneTab(options) {
    var opts = options || {};
    var rail = opts.overlay || overlayModule.shared;
    var store = opts.store || null;
    // The whole review. `store` is scoped to the page the reviewer is on, which
    // is right for what this tab draws and wrong for one question: is this
    // record still in the review at all?
    var allStore = opts.allStore || null;
    var reviewId = opts.reviewId || null;
    var comments = opts.comments || null;
    var sync = opts.sync || null;
    var onContinued = typeof opts.onContinued === "function" ? opts.onContinued : function () {};
    var isReadOnly = typeof opts.isReadOnly === "function" ? opts.isReadOnly : function () { return false; };
    // Present mode: the library is off the screen, so nothing is told and
    // nothing is read until the reviewer comes back.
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
    // id -> node. Created once, updated in place, removed only when the item
    // leaves the state that drew them.
    var rows = Object.create(null);
    var asks = Object.create(null);
    var threads = Object.create(null);
    var composers = Object.create(null);
    // id -> {total, earlierOpen}: whether the reviewer opened the earlier
    // messages by hand. Never stored: a load folds them again.
    var roundState = Object.create(null);
    var counters = { refused: 0 };
    var unwatch = [];
    // The cards of one fold, until the rail has named the last of them.
    var turned = Object.create(null);

    var page = pageFor(store, reviewId);
    page.report = function (failure) {
      rail.failures.add(failure);
    };
    var memory = doneWords.createRecordMemory();
    var marks = doneWords.createReadMarks(store, reviewId, function (item) {
      var client = typeof sync === "function" ? sync() : sync;
      if (!client || typeof client.markReplySeen !== "function") return;
      failures.tolerateStorageQuota(function () {
        client.markReplySeen(item);
      }, page.report);
    });
    var visits = doneWords.createVisits(rail, marks);

    // The records as this tab knows them, and which of them storage refused.
    var records = {
      items: page.records.items,
      item: page.records.item,
      retry: page.records.retry,
      keep: function (item) {
        var kept = page.records.keep(item);
        if (kept === "kept") page.refused[item.id] = true;
        else delete page.refused[item.id];
        return kept;
      }
    };

    var toasts = doneWords.createReplyToasts({
      rail: rail,
      life: doneWords.lifeOf(reviewId),
      item: records.item,
      unread: function () {
        var items = records.items();
        var ids = record.unseenReplyIds(items, marks.marks());
        return items.filter(function (item) {
          return ids.indexOf(item.id) !== -1;
        });
      },
      isQuiet: isQuiet,
      isWatching: isInSight,
      open: jumpToCard,
      openTabOf: openTabFor,
      read: readOne,
      now: function () {
        return Date.now();
      },
      timers: (doc && doc.defaultView) || null
    });

    var continuing = doneWords.createContinuing({
      records: records,
      post: postReady,
      readDraft: function (id) {
        return store.readFollowupDraft(reviewId, id);
      },
      clearDraft: function (id) {
        failures.tolerateStorageQuota(function () {
          store.clearFollowupDraft(reviewId, id);
        }, page.report);
      },
      isReadOnly: isReadOnly
    });

    function el(tag, className, text) {
      var node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.textContent = text;
      markers.markChrome(node);
      return node;
    }

    /** A window that may not write, or is off the screen, tells and reads nothing. */
    function isQuiet() {
      return isReadOnly() || isHidden();
    }

    function isInSight(item) {
      return !isHidden() && visits.isWatching(overlayModule.paneForItem(item));
    }

    /**
     * The one stylesheet this file adds, inside the rail's own closed root.
     *
     * Connectedness, not a boolean: a remount throws the root away, and once a
     * sheet that rode inside a removable node left with it while the flag still
     * said "installed".
     */
    function ensureStyle() {
      if (!doc || (styleNode && styleNode.isConnected)) return;
      styleNode = rail.ensureStyleSheet(SHEET_KEY, STYLE);
    }

    // -------------------------------------------------------------------------
    // Mounting, and what the reviewer reads
    // -------------------------------------------------------------------------

    function mount() {
      if (mounted) return api;
      mounted = true;
      unwatch = [
        rail.onTabSelect(function (tab) {
          if (isQuiet()) endVisit();
          else visit(tab);
        }),
        // Opening the rail on the tab it was already on is a visit too. A
        // refused window has it forced open, which is the tool talking.
        rail.onCollapse(function (collapsed) {
          if (collapsed) endVisit();
          else if (!isQuiet()) visit(rail.currentTab());
        }),
        // "Collapse all" names every card and says which is the last, so the
        // records are read once for all of them.
        rail.onCardCollapse(function (id, folded, more) {
          turned[id] = true;
          if (more) return;
          var ids = turned;
          turned = Object.create(null);
          if (!folded && isQuiet()) return;
          marks.batch(function () {
            var items = records.items();
            if (folded) {
              visits.fresh().ids.forEach(function (each) {
                if (ids[each]) visits.folded(each, items);
              });
            } else {
              marks.read(items, function (item) { return ids[item.id] === true; });
            }
            paintUnseen(items);
          });
        })
      ];
      if (comments && typeof comments.onChange === "function") {
        unwatch.push(
          comments.onChange(function (item, event) {
            if (event !== "ready" && event !== "reworded" && event !== "closed") return;
            if (page.waiting.some(function (held) { return held.item === item.id; })) refreshAfterThisTask();
          })
        );
      }
      refresh();
      // On a load this tab is built before the page can post, and before it knows
      // whether it holds the review. A mark written then was never told to the
      // helper, so the open tab is read once the claim is answered (index.js).
      if (typeof sync !== "function" || sync()) readOpenTab();
      toasts.waiting();
      toasts.start();
      return api;
    }

    /** Nothing selects a tab on a load, so a rail that is already open is read from here. */
    function readOpenTab() {
      if (mounted && !isQuiet() && !rail.isCollapsed()) visit(rail.currentTab());
    }

    // The end of a rewording is told to this tab before index.js has posted the
    // record and drawn its card. An answer applied inside that telling would be
    // drawn over by the older record, so it waits for the end of the task.
    function refreshAfterThisTask() {
      Promise.resolve().then(function () {
        if (mounted) refresh();
      });
    }

    /** The card marks, the badges, and the reminders about answers now read. */
    function paintUnseen(items) {
      toasts.settled(visits.paint(items));
    }

    function visit(tab) {
      marks.batch(function () {
        var items = records.items();
        visits.arrive(tab, items);
        paintUnseen(items);
      });
    }

    function endVisit() {
      visits.leave();
      paintUnseen(records.items());
    }

    /** One answer, read: the X on its toast, or a press on it. */
    function readOne(id) {
      if (isReadOnly()) return;
      marks.batch(function () {
        var items = records.items();
        visits.opened(id, items);
        paintUnseen(items);
      });
    }

    // -------------------------------------------------------------------------
    // Drawing what changed
    // -------------------------------------------------------------------------

    // A refresh touches every record it holds, so the rail's own repaints wait
    // for its end and run once (docs/ongoing/PERFORMANCE.md).
    function refresh() {
      if (!mounted) return api;
      var told = marks.batch(function () {
        var due = applyWaitingAnswers();
        if (!isReadOnly()) {
          records.retry().forEach(function (item) {
            delete page.refused[item.id];
          });
        }
        rail.batchCards(refreshNow);
        return due;
      });
      tell(told);
      return api;
    }

    function refreshNow() {
      forgetGoneItems();
      ensureStyle();
      var items = records.items();
      var live = Object.create(null);
      var day = new Date().toDateString();
      items.forEach(function (item) {
        var id = item.id;
        live[id] = true;
        var also = besideRecord(item, day);
        if (memory.isDrawn(item, rail.cardNode(id), also) && !isDrawnOver(item)) {
          setNotice(item);
          return;
        }
        drawItem(item);
        memory.drew(item, rail.cardNode(id), also);
      });
      memory.ids().forEach(function (id) {
        if (!live[id]) memory.forget(id);
      });
      Object.keys(rows).forEach(function (id) {
        if (!live[id]) dropRow(id);
      });
      // Last, because it reads the cards this paint just created.
      paintUnseen(items);
    }

    /** What a card shows that is not on its record. */
    function besideRecord(item, day) {
      if (record.isChoice(item)) return day + "\n" + overlayModule.choiceAnswerText(item, doc);
      if (item.reply && item.reply.proofread === true) return day + "\n" + String(isReadOnly());
      return day;
    }

    // The Active tab names a state for its cards from storage alone. For a tool
    // round, and for a record storage refused, that is not the state to show.
    function isDrawnOver(item) {
      if (!page.refused[item.id] && !record.toolRoundOf(item)) return false;
      var card = rail.getCard(item.id);
      return !!card && (card.state === "held" ? record.STATE.READY : card.state) !== record.displayState(item);
    }

    function drawItem(item) {
      var id = item.id;
      var tool = record.toolRoundOf(item);
      var handled = record.displayState(item) === record.STATE.HANDLED;
      var thread = doneWords.threadView(item);
      // The card has to exist before nodes are put on it, on a cold load too.
      if (thread || item.reply || handled) rail.upsertCard(item);
      if (thread) drawThread(id, thread);
      else clearThread(id);
      setNotice(item);
      if (!item.reply) clearComposer(id);
      else if (!tool) drawComposer(id);
      // A question is not an agent message: it gets its own block and only that.
      if (item.reply && !tool && item.reply.status === record.REPLY_STATUS.QUESTION) drawQuestion(item);
      else clearQuestion(id);
      var turn = doneWords.agentTurn(item);
      var card = rail.getCard(id);
      if (card && (turn || card.agentMessage)) rail.setAgentMessage(id, turn);
      if (!handled) {
        dropRow(id);
        return;
      }
      // R37, the half that is on the page: a handled item loses its highlight.
      if (comments && typeof comments.unpaint === "function") comments.unpaint(id);
      drawRow(item);
    }

    /** The line four kinds of record ask for. Any other card's line is left alone. */
    function setNotice(item) {
      var line = doneWords.noticeOf(item);
      if (line !== undefined) showNotice(item.id, line);
    }

    function showNotice(id, line) {
      var card = rail.getCard(id);
      if (card && card.notice !== line) rail.setCardNotice(id, line);
    }

    // One carrier per fact. The rail's agent block has the agent's words and
    // files, the Edits row has the change, and this row has only the reviewer's
    // own words. It has no buttons: the box below it is how an item goes back.
    function drawRow(item) {
      if (!doc) return;
      var id = item.id;
      if (!rows[id]) {
        var row = el("div", ROW_CLASS);
        row.setAttribute("data-lahe-item", id);
        var turn = el("div", "lahe-done-turn");
        overlayModule.fillTurn(turn, el, {
          side: "you",
          who: "You",
          at: reviewerAt(item),
          bubble: el("div", "lahe-done-said", "")
        });
        row.appendChild(turn);
        rows[id] = row;
        rail.attachCardNode(id, row);
      }
      rows[id].querySelector(".lahe-done-said").textContent = doneWords.reviewerWords(item, doc);
      var cap = rows[id].querySelector(".turn__cap");
      var time = cap.querySelector(".turn__time");
      if (reviewerAt(item) && !time) {
        time = el("time", "turn__time", "");
        cap.appendChild(time);
      }
      overlayModule.setTurnTime(time, reviewerAt(item));
    }

    function dropRow(id) {
      var row = rows[id];
      if (row && row.parentNode) row.parentNode.removeChild(row);
      delete rows[id];
    }

    /** When the reviewer last said something on this item: the card head's own time. */
    function reviewerAt(item) {
      return item.updated_at || item.created_at || null;
    }

    // -------------------------------------------------------------------------
    // The thread
    // -------------------------------------------------------------------------

    function drawThread(id, view) {
      if (!doc) return;
      if (!threads[id]) {
        threads[id] = el("section", "lahe-thread");
        threads[id].setAttribute("aria-label", "Earlier exchanges");
        rail.prependCardNode(id, threads[id]);
      }
      var node = threads[id];
      while (node.firstChild) node.removeChild(node.firstChild);
      // A thread whose length changed is a different thread, so the reviewer's
      // "show earlier" from the old one does not apply to it.
      if (!roundState[id] || roundState[id].total !== view.rounds.length) {
        roundState[id] = { total: view.rounds.length, earlierOpen: false };
      }
      if (view.folded > 0) node.appendChild(buildEarlier(id, node, view));
      view.rounds.forEach(function (turns, index) {
        var pair = el("div", "lahe-thread-round");
        pair.setAttribute("data-lahe-round", String(index));
        var host = el("div", "lahe-round-turns");
        turns.forEach(function (turn) {
          appendTurn(host, turn);
        });
        pair.appendChild(host);
        node.appendChild(pair);
        openRound(pair, index >= view.folded || roundState[id].earlierOpen);
      });
      // The proofreading answer, sent and not yet answered, is the current turn
      // rather than a round, so it follows the rounds.
      if (view.pending) {
        var pending = el("div", "lahe-thread-pending");
        appendTurn(pending, view.pending);
        node.appendChild(pending);
      }
    }

    /** The one line that holds a long thread's older rounds. */
    function buildEarlier(id, thread, view) {
      var button = el("button", "lahe-thread-earlier");
      button.setAttribute("type", "button");
      var chev = el("span", "lahe-thread-earlier-chev");
      chev.innerHTML = overlayModule.CHEVRON_ICON;
      button.appendChild(chev);
      var label = el("span", "lahe-thread-earlier-label", "");
      button.appendChild(label);
      var paint = function (open) {
        button.setAttribute("aria-expanded", open ? "true" : "false");
        label.textContent = doneWords.earlierWords(open, view.hiddenTurns);
      };
      paint(roundState[id].earlierOpen);
      button.addEventListener("click", function () {
        var open = !roundState[id].earlierOpen;
        roundState[id].earlierOpen = open;
        Array.prototype.forEach.call(thread.querySelectorAll(".lahe-thread-round"), function (pair, index) {
          if (index < view.folded) openRound(pair, open);
        });
        paint(open);
      });
      return button;
    }

    function openRound(pair, open) {
      pair.setAttribute("data-lahe-open", open ? "true" : "false");
    }

    function appendTurn(host, turn) {
      var node = el("div", "lahe-thread-turn");
      node.setAttribute("data-lahe-turn", turn.side === "agent" ? "agent" : "reviewer");
      overlayModule.fillTurn(node, el, {
        side: turn.side,
        who: turn.who,
        at: turn.at,
        text: turn.text,
        files: turn.files,
        names: { cap: "lahe-thread-head", time: "lahe-thread-time", text: "lahe-thread-text" }
      });
      host.appendChild(node);
    }

    function clearThread(id) {
      var node = threads[id];
      if (node) rail.detachCardNode(id, node);
      delete threads[id];
      delete roundState[id];
    }

    // -------------------------------------------------------------------------
    // The follow-up box
    // -------------------------------------------------------------------------

    function drawComposer(id) {
      if (!doc) return null;
      if (composers[id]) {
        var saved = store.readFollowupDraft(reviewId, id);
        var field = composers[id].querySelector("textarea");
        if (field !== field.getRootNode().activeElement && field.value !== saved) field.value = saved;
        paintComposer(composers[id]);
        return composers[id];
      }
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
          // Nothing types in a locked box; a key that would have typed or sent
          // still gets the way out.
          if (overlayModule.isTypingKey(event)) rail.nudgeRefusal();
          return;
        }
        if (gestures.isSendEvent(event, store.readSendKey())) {
          event.preventDefault();
          submitFollowup(id, input.value);
        }
      });
      // A press on a locked box answers at once. Focus alone does not, so
      // tabbing through the rail is quiet.
      node.addEventListener("pointerdown", function () {
        if (isReadOnly()) rail.nudgeRefusal();
      });
      node.appendChild(input);
      var actions = el("div", "cardacts");
      var send = el("button", "cardact", "Send");
      send.setAttribute("type", "button");
      overlayModule.paintSendButton(send, store.isHeld(reviewId), "Send");
      send.addEventListener("click", function () {
        submitFollowup(id, input.value);
      });
      actions.appendChild(send);
      node.appendChild(actions);
      composers[id] = node;
      paintComposer(node);
      rail.attachCardContinuation(id, node);
      return node;
    }

    // Send is off while the box is blank. In a read-only window both controls
    // are locked rather than disabled, so a click still gets the way out.
    function paintComposer(node) {
      var field = node.querySelector("textarea");
      var send = node.querySelector("button");
      var locked = isReadOnly();
      overlayModule.setLocked(field, locked);
      overlayModule.setLocked(send, locked);
      overlayModule.paintSendForField(send, field, false);
    }

    function focusComposer(id) {
      if (isReadOnly()) return null;
      var item = records.item(id);
      var node = composers[id] || (item && item.reply ? drawComposer(id) : null);
      var input = node && node.querySelector("textarea");
      if (input) input.focus();
      return input || null;
    }

    function clearComposer(id) {
      var node = composers[id];
      if (node) rail.detachCardNode(id, node);
      delete composers[id];
    }

    // -------------------------------------------------------------------------
    // Sending it back to the agent
    // -------------------------------------------------------------------------

    /**
     * Show a continuation that was sent.
     *
     * @param {Object} sent what continuing.ts answered
     * @param {boolean} stays the card is shown where the rail now places it: a
     *   proofreading answer is made on a hand edit's card
     */
    function showContinued(sent, stays) {
      if (sent.kind === "refused") return;
      var next = sent.next;
      var id = next.id;
      refresh();
      if (!sent.quiet) showNotice(id, sent.notice);
      onContinued(next);
      // The Active tab has just named states from storage alone (isDrawnOver).
      refresh();
      // A tool round ends here: there is nothing for the reviewer to look at.
      if (sent.quiet) return;
      if (comments && typeof comments.repaint === "function") comments.repaint(id);
      rail.selectTab(stays ? overlayModule.paneForItem(next) : rail.TAB.ACTIVE);
      rail.revealCard(id);
      focusCard(rail.cardNode(id));
    }

    function focusCard(card) {
      if (!card) return;
      card.tabIndex = -1;
      card.focus();
    }

    function submitFollowup(id, text) {
      if (isReadOnly()) rail.nudgeRefusal();
      showContinued(continuing.followUp(id, String(text || "")), false);
      return records.item(id);
    }

    function answerProofread(id, which) {
      showContinued(continuing.answerProofread(id, which), true);
    }

    function reopenItem(id, options) {
      showContinued(continuing.reopen(id, options || {}), false);
      return records.item(id);
    }

    /** Queue the new ready revision through the ordinary item path. */
    function postReady(item) {
      var client = typeof sync === "function" ? sync() : sync;
      if (client && typeof client.recordItem === "function") {
        return !!client.recordItem(item, { immediate: "ready" });
      }
      store.queueEvent(
        reviewId,
        protocol.newEvent({
          event: protocol.EVENT.ITEM_READY,
          event_id: record.randomId("evt"),
          review: reviewId,
          item: item.id,
          rev: item.rev,
          page_path: item.page_path,
          page_title: item.page_title,
          page_seq: item.page_seq,
          payload: { record: item }
        })
      );
      return true;
    }

    // -------------------------------------------------------------------------
    // What arrives from the helper
    // -------------------------------------------------------------------------

    /**
     * Apply folded replies, rejected lines and other browsers' read marks from
     * the poll. One batch is one read of the marks, one refresh and then the
     * toasts, a toast for each answer and never a count.
     *
     * @param {object[]} events reply.folded, reply.rejected and reply.seen events
     * @returns {object[]} what each event that did something did
     */
    function applyReplies(events) {
      var applied = [];
      marks.batch(function () {
        applied = (Array.isArray(events) ? events : []).map(doneWords.readPolledEvent).map(applyEvent).filter(Boolean);
        markArrived(applied);
        refresh();
      });
      return tell(applied);
    }

    function applyEvent(event) {
      if (!event) return null;
      if (event.kind === "rejected") {
        rail.failures.add(failures.failure("REPLY_LINE_MALFORMED", event.detail));
        return { kind: "rejected", item: null, toast: false };
      }
      // An answer for a record of another page. It comes again when that page
      // loads.
      var item = records.item(event.item);
      if (!item) return null;
      if (event.kind === "seen") {
        return marks.adopt(item, event.stamp) ? { kind: "seen", item: item.id, toast: false } : null;
      }
      return applyAnswer(item, event);
    }

    function applyAnswer(item, event) {
      var fold = doneWords.foldReply(item, event);
      if (fold.kind === "nothing") return null;
      if (fold.kind === "wait") {
        page.waiting = page.waiting
          .filter(function (held) {
            return held.item !== event.item || held.reply.at !== event.reply.at;
          })
          .concat(event);
        return null;
      }
      if (fold.kind === "stale") {
        counters.refused += 1;
        if (!rail.getCard(item.id)) rail.upsertCard(item);
        showNotice(item.id, doneWords.staleNotice(doneWords.agentName(event.reply)));
        return { kind: "refused", item: item.id, toast: false };
      }
      var next = fold.next;
      records.keep(next);
      showNotice(next.id, doneWords.noticeOf(next) || null);
      // A handled fix is expected to change its own passage, so "could not be
      // matched" goes with it.
      if (next.state === record.STATE.HANDLED) {
        failures.ANCHOR_FAILURE_CODES.forEach(function (code) {
          rail.clearCardBadge(next.id, code);
        });
      }
      return {
        kind: "folded",
        item: next.id,
        toast: record.replyStamp(item) !== record.replyStamp(next),
        read: isReadOnArrival(next)
      };
    }

    // In front of the reviewer, or never in need of them. A folded card's words
    // are off the screen, so it stays unread even on the tab in sight.
    function isReadOnArrival(item) {
      if (record.toolRoundOf(item) || !record.needsToSeeReply(item.reply)) return true;
      return isInSight(item) && !rail.isCardCollapsed(item.id);
    }

    // In the order they came, because each one newly read is posted.
    function markArrived(applied) {
      if (isReadOnly()) return;
      var read = new Map();
      applied.forEach(function (one) {
        if (one.kind === "folded") read.set(one.item, one.read);
      });
      if (!read.size) return;
      var came = new Map(Array.from(read.keys()).map(function (id, at) { return [id, at]; }));
      var place = function (item) {
        return came.has(item.id) ? came.get(item.id) : came.size;
      };
      var items = records.items().sort(function (a, b) {
        return place(a) - place(b);
      });
      marks.read(items, function (item) {
        return read.get(item.id) === true;
      });
    }

    /** The toasts of what was applied, and the answer applyReplies gives. */
    function tell(applied) {
      return applied.map(function (one) {
        return { kind: one.kind, item: one.item, toast: one.toast && toasts.arrived(one.item) !== null };
      });
    }

    // An answer to a comment the reviewer is rewording waits until it is no
    // longer a draft. One for a record of another page of the review waits for
    // that page; one for a record that is gone goes with it.
    function applyWaitingAnswers() {
      if (!page.waiting.length) return [];
      var due = [];
      page.waiting = page.waiting.filter(function (event) {
        var item = records.item(event.item);
        if (!item) return isInReview(event.item);
        if (doneWords.foldReply(item, event).kind === "wait") return true;
        due.push(event);
        return false;
      });
      var applied = due.map(applyEvent).filter(Boolean);
      markArrived(applied);
      return applied;
    }

    function isInReview(id) {
      return !!allStore && !!allStore.readItem(reviewId, id);
    }

    // The page remembers what it told by item. Asked of the whole review: a
    // record of another page is not gone, and telling the backlog again on
    // every round trip is what "once per page" is there to stop.
    function forgetGoneItems() {
      var life = doneWords.lifeOf(reviewId);
      if (!allStore || life.announced.size + life.neglected.size === 0) return;
      toasts.forget(new Set(Array.from(life.announced).concat(Array.from(life.neglected)).filter(isInReview)));
    }

    // -------------------------------------------------------------------------
    // The way in from a toast
    // -------------------------------------------------------------------------

    function jumpToCard(id) {
      var item = records.item(id);
      if (!item) return;
      rail.collapse(false);
      rail.selectTab(overlayModule.paneForItem(item));
      // The filter may hide this card, and a folded one is a second press.
      rail.revealCard(id);
      rail.setCardCollapsed(id, false);
      var node = rail.cardNode(id);
      if (node) node.scrollIntoView({ block: "nearest" });
      focusCard(node);
      readOne(id);
    }

    /** The count's way in: the tab holding the most of what is waiting. */
    function openTabFor(ids) {
      var most = Object.create(null);
      ids.map(records.item).forEach(function (item) {
        if (!item) return;
        var tab = overlayModule.paneForItem(item);
        most[tab] = (most[tab] || 0) + 1;
      });
      var tabs = Object.keys(most).sort(function (a, b) {
        return most[b] - most[a];
      });
      rail.collapse(false);
      if (tabs.length) rail.selectTab(tabs[0]);
    }

    // -------------------------------------------------------------------------
    // The question
    // -------------------------------------------------------------------------

    function drawQuestion(item) {
      if (!doc) return;
      var id = item.id;
      var reply = item.reply;
      if (!asks[id]) {
        asks[id] = buildQuestion(id);
        rail.attachCardNode(id, asks[id]);
      }
      var node = asks[id];
      node.querySelector(".lahe-ask-name").textContent = doneWords.agentName(reply) + " is asking";
      overlayModule.setTurnTime(node.querySelector(".lahe-ask-time"), reply.at);
      node.querySelector(".lahe-ask-text").textContent = doneWords.agentText(reply.text);
      paintProofread(node, id, doneWords.proofreadOffer(item));
      markCard(id, true);
    }

    /**
     * The proofreading question's two answers, on the question block. "Use the
     * fixes" is left out when a fix cannot apply; the reviewer then answers in
     * the box below, as for any question.
     */
    function paintProofread(node, id, offer) {
      var acts = node.querySelector("[data-lahe-proofread]");
      if (!offer) {
        if (acts) acts.parentNode.removeChild(acts);
        return;
      }
      paintFixes(node, acts, offer.fixes);
      if (!acts) {
        acts = el("div", "cardacts lahe-ask-acts");
        acts.setAttribute("data-lahe-proofread", "");
        [
          ["use-fixes", doneWords.PROOFREAD.USE_LABEL, "use"],
          ["keep-mine", doneWords.PROOFREAD.KEEP_LABEL, "keep"]
        ].forEach(function (one) {
          var button = el("button", "cardact", one[1]);
          button.setAttribute("type", "button");
          button.setAttribute("data-lahe-act", one[0]);
          button.addEventListener("click", function () {
            answerProofread(id, one[2]);
          });
          acts.appendChild(button);
        });
        node.appendChild(acts);
      }
      var use = acts.querySelector("[data-lahe-act='use-fixes']");
      use.hidden = !offer.useFixes;
      use.disabled = isReadOnly();
      acts.querySelector("[data-lahe-act='keep-mine']").disabled = isReadOnly();
    }

    /** The fixes, as from and to, one per row. The agent wrote every word. */
    function paintFixes(node, acts, fixes) {
      var list = node.querySelector(".lahe-ask-fixes");
      if (!fixes.length) {
        if (list) list.parentNode.removeChild(list);
        return;
      }
      if (!list) {
        list = el("ol", "lahe-ask-fixes");
        list.setAttribute("data-lahe-fixes", "");
        node.insertBefore(list, acts);
      }
      while (list.firstChild) list.removeChild(list.firstChild);
      fixes.forEach(function (fix) {
        var row = el("li", "lahe-fix");
        row.setAttribute("data-lahe-fix", "");
        row.appendChild(el("span", "lahe-fix-where", fix.where));
        var from = el("span", "lahe-fix-from", fix.from);
        from.setAttribute("data-lahe-fix-from", "");
        var to = el("span", "lahe-fix-to", fix.to);
        to.setAttribute("data-lahe-fix-to", "");
        row.appendChild(from);
        row.appendChild(doc.createTextNode(" \u2192 "));
        row.appendChild(to);
        list.appendChild(row);
      });
    }

    function buildQuestion(id) {
      var node = el("aside", ASK_CLASS);
      node.setAttribute("data-lahe-item", id);
      node.setAttribute("role", "note");
      // An agent turn: the asking line is its caption, the question its bubble.
      // It has no button of its own, because the box to answer in is below it.
      var parts = overlayModule.fillTurn(node, el, {
        side: "agent",
        who: "",
        at: null,
        bubble: el("p", "lahe-ask-text", ""),
        names: { cap: "lahe-ask-who", who: "lahe-ask-name" }
      });
      parts.cap.insertBefore(el("span", "lahe-ask-dot"), parts.cap.firstChild);
      parts.cap.appendChild(el("time", "turn__time lahe-ask-time", ""));
      return node;
    }

    function clearQuestion(id) {
      var node = asks[id];
      if (node && node.parentNode) node.parentNode.removeChild(node);
      delete asks[id];
      markCard(id, false);
    }

    /** The card itself carries the mark, so it sorts to the top of its pane. */
    function markCard(id, asking) {
      var node = rail.cardNode(id);
      if (!node || (node.getAttribute(ASKING_ATTR) === "true") === asking) return;
      if (asking) node.setAttribute(ASKING_ATTR, "true");
      else node.removeAttribute(ASKING_ATTR);
    }

    function unmount() {
      unwatch.forEach(function (stop) {
        stop();
      });
      unwatch = [];
      toasts.stop();
      visits.drop();
      memory.clear();
      Object.keys(rows).forEach(dropRow);
      Object.keys(asks).forEach(clearQuestion);
      Object.keys(threads).forEach(clearThread);
      Object.keys(composers).forEach(clearComposer);
      styleNode = null;
      mounted = false;
    }

    var api = {
      mount: mount,
      readOpenTab: readOpenTab,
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
        // Back from read-only: what arrived meanwhile is told, and a reminder
        // that came due is given. Both do nothing while the window is quiet.
        toasts.waiting();
        toasts.start();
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
      rowCount: function () {
        return Object.keys(rows).length;
      },
      unseenIds: function () {
        var unseen = visits.unseen();
        return overlayModule.TABS.reduce(function (ids, tab) {
          return ids.concat(unseen[tab] || []);
        }, []);
      },
      unseenByTab: visits.unseen,
      markedIds: visits.marked,
      freshIds: function () {
        return visits.fresh().ids;
      },
      freshTab: function () {
        return visits.fresh().tab;
      },
      toastWaiting: toasts.waiting,
      sweepNeglected: toasts.sweep,
      neglectDelay: toasts.delay,
      announcedIds: function () {
        return Array.from(doneWords.lifeOf(reviewId).announced);
      },
      neglectedIds: function () {
        return Array.from(doneWords.lifeOf(reviewId).neglected);
      },
      counters: counters
    };

    return api;
  }

  return { createDoneTab: createDoneTab };
});
