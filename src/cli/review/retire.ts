/*
 * read-when: Changing lahe review retire.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { HEADER } from "../../contract/headers.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import { readCliSecret } from "../../server/sites/cli-secret.ts";
import { visible } from "../../server/store/helper-log.ts";
import { askOurs } from "../server/ask-ours.ts";
import type { Asked } from "../server/ask-server.ts";
import { stateDirFrom } from "../server/command.ts";
import type { Streams } from "../server/command.ts";
import { findAnswering, serverPort, whyUnusable } from "../server/find-server.ts";

interface Retiring {
  readonly review: SafeId;
  readonly session: SafeId;
  readonly port: number | null;
  readonly stateDir: string | null;
}

function parse(argv: readonly string[]): Retiring | { readonly why: string } {
  let review: string | undefined;
  let session: string | undefined;
  let port = Number.NaN;
  let stateDir: string | null = null;
  const left = [...argv];
  for (let arg = left.shift(); arg !== undefined; arg = left.shift()) {
    if (arg === "--session") session = left.shift();
    else if (arg === "--port") port = Number(left.shift());
    else if (arg === "--state-dir") stateDir = left.shift() ?? null;
    else if (review === undefined || review === "") review = arg;
    else return { why: "lahe review retire: unexpected argument " + JSON.stringify(arg) };
  }
  if (!isSafeId(review) || !isSafeId(session)) return { why: "usage: lahe review retire <review-id> --session <id>" };
  return { review, session, port: Number.isInteger(port) && port > 0 ? port : null, stateDir };
}

async function askToRetire(dir: string, port: number, { review, session }: Retiring): Promise<Asked> {
  const secret = readCliSecret(dir);
  const health = secret === null ? null : await findAnswering(dir, port);
  if (secret === null || health === null) return { state: "nobody" };
  const question = {
    dir,
    port,
    route: "review.retire",
    about: "review.retire, review " + review,
    headers: { [HEADER.CLI_SECRET]: secret },
    body: { review, session },
    session,
    anyAnswer: true
  } as const;
  return askOurs(question, health);
}

function whyRefused(review: string, asked: Extract<Asked, { readonly state: "refused" }>): string {
  if (asked.code === "PROTO_NOT_OWNER") {
    return "review " + review + " belongs to another agent session, so this session cannot retire it. Ask your human.";
  }
  if (asked.code === "PROTO_UNKNOWN_REVIEW") return "there is no review " + review;
  return "the helper refused (status " + String(asked.status) + ")";
}

export async function retireReview(argv: readonly string[], streams: Streams): Promise<number> {
  const asking = parse(argv);
  if ("why" in asking) {
    streams.err(asking.why + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  const stop = (why: string, code: number): number => {
    streams.err("lahe review retire: " + why + "\n");
    return code;
  };
  const found = stateDirFrom(asking.stateDir);
  if (!found.ok) return stop(found.why, 1);
  const { dir } = found;
  const port = serverPort(dir, asking.port);
  let asked: Asked;
  try {
    asked = await askToRetire(dir, port, asking);
  } catch (error) {
    return stop(error instanceof Error ? error.message : String(error), CLI_EXIT.HELPER_UNREACHABLE);
  }
  switch (asked.state) {
    case "nobody":
      return stop("no helper is running for " + dir + "; start one with lahe serve", CLI_EXIT.HELPER_UNREACHABLE);
    case "silent":
      return stop(whyUnusable(dir, port, asked), CLI_EXIT.HELPER_UNREACHABLE);
    case "refused":
      return stop(whyRefused(asking.review, asked), 1);
    case "answered": {
      const at = isJsonObject(asked.body) ? asked.body["retired_at"] : undefined;
      streams.out(
        "review " + asking.review + " retired at " + visible(at) + ". Its log is kept; `lahe review` of its file makes a new review.\n"
      );
      return CLI_EXIT.OK;
    }
  }
}
