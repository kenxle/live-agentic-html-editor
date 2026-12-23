/*
 * read-when: A read-only window forgets that it is one, or says so after it got the review back.
 */

import { describe } from "../../../contract/failures.ts";
import type { RefusalInfo } from "./rail-types.ts";
import type { Standing } from "./status-words.ts";

export interface RefusalFact {
  set(info: RefusalInfo): void;
  dismiss(): void;
  end(): void;
  info(): RefusalInfo | null;
  shown(): RefusalInfo | null;
  standing(): Standing | null;
}

export function createRefusalFact(): RefusalFact {
  let refused: { readonly info: RefusalInfo; readonly shown: boolean } | null = null;
  return {
    set: ({ reason, refusedBy }) => {
      refused = { info: { reason: reason ?? null, refusedBy: refusedBy ?? null }, shown: true };
    },
    dismiss: () => {
      if (refused) refused = { ...refused, shown: false };
    },
    end: () => {
      refused = null;
    },
    info: () => refused?.info ?? null,
    shown: () => (refused?.shown ? refused.info : null),
    standing: () => {
      if (!refused) return null;
      const older = refused.info.refusedBy === "contract";
      const code = older ? "HELPER_CONTRACT_OLDER" : "SECOND_WINDOW_REFUSED";
      return { code, message: describe(code).message, copy: (older && refused.info.reason) || null };
    }
  };
}
