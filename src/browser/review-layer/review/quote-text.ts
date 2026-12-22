/*
 * read-when: A comment's quote is not found in text that holds it.
 */

export interface TextPlace {
  readonly text: string;
  readonly at: number;
}

export const PAINT_MAX_TEXT_RATIO = 2;

const INVISIBLES = "\u200b\u200c\u200d\u2060";

function collapseWalk(raw: string, stopAt: number): TextPlace {
  let text = "";
  let lastWasSpace = true;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charAt(i);
    if (INVISIBLES.includes(ch)) continue;
    if (/\s/.test(ch)) {
      if (lastWasSpace) continue;
      lastWasSpace = true;
      text += " ";
    } else {
      lastWasSpace = false;
      text += ch;
    }
    if (stopAt >= 0 && text.length - 1 === stopAt) return { text, at: i };
  }
  if (text.endsWith(" ")) text = text.slice(0, -1);
  return { text, at: -1 };
}

export function collapseForMatch(raw: string | null | undefined): string {
  return collapseWalk(raw ?? "", -1).text;
}

export function rawIndexOfCollapsed(raw: string, index: number): number {
  return index < 0 ? -1 : collapseWalk(raw, index).at;
}

export function soleIndexOf(text: string, words: string): number {
  if (!text || !words) return -1;
  const first = text.indexOf(words);
  if (first === -1 || text.indexOf(words, first + 1) !== -1) return -1;
  return first;
}

export function tailBegins(text: string, quote: string): boolean {
  const head = quote.charAt(0);
  if (!head) return false;
  let at = text.indexOf(head, Math.max(0, text.length - quote.length));
  while (at !== -1) {
    if (quote.startsWith(text.slice(at))) return true;
    at = text.indexOf(head, at + 1);
  }
  return false;
}

export function paintableSize(saved: string | null | undefined, found: string): boolean {
  const want = collapseForMatch(saved);
  const have = collapseForMatch(found);
  if (!want || !have) return false;
  return have.length <= want.length * PAINT_MAX_TEXT_RATIO;
}
