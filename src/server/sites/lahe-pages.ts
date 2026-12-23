/*
 * read-when: Changing a page or note Lahe writes itself: an unknown name, a file that is not there, a copy or a page with its own review.
 */

import { route } from "../../contract/routes.ts";
import { PAGES } from "../../contract/site-addresses.ts";
import { styleSheet } from "../rendering/doc-style.ts";
import { escapeHtml } from "../rendering/entities.ts";
import { TAB_ICON_LINK } from "../rendering/tab-icon.ts";

const STATUS_DARK =
  "@media (prefers-color-scheme: dark){:root{" +
  "--surface:#1f1e1a;--surface-raised:#2a2924;--on-surface:#f7f7f5;--on-surface-soft:#d9d7d1;" +
  "--on-surface-faint:#b3b0a8;--border:#4a4842;--rule:#4a4842;--link:#c4b5fd;--accent-tint:#2a2924}}";

function escaped(value: string): string {
  return escapeHtml(value).replace(/'/g, "&#39;");
}

function statusPage(title: string, paragraphs: readonly string[]): string {
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    "<title>" + escaped(title) + "</title>",
    TAB_ICON_LINK,
    "<style>" + styleSheet() + STATUS_DARK + "</style>",
    '</head><body><main data-lahe-status="page">',
    '<div class="hero"><h1>' + escaped(title) + "</h1>",
    paragraphs.join("\n"),
    "</div></main></body></html>"
  ].join("\n");
}

export function libraryAddress(printedPort: number): string {
  return (
    "http://" +
    PAGES.LIBRARY_NAME +
    "." +
    PAGES.SUFFIX +
    (printedPort === 80 ? "" : ":" + String(printedPort)) +
    route("catalog.page").path
  );
}

function libraryLink(href: string): string {
  return '<p><a href="' + escaped(href) + '">Open the Library</a> to find the document you meant.</p>';
}

export function unknownNamePage(name: string, libraryHref: string): string {
  return statusPage("No document by that name", [
    '<p class="lede">Lahe has no document at <code>' +
      escaped(name + "." + PAGES.SUFFIX) +
      "</code>. The address may be mistyped, or it may come from another computer or another state folder.</p>",
    libraryLink(libraryHref)
  ]);
}

export function gonePage(file: string, libraryHref: string): string {
  return statusPage("This file is not there right now", [
    '<p class="lede">Lahe looked for <code>' +
      escaped(file) +
      "</code> and it is not on disk. If something is building it, this page will show it when it is ready. " +
      "Otherwise it may have been moved, renamed or deleted.</p>",
    libraryLink(libraryHref)
  ]);
}

export function movedNote(goneFile: string, shownFile: string, libraryHref: string, heldBy: string | null): string {
  return (
    '<p class="lahe-readonly-note lahe-moved-note">This file\'s worktree is gone.<br>' +
    "This is the copy in the main checkout, read-only.<br>" +
    "This copy: <code>" +
    escaped(shownFile) +
    "</code><br>" +
    "It was served from: <code>" +
    escaped(goneFile) +
    "</code><br>" +
    (heldBy === null || heldBy === "" ? "" : "This copy has its own review now: <b>" + escaped(heldBy) + "</b>.<br>") +
    'To keep commenting, open it from <a href="' +
    escaped(libraryHref) +
    '">the Library</a>. Its comments come with it.</p>'
  );
}

export function ownReviewNote(file: string): string {
  return (
    '<p class="lahe-readonly-note lahe-own-review-note">This document has its own review.<br>' +
    "Open it at its own address to comment on it: <code>" +
    escaped(file) +
    "</code></p>"
  );
}
