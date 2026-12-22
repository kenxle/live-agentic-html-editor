/*
 * read-when: Changing which cards and rows the Library shows: sections, order, search, the drawing limit, the banner or the confirm dialog.
 * not-for: Events, drawing and the joining of the parts; see main.ts.
 */

import type { ListedReview } from "../../contract/library-list.ts";
import { CATALOG } from "../../contract/library.ts";
import { headerView, liveAgent, watchText } from "./agents.ts";
import type { HeaderView } from "./agents.ts";
import { splitReviews } from "./library.ts";
import type { CardSplit, Library, LibraryCard, LibraryReview, ReviewGroup } from "./library.ts";
import { nameView, noticeTexts, rowView } from "./row-view.ts";
import type { NameView, RowView, TonedText } from "./row-view.ts";
import { targetKey } from "./state.ts";
import type { ClickAction, PageState } from "./state.ts";
import { timeFormatter } from "./times.ts";
import type { FormatTime } from "./times.ts";
import { TEXT, fill, plural } from "./wording.ts";

export const CARD_ROWS_SHOWN: number = 5;

export interface BannerView {
  readonly tone: "error" | "progress" | "ok";
  readonly text: string;
  readonly reload: boolean;
}

export interface DialogView {
  readonly review: string;
  readonly action: ClickAction;
  readonly status: string;
  readonly body: string;
  readonly reviews: readonly string[];
  readonly canRead: boolean;
}

export interface CardView {
  readonly id: string;
  readonly session: string;
  readonly name: NameView;
  readonly canRename: boolean;
  readonly projects: readonly string[];
  readonly reviewsText: string;
  readonly watched: boolean;
  readonly watchText: string;
  readonly waitingText: string | null;
  readonly lastText: string;
  readonly open: boolean;
  readonly notes: readonly TonedText[];
  readonly rows: readonly RowView[];
  readonly more: { readonly text: string; readonly expanded: boolean } | null;
}

export type SectionId = "top" | "week" | "older";

export interface SectionView {
  readonly id: SectionId;
  readonly heading: string;
  readonly subtitle: string | null;
  readonly cards: readonly CardView[];
}

export type MissingView =
  | { readonly shown: false; readonly toggleText: string }
  | { readonly shown: true; readonly heading: string; readonly rows: readonly RowView[] };

export interface LibraryView {
  readonly agent: HeaderView;
  readonly projects: readonly string[];
  readonly banner: BannerView | null;
  readonly dialog: DialogView | null;
  readonly notice: string | null;
  readonly message: { readonly kind: "loading" | "empty" | "no-matches"; readonly text: string } | null;
  readonly sections: readonly SectionView[];
  readonly missing: MissingView | null;
  readonly unfinished: boolean;
}

export interface BuildOptions {
  readonly timeZone?: string;
}

export interface SearchHits {
  readonly library: Library;
  readonly query: string;
  readonly byCard: ReadonlyMap<LibraryCard, readonly LibraryReview[]>;
}

function termsOf(query: string): readonly string[] {
  return query.toLowerCase().split(/\s+/).filter((term) => term !== "");
}

export function searchLibrary(library: Library, query: string, earlier: SearchHits | null): SearchHits {
  const terms = termsOf(query);
  const narrows = earlier !== null && earlier.library === library && query.startsWith(earlier.query) && termsOf(earlier.query).length > 0;
  const from: Iterable<readonly [LibraryCard, readonly LibraryReview[]]> = narrows
    ? earlier.byCard
    : library.cards.map((card) => [card, card.reviews] as const);
  const byCard = new Map<LibraryCard, readonly LibraryReview[]>();
  for (const [card, reviews] of from) {
    const left = terms.filter((term) => !card.searchText.includes(term));
    const hits = left.length === 0 ? reviews : reviews.filter((entry) => left.every((term) => entry.searchText.includes(term)));
    if (hits.length > 0) byCard.set(card, hits);
  }
  return { library, query, byCard };
}

interface Planned {
  readonly id: string;
  readonly card: LibraryCard;
  readonly section: SectionId;
  readonly group: ReviewGroup;
  readonly at: string | null;
  readonly atMs: number;
}

