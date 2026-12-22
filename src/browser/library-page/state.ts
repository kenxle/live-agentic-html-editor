/*
 * read-when: Changing what the Library page remembers between draws: folds, menus, notes, kept names and stars, or typing.
 */

import type { HandOver } from "../../contract/library-list.ts";
import { TEXT } from "./wording.ts";

export const DRAW_STEP: number = 60;

export type ClickAction = "open" | HandOver;
export type Tone = "ok" | "info" | "warn" | "quiet";

export type Refused = {
  readonly ok: false;
  readonly reason: "refused";
  readonly status: number;
  readonly code: string | null;
  readonly message: string | null;
  readonly remedy: string | null;
};
export type NoAnswer = { readonly ok: false; readonly reason: "no-answer" };
export type Failed = Refused | NoAnswer;

export type ListState =
  | { readonly kind: "loading" }
  | { readonly kind: "ok" }
  | { readonly kind: "restarted" }
  | { readonly kind: "not-running" }
  | { readonly kind: "failed"; readonly why: string };

export type RenameTarget =
  | { readonly kind: "review"; readonly review: string }
  | { readonly kind: "session"; readonly session: string; readonly card: string };

export interface RowNote {
  readonly text: string;
  readonly tone: Tone;
  readonly at: number;
  readonly requestId: string | null;
  readonly waitsFor: HandOver | null;
  readonly untilAnswered: boolean;
}
export type NoteText = Pick<RowNote, "text" | "tone"> & Partial<Pick<RowNote, "requestId" | "waitsFor" | "untilAnswered">>;

export type PanelReason = "no_agent" | "refused";
export interface HandoffPanel {
  readonly review: string;
  readonly reason: PanelReason;
  readonly copied: boolean | null;
}

export type OpenBanner =
  | { readonly kind: "opening"; readonly review: string; readonly name: string; readonly agent: string | null }
  | { readonly kind: "opened"; readonly name: string }
  | { readonly kind: "watched"; readonly name: string; readonly agent: string }
  | { readonly kind: "asked"; readonly review: string; readonly name: string; readonly agent: string; readonly requestId: string };

export interface Kept<T> {
  readonly value: T;
  readonly untilList: number | null;
}

export interface PageState {
  readonly list: ListState;
  readonly query: string;
  readonly project: string;
  readonly showMissing: boolean;
  readonly shown: number;
  readonly folds: ReadonlyMap<string, boolean>;
  readonly searchFolds: ReadonlyMap<string, boolean>;
  readonly wholeCards: ReadonlySet<string>;
  readonly pagesOpen: ReadonlySet<string>;
  readonly menu: string | null;
  readonly panel: HandoffPanel | null;
  readonly dialog: { readonly review: string; readonly action: ClickAction } | null;
  readonly banner: OpenBanner | null;
  readonly opening: ReadonlySet<string>;
  readonly notes: ReadonlyMap<string, RowNote>;
  readonly starPending: ReadonlySet<string>;
  readonly stars: ReadonlyMap<string, Kept<boolean>>;
  readonly renaming: RenameTarget | null;
  readonly drafts: ReadonlyMap<string, string>;
  readonly names: ReadonlyMap<string, Kept<string | null>>;
  readonly renameNotes: ReadonlyMap<string, string>;
}

export function initialState(): PageState {
  return {
    list: { kind: "loading" },
    query: "",
    project: "",
    showMissing: false,
    shown: DRAW_STEP,
    folds: new Map(),
    searchFolds: new Map(),
    wholeCards: new Set(),
    pagesOpen: new Set(),
    menu: null,
    panel: null,
    dialog: null,
    banner: null,
    opening: new Set(),
    notes: new Map(),
    starPending: new Set(),
    stars: new Map(),
    renaming: null,
    drafts: new Map(),
    names: new Map(),
    renameNotes: new Map()
  };
}

export function withKey<V>(map: ReadonlyMap<string, V>, key: string, value: V): ReadonlyMap<string, V> {
  return new Map(map).set(key, value);
}

export function withoutKey<V>(map: ReadonlyMap<string, V>, key: string): ReadonlyMap<string, V> {
  if (!map.has(key)) return map;
  const next = new Map(map);
  next.delete(key);
  return next;
}

export function withMember(set: ReadonlySet<string>, member: string, wanted: boolean): ReadonlySet<string> {
  if (set.has(member) === wanted) return set;
  const next = new Set(set);
  if (wanted) next.add(member);
  else next.delete(member);
  return next;
}

export function errorText(message: string | null, remedy: string | null): string {
  const said = [message, remedy].filter((part) => part !== null && part !== "").join(" ");
  return said === "" ? TEXT.UNKNOWN_ERROR : said;
}

function listStateFor(answer: { readonly ok: true } | Failed): ListState {
  if (answer.ok) return { kind: "ok" };
  if (answer.reason === "no-answer") return { kind: "not-running" };
  if (answer.status === 401) return { kind: "restarted" };
  return { kind: "failed", why: errorText(answer.message, answer.remedy) };
}

