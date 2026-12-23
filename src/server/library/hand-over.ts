/*
 * read-when: Changing Pick this up or Launch, or when the Library says one failed that went through.
 */

import type { HandOver } from "../../contract/library-list.ts";
import { CATALOG_LOG } from "../../contract/library.ts";
import type { Answered, Failed } from "../http/route-types.ts";
import { LEGACY_ID } from "../sessions/agent-sessions.ts";
import { cleanName, fitName, handoffName, NAME_SOURCE_PAGE } from "../sessions/session-names.ts";
import { whyOf } from "../store/found-file.ts";
import type { RequestBody } from "./action-bodies.ts";
import { alreadyTheirs, failed, liveAgent, logAction, logCannotTell, ownedByUser, planFrom, watchedByAnother } from "./action-parts.ts";
import type { ActionParts } from "./action-parts.ts";
import { handoffFor, launchRoot, projectFolder } from "./launch-handoff.ts";
import type { DescribedReview } from "./listed-parts.ts";
import { ACTION, ANSWER_STATUS, LAUNCHER_FOR } from "./requests.ts";
import type { Appended, NewAnswer } from "./requests.ts";

export type Asked =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly code: "PROTO_REQUEST_PENDING" | "PROTO_QUEUE_FULL" | "PROTO_BAD_REQUEST"; readonly detail?: string }
  | { readonly ok: false; readonly code: "not_written"; readonly detail: string };

export interface OwedAnswers {
  answer(answer: NewAnswer, nowMs: number): void;
  settle(nowMs: number): void;
}

interface Owed {
  readonly answer: NewAnswer;
  readonly atMs: number;
}

export function createOwedAnswers(parts: ActionParts): OwedAnswers {
  const owed = new Map<string, Owed>();

  function write(id: string, entry: Owed, nowMs: number): void {
    try {
      parts.queue.answer(entry.answer, entry.atMs);
      owed.delete(id);
    } catch (error) {
      if (!owed.has(id)) {
        parts.log("catalog launch " + id + ": its answer could not be written (" + whyOf(error) + "). It is tried again", nowMs);
      }
      owed.set(id, entry);
    }
  }

  return {
    answer(answer, nowMs) {
      write(typeof answer.id === "string" ? answer.id : "", { answer, atMs: nowMs }, nowMs);
    },
    settle(nowMs) {
      for (const [id, entry] of owed) write(id, entry, nowMs);
    }
  };
}

export function ask(parts: ActionParts, action: HandOver, described: DescribedReview, forWhom: string, nowMs: number): Asked {
  let appended: Appended;
  try {
    appended = parts.queue.append({ action, review: described.review, session: described.session, for: forWhom }, nowMs);
  } catch (error) {
    return { ok: false, code: "not_written", detail: whyOf(error) };
  }
  if (appended.ok) return { ok: true, id: appended.request.id };
  if (appended.code !== "BAD_REQUEST") return { ok: false, code: appended.code };
  return { ok: false, code: "PROTO_BAD_REQUEST", detail: appended.message || "the request could not be queued" };
}

function refusedAsk(asked: Exclude<Asked, { readonly ok: true }>): Failed {
  if (asked.code === "not_written") throw new Error(asked.detail);
  return failed(asked.code, asked.detail);
}

export function settleMoved(parts: ActionParts, described: DescribedReview, nowMs: number): Failed | null {
  const site = described.site;
  if (site?.moved !== true) return null;
  if (!ownedByUser(parts, described)) return failed("PROTO_NOT_OPENABLE", "not owned by the current user, or not on disk");
  const plan = planFrom(site);
  if (plan === null) return null;
  try {
    parts.pages.bindPlan(plan);
  } catch (error) {
    return failed("PROTO_NOT_OPENABLE", "the document could not be given an address: " + whyOf(error));
  }
  const holder = parts.pages.holderOf(plan.file, described.review);
  if (!holder.known) {
    logCannotTell(parts, described.review, holder.why, nowMs);
  } else if ((holder.review === null || holder.review === described.review) && !described.retired) {
    parts.pages.stamp(described.review, nowMs);
    parts.pages.recordMoved(described.review, { ...plan, moved: true });
  }
  return null;
}

