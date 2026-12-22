/*
 * read-when: A Library page unit test needs the helper's answer to an action.
 */

import type { Answer } from "../../../../../src/browser/library-page/answers.ts";
import type { JsonObject } from "../../../../../src/contract/json-object.ts";

export function ok(body: JsonObject): Answer {
  return { ok: true, body };
}

export function refusal(status: number, code: string | null, message: string | null = "m.", remedy: string | null = "r."): Answer {
  return { ok: false, reason: "refused", status, code, message, remedy };
}

export const NO_ANSWER: Answer = { ok: false, reason: "no-answer" };
