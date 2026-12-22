/*
 * read-when: Changing the page's body when marked draws it: the hero, the numbered sections, code blocks or tables.
 */

import markedPackage from "../../../vendor/marked/marked.cjs";
import type { Token, Tokens } from "../../../vendor/marked/marked.cjs";
import { FILE_TITLE_ATTR, FILE_TITLE_VALUE } from "../../contract/markers.ts";
import { escapeHtml } from "./entities.ts";
import { headingIds } from "./heading-ids.ts";
import type { WriteLink } from "./link-html.ts";

const DIALECT = { gfm: true, breaks: false };

export interface BodyTitle {
  readonly text: string;
  readonly fromFileName: boolean;
}

export interface MarkedBody {
  readonly html: string;
  readonly mermaid: boolean;
}

interface Section {
  readonly heading: Tokens.Heading;
  readonly body: Token[];
}

interface Sections {
  readonly heading: Tokens.Heading | null;
  readonly lede: Token[];
  readonly sections: readonly Section[];
}

export function titleHeading(title: BodyTitle): string {
  const chrome = title.fromFileName ? " " + FILE_TITLE_ATTR + '="' + FILE_TITLE_VALUE + '"' : "";
  return "<h1" + chrome + ">" + escapeHtml(title.text) + "</h1>";
}

function isHeading(token: Token): token is Tokens.Heading {
  return token.type === "heading";
}

function splitSections(tokens: readonly Token[]): Sections {
  let heading: Tokens.Heading | null = null;
  const lede: Token[] = [];
  const sections: Section[] = [];
  for (const token of tokens) {
    const open = sections.at(-1);
    if (isHeading(token) && token.depth === 1 && heading === null && open === undefined) heading = token;
    else if (isHeading(token) && token.depth === 2) sections.push({ heading: token, body: [] });
    else (open?.body ?? lede).push(token);
  }
  return { heading, lede, sections };
}

export function markedBody(markdown: string, title: BodyTitle, writeLink: WriteLink): MarkedBody {
  const lexed = markedPackage.marked.lexer(markdown, DIALECT);
  const page = splitSections(lexed);
  const ids = headingIds(lexed);
  let mermaid = false;
  const idOf = (token: Token): string => {
    const slug = ids.get(token);
    return slug === undefined || slug === "" ? "" : ' id="' + escapeHtml(slug) + '"';
  };

  const renderer = new markedPackage.Renderer();
  renderer.link = (token) => writeLink(token.href, token.title ?? null, renderer.parser.parseInline(token.tokens));
  renderer.code = (token) => {
    const language = (token.lang ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
    if (language === "mermaid") {
      mermaid = true;
      return '<pre class="mermaid">' + escapeHtml(token.text) + "</pre>\n";
    }
    const className = language === "" ? "" : ' class="language-' + escapeHtml(language) + '"';
    return "<pre><code" + className + ">" + escapeHtml(token.text) + "</code></pre>\n";
  };
  const plainTable = renderer.table.bind(renderer);
  renderer.table = (token) => '<div class="scrollx">' + plainTable(token) + "</div>\n";
  renderer.heading = (token) => {
    const tag = "h" + String(token.depth);
    return "<" + tag + idOf(token) + ">" + renderer.parser.parseInline(token.tokens) + "</" + tag + ">\n";
  };

  const parser = new markedPackage.Parser({ ...DIALECT, renderer });
  const chunk = (tokens: readonly Token[]): string =>
    tokens.length === 0 ? "" : parser.parse(Object.assign([...tokens], { links: lexed.links }));
  const lede = chunk(page.lede);
  const hero =
    page.heading === null
      ? titleHeading(title)
      : "<h1" + idOf(page.heading) + ">" + parser.parseInline(page.heading.tokens) + "</h1>";
  const blocks = ['<div class="hero">', hero, lede, "</div>"];
  page.sections.forEach((section, index) => {
    blocks.push(
      '<section class="sheet">',
      '<div class="sheet-head"><h2' +
        idOf(section.heading) +
        ">" +
        parser.parseInline(section.heading.tokens) +
        '</h2><span class="n">Section ' +
        String(index + 1) +
        "</span></div>",
      chunk(section.body),
      "</section>"
    );
  });
  return { html: blocks.join("\n"), mermaid };
}
