/*
 * read-when: Changing when lahe session takeover is refused, or what makes it hold.
 */

import { isSafeId } from "../../contract/safe-id.ts";
import { createQueue } from "../../server/library/requests.ts";
import type { AgentSession, SessionStore } from "../../server/sessions/agent-sessions.ts";
import { handoffRev } from "../../server/sessions/liveness.ts";
import { agentIsThere } from "../../server/sessions/monitor-holder.ts";

export interface Asked {
  readonly id: string;
  readonly request: string | null;
}

export type Taken =
  | { readonly state: "taken"; readonly session: AgentSession }
  | { readonly state: "listening" };

function confirmedByLibrary(dir: string, asked: Asked, nowMs: number): boolean {
  if (!isSafeId(asked.request)) return false;
  try {
    return createQueue({ dir }).confirms(asked.request, asked.id, nowMs);
  } catch {
    return false;
  }
}

export function listenerHolds(dir: string, store: SessionStore, asked: Asked, nowMs: number): boolean {
  return agentIsThere(store, asked.id, nowMs) && !confirmedByLibrary(dir, asked, nowMs);
}

export function takeOver(
  dir: string,
  store: SessionStore,
  asked: Asked & { readonly name: string | null },
  nowMs: number
): Taken {
  if (listenerHolds(dir, store, asked, nowMs)) return { state: "listening" };
  return { state: "taken", session: store.takeover(asked.id, asked.name === null ? undefined : { name: asked.name }) };
}

export function holdTakeover(
  store: Pick<SessionStore, "read" | "takeover">,
  taken: AgentSession,
  name: string | null = null
): AgentSession {
  const now = store.read(taken.id);
  return handoffRev(now) >= handoffRev(taken) ? taken : store.takeover(taken.id, name === null ? undefined : { name });
}
