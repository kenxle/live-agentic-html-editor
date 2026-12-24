/*
 * read-when: A card in Done holds the wrong thing, or a refresh of Done is slow.
 */

import { markChrome } from "../../../../contract/markers.ts";
import { STATE, isChoice } from "../../../../contract/record.ts";
import { REPLY_STATUS } from "../../../../contract/replies.ts";
import type { Item } from "../../../../contract/record.ts";
import { displayState, toolRoundOf } from "../../../../domain/tool-round.ts";
import { choiceAnswerText } from "../choice-answer.ts";
import { maker, setAttribute, setText } from "../elements.ts";
import { CARD_ASKING_ATTR, TAB } from "../rail-names.ts";
import type { Rail } from "../rail-types.ts";
import { fillTurn } from "../turn.ts";
import type { MakeElement } from "../turn.ts";
import { FOLLOW_UP_LOOK, createMessageBox, typingIn } from "./message-box.ts";
import type { BoxPort, MessageBox } from "./message-box.ts";
import { createQuestionNode } from "./question-node.ts";
import type { QuestionNode } from "./question-node.ts";
import { createRecordMemory } from "./record-memory.ts";
import { agentTurn, noticeOf, reviewerWords } from "./reply-words.ts";
import { createThreadNode } from "./thread-node.ts";
import type { ThreadNode } from "./thread-node.ts";
import { threadView } from "./thread-view.ts";
import type { ThreadView } from "./thread-view.ts";
import { drawTurnTime } from "./turn-time.ts";

export interface DoneCards {
  draw(item: Item, day: string): void;
  handOver(item: Item): void;
  say(id: string, line: string | null): void;
  drop(live: ReadonlySet<string>): void;
  thread(id: string): HTMLElement | null;
  question(id: string): HTMLElement | null;
  questionIds(): readonly string[];
  box(id: string): MessageBox | null;
  rowCount(): number;
  lock(): void;
  clear(): void;
}

export interface DoneCardsPort {
  readonly page: Document | null;
  readonly rail: Pick<
    Rail,
    | "upsertCard" | "getCard" | "cardNode" | "attachCardNode" | "prependCardNode" | "attachCardContinuation"
    | "detachCardNode" | "releaseCard" | "setAgentMessage" | "setCardNotice"
  >;
  readonly box: (id: string) => BoxPort;
  readonly answer: (id: string, which: "use" | "keep") => void;
  readonly unpaint: (id: string) => void;
  readonly isReadOnly: () => boolean;
  readonly isRefused: (id: string) => boolean;
}

interface DoneRow {
  readonly node: HTMLElement;
  draw(item: Item): void;
}

interface Held {
  card: HTMLElement | null;
  thread: ThreadNode | null;
  box: MessageBox | null;
  question: QuestionNode | null;
  row: DoneRow | null;
}

function createDoneRow(make: MakeElement, page: Document, id: string): DoneRow {
  const node = make("div", "lahe-done-row");
  setAttribute(node, "data-lahe-item", id);
  const said = make("div", "lahe-done-said", "");
  const host = make("div", "lahe-done-turn");
  const { cap } = fillTurn(host, make, { side: "you", who: "You", bubble: said });
  const time = cap.appendChild(make("time", "turn__time", ""));
  node.appendChild(host);
  return {
    node,
    draw: (item) => {
      setText(said, reviewerWords(item, page));
      drawTurnTime(time, item.updated_at || item.created_at);
    }
  };
}

function caretIsInNote(card: HTMLElement | null): boolean {
  const note = card?.querySelector("[data-lahe-note-editor]");
  const root = note?.getRootNode();
  return root !== undefined && "activeElement" in root && root.activeElement === note;
}

