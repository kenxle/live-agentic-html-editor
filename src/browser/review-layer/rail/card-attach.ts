/*
 * read-when: Something a tab put in a card is missing, doubled or in the wrong place.
 */

import type { Card } from "./card-facts.ts";

function remember(nodes: HTMLElement[], node: HTMLElement): void {
  if (!nodes.includes(node)) nodes.push(node);
}

export function putBack(card: Card): void {
  card.drawn?.body.append(...card.before, ...card.attached);
  card.drawn?.continuation.append(...card.after);
}

export function attach(card: Card, node: HTMLElement, holdsFocus: (node: Node) => boolean): boolean {
  remember(card.attached, node);
  const body = card.drawn?.body;
  if (!body || node.parentNode === body) return true;
  if (holdsFocus(node)) return false;
  body.appendChild(node);
  return true;
}

export function prepend(card: Card, node: HTMLElement): void {
  remember(card.before, node);
  const body = card.drawn?.body;
  if (body && body.firstChild !== node) body.insertBefore(node, body.firstChild);
}

export function attachAfter(card: Card, node: HTMLElement): void {
  remember(card.after, node);
  const last = card.drawn?.continuation;
  if (last && node.parentNode !== last) last.appendChild(node);
}

export function detach(card: Card, node: HTMLElement): void {
  for (const nodes of [card.before, card.attached, card.after]) {
    const at = nodes.indexOf(node);
    if (at !== -1) nodes.splice(at, 1);
  }
  node.remove();
}
