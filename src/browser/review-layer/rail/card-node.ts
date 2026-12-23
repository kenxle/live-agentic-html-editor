/*
 * read-when: Changing how a card is built, or a refresh disturbs one.
 */

import { markChrome } from "../../../contract/markers.ts";
import { CLOSED_BY_REVIEWER } from "../../../contract/record.ts";
import { NO_JUMP_ATTR, isPressOnCard } from "./card-click.ts";
import type { PressPoint } from "./card-click.ts";
import { sameTurns } from "./card-view.ts";
import type { CardView, ChipView, TurnView } from "./card-view.ts";
import type { CardWait } from "./card-wait.ts";
import { maker, setAttribute, setText } from "./elements.ts";
import { MARK_DONE } from "./head-words.ts";
import { CHEVRON_ICON } from "./icons.ts";
import type { PopoverGroup } from "./popover.ts";
import { closeQuote, measureQuote, toggleQuote } from "./quote-more.ts";
import { CARD_COLLAPSED_ATTR, CARD_LATE_ATTR, HAND_EDIT_ATTR } from "./rail-names.ts";
import { fullTime, timestampLabel } from "./time-words.ts";
import { fillTurn, setTurnTime } from "./turn.ts";
import type { TurnNames } from "./turn.ts";

export interface CardEvents {
  fold(id: string): void;
  activate(id: string): void;
  close(id: string): void;
  quoteChanged(quote: HTMLElement): void;
}
export interface CardNode {
  readonly node: HTMLElement;
  readonly body: HTMLElement;
  readonly continuation: HTMLElement;
  readonly quote: HTMLElement;
  draw(view: CardView, today: string): boolean;
  drawWait(wait: CardWait): boolean;
  isCloseable(): boolean;
  closeMenu(): void;
}

interface DrawnTurn {
  readonly time: HTMLElement | null;
  readonly at: string | null;
}

const REPLY_NAMES: TurnNames = {
  cap: "agent__head",
  who: "agent__who",
  time: "agent__time",
  files: "agent__files",
  file: "agent__file"
};

function sameWords(first: readonly string[], second: readonly string[]): boolean {
  return first.length === second.length && first.every((words, at) => words === second[at]);
}

function sameChip(first: ChipView, second: ChipView): boolean {
  return (
    first.state === second.state &&
    first.words === second.words &&
    first.closedByReviewer === second.closedByReviewer &&
    first.closeable === second.closeable
  );
}

function listed(turn: TurnView | null): readonly TurnView[] {
  return turn ? [turn] : [];
}

function sameView(first: CardView, second: CardView): boolean {
  return (
    first.kind === second.kind &&
    first.at === second.at &&
    first.state === second.state &&
    first.quiet === second.quiet &&
    first.handEdit === second.handEdit &&
    first.quote === second.quote &&
    first.notice === second.notice &&
    first.line === second.line &&
    first.folded === second.folded &&
    sameChip(first.chip, second.chip) &&
    sameWords(first.badges, second.badges) &&
    sameTurns(first.earlier, second.earlier) &&
    sameTurns(listed(first.reply), listed(second.reply))
  );
}

