/*
 * read-when: Changing whether the server stays up when the last agent session closes.
 */

import { CATALOG } from "../../contract/library.ts";
import { findReady } from "../../server/store/ready-reading.ts";
import { LIVE_WINDOW_MS, readLiveHolders } from "../../server/store/window-table.ts";
import { installedFor } from "../../server/system/install-record.ts";
import { askStopWhenQuiet } from "../../server/system/stop-ask.ts";
import { findServer } from "./find-server.ts";
import { stopServer } from "./stop-server.ts";

export type LastClose =
  | { readonly server: "stopped" | "was-not-running" }
  | { readonly server: "left-running"; readonly why: string }
  | { readonly server: "failed"; readonly why: string };

const ALWAYS: LastClose = { server: "left-running", why: ": it is always on" };

function unanswered(why: string): string {
  return "it did not answer (" + why + "), so it was not stopped";
}

export async function closeLastSession(dir: string, session: string, nowMs: number, because: string): Promise<LastClose> {
  const leave = (why: string, joined = ": "): LastClose => {
    askStopWhenQuiet(dir, nowMs, why);
    return { server: "left-running", why: joined + why };
  };
  const record = findReady(dir);
  if (record.state === "damaged" || record.state === "unreadable") askStopWhenQuiet(dir, nowMs, "service.json could not be read");
  if (record.state === "read") {
    const ready = record.value;
    if (installedFor(dir, ready.port) !== null) return ALWAYS;
    const found = await findServer(dir, ready.port);
    if (found.state === "silent" || found.state === "starting") return leave(unanswered(found.why));
    if (found.state === "ours") {
      if (found.health.always_on === true) return ALWAYS;
      const seen = typeof found.health.catalog_seen_at === "string" ? Date.parse(found.health.catalog_seen_at) : Number.NaN;
      if (nowMs - seen < CATALOG.LIBRARY_SEEN_MS) {
        return leave("the Library page polled it " + String(Math.max(0, Math.round((nowMs - seen) / 1000))) + "s ago");
      }
    }
  }
  if (readLiveHolders(dir, LIVE_WINDOW_MS, nowMs).length > 0) return leave("for an open review page", " ");
  const stopped = await stopServer(dir, because, session);
  switch (stopped.state) {
    case "stopped":
      return { server: "stopped" };
    case "none":
      return { server: "was-not-running" };
    case "silent":
      return leave(unanswered(stopped.why));
    case "not-ours":
      return { server: "failed", why: "refusing to stop an unverified pid from service.json" };
    case "failed":
      return { server: "failed", why: stopped.why };
  }
}
