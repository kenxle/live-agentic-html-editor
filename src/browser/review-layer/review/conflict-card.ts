/*
 * read-when: Changing how the two versions look on a card.
 */

export type ConflictChoice = "keep_mine" | "take_theirs";
export interface RunNote {
  readonly line: string;
  readonly blocks: readonly { readonly tag: string; readonly words: string }[];
}
export interface ConflictView {
  readonly yours: string | null;
  readonly theirs: string;
  readonly run: RunNote | null;
  readonly takeLabel: string;
}
type Side = "yours" | "theirs";

export const CONFLICT_TITLE = "Which version stands?";
export const TAKE_THEIRS_LABEL = "Take the page's";
export const TAKE_THEIRS_RUN_LABEL = "Take the page's, keep my new text";

const KEEP_MINE_LABEL = "Keep mine";
const SIDE_LABEL: { readonly [Name in Side]: string } = { yours: "Your version", theirs: "On the page now" };
const STYLE = [
  "[data-lahe-conflict]{display:flex;flex-direction:column;gap:9px;",
  "border-top:1px solid var(--line-soft);padding-top:9px}",
  "[data-lahe-conflict][hidden]{display:none}",
  "[data-lahe-conflict-title]{font-size:12.5px;font-weight:600;line-height:1.45;color:var(--ink)}",
  "[data-lahe-conflict-sides]{display:flex;flex-direction:column;gap:8px}",
  "[data-lahe-conflict-side]{padding-left:9px;border-left:2px solid var(--line);",
  "display:flex;flex-direction:column;gap:3px}",
  "[data-lahe-conflict-side='yours']{border-left-color:var(--accent)}",
  "[data-lahe-conflict-label]{font-size:10px;font-weight:600;letter-spacing:.08em;",
  "text-transform:uppercase;color:var(--ink-faint)}",
  "[data-lahe-conflict-side='yours'] [data-lahe-conflict-label]{color:var(--accent-ink)}",
  "[data-lahe-conflict-text]{font-size:12.5px;line-height:1.45;color:var(--ink-soft);",
  "white-space:pre-wrap;overflow-wrap:anywhere}",
  "[data-lahe-conflict-side='yours'] [data-lahe-conflict-text]{color:var(--ink)}",
  "[data-lahe-conflict-diff]{background:var(--accent-wash);border-radius:3px;",
  "padding:0 2px;box-shadow:0 1px 0 var(--accent)}",
  "[data-lahe-conflict-side='theirs'] [data-lahe-conflict-diff]{background:var(--warn-wash);",
  "box-shadow:0 1px 0 var(--warn)}",
  "[data-lahe-conflict-run]{display:flex;flex-direction:column;gap:3px;padding-left:9px;",
  "border-left:2px solid var(--accent)}",
  "[data-lahe-conflict-run-line]{font-size:12.5px;line-height:1.45;color:var(--ink-soft)}",
  "[data-lahe-conflict-run-block]{font-size:12.5px;line-height:1.45;color:var(--ink);overflow-wrap:anywhere}"
].join("");

function box(doc: Document, attribute: string, value: string, ...children: readonly (Node | string)[]): HTMLElement {
  const made = doc.createElement("div");
  made.setAttribute(attribute, value);
  made.append(...children);
  return made;
}

function sideBox(doc: Document, side: Side): HTMLElement {
  const label = box(doc, "data-lahe-conflict-label", "", SIDE_LABEL[side]);
  return box(doc, "data-lahe-conflict-side", side, label, box(doc, "data-lahe-conflict-text", ""));
}

export function makeConflictNode(doc: Document, id: string, choose: (id: string, choice: ConflictChoice) => void): HTMLElement {
  const button = (label: string, choice: ConflictChoice): HTMLElement => {
    const made = doc.createElement("button");
    made.className = "cardact";
    made.setAttribute("type", "button");
    made.setAttribute("data-lahe-conflict-choice", choice);
    made.textContent = label;
    made.addEventListener("click", () => {
      choose(id, choice);
    });
    return made;
  };
  const style = doc.createElement("style");
  style.textContent = STYLE;
  const sides = box(doc, "data-lahe-conflict-sides", "", sideBox(doc, "yours"), sideBox(doc, "theirs"));
  const actions = box(doc, "data-lahe-conflict-actions", "", button(KEEP_MINE_LABEL, "keep_mine"), button(TAKE_THEIRS_LABEL, "take_theirs"));
  actions.className = "cardacts";
  return box(doc, "data-lahe-conflict", id, box(doc, "data-lahe-conflict-title", ""), sides, actions, style);
}

export function commonEnds(a: string, b: string): { readonly head: string; readonly tail: string } {
  const most = Math.min(a.length, b.length);
  let head = 0;
  while (head < most && a.charAt(head) === b.charAt(head)) head += 1;
  let tail = 0;
  while (tail < most - head && a.charAt(a.length - 1 - tail) === b.charAt(b.length - 1 - tail)) tail += 1;
  return { head: a.slice(0, head), tail: a.slice(a.length - tail) };
}

function fillSide(node: HTMLElement, side: Side, text: string, other: string): void {
  const body = node.querySelector('[data-lahe-conflict-side="' + side + '"] [data-lahe-conflict-text]');
  if (!body) return;
  const { head, tail } = commonEnds(text, other);
  const middle = text.slice(head.length, text.length - tail.length);
  const mark = node.ownerDocument.createElement("span");
  mark.setAttribute("data-lahe-conflict-diff", "");
  mark.textContent = middle;
  body.replaceChildren(...[head, middle && mark, tail].filter((part) => part !== ""));
}

function fillTitle(node: HTMLElement, title: string): void {
  const line = node.querySelector("[data-lahe-conflict-title]");
  if (line) line.textContent = title;
}

function runBox(doc: Document, { line, blocks }: RunNote): HTMLElement {
  const rows = blocks.map(({ tag, words }) => box(doc, "data-lahe-conflict-run-block", tag, words));
  return box(doc, "data-lahe-conflict-run", "", box(doc, "data-lahe-conflict-run-line", "", line), ...rows);
}

export function fillConflictNode(node: HTMLElement, { yours, theirs, run, takeLabel }: ConflictView): void {
  fillTitle(node, CONFLICT_TITLE);
  fillSide(node, "yours", yours ?? "", theirs);
  fillSide(node, "theirs", theirs, yours ?? "");
  node.querySelector("[data-lahe-conflict-run]")?.remove();
  if (run) node.querySelector("[data-lahe-conflict-actions]")?.before(runBox(node.ownerDocument, run));
  const take = node.querySelector('[data-lahe-conflict-choice="take_theirs"]');
  if (take) take.textContent = takeLabel;
  node.removeAttribute("hidden");
}

export function blankConflictNode(node: HTMLElement): void {
  fillTitle(node, "");
  fillSide(node, "yours", "", "");
  fillSide(node, "theirs", "", "");
  node.setAttribute("hidden", "hidden");
}
