/*
 * read-when: Changing how the Library's list is built, or when it is slow, empty or out of order.
 */

import { isDeepStrictEqual } from "node:util";
import type { AttachedAgent, LibraryList, ListedRequest, ListedReview, ListedSession } from "../../contract/library-list.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { FoldedRows, LibraryRow, PlacedReview, SessionRows } from "./listed-parts.ts";
import { foldRows } from "./fold-rows.ts";
import { NEAR_REVIEWS, TURN_MS } from "./placed-reviews.ts";
import type { PlacedReviews } from "./placed-reviews.ts";
import type { Projects } from "./projects.ts";
import type { RequestQueue } from "./requests.ts";
import { rowAnswer } from "./row-answer.ts";
import type { SessionsSeen } from "./sessions-seen.ts";
import type { CatalogRead } from "./store.ts";

export type ListedReviews = Omit<LibraryList, "state_dir" | "launch">;

export interface Catalog {
  list(nowMs: number): Promise<ListedReviews>;
}

export interface CatalogOptions {
  readonly placed: PlacedReviews;
  readonly sessions: SessionsSeen;
  readonly projects: Projects;
  readonly names: () => CatalogRead;
  readonly queue: Pick<RequestQueue, "requestsAt" | "readAttached">;
}

interface Answered {
  readonly row: LibraryRow;
  readonly request: ListedRequest | null;
  readonly answer: ListedReview;
}

const LEGACY = "legacy";
const TURN_ROWS = 200;

function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function sameRow(a: LibraryRow, b: LibraryRow): boolean {
  return (
    a.parts.length === b.parts.length &&
    a.parts.every((part, i) => part === b.parts[i]) &&
    a.starred === b.starred &&
    a.customName === b.customName &&
    a.foldKind === b.foldKind &&
    a.folder === b.folder &&
    a.title === b.title &&
    a.displayName === b.displayName
  );
}

function newestFirst(a: ListedReview, b: ListedReview): number {
  const x = a.last ?? "";
  const y = b.last ?? "";
  if (x !== y) return x < y ? 1 : -1;
  return a.id < b.id ? 1 : -1;
}

export function createCatalog(options: CatalogOptions): Catalog {
  const { placed, sessions, projects, names, queue } = options;
  let answered = new Map<string, Answered>();
  let parts: ReadonlyMap<string, PlacedReview> = new Map();
  let running: Promise<ListedReviews> | null = null;
  let next: Promise<ListedReviews> | null = null;

  function near(stars: Readonly<Record<string, unknown>>): string[] {
    const first = (part: PlacedReview): number => (part.info.summary.waiting > 0 || Object.hasOwn(stars, part.info.id) ? 1 : 0);
    return [...parts.values()]
      .sort((a, b) => first(b) - first(a) || b.info.lastMs - a.info.lastMs)
      .slice(0, NEAR_REVIEWS)
      .map((part) => part.info.id);
  }

  async function looked(ids: readonly string[]): Promise<ReadonlyMap<string, PlacedReview>> {
    const steps = placed.look(ids);
    let step = await steps.next();
    while (step.done !== true) step = await steps.next();
    return step.value;
  }

  function attachedAt(nowMs: number): AttachedAgent | null {
    const attached = queue.readAttached(nowMs);
    if (attached === null || !isSafeId(attached.session) || attached.session === LEGACY) return null;
    sessions.look([attached.session]);
    return {
      session: attached.session,
      name: sessions.factsOf(attached.session).name,
      watching: attached.watching,
      closed: attached.closed
    };
  }

  function sessionAnswer(session: SessionRows, reviews: ListedReview[], nowMs: number): ListedSession {
    reviews.sort(newestFirst);
    const facts = sessions.factsOf(session.id);
    const agent = sessions.agentOn(session.id, nowMs);
    const projectsSeen = new Set<string>();
    for (const review of reviews) if (review.project !== null) projectsSeen.add(review.project);
    return {
      id: session.id,
      name: session.state === "ok" ? facts.name : null,
      name_from_page: session.state === "ok" && facts.nameFromPage,
      custom_name: session.customName || null,
      projects: [...projectsSeen].sort(),
      watching: agent.state === "watching" ? agent.agent : null,
      away: agent.state === "away" ? agent.agent : null,
      last: reviews[0]?.last ?? null,
      reviews
    };
  }

  async function answers(folded: FoldedRows, nowMs: number): Promise<ListedSession[]> {
    const requests = queue.requestsAt(nowMs);
    const kept = new Map<string, Answered>();
    const out: ListedSession[] = [];
    let turnAt = performance.now();
    let built = 0;
    for (const session of folded.sessions) {
      const reviews: ListedReview[] = [];
      for (const row of session.rows) {
        const id = row.lead.info.id;
        const request = requests(id);
        const before = answered.get(id);
        const same = before !== undefined && sameRow(before.row, row) && isDeepStrictEqual(before.request, request);
        const answer = same ? before.answer : rowAnswer(row, request, projects);
        built += 1;
        kept.set(id, { row, request, answer });
        reviews.push(answer);
        if (built < TURN_ROWS && performance.now() - turnAt < TURN_MS) continue;
        await nextTurn();
        turnAt = performance.now();
        built = 0;
      }
      out.push(sessionAnswer(session, reviews, nowMs));
    }
    answered = kept;
    return out;
  }

  async function build(nowMs: number): Promise<ListedReviews> {
    projects.forget();
    const catalog = names();
    parts = await looked(near(catalog.ok ? catalog.data.stars : {}));
    await nextTurn();
    const folded = foldRows(parts.values(), names(), projects, (id) => sessions.factsOf(id).state);
    const listed = await answers(folded, nowMs);
    listed.sort((a, b) => {
      const x = a.last ?? "";
      const y = b.last ?? "";
      if (x !== y) return x < y ? 1 : -1;
      return a.id < b.id ? -1 : 1;
    });
    return { attached: attachedAt(nowMs), notice: folded.notice, sessions: listed };
  }

  function start(nowMs: number): Promise<ListedReviews> {
    next = null;
    const mine = build(nowMs);
    running = mine;
    const done = (): void => {
      if (running === mine) running = null;
    };
    mine.then(done, done);
    return mine;
  }

  return {
    list(nowMs) {
      if (next !== null) return next;
      if (running !== null) {
        const again = (): Promise<ListedReviews> => start(nowMs);
        next = running.then(again, again);
        return next;
      }
      return start(nowMs);
    }
  };
}
