/*
 * read-when: A page shows the wrong records, or changing what a page is told about other reviews and its other addresses.
 */

import path from "node:path";
import type { Item } from "../../contract/record.ts";
import { ALIAS_MAX, isPathAlias, isSpelling, isSpellingOrigin } from "../../contract/script-tag.ts";
import type { Spelling } from "../../contract/script-tag.ts";
import { siteOrigin } from "../../contract/site-addresses.ts";
import { isDraft } from "../../domain/item-status.ts";
import { identityOrigin, pageFrom, samePage } from "../../domain/page-identity.ts";
import { createStore } from "../sessions/agent-sessions.ts";
import type { SessionStore } from "../sessions/agent-sessions.ts";
import { realOrNull } from "../store/real-paths.ts";
import { read } from "../store/review-files.ts";
import type { HeldReview } from "../store/review-files.ts";
import { committedRecords, reviewAnswersOnSite } from "./file-review.ts";
import type { AnsweringReview, PageReview } from "./file-review.ts";
import { oldSpellings } from "./old-origins.ts";
import { fileForPage, fileOfItem } from "./page-files.ts";
import { MOUNT_ROOT } from "./page-paths.ts";
import { indexOf } from "./site-index.ts";
import { activeFor, siteNamed } from "./site-registry.ts";

export interface OtherRecords {
  readonly key: string;
  readonly title: string;
  readonly agent: string;
  readonly records: readonly Item[];
}

export interface PageRecords {
  readonly records: readonly Item[];
  readonly others: readonly OtherRecords[];
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function agentName(store: SessionStore, session: unknown): string | null {
  if (typeof session !== "string") return null;
  try {
    return textOf(store.read(session)?.name);
  } catch {
    return null;
  }
}

export function pageRecords(
  dir: string,
  review: AnsweringReview,
  origin: string | null,
  pagePath: string | null,
  items: readonly Item[]
): PageRecords {
  const none: PageRecords = { records: [], others: [] };
  const registry = activeFor(dir);
  if (registry === null || typeof origin !== "string" || typeof pagePath !== "string" || !pagePath.startsWith("/")) return none;
  const name = siteNamed(registry, origin);
  const site = name === null ? null : registry.sites.get(name);
  if (site === null) return none;
  const found = fileForPage(dir, origin, pagePath);
  const file = found === null ? null : (realOrNull(found) ?? found);
  const spellings = oldSpellings(registry, site, file, review);
  const page = pageFrom(
    { origin, pathname: pagePath, href: origin + pagePath },
    { seq: 1, aliases: spellings.origins, path_aliases: spellings.paths }
  );
  const mine = items.filter(
    (item) => !isDraft(item) && (samePage(item, page) || (file !== null && fileOfItem(dir, registry, review, item) === file))
  );
  if (file === null) return { records: mine, others: [] };

  const mounted = pagePath.startsWith(MOUNT_ROOT);
  const linking = new Set(
    mounted ? [] : indexOf(registry.sites).linking(file).flatMap((each) => each.site.linked_files[file] ?? [])
  );
  const answers = ({ id, meta }: HeldReview): boolean =>
    id !== review.id &&
    typeof meta.retired_at !== "string" &&
    (reviewAnswersOnSite(site, meta, () => registry) || linking.has(id));
  let store: SessionStore | null = null;
  const others: OtherRecords[] = [];
  for (const each of read(dir)) {
    if (!answers(each)) continue;
    const held = committedRecords(dir, registry, each.id).filter(
      (item) => fileOfItem(dir, registry, each.meta, item) === file
    );
    const [first] = held;
    if (first === undefined) continue;
    store ??= createStore({ dir });
    const agent = agentName(store, each.meta.agent_session_id) ?? "an agent";
    const title = textOf(each.meta.name) ?? textOf(first.page_title) ?? path.basename(file);
    others.push({ key: "g" + String(others.length + 1), title, agent, records: held });
  }
  return { records: mine, others };
}

export function spellingsFor(
  dir: string,
  siteName: string,
  pagePath: string,
  file: string | null,
  match: PageReview
): readonly Spelling[] {
  const registry = activeFor(dir);
  if (registry === null || file === null) return [];
  const own = identityOrigin(siteOrigin(siteName, registry.pagesPort)) + " " + pagePath;
  const out: Spelling[] = [];
  for (const item of committedRecords(dir, registry, match.review)) {
    if (out.length >= ALIAS_MAX) break;
    const pair = item.page_origin + " " + item.page_path;
    if (!isSpellingOrigin(item.page_origin) || !isPathAlias(item.page_path) || !isSpelling(pair)) continue;
    if (identityOrigin(item.page_origin) + " " + item.page_path === own) continue;
    if (fileOfItem(dir, registry, match.meta, item) !== file) continue;
    if (!out.includes(pair)) out.push(pair);
  }
  return out;
}
