/*
 * read-when: Changing the id a heading gets, or when a link to a heading does not land.
 */

import { isJsonObject } from "../../contract/json-object.ts";
import type { Token } from "../../../vendor/marked/marked.cjs";
import { decodeEntities, escapeHtml } from "./entities.ts";

interface Parts {
  readonly type: string;
  readonly text?: unknown;
  readonly tokens?: unknown;
  readonly items?: unknown;
}

type Slugger = (text: string) => string;

function isToken(value: unknown): value is Token {
  return isJsonObject(value) && typeof value["type"] === "string";
}

function tokensIn(value: unknown): Token[] {
  return Array.isArray(value) ? value.filter(isToken) : [];
}

function headingText(tokens: readonly Token[]): string {
  return tokens
    .map((token) => {
      const { type, text, tokens: inner }: Parts = token;
      if (type === "image" || type === "html") return "";
      if (Array.isArray(inner)) return headingText(tokensIn(inner));
      const written = typeof text === "string" ? text : "";
      if (type === "codespan" || type === "escape") return written;
      return decodeEntities(written.replace(/&nbsp;/gi, "\u00a0")).replace(/&[a-zA-Z][a-zA-Z0-9]*;/g, "");
    })
    .join("");
}

function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
    .replace(/ /g, "-");
  return slug.startsWith("lahe-") ? "section-" + slug : slug;
}

function createSlugger(): Slugger {
  const seen = new Map<string, number>();
  return (text) => {
    const base = slugify(text);
    let slug = base;
    let repeats = seen.get(base);
    if (repeats === undefined) {
      seen.set(base, 0);
    } else {
      do {
        repeats += 1;
        slug = base + "-" + String(repeats);
      } while (seen.has(slug));
      seen.set(base, repeats);
    }
    if (!seen.has(slug)) seen.set(slug, 0);
    return slug;
  };
}

export function headingIds(tokens: readonly Token[]): ReadonlyMap<Token, string> {
  const ids = new Map<Token, string>();
  const slug = createSlugger();
  const walk = (list: readonly Token[]): void => {
    for (const token of list) {
      const { type, tokens: inner, items }: Parts = token;
      if (type === "heading") {
        ids.set(token, slug(headingText(tokensIn(inner))));
        continue;
      }
      walk(tokensIn(inner));
      walk(tokensIn(items));
    }
  };
  walk(tokens);
  return ids;
}

export function addHeadingIds(html: string): string {
  const slug = createSlugger();
  return html.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (whole: string, depth: string, inner: string) => {
    const id = slug(decodeEntities(inner.replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, "\u00a0")));
    return id === "" ? whole : "<h" + depth + ' id="' + escapeHtml(id) + '">' + inner + "</h" + depth + ">";
  });
}
