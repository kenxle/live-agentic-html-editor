/*
 * read-when: Changing what the Library's reader offers the server, the menu bar or a command.
 */

import os from "node:os";
import path from "node:path";
import { isSafeId } from "../../contract/safe-id.ts";
import type { ReadText } from "../store/found-file.ts";
import { createCatalog } from "./catalog.ts";
import type { Catalog } from "./catalog.ts";
import { ownScriptLineFile } from "./document-checks.ts";
import { foldRows } from "./fold-rows.ts";
import type { DescribedReview, FoldedRows, PlacedReview, SessionNow } from "./listed-parts.ts";
import { createOldServers } from "./old-servers.ts";
import { createUnreadFolds, MENU_PATH_HINT_MAX, MENU_TITLE_MAX, menuText } from "./old-summary-reads.ts";
import { createOwnPages } from "./own-page.ts";
import { createPlacedReviews } from "./placed-reviews.ts";
import { createProjects } from "./projects.ts";
import type { RequestQueue } from "./requests.ts";
import { createReviewReader } from "./review-facts.ts";
import { createSessionsSeen } from "./sessions-seen.ts";
import { readOnly } from "./sites.ts";
import type { LibrarySites } from "./sites.ts";
import { createCatalogStore } from "./store.ts";

export { MENU_PATH_HINT_MAX, MENU_TITLE_MAX, menuText };

export interface LibraryReader extends Catalog {
  describeReview(reviewId: string, nowMs?: number): DescribedReview | null;
  touched(reviewId: string): void;
  reviewIds(): readonly string[] | null;
  reviewPart(reviewId: string, options?: { readonly since?: number }): PlacedReview;
  foldParts<Part extends PlacedReview>(parts: readonly Part[]): FoldedRows<Part>;
  sessionIds(): readonly string[] | null;
  sessionAt(sessionId: string, nowMs: number): SessionNow;
  sessionKey(sessionId: string): string;
}

export interface LibraryReaderOptions {
  readonly dir: string;
  readonly home?: string | undefined;
  readonly readFile?: ReadText | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly pages?: LibrarySites | undefined;
  readonly queue?: Pick<RequestQueue, "requestsAt" | "readAttached"> | undefined;
}

const LEGACY = "legacy";
const NO_QUEUE: Pick<RequestQueue, "requestsAt" | "readAttached"> = {
  requestsAt: () => () => null,
  readAttached: () => null
};

export function createReader(options: LibraryReaderOptions): LibraryReader {
  const { dir } = options;
  if (!dir) throw new Error("createReader: dir is required");
  const home = options.home === undefined || options.home === "" ? os.homedir() : path.resolve(options.home);
  const sites = options.pages ?? readOnly(dir);
  const servers = createOldServers(dir);
  const sessions = createSessionsSeen({
    dir,
    pidAlive: options.pidAlive,
    folderMoved: (id) => {
      servers.again(id);
    }
  });
  const projects = createProjects(home);
  const store = createCatalogStore({ dir, readFile: options.readFile });
  const reviews = createReviewReader({ dir, ownPages: createOwnPages(), readFile: options.readFile });
  const placed = createPlacedReviews({ dir, reader: reviews, sessions, servers, sites });
  const unreadOf = createUnreadFolds(dir);
  const catalog = createCatalog({ placed, sessions, projects, names: () => store.read(), queue: options.queue ?? NO_QUEUE });

  function foldParts<Part extends PlacedReview>(parts: readonly Part[]): FoldedRows<Part> {
    return foldRows(parts, store.read(), projects, (id) => sessions.factsOf(id).state);
  }

  function ownerOf(reviewId: string): string | null {
    const meta = placed.metaOf(reviewId);
    if (meta === null) return null;
    const owner = meta.agent_session_id;
    return typeof owner === "string" && isSafeId(owner) ? owner : LEGACY;
  }

  function listedNow(): readonly string[] {
    const ids = placed.ids();
    if (ids === null || placed.listFailed()) throw new Error("the reviews folder could not be listed");
    return ids;
  }

  function described(reviewId: string, nowMs: number): DescribedReview | null {
    const ids = placed.ids();
    if (ids === null) throw new Error("the reviews folder could not be listed");
    if (!ids.includes(reviewId)) return null;
    const owner = ownerOf(reviewId);
    if (owner !== null) {
      sessions.sessionAt(owner, nowMs);
      servers.again(owner);
    }
    projects.forget();
    const own = placed.now(reviewId);
    const session = own.info.sessionId;
    if (session !== owner) {
      sessions.sessionAt(session, nowMs);
      servers.again(session);
    }
    const parts = [own];
    for (const id of ids) {
      if (id === reviewId) continue;
      const other = ownerOf(id);
      if (other !== null && other !== session) continue;
      const part = placed.now(id);
      if (part.info.sessionId === session) parts.push(part);
    }
    for (const row of foldParts(parts).sessions.flatMap((one) => one.rows)) {
      const part = row.parts.find((one) => one.info.id === reviewId);
      if (part === undefined) continue;
      const agent = sessions.agentOn(session, nowMs);
      return {
        review: reviewId,
        session,
        display_name: row.displayName,
        title: part.info.summary.title,
        path: part.info.docPath,
        kind: part.kind,
        openable: part.openable,
        candidate: part.candidate,
        origin: part.origin,
        site: part.site,
        served_path: part.info.servedPath,
        verified_path: part.kind === "legacy" ? ownScriptLineFile(part.info.docPath, reviewId, options.readFile) : null,
        watching: agent.state === "watching" ? agent.agent : null,
        retired: part.info.retired,
        last: new Date(part.info.lastMs).toISOString(),
        fold: row.parts.map((one) => one.info.id).sort()
      };
    }
    return null;
  }

  return {
    list: (nowMs) => catalog.list(nowMs),
    describeReview: (reviewId, nowMs = Date.now()) => (isSafeId(reviewId) ? described(reviewId, nowMs) : null),
    touched: (reviewId) => {
      placed.touched(reviewId);
    },
    reviewIds: listedNow,
    reviewPart(reviewId, since) {
      const part = placed.now(reviewId);
      const extra = { unread: unreadOf(reviewId, since?.since), notRead: !placed.certain(reviewId), partial: !placed.certain(reviewId) };
      return { ...part, ...extra };
    },
    foldParts,
    sessionIds() {
      const ids = sessions.ids();
      if (ids === null || sessions.failed()) throw new Error("the sessions folder could not be listed");
      return ids;
    },
    sessionAt: (sessionId, nowMs) => sessions.sessionAt(sessionId, nowMs),
    sessionKey: (sessionId) => sessions.keyOf(sessionId)
  };
}
