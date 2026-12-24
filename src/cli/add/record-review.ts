/*
 * read-when: Changing who writes a review that lahe add makes or changes: the command itself, or the running server.
 */

import crypto from "node:crypto";
import { EVENT, newEvent } from "../../contract/events.ts";
import { HEADER } from "../../contract/headers.ts";
import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import { isRegisterableOrigin } from "../../contract/review-write.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { SERVICE_CONTRACT } from "../../contract/service-contract.ts";
import { createEventLog } from "../../server/store/event-log.ts";
import { visible } from "../../server/store/helper-log.ts";
import { readyOrNull } from "../../server/store/ready-reading.ts";
import type { ReviewMeta } from "../../server/store/review-files.ts";
import { createReviews } from "../../server/store/reviews.ts";
import { askOurs } from "../server/ask-ours.ts";
import { LIMITS } from "../server/ask-server.ts";
import type { Asked, Question } from "../server/ask-server.ts";
import { ensureServer, ourServerElsewhere } from "../server/ensure-server.ts";
import type { Ensured } from "../server/ensure-server.ts";
import { findServer, whyUnusable } from "../server/find-server.ts";

type Running = Exclude<Ensured, { readonly state: "failed" }>;

export interface Failed {
  readonly state: "failed";
  readonly why: string;
  readonly unanswered: boolean;
}
export type Reached = { readonly state: "none" } | Running | Failed;
export type Change = { readonly made: "new" } | { readonly made: "reused"; readonly id: SafeId; readonly meta: ReviewMeta; readonly adopt: boolean };

export interface ReviewWrite {
  readonly dir: string;
  readonly port: number;
  readonly session: string;
  readonly origins: readonly string[];
  readonly targetPath: string;
  readonly sourcePath: string | null;
  readonly sourceHint: string | null;
  readonly pagePath: string;
  readonly only: boolean;
  readonly notes: boolean;
  readonly served: boolean;
}

export interface Recorded {
  readonly state: "recorded";
  readonly id: SafeId;
  readonly token: string;
  readonly server: Running;
  readonly did: "nothing" | "learned" | "wrote";
  readonly unconfirmed: string | null;
}

function failed(why: string, unanswered = false): Failed {
  return { state: "failed", why, unanswered };
}

function whyOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function reachServer(dir: string, port: number, session: string): Promise<Reached> {
  const found = await findServer(dir, port, { startingMs: LIMITS.startingMs });
  switch (found.state) {
    case "silent":
    case "starting":
      return failed(
        "http://" + DEFAULT_HOST + ":" + String(port) + " is in use and did not answer (" + visible(found.why) +
          "). If that is the helper, it is busy. It was left running and nothing was written, so run the same command again.",
        true
      );
    case "other-folder":
    case "stranger":
      return failed(whyUnusable(dir, port, found) + ".");
    case "none": {
      const elsewhere = await ourServerElsewhere(dir, port);
      return elsewhere === null ? { state: "none" } : failed(elsewhere.why + ".", !elsewhere.answers);
    }
    case "ours": {
      const ensured = await ensureServer(dir, port, { session });
      if (ensured.state === "running") return ensured;
      if (ensured.because === "unanswered" && typeof found.health.state_id === "string" && readyOrNull(dir) === null) {
        return failed("service.json could not be read; the helper writes it again within 15 seconds, so run the same command again", true);
      }
      if (ensured.because === "newer-contract") {
        return failed(
          "the running helper uses service contract " + visible(found.health.service_contract) + ", but this clone supports " +
            String(SERVICE_CONTRACT) + ". Update this clone instead of replacing a newer shared helper."
        );
      }
      return failed(ensured.why + (ensured.because === "other-clone" ? "." : ""), ensured.because === "unanswered");
    }
  }
}

function originsOf(meta: ReviewMeta): readonly string[] {
  const origins = meta["origins"];
  return Array.isArray(origins) ? origins.filter((one): one is string => typeof one === "string") : [];
}

function headersFor(token: string, origin: string | undefined): Record<string, string> {
  return { [HEADER.TOKEN]: token, ...(origin !== undefined && origin !== "" && { [HEADER.ORIGIN]: origin }) };
}

type Replied = Exclude<Asked, { readonly state: "nobody" }>;

interface Told {
  readonly server: Running;
  readonly asked: Replied;
}

interface Minted {
  readonly id: SafeId;
  readonly token: string;
}

async function tell(write: ReviewWrite, server: Running, about: Pick<Question, "route" | "about" | "query" | "headers" | "body">): Promise<Told | Failed> {
  const question = { ...about, dir: write.dir, port: write.port, session: write.session };
  const asked = await askOurs(question);
  if (asked.state !== "nobody") return { server, asked };
  const again = await ensureServer(write.dir, write.port, { session: write.session });
  if (again.state === "failed") return failed(again.why, again.because === "unanswered");
  const second = await askOurs(question);
  if (second.state !== "nobody") return { server: again, asked: second };
  return failed("the helper stopped again right after this run started it; run `lahe serve` yourself to see why");
}

