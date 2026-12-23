/*
 * read-when: The page reloads under someone who is working, or never reloads.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { INTERACTION_BUSY_MS, createReaderActivity } from "../../../../../src/browser/review-layer/boot/reader-activity.ts";
import type { ActivityEvent } from "../../../../../src/browser/review-layer/boot/reader-activity.ts";
import { GROUP, createRegistry } from "../../../../../src/browser/review-layer/listeners.ts";
import type { ListenerOptions } from "../../../../../src/browser/review-layer/listeners.ts";

function reader() {
  let now = 1000;
  const bound = new Map<string, { readonly run: (event: ActivityEvent) => void; readonly options: ListenerOptions | undefined }>();
  const listeners = createRegistry();
  const activity = createReaderActivity({
    document: {
      addEventListener: (type, run, options) => {
        bound.set(type, { run, options });
      },
      removeEventListener: (type) => {
        bound.delete(type);
      }
    },
    listeners,
    now: () => now
  });
  return {
    activity,
    bound,
    listeners,
    pass: (ms: number) => {
      now += ms;
    },
    act: (type: string, event: ActivityEvent = { isTrusted: true }) => bound.get(type)?.run(event)
  };
}

test("a key, a press, a wheel or a touch is activity, for ten seconds", () => {
  for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
    const { activity, act, pass } = reader();
    assert.equal(activity.isRecent(), false, "nobody has touched the page yet");
    assert.equal(activity.since(), Infinity);
    act(type);
    assert.equal(activity.since(), 0, type);
    pass(INTERACTION_BUSY_MS - 1);
    assert.equal(activity.isRecent(), true, type);
    pass(1);
    assert.equal(activity.isRecent(), false, type);
  }
});

test("an event that the page or Lahe made is not activity", () => {
  const { activity, act } = reader();
  act("keydown", { isTrusted: false });
  assert.equal(activity.isRecent(), false);
});

test("the wait can be read and shortened, and a wrong number changes nothing", () => {
  const { activity, act, pass } = reader();
  assert.equal(activity.busyMs(), 10000);
  assert.equal(activity.busyMs(0), 0);
  act("wheel");
  assert.equal(activity.isRecent(), false);
  assert.equal(activity.busyMs(500), 500);
  assert.equal(activity.busyMs(-1), 500);
  pass(499);
  assert.equal(activity.isRecent(), true);
});

test("it listens on the document, before the page does, in a group a remount leaves alone", () => {
  const { bound, listeners } = reader();
  assert.equal(listeners.count(GROUP.INTERACTION), 4);
  for (const { options } of bound.values()) assert.deepEqual(options, { capture: true, passive: true });
  listeners.offGroup(GROUP.INTERACTION);
  assert.equal(bound.size, 0);
});
