/*
 * read-when: Writing a test that runs lahe add or lahe review in this process, against a real server or a made-up program on its port.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { addPage } from "../../../../src/cli/add/add-page.ts";
import type { Added } from "../../../../src/cli/add/add-page.ts";
import { parseAdd } from "../../../../src/cli/add/add-options.ts";
import type { Streams } from "../../../../src/cli/server/command.ts";
import { ensureServer } from "../../../../src/cli/server/ensure-server.ts";
import { HEADER } from "../../../../src/contract/headers.ts";
import { route } from "../../../../src/contract/routes.ts";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { createReviews } from "../../../../src/server/store/reviews.ts";
import type { NewReview } from "../../../../src/server/store/review-changes.ts";
import type { Review } from "../../../../src/server/store/review-record.ts";
import { folder, listening, sharedPort } from "../server/rig.ts";
import type { Answer, Port } from "../server/rig.ts";

export const PAGE = "<!doctype html>\n<html>\n  <body>\n    <p>One paragraph.</p>\n  </body>\n</html>\n";

export interface World {
  readonly dir: string;
  readonly docs: string;
  readonly page: string;
}

export interface Said extends Streams {
  readonly text: () => string;
  readonly wrong: () => string;
}

export function world(t: TestContext): World {
  const docs = folder(t);
  const page = path.join(docs, "page.html");
  fs.writeFileSync(page, PAGE);
  return { dir: folder(t), docs, page };
}

export function said(): Said {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out: (text) => out.push(text),
    err: (text) => err.push(text),
    text: () => out.join(""),
    wrong: () => err.join("")
  };
}

export async function realServer(w: World): Promise<number> {
  const port = await sharedPort();
  const up = await ensureServer(w.dir, port);
  assert.equal(up.state, "running", JSON.stringify(up));
  return port;
}

export function onDisk(w: World, review: NewReview): Review {
  return createReviews({ dir: w.dir, log: createEventLog({ dir: w.dir }) }).create(review);
}

export function metaOf(w: World, id: string): Record<string, unknown> {
  const meta: unknown = JSON.parse(fs.readFileSync(path.join(w.dir, "reviews", id, "meta.json"), "utf8"));
  assert.ok(typeof meta === "object" && meta !== null);
  return { ...meta };
}

export function reviewsIn(w: World): readonly string[] {
  const root = path.join(w.dir, "reviews");
  return fs.existsSync(root) ? fs.readdirSync(root) : [];
}

export async function add(w: World, port: number, streams: Streams, ...argv: string[]): Promise<Added> {
  const parsed = parseAdd([w.page, "--port", String(port), "--state-dir", w.dir, ...argv]);
  assert.equal(parsed.state, "ok", JSON.stringify(parsed));
  return addPage(parsed.options, { by: "nobody" }, streams);
}

export interface Keeper extends Port {
  readonly secrets: readonly string[];
}

export async function secretKeeper(t: TestContext, health: Answer, answer: Answer, onPort = 0): Promise<Keeper> {
  const secrets: string[] = [];
  const server = await listening(t, (response, nth, request) => {
    for (const name of [HEADER.TOKEN, HEADER.CLI_SECRET]) {
      const sent = request.headers[name];
      if (typeof sent === "string") secrets.push(sent);
    }
    (request.url === route("health").path ? health : answer)(response, nth, request);
  }, onPort);
  return { ...server, secrets };
}