function notDone(what: string, asked: Exclude<Replied, { readonly state: "answered" }>, origins: readonly string[]): Failed {
  const why = visible(asked.why);
  const onlyWhenNew = origins.every(isRegisterableOrigin)
    ? ""
    : " A review takes an origin that is not on this computer only when it is made: lahe add <page> --new --origin <origin> starts one.";
  return failed(
    "the helper " +
      (asked.state === "refused"
        ? "refused " + what + ": " + why + ". It was left running." + onlyWhenNew
        : "did not confirm " + what + " (" + why + "). It was left running, so run the same command again.") +
      " This run put nothing into the page.",
    asked.state === "silent"
  );
}

async function changeThroughServer(
  change: Extract<Change, { readonly made: "reused" }>,
  write: ReviewWrite,
  server: Running
): Promise<Recorded | Failed> {
  const { id, meta, adopt } = change;
  const held = originsOf(meta);
  const missing = write.origins.filter((origin) => !held.includes(origin));
  const isNothing =
    !adopt &&
    missing.length === 0 &&
    write.sourceHint === null &&
    meta.target_path === write.targetPath &&
    (write.sourcePath === null || meta.source_path === write.sourcePath) &&
    (!write.only || meta.only_recorded_pages === true);
  const done = { state: "recorded", id, token: meta.token, unconfirmed: null } as const;
  if (isNothing && write.served) return { ...done, server, did: "nothing" };
  const told = await tell(write, server, {
    route: "review.write",
    about: "review.write, review " + id,
    headers: headersFor(meta.token, held[0]),
    body: {
      review: id,
      origins: missing,
      target_path: write.targetPath,
      source_path: write.sourcePath,
      source_hint: write.sourceHint,
      page_path: write.pagePath,
      only_recorded_pages: write.only ? true : undefined,
      adopt_session: adopt ? write.session : undefined,
      notes: write.notes ? true : undefined
    }
  });
  if ("state" in told) return told;
  const { asked } = told;
  if (asked.state === "answered") return { ...done, server: told.server, did: isNothing ? "nothing" : "wrote" };
  return notDone((isNothing ? "review " : "the changes to review ") + id, asked, missing);
}

function writeOnDisk(change: Change, write: ReviewWrite): Minted {
  const { dir } = write;
  const log = createEventLog({ dir });
  const review = createReviews({ dir, log }).create({
    ...(change.made === "reused" && { id: change.id, adopt: change.adopt }),
    origins: write.origins,
    target_path: write.targetPath,
    source_path: write.sourcePath,
    agent_session_id: write.session,
    only_recorded_pages: write.only,
    notes: write.notes
  });
  if (write.sourceHint !== null) {
    log.append(review.id, [
      newEvent({
        event: EVENT.PAGE_VISITED,
        event_id: "ev_" + crypto.randomBytes(8).toString("hex"),
        review: review.id,
        page_path: write.pagePath,
        page_seq: 1,
        source_hint: write.sourceHint
      })
    ]);
  }
  return { id: review.id, token: review.token };
}

async function showToServer(review: Minted, write: ReviewWrite, server: Running): Promise<Recorded | Failed> {
  const { id, token } = review;
  const told = await tell(write, server, {
    route: "review.read",
    query: "?review=" + encodeURIComponent(id),
    about: "review.read, review " + id,
    headers: headersFor(token, write.origins[0])
  });
  if ("state" in told) return told;
  const { asked } = told;
  if (asked.state === "answered") return { state: "recorded", id, token, server: told.server, did: "learned", unconfirmed: null };
  if (asked.state === "refused" || !write.served) return notDone("review " + id, asked, write.origins);
  return { state: "recorded", id, token, server: told.server, did: "nothing", unconfirmed: visible(asked.why) };
}

export async function recordReview(change: Change, write: ReviewWrite, server: Exclude<Reached, Failed>): Promise<Recorded | Failed> {
  if (change.made === "reused" && server.state === "running") return changeThroughServer(change, write, server);
  let review: Minted;
  try {
    review = writeOnDisk(change, write);
  } catch (error) {
    return failed(whyOf(error) + ".");
  }
  if (server.state === "running") return showToServer(review, write, server);
  const up = await ensureServer(write.dir, write.port, { session: write.session });
  if (up.state === "failed") return failed(up.why, up.because === "unanswered");
  if (up.change === "started") return { state: "recorded", ...review, server: up, did: "nothing", unconfirmed: null };
  return change.made === "new" ? showToServer(review, write, up) : changeThroughServer(change, write, up);
}
