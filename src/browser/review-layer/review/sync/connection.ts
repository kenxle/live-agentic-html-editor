/*
 * read-when: A connection chip stays, or does not come.
 */

import { failure } from "../../../../contract/failures.ts";
import type { Failure } from "../../../../contract/failures.ts";
import { LATE_TIMER_MS, SLOW_ANSWER_MS, codeForStatus, judge } from "./connection-judge.ts";
import type { Gap } from "./connection-judge.ts";
import { connectionDetail } from "./connection-words.ts";
import type { ConnectionCode, PageFacts } from "./connection-words.ts";
import { OUTAGE_GRACE_MS, codeOf, saidBy } from "./requests.ts";
import type { Answer, HealthAnswer, Requests } from "./requests.ts";

export type AskedBy = "poll" | "post";

export interface Connection {
  accepted: () => void;
  answered: (answer: Answer, sentAt: number, from: AskedBy) => Promise<void>;
  stillWaiting: (sentAt: number, from: AskedBy) => void;
  healthSaid: (health: HealthAnswer) => void;
  hidden: () => void;
  shownAgain: () => void;
  blockedByPolicy: () => void;
  isBlocked: () => boolean;
  isRetired: () => boolean;
  standing: () => ConnectionCode | null;
  heard: () => boolean;
  stop: () => void;
}

export interface PolicyEvent {
  readonly disposition?: string;
  readonly effectiveDirective?: string;
  readonly violatedDirective?: string;
  readonly blockedURI?: string;
}

type Silence = Extract<Answer, { readonly kind: "failed" | "timed_out" }>;

interface OpenGap {
  gap: Gap;
  said: Silence;
}

type PostTrouble =
  | { readonly kind: "refused"; readonly said: string | null }
  | { readonly kind: "cut"; readonly said: string | null }
  | { readonly kind: "silent"; readonly since: number };

interface Patience {
  grant(): boolean;
  asleep(): boolean;
  reset(): void;
}

const LATE_TIMERS_FORGIVEN = 2;
const NO_ANSWER: HealthAnswer = { answered: false, addressKnown: null, olderThanPage: null, reviewRetired: false };

export function blocksLahe(event: PolicyEvent, helperOrigin: string): boolean {
  if (event.disposition === "report") return false;
  const directive = event.effectiveDirective || event.violatedDirective || "";
  const blocked = event.blockedURI ?? "";
  return directive.startsWith("connect-src") && (blocked === helperOrigin || blocked.startsWith(helperOrigin + "/"));
}

function waitedSince(sentAt: number): Silence {
  return { kind: "timed_out", waitedMs: Math.round((Date.now() - sentAt) / 1000) * 1000 };
}

function createPatience(): Patience {
  let late = 0;
  let until = 0;
  return {
    grant: () => {
      if (Date.now() < until) return true;
      if (late === LATE_TIMERS_FORGIVEN) return false;
      late += 1;
      until = Date.now() + SLOW_ANSWER_MS;
      return true;
    },
    asleep: () => Date.now() < until,
    reset: () => {
      late = 0;
      until = 0;
    }
  };
}

function createAlarm(ring: (lateMs: number) => void) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  function clear(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  return {
    clear,
    set: (at: number): void => {
      clear();
      const due = Math.max(at, Date.now());
      timer = setTimeout(() => {
        timer = null;
        ring(Date.now() - due);
      }, due - Date.now());
    }
  };
}

