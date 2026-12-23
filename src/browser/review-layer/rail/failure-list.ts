/*
 * read-when: A problem chip comes back, does not go, or counts wrongly.
 */

import { failure, isCopyable, isFailureName, isFolded, isStanding, tolerateStorageQuota } from "../../../contract/failures.ts";
import type { Failure } from "../../../contract/failures.ts";
import type { JsonObject } from "../../../contract/json-object.ts";
import type { ChipStore } from "../storage/chips.ts";
import type { Chip, FailureList } from "./rail-types.ts";
import type { Standing } from "./status-words.ts";

export interface FailureBook extends FailureList {
  standing(): Standing | null;
  reload(): void;
}

function restored(stored: JsonObject): Chip | null {
  const code = stored["code"];
  if (typeof code !== "string" || !isFailureName(code) || isStanding(code)) return null;
  const { message, remedy, detail, at, count } = stored;
  const base = failure(code);
  const chip = {
    ...base,
    message: typeof message === "string" ? message : base.message,
    remedy: typeof remedy === "string" ? remedy : base.remedy,
    detail: typeof detail === "string" || typeof detail === "number" || typeof detail === "boolean" ? detail : null,
    at: typeof at === "string" ? at : base.at,
    count: typeof count === "number" && count > 0 ? count : 1,
    dismissed: false
  };
  return chip;
}

export function createFailureList(
  storage: { readonly store: ChipStore; readonly reviewId: string } | null,
  changed: { chips(): void; standing(): void }
): FailureBook {
  let chips: Chip[] = [];
  let dismissed = new Set<string>();
  let refused: Failure | null = null;

  function reload(): void {
    if (!storage) return;
    const stored = storage.store.readChips(storage.reviewId);
    const kept = stored.chips.map(restored).filter((chip) => chip !== null);
    chips = chips.filter((chip) => isStanding(chip.code)).concat(kept);
    dismissed = new Set(stored.dismissed);
  }

  function setRefused(next: Failure | null): void {
    if (next === refused) return;
    refused = next;
    changed.standing();
  }

  function keep(): void {
    if (storage) {
      tolerateStorageQuota(() => {
        storage.store.writeChips(storage.reviewId, { chips: chips.map((chip) => ({ ...chip })), dismissed: [...dismissed] });
      });
    }
    changed.chips();
  }

  reload();

  return {
    reload,
    add: (raised) => {
      if (isFolded(raised.code) && isCopyable(raised.code)) setRefused(raised);
      if (dismissed.has(raised.code)) return null;
      const at = chips.findIndex((chip) => chip.code === raised.code);
      const existing = chips[at];
      if (!existing) {
        const entry = { ...raised, count: 1, dismissed: false };
        chips.push(entry);
        keep();
        return entry;
      }
      if (raised.standing && existing.detail === raised.detail) return existing;
      const counted = !raised.standing && !existing.standing;
      const next = { ...existing, at: raised.at, detail: raised.detail, count: existing.count + (counted ? 1 : 0) };
      chips[at] = next;
      keep();
      return next;
    },
    dismiss: (code) => {
      const before = chips.length;
      chips = chips.filter((chip) => chip.code !== code);
      dismissed.add(code);
      keep();
      return chips.length !== before;
    },
    clear: (code) => {
      const every = code === undefined || code === null;
      if (refused && (every || refused.code === code)) setRefused(null);
      const before = chips.length;
      chips = chips.filter((chip) => !every && chip.code !== code);
      if (chips.length === before) return false;
      keep();
      return true;
    },
    isDismissed: (code) => dismissed.has(code),
    list: () => chips.slice(),
    count: () => chips.length,
    standing: () => {
      if (!refused) return null;
      const copy = typeof refused.detail === "string" && refused.detail ? refused.detail : null;
      return { code: refused.code, message: refused.message, copy };
    }
  };
}
