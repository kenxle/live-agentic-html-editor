/*
 * read-when: Comments made at another address of the page are missing.
 */

import { isJsonObject } from "../../../../contract/json-object.ts";
import { backoffFor } from "./poster.ts";
import type { Answer, Requests } from "./requests.ts";

export interface HeldRecords {
  readonly records: readonly unknown[];
  readonly others: readonly unknown[];
}

export interface RecordsReader {
  read: () => Promise<HeldRecords>;
  askIfDue: () => void;
  reads: () => number;
}

interface Owed {
  readonly promise: Promise<HeldRecords>;
  readonly pagePath: string;
}

export function parseHeldRecords(answer: Answer): HeldRecords | null {
  const body = answer.kind === "ok" && isJsonObject(answer.body) ? answer.body : {};
  const { records, others } = body;
  if (!Array.isArray(records)) return null;
  return { records, others: Array.isArray(others) ? others : [] };
}

export function createRecordsReader(options: {
  readonly review: string;
  readonly pagePath: () => string | null;
  readonly requests: Pick<Requests, "send">;
}): RecordsReader {
  let owed: Owed | null = null;
  let settle: (held: HeldRecords) => void = () => undefined;
  let asking = false;
  let tries = 0;
  let dueAt = 0;
  let reads = 0;

  async function ask({ pagePath }: Owed): Promise<void> {
    asking = true;
    const answer = await options.requests.send("records.read", { query: { review: options.review, page_path: pagePath } });
    asking = false;
    const held = parseHeldRecords(answer);
    if (held === null) {
      dueAt = Date.now() + backoffFor(tries);
      tries += 1;
      return;
    }
    owed = null;
    tries = 0;
    dueAt = 0;
    reads += 1;
    settle(held);
  }

  return {
    read: () => {
      if (owed !== null) return owed.promise;
      const pagePath = options.pagePath();
      if (pagePath === null || pagePath === "") return Promise.resolve({ records: [], others: [] });
      const promise = new Promise<HeldRecords>((resolve) => {
        settle = resolve;
      });
      owed = { promise, pagePath };
      void ask(owed);
      return promise;
    },
    askIfDue: () => {
      if (owed !== null && !asking && Date.now() >= dueAt) void ask(owed);
    },
    reads: () => reads
  };
}
