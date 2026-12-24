/*
 * read-when: Changing what lahe session list knows of a session, or how much it reads to say it.
 */

import fs from "node:fs";
import { AGENT_LIVENESS } from "../../contract/agent-liveness.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import type { ReviewJson } from "../../domain/review-shape.ts";
import { createStore, LEGACY_ID } from "../../server/sessions/agent-sessions.ts";
import { handoffRev } from "../../server/sessions/liveness.ts";
import type { Liveness } from "../../server/sessions/liveness.ts";
import { cleanName } from "../../server/sessions/session-names.ts";
import { createEventLog } from "../../server/store/event-log.ts";
import { findJson } from "../../server/store/found-file.ts";
import { project } from "../../server/store/review-projection.ts";
import { eventsPath, reviewJsonPath } from "../../server/store/state-dir.ts";
import { itemsOf, lastItemAt, openItems } from "../status/open-items.ts";
import { ago } from "../status/status-text.ts";
import { createReviewIndex, reviewsOnDisk } from "../status/which-reviews.ts";

export interface SessionRow {
  readonly id: string;
  readonly name: string | null;
  readonly open: boolean;
  readonly closed_at: string | null;
  readonly handoff_rev: number;
  readonly reviews: number;
  readonly unanswered_ready: number;
  readonly liveness: Liveness;
  readonly last_activity_at: string | null;
}

interface Work {
  readonly unanswered: number;
  readonly oldestUnansweredAt: string | null;
  readonly lastItemAt: string | null;
}

const NO_WORK: Work = { unanswered: 0, oldestUnansweredAt: null, lastItemAt: null };

function isProjection(value: JsonObject): value is JsonObject & ReviewJson {
  return Array.isArray(value["pages"]) && isJsonObject(value["review"]);
}

function writtenProjection(dir: string, id: string): ReviewJson | null {
  try {
    const written = fs.statSync(reviewJsonPath(dir, id)).mtimeMs;
    const logged = fs.statSync(eventsPath(dir, id), { throwIfNoEntry: false })?.mtimeMs ?? 0;
    if (logged > written) return null;
    const found = findJson(reviewJsonPath(dir, id));
    return found.state === "read" && isProjection(found.value) ? found.value : null;
  } catch {
    return null;
  }
}

function reviewWork(dir: string, id: string, log: ReturnType<typeof createEventLog>): Work {
  let projection = writtenProjection(dir, id);
  if (projection === null) {
    try {
      const events = log.read(id);
      if (events.length === 0) return NO_WORK;
      projection = project(id, events);
    } catch {
      return NO_WORK;
    }
  }
  const open = openItems({ projection, answeredWaiting: new Set() });
  return {
    unanswered: open.length,
    oldestUnansweredAt: earliest(
      open.map((item) => item.waiting_since || item.reviewer_last_changed_at || item.card_first_created_at)
    ),
    lastItemAt: lastItemAt(itemsOf(projection))
  };
}

function textsOf(values: readonly (string | null | undefined)[]): string[] {
  return values.filter((value) => typeof value === "string").filter((value) => value !== "").sort();
}

function earliest(values: readonly (string | null | undefined)[]): string | null {
  return textsOf(values)[0] ?? null;
}

function newest(values: readonly (string | null | undefined)[]): string | null {
  return textsOf(values).at(-1) ?? null;
}

export function sessionRows(options: { readonly dir: string; readonly nowMs: number }): readonly SessionRow[] {
  const { dir, nowMs } = options;
  const store = createStore({ dir });
  const index = createReviewIndex(dir);
  const owners = new Map<string, string[]>();
  for (const id of reviewsOnDisk(dir)) {
    const owner = index.ownerOf(id) ?? LEGACY_ID;
    const owned = owners.get(owner);
    if (owned === undefined) owners.set(owner, [id]);
    else owned.push(id);
  }
  const log = createEventLog({ dir });
  const rows = store.list().map((session): SessionRow => {
    const owned = owners.get(session.id) ?? [];
    const work = owned.map((id) => reviewWork(dir, id, log));
    const unanswered = work.reduce((sum, one) => sum + one.unanswered, 0);
    const liveness = store.liveness(session.id, {
      unanswered,
      oldestUnansweredAt: earliest(work.map((one) => one.oldestUnansweredAt)),
      nowMs
    });
    return {
      id: session.id,
      name: cleanName(session.name),
      open: !session.closed_at,
      closed_at: session.closed_at || null,
      handoff_rev: handoffRev(session),
      reviews: owned.length,
      unanswered_ready: unanswered,
      liveness,
      last_activity_at: newest([
        session.created_at,
        session.taken_over_at,
        session.closed_at,
        liveness[AGENT_LIVENESS.FIELD.ACTIVITY_AT],
        liveness[AGENT_LIVENESS.FIELD.MONITOR_AT],
        ...work.map((one) => one.lastItemAt)
      ])
    };
  });
  return rows.sort((a, b) => {
    if (a.open !== b.open) return a.open ? -1 : 1;
    const left = a.last_activity_at ?? "";
    const right = b.last_activity_at ?? "";
    if (left !== right) return left < right ? 1 : -1;
    return a.id.localeCompare(b.id);
  });
}

export function watcherText(row: Pick<SessionRow, "liveness">, nowMs: number): string {
  const listening = row.liveness[AGENT_LIVENESS.FIELD.LISTENING];
  const word = listening === true ? "listening" : listening === false ? "no watcher" : "watcher unknown";
  const replied = ago(row.liveness[AGENT_LIVENESS.FIELD.LAST_REPLY_AT], nowMs);
  return replied === null ? word : word + ", replied " + replied;
}

export function rowLine(row: SessionRow, nowMs: number): string {
  return (
    row.id +
    (row.name === null ? "" : "  " + JSON.stringify(row.name)) +
    "  " + (row.open ? "open" : "closed " + String(row.closed_at)) +
    "  handoff " + String(row.handoff_rev) +
    "  reviews " + String(row.reviews) +
    "  unanswered " + String(row.unanswered_ready) +
    "  " + watcherText(row, nowMs)
  );
}
