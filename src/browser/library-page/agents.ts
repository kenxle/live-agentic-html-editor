/*
 * read-when: Changing what the Library says about an agent, or the hand-off message it offers.
 */

import { handoffMessage } from "../../contract/agent-liveness.ts";
import type { AttachedAgent } from "../../contract/library-list.ts";
import type { Library, SessionFacts } from "./library.ts";
import type { FormatTime } from "./times.ts";
import { TEXT, fill } from "./wording.ts";

export interface LiveAgent {
  readonly session: string;
  readonly name: string;
}

export interface HeaderView {
  readonly attached: boolean;
  readonly text: string;
}

export type SentencePlace = "start" | "middle";

interface AgentRef {
  readonly session: string;
  readonly name: string | null;
}

export function agentLabel(agent: AgentRef): string {
  return agent.name === null || agent.name === "" ? agent.session : agent.name;
}

export function liveAgent(attached: AttachedAgent | null): LiveAgent | null {
  if (attached === null || attached.session === "" || !attached.watching || attached.closed) return null;
  return { session: attached.session, name: agentLabel(attached) };
}

export function headerView(library: Library | null): HeaderView {
  const attached = library?.attached ?? null;
  const direct = library?.launchesDirectly === true;
  const live = liveAgent(attached);
  if (live !== null) return { attached: true, text: fill(TEXT.AGENT_ATTACHED, { agent: live.name }) };
  if (attached !== null && !attached.closed && attached.session !== "") {
    const stopped = direct ? TEXT.AGENT_STOPPED_DIRECT : TEXT.AGENT_STOPPED;
    return { attached: false, text: fill(stopped, { agent: agentLabel(attached) }) };
  }
  return { attached: false, text: direct ? TEXT.AGENT_NONE_DIRECT : TEXT.AGENT_NONE };
}

function agentPhrase(agent: AgentRef, cardTitle: string, library: Library, place: SentencePlace): string {
  const attached = library.attached;
  const label = agentLabel(agent);
  if (attached !== null && attached.session !== "" && agent.session === attached.session) {
    return fill(TEXT.WATCH_LIBRARY_AGENT, { agent: label });
  }
  if (label === cardTitle) return place === "start" ? TEXT.WATCH_OWN_START : TEXT.WATCH_OWN;
  return label;
}

export function watchText(session: SessionFacts, cardTitle: string, library: Library, time: FormatTime, place: SentencePlace): string {
  const watching = session.watching;
  if (watching !== null) {
    const agent = agentPhrase(watching, cardTitle, library, place);
    if (watching.state === "working") return fill(TEXT.WATCH_WORKING, { agent, time: time(watching.last_active) });
    return fill(TEXT.WATCH_LISTENING, { agent });
  }
  const away = session.away;
  if (away === null) return TEXT.WATCH_NONE;
  const agent = agentPhrase(away, cardTitle, library, place);
  if (away.last_active === null || away.last_active === "") return fill(TEXT.WATCH_AWAY_NO_TIME, { agent });
  return fill(TEXT.WATCH_AWAY, { agent, time: time(away.last_active) });
}

export function handoffFor(session: SessionFacts, stateDir: string | null): string {
  const name = session.legacy || session.nameFromPage || session.name === "" ? null : session.name;
  return handoffMessage({
    from: "library",
    sessionId: session.legacy ? null : session.id,
    name,
    stateDir: stateDir === "" ? null : stateDir,
    request: null
  });
}
