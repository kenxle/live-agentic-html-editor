/*
 * read-when: Changing when the Library parses its list again, or when reading a long list holds up a click.
 */

import { joinList } from "./held-list.ts";
import type { HeldList } from "./held-list.ts";
import { READ_SLICE, createReadMemo, readInSlices } from "./library.ts";
import type { Library } from "./library.ts";

export type ListRead =
  | { readonly kind: "same" }
  | { readonly kind: "new"; readonly library: Library }
  | { readonly kind: "ask-whole" }
  | { readonly kind: "unreadable" };

export interface ListReader {
  readonly read: (text: string) => Promise<ListRead>;
  readonly stamp: () => string | null;
}

export function createListReader(nextTask: () => Promise<void>): ListReader {
  const memo = createReadMemo();
  let held: HeldList | null = null;
  let last: string | null = null;

  async function readLibraryOf(value: unknown): Promise<Library | null> {
    const slices = readInSlices(value, READ_SLICE, memo);
    let step = slices.next();
    while (step.done !== true) {
      await nextTask();
      step = slices.next();
    }
    return step.value;
  }

  return {
    stamp: () => held?.stamp ?? null,
    read: async (text) => {
      if (text === last) return { kind: "same" };
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        return { kind: "unreadable" };
      }
      const joined = joinList(held, value);
      switch (joined.kind) {
        case "unreadable":
        case "ask-whole":
          return { kind: joined.kind };
        case "same":
          held = joined.held;
          last = text;
          return { kind: "same" };
        case "new": {
          const library = await readLibraryOf(joined.held.value);
          if (library === null) return { kind: "unreadable" };
          held = joined.held;
          last = text;
          return { kind: "new", library };
        }
      }
    }
  };
}
