/*
 * read-when: A comment is missing from the Active tab, or stays after it was answered.
 */

import { markChrome } from "../../../../contract/markers.ts";
import { KIND, STATE, isChoice } from "../../../../contract/record.ts";
import type { Item } from "../../../../contract/record.ts";
import { isDraft } from "../../../../domain/item-status.ts";
import { toolRoundOf } from "../../../../domain/tool-round.ts";
import type { CommentEvent } from "../../review/comment-records.ts";
import { choiceAnswerText } from "../choice-answer.ts";
import { maker } from "../elements.ts";
import { TAB } from "../rail-names.ts";
import type { MakeElement } from "../turn.ts";
import { ACTIVE_CSS } from "./active-css.ts";
import { createActiveRow } from "./active-row.ts";
import type { ActiveRow } from "./active-row.ts";
import type { ActiveRail, DraftStore, NoteHandle, RowPort, TabComments } from "./active-types.ts";
import { createChoiceRow } from "./choice-row.ts";
import { createDrawEach } from "./draw-each.ts";
import { createFiledElsewhere } from "./filed-elsewhere.ts";
import type { FiledElsewhere } from "./filed-elsewhere.ts";
import { mayBeHeld } from "./held-chip.ts";
import { createRecordMemory } from "./record-memory.ts";

export interface ActiveTabOptions {
  readonly document?: Document | null;
  readonly comments: TabComments;
  readonly store: DraftStore;
  readonly reviewId: string;
  readonly overlay: ActiveRail;
  readonly host: HTMLElement | null;
  readonly isReadOnly?: () => boolean;
}
export interface ActiveTab {
  mount: () => void;
  unmount: () => void;
  refresh: () => void;
  drawNew: (items: readonly Item[]) => void;
  setReadOnly: () => void;
  ensureNoteBox: () => NoteHandle | null;
  noteBox: () => NoteHandle | null;
  focusNote: () => HTMLElement | null;
  rowCount: () => number;
  showOthers: (groups: unknown) => number;
  otherCardCount: () => number;
  othersText: () => string;
  otherControlCount: () => number;
}

const KINDS: ReadonlySet<Item["kind"]> = new Set([KIND.COMMENT, KIND.NOTE, KIND.CHOICE]);

function chromeMaker(page: Document): MakeElement {
  const make = maker(page);
  return (tag, className, text) => markChrome(make(tag, className, text));
}

