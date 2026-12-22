/*
 * read-when: Changing what one row of the Library says or which of its buttons can be pressed.
 */

import type { ListedReview } from "../../contract/library-list.ts";
import { addressLink } from "./addresses.ts";
import type { AddressLink } from "./addresses.ts";
import { agentLabel, handoffFor, liveAgent } from "./agents.ts";
import type { LiveAgent } from "./agents.ts";
import { NOTICE } from "./library.ts";
import type { Library, LibraryReview } from "./library.ts";
import { isOpening, targetKey } from "./state.ts";
import type { PageState, PanelReason, RowNote, Tone } from "./state.ts";
import type { FormatTime } from "./times.ts";
import { TEXT, fill, plural, withoutFinalPeriod } from "./wording.ts";

export interface TonedText {
  readonly text: string;
  readonly tone: Tone;
}

export interface ButtonView {
  readonly enabled: boolean;
  readonly busy: boolean;
  readonly reason: string | null;
}

export interface NameView {
  readonly text: string;
  readonly original: string;
  readonly renamed: boolean;
  readonly editing: { readonly typed: string } | null;
}

export type BadgeKind = "watching" | "served" | "ended";

export interface RowView {
  readonly id: string;
  readonly name: NameView;
  readonly path: string;
  readonly pathTitle: string;
  readonly address: AddressLink | null;
  readonly lastText: string;
  readonly sessionText: string | null;
  readonly waitingText: string | null;
  readonly commentsText: string;
  readonly asOfText: string | null;
  readonly badges: readonly { readonly kind: BadgeKind; readonly text: string }[];
  readonly foldedText: string | null;
  readonly pagesToggle: { readonly text: string; readonly expanded: boolean } | null;
  readonly pages: readonly { readonly title: string; readonly path: string }[];
  readonly notices: readonly TonedText[];
  readonly note: (TonedText & { readonly busy: boolean; readonly copyHandoff: boolean }) | null;
  readonly offerHandoff: boolean;
  readonly star: { readonly on: boolean; readonly pending: boolean };
  readonly buttons: {
    readonly open: ButtonView;
    readonly pickup: ButtonView;
    readonly launch: ButtonView;
    readonly handTo: (ButtonView & { readonly expanded: boolean }) | null;
  };
  readonly panel: { readonly reason: PanelReason; readonly intro: string; readonly message: string | null; readonly copyStatus: string | null } | null;
}

export type RowPlace = { readonly kind: "card"; readonly sharedNotices: number } | { readonly kind: "missing" };

type NoteView = NonNullable<RowView["note"]> & { readonly waitsFor: RowNote["waitsFor"] };

const NOTICES: readonly (readonly [number, TonedText])[] = [
  [NOTICE.UNREADABLE, { text: TEXT.UNREADABLE, tone: "warn" }],
  [NOTICE.MISSING, { text: TEXT.MISSING, tone: "quiet" }],
  [NOTICE.WORKTREE, { text: TEXT.WORKTREE, tone: "info" }],
  [NOTICE.WORKTREE_READONLY, { text: TEXT.WORKTREE_READONLY, tone: "info" }],
  [NOTICE.MOVED, { text: TEXT.MOVED, tone: "info" }],
  [NOTICE.LEGACY_PICKUP, { text: TEXT.LEGACY_PICKUP, tone: "info" }],
  [NOTICE.NEEDS_AGENT, { text: TEXT.NEEDS_AGENT, tone: "warn" }],
  [NOTICE.DEV_SERVER, { text: TEXT.DEV_SERVER_NO_HANDOFF, tone: "quiet" }]
];

export function noticeTexts(bits: number): readonly TonedText[] {
  return NOTICES.filter(([bit]) => (bits & bit) !== 0).map(([, notice]) => notice);
}

function orNull(value: string | null): string | null {
  return value === "" ? null : value;
}

