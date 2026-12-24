/*
 * read-when: Calling the sync client, or adding a part to it.
 */

import type { WireEvent } from "../../../../contract/events.ts";
import { tolerateStorageQuota } from "../../../../contract/failures.ts";
import type { FailureName } from "../../../../contract/failure-codes.ts";
import { FLUSH } from "../../../../contract/flush.ts";
import type { ImmediateFlushReason } from "../../../../contract/flush.ts";
import { DEFAULT_SERVER_ORIGIN } from "../../../../contract/server-address.ts";
import { isJsonObject } from "../../../../contract/json-object.ts";
import type { Item } from "../../../../contract/record.ts";
import { isDraft } from "../../../../domain/item-status.ts";
import { createPageReloader } from "../reload/page-reloader.ts";
import { ATTENTION, createAttentionWatch } from "./attention.ts";
import { blocksLahe, createConnection } from "./connection.ts";
import type { AskedBy } from "./connection.ts";
import { createRecordsReader } from "./held-records.ts";
import { createItemEvents } from "./item-events.ts";
import { createSecondTry } from "./never-queued.ts";
import { createPageLeaving } from "./page-leaving.ts";
import { createPostPlanner } from "./post-plan.ts";
import { createPoster } from "./poster.ts";
import type { FlushResult, StoppedBy } from "./poster.ts";
import { createRefusals } from "./refusals.ts";
import { createReplyPoll } from "./reply-poll.ts";
import { createRequests, saidBy } from "./requests.ts";
import type { Answer, FetchPort } from "./requests.ts";
import { createStatusLine } from "./storage-status.ts";
import type { EndResult, RecordOptions, Sync, SyncOptions } from "./sync-types.ts";
import { createWindowHold } from "./window-hold.ts";
import type { LockState } from "./window-hold.ts";

interface Placed {
  readonly location?: { readonly href?: string; readonly origin?: string; readonly pathname?: string } | null;
}

function guarded<A extends readonly unknown[]>(tell: ((...args: A) => void) | undefined): (...args: A) => void {
  return (...args) => {
    try {
      tell?.(...args);
    } catch {
      return;
    }
  };
}

function pageWindow(): Window | null {
  return typeof window === "undefined" ? null : window;
}

function pageDocument(): Document | null {
  return typeof document === "undefined" ? null : document;
}

function pageFetch(): FetchPort | null {
  return typeof fetch === "function" ? fetch.bind(globalThis) : null;
}

