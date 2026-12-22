/*
 * read-when: Changing which addresses the Library will send a tab to or link to, or when a row has no address link.
 */

import { LOOPBACK_ORIGIN_HOSTS } from "../../contract/review-write.ts";
import { PAGES, isSiteName } from "../../contract/site-addresses.ts";

export interface AddressLink {
  readonly href: string;
  readonly text: string;
}

function plainHttp(value: unknown): URL | null {
  if (typeof value !== "string" || value === "") return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  return parsed.protocol === "http:" && parsed.username === "" && parsed.password === "" ? parsed : null;
}

export function isLoopbackHttpUrl(value: unknown): value is string {
  const parsed = plainHttp(value);
  return parsed !== null && LOOPBACK_ORIGIN_HOSTS.some((host) => host === parsed.hostname);
}

export function isLaheSiteUrl(value: unknown): value is string {
  const host = plainHttp(value)?.hostname;
  const suffix = "." + PAGES.SUFFIX;
  return host?.endsWith(suffix) === true && isSiteName(host.slice(0, -suffix.length));
}

export function addressLink(value: string | null): AddressLink | null {
  if (!isLaheSiteUrl(value)) return null;
  const parsed = new URL(value);
  let path = parsed.pathname;
  try {
    path = decodeURIComponent(parsed.pathname);
  } catch {
    path = parsed.pathname;
  }
  return { href: value, text: parsed.host + path };
}
