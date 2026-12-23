/*
 * read-when: Changing how an edit's card is built, or its Undo button.
 */

import { setAttribute, setHidden, setText } from "../elements.ts";
import type { MakeElement } from "../turn.ts";
import type { EditView } from "./edit-view.ts";

export interface EditRow {
  readonly node: HTMLElement;
  draw(view: EditView): void;
  say(refusal: string): void;
  release(): void;
}

const UNDO_TITLE = "Put this region back the way the page had it, and drop this record.";
const UNDO_MISSING_TITLE = "Undo needs the editing surface, which is not on this page.";

export function createEditRow(make: MakeElement, id: string, undo: (() => void) | null): EditRow {
  const node = make("div", "lahe-edits");
  setAttribute(node, "data-lahe-edit-row", id);
  const said = make("p", "lahe-edits__said", "");

  const run = make("div", "lahe-edits__run");
  const first = make("p", "lahe-edits__run-first", "");
  setAttribute(first, "data-lahe-run-first", "");
  const second = make("p", "lahe-edits__run-second", "");
  setAttribute(second, "data-lahe-run-second", "");
  run.appendChild(first);
  run.appendChild(second);
  run.hidden = true;

  const pair = make("div", "lahe-edits__pair");
  const before = make("p", "lahe-edits__before", "");
  const after = make("p", "lahe-edits__after", "");
  pair.appendChild(before);
  pair.appendChild(after);

  const blocks = make("ol", "lahe-edits__blocks");
  setAttribute(blocks, "aria-label", "New blocks");
  blocks.hidden = true;

  const structure = make("p", "lahe-edits__structure", "");
  const failed = make("p", "lahe-edits__failed", "");
  setAttribute(failed, "data-lahe-undo-failed", "");

  const actions = make("div", "cardacts");
  const button = make("button", "cardact cardact--quiet", "Undo");
  setAttribute(button, "type", "button");
  setAttribute(button, "data-lahe-act", "undo");
  setAttribute(button, "title", undo ? UNDO_TITLE : UNDO_MISSING_TITLE);
  if (undo) button.addEventListener("click", undo);
  else setAttribute(button, "disabled", "");
  actions.appendChild(button);

  for (const part of [said, run, pair, blocks, structure, failed, actions]) node.appendChild(part);

  function drawBlocks(summary: EditView["run"]): void {
    if (!setAttribute(blocks, "data-lahe-run-key", summary ? JSON.stringify(summary.blocks) : "")) return;
    blocks.textContent = "";
    for (const block of summary?.blocks ?? []) {
      const item = make("li", "lahe-edits__block");
      setAttribute(item, "data-lahe-run-block", block.moved ? "moved" : "new");
      const label = make("span", "lahe-edits__block-label", block.moved ? block.label + ", moved" : block.label);
      setAttribute(label, "data-lahe-run-label", "");
      const words = make("span", "lahe-edits__block-words", block.text);
      setAttribute(words, "data-lahe-run-words", "");
      item.appendChild(label);
      item.appendChild(words);
      blocks.appendChild(item);
    }
  }

  return {
    node,
    draw: (view) => {
      setAttribute(node, "data-kind", view.kind);
      setText(before, view.pair?.before ?? "");
      setText(after, view.pair?.after ?? "");
      setAttribute(after, "data-empty", view.pair?.emptyAfter ? "true" : "false");
      setHidden(pair, !view.pair);
      setText(structure, view.structure);
      setText(said, view.said);
      setHidden(run, !view.run);
      setHidden(blocks, !view.run);
      setText(first, view.run?.first ?? "");
      setText(second, view.run?.second ?? "");
      drawBlocks(view.run);
    },
    say: (refusal) => {
      setText(failed, refusal);
    },
    release: () => {
      button.blur();
    }
  };
}
