/*
 * read-when: An edit has no row, undo from its card fails, or the saved list of edits is wrong.
 */

import { markChrome } from "../../../../contract/markers.ts";
import { isHandEdit } from "../../../../contract/record.ts";
import type { Item } from "../../../../contract/record.ts";
import { exportRecords, SCOPE } from "../../review/export.ts";
import { maker } from "../elements.ts";
import { TAB } from "../rail-names.ts";
import type { Rail } from "../rail-types.ts";
import { runSummary } from "../run-summary.ts";
import type { RunSummary } from "../run-summary.ts";
import type { MakeElement } from "../turn.ts";
import { EDIT_CSS } from "./edit-css.ts";
import { createDrawEach } from "./draw-each.ts";
import { createEditRow } from "./edit-row.ts";
import type { EditRow } from "./edit-row.ts";
import { editView, wholePair } from "./edit-view.ts";
import { washRun } from "./edit-wash.ts";
import type { WashModules } from "./edit-wash.ts";
import { mayBeHeld } from "./held-chip.ts";
import { createRecordMemory } from "./record-memory.ts";

export interface UndoAnswer {
  readonly reverted: boolean;
  readonly reason?: string | null;
}
export interface EditingSurface {
  onChange: (listener: (item: Item, event: string) => void) => () => void;
  undo?: (id: string) => UndoAnswer | null | undefined;
}
export interface ListExport {
  readonly ok: boolean;
  readonly reason: string | null;
  readonly text: string | null;
  readonly count: number;
  readonly filename?: string;
}
export interface EditRowReport {
  readonly id: string;
  readonly kind: Item["kind"];
  readonly before: string;
  readonly after: string;
  readonly structure: string;
  readonly said: string | null;
  readonly run: RunSummary | null;
}
export interface EditsTabOptions {
  readonly document?: Document | null;
  readonly store: { read: (reviewId: string) => readonly Item[] };
  readonly reviewId: string;
  readonly overlay: Pick<
    Rail,
    "batchCards" | "upsertCard" | "attachCardNode" | "detachCardNode" | "releaseCard" | "cardNode" | "isHeld" | "ensureStyleSheet"
  >;
  readonly host: HTMLElement | null;
  readonly editing: EditingSurface;
  readonly washModules: WashModules;
}
export interface EditsTab {
  mount: () => void;
  unmount: () => void;
  refresh: () => void;
  drawNew: (items: readonly Item[]) => void;
  rowCount: () => number;
  rows: () => readonly EditRowReport[];
  exportList: () => Promise<ListExport>;
  lastExport: () => ListExport | null;
}

function chromeMaker(page: Document): MakeElement {
  const make = maker(page);
  return (tag, className, text) => markChrome(make(tag, className, text));
}

export function createEditsTab(options: EditsTabOptions): EditsTab {
  const { store, reviewId, overlay, host, editing, washModules } = options;
  const page = options.document === undefined ? globalThis.document : options.document;
  const rows = new Map<string, EditRow>();
  const memory = createRecordMemory();
  const drawEach = createDrawEach();
  let mounted = false;
  let unsubscribe: (() => void) | null = null;
  let lastExport: ListExport | null = null;

  const handEdits = (): readonly Item[] =>
    store
      .read(reviewId)
      .filter(isHandEdit)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));

  const today = (): string => new Date().toDateString();

  function undo(id: string): void {
    const row = rows.get(id);
    row?.release();
    row?.say("");
    const before = new Set(rows.keys());
    const answer = editing.undo?.(id) ?? { reverted: false, reason: "undo answered nothing" };
    if (!answer.reverted) row?.say("Could not undo this: " + (answer.reason || "no reason given"));
    for (const made of rows.keys()) if (!before.has(made)) memory.forget(made);
    refresh();
  }

  function draw(document: Document, item: Item): void {
    overlay.upsertCard(item);
    let row = rows.get(item.id);
    if (!row) {
      const press = editing.undo
        ? () => {
            undo(item.id);
          }
        : null;
      row = createEditRow(chromeMaker(document), item.id, press);
      rows.set(item.id, row);
    }
    if (!row.node.parentNode) overlay.attachCardNode(item.id, row.node);
    row.draw(editView(item));
    memory.drew(item, overlay.cardNode(item.id), today());
  }

  function takeOut(id: string): void {
    const row = rows.get(id);
    rows.delete(id);
    memory.forget(id);
    if (row && !overlay.detachCardNode(id, row.node)) row.node.remove();
  }

  function drop(id: string): void {
    takeOut(id);
    overlay.releaseCard(id, TAB.ACTIVE);
  }

  function refreshNow(): void {
    if (!mounted || !page || !host) return;
    overlay.ensureStyleSheet("tab_edits", EDIT_CSS);
    const day = today();
    const held = overlay.isHeld();
    const seen = new Set<string>();
    drawEach(handEdits(), (item) => {
      seen.add(item.id);
      const row = rows.get(item.id);
      const card = overlay.cardNode(item.id);
      if (row?.node.parentNode && memory.isDrawn(item, card, day) && !mayBeHeld(held, card)) return;
      draw(page, item);
    });
    for (const id of [...rows.keys()]) if (!seen.has(id)) drop(id);
  }

  function refresh(): void {
    overlay.batchCards(refreshNow);
  }

  function drawTyped(item: Item): boolean {
    if (!mounted || !page || !host || !isHandEdit(item) || !rows.get(item.id)?.node.parentNode) return false;
    draw(page, item);
    return true;
  }

  function exportList(): Promise<ListExport> {
    const items = [...handEdits()].reverse();
    const count = items.length;
    return exportRecords(items, { scope: SCOPE.SLICE, label: "hand-edits" }).then(
      (result) => {
        lastExport = {
          ok: result.ok,
          reason: null,
          text: result.text,
          count,
          ...(result.filename === null ? {} : { filename: result.filename })
        };
        return lastExport;
      },
      (error: unknown) => {
        lastExport = { ok: false, reason: error instanceof Error ? error.message : String(error), text: null, count };
        return lastExport;
      }
    );
  }

  return {
    mount: () => {
      if (mounted) return;
      mounted = true;
      if (!page || !host) return;
      unsubscribe = editing.onChange((item, event) => {
        if (event === "typed" && drawTyped(item)) return;
        refresh();
        if (event === "committed") washRun(item, page, washModules);
      });
      refresh();
    },
    unmount: () => {
      unsubscribe?.();
      unsubscribe = null;
      for (const id of [...rows.keys()]) takeOut(id);
      memory.clear();
      mounted = false;
    },
    refresh,
    drawNew: (items) => {
      if (!mounted || !page || !host) return;
      drawEach(items.filter(isHandEdit), (item) => {
        draw(page, item);
      });
    },
    rowCount: () => rows.size,
    rows: () =>
      [...handEdits()].reverse().map((item) => ({
        id: item.id,
        kind: item.kind,
        ...wholePair(item),
        structure: editView(item).structure,
        said: item.change || null,
        run: runSummary(item)
      })),
    exportList,
    lastExport: () => lastExport
  };
}
