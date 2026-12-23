/*
 * read-when: The Document style panel names, asks for or waits on the wrong style.
 */

import type { Item } from "../../../contract/record.ts";
import { RESERVED_ID, RESERVED_NAME } from "../../../contract/style-rules.ts";
import type { StyleName } from "../../../contract/style-rules.ts";
import type { DocumentStyleId, InstalledStyle, StyleList } from "./installed-styles.ts";
import type { Rail } from "./rail-types.ts";
import { panelView } from "./style-panel.ts";
import { isWaiting, noteWords } from "./style-request.ts";
import type { StyleSwitch } from "./style-switch.ts";

export interface StyleDesk {
  nameOf: (id: DocumentStyleId) => string | null;
  refresh: () => void;
  load: () => Promise<StyleList>;
  ask: (id: DocumentStyleId) => Item | null;
  list: () => { readonly loaded: boolean; readonly styles: readonly { readonly id: string; readonly name: string }[] };
}

export function createStyleDesk(options: {
  readonly styles: StyleSwitch;
  readonly rail: Pick<Rail, "setStyleAvailable" | "setStyleView" | "onStylePanel">;
  readonly records: () => readonly Item[];
  readonly mintNote: (words: string) => Item | null;
}): StyleDesk {
  const { styles, rail, records, mintNote } = options;
  let list: { readonly loaded: boolean; readonly styles: readonly InstalledStyle[] } = { loaded: false, styles: [] };
  const names = new Map<string, StyleName>();

  const nameOf = (id: DocumentStyleId): string | null => (id === RESERVED_ID ? RESERVED_NAME : (names.get(id) ?? null));

  function refresh(): void {
    const isAvailable = styles.usesHouseStyle();
    rail.setStyleAvailable(isAvailable);
    if (!isAvailable) return;
    const shown = styles.shown();
    rail.setStyleView(
      panelView({
        shown,
        documentId: styles.documentStyle(),
        list: list.styles,
        listLoaded: list.loaded,
        waiting: styles.isPreviewing() && isWaiting(records(), shown),
        removed: styles.removed(),
        knownNames: Object.fromEntries(names)
      })
    );
  }

  async function load(): Promise<StyleList> {
    const got = await styles.fetchList();
    if (got.answer === "unanswered") return got;
    list = { loaded: true, styles: got.styles };
    for (const { id, name } of got.styles) names.set(id, name);
    const shown = styles.shown();
    const isListed = shown === RESERVED_ID || got.styles.some((style) => style.id === shown);
    if (styles.isPreviewing() && !isListed) styles.dropMissing(nameOf(shown));
    refresh();
    return got;
  }

  function ask(id: DocumentStyleId): Item | null {
    if (id !== styles.shown() || isWaiting(records(), id)) return null;
    const words = noteWords(id, nameOf(id) ?? id);
    if (words === null) return null;
    const asked = mintNote(words);
    refresh();
    return asked;
  }

  styles.onChange(refresh);
  rail.onStylePanel({
    open: load,
    pick: (id) => styles.preview(id, { name: nameOf(id) }),
    back: () => styles.back(),
    dismiss: () => {
      styles.dismissRemoved();
    },
    ask
  });
  const kept = styles.previewName();
  if (styles.isPreviewing() && kept !== null) names.set(styles.shown(), kept);
  refresh();
  if (styles.isPreviewing()) void load();

  return { nameOf, refresh, load, ask, list: () => list };
}
