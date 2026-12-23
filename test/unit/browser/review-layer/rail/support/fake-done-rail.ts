/*
 * read-when: Testing what the Done tab asks of the rail.
 */

import { STATE } from "../../../../../../src/contract/record.ts";
import { displayState } from "../../../../../../src/domain/tool-round.ts";
import { paneForItem } from "../../../../../../src/browser/review-layer/rail/card-place.ts";
import { TABS } from "../../../../../../src/browser/review-layer/rail/rail-names.ts";
import type { TabName } from "../../../../../../src/browser/review-layer/rail/rail-names.ts";
import type { CardFacts, ToastSpec } from "../../../../../../src/browser/review-layer/rail/rail-types.ts";
import type { DoneRail } from "../../../../../../src/browser/review-layer/rail/tabs/done-types.ts";
import { asFake } from "./fake-dom.ts";
import type { FakeNode, FakePage } from "./fake-dom.ts";
import { fakeRail } from "./fake-rail.ts";
import type { FakeRail } from "./fake-rail.ts";

export interface FakeDoneRail extends Omit<FakeRail, "rail"> {
  readonly rail: DoneRail;
  readonly toasts: ToastSpec[];
  facts(id: string): CardFacts | null;
  select(tab: TabName): void;
}

export function fakeDoneRail(page: FakePage): FakeDoneRail {
  const plain = fakeRail(page);
  const { calls } = plain;
  const facts = new Map<string, CardFacts>();
  const parts = new Map<FakeNode, Record<"before" | "body" | "continuation", FakeNode>>();
  const toasts: ToastSpec[] = [];
  const onSelect = new Set<(tab: TabName) => void>();
  let tab: TabName = "active";

  const handle = (id: string) => ({ id, node: null, body: null, holdsFocus: () => false });

  function partOf(id: string, name: "before" | "body" | "continuation"): FakeNode {
    const card = plain.card(id);
    if (!card) throw new Error("fake rail: no card " + id);
    const known = parts.get(card);
    if (known) return known[name];
    const [before, body, continuation] = [page.createElement("div"), page.createElement("div"), page.createElement("div")];
    for (const part of [before, body, continuation]) card.appendChild(part);
    const made = { before, body, continuation };
    parts.set(card, made);
    return made[name];
  }
  function put(call: string, id: string, node: HTMLElement, name: "before" | "body" | "continuation") {
    calls.push(call + " " + id);
    partOf(id, name).appendChild(asFake(node));
    return handle(id);
  }
  function change(id: string, next: Partial<CardFacts>) {
    const known = facts.get(id);
    if (known) facts.set(id, { ...known, ...next });
    return handle(id);
  }

  return {
    ...plain,
    get held() {
      return plain.held;
    },
    set held(next: boolean) {
      plain.held = next;
    },
    toasts,
    facts: (id) => facts.get(id) ?? null,
    remove: (id) => {
      plain.remove(id);
      facts.delete(id);
    },
    select: (next) => {
      tab = next;
      for (const run of onSelect) run(next);
    },
    rail: {
      ...plain.rail,
      upsertCard: (item) => {
        const known = facts.get(item.id);
        facts.set(item.id, {
          badges: [],
          agentMessage: null,
          notice: null,
          ...known,
          item,
          state: displayState(item) ?? STATE.READY,
          pane: paneForItem(item)
        });
        return plain.rail.upsertCard(item);
      },
      getCard: (id) => facts.get(id) ?? null,
      attachCardNode: (id, node) => put("attach", id, node, "body"),
      prependCardNode: (id, node) => put("prepend", id, node, "before"),
      attachCardContinuation: (id, node) => put("continue", id, node, "continuation"),
      setAgentMessage: (id, reply) => {
        calls.push("message " + id);
        return change(id, { agentMessage: reply && { ...reply, agent: reply.agent ?? "agent", loud: false } });
      },
      setCardNotice: (id, notice) => {
        calls.push("notice " + id);
        return change(id, { notice });
      },
      clearCardBadge: () => false,
      setTabNewCount: (name, count) => (TABS.includes(name) ? count : 0),
      onTabSelect: (run) => {
        onSelect.add(run);
        return () => onSelect.delete(run);
      },
      onCollapse: () => () => undefined,
      onCardCollapse: () => () => undefined,
      currentTab: () => tab,
      isCollapsed: () => true,
      isCardCollapsed: () => false,
      setCardCollapsed: (id) => handle(id),
      collapse: (next) => next === true,
      selectTab: (next) => {
        calls.push("select " + next);
        return next === "edits" ? "active" : next;
      },
      revealCard: () => "all",
      showToast: (spec) => {
        toasts.push(spec);
        return "toast_" + String(toasts.length);
      },
      dismissToast: () => true,
      toastInfo: () => ({ count: 0, more: 0, toasts: [] })
    }
  };
}
