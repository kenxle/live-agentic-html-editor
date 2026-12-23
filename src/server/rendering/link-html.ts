/*
 * read-when: Changing the HTML one link of a rendered page gets: its words, its title, or whether it opens a new tab.
 */

import { escapeHtml } from "./entities.ts";
import { classify, FILE_LIMIT } from "./markdown-links.ts";
import type { LinkRegistry } from "./markdown-links.ts";

export type WriteLink = (href: string, title: string | null, text: string) => string;

const SCHEME = /^([A-Za-z][A-Za-z0-9+.-]*):/;

function newTabTarget(href: string): string {
  const scheme = SCHEME.exec(href)?.[1]?.toLowerCase();
  if (scheme === "mailto" || scheme === "tel") return "";
  return ' target="_blank" rel="noopener noreferrer"';
}

function span(className: string, why: string, text: string): string {
  return '<span class="' + className + '" title="' + why + '">' + text + "</span>";
}

export function createLinkWriter(sourceDir: string, registry: LinkRegistry): WriteLink {
  return (href, titleText, text) => {
    const title = titleText === null || titleText === "" ? "" : ' title="' + escapeHtml(titleText) + '"';
    const anchor = (address: string, extra: string): string =>
      '<a href="' + escapeHtml(address) + '"' + title + extra + ">" + text + "</a>";
    const decision = classify(href, sourceDir, registry);
    switch (decision.kind) {
      case "translate":
        return anchor(decision.url, "");
      case "inert": {
        const because =
          decision.reason === "too-many"
            ? "this page links more than " + String(FILE_LIMIT) + " files; open it on disk: "
            : "local file, open it on disk: ";
        return span("lahe-local-link", because + escapeHtml(decision.target), text);
      }
      case "blocked":
        return span(
          "lahe-blocked-link",
          escapeHtml(decision.scheme) + ": links are not opened from a rendered page",
          text
        );
      case "external":
        return anchor(href, newTabTarget(href));
      case "anchor":
      case "relative":
        return anchor(href, "");
    }
  };
}
