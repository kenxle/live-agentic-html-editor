/*
 * read-when: Replay compares an edit with something other than what the page says now, or compares it again for nothing.
 */

import { KIND } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { blockText } from "../../../domain/block-text.ts";
import { decodeEntities } from "../../../domain/html-syntax.ts";
import { markupAsCompared, pageStampOf, textAsCompared } from "../anchoring/kept-reading.ts";
import { BRANCH, compare } from "./record-compare.ts";
import type { Verdict } from "./record-compare.ts";
import { createRecordMemory } from "./record-memory.ts";
import type { Replaying } from "./replay-context.ts";
import { splitPieces } from "./split-pieces.ts";
import { splitRegion } from "./split-region.ts";
import type { SplitRegion } from "./split-region.ts";

const splits = createRecordMemory<SplitRegion | null>();
const verdicts = createRecordMemory<Verdict>();

export function endComparisonsPass(): void {
  splits.endPass();
  verdicts.endPass();
}

export function valueOf(item: Item, element: Element): string {
  return item.kind === KIND.FORMAT_ONLY ? markupAsCompared(element) : textAsCompared(element);
}

export function valueInMarkup(item: Item, html: string): string {
  const text = blockText(html);
  return item.kind === KIND.FORMAT_ONLY ? text : decodeEntities(text);
}

export function splitAt(item: Item, element: Element, on: Replaying): SplitRegion | null {
  if (!splitPieces(item)) return null;
  const stamp = pageStampOf(on.root);
  return splits.recall(item.id, stamp && [on.wordingOf(item), element, stamp.page], () => {
    const holdsNoVersion = compare(item, { text: valueOf(item, element) }).branch === BRANCH.CONTENT_CHANGED;
    return splitRegion(item, element, holdsNoVersion);
  });
}

export function verdictAt(item: Item, theirs: string, element: Element, split: SplitRegion | null, on: Replaying): Verdict {
  const html = markupAsCompared(element);
  return verdicts.recall(item.id, [on.wordingOf(item), theirs, html, split], () =>
    compare(item, { text: theirs, html, following: split?.following ?? null })
  );
}
