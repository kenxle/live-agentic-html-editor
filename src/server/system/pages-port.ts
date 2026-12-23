/*
 * read-when: Changing which port pages are served on when no option names one.
 */

import { PAGES } from "../../contract/site-addresses.ts";

export function pagesPortFrom(options: { readonly pagesPort?: number | undefined; readonly port?: number | undefined }): number {
  if (options.pagesPort !== undefined) return options.pagesPort;
  if (options.port === 0) return 0;
  const configured = process.env[PAGES.PORT_ENV];
  if (configured !== undefined && configured !== "" && Number.isInteger(Number(configured))) return Number(configured);
  return PAGES.PORT;
}
