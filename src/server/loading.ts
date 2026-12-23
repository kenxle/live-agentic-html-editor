/*
 * read-when: Changing what the server reads before it answers its first request, or how long that keeps other requests waiting.
 */

import { recordsInto } from "./sites/static-servers.ts";
import type { PageServerRecord, RecordsHeld } from "./sites/static-servers.ts";
import type { Sites } from "./sites/sites.ts";
import type { Reviews } from "./store/reviews.ts";

const LOAD_SLICE = 50;

export interface OldServersFound {
  readonly records: readonly PageServerRecord[];
  readonly held: RecordsHeld;
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

async function inTurns(steps: Generator<undefined, void>): Promise<void> {
  while (steps.next().done !== true) await nextTurn();
}

export async function loadEverything(options: {
  readonly dir: string;
  readonly reviews: Pick<Reviews, "loading">;
  readonly sites: Pick<Sites, "load">;
}): Promise<OldServersFound> {
  const records: PageServerRecord[] = [];
  const held: RecordsHeld = new Map();
  await inTurns(options.reviews.loading(LOAD_SLICE));
  await inTurns(recordsInto(records, options.dir, LOAD_SLICE, held));
  options.sites.load();
  await nextTurn();
  return { records, held };
}