export function createDoneCards(port: DoneCardsPort): DoneCards {
  const { page, rail } = port;
  const memory = createRecordMemory();
  const held = new Map<string, Held>();
  const plain = page && maker(page);
  const make: MakeElement | null = plain && ((tag, className, text) => markChrome(plain(tag, className, text)));

  function heldFor(id: string): Held {
    const known = held.get(id);
    if (known) return known;
    const made: Held = { card: null, thread: null, box: null, question: null, row: null };
    held.set(id, made);
    return made;
  }

  function takeOff(id: string, part: { readonly node: HTMLElement } | null): null {
    if (part && !rail.detachCardNode(id, part.node)) part.node.remove();
    return null;
  }

  function markAsking(id: string, asking: boolean): void {
    const card = rail.cardNode(id);
    if (card) setAttribute(card, CARD_ASKING_ATTR, asking ? "true" : null);
  }

  function putBack(id: string, mine: Held): void {
    const card = rail.cardNode(id);
    if (mine.card === card) return;
    mine.card = card;
    if (mine.thread) rail.prependCardNode(id, mine.thread.node);
    if (mine.box) rail.attachCardContinuation(id, mine.box.node);
    if (mine.question) rail.attachCardNode(id, mine.question.node);
    if (mine.row) rail.attachCardNode(id, mine.row.node);
  }

  function boxFor(id: string, build: MakeElement): MessageBox {
    const mine = heldFor(id);
    if (!mine.box) {
      mine.box = createMessageBox(build, id, FOLLOW_UP_LOOK, port.box(id));
      rail.attachCardContinuation(id, mine.box.node);
    }
    mine.box.show(true);
    return mine.box;
  }

  function carryWords(id: string, words: string, build: MakeElement): void {
    const box = boxFor(id, build);
    if (box.field.value === words) return;
    box.field.value = words;
    box.paint();
  }

  function drawThread(id: string, view: ThreadView | null, day: string, mine: Held, build: MakeElement): void {
    if (!view) {
      mine.thread = takeOff(id, mine.thread);
      return;
    }
    if (!mine.thread) {
      mine.thread = createThreadNode(build);
      rail.prependCardNode(id, mine.thread.node);
    }
    mine.thread.draw(view, day);
  }

  function drawQuestion(item: Item, mine: Held, build: MakeElement): void {
    const isAsking = item.reply?.status === REPLY_STATUS.QUESTION && toolRoundOf(item) === null;
    if (isAsking && !mine.question) {
      mine.question = createQuestionNode(build, item.id, (which) => {
        port.answer(item.id, which);
      });
      rail.attachCardNode(item.id, mine.question.node);
    }
    if (!isAsking) mine.question = takeOff(item.id, mine.question);
    mine.question?.draw(item);
    mine.question?.lock(port.isReadOnly());
    markAsking(item.id, isAsking);
  }

  function drawRow(item: Item, mine: Held, build: MakeElement, document: Document): void {
    if (!mine.row) {
      mine.row = createDoneRow(build, document, item.id);
      rail.attachCardNode(item.id, mine.row.node);
    }
    mine.row.draw(item);
  }

  function say(id: string, line: string | null): void {
    const card = rail.getCard(id);
    if (card && card.notice !== line) rail.setCardNotice(id, line);
  }

  function sayWhatItAsks(item: Item): void {
    const line = noticeOf(item);
    if (line !== undefined) say(item.id, line);
  }

  function drawAgentMessage(item: Item): void {
    const turn = agentTurn(item);
    const card = rail.getCard(item.id);
    if (card && (turn || card.agentMessage)) rail.setAgentMessage(item.id, turn);
  }

  function drawItem(item: Item, day: string): void {
    const { id } = item;
    const isHandled = displayState(item) === STATE.HANDLED;
    const mine = heldFor(id);
    const thread = threadView(item);
    if (thread || item.reply || isHandled) rail.upsertCard(item);
    putBack(id, mine);
    if (make) drawThread(id, thread, day, mine, make);
    sayWhatItAsks(item);
    if (!item.reply) mine.box = takeOff(id, mine.box);
    else if (make && toolRoundOf(item) === null) boxFor(id, make);
    if (make) drawQuestion(item, mine, make);
    drawAgentMessage(item);
    if (!isHandled) {
      mine.row = takeOff(id, mine.row);
      return;
    }
    port.unpaint(id);
    if (make && page) drawRow(item, mine, make, page);
  }

  function isDrawnOver(item: Item): boolean {
    if (!port.isRefused(item.id) && toolRoundOf(item) === null) return false;
    const card = rail.getCard(item.id);
    return card !== null && (card.state === "held" ? STATE.READY : card.state) !== displayState(item);
  }

  const besideRecord = (item: Item, day: string): string =>
    isChoice(item) ? day + "\n" + choiceAnswerText(item, page) : day;

  const idsWith = (part: "question" | "row"): readonly string[] =>
    [...held].flatMap(([id, mine]) => (mine[part] ? [id] : []));

  return {
    say,
    draw: (item, day) => {
      const beside = besideRecord(item, day);
      if (memory.isDrawn(item, rail.cardNode(item.id), beside) && !isDrawnOver(item)) {
        sayWhatItAsks(item);
        return;
      }
      drawItem(item, day);
      memory.drew(item, rail.cardNode(item.id), beside);
    },
    handOver: (item) => {
      if (!make || !item.reply || toolRoundOf(item) !== null) return;
      const card = rail.cardNode(item.id);
      const from = typingIn(card, "data-lahe-add");
      if (from) {
        boxFor(item.id, make).takeOver(from);
        return;
      }
      const left = card?.querySelector("[data-lahe-add]")?.querySelector("textarea")?.value ?? "";
      if (left.trim() !== "") carryWords(item.id, left, make);
      if (caretIsInNote(card)) boxFor(item.id, make).field.focus();
    },
    drop: (live) => {
      for (const [id, mine] of held) {
        if (live.has(id)) continue;
        memory.forget(id);
        mine.row = takeOff(id, mine.row);
        rail.releaseCard(id, TAB.DONE);
        if (rail.cardNode(id) === null && !mine.box?.field.value.trim()) held.delete(id);
      }
    },
    thread: (id) => held.get(id)?.thread?.node ?? null,
    question: (id) => held.get(id)?.question?.node ?? null,
    questionIds: () => idsWith("question"),
    box: (id) => held.get(id)?.box ?? null,
    rowCount: () => idsWith("row").length,
    lock: () => {
      for (const { box, question } of held.values()) {
        box?.paint();
        question?.lock(port.isReadOnly());
      }
    },
    clear: () => {
      for (const [id, mine] of held) {
        for (const part of [mine.row, mine.question, mine.thread, mine.box]) takeOff(id, part);
        markAsking(id, false);
      }
      held.clear();
      memory.clear();
    }
  };
}
