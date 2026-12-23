/*
 * read-when: The keyboard lands in the wrong place when the rail opens, or stays in it when it closes.
 */

import type { FocusReport, RailFrame } from "./rail-types.ts";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])'
].join(",");

function isShown(node: HTMLElement): boolean {
  return !node.hidden && node.getClientRects().length > 0;
}

function isEditable(node: Element): boolean {
  return "isContentEditable" in node && node.isContentEditable === true;
}

export function firstControl(pane: HTMLElement, rail: HTMLElement): HTMLElement | null {
  for (const node of pane.querySelectorAll<HTMLElement>(FOCUSABLE)) if (!node.closest(".panehead") && isShown(node)) return node;
  for (const node of rail.querySelectorAll<HTMLElement>(FOCUSABLE)) if (isShown(node)) return node;
  return null;
}

export function letGo(shadow: ShadowRoot): boolean {
  const node = shadow.activeElement;
  if (!node || !("blur" in node) || typeof node.blur !== "function") return false;
  Reflect.apply(node.blur, node, []);
  return shadow.activeElement !== node;
}

export function controlIn(shadow: ShadowRoot, rail: HTMLElement, pane: HTMLElement): ReturnType<RailFrame["focusedControl"]> {
  const node = shadow.activeElement;
  if (!node || !rail.contains(node)) return null;
  return { tag: node.tagName, label: node.getAttribute("aria-label"), inPane: pane.contains(node) };
}

export function focusReport(active: Element | null, cardId: string | null): FocusReport {
  const typed = active !== null && (active.tagName === "TEXTAREA" || active.tagName === "INPUT" || isEditable(active));
  const caret = active !== null && "selectionStart" in active ? active.selectionStart : null;
  const value = active !== null && "value" in active ? active.value : null;
  return {
    isCardInput: typed && cardId !== null,
    cardId,
    tag: active?.tagName ?? null,
    selectionStart: typeof caret === "number" ? caret : null,
    value: typeof value === "string" ? value : null
  };
}
