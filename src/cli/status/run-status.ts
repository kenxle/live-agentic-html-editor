/*
 * read-when: Changing the order of what lahe status checks and prints, or its exit codes.
 */

import fs from "node:fs";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import { handoffRev } from "../../server/sessions/liveness.ts";
import { reviewsRoot } from "../../server/store/state-dir.ts";
import type { Health } from "../../server/system/health-probe.ts";
import { createPatience } from "../server/ask-server.ts";
import type { Streams } from "../server/command.ts";
import { findServer } from "../server/find-server.ts";
import { addresses, drain, lookAtReview, requestsFor, silentLine, summaryNeeded, unreadLine } from "./drain.ts";
import type { Drained, DrainOptions, SeenFile, Unread } from "./drain.ts";
import { answerCommand } from "./library-requests.ts";
import type { Describe, RequestEntry } from "./library-requests.ts";
import { installLines, menubarLines, pagesLines } from "./machine-lines.ts";
import type { MenuBarSeams, ServerSeen } from "./machine-lines.ts";
import { createReviewReader } from "./read-reviews.ts";
import { serviceFile, servicePort } from "./service-list.ts";
import type { StatusArgs } from "./status-args.ts";
import { reviewLines } from "./status-text.ts";
import { createReviewIndex, whichReviews } from "./which-reviews.ts";
import type { ReviewIndex, Which } from "./which-reviews.ts";