interface Plan {
  readonly sections: Readonly<Record<SectionId, Planned[]>>;
  readonly missing: (readonly LibraryReview[])[];
  olderReviews: number;
}

function planned(id: string, card: LibraryCard, section: SectionId, group: ReviewGroup, at: string | null): Planned {
  return { id, card, section, group, at, atMs: Date.parse(at ?? "") || 0 };
}

function place(plan: Plan, card: LibraryCard, split: CardSplit, now: number): void {
  const { needsYou, others, missing } = split;
  if (missing.length > 0) plan.missing.push(missing);
  if (needsYou !== null) plan.sections.top.push(planned(card.id, card, "top", needsYou, card.last));
  if (others === null) return;
  const week = now - others.newestMs < CATALOG.DEFAULT_VIEW_DAYS * 24 * 60 * 60 * 1000;
  const section: SectionId = week ? "week" : "older";
  if (!week) plan.olderReviews += others.reviews.length;
  const at = others.newest === null || others.newest === "" ? card.last : others.newest;
  plan.sections[section].push(planned(needsYou === null ? card.id : card.id + ":earlier", card, section, others, at));
}

function planCards(library: Library, state: PageState, now: number, hits: SearchHits | null): Plan {
  const plan: Plan = { sections: { top: [], week: [], older: [] }, missing: [], olderReviews: 0 };
  const keptStars = new Set<string>();
  for (const id of state.stars.keys()) {
    const entry = library.byReview.get(id);
    if (entry !== undefined) keptStars.add(entry.cardId);
  }
  const isStarred = (review: ListedReview): boolean => state.stars.get(review.id)?.value ?? review.starred;
  for (const card of library.cards) {
    if (state.project !== "" && !card.projects.includes(state.project)) continue;
    const found = hits?.byCard.get(card);
    if (hits !== null && found === undefined) continue;
    const split = found !== undefined || keptStars.has(card.id) ? splitReviews(found ?? card.reviews, isStarred) : card.split;
    place(plan, card, split, now);
  }
  for (const cards of Object.values(plan.sections)) cards.sort((a, b) => b.atMs - a.atMs);
  return plan;
}

function actingOn(state: PageState): ReadonlySet<string> {
  const ids = new Set<string>([...state.opening, ...state.notes.keys()]);
  if (state.panel !== null) ids.add(state.panel.review);
  if (state.menu !== null) ids.add(state.menu);
  return ids;
}

interface Drawing {
  readonly library: Library;
  readonly state: PageState;
  readonly time: FormatTime;
  readonly searching: boolean;
  left: number;
  unfinished: boolean;
}

function shortened(drawing: Drawing, group: ReviewGroup): readonly LibraryReview[] {
  const extra: (readonly [number, LibraryReview])[] = [];
  for (const id of actingOn(drawing.state)) {
    const entry = drawing.library.byReview.get(id);
    const at = entry === undefined ? -1 : group.reviews.indexOf(entry);
    if (entry !== undefined && at >= CARD_ROWS_SHOWN) extra.push([at, entry]);
  }
  extra.sort((a, b) => a[0] - b[0]);
  return group.reviews.slice(0, CARD_ROWS_SHOWN).concat(extra.map(([, entry]) => entry));
}

function cardRows(drawing: Drawing, plan: Planned, shared: number): Pick<CardView, "rows" | "more"> {
  const { state, searching } = drawing;
  const total = plan.group.reviews.length;
  const whole = state.wholeCards.has(plan.id);
  const long = !searching && plan.section !== "top" && total > CARD_ROWS_SHOWN;
  const wanted = long && !whole ? shortened(drawing, plan.group) : plan.group.reviews;
  const taken = wanted.slice(0, drawing.left);
  drawing.left -= taken.length;
  const rows = taken.map((entry) => rowView(entry, drawing.library, state, drawing.time, { kind: "card", sharedNotices: shared }));
  if (taken.length < wanted.length) {
    drawing.unfinished = true;
    return { rows, more: null };
  }
  const hidden = total - wanted.length;
  if (!long || (!whole && hidden === 0)) return { rows, more: null };
  return { rows, more: whole ? { text: TEXT.SHOW_FEWER, expanded: true } : { text: fill(TEXT.SHOW_MORE, { n: hidden }), expanded: false } };
}

