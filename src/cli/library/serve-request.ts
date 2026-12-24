/*
 * read-when: Changing which document lahe library serve may serve for a Library request.
 */

import childProcess from "node:child_process";
import fs from "node:fs";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { legacyPickupNote } from "../../contract/library.ts";
import type { ReviewKind } from "../../contract/library-list.ts";
import { createReader } from "../../server/library/reader.ts";
import { ACTION, createQueue } from "../../server/library/requests.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import { BIN } from "../server/clone.ts";
import type { Streams } from "../server/command.ts";
import type { ServeArgs } from "./library-args.ts";

export type ServeTarget =
  | { readonly state: "serve"; readonly target: string; readonly adopt: string | null }
  | { readonly state: "refused"; readonly why: string };

export interface DescribedForServe {
  readonly kind: ReviewKind;
  readonly path: string | null;
  readonly verified_path: string | null;
  readonly review: string;
  readonly candidate: string | null;
}

function refused(why: string): ServeTarget {
  return { state: "refused", why };
}

function statOf(file: string | null): fs.Stats | null {
  try {
    const stat = file === null ? null : fs.statSync(file);
    return stat !== null && (stat.isFile() || stat.isDirectory()) ? stat : null;
  } catch {
    return null;
  }
}

function legacyTarget(described: DescribedForServe, uid: number | null): ServeTarget {
  const { path: file, verified_path: verified, review } = described;
  const stat = statOf(file);
  if (stat === null) return refused("its document is gone; answer refused");
  if (verified === null || verified !== file) {
    return refused("its recorded file does not hold this review's script line; answer refused");
  }
  if (uid !== null && stat.uid !== uid) return refused("its document belongs to another user; answer refused");
  return { state: "serve", target: verified, adopt: review };
}

export function serveTarget(described: DescribedForServe | null, uid: number | null): ServeTarget {
  if (described === null) return refused("its review is gone; answer refused");
  switch (described.kind) {
    case "legacy":
      return legacyTarget(described, uid);
    case "worktree":
      return described.candidate === null
        ? refused("its worktree is gone and no main-repo copy passes the checks; answer refused")
        : { state: "serve", target: described.candidate, adopt: null };
    case "static":
    case "dev-server":
      return refused(
        "its row is kind " + described.kind + ": serve is for legacy and worktree rows. " +
          (described.kind === "static" ? "Take the session over instead" : "Answer refused")
      );
  }
}

function runReview(argv: readonly string[], streams: Streams): Promise<number> {
  return new Promise((resolve) => {
    const child = childProcess.spawn(process.execPath, [BIN, "review", ...argv], { stdio: ["ignore", "pipe", "pipe"], shell: false });
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      streams.out(text);
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      streams.err(text);
    });
    child.on("error", (error) => {
      streams.err("lahe library serve: " + error.message + "\n");
      resolve(1);
    });
    child.on("close", (code) => {
      resolve(code ?? 1);
    });
  });
}

export async function serveRequest(args: ServeArgs, dir: string, streams: Streams, nowMs: number): Promise<number> {
  const { request: id, session, stateDir, port } = args;
  const stop = (why: string): number => {
    streams.err("lahe library serve: " + why + "\n");
    return CLI_EXIT.BAD_USAGE;
  };
  const request = createQueue({ dir }).pendingFor(session, nowMs).find((one) => one.id === id);
  if (request === undefined) return stop("no pending Library request " + id + " for agent session " + session);
  if (request.action !== ACTION.PICKUP) return stop("request " + id + " is a " + request.action + ", not a pickup");
  const described = createReader({ dir }).describeReview(request.review, nowMs);
  const chosen = serveTarget(described, process.getuid?.() ?? null);
  if (chosen.state === "refused") return stop("request " + id + ": " + chosen.why);
  const code = await runReview(
    [
      chosen.target, "--session", session,
      ...(chosen.adopt === null ? [] : ["--review", chosen.adopt, "--adopt"]),
      ...(stateDir === null || stateDir === "" ? [] : ["--state-dir", stateDir]),
      ...(port === null ? [] : ["--port", String(port)])
    ],
    streams
  );
  if (code === CLI_EXIT.OK) {
    createStore({ dir }).touchActivity(session);
    if (chosen.adopt !== null) streams.out(legacyPickupNote(request.review) + "\n");
  }
  return code;
}
