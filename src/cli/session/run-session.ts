/*
 * read-when: Changing what lahe session does for each action, the order of its checks, or what it prints.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { createReader } from "../../server/library/reader.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import type { AgentSession } from "../../server/sessions/agent-sessions.ts";
import { commandBlock } from "../../server/sessions/command-block.ts";
import { fitName, NAME_SOURCE_PAGE } from "../../server/sessions/session-names.ts";
import { agentSessionsRoot } from "../../server/store/state-dir.ts";
import { REASON } from "../../server/system/source-stamp.ts";
import { stateDirFrom } from "../server/command.ts";
import type { Streams } from "../server/command.ts";
import { ensureServer, ourServerElsewhere } from "../server/ensure-server.ts";
import { findAnswering, serverPort } from "../server/find-server.ts";
import { closeLastSession } from "../server/last-close.ts";
import type { SessionArgs } from "./session-args.ts";
import { rowLine, sessionRows } from "./session-rows.ts";
import { holdTakeover, listenerHolds, takeOver } from "./take-over.ts";

export const TAKEOVER_HINT = "claim one with: lahe session takeover <id> (requires the human's explicit request)";

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function runList(dir: string, json: boolean, streams: Streams, nowMs: number): Promise<number> {
  try {
    const store = createStore({ dir });
    await store.warmWatching(store.openSessions().map((session) => session.id));
  } catch {
    void 0;
  }
  let rows: ReturnType<typeof sessionRows>;
  try {
    rows = sessionRows({ dir, nowMs });
  } catch (error) {
    streams.err("lahe session: " + reasonOf(error) + "\n");
    return 1;
  }
  if (json) {
    for (const row of rows) streams.out(JSON.stringify(row) + "\n");
    streams.out(JSON.stringify({
      sessions: rows.length,
      open: rows.filter((row) => row.open).length,
      unanswered_ready: rows.reduce((sum, row) => sum + row.unanswered_ready, 0),
      state_dir: dir
    }) + "\n");
    return CLI_EXIT.OK;
  }
  if (rows.length === 0) {
    streams.out("no agent sessions in " + agentSessionsRoot(dir) + "\n");
    return CLI_EXIT.OK;
  }
  for (const row of rows) streams.out(rowLine(row, nowMs) + "\n");
  streams.out(TAKEOVER_HINT + "\n");
  return CLI_EXIT.OK;
}

interface Handover {
  readonly id: string;
  readonly port: number | null;
  readonly asked: { readonly id: string; readonly name: string | null; readonly request: string | null } | null;
}

async function handOver(dir: string, args: Handover, streams: Streams): Promise<number> {
  const store = createStore({ dir });
  const { asked } = args;
  let refused = asked !== null && listenerHolds(dir, store, asked, Date.now());
  const port = serverPort(dir, args.port);
  const live = refused ? null : await findAnswering(dir, port);
  const elsewhere = refused || live !== null ? null : await ourServerElsewhere(dir, port);
  if (elsewhere !== null) throw new Error(elsewhere.why);
  let session: AgentSession | null = null;
  if (!refused && asked !== null) {
    const taken = takeOver(dir, store, asked, Date.now());
    if (taken.state === "listening") refused = true;
    else session = taken.session;
  }
  if (refused) {
    process.stderr.write(
      "lahe session: agent session " + args.id + " has an agent listening to it right now, so it is not " +
        "taken over from here. A handoff of a session someone is watching is confirmed by your human from the " +
        "Library page, and the request it makes names the command to run. Ask them.\n"
    );
    return CLI_EXIT.BAD_USAGE;
  }
  if (asked === null) store.reopen(args.id);
  const ensured = await ensureServer(dir, port, {
    session: args.id,
    found: live !== null ? { state: "ours", health: live } : { state: "none" }
  });
  if (ensured.state === "failed") throw new Error(ensured.why);
  const restarted = ensured.change === "replaced" && ensured.why === "older-code";
  let note = "; shared helper already running";
  if (ensured.change === "started" || ensured.change === "replaced") {
    note = restarted ? "; shared helper restarted" : "; shared helper started";
  } else if (ensured.change === "kept") note = "; shared helper left running";
  if (session !== null) session = holdTakeover(store, session, asked?.name);
  let message =
    "agent session " + args.id + (asked !== null ? " taken over explicitly" : " reopened") + note + "\n";
  if (ensured.change === "kept") message += "  helper    " + ensured.sentence + "\n";
  else if (restarted) {
    message +=
      "  helper    " + REASON + ", so it was stopped and started again\n" +
      "            any review page open right now goes unreachable for a moment and reconnects on its own\n";
  }
  if (session !== null) {
    message +=
      "  handoff   " + String(session.handoff_rev) + "  (older lahe monitor processes exit with " +
      String(CLI_EXIT.SESSION_TAKEN_OVER) + ")\n" +
      "  catch-up  lahe status --session " + args.id + " --json\n" +
      "            handle every unanswered item before you start watching\n" +
      commandBlock({ dir, session: args.id });
  }
  streams.out(message);
  return CLI_EXIT.OK;
}

function rename(dir: string, args: Extract<SessionArgs, { readonly action: "name" | "name-from-review" }>, streams: Streams, nowMs: number | undefined): number {
  const store = createStore({ dir });
  let name: string | null;
  if (args.action === "name") name = args.name;
  else {
    const described = createReader({ dir }).describeReview(args.review, nowMs);
    if (described === null) throw new Error("no review " + JSON.stringify(args.review) + " in " + dir);
    if (described.session !== args.id) {
      throw new Error("review " + args.review + " belongs to agent session " + described.session + ", not " + args.id);
    }
    name = fitName(described.display_name);
  }
  const renamed = store.setName(args.id, name, args.action === "name" ? undefined : { source: NAME_SOURCE_PAGE });
  streams.out(
    "agent session " + args.id + (renamed.name ? " is named " + JSON.stringify(renamed.name) : " has no name now") + "\n"
  );
  return CLI_EXIT.OK;
}

async function close(dir: string, id: string, streams: Streams, nowMs: number): Promise<number> {
  const store = createStore({ dir });
  store.close(id);
  const last =
    store.openSessions().length === 0
      ? await closeLastSession(dir, id, nowMs, "the last open agent session closed")
      : ({ server: "was-not-running" } as const);
  if (last.server === "failed") throw new Error(last.why);
  streams.out(
    "agent session " + id + " closed; review history kept" +
      (last.server === "stopped" ? "; shared helper stopped" : "") +
      (last.server === "left-running" ? "; shared helper left running" + last.why : "") + "\n"
  );
  return CLI_EXIT.OK;
}

export async function runSession(args: SessionArgs, streams: Streams, nowMs: number | undefined): Promise<number> {
  const found = stateDirFrom(args.stateDir);
  if (!found.ok) {
    streams.err("lahe session: " + found.why + "\n");
    return 1;
  }
  const { dir } = found;
  if (args.action === "list") return runList(dir, args.json, streams, nowMs ?? Date.now());
  try {
    switch (args.action) {
      case "name":
      case "name-from-review":
        return rename(dir, args, streams, nowMs);
      case "close":
        return await close(dir, args.id, streams, nowMs ?? Date.now());
      case "reopen":
        return await handOver(dir, { id: args.id, port: args.port, asked: null }, streams);
      case "takeover": {
        const { id, port, name, request } = args;
        return await handOver(dir, { id, port, asked: { id, name, request } }, streams);
      }
    }
  } catch (error) {
    streams.err("lahe session: " + reasonOf(error) + "\n");
    return 1;
  }
}
