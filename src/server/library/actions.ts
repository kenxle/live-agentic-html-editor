/*
 * read-when: Changing what the Library's list, star or rename does, or adding an action to the Library.
 */

import fs from "node:fs";
import { JSON_CONTENT_TYPE } from "../../contract/headers.ts";
import { CATALOG_LOG } from "../../contract/library.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { badRequest } from "../http/route-types.ts";
import type { Outcome } from "../http/route-types.ts";
import type { SessionRead, SessionStore } from "../sessions/agent-sessions.ts";
import { isMissing } from "../store/found-file.ts";
import { isHeld, worldOf } from "../store/review-files.ts";
import { createReviewOwners } from "../store/review-owners.ts";
import { flagFor, reviewsRoot } from "../store/state-dir.ts";
import { parseOpen, parseRename, parseRequest, parseStar } from "./action-bodies.ts";
import type { RenameBody } from "./action-bodies.ts";
import { failed, logAction } from "./action-parts.ts";
import type { ActionParts } from "./action-parts.ts";
import type { ListedReviews } from "./catalog.ts";
import { createOwedAnswers, requestReview } from "./hand-over.ts";
import { createIdleSessions } from "./idle-sessions.ts";
import type { Swept } from "./idle-sessions.ts";
import { createLauncher } from "./launch.ts";
import type { Launcher } from "./launch.ts";
import { createListAnswers } from "./list-answers.ts";
import { openReview } from "./open.ts";
import type { RequestQueue } from "./requests.ts";
import type { LibrarySites } from "./sites.ts";
import type { CatalogStore } from "./store.ts";

export interface CatalogActions {
  list(nowMs: number, since: string | null): Promise<Outcome>;
  open(body: unknown, nowMs: number): Promise<Outcome>;
  star(body: unknown, nowMs: number): Outcome;
  rename(body: unknown, nowMs: number): Outcome;
  request(body: unknown, nowMs: number): Promise<Outcome>;
  sweepLibrarySessions(nowMs: number): Promise<Swept>;
}

export interface CatalogActionsOptions {
  readonly dir: string;
  readonly reader: { list(nowMs: number): Promise<ListedReviews> } & ActionParts["reader"];
  readonly queue: RequestQueue;
  readonly store: CatalogStore;
  readonly sessions: SessionStore;
  readonly pages: LibrarySites;
  readonly log: (line: string, nowMs: number) => void;
  readonly launcher?: Launcher | undefined;
  readonly alwaysOn?: boolean | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly uid?: number | null | undefined;
  readonly statFile?: ActionParts["statFile"] | undefined;
}

export function createCatalogActions(options: CatalogActionsOptions): CatalogActions {
  const { dir, reader, store, sessions, log } = options;
  const launcher =
    options.launcher ??
    createLauncher({
      dir,
      log: (line) => {
        log(line, Date.now());
      }
    });
  const parts: ActionParts = {
    dir,
    reader,
    queue: options.queue,
    sessions,
    pages: options.pages,
    launcher,
    log,
    uid: options.uid ?? process.getuid?.() ?? null,
    statFile: options.statFile ?? ((file) => fs.statSync(file))
  };
  const owed = createOwedAnswers(parts);
  const answers = createListAnswers({
    nextTurn: () =>
      new Promise((resolve) => {
        setImmediate(resolve);
      })
  });
  const reviewOwners = createReviewOwners();
  let saidStuck = false;

  function owners(nowMs: number): ReadonlySet<string> | null {
    if (isHeld(dir)) {
      const world = worldOf(dir);
      const held = world.read();
      if (world.cannotTell()) {
        const [stuck] = world.unreadIds();
        if (stuck !== undefined && !saidStuck) {
          saidStuck = true;
          log("Library sweep closes no session while the meta.json of review " + stuck + " cannot be read: nobody knows whose review it is", nowMs);
        }
        return null;
      }
      saidStuck = false;
      return new Set(held.flatMap((one) => (typeof one.meta.agent_session_id === "string" ? [one.meta.agent_session_id] : [])));
    }
    let names: string[];
    try {
      names = fs.readdirSync(reviewsRoot(dir));
    } catch (error) {
      return isMissing(error) ? new Set() : null;
    }
    return reviewOwners.owners(dir, names.filter(isSafeId));
  }

  const idle = createIdleSessions({ dir, sessions, owners, log, alwaysOn: options.alwaysOn, pidAlive: options.pidAlive });

  function renameSession(body: RenameBody & { readonly kind: "session" }): Outcome {
    let known: SessionRead | null;
    try {
      known = sessions.read(body.session);
    } catch {
      known = null;
    }
    if (known === null) return failed("PROTO_NOT_OPENABLE", "unknown session");
    const written = store.setSessionName(body.session, body.name);
    if (!written.ok) return failed(written.code);
    return { status: 200, body: { session: body.session, name: written.name } };
  }

  return {
    async list(nowMs, since) {
      owed.settle(nowMs);
      const listed = await reader.list(nowMs);
      const bytes = await answers.answer({ ...listed, state_dir: flagFor(dir), launch: launcher.describe() }, since);
      return { status: 200, catalogRaw: { contentType: JSON_CONTENT_TYPE, bytes } };
    },
    open(body, nowMs) {
      const parsed = parseOpen(body);
      return parsed.ok ? openReview(parts, parsed.value, nowMs) : Promise.resolve(badRequest(parsed.detail));
    },
    star(body, nowMs) {
      const parsed = parseStar(body);
      if (!parsed.ok) return badRequest(parsed.detail);
      const { review, starred } = parsed.value;
      const described = reader.describeReview(review, nowMs);
      if (described === null) return failed("PROTO_NOT_OPENABLE", "unknown review");
      const row = described.fold.length > 0 ? described.fold : [described.review];
      const written = store.setStars(row, starred, new Date(nowMs).toISOString());
      if (!written.ok) return failed(written.code);
      logAction(parts, starred ? CATALOG_LOG.ACTION.STAR : CATALOG_LOG.ACTION.UNSTAR, described, nowMs);
      return { status: 200, body: { review: described.review, starred } };
    },
    rename(body, nowMs) {
      const parsed = parseRename(body);
      if (!parsed.ok) return badRequest(parsed.detail);
      if (parsed.value.kind === "session") return renameSession(parsed.value);
      const described = reader.describeReview(parsed.value.review, nowMs);
      if (described === null) return failed("PROTO_NOT_OPENABLE", "unknown review");
      const row = described.fold.length > 0 ? described.fold : [described.review];
      const written = store.setNames(row, parsed.value.name);
      if (!written.ok) return failed(written.code);
      return { status: 200, body: { review: described.review, name: written.name } };
    },
    request(body, nowMs) {
      const parsed = parseRequest(body);
      return parsed.ok ? requestReview(parts, owed, parsed.value, nowMs) : Promise.resolve(badRequest(parsed.detail));
    },
    sweepLibrarySessions: (nowMs) => idle.sweep(nowMs)
  };
}
