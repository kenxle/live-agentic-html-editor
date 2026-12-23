/*
 * read-when: Changing how often a page asks Lahe for the focus it has, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ATTENTION,
  RETURN_EVENTS,
  attentionOf,
  createAttentionWatch,
  pollIntervalFor
} from "../../../../../src/browser/review-layer/review/sync/attention.ts";
import type { AttentionDocument, AttentionWindow } from "../../../../../src/browser/review-layer/review/sync/attention.ts";

function rig() {
  const handlers = new Map<string, ((event: Event) => void)[]>();
  const add = (type: string, run: (event: Event) => void): void => {
    handlers.set(type, [...(handlers.get(type) ?? []), run]);
  };
  const remove = (type: string, run: (event: Event) => void): void => {
    handlers.set(type, (handlers.get(type) ?? []).filter((each) => each !== run));
  };
  const state = { hidden: false, focused: true, asked: 0 };
  const document: AttentionDocument = {
    get hidden() {
      return state.hidden;
    },
    hasFocus: () => {
      state.asked += 1;
      return state.focused;
    },
    addEventListener: add,
    removeEventListener: remove
  };
  const window: AttentionWindow = { addEventListener: add, removeEventListener: remove };
  const log: string[] = [];
  const watch = createAttentionWatch({
    document,
    window,
    onHide: () => log.push("hide"),
    onPersonActed: () => log.push("acted"),
    onChange: (next, was) => log.push(was + ">" + next)
  });
  const fire = (type: string, trusted = true): void => {
    const event = new Event(type);
    Object.defineProperty(event, "isTrusted", { value: trusted });
    for (const run of handlers.get(type) ?? []) run(event);
  };
  return { watch, state, log, fire, listeners: () => [...handlers.values()].flat().length };
}

test("hidden wins, a page without hasFocus counts as focused, and each attention has its pace", () => {
  assert.equal(attentionOf(null), ATTENTION.FOCUSED);
  assert.equal(attentionOf({ hidden: true, hasFocus: () => true }), ATTENTION.HIDDEN);
  assert.equal(attentionOf({ hidden: false }), ATTENTION.FOCUSED);
  assert.equal(attentionOf({ hasFocus: () => false }), ATTENTION.VISIBLE);
  assert.equal(
    attentionOf({
      hasFocus: () => {
        throw new Error("no");
      }
    }),
    ATTENTION.FOCUSED
  );
  assert.deepEqual([ATTENTION.FOCUSED, ATTENTION.VISIBLE, ATTENTION.HIDDEN].map(pollIntervalFor), [1000, 30000, null]);
});

test("a change is told once, however many events bring it, and hiding the tab is told first", () => {
  const r = rig();
  r.watch.start();
  r.state.focused = false;
  r.fire("blur");
  r.fire("blur");
  r.state.hidden = true;
  r.fire("visibilitychange");
  r.state.hidden = false;
  r.state.focused = true;
  r.fire("visibilitychange");
  r.fire("focus");
  assert.deepEqual(r.log, ["focused>visible", "hide", "visible>hidden", "hidden>focused"]);
  assert.equal(r.watch.now(), ATTENTION.FOCUSED);
});

test("while focused a key or a pointer move says only that somebody acted, and asks the document nothing", () => {
  const r = rig();
  r.watch.start();
  const asked = r.state.asked;
  for (const type of RETURN_EVENTS) r.fire(type);
  assert.equal(r.state.asked, asked);
  assert.deepEqual(r.log, ["acted", "acted", "acted"]);
});

test("a key while the page thinks it is unfocused makes it look again, and a made-up one is no person", () => {
  const r = rig();
  r.state.focused = false;
  r.watch.start();
  assert.equal(r.watch.now(), ATTENTION.VISIBLE);
  r.state.focused = true;
  r.fire("pointermove", false);
  assert.deepEqual(r.log, ["visible>focused"]);
  r.fire("keydown");
  assert.deepEqual(r.log, ["visible>focused", "acted"]);
});

test("stopping removes every listener", () => {
  const r = rig();
  r.watch.start();
  assert.ok(r.listeners() > 0);
  r.watch.stop();
  assert.equal(r.listeners(), 0);
});
