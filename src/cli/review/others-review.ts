/*
 * read-when: Changing what lahe review says and does about a file whose review belongs to another agent session.
 */

import fs from "node:fs";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { DEFAULT_PORT } from "../../contract/helper-address.ts";
import { PAGES, siteOrigin } from "../../contract/site-addresses.ts";
import { LEGACY_ID } from "../../server/sessions/agent-sessions.ts";
import type { AgentSession, SessionStore } from "../../server/sessions/agent-sessions.ts";
import { agentIsThere } from "../../server/sessions/monitor-holder.ts";
import type { Holder } from "../../server/sites/file-review.ts";
import { linkAddressFor } from "../../server/sites/page-files.ts";
import { readyOrNull } from "../../server/store/ready-reading.ts";
import type { Streams } from "../server/command.ts";
import { ensureServer } from "../server/ensure-server.ts";
import { bindSite } from "./bind-site.ts";
import type { Bound } from "./bind-site.ts";
import type { ReviewOptions } from "./review-options.ts";
import { fileSite, folderSite } from "./site-plan.ts";

export interface OthersReview {
  readonly dir: string;
  readonly options: ReviewOptions;
  readonly store: SessionStore;
  readonly holder: Holder;
  readonly owner: string;
  readonly target: string;
}

function sessionOf(store: SessionStore, owner: string): AgentSession | null {
  if (owner === LEGACY_ID) return null;
  try {
    const session = store.read(owner);
    return session === null || session.synthetic === true ? null : session;
  } catch {
    return null;
  }
}

export function ownSessionHint(store: SessionStore, owner: string, session: string | null): string {
  if (session !== null) return "";
  const theirs = sessionOf(store, owner);
  if (theirs === null || theirs.closed_at) return "";
  return "If agent session " + owner + " is your own, rerun with --session " + owner + ".\n";
}

function failed(why: string): Bound {
  return { state: "failed", why, unanswered: false };
}

async function addressOf({ dir, options, holder, target }: OthersReview): Promise<Bound> {
  const port = options.port ?? DEFAULT_PORT;
  try {
    const ensured = await ensureServer(dir, port);
    if (ensured.state === "failed") return failed(ensured.why);
    const link = holder.tier === 3 ? linkAddressFor(dir, holder.review, target) : null;
    if (link !== null) {
      const printed = readyOrNull(dir)?.pages?.printed_port ?? PAGES.PORT;
      return { state: "bound", url: siteOrigin(link.name, printed) + link.path, root: null };
    }
    const isFolder = fs.statSync(target, { throwIfNoEntry: false })?.isDirectory() === true;
    const site = isFolder ? folderSite(target) : fileSite(target);
    return await bindSite(dir, port, holder.review, { ...site, stamp: false });
  } catch (error) {
    return failed(error instanceof Error ? error.message : String(error));
  }
}

function whoseItIs(session: AgentSession | null, owner: string): string {
  if (owner === LEGACY_ID) return "  (from before agent sessions)";
  const name = session?.name ? ", " + session.name : "";
  return "  (agent session " + owner + name + (session?.closed_at ? ", closed" : "") + ")";
}

function whatToDo(store: SessionStore, owner: string): readonly string[] {
  if (owner === LEGACY_ID) return ["It is from before agent sessions. To work on it, pick it up from the Library."];
  if (agentIsThere(store, owner, Date.now())) {
    return [
      "That session's agent is listening right now. Ask your human before doing anything else with this page:",
      "handing a session to another agent is theirs to ask for."
    ];
  }
  return [
    "Nobody is listening to that session. If your human asks you to continue it, take it over (this reopens it",
    "if it is closed):",
    "  lahe session takeover " + owner
  ];
}

export async function openOthersReview(facts: OthersReview, streams: Streams): Promise<number> {
  const { options, store, holder, owner } = facts;
  const bound = await addressOf(facts);
  if (bound.state === "failed") {
    streams.err("lahe review: " + bound.why + "\n");
    return 1;
  }
  const lines = [
    "",
    "  open      " + bound.url,
    "  review    " + holder.review + whoseItIs(sessionOf(store, owner), owner),
    "",
    "This file already has a review, so this command opened it and made no second one.",
    ...whatToDo(store, owner)
  ];
  streams.out(lines.join("\n") + "\n" + ownSessionHint(store, owner, options.session));
  return CLI_EXIT.OK;
}
