/*
 * read-when: Changing how sites.json and sites.log are read or written, or when a site's name or lists are missing after a restart.
 */

import fs from "node:fs";
import path from "node:path";
import { isJsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { appendLine, ensureDir, finishLastLine, writeAtomic } from "../store/state-dir.ts";
import { cleanLinked, cleanMountFiles, parseEntry } from "./site-entry.ts";
import type { SiteEntry } from "./site-entry.ts";

const JSON_FILE = "sites.json";
const LOG_FILE = "sites.log";
const VERSION = 1;

export type SiteTable = Map<string, SiteEntry>;

export type Reading =
  | { readonly state: "fresh" }
  | { readonly state: "unreadable" }
  | {
      readonly state: "read";
      readonly table: SiteTable;
      readonly from: "json" | "log";
      readonly caughtUp: number;
      readonly logReads: boolean;
      readonly unlogged: readonly string[];
      readonly lost: ReadonlySet<string>;
    };

export type LogLine =
  | { readonly event: "grant" | "update" | "restore"; readonly name: string; readonly site: SiteEntry }
  | { readonly event: "mount-files"; readonly name: string; readonly add: readonly string[] }
  | { readonly event: "linked"; readonly name: string; readonly review: string; readonly add: readonly string[] };

type Text = { readonly kind: "text"; readonly text: string } | { readonly kind: "missing" | "unreadable" };
type Links = Readonly<Record<string, readonly string[]>>;

export function jsonPath(dir: string): string {
  return path.join(dir, JSON_FILE);
}

export function logPath(dir: string): string {
  return path.join(dir, LOG_FILE);
}

function readText(file: string): Text {
  try {
    return { kind: "text", text: fs.readFileSync(file, "utf8") };
  } catch (error) {
    const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
    return { kind: missing ? "missing" : "unreadable" };
  }
}

function parseJson(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
}

function fromJson(text: string): SiteTable | null {
  const parsed = parseJson(text);
  if (!isJsonObject(parsed) || parsed["version"] !== VERSION) return null;
  const sites = parsed["sites"];
  if (typeof sites !== "object" || sites === null) return null;
  const table: SiteTable = new Map();
  for (const [name, value] of Object.entries(sites)) {
    const entry = parseEntry(value);
    if (entry !== null) table.set(name, entry);
  }
  return table;
}

function joinLinks(mine: Links, more: Links): Record<string, readonly string[]> {
  const joined = new Map(Object.entries(mine));
  for (const [file, ids] of Object.entries(more)) joined.set(file, [...new Set([...(joined.get(file) ?? []), ...ids])]);
  return Object.fromEntries(joined);
}

function linkCount(links: Links): number {
  return Object.values(links).reduce((count, ids) => count + ids.length, 0);
}

interface Lists {
  readonly files: Set<string>;
  readonly linked: Map<string, Set<string>>;
}

function listsOf(all: Map<string, Lists>, name: string): Lists {
  let lists = all.get(name);
  if (lists === undefined) {
    lists = { files: new Set(), linked: new Map() };
    all.set(name, lists);
  }
  return lists;
}

function addLink(lists: Lists, file: string, review: string): void {
  const ids = lists.linked.get(file) ?? new Set<string>();
  lists.linked.set(file, ids.add(review));
}

interface Logged {
  readonly entries: SiteTable;
  readonly named: ReadonlySet<string>;
}

function fromLog(text: string): Logged {
  const entries: SiteTable = new Map();
  const lists = new Map<string, Lists>();
  for (const line of text.split("\n")) {
    const parsed = parseJson(line);
    if (!isJsonObject(parsed)) continue;
    const { name, event, add, review } = { name: parsed["name"], event: parsed["event"], add: parsed["add"], review: parsed["review"] };
    if (typeof name !== "string") continue;
    if (event === "mount-files" && Array.isArray(add)) {
      for (const file of cleanMountFiles(add)) listsOf(lists, name).files.add(file);
      continue;
    }
    if (event === "linked" && Array.isArray(add)) {
      if (isSafeId(review)) for (const file of cleanMountFiles(add)) addLink(listsOf(lists, name), file, review);
      continue;
    }
    const site = parseEntry(parsed["site"]);
    if (site === null) continue;
    const held = listsOf(lists, name);
    for (const file of site.mount_files) held.files.add(file);
    for (const [file, ids] of Object.entries(cleanLinked(site.linked_files))) {
      for (const id of ids) addLink(held, file, id);
    }
    entries.set(name, site);
  }
  for (const [name, entry] of entries) {
    const held = listsOf(lists, name);
    entry.mount_files = [...held.files];
    entry.linked_files = Object.fromEntries([...held.linked].map(([file, ids]) => [file, [...ids]]));
  }
  return { entries, named: new Set(lists.keys()) };
}

function withoutLists(site: SiteEntry): object {
  return Object.fromEntries(Object.entries(site).filter(([key]) => key !== "mount_files" && key !== "linked_files"));
}

function catchUp(table: SiteTable, logged: SiteTable): number {
  let caughtUp = 0;
  for (const [name, latest] of logged) {
    const mine = table.get(name);
    if (mine === undefined) {
      table.set(name, latest);
      caughtUp += 1;
      continue;
    }
    const same = JSON.stringify(withoutLists(mine)) === JSON.stringify(withoutLists(latest));
    const files = [...new Set([...mine.mount_files, ...latest.mount_files])];
    const linked = joinLinks(mine.linked_files, latest.linked_files);
    const grew = files.length !== mine.mount_files.length || linkCount(linked) !== linkCount(mine.linked_files);
    if (same && !grew) continue;
    table.set(name, { ...(same ? mine : latest), linked_files: linked, mount_files: files });
    caughtUp += 1;
  }
  return caughtUp;
}

export function readRegistry(dir: string): Reading {
  const json = readText(jsonPath(dir));
  const log = readText(logPath(dir));
  const { entries, named } = fromLog(log.kind === "text" ? log.text : "");
  const table = json.kind === "text" ? fromJson(json.text) : null;
  if (table !== null || entries.size > 0) {
    const known = table ?? entries;
    const caughtUp = table === null ? 0 : catchUp(table, entries);
    return {
      state: "read",
      table: known,
      from: table === null ? "log" : "json",
      caughtUp,
      logReads: log.kind !== "unreadable",
      unlogged: [...known.keys()].filter((name) => !entries.has(name)),
      lost: new Set([...named].filter((name) => !known.has(name)))
    };
  }
  const logBlank = log.kind === "missing" || (log.kind === "text" && log.text.trim() === "");
  return { state: json.kind === "missing" && logBlank ? "fresh" : "unreadable" };
}

function written(line: LogLine): object {
  const { event, name } = line;
  switch (line.event) {
    case "grant":
    case "update":
      return { event, name, site: withoutLists(line.site) };
    case "restore":
      return { event, name, site: line.site };
    case "mount-files":
      return { event, name, add: line.add };
    case "linked":
      return { event, name, review: line.review, add: line.add };
  }
}

export function appendLogLines(dir: string, lines: readonly LogLine[], atMs: number): void {
  ensureDir(dir);
  finishLastLine(logPath(dir));
  const at = new Date(atMs).toISOString();
  appendLine(logPath(dir), lines.map((line) => JSON.stringify({ at, ...written(line) }) + "\n").join(""));
}

export function appendLogLine(dir: string, line: LogLine, atMs: number): void {
  appendLogLines(dir, [line], atMs);
}

export function writeRegistry(dir: string, table: SiteTable): void {
  ensureDir(dir);
  writeAtomic(jsonPath(dir), JSON.stringify({ version: VERSION, sites: Object.fromEntries(table) }, null, 2) + "\n");
}