export function createCardNode(
  doc: Document,
  shadow: ShadowRoot,
  popovers: PopoverGroup,
  id: string,
  on: CardEvents
): CardNode {
  const make = maker(doc);

  function part(parent: HTMLElement, tag: string, className: string, text?: string): HTMLElement {
    const made = make(tag, className, text);
    parent.appendChild(made);
    return made;
  }

  const node = markChrome(make("article", "card"));
  node.setAttribute("data-card-id", id);

  const head = part(node, "div", "card__top");
  head.setAttribute("data-lahe-card-head", "true");
  const chevron = part(head, "button", "carddisclose");
  chevron.setAttribute("type", "button");
  chevron.innerHTML = CHEVRON_ICON;
  const kind = part(head, "span", "card__kind");
  part(head, "span", "spacer");
  const wait = part(head, "span", "card__wait");
  const time = part(head, "time", "card__time");
  const chipWrap = part(head, "span", "statewrap");
  const chip = part(chipWrap, "span", "card__state");
  const menu = part(chipWrap, "div", "menu statemenu");
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  const done = part(menu, "button", "menuitem", MARK_DONE.LABEL);
  done.setAttribute("type", "button");
  done.setAttribute("role", "menuitem");
  done.setAttribute("data-action", MARK_DONE.ACTION);

  const line = part(node, "div", "card__line");
  const lineText = part(line, "span", "card__linetext");
  part(line, "span", "card__tag card__tag--new", "1 new");
  part(line, "span", "card__tag card__tag--ask", "question");
  const quote = part(node, "div", "card__quote");
  const body = part(node, "div", "card__body");
  const badges = part(node, "div", "card__badges");
  const earlier = part(node, "div", "agent-history");
  const reply = part(node, "div", "agent");
  const continuation = part(node, "div", "card__continuation");
  const notice = part(node, "div", "card__notice");
  notice.setAttribute("role", "status");
  notice.setAttribute("aria-live", "polite");

  let drawn: CardView | null = null;
  let day = "";
  let late: { readonly overdue: boolean; readonly text: string; readonly sentAt: string } | null = null;
  let pressedAt: PressPoint | null = null;
  let turns: { earlier: readonly DrawnTurn[]; reply: readonly DrawnTurn[] } = { earlier: [], reply: [] };

  const popover = popovers.add({
    doc,
    shadow,
    owner: chipWrap,
    button: chip,
    show: () => {
      menu.hidden = false;
      chip.setAttribute("aria-expanded", "true");
      chipWrap.setAttribute("data-lahe-open", "true");
    },
    hide: (by) => {
      menu.hidden = true;
      chipWrap.removeAttribute("data-lahe-open");
      if (chip.getAttribute("role") === "button") chip.setAttribute("aria-expanded", "false");
      if (by === "button" || by === "escape") chip.focus();
    }
  });

  node.addEventListener("mousedown", (event) => {
    pressedAt = { clientX: event.clientX, clientY: event.clientY };
  });
  node.addEventListener("click", (event) => {
    const from = pressedAt;
    pressedAt = null;
    if (!isPressOnCard(event, from, node)) return;
    if (event.composedPath().includes(head)) on.fold(id);
    else on.activate(id);
  });
  chevron.addEventListener("click", () => {
    on.fold(id);
  });
  chip.addEventListener("click", () => {
    if (!drawn?.chip.closeable) return;
    if (popover.isOpen()) popover.close("other");
    else popover.open();
  });
  chip.addEventListener("keydown", (event) => {
    if ((event.key !== "Enter" && event.key !== " ") || !drawn?.chip.closeable) return;
    event.preventDefault();
    event.stopPropagation();
    if (popover.isOpen()) popover.close("button");
    else if (popover.open()) done.focus();
  });
  done.addEventListener("click", () => {
    popover.close("other");
    on.close(id);
  });
  quote.addEventListener("click", () => {
    toggleQuote(quote);
  });
  quote.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggleQuote(quote);
  });
  quote.addEventListener("mouseenter", () => {
    if (quote.clientHeight > 0) measureQuote(quote);
  });

  function drawTime(at: string | null): void {
    setText(time, timestampLabel(at));
    setAttribute(time, "datetime", at);
    setAttribute(time, "title", at === null ? null : fullTime(at));
  }

  function drawChip(view: ChipView): void {
    setText(chip, view.words);
    setAttribute(chip, "data-state", view.state);
    setAttribute(chip, "data-lahe-closed-by", view.closedByReviewer ? CLOSED_BY_REVIEWER : null);
    const can = view.closeable;
    setAttribute(chip, "role", can ? "button" : null);
    setAttribute(chip, "tabindex", can ? "0" : null);
    setAttribute(chip, "aria-haspopup", can ? "menu" : null);
    setAttribute(chip, "aria-expanded", can ? String(popover.isOpen()) : null);
    setAttribute(chip, "aria-label", can ? view.words + ": thread actions" : null);
    setAttribute(chip, NO_JUMP_ATTR, can ? "" : null);
    setAttribute(chipWrap, "data-lahe-tip", can ? MARK_DONE.TIP : null);
    if (!can) popover.close("other");
  }

  function drawQuote(words: string, appears: boolean): void {
    if (quote.style.display !== (words ? "" : "none")) quote.style.display = words ? "" : "none";
    const changed = setText(quote, words);
    if (changed) closeQuote(quote);
    if (words && (changed || appears)) on.quoteChanged(quote);
  }

  function drawFold(view: CardView): void {
    setAttribute(node, CARD_COLLAPSED_ATTR, view.folded ? "true" : null);
    const label = view.folded ? "Expand this thread" : "Collapse this thread";
    setAttribute(chevron, "aria-expanded", String(!view.folded));
    setAttribute(chevron, "aria-label", label);
    setAttribute(chevron, "title", label);
    setText(lineText, view.line);
  }

  function drawBadges(words: readonly string[]): void {
    if (drawn && sameWords(drawn.badges, words)) return;
    badges.replaceChildren(...words.map((each) => make("div", "badge", each)));
  }

  function drawTurn(host: HTMLElement, view: TurnView, names?: TurnNames): DrawnTurn {
    const { who, at, text, files } = view;
    const made = fillTurn(host, make, { side: "agent", who, at, text, files, ...(names ? { names } : {}) });
    host.classList.toggle("is-loud", view.loud);
    return { time: made.time, at };
  }

  function drawEarlier(views: readonly TurnView[]): readonly DrawnTurn[] {
    earlier.replaceChildren();
    return views.map((view) => drawTurn(part(earlier, "div", "agent"), view));
  }

  function drawReply(view: TurnView | null): readonly DrawnTurn[] {
    reply.replaceChildren();
    if (view) return [drawTurn(reply, view, REPLY_NAMES)];
    reply.className = "agent";
    reply.removeAttribute("data-side");
    return [];
  }

  function drawTurns(view: CardView): void {
    if (!sameTurns(drawn?.earlier ?? [], view.earlier)) turns = { ...turns, earlier: drawEarlier(view.earlier) };
    if (!sameTurns(listed(drawn?.reply ?? null), listed(view.reply))) turns = { ...turns, reply: drawReply(view.reply) };
  }

  return {
    node,
    body,
    continuation,
    quote,
    draw: (view, today) => {
      const newDay = today !== day;
      if (drawn && !newDay && sameView(drawn, view)) return false;
      setText(kind, view.kind);
      drawTime(view.at);
      drawChip(view.chip);
      setAttribute(node, "data-state", view.state);
      setAttribute(node, "data-lahe-blank", view.quiet ? "true" : null);
      setAttribute(node, HAND_EDIT_ATTR, view.handEdit ? "true" : null);
      drawQuote(view.quote, drawn?.quiet === true && !view.quiet);
      drawBadges(view.badges);
      drawTurns(view);
      if (newDay) for (const turn of [...turns.earlier, ...turns.reply]) setTurnTime(turn.time, turn.at);
      setText(notice, view.notice);
      drawFold(view);
      drawn = view;
      day = today;
      return true;
    },
    drawWait: (next) => {
      const sentAt = next.overdue ? time.title : "";
      if (late?.overdue === next.overdue && late.text === next.text && late.sentAt === sentAt) return false;
      late = { overdue: next.overdue, text: next.text, sentAt };
      setAttribute(node, CARD_LATE_ATTR, next.overdue ? "true" : null);
      setText(wait, next.text);
      setAttribute(wait, "title", sentAt || null);
      return true;
    },
    isCloseable: () => drawn?.chip.closeable === true,
    closeMenu: () => {
      popover.close("other");
    }
  };
}