export function createSync(options: SyncOptions): Sync {
  const { review, store } = options;
  const serverOrigin = options.serverOrigin || DEFAULT_SERVER_ORIGIN;
  const win = options.window === undefined ? pageWindow() : options.window;
  const doc = options.document === undefined ? pageDocument() : options.document;
  const onFailure = guarded(options.onFailure);
  const onRecovered = guarded(options.onRecovered);
  const onHeld = guarded(options.onHeld);
  let starting: Promise<LockState> | null = null;
  let goodbye: Promise<FlushResult> | null = null;

  const place = (): NonNullable<Placed["location"]> => {
    const inWindow: Placed | null = win;
    const inDocument: Placed | null = doc;
    return inWindow?.location ?? inDocument?.location ?? {};
  };
  const pagePath = (): string | null => place().pathname ?? null;

  const leaving = createPageLeaving({
    window: win,
    onMayLeave: () => {
      void sendBeforeLeaving();
    },
    onLeave: () => {
      poll.stop();
      const words = sendBeforeLeaving();
      goodbye = Promise.all([words, hold.goodbye()]).then(([sent]) => sent);
    },
    onStayed: () => {
      if (store.pendingCount(review) > 0) poster.schedule(0);
    },
    onRestored: () => {
      poll.start();
      poll.soon();
      void hold.resume();
    }
  });
  const requests = createRequests({
    review,
    token: options.token ?? "",
    serverOrigin,
    fetch: options.fetch === undefined ? pageFetch() : options.fetch,
    isLeaving: leaving.isLeaving
  });
  const itemEvents = createItemEvents(review, store);
  const planner = createPostPlanner(review);
  const refusals = createRefusals({ review, store, onFailure, onItemRefused: guarded(options.onItemRefused) });

  const connection = createConnection({
    page: () => ({ review, href: place().href ?? "this page", origin: place().origin ?? "this page's origin", serverOrigin }),
    requests,
    untakenSince: () => (hold.isReadOnly() || store.pendingCount(review) === 0 ? null : unlessHeld(poster.untakenSince())),
    isWatched: () => watch.now() !== ATTENTION.HIDDEN,
    isLeaving: leaving.isLeaving,
    askAgain: () => {
      poll.soon();
    },
    onRaise: onFailure,
    onClear: onRecovered,
    onBack: () => {
      poster.reachableAgain();
    },
    onChange: () => {
      statusLine.refresh();
    }
  });
  const statusLine = createStatusLine({
    facts: () => ({
      connectionFailed: connection.standing() !== null,
      heard: connection.heard(),
      queued: store.pendingCount(review),
      dueSince: unlessHeld(poster.dueSince())
    }),
    onStatus: guarded(options.onStatus)
  });
  const poster = createPoster({
    review,
    store,
    planner,
    refusals,
    requests,
    stoppedBy,
    isLeaving: leaving.isLeaving,
    onAccepted: guarded(options.onAcknowledged),
    onAnswer: (answer, sentAt) => {
      void heard(answer, sentAt, "post");
    },
    onStillWaiting: (sentAt) => {
      connection.stillWaiting(sentAt, "post");
    },
    onQueueChanged: () => {
      statusLine.refresh();
    },
    onFailure
  });
  const secondTry = createSecondTry({
    review,
    store,
    isReadOnly: () => hold.isReadOnly(),
    queue: (item) => recordItem(item, { immediate: "ready" }) !== null
  });
  const records = createRecordsReader({ review, pagePath, requests });
  const reloader = createPageReloader({
    review,
    window: win,
    isBusy: options.isBusy ?? (() => false),
    onPageChanged: options.onPageChanged ?? (() => undefined),
    onPutOff: () => {
      statusLine.again();
    },
    railState: options.railState ?? null,
    debounceMs: options.reloadDebounceMs,
    noticeMs: options.reloadNoticeMs
  });
  const poll = createReplyPoll({
    review,
    pagePath,
    requests,
    attention: () => watch.now(),
    onAnswer: (answer, sentAt) => {
      const told = heard(answer, sentAt, "poll");
      if (answer.kind === "ok") records.askIfDue();
      return told;
    },
    onStillWaiting: (sentAt) => {
      connection.stillWaiting(sentAt, "poll");
    },
    onFileTime: (value) => {
      reloader.noteTargetMtime(value);
    },
    onReplies: options.onReplies ?? (() => undefined),
    onAgentLiveness: options.onAgentLiveness ?? (() => undefined),
    onStampCarriable: options.onStampCarriable ?? (() => undefined),
    after: () => {
      poster.pollAnswered();
    }
  });
  const hold = createWindowHold({
    review,
    store,
    requests,
    attention: () => watch.now(),
    onHealth: connection.healthSaid,
    onVersionKnown: () => {
      void poster.flush();
    },
    onHeard: connection.accepted,
    onRefused: guarded(options.onRefused),
    onHeld: () => {
      onHeld();
      secondTry.atStart();
      poster.pollAnswered();
    },
    onFailure,
    onRecovered,
    onLimit: guarded(options.onLimit)
  });
  const watch = createAttentionWatch({
    document: doc,
    window: win,
    onHide: () => {
      void flushNow("hide");
    },
    onPersonActed: leaving.personActed,
    onChange: (next, was) => {
      if (next === ATTENTION.HIDDEN) connection.hidden();
      else if (was === ATTENTION.HIDDEN) connection.shownAgain();
      if (next === ATTENTION.FOCUSED || was === ATTENTION.HIDDEN) poll.soon();
      poll.pace();
      hold.attention(next);
    }
  });

  function unlessHeld(since: number | null): number | null {
    return since === null || store.isHeld(review) ? null : since;
  }

  function stoppedBy(): StoppedBy | null {
    if (connection.isBlocked()) return "blocked";
    if (connection.isRetired()) return "retired";
    const state = hold.state();
    return state.kind === "read_only" && state.by === "contract" ? "older_server" : null;
  }

  async function heard(answer: Answer, sentAt: number, from: AskedBy): Promise<void> {
    const told = connection.answered(answer, sentAt, from);
    if (answer.kind === "ok") {
      hold.serverIsBack();
      secondTry.now();
    }
    await told;
  }

  function onPolicyViolation(event: SecurityPolicyViolationEvent): void {
    if (blocksLahe(event, serverOrigin)) connection.blockedByPolicy();
  }

  function sendBeforeLeaving(): Promise<FlushResult> {
    return poster.flush("page_leaving");
  }

  function flushNow(reason: ImmediateFlushReason): Promise<FlushResult> {
    if (hold.isReadOnly()) return Promise.resolve({ outcome: "nothing", sent: 0, remaining: store.pendingCount(review) });
    return poster.flushNow(reason);
  }

  function isQueued(event: WireEvent): boolean {
    const refused = tolerateStorageQuota(() => {
      store.queueEvent(review, event);
    }, onFailure);
    if (refused === null) poster.noteWrite();
    return refused === null;
  }

  function queueNow(make: (item: Item) => WireEvent | null, item: Item | null): WireEvent | null {
    if (item === null || hold.isReadOnly()) return null;
    const event = make(item);
    if (event === null || !isQueued(event)) return null;
    poster.schedule(0);
    statusLine.refresh();
    secondTry.now();
    return event;
  }

  function recordItem(item: Item, how: RecordOptions = {}): WireEvent | null {
    if (hold.isReadOnly()) return null;
    const { immediate } = how;
    const event = itemEvents.written(item, how.existing === true);
    if (!isQueued(event)) {
      secondTry.keep(item.id);
      return null;
    }
    const withdrawn = how.withdrawnFromReady === true && immediate === undefined && isDraft(item);
    planner.noteWrite(item, { press: how.press === true, withdrawn });
    if (immediate === undefined) {
      poster.schedule(planner.dueInMs(item, Date.now()));
    } else {
      if (!FLUSH.IMMEDIATE_ON.includes(immediate)) {
        throw new Error("sync.recordItem: immediate must be one of " + FLUSH.IMMEDIATE_ON.join(", ") + ", got " + immediate);
      }
      poster.schedule(0, immediate === "ready" ? "ordinary" : "leaving_box");
    }
    statusLine.refresh();
    secondTry.now();
    return event;
  }

  async function endReview(): Promise<EndResult> {
    const drained = await poster.drain();
    const unsent = drained.remaining;
    const failed = (reason: string): EndResult => ({ ok: false, endedAt: null, outstandingKept: null, unsent, reason });
    if (drained.waitedMs !== undefined) return failed(saidBy({ kind: "timed_out", waitedMs: drained.waitedMs }) ?? "");
    const answer = await requests.send("review.end", { body: JSON.stringify({ review }), personWaits: true });
    if (answer.kind !== "ok") return failed(saidBy(answer) ?? "the helper could not be reached");
    connection.accepted();
    const said = isJsonObject(answer.body) ? answer.body : {};
    const { ended_at: endedAt, outstanding_kept: kept } = said;
    return {
      ok: true,
      endedAt: typeof endedAt === "string" && endedAt !== "" ? endedAt : null,
      outstandingKept: typeof kept === "number" ? kept : null,
      unsent,
      reason: null
    };
  }

  function lastFailure(): FailureName | null {
    const state = hold.state();
    if (state.kind !== "read_only") return connection.standing();
    return connection.standing() ?? (state.by === "contract" ? "HELPER_CONTRACT_OLDER" : "SECOND_WINDOW_REFUSED");
  }

  return {
    start: () => {
      if (starting !== null) return starting;
      doc?.addEventListener("securitypolicyviolation", onPolicyViolation);
      leaving.start();
      watch.start();
      poll.start();
      starting = hold.start().then((lock) => {
        if (lock.acquired === true) secondTry.atStart();
        return lock;
      });
      return starting;
    },
    stop: () => {
      doc?.removeEventListener("securitypolicyviolation", onPolicyViolation);
      for (const part of [leaving, watch, poll, poster, reloader, connection, requests, statusLine, hold]) part.stop();
      starting = null;
      return true;
    },
    recordItem,
    deleteItem: (item) => queueNow((it) => itemEvents.deleted(it), item),
    closeItem: (item) => queueNow((it) => itemEvents.closed(it), item),
    markReplySeen: (item) => queueNow((it) => itemEvents.replySeen(it), item),
    refusalFor: (itemId) => refusals.refusalFor(itemId),
    flush: (how) => poster.flush(how?.force === true ? "everything" : "ordinary"),
    flushNow,
    sendBeforeLeaving,
    commitOnUnload: () => {
      leaving.leave();
      return goodbye ?? sendBeforeLeaving();
    },
    takeover: hold.takeover,
    endReview,
    readRecords: records.read,
    isReadOnly: hold.isReadOnly,
    stampCarriable: poll.stampCarriable,
    noteTargetMtime: (value) => reloader.noteTargetMtime(value),
    noteAgentLiveness: poll.noteAgentLiveness,
    repliesSeen: () => [...poll.repliesSeen()],
    heartbeat: hold.beat,
    poll: poll.now,
    lockState: hold.lockState,
    status: () => ({
      ...reloader.report(),
      state: poster.state(),
      status: statusLine.now(),
      queued: store.pendingCount(review),
      cursor: poll.cursor(),
      stampCarriable: poll.stampCarriable(),
      agentLiveness: poll.agentLiveness(),
      readOnly: hold.isReadOnly(),
      attention: watch.now(),
      polling: poll.isPolling(),
      heartbeatInMs: hold.nextBeatMs(),
      toldQuiet: hold.toldQuiet(),
      cspRefused: connection.isBlocked(),
      lastFailure: lastFailure(),
      counters: { ...poster.counters(), polls: poll.polls(), timeouts: requests.timeouts(), recordsRead: records.reads() }
    })
  };
}
