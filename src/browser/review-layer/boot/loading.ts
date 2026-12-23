/*
 * read-when: Something is slow, or missing, in the first seconds of a large review.
 */

import { isChoice, isHandEdit } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { paneForItem } from "../rail/card-place.ts";
import { comingOrder } from "../rail/coming-order.ts";
import { TAB } from "../rail/rail-names.ts";

export interface Breath {
  readonly now: () => number;
  readonly nextTask: (run: () => void) => () => void;
}
export type LoadStage = "page" | "edits" | "places" | "blocks" | "marks" | "open cards" | "done cards" | "in";
export interface LoadWork {
  readonly records: () => readonly Item[];
  readonly readPage: () => void;
  readonly placeEdits: () => void;
  readonly placeAll: () => void;
  readonly readBlocks: () => void;
  readonly paint: (items: readonly Item[], hasTime: () => boolean) => number;
  readonly drawCards: (items: readonly Item[]) => void;
  readonly refreshCards: () => void;
  readonly failed: (error: unknown) => void;
}
export interface Loading {
  start: () => void;
  again: () => readonly Item[];
  stage: () => LoadStage;
  isIn: (id: string) => boolean;
  letIn: (ids: readonly string[]) => void;
  coming: () => readonly Item[];
  admitted: (items: readonly Item[]) => readonly Item[];
  forPass: (items: readonly Item[]) => readonly Item[];
  marked: (items: readonly Item[]) => readonly Item[];
  whenPlaced: (run: () => void) => void;
  whenIn: (run: () => void) => void;
  finishNow: () => void;
  stop: () => void;
}

interface Moment {
  readonly tell: () => void;
  readonly when: (run: () => void) => void;
  readonly forget: () => void;
}

export const SLICE_MS = 12;
export const LONGEST_SLICE_MS = 40;
export const DRAWN_AT_ONCE = 30;

const FEWEST = 5;
const MOST = 80;

const isPutBack = (item: Item): boolean => isHandEdit(item) || isChoice(item);

function createMoment(attempt: (run: () => void) => void): Moment {
  let isPast = false;
  let waiting: readonly (() => void)[] = [];
  return {
    tell: () => {
      const told = waiting;
      isPast = true;
      waiting = [];
      told.forEach(attempt);
    },
    when: (run) => {
      if (isPast) attempt(run);
      else waiting = [...waiting, run];
    },
    forget: () => {
      waiting = [];
    }
  };
}