export function nameView(target: string, original: string, listed: string | null, state: PageState, editing: boolean): NameView {
  const kept = state.names.get(target);
  const given = orNull(kept === undefined ? listed : kept.value);
  const text = given ?? original;
  return {
    text,
    original,
    renamed: text !== original,
    editing: editing ? { typed: state.drafts.get(target) ?? text } : null
  };
}

function fromRequest(review: ListedReview, library: Library): NoteView | null {
  const request = review.request;
  if (request === null) return null;
  const attached = library.attached === null ? null : orNull(agentLabel(library.attached));
  const agent = orNull(request.by_name) ?? attached ?? "the agent";
  switch (request.state) {
    case "waiting":
      return { text: fill(TEXT.WAITING, { agent }), tone: "info", busy: true, copyHandoff: false, waitsFor: request.action };
    case "done":
      return { text: fill(TEXT.DONE, { agent, text: request.text ?? "" }), tone: "ok", busy: false, copyHandoff: false, waitsFor: null };
    case "refused": {
      const live = liveAgent(library.attached);
      if (live === null || live.name !== request.by_name) return null;
      return {
        text: fill(TEXT.REFUSED, { agent, text: withoutFinalPeriod(request.text ?? "") }),
        tone: "warn",
        busy: false,
        copyHandoff: request.action === "launch",
        waitsFor: null
      };
    }
    case "expired": {
      const launch = request.action === "launch";
      const why =
        request.reason === "attach_changed"
          ? TEXT.EXPIRED_ATTACH_CHANGED
          : request.reason === "monitor_dead"
            ? TEXT.EXPIRED_MONITOR_DEAD
            : TEXT.EXPIRED_TIMEOUT;
      return {
        text: (launch ? TEXT.EXPIRED_LAUNCH : TEXT.EXPIRED_PICKUP) + " " + fill(why, { agent }),
        tone: "warn",
        busy: false,
        copyHandoff: launch,
        waitsFor: null
      };
    }
  }
}

function caughtUp(local: RowNote, review: ListedReview): boolean {
  const request = review.request;
  if (request === null) return false;
  if (local.requestId !== null && request.id === local.requestId) return true;
  if (local.untilAnswered && request.state !== "waiting") return true;
  const changed = Date.parse(request.answered_at ?? request.at);
  return Number.isFinite(changed) && changed > local.at;
}

function noteFor(review: ListedReview, library: Library, state: PageState): NoteView | null {
  const local = state.notes.get(review.id);
  if (local === undefined || caughtUp(local, review)) return fromRequest(review, library);
  return { text: local.text, tone: local.tone, busy: local.waitsFor !== null, copyHandoff: false, waitsFor: local.waitsFor };
}

function fullPath(review: ListedReview): string {
  const folder = review.path_hint ?? "";
  const file = review.file ?? "";
  return folder !== "" && file !== "" ? folder.replace(/\/+$/, "") + "/" + file : folder;
}

