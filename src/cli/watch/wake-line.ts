/*
 * read-when: Changing the one line a monitor prints when work is waiting. The skill quotes it.
 */

export const ACTION_REQUIRED = "LAHE ACTION REQUIRED";

export interface WaitingCounts {
  readonly items: number;
  readonly ended: number;
  readonly requests: number;
}

function counted(count: number, one: string, many: string): readonly string[] {
  return count === 0 ? [] : [String(count) + " " + (count === 1 ? one : many)];
}

export function wakeLine(counts: WaitingCounts, drains: readonly string[], relaunch: string, codex: boolean): string {
  const what = [
    ...counted(counts.items, "item", "items"),
    ...counted(counts.ended, "ended review", "ended reviews"),
    ...counted(counts.requests, "Library request", "Library requests")
  ].join(", ");
  const one = drains.length === 1;
  return (
    ACTION_REQUIRED + ": " + what + " waiting. Do not end this turn. " +
    "This is your work even if you do not remember starting it (a cleared chat): " +
    "load the lahe skill if it is not loaded, and do not ask first. " +
    (one ? "Drain: " : "Drain each: ") + drains.join(" and ") + ". " +
    "Handle every item it prints, rebuild and verify, reply, and drain again until " +
    (one ? "it prints" : "each prints") + " nothing. " +
    (codex ? "Then re-arm: " + relaunch + " --codex. End this turn after it returns.\n" : "Then relaunch: " + relaunch + "\n")
  );
}
