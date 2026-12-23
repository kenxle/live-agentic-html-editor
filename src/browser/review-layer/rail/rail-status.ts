/*
 * read-when: The dot, the banner or the notice about waiting comments is drawn at the wrong moment.
 */

import { readAgentAnswer } from "./agent-answer.ts";
import type { CardListHost } from "./card-list.ts";
import type { CopyResult } from "./clipboard.ts";
import { setText } from "./elements.ts";
import { PILL_TITLE } from "./head-words.ts";
import type { OverdueNotice } from "./overdue-notice.ts";
import type { RailParts } from "./rail-frame.ts";
import { STATUS } from "./rail-names.ts";
import type { StorageStatus } from "./rail-names.ts";
import { ageLabel, agesByItself, bannerView, statusView } from "./status-words.ts";
import type { BannerView, Standing, StatusView } from "./status-words.ts";

export interface TickClock {
  setInterval(run: () => void, ms: number): unknown;
  clearInterval(timer: unknown): void;
}
export interface PillWait {
  readonly late: boolean;
  readonly text: string;
  readonly title: string;
}
export interface RailStatus {
  readonly facts: CardListHost["facts"];
  view(): StatusView;
  banner(): BannerView;
  pillWait(): PillWait;
  setStatus(status: StorageStatus | null): void;
  setAnswer(answer: unknown): void;
  setLimit(text: string | null): void;
  setCopied(result: CopyResult): void;
  draw(parts: RailParts | null, presenting: boolean): void;
  standingChanged(parts: RailParts | null): void;
  mounted(yes: boolean): void;
}

const TICK_MS = 30000;

export function createRailStatus(
  now: () => number,
  timers: TickClock | null,
  standing: () => Standing | null,
  notice: OverdueNotice,
  changed: () => void
): RailStatus {
  let status: StorageStatus | null = null;
  let answer: ReturnType<typeof readAgentAnswer> = null;
  let limit = "";
  let copied: CopyResult | null = null;
  let timer: unknown = null;
  let running = false;

  const view = (): StatusView => statusView({ status, answer, standing: standing(), now: now() });
  const banner = (): BannerView => bannerView(view(), answer);

  function tick(): void {
    const needed = running && agesByItself(answer, now());
    if (needed === (timer !== null)) return;
    if (!needed) {
      timers?.clearInterval(timer);
      timer = null;
      return;
    }
    timer =
      timers?.setInterval(() => {
        changed();
        tick();
      }, TICK_MS) ?? null;
  }

  return {
    view,
    banner,
    facts: () => ({ status, answer, now: now() }),
    pillWait: () => {
      const { shown, agedMs, text, check } = banner();
      if (!shown) return { late: false, text: "", title: PILL_TITLE };
      return { late: true, text: ageLabel(agedMs), title: [text, check, PILL_TITLE].join(" ") };
    },
    setStatus: (next) => {
      status = next;
    },
    setAnswer: (next) => {
      answer = readAgentAnswer(next);
      tick();
    },
    mounted: (yes) => {
      running = yes;
      tick();
    },
    setLimit: (text) => {
      limit = text ?? "";
    },
    setCopied: (result) => {
      copied = result;
    },
    standingChanged: (parts) => {
      if (status === STATUS.KEPT_LOCALLY) parts?.dot.draw(view());
    },
    draw: (parts, presenting) => {
      const line = view();
      const wait = bannerView(line, answer);
      if (!wait.shown) copied = null;
      notice.see(wait, answer, presenting);
      if (!parts) return;
      parts.dot.draw(line);
      parts.pill.drawDot(line);
      parts.banner.draw(wait, copied);
      setText(parts.limit, status === STATUS.KEPT_LOCALLY ? limit : "");
    }
  };
}
