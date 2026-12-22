/*
 * read-when: Changing what happens when styles are picked quickly, fail to load or are removed.
 */

import { RESERVED_ID, RESERVED_NAME, isStyleId, isStyleName } from "../../../contract/style-rules.ts";
import type { StyleId, StyleName } from "../../../contract/style-rules.ts";
import type { DocumentStyleId } from "./installed-styles.ts";
import type { KeptStyle } from "./kept-style.ts";
import type { RemovedStyle } from "./style-panel.ts";

export interface PreviewSheet {
  readonly id: StyleId;
  drop: () => void;
}

export interface PageStyles {
  usesHouseStyle: () => boolean;
  documentStyle: () => DocumentStyleId;
  load: (id: StyleId, answered: (loaded: boolean) => void) => PreviewSheet;
  show: (sheet: PreviewSheet | null) => void;
  showDocument: () => void;
  fontsReady: () => Promise<void>;
  marks: () => { readonly previewLinks: number; readonly disabledDocumentLinks: number };
}

export interface ReadingPositions<P> {
  capture: () => P | null;
  restore: (position: P | null) => void;
}

export type SwitchResult =
  | { readonly ok: true; readonly shown: DocumentStyleId; readonly documentId: DocumentStyleId; readonly previewing: boolean }
  | { readonly ok: false; readonly superseded: true }
  | { readonly ok: false; readonly failed: StyleId }
  | { readonly ok: false; readonly removed: DocumentStyleId }
  | { readonly ok: false; readonly reason: "not-available" };

export interface PreviewPorts<P> {
  readonly page: PageStyles;
  readonly positions: ReadingPositions<P>;
  readonly kept: KeptStyle;
  readonly nameOf: (id: DocumentStyleId) => string | null;
}

export interface StyleInfo {
  readonly usesHouseStyle: boolean;
  readonly documentId: DocumentStyleId;
  readonly shown: DocumentStyleId;
  readonly previewing: boolean;
  readonly settled: boolean;
  readonly stored: DocumentStyleId | null;
  readonly removed: RemovedStyle | null;
  readonly previewLinks: number;
  readonly disabledDocumentLinks: number;
}

export interface StylePreview {
  usesHouseStyle: () => boolean;
  documentStyle: () => DocumentStyleId;
  shown: () => DocumentStyleId;
  isPreviewing: () => boolean;
  previewName: () => StyleName | null;
  removed: () => RemovedStyle | null;
  preview: (id: string, how?: { readonly name?: string | null; readonly keepPosition?: boolean }) => Promise<SwitchResult>;
  back: () => Promise<SwitchResult>;
  restore: () => { readonly landed: Promise<SwitchResult> | null };
  dropMissing: (name: string | null) => void;
  dismissRemoved: () => void;
  onSettled: (listener: () => void) => void;
  onChange: (listener: () => void) => void;
  info: () => StyleInfo;
}

interface Pick {
  readonly id: DocumentStyleId;
  readonly name: StyleName | null;
}

interface Loading {
  readonly sheet: PreviewSheet;
  readonly resolve: (result: SwitchResult) => void;
}

const SUPERSEDED: SwitchResult = { ok: false, superseded: true };
const NOT_AVAILABLE: SwitchResult = { ok: false, reason: "not-available" };

const nameOrNull = (name: unknown): StyleName | null => (isStyleName(name) ? name : null);

