/*
 * read-when: Changing where lahe status and lahe monitor read a review from, or what they do when one cannot be read.
 */

import fs from "node:fs";
import { CLIENT_CLI, HEADER } from "../../contract/headers.ts";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { route } from "../../contract/routes.ts";
import { isDraft } from "../../domain/item-status.ts";
import type { ReviewJson } from "../../domain/review-json.ts";
import type { StatusReview } from "../../contract/status-answer.ts";
import { createEventLog } from "../../server/store/event-log.ts";
import { findJson, whyOf } from "../../server/store/found-file.ts";
import { itemsFrom } from "../../server/store/review-fold.ts";
import { project } from "../../server/store/review-projection.ts";
import { eventsPath, reviewJsonPath } from "../../server/store/state-dir.ts";
import { createPatience } from "../server/ask-server.ts";
import type { Patience } from "../server/ask-server.ts";
import { heldReviews, serverRuns, serviceFile } from "./service-list.ts";
import type { Credentials } from "./service-list.ts";
import type { ReviewIndex } from "./which-reviews.ts";

export const ASKED_AT_ONCE = 8;

export interface ReviewRead {
  readonly id: string;
  readonly owner: string;
  readonly state: "read";
  readonly projection: ReviewJson;
  readonly server: { readonly pageLastSeenAt: string | null; readonly lastHealAt: string | null } | null;
  readonly drafts: number;
  readonly answeredWaiting: ReadonlySet<string>;
  readonly unanswered?: true;
}
export interface ReviewUnread {
  readonly id: string;
  readonly owner: string;
  readonly state: "none" | "unreadable";
  readonly why: string;
}
export type ReadReview = ReviewRead | ReviewUnread;

export interface ReviewReader {
  read(ids: readonly string[]): Promise<readonly ReadReview[]>;
  serverState(): "up" | "silent" | "none";
  silentWhy(): string | null;
}

export interface ReaderOptions {
  readonly dir: string;
  readonly port: number | null;
  readonly once: boolean;
  readonly owned: Pick<ReviewIndex, "ownerOf">;
  readonly fetch?: typeof fetch | undefined;
  readonly patience?: Patience | undefined;
  readonly counted?: ReadonlyMap<string, StatusReview> | undefined;
}

function isProjection(value: unknown): value is ReviewJson & JsonObject {
  return isJsonObject(value) && Array.isArray(value["pages"]) && isJsonObject(value["review"]);
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function waitingIn(value: unknown): ReadonlySet<string> {
  const list: readonly unknown[] = Array.isArray(value) ? value : [];
  return new Set(list.filter(isJsonObject).map((reply) => String(reply["item"]) + "/" + String(reply["rev"])));
}

export function writtenProjection(dir: string, id: string): ReviewJson | null {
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

export function createReviewReader(options: ReaderOptions): ReviewReader {
  const { dir, port, once, owned } = options;
  const request = options.fetch ?? fetch;
  const first = options.patience ?? createPatience();
  const file = serviceFile(dir);
  const held = port === null || !serverRuns(file) ? new Map<string, Credentials>() : heldReviews(dir, file);
  const log = createEventLog({ dir });
  let answered = false;
  const unanswered = new Set<string>();

  async function fromServer(id: string, owner: string, patience: Patience): Promise<ReviewRead | null> {
    const credentials = held.get(id);
    if (credentials === undefined || port === null || first.silent !== null) return null;
    const target =
      "http://" + DEFAULT_HOST + ":" + String(port) + route("review.read").path +
      "?review=" + encodeURIComponent(id) + (once ? "&once=1" : "");
    const headers: Record<string, string> = { [HEADER.CLIENT]: CLIENT_CLI, [HEADER.TOKEN]: credentials.token };
    if (credentials.origin !== null) headers[HEADER.ORIGIN] = credentials.origin;
    try {
      const body = await patience.ask(async (signal): Promise<unknown> => {
        const response = await request(target, { method: "GET", headers, signal });
        answered = true;
        return response.ok ? await response.json() : undefined;
      });
      first.silent ??= patience.silent;
      if (body === null) unanswered.add(id);
      if (!isProjection(body)) return null;
      const drafts = body["draft_count"];
      return {
        id,
        owner,
        state: "read",
        projection: body,
        server: { pageLastSeenAt: textOrNull(body["page_last_seen_at"]), lastHealAt: textOrNull(body["last_heal_at"]) },
        drafts: typeof drafts === "number" ? drafts : 0,
        answeredWaiting: waitingIn(body["replies_waiting"])
      };
    } catch {
      return null;
    }
  }

  function fromQuiet(id: string, owner: string): ReviewRead | null {
    const counted = options.counted?.get(id);
    if (counted === undefined || counted.ready > 0 || counted.drafts > 0) return null;
    let projection = writtenProjection(dir, id);
    if (projection === null) {
      const read = fromDisk(id, owner);
      if (read.state !== "read") return null;
      projection = read.projection;
    }
    answered = true;
    return {
      id,
      owner,
      state: "read",
      projection,
      server: { pageLastSeenAt: counted.page_last_seen_at, lastHealAt: counted.last_heal_at },
      drafts: 0,
      answeredWaiting: new Set()
    };
  }

  function fromDisk(id: string, owner: string): ReadReview {
    try {
      const events = log.read(id);
      if (events.length === 0) return { id, owner, state: "none", why: "" };
      return {
        id,
        owner,
        state: "read",
        projection: project(id, events),
        server: null,
        drafts: itemsFrom(events).filter(isDraft).length,
        answeredWaiting: new Set()
      };
    } catch (error) {
      return { id, owner, state: "unreadable", why: whyOf(error) };
    }
  }

  return {
    async read(ids) {
      const out = new Map<number, ReadReview>();
      const queue = ids.entries();
      const lane = async (patience: Patience): Promise<void> => {
        for (const [index, id] of queue) {
          const owner = owned.ownerOf(id) ?? "legacy";
          let read: ReadReview | null = fromQuiet(id, owner) ?? (await fromServer(id, owner, patience));
          if (read === null) {
            read = fromDisk(id, owner);
            if (read.state === "read" && unanswered.has(id)) read = { ...read, unanswered: true };
          }
          out.set(index, read);
        }
      };
      const lanes = Array.from(ids.slice(0, ASKED_AT_ONCE).keys(), (n) =>
        lane(n === 0 ? first : createPatience())
      );
      await Promise.all(lanes);
      return [...ids.keys()].flatMap((index) => out.get(index) ?? []);
    },
    silentWhy: () => first.silent,
    serverState() {
      if (first.silent !== null) return "silent";
      return answered ? "up" : "none";
    }
  };
}
