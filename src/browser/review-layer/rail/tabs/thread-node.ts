/*
 * read-when: A thread loses its place, its focus or its fold on a refresh.
 */

import { setAttribute, setText } from "../elements.ts";
import { CHEVRON_ICON } from "../icons.ts";
import { fillTurn } from "../turn.ts";
import type { MakeElement } from "../turn.ts";
import { earlierWords } from "./thread-view.ts";
import type { ThreadTurn, ThreadView } from "./thread-view.ts";

export interface ThreadNode {
  readonly node: HTMLElement;
  draw(view: ThreadView, day: string): void;
}

interface Drawn {
  readonly says: string;
  readonly node: HTMLElement;
}

function appendTurn(make: MakeElement, host: HTMLElement, turn: ThreadTurn): void {
  const node = make("div", "lahe-thread-turn");
  setAttribute(node, "data-lahe-turn", turn.side === "agent" ? "agent" : "reviewer");
  fillTurn(node, make, { ...turn, names: { cap: "lahe-thread-head", time: "lahe-thread-time", text: "lahe-thread-text" } });
  host.appendChild(node);
}

function roundNode(make: MakeElement, turns: readonly ThreadTurn[], at: number): HTMLElement {
  const node = make("div", "lahe-thread-round");
  setAttribute(node, "data-lahe-round", String(at));
  const host = node.appendChild(make("div", "lahe-round-turns"));
  for (const turn of turns) appendTurn(make, host, turn);
  return node;
}

export function createThreadNode(make: MakeElement): ThreadNode {
  const node = make("section", "lahe-thread");
  setAttribute(node, "aria-label", "Earlier exchanges");

  const earlier = make("button", "lahe-thread-earlier");
  setAttribute(earlier, "type", "button");
  const chevron = earlier.appendChild(make("span", "lahe-thread-earlier-chev"));
  chevron.innerHTML = CHEVRON_ICON;
  const label = earlier.appendChild(make("span", "lahe-thread-earlier-label", ""));

  let rounds: readonly Drawn[] = [];
  let pending: Drawn | null = null;
  let folded = 0;
  let hiddenTurns = 0;
  let isOpen = false;

  function paintFold(): void {
    setAttribute(earlier, "aria-expanded", String(isOpen));
    setText(label, earlierWords(isOpen, hiddenTurns));
    rounds.forEach((round, at) => setAttribute(round.node, "data-lahe-open", String(isOpen || at >= folded)));
  }

  function drawRounds(view: ThreadView, day: string): void {
    const next = view.rounds.map((turns) => ({ turns, says: JSON.stringify([day, turns]) }));
    const changed = next.findIndex((round, at) => round.says !== rounds[at]?.says);
    const same = changed === -1 ? next.length : changed;
    if (same === next.length && same === rounds.length) return;
    pending?.node.remove();
    pending = null;
    for (const gone of rounds.slice(same)) gone.node.remove();
    const added = next.slice(same).map(({ turns, says }, at) => ({
      says,
      node: node.appendChild(roundNode(make, turns, same + at))
    }));
    rounds = [...rounds.slice(0, same), ...added];
  }

  function drawPending(turn: ThreadTurn | null, day: string): void {
    const says = JSON.stringify([day, turn]);
    if (pending?.says === says) return;
    pending?.node.remove();
    pending = null;
    if (turn === null) return;
    const host = make("div", "lahe-thread-pending");
    appendTurn(make, host, turn);
    pending = { says, node: node.appendChild(host) };
  }

  earlier.addEventListener("click", () => {
    isOpen = !isOpen;
    paintFold();
  });

  return {
    node,
    draw: (view, day) => {
      if (view.rounds.length !== rounds.length) isOpen = false;
      ({ folded, hiddenTurns } = view);
      drawRounds(view, day);
      drawPending(view.pending, day);
      if (folded === 0) earlier.remove();
      else if (node.firstChild !== earlier) node.insertBefore(earlier, node.firstChild);
      paintFold();
    }
  };
}