function cardView(drawing: Drawing, plan: Planned): CardView {
  const { state, library, time } = drawing;
  const { card, group } = plan;
  const session = card.session;
  const open = drawing.searching ? (state.searchFolds.get(plan.id) ?? true) : (state.folds.get(plan.id) ?? plan.section !== "older");
  const shared = group.reviews.length >= 2 ? group.sharedNotices : 0;
  const renameNote = state.renameNotes.get(plan.id);
  const notes = noticeTexts(shared).concat(renameNote === undefined ? [] : [{ text: renameNote, tone: "warn" }]);
  const editing = state.renaming?.kind === "session" && state.renaming.session === session.id && state.renaming.card === plan.id;
  const key = targetKey({ kind: "session", session: session.id, card: plan.id });
  const body = open ? cardRows(drawing, plan, shared) : { rows: [], more: null };
  return {
    id: plan.id,
    session: session.legacy ? card.id : session.id,
    name: nameView(key, card.title, session.customName, state, editing),
    canRename: !session.legacy,
    projects: card.projects,
    reviewsText: plural(group.reviews.length, "review", "reviews"),
    watched: session.watching !== null,
    watchText: watchText(session, card.title, library, time, "middle"),
    waitingText: group.waiting > 0 ? String(group.waiting) + " waiting" : null,
    lastText: "last " + time(plan.at),
    open,
    notes: open ? notes : [],
    rows: body.rows,
    more: body.more
  };
}

function headingFor(section: SectionId, plan: Plan): Pick<SectionView, "heading" | "subtitle"> {
  const cards = plan.sections[section].length;
  switch (section) {
    case "top":
      return { heading: fill(TEXT.SECTION_TOP, { n: cards }), subtitle: null };
    case "week":
      return { heading: fill(TEXT.SECTION_WEEK, { n: cards }), subtitle: null };
    case "older":
      return { heading: fill(TEXT.SECTION_OLDER, { reviews: plural(plan.olderReviews, "review", "reviews") }), subtitle: TEXT.SECTION_OLDER_NOTE };
  }
}

function sectionViews(drawing: Drawing, plan: Plan): readonly SectionView[] {
  const sections: SectionView[] = [];
  for (const id of ["top", "week", "older"] as const) {
    const cards: CardView[] = [];
    for (const card of plan.sections[id]) {
      if (drawing.left === 0) {
        drawing.unfinished = true;
        break;
      }
      drawing.left -= 1;
      cards.push(cardView(drawing, card));
    }
    if (cards.length > 0) sections.push({ id, ...headingFor(id, plan), cards });
  }
  return sections;
}

function missingView(drawing: Drawing, groups: Plan["missing"]): MissingView | null {
  const total = groups.reduce((sum, group) => sum + group.length, 0);
  if (total === 0) return null;
  if (drawing.left === 0) {
    drawing.unfinished = true;
    return null;
  }
  if (!drawing.state.showMissing) return { shown: false, toggleText: fill(TEXT.SHOW_MISSING, { n: total }) };
  const rows: RowView[] = [];
  for (const group of groups) {
    if (drawing.left === 0) break;
    const taken = group.slice(0, drawing.left);
    drawing.left -= taken.length;
    for (const entry of taken) rows.push(rowView(entry, drawing.library, drawing.state, drawing.time, { kind: "missing" }));
  }
  if (rows.length < total) drawing.unfinished = true;
  return { shown: true, heading: fill(TEXT.MISSING_HEADING, { n: total }), rows };
}

