/*
 * read-when: Changing how the server decides an agent is listening, working or gone, for the rail, the Library or a takeover.
 */

import os from "node:os";
import { AGENT_LIVENESS, MONITOR } from "../../contract/agent-liveness.ts";
import type { LivenessState, Presence } from "../../contract/agent-liveness.ts";
import { processAlive } from "../system/process-alive.ts";
import type { SessionRead } from "./agent-sessions.ts";
import { handedOverWithin } from "./handed-over.ts";
import type { HandedOver } from "./handed-over.ts";
import type { Activity, Heartbeat } from "./monitor-files.ts";
import { cleanName, NAME_SOURCE_PAGE } from "./session-names.ts";
import type { Named } from "./session-names.ts";
import type { WatchAnswer } from "./watchers.ts";

const PID_MAX = 2 ** 31 - 1;

export interface LivenessInput {
  readonly session?: (Named & { readonly handoff_rev?: number | undefined }) | null | undefined;
  readonly monitor?: Heartbeat | null | undefined;
  readonly activity?: Activity | null | undefined;
  readonly handedOver?: HandedOver | null | undefined;
  readonly listening?: WatchAnswer | undefined;
  readonly unanswered?: number | undefined;
  readonly oldestUnansweredAt?: string | null | undefined;
  readonly oldestUnansweredItem?: string | null | undefined;
  readonly lastReplyAt?: string | null | undefined;
  readonly nowMs?: number | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly bootedAtMs?: number | undefined;
  readonly sessionId?: string | null | undefined;
  readonly stateDirFlagNeeded?: boolean | undefined;
}

export interface Liveness {
  readonly state: LivenessState;
  readonly unanswered: number;
  readonly oldest_unanswered_at: string | null;
  readonly last_reply_at: string | null;
  readonly listening: WatchAnswer;
  readonly monitor_at: string | null;
  readonly activity_at: string | null;
  presence?: Presence;
  readonly oldest_unanswered_item: string | null;
  readonly session_id: string | null;
  readonly state_dir_flag_needed: boolean;
  readonly session_name: string | null;
  readonly session_name_from_page: boolean;
}

export function pidAlive(pid: unknown): boolean {
  return typeof pid === "number" && Number.isInteger(pid) && pid > 0 && pid <= PID_MAX && processAlive(pid);
}

export function handoffRev(session: { readonly handoff_rev?: unknown } | null | undefined): number {
  const rev = session?.handoff_rev;
  return typeof rev === "number" && Number.isInteger(rev) && rev >= 0 ? rev : 0;
}

function computerStartedAt(): number {
  return Date.now() - os.uptime() * 1000;
}

export function monitorAlive(
  beat: Heartbeat | null | undefined,
  rev: number,
  alive: (pid: unknown) => boolean = pidAlive,
  bootedAtMs: number = computerStartedAt()
): boolean {
  if (beat === null || beat === undefined || beat.handoff_rev !== rev) return false;
  const beforeStart = beat.at !== undefined && Date.parse(beat.at) < bootedAtMs;
  return !beforeStart && alive(beat.pid);
}

function withinMs(iso: string | null, nowMs: number, windowMs: number): boolean {
  if (iso === null || iso === "") return false;
  const then = Date.parse(iso);
  return !Number.isNaN(then) && nowMs - then <= windowMs;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function stateOf(unanswered: number, active: boolean, listening: WatchAnswer): LivenessState {
  if (unanswered === 0) return AGENT_LIVENESS.STATE.NONE;
  if (active) return AGENT_LIVENESS.STATE.WORKING;
  return listening === false ? AGENT_LIVENESS.STATE.NO_AGENT : AGENT_LIVENESS.STATE.WAITING;
}

function presenceOf(holds: boolean, busy: boolean): Presence {
  if (holds) return AGENT_LIVENESS.PRESENCE.LISTENING;
  if (busy) return AGENT_LIVENESS.PRESENCE.WORKING;
  return AGENT_LIVENESS.PRESENCE.AWAY;
}

export function livenessFrom(input: LivenessInput): Liveness {
  const nowMs = input.nowMs ?? Date.now();
  const rev = handoffRev(input.session);
  const alive = input.pidAlive ?? pidAlive;
  const beat = input.monitor?.handoff_rev === rev && typeof input.monitor.at === "string" ? input.monitor : null;
  const monitorAt = beat?.at ?? null;
  const activityAt = typeof input.activity?.at === "string" ? input.activity.at : null;
  const asked = input.unanswered;
  const unanswered = asked !== undefined && Number.isInteger(asked) && asked > 0 ? asked : 0;
  const watched = input.listening ?? null;

  const monitorFresh = withinMs(monitorAt, nowMs, MONITOR.HEARTBEAT_FRESH_MS) && alive(beat?.pid);
  const commandRecently = withinMs(activityAt, nowMs, AGENT_LIVENESS.RECENT_COMMAND_MS);
  const justWoken = handedOverWithin(input.handedOver, rev, nowMs, AGENT_LIVENESS.NO_AGENT_LOUD_MS);
  let listening: WatchAnswer = null;
  if (watched === true || monitorFresh || commandRecently || justWoken) listening = true;
  else if (watched === false && !monitorAlive(input.monitor, rev, alive, input.bootedAtMs)) listening = false;

  const lastReplyAt = textOrNull(input.lastReplyAt);
  const active =
    withinMs(activityAt, nowMs, AGENT_LIVENESS.ACTIVE_MS) || withinMs(lastReplyAt, nowMs, AGENT_LIVENESS.ACTIVE_MS);
  const name = cleanName(input.session?.name);

  return {
    state: stateOf(unanswered, active, listening),
    unanswered,
    oldest_unanswered_at: textOrNull(input.oldestUnansweredAt),
    last_reply_at: lastReplyAt,
    listening,
    monitor_at: monitorAt,
    activity_at: activityAt,
    presence: presenceOf(
      watched === true || monitorAlive(input.monitor, rev, alive, input.bootedAtMs),
      commandRecently || handedOverWithin(input.handedOver, rev, nowMs, AGENT_LIVENESS.RECENT_COMMAND_MS)
    ),
    oldest_unanswered_item: textOrNull(input.oldestUnansweredItem),
    session_id: textOrNull(input.sessionId),
    state_dir_flag_needed: input.stateDirFlagNeeded === true,
    session_name: name,
    session_name_from_page: name !== null && input.session?.name_source === NAME_SOURCE_PAGE
  };
}

export interface ListeningStore {
  read(id: string): SessionRead | null;
  readMonitor(id: string): Heartbeat | null;
  readActivity(id: string): Activity | null;
  readHandedOver?(id: string): HandedOver | null;
}

function openSession(store: ListeningStore, id: string): SessionRead | null {
  try {
    const session = store.read(id);
    return session === null || session.closed_at || session.synthetic === true ? null : session;
  } catch {
    return null;
  }
}

export function isListening(
  store: ListeningStore,
  id: string,
  nowMs: number = Date.now(),
  bootedAtMs: number = computerStartedAt(),
  alive: (pid: unknown) => boolean = pidAlive
): boolean {
  const session = openSession(store, id);
  if (session === null) return false;
  const rev = handoffRev(session);
  if (monitorAlive(store.readMonitor(id), rev, alive, bootedAtMs)) return true;
  if (handedOverWithin(store.readHandedOver?.(id), rev, nowMs, AGENT_LIVENESS.RECENT_COMMAND_MS)) return true;
  return withinMs(store.readActivity(id)?.at ?? null, nowMs, AGENT_LIVENESS.RECENT_COMMAND_MS);
}
