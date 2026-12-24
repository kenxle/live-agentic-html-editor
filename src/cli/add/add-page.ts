/*
 * read-when: Changing the order in which lahe add settles a review, tells the server and writes the page.
 */

import fs from "node:fs";
import path from "node:path";
import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { DEFAULT_HOST, DEFAULT_PORT } from "../../contract/helper-address.ts";
import { route } from "../../contract/routes.ts";
import { scriptTag } from "../../contract/script-tag.ts";
import { createStore, LEGACY_ID } from "../../server/sessions/agent-sessions.ts";
import { placeScriptLine, replaceScriptLine, reviewAlreadyInFile } from "../../server/sites/script-line.ts";
import { reviewDir } from "../../server/store/state-dir.ts";
import { createReviewIndex } from "../reviews/review-index.ts";
import type { ReviewIndex } from "../reviews/review-index.ts";
import { stateDirFrom } from "../server/command.ts";
import type { Streams } from "../server/command.ts";
import type { AddOptions } from "./add-options.ts";
import { addText } from "./add-text.ts";
import { copyLayerBeside, LAYER, LAYER_NAME } from "./layer-copy.ts";
import { pickReview } from "./pick-review.ts";
import type { Picked } from "./pick-review.ts";
import { reachServer, recordReview } from "./record-review.ts";
import type { Change } from "./record-review.ts";
import { removeLine } from "./remove-line.ts";
import { classify, originsFor } from "./target.ts";

const FAILED = 1;

export interface Added {
  readonly code: number;
  readonly review: string | null;
  readonly unanswered: boolean;
}
type Written = { readonly ok: true; readonly where: string } | { readonly ok: false; readonly why: string };
export type ServedBy =
  | { readonly by: "nobody" }
  | { readonly by: "lahe"; readonly notes: boolean };

function changeFor(picked: Exclude<Picked, { readonly state: "refused" }>, index: ReviewIndex): Change {
  const meta = picked.state === "reuse" ? index.get(picked.id) : null;
  if (picked.state === "new" || meta === null) return { made: "new" };
  return { made: "reused", id: picked.id, meta, adopt: picked.adopt };
}

function whySessionIsShut(dir: string, session: string): string | null {
  try {
    createStore({ dir }).requireOpen(session);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function lineIn(target: string): { readonly page: string; readonly carried: string | null } {
  const page = fs.readFileSync(target, "utf8");
  return { page, carried: reviewAlreadyInFile(page) || null };
}

function writeLine(target: string, carried: string | null, tag: string): Written {
  const again = ". Run the same command again.";
  try {
    const now = lineIn(target);
    if (now.carried !== carried) {
      return { ok: false, why: target + " was given another script line while this ran, so nothing was written into it" + again };
    }
    copyLayerBeside(target);
    const placed = replaceScriptLine(now.page, tag) ?? placeScriptLine(now.page, tag);
    fs.writeFileSync(target, placed.html);
    return { ok: true, where: placed.where };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return { ok: false, why: "the script line could not be written into " + target + " (" + why + ")" + again };
  }
}

export async function addPage(options: AddOptions, served: ServedBy, streams: Streams, known: ReviewIndex | null = null): Promise<Added> {
  const stop = (why: string, unanswered = false): Added => {
    streams.err("lahe add: " + why + "\n");
    return { code: FAILED, review: null, unanswered };
  };
  const target = path.resolve(options.target);
  if (!fs.existsSync(target)) return stop("there is nothing at " + target);
  if (options.remove) return { code: removeLine(target, options.stateDir, streams), review: null, unanswered: false };
  if (!fs.existsSync(LAYER)) {
    return stop("the built library is missing (" + LAYER + ").\nBuild it once with `npm run build:layer`, then run add again.");
  }
  const isServed = served.by === "lahe";
  const seen = classify(target);
  const kind = seen === "static-folder" && !isServed ? "dev-server" : seen;
  const found = stateDirFrom(options.stateDir);
  if (!found.ok) return stop(found.why);
  const { dir } = found;
  const session = options.session ?? LEGACY_ID;
  const shut = options.session === null ? null : whySessionIsShut(dir, options.session);
  if (shut !== null) return stop(shut);

  const { origins, note } = originsFor(kind, options.origins, isServed);
  const carried = kind === "static" ? lineIn(target).carried : null;
  const index = known ?? createReviewIndex(dir);
  const pick = (): Picked => pickReview(options, { dir, target, carried, index, nowMs: Date.now() });
  let picked = pick();
  if (picked.state === "refused") return stop(picked.why);

  const port = options.port ?? DEFAULT_PORT;
  const server = await reachServer(dir, port, session);
  if (server.state === "failed") return stop(server.why, server.unanswered);
  if (picked.state === "new") {
    index.again();
    picked = pick();
    if (picked.state === "refused") return stop(picked.why);
  }
  const change = changeFor(picked, index);
  const recorded = await recordReview(
    change,
    {
      dir,
      port,
      session,
      origins,
      targetPath: target,
      sourcePath: options.source === null || options.source === "" ? null : path.resolve(options.source),
      sourceHint: options.source === "" ? null : options.source,
      pagePath: kind === "static" ? path.basename(target) : options.target,
      only: options.only,
      notes: isServed && served.notes,
      served: isServed
    },
    server
  );
  if (recorded.state === "failed") return stop(recorded.why, recorded.unanswered);

  const helper = "http://" + DEFAULT_HOST + ":" + String(port);
  const writesPage = kind === "static" && !isServed;
  const tag = {
    src: helper + route("library.get").path,
    review: recorded.id,
    token: recorded.token,
    helper,
    fallback: (writesPage ? "" : "/") + LAYER_NAME
  };
  const placed = writesPage ? writeLine(target, carried, scriptTag(tag)) : null;
  if (placed?.ok === false) return stop(placed.why);
  streams.out(
    addText({
      options: { target: options.target, source: options.source === "" ? null : options.source },
      target,
      kind,
      session,
      reviewDir: reviewDir(dir, recorded.id),
      recorded,
      reuseWhy: picked.state === "reuse" ? picked.why : null,
      tag,
      origins,
      originNote: note,
      placed: placed?.where ?? null,
      served: isServed,
      carriesLine: carried !== null,
      onlyThisPage: options.only || (change.made === "reused" && change.meta.only_recorded_pages === true)
    })
  );
  return { code: CLI_EXIT.OK, review: recorded.id, unanswered: recorded.unconfirmed !== null };
}