export function createStylePreview<P>(ports: PreviewPorts<P>): StylePreview {
  const { page, positions, kept } = ports;
  let latest = 0;
  let settled = 0;
  let picked: Pick | null = null;
  let onScreen: Pick | null = null;
  let loading: Loading | null = null;
  let removed: RemovedStyle | null = null;
  const settledListeners: (() => void)[] = [];
  const changeListeners: (() => void)[] = [];

  function tell(listeners: readonly (() => void)[]): void {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        continue;
      }
    }
  }

  const shown = (): DocumentStyleId => picked?.id ?? page.documentStyle();

  function cancelLoading(): void {
    const was = loading;
    if (!was) return;
    loading = null;
    was.sheet.drop();
    was.resolve(SUPERSEDED);
  }

  async function settle(mine: number, position: P | null): Promise<SwitchResult> {
    await page.fontsReady();
    if (mine !== latest) return SUPERSEDED;
    settled = mine;
    positions.restore(position);
    const result: SwitchResult = { ok: true, shown: shown(), documentId: page.documentStyle(), previewing: picked !== null };
    tell(settledListeners);
    tell(changeListeners);
    return result;
  }

  function clear(position: P | null): Promise<SwitchResult> {
    cancelLoading();
    latest += 1;
    page.showDocument();
    onScreen = null;
    picked = null;
    kept.clear();
    return settle(latest, position);
  }

  function back(): Promise<SwitchResult> {
    removed = null;
    return clear(positions.capture());
  }

  async function failed(mine: number, id: StyleId, position: P | null): Promise<SwitchResult> {
    if (mine !== latest) return SUPERSEDED;
    if (onScreen) {
      picked = onScreen;
      kept.write(onScreen.id, onScreen.name);
      settled = mine;
      tell(changeListeners);
      return { ok: false, failed: id };
    }
    removed = { id, name: nameOrNull(ports.nameOf(id)) };
    await clear(position);
    return { ok: false, removed: id };
  }

  function preview(
    id: string,
    how: { readonly name?: string | null; readonly keepPosition?: boolean } = {}
  ): Promise<SwitchResult> {
    if (!page.usesHouseStyle() || !isStyleId(id)) return Promise.resolve(NOT_AVAILABLE);
    if (id === page.documentStyle()) return back();
    const position = how.keepPosition === false ? null : positions.capture();
    cancelLoading();
    latest += 1;
    const mine = latest;
    const pick: Pick = { id, name: nameOrNull(how.name) };
    removed = null;
    picked = pick;
    kept.write(id, pick.name);
    if (id === RESERVED_ID) {
      page.show(null);
      onScreen = { id, name: nameOrNull(RESERVED_NAME) };
      tell(changeListeners);
      return settle(mine, position);
    }
    const result = new Promise<SwitchResult>((resolve) => {
      const sheet = page.load(id, (loaded) => {
        if (loading?.sheet !== sheet) return;
        loading = null;
        if (loaded) {
          page.show(sheet);
          onScreen = pick;
          resolve(settle(mine, position));
        } else {
          sheet.drop();
          resolve(failed(mine, id, position));
        }
      });
      loading = { sheet, resolve };
    });
    tell(changeListeners);
    return result;
  }

  return {
    usesHouseStyle: () => page.usesHouseStyle(),
    documentStyle: () => page.documentStyle(),
    shown,
    isPreviewing: () => picked !== null,
    previewName: () => picked?.name ?? null,
    removed: () => removed,
    preview,
    back,
    restore: () => {
      if (!page.usesHouseStyle()) return { landed: null };
      const reading = kept.read();
      if (reading.state !== "kept" || reading.id === page.documentStyle()) {
        if (reading.state !== "none") kept.clear();
        return { landed: null };
      }
      return { landed: preview(reading.id, { keepPosition: false, name: reading.name }) };
    },
    dropMissing: (name) => {
      if (!picked || picked.id === RESERVED_ID) return;
      removed = { id: picked.id, name: nameOrNull(name) };
      void clear(positions.capture());
    },
    dismissRemoved: () => {
      removed = null;
      tell(changeListeners);
    },
    onSettled: (listener) => {
      settledListeners.push(listener);
    },
    onChange: (listener) => {
      changeListeners.push(listener);
    },
    info: () => {
      const reading = kept.read();
      return {
        usesHouseStyle: page.usesHouseStyle(),
        documentId: page.documentStyle(),
        shown: shown(),
        previewing: picked !== null,
        settled: settled === latest,
        stored: reading.state === "kept" ? reading.id : null,
        removed,
        ...page.marks()
      };
    }
  };
}
