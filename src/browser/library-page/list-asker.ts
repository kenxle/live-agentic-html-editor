/*
 * read-when: Changing how often the Library asks for its list, or what happens when a request fails or overlaps an action.
 */

import type { ListAnswer } from "./server-client.ts";

export type Verdict = "go-on" | "stop" | "again";

export interface ListAskerParts {
  readonly stamp: () => string | null;
  readonly ask: (since: string | null) => Promise<ListAnswer>;
  readonly take: (answer: ListAnswer, listNumber: number) => Promise<Verdict>;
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

  function ask(since: string | null): Promise<ListAnswer> {
    asked += 1;
    return parts.ask(since);
  }

  async function round(since: string | null): Promise<Verdict> {
    let answer = await ask(since);
    if (!answer.ok && answer.reason === "no-answer") answer = await ask(since);
    try {
      return await parts.take(answer, asked);
    } catch (error) {
      console.error(error);
      return "go-on";
    }
  }

  async function run(waiting: readonly Done[]): Promise<void> {
    out = true;
    let verdict = await round(parts.stamp());
    if (verdict === "again") verdict = await round(null);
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
