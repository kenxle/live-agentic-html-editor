/*
 * read-when: Changing what is done to the body pandoc wrote: the file-name title, its links or its heading ids.
 */

import { decodeEntities } from "./entities.ts";
import { addHeadingIds } from "./heading-ids.ts";
import type { WriteLink } from "./link-html.ts";
import { titleHeading } from "./marked-body.ts";
import type { BodyTitle } from "./marked-body.ts";
import { NONCE } from "./pandoc.ts";

const FILE_TITLE_PLACE = '<div class="hero">\n<!--lahe:file-title-->';

const MARKED_LINK = new RegExp(
  '<a\\s([^>]*?)\\s?data-lahe-link="' +
    NONCE +
    ':(\\d+)"([^>]*)>([\\s\\S]*?)</a><!--/lahe-link ' +
    NONCE +
    ":\\2-->",
  "g"
);

function attribute(attrs: string, name: "href" | "title"): string | null {
  const value = new RegExp("(?:^|\\s)" + name + '="([^"]*)"').exec(attrs)?.[1];
  return value === undefined ? null : decodeEntities(value);
}

export function pandocBody(written: string, title: BodyTitle, writeLink: WriteLink): string {
  const titled = written.startsWith(FILE_TITLE_PLACE)
    ? '<div class="hero">\n' + titleHeading(title) + written.slice(FILE_TITLE_PLACE.length)
    : written;
  const linked = titled.replace(MARKED_LINK, (...found: string[]) => {
    const [, before = "", , after = "", text = ""] = found;
    const attrs = before + " " + after;
    return writeLink(attribute(attrs, "href") ?? "", attribute(attrs, "title"), text);
  });
  return addHeadingIds(linked);
}