function pagesOf(review: ListedReview): RowView["pages"] {
  return review.pages.map((page) => {
    const where = orNull(page.source) ?? (page.path ?? "").replace(/^\/\.lahe-source\/[^/]+\//, "");
    return { title: orNull(page.title) ?? where, path: where };
  });
}

function badgesOf(entry: LibraryReview, place: RowPlace): RowView["badges"] {
  const { review, session } = entry;
  const badges: { kind: BadgeKind; text: string }[] = [];
  if (review.retired) badges.push({ kind: "ended", text: TEXT.BADGE_RETIRED });
  if (review.ended) badges.push({ kind: "ended", text: TEXT.BADGE_ENDED });
  if (orNull(review.served_url) !== null) badges.push({ kind: "served", text: TEXT.BADGE_SERVED });
  const watching = session.watching;
  if (watching !== null && place.kind === "missing") {
    const badge = watching.state === "working" ? TEXT.BADGE_WORKING : TEXT.BADGE_LISTENING;
    badges.push({ kind: "watching", text: fill(badge, { agent: agentLabel(watching) }) });
  }
  return badges;
}

function buttonsOf(entry: LibraryReview, agent: LiveAgent | null, state: PageState, busyWith: RowNote["waitsFor"]): RowView["buttons"] {
  const { review, session } = entry;
  const missing = review.openable === "missing";
  const devServer = review.kind === "dev-server";
  const legacy = review.kind === "legacy";
  const handed = !missing && !devServer;
  const alreadyTheirs = agent !== null && session.watching?.session === agent.session;
  return {
    open: { enabled: !missing && !(review.openable === "via-agent" && agent === null), busy: isOpening(state, review.id), reason: null },
    pickup: { enabled: handed, busy: busyWith === "pickup", reason: null },
    launch: { enabled: handed && !legacy, busy: busyWith === "launch", reason: legacy ? TEXT.LAUNCH_NO_SESSION_LEGACY : null },
    handTo: alreadyTheirs
      ? null
      : {
          enabled: handed,
          busy: busyWith !== null,
          reason: devServer && !missing ? TEXT.DEV_SERVER_NO_HANDOFF : null,
          expanded: state.menu === review.id && handed
        }
  };
}

function panelOf(entry: LibraryReview, library: Library, state: PageState): RowView["panel"] {
  const panel = state.panel;
  if (panel?.review !== entry.review.id) return null;
  const legacy = entry.review.kind === "legacy";
  return {
    reason: panel.reason,
    intro: legacy ? TEXT.PANEL_NO_SESSION : panel.reason === "refused" ? TEXT.PANEL_REFUSED : TEXT.PANEL_NO_AGENT,
    message: legacy ? null : handoffFor(entry.session, library.stateDir),
    copyStatus: panel.copied === null ? null : panel.copied ? TEXT.COPIED : TEXT.COPY_FAILED
  };
}

export function rowView(entry: LibraryReview, library: Library, state: PageState, time: FormatTime, place: RowPlace): RowView {
  const review = entry.review;
  const agent = liveAgent(library.attached);
  const legacy = review.kind === "legacy";
  const note = noteFor(review, library, state);
  const key = targetKey({ kind: "review", review: review.id });
  const editing = state.renaming !== null && targetKey(state.renaming) === key;
  const original = orNull(review.display_name) ?? orNull(review.title) ?? review.id;
  const pagesOpen = state.pagesOpen.has(review.id);
  const pageCount = review.pages.length > 1 ? review.pages.length : 0;
  const folded = review.fold_kind === "document" ? TEXT.FOLDED_DOCUMENT : TEXT.FOLDED;
  return {
    id: review.id,
    name: nameView(key, original, review.custom_name, state, editing),
    path: orNull(review.project_path) ?? fullPath(review),
    pathTitle: fullPath(review),
    address: addressLink(review.address),
    lastText: "last " + time(review.last),
    sessionText: place.kind === "missing" ? fill(TEXT.SESSION_OF, { name: entry.cardTitle }) : null,
    waitingText: review.waiting > 0 ? String(review.waiting) + " waiting" : null,
    commentsText: plural(review.total, "comment", "comments"),
    asOfText: orNull(review.counts_as_of) !== null && review.counts_as_of !== review.last ? "counts as of " + time(review.counts_as_of) : null,
    badges: badgesOf(entry, place),
    foldedText: review.folded_from.length === 0 ? null : fill(folded, { n: review.folded_from.length + 1 }),
    pagesToggle: pageCount === 0 ? null : { text: fill(TEXT.PAGES, { n: pageCount }), expanded: pagesOpen },
    pages: pageCount > 0 && pagesOpen ? pagesOf(review) : [],
    notices: noticeTexts(place.kind === "card" ? entry.notices & ~place.sharedNotices : entry.notices),
    note: note === null ? null : { text: note.text, tone: note.tone, busy: note.busy, copyHandoff: note.copyHandoff && !legacy },
    offerHandoff: review.openable === "via-agent" && agent === null && !legacy,
    star: { on: state.stars.get(review.id)?.value ?? review.starred, pending: state.starPending.has(review.id) },
    buttons: buttonsOf(entry, agent, state, note?.busy === true ? note.waitsFor : null),
    panel: panelOf(entry, library, state)
  };
}
