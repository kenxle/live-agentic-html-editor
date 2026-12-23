/*
 * read-when: A test of which toasts stand, and for how long, fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { TOAST_MS, createToastStack } from "../../../../../src/browser/review-layer/rail/toast-stack.ts";
import type { Toast, ToastClock, ToastScreen, ToastStack } from "../../../../../src/browser/review-layer/rail/toast-stack.ts";
import type { ToastGoneReason } from "../../../../../src/browser/review-layer/rail/rail-names.ts";

export function domTypesFit(view: Window): ToastClock {
  return {
    setTimeout: (run, ms) => view.setTimeout(run, ms),
    clearTimeout: (timer) => {
      view.clearTimeout(timer);
    }
  };
}

interface World {
  readonly stack: ToastStack;
  readonly drawn: { shown: readonly string[]; more: number; left: string[] };
  pass(ms: number): void;
  frame(): void;
}

function world(): World {
  let now = 0;
  let next = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  const stack = createToastStack({
    setTimeout: (run, ms) => {
      next += 1;
      timers.set(next, { at: now + ms, run });
      return next;
    },
    clearTimeout: (timer) => {
      timers.delete(timer);
    }
  });
  const drawn: { shown: readonly string[]; more: number; left: string[] } = { shown: [], more: 0, left: [] };
  const seen = new Set<string>();
  let fresh: string[] = [];
  const screen: ToastScreen = {
    draw: (shown: readonly Toast[], more: number) => {
      drawn.shown = shown.map((toast) => toast.key);
      drawn.more = more;
      for (const toast of shown) {
        if (seen.has(toast.id)) continue;
        seen.add(toast.id);
        fresh.push(toast.id);
      }
      for (const id of seen) {
        if (!shown.some((toast) => toast.id === id)) seen.delete(id);
      }
    },
    leave: (id) => drawn.left.push(id)
  };
  stack.mount(screen);
  return {
    stack,
    drawn,
    pass: (ms) => {
      now += ms;
      for (const [timer, due] of timers) {
        if (due.at > now) continue;
        timers.delete(timer);
        due.run();
      }
    },
    frame: () => {
      for (const id of fresh) stack.hold(id, false);
      fresh = [];
    }
  };
}

function keys(stack: ToastStack): string[] {
  return stack.list().map((toast) => toast.key);
}

test("a toast's ten seconds start at the first frame that drew it, not at the call", () => {
  const at = world();
  at.stack.show({ key: "a", label: "Reply", text: "done" });
  at.pass(TOAST_MS * 3);
  assert.deepEqual(keys(at.stack), ["a"], "no frame yet: nobody has seen it");
  at.frame();
  at.pass(TOAST_MS - 1);
  assert.deepEqual(keys(at.stack), ["a"]);
  at.pass(1);
  assert.deepEqual(keys(at.stack), []);
});

test("newest on top, three at most, and the rest have no clock until they are in sight", () => {
  const at = world();
  for (const key of ["a", "b", "c", "d", "e"]) {
    at.stack.show({ key, label: "Reply", text: key });
    at.frame();
  }
  assert.deepEqual(at.drawn.shown, ["e", "d", "c"]);
  assert.equal(at.drawn.more, 2);
  assert.deepEqual(at.stack.list().map((toast) => toast.armed), [true, true, true, false, false]);
  at.pass(TOAST_MS);
  assert.deepEqual(keys(at.stack), ["b", "a"]);
  at.pass(TOAST_MS);
  assert.deepEqual(keys(at.stack), ["b", "a"], "in sight again, but not drawn in a frame yet");
  at.frame();
  at.pass(TOAST_MS);
  assert.deepEqual(keys(at.stack), []);
});

test("a key is shown once for the life of the rail", () => {
  const at = world();
  const id = at.stack.show({ key: "a", label: "Reply", text: "one" });
  assert.ok(id);
  assert.equal(at.stack.show({ key: "a", label: "Reply", text: "two" }), null);
  at.stack.dismiss(id);
  assert.equal(at.stack.show({ key: "a", label: "Reply", text: "three" }), null);
  assert.equal(at.stack.report().count, 0);
});

test("a sticky toast stays, and holding one stops its clock until it is let go", () => {
  const at = world();
  at.stack.show({ key: "stays", label: "Question", text: "?", sticky: true });
  const id = at.stack.show({ key: "held", label: "Reply", text: "read me" });
  at.frame();
  assert.ok(id);
  at.pass(TOAST_MS - 1);
  at.stack.hold(id, true);
  at.pass(TOAST_MS * 5);
  assert.deepEqual(keys(at.stack), ["held", "stays"]);
  at.stack.hold(id, false);
  at.pass(TOAST_MS - 1);
  assert.deepEqual(keys(at.stack), ["held", "stays"], "it starts over");
  at.pass(1);
  assert.deepEqual(keys(at.stack), ["stays"]);
});

test("the caller hears why a toast left, and a listener that throws changes nothing", () => {
  const at = world();
  const heard: ToastGoneReason[] = [];
  const onGone = (reason: ToastGoneReason): void => {
    heard.push(reason);
    throw new Error("listener");
  };
  const first = at.stack.show({ key: "a", label: "Reply", text: "a", onGone });
  const second = at.stack.show({ key: "b", label: "Reply", text: "b", onGone });
  at.stack.show({ key: "c", label: "Reply", text: "c", onGone });
  at.frame();
  assert.ok(first && second);
  assert.equal(at.stack.dismiss(first), true);
  assert.equal(at.stack.dismiss(first), false);
  at.stack.dismiss(second, "replaced");
  at.pass(TOAST_MS);
  assert.deepEqual(heard, ["user", "replaced", "timeout"]);
  assert.equal(at.drawn.left.length, 3);
  assert.deepEqual(keys(at.stack), []);
});

test("pressing a toast takes it away and runs what it was for", () => {
  const at = world();
  let opened = 0;
  const id = at.stack.show({
    key: "a",
    label: "Reply",
    text: "a",
    onOpen: () => {
      opened += 1;
      throw new Error("cannot navigate");
    }
  });
  assert.ok(id);
  assert.equal(at.stack.open(id), true);
  assert.equal(at.stack.open(id), false);
  assert.equal(opened, 1);
  assert.deepEqual(keys(at.stack), []);
});

test("after a remount the toasts are drawn again with fresh clocks", () => {
  const at = world();
  at.stack.show({ key: "a", label: "Reply", text: "a" });
  at.frame();
  at.pass(TOAST_MS - 1);
  at.stack.unmount();
  at.pass(TOAST_MS * 2);
  assert.deepEqual(keys(at.stack), ["a"], "no clock runs with nothing drawn");
  const redrawn: string[][] = [];
  at.stack.mount({ draw: (shown) => redrawn.push(shown.map((toast) => toast.key)), leave: () => undefined });
  assert.deepEqual(redrawn, [["a"]]);
  assert.equal(at.stack.list()[0]?.armed, false);
});

test("a shorter duration applies to the clocks started after it", () => {
  const at = world();
  assert.equal(at.stack.duration(), TOAST_MS);
  assert.equal(at.stack.duration(50), 50);
  at.stack.show({ key: "a", label: "Reply", text: "a" });
  at.frame();
  at.pass(50);
  assert.deepEqual(keys(at.stack), []);
});