export function createConnection(options: {
  readonly page: () => PageFacts;
  readonly requests: Pick<Requests, "askHealth" | "oldestWaiting">;
  readonly untakenSince: () => number | null;
  readonly isWatched: () => boolean;
  readonly isLeaving: () => boolean;
  readonly askAgain: () => void;
  readonly onRaise: (failure: Failure) => void;
  readonly onClear: (code: ConnectionCode) => void;
  readonly onBack: () => void;
  readonly onChange: () => void;
}): Connection {
  const { requests, untakenSince } = options;
  let open: OpenGap | null = null;
  let trouble: PostTrouble | null = null;
  let standing: ConnectionCode | null = null;
  let blocked = false;
  let retired = false;
  let heard = false;
  let away = false;
  let lastAcceptedAt = 0;
  let shownAt = 0;
  const notedOnTime = new Map<AskedBy, number>();
  const gapPatience = createPatience();
  const postPatience = createPatience();
  const gapAlarm = createAlarm(checkGap);
  const postAlarm = createAlarm((lateMs) => {
    if (lateMs >= LATE_TIMER_MS && postPatience.grant()) postAlarm.set(Date.now() + SLOW_ANSWER_MS);
    else checkPosts();
  });

  function judging(): boolean {
    return !blocked && !retired && !options.isLeaving() && options.isWatched();
  }

  function stuck(from = 0): boolean {
    const since = untakenSince();
    return since !== null && Date.now() - Math.max(since, from) >= OUTAGE_GRACE_MS;
  }

  function clear(): void {
    const ended = standing;
    standing = null;
    if (ended !== null) options.onClear(ended);
  }

  function raise(code: ConnectionCode, said: string | null): void {
    if (standing === code) return;
    clear();
    standing = code;
    options.onRaise(failure(code, connectionDetail(code, options.page(), said)));
    options.onChange();
  }

  function endGap(): void {
    open = null;
    gapAlarm.clear();
    gapPatience.reset();
  }

  function openGap(sentAt: number, said: Silence): OpenGap {
    if (open !== null) return open;
    const since = Math.max(sentAt, lastAcceptedAt);
    open = { gap: { since, last: "unanswered", healthWasUp: false, unknownSince: null }, said };
    gapAlarm.set(since + OUTAGE_GRACE_MS);
    return open;
  }

  function finish(code: "CSP_REFUSED" | "PROTO_REVIEW_RETIRED"): void {
    endGap();
    postAlarm.clear();
    raise(code, null);
  }

  function healthSaid(health: HealthAnswer): void {
    if (!health.reviewRetired || blocked || retired) return;
    retired = true;
    finish("PROTO_REVIEW_RETIRED");
  }

  function judgeGap(current: OpenGap, health: HealthAnswer): void {
    const facts = { now: Date.now(), health, standing, oldestWaiting: requests.oldestWaiting(), lastAcceptedAt };
    const { gap, raise: code } = judge({ ...facts, gap: current.gap });
    if (gap.since !== current.gap.since) gapAlarm.set(gap.since + OUTAGE_GRACE_MS);
    current.gap = gap;
    away ||= !health.answered;
    if (code !== null && !gapPatience.asleep()) raise(code, saidBy(current.said));
  }

  function checkGap(lateMs: number): void {
    const current = open;
    if (current === null || !judging() || standing === "HELPER_UNREACHABLE") return;
    const now = Date.now();
    if (lateMs >= LATE_TIMER_MS && gapPatience.grant()) {
      gapAlarm.set(now + SLOW_ANSWER_MS);
      return;
    }
    const oldest = requests.oldestWaiting();
    const due = Math.max(current.gap.since + OUTAGE_GRACE_MS, oldest === null ? 0 : oldest + SLOW_ANSWER_MS);
    if (now < due) {
      gapAlarm.set(due);
      return;
    }
    if (oldest !== null) {
      current.said = waitedSince(oldest);
      current.gap = { ...current.gap, last: "unanswered" };
      judgeGap(current, NO_ANSWER);
      return;
    }
    gapAlarm.set(now + SLOW_ANSWER_MS);
    void requests.askHealth().then((health) => {
      healthSaid(health);
      if (open !== current || !judging()) return;
      gapAlarm.clear();
      if (health.answered && health.addressKnown !== false) options.askAgain();
      else judgeGap(current, health);
    });
  }

  function checkPosts(): void {
    if (trouble === null || !judging() || postPatience.asleep() || !stuck(shownAt)) return;
    switch (trouble.kind) {
      case "refused":
        raise("SYNC_NOT_STORED", trouble.said);
        return;
      case "cut":
        if (Date.now() - lastAcceptedAt < OUTAGE_GRACE_MS) raise("SYNC_NOT_STORED", trouble.said);
        return;
      case "silent":
        if (Date.now() - trouble.since >= OUTAGE_GRACE_MS) raise("HELPER_UNREACHABLE", saidBy(waitedSince(trouble.since)));
    }
  }

  function notePostSilence(sentAt: number): void {
    away = true;
    trouble = { kind: "silent", since: trouble?.kind === "silent" ? trouble.since : sentAt };
  }

  function readRefusal(answer: Extract<Answer, { readonly kind: "refused" }>, from: AskedBy): void {
    if (from === "post" && codeOf(answer) === "PROTO_REVIEW_RETIRED") {
      healthSaid({ ...NO_ANSWER, reviewRetired: true });
      return;
    }
    const code = codeForStatus(answer.status);
    if (code !== "SYNC_NOT_STORED") {
      raise(code, null);
      return;
    }
    away = false;
    endGap();
    if (standing === "HELPER_UNREACHABLE") {
      clear();
      options.onChange();
    }
    if (from === "poll") return;
    trouble = { kind: "refused", said: saidBy(answer) };
    const since = untakenSince();
    if (since !== null && !stuck()) postAlarm.set(since + OUTAGE_GRACE_MS);
    else checkPosts();
  }

  async function readSilence(answer: Silence, sentAt: number, from: AskedBy): Promise<void> {
    if (!judging()) {
      away = true;
      return;
    }
    const slept = Date.now() - sentAt >= OUTAGE_GRACE_MS + LATE_TIMER_MS && notedOnTime.get(from) !== sentAt;
    const current = openGap(sentAt, answer);
    current.said = answer;
    current.gap = { ...current.gap, last: answer.kind === "failed" ? "failed" : "unanswered" };
    if (from === "post") {
      if (answer.kind === "failed") trouble = { kind: "cut", said: saidBy(answer) };
      else notePostSilence(sentAt);
    }
    if (slept && gapPatience.grant()) gapAlarm.set(Date.now() + SLOW_ANSWER_MS);
    if (slept && from === "post") postPatience.grant();
    const health = await requests.askHealth();
    healthSaid(health);
    if (!judging()) return;
    if (open === current) judgeGap(current, health);
    if (from === "post") checkPosts();
  }

  function accepted(): void {
    const wasAway = away;
    away = false;
    endGap();
    lastAcceptedAt = Date.now();
    heard = true;
    if (!blocked && !retired && !stuck()) clear();
    if (wasAway) options.onBack();
    options.onChange();
  }

  return {
    accepted,
    answered: async (answer, sentAt, from) => {
      switch (answer.kind) {
        case "ok":
          if (from === "post") {
            trouble = null;
            postAlarm.clear();
            postPatience.reset();
          }
          accepted();
          return;
        case "left":
          return;
        case "refused":
          if (!blocked && !retired && !options.isLeaving()) readRefusal(answer, from);
          return;
        case "failed":
        case "timed_out":
          await readSilence(answer, sentAt, from);
      }
    },
    stillWaiting: (sentAt, from) => {
      const late = Date.now() - sentAt - OUTAGE_GRACE_MS >= LATE_TIMER_MS;
      if (!late) notedOnTime.set(from, sentAt);
      if (!judging()) return;
      openGap(sentAt, waitedSince(sentAt));
      if (from === "post") {
        notePostSilence(sentAt);
        if (late && postPatience.grant()) postAlarm.set(Date.now() + SLOW_ANSWER_MS);
        else checkPosts();
      }
      checkGap(late ? LATE_TIMER_MS : 0);
    },
    healthSaid,
    hidden: () => {
      if (standing === null) endGap();
      gapAlarm.clear();
      postAlarm.clear();
    },
    shownAgain: () => {
      const now = Date.now();
      shownAt = now;
      if (requests.oldestWaiting() !== null) openGap(now, waitedSince(now));
      if (trouble !== null) postAlarm.set(now + OUTAGE_GRACE_MS);
    },
    blockedByPolicy: () => {
      if (blocked) return;
      blocked = true;
      finish("CSP_REFUSED");
    },
    isBlocked: () => blocked,
    isRetired: () => retired,
    standing: () => standing,
    heard: () => heard,
    stop: () => {
      endGap();
      postAlarm.clear();
    }
  };
}
