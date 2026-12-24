/*
 * read-when: Changing what the script tag may say, or what a missing or wrong value does.
 */

import { DEFAULT_SERVER_ORIGIN } from "../../../contract/server-address.ts";
import {
  ALIAS_MAX,
  DOCUMENT_ON,
  NOTES_ON,
  SCRIPT_ATTR,
  SCRIPT_SELECTOR,
  START_HIDDEN,
  isLoopbackPortOrigin,
  isPathAlias,
  isSpelling
} from "../../../contract/script-tag.ts";
import type { PageAddresses } from "./this-page.ts";

export interface TagReader { getAttribute(name: string): string | null }
export interface TagFinder { querySelector(selector: string): TagReader | null }
export interface TagConfig {
  readonly review: string | null;
  readonly token: string | null;
  readonly helper: string | null;
  readonly frames: string | null;
  readonly start: string | null;
  readonly notes: string | null;
  readonly documentPage: string | null;
  readonly from: "currentScript" | "selector" | null;
  readonly aliases?: readonly string[];
  readonly pathAliases?: readonly string[];
  readonly spellings?: readonly string[];
}
export interface BootOptions {
  readonly review?: string;
  readonly token?: string | null;
  readonly helper?: string | undefined;
  readonly startSync?: boolean;
  readonly script?: TagReader | null;
  readonly document?: Document;
  readonly window?: Window & typeof globalThis;
}
export interface BootConfig extends PageAddresses {
  readonly review: string | null;
  readonly token: string | null;
  readonly helper: string;
  readonly frames: string | null;
  readonly startsHidden: boolean;
  readonly notes: boolean;
  readonly documentPage: boolean;
  readonly from: "options" | TagConfig["from"];
}

const NO_TAG: TagConfig = {
  review: null,
  token: null,
  helper: null,
  frames: null,
  start: null,
  notes: null,
  documentPage: null,
  from: null
};

function listIn(value: string, isOne: (one: unknown) => one is string): readonly string[] {
  try {
    const list: unknown = JSON.parse(value);
    return Array.isArray(list) && list.length <= ALIAS_MAX ? list.filter(isOne) : [];
  } catch {
    return [];
  }
}

export function readScriptConfig(page: TagFinder | null, script?: TagReader | null): TagConfig {
  const running = script?.getAttribute(SCRIPT_ATTR.REVIEW) ? script : null;
  const tag = running ?? page?.querySelector(SCRIPT_SELECTOR);
  if (!tag) return NO_TAG;
  const said = (name: string): string | null => tag.getAttribute(name) || null;
  const aliases = said(SCRIPT_ATTR.ALIASES);
  const pathAliases = said(SCRIPT_ATTR.PATH_ALIASES);
  const spellings = said(SCRIPT_ATTR.SPELLINGS);
  return {
    review: said(SCRIPT_ATTR.REVIEW),
    token: said(SCRIPT_ATTR.TOKEN),
    helper: said(SCRIPT_ATTR.HELPER),
    frames: said(SCRIPT_ATTR.FRAMES),
    start: said(SCRIPT_ATTR.START),
    notes: said(SCRIPT_ATTR.NOTES),
    documentPage: said(SCRIPT_ATTR.DOCUMENT),
    from: running ? "currentScript" : "selector",
    ...(aliases === null ? {} : { aliases: listIn(aliases, isLoopbackPortOrigin) }),
    ...(pathAliases === null ? {} : { pathAliases: listIn(pathAliases, isPathAlias) }),
    ...(spellings === null ? {} : { spellings: listIn(spellings, isSpelling) })
  };
}

export function resolveConfig(page: TagFinder | null, options: BootOptions, script?: TagReader | null): BootConfig {
  const tag = readScriptConfig(page, script);
  return {
    review: options.review || tag.review,
    token: options.token === undefined ? tag.token : options.token,
    helper: options.helper || tag.helper || DEFAULT_SERVER_ORIGIN,
    frames: tag.frames,
    startsHidden: tag.start?.toLowerCase() === START_HIDDEN,
    notes: tag.notes === NOTES_ON,
    documentPage: tag.documentPage === DOCUMENT_ON,
    aliases: tag.aliases ?? [],
    pathAliases: tag.pathAliases ?? [],
    spellings: tag.spellings ?? [],
    from: options.review ? "options" : tag.from
  };
}
