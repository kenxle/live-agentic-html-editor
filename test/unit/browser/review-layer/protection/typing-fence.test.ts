/*
 * read-when: A test of keeping the page's shortcuts out of Lahe's fields fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { fenceTypingKeys } from "../../../../../src/browser/review-layer/protection/typing-fence.ts";
import type { FenceEvent } from "../../../../../src/browser/review-layer/protection/typing-fence.ts";

export function domTypesFit(root: ShadowRoot): void {
  fenceTypingKeys(root);
}

class Field extends EventTarget {
  readonly nodeType = 1;
  readonly tagName: string;
  readonly isContentEditable: boolean;

  constructor(tagName: string, isContentEditable = false) {
    super();
    this.tagName = tagName;
    this.isContentEditable = isContentEditable;
  }
}

function fenced(): (type: string, target: EventTarget | null, path?: readonly EventTarget[]) => boolean {
  const handlers = new Map<string, (event: FenceEvent) => void>();
  fenceTypingKeys({ addEventListener: (type, handler) => void handlers.set(type, handler) });
  assert.deepEqual([...handlers.keys()], ["keydown", "keyup", "keypress"]);
  return (type, target, path = target ? [target] : []) => {
    let stopped = false;
    handlers.get(type)?.({
      target,
      composedPath: () => path,
      stopPropagation: () => {
        stopped = true;
      }
    });
    return stopped;
  };
}

test("keys from a field or an editable element stay inside, and others pass", () => {
  const press = fenced();
  for (const type of ["keydown", "keyup", "keypress"]) {
    for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) assert.equal(press(type, new Field(tag)), true, tag);
    assert.equal(press(type, new Field("DIV", true)), true, "editable");
    assert.equal(press(type, new Field("BUTTON")), false);
    assert.equal(press(type, new Field("DIV")), false);
    assert.equal(press(type, null), false);
  }
});

test("the field itself is judged, not the host the event is retargeted to", () => {
  const press = fenced();
  assert.equal(press("keydown", new Field("DIV"), [new Field("TEXTAREA"), new Field("DIV")]), true);
  assert.equal(press("keydown", new Field("TEXTAREA"), []), true, "no path: the target");
});
