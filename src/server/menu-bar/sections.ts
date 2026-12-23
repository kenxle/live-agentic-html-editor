/*
 * read-when: Changing a section of the menu bar's menu: what is in it, its order or its limit.
 */

import path from "node:path";
import type { ConnectedSession, MenuRow, MenuSections } from "../../contract/menu-summary.ts";
import type { LibraryRow, SessionNow, SummaryPart } from "../library/listed-parts.ts";
import { MENU_PATH_HINT_MAX, MENU_TITLE_MAX, menuText } from "./menu-text.ts";

export const LIST_MAX = 8;

export interface MenuRowFacts {
  readonly review: string;
  readonly ids: readonly string[];
  readonly sessionId: string;
  readonly row: LibraryRow<SummaryPart>;
  readonly lastMs: number;
  readonly waiting: number;
  readonly unread: number;
  readonly questions: number;
  readonly newestMs: number | null;
}

export type Windows = ReadonlyMap<string, { readonly focused: boolean }>;

export function factsOf(row: LibraryRow<SummaryPart>): MenuRowFacts {
  const lead = row.lead.info;
  let waiting = 0;
  let unread = 0;
  let questions = 0;
  let newestMs: number | null = null;
  for (const part of row.parts) {
    waiting += part.info.summary.waiting;
    if (part.info.summary.ended || part.openable === "missing" || part.kind === "worktree") continue;
    unread += part.unread.count;
    questions += part.unread.questions;
    const atMs = part.unread.newest_at === null ? null : Date.parse(part.unread.newest_at);
    if (atMs !== null && (newestMs === null || atMs > newestMs)) newestMs = atMs;
  }
  const ids = row.parts.map((part) => part.info.id);
  return { review: lead.id, ids, sessionId: lead.sessionId, row, lastMs: lead.lastMs, waiting, unread, questions, newestMs };
}

const iso = (ms: number): string => new Date(ms).toISOString();

function newestFirst(a: MenuRowFacts, b: MenuRowFacts): number {
  if (a.lastMs !== b.lastMs) return b.lastMs - a.lastMs;
  return a.review < b.review ? 1 : -1;
}

function capped<T>(list: readonly T[]): { readonly items: readonly T[]; readonly more: number } {
  return { items: list.slice(0, LIST_MAX), more: Math.max(0, list.length - LIST_MAX) };
}

function baseNameOf(row: LibraryRow<SummaryPart>): string | null {
  const own = row.folder ?? row.lead.info.docPath;
  return own === null ? null : menuText(path.basename(own), MENU_TITLE_MAX);
}

function shown(facts: MenuRowFacts): MenuRow {
  const { row, review } = facts;
  const base = baseNameOf(row);
  const home = row.docHint?.startsWith("~") === true ? menuText(row.docHint, MENU_PATH_HINT_MAX) : null;
  return {
    review,
    title: menuText(row.customName ?? row.displayName, MENU_TITLE_MAX) ?? base ?? review,
    path_hint: home ?? base ?? ""
  };
}

function windowOf(facts: MenuRowFacts, windows: Windows): { readonly open: boolean; readonly focused: boolean } {
  const held = facts.ids.flatMap((id) => windows.get(id) ?? []);
  return { open: held.length > 0, focused: held.some((one) => one.focused) };
}

function waitingOnYou(rows: readonly MenuRowFacts[], windows: Windows): MenuSections["waiting_on_you"] {
  const waiting = rows.flatMap((facts) =>
    facts.unread > 0 && facts.newestMs !== null ? [{ facts, newestMs: facts.newestMs, open: windowOf(facts, windows).open }] : []
  );
  waiting.sort((a, b) => Number(b.open) - Number(a.open) || b.newestMs - a.newestMs || newestFirst(a.facts, b.facts));
  const documents = waiting.map(({ facts, newestMs, open }) => ({
    ...shown(facts),
    open,
    questions: facts.questions,
    unread: facts.unread,
    newest_at: iso(newestMs)
  }));
  return { count: documents.length, documents };
}

function sessionsSection(
  rows: readonly MenuRowFacts[],
  sessions: Iterable<SessionNow>,
  sessionNames: Readonly<Partial<Record<string, string>>>,
  nowMs: number
): MenuSections["sessions"] {
  const newest = new Map<string, MenuRowFacts>();
  for (const facts of rows) if (!newest.has(facts.sessionId)) newest.set(facts.sessionId, facts);
  const open = [...sessions].filter((session) => !session.closed);
  const connected = open.flatMap((session): ConnectedSession[] => {
    const watching = session.watching;
    if (watching === null) return [];
    const row = newest.get(session.id);
    const renamed = Object.hasOwn(sessionNames, session.id) ? sessionNames[session.id] : null;
    return [
      {
        session: session.id,
        name:
          menuText(renamed, MENU_TITLE_MAX) ??
          (row === undefined ? null : shown(row).title) ??
          menuText(session.name, MENU_TITLE_MAX) ??
          session.id,
        presence: watching.state,
        last_heard_at: watching.last_active ?? session.started_at ?? iso(nowMs),
        review: row?.review ?? null
      }
    ];
  });
  connected.sort(
    (a, b) => (Date.parse(b.last_heard_at) || 0) - (Date.parse(a.last_heard_at) || 0) || (a.session < b.session ? -1 : 1)
  );
  const { items, more } = capped(connected);
  return { open: open.length, connected: { count: connected.length, more, items } };
}

export function sectionsOf(
  rows: readonly MenuRowFacts[],
  windows: Windows,
  sessions: Iterable<SessionNow>,
  sessionNames: Readonly<Partial<Record<string, string>>>,
  nowMs: number
): MenuSections {
  const newest = [...rows].sort(newestFirst);
  let total = 0;
  const onAgents = newest.filter((facts) => {
    total += facts.waiting;
    return facts.waiting > 0;
  });
  const agents = capped(onAgents);
  const openRows = newest.filter((facts) => windowOf(facts, windows).open);
  const open = capped(openRows);
  const recent = capped(newest);
  return {
    waiting_on_you: waitingOnYou(newest, windows),
    waiting_on_agents: {
      count: total,
      more: agents.more,
      documents: agents.items.map((facts) => ({ ...shown(facts), waiting: facts.waiting }))
    },
    open_documents: {
      count: openRows.length,
      more: open.more,
      items: open.items.map((facts) => ({ ...shown(facts), focused: windowOf(facts, windows).focused }))
    },
    sessions: sessionsSection(newest, sessions, sessionNames, nowMs),
    recent: { more: recent.more, items: recent.items.map((facts) => ({ ...shown(facts), last: iso(facts.lastMs) })) }
  };
}