export function createActiveTab(options: ActiveTabOptions): ActiveTab {
  const { comments, store, reviewId, overlay: rail, host } = options;
  const page = options.document === undefined ? globalThis.document : options.document;
  const isReadOnly = options.isReadOnly ?? ((): boolean => false);
  const rows = new Map<string, ActiveRow>();
  const memory = createRecordMemory();
  const drawEach = createDrawEach();
  let port: RowPort | null = null;
  let foot: HTMLElement | null = null;
  let others: FiledElsewhere | null = null;
  let noteHandle: NoteHandle | null = null;
  let unsubscribe: (() => void) | null = null;
  let mounted = false;

  const ensureSheet = (): void => {
    rail.ensureStyleSheet("tab_active", ACTIVE_CSS);
  };

  function openNoteBox(): NoteHandle | null {
    if (!foot) return null;
    noteHandle = comments.openNote({ host: foot, focus: false });
    return noteHandle;
  }

  const isNoteBox = (item: Item): boolean => noteHandle !== null && item.id === noteHandle.id;

  const drawnHere = (item: Item): boolean =>
    KINDS.has(item.kind) && !(isNoteBox(item) && isDraft(item)) && toolRoundOf(item) === null;

  const besides = (item: Item): string =>
    new Date().toDateString() + (isChoice(item) ? "\n" + choiceAnswerText(item, page) : "");

  function draw(item: Item, fact: string): void {
    if (!port) return;
    rail.upsertCard(item);
    let row = rows.get(item.id);
    if (!row) {
      row = isChoice(item) ? createChoiceRow(port, item) : createActiveRow(port, item);
      rows.set(item.id, row);
      rail.attachCardNode(item.id, row.node);
    }
    row.draw(item);
    memory.drew(item, rail.cardNode(item.id), fact);
  }

  function takeOut(id: string): boolean {
    const row = rows.get(id);
    if (!row) return false;
    rows.delete(id);
    memory.forget(id);
    comments.detachNoteEditor(id);
    if (!rail.detachCardNode(id, row.node)) row.node.remove();
    return true;
  }

  function drop(id: string): void {
    if (takeOut(id)) rail.releaseCard(id, TAB.ACTIVE);
  }

  function refreshNow(): void {
    if (!mounted || !port) return;
    ensureSheet();
    const held = rail.isHeld();
    const seen = new Set<string>();
    drawEach(comments.outstanding().filter(drawnHere), (item) => {
      seen.add(item.id);
      const fact = besides(item);
      const row = rows.get(item.id);
      const card = rail.cardNode(item.id);
      if (row && memory.isDrawn(item, card, fact) && !mayBeHeld(held, card)) row.lock();
      else draw(item, fact);
    });
    for (const id of [...rows.keys()]) if (!seen.has(id)) drop(id);
  }

  function refresh(): void {
    rail.batchCards(refreshNow);
  }

  function onItemChanged(item: Item, event: CommentEvent): void {
    if (!mounted) return;
    if (event === "removed") {
      drop(item.id);
      if (isNoteBox(item)) openNoteBox();
      return;
    }
    if (event === "typed") {
      if (isNoteBox(item) && isDraft(item)) return;
      if (rows.has(item.id) && drawnHere(item) && item.state !== STATE.HANDLED) {
        draw(item, besides(item));
        return;
      }
    }
    if (event === "ready" && isNoteBox(item)) openNoteBox();
    refresh();
  }

  return {
    mount: () => {
      if (mounted) return;
      if (!page || !host) {
        mounted = true;
        return;
      }
      const make = chromeMaker(page);
      port = { make, comments, store, rail, reviewId, isReadOnly, page };
      foot = make("footer", "lahe-rail-foot");
      foot.style.order = "9";
      ensureSheet();
      foot.appendChild(make("span", "lahe-rail-footlabel", "Add a note on the whole page"));
      host.appendChild(foot);
      openNoteBox();
      unsubscribe = comments.onChange(onItemChanged);
      mounted = true;
      refresh();
    },
    unmount: () => {
      mounted = false;
      unsubscribe?.();
      unsubscribe = null;
      for (const id of [...rows.keys()]) takeOut(id);
      foot?.remove();
      others?.node.remove();
      memory.clear();
      port = null;
      foot = null;
      others = null;
      noteHandle = null;
    },
    refresh,
    drawNew: (items) => {
      if (!mounted || !port) return;
      drawEach(items.filter((item) => item.state !== STATE.HANDLED && drawnHere(item)), (item) => {
        draw(item, besides(item));
      });
    },
    setReadOnly: () => {
      for (const row of rows.values()) row.lock();
    },
    ensureNoteBox: () => (noteHandle && comments.boxFor(noteHandle.id) ? noteHandle : openNoteBox()),
    noteBox: () => noteHandle,
    focusNote: () => noteHandle?.focus() ?? null,
    rowCount: () => rows.size,
    showOthers: (groups) => {
      if (!page || !host) return 0;
      if (!others) {
        others = createFiledElsewhere(chromeMaker(page));
        host.appendChild(others.node);
      }
      ensureSheet();
      return others.draw(groups);
    },
    otherCardCount: () => others?.count() ?? 0,
    othersText: () => others?.node.textContent ?? "",
    otherControlCount: () => others?.node.querySelectorAll("button,textarea,input,[contenteditable='true']").length ?? 0
  };
}
