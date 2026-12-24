/*
 * read-when: Changing how a command makes sure that it hands a token or the CLI secret to this state folder's server only.
 */

import type { Health } from "../../server/system/health-probe.ts";
import { ask, LIMITS, pause } from "./ask-server.ts";
import type { Asked, Question } from "./ask-server.ts";
import { isOnRecord, lookOnce } from "./find-server.ts";

const LOOK_EVERY_MS = 100;

export const UNPROVED = "it did not identify itself as this state folder's helper";

async function proveOurs(dir: string, port: number): Promise<Asked | null> {
  const began = Date.now();
  let waitMs = LIMITS.identifyMs;
  for (;;) {
    const seen = await lookOnce(dir, port);
    if (seen.state === "none") return { state: "nobody" };
    if (seen.state === "ours" && isOnRecord(dir, port, seen.health)) return null;
    if (seen.state === "starting") waitMs = Math.max(waitMs, LIMITS.startingMs);
    if (Date.now() - began >= waitMs) return { state: "silent", why: UNPROVED };
    await pause(LOOK_EVERY_MS);
  }
}

export function askOurs(question: Omit<Question, "proof">, justSeen: Health | null = null): Promise<Asked> {
  const { dir, port } = question;
  let seen = justSeen;
  return ask({
    ...question,
    proof: () => {
      const isProved = seen !== null && isOnRecord(dir, port, seen);
      seen = null;
      return isProved ? Promise.resolve(null) : proveOurs(dir, port);
    }
  });
}
