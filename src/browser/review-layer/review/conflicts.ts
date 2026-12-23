/*
 * read-when: A conflict is missing, or does not go away.
 */

import { KIND } from "../../../contract/record.ts";
import type { Item } from "../../../contract/record.ts";
import { comparisonFields } from "../../../domain/item-revisions.ts";
import { clearBadges, hasBadge, setBadge } from "./card-marks.ts";
import { TAKE_THEIRS_LABEL, TAKE_THEIRS_RUN_LABEL, blankConflictNode, fillConflictNode, makeConflictNode } from "./conflict-card.ts";
import type { ConflictChoice, ConflictView, RunNote } from "./conflict-card.ts";
import { counters } from "./replay-context.ts";
import type { Outcome, Replaying } from "./replay-context.ts";

export { CONFLICT_TITLE } from "./conflict-card.ts";
export interface FlaggedConflict {
  readonly id: string;
  readonly yours: string | null;
  readonly theirs: string;
  readonly displaced: boolean;
  readonly at: string;
  readonly run: boolean;
  readonly blockClash: boolean;
  readonly shown: boolean;
}
export interface Clash {
  readonly theirs: string;
  readonly displaced: boolean;
  readonly run?: boolean;
  readonly blockClash?: boolean;
  readonly yours?: string;
  readonly message?: string;
  readonly note?: RunNote;
  readonly shown?: boolean;
}
interface CardNode {
  readonly node: HTMLElement;
  shows: string | null;
}

const CODE = "REPLAY_NEITHER_MATCHES";
const flagged = new Map<string, FlaggedConflict>();
const nodes = new Map<string, CardNode>();
let chosen: (id: string, choice: ConflictChoice) => void = () => undefined;

export function whenChosen(choose: (id: string, choice: ConflictChoice) => void): void {
  chosen = choose;
}

function versionOf(item: Item): string | null {
  return item.kind === KIND.DELETE ? null : item[comparisonFields(item).after];
}

function showOnCard(id: string, view: ConflictView, on: Replaying): void {
  const isOnCard = hasBadge(id, CODE, on);
  const shows = JSON.stringify(view);
  const known = nodes.get(id);
  if (known?.shows === shows && isOnCard) return;
  const card = known ?? newNode(id, on);
  if (!card) return;
  if (card.shows !== shows) fillConflictNode(card.node, view);
  card.shows = shows;
  on.cards?.attachCardNode?.(id, card.node);
}

function newNode(id: string, on: Replaying): CardNode | null {
  if (!on.document) return null;
  const choose = (forId: string, choice: ConflictChoice): void => {
    chosen(forId, choice);
  };
  const card: CardNode = { node: makeConflictNode(on.document, id, choose), shows: null };
  nodes.set(id, card);
  return card;
}

export function flagConflict(item: Item, element: Element, clash: Clash, on: Replaying): Outcome {
  const { id } = item;
  const { theirs, displaced, run = false, blockClash = false, shown = false, note = null } = clash;
  const yours = clash.yours ?? versionOf(item);
  const before = flagged.get(id);
  if (!before) counters.regionsConflicted += 1;
  flagged.set(id, { id, yours, theirs, displaced, at: new Date().toISOString(), run, blockClash, shown });
  showOnCard(id, { yours, theirs, run: note, takeLabel: note ? TAKE_THEIRS_RUN_LABEL : TAKE_THEIRS_LABEL }, on);
  const badge = { code: CODE, detail: { yours, theirs }, ...(clash.message === undefined ? {} : { message: clash.message }) } as const;
  setBadge(id, badge, on, before?.theirs !== theirs || before.yours !== yours);
  return { kind: "conflict", element, yours, theirs, wrote: false };
}

function takeNodeOff(id: string, on: Replaying): void {
  const card = nodes.get(id);
  if (!card) return;
  if (card.shows !== null) blankConflictNode(card.node);
  card.shows = null;
  if (on.cards?.holdsFocus?.(id)) return;
  nodes.delete(id);
  if (!on.cards?.detachCardNode?.(id, card.node)) card.node.remove();
}

export function dropConflict(id: string, on: Replaying): void {
  flagged.delete(id);
  clearBadges(id, [CODE], on);
  takeNodeOff(id, on);
}

export function clearConflict(id: string, on: Replaying): void {
  if (!flagged.get(id)?.displaced) dropConflict(id, on);
}

export function endDisplaced(id: string): void {
  if (flagged.get(id)?.displaced) flagged.delete(id);
}

export function letGoOfConflicts(on: Replaying): void {
  const { hasItem } = on;
  for (const id of nodes.keys()) if (!flagged.has(id)) takeNodeOff(id, on);
  if (!hasItem) return;
  for (const id of flagged.keys()) if (!hasItem(id)) dropConflict(id, on);
}

export function conflictFor(id: string): FlaggedConflict | null {
  return flagged.get(id) ?? null;
}

export function conflictIds(): readonly string[] {
  return [...flagged.keys()];
}
