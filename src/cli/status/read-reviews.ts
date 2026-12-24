/*
 * read-when: Changing where lahe status and lahe monitor read a review from, or what they do when one cannot be read.
 */

import { CLIENT_CLI, HEADER } from "../../contract/headers.ts";
import { DEFAULT_HOST } from "../../contract/server-address.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { route } from "../../contract/routes.ts";
import { isDraft } from "../../domain/item-status.ts";
import type { ReviewJson } from "../../domain/review-shape.ts";
import { createEventLog } from "../../server/store/event-log.ts";
import { whyOf } from "../../server/store/found-file.ts";
import { itemsFrom } from "../../server/store/review-fold.ts";
import { project } from "../../server/store/review-projection.ts";
import { textUpTo } from "../../server/system/health-probe.ts";
import type { Health } from "../../server/system/health-probe.ts";
import { ANSWER_MAX_BYTES, createPatience, LIMITS } from "../server/ask-server.ts";
import type { Patience } from "../server/ask-server.ts";
import { isOnRecord, lookOnce } from "../server/find-server.ts";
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
  readonly seen?: Health | undefined;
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

export function createReviewReader(options: ReaderOptions): ReviewReader {
  const { dir, port, once, owned, seen } = options;
  const request = options.fetch ?? fetch;
  const first = options.patience ?? createPatience();
  const file = serviceFile(dir);
  const held = port === null || !serverRuns(file) ? new Map<string, Credentials>() : heldReviews(dir, file);
  const log = createEventLog({ dir });
  let answered = false;
  let proof = seen === undefined || port === null ? null : Promise.resolve(isOnRecord(dir, port, seen));

  async function look(at: number): Promise<boolean> {
    const found = await lookOnce(dir, at);
    if (found.state === "silent") throw new Error("no answer", { cause: new Error(found.why) });
    return found.state === "ours" && isOnRecord(dir, at, found.health);
  }

  function isOurs(at: number): Promise<boolean> {
    if (options.fetch !== undefined) return Promise.resolve(true);
    proof ??= look(at);
    return proof;
  }

  async function fromServer(id: string, owner: string, patience: Patience): Promise<ReviewRead | null> {
    const credentials = held.get(id);
    if (credentials === undefined || port === null || first.silent !== null) return null;
    const target =
      "http://" + DEFAULT_HOST + ":" + String(port) + route("review.read").path +
      "?review=" + encodeURIComponent(id) + (once ? "&once=1" : "");
    const headers: Record<string, string> = { [HEADER.CLIENT]: CLIENT_CLI, [HEADER.TOKEN]: credentials.token };
    if (credentials.origin !== null) headers[HEADER.ORIGIN] = credentials.origin;
    try {
      const body = await patience.ask(async (): Promise<unknown> => {
        try {
          if (!(await isOurs(port)) || !serverRuns(file)) return undefined;
          const signal = AbortSignal.timeout(LIMITS.tryMs);
          const response = await request(target, { method: "GET", headers, signal, redirect: "manual" });
          answered = true;
          const text = response.ok ? await textUpTo(response, ANSWER_MAX_BYTES) : null;
          return text === null ? undefined : JSON.parse(text);
        } catch (error) {
          proof = null;
          throw error;
        }
      });
      first.silent ??= patience.silent;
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
          out.set(index, (await fromServer(id, owner, patience)) ?? fromDisk(id, owner));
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
