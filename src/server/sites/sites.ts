/*
 * read-when: Changing how a site is found, named or changed, or when the server says no new name is made.
 */

import fs from "node:fs";
import path from "node:path";
import { isSafeId } from "../../contract/safe-id.ts";
import { appendLogLine, appendLogLines, jsonPath, readRegistry, writeRegistry } from "./registry-files.ts";
import type { LogLine, SiteTable } from "./registry-files.ts";
import { cleanLinked, cleanMountFiles, cleanMounts, MODE, rootProblem } from "./site-entry.ts";
import type { NamedSite, SiteEntry, SiteMode } from "./site-entry.ts";
import { createSiteIndex } from "./site-index.ts";
import type { SiteIndex } from "./site-index.ts";
import { freshName } from "./site-names.ts";
import { worktreeOf } from "./worktree.ts";

export interface SitesOptions {
  readonly dir: string;
  readonly home?: string | undefined;
  readonly now?: (() => number) | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly reader?: boolean | undefined;
}

export interface BindRequest {
  readonly root: string;
  readonly mode: SiteMode;
  readonly entry?: string | undefined;
  readonly mounts?: unknown;
  readonly containing?: boolean | undefined;
}

export interface BoundSite extends NamedSite {
  readonly created: boolean;
  readonly entry?: string;
}

export interface Sites {
  load(): Sites;
  readOnly(): boolean;
  get(name: string): SiteEntry | null;
  byRoot(root: string, mode: SiteMode): NamedSite | null;
  deepestFolderSite(file: string): NamedSite | null;
  bind(request: BindRequest): BoundSite;
  addMounts(name: string, mounts: unknown): boolean;
  addLinked(name: string, reviewId: string, files: readonly string[]): boolean;
  addMountFiles(name: string, files: readonly string[]): boolean;
  listed(name: string, real: string): boolean;
  index(): SiteIndex;
  list(): NamedSite[];
}

interface Listed {
  readonly files: readonly string[];
  readonly linked: SiteEntry["linked_files"];
  readonly set: ReadonlySet<string>;
}

interface Change {
  readonly mounts: SiteEntry["mounts"];
  readonly entry: string;
}

function listedPaths(site: SiteEntry): ReadonlySet<string> {
  const set = new Set(cleanMountFiles(site.mount_files));
  for (const file of Object.keys(site.linked_files)) {
    if (!path.isAbsolute(file)) continue;
    set.add(file);
    try {
      set.add(fs.realpathSync.native(file));
    } catch {
      continue;
    }
  }
  return set;
}

function kept<Key extends object, Value>(cache: WeakMap<Key, Value>, key: Key, make: (key: Key) => Value): Value {
  let value = cache.get(key);
  if (value === undefined) {
    value = make(key);
    cache.set(key, value);
  }
  return value;
}

