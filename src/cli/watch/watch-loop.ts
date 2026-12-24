/*
 * read-when: Changing when a monitor looks for work, what it does when it finds some, or why it ended.
 */

import { CLI_EXIT, drainCommand, monitorCommand } from "../../contract/agent-commands.ts";
import { whyOf } from "../../server/store/found-file.ts";
import { flagFor, reviewsRoot } from "../../server/store/state-dir.ts";
import { createPatience } from "../server/ask-server.ts";
import type { Patience } from "../server/ask-server.ts";
import type { Streams } from "../server/command.ts";
import { unreadLine } from "../status/drain.ts";
import type { Drained } from "../status/drain.ts";
import type { ToldItems } from "./told-items.ts";
import { wakeLine } from "./wake-line.ts";
import type { Dropped, Ending, Rival, WatchSet, Watched } from "./watch-set.ts";

export type HandOver = (line: string, watched: readonly Watched[]) => Promise<boolean>;
export type More = () => readonly Watched[] | "replaced";

export interface WatchLoopOptions {
  readonly dir: string;
  readonly set: WatchSet;
  readonly told: ToldItems;
  readonly intervalMs: number;
  readonly drain: (one: Watched, patience: Patience) => Promise<Drained>;
  readonly handOver: HandOver;
  readonly queued: boolean;
  readonly more?: More | undefined;
  readonly wait: (ms: number) => Promise<void>;
  readonly sayOnce: (text: string, about?: string) => void;
  readonly streams: Streams;
}

interface Look {
  readonly one: Watched;
  readonly drained: Drained;
}

const DROPPED_BECAUSE: Readonly<Record<Ending, string>> = {
  closed: "is closed",
  taken_over: "was taken over",
  gone: "is gone from the state directory"
};

export const GOES_ON = ". Still watching; this is said once.\n";

export function droppedLine(gone: Dropped, watched: readonly Watched[]): string {
  return (
    "lahe monitor: agent session " + gone.one.id + " " + DROPPED_BECAUSE[gone.why] +
    "; no longer watching it; still watching " + watched.map((one) => one.id).join(", ") + "\n"
  );
}

export function endWith(last: Dropped, streams: Streams): number {
  const session = "lahe monitor: agent session " + last.one.id;
  switch (last.why) {
    case "closed":
      streams.err(session + " is closed; monitoring has ended; do not relaunch this monitor\n");
      return CLI_EXIT.SESSION_CLOSED;
    case "taken_over":
      streams.err(session + " was taken over; this older monitor has ended; do not relaunch it\n");
      return CLI_EXIT.SESSION_TAKEN_OVER;
    case "gone":
      streams.err(session + " is gone from the state directory\n");
      return CLI_EXIT.SESSION_CLOSED;
  }
}

export function endFor(rival: Rival, streams: Streams): number {
  streams.err(
    "lahe monitor: agent session " + rival.one.id + " already has a live monitor (pid " + String(rival.pid) +
      "). Two monitors deliver the same work twice. Use that one, or stop it first.\n"
  );
  return CLI_EXIT.BAD_USAGE;
}

export async function watchLoop(options: WatchLoopOptions): Promise<number> {
  const { dir, set, told, streams, sayOnce, queued } = options;
  const flagDir = flagFor(dir);

  function goingOn(error: unknown): void {
    sayOnce("lahe monitor: " + whyOf(error) + GOES_ON);
  }

  function addMore(): boolean {
    try {
      const more = options.more?.() ?? [];
      if (more === "replaced") return false;
      set.add(more);
    } catch (error) {
      goingOn(error);
    }
    return true;
  }

  function settle(): number | ReadonlySet<string> {
    const left = set.prune();
    if (left.state === "over") {
      addMore();
      if (set.all().length === 0) return endWith(left.last, streams);
      streams.err(droppedLine(left.last, set.all()));
      return new Set(set.all().map((one) => one.id));
    }
    for (const gone of left.dropped) streams.err(droppedLine(gone, set.all()));
    for (const unsure of left.unsure) goingOn(unsure.why);
    return new Set(left.unsure.map(({ one }) => one.id));
  }

  function sayWhatWasNotRead(drained: Drained): void {
    if (drained.silent !== null) sayOnce("lahe monitor: " + drained.silent + " Still watching; this is said once.\n", "silent");
    if (drained.requestsFailed !== null) {
      sayOnce("lahe status: could not read the Library's requests: " + drained.requestsFailed + "\n");
    }
    for (const one of drained.unread) sayOnce(unreadLine(one));
    if (drained.reviews > 0 && drained.read + drained.unread.length + drained.requests.length === 0) {
      sayOnce("lahe status: nothing readable in " + reviewsRoot(dir) + "\n");
    }
  }

  async function lookAt(sessions: readonly Watched[]): Promise<readonly Look[]> {
    const patience = createPatience();
    const looks: Look[] = [];
    for (const one of sessions) {
      try {
        const drained = await options.drain(one, patience);
        sayWhatWasNotRead(drained);
        looks.push({ one, drained });
      } catch (error) {
        goingOn(error);
      }
    }
    return looks;
  }

  function withNews(looks: readonly Look[], unsure: ReadonlySet<string>): readonly Look[] {
    return looks.filter(({ one, drained }) => {
      if (unsure.has(one.id) || !set.all().includes(one)) return false;
      try {
        return told.hasNews(one, drained);
      } catch (error) {
        goingOn(error);
        return false;
      }
    });
  }

  function lineFor(work: readonly Look[]): string {
    const total = (count: (drained: Drained) => number): number => work.reduce((sum, { drained }) => sum + count(drained), 0);
    const guard = ({ handoffRev }: Watched): string => (queued ? " --handoff-rev " + String(handoffRev) : "");
    return wakeLine(
      {
        items: total((drained) => drained.items.length),
        ended: total((drained) => drained.ended.length),
        requests: total((drained) => drained.requests.length)
      },
      work.map(({ one }) => drainCommand(one.id, flagDir) + guard(one)),
      monitorCommand(
        set.all().map((one) => one.id),
        flagDir,
        queued ? Object.fromEntries(set.all().map((one) => [one.id, one.handoffRev])) : null
      ),
      queued
    );
  }

  function mark(work: readonly Look[]): void {
    for (const { one, drained } of work) {
      for (const write of [() => { told.record(one, drained); }, () => { drained.commit(); }]) {
        try {
          write();
        } catch (error) {
          streams.err("lahe monitor: " + whyOf(error) + "\n");
        }
      }
    }
    set.handOver();
  }

  for (;;) {
    if (!addMore()) {
      streams.err("lahe monitor: this Codex watcher was replaced\n");
      return CLI_EXIT.BAD_USAGE;
    }
    const early = settle();
    if (typeof early === "number") return early;
    const { rival } = set.beat();
    if (rival !== null) return endFor(rival, streams);

    const looks = await lookAt(set.all().filter((one) => !early.has(one.id)));

    const late = settle();
    if (typeof late === "number") return late;
    const work = withNews(looks, late);
    if (work.length > 0) {
      const other = set.duplicate();
      if (other !== null) return endFor(other, streams);
      if (await options.handOver(lineFor(work), set.all())) {
        mark(work);
        return CLI_EXIT.OK;
      }
    }
    await options.wait(options.intervalMs);
  }
}
