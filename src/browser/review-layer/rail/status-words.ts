/*
 * read-when: Changing what the rail says about the connection or the agent, or when it says something false.
 */

import { AGENT_LIVENESS, handoffMessage, livenessOverdue } from "../../../contract/agent-liveness.ts";
import { heardLately, waitState } from "./agent-answer.ts";
import type { AgentAnswer } from "./agent-answer.ts";
import { STATUS } from "./rail-names.ts";
import type { StorageStatus } from "./rail-names.ts";

export type AgentLineState = "working" | "waiting" | "no_agent" | "connected" | "absent";

export interface AgentLine {
  readonly state: AgentLineState;
  readonly text: string;
  readonly loud: boolean;
  readonly speaking: boolean;
  readonly waitedMs: number | null;
  readonly heardMs: number | null;
}

export interface Standing {
  readonly code: string;
  readonly message: string;
  readonly copy: string | null;
}

export interface StatusFacts {
  readonly status: StorageStatus | null;
  readonly answer: AgentAnswer | null;
  readonly standing: Standing | null;
  readonly now: number;
}

export interface StatusView {
  readonly status: StorageStatus | null;
  readonly agentState: AgentLineState | null;
  readonly text: string;
  readonly title: string;
  readonly loud: boolean;
  readonly speaking: boolean;
  readonly agedMs: number | null;
  readonly tip: string;
  readonly copies: "handoff" | "standing" | null;
}

export interface BannerView {
  readonly shown: boolean;
  readonly state: AgentLineState | null;
  readonly text: string;
  readonly check: string;
  readonly agedMs: number;
  readonly name: string | null;
  readonly button: string;
  readonly message: string;
}

export const STATUS_TEXT: Readonly<Record<StorageStatus, string>> = {
  kept_locally: "Kept in this browser. Nothing is lost; it will be stored when the helper is back.",
  kept_unconfirmed: "Kept in this browser. It is stored the moment the helper confirms it.",
  stored: "Stored.",
  page_reloading: "Page updated. Reloading, your comments and edits come with it."
};

export const STATUS_SHORT: Readonly<Record<StorageStatus, string>> = {
  kept_locally: "Kept in this browser",
  kept_unconfirmed: "Kept in this browser",
  stored: "Stored",
  page_reloading: "Page updated. Reloading..."
};

export const LIMIT_SEPARATE_STORAGE_NO_HELPER = "A second window in a separate browser profile cannot be detected." as const;

const COPY_HINT = "Click to copy a message you can send to an agent.";

export const DOT_WORDS: Readonly<Record<AgentLineState | "helper_down", string>> = {
  connected: "Agent listening",
  working: "Agent is working, {age}",
  absent: "No agent listening. Your edits are saved in the browser but not in your files. " + COPY_HINT,
  waiting:
    "No response, {age}. Your edits are saved in the browser but not in your files. " +
    "You may need to check your agent isn't stuck. " +
    COPY_HINT,
  no_agent: "Nobody has picked this up, {age}. " + COPY_HINT,
  helper_down: "The Lahe program is down, so the page may stop working. Please ask an agent to restart Lahe. " + COPY_HINT
};

export const HELPER_RESTART_MESSAGE: string =
  "The Lahe helper on my computer is down, so my review page cannot save my comments. " +
  "Please restart it by running: lahe serve";

const HANDOFF_STATES: readonly AgentLineState[] = ["absent", "waiting", "no_agent"];

export function ageLabel(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return String(seconds) + "s";
  if (seconds < 3600) return String(Math.round(seconds / 60)) + "m";
  if (seconds < 86400) return String(Math.round(seconds / 3600)) + "h";
  return String(Math.round(seconds / 86400)) + "d";
}

function withAge(template: string, ms: number): string {
  return template.replace("{age}", ageLabel(ms));
}

const HEARD_TEXT = "agent last heard from {age} ago";
const HEARD_TIP = "Agent last heard from {age} ago. It may be busy.";
const NOT_ANSWERING = "HELPER_UNREACHABLE";

function withName(template: string, name: string): string {
  return template.replace("{name}", () => name);
}

function since(at: number | null, now: number): number | null {
  return at === null ? null : Math.max(0, now - at);
}

export function agentLine(answer: AgentAnswer | null, now: number): AgentLine | null {
  if (answer === null) return null;
  const state = waitState(answer, now);
  const heardMs = heardLately(answer, now);
  const waitedMs = since(answer.oldestUnansweredAt, now);
  const speaks = state === "working" || state === "waiting" || state === "no_agent";
  if (speaks && waitedMs !== null && waitedMs >= AGENT_LIVENESS.QUIET_MS) {
    const loud = livenessOverdue(state, waitedMs);
    if (loud || heardMs === null) {
      return { state, text: withAge(AGENT_LIVENESS.TEXT[state], waitedMs), loud, speaking: true, waitedMs, heardMs };
    }
  }
  if (heardMs !== null) {
    return { state: "absent", text: withAge(HEARD_TEXT, heardMs), loud: false, speaking: false, waitedMs, heardMs };
  }
  if (answer.listening === null) return null;
  const connection = answer.listening ? "connected" : "absent";
  return { state: connection, text: AGENT_LIVENESS.CONNECTION[connection], loud: false, speaking: false, waitedMs, heardMs };
}

