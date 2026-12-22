/*
 * read-when: Changing what the page accepts from the installed style list or a stylesheet address.
 */

import { isJsonObject } from "../../../contract/json-object.ts";
import {
  DESCRIPTION_MAX,
  PALETTE_MAX,
  RESERVED_ID,
  isHexColour,
  isStyleId,
  isStyleName
} from "../../../contract/style-rules.ts";
import type { HexColour, StyleId, StyleName } from "../../../contract/style-rules.ts";

export type DocumentStyleId = StyleId | typeof RESERVED_ID;

export interface InstalledStyle {
  readonly id: StyleId;
  readonly name: StyleName;
  readonly description: string;
  readonly palette: readonly HexColour[];
}

export type StyleList =
  | { readonly answer: "list"; readonly styles: readonly InstalledStyle[] }
  | { readonly answer: "none" | "unanswered"; readonly styles: readonly [] };

export interface ListRequest {
  readonly cache: "no-store";
  readonly credentials: "same-origin";
}

export interface ListResponse {
  readonly ok: boolean;
  readonly status: number;
  json: () => Promise<unknown>;
}

export interface ListPorts {
  readonly baseAddress: () => string;
  readonly fetch: (address: string, request: ListRequest) => Promise<ListResponse>;
}

export const HOUSE_PALETTE: readonly string[] = ["#f7f7f5", "#1f1e1a", "#46188c", "#0760c7", "#8fb5a0", "#8a5100"];

const HOUSE_SHEET_TAIL = /(?:^|\/)\.lahe-doc-style\.css(?:[?#].*)?$/;
const STYLE_HREF_TAIL = /(?:^|\/)\.lahe-styles\/([^/?#]+)\/style\.css(?:[?#].*)?$/;
const LIST_ADDRESS = "./.lahe-styles/index.json";
const SERVER_ERROR = 500;
const NONE: StyleList = { answer: "none", styles: [] };
const UNANSWERED: StyleList = { answer: "unanswered", styles: [] };

export function styleIdFromHref(href: string | null): StyleId | null {
  const id = href === null ? undefined : STYLE_HREF_TAIL.exec(href)?.[1];
  return isStyleId(id) ? id : null;
}

export function isHouseSheetHref(href: string | null): boolean {
  return href !== null && HOUSE_SHEET_TAIL.test(href);
}

function byNameThenId(first: InstalledStyle, second: InstalledStyle): number {
  const byName = first.name.localeCompare(second.name);
  if (byName !== 0) return byName;
  return first.id < second.id ? -1 : 1;
}

export function installedStylesFrom(json: unknown): InstalledStyle[] {
  const listed = isJsonObject(json) ? json["styles"] : undefined;
  const entries: readonly unknown[] = Array.isArray(listed) ? listed : [];
  const styles = new Map<string, InstalledStyle>();
  for (const entry of entries) {
    if (!isJsonObject(entry)) continue;
    const { id, name, description, palette } = entry;
    if (!isStyleId(id) || id === RESERVED_ID || styles.has(id) || !isStyleName(name)) continue;
    styles.set(id, {
      id,
      name,
      description: typeof description === "string" ? description.slice(0, DESCRIPTION_MAX) : "",
      palette: Array.isArray(palette) ? palette.filter(isHexColour).slice(0, PALETTE_MAX) : []
    });
  }
  return [...styles.values()].sort(byNameThenId);
}

export function createStyleList(ports: ListPorts): () => Promise<StyleList> {
  let inFlight: Promise<StyleList> | null = null;

  function listAddress(): string | null {
    try {
      const base = ports.baseAddress();
      return base.startsWith("file:") ? null : new URL(LIST_ADDRESS, base).href;
    } catch {
      return null;
    }
  }

  async function ask(): Promise<StyleList> {
    const address = listAddress();
    if (address === null) return NONE;
    let response: ListResponse;
    try {
      response = await ports.fetch(address, { cache: "no-store", credentials: "same-origin" });
    } catch {
      return UNANSWERED;
    }
    if (!response.ok) return response.status >= SERVER_ERROR ? UNANSWERED : NONE;
    try {
      const json = await response.json();
      return isJsonObject(json) && Array.isArray(json["styles"]) ? { answer: "list", styles: installedStylesFrom(json) } : NONE;
    } catch {
      return NONE;
    }
  }

  return () => {
    inFlight ??= ask().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
}