function namedAfterDocument(parts: ActionParts, described: DescribedReview): string | null {
  if (described.session === LEGACY_ID) return null;
  try {
    const current = parts.sessions.read(described.session);
    if (cleanName(current?.name) === null) {
      parts.sessions.setName(described.session, fitName(described.display_name), { source: NAME_SOURCE_PAGE });
    }
    return handoffName(parts.sessions.read(described.session));
  } catch {
    return null;
  }
}

async function launchByServer(
  parts: ActionParts,
  owed: OwedAnswers,
  described: DescribedReview,
  body: RequestBody,
  nowMs: number
): Promise<Answered | Failed> {
  if (described.watching !== null && !body.confirmed) return failed("PROTO_CONFIRM_NEEDED");
  const settled = settleMoved(parts, described, nowMs);
  if (settled !== null) return settled;
  const asked = ask(parts, ACTION.LAUNCH, described, LAUNCHER_FOR, nowMs);
  if (!asked.ok) return refusedAsk(asked);
  logAction(parts, CATALOG_LOG.ACTION.LAUNCH, described, nowMs);
  const name = namedAfterDocument(parts, described);
  const request = { id: asked.id, session: described.session };
  const handoff = handoffFor(parts.dir, described, request, name);
  if (handoff === null) {
    owed.answer({ id: asked.id, by: LAUNCHER_FOR, status: ANSWER_STATUS.REFUSED, text: "No hand-off message for this row." }, nowMs);
    return failed("PROTO_NO_LAUNCH", described.kind);
  }
  const result = await parts.launcher.launch(request, handoff, projectFolder(launchRoot(described)));
  owed.answer(
    { id: asked.id, by: LAUNCHER_FOR, status: result.ok ? ANSWER_STATUS.DONE : ANSWER_STATUS.REFUSED, text: result.text },
    nowMs
  );
  return { status: 200, body: { request_id: asked.id, launched: result.ok, text: result.text } };
}

export async function requestReview(
  parts: ActionParts,
  owed: OwedAnswers,
  body: RequestBody,
  nowMs: number
): Promise<Answered | Failed> {
  owed.settle(nowMs);
  const described = parts.reader.describeReview(body.review, nowMs);
  if (described === null) return failed("PROTO_NOT_OPENABLE", "unknown review");
  if (described.openable === "missing") return failed("PROTO_NOT_OPENABLE", "missing");
  const launching = body.action === ACTION.LAUNCH;
  if (launching && (described.kind === "legacy" || (described.kind === "worktree" && !described.candidate))) {
    return failed("PROTO_NO_LAUNCH", described.kind);
  }
  if (launching && parts.launcher.available()) return launchByServer(parts, owed, described, body, nowMs);
  const agent = liveAgent(parts, nowMs);
  if (agent === null) return failed("PROTO_NO_AGENT");
  if (!launching && described.openable === "yes" && alreadyTheirs(described, agent)) {
    return settleMoved(parts, described, nowMs) ?? { status: 200, body: { request_id: null } };
  }
  if (watchedByAnother(described, agent) && !body.confirmed) return failed("PROTO_CONFIRM_NEEDED");
  const settled = settleMoved(parts, described, nowMs);
  if (settled !== null) return settled;
  const asked = ask(parts, body.action, described, agent.session, nowMs);
  if (!asked.ok) return refusedAsk(asked);
  logAction(parts, launching ? CATALOG_LOG.ACTION.LAUNCH : CATALOG_LOG.ACTION.PICKUP, described, nowMs);
  return { status: 200, body: { request_id: asked.id } };
}
