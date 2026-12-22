/*
 * read-when: Changing the note that asks the agent for a style, or when a request shows as waiting or answered wrongly.
 */

import { KIND } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { RESERVED_ID, RESERVED_NAME, isStyleId, isStyleName } from "../../../contract/style-rules.ts";
import { isUnansweredReady } from "../../../domain/item-status.ts";
import type { DocumentStyleId } from "./installed-styles.ts";

const MARKER = /lahe-style:[ \t]*([a-z0-9][a-z0-9-]*)/;

export function noteWords(id: string, name: string): string | null {
  if (id === RESERVED_ID) return "Use the " + RESERVED_NAME + " for this page (lahe-style: " + RESERVED_ID + ").";
  if (!isStyleId(id) || !isStyleName(name)) return null;
  return "Use the " + name + " style for this page (lahe-style: " + id + ").";
}

export function isWaiting(items: readonly Item[], id: DocumentStyleId): boolean {
  return items.some(
    (item) => item.kind === KIND.NOTE && isUnansweredReady(item) && MARKER.exec(item.note ?? "")?.[1] === id
  );
}