export function agesByItself(answer: AgentAnswer | null, now: number): boolean {
  if (answer === null) return false;
  if (heardLately(answer, now) !== null) return true;
  const { state } = answer;
  return answer.oldestUnansweredAt !== null && state !== null && Object.hasOwn(AGENT_LIVENESS.TEXT, state);
}

function agentDetails(answer: AgentAnswer | null, now: number): string[] {
  const detail = AGENT_LIVENESS.DETAIL;
  const listening = answer?.listening ?? null;
  const parts: string[] = [];
  if (listening !== false) parts.push(listening ? detail.agent_connected : detail.agent_unknown);
  else if (heardLately(answer, now) === null) parts.push(detail.agent_absent);
  if (answer?.name) parts.push(withName(detail.agent_named, answer.name));
  const replied = since(answer?.lastReplyAt ?? null, now);
  parts.push(replied === null ? detail.never_replied : detail.replied.replace("{reply}", ageLabel(replied)));
  const waited = since(answer?.oldestUnansweredAt ?? null, now);
  if (waited !== null) parts.push(withAge(detail.waiting, waited));
  return parts;
}

function known(standing: Standing | null): Standing | null {
  return standing?.code === NOT_ANSWERING ? null : standing;
}

export function standingMessage(standing: Standing | null): string {
  return known(standing)?.copy ?? HELPER_RESTART_MESSAGE;
}

function hoverLine(facts: StatusFacts, line: AgentLine | null): string {
  const detail = AGENT_LIVENESS.DETAIL;
  switch (facts.status) {
    case null:
      return STATUS_TEXT.kept_unconfirmed;
    case STATUS.KEPT_UNCONFIRMED:
    case STATUS.PAGE_RELOADING:
      return STATUS_TEXT[facts.status];
    case STATUS.KEPT_LOCALLY:
      return known(facts.standing)?.message ?? detail.helper_down;
    case STATUS.STORED: {
      const parts: string[] = [detail.helper_up, ...agentDetails(facts.answer, facts.now), detail.stored];
      if (line?.speaking) parts.push(detail.save);
      return parts.join(" ");
    }
  }
}

function lineTip(line: AgentLine): string {
  if (line.heardMs !== null && !line.speaking) return withAge(HEARD_TIP, line.heardMs);
  return withAge(DOT_WORDS[line.state], line.waitedMs ?? 0);
}

function dotTip(facts: StatusFacts, line: AgentLine | null, text: string, title: string): string {
  if (facts.status === STATUS.KEPT_LOCALLY) {
    const standing = known(facts.standing);
    if (standing) return standing.copy === null ? standing.message : standing.message + " " + COPY_HINT;
    return DOT_WORDS.helper_down + "\n\n" + title;
  }
  if (facts.status !== STATUS.STORED) return title;
  return (line ? lineTip(line) : text) + "\n\n" + title;
}

function copiesFor(facts: StatusFacts, line: AgentLine | null): StatusView["copies"] {
  if (facts.status === STATUS.KEPT_LOCALLY) {
    const standing = known(facts.standing);
    return standing && standing.copy === null ? null : "standing";
  }
  if (!line || (line.heardMs !== null && !line.speaking)) return null;
  return HANDOFF_STATES.includes(line.state) ? "handoff" : null;
}

export function statusView(facts: StatusFacts): StatusView {
  const status = facts.status;
  const storage = status === null ? STATUS_SHORT.kept_unconfirmed : STATUS_SHORT[status];
  const line = status === STATUS.STORED ? agentLine(facts.answer, facts.now) : null;
  const text = line ? storage + " · " + line.text : storage;
  const title = hoverLine(facts, line);
  return {
    status,
    agentState: line?.state ?? null,
    text,
    title,
    loud: line?.loud ?? false,
    speaking: line?.speaking ?? false,
    agedMs: line?.waitedMs ?? null,
    tip: dotTip(facts, line, text, title),
    copies: copiesFor(facts, line)
  };
}

export function bannerView(view: StatusView, answer: AgentAnswer | null): BannerView {
  const words = AGENT_LIVENESS.PROMINENT;
  const name = answer && !answer.nameFromPage ? answer.name : null;
  const state = view.loud ? view.agentState : null;
  const template = state === "no_agent" ? words.BANNER.no_agent : words.BANNER.waiting;
  return {
    shown: view.loud,
    state,
    text: view.loud ? withAge(template, view.agedMs ?? 0) : "",
    check: name === null ? words.CHECK : withName(words.CHECK_NAMED, name),
    agedMs: view.agedMs ?? 0,
    name,
    button: words.HANDOFF_BUTTON,
    message: handoffMessage({
      from: "rail",
      sessionId: answer?.sessionId ?? null,
      name,
      stateDirFlagNeeded: answer?.stateDirFlagNeeded ?? false
    })
  };
}
