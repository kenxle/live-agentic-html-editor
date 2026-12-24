/*
 * read-when: Writing a test of src/cli/watch/ that runs a monitor in this process.
 */

import type { Drained } from "../../../../src/cli/status/drain.ts";
import { runWatch } from "../../../../src/cli/watch/run-watch.ts";
import type { QueuedWatch, WatchSeams } from "../../../../src/cli/watch/run-watch.ts";
import { parseWatch } from "../../../../src/cli/watch/watch-args.ts";
import type { Watched } from "../../../../src/cli/watch/watch-set.ts";

const MOST_WAITS = 200;

export interface Waiting {
  readonly items?: readonly string[];
  readonly ended?: number;
  readonly requests?: number;
  readonly unread?: readonly string[];
  readonly silent?: string;
  readonly commit?: () => void;
}

export function drained(waiting: Waiting = {}): Drained {
  const some = <T>(count: number | undefined, one: T): T[] => Array.from({ length: count ?? 0 }, () => one);
  const request = {
    request: "cq_1", action: "pickup", review: "r", session: "s", kind: null, origin: null, moves_with: [], at: "",
    title: null, path: null, candidate: null, folder: null, handoff: null, note: null
  };
  return {
    reviews: 1,
    read: 1,
    items: (waiting.items ?? []).map((key) => ({ key, line: { note: "fix the footer" } })),
    ended: some(waiting.ended, { review: "r", agent_session_id: "s", ended_at: "", unanswered_kept: 0 }),
    requests: some(waiting.requests, request),
    answerer: new Map(),
    unread: (waiting.unread ?? []).map((review) => ({ review, why: "EMFILE" })),
    silent: waiting.silent ?? null,
    requestsFailed: null,
    summary: {},
    commit: waiting.commit ?? (() => undefined)
  };
}

export interface Ran {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly waits: readonly number[];
  readonly looked: readonly string[];
}

export interface WatchOptions extends Omit<WatchSeams, "drain" | "wait"> {
  readonly look?: (looks: number, one: Watched) => Waiting;
  readonly between?: (waits: number) => void | Promise<void>;
  readonly out?: (text: string) => void;
  readonly queued?: QueuedWatch;
}

export async function watch(dir: string, argv: readonly string[], options: WatchOptions = {}): Promise<Ran> {
  const { look, between, out: print, queued, ...seams } = options;
  const parsed = parseWatch(argv);
  if (parsed.state !== "ok") throw new Error("the test's own arguments are wrong");
  const out: string[] = [];
  const err: string[] = [];
  const waits: number[] = [];
  const looked: string[] = [];
  const code = await runWatch(
    parsed.args,
    dir,
    {
      out: (text) => {
        print?.(text);
        out.push(text);
      },
      err: (text) => {
        err.push(text);
      }
    },
    queued,
    {
      ...seams,
      ...(look !== undefined && {
        drain: (one: Watched) => {
          looked.push(one.id);
          return new Promise<Drained>((resolve) => {
            resolve(drained(look(looked.length, one)));
          });
        }
      }),
      wait: async (ms) => {
        waits.push(ms);
        if (waits.length > MOST_WAITS) throw new Error("still watching after " + String(MOST_WAITS) + " waits\n" + err.join(""));
        await between?.(waits.length);
      }
    }
  );
  return { code, out: out.join(""), err: err.join(""), waits, looked };
}
