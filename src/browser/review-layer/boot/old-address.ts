/*
 * read-when: A page at a stable address lacks comments made at its old one.
 */

import { isValidItem } from "../../../contract/item-check.ts";
import type { Item } from "../../../contract/record.ts";
import type { HeldRecords } from "../review/sync/held-records.ts";
import type { PageAddresses } from "./this-page.ts";

const STABLE_HOST = /\.lahe(\.localhost)?$/;

export function asksForOldRecords(hostname: string, addresses: PageAddresses): boolean {
  return addresses.aliases.length > 0 || addresses.spellings.length > 0 || STABLE_HOST.test(hostname);
}

export async function bringOldRecords(options: {
  readonly read: () => Promise<HeldRecords>;
  readonly mayWrite: () => boolean;
  readonly isHere: (item: Item) => boolean;
  readonly adopt: (records: readonly Item[]) => readonly Item[];
  readonly showOthers: (groups: HeldRecords["others"]) => void;
  readonly adopted: (items: readonly Item[]) => void;
}): Promise<readonly Item[]> {
  const held = await options.read();
  options.showOthers(held.others);
  if (!options.mayWrite()) return [];
  const taken = options.adopt(held.records.filter(isValidItem).filter(options.isHere));
  if (taken.length > 0) options.adopted(taken);
  return taken;
}
