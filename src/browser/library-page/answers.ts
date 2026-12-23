/*
 * read-when: Changing what the Library shows after an action is sent or answered: the banner, a row's note, a kept name or star.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import type { FailureCode } from "../../contract/failures.ts";
import type { HandOver } from "../../contract/library-list.ts";
import { isLaheSiteUrl, isLoopbackHttpUrl } from "./addresses.ts";
import { liveAgent } from "./agents.ts";
import type { Library, LibraryReview } from "./library.ts";
import { errorText, targetKey, withDialog, withFetch, withKey, withMember, withNote, withPanel, withoutKey } from "./state.ts";
import type { ClickAction, Failed, OpenBanner, PageState, RenameTarget } from "./state.ts";
import { TEXT, fill, withoutFinalPeriod } from "./wording.ts";

export type Answer = { readonly ok: true; readonly body: JsonObject } | Failed;
export type OpenResult = Answer | { readonly ok: false; readonly reason: "bad-address" };
export type TabOrder = { readonly kind: "go"; readonly url: string } | { readonly kind: "close" };

export function tabFor(answer: Answer): { readonly tab: TabOrder; readonly result: OpenResult } {
  if (!answer.ok) return { tab: { kind: "close" }, result: answer };
  const url = answer.body["url"];
  if (isLoopbackHttpUrl(url) || isLaheSiteUrl(url)) return { tab: { kind: "go", url }, result: answer };
  const queued = url === null || url === undefined;
  return { tab: { kind: "close" }, result: queued ? answer : { ok: false, reason: "bad-address" } };
}

function nonEmpty(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function nameOfReview(entry: LibraryReview | undefined, reviewId: string): string {
  return nonEmpty(entry?.review.display_name) ?? reviewId;
}

function requestAgent(library: Library, reviewId: string): string {
  return nonEmpty(library.byReview.get(reviewId)?.review.request?.by_name) ?? liveAgent(library.attached)?.name ?? "the agent";
}

function clearRow(state: PageState, reviewId: string): PageState {
  return {
    ...state,
    notes: withoutKey(state.notes, reviewId),
    panel: state.panel?.review === reviewId ? null : state.panel,
    dialog: state.dialog?.review === reviewId ? null : state.dialog
  };
}

function warn(state: PageState, reviewId: string, text: string, now: number): PageState {
  return withNote(state, reviewId, { text, tone: "warn" }, now);
}

function alreadyWaiting(state: PageState, reviewId: string, agent: string, now: number): PageState {
  return withNote(state, reviewId, { text: fill(TEXT.ALREADY_WAITING, { agent }), tone: "info", untilAnswered: true }, now);
}

function refused(state: PageState, library: Library, reviewId: string, action: ClickAction, failed: Failed, now: number): PageState {
  if (failed.reason === "no-answer" || failed.status === 401) return withFetch(state, failed);
  const code = (wanted: FailureCode): boolean => failed.code === wanted;
  if (code("PROTO_CONFIRM_NEEDED")) return withDialog(state, reviewId, action);
  if (code("PROTO_NO_AGENT")) return withPanel(state, reviewId, "no_agent");
  if (code("PROTO_REQUEST_PENDING")) return alreadyWaiting(state, reviewId, requestAgent(library, reviewId), now);
  if (code("PROTO_QUEUE_FULL")) return warn(state, reviewId, TEXT.QUEUE_FULL, now);
  return warn(state, reviewId, errorText(failed.message, failed.remedy), now);
}

export function beginOpen(state: PageState, library: Library, reviewId: string, sent: { readonly tab: boolean; readonly handoff: boolean }): PageState {
  const entry = library.byReview.get(reviewId);
  const agent = liveAgent(library.attached);
  const banner: OpenBanner | null =
    entry === undefined || !sent.tab
      ? null
      : { kind: "opening", review: reviewId, name: nameOfReview(entry, reviewId), agent: sent.handoff && agent !== null ? agent.name : null };
  return { ...clearRow(state, reviewId), opening: withMember(state.opening, reviewId, true), banner };
}

function openedBanner(library: Library, reviewId: string, handedTo: string | null, requestId: string | null): OpenBanner {
  const entry = library.byReview.get(reviewId);
  const name = nameOfReview(entry, reviewId);
  if (handedTo === null) return { kind: "opened", name };
  if (requestId !== null) return { kind: "asked", review: reviewId, name, agent: handedTo, requestId };
  const agent = liveAgent(library.attached);
  const watched = agent !== null && entry?.session.watching?.session === agent.session;
  return watched ? { kind: "watched", name, agent: handedTo } : { kind: "opened", name };
}

export function afterOpen(state: PageState, library: Library, reviewId: string, result: OpenResult, now: number): PageState {
  const opening = state.banner?.kind === "opening" && state.banner.review === reviewId ? state.banner : null;
  let next: PageState = { ...state, banner: null, opening: withMember(state.opening, reviewId, false) };
  if (!result.ok) {
    if (result.reason === "bad-address") return warn(next, reviewId, TEXT.URL_REFUSED, now);
    return refused(next, library, reviewId, "open", result, now);
  }
  const body = result.body;
  const heldBy: unknown = body["held_by"];
  const heldName = isJsonObject(heldBy) ? heldBy["name"] : null;
  if (typeof heldName === "string") next = withNote(next, reviewId, { text: fill(TEXT.OPENED_RAIL_HELD, { name: heldName }), tone: "info" }, now);
  const held = isJsonObject(heldBy);
  if (body["retired"] === true && !held) next = withNote(next, reviewId, { text: TEXT.OPENED_RETIRED, tone: "info" }, now);
  if (body["not_asked"] === "queue_full") return warn(next, reviewId, TEXT.OPENED_QUEUE_FULL, now);
  if (body["not_asked"] === "no_agent") return warn(next, reviewId, TEXT.OPENED_NO_AGENT, now);
  if (body["not_asked"] === "not_written") return warn(next, reviewId, TEXT.OPENED_NOT_WRITTEN, now);
  const url = nonEmpty(body["url"]);
  const requestId = nonEmpty(body["request_id"]);
  if (body["not_asked"] === "request_pending" && url !== null) {
    next = alreadyWaiting(next, reviewId, requestAgent(library, reviewId), now);
    return { ...next, banner: { kind: "opened", name: nameOfReview(library.byReview.get(reviewId), reviewId) } };
  }
  if (url === null) {
    if (requestId === null) return next;
    const agent = liveAgent(library.attached)?.name ?? "the agent";
    return withNote(next, reviewId, { text: fill(TEXT.WAITING, { agent }), tone: "info", waitsFor: "pickup", requestId }, now);
  }
  return { ...next, banner: openedBanner(library, reviewId, opening?.agent ?? null, requestId) };
}

export function popupBlocked(state: PageState, reviewId: string, now: number): PageState {
  return warn(state, reviewId, TEXT.POPUP_BLOCKED, now);
}

export function afterRequest(state: PageState, library: Library, reviewId: string, action: HandOver, answer: Answer, now: number): PageState {
  const next = clearRow(state, reviewId);
  if (!answer.ok) return refused(next, library, reviewId, action, answer, now);
  const agent = liveAgent(library.attached)?.name ?? "the agent";
  const body = answer.body;
  const requestId = nonEmpty(body["request_id"]);
  if (typeof body["launched"] === "boolean") {
    const said = nonEmpty(body["text"]) ?? TEXT.LAUNCHING;
    return withNote(next, reviewId, { text: said, tone: body["launched"] ? "ok" : "warn", requestId }, now);
  }
  if (body["request_id"] === null) return withNote(next, reviewId, { text: fill(TEXT.ALREADY_HAS, { agent }), tone: "ok" }, now);
  return withNote(next, reviewId, { text: fill(TEXT.WAITING, { agent }), tone: "info", waitsFor: action, requestId }, now);
}

export function beginStar(state: PageState, reviewId: string): PageState {
  return { ...state, starPending: withMember(state.starPending, reviewId, true) };
}

function whyNotSaved(failed: Failed): string {
  if (failed.reason === "no-answer") return TEXT.STAR_NOT_RUNNING;
  return withoutFinalPeriod(nonEmpty(failed.remedy) ?? nonEmpty(failed.message) ?? TEXT.UNKNOWN_ERROR);
}

export function afterStar(state: PageState, reviewId: string, starred: boolean, answer: Answer, now: number, nextList: number): PageState {
  const next: PageState = { ...state, starPending: withMember(state.starPending, reviewId, false) };
  if (answer.ok) {
    return { ...next, stars: withKey(next.stars, reviewId, { value: starred, untilList: nextList }), notes: withoutKey(next.notes, reviewId) };
  }
  if (answer.reason === "refused" && answer.status === 401) return withFetch(next, answer);
  return warn(next, reviewId, fill(TEXT.STAR_FAILED, { why: whyNotSaved(answer) }), now);
}

function cleanName(name: string): string | null {
  const trimmed = name.trim();
  return trimmed === "" ? null : trimmed;
}

function withoutRenameNote(state: PageState, target: RenameTarget): PageState {
  switch (target.kind) {
    case "session": {
      const renameNotes = withoutKey(withoutKey(state.renameNotes, target.session), target.session + ":earlier");
      return { ...state, renameNotes };
    }
    case "review": {
      const prefix = TEXT.RENAME_FAILED.slice(0, TEXT.RENAME_FAILED.indexOf("{"));
      const stale = state.notes.get(target.review)?.text.startsWith(prefix) === true;
      return stale ? { ...state, notes: withoutKey(state.notes, target.review) } : state;
    }
  }
}

export function beginRename(state: PageState, target: RenameTarget, name: string): PageState {
  const key = targetKey(target);
  const next = withoutRenameNote(state, target);
  const open = next.renaming !== null && targetKey(next.renaming) === key;
  return {
    ...next,
    renaming: open ? null : next.renaming,
    drafts: next.drafts.has(key) ? next.drafts : withKey(next.drafts, key, name),
    names: withKey(next.names, key, { value: cleanName(name), untilList: null })
  };
}

export function afterRename(state: PageState, target: RenameTarget, sent: string, answer: Answer, now: number, nextList: number): PageState {
  const key = targetKey(target);
  const pending = state.names.get(key);
  if (pending === undefined || pending.value !== cleanName(sent)) return state;
  if (answer.ok) {
    const value = Object.hasOwn(answer.body, "name") ? nonEmpty(answer.body["name"]) : pending.value;
    const editing = state.renaming !== null && targetKey(state.renaming) === key;
    const next = withoutRenameNote(state, target);
    return {
      ...next,
      notes: target.kind === "review" ? withoutKey(next.notes, target.review) : next.notes,
      names: withKey(next.names, key, { value, untilList: nextList }),
      drafts: editing ? next.drafts : withoutKey(next.drafts, key)
    };
  }
  const back: PageState = { ...state, names: withoutKey(state.names, key) };
  if (answer.reason === "refused" && answer.status === 401) return withFetch(back, answer);
  const said = fill(TEXT.RENAME_FAILED, { why: whyNotSaved(answer) });
  switch (target.kind) {
    case "review":
      return warn(back, target.review, said, now);
    case "session":
      return {
        ...back,
        renameNotes: withKey(back.renameNotes, target.card, said),
        folds: withKey(back.folds, target.card, true),
        searchFolds: withoutKey(back.searchFolds, target.card)
      };
  }
}
