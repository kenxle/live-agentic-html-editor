/*
 * read-when: Changing which reviews show as one row, which of them a click opens, or what the row is called.
 */

import path from "node:path";
import type { FoldKind } from "../../contract/library-list.ts";
import type { FoldedRows, LibraryRow, PlacedReview } from "./listed-parts.ts";
import type { Projects } from "./projects.ts";
import type { SessionFacts } from "./sessions-seen.ts";
import type { CatalogRead } from "./store.ts";

interface Group<Part> {
  parts: Part[];
  folder?: string;
  foldKind?: FoldKind;
}

const LEGACY = "legacy";

function newestFirst(a: PlacedReview, b: PlacedReview): number {
  if (a.info.lastMs !== b.info.lastMs) return b.info.lastMs - a.info.lastMs;
  const made = (b.info.createdMs ?? 0) - (a.info.createdMs ?? 0);
  if (made !== 0) return made;
  return a.info.id < b.info.id ? 1 : -1;
}

function documentKey(placed: PlacedReview): string | null {
  const info = placed.info;
  if (info.unreadable) return null;
  if (placed.site?.moved === true && placed.site.file !== null && placed.site.file !== "") return "doc:" + placed.site.file;
  if (info.docPath !== null) return "doc:" + info.docPath;
  const only = info.summary.pages[0];
  if (info.sessionId !== LEGACY || info.summary.pages.length !== 1 || only?.title === null || only === undefined) return null;
  return "page:" + String(only.path) + "|" + only.title;
}

function grouped<Part extends PlacedReview>(parts: readonly Part[]): Group<Part>[] {
  const folders = new Map<string, Part[]>();
  const rows: Group<Part>[] = [];
  for (const placed of parts) {
    if (!placed.foldable || placed.info.docPath === null) {
      rows.push({ parts: [placed] });
      continue;
    }
    const folder = path.dirname(placed.info.docPath);
    const held = folders.get(folder);
    if (held === undefined) folders.set(folder, [placed]);
    else held.push(placed);
  }
  for (const [folder, held] of folders) rows.push(held.length < 2 ? { parts: held } : { parts: [...held].sort(newestFirst), folder });

  const byDocument = new Map<string, Group<Part>>();
  const merged: Group<Part>[] = [];
  for (const row of rows) {
    const first = row.parts[0];
    const key = row.folder !== undefined || first === undefined ? null : documentKey(first);
    const held = key === null ? undefined : byDocument.get(key);
    if (held === undefined) {
      if (key !== null) byDocument.set(key, row);
      merged.push(row);
    } else {
      held.parts = [...held.parts, ...row.parts];
      held.foldKind = "document";
    }
  }
  return merged;
}

export function foldRows<Part extends PlacedReview>(
  parts: Iterable<Part>,
  names: CatalogRead,
  projects: Projects,
  stateOf: (sessionId: string) => SessionFacts["state"]
): FoldedRows<Part> {
  const stars = names.ok ? names.data.stars : {};
  const renamed = names.ok ? names.data.names : {};
  const sessionNames = names.ok ? names.data.session_names : {};

  function rowOf(group: Group<Part>): LibraryRow<Part>[] {
    const sorted = [...group.parts].sort(newestFirst);
    const lead = sorted[0];
    if (lead === undefined) return [];
    const { docPath, summary } = lead.info;
    const folder = group.folder;
    const folderPath = folder ?? (docPath === null ? null : path.dirname(docPath));
    const title = folder === undefined ? summary.title : path.basename(folder);
    const file = folder !== undefined || docPath === null ? null : path.basename(docPath);
    const folderName = folderPath === null ? null : path.basename(folderPath);
    const own = [lead, ...sorted].find((part) => Object.hasOwn(renamed, part.info.id) && String(renamed[part.info.id]) !== "");
    const custom = Object.hasOwn(renamed, lead.info.id) ? String(renamed[lead.info.id]) : own === undefined ? null : String(renamed[own.info.id]);
    return [
      {
        parts: sorted,
        lead,
        foldKind: folder === undefined ? group.foldKind : "folder",
        folder,
        title,
        file,
        folderName,
        pathHint: projects.hint(folderPath),
        docHint: projects.hint(folder ?? docPath),
        displayName: title || file || folderName || lead.info.id,
        starred: sorted.some((part) => Object.hasOwn(stars, part.info.id)),
        customName: custom
      }
    ];
  }

  const bySession = new Map<string, Part[]>();
  for (const part of parts) {
    const held = bySession.get(part.info.sessionId);
    if (held === undefined) bySession.set(part.info.sessionId, [part]);
    else held.push(part);
  }
  const cleaned: Record<string, string> = {};
  for (const [id, name] of Object.entries(sessionNames)) cleaned[id] = String(name);
  return {
    sessions: [...bySession].map(([id, held]) => ({
      id,
      state: stateOf(id),
      rows: grouped(held).flatMap(rowOf),
      customName: Object.hasOwn(cleaned, id) ? (cleaned[id] ?? null) : null
    })),
    notice: names.ok ? null : names.code,
    sessionNames: cleaned
  };
}
