/*
 * read-when: Work is posted late, twice or not at all.
 */

import { tolerateStorageQuota } from "../../../../contract/failures.ts";
import type { Failure } from "../../../../contract/failures.ts";
import { FLUSH } from "../../../../contract/flush.ts";
import type { ImmediateFlushReason } from "../../../../contract/flush.ts";
import type { QueuedEvent } from "../../storage/outbox.ts";
import type { Store } from "../../storage/store.ts";
import { UNLOAD_MAX_BYTES } from "./post-plan.ts";
import type { PostPlan, PostPlanner, Reason } from "./post-plan.ts";
import { namesAny, parsePostAnswer } from "./refusals.ts";
import type { Refusals } from "./refusals.ts";
import type { Answer, Requests } from "./requests.ts";

export const BACKOFF_MS = [250, 500, 1000, 2000, 5000, 10000, 30000] as const;

export type StoppedBy = "blocked" | "retired" | "older_server";

export type FlushOutcome =
  | "posted"
  | "nothing"
  | "busy"
  | "held"
  | "waiting"
  | "retrying"
  | "oversize"
  | "failed"
  | "timed_out"
  | "left"
  | StoppedBy;

export interface FlushResult {
  readonly outcome: FlushOutcome;
  readonly sent: number;
  readonly remaining: number;
  readonly busy?: true;
  readonly oversize?: true;
  readonly waitedMs?: number;
}

export interface PosterCounters {
  readonly posts: number;
  readonly postsFailed: number;
  readonly acknowledged: number;
}

export interface Poster {
  flush: (reason?: Reason) => Promise<FlushResult>;
  flushNow: (reason: ImmediateFlushReason) => Promise<FlushResult>;
  schedule: (delayMs: number, reason?: Reason) => void;
  drain: () => Promise<FlushResult>;
  pollAnswered: () => void;
  reachableAgain: () => void;
  noteWrite: () => void;
  untakenSince: () => number | null;
  dueSince: () => number | null;
  counters: () => PosterCounters;
  state: () => "idle" | "in_flight" | "retrying" | "refused";
  stop: () => void;
}

type Resting = { readonly kind: "empty" | "held" } | { readonly kind: "wait"; readonly until: number };
type Sendable = Extract<PostPlan, { readonly kind: "post" }>;

const NAMES_NONE = { error: { message: "the answer names none of the events sent" } };

export function backoffFor(tries: number): number {
  return BACKOFF_MS[tries] ?? BACKOFF_MS[BACKOFF_MS.length - 1] ?? 0;
}

