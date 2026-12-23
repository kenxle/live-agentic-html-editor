/*
 * read-when: Cmd-Z inside an edit takes back too much or too little.
 */

import type { EditClock } from "./draft-clock.ts";

export const SESSION_HISTORY_MAX = 100;
export const SESSION_HISTORY_MAX_CHARS = 4000000;
export const TYPING_BURST_IDLE_MS = 1000;

export interface StepBlock {
  readonly tag: string;
  readonly html: string;
  readonly moved: string | null;
}
export interface Step<Caret> {
  readonly anchor: StepBlock | null;
  readonly blocks: readonly StepBlock[];
  readonly caret: Caret | null;
}
export interface StepHistory {
  change: () => void;
  key: () => void;
  endBurst: () => void;
  undo: () => boolean;
  redo: () => boolean;
  report: () => { readonly undo: number; readonly redo: number; readonly chars: number };
}

function stringsOf({ anchor, blocks }: Step<unknown>): readonly string[] {
  return [...(anchor ? [anchor] : []), ...blocks].map(({ html }) => html);
}

export function createStepHistory<Caret>(options: {
  readonly clock: EditClock;
  readonly take: () => Step<Caret>;
  readonly put: (step: Step<Caret>) => void;
}): StepHistory {
  const { clock, take, put } = options;
  const undoable: Step<Caret>[] = [];
  const redoable: Step<Caret>[] = [];
  const holders = new Map<string, number>();
  let chars = 0;
  let burst: number | null = null;

  const hold = (step: Step<Caret>): void => {
    for (const html of stringsOf(step)) {
      const held = holders.get(html) ?? 0;
      if (held === 0) chars += html.length;
      holders.set(html, held + 1);
    }
  };
  const letGo = (step: Step<Caret> | undefined): void => {
    for (const html of step ? stringsOf(step) : []) {
      const held = holders.get(html) ?? 0;
      if (held > 1) {
        holders.set(html, held - 1);
        continue;
      }
      holders.delete(html);
      chars -= html.length;
    }
  };

  const endBurst = (): void => {
    if (burst !== null) clock.clearTimeout(burst);
    burst = null;
  };

  const add = (): void => {
    const step = take();
    hold(step);
    undoable.push(step);
    for (const undone of redoable.splice(0)) letGo(undone);
    while (undoable.length > 1 && (undoable.length > SESSION_HISTORY_MAX || chars > SESSION_HISTORY_MAX_CHARS)) {
      letGo(undoable.shift());
    }
  };

  const walk = (from: Step<Caret>[], to: Step<Caret>[]): boolean => {
    endBurst();
    const target = from.pop();
    if (!target) return false;
    const now = take();
    hold(now);
    to.push(now);
    letGo(target);
    put(target);
    return true;
  };

  return {
    change: () => {
      endBurst();
      add();
    },
    key: () => {
      if (burst === null) add();
      else clock.clearTimeout(burst);
      burst = clock.setTimeout(() => {
        burst = null;
      }, TYPING_BURST_IDLE_MS);
    },
    endBurst,
    undo: () => walk(undoable, redoable),
    redo: () => walk(redoable, undoable),
    report: () => ({ undo: undoable.length, redo: redoable.length, chars })
  };
}
