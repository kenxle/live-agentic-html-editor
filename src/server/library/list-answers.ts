/*
 * read-when: Changing what the Library's page is sent when only some sessions changed, or when its list stays out of date.
 */

import crypto from "node:crypto";
import type { LibraryList, ListedReview, ListedSession } from "../../contract/library-list.ts";

export const GONE_KEPT = 1000;
export const SESSIONS_A_TURN = 50;
export const ROWS_A_TURN = 200;

const STAMP = /^([0-9a-f]{8})\.(\d{1,12})$/;

interface KeptRow {
  readonly review: ListedReview;
  readonly rev: number;
  readonly text: string;
}

interface KeptSession {
  readonly head: string;
  readonly headRev: number;
  readonly rowsRev: number;
  readonly rows: ReadonlyMap<string, KeptRow>;
  readonly goneRows: ReadonlyMap<string, number>;
}

export interface ListAnswers {
  answer(list: LibraryList, since: string | null): Promise<Buffer>;
}

export interface ListAnswersOptions {
  readonly nextTurn: () => Promise<void>;
  readonly epoch?: string | undefined;
}

function headOf(session: ListedSession): string {
  const { id, name, projects, watching, away, last } = session;
  const { name_from_page: fromPage, custom_name: customName } = session;
  return JSON.stringify({ id, name, name_from_page: fromPage, custom_name: customName, projects, watching, away, last }).slice(0, -1);
}

function topOf(list: LibraryList): string {
  const { attached, notice, state_dir: stateDir, launch } = list;
  return JSON.stringify({ attached, notice, state_dir: stateDir, launch }).slice(0, -1);
}

function newer(from: ReadonlyMap<string, number>, since: number): string[] {
  return [...from].filter(([, rev]) => rev > since).map(([id]) => id);
}

export function createListAnswers(options: ListAnswersOptions): ListAnswers {
  const epoch = options.epoch ?? crypto.randomBytes(4).toString("hex");
  let kept = new Map<string, KeptSession>();
  let top = "";
  let rev = 0;
  let oldest = 0;
  let last: Promise<void> = Promise.resolve();
  const gone = new Map<string, number>();

  function sinceOf(asked: string | null): number | null {
    const found = asked === null ? null : STAMP.exec(asked);
    if (found === null || found[1] !== epoch) return null;
    const number = Number(found[2]);
    return number >= oldest && number <= rev ? number : null;
  }

  function sessionNow(session: ListedSession, next: number): KeptSession {
    const before = kept.get(session.id);
    const head = headOf(session);
    const rows = new Map<string, KeptRow>();
    const goneRows = new Map(before?.goneRows);
    let moved = before === undefined;
    for (const review of session.reviews) {
      const held = before?.rows.get(review.id);
      if (held?.review === review) {
        rows.set(review.id, held);
        continue;
      }
      const text = JSON.stringify(review);
      const same = held !== undefined && held.text === text;
      rows.set(review.id, { review, rev: same ? held.rev : next, text });
      goneRows.delete(review.id);
      if (!same) moved = true;
    }
    for (const id of before?.rows.keys() ?? []) {
      if (rows.has(id)) continue;
      goneRows.set(id, next);
      moved = true;
    }
    return {
      head,
      headRev: before?.head === head ? before.headRev : next,
      rowsRev: moved ? next : (before?.rowsRev ?? next),
      rows,
      goneRows
    };
  }

  async function take(list: LibraryList): Promise<void> {
    const next = rev + 1;
    const now = new Map<string, KeptSession>();
    let moved = false;
    let rows = 0;
    for (const [index, session] of list.sessions.entries()) {
      const latest = sessionNow(session, next);
      if (latest.headRev === next || latest.rowsRev === next) moved = true;
      now.set(session.id, latest);
      rows += session.reviews.length;
      if (rows >= ROWS_A_TURN || (index + 1) % SESSIONS_A_TURN === 0) {
        rows = 0;
        await options.nextTurn();
      }
    }
    for (const id of kept.keys()) {
      if (now.has(id)) continue;
      gone.set(id, next);
      moved = true;
    }
    const topNow = topOf(list);
    if (topNow !== top) {
      top = topNow;
      moved = true;
    }
    kept = now;
    if (moved) rev = next;
    if (gone.size > GONE_KEPT) {
      oldest = rev;
      gone.clear();
    }
  }

  async function whole(): Promise<Buffer> {
    const pieces = [Buffer.from(top + ',"stamp":' + JSON.stringify(epoch + "." + String(rev)) + ',"sessions":[', "utf8")];
    let rows = 0;
    let comma = "";
    for (const session of kept.values()) {
      const reviews = [...session.rows.values()].map((row) => row.text).join(",");
      pieces.push(Buffer.from(comma + session.head + ',"reviews":[' + reviews + "]}", "utf8"));
      comma = ",";
      rows += session.rows.size;
      if (rows >= ROWS_A_TURN) {
        rows = 0;
        await options.nextTurn();
      }
    }
    pieces.push(Buffer.from("]}", "utf8"));
    return Buffer.concat(pieces);
  }

  function changes(since: number, asked: string): string {
    const sessions = [...kept.values()]
      .filter((session) => session.headRev > since || session.rowsRev > since)
      .map(
        (session) =>
          session.head +
          ',"reviews":[' +
          [...session.rows.values()]
            .filter((row) => row.rev > since)
            .map((row) => row.text)
            .join(",") +
          '],"gone_reviews":' +
          JSON.stringify(newer(session.goneRows, since)) +
          "}"
      );
    return (
      top +
      ',"stamp":' +
      JSON.stringify(epoch + "." + String(rev)) +
      ',"since":' +
      JSON.stringify(asked) +
      ',"sessions":[' +
      sessions.join(",") +
      '],"gone":' +
      JSON.stringify(newer(gone, since)) +
      "}"
    );
  }

  async function answered(list: LibraryList, since: string | null): Promise<Buffer> {
    await take(list);
    const from = sinceOf(since);
    return from === null || since === null ? whole() : Buffer.from(changes(from, since), "utf8");
  }

  return {
    answer(list, since) {
      const mine = last.then(() => answered(list, since));
      last = mine.then(
        () => undefined,
        () => undefined
      );
      return mine;
    }
  };
}
