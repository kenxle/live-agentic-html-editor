/*
 * read-when: The page check asks twice, or not at all.
 */

import type { Item } from "../../../contract/record.ts";
import { pageCheckIds, pageCheckOptions, pageTextOf } from "./page-check.ts";

export interface CheckOnce { run: () => readonly string[] }

export function createCheckOnce(options: {
  readonly body: () => Element | null;
  readonly records: () => readonly Item[];
  readonly stampCarriable: () => boolean | null;
  readonly mayWrite: () => boolean;
  readonly reopen: (id: string) => void;
}): CheckOnce {
  const { body, records, stampCarriable, mayWrite, reopen } = options;
  const asked = new Set<string>();
  return {
    run: () => {
      const page = mayWrite() ? body() : null;
      if (!page) return [];
      const how = pageCheckOptions(page, { stampCarriable: stampCarriable() });
      const ids = pageCheckIds(records(), pageTextOf(page), how).filter((id) => !asked.has(id));
      for (const id of ids) {
        asked.add(id);
        reopen(id);
      }
      return ids;
    }
  };
}
