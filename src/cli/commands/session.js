/*
 * read-when: Changing how lahe session opens and closes an agent's workstream, or when the helper stays up or stops at the wrong time.
 */

import { ensureServer } from "../server/ensure-server.ts";
import { stopServer } from "../server/stop-server.ts";
import { parseSession } from "../session/session-args.ts";
import { sessionRows } from "../session/session-rows.ts";

export * from "./session.ts";
export { ACTIONS } from "../session/session-args.ts";
export { rowLine as listLine, watcherText } from "../session/session-rows.ts";

// What the tests written for the CommonJS command read. The finishing slice
// sends them to the modules in src/cli/session/ and src/cli/server/.

export async function stopVerifiedHelper(dir, why, session) {
  const stopped = await stopServer(dir, why || "it gave no reason", session);
  if (stopped.state === "not-ours") throw new Error("refusing to stop an unverified pid from service.json");
  if (stopped.state === "silent") throw new Error("the helper did not answer (" + stopped.why + "), so it was not stopped");
  if (stopped.state === "failed") throw new Error(stopped.why);
  return stopped.state === "stopped";
}

export async function startHelper(dir, port, options) {
  const ensured = await ensureServer(dir, port, options);
  if (ensured.state === "failed") throw new Error(ensured.why);
  return {
    started: ensured.change === "started" || ensured.change === "replaced",
    stale: ensured.change === "kept" || (ensured.change === "replaced" && ensured.why === "older-code"),
    keptForReviewer: ensured.change === "kept" ? ensured.sentence : null
  };
}

export function parse(argv) {
  const parsed = parseSession(argv || []);
  if (parsed.state === "bad") return { error: parsed.message };
  if (parsed.state === "help") return { help: true };
  const args = Object.assign({ id: null, port: null, json: false }, parsed.args);
  if (args.action === "name-from-review") return Object.assign(args, { action: "name", fromReview: args.review });
  return args;
}

export function collect(input) {
  return sessionRows({ dir: input.dir, nowMs: typeof input.nowMs === "number" ? input.nowMs : Date.now() });
}
