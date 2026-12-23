/*
 * read-when: Changing whether Open can open a row, or which kind of row it is.
 */

import fs from "node:fs";
import path from "node:path";
import { CATALOG } from "../../contract/library.ts";
import type { Openable, ReviewKind } from "../../contract/library-list.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { folderEntryPage } from "../sites/folder-pages.ts";
import { coveragePath, spellingsOf } from "../sites/static-servers.ts";
import { mainCopyOf, pageFileIn, worktreeOf } from "./document-checks.ts";
import type { PlacedReview, PlacedSite, ReviewFacts } from "./listed-parts.ts";
import { covering } from "./old-servers.ts";
import type { OldServers } from "./old-servers.ts";
import type { SessionFacts } from "./sessions-seen.ts";
import { isPageFile } from "./site-plan.ts";
import type { OldServerRecord, SitePlan } from "./site-plan.ts";
import type { LibrarySites } from "./sites.ts";

export interface PlacedWith {
  readonly session: SessionFacts["state"];
  readonly servers: OldServers;
}

interface Placement {
  readonly kind: ReviewKind;
  readonly openable: Openable;
  readonly site: PlacedSite | null;
  readonly candidate: string | null;
}

const LEGACY = "legacy";
const FOLD_CUTOFF_MS = Date.parse(CATALOG.FOLD_CUTOFF);
const SINGLE_PAGE_EXTENSIONS: readonly string[] = [".html", ".htm"];

function statOrNull(file: string): fs.Stats | null {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

function field(record: OldServerRecord, name: string): unknown {
  const value: unknown = record;
  return isJsonObject(value) ? value[name] : undefined;
}

function portOf(origin: string): string | null {
  try {
    const url = new URL(origin);
    return url.port || (url.protocol === "https:" ? "443" : "80");
  } catch {
    return null;
  }
}

function devServerOrigin(facts: ReviewFacts, records: readonly OldServerRecord[]): string | null {
  const served = facts.servedPath;
  if (served !== null && statOrNull(served)?.isFile() === true && isPageFile(served)) return null;
  const ports = records.map((record) => String(field(record, "port")));
  for (const origin of facts.origins) {
    const port = portOf(origin);
    if (port !== null && !ports.includes(port)) return origin;
  }
  return null;
}

function landingFile(facts: ReviewFacts, folder: string): string | null {
  for (const page of facts.summary.pages) {
    const file = pageFileIn(folder, page.path);
    if (file !== null) return file;
  }
  const entry = folderEntryPage(folder);
  return entry === null ? null : path.join(folder, entry);
}

function placedSite(plan: SitePlan, mounts: Readonly<Record<string, string>>, sites: LibrarySites, extra: { readonly moved?: true }): PlacedSite {
  const found = sites.siteFor(plan);
  const urlPath = sites.urlPathOf(plan, found);
  return {
    mounts: Object.assign({}, mounts, found?.site.mounts),
    mode: plan.mode,
    root: plan.root,
    file: plan.file,
    contained: plan.contained,
    url_path: urlPath,
    name: found === null ? null : found.name,
    address: found === null ? null : sites.addressOf(found.name, urlPath),
    worktree: false,
    ...extra
  };
}

function mountsOf(record: OldServerRecord | null): Readonly<Record<string, string>> {
  const mounts = record === null ? undefined : field(record, "mounts");
  const found: Record<string, string> = {};
  if (!isJsonObject(mounts)) return found;
  for (const [prefix, folder] of Object.entries(mounts)) if (typeof folder === "string") found[prefix] = folder;
  return found;
}

function unrecordedWorktree(document: string, record: OldServerRecord | null): string | null {
  if (record === null) return null;
  const value: unknown = record;
  const root = field(record, "root");
  if (typeof root !== "string" || worktreeOf(root) === null) return null;
  return isJsonObject(value) && coveragePath(value, spellingsOf(document)) !== null ? mainCopyOf(document) : null;
}

function placement(facts: ReviewFacts, kind: ReviewKind, record: OldServerRecord | null, records: readonly OldServerRecord[], sites: LibrarySites): Placement {
  const none = { kind, site: null, candidate: null } as const;
  const document = facts.docPath;
  if (document === null) return { ...none, openable: facts.unreadable ? "missing" : "via-agent" };
  if (statOrNull(document) !== null) {
    if (kind !== "static") return { ...none, openable: "via-agent" };
    const plan = sites.planOf({
      sourcePath: facts.sourcePath,
      servedPath: facts.servedPath,
      notes: facts.notes,
      sessionId: facts.sessionId,
      records,
      landing: (folder) => landingFile(facts, folder)
    });
    if (plan === null) return { ...none, openable: "via-agent" };
    return { ...none, openable: "yes", site: placedSite(plan, mountsOf(record), sites, {}) };
  }
  const moved = kind === "static" ? sites.movedPlanOf(document) : null;
  if (moved !== null) return { ...none, openable: "yes", site: placedSite(moved, {}, sites, { moved: true }) };
  const copyShown = kind === "static" ? sites.worktreeSiteFor(document) : null;
  if (copyShown !== null) {
    const { name, urlPath } = copyShown;
    const site: PlacedSite = { mode: null, root: null, file: null, url_path: urlPath, name, address: sites.addressOf(name, urlPath), worktree: true };
    return { kind: "worktree", openable: "yes", site, candidate: null };
  }
  const candidate = unrecordedWorktree(document, record);
  return candidate === null
    ? { ...none, openable: "missing" }
    : { kind: "worktree", openable: "via-agent", site: null, candidate };
}

function foldable(facts: ReviewFacts): boolean {
  if (facts.unreadable || facts.createdMs === null || facts.createdMs >= FOLD_CUTOFF_MS || facts.docPath === null) return false;
  if (!SINGLE_PAGE_EXTENSIONS.includes(path.extname(facts.docPath).toLowerCase())) return false;
  const stat = statOrNull(facts.docPath);
  return stat === null || stat.isFile();
}

function placed(facts: ReviewFacts, on: PlacedWith, sites: LibrarySites): PlacedReview {
  const { records } = on.servers;
  const legacy = facts.sessionId === LEGACY;
  const record = !legacy && facts.servedPath !== null ? covering(records, facts.servedPath) : null;
  const origin = legacy || record !== null ? null : devServerOrigin(facts, records);
  const kind: ReviewKind = legacy ? "legacy" : origin !== null ? "dev-server" : "static";
  const where = placement(facts, kind, record, records, sites);
  return {
    info: facts,
    kind: where.kind,
    openable: where.openable,
    origin: where.kind === "dev-server" ? origin : null,
    candidate: where.candidate,
    site: where.site,
    record,
    unreadable: facts.unreadable || on.session === "bad",
    foldable: foldable(facts)
  };
}

export function placeReview(facts: ReviewFacts, on: PlacedWith, sites: LibrarySites): PlacedReview {
  try {
    return placed(facts, on, sites);
  } catch {
    const kind = facts.sessionId === LEGACY ? "legacy" : "static";
    return { info: facts, kind, openable: "missing", origin: null, candidate: null, site: null, record: null, unreadable: true, foldable: false };
  }
}
