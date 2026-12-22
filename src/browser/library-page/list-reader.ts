/*
 * read-when: Changing when the Library parses its list again, or when reading a long list holds up a click.
 */

import { READ_SLICE, readInSlices } from "./library.ts";
import type { Library } from "./library.ts";

export type ListRead = { readonly kind: "same" } | { readonly kind: "new"; readonly library: Library } | { readonly kind: "unreadable" };

export interface ListReader {
  readonly read: (text: string) => Promise<ListRead>;
}

export function createListReader(nextTask: () => Promise<void>): ListReader {
  let last: string | null = null;
  return {
    read: async (text) => {
      if (text === last) return { kind: "same" };
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        return { kind: "unreadable" };
      }
      const slices = readInSlices(value, READ_SLICE);
      let step = slices.next();
      while (step.done !== true) {
        await nextTask();
        step = slices.next();
      }
      const library = step.value;
      if (library === null) return { kind: "unreadable" };
      last = text;
      return { kind: "new", library };
    }
  };
}
