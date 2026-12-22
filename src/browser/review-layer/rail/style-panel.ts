/*
 * read-when: Changing the words or rows of the style dropdown, or the style button's dot.
 */

import { RESERVED_ID, RESERVED_NAME } from "../../../contract/style-rules.ts";
import type { StyleName } from "../../../contract/style-rules.ts";
import { HOUSE_PALETTE } from "./installed-styles.ts";
import type { DocumentStyleId, InstalledStyle } from "./installed-styles.ts";

export const WORDS: {
  readonly TITLE: string;
  readonly IN_DOCUMENT: string;
  readonly BACK: string;
  readonly CLOSE: string;
  readonly ADD_COMMAND: string;
  readonly MORE_URL: string;
  readonly MORE: string;
  readonly previewing: (name: string, documentName: string) => string;
  readonly indicator: (name: string) => string;
  readonly uses: (documentName: string) => string;
  readonly ask: (name: string) => string;
  readonly waiting: (name: string) => string;
  readonly waitingBack: (name: string) => string;
  readonly removed: (name: string) => string;
} = {
  TITLE: "Document style",
  IN_DOCUMENT: "in the document",
  BACK: "Back to the document's style",
  CLOSE: "Close",
  ADD_COMMAND: "lahe style add <folder>",
  MORE_URL: "https://www.stclair.ai/lahe-styles.html",
  MORE: "Get more styles",
  previewing: (name, documentName) => "Previewing " + name + ". The document uses " + documentName + ".",
  indicator: (name) => "Previewing " + name,
  uses: (documentName) => "The document uses " + documentName + ".",
  ask: (name) => "Ask the agent to use " + name,
  waiting: (name) => "Sent to the agent. Waiting for it to add " + name + " to this page.",
  waitingBack: (name) => "Sent to the agent. Waiting for it to return this page to " + name + ".",
  removed: (name) => name + " is no longer installed, so the page is back to its own style."
};

export interface RemovedStyle {
  readonly id: DocumentStyleId;
  readonly name: StyleName | null;
}

export interface PanelState {
  readonly shown: DocumentStyleId;
  readonly documentId: DocumentStyleId;
  readonly list: readonly InstalledStyle[];
  readonly listLoaded: boolean;
  readonly waiting: boolean;
  readonly removed: RemovedStyle | null;
  readonly knownNames: Readonly<Record<string, StyleName>>;
}

export type NotePart =
  | { readonly text: string }
  | { readonly code: string }
  | { readonly kbd: string }
  | { readonly link: string; readonly text: string };

export type StyleMark =
  | { readonly state: "preview"; readonly text: string | null }
  | { readonly state: "waiting" | "removed"; readonly text: string };

export interface PanelRow {
  readonly id: DocumentStyleId;
  readonly name: string;
  readonly description: string;
  readonly palette: readonly string[];
  readonly inDocument: boolean;
  readonly checked: boolean;
}

export interface PanelView {
  readonly status: string;
  readonly indicator: StyleMark | null;
  readonly ask: string | null;
  readonly askId: DocumentStyleId | null;
  readonly back: boolean;
  readonly rows: readonly PanelRow[];
  readonly notes: readonly (readonly NotePart[])[];
}

type Entry = Omit<PanelRow, "inDocument" | "checked">;

export function panelView(state: PanelState): PanelView {
  const { documentId, list, listLoaded, knownNames } = state;
  const installed = new Map<DocumentStyleId, InstalledStyle>(list.map((style) => [style.id, style]));
  const known = (id: DocumentStyleId): StyleName | null => (Object.hasOwn(knownNames, id) ? (knownNames[id] ?? null) : null);

  let shown = state.shown;
  let removed = state.removed;
  if (shown !== documentId && shown !== RESERVED_ID && listLoaded && !installed.has(shown)) {
    removed ??= { id: shown, name: known(shown) };
    shown = documentId;
  }
  const previewing = shown !== documentId;
  const nameOf = (id: DocumentStyleId): string =>
    id === RESERVED_ID ? RESERVED_NAME : (installed.get(id)?.name ?? known(id) ?? id);

  const documentMissing = documentId !== RESERVED_ID && listLoaded && !installed.has(documentId);
  const own = documentMissing ? RESERVED_ID : documentId;
  const checked = previewing ? shown : own;

  const entries: Entry[] = [{ id: RESERVED_ID, name: RESERVED_NAME, description: "", palette: [...HOUSE_PALETTE] }, ...list];
  if (checked !== RESERVED_ID && !installed.has(checked)) {
    entries.push({ id: checked, name: nameOf(checked), description: "", palette: [] });
  }
  const rows: PanelRow[] = entries.map((entry) => ({
    id: entry.id,
    name: entry.name,
    description: entry.description,
    palette: entry.palette,
    inDocument: entry.id === documentId,
    checked: entry.id === checked
  }));

  const waiting = previewing && state.waiting;
  function statusLine(): string {
    if (waiting) return shown === RESERVED_ID ? WORDS.waitingBack(RESERVED_NAME) : WORDS.waiting(nameOf(shown));
    if (previewing) return WORDS.previewing(nameOf(shown), nameOf(documentId));
    return documentMissing ? "" : WORDS.uses(nameOf(documentId));
  }
  const status = statusLine();

  const notes: NotePart[][] = [];
  let removedText: string | null = null;
  if (removed) {
    const name = removed.name ?? installed.get(removed.id)?.name ?? known(removed.id);
    removedText = WORDS.removed(name ?? removed.id);
    notes.push(name ? [{ text: removedText }] : [{ code: removed.id }, { text: removedText.slice(removed.id.length) }]);
  }
  if (documentMissing && !previewing) {
    notes.push([
      { text: "This document asks for " },
      { code: documentId },
      { text: ", which is not installed here. Showing " + RESERVED_NAME + "." }
    ]);
  }
  if (listLoaded && list.length === 0) {
    notes.push([
      { link: WORDS.MORE_URL, text: WORDS.MORE },
      { text: ". Add one with " },
      { kbd: WORDS.ADD_COMMAND },
      { text: ", or ask your agent to." }
    ]);
  }

  function mark(): StyleMark | null {
    if (waiting) return { state: "waiting", text: status };
    if (previewing) {
      const named = listLoaded || shown === RESERVED_ID || installed.has(shown) || known(shown) !== null;
      return { state: "preview", text: named ? WORDS.indicator(nameOf(shown)) : null };
    }
    return removedText === null ? null : { state: "removed", text: removedText };
  }

  const askId = previewing && !waiting ? shown : null;
  return {
    status,
    indicator: mark(),
    ask: askId === null ? null : WORDS.ask(nameOf(askId)),
    askId,
    back: previewing,
    rows,
    notes
  };
}
