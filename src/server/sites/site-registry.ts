/*
 * read-when: Changing which site registry a state folder is answered from, in a server or a command.
 */

import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import type { Item } from "../../contract/record.ts";
import { PAGES, siteNameFromOrigin } from "../../contract/site-addresses.ts";
import { realOrNull } from "../store/real-paths.ts";
import { readyPath } from "../store/state-dir.ts";
import { createSites } from "./sites.ts";
import type { Sites } from "./sites.ts";
import { allRecords } from "./static-servers.ts";
import type { PageServerRecord, RecordsHeld } from "./static-servers.ts";

export interface MoveRegistry {
  readonly sites: Pick<Sites, "list" | "index" | "get">;
  readonly stateDir: string;
}

export interface Registry extends MoveRegistry {
  readonly sites: Sites;
  readonly pagesPort: number;
  readonly laheNames: () => boolean;
  readonly printedPort: () => number | null;
  readonly items: ((reviewId: string) => readonly Item[] | null) | null;
  readonly oldRecords: () => readonly PageServerRecord[];
}

export interface ActiveOptions {
  readonly sites: Sites;
  readonly pagesPort: number;
  readonly laheNames?: (() => boolean) | undefined;
  readonly printedPort?: (() => number | null) | undefined;
  readonly items?: ((reviewId: string) => readonly Item[] | null) | undefined;
  readonly oldServers?: RecordsHeld | undefined;
}

const active = new Map<string, Registry>();
const dirKeys = new Map<string, string>();

function dirKey(dir: string): string {
  const held = dirKeys.get(dir);
  if (held !== undefined) return held;
  const real = realOrNull(dir);
  if (real !== null) dirKeys.set(dir, real);
  return real ?? path.resolve(dir);
}

export function activate(dir: string, options: ActiveOptions): void {
  let records: readonly PageServerRecord[] | null = null;
  const stateDir = dirKey(dir);
  active.set(stateDir, {
    sites: options.sites,
    stateDir,
    pagesPort: options.pagesPort,
    laheNames: options.laheNames ?? ((): boolean => false),
    printedPort: options.printedPort ?? ((): null => null),
    items: options.items ?? null,
    oldRecords: () => (records ??= allRecords(dir, options.oldServers))
  });
}

export function deactivate(dir: string): void {
  active.delete(dirKey(dir));
}

export function activeFor(dir: string): Registry | null {
  return active.get(dirKey(dir)) ?? null;
}

function pagesAnswer(dir: string): Readonly<Record<string, unknown>> {
  let ready: unknown;
  try {
    ready = JSON.parse(fs.readFileSync(readyPath(dir), "utf8"));
  } catch {
    return {};
  }
  const pages = isJsonObject(ready) ? ready["pages"] : undefined;
  return isJsonObject(pages) ? pages : {};
}

function readOnlyRegistry(dir: string): Registry {
  const sites = createSites({ dir, reader: true });
  sites.load();
  const pages = pagesAnswer(dir);
  const port = pages["port"];
  const names = pages["lahe_names"];
  return {
    sites,
    stateDir: dirKey(dir),
    pagesPort: typeof port === "number" && Number.isInteger(port) ? port : PAGES.PORT,
    laheNames: () => isJsonObject(names) && names["verified"] === true,
    printedPort: () => null,
    items: null,
    oldRecords: () => allRecords(dir)
  };
}

export function registryFor(dir: string): Registry {
  return activeFor(dir) ?? readOnlyRegistry(dir);
}

export function entryOver(dir: string, sites: Sites): MoveRegistry {
  return { sites, stateDir: dirKey(dir) };
}

export function siteNamed(registry: Registry, origin: unknown): string | null {
  return siteNameFromOrigin(origin, registry.pagesPort, registry.laheNames());
}
