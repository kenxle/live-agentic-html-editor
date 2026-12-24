/*
 * read-when: Changing what the sync client is given, or what it answers.
 */

import type { WireEvent } from "../../../../contract/events.ts";
import type { FailureName } from "../../../../contract/failure-codes.ts";
import type { Failure } from "../../../../contract/failures.ts";
import type { ImmediateFlushReason } from "../../../../contract/flush.ts";
import type { JsonObject } from "../../../../contract/json-object.ts";
import type { Item } from "../../../../contract/record.ts";
import type { StorageStatus } from "../../rail/rail-names.ts";
import type { RailState } from "../../rail/rail-types.ts";
import type { Store } from "../../storage/store.ts";
import type { ReloaderReport } from "../reload/page-reloader.ts";
import type { Attention } from "./attention.ts";
import type { HeldRecords } from "./held-records.ts";
import type { FlushResult, PosterCounters } from "./poster.ts";
import type { PolledEvent } from "./reply-poll.ts";
import type { FetchPort } from "./requests.ts";
import type { BeatAnswer, LockState, RefusedBy, TakeoverAnswer } from "./window-hold.ts";

export type SyncStore = Pick<
  Store,
  | "windowId"
  | "read"
  | "readItem"
  | "pendingEvents"
  | "pendingCount"
  | "queueEvent"
  | "acknowledge"
  | "markAcknowledged"
  | "acknowledgedRev"
  | "markRefused"
  | "clearRefused"
  | "refusedFor"
  | "isHeld"
  | "claimWindow"
  | "releaseWindow"
  | "sessionSecretFor"
  | "rememberSessionSecret"
>;

export interface SyncOptions {
  readonly review: string;
  readonly token?: string | undefined;
  readonly serverOrigin?: string | undefined;
  readonly store: SyncStore;
  readonly document?: Document | null | undefined;
  readonly window?: Window | null | undefined;
  readonly fetch?: FetchPort | null | undefined;
  readonly onStatus?: ((status: StorageStatus) => void) | undefined;
  readonly onAgentLiveness?: ((answer: JsonObject) => void) | undefined;
  readonly onStampCarriable?: ((carriable: boolean) => void) | undefined;
  readonly onFailure?: ((failure: Failure) => void) | undefined;
  readonly onRecovered?: ((code: FailureName) => void) | undefined;
  readonly onReplies?: ((events: readonly PolledEvent[]) => void) | undefined;
  readonly onAcknowledged?: ((count: number) => void) | undefined;
  readonly onItemRefused?: ((itemId: string, failure: Failure) => void) | undefined;
  readonly onLimit?: ((text: string | null) => void) | undefined;
  readonly onRefused?: ((info: { readonly reason: string; readonly refusedBy: RefusedBy }) => void) | undefined;
  readonly onHeld?: (() => void) | undefined;
  readonly isBusy?: (() => boolean) | undefined;
  readonly onPageChanged?: (() => void) | undefined;
  readonly railState?: (() => RailState) | undefined;
  readonly reloadDebounceMs?: number | undefined;
  readonly reloadNoticeMs?: number | undefined;
}

export interface RecordOptions {
  readonly immediate?: ImmediateFlushReason;
  readonly existing?: boolean;
  readonly withdrawnFromReady?: boolean;
  readonly press?: boolean;
}

export type EndResult =
  | { readonly ok: true; readonly endedAt: string | null; readonly outstandingKept: number | null; readonly unsent: number; readonly reason: null }
  | { readonly ok: false; readonly endedAt: null; readonly outstandingKept: null; readonly unsent: number; readonly reason: string };

export interface SyncReport extends ReloaderReport {
  readonly state: "idle" | "in_flight" | "retrying" | "refused";
  readonly status: StorageStatus | null;
  readonly queued: number;
  readonly cursor: number;
  readonly stampCarriable: boolean | null;
  readonly agentLiveness: JsonObject | null;
  readonly readOnly: boolean;
  readonly attention: Attention;
  readonly polling: boolean;
  readonly heartbeatInMs: number | null;
  readonly toldQuiet: boolean;
  readonly cspRefused: boolean;
  readonly lastFailure: FailureName | null;
  readonly counters: PosterCounters & { readonly polls: number; readonly timeouts: number; readonly recordsRead: number };
}

export interface Sync {
  start: () => Promise<LockState>;
  stop: () => boolean;
  recordItem: (item: Item, options?: RecordOptions) => WireEvent | null;
  deleteItem: (item: Item | null) => WireEvent | null;
  closeItem: (item: Item | null) => WireEvent | null;
  markReplySeen: (item: Item | null) => WireEvent | null;
  refusalFor: (itemId: string) => Failure | null;
  flush: (options?: { readonly force?: boolean }) => Promise<FlushResult>;
  flushNow: (reason: ImmediateFlushReason) => Promise<FlushResult>;
  sendBeforeLeaving: () => Promise<FlushResult>;
  commitOnUnload: () => Promise<FlushResult>;
  takeover: () => Promise<TakeoverAnswer>;
  endReview: () => Promise<EndResult>;
  readRecords: () => Promise<HeldRecords>;
  isReadOnly: () => boolean;
  stampCarriable: () => boolean | null;
  noteTargetMtime: (value: unknown) => boolean;
  noteAgentLiveness: (value: unknown) => boolean;
  repliesSeen: () => readonly PolledEvent[];
  heartbeat: () => Promise<BeatAnswer | null>;
  poll: () => Promise<unknown>;
  lockState: () => LockState;
  status: () => SyncReport;
}
