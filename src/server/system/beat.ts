/*
 * read-when: Adding work to the server's 15-second timer, or when one of its jobs stopped running.
 */

import { createNoteOnce } from "../store/server-log.ts";
import type { ServerLog } from "../store/server-log.ts";

const FURTHER = "further failures on the 15-second beat are not logged until the helper restarts";

export interface BeatStep {
  readonly failed: string;
  readonly run: () => unknown;
}

export interface Beat {
  start(): void;
  tick(): Promise<void>;
  stop(): void;
}

export type Schedule = (run: () => Promise<void>, everyMs: number) => unknown;

export interface BeatOptions {
  readonly steps: readonly BeatStep[];
  readonly log: ServerLog;
  readonly everyMs: number;
  readonly schedule?: Schedule | undefined;
}

export function createBeat(options: BeatOptions): Beat {
  const failures = createNoteOnce(options.log, FURTHER);
  let running: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;

  async function runStep(step: BeatStep): Promise<void> {
    try {
      await step.run();
    } catch (error) {
      const line = step.failed + ": " + (error instanceof Error ? error.message : String(error));
      failures.say(line, line);
    }
  }

  function isStopped(): boolean {
    return stopped;
  }

  async function runAll(): Promise<void> {
    for (const step of options.steps) {
      if (isStopped()) return;
      await runStep(step);
    }
  }

  function tick(): Promise<void> {
    if (running !== null) return Promise.resolve();
    running = runAll().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    start() {
      if (options.schedule !== undefined) {
        options.schedule(tick, options.everyMs);
        return;
      }
      timer ??= setInterval(() => {
        void tick();
      }, options.everyMs).unref();
    },
    tick,
    stop() {
      stopped = true;
      if (timer !== null) clearInterval(timer);
      timer = null;
    }
  };
}
