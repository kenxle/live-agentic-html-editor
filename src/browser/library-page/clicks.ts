/*
 * read-when: Changing what a click on Open, Pick this up or Launch does before anything is sent.
 */

import type { HandOver } from "../../contract/library-list.ts";
import { liveAgent } from "./agents.ts";
import type { Library } from "./library.ts";
import { isOpening } from "./state.ts";
import type { ClickAction, PageState } from "./state.ts";
import { TEXT, fill } from "./wording.ts";

export interface OpenBody {
  readonly review: string;
  readonly handoff: boolean;
  readonly confirmed: boolean;
}

export interface RequestBody {
  readonly review: string;
  readonly action: HandOver;
  readonly confirmed: boolean;
}

export type Decision =
  | { readonly kind: "none" }
  | { readonly kind: "handoff" }
  | { readonly kind: "already"; readonly text: string }
  | { readonly kind: "confirm"; readonly action: ClickAction }
  | { readonly kind: "open"; readonly tab: boolean; readonly body: OpenBody }
  | { readonly kind: "request"; readonly body: RequestBody };

export interface Choice {
  readonly confirmed?: boolean;
  readonly read?: boolean;
}

export function decide(library: Library | null, state: PageState, reviewId: string, action: ClickAction, choice: Choice = {}): Decision {
  const entry = library?.byReview.get(reviewId);
  if (library === null || entry === undefined || entry.review.openable === "missing") return { kind: "none" };
  if (isOpening(state, reviewId)) return { kind: "none" };
  const { review, session } = entry;
  const agent = liveAgent(library.attached);
  const viaAgent = review.openable === "via-agent";
  const waiting = review.request?.state === "waiting";
  const watching = session.watching;
  const watchedByOther = watching !== null && agent !== null && watching.session !== agent.session;
  const confirmed = choice.confirmed === true;
  const by = review.request?.by_name ?? "";
  const already: Decision = { kind: "already", text: fill(TEXT.ALREADY_WAITING, { agent: by === "" ? (agent?.name ?? "the agent") : by }) };

  if (action === "open") {
    if (viaAgent && agent === null) return { kind: "handoff" };
    if (choice.read === true && !viaAgent) return { kind: "open", tab: true, body: { review: reviewId, handoff: false, confirmed: false } };
    if (viaAgent && waiting) return already;
    const handoff = agent !== null && !waiting;
    if (handoff && watchedByOther && !confirmed) return { kind: "confirm", action };
    return { kind: "open", tab: !viaAgent, body: { review: reviewId, handoff, confirmed } };
  }

  const launchesHere = action === "launch" && library.launchesDirectly;
  if (!launchesHere && agent === null) return { kind: "handoff" };
  if (waiting) return already;
  if ((launchesHere ? watching !== null : watchedByOther) && !confirmed) return { kind: "confirm", action };
  return { kind: "request", body: { review: reviewId, action, confirmed } };
}
