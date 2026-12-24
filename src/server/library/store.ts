/*
 * read-when: Changing what the Library remembers, such as stars and names, across server restarts.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { cleanName } from "../sessions/session-names.ts";
import { ensureDir, resolveWithin, writeAtomic } from "../store/state-dir.ts";
import type { ReadText } from "./request-file.ts";

const SCHEMA = 1;
const FILE = "catalog.json";
const UNREADABLE = "PROTO_CATALOG_UNREADABLE";

type ById = Readonly<Record<string, unknown>>;

export interface CatalogData {
  readonly schema: 1;
  readonly stars: ById;
  readonly names: ById;
  readonly session_names: ById;
}

export interface CatalogUnreadable {
  readonly ok: false;
  readonly code: "PROTO_CATALOG_UNREADABLE";
  readonly error: string;
}

export type CatalogRead = { readonly ok: true; readonly data: CatalogData } | CatalogUnreadable;

export type NameWritten =
  | { readonly ok: true; readonly data: CatalogData; readonly name: string | null }
  | CatalogUnreadable;

export interface CatalogStoreOptions {
  readonly dir: string;
  readonly readFile?: ReadText | undefined;
}

export interface CatalogStore {
  read(): CatalogRead;
  setStars(reviewIds: readonly string[], starred: boolean, at: string): CatalogRead;
  setNames(reviewIds: readonly string[], name: string): NameWritten;
  setSessionName(sessionId: string, name: string): NameWritten;
}

export function catalogPath(dir: string): string {
  return resolveWithin(dir, [FILE]);
}

function unreadable(error: string): CatalogUnreadable {
  return { ok: false, code: UNREADABLE, error };
}

function why(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function byId(value: unknown): ById | null {
  if (value === undefined) return {};
  return isJsonObject(value) ? Object.assign({}, value) : null;
}

function shaped(parsed: unknown): CatalogData | null {
  if (!isJsonObject(parsed) || parsed["schema"] !== SCHEMA || parsed["stars"] === undefined) return null;
  const stars = byId(parsed["stars"]);
  const names = byId(parsed["names"]);
  const sessionNames = byId(parsed["session_names"]);
  if (stars === null || names === null || sessionNames === null) return null;
  return { schema: SCHEMA, stars, names, session_names: sessionNames };
}

function changed(entries: ById, ids: readonly string[], value: string | null): ById {
  if (value !== null) return { ...entries, ...Object.fromEntries(ids.map((id) => [id, value])) };
  const gone = new Set(ids);
  return Object.fromEntries(Object.entries(entries).filter(([key]) => !gone.has(key)));
}

function assertSafe(kind: "review" | "session", id: string): void {
  if (!isSafeId(id)) throw new Error("catalog store: refusing an unsafe " + kind + " id " + JSON.stringify(id));
}

export function createCatalogStore(options: CatalogStoreOptions): CatalogStore {
  const { dir } = options;
  const readFile: ReadText = options.readFile ?? ((file, encoding) => fs.readFileSync(file, encoding));

  function read(): CatalogRead {
    let text: string;
    try {
      text = readFile(catalogPath(dir), "utf8");
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return { ok: true, data: { schema: SCHEMA, stars: {}, names: {}, session_names: {} } };
      }
      return unreadable(why(error));
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return unreadable("not JSON: " + why(error));
    }
    const data = shaped(parsed);
    return data === null ? unreadable("not the catalog.json shape (schema " + String(SCHEMA) + ")") : { ok: true, data };
  }

  function update(map: "stars" | "names" | "session_names", ids: readonly string[], value: string | null): CatalogRead {
    const current = read();
    if (!current.ok) return current;
    const data: CatalogData = { ...current.data, [map]: changed(current.data[map], ids, value) };
    ensureDir(dir);
    writeAtomic(catalogPath(dir), JSON.stringify(data, null, 2) + "\n");
    return { ok: true, data };
  }

  function rename(map: "names" | "session_names", ids: readonly string[], name: string): NameWritten {
    const kept = cleanName(name);
    const out = update(map, ids, kept);
    return out.ok ? { ...out, name: kept } : out;
  }

  return {
    read,
    setStars(reviewIds, starred, at) {
      for (const reviewId of reviewIds) assertSafe("review", reviewId);
      return update("stars", reviewIds, starred ? at : null);
    },
    setNames(reviewIds, name) {
      for (const reviewId of reviewIds) assertSafe("review", reviewId);
      return rename("names", reviewIds, name);
    },
    setSessionName(sessionId, name) {
      assertSafe("session", sessionId);
      return rename("session_names", [sessionId], name);
    }
  };
}
