/*
 * read-when: Changing how Markdown becomes a review page, or when a rendered page looks wrong.
 */

import path from "node:path";
import { RENDER_NOTE, RENDER_NOTE_NAME } from "../../contract/markers.ts";
import { RESERVED_ID } from "../../contract/style-rules.ts";
import type { StyleId } from "../../contract/style-rules.ts";
import { DOC_STYLE_ATTR, MERMAID_ASSET, MERMAID_INIT, styleSheet } from "./doc-style.ts";
import { escapeHtml } from "./entities.ts";
import { onlyStyleLine, styleFromFrontmatter } from "./frontmatter.ts";
import { createLinkWriter } from "./link-html.ts";
import { markedBody } from "./marked-body.ts";
import type { BodyTitle, MarkedBody } from "./marked-body.ts";
import { createRegistry } from "./markdown-links.ts";
import type { LinkRegistry } from "./markdown-links.ts";
import { assetPrefix, ownMounts, readParts, sourceFolder } from "./markdown-source.ts";
import { pandocBody } from "./pandoc-body.ts";
import { render as drawWithPandoc } from "./pandoc.ts";
import type { RenderOutcome } from "./pandoc.ts";
import type { SourceParts } from "./frontmatter.ts";
import { linkTag } from "./styles.ts";
import { TAB_ICON_LINK } from "./tab-icon.ts";

function renderNoteMeta(reason: "missing" | "unreadable" | "too-old" | "failed" | "slow"): string {
  const value = reason === "slow" ? RENDER_NOTE.SLOW : reason === "failed" ? RENDER_NOTE.FAILED : RENDER_NOTE.MISSING;
  return '<meta name="' + RENDER_NOTE_NAME + '" content="' + value + '">';
}

export interface PageOptions {
  readonly assetPrefix?: string | undefined;
  readonly links?: LinkRegistry | undefined;
  readonly noFollow?: boolean | undefined;
  readonly background?: boolean | undefined;
  readonly engine?: "marked" | "pandoc" | undefined;
  readonly note?: string | undefined;
  readonly readOnlyNote?: boolean | undefined;
  readonly parts?: SourceParts | undefined;
}

export interface RenderedPage {
  readonly html: string;
  readonly styleId: StyleId | null;
  readonly engine: "pandoc" | "marked";
  readonly note: string | null;
  readonly mermaid: boolean;
  readonly askAgainAt: number | null;
}

export function sourceNote(sourcePath: string): string {
  return (
    '<p class="lahe-readonly-note">Read-only rendered view of <code>' +
    escapeHtml(sourcePath) +
    "</code><br>This document is not under review.</p>"
  );
}

export function hasFencedDiv(body: string): boolean {
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== null) {
      if (open?.startsWith(fence.charAt(0)) === true && open.length >= fence.length && /^ {0,3}[`~]+\s*$/.test(line)) {
        fence = null;
      }
      continue;
    }
    if (open !== undefined) fence = open;
    else if (/^ {0,3}:{3,}/.test(line)) return true;
  }
  return false;
}

function titleOf(source: string, body: string): BodyTitle {
  const heading = /^#\s+(.+)$/m.exec(body)?.[1];
  const text = heading === undefined ? path.basename(source) : heading.replace(/[*_`]/g, "").trim();
  return { text, fromFileName: text === path.basename(source) };
}

function isRelativeUrl(value: string): boolean {
  return value !== "" && !value.startsWith("/") && !value.startsWith("#") && !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value);
}

function rewriteRelativeUrls(html: string, prefix: string): string {
  return html.replace(/\b(href|src)="([^"]*)"/g, (whole: string, attr: string, value: string) =>
    isRelativeUrl(value) ? attr + '="' + prefix + value + '"' : whole
  );
}

export function renderPage(source: string, options: PageOptions = {}): RenderedPage {
  const resolved = path.resolve(source);
  const parts = options.parts ?? readParts(resolved, options.noFollow === true);
  const prefix = options.assetPrefix || assetPrefix(resolved);
  const sourceDir = sourceFolder(resolved);
  const registry = options.links ?? createRegistry({ mounts: ownMounts(prefix, sourceDir) });
  const writeLink = createLinkWriter(sourceDir, registry);
  const title = titleOf(resolved, parts.body);
  const outcome: RenderOutcome =
    options.engine === "marked"
      ? { html: null, reason: "forced", note: null }
      : drawWithPandoc(parts.body, {
          ignoreEnv: options.engine === "pandoc",
          background: options.background === true ? resolved : null
        });

  let drawn: MarkedBody;
  if (outcome.html === null) {
    drawn = markedBody(parts.body, title, writeLink);
  } else {
    const html = pandocBody(outcome.html, title, writeLink);
    drawn = { html, mermaid: html.includes('<pre class="mermaid">') };
  }
  const plainFor = outcome.html === null && outcome.reason !== "forced" && hasFencedDiv(parts.body) ? outcome.reason : null;

  const style = styleFromFrontmatter(parts.frontmatter);
  const styleId = style !== null && style.id !== RESERVED_ID ? style.id : null;
  const metadata =
    parts.frontmatter === null || parts.frontmatter.trim() === "" || onlyStyleLine(parts.frontmatter, style)
      ? ""
      : '<details class="frontmatter"><summary>Document metadata</summary><pre data-block="Frontmatter"><code>' +
        escapeHtml(parts.frontmatter) +
        "</code></pre></details>";
  const html = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    "<title>" + escapeHtml(title.text) + "</title>",
    TAB_ICON_LINK,
    "<style " + DOC_STYLE_ATTR + ">",
    styleSheet(),
    "</style>" +
      (styleId === null ? "" : linkTag(styleId)) +
      (plainFor === null ? "" : renderNoteMeta(plainFor)) +
      '</head><body><main data-container="Markdown document">',
    options.note ?? (options.readOnlyNote === true ? sourceNote(resolved) : ""),
    rewriteRelativeUrls(drawn.html, prefix),
    metadata,
    "</main>",
    drawn.mermaid ? '<script src="./' + MERMAID_ASSET + '"></script><script>' + MERMAID_INIT + "</script>" : "",
    "</body></html>"
  ].join("\n");
  return {
    html,
    styleId,
    engine: outcome.html === null ? "marked" : "pandoc",
    note: plainFor !== null || outcome.reason === "failed" || outcome.reason === "slow" ? outcome.note : null,
    mermaid: drawn.mermaid,
    askAgainAt: outcome.reason === "slow" ? outcome.askAgainAt : null
  };
}

export function render(source: string, options: PageOptions = {}): string {
  return renderPage(source, options).html;
}
