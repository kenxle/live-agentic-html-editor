/*
 * read-when: An answer does not reach its card.
 */

import { AGENT_LIVENESS } from "../../../../contract/agent-liveness.ts";
import { isJsonObject } from "../../../../contract/json-object.ts";
import type { JsonObject } from "../../../../contract/json-object.ts";
import { POLL_INTERVAL_MS, pollIntervalFor } from "./attention.ts";
import type { Attention } from "./attention.ts";
import type { Answer, Requests } from "./requests.ts";

export type PolledEvent = JsonObject;

export interface PollBody {
  readonly events: readonly PolledEvent[];
  readonly seq: number | null;
  readonly targetMtime: unknown;
  readonly stampCarriable: boolean | null;
  readonly liveness: JsonObject | null;
}

export interface ReplyPoll {
  start: () => void;
  now: () => Promise<unknown>;
  soon: () => void;
  pace: () => void;
  noteAgentLiveness: (value: unknown) => boolean;
  agentLiveness: () => JsonObject | null;
  stampCarriable: () => boolean | null;
  cursor: () => number;
  polls: () => number;
  repliesSeen: () => readonly PolledEvent[];
  isPolling: () => boolean;
  stop: () => void;
}

const REPLIES_KEPT = 50;
const HANDLINGS_MAX = 3;
const { STATE, LISTENING, MONITOR_AT, ACTIVITY_AT, UNANSWERED, OLDEST_UNANSWERED_AT, OLDEST_ITEM, SESSION_ID, STATE_DIR_FLAG, NAME } =
  AGENT_LIVENESS.FIELD;
const DRAWN_FIELDS = [
  STATE,
  LISTENING,
  MONITOR_AT,
  ACTIVITY_AT,
  UNANSWERED,
  OLDEST_UNANSWERED_AT,
  OLDEST_ITEM,
  SESSION_ID,
  STATE_DIR_FLAG,
  NAME
];

export function parsePollBody(body: unknown): PollBody {
  const said = isJsonObject(body) ? body : {};
  const { events, seq, stamp_carriable: carriable, agent_liveness: liveness } = said;
  return {
    events: Array.isArray(events) ? events.filter(isJsonObject) : [],
    seq: typeof seq === "number" && Number.isSafeInteger(seq) && seq >= 0 ? seq : null,
    targetMtime: said["target_mtime"],
    stampCarriable: typeof carriable === "boolean" ? carriable : null,
    liveness: isJsonObject(liveness) ? liveness : null
  };
}

function runs(tell: () => void): boolean {
  try {
    tell();
    return true;
  } catch {
    return false;
  }
}

export function createReplyPoll(options: {
  readonly review: string;
  readonly pagePath: () => string | null;
  readonly requests: Pick<Requests, "send">;
  readonly attention: () => Attention;
  readonly onAnswer: (answer: Answer, sentAt: number) => Promise<void>;
  readonly onStillWaiting: (sentAt: number) => void;
  readonly onFileTime: (value: unknown) => void;
  readonly onReplies: (events: readonly PolledEvent[]) => void;
  readonly onAgentLiveness: (value: JsonObject) => void;
  readonly onStampCarriable: (value: boolean) => void;
  readonly after: () => void;
}): ReplyPoll {
  let started = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let out: Promise<unknown> | null = null;
  let sentAt = 0;
  let polls = 0;
  let cursor = 0;
  let handlings = 0;
  let seen: readonly PolledEvent[] = [];
  let liveness: JsonObject | null = null;
  let livenessKey: string | null = null;
  let carriable: boolean | null = null;

  function clear(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function askIn(ms: number): void {
    clear();
    timer = setTimeout(() => {
      timer = null;
      if (out === null) void ask();
    }, ms);
  }

  function pace(): void {
    if (polls === 0) return;
    clear();
    const wait = started && out === null ? pollIntervalFor(options.attention()) : null;
    if (wait !== null) askIn(wait);
  }

  function noteAgentLiveness(value: unknown): boolean {
    if (!isJsonObject(value)) return false;
    liveness = value;
    const key = JSON.stringify(DRAWN_FIELDS.map((field) => value[field] ?? null));
    if (key === livenessKey) return false;
    livenessKey = key;
    runs(() => {
      options.onAgentLiveness(value);
    });
    return true;
  }

  function noteStampCarriable(value: boolean | null): void {
    if (value === null) return;
    const first = carriable === null;
    carriable = value;
    if (first) runs(() => {
      options.onStampCarriable(value);
    });
  }

  function handle(events: readonly PolledEvent[]): boolean {
    if (events.length === 0) return true;
    handlings += 1;
    const whole = runs(() => {
      options.onReplies(events);
    });
    if (whole) return true;
    const each = events.map((event) => runs(() => {
      options.onReplies([event]);
    }));
    return each.every(Boolean) || handlings >= HANDLINGS_MAX;
  }

  function read({ events, seq, targetMtime, stampCarriable, liveness: agent }: PollBody): void {
    runs(() => {
      options.onFileTime(targetMtime);
    });
    noteStampCarriable(stampCarriable);
    noteAgentLiveness(agent);
    if (!handle(events)) return;
    handlings = 0;
    seen = [...seen, ...events].slice(-REPLIES_KEPT);
    if (seq !== null) cursor = seq;
  }

  async function hear(answer: Answer, at: number): Promise<void> {
    const told = options.onAnswer(answer, at);
    if (answer.kind === "ok") read(parsePollBody(answer.body));
    await told;
  }

  function ask(): Promise<unknown> {
    clear();
    polls += 1;
    sentAt = Date.now();
    const at = sentAt;
    const path = options.pagePath();
    const query = { review: options.review, since: cursor, ...(path === null || path === "" ? {} : { page_path: path }) };
    const asked = options.requests
      .send("replies.poll", { query, onStillWaiting: options.onStillWaiting })
      .then((answer) => (stopped ? undefined : hear(answer, at)))
      .catch(() => undefined)
      .then(() => {
        out = null;
        if (stopped) return;
        runs(options.after);
        pace();
      });
    out = asked;
    return asked;
  }

  return {
    start: () => {
      started = true;
      stopped = false;
      askIn(POLL_INTERVAL_MS);
    },
    now: () => (out === null ? ask() : out.then(ask)),
    soon: () => {
      if (!started || out !== null || pollIntervalFor(options.attention()) === null) return;
      if (sentAt !== 0 && Date.now() - sentAt < POLL_INTERVAL_MS) return;
      void ask();
    },
    pace,
    noteAgentLiveness,
    agentLiveness: () => liveness,
    stampCarriable: () => carriable,
    cursor: () => cursor,
    polls: () => polls,
    repliesSeen: () => seen,
    isPolling: () => timer !== null || out !== null,
    stop: () => {
      started = false;
      stopped = true;
      clear();
    }
  };
}
