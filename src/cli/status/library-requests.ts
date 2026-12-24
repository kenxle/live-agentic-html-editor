/*
 * read-when: Changing what a drain says of the Library's requests, or when a monitor wakes for one.
 */

import fs from "node:fs";
import { stateDirFlag } from "../../contract/agent-commands.ts";
import { legacyPickupNote } from "../../contract/library.ts";
import { handoffFor, launchRoot, projectFolder } from "../../server/library/launch-handoff.ts";
import type { LibraryReader } from "../../server/library/reader.ts";
import { createQueue } from "../../server/library/requests.ts";
import { createStore } from "../../server/sessions/agent-sessions.ts";
import { handoffName } from "../../server/sessions/session-names.ts";
import { appendLine, catalogDeliveredPath, ensureAgentSessionDir, flagFor } from "../../server/store/state-dir.ts";

export interface RequestEntry {
  readonly request: string;
  readonly action: string;
  readonly review: string;
  readonly session: string;
  readonly kind: string | null;
  readonly origin: string | null;
  readonly moves_with: readonly string[];
  readonly at: string;
  readonly title: string | null;
  readonly path: string | null;
  readonly candidate: string | null;
  readonly folder: string | null;
  readonly handoff: string | null;
  readonly note: string | null;
}

export interface Described {
  readonly kind?: string | null;
  readonly origin?: string | null;
  readonly title?: string | null;
  readonly path?: string | null;
  readonly candidate?: string | null;
  readonly folder?: string | null;
  readonly handoff?: string | null;
}

export type Describe = (request: { readonly id: string; readonly review: string; readonly session: string }) => Described;

export interface RequestReport {
  readonly entries: readonly RequestEntry[];
  readonly answerer: ReadonlyMap<string, string>;
  commit(): void;
}

export interface RequestOptions {
  readonly dir: string;
  readonly session: string | null;
  readonly nowMs: number;
  readonly reader: () => LibraryReader;
  readonly onlyNew: { readonly handoffRev: number } | null;
  readonly ownedBy: (session: string) => readonly string[];
  readonly describe?: Describe | undefined;
}

export function answerCommand(dir: string, entry: RequestEntry, answerer: string): string {
  return (
    "lahe library answer " + entry.request + " --session " + answerer +
    " --status done|refused --text \"...\"" + stateDirFlag(flagFor(dir))
  );
}

export function describer(dir: string, nowMs: number, reader: () => LibraryReader): Describe {
  let held: LibraryReader | null = null;
  const sessions = createStore({ dir });
  return (request) => {
    held ??= reader();
    const described = held.describeReview(request.review, nowMs);
    let name: string | null;
    try {
      name = handoffName(sessions.read(request.session));
    } catch {
      name = null;
    }
    return {
      kind: described?.kind ?? null,
      origin: described?.origin || null,
      title: described?.display_name ?? null,
      path: described?.path ?? null,
      candidate: described?.candidate ?? null,
      folder: described === null ? null : projectFolder(launchRoot(described)),
      handoff: handoffFor(dir, described, request, name)
    };
  };
}

export class DeliveredUnreadable extends Error {}

function deliveredKeys(file: string): ReadonlySet<string> {
  try {
    const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    return new Set(text.split("\n").map((line) => line.trim()).filter((line) => line !== ""));
  } catch (error) {
    throw new DeliveredUnreadable("could not read " + file + ": " + (error instanceof Error ? error.message : String(error)), {
      cause: error
    });
  }
}

export function requestReport(options: RequestOptions): RequestReport {
  const { dir, session, nowMs, onlyNew } = options;
  const delivered =
    onlyNew === null || session === null ? null : { file: catalogDeliveredPath(dir, session), session, rev: onlyNew.handoffRev };
  const seen = delivered === null ? null : deliveredKeys(delivered.file);
  const keyOf = (id: string): string => id + " " + String(delivered?.rev);
  const queue = createQueue({ dir });
  const pending = (session === null ? queue.pending(nowMs) : queue.pendingFor(session, nowMs)).filter(
    (request) => seen === null || !seen.has(keyOf(request.id))
  );
  const describe = options.describe ?? describer(dir, nowMs, options.reader);
  const entries = pending.map((request): RequestEntry => {
    const described = describe(request);
    return {
      request: request.id,
      action: request.action,
      review: request.review,
      session: request.session,
      kind: described.kind ?? null,
      origin: described.origin ?? null,
      moves_with: options.ownedBy(request.session).filter((id) => id !== request.review),
      at: request.at,
      title: described.title ?? null,
      path: described.path ?? null,
      candidate: described.candidate ?? null,
      folder: described.folder ?? null,
      handoff: described.handoff ?? null,
      note: described.kind === "legacy" ? legacyPickupNote(request.review) : null
    };
  });
  return {
    entries,
    answerer: new Map(pending.map((request) => [request.id, request.for])),
    commit() {
      if (delivered === null || entries.length === 0) return;
      try {
        ensureAgentSessionDir(dir, delivered.session);
        appendLine(delivered.file, entries.map((entry) => keyOf(entry.request)).join("\n") + "\n");
      } catch (error) {
        throw new Error("could not write " + delivered.file + ": " + (error instanceof Error ? error.message : String(error)), {
          cause: error
        });
      }
      createStore({ dir }).touchActivity(delivered.session);
    }
  };
}