export function createLoading(breath: Breath, work: LoadWork): Loading {
  const drawn = new Set<string>();
  const painted = new Set<string>();
  const said = new Set<string>();
  const placed = createMoment(attempt);
  const allIn = createMoment(attempt);
  let stage: LoadStage = "page";
  let step = FEWEST;
  let slice = SLICE_MS;
  let endedAt: number | null = null;
  let isRefreshed = false;
  let isHurried = false;
  let cancelTask: (() => void) | null = null;

  function attempt(run: () => void): void {
    try {
      run();
    } catch (error) {
      const words = String(error);
      if (said.has(words)) return;
      said.add(words);
      work.failed(error);
    }
  }

  const isOver = (): boolean => stage === "in";
  const isBeforeEdits = (): boolean => stage === "page" || stage === "edits";
  const isIn = (id: string): boolean => isOver() || drawn.has(id);
  const forPass = (items: readonly Item[]): readonly Item[] => (isBeforeEdits() ? items.filter(isPutBack) : items);
  const notIn = (): readonly Item[] => (isOver() ? [] : work.records().filter((item) => !drawn.has(item.id)));
  const coming = (): readonly Item[] => comingOrder(notIn());

  function admitted(items: readonly Item[]): readonly Item[] {
    const waiting = new Set(notIn().map(({ id }) => id));
    return waiting.size === 0 ? items : items.filter(({ id }) => !waiting.has(id));
  }

  function letFewIn(): void {
    const left = notIn();
    if (left.length <= DRAWN_AT_ONCE) for (const { id } of left) drawn.add(id);
  }

  function again(): readonly Item[] {
    letFewIn();
    return isOver() ? [] : comingOrder(work.records());
  }

  function letIn(ids: readonly string[]): void {
    if (ids.every(isIn)) return;
    const asked = new Set(ids);
    const named = work.records().filter(({ id }) => asked.has(id) && !drawn.has(id));
    if (named.length === 0) return;
    draw(named);
  }

  function draw(items: readonly Item[]): void {
    isRefreshed = false;
    for (const { id } of items) drawn.add(id);
    attempt(() => {
      work.drawCards(items);
    });
  }

  function readPage(): void {
    stage = "edits";
    if (work.records().length === 0) placeEdits();
    else attempt(work.readPage);
  }

  function placeEdits(): void {
    const isEveryRecord = work.records().every(isPutBack);
    attempt(work.placeEdits);
    if (isOver()) return;
    stage = isEveryRecord ? "blocks" : "places";
    placed.tell();
  }

  function placeAll(): void {
    stage = "blocks";
    attempt(work.placeAll);
  }

  function readBlocks(): void {
    stage = "marks";
    attempt(work.readBlocks);
  }

  function paintSome(): void {
    const left = work.records().filter(({ id }) => !painted.has(id));
    const began = breath.now();
    let count = 0;
    if (left.length > 0) {
      attempt(() => {
        count = work.paint(left, () => isHurried || breath.now() - began < slice);
      });
    }
    for (const { id } of left.slice(0, Math.max(count, 1))) painted.add(id);
    if (count >= left.length || left.length <= 1) toCards();
  }

  function toCards(): void {
    if (isOver()) return;
    stage = notIn().some((item) => paneForItem(item) === TAB.ACTIVE) ? "open cards" : "done cards";
  }

  function drawSome(): void {
    const left = coming();
    if (left.length === 0) {
      end();
      return;
    }
    const began = breath.now();
    draw(left.slice(0, isHurried ? left.length : step));
    const took = breath.now() - began;
    if (took < slice / 2) step = Math.min(step * 2, MOST);
    else if (took > slice) step = Math.max(Math.floor(step / 2), FEWEST);
    toCards();
  }

  function end(): void {
    if (!isRefreshed) {
      isRefreshed = true;
      attempt(work.refreshCards);
      return;
    }
    stage = "in";
    allIn.tell();
  }

  function piece(): void {
    switch (stage) {
      case "page":
        readPage();
        return;
      case "edits":
        placeEdits();
        return;
      case "places":
        placeAll();
        return;
      case "blocks":
        readBlocks();
        return;
      case "marks":
        paintSome();
        return;
      case "open cards":
      case "done cards":
        drawSome();
        return;
      case "in":
        return;
    }
  }

  function goOn(): void {
    if (isOver() || cancelTask) return;
    cancelTask = breath.nextTask(() => {
      cancelTask = null;
      const gap = endedAt === null ? 0 : breath.now() - endedAt;
      slice = Math.min(Math.max(gap, SLICE_MS), LONGEST_SLICE_MS);
      piece();
      endedAt = breath.now();
      goOn();
    });
  }

  function dropTask(): void {
    cancelTask?.();
    cancelTask = null;
  }

  letFewIn();

  return {
    start: () => {
      if (!work.records().some(isPutBack)) placed.tell();
      goOn();
    },
    again,
    stage: () => stage,
    isIn,
    letIn,
    coming,
    admitted,
    forPass,
    marked: (items) => {
      if (stage === "marks") return items.filter(({ id }) => painted.has(id));
      return isBeforeEdits() || stage === "places" || stage === "blocks" ? [] : items;
    },
    whenPlaced: placed.when,
    whenIn: allIn.when,
    finishNow: () => {
      dropTask();
      isHurried = true;
      while (!isOver()) piece();
    },
    stop: () => {
      dropTask();
      placed.forget();
      allIn.forget();
      stage = "in";
    }
  };
}
