/*
 * read-when: Changing src/browser/library-page/view-model.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { CARD_ROWS_SHOWN, build, searchLibrary } from "../../../../src/browser/library-page/view-model.ts";
import type { LibraryView } from "../../../../src/browser/library-page/view-model.ts";
import { beginEdit, initialState, withCardMore, withDialog, withExpanded, withMenu, withMoreDrawn, withNote, withPanel, withProject, withQuery, withShowMissing } from "../../../../src/browser/library-page/state.ts";
import type { PageState } from "../../../../src/browser/library-page/state.ts";
import { afterStar, beginStar } from "../../../../src/browser/library-page/answers.ts";
import { CATALOG } from "../../../../src/contract/library.ts";
import { TEXT } from "../../../../src/browser/library-page/wording.ts";
import { ok } from "./support/answers.ts";
import { DAY, NOW, UTC, allCards, allRows, cardIn, freshList, okState, read, reviewIn, sectionIn, sessionIn, view, wide } from "./support/list.ts";
import type { RawList } from "./support/list.ts";

const ids = (cards: readonly { readonly id: string }[]): string[] => cards.map((c) => c.id);
const rowIds = (v: LibraryView): string[] => allCards(v).flatMap((c) => c.rows.map((r) => r.id));

function everything(list: RawList, state: PageState = okState()): LibraryView {
  return view(list, wide(read(list), state));
}

function searched(query: string, list: RawList = freshList()): LibraryView {
  return view(list, withQuery(okState(), query));
}

test("the top section holds exactly the cards with a waiting or starred review", () => {
  const top = sectionIn(view(freshList()), "top");
  assert.deepEqual(ids(top.cards), ["s_coach", "s_dev", "s_ops", "s_old3", "legacy"]);
  assert.equal(top.heading, "Unanswered comments, and starred (5)");
  assert.equal(top.cards.every((c) => c.open), true);
});

test("a card appears once, in the first section that claims it", () => {
  const all = ids(allCards(view(freshList())));
  assert.equal(new Set(all).size, all.length);
});

test("this week holds every other card active in the last DEFAULT_VIEW_DAYS, open", () => {
  const list = freshList();
  Object.assign(reviewIn(list, "r_brief"), { waiting: 0, starred: false });
  const week = sectionIn(view(list), "week");
  assert.deepEqual(ids(week.cards), ["s_coach", "s_badsession", "s_ssbroken", "s_ops:earlier"]);
  assert.equal(week.heading, "This week (4)");
  assert.equal(week.cards.every((c) => c.open), true);
});

test("older cards are collapsed, each opens on its own, and the heading counts their reviews", () => {
  const list = freshList();
  Object.assign(sessionIn(list, "legacy").reviews[0] ?? {}, { waiting: 0 });
  const older = sectionIn(view(list), "older");
  assert.deepEqual(ids(older.cards), ["s_old3:earlier", "legacy"]);
  assert.equal(older.heading, "Older than a week: 5 reviews");
  assert.equal(older.subtitle, "Search reaches all of them.");
  assert.doesNotMatch(older.heading, /Search/);
  assert.equal(older.cards.every((c) => !c.open), true);
  const again = sectionIn(view(list, withExpanded(okState(), "legacy", true)), "older");
  assert.deepEqual(again.cards.map((c) => c.open), [false, true]);
});

test("a session exactly DEFAULT_VIEW_DAYS old is older, one minute newer is this week", () => {
  const list = freshList();
  const review = sessionIn(list, "legacy").reviews[0] ?? {};
  Object.assign(review, { waiting: 0, last: new Date(NOW - CATALOG.DEFAULT_VIEW_DAYS * DAY).toISOString() });
  assert.equal(cardIn(view(list), "legacy").open, false);
  Object.assign(review, { last: new Date(NOW - CATALOG.DEFAULT_VIEW_DAYS * DAY + 60000).toISOString() });
  assert.equal(cardIn(view(list), "legacy").open, true);
});

test("a section with no cards is left out", () => {
  const list = freshList();
  list.sessions = list.sessions.filter((s) => s["id"] === "s_badsession");
  assert.deepEqual(view(list).sections.map((s) => s.id), ["week"]);
});

test("a named card shows its name, projects, review count, watcher, waiting and last", () => {
  const card = cardIn(view(freshList()), "s_coach");
  assert.equal(card.name.text, "coach activity");
  assert.deepEqual(card.projects, ["alpha", "beta"]);
  assert.equal(card.reviewsText, "1 review");
  assert.equal(card.watchText, "its own agent is listening");
  assert.equal(card.watched, true);
  assert.equal(card.waitingText, "3 waiting");
  assert.equal(card.lastText, "last 3:40 PM");
  assert.equal(card.canRename, true);
  assert.equal(card.session, "s_coach");
});

test("a card with no watcher and nothing waiting says so and shows no waiting count", () => {
  const card = cardIn(view(freshList()), "s_badsession");
  assert.equal(card.watchText, "no agent listening");
  assert.equal(card.watched, false);
  assert.equal(card.waitingText, null);
  assert.equal(card.reviewsText, "1 review");
});

test("an older last time carries its date, and a legacy card cannot be renamed", () => {
  assert.equal(cardIn(view(freshList()), "s_dev").lastText, "last Sun Sep 27, 4:00 PM");
  assert.equal(cardIn(view(freshList()), "legacy").canRename, false);
});

test("a card carries the watching mark its rows used to", () => {
  const card = cardIn(view(freshList()), "s_coach:earlier");
  assert.equal(card.watched, true);
  assert.ok(card.rows.length > 1);
  assert.equal(card.rows.flatMap((r) => r.badges).filter((b) => b.kind === "watching").length, 0);
});

test("missing rows are hidden until the toggle, then listed in their own section", () => {
  const list = freshList();
  const hidden = view(list);
  assert.equal(allRows(hidden).some((r) => r.id === "r_deleted"), false);
  assert.deepEqual(hidden.missing, { shown: false, toggleText: "Show 3 missing" });
  const shown = view(list, withShowMissing(okState(), true));
  assert.equal(shown.missing?.shown, true);
  assert.equal(shown.missing.heading, "Missing (3). Neither the file nor a main-repo copy exists.");
  assert.deepEqual(shown.missing.rows.map((r) => r.id), ["r_deleted", "r_wt_vanished", "r_badmeta"]);
  assert.equal(allCards(shown).some((c) => c.rows.some((r) => r.id === "r_deleted")), false);
});

test("with no missing rows there is no toggle", () => {
  const list = freshList();
  for (const session of list.sessions) session.reviews = session.reviews.filter((r) => r["openable"] !== "missing");
  assert.equal(view(list).missing, null);
});

test("search matches a title, a file name, and a folder across all ages", () => {
  assert.deepEqual(rowIds(searched("coach notes")), ["r_notes"]);
  assert.deepEqual(rowIds(searched("untitled.html")), ["r_notitle"]);
  const v = searched("old-pages");
  assert.deepEqual(cardIn(v, "s_ops").rows.map((r) => r.id), ["r_old4", "r_old2"]);
  assert.deepEqual(cardIn(v, "s_ops:earlier").rows.map((r) => r.id), ["r_oldfolder"]);
  assert.deepEqual(cardIn(v, "s_old3").rows.map((r) => r.id), ["r_s3page"]);
  assert.deepEqual(ids(allCards(v)).sort(), ["s_old3", "s_ops", "s_ops:earlier"]);
});

test("search matching a session name shows that whole card", () => {
  assert.deepEqual(ids(allCards(searched("APP DEV"))), ["s_dev"]);
});

test("a search match inside a collapsed older card shows that card open, until it is closed", () => {
  const card = cardIn(searched("legacy page"), "legacy");
  assert.equal(card.open, true);
  assert.deepEqual(card.rows.map((r) => r.id), ["r_legacy"]);
  const closed = withExpanded(withQuery(okState(), "legacy page"), "legacy", false);
  assert.equal(cardIn(view(freshList(), closed), "legacy").open, false);
  assert.equal(cardIn(view(freshList(), withQuery(closed, "legacy")), "legacy").open, true);
});

test("search terms must all match, in any field", () => {
  assert.deepEqual(rowIds(searched("beta spec")), ["r_spec"]);
  assert.deepEqual(rowIds(searched("beta zebra")), []);
});

test("a search with no match says so", () => {
  assert.deepEqual(searched("zebra").message, { kind: "no-matches", text: "Nothing matches that search." });
  assert.equal(view(freshList()).message, null);
});

test("search reaches missing rows too, once they are shown", () => {
  const v = view(freshList(), withShowMissing(withQuery(okState(), "deleted"), true));
  assert.equal(v.missing?.shown, true);
  assert.deepEqual(v.missing.rows.map((r) => r.id), ["r_deleted"]);
  assert.equal(v.message, null);
});

test("search matches a new name and the original", () => {
  const list = freshList();
  reviewIn(list, "r_brief")["custom_name"] = "Zebra notes";
  assert.ok(rowIds(searched("zebra", list)).includes("r_brief"));
  assert.ok(rowIds(searched("coach activity", list)).includes("r_brief"));
});

test("a second letter looks only at the first one's hits", () => {
  const library = read(freshList());
  const first = searchLibrary(library, "o", null);
  const second = searchLibrary(library, "ol", first);
  assert.deepEqual(second, searchLibrary(library, "ol", null));
  const empty = searchLibrary(library, "zzz", null);
  assert.equal(searchLibrary(library, "zzzo", empty).byCard.size, 0);
  assert.deepEqual(searchLibrary(library, "o", searchLibrary(library, "  ", null)), first);
});

test("the view uses the hits it is given for this library and query", () => {
  const library = read(freshList());
  const state = withQuery(okState(), "spec");
  const none = { library, query: "spec", byCard: new Map() };
  assert.deepEqual(build(library, state, NOW, UTC, none).sections, []);
  assert.notDeepEqual(build(library, state, NOW, UTC, { ...none, query: "other" }).sections, []);
});

test("the project filter lists every project and keeps only cards with that label", () => {
  assert.deepEqual(view(freshList()).projects, ["alpha", "beta"]);
  assert.deepEqual(ids(allCards(view(freshList(), withProject(okState(), "beta")))).sort(), ["s_coach", "s_coach:earlier", "s_dev"]);
});

test("a week of 120 reviews: every one is reachable with no search, by scrolling and one Show more", () => {
  const sessions = [];
  let n = 0;
  for (let s = 0; s < 12; s += 1) {
    const reviews = [];
    for (let i = 0; i < 10; i += 1) {
      n += 1;
      const at = new Date(NOW - ((n * 83 * 60 * 1000) % (7 * DAY - 60000))).toISOString();
      reviews.push({ id: "r_gen" + String(n), title: "Doc " + String(n), last: at, waiting: n % 7 === 0 ? 1 : 0, total: 1, openable: "yes", kind: "static" });
    }
    reviews.sort((a, b) => Date.parse(b.last) - Date.parse(a.last));
    sessions.push({ id: "s_gen" + String(s), name: "gen " + String(s), projects: ["p"], last: reviews[0]?.last, reviews });
  }
  const library = read({ sessions });
  let state = okState();
  for (const card of library.cards) state = withCardMore(withCardMore(state, card.id, true), card.id + ":earlier", true);
  let v = build(library, state, NOW, UTC);
  assert.equal(v.unfinished, true);
  for (let i = 0; i < 10 && v.unfinished; i += 1) {
    state = withMoreDrawn(state);
    v = build(library, state, NOW, UTC);
  }
  assert.equal(v.unfinished, false);
  assert.equal(allCards(v).every((c) => c.open), true);
  assert.equal(new Set(rowIds(v)).size, 120);
  assert.equal(rowIds(v).length, 120);
});

test("an empty list gives the empty state", () => {
  const v = view({ attached: null, notice: null, sessions: [] });
  assert.deepEqual(v.message, { kind: "empty", text: "No reviews yet. Documents you review in Lahe show up here." });
  assert.deepEqual(v.sections, []);
});

test("before the first answer the page says it is loading, and nothing else", () => {
  const v = view(null, initialState());
  assert.deepEqual(v.message, { kind: "loading", text: "Loading the Library." });
  assert.equal(v.banner, null);
  assert.equal(v.dialog, null);
  assert.deepEqual(v.sections, []);
});

test("an unreadable stars file shows a notice", () => {
  const list = freshList();
  list.notice = "PROTO_CATALOG_UNREADABLE";
  assert.equal(view(list).notice, "Stars can't change right now: the Library's saved stars file can't be read. Lahe leaves the file as it is.");
  assert.equal(view(freshList()).notice, null);
});

function starred(id: string, state: PageState): PageState {
  return afterStar(beginStar(state, id), id, true, ok({}), NOW, 2);
}

test("a star set by the page moves its card into the top section", () => {
  const state = starred("r_badsession", starred("r_notitle", okState()));
  assert.ok(ids(sectionIn(view(freshList(), state), "top").cards).includes("s_badsession"));
});

test("the confirm dialog names the agent and the other reviews", () => {
  const dialog = view(freshList(), withDialog(okState(), "r_mounted", "pickup")).dialog;
  assert.equal(
    dialog?.body,
    '"Figure" belongs to session "coach activity". Handing it to document index moves the whole session and stops the other agent. These reviews move with it:'
  );
  assert.deepEqual(dialog.reviews, ["Feature Brief: Coach Activity", "Shared Title", "Coach Notes", "Deleted Page"]);
  assert.equal(dialog.canRead, true);
  assert.equal(dialog.action, "pickup");
});

test("the dialog offers no read-only open for a row only an agent can open", () => {
  const list = freshList();
  sessionIn(list, "s_dev")["watching"] = { session: "s_other", name: "other agent" };
  const dialog = view(list, withDialog(okState(), "r_dev", "open")).dialog;
  assert.equal(dialog?.canRead, false);
  assert.equal(dialog.reviews.length, 0);
  assert.equal(dialog.body, '"App Home" belongs to session "app dev". Handing it to document index moves the whole session and stops the other agent.');
});

function status(sessionId: string, review: string, watching: unknown): string | undefined {
  const list = freshList();
  sessionIn(list, sessionId)["watching"] = watching;
  return view(list, withDialog(okState(), review, "open")).dialog?.status;
}

test("a working agent's dialog says what is known and how many are waiting", () => {
  const watching = { session: "s_other", name: "other agent", state: "working", last_active: "2026-09-28T15:58:00.000Z" };
  assert.equal(status("s_coach", "r_mounted", watching), "other agent is working, last active 3:58 PM. 3 comments are waiting.");
});

test("a listening agent's dialog says so; one waiting comment is singular", () => {
  assert.equal(status("s_dev", "r_dev", { session: "s_other", name: "other agent", state: "listening" }), "other agent is listening. 1 comment is waiting.");
});

test("the dialog for the card's own agent starts with a capital", () => {
  assert.equal(status("s_coach", "r_mounted", { session: "s_coach", name: "coach activity", state: "listening" }), "Its own agent is listening. 3 comments are waiting.");
});

test("no dialog for a review that is gone, or with no agent unless the helper launches", () => {
  const list = freshList();
  assert.equal(view(list, withDialog(okState(), "r_gone", "open")).dialog, null);
  list.attached = null;
  assert.equal(view(list, withDialog(okState(), "r_mounted", "launch")).dialog, null);
  list["launch"] = { direct: true };
  assert.match(view(list, withDialog(okState(), "r_mounted", "launch")).dialog?.body ?? "", /A new agent takes the whole session over/);
  assert.equal(view(list, withDialog(okState(), "r_mounted", "pickup")).dialog, null);
});

test("pre-session cards sort by their newest activity like any other card", () => {
  const list = freshList();
  const legacy = sessionIn(list, "legacy");
  const base = reviewIn(list, "r_legacy");
  legacy.reviews = [
    { ...base, id: "r_lbeta", project: "beta", waiting: 0, last: new Date(NOW - 3 * 3600000).toISOString() },
    { ...base, id: "r_lalpha", project: "alpha", waiting: 0, last: new Date(NOW - DAY).toISOString() }
  ];
  const week = ids(sectionIn(view(list), "week").cards);
  assert.ok(week.indexOf("legacy:beta") !== -1 && week.indexOf("legacy:beta") < week.indexOf("legacy:alpha"), week.join(","));
});

function withTwoLegacy(): RawList {
  const list = freshList();
  const legacy = sessionIn(list, "legacy");
  const base = reviewIn(list, "r_legacy");
  legacy.reviews = [
    { ...base, id: "r_l1", project: "alpha", waiting: 0, last: new Date(NOW - DAY).toISOString() },
    { ...base, id: "r_l2", project: "alpha", waiting: 0, last: new Date(NOW - 2 * DAY).toISOString() }
  ];
  return list;
}

test("what applies to every row of a card is said once on the card, and on none of its rows", () => {
  const card = cardIn(view(withTwoLegacy()), "legacy:alpha");
  assert.deepEqual(card.notes, [{ text: TEXT.LEGACY_PICKUP, tone: "info" }]);
  assert.equal(card.rows.every((r) => r.notices.length === 0), true);
  const list = withTwoLegacy();
  list.attached = null;
  const none = cardIn(view(list), "legacy:alpha");
  assert.deepEqual(none.notes.map((n) => n.text), [TEXT.LEGACY_PICKUP, TEXT.NEEDS_AGENT]);
  assert.equal(none.rows.every((r) => r.notices.length === 0), true);
});

test("a note only some rows share stays on those rows", () => {
  const card = cardIn(view(freshList()), "s_ops");
  assert.deepEqual(card.notes, []);
  assert.ok(card.rows.some((r) => r.notices.some((n) => n.text === TEXT.WORKTREE)));
});

test("a closed card has no rows, no notes and no toggle", () => {
  const card = cardIn(view(withTwoLegacy(), withExpanded(okState(), "legacy:alpha", false)), "legacy:alpha");
  assert.deepEqual([card.rows, card.notes, card.more], [[], [], null]);
});

function opsAtRest(): RawList {
  const list = freshList();
  for (const review of sessionIn(list, "s_ops").reviews) Object.assign(review, { waiting: 0, starred: false });
  return list;
}

test("a card with many reviews shows its newest few and a Show N more toggle", () => {
  const card = cardIn(view(opsAtRest()), "s_ops");
  assert.equal(card.rows.length, CARD_ROWS_SHOWN);
  assert.deepEqual(card.more, { text: "Show 1 more", expanded: false });
  const all = cardIn(view(opsAtRest(), withCardMore(okState(), "s_ops", true)), "s_ops");
  assert.equal(all.rows.length, 6);
  assert.deepEqual(all.more, { text: "Show fewer", expanded: true });
  assert.equal(cardIn(view(freshList()), "s_coach").more, null);
});

test("a row the reader is acting on stays shown past the first few, in list order", () => {
  const list = opsAtRest();
  const last = String(sessionIn(list, "s_ops").reviews.at(-1)?.["id"]);
  for (const state of [withNote(okState(), last, { text: "t", tone: "info" }, NOW), withMenu(okState(), last), withPanel(okState(), last)]) {
    const card = cardIn(view(list, state), "s_ops");
    assert.equal(card.rows.length, CARD_ROWS_SHOWN + 1);
    assert.equal(card.more, null, "nothing is hidden");
    assert.equal(card.rows.at(-1)?.id, last);
  }
});

test("a waiting row past the first few is in the top card, and search shows all", () => {
  const list = opsAtRest();
  reviewIn(list, "r_oldfolder")["waiting"] = 1;
  assert.ok(cardIn(view(list), "s_ops").rows.some((r) => r.id === "r_oldfolder"));
  assert.equal(cardIn(view(opsAtRest(), withQuery(okState(), "alpha")), "s_ops").more, null);
});

test("a renamed session shows its new name, the original small under it, and search finds either", () => {
  const list = freshList();
  sessionIn(list, "s_old3")["custom_name"] = "Old loose pages";
  const name = cardIn(view(list), "s_old3").name;
  assert.deepEqual(name, { text: "Old loose pages", original: 'Unnamed session, started on "Page Five"', renamed: true, editing: null });
  assert.ok(ids(allCards(searched("loose pages", list))).includes("s_old3"));
  const editing = view(list, beginEdit(okState(), { kind: "session", session: "s_old3", card: "s_old3" }));
  assert.deepEqual(cardIn(editing, "s_old3").name.editing, { typed: "Old loose pages" });
  assert.equal(cardIn(editing, "s_old3:earlier").name.editing, null, "one field, on the card it was pressed on");
});

test("the top section holds only the waiting and starred reviews; the others sit in the time sections", () => {
  const v = view(freshList());
  const top = cardIn(v, "s_coach");
  assert.deepEqual(top.rows.map((r) => r.id), ["r_brief"]);
  const rest = cardIn(v, "s_coach:earlier");
  assert.deepEqual(rest.rows.map((r) => r.id).sort(), ["r_mounted", "r_notes", "r_spec"]);
  assert.equal(rest.name.text, top.name.text);
});

test("the view holds at most `shown` pieces, counted from the top", () => {
  const state = { ...okState(), shown: 4 };
  const v = view(freshList(), state);
  const pieces = allCards(v).length + rowIds(v).length;
  assert.equal(pieces, 4);
  assert.equal(v.unfinished, true);
  assert.equal(v.missing, null);
  assert.deepEqual(v.sections.map((s) => s.id), ["top"]);
  assert.equal(sectionIn(v, "top").heading, "Unanswered comments, and starred (5)", "counts are for the whole section");
});

test("a card cut by the limit has the rows that fit and no toggle", () => {
  const card = cardIn(view(opsAtRest(), { ...okState(), shown: 1 }), allCards(view(opsAtRest()))[0]?.id ?? "");
  assert.deepEqual([card.rows.length, card.more], [0, null]);
});

test("every shown piece of the whole fixture is finished at the start", () => {
  assert.equal(view(freshList()).unfinished, false);
  assert.equal(everything(freshList()).unfinished, false);
});
