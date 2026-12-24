/*
 * read-when: A problem chip comes back, does not go, or counts wrongly.
 */

import { canonical, failure, isFailureName, isStanding, tolerateStorageQuota } from "../../../contract/failures.ts";
import type { FailureCode } from "../../../contract/failure-codes.ts";
import type { Failure } from "../../../contract/failures.ts";
import type { JsonObject } from "../../../contract/json-object.ts";
import type { ChipStore } from "../storage/chips.ts";
import type { Chip, FailureList } from "./rail-types.ts";
import type { Standing } from "./status-words.ts";

export interface FailureBook extends FailureList {
  standing(): Standing | null;
  reload(): void;
}

const ABOUT_THE_CONNECTION: ReadonlySet<FailureCode> = new Set<FailureCode>([
  "HELPER_UNREACHABLE",
  "CSP_REFUSED",
  "SYNC_UNAUTHORIZED",
  "SYNC_ORIGIN_NOT_ALLOWED",
  "SECOND_WINDOW_REFUSED",
  "HELPER_CONTRACT_OLDER"
]);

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
  const standing = new Map<string, Failure>();

  function reload(): void {
    if (!storage) return;
    const stored = storage.store.readChips(storage.reviewId);
    const kept = stored.chips.map(restored).filter((chip) => chip !== null);
    chips = chips.filter((chip) => isStanding(chip.code)).concat(kept);
    dismissed = new Set(stored.dismissed);
  }

  function stand(raised: Failure): void {
    if (!ABOUT_THE_CONNECTION.has(canonical(raised.code))) return;
    const before = standing.get(raised.code);
    if (before && before.detail === raised.detail) return;
    standing.set(raised.code, raised);
    changed.standing();
  }

  function end(code: string | null): void {
    const ended = [...standing.keys()].filter((each) => code === null || each === code);
    for (const each of ended) standing.delete(each);
    if (ended.length > 0) changed.standing();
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
      stand(raised);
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
      end(code ?? null);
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
      const newest = [...standing.values()].at(-1);
      if (!newest) return null;
      const copy = typeof newest.detail === "string" && newest.detail ? newest.detail : null;
      return { code: newest.code, message: newest.message, copy };
    }
  };
}
