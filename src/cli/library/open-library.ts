/*
 * read-when: Changing how lahe library starts the server, makes or attaches an agent session, or what it prints.
 */

import { CLI_EXIT, stateDirFlag } from "../../contract/agent-commands.ts";
import { DEFAULT_PORT } from "../../contract/helper-address.ts";
import { CATALOG } from "../../contract/library.ts";
import { writeAttach } from "../../server/library/attach.ts";
import { createQueue } from "../../server/library/requests.ts";
import type { AttachedNow } from "../../server/library/requests.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import type { SessionStore } from "../../server/sessions/agent-sessions.ts";
import { commandBlock } from "../../server/sessions/command-block.ts";
import { readyOrNull } from "../../server/store/ready-reading.ts";
import { flagFor, readyPath } from "../../server/store/state-dir.ts";
import type { Streams } from "../server/command.ts";
import type { Ensured } from "../server/ensure-server.ts";
import { libraryUrl } from "./library-address.ts";
import type { PrintArgs } from "./library-args.ts";

export type StartServer = (dir: string, port: number, options: { readonly session: string }) => Promise<Ensured>;

function whyOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sessionFor(store: SessionStore, { session, name }: PrintArgs): string {
  if (session !== null) {
    store.requireOpen(session);
    if (name !== null) store.setName(session, name);
    return session;
  }
  const { id } = store.create({ created_by: CATALOG.CREATED_BY_LIBRARY, name: name ?? undefined });
  store.wake.ensure(id);
  return id;
}

function whoIsThere(attached: AttachedNow | null): string {
  if (attached === null) return "no agent. Run lahe library to attach one";
  const who = attached.name ? attached.name + " (" + attached.session + ")" : attached.session;
  return who + (attached.watching ? "" : ". Its monitor is not running, so it will not hear requests");
}

export async function openLibrary(args: PrintArgs, dir: string, streams: Streams, nowMs: number, start: StartServer): Promise<number> {
  const store = createStore({ dir });
  const isNew = args.session === null;
  const stop = (why: string, code: number): number => {
    streams.err("lahe library: " + why + "\n");
    return code;
  };
  let session: string;
  try {
    session = sessionFor(store, args);
  } catch (error) {
    return stop(whyOf(error), CLI_EXIT.BAD_USAGE);
  }
  const giveBack = (why: string): number => {
    if (isNew) store.close(session);
    return stop(why, CLI_EXIT.HELPER_UNREACHABLE);
  };
  let ensured: Ensured;
  try {
    ensured = await start(dir, args.port ?? DEFAULT_PORT, { session });
  } catch (error) {
    return giveBack(whyOf(error));
  }
  if (ensured.state === "failed") return giveBack(ensured.why);
  const started = ensured.change === "started" || ensured.change === "replaced";
  const keptForReviewer = ensured.change === "kept" ? ensured.sentence : null;
  const ready = readyOrNull(dir);
  if (ready === null) return giveBack("the helper is up but " + readyPath(dir) + " names no port");
  writeAttach(dir, session, nowMs);
  const url = libraryUrl(ready);
  const attached = createQueue({ dir }).readAttached(nowMs);
  if (args.json) {
    streams.out(JSON.stringify({ url, attached, helper_started: started, session, session_created: isNew }) + "\n");
    return CLI_EXIT.OK;
  }
  const again = "            next time, run: lahe library --session " + session + stateDirFlag(flagFor(dir)) + "\n";
  streams.out(
    (isNew ? "session   " + session + "  (started for this agent)\n" + again : "") +
      "Library   " + url + "\n" +
      "attached  " + whoIsThere(attached) + "\n" +
      (keptForReviewer ? "helper    " + keptForReviewer + "\n" : "") +
      "open it   open " + url + "\n" +
      (isNew ? commandBlock({ dir, session }) : "")
  );
  return CLI_EXIT.OK;
}
