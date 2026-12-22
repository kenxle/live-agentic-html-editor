/*
 * read-when: Changing how often the Library asks for its list, or what happens when a request fails or overlaps an action.
 */

import type { ListAnswer } from "./helper-client.ts";

export interface ListAskerParts {
  readonly ask: () => Promise<ListAnswer>;
  readonly take: (answer: ListAnswer, listNumber: number) => Promise<"go-on" | "stop">;
  readonly later: (run: () => void) => () => void;
}

export interface ListAsker {
  readonly refresh: () => Promise<void>;
  readonly nextNumber: () => number;
}

type Done = () => void;

export function createListAsker(parts: ListAskerParts): ListAsker {
  let asked = 0;
  let out = false;
  let stopped = false;
  let queued: Done[] = [];
  let cancel: (() => void) | null = null;

  function ask(): Promise<ListAnswer> {
    asked += 1;
    return parts.ask();
  }

  async function run(waiting: readonly Done[]): Promise<void> {
    out = true;
    let answer = await ask();
    if (!answer.ok && answer.reason === "no-answer") answer = await ask();
    let verdict: "go-on" | "stop" = "go-on";
    try {
      verdict = await parts.take(answer, asked);
    } catch (error) {
      console.error(error);
    }
    out = false;
    for (const done of waiting) done();
    const next = queued;
    queued = [];
    if (verdict === "stop") {
      stopped = true;
      for (const done of next) done();
    } else if (next.length > 0) {
      void run(next);
    } else {
      cancel = parts.later(() => {
        cancel = null;
        void run([]);
      });
    }
  }

  return {
    refresh: () => {
      if (stopped) return Promise.resolve();
      return new Promise((done) => {
        if (out) {
          queued.push(done);
          return;
        }
        cancel?.();
        cancel = null;
        void run([done]);
      });
    },
    nextNumber: () => asked + 1
  };
}
