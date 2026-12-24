/*
 * read-when: Changing what lahe review and lahe write print below the report of lahe add.
 */

import { FILE_LIMIT } from "../../server/rendering/markdown-links.ts";
import type { WrittenArtifact } from "../../server/rendering/artifact.ts";
import type { SiteAsked } from "./site-plan.ts";

export interface OpenedPage {
  readonly url: string;
  readonly root: string | null;
  readonly site: SiteAsked;
}

function plural(count: number): string {
  return count === 1 ? "" : "s";
}

function scopeLines({ root, site }: OpenedPage, only: boolean, notesFolder: string | null): readonly string[] {
  if (site.served === "page") {
    return [
      "  scope     this page only. Nothing else in its folder is served at this address",
      ...(notesFolder === null ? [] : ["  notes in  " + notesFolder])
    ];
  }
  const isOuter = root !== null && root !== site.root;
  const about =
    site.served === "folder"
      ? "  (every page in it is this one review; links between them keep the rail)"
      : isOuter
        ? "  (a folder already served at this address, which holds this page)"
        : "  (the page's own folder, which is everything this address can serve)";
  const rootLine = "  root      " + (root ?? site.root) + about;
  if (only) return [rootLine, "  scope     only this page. Other pages under that root are served without the rail"];
  if (site.served === "folder") return [rootLine];
  return [
    rootLine,
    "  scope     the rail follows links onto any page under that root.",
    "            Rerun with --only to keep this review to the one page."
  ];
}

export function openedText(page: OpenedPage, only: boolean, notesFolder: string | null): string {
  return ["", "  open      " + page.url, ...scopeLines(page, only, notesFolder), ""].join("\n");
}

export function sourceText(source: string, rendered: WrittenArtifact, notes: boolean): string {
  const mounts = notes ? 0 : rendered.linkMounts.length;
  const past = notes ? 0 : rendered.linkFilesPast;
  return [
    "  source    " + source + "  (Markdown rendered deterministically)",
    "  rebuild   nothing to do. Edit the Markdown and the page re-renders and reloads itself",
    ...(mounts === 0 ? [] : ["  links     " + String(mounts) + " linked folder" + plural(mounts) + " served read-only at this address"]),
    ...(past === 0
      ? []
      : ["  links     " + String(past) + " local link" + plural(past) + " past the " + String(FILE_LIMIT) + "-file limit render as inert text"]),
    ""
  ].join("\n");
}
