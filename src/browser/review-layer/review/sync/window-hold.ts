/*
 * read-when: A window is wrongly told that its review is open elsewhere.
 */

import { describe, failure } from "../../../../contract/failures.ts";
import type { Failure } from "../../../../contract/failures.ts";
import { SERVICE_CONTRACT } from "../../../../contract/service-contract.ts";
import { randomId } from "../../../../domain/mint.ts";
import { LIMIT_SEPARATE_STORAGE_NO_HELPER } from "../../rail/status-words.ts";
import type { Store } from "../../storage/store.ts";
import type { WindowHolder } from "../../storage/window-claim.ts";
import { ATTENTION } from "./attention.ts";
import type { Attention } from "./attention.ts";
import { parseClaimAnswer } from "./claim-answer.ts";
import type { ClaimAnswer } from "./claim-answer.ts";
import type { HealthAnswer, Requests } from "./requests.ts";

export const REFUSALS_BEFORE_READ_ONLY = 3;
export const CLAIM_RETRY_MS = 1200;
export const HEARTBEAT_MS = 10000;
export const TAKEOVER_UNANSWERED =
  "Lahe did not answer, so this window is still read-only. Try again in a moment.";

export type RefusedBy = "lock" | "helper" | "contract";

export type HoldState =
  | { readonly kind: "asking" }
  | { readonly kind: "holding"; readonly confirmed: boolean }
  | { readonly kind: "read_only"; readonly by: RefusedBy; readonly reason: string };

export type TakeoverAnswer =
  | { readonly ok: true }
  | { readonly ok: false; readonly why: "refused" | "no_answer" | "older_server"; readonly reason: string };

export interface LockState {
  readonly checked: boolean;
  readonly acquired: boolean | null;
  readonly holder: WindowHolder | null;
  readonly refusedBy: RefusedBy | null;
  readonly reason: string | null;
  readonly unchecked: boolean;
  readonly helperGranted?: boolean;
}

export type BeatAnswer = ClaimAnswer & { readonly granted: boolean; readonly refused: boolean; readonly body: unknown };

export interface WindowHold {
  start: () => Promise<LockState>;
  takeover: () => Promise<TakeoverAnswer>;
  beat: () => Promise<BeatAnswer | null>;
  attention: (next: Attention) => void;
  serverIsBack: () => void;
  goodbye: () => Promise<unknown> | null;
  resume: () => Promise<LockState>;
  state: () => HoldState;
  isReadOnly: () => boolean;
  lockState: () => LockState;
  refusals: () => number;
  nextBeatMs: () => number | null;
  toldQuiet: () => boolean;
  stop: () => void;
}

