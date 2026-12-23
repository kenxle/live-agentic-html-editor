/*
 * read-when: Changing how the block at the top of a Markdown file is read, or which line in it names a style.
 */

import { isStyleId } from "../../contract/style-rules.ts";
import type { StyleId } from "../../contract/style-rules.ts";

const BLOCK = /^---\r?\n(?:([\s\S]*?)\r?\n)?---(?:\r?\n|$)/;
const STYLE_LINE = /^lahe-style:[ ]*([^ ]*)[ ]*$/;

export interface SourceParts {
  readonly frontmatter: string | null;
  readonly body: string;
}

export interface StyleLine {
  readonly id: StyleId;
  readonly line: number;
}

export function splitFrontmatter(source: string): SourceParts {
  const match = BLOCK.exec(source);
  if (match === null) return { frontmatter: null, body: source };
  return { frontmatter: match[1] ?? "", body: source.slice(match[0].length) };
}

export function styleFromFrontmatter(frontmatter: string | null): StyleLine | null {
  if (frontmatter === null) return null;
  for (const [line, text] of frontmatter.split(/\r?\n/).entries()) {
    const id = STYLE_LINE.exec(text)?.[1];
    if (isStyleId(id)) return { id, line };
  }
  return null;
}

export function onlyStyleLine(frontmatter: string, style: StyleLine | null): boolean {
  if (style === null) return false;
  return frontmatter.split(/\r?\n/).every((line, index) => index === style.line || line.trim() === "");
}
