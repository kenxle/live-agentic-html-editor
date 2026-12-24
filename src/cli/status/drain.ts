/*
 * read-when: Changing what waits for an agent session, for the drain an agent runs and for the monitor that wakes it.
 */

import fs from "node:fs";
import { DEFAULT_HOST } from "../../contract/server-address.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { createReader } from "../../server/library/reader.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import { silence } from "../server/find-server.ts";
import type { Patience } from "../server/ask-server.ts";
import { drainLine } from "./drain-line.ts";
import { endedReport } from "./ended-ledger.ts";
import type { Ended, Reader } from "./ended-ledger.ts";
import { DeliveredUnreadable, requestReport } from "./library-requests.ts";
import type { Describe, RequestEntry, RequestReport } from "./library-requests.ts";
import { itemsOf, lastItemAt, openItems } from "./open-items.ts";
import type { PlacedItem } from "./open-items.ts";
import { createReviewReader } from "./read-reviews.ts";
import type { ReviewRead } from "./read-reviews.ts";
import { configuredPagesPort, servedAt, sitePages } from "./served-at.ts";
import type { ServedAt } from "./served-at.ts";
import { serviceFile, servicePort } from "./service-list.ts";
import { createReviewIndex, whichReviews } from "./which-reviews.ts";
import type { OwnedReviews, ReviewIndex, Which } from "./which-reviews.ts";

export interface SeenFile {
  readonly path: string;
  readonly keys: ReadonlySet<string>;
}

export interface Unread {
  readonly review: string;
  readonly why: string;
}

export interface Drained {
  readonly reviews: number;
  readonly read: number;
  readonly items: readonly { readonly key: string; readonly line: JsonObject }[];
  readonly ended: readonly Ended[];
  readonly requests: readonly RequestEntry[];
  readonly answerer: ReadonlyMap<string, string>;
  readonly unread: readonly Unread[];
  readonly silent: string | null;
  readonly requestsFailed: string | null;
  readonly summary: JsonObject;
  commit(): void;
}

export interface DrainOptions {
  readonly dir: string;
  readonly session: string | null;
  readonly handoffRev: number;
  readonly reader: Reader | null;
  readonly nowMs: number;
  readonly owned: OwnedReviews;
  readonly index?: ReviewIndex | undefined;
  readonly review?: string | null | undefined;
  readonly chosen?: Extract<Which, { readonly state: "some" }> | undefined;
  readonly agentWords?: boolean | undefined;
  readonly seen?: SeenFile | null | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly patience?: Patience | undefined;
  readonly describe?: Describe | undefined;
}

export interface ReviewLook {
  readonly read: ReviewRead;
  readonly items: readonly PlacedItem[];
  readonly open: readonly PlacedItem[];
  readonly endedAt: string | null;
  readonly liveness: Liveness;
}

export interface Liveness {
  readonly helper_up: boolean;
  readonly page_last_seen_at: string | null;
  readonly last_heal_at: string | null;
  readonly last_item_at: string | null;
  readonly drafts: number;
  readonly served_via: ServedAt | null;
  readonly only_recorded_pages: boolean;
}

export function printedPort(file: JsonObject | null): number {
  const pages = file?.["pages"];
  if (isJsonObject(pages)) {
    for (const port of [pages["printed_port"], pages["port"]]) {
      if (typeof port === "number" && Number.isInteger(port)) return port;
    }
  }
  return configuredPagesPort();
}

export function lookAtReview(
  read: ReviewRead,
  index: Pick<ReviewIndex, "metaOf">,
  addressed: ((meta: JsonObject, owner: string) => ServedAt | null) | null,
  addressWhen: "always" | "with-work"
): ReviewLook {
  const items = itemsOf(read.projection);
  const open = openItems(read);
  const meta = index.metaOf(read.id);
  return {
    read,
    items,
    open,
    endedAt: read.projection.review.ended_at || null,
    liveness: {
      helper_up: read.server !== null,
      page_last_seen_at: read.server?.pageLastSeenAt ?? null,
      last_heal_at: read.server?.lastHealAt ?? null,
      last_item_at: lastItemAt(items),
      drafts: read.drafts,
      served_via:
        addressed === null || meta === null || (addressWhen === "with-work" && open.length === 0)
          ? null
          : addressed(meta, read.owner),
      only_recorded_pages: meta?.["only_recorded_pages"] === true
    }
  };
}

export function addresses(dir: string, file: JsonObject | null): (meta: JsonObject, owner: string) => ServedAt | null {
  let pages: ReturnType<typeof sitePages> | null = null;
  return (meta, owner) => {
    pages ??= sitePages(dir, printedPort(file));
    return servedAt(meta, owner, pages);
  };
}

export function silentLine(port: number | null, why: string): string {
  return silence(port ?? 0, why) + ", so this was read from the disk. A reply it has not taken in yet can still be listed as waiting.";
}

export function unreadLine(one: Unread): string {
  return (
    "lahe status: review " + one.review + " could not be read just now (" + one.why +
    "), so what waits in it is not listed. Run this again\n"
  );
}

export function requestsFor(
  options: Pick<DrainOptions, "dir" | "session" | "handoffRev" | "reader" | "nowMs" | "describe">,
  index: Pick<ReviewIndex, "idsOf">
): RequestReport & { readonly failed: string | null; readonly refused: string | null } {
  const { dir, session, nowMs } = options;
  const none = { entries: [], answerer: new Map<string, string>(), commit: () => undefined };
  const onlyNew = options.reader === "monitor" && session !== null ? { handoffRev: options.handoffRev } : null;
  try {
    const report = requestReport({
      dir,
      session,
      nowMs,
      onlyNew,
      describe: options.describe,
      ownedBy: (other) => index.idsOf(other),
      reader: () => createReader({ dir, pages: sitePages(dir, printedPort(serviceFile(dir))) })
    });
    return { ...report, failed: null, refused: null };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    const ledger = error instanceof DeliveredUnreadable;
    return { ...none, failed: ledger ? null : why, refused: ledger ? why : null };
  }
}

