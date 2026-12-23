/*
 * read-when: A record carries the wrong page, or a client-side move is read as the same page.
 */

import type { Item } from "../../../contract/record.ts";
import { pageFrom, pageKeyFor, samePage } from "../../../domain/page-identity.ts";
import type { PageLocation, PageView } from "../../../domain/page-identity.ts";

export interface PageAddresses {
  readonly aliases: readonly string[];
  readonly pathAliases: readonly string[];
  readonly spellings: readonly string[];
}
export interface ThisPage {
  now: () => PageView;
  look: () => PageView;
  moved: () => boolean;
  holds: (item: Item) => boolean;
}

export function createThisPage(options: {
  readonly location: () => PageLocation;
  readonly title: () => string;
  readonly addresses: PageAddresses;
}): ThisPage {
  const { aliases, pathAliases, spellings } = options.addresses;

  function look(): PageView {
    const { origin, pathname, href } = options.location();
    return pageFrom(
      { origin: origin ?? null, pathname: pathname ?? null, href: href ?? null, title: options.title() },
      { seq: 1, aliases, path_aliases: pathAliases, spellings }
    );
  }

  let page = look();
  return {
    now: () => page,
    look,
    moved: () => {
      const next = look();
      if (pageKeyFor(next) === pageKeyFor(page)) return false;
      page = next;
      return true;
    },
    holds: (item) => samePage(item, page)
  };
}
