/*
 * read-when: The agent adds words a second time after a paragraph was split.
 */

export interface SplitWords {
  readonly head: string | null;
  readonly tail: string | null;
}

export function foldWords(raw: string): string {
  return raw.replace(/\u200b/g, "").replace(/\s+/g, " ").trim();
}

function squeezed(words: string): string {
  return words.replaceAll(" ", "");
}

export function movedOffAnchor(anchorBefore: string | null, tailWords: string): string | null {
  const tail = foldWords(tailWords);
  return tail !== "" && foldWords(anchorBefore ?? "").includes(tail) ? tail : null;
}

export function movedOnSplit(moved: string | null, headWords: string, tailWords: string): SplitWords {
  if (moved === null) return { head: null, tail: null };
  const head = foldWords(headWords);
  const tail = foldWords(tailWords);
  if (squeezed(head + tail) !== squeezed(moved)) return { head: moved, tail: moved };
  return { head: head || null, tail: tail || null };
}

export function isOnlyMovedWords(words: string, moved: string | null): boolean {
  return moved !== null && foldWords(words) === moved;
}
