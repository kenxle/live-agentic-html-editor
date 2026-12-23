/*
 * read-when: Writing a menu bar test that needs a placed review, a Library row or a session.
 */

import type { LibraryRow, SessionNow, SummaryPart, Unread } from "../../../../src/server/library/listed-parts.ts";

export interface PartSpec {
  readonly id: string;
  readonly sessionId?: string;
  readonly lastMs?: number;
  readonly waiting?: number;
  readonly ready?: number;
  readonly total?: number;
  readonly ended?: boolean;
  readonly retired?: boolean;
  readonly openable?: SummaryPart["openable"];
  readonly kind?: SummaryPart["kind"];
  readonly docPath?: string | null;
  readonly unread?: Unread;
}

export const NOTHING: Unread = { count: 0, questions: 0, newest_at: null };

export function partOf(spec: PartSpec): SummaryPart {
  const docPath = spec.docPath === undefined ? "/made-up/docs/" + spec.id + ".md" : spec.docPath;
  return {
    info: {
      id: spec.id,
      unreadable: false,
      sessionId: spec.sessionId ?? "s_one",
      createdMs: 1000,
      lastMs: spec.lastMs ?? 2000,
      countsAsOfMs: null,
      summary: {
        title: spec.id,
        pages: [],
        waiting: spec.waiting ?? 0,
        ready: spec.ready ?? 0,
        total: spec.total ?? 1,
        ended: spec.ended ?? false
      },
      docPath,
      sourcePath: null,
      servedPath: docPath,
      notes: false,
      retired: spec.retired ?? false,
      origins: []
    },
    kind: spec.kind ?? "static",
    openable: spec.openable ?? "yes",
    origin: null,
    candidate: null,
    site: null,
    record: null,
    unreadable: false,
    foldable: false,
    unread: spec.unread ?? NOTHING
  };
}

export function rowOf(
  parts: readonly SummaryPart[],
  names: { readonly displayName?: string; readonly customName?: string | null; readonly docHint?: string | null; readonly folder?: string } = {}
): LibraryRow<SummaryPart> {
  const lead = parts[0];
  if (lead === undefined) throw new Error("a row needs a part");
  return {
    parts,
    lead,
    folder: names.folder,
    title: null,
    file: null,
    folderName: null,
    pathHint: null,
    docHint: names.docHint === undefined ? "~/docs/" + lead.info.id + ".md" : names.docHint,
    displayName: names.displayName ?? "Title of " + lead.info.id,
    starred: false,
    customName: names.customName ?? null
  };
}

export function sessionOf(id: string, change: Partial<SessionNow> = {}): SessionNow {
  return { id, closed: false, name: null, started_at: null, watching: null, key: "k", settled: true, ...change };
}
