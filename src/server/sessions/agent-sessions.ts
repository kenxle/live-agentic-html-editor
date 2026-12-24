/*
 * read-when: Changing how agent sessions own reviews and hand them off, or when a review belongs to the wrong session.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { WAKE } from "../../contract/agent-commands.ts";
import { isJsonObject } from "../../contract/json-object.ts";
import { CATALOG } from "../../contract/library.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import {
  agentSessionPath,
  agentSessionsRoot,
  appendLine,
  ensureAgentSessionDir,
  flagFor,
  wakeLogPath,
  writeAtomic
} from "../store/state-dir.ts";
import { readHandedOver } from "./handed-over.ts";
import type { HandedOver } from "./handed-over.ts";
import { handoffRev, livenessFrom } from "./liveness.ts";
import type { Liveness, LivenessInput } from "./liveness.ts";
import { createMonitorFiles } from "./monitor-files.ts";
import type { MonitorFiles } from "./monitor-files.ts";
import { cleanName, NAME_SOURCE_PAGE } from "./session-names.ts";
import type { Named } from "./session-names.ts";
import { createWakeFeed } from "./wake-feed.ts";
import type { WakeFeed } from "./wake-feed.ts";
import { createWatchers } from "./watchers.ts";
import type { WatchAnswer, Watchers } from "./watchers.ts";

export const SCHEMA = 1;
export const LEGACY_ID = "legacy";

const HANDOFFS_FILE = "handoffs.log";

export interface AgentSession extends Named {
  readonly schema: 1;
  readonly id: string;
  readonly created_at: string | null;
  readonly closed_at: string | null;
  readonly handoff_rev?: number | undefined;
  readonly created_by?: "library" | undefined;
  readonly taken_over_at?: string | undefined;
  readonly synthetic?: undefined;
}

export interface LegacySession extends Named {
  readonly schema: 1;
  readonly id: "legacy";
  readonly created_at: null;
  readonly closed_at: null;
  readonly handoff_rev?: undefined;
  readonly synthetic: true;
}

export type SessionRead = AgentSession | LegacySession;

export interface NewSession {
  readonly id?: string | null | undefined;
  readonly name?: string | null | undefined;
  readonly created_by?: string | undefined;
}

export type WorkWaiting = Pick<
  LivenessInput,
  "unanswered" | "oldestUnansweredAt" | "oldestUnansweredItem" | "lastReplyAt" | "listening" | "nowMs"
>;

export interface SessionStore extends MonitorFiles {
  readonly wake: WakeFeed;
  create(input?: NewSession): AgentSession;
  read(id: string): SessionRead | null;
  list(): AgentSession[];
  openSessions(): AgentSession[];
  requireOpen(id: string): AgentSession;
  close(id: string): AgentSession;
  reopen(id: string): AgentSession;
  takeover(id: string, options?: { readonly name?: string | null | undefined }): AgentSession;
  setName(id: string, name: string | null, options?: { readonly source?: string | undefined }): AgentSession;
  handoffRev(session: SessionRead | null): number;
  readHandedOver(id: string): HandedOver | null;
  watchingFeed(id: string): WatchAnswer;
  warmWatching(ids: readonly string[]): Promise<WatchAnswer[]>;
  liveness(id: string, work?: WorkWaiting): Liveness;
}

export interface FeedProbe {
  listening(file: string): WatchAnswer;
  refresh?(file: string): Promise<WatchAnswer>;
}

export interface StoreOptions {
  readonly dir: string;
  readonly now?: (() => string) | undefined;
  readonly watchers?: FeedProbe | undefined;
}

let sharedWatchers: Watchers | null = null;

function defaultWatchers(): Watchers {
  sharedWatchers ??= createWatchers();
  return sharedWatchers;
}

export function mintId(): string {
  return "s_" + crypto.randomBytes(8).toString("hex");
}

function isRecordOf(value: unknown, id: string): value is AgentSession {
  return isJsonObject(value) && value["schema"] === SCHEMA && value["id"] === id;
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function unreadable(id: string, error: unknown): Error {
  const why = error instanceof Error ? error.message : String(error);
  return new Error("agent session " + id + " has unreadable session.json: " + why);
}

function withName(session: AgentSession, value: unknown, source?: string): AgentSession {
  const next: { -readonly [Key in keyof AgentSession]: AgentSession[Key] } = { ...session };
  const name = cleanName(value);
  if (name === null) delete next.name;
  else next.name = name;
  if (name !== null && source === NAME_SOURCE_PAGE) next.name_source = NAME_SOURCE_PAGE;
  else delete next.name_source;
  return next;
}

export function createStore(options: StoreOptions): SessionStore {
  const { dir } = options;
  if (!dir) throw new Error("agent_sessions.createStore: dir is required");
  const now = options.now ?? (() => new Date().toISOString());
  const probe = (): FeedProbe => options.watchers ?? defaultWatchers();
  const feed = createWakeFeed({ dir });
  const monitorFiles = createMonitorFiles({ dir, now });

  function stored(id: string): AgentSession | null {
    if (!isSafeId(id)) throw new Error("invalid agent session id " + JSON.stringify(id));
    const file = agentSessionPath(dir, id);
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      if (hasCode(error, "ENOENT")) return null;
      throw unreadable(id, error);
    }
    if (!isRecordOf(parsed, id)) throw new Error("agent session " + id + " has invalid session.json");
    return parsed;
  }

  function read(id: string): SessionRead | null {
    if (id === LEGACY_ID) return { schema: SCHEMA, id: LEGACY_ID, created_at: null, closed_at: null, synthetic: true };
    return stored(id);
  }

  function known(id: string): AgentSession {
    const session = read(id);
    if (session === null || session.synthetic === true) throw new Error("unknown agent session " + JSON.stringify(id));
    return session;
  }

  const asFile = (session: AgentSession): string => JSON.stringify(session, null, 2) + "\n";

  function write(session: AgentSession): AgentSession {
    ensureAgentSessionDir(dir, session.id);
    writeAtomic(agentSessionPath(dir, session.id), asFile(session));
    return session;
  }

  function rename(id: string, name: string | null, source: string | undefined): AgentSession {
    let renamed = withName(known(id), name, source);
    ensureAgentSessionDir(dir, id);
    writeAtomic(agentSessionPath(dir, id), asFile(renamed), () => {
      renamed = withName(known(id), name, source);
      return asFile(renamed);
    });
    return renamed;
  }

  function claimHandoff(id: string, above: number): number {
    const file = path.join(ensureAgentSessionDir(dir, id), HANDOFFS_FILE);
    const mine = " " + crypto.randomUUID();
    try {
      for (let number = above + 1; ; number += 1) {
        appendLine(file, String(number) + mine + "\n");
        const first = fs.readFileSync(file, "utf8").split("\n").find((line) => line.startsWith(String(number) + " "));
        if (first === String(number) + mine) return number;
      }
    } catch {
      return above + 1;
    }
  }

  function takenOver(session: AgentSession, by: { readonly name?: string | null | undefined }, rev: number, at: string): AgentSession {
    const named = by.name === undefined ? session : withName(session, by.name);
    return { ...named, closed_at: null, handoff_rev: rev, taken_over_at: at };
  }

  function announce(id: string, kind: "takeover" | "closed"): void {
    try {
      feed.appendSessionEvent(id, kind);
    } catch {
      return;
    }
  }

  function list(): AgentSession[] {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(agentSessionsRoot(dir), { withFileTypes: true });
    } catch (error) {
      if (hasCode(error, "ENOENT")) return [];
      throw error;
    }
    return entries
      .filter((entry) => entry.isDirectory() && isSafeId(entry.name))
      .map((entry) => stored(entry.name))
      .filter((session) => session !== null)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  function watchingFeed(id: string): WatchAnswer {
    try {
      return probe().listening(wakeLogPath(dir, id));
    } catch {
      return null;
    }
  }

  function readOrNull(id: string): SessionRead | null {
    try {
      return read(id);
    } catch {
      return null;
    }
  }

  return {
    ...monitorFiles,
    wake: feed,
    read,
    list,
    handoffRev,
    readHandedOver: (id) => readHandedOver(dir, id),
    watchingFeed,
    create(input = {}) {
      const id = input.id || mintId();
      if (id === LEGACY_ID || !isSafeId(id)) throw new Error("invalid agent session id " + JSON.stringify(id));
      const existing = stored(id);
      feed.ensure(id);
      if (existing !== null) return existing;
      const fresh: AgentSession = {
        schema: SCHEMA,
        id,
        created_at: now(),
        closed_at: null,
        handoff_rev: 0,
        ...(input.created_by === CATALOG.CREATED_BY_LIBRARY ? { created_by: CATALOG.CREATED_BY_LIBRARY } : {})
      };
      return write(withName(fresh, input.name));
    },
    openSessions: () => list().filter((session) => !session.closed_at),
    requireOpen(id) {
      const session = known(id);
      if (session.closed_at) throw new Error("agent session " + id + " is closed; run `lahe session reopen " + id + "`");
      return session;
    },
    close(id) {
      const session = known(id);
      if (session.closed_at) return session;
      const closed = write({ ...session, closed_at: now() });
      announce(id, WAKE.KIND.CLOSED);
      return closed;
    },
    reopen(id) {
      const session = known(id);
      const open = session.closed_at ? write({ ...session, closed_at: null }) : session;
      feed.ensure(id);
      return open;
    },
    takeover(id, takenBy = {}) {
      const session = known(id);
      const rev = claimHandoff(id, handoffRev(session));
      const at = now();
      let taken = takenOver(session, takenBy, rev, at);
      writeAtomic(agentSessionPath(dir, id), asFile(taken), () => {
        const latest = known(id);
        taken = takenOver(latest, takenBy, rev, at);
        return asFile(handoffRev(latest) > rev ? latest : taken);
      });
      announce(id, WAKE.KIND.TAKEOVER);
      return taken;
    },
    setName: (id, name, how) => rename(id, name, how?.source),
    warmWatching(ids) {
      const watchers = probe();
      if (watchers.refresh === undefined) return Promise.resolve([]);
      return Promise.all(
        ids.map((id) => {
          try {
            return watchers.refresh?.(wakeLogPath(dir, id)) ?? Promise.resolve(null);
          } catch {
            return Promise.resolve(null);
          }
        })
      );
    },
    liveness(id, work = {}) {
      const monitor = monitorFiles.readMonitor(id);
      const input: LivenessInput = {
        session: readOrNull(id),
        monitor,
        activity: monitorFiles.readActivity(id),
        listening: work.listening === undefined ? watchingFeed(id) : work.listening,
        unanswered: work.unanswered,
        oldestUnansweredAt: work.oldestUnansweredAt,
        oldestUnansweredItem: work.oldestUnansweredItem,
        lastReplyAt: work.lastReplyAt,
        nowMs: work.nowMs,
        sessionId: id === LEGACY_ID ? null : id,
        stateDirFlagNeeded: id !== LEGACY_ID && flagFor(dir) !== null
      };
      const seen = livenessFrom(input);
      return monitor !== null || seen.listening === true ? seen : livenessFrom({ ...input, handedOver: readHandedOver(dir, id) });
    }
  };
}