export function createPoster(options: {
  readonly review: string;
  readonly store: Pick<Store, "pendingEvents" | "pendingCount" | "acknowledge" | "markAcknowledged" | "isHeld">;
  readonly planner: PostPlanner;
  readonly refusals: Refusals;
  readonly requests: Requests;
  readonly stoppedBy: () => StoppedBy | null;
  readonly isLeaving: () => boolean;
  readonly onAccepted: (count: number) => void;
  readonly onAnswer: (answer: Answer, sentAt: number) => void;
  readonly onStillWaiting: (sentAt: number) => void;
  readonly onQueueChanged: () => void;
  readonly onFailure: (failure: Failure) => void;
}): Poster {
  const { review, store, planner, refusals, requests, stoppedBy, isLeaving, onFailure } = options;
  const inFlight = new Set<string>();
  const out = new Set<Promise<FlushResult>>();
  let armed: { readonly timer: ReturnType<typeof setTimeout>; readonly due: number; readonly reason: Reason } | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let tries = 0;
  let askedAgain: { readonly since: number; readonly reason: Reason } | null = null;
  let resting: Resting | null = null;
  let untaken: number | null = null;
  let due: number | null = null;
  let posts = 0;
  let postsFailed = 0;
  let acknowledged = 0;

  function result(outcome: FlushOutcome, sent = 0): FlushResult {
    return { outcome, sent, remaining: store.pendingCount(review) };
  }

  function stronger(one: Reason, other: Reason): Reason {
    return one === "ordinary" ? other : one;
  }

  function disarm(): void {
    if (armed !== null) clearTimeout(armed.timer);
    armed = null;
  }

  function schedule(delayMs: number, reason: Reason = "ordinary"): void {
    const at = Date.now() + delayMs;
    if (armed !== null && armed.due <= at) {
      armed = { ...armed, reason: stronger(armed.reason, reason) };
      return;
    }
    const asked = armed === null ? reason : stronger(reason, armed.reason);
    disarm();
    const timer = setTimeout(() => {
      const why = armed?.reason;
      armed = null;
      void flush(why);
    }, delayMs);
    armed = { timer, due: at, reason: asked };
  }

  function clearRetry(): void {
    if (retry !== null) clearTimeout(retry);
    retry = null;
  }

  function scheduleRetry(): void {
    if (retry !== null || isLeaving() || stoppedBy() !== null) return;
    retry = setTimeout(() => {
      retry = null;
      void flush();
    }, backoffFor(tries));
    tries += 1;
  }

  function nextPlan(reason: Reason, held: boolean): PostPlan {
    const facts = {
      now: Date.now(),
      reason,
      held,
      inFlight,
      unloadBytesLeft: UNLOAD_MAX_BYTES - requests.keepaliveInFlight()
    };
    let queue: readonly QueuedEvent[] = store.pendingEvents(review);
    let plan = planner.plan(queue, facts);
    while (plan.kind === "never_fits") {
      const { event } = plan;
      refusals.tooBig(event);
      tolerateStorageQuota(() => {
        store.acknowledge(review, [event.event_id]);
      }, onFailure);
      queue = queue.filter((queued) => queued !== event);
      plan = planner.plan(queue, facts);
    }
    return plan;
  }

  function rest(next: Resting, outcome: FlushOutcome): FlushResult {
    resting = next;
    if (out.size === 0) due = null;
    options.onQueueChanged();
    return result(outcome);
  }

  function flush(reason: Reason = "ordinary"): Promise<FlushResult> {
    if (out.size > 0 && reason !== "page_leaving") {
      const again = reason === "everything" ? "leaving_box" : reason;
      askedAgain = askedAgain === null
        ? { since: Date.now(), reason: again }
        : { since: askedAgain.since, reason: stronger(askedAgain.reason, again) };
      return Promise.resolve({ ...result("busy"), busy: true });
    }
    const stopped = stoppedBy();
    if (stopped !== null) return Promise.resolve(result(stopped));
    const leaving = reason === "page_leaving" || isLeaving();
    const plan = nextPlan(leaving ? "page_leaving" : reason, reason !== "everything" && store.isHeld(review));
    switch (plan.kind) {
      case "never_fits":
      case "nothing":
        return Promise.resolve(rest({ kind: "empty" }, "nothing"));
      case "held":
        return Promise.resolve(rest({ kind: "held" }, "held"));
      case "wait":
        schedule(Math.max(0, plan.until - Date.now()));
        return Promise.resolve(rest(plan, "waiting"));
      case "too_big_to_leave":
        resting = null;
        return Promise.resolve({ ...result("oversize"), oversize: true });
      case "post":
        return post(plan, leaving);
    }
  }

  function post(plan: Sendable, keepalive: boolean): Promise<FlushResult> {
    const now = Date.now();
    const undo = planner.sent(plan.events, now);
    const firstUntaken = untaken === null;
    untaken ??= now;
    due ??= now;
    posts += 1;
    resting = null;
    for (const event of plan.events) inFlight.add(event.event_id);
    const sending = requests
      .send("events.append", { body: plan.body, keepalive, onStillWaiting: options.onStillWaiting })
      .then((answer) => {
        out.delete(sending);
        for (const event of plan.events) inFlight.delete(event.event_id);
        return take(plan, answer, now) ?? notTaken(answer, now, undo, firstUntaken);
      });
    out.add(sending);
    options.onQueueChanged();
    return sending;
  }

  function take(plan: Sendable, answer: Answer, sentAt: number): FlushResult | null {
    if (answer.kind !== "ok") return null;
    const said = parsePostAnswer(answer.body);
    if (!namesAny(plan.events, said)) return null;
    const accepted = new Set(said.accepted);
    const refused = new Set(refusals.settle(plan.events, said));
    const marks = plan.events.flatMap((event) => {
      const { item, rev } = event;
      return accepted.has(event.event_id) && typeof item === "string" && item !== "" && typeof rev === "number" ? [{ id: item, rev }] : [];
    });
    const full = tolerateStorageQuota(() => {
      store.acknowledge(review, [...accepted, ...refused]);
      if (marks.length > 0) store.markAcknowledged(review, marks);
    }, onFailure);
    const unnamed = plan.events.some((event) => !accepted.has(event.event_id) && !refused.has(event.event_id));

    acknowledged += said.accepted.length;
    clearRetry();
    if (full === null) tries = 0;
    untaken = null;
    const again = askedAgain;
    askedAgain = null;
    due = plan.more ? due : (again?.since ?? null);
    if (full !== null || unnamed) scheduleRetry();
    else if (!isLeaving() && (again !== null || store.pendingCount(review) > 0)) schedule(0, again?.reason);
    options.onAnswer(answer, sentAt);
    options.onQueueChanged();
    if (said.accepted.length > 0) {
      try {
        options.onAccepted(said.accepted.length);
      } catch {
        return result("posted", said.accepted.length);
      }
    }
    return result("posted", said.accepted.length);
  }

  function notTaken(answer: Answer, sentAt: number, undo: () => void, firstUntaken: boolean): FlushResult {
    undo();
    askedAgain = null;
    if (answer.kind === "left" || (isLeaving() && answer.kind !== "ok" && answer.kind !== "timed_out")) {
      if (firstUntaken) {
        untaken = null;
        due = null;
      }
      options.onQueueChanged();
      return result("left");
    }
    postsFailed += 1;
    options.onAnswer(answer.kind === "ok" ? { kind: "refused", status: answer.status, body: NAMES_NONE } : answer, sentAt);
    scheduleRetry();
    options.onQueueChanged();
    return answer.kind === "timed_out" ? { ...result("timed_out"), waitedMs: answer.waitedMs } : result("failed");
  }

  function queuedIds(): Set<string> {
    return new Set(store.pendingEvents(review).map((event) => event.event_id));
  }

  async function drain(): Promise<FlushResult> {
    for (;;) {
      disarm();
      const [last] = await Promise.all(out);
      if (last?.outcome === "timed_out") return last;
      disarm();
      const before = queuedIds();
      const flushed = await flush("everything");
      if (flushed.outcome === "busy") continue;
      const left = queuedIds();
      if (left.size === 0 || flushed.outcome !== "posted" || [...before].every((id) => left.has(id))) return flushed;
    }
  }

  return {
    flush,
    flushNow: (reason) => {
      if (!FLUSH.IMMEDIATE_ON.includes(reason)) {
        throw new Error("sync.flushNow: reason must be one of " + FLUSH.IMMEDIATE_ON.join(", ") + ", got " + reason);
      }
      if (retry !== null) return Promise.resolve(result("retrying"));
      if (out.size === 0 && store.pendingCount(review) === 0) return Promise.resolve(result("nothing"));
      return flush("leaving_box");
    },
    schedule,
    drain,
    pollAnswered: () => {
      if (out.size > 0 || retry !== null || stoppedBy() !== null || store.pendingCount(review) === 0) return;
      if (resting?.kind === "wait" && Date.now() < resting.until) return;
      if (resting?.kind === "held" && store.isHeld(review)) return;
      void flush();
    },
    reachableAgain: () => {
      tries = 0;
      if (retry === null) return;
      clearRetry();
      schedule(0);
    },
    noteWrite: () => {
      resting = null;
    },
    untakenSince: () => untaken,
    dueSince: () => due,
    counters: () => ({ posts, postsFailed, acknowledged }),
    state: () => {
      if (stoppedBy() !== null) return "refused";
      if (out.size > 0) return "in_flight";
      return retry === null ? "idle" : "retrying";
    },
    stop: () => {
      disarm();
      clearRetry();
    }
  };
}
