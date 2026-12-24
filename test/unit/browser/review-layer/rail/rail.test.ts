/*
 * read-when: A test of what the rail remembers, holds, says and puts back fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createRail } from "../../../../../src/browser/review-layer/rail/rail.ts";
import { STATUS, TAB } from "../../../../../src/browser/review-layer/rail/rail-names.ts";
import type { BuiltRail, RailOptions } from "../../../../../src/browser/review-layer/rail/rail-options.ts";
import type { RailRefresh } from "../../../../../src/browser/review-layer/rail/rail-refresh.ts";
import { createRefresh } from "../../../../../src/browser/review-layer/rail/rail-refresh.ts";
import type { TickClock } from "../../../../../src/browser/review-layer/rail/rail-status.ts";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import { failure } from "../../../../../src/contract/failures.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import { REPLY_STATUS } from "../../../../../src/contract/replies.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { deniedStorage, fakeStorage } from "../support/fake-storage.ts";
import { REVIEW, record } from "../support/store-fixtures.ts";

const NOW = Date.parse("2026-09-16T20:00:00.000Z");
const ago = (ms: number): string => new Date(NOW - ms).toISOString();
const MINUTE = 60000;

function rail(options: RailOptions = {}): BuiltRail {
  return createRail({ document: null, reviewId: REVIEW, store: createStore({ backing: fakeStorage() }), now: () => NOW, ...options });
}

function ready(waitedMs = 0, over: Partial<Item> = {}): Item {
  return { ...record("the heading is still wrong", { state: STATE.READY }), created_at: ago(waitedMs), updated_at: ago(waitedMs), ...over };
}

function call(at: BuiltRail, name: string, ...args: readonly unknown[]): unknown {
  const method: unknown = Reflect.get(at, name);
  assert.ok(typeof method === "function");
  const answer: unknown = Reflect.apply(method, at, args);
  return answer;
}

function handEdit(): Item {
  return ready(0, { kind: KIND.EDIT, before: "Our Mission", after: "Our mission" });
}

function queued(store: Store, item: Item): Item {
  store.write(REVIEW, item);
  store.queueEvent(REVIEW, { event_id: "evt-" + item.id + "-" + String(item.rev), event: "item.ready", item: item.id, rev: item.rev, record: item });
  return item;
}

test("an old caller asking for the Edits tab lands on Active, and any other unknown tab throws", () => {
  const at = rail();
  at.selectTab(TAB.DONE);
  assert.equal(at.selectTab("edits"), TAB.ACTIVE);
  assert.equal(at.currentTab(), TAB.ACTIVE);
  const wrong: unknown = "nowhere";
  assert.throws(() => call(at, "selectTab", wrong), /unknown tab/);
  assert.throws(() => call(at, "setSearch", wrong, "x"), /unknown tab/);
  assert.throws(() => call(at, "setActiveFilter", "bogus"), /unknown filter/);
  assert.throws(() => call(at, "setStatusLine", "bogus"), /unknown status/);
});

test("the filter, the folds, the width, the collapse and presenting are remembered together, for this review alone", () => {
  const backing = fakeStorage();
  const store = createStore({ backing });
  const first = rail({ store });
  assert.deepEqual([first.currentFilter(), first.isCollapsed(), first.isPresenting()], ["all", false, false]);
  const [one, two] = [ready(), ready()];
  first.upsertCard(one);
  first.upsertCard(two);
  first.setWidth(520);
  first.collapse(true);
  first.setActiveFilter("edits");
  first.setCardCollapsed(one.id, true);
  first.setPresenting(true);
  assert.deepEqual(JSON.parse(backing.values.get("lahe.ui.v1:" + REVIEW) ?? ""), {
    collapsed: true,
    pill: null,
    width: 520,
    present: true,
    cards: { [one.id]: true },
    filter: "edits"
  });
  const again = rail({ store });
  assert.deepEqual(
    [again.currentFilter(), again.isCollapsed(), again.isPresenting(), again.isCardCollapsed(one.id), again.isCardCollapsed(two.id)],
    ["edits", true, true, true, false]
  );
  const other = rail({ store, reviewId: "another-review" });
  assert.deepEqual([other.currentFilter(), other.isCollapsed(), other.isPresenting()], ["all", false, false]);
  first.setCardCollapsed(one.id, false);
  first.collapse(false);
  first.setPresenting(false);
  assert.deepEqual([store.readUiPreferences(REVIEW).cards, rail({ store }).isCollapsed()], [{}, false]);
});

test("the pill's corner outlives a setting that is changed before the rail is on screen", () => {
  const store = createStore({ backing: fakeStorage() });
  const pill = { h: "left", x: 30, v: "top", y: 40 } as const;
  store.writeUiPreferences(REVIEW, { ...store.readUiPreferences(REVIEW), pill });
  rail({ store }).collapse(true);
  assert.deepEqual(store.readUiPreferences(REVIEW).pill, pill);
});

test("storage that is denied still gives an open rail that can be used", () => {
  const at = rail({ store: createStore({ backing: deniedStorage() }) });
  assert.equal(at.isCollapsed(), false);
  assert.equal(at.collapse(true), true);
  assert.equal(at.isCollapsed(), true);
});

test("a jump to a card the filter hides puts the filter back to All, and only then", () => {
  const at = rail();
  const [comment, edit, handled] = [ready(), handEdit(), ready(0, { state: STATE.HANDLED })];
  for (const each of [comment, edit, handled]) at.upsertCard(each);
  at.setActiveFilter("comments");
  assert.equal(at.revealCard(comment.id), "comments");
  assert.equal(at.revealCard(handled.id), "comments", "a comment in Done is shown too");
  assert.equal(at.revealCard(edit.id), "all");
  at.setActiveFilter("edits");
  assert.equal(at.revealCard(edit.id), "edits");
  assert.equal(at.revealCard(comment.id), "all");
  assert.equal(at.revealCard("no-such-card"), "all");
});

test("a search is each tab's own, is kept in memory alone, and spaces are no search", () => {
  const backing = fakeStorage();
  const at = rail({ store: createStore({ backing }) });
  assert.equal(at.setSearch("active", "Lede"), "Lede");
  assert.equal(at.searchFor("done"), "");
  assert.equal(at.setSearch("edits", "tail"), "tail");
  assert.equal(at.searchFor("active"), "tail");
  assert.equal(at.setSearch("done", "   "), "");
  assert.deepEqual(backing.writes, []);
});

test("a page can ask to start hidden, and each real change is told once", () => {
  const at = rail({ present: true });
  assert.equal(at.isPresenting(), true);
  const seen: boolean[] = [];
  at.onPresent((presenting) => seen.push(presenting));
  assert.equal(at.setPresenting(), false);
  assert.equal(at.setPresenting(), true);
  assert.equal(at.setPresenting(true), true);
  assert.deepEqual(seen, [false, true]);
});

test("a rail with no document answers about its width and its nodes without throwing", () => {
  const at = rail();
  assert.deepEqual([at.width(), at.setWidth(600), at.geometry().railVisible], [null, null, false]);
  assert.deepEqual(at.gripInfo(), { present: false, dragging: false, rect: null });
  assert.deepEqual(at.mount(), { rootId: "lahe-surface-root", headless: true });
  assert.deepEqual(at.mount(), { rootId: "lahe-surface-root" }, "a second mount in a row does nothing");
  assert.deepEqual([at.focusFirstControl(), at.releaseFocus(), at.tabBody("active"), at.refreshScheme()], [false, false, null, null]);
});

test("restoring what was on screen is not a new choice, and what is not known is ignored", () => {
  const store = createStore({ backing: fakeStorage() });
  const at = rail({ store });
  at.collapse(true);
  assert.deepEqual(at.railState(), { collapsed: true, tab: "active", scroll: 0, focused: null });
  at.applyRailState({ collapsed: false, tab: "done", scroll: 0, focused: null });
  assert.deepEqual([at.isCollapsed(), at.currentTab()], [false, "done"]);
  assert.equal(store.readUiPreferences(REVIEW).collapsed, true);
  const odd: unknown = { tab: "nonsense", scroll: -5, focused: "c_gone" };
  assert.deepEqual(call(at, "applyRailState", odd), { collapsed: false, tab: null, scroll: false, focused: null });
  assert.equal(at.currentTab(), "done");
  at.applyRailState(null);
});

test("a tab lets a card go only when it is that tab's, or when the record is gone; with no store it stays", () => {
  const store = createStore({ backing: fakeStorage() });
  const at = rail({ store });
  const done = ready(0, { state: STATE.HANDLED });
  store.write(REVIEW, done);
  at.upsertCard(done);
  assert.equal(at.releaseCard(done.id, "active"), false);
  store.remove(REVIEW, done.id);
  assert.equal(at.releaseCard(done.id, "active"), true);
  assert.equal(at.getCard(done.id), null);
  const loose = rail({ store: null });
  loose.upsertCard(done);
  assert.equal(loose.releaseCard(done.id, "active"), false);
});

test("a listener that throws stops nobody, except the one that closes a card and an action", () => {
  const at = rail();
  const heard: string[] = [];
  const broken = (): never => {
    throw new Error("broken");
  };
  const off = at.onTabSelect(broken);
  at.onTabSelect((tab) => heard.push(tab));
  at.onCollapse(broken);
  at.onCollapse((collapsed) => heard.push(String(collapsed)));
  at.selectTab(TAB.DONE);
  at.collapse();
  off();
  at.selectTab(TAB.ACTIVE);
  assert.deepEqual(heard, ["done", "true", "active"]);
  at.onAction("hold-release", broken);
  assert.throws(() => at.setHeld(false), /broken/);
});

test("Hold draws a ready item with a queued event as held, and nothing else", () => {
  const store = createStore({ backing: fakeStorage() });
  const at = rail({ store });
  const waiting = queued(store, ready());
  const sent = ready();
  const draft = queued(store, record("still typing"));
  for (const each of [waiting, sent, draft]) at.upsertCard(each);
  assert.equal(at.getCard(waiting.id)?.state, "ready", "queued for a retry is not held");
  assert.equal(at.setHeld(true), true);
  assert.deepEqual([waiting, sent, draft].map((each) => at.getCard(each.id)?.state), ["held", "ready", "draft"]);
  at.setCardState(waiting.id, STATE.READY);
  assert.equal(at.getCard(waiting.id)?.state, "held", "naming ready does not undo the drawing");
  assert.equal(at.heldCount(), 1);
  let released = 0;
  at.onAction("hold-release", () => {
    released += 1;
  });
  at.setHeld(false);
  assert.deepEqual([at.getCard(waiting.id)?.state, at.isHeld(), at.heldCount(), released], ["ready", false, 0, 1]);
  assert.equal(rail({ store: null }).setHeld(true), false);
});

test("a held item is never late, and the same item not held is", () => {
  const store = createStore({ backing: fakeStorage() });
  const at = rail({ store });
  store.setHeld(REVIEW, true);
  const item = queued(store, ready(60 * MINUTE));
  at.upsertCard(item);
  at.setStatusLine(STATUS.STORED);
  at.setAgentLiveness({ state: "no_agent", oldest_unanswered_at: ago(60 * MINUTE), unanswered: 1 });
  assert.deepEqual([at.cardWait(item.id).overdue, at.cardWait(item.id).text], [false, ""]);
  store.setHeld(REVIEW, false);
  assert.equal(at.cardWait(item.id).overdue, true);
});

function asked(run: (at: BuiltRail) => void): { readonly queue: number; readonly held: number } {
  const store = createStore({ backing: fakeStorage() });
  store.setHeld(REVIEW, true);
  const items = Array.from(Array(30).keys(), () => queued(store, ready()));
  const calls = { queue: 0, held: 0 };
  const at = rail({
    store: {
      ...store,
      pendingEvents: (review) => {
        calls.queue += 1;
        return store.pendingEvents(review);
      },
      isHeld: (review) => {
        calls.held += 1;
        return store.isHeld(review);
      }
    }
  });
  for (const each of items) at.upsertCard(each);
  calls.queue = 0;
  calls.held = 0;
  at.batchCards(() => {
    for (const each of items) {
      at.upsertCard(each);
      at.setCardState(each.id, STATE.READY);
    }
  });
  const refresh = { ...calls };
  assert.deepEqual(refresh, { queue: 1, held: 1 }, "one refresh, one look at the queue");
  calls.queue = 0;
  calls.held = 0;
  run(at);
  return calls;
}

test("while Hold is on, a refresh of any size, a status and an answer each ask for the queue once", () => {
  assert.deepEqual(asked((at) => at.setStatusLine(STATUS.STORED)), { queue: 1, held: 1 });
  assert.deepEqual(asked((at) => at.setAgentLiveness({ state: "waiting", oldest_unanswered_at: ago(MINUTE) })), { queue: 1, held: 1 });
});

test("a batch draws once, at the end of the outermost, and also when it throws", () => {
  const drawn: string[] = [];
  let asks = 0;
  const refresh: RailRefresh = createRefresh(
    () => {
      asks += 1;
      return { on: true, items: new Set(), count: asks };
    },
    (what) => drawn.push(what)
  );
  refresh.changed("tally");
  assert.deepEqual(drawn, ["tally"], "outside a batch at once");
  const answer = refresh.batch(() => {
    refresh.batch(() => {
      refresh.changed("record");
      refresh.changed("tally");
    });
    assert.equal(drawn.length, 1);
    return refresh.held().count;
  });
  assert.deepEqual([answer, drawn], [1, ["tally", "record"]]);
  assert.throws(() =>
    refresh.batch(() => {
      refresh.changed("tally");
      throw new Error("broken");
    })
  );
  assert.deepEqual(drawn, ["tally", "record", "tally"]);
  refresh.batch(() => undefined);
  assert.equal(drawn.length, 3, "nothing changed, nothing drawn");
});

test("the line ages on its own clock while something waits, and an unmounted rail keeps no timer", () => {
  let now = NOW;
  const timers: { run: () => void; ms: number; on: boolean }[] = [];
  const clock: TickClock = {
    setInterval: (run, ms) => timers.push({ run, ms, on: true }),
    clearInterval: (timer) => {
      const found = typeof timer === "number" ? timers[timer - 1] : undefined;
      if (found) found.on = false;
    }
  };
  const at = rail({ now: () => now, timers: clock });
  at.setAgentLiveness({ state: "waiting", oldest_unanswered_at: ago(10000) });
  assert.equal(timers.length, 0, "not on screen yet");
  at.mount();
  at.setStatusLine(STATUS.STORED);
  assert.deepEqual([at.statusLine().text, timers.length, timers[0]?.ms], ["Stored", 1, 30000]);
  now += 10 * MINUTE;
  timers[0]?.run();
  assert.deepEqual([at.statusLine().text, at.statusLine().loud], ["Stored · nothing back yet, 10m", true]);
  at.setAgentLiveness({ state: "none", oldest_unanswered_at: null });
  assert.equal(timers[0]?.on, false);
  at.setAgentLiveness({ state: "waiting", oldest_unanswered_at: ago(10000) });
  at.unmount();
  assert.deepEqual([timers.length, timers[1]?.on], [2, false]);
});

test("the timer runs for a sign heard lately, and stops itself once three minutes are quiet", () => {
  let now = NOW;
  const timers: { run: () => void; on: boolean }[] = [];
  const clock: TickClock = {
    setInterval: (run) => timers.push({ run, on: true }),
    clearInterval: () => {
      for (const timer of timers) timer.on = false;
    }
  };
  const at = rail({ now: () => now, timers: clock });
  at.mount();
  at.setStatusLine(STATUS.STORED);
  at.setAgentLiveness({ state: "none", listening: false, monitor_at: ago(MINUTE) });
  assert.equal(at.statusLine().text, "Stored · agent last heard from 1m ago");
  now += 2 * MINUTE;
  timers[0]?.run();
  assert.deepEqual([at.statusLine().text, timers[0]?.on], ["Stored · no agent listening", false]);
});

function lateRail(options: RailOptions = {}): BuiltRail {
  const at = rail(options);
  at.mount();
  at.setStatusLine(STATUS.STORED);
  at.setAgentLiveness({
    state: "waiting",
    listening: true,
    oldest_unanswered_at: ago(12 * MINUTE),
    oldest_unanswered_item: "itm_first",
    session_name: "lahe updates"
  });
  return at;
}

test("the line, the banner, the card and the pill go late together and come back together", () => {
  const at = lateRail();
  const item = ready(12 * MINUTE);
  at.upsertCard(item);
  assert.deepEqual([at.statusLine().loud, at.waitBanner().shown, at.cardWait(item.id).text], [true, true, "waiting 12m"]);
  assert.deepEqual(at.pillWait(), {
    late: true,
    text: "12m",
    title:
      "Nothing has come back on your comments in 12m. Check the agent named lahe updates first. " +
      "It may have stopped, or it may be waiting on you. Open the review panel (Cmd-Shift-1)"
  });
  const reply = { status: REPLY_STATUS.HANDLED, agent: "claude", at: ago(0), reason: null, text: null, files: [] };
  at.upsertCard({ ...item, state: STATE.HANDLED, reply });
  assert.equal(at.cardWait(item.id).overdue, false, "the card goes back on its own answer");
  at.setAgentLiveness({ state: "none", listening: true });
  assert.deepEqual([at.waitBanner().shown, at.pillWait().late, at.pillWait().text], [false, false, ""]);
});

test("a crossing raises one notice, a reload raises none, and a dismissed one stays away", () => {
  const session = fakeStorage();
  const at = lateRail({ sessionStorage: session });
  const [notice, ...more] = at.toastInfo().toasts;
  assert.ok(notice);
  assert.deepEqual([notice.key, more.length], ["overdue:" + REVIEW + ":itm_first:" + ago(12 * MINUTE), 0]);
  at.dismissToast(notice.id);
  at.setStatusLine(STATUS.STORED);
  assert.equal(at.toastInfo().count, 0);
  at.unmount();
  assert.equal(lateRail({ sessionStorage: session }).toastInfo().count, 0);
});

test("the hand-off message is copied, with no false success", async () => {
  const written: string[] = [];
  const at = lateRail({
    clipboard: {
      writeText: (text) => {
        written.push(text);
        return Promise.resolve();
      }
    }
  });
  assert.equal((await at.copyHandoff()).ok, true);
  assert.deepEqual(written, [at.waitBanner().message]);
  const refusing = lateRail({ clipboard: { writeText: () => Promise.reject(new Error("denied")) } });
  assert.equal((await refusing.copyHandoff()).ok, false);
});

test("a refused window says so in the dot, also when its panel was dismissed, until it is refused no more", () => {
  const at = rail();
  at.setStatusLine(STATUS.KEPT_LOCALLY);
  const lost = "This review is open in another window, so this one is read-only.";
  assert.equal(at.nudgeRefusal(), false);
  at.failures.add(failure("SYNC_ORIGIN_NOT_ALLOWED", "Register the origin."));
  at.showRefusal({ reason: "held by window w_1", refusedBy: "holder" });
  assert.deepEqual([at.statusLine().tip, at.statusLine().copies], [lost, null]);
  at.dismissRefusal();
  assert.equal(at.statusLine().tip, lost);
  assert.equal(at.nudgeRefusal(), true);
  at.showRefusal({ reason: "contract 1; this page needs 2", refusedBy: "contract" });
  assert.match(at.statusLine().tip, /^The local helper is an older version than this page/);
  assert.equal(at.statusLine().copies, "standing");
  at.hideRefusal();
  assert.match(at.statusLine().tip, /^Lahe doesn't know this page's address/);
  assert.equal(at.nudgeRefusal(), false);
});

test("a new badge count is a whole number, and the pill adds the tabs up", () => {
  const at = rail();
  assert.deepEqual([at.setTabNewCount("done", 2.7), at.setTabNewCount("active", 1), at.setTabNewCount("active", -3)], [2, 1, 0]);
  assert.deepEqual([at.tabNewCount("done"), at.pillNewCount()], [2, 2]);
});
