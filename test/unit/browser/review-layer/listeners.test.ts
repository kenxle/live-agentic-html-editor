/*
 * read-when: Changing src/browser/review-layer/listeners.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { GROUP, count, createRegistry, on, shared } from "../../../../src/browser/review-layer/listeners.ts";
import type { ListenerOptions, ListenerTarget } from "../../../../src/browser/review-layer/listeners.ts";

interface Call {
  readonly op: "add" | "remove";
  readonly type: string;
  readonly handler: (event: string) => void;
  readonly options: ListenerOptions | undefined;
}

function fakeTarget(removeThrows = false): ListenerTarget<string> & { readonly calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    addEventListener(type, handler, options) {
      calls.push({ op: "add", type, handler, options });
    },
    removeEventListener(type, handler, options) {
      calls.push({ op: "remove", type, handler, options });
      if (removeThrows) throw new Error("detached");
    }
  };
}

function handler(): void {
  return;
}

test("the groups are spelled once", () => {
  assert.deepEqual(GROUP, {
    DOCUMENT: "document",
    OVERLAY: "overlay",
    NAVIGATION: "navigation",
    STORAGE: "storage",
    NETWORK: "network",
    COMMENTS: "comments",
    EDITING: "editing",
    INTERACTION: "interaction",
    PRESENT: "present",
    CHOICES: "choices"
  });
});

test("a new registry holds nothing", () => {
  const registry = createRegistry();
  assert.equal(registry.count(), 0);
  assert.deepEqual(registry.groups(), {});
});

test("on binds once with exactly the three values and counts the entry", () => {
  const registry = createRegistry();
  const target = fakeTarget();
  const options = { capture: true, passive: true };
  const handle = registry.on(target, "click", handler, options, GROUP.DOCUMENT);
  assert.equal(typeof handle.off, "function");
  assert.equal(target.calls.length, 1);
  assert.equal(target.calls[0]?.op, "add");
  assert.equal(target.calls[0].type, "click");
  assert.equal(target.calls[0].handler, handler);
  assert.equal(target.calls[0].options, options);
  assert.equal(registry.count(), 1);
  assert.equal(registry.count(GROUP.DOCUMENT), 1);
  assert.equal(registry.count(GROUP.EDITING), 0);
});

test("on refuses a target, type or handler it cannot bind, and binds nothing", () => {
  const registry = createRegistry();
  const target = fakeTarget();
  const bind: unknown = registry.on.bind(registry);
  const call = (...args: unknown[]): void => {
    if (typeof bind !== "function") throw new Error("no on");
    Reflect.apply(bind, registry, args);
  };
  assert.throws(() => { call(null, "click", handler, undefined, "document"); }, TypeError);
  assert.throws(() => { call({}, "click", handler, undefined, "document"); }, TypeError);
  assert.throws(() => { call(target, "", handler, undefined, "document"); }, TypeError);
  assert.throws(() => { call(target, 7, handler, undefined, "document"); }, TypeError);
  assert.throws(() => { call(target, "click", "not a function", undefined, "document"); }, TypeError);
  assert.equal(target.calls.length, 0);
  assert.equal(registry.count(), 0);
});

test("off removes with the same three values, once", () => {
  const registry = createRegistry();
  const target = fakeTarget();
  const handle = registry.on(target, "keydown", handler, true, GROUP.COMMENTS);
  handle.off();
  handle.off();
  assert.equal(target.calls.length, 2);
  assert.equal(target.calls[1]?.op, "remove");
  assert.equal(target.calls[1].type, "keydown");
  assert.equal(target.calls[1].handler, handler);
  assert.equal(target.calls[1].options, true);
  assert.equal(registry.count(), 0);
});

test("a removeEventListener that throws still drops the entry", () => {
  const registry = createRegistry();
  const one = registry.on(fakeTarget(true), "a", handler, undefined, GROUP.DOCUMENT);
  registry.on(fakeTarget(true), "b", handler, undefined, GROUP.EDITING);
  registry.on(fakeTarget(true), "c", handler, undefined, GROUP.NETWORK);
  one.off();
  assert.equal(registry.offGroup(GROUP.EDITING), 1);
  assert.equal(registry.offAll(), 1);
  assert.equal(registry.count(), 0);
});

test("offGroup removes only its group, and offAll removes the rest", () => {
  const registry = createRegistry();
  const target = fakeTarget();
  registry.on(target, "a", handler, undefined, GROUP.COMMENTS);
  registry.on(target, "b", handler, undefined, GROUP.EDITING);
  registry.on(target, "c", handler, undefined, GROUP.COMMENTS);
  assert.equal(registry.offGroup(GROUP.COMMENTS), 2);
  assert.equal(registry.offGroup(GROUP.COMMENTS), 0);
  assert.equal(target.calls.filter((c) => c.op === "remove").length, 2);
  assert.equal(registry.count(), 1);
  registry.on(target, "d", handler, undefined, GROUP.PRESENT);
  assert.equal(registry.offAll(), 2);
  assert.equal(registry.count(), 0);
  assert.equal(target.calls.filter((c) => c.op === "remove").length, 4);
});

test("groups is a fresh count per group that has entries", () => {
  const registry = createRegistry();
  const target = fakeTarget();
  registry.on(target, "a", handler, undefined, GROUP.COMMENTS);
  registry.on(target, "b", handler, undefined, GROUP.COMMENTS);
  registry.on(target, "c", handler, undefined, GROUP.CHOICES);
  assert.deepEqual(registry.groups(), { comments: 2, choices: 1 });
  const seen = registry.groups();
  seen.comments = 40;
  delete seen.choices;
  assert.deepEqual(registry.groups(), { comments: 2, choices: 1 });
});

test("every call is its own entry, and two registries share none", () => {
  const first = createRegistry();
  const second = createRegistry();
  const target = fakeTarget();
  first.on(target, "a", handler, undefined, GROUP.DOCUMENT);
  first.on(target, "a", handler, undefined, GROUP.DOCUMENT);
  assert.equal(first.count(), 2);
  assert.equal(second.count(), 0);
});

test("the module's on and count act on the page's one registry", () => {
  const before = shared.count();
  const target = fakeTarget();
  const viaModule = on(target, "a", handler, undefined, GROUP.STORAGE);
  assert.equal(shared.count(), before + 1);
  const viaShared = shared.on(target, "b", handler, undefined, GROUP.STORAGE);
  assert.equal(count(), before + 2);
  assert.equal(count(GROUP.STORAGE), 2);
  viaModule.off();
  viaShared.off();
  assert.equal(count(), before);
});
