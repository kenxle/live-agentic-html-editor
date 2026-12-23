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
export type LoadStage = "edits" | "places" | "blocks" | "marks" | "open cards" | "done cards" | "in";
export interface LoadWork {
  readonly records: () => readonly Item[];
  readonly placeEdits: () => void;
  readonly placeAll: () => void;
  readonly readBlocks: () => void;
  readonly paint: (items: readonly Item[], hasTime: () => boolean) => number;
  readonly drawCards: () => void;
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
export const DRAWN_AT_ONCE = 30;

const QUICK_MS = 6;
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
  let stage: LoadStage = "edits";
  let step = FEWEST;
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
  const isIn = (id: string): boolean => isOver() || drawn.has(id);
  const admitted = (items: readonly Item[]): readonly Item[] => (isOver() ? items : items.filter((item) => drawn.has(item.id)));
  const forPass = (items: readonly Item[]): readonly Item[] => (stage === "edits" ? items.filter(isPutBack) : items);
  const notIn = (): readonly Item[] => (isOver() ? [] : work.records().filter((item) => !drawn.has(item.id)));
  const coming = (): readonly Item[] => comingOrder(notIn());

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
    for (const { id } of named) drawn.add(id);
    attempt(work.drawCards);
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
        count = work.paint(left, () => isHurried || breath.now() - began < SLICE_MS);
      });
    }
    for (const { id } of left.slice(0, Math.max(count, 1))) painted.add(id);
    if (count >= left.length || left.length <= 1) toCards();
  }

  function toCards(): void {
    if (isOver()) return;
    const [next] = coming();
    stage = next && paneForItem(next) === TAB.ACTIVE ? "open cards" : "done cards";
  }

  function drawSome(): void {
    const left = coming();
    if (left.length === 0) {
      end();
      return;
    }
    const began = breath.now();
    for (const { id } of left.slice(0, isHurried ? left.length : step)) drawn.add(id);
    attempt(work.drawCards);
    const took = breath.now() - began;
    if (took < QUICK_MS) step = Math.min(step * 2, MOST);
    else if (took > SLICE_MS) step = Math.max(Math.floor(step / 2), FEWEST);
    toCards();
  }

  function end(): void {
    stage = "in";
    allIn.tell();
  }

  function piece(): void {
    switch (stage) {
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
      piece();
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
      return stage === "edits" || stage === "places" || stage === "blocks" ? [] : items;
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
