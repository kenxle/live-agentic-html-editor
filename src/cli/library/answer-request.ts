/*
 * read-when: Changing how an agent answers a Library request, or what lahe library answer says when it is refused.
 */

import { CLI_EXIT } from "../../contract/agent-commands.ts";
import { CATALOG } from "../../contract/library.ts";
import { ANSWER_STATUSES, createQueue } from "../../server/library/requests.ts";
import type { Answered } from "../../server/library/requests.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import { visible } from "../../server/store/helper-log.ts";
import type { Streams } from "../server/command.ts";
import type { AnswerArgs } from "./library-args.ts";

function whyRefused({ request: id, session }: AnswerArgs, refused: Extract<Answered, { readonly ok: false }>): string {
  switch (refused.reason) {
    case "unknown":
      return "no Library request " + id + ". Request ids are in the catalog_requests section of the drain";
    case "not_for":
      return "request " + id + " is for agent session " + refused.request.for + ", not " + session;
    case "expired":
      return "request " + id + " has expired (" + refused.expired.reason + "); the Library row already says nobody answered";
    case "answered": {
      const { answered_at: at, status, text } = refused.first;
      return "request " + id + " was already answered at " + at + ": " + status + ": " + visible(text);
    }
    case "too_long":
      return "--text is at most " + String(CATALOG.ANSWER_TEXT_MAX) + " characters";
    case "bad_status":
      return "--status must be " + ANSWER_STATUSES.join(" or ");
  }
}

export function answerRequest(args: AnswerArgs, dir: string, streams: Streams, nowMs: number): number {
  const { request: id, session: by, status, text } = args;
  const answered = createQueue({ dir }).answer({ id, by, status, text }, nowMs);
  if (!answered.ok) {
    streams.err("lahe library answer: " + whyRefused(args, answered) + "\n");
    return CLI_EXIT.BAD_USAGE;
  }
  createStore({ dir }).touchActivity(by);
  streams.out("answered " + id + ": " + status + "\n");
  return CLI_EXIT.OK;
}
