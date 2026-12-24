/*
 * read-when: Changing what a problem chip shows or offers.
 */

import { chipAction, isCopyable, isFolded } from "../../../contract/failures.ts";
import type { ChipAction } from "../../../contract/failure-row.ts";
import type { FailureDetail } from "../../../contract/failures.ts";
import { copyText } from "./clipboard.ts";
import type { ClipboardPort } from "./clipboard.ts";
import { createDetails, maker } from "./elements.ts";
import type { Details } from "./elements.ts";
import type { Chip, RailAction } from "./rail-types.ts";

export interface ChipRows {
  readonly node: HTMLElement;
  draw(chips: readonly Chip[]): void;
}
export interface ChipLines {
  readonly shown: readonly string[];
  readonly folded: readonly string[];
}

const DETAIL_IN_SIGHT = "CHOICE_GROUP_INERT";

function detailWords(detail: FailureDetail): string {
  if (typeof detail === "string") return detail;
  return detail ? JSON.stringify(detail) : "";
}

export function chipLines(chip: Chip): ChipLines {
  const detail = detailWords(chip.detail);
  const message = chip.message || chip.code;
  const remedy = chip.remedy ?? "";
  const said = (lines: readonly string[]): string[] => lines.filter((line) => line !== "");
  if (isFolded(chip.code)) return { shown: [message], folded: said([remedy, detail]) };
  if (chip.code === DETAIL_IN_SIGHT) return { shown: said([message, remedy, detail]), folded: [] };
  return { shown: said([message, remedy]), folded: said([detail]) };
}

interface Row {
  readonly node: HTMLElement;
  readonly drawn: string;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof value === "object" && value !== null && "then" in value && typeof value.then === "function";
}

export function createChipRows(
  doc: Document,
  clipboard: ClipboardPort | null,
  on: { act(action: RailAction): unknown; dismiss(code: string): void }
): ChipRows {
  const make = maker(doc);
  const node = make("div", "chips");
  const rows = new Map<string, Row>();
  const opened = new Set<string>();

  function actionButton(action: ChipAction): HTMLElement {
    const button = doc.createElement("button");
    button.className = "chip__action";
    button.textContent = action.label;
    button.setAttribute("type", "button");
    button.addEventListener("click", () => {
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = "Working…";
      const done = (): void => {
        button.disabled = false;
        button.textContent = action.label;
      };
      const ran = on.act(action.action);
      if (isThenable(ran)) void ran.then(done, done);
      else done();
    });
    return button;
  }

  function copyButton(text: string, more: Details | null): HTMLElement {
    const button = make("button", "chip__copy", "Copy for your agent");
    button.addEventListener("click", () => {
      void copyText(clipboard, text).then((result) => {
        if (result.ok) {
          button.textContent = "Copied";
          return;
        }
        if (more) more.node.open = true;
        button.textContent = more ? "Select the text below" : "Select the line above";
      });
    });
    return button;
  }

  function detailsFor(code: string, lines: readonly string[]): Details | null {
    if (lines.length === 0) return null;
    const more = createDetails(doc);
    more.fill(lines);
    more.node.open = opened.has(code);
    more.node.addEventListener("toggle", () => {
      if (more.node.open) opened.add(code);
      else opened.delete(code);
    });
    return more;
  }

  function rowFor(chip: Chip, lines: ChipLines): HTMLElement {
    const row = make("div", "chip");
    const text = make("div", "chip__text");
    lines.shown.forEach((line, at) => text.appendChild(make("span", at === 0 ? undefined : "chip__remedy", line)));
    const more = detailsFor(chip.code, lines.folded);
    const action = chipAction(chip.code);
    if (action) text.appendChild(actionButton(action));
    const detail = detailWords(chip.detail);
    if (detail && isCopyable(chip.code)) text.appendChild(copyButton(detail, more));
    if (more) text.appendChild(more.node);
    row.appendChild(text);
    if (chip.count > 1) row.appendChild(make("span", "chip__count", "×" + String(chip.count)));
    const dismiss = make("button", "chip__x", "×");
    dismiss.setAttribute("aria-label", "Dismiss");
    dismiss.addEventListener("click", () => {
      on.dismiss(chip.code);
    });
    row.appendChild(dismiss);
    return row;
  }

  return {
    node,
    draw: (chips) => {
      const standing = new Set(chips.map((chip) => chip.code));
      for (const [code, row] of rows) {
        if (standing.has(code)) continue;
        row.node.remove();
        rows.delete(code);
      }
      chips.forEach((chip, at) => {
        const lines = chipLines(chip);
        const drawn = JSON.stringify([lines, chip.count]);
        let row = rows.get(chip.code);
        if (row?.drawn !== drawn) {
          const next = { node: rowFor(chip, lines), drawn };
          row?.node.replaceWith(next.node);
          rows.set(chip.code, next);
          row = next;
        }
        if (node.children[at] !== row.node) node.insertBefore(row.node, node.children[at] ?? null);
      });
    }
  };
}