export interface StatusSeams extends MenuBarSeams {
  readonly fetch?: typeof fetch | undefined;
  readonly describeRequest?: Describe | undefined;
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function seenKeys(file: string): SeenFile {
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  return { path: file, keys: new Set(text.split("\n").map((line) => line.trim()).filter((line) => line !== "")) };
}

function catalogLines(dir: string, entries: readonly RequestEntry[], answerer: ReadonlyMap<string, string>): readonly string[] {
  const lines = entries.flatMap((entry) => [
    "library request " + entry.request + "  " + entry.action + "  review " + entry.review + "  session " + entry.session,
    "  answer it: " + answerCommand(dir, entry, String(answerer.get(entry.request)))
  ]);
  if (lines.length > 0) lines.push("");
  return lines;
}

function sayUnread(unread: readonly Unread[], streams: Streams): void {
  for (const one of unread) streams.err(unreadLine(one));
}

interface Run {
  readonly args: StatusArgs;
  readonly dir: string;
  readonly streams: Streams;
  readonly nowMs: number;
  readonly seams: StatusSeams;
  readonly rev: number;
  readonly chosen: Extract<Which, { readonly state: "some" }>;
  readonly index: ReviewIndex;
}

function nothingReadable(dir: string, streams: Streams): number {
  streams.err("lahe status: nothing readable in " + reviewsRoot(dir) + "\n");
  return CLI_EXIT.HELPER_UNREACHABLE;
}

function noSuchReview(dir: string, id: string, streams: Streams): number {
  streams.err("lahe status: no review " + JSON.stringify(id) + " in " + reviewsRoot(dir) + "\n");
  return CLI_EXIT.UNKNOWN_REVIEW;
}

async function printJson(run: Run): Promise<number> {
  const { args, dir, streams, seams, chosen } = run;
  let seen: SeenFile | null = null;
  if (args.seenFile !== null) {
    try {
      seen = seenKeys(args.seenFile);
    } catch (error) {
      streams.err("lahe status: could not read --seen-file " + args.seenFile + ": " + reasonOf(error) + "\n");
      return CLI_EXIT.BAD_USAGE;
    }
  }
  const options: DrainOptions = {
    dir,
    session: args.session,
    handoffRev: run.rev,
    reader: args.quiet ? "drain" : null,
    nowMs: run.nowMs,
    owned: run.index,
    index: run.index,
    review: args.review,
    chosen,
    agentWords: !args.quiet,
    seen,
    fetch: seams.fetch,
    describe: seams.describeRequest
  };
  let drained: Drained;
  try {
    drained = await drain(options);
  } catch (error) {
    streams.err("lahe status: " + reasonOf(error) + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  if (drained.requestsFailed !== null) {
    streams.err("lahe status: could not read the Library's requests: " + drained.requestsFailed + "\n");
  }
  if (drained.silent !== null) streams.err("lahe status: " + drained.silent + "\n");
  const noneRead = drained.reviews > 0 && drained.read === 0;
  if (noneRead && drained.unread.length === 0 && args.review !== null) return noSuchReview(dir, args.review, streams);
  if (noneRead && drained.requests.length === 0 && drained.unread.length === 0) return nothingReadable(dir, streams);
  const work = drained.items.length + drained.ended.length + drained.requests.length > 0;
  if (work || !args.quiet) {
    for (const item of drained.items) streams.out(JSON.stringify(item.line) + "\n");
    if (!args.quiet || summaryNeeded(drained.summary)) streams.out(JSON.stringify(drained.summary) + "\n");
  }
  try {
    drained.commit();
  } catch (error) {
    streams.err("lahe status: " + reasonOf(error) + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  sayUnread(drained.unread, streams);
  return drained.unread.length === 0 ? CLI_EXIT.OK : CLI_EXIT.HELPER_UNREACHABLE;
}

async function printText(run: Run): Promise<number> {
  const { args, dir, streams, seams, chosen, nowMs, index } = run;
  const file = serviceFile(dir);
  const port = servicePort(file);
  const requests = requestsFor(
    { dir, session: args.session, handoffRev: run.rev, reader: null, nowMs, describe: seams.describeRequest },
    index
  );
  if (requests.failed !== null) streams.err("lahe status: could not read the Library's requests: " + requests.failed + "\n");

  if (chosen.ids.length === 0 && chosen.unread.length === 0) {
    const top = await menubarLines(dir, seams);
    streams.out(
      top.concat(catalogLines(dir, requests.entries, requests.answerer)).join("\n") +
        "lahe status: no reviews in " + reviewsRoot(dir) + ". Start one with `lahe review <page>`.\n"
    );
    return CLI_EXIT.OK;
  }

  const patience = createPatience();
  let told = false;
  const tellSilent = (why: string | null): void => {
    if (told || why === null) return;
    told = true;
    streams.err("lahe status: " + silentLine(port, why) + "\n");
  };
  let server: ServerSeen = "none";
  let seen: Health | undefined;
  if (port !== null) {
    const found = await findServer(dir, port);
    if (found.state === "ours" || found.state === "other-folder") server = "up";
    else server = found.state;
    if (found.state === "ours") seen = found.health;
    patience.silent = found.state === "silent" || found.state === "starting" ? found.why : null;
    tellSilent(patience.silent);
  }

  const reader = createReviewReader({
    dir,
    port,
    once: args.session === null && args.review === null,
    owned: index,
    fetch: seams.fetch,
    patience,
    seen
  });
  const reads = await reader.read(chosen.ids);
  tellSilent(reader.silentWhy());

  const addressed = addresses(dir, file);
  const lines: string[] = [];
  const unread: Unread[] = chosen.unread.map((one) => ({ review: one.id, why: one.why }));
  let seenAny = false;
  for (const read of reads) {
    if (read.state === "unreadable") unread.push({ review: read.id, why: read.why });
    if (read.state !== "read") continue;
    seenAny = true;
    lines.push(...reviewLines(lookAtReview(read, index, addressed, "always"), {
      helperSilent: reader.silentWhy() !== null,
      nowMs
    }));
  }

  if (!seenAny && args.review !== null && unread.length === 0) return noSuchReview(dir, args.review, streams);
  if (!seenAny && requests.entries.length === 0) {
    if (unread.length === 0) return nothingReadable(dir, streams);
    sayUnread(unread, streams);
    return CLI_EXIT.HELPER_UNREACHABLE;
  }
  const running: ServerSeen = reader.silentWhy() === null ? server : "silent";
  const top = [
    ...(await pagesLines(file, running)),
    ...installLines(dir, file, server),
    ...(await menubarLines(dir, seams))
  ];
  streams.out(top.concat(lines, catalogLines(dir, requests.entries, requests.answerer)).join("\n") + "\n");
  sayUnread(unread, streams);
  return unread.length === 0 ? CLI_EXIT.OK : CLI_EXIT.HELPER_UNREACHABLE;
}

export async function runStatus(
  args: StatusArgs,
  dir: string,
  streams: Streams,
  nowMs: number,
  seams: StatusSeams = {}
): Promise<number> {
  let rev = 0;
  if (args.session !== null) {
    try {
      const store = createStore({ dir });
      const session = store.read(args.session);
      if (session === null) throw new Error("unknown agent session " + JSON.stringify(args.session));
      rev = handoffRev(session);
      if (args.handoffRev !== null && rev !== args.handoffRev) {
        streams.err("lahe status: this queued wake predates a session takeover; do not handle it or re-arm its monitor\n");
        return CLI_EXIT.SESSION_TAKEN_OVER;
      }
      if ((args.quiet || args.seenFile !== null) && session.closed_at) {
        throw new Error("agent session " + args.session + " is closed; monitoring has ended");
      }
      if (args.quiet) store.touchActivity(args.session);
    } catch (error) {
      streams.err("lahe status: " + reasonOf(error) + "\n");
      return CLI_EXIT.BAD_USAGE;
    }
  }

  const index = createReviewIndex(dir);
  const chosen = await whichReviews(args, { dir, owned: index });
  if (chosen.state === "refused") {
    streams.err("lahe status: " + chosen.why + "\n");
    return chosen.code;
  }
  const run: Run = { args, dir, streams, nowMs, seams, rev, chosen, index };
  return args.json ? printJson(run) : printText(run);
}
