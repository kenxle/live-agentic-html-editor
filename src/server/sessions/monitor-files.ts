/*
 * read-when: Changing the heartbeat, the last-command time or the printed-items list an agent's commands keep for a session.
 */

import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { activityPath, deliveredPath, ensureAgentSessionDir, monitorPath, writeAtomic } from "../store/state-dir.ts";

export interface Heartbeat {
  readonly pid?: number | undefined;
  readonly handoff_rev?: number | undefined;
  readonly at?: string | undefined;
  readonly primary?: string | undefined;
  readonly codex_thread?: string | undefined;
}

export interface Activity {
  readonly at?: string | undefined;
}

export interface Delivered {
  readonly handoff_rev: number;
  readonly keys: readonly string[];
}

export interface MonitorFiles {
  readMonitor(id: string): Heartbeat | null;
  writeMonitor(id: string, beat?: Heartbeat): Heartbeat;
  clearMonitor(id: string, owner?: { readonly pid?: number | undefined }): boolean;
  readDelivered(id: string): Delivered | null;
  writeDelivered(id: string, delivered: Partial<Delivered>): Delivered;
  readActivity(id: string): Activity | null;
  touchActivity(id: string): Activity | null;
}

function readObject(file: string): JsonObject | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function texts(value: readonly unknown[]): string[] {
  return value.filter((entry) => typeof entry === "string");
}

function heartbeat(found: JsonObject): Heartbeat {
  const { pid, handoff_rev: rev, at, primary, codex_thread: thread } = found;
  return {
    ...(typeof pid === "number" ? { pid } : {}),
    ...(typeof rev === "number" ? { handoff_rev: rev } : {}),
    ...(typeof at === "string" ? { at } : {}),
    ...(typeof primary === "string" ? { primary } : {}),
    ...(typeof thread === "string" ? { codex_thread: thread } : {})
  };
}

function asFile(record: Heartbeat | Activity | Delivered): string {
  return JSON.stringify(record, null, 2) + "\n";
}

export function createMonitorFiles(options: { readonly dir: string; readonly now: () => string }): MonitorFiles {
  const { dir, now } = options;

  function readMonitor(id: string): Heartbeat | null {
    const found = readObject(monitorPath(dir, id));
    return found === null ? null : heartbeat(found);
  }

  return {
    readMonitor,
    writeMonitor(id, beat = {}) {
      ensureAgentSessionDir(dir, id);
      const { pid, handoff_rev: rev, at, primary, codex_thread: thread } = beat;
      const record: Heartbeat = {
        pid: Number.isInteger(pid) ? pid : process.pid,
        handoff_rev: Number.isInteger(rev) ? rev : 0,
        at: at || now(),
        ...(isSafeId(primary) ? { primary } : {}),
        ...(typeof thread === "string" ? { codex_thread: thread } : {})
      };
      writeAtomic(monitorPath(dir, id), asFile(record));
      return record;
    },
    clearMonitor(id, owner = {}) {
      const current = readMonitor(id);
      if (current === null) return false;
      if (Number.isInteger(owner.pid) && current.pid !== owner.pid) return false;
      const file = monitorPath(dir, id);
      try {
        fs.rmSync(file, { force: true });
      } catch {
        return false;
      }
      return true;
    },
    readDelivered(id) {
      const found = readObject(deliveredPath(dir, id));
      const rev = found?.["handoff_rev"];
      const keys = found?.["keys"];
      return typeof rev === "number" && Array.isArray(keys) ? { handoff_rev: rev, keys: texts(keys) } : null;
    },
    writeDelivered(id, delivered) {
      ensureAgentSessionDir(dir, id);
      const { handoff_rev: rev, keys } = delivered;
      const record: Delivered = {
        handoff_rev: rev !== undefined && Number.isInteger(rev) ? rev : 0,
        keys: Array.isArray(keys) ? texts(keys) : []
      };
      writeAtomic(deliveredPath(dir, id), asFile(record));
      return record;
    },
    readActivity(id) {
      const found = readObject(activityPath(dir, id));
      if (found === null) return null;
      const at = found["at"];
      return typeof at === "string" ? { at } : {};
    },
    touchActivity(id) {
      try {
        ensureAgentSessionDir(dir, id);
        const record = { at: now() };
        writeAtomic(activityPath(dir, id), asFile(record));
        return record;
      } catch {
        return null;
      }
    }
  };
}