function takenOverAt(dir: string): (session: string) => string | null {
  const store = createStore({ dir });
  const held = new Map<string, string | null>();
  return (session) => {
    let at = held.get(session);
    if (at === undefined) {
      try {
        const record = store.read(session);
        at = record !== null && "taken_over_at" in record ? (record.taken_over_at ?? null) : null;
      } catch {
        at = null;
      }
      held.set(session, at);
    }
    return at;
  };
}

function appendSeen(file: string, keys: readonly string[]): void {
  try {
    fs.appendFileSync(file, keys.join("\n") + "\n");
  } catch (error) {
    throw new Error(
      "printed " + String(keys.length) + " new item(s) but could NOT record them in --seen-file " + file + ": " +
        (error instanceof Error ? error.message : String(error)) +
        "\nThe next run will print them again rather than lose them.",
      { cause: error }
    );
  }
}

export async function drain(options: DrainOptions): Promise<Drained> {
  const { dir, session, reader: mark } = options;
  const index = options.index ?? createReviewIndex(dir);
  const file = serviceFile(dir);
  const port = servicePort(file);
  const requests = requestsFor(options, index);
  if (requests.refused !== null) throw new Error(requests.refused);
  const review = options.review ?? null;
  const chosen = options.chosen ?? (await whichReviews({ session, review }, { dir, owned: options.owned }));
  if (chosen.state === "refused") throw new Error(chosen.why);
  const reader = createReviewReader({
    dir,
    port,
    once: session === null && review === null,
    owned: index,
    fetch: options.fetch,
    patience: options.patience
  });
  const reads = await reader.read(chosen.ids);
  const addressed = addresses(dir, file);
  const overAt = takenOverAt(dir);
  const seen = options.seen ?? null;
  const fresh: string[] = [];
  const isNew = (key: string): boolean => {
    if (seen === null) return true;
    const full = String(session) + " " + key;
    if (seen.keys.has(full)) return false;
    fresh.push(full);
    return true;
  };

  const items: { key: string; line: JsonObject }[] = [];
  const ended: Ended[] = [];
  const liveness = new Map<string, Liveness>();
  let unanswered = 0;
  let readCount = 0;
  const unread: Unread[] = chosen.unread.map((one) => ({ review: one.id, why: one.why }));
  for (const read of reads) {
    if (read.state === "unreadable") unread.push({ review: read.id, why: read.why });
    if (read.state !== "read") continue;
    readCount += 1;
    const look = lookAtReview(read, index, mark === "monitor" ? null : addressed, "with-work");
    unanswered += look.open.length;
    if (look.endedAt !== null) {
      ended.push({ review: read.id, agent_session_id: read.owner, ended_at: look.endedAt, unanswered_kept: look.open.length });
    }
    liveness.set(read.id, look.liveness);
    const since = overAt(read.owner);
    for (const item of look.open) {
      if (!isNew(read.id + " " + item.id + " " + String(item.rev))) continue;
      const line = drainLine(read.id, item, { drain: options.agentWords !== true, takenOverAt: since });
      items.push({ key: read.id + "/" + item.id + "/" + String(item.rev), line });
    }
  }

  const unsaid = ended.filter((entry) => isNew(entry.review + " ended"));
  const report =
    session !== null && mark !== null
      ? endedReport(dir, session, options.handoffRev, unsaid, mark)
      : { tell: unsaid, commit: () => undefined };

  const printed = new Map<string, Liveness>();
  for (const { line } of items) {
    const id = String(line["review"]);
    const one = liveness.get(id);
    if (one !== undefined) printed.set(id, one);
  }
  const empty = chosen.ids.length === 0;
  const summary: JsonObject = empty
    ? { reviews: 0, unanswered_ready: 0, catalog_requests: requests.entries, state_dir: dir }
    : {
        reviews: chosen.ids.length,
        unanswered_ready: unanswered,
        ended_reviews: report.tell,
        catalog_requests: requests.entries,
        liveness: printed.size > 0 ? Object.fromEntries(printed) : undefined,
        new_since_seen_file: seen === null ? undefined : items.length,
        helper: port === null ? null : "http://" + DEFAULT_HOST + ":" + String(port),
        agent_session_id: session,
        state_dir: dir
      };

  const why = reader.silentWhy();
  return {
    reviews: chosen.ids.length,
    read: readCount,
    items,
    ended: report.tell,
    requests: requests.entries,
    answerer: requests.answerer,
    unread,
    silent: why === null ? null : silentLine(port, why),
    requestsFailed: requests.failed,
    summary,
    commit() {
      requests.commit();
      report.commit();
      if (seen !== null && fresh.length > 0) appendSeen(seen.path, fresh);
    }
  };
}

export function summaryNeeded(summary: unknown): boolean {
  if (!isJsonObject(summary)) return false;
  for (const key of ["ended_reviews", "catalog_requests"]) {
    const list = summary[key];
    if (Array.isArray(list) && list.length > 0) return true;
  }
  const liveness = summary["liveness"];
  if (!isJsonObject(liveness)) return false;
  return Object.values(liveness).some(
    (entry) => !isJsonObject(entry) || entry["helper_up"] !== true || !entry["page_last_seen_at"]
  );
}
