/*
 * read-when: Changing how a request's body is read, how large one may be, or what a caller hears when it is too large.
 */

import type { IncomingMessage } from "node:http";

export const BODY_MAX_BYTES: number = 8 * 1024 * 1024;
export const SUMMARY_BODY_MAX_BYTES: number = 4 * 1024;

export type ReadBody =
  | { readonly state: "read"; readonly bytes: Buffer }
  | { readonly state: "too-large" }
  | { readonly state: "broken"; readonly why: string };

export interface Bodies {
  begin(req: IncomingMessage, limit: number): void;
  of(req: IncomingMessage, limit: number): Promise<ReadBody>;
  begun(): number;
}

const CLOSED_EARLY = "the connection closed before the body was read";

function read(req: IncomingMessage, limit: number): Promise<ReadBody> {
  if (req.destroyed) return Promise.resolve({ state: "broken", why: CLOSED_EARLY });
  return new Promise((resolve) => {
    let chunks: Buffer[] = [];
    let size = 0;
    if (Number(req.headers["content-length"]) > limit) resolve({ state: "too-large" });
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= limit) {
        chunks.push(chunk);
        return;
      }
      chunks = [];
      resolve({ state: "too-large" });
      if (size > limit + BODY_MAX_BYTES) req.destroy();
    });
    req.once("end", () => {
      resolve({ state: "read", bytes: Buffer.concat(chunks) });
    });
    req.once("error", (error) => {
      resolve({ state: "broken", why: error.message });
    });
    req.once("close", () => {
      resolve({ state: "broken", why: CLOSED_EARLY });
    });
  });
}

export function createBodies(): Bodies {
  const reading = new WeakMap<IncomingMessage, Promise<ReadBody>>();
  let begun = 0;

  function begin(req: IncomingMessage, limit: number): Promise<ReadBody> {
    const before = reading.get(req);
    if (before !== undefined) return before;
    begun += 1;
    const body = read(req, limit);
    reading.set(req, body);
    return body;
  }

  return {
    begin(req, limit) {
      void begin(req, limit);
    },
    of: begin,
    begun: () => begun
  };
}