export function createWindowHold(options: {
  readonly review: string;
  readonly store: Pick<Store, "windowId" | "claimWindow" | "releaseWindow" | "sessionSecretFor" | "rememberSessionSecret">;
  readonly requests: Pick<Requests, "send" | "askHealth">;
  readonly attention: () => Attention;
  readonly onHealth: (health: HealthAnswer) => void;
  readonly onVersionKnown: () => void;
  readonly onHeard: () => void;
  readonly onRefused: (info: { readonly reason: string; readonly refusedBy: RefusedBy }) => void;
  readonly onHeld: () => void;
  readonly onFailure: (failure: Failure) => void;
  readonly onRecovered: (code: "SECOND_WINDOW_REFUSED" | "HELPER_CONTRACT_OLDER") => void;
  readonly onLimit: (text: string | null) => void;
}): WindowHold {
  const { review, store, requests } = options;
  const nonce = randomId("claim");
  let state: HoldState = { kind: "asking" };
  let secret: string | null = null;
  let unchecked = false;
  let holder: WindowHolder | null = null;
  let beatMs = HEARTBEAT_MS;
  let quietBeatMs: number | null = null;
  let toldQuiet = false;
  let refusals = 0;
  let claims = 0;
  let newestGrant = 0;
  let life = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let wake: (() => void) | null = null;
  let gone = false;
  let retrying = false;
  let mayBeatEarly = true;
  let beating: Promise<BeatAnswer | null> | null = null;
  let asking = false;

  const focused = (): boolean => options.attention() === ATTENTION.FOCUSED;

  function clearTimer(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    retrying = false;
    wake?.();
    wake = null;
  }

  function endLife(): number {
    clearTimer();
    life += 1;
    return life;
  }

  async function claim(how: { readonly secret?: string | null; readonly takeover?: boolean }): Promise<BeatAnswer> {
    claims += 1;
    const seq = claims;
    const takeover = how.takeover === true;
    const quiet = !focused() && quietBeatMs !== null;
    const body = JSON.stringify({
      review,
      window_id: store.windowId,
      session_secret: how.secret ?? undefined,
      takeover,
      quiet,
      claim_nonce: nonce
    });
    const answer = await requests.send("window.claim", { body, personWaits: takeover });
    const said = parseClaimAnswer(answer);
    if (said.kind !== "no_answer") quietBeatMs = said.quietBeatMs;
    if (said.kind === "granted") {
      if (seq === claims) toldQuiet = quiet;
      beatMs = said.beatMs ?? beatMs;
      if (seq > newestGrant) {
        newestGrant = seq;
        if (said.secret !== null) remember(said.secret);
      }
    }
    return {
      ...said,
      granted: said.kind === "granted",
      refused: said.kind === "refused",
      body: "body" in answer ? (answer.body ?? {}) : {}
    };
  }

  function remember(next: string): void {
    secret = next;
    store.rememberSessionSecret(review, next);
  }

  function nextBeatIn(): number {
    return !focused() && toldQuiet && quietBeatMs !== null ? quietBeatMs : beatMs;
  }

  function scheduleBeat(): void {
    clearTimer();
    if (state.kind !== "holding") return;
    timer = setTimeout(() => {
      timer = null;
      void beat();
    }, nextBeatIn());
  }

  function retryBeat(): void {
    clearTimer();
    retrying = true;
    timer = setTimeout(() => {
      timer = null;
      retrying = false;
      void beat();
    }, CLAIM_RETRY_MS);
  }

  function hold(confirmed: boolean): void {
    const wasReadOnly = state.kind === "read_only";
    state = { kind: "holding", confirmed };
    if (confirmed) {
      refusals = 0;
      mayBeatEarly = true;
      options.onRecovered("SECOND_WINDOW_REFUSED");
    }
    options.onLimit(confirmed ? null : LIMIT_SEPARATE_STORAGE_NO_HELPER);
    scheduleBeat();
    if (wasReadOnly) options.onHeld();
  }

  function becomeReadOnly(by: RefusedBy, reason: string, raised: Failure): void {
    const already = state.kind === "read_only" && state.by === by;
    endLife();
    refusals = 0;
    state = { kind: "read_only", by, reason };
    if (!already) {
      options.onFailure(raised);
      options.onRefused({ reason, refusedBy: by });
    }
    scheduleAsk();
  }

  function refusedByServer(reason: string): void {
    options.onLimit(null);
    becomeReadOnly("helper", reason, failure("SECOND_WINDOW_REFUSED", reason));
  }

  async function begin(): Promise<LockState> {
    const mine = endLife();
    gone = false;
    if (state.kind !== "read_only") state = { kind: "asking" };
    const health = await requests.askHealth();
    if (mine !== life) return lockState();
    options.onHealth(health);
    if (health.olderThanPage !== null) {
      const { message } = describe("HELPER_CONTRACT_OLDER");
      const detail =
        "the helper reports service contract " + String(health.olderThanPage) + "; this page needs " + String(SERVICE_CONTRACT);
      becomeReadOnly("contract", message, failure("HELPER_CONTRACT_OLDER", detail));
      return lockState();
    }
    options.onVersionKnown();
    const lock = await store.claimWindow(review);
    if (mine !== life) return lockState();
    holder = lock.holder;
    if (!lock.acquired) {
      becomeReadOnly("lock", lock.reason, lock.failure);
      return lockState();
    }
    unchecked = lock.unchecked;
    options.onRecovered("SECOND_WINDOW_REFUSED");
    secret = store.sessionSecretFor(review);
    await claimAtStart(mine);
    return lockState();
  }

  async function claimAtStart(mine: number): Promise<void> {
    for (let refused = 1; mine === life; refused += 1) {
      const said = await claim({ secret });
      if (said.kind !== "no_answer") options.onHeard();
      if (mine !== life) return;
      if (said.kind !== "refused") {
        hold(said.kind === "granted");
        return;
      }
      if (said.deposed || refused === REFUSALS_BEFORE_READ_ONLY) {
        refusedByServer(said.reason);
        return;
      }
      await new Promise<void>((resolve) => {
        wake = resolve;
        timer = setTimeout(resolve, CLAIM_RETRY_MS);
      });
    }
  }

  function beat(): Promise<BeatAnswer | null> {
    if (state.kind === "read_only") return askAgain();
    if (state.kind === "asking") return Promise.resolve(null);
    if (beating !== null) return beating;
    const mine = life;
    clearTimer();
    beating = claim({ secret }).then((said) => {
      beating = null;
      if (mine === life) heardBeat(said);
      else if (!gone && timer === null) scheduleBeat();
      if (said.kind !== "no_answer") options.onHeard();
      return said;
    });
    return beating;
  }

  function heardBeat(said: BeatAnswer): void {
    switch (said.kind) {
      case "granted":
        hold(true);
        return;
      case "no_answer":
        hold(false);
        return;
      case "refused":
        refusals += 1;
        if (said.deposed || refusals === REFUSALS_BEFORE_READ_ONLY) refusedByServer(said.reason);
        else retryBeat();
    }
  }

  function scheduleAsk(): void {
    clearTimer();
    if (state.kind !== "read_only" || !focused()) return;
    timer = setTimeout(() => {
      timer = null;
      void askAgain();
      scheduleAsk();
    }, beatMs);
  }

  async function askAgain(): Promise<BeatAnswer | null> {
    if (state.kind !== "read_only" || asking) return null;
    asking = true;
    try {
      return state.by === "contract" ? await askVersionAgain() : await askServerAgain();
    } finally {
      asking = false;
    }
  }

  async function askVersionAgain(): Promise<null> {
    const mine = life;
    const health = await requests.askHealth();
    if (mine !== life || !health.answered || health.olderThanPage !== null) return null;
    options.onRecovered("HELPER_CONTRACT_OLDER");
    await begin();
    return null;
  }

  async function secretBehindTheLock(): Promise<string | null> {
    if (state.kind !== "read_only" || state.by !== "lock") return null;
    const lock = await store.claimWindow(review);
    return lock.acquired ? store.sessionSecretFor(review) : null;
  }

  async function askServerAgain(): Promise<BeatAnswer | null> {
    const mine = life;
    const kept = await secretBehindTheLock();
    if (mine !== life) return null;
    const said = await claim({ secret: kept });
    if (said.kind !== "no_answer") options.onHeard();
    if (said.kind === "granted" && mine === life) takeBack();
    return said;
  }

  function takeBack(): void {
    store.claimWindow(review).catch(() => null);
    endLife();
    hold(true);
  }

  function lockState(): LockState {
    switch (state.kind) {
      case "asking":
        return { checked: false, acquired: null, holder: null, refusedBy: null, reason: null, unchecked: false };
      case "holding":
        return { checked: true, acquired: true, holder, refusedBy: null, reason: null, unchecked, helperGranted: state.confirmed };
      case "read_only":
        return { checked: true, acquired: false, holder, refusedBy: state.by, reason: state.reason, unchecked: false };
    }
  }

  return {
    start: begin,
    resume: begin,
    takeover: async () => {
      if (state.kind === "read_only" && state.by === "contract") return { ok: false, why: "older_server", reason: state.reason };
      const said = await claim({ takeover: true });
      if (said.kind !== "no_answer") options.onHeard();
      if (said.kind === "refused") return { ok: false, why: "refused", reason: said.reason };
      if (said.kind === "no_answer") return { ok: false, why: "no_answer", reason: TAKEOVER_UNANSWERED };
      if (!gone) takeBack();
      return { ok: true };
    },
    beat,
    attention: (next) => {
      if (state.kind === "read_only") {
        if (next === ATTENTION.FOCUSED) void askAgain();
        scheduleAsk();
      } else if (next === ATTENTION.FOCUSED && toldQuiet && timer !== null) {
        void beat();
      }
    },
    serverIsBack: () => {
      if (state.kind !== "holding" || state.confirmed || beating !== null || retrying || !mayBeatEarly) return;
      mayBeatEarly = false;
      void beat();
    },
    goodbye: () => {
      endLife();
      gone = true;
      if (state.kind === "read_only" || secret === null) return null;
      const body = JSON.stringify({ review, session_secret: secret });
      secret = null;
      return requests.send("window.release", { body, keepalive: true });
    },
    state: () => state,
    isReadOnly: () => state.kind === "read_only",
    lockState,
    refusals: () => refusals,
    nextBeatMs: () => (state.kind === "holding" && timer !== null ? nextBeatIn() : null),
    toldQuiet: () => toldQuiet,
    stop: () => {
      endLife();
      gone = true;
      store.releaseWindow(review);
    }
  };
}
