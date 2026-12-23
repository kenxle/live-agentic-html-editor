/*
 * read-when: A test of what hangs over the rail fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createPopovers } from "../../../../../src/browser/review-layer/rail/popover.ts";
import type { ClosedBy, Popover, PopoverGroup, PopoverOptions } from "../../../../../src/browser/review-layer/rail/popover.ts";

export function domTypesFit(doc: Document, shadow: ShadowRoot, owner: HTMLElement): PopoverOptions {
  return { doc, shadow, owner, button: owner, show: () => undefined, hide: () => undefined };
}

class Listening extends EventTarget {
  listeners = 0;
  override addEventListener(type: string, listener: (event: Event) => void, capture?: boolean): void {
    this.listeners += 1;
    super.addEventListener(type, listener, capture);
  }
  override removeEventListener(type: string, listener: (event: Event) => void, capture?: boolean): void {
    this.listeners -= 1;
    super.removeEventListener(type, listener, capture);
  }
}

interface World {
  readonly doc: Listening;
  readonly shadow: Listening & { host: EventTarget };
  readonly surfaceHost: EventTarget;
}

function world(): World {
  const surfaceHost = new EventTarget();
  const surfaceRoot = { host: surfaceHost };
  const host = Object.assign(new EventTarget(), { getRootNode: () => surfaceRoot });
  return { doc: new Listening(), shadow: Object.assign(new Listening(), { host }), surfaceHost };
}

interface Hung {
  readonly popover: Popover;
  readonly closed: ClosedBy[];
  readonly inside: EventTarget;
}

function hang(at: World, group: PopoverGroup, closesOnTab = false): Hung {
  const closed: ClosedBy[] = [];
  const inside = new EventTarget();
  const popover = group.add({
    doc: at.doc,
    shadow: at.shadow,
    owner: { contains: (node: unknown) => node === inside },
    button: { contains: () => false },
    show: () => undefined,
    hide: (by) => closed.push(by),
    closesOnTab
  });
  return { popover, closed, inside };
}

function send(on: EventTarget, type: string, extra: { key?: string; target?: EventTarget } = {}): Event {
  const event = new Event(type, { cancelable: true });
  if (extra.key !== undefined) Object.defineProperty(event, "key", { value: extra.key });
  if (extra.target !== undefined) {
    Object.defineProperty(event, "target", { value: extra.target });
    Object.defineProperty(event, "composedPath", { value: () => [extra.target] });
  }
  on.dispatchEvent(event);
  return event;
}

test("nothing is listened for while nothing is open", () => {
  const at = world();
  const { popover } = hang(at, createPopovers());
  assert.equal(at.doc.listeners + at.shadow.listeners, 0);
  assert.equal(popover.open(), true);
  assert.equal(popover.open(), false, "already open");
  assert.equal(at.doc.listeners + at.shadow.listeners, 3);
  assert.equal(popover.close("button"), true);
  assert.equal(popover.close("button"), false);
  assert.equal(at.doc.listeners + at.shadow.listeners, 0);
});

test("opening one closes the other", () => {
  const at = world();
  const group = createPopovers();
  const first = hang(at, group);
  const second = hang(at, group);
  first.popover.open();
  second.popover.open();
  assert.equal(first.popover.isOpen(), false);
  assert.deepEqual(first.closed, ["other"]);
  assert.equal(second.popover.isOpen(), true);
  group.closeAll();
  assert.deepEqual(second.closed, ["other"]);
});

test("Escape closes, and the press is swallowed", () => {
  const at = world();
  const { popover, closed } = hang(at, createPopovers());
  popover.open();
  send(at.doc, "keydown", { key: "a" });
  assert.equal(popover.isOpen(), true);
  const event = send(at.doc, "keydown", { key: "Escape" });
  assert.deepEqual(closed, ["escape"]);
  assert.equal(event.defaultPrevented, true);
});

test("Tab closes only the pieces that ask for it", () => {
  const at = world();
  const group = createPopovers();
  const staying = hang(at, group);
  staying.popover.open();
  send(at.doc, "keydown", { key: "Tab" });
  assert.equal(staying.popover.isOpen(), true);
  const leaving = hang(at, group, true);
  leaving.popover.open();
  send(at.doc, "keydown", { key: "Tab" });
  assert.deepEqual(leaving.closed, ["other"]);
});

test("a press on the page closes, and a press the document sees on a host of ours does not", () => {
  const at = world();
  const { popover, closed } = hang(at, createPopovers());
  popover.open();
  send(at.doc, "pointerdown", { target: at.shadow.host });
  send(at.doc, "pointerdown", { target: at.surfaceHost });
  assert.equal(popover.isOpen(), true, "a closed root retargets its own presses to the host");
  send(at.doc, "pointerdown", { target: new EventTarget() });
  assert.deepEqual(closed, ["outside"]);
});

test("inside the rail, a press on the owner keeps it and a press elsewhere closes it", () => {
  const at = world();
  const { popover, closed, inside } = hang(at, createPopovers());
  popover.open();
  send(at.shadow, "pointerdown", { target: inside });
  assert.equal(popover.isOpen(), true);
  send(at.shadow, "pointerdown", { target: new EventTarget() });
  assert.deepEqual(closed, ["outside"]);
});
