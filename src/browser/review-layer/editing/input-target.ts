/*
 * read-when: A change that reaches outside the open edit gets through, or one inside it is refused.
 */

import { isAtEnd, isAtStart, liveRange } from "./edit-caret.ts";
import type { CaretView } from "./edit-caret.ts";
import type { InputFacts } from "./key-rules.ts";
import type { OpenBlocks } from "./open-blocks.ts";

type Ends = Pick<Range, "startContainer" | "startOffset" | "endContainer" | "endOffset">;
interface DropPage {
  caretRangeFromPoint?(x: number, y: number): Range | null;
  caretPositionFromPoint?(x: number, y: number): { readonly offsetNode: Node; readonly offset: number } | null;
}
export interface InputTarget {
  isWithin: (range: Ends) => boolean;
  startOf: (event: InputEvent) => Node | null;
  factsOf: (event: InputEvent, pressed: Pick<InputFacts, "isComposing" | "isShiftEnter">) => InputFacts;
}

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

function shownNodeAt(container: Node, index: number, onward: "nextSibling" | "previousSibling"): Node | null {
  let node: Node | null = container.nodeType === ELEMENT_NODE ? (container.childNodes[index] ?? null) : container;
  while (node?.nodeType === TEXT_NODE && !/\S/.test(node.nodeValue ?? "")) node = node[onward];
  return node;
}

export function plainTextOf(transfer: DataTransfer | null): string {
  return transfer?.getData("text/plain") ?? "";
}

export function pointIn(page: Document, { clientX, clientY }: DragEvent): Pick<Range, "startContainer" | "startOffset"> | null {
  const from: DropPage = page;
  if (from.caretRangeFromPoint) return from.caretRangeFromPoint(clientX, clientY);
  const at = from.caretPositionFromPoint?.(clientX, clientY);
  return at ? { startContainer: at.offsetNode, startOffset: at.offset } : null;
}

export function createInputTarget(
  view: CaretView,
  blocks: Pick<OpenBlocks, "blockAt">,
  { unitAt, unitBeside }: Pick<OpenBlocks, "unitAt" | "unitBeside">
): InputTarget {
  const holds = (node: Node | null): boolean => blocks.blockAt(node) !== null;
  const isWithin = ({ startContainer, endContainer }: Ends): boolean => holds(startContainer) && holds(endContainer);
  const covers = ({ startContainer, startOffset, endContainer, endOffset }: Ends): boolean =>
    (holds(startContainer) || holds(shownNodeAt(startContainer, startOffset, "nextSibling"))) &&
    (holds(endContainer) || holds(shownNodeAt(endContainer, endOffset - 1, "previousSibling")));
  const targetOf = (event: InputEvent): Ends | null => event.getTargetRanges()[0] ?? liveRange(view);

  const factsOf: InputTarget["factsOf"] = (event, pressed) => {
    const range = liveRange(view);
    const target = targetOf(event);
    const isInside = range !== null && target !== null && isWithin(range) && (range.collapsed ? isWithin(target) : covers(target));
    const unit = isInside ? unitAt(range.startContainer) : null;
    const last = isInside ? unitAt(range.endContainer) : null;
    const facts = { ...pressed, inputType: event.inputType, isCollapsed: range?.collapsed ?? true };
    if (!isInside || !unit || !last) {
      return { ...facts, isInSession: false, spansUnits: false, atUnitStart: false, atUnitEnd: false, isFirstUnit: true, isLastUnit: true };
    }
    return {
      ...facts,
      isInSession: true,
      spansUnits: last !== unit || !isWithin(target),
      atUnitStart: isAtStart(range, unit),
      atUnitEnd: isAtEnd(range, unit),
      isFirstUnit: !unitBeside(unit, "previous"),
      isLastUnit: !unitBeside(unit, "next")
    };
  };

  return { isWithin, startOf: (event) => targetOf(event)?.startContainer ?? null, factsOf };
}
