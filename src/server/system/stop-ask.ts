/*
 * read-when: Changing who asks the server to stop once nothing needs it, or what stop-when-quiet.json holds.
 */

import { stopWhenQuietPath, writeAtomic } from "../store/state-dir.ts";

export function askStopWhenQuiet(dir: string, nowMs: number, why: string): boolean {
  try {
    writeAtomic(stopWhenQuietPath(dir), JSON.stringify({ asked_at: new Date(nowMs).toISOString(), why }, null, 2) + "\n");
    return true;
  } catch {
    return false;
  }
}