export function createSites(options: SitesOptions): Sites {
  if (!options.dir) throw new Error("createSites: dir is required");
  const dir = options.dir;
  const now = options.now ?? Date.now;
  const say = options.log ?? ((): void => undefined);
  const reader = options.reader === true;
  const listedCache = new WeakMap<SiteEntry, Listed>();
  const knownFiles = new WeakMap<readonly string[], ReadonlySet<string>>();
  const knownLinks = new WeakMap<SiteEntry["linked_files"], ReadonlyMap<string, ReadonlySet<string>>>();
  let table: SiteTable = new Map();
  let lost: ReadonlySet<string> = new Set();
  let readOnly = reader;
  let loaded = false;
  let held: SiteIndex | null = null;

  function restoreToLog(names: readonly string[]): void {
    if (names.length === 0) return;
    try {
      const lines = names.flatMap((name): LogLine[] => {
        const site = table.get(name);
        return site === undefined ? [] : [{ event: "restore", name, site }];
      });
      appendLogLines(dir, lines, now());
      say("sites: " + String(names.length) + " name(s) in sites.json were missing from sites.log and are written there again");
    } catch (error) {
      say("sites: sites.log is missing names that sites.json has, and could not be written: " + String(error));
    }
  }

  function load(): void {
    loaded = true;
    held = null;
    table = new Map();
    lost = new Set();
    readOnly = reader;
    const reading = readRegistry(dir);
    switch (reading.state) {
      case "fresh":
        return;
      case "unreadable":
        readOnly = true;
        say("sites: neither sites.json nor sites.log can be read; no new name will be made until one can");
        return;
      case "read": {
        table = reading.table;
        lost = reading.lost;
        if (reader) return;
        if (!reading.logReads) {
          readOnly = true;
          say("sites: sites.log cannot be read; no new name will be made until it can");
          return;
        }
        restoreToLog(reading.unlogged);
        if (reading.from === "json" && reading.caughtUp === 0) return;
        say(
          reading.from === "log"
            ? "sites: rebuilt sites.json from sites.log (" + String(table.size) + " names)"
            : "sites: " +
                String(reading.caughtUp) +
                " name(s) were in sites.log but not yet in sites.json; sites.json is written again"
        );
        writeRegistry(dir, table);
      }
    }
  }

  function ensureLoaded(): void {
    if (!loaded) load();
  }

  function commit(line: LogLine, apply: () => void): void {
    appendLogLine(dir, line, now());
    apply();
    writeRegistry(dir, table);
  }

  function list(): NamedSite[] {
    ensureLoaded();
    return Object.entries(Object.fromEntries(table)).map(([name, site]) => ({ name, site }));
  }

  function index(): SiteIndex {
    ensureLoaded();
    held ??= createSiteIndex(list());
    return held;
  }

  function get(name: string): SiteEntry | null {
    ensureLoaded();
    return table.get(name) ?? null;
  }

  function byRoot(root: string, mode: SiteMode): NamedSite | null {
    const found = index()
      .withRoot(root)
      .find((item) => item.site.mode === mode);
    return found === undefined ? null : { name: found.name, site: found.site };
  }

  function deepestFolderSite(file: string): NamedSite | null {
    let best: NamedSite | null = null;
    for (const { name, site } of index().containing(file)) {
      if (site.mode !== MODE.FOLDER || site.root === file) continue;
      if (best === null || site.root.length > best.site.root.length) best = { name, site };
    }
    return best;
  }

  function update({ name, site }: NamedSite, change: Change): void {
    const mountsChanged = JSON.stringify(change.mounts) !== JSON.stringify(site.mounts);
    if (readOnly || (!mountsChanged && change.entry === site.entry)) return;
    commit({ event: "update", name, site: { ...site, ...change } }, () => {
      site.mounts = change.mounts;
      site.entry = change.entry;
      held = null;
    });
  }

  function withMounts(site: SiteEntry, mounts: unknown): SiteEntry["mounts"] {
    return { ...site.mounts, ...cleanMounts(mounts) };
  }

  function grant(request: BindRequest): BoundSite {
    const { root, mode } = request;
    const name = freshName(root, { home: options.home, mode }, (one) => table.has(one) || lost.has(one));
    const where = worktreeOf(root);
    const site: SiteEntry = {
      root,
      entry: typeof request.entry === "string" ? request.entry : "",
      mode,
      mounts: cleanMounts(request.mounts),
      linked_files: {},
      mount_files: [],
      main_checkout: where.main_checkout,
      worktree_root: where.worktree_root,
      worktree_admin: where.worktree_admin,
      created_at: new Date(now()).toISOString()
    };
    commit({ event: "grant", name, site }, () => {
      table.set(name, site);
      held = null;
    });
    say("sites: new name " + name + " for " + root + " (" + mode + ")");
    return { name, site, created: true };
  }

  function bind(request: BindRequest): BoundSite {
    if (!loaded || (readOnly && !reader)) load();
    const { root, mode, entry } = request;
    const problem = rootProblem(root, mode, dir);
    if (problem !== null) throw new Error(problem);
    if (request.containing === true && mode === MODE.FOLDER && typeof entry === "string" && entry !== "") {
      const file = path.join(root, entry);
      const outer = deepestFolderSite(file);
      if (outer !== null && outer.site.root !== root) {
        update(outer, { mounts: withMounts(outer.site, request.mounts), entry: outer.site.entry });
        const relative = path.relative(outer.site.root, file).split(path.sep).join("/");
        return { ...outer, created: false, entry: relative };
      }
    }
    const found = byRoot(root, mode);
    if (found === null) {
      if (!readOnly) return grant(request);
      throw new Error("the site registry cannot be read, so no new name is made; see " + jsonPath(dir));
    }
    update(found, {
      mounts: withMounts(found.site, request.mounts),
      entry: typeof entry === "string" ? entry : found.site.entry
    });
    return { ...found, created: false };
  }

  function writable(name: string): SiteEntry | null {
    const site = get(name);
    return readOnly ? null : site;
  }

  function addMounts(name: string, mounts: unknown): boolean {
    const site = writable(name);
    if (site === null) return false;
    const next = withMounts(site, mounts);
    if (JSON.stringify(next) === JSON.stringify(site.mounts)) return false;
    update({ name, site }, { mounts: next, entry: site.entry });
    return true;
  }

  function addLinked(name: string, reviewId: string, files: readonly string[]): boolean {
    const site = writable(name);
    if (site === null || !isSafeId(reviewId) || !Array.isArray(files)) return false;
    const known = kept(
      knownLinks,
      site.linked_files,
      (links) => new Map(Object.entries(cleanLinked(links)).map(([file, ids]) => [file, new Set(ids)]))
    );
    const add = cleanMountFiles(files).filter((file) => known.get(file)?.has(reviewId) !== true);
    if (add.length === 0) return false;
    const next = cleanLinked(site.linked_files);
    for (const file of add) next[file] = [...(next[file] ?? []), reviewId];
    commit({ event: "linked", name, review: reviewId, add }, () => {
      site.linked_files = next;
      held = null;
    });
    return true;
  }

  function addMountFiles(name: string, files: readonly string[]): boolean {
    const site = writable(name);
    if (site === null || !Array.isArray(files)) return false;
    const known = kept(knownFiles, site.mount_files, (have) => new Set(cleanMountFiles(have)));
    const add = cleanMountFiles(files).filter((file) => !known.has(file));
    if (add.length === 0) return false;
    commit({ event: "mount-files", name, add }, () => {
      site.mount_files = [...cleanMountFiles(site.mount_files), ...add];
    });
    return true;
  }

  function listed(name: string, real: string): boolean {
    const site = get(name);
    if (site === null || typeof real !== "string") return false;
    let answer = listedCache.get(site);
    if (answer?.files !== site.mount_files || answer.linked !== site.linked_files) {
      answer = { files: site.mount_files, linked: site.linked_files, set: listedPaths(site) };
      listedCache.set(site, answer);
    }
    return answer.set.has(real);
  }

  const sites: Sites = {
    load: () => {
      load();
      return sites;
    },
    readOnly: () => {
      ensureLoaded();
      return readOnly;
    },
    get,
    byRoot,
    deepestFolderSite,
    bind,
    addMounts,
    addLinked,
    addMountFiles,
    listed,
    index,
    list
  };
  return sites;
}