function bannerFor(state: PageState, library: Library | null): BannerView | null {
  switch (state.list.kind) {
    case "restarted":
      return { tone: "error", text: TEXT.RESTARTED, reload: true };
    case "not-running":
      return { tone: "error", text: TEXT.NOT_RUNNING, reload: false };
    case "failed":
      return { tone: "error", text: fill(TEXT.LIST_FAILED, { why: state.list.why }), reload: false };
    case "loading":
    case "ok":
      break;
  }
  const banner = state.banner;
  if (banner === null) return null;
  const said = (tone: "progress" | "ok", text: string): BannerView => ({ tone, text, reload: false });
  switch (banner.kind) {
    case "opening":
      return said(
        "progress",
        banner.agent === null ? fill(TEXT.OPENING, { name: banner.name }) : fill(TEXT.OPENING_HANDOFF, { name: banner.name, agent: banner.agent })
      );
    case "opened":
      return said("ok", fill(TEXT.OPENED, { name: banner.name }));
    case "watched":
      return said("ok", fill(TEXT.DONE_AFTER_OPEN, { name: banner.name, agent: banner.agent }));
    case "asked": {
      const request = library?.byReview.get(banner.review)?.review.request;
      if (request?.id === banner.requestId) {
        if (request.state === "done") return said("ok", fill(TEXT.DONE_AFTER_OPEN, { name: banner.name, agent: banner.agent }));
        if (request.state !== "waiting") return null;
      }
      return said("progress", fill(TEXT.OPENED_WAITING, { name: banner.name, agent: banner.agent }));
    }
  }
}

function dialogFor(state: PageState, library: Library, time: FormatTime): DialogView | null {
  const asked = state.dialog;
  if (asked === null) return null;
  const entry = library.byReview.get(asked.review);
  const agent = liveAgent(library.attached);
  const direct = asked.action === "launch" && library.launchesDirectly;
  if (entry === undefined || (agent === null && !direct)) return null;
  const session = entry.session;
  const displayName = (id: string): string => {
    const name = library.byReview.get(id)?.review.display_name ?? "";
    return name === "" ? id : name;
  };
  const others = session.reviewIds.filter((id) => id !== asked.review).map(displayName);
  const said = fill(direct ? TEXT.CONFIRM_BODY_LAUNCH : TEXT.CONFIRM_BODY, {
    name: displayName(asked.review),
    session: session.title,
    agent: agent?.name ?? ""
  });
  let status = watchText(session, session.title, library, time, "start") + ".";
  if (session.waiting > 0) status += " " + (session.waiting === 1 ? TEXT.WAITING_ONE : fill(TEXT.WAITING_MANY, { n: session.waiting }));
  return {
    review: asked.review,
    action: asked.action,
    status,
    body: others.length > 0 ? said + " " + TEXT.CONFIRM_MOVES : said,
    reviews: others,
    canRead: entry.review.openable === "yes"
  };
}

function messageView(kind: "loading" | "empty" | "no-matches"): NonNullable<LibraryView["message"]> {
  const text = kind === "loading" ? TEXT.LOADING : kind === "empty" ? TEXT.EMPTY : TEXT.NO_MATCHES;
  return { kind, text };
}

export function build(
  library: Library | null,
  state: PageState,
  now: number,
  options: BuildOptions = {},
  hits: SearchHits | null = null
): LibraryView {
  const view: LibraryView = {
    agent: headerView(library),
    projects: library?.projects ?? [],
    banner: bannerFor(state, library),
    dialog: null,
    notice: library?.starsUnreadable === true ? TEXT.STARS_UNREADABLE : null,
    message: null,
    sections: [],
    missing: null,
    unfinished: false
  };
  if (library === null) return state.list.kind === "loading" ? { ...view, message: messageView("loading") } : view;
  const time = timeFormatter(now, options.timeZone);
  const dialog = dialogFor(state, library, time);
  if (library.cards.length === 0) return { ...view, dialog, message: messageView("empty") };
  const searching = termsOf(state.query).length > 0;
  const current = hits?.library === library && hits.query === state.query;
  const found = !searching ? null : current ? hits : searchLibrary(library, state.query, null);
  const plan = planCards(library, state, now, found);
  const drawing: Drawing = { library, state, time, searching, left: state.shown, unfinished: false };
  const sections = sectionViews(drawing, plan);
  const missing = missingView(drawing, plan.missing);
  const nothing = searching && plan.missing.length === 0 && Object.values(plan.sections).every((cards) => cards.length === 0);
  return { ...view, dialog, message: nothing ? messageView("no-matches") : null, sections, missing, unfinished: drawing.unfinished };
}
