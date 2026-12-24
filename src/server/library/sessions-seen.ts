/*
 * read-when: Changing which agent the Library says is on a session, or what it reads of a session's folder.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AGENT_LIVENESS, MONITOR } from "../../contract/agent-liveness.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import type { AwayAgent, WatchingAgent } from "../../contract/library-list.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import { LEGACY_ID, SCHEMA } from "../sessions/agent-sessions.ts";
import { HANDED_OVER_FILE, handedOverFrom, handedOverWithin } from "../sessions/handed-over.ts";
import type { HandedOver } from "../sessions/handed-over.ts";
import { handoffRev, livenessFrom, pidAlive as isAlive } from "../sessions/liveness.ts";
import type { Activity, Heartbeat } from "../sessions/monitor-files.ts";
import { cleanName, NAME_SOURCE_PAGE } from "../sessions/session-names.ts";
import { findOwnJson, isMissing } from "../store/found-file.ts";
import type { Found } from "../store/found-file.ts";
import { agentSessionDir, agentSessionsRoot } from "../store/state-dir.ts";
import type { SessionNow } from "./listed-parts.ts";

export const CLOSED_A_LOOK = 100;

export type AgentOnSession =
  | { readonly state: "none" }
  | { readonly state: "watching"; readonly agent: WatchingAgent }
  | { readonly state: "away"; readonly agent: AwayAgent };

export interface SessionFacts {
  readonly state: "ok" | "bad" | "missing";
  readonly closed: boolean;
  readonly name: string | null;
  readonly nameFromPage: boolean;
}

export interface SeenNow extends SessionNow {
  readonly unknown: boolean;
}

export interface SessionsSeen {
  ids(): readonly string[] | null;
  failed(): boolean;
  look(ids: Iterable<string>): void;
  again(id: string): void;
  factsOf(id: string): SessionFacts;
  agentOn(id: string, nowMs: number): AgentOnSession;
  sessionAt(id: string, nowMs: number): SeenNow;
  keyOf(id: string): string;
}

export interface SessionsSeenOptions {
  readonly dir: string;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly folderMoved?: ((id: string) => void) | undefined;
}

interface SessionRecord {
  readonly facts: SessionFacts;
  readonly rev: number;
  readonly startedAt: string | null;
  readonly unknown: boolean;
}

interface Snapshot {
  readonly key: string;
  readonly settled: boolean;
  readonly session: SessionRecord;
  readonly monitor: Heartbeat | null;
  readonly activity: Activity | null;
  readonly handedOver: HandedOver | null;
}

interface Presence {
  readonly known: boolean;
  readonly presence: (typeof AGENT_LIVENESS.PRESENCE)[keyof typeof AGENT_LIVENESS.PRESENCE];
  readonly lastActive: string | null;
  readonly beat: Heartbeat | null;
}

const SETTLE_MS = 2000;
const ACTIVITY_FILE = MONITOR.ACTIVITY_FILE;

function plain(state: SessionFacts["state"], unknown = false): SessionRecord {
  return { facts: { state, closed: false, name: null, nameFromPage: false }, rev: 0, startedAt: null, unknown };
}

const LEGACY_RECORD = plain("ok");
const UNHEARD: Presence = { known: false, presence: AGENT_LIVENESS.PRESENCE.AWAY, lastActive: null, beat: null };

function recordOf(id: string, value: JsonObject): SessionRecord {
  if (value["schema"] !== SCHEMA || value["id"] !== id) return plain("bad");
  const name = cleanName(value["name"]);
  const at = value["created_at"];
  return {
    facts: {
      state: "ok",
      closed: Boolean(value["closed_at"]),
      name,
      nameFromPage: name !== null && value["name_source"] === NAME_SOURCE_PAGE
    },
    rev: handoffRev(value),
    startedAt: typeof at === "string" ? at : null,
    unknown: false
  };
}

function heartbeat(value: JsonObject): Heartbeat {
  const { pid, handoff_rev: rev, at, primary } = value;
  return {
    ...(typeof pid === "number" ? { pid } : {}),
    ...(typeof rev === "number" ? { handoff_rev: rev } : {}),
    ...(typeof at === "string" ? { at } : {}),
    ...(typeof primary === "string" ? { primary } : {})
  };
}

function activityOf(value: JsonObject): Activity {
  const at = value["at"];
  return typeof at === "string" ? { at } : {};
}

function later(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

export function createSessionsSeen(options: SessionsSeenOptions): SessionsSeen {
  const { dir } = options;
  const alive = options.pidAlive ?? isAlive;
  const snaps = new Map<string, Snapshot>();
  let listed: readonly string[] | null = null;
  let listFailed = false;
  let closedAt = 0;

  const folders = new Map<string, string>();

  function folderStat(id: string): { readonly folder: string | null; readonly stat: fs.Stats | null; readonly refused: boolean } {
    try {
      const folder = folders.get(id) ?? agentSessionDir(dir, id);
      folders.set(id, folder);
      const stat = fs.lstatSync(folder);
      return { folder, stat, refused: stat.isSymbolicLink() };
    } catch (error) {
      const coded = error instanceof Error && "code" in error;
      return { folder: null, stat: null, refused: !coded && !isMissing(error) };
    }
  }

  function keyFrom(stat: fs.Stats | null): string {
    return stat !== null && stat.isDirectory() ? String(stat.mtimeMs) + ":" + String(stat.size) + ":" + String(stat.ino) : "-";
  }

  function read(id: string): Snapshot {
    const { folder, stat, refused } = folderStat(id);
    const key = keyFrom(stat);
    const held = snaps.get(id);
    if (held !== undefined && held.key === key && held.settled) return held;
    if (held !== undefined && held.key !== key) options.folderMoved?.(id);
    const lookedMs = Date.now();
    let missed = false;
    const at = folder ?? path.join(agentSessionsRoot(dir), id);

    function file<T>(name: string, shape: (value: JsonObject) => T, none: T, damaged: T, kept: T): T {
      const found: Found<JsonObject> = refused ? { state: "damaged" } : findOwnJson(path.join(at, name));
      switch (found.state) {
        case "read":
          return shape(found.value);
        case "none":
          return none;
        case "damaged":
          return damaged;
        case "unreadable":
          missed = true;
          return kept;
      }
    }

    const session = file(
      "session.json",
      (value) => recordOf(id, value),
      plain("missing"),
      plain("bad"),
      held?.session ?? plain("missing", true)
    );
    const monitor = file<Heartbeat | null>(MONITOR.HEARTBEAT_FILE, heartbeat, null, null, held?.monitor ?? null);
    const activity = file<Activity | null>(ACTIVITY_FILE, activityOf, null, null, held?.activity ?? null);
    const handedOver = file(HANDED_OVER_FILE, handedOverFrom, null, null, held?.handedOver ?? null);
    const next: Snapshot = {
      key,
      settled: stat !== null && lookedMs - stat.mtimeMs > SETTLE_MS && !missed,
      session,
      monitor,
      activity,
      handedOver
    };
    snaps.set(id, next);
    return next;
  }

  function onDisk(id: string): boolean {
    return id !== LEGACY_ID && isSafeId(id);
  }

  function snapOf(id: string): Snapshot {
    return snaps.get(id) ?? read(id);
  }

  function factsOf(id: string): SessionFacts {
    if (id === LEGACY_ID) return LEGACY_RECORD.facts;
    return isSafeId(id) ? snapOf(id).session.facts : plain("bad").facts;
  }

  function presenceOf(id: string, nowMs: number): Presence {
    if (!onDisk(id)) return UNHEARD;
    const { session, monitor, activity, handedOver } = snapOf(id);
    const given = handedOverWithin(handedOver, session.rev, nowMs, AGENT_LIVENESS.RECENT_COMMAND_MS) ? handedOver : null;
    if (monitor === null && activity === null && given === null) return UNHEARD;
    const liveness = livenessFrom({
      session: { handoff_rev: session.rev },
      monitor,
      activity,
      handedOver: given,
      listening: null,
      nowMs,
      pidAlive: alive,
      bootedAtMs: nowMs - os.uptime() * 1000
    });
    const spoke = later(timeOrNull(liveness.monitor_at), timeOrNull(liveness.activity_at));
    const newest = later(spoke, given?.at ?? null);
    return {
      known: true,
      presence: liveness.presence ?? AGENT_LIVENESS.PRESENCE.AWAY,
      lastActive: newest === null ? null : new Date(Date.parse(newest)).toISOString(),
      beat: monitor
    };
  }

  function timeOrNull(value: string | null): string | null {
    return value === null || Number.isNaN(Date.parse(value)) ? null : value;
  }

  function primaryOf(beat: Heartbeat | null | undefined): string | null {
    const primary = beat?.primary;
    return primary !== undefined && isSafeId(primary) ? primary : null;
  }

  function on(who: string, presence: Presence["presence"], lastActive: string | null): AgentOnSession {
    const name = factsOf(who).name;
    return presence === AGENT_LIVENESS.PRESENCE.AWAY
      ? { state: "away", agent: { session: who, name, last_active: lastActive } }
      : { state: "watching", agent: { session: who, name, state: presence, last_active: lastActive } };
  }

  function agentOn(id: string, nowMs: number): AgentOnSession {
    const own = presenceOf(id, nowMs);
    if (!own.known) return { state: "none" };
    const who = primaryOf(own.beat) ?? id;
    if (own.presence !== AGENT_LIVENESS.PRESENCE.AWAY) return on(who, own.presence, own.lastActive);
    if (who === id || own.beat === null || own.beat.handoff_rev !== snapOf(id).session.rev) {
      return on(who, own.presence, own.lastActive);
    }
    const other = presenceOf(who, nowMs);
    if (other.presence !== AGENT_LIVENESS.PRESENCE.AWAY) return on(who, other.presence, other.lastActive);
    return on(who, own.presence, later(own.lastActive, other.lastActive));
  }

  function sessionAt(id: string, nowMs: number): SeenNow {
    const snap = onDisk(id) ? read(id) : null;
    const primary = primaryOf(snap?.monitor);
    if (primary !== null && primary !== id && onDisk(primary)) read(primary);
    const record = snap?.session ?? (id === LEGACY_ID ? LEGACY_RECORD : plain("bad"));
    const open = record.facts.state === "ok" && !record.facts.closed;
    const agent = open ? agentOn(id, nowMs) : null;
    const watching = agent?.state === "watching" ? agent.agent : null;
    const stands = snap?.monitor?.primary;
    return {
      id,
      closed: !open,
      name: record.facts.name,
      started_at: record.startedAt,
      watching,
      unknown: record.unknown,
      key: snap?.key ?? "-",
      settled: (snap?.settled ?? false) && watching === null && !(stands !== undefined && stands !== id)
    };
  }

  function look(ids: Iterable<string>): void {
    const closed: string[] = [];
    const looked = new Set<string>();
    const one = (id: string): void => {
      if (looked.has(id)) return;
      looked.add(id);
      const primary = primaryOf(read(id).monitor);
      if (primary !== null && onDisk(primary)) one(primary);
    };
    for (const id of new Set(ids)) {
      if (!onDisk(id)) continue;
      const held = snaps.get(id);
      if (held === undefined || !held.session.facts.closed) one(id);
      else closed.push(id);
    }
    for (let i = 0; i < Math.min(CLOSED_A_LOOK, closed.length); i += 1) {
      const id = closed[closedAt % closed.length];
      closedAt = (closedAt + 1) % closed.length;
      if (id !== undefined) one(id);
    }
  }

  function ids(): readonly string[] | null {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(agentSessionsRoot(dir), { withFileTypes: true });
    } catch (error) {
      if (!isMissing(error)) {
        listFailed = true;
        return listed;
      }
      entries = [];
    }
    listFailed = false;
    listed = entries
      .filter((entry) => entry.isDirectory() && isSafeId(entry.name) && entry.name !== LEGACY_ID)
      .map((entry) => entry.name)
      .sort();
    return listed;
  }

  return {
    ids,
    failed: () => listFailed,
    look,
    again: (id) => {
      if (onDisk(id)) read(id);
    },
    factsOf,
    agentOn,
    sessionAt,
    keyOf: (id) => keyFrom(onDisk(id) ? folderStat(id).stat : null)
  };
}
