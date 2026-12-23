/*
 * read-when: Reading a new field of what the server says about the agent.
 */

import { AGENT_LIVENESS } from "../../../contract/agent-liveness.ts";
import type { LivenessState } from "../../../contract/agent-liveness.ts";
import { isJsonObject } from "../../../contract/json-object.ts";

export interface AgentAnswer {
  readonly state: LivenessState | null;
  readonly listening: boolean | null;
  readonly oldestUnansweredAt: number | null;
  readonly oldestUnansweredText: string | null;
  readonly oldestItem: string | null;
  readonly lastReplyAt: number | null;
  readonly lastHeardAt: number | null;
  readonly sessionId: string | null;
  readonly name: string | null;
  readonly nameFromPage: boolean;
  readonly stateDirFlagNeeded: boolean;
}

const STATES: readonly LivenessState[] = Object.values(AGENT_LIVENESS.STATE);

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function timeOrNull(value: unknown): number | null {
  const at = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(at) ? null : at;
}

function latest(...times: readonly (number | null)[]): number | null {
  const known = times.filter((time) => time !== null);
  return known.length === 0 ? null : Math.max(...known);
}

export function readAgentAnswer(value: unknown): AgentAnswer | null {
  if (!isJsonObject(value)) return null;
  const field = AGENT_LIVENESS.FIELD;
  const listening = value[field.LISTENING];
  const sessionId = value[field.SESSION_ID];
  const name = value[field.NAME];
  return {
    state: STATES.find((state) => state === value[field.STATE]) ?? null,
    listening: typeof listening === "boolean" ? listening : null,
    oldestUnansweredAt: timeOrNull(value[field.OLDEST_UNANSWERED_AT]),
    oldestUnansweredText: textOrNull(value[field.OLDEST_UNANSWERED_AT]),
    oldestItem: textOrNull(value[field.OLDEST_ITEM]),
    lastReplyAt: timeOrNull(value[field.LAST_REPLY_AT]),
    lastHeardAt: latest(timeOrNull(value[field.MONITOR_AT]), timeOrNull(value[field.ACTIVITY_AT])),
    sessionId: typeof sessionId === "string" ? sessionId : null,
    name: typeof name === "string" ? textOrNull(name.trim()) : null,
    nameFromPage: value[field.NAME_FROM_PAGE] === true,
    stateDirFlagNeeded: value[field.STATE_DIR_FLAG] === true
  };
}

const HEARD_LATELY_MS = 180000;

export function heardLately(answer: AgentAnswer | null, now: number): number | null {
  if (answer === null || answer.lastHeardAt === null) return null;
  const { state, listening } = answer;
  if (state === AGENT_LIVENESS.STATE.WORKING || state === AGENT_LIVENESS.STATE.WAITING) return null;
  if (state !== AGENT_LIVENESS.STATE.NO_AGENT && listening !== false) return null;
  const silentMs = Math.max(0, now - answer.lastHeardAt);
  return silentMs < HEARD_LATELY_MS ? silentMs : null;
}

export function waitState(answer: AgentAnswer | null, now: number): LivenessState | null {
  if (answer?.state !== AGENT_LIVENESS.STATE.NO_AGENT) return answer?.state ?? null;
  return heardLately(answer, now) === null ? answer.state : AGENT_LIVENESS.STATE.WAITING;
}