export function withFetch(state: PageState, answer: { readonly ok: true } | Failed): PageState {
  const list = listStateFor(answer);
  const was = state.list;
  if (was.kind === list.kind && (was.kind !== "failed" || (list.kind === "failed" && was.why === list.why))) return state;
  return { ...state, list };
}

export function shouldPoll(state: PageState): boolean {
  return state.list.kind !== "restarted";
}

function stillKept<V>(kept: ReadonlyMap<string, Kept<V>>, listNumber: number): ReadonlyMap<string, Kept<V>> {
  const left = [...kept].filter(([, entry]) => entry.untilList === null || listNumber < entry.untilList);
  return left.length === kept.size ? kept : new Map(left);
}

export function afterList(state: PageState, listNumber: number): PageState {
  const stars = stillKept(state.stars, listNumber);
  const names = stillKept(state.names, listNumber);
  return stars === state.stars && names === state.names ? state : { ...state, stars, names };
}

export function withQuery(state: PageState, query: string): PageState {
  return query === state.query ? state : { ...state, query, shown: DRAW_STEP, searchFolds: new Map() };
}

export function withProject(state: PageState, project: string): PageState {
  return project === state.project ? state : { ...state, project, shown: DRAW_STEP };
}

export function withShowMissing(state: PageState, shown: boolean): PageState {
  return shown === state.showMissing ? state : { ...state, showMissing: shown };
}

export function withMoreDrawn(state: PageState): PageState {
  return { ...state, shown: state.shown + DRAW_STEP };
}

export function withExpanded(state: PageState, cardId: string, open: boolean): PageState {
  const searching = state.query.trim() !== "";
  const folds = searching ? state.searchFolds : state.folds;
  if (folds.get(cardId) === open) return state;
  const next = withKey(folds, cardId, open);
  return searching ? { ...state, searchFolds: next } : { ...state, folds: next };
}

export function withCardMore(state: PageState, cardId: string, whole: boolean): PageState {
  const wholeCards = withMember(state.wholeCards, cardId, whole);
  return wholeCards === state.wholeCards ? state : { ...state, wholeCards };
}

export function withPagesOpen(state: PageState, reviewId: string, open: boolean): PageState {
  const pagesOpen = withMember(state.pagesOpen, reviewId, open);
  return pagesOpen === state.pagesOpen ? state : { ...state, pagesOpen };
}

export function withMenu(state: PageState, reviewId: string | null): PageState {
  return reviewId === state.menu ? state : { ...state, menu: reviewId };
}

export function withPanel(state: PageState, reviewId: string | null, reason: PanelReason = "no_agent"): PageState {
  const panel = state.panel;
  if (reviewId === null) return panel === null ? state : { ...state, panel: null };
  if (panel?.review === reviewId && panel.reason === reason && panel.copied === null) return state;
  return { ...state, panel: { review: reviewId, reason, copied: null } };
}

export function withCopied(state: PageState, reviewId: string, copied: boolean): PageState {
  const panel = state.panel;
  if (panel?.review !== reviewId || panel.copied === copied) return state;
  return { ...state, panel: { ...panel, copied } };
}

export function withDialog(state: PageState, reviewId: string | null, action: ClickAction = "open"): PageState {
  const dialog = state.dialog;
  if (reviewId === null) return dialog === null ? state : { ...state, dialog: null };
  if (dialog?.review === reviewId && dialog.action === action) return state;
  return { ...state, dialog: { review: reviewId, action } };
}

export function withNote(state: PageState, reviewId: string, note: NoteText, now: number): PageState {
  const written: RowNote = {
    text: note.text,
    tone: note.tone,
    at: now,
    requestId: note.requestId ?? null,
    waitsFor: note.waitsFor ?? null,
    untilAnswered: note.untilAnswered ?? false
  };
  return { ...state, notes: withKey(state.notes, reviewId, written) };
}

export function isOpening(state: PageState, reviewId: string): boolean {
  return state.opening.has(reviewId);
}

export function targetKey(target: RenameTarget): string {
  switch (target.kind) {
    case "review":
      return "review:" + target.review;
    case "session":
      return "session:" + target.session;
  }
}

function sameField(a: RenameTarget, b: RenameTarget): boolean {
  return targetKey(a) === targetKey(b) && (a.kind !== "session" || (b.kind === "session" && a.card === b.card));
}

export function beginEdit(state: PageState, target: RenameTarget): PageState {
  return state.renaming !== null && sameField(state.renaming, target) ? state : { ...state, renaming: target };
}

export function withDraft(state: PageState, target: RenameTarget, typed: string): PageState {
  const key = targetKey(target);
  return state.drafts.get(key) === typed ? state : { ...state, drafts: withKey(state.drafts, key, typed) };
}

export function cancelEdit(state: PageState): PageState {
  if (state.renaming === null) return state;
  return { ...state, renaming: null, drafts: withoutKey(state.drafts, targetKey(state.renaming)) };
}

export function forgetDraft(state: PageState, target: RenameTarget): PageState {
  const drafts = withoutKey(state.drafts, targetKey(target));
  return drafts === state.drafts ? state : { ...state, drafts };
}

export function nameToSend(typed: string, current: string, original: string): string | null {
  const name = typed.trim();
  if (name === "" || name === current) return null;
  return name === original ? "" : name;
}
