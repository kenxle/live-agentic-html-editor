/*
 * read-when: Changing what the rail does with a status, an answer about the agent, a refusal, Hold or the send key.
 */

import { SEND_KEY } from "../../../domain/gestures.ts";
import type { SendKey } from "../../../domain/gestures.ts";
import type { CardList } from "./card-list.ts";
import { copyText } from "./clipboard.ts";
import type { ClipboardPort, CopyResult } from "./clipboard.ts";
import type { FailureBook } from "./failure-list.ts";
import type { HeldNow } from "./held-queue.ts";
import { createListeners } from "./listener-list.ts";
import type { OverdueNotice } from "./overdue-notice.ts";
import type { RailDraw } from "./rail-draw.ts";
import type { RailParts } from "./rail-frame.ts";
import type { RailForTests, RailStore } from "./rail-options.ts";
import type { RailRefresh } from "./rail-refresh.ts";
import { createRefusalFact } from "./rail-refusal.ts";
import { createRailStatus } from "./rail-status.ts";
import type { PillWait, RailStatus, TickClock } from "./rail-status.ts";
import type { StorageStatus } from "./rail-names.ts";
import type { RailEvents, RailMessages, RefusalInfo } from "./rail-types.ts";
import type { RailView } from "./rail-view.ts";
import { STATUS_TEXT, agentLine, standingMessage } from "./status-words.ts";
import type { Standing } from "./status-words.ts";

export interface MessagesHost {
  readonly store: RailStore | null;
  readonly reviewId: string | null;
  readonly timers: TickClock | null;
  readonly failures: () => FailureBook;
  readonly notice: OverdueNotice;
  readonly refresh: RailRefresh;
  readonly draw: () => RailDraw;
  readonly view: RailView;
  readonly cards: () => CardList;
  now(): number;
  readonly parts: () => RailParts | null;
  clipboard(): ClipboardPort | null;
  released(): void;
}
type FromMessages = Pick<
  RailMessages,
  | "setStatusLine"
  | "getStatusLine"
  | "setAgentLiveness"
  | "setLimitNote"
  | "showRefusal"
  | "hideRefusal"
  | "markRefusalPending"
  | "nudgeRefusal"
  | "isHeld"
  | "setHeld"
>;
export interface RailSpeech
  extends FromMessages,
    Pick<RailEvents, "onSendKey">,
    Pick<RailForTests, "agentLine" | "statusLine" | "statusText" | "waitBanner" | "copyHandoff" | "heldCount" | "dismissRefusal"> {
  readonly sendKey: { read(): SendKey; choose(key: SendKey): void };
  readonly facts: RailStatus["facts"];
  pillWait(): PillWait;
  readonly copyFromDot: () => Promise<CopyResult> | null;
  readonly flipHold: () => void;
  readonly drawStatus: () => void;
  readonly standingChanged: () => void;
  rebuilt(): void;
  mounted(yes: boolean): void;
}

export function createRailMessages(host: MessagesHost): RailSpeech {
  const { store, reviewId, refresh, view, parts } = host;
  const refusal = createRefusalFact();
  const sendKeys = createListeners<[SendKey]>();
  const standing = (): Standing | null => refusal.standing() ?? host.failures().standing();
  const status = createRailStatus(() => host.now(), host.timers, standing, host.notice, drawStatus);
  let current: StorageStatus | null = null;

  function drawStatus(): void {
    refresh.batch(() => {
      status.draw(parts(), view.isPresenting());
      host.draw().hold();
      host.cards().drawWaiting();
    });
  }

  function standingChanged(): void {
    status.standingChanged(parts());
  }

  function setHeld(next: boolean): boolean {
    if (!store || !reviewId) return false;
    store.setHeld(reviewId, next);
    refresh.forgetHeld();
    drawStatus();
    if (!next) host.released();
    return true;
  }

  function held(): HeldNow {
    return refresh.held();
  }

  function copyHandoff(): Promise<CopyResult> {
    return copyText(host.clipboard(), status.banner().message).then((result) => {
      status.setCopied(result);
      drawStatus();
      return result;
    });
  }

  function showRefusal(info: RefusalInfo): boolean {
    refusal.set(info);
    standingChanged();
    const drawn = parts();
    if (!drawn) return false;
    drawn.refusal.show(info);
    view.setCollapsed(false, false);
    return true;
  }

  function closeRefusal(): boolean {
    standingChanged();
    const drawn = parts();
    if (!drawn) return false;
    drawn.refusal.hide();
    view.asTheReviewerKeepsIt();
    return true;
  }

  const sendKey = {
    read: (): SendKey => store?.readSendKey() ?? SEND_KEY.ENTER,
    choose: (key: SendKey): void => {
      store?.writeSendKey(key);
      parts()?.shortcuts.draw();
      host.draw().holdAndEverySend();
      sendKeys.tell(key);
    }
  };

  return {
    sendKey,
    drawStatus,
    standingChanged,
    setHeld,
    copyHandoff,
    showRefusal,
    facts: () => status.facts(),
    pillWait: () => status.pillWait(),
    mounted: (yes) => {
      status.mounted(yes);
    },
    rebuilt: () => {
      const refused = refusal.shown();
      if (refused) showRefusal(refused);
    },
    onSendKey: sendKeys.add,
    copyFromDot: () => {
      const { copies } = status.view();
      if (copies === null) return null;
      return copies === "handoff" ? copyHandoff() : copyText(host.clipboard(), standingMessage(standing()));
    },
    isHeld: () => held().on,
    heldCount: () => held().count,
    flipHold: () => {
      setHeld(!held().on);
    },
    setStatusLine: (next) => {
      if (next !== null && !Object.hasOwn(STATUS_TEXT, next)) {
        throw new Error("setStatusLine: unknown status " + next + "; expected one of " + Object.keys(STATUS_TEXT).join(", "));
      }
      current = next;
      status.setStatus(next);
      drawStatus();
      return next;
    },
    getStatusLine: () => current,
    statusText: () => current && STATUS_TEXT[current],
    statusLine: () => status.view(),
    waitBanner: () => status.banner(),
    agentLine: () => agentLine(status.facts().answer, host.now()),
    setAgentLiveness: (answer) => {
      status.setAnswer(answer);
      drawStatus();
      return answer;
    },
    setLimitNote: (text) => {
      status.setLimit(text);
      drawStatus();
      return text;
    },
    hideRefusal: () => {
      refusal.end();
      return closeRefusal();
    },
    dismissRefusal: () => {
      refusal.dismiss();
      return closeRefusal();
    },
    markRefusalPending: () => {
      const drawn = parts();
      drawn?.refusal.pending();
      return drawn !== null;
    },
    nudgeRefusal: () => {
      const refused = refusal.info();
      if (!refused) return false;
      if (refusal.shown()) view.setCollapsed(false, false);
      else showRefusal(refused);
      parts()?.refusal.nudge();
      return true;
    }
  };
}
