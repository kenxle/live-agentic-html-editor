/*
 * read-when: The notice about waiting comments comes twice, or not at all.
 */

import { AGENT_LIVENESS } from "../../../contract/agent-liveness.ts";
import type { StoragePort } from "../storage/browser-storage.ts";
import type { AgentAnswer } from "./agent-answer.ts";
import type { ToastSpec } from "./rail-types.ts";
import type { BannerView } from "./status-words.ts";

export interface OverdueNotice {
  see(banner: BannerView, answer: AgentAnswer | null, presenting: boolean): void;
}

const KEPT_PREFIX = "lahe:overdue-notices:";
const KEPT_MAX = 50;

export function createOverdueNotice(
  storage: StoragePort | null,
  reviewId: string | null,
  toast: (spec: ToastSpec) => string | null,
  open: () => void
): OverdueNotice {
  const review = reviewId ?? "";
  const place = KEPT_PREFIX + review;
  let wasShown = false;

  function told(): readonly unknown[] {
    try {
      const kept: unknown = JSON.parse(storage?.getItem(place) ?? "[]");
      return Array.isArray(kept) ? kept : [];
    } catch {
      return [];
    }
  }

  function remember(keys: readonly unknown[]): void {
    try {
      storage?.setItem(place, JSON.stringify(keys.slice(-KEPT_MAX)));
    } catch {
      return;
    }
  }

  return {
    see: (banner, answer, presenting) => {
      if (presenting) return;
      const crossed = banner.shown && !wasShown;
      wasShown = banner.shown;
      if (!crossed || !answer?.oldestItem || !answer.oldestUnansweredText) return;
      const key = ["overdue", review, answer.oldestItem, answer.oldestUnansweredText].join(":");
      const before = told();
      if (before.includes(key)) return;
      remember([...before, key]);
      const words = AGENT_LIVENESS.PROMINENT;
      const { name } = banner;
      const check = name === null ? words.TOAST_CHECK : words.TOAST_CHECK_NAMED.replace("{name}", () => name);
      toast({ key, label: words.TOAST_LABEL, text: [banner.text, check, words.TOAST_OPEN].join(" "), onOpen: open });
    }
  };
}
