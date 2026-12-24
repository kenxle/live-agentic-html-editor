/*
 * read-when: Changing the Library's address as lahe library prints it, or when the address it prints does not open.
 */

import { DEFAULT_HOST } from "../../contract/helper-address.ts";
import { route } from "../../contract/routes.ts";
import { PAGES, siteOrigin } from "../../contract/site-addresses.ts";
import type { Ready } from "../../server/store/ready-reading.ts";

export function libraryUrl(ready: Pick<Ready, "port" | "pages">): string {
  const { port, pages } = ready;
  const origin = pages === null ? "http://" + DEFAULT_HOST + ":" + String(port) : siteOrigin(PAGES.LIBRARY_NAME, pages.printed_port);
  return origin + route("catalog.page").path;
}
