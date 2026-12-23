/*
 * read-when: Changing when a rebuilt page reloads, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { BLOCK_SNAPSHOT_KEY } from "../../../../../src/browser/review-layer/review/reload/changed-blocks.ts";
import {
  RELOAD_DEBOUNCE_MS,
  RELOAD_NOTICE_MS,
  createPageReloader
} from "../../../../../src/browser/review-layer/review/reload/page-reloader.ts";
import type { PageReloader, ReloaderOptions } from "../../../../../src/browser/review-layer/review/reload/page-reloader.ts";
import { RAIL_MARKER_KEY } from "../../../../../src/browser/review-layer/review/reload/rail-marker.ts";
import { VIEWPORT_MARKER_KEY } from "../../../../../src/browser/review-layer/review/reload/reading-place.ts";
import { tabStorage } from "./fake-tab.ts";
import type { FakeTabStorage } from "./fake-tab.ts";
import { scrollPage } from "./fake-scroll.ts";

export function domTypesFit(win: Window): PageReloader {
  const options: ReloaderOptions = { review: "r", window: win, isBusy: () => false, onPageChanged: () => undefined, onPutOff: () => undefined, railState: null };
  return createPageReloader(options);
}

const T0 = "2026-08-17T10:00:00.000Z";
const T1 = "2026-08-17T10:00:05.000Z";

interface Rig {
  readonly reloader: PageReloader;
  readonly log: string[];
  readonly page: ReturnType<typeof scrollPage>;
  wait(ms: number): void;
}

function rig(
  t: TestContext,
  options: {
    readonly isBusy?: () => boolean;
    readonly onPageChanged?: () => void;
    readonly railState?: ReloaderOptions["railState"];
    readonly storage?: FakeTabStorage;
  } = {}
): Rig {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const log: string[] = [];
  const page = scrollPage({ words: ["one", "two"], ...(options.storage === undefined ? {} : { tab: options.storage }) });
  const window = Object.assign(page.window, {
    location: {
      ...page.window.location,
      reload: () => {
        log.push("reload");
      }
    }
  });
  const reloader = createPageReloader({
    review: "review-1",
    window,
    isBusy: options.isBusy ?? (() => false),
    onPageChanged: options.onPageChanged ?? (() => log.push("said")),
    onPutOff: () => log.push("put off"),
    railState: options.railState ?? null
  });
  return {
    reloader,
    log,
    page,
    wait: (ms) => {
      t.mock.timers.tick(ms);
    }
  };
}

test("a later time says so, waits, writes the place, the words and the rail, and reloads", (t) => {
  const h = rig(t, { railState: () => ({ collapsed: true, tab: "done", scroll: 0, focused: null }) });
  assert.equal(h.reloader.noteTargetMtime(T0), false);
  assert.equal(h.reloader.noteTargetMtime(T1), true);
  h.wait(RELOAD_DEBOUNCE_MS);
  assert.deepEqual(h.log, ["said"]);
  h.wait(RELOAD_NOTICE_MS);
  assert.deepEqual(h.log, ["said", "reload"]);
  const keys = [...h.page.window.sessionStorage.values.keys()];
  assert.deepEqual(keys, [VIEWPORT_MARKER_KEY, BLOCK_SNAPSHOT_KEY, RAIL_MARKER_KEY, "lahe:reloaded-from"]);
  assert.deepEqual(h.reloader.report(), { targetMtime: T1, reloadPending: false, reloadsFired: 1, reloadChecks: 1 });
});

test("one reload reads each block's words once", (t) => {
  const h = rig(t);
  h.reloader.noteTargetMtime(T0);
  h.reloader.noteTargetMtime(T1);
  h.wait(RELOAD_DEBOUNCE_MS);
  h.wait(RELOAD_NOTICE_MS);
  assert.equal(h.page.window.document.reads.text, 2);
});

test("several changes inside the wait are one reload", (t) => {
  const h = rig(t);
  h.reloader.noteTargetMtime(T0);
  for (const time of ["2026-08-17T10:00:01.000Z", "2026-08-17T10:00:02.000Z", T1]) {
    h.reloader.noteTargetMtime(time);
    h.wait(RELOAD_DEBOUNCE_MS - 1);
  }
  assert.equal(h.reloader.report().reloadChecks, 0);
  h.wait(1);
  h.wait(RELOAD_NOTICE_MS);
  assert.equal(h.reloader.report().reloadsFired, 1);
});

test("the same time and no time reload nothing", (t) => {
  const h = rig(t);
  for (const time of [T0, T0, null, T0, ""]) assert.equal(h.reloader.noteTargetMtime(time), false);
  h.wait(RELOAD_DEBOUNCE_MS * 2);
  assert.equal(h.reloader.report().reloadChecks, 0);
  assert.equal(h.reloader.report().targetMtime, T0);
});

test("busy, or a busy check that throws, puts the reload off until a later poll finds the reader done", (t) => {
  let busy: "yes" | "no" | "throws" = "yes";
  const h = rig(t, {
    isBusy: () => {
      if (busy === "throws") throw new Error("mid-remount");
      return busy === "yes";
    }
  });
  h.reloader.noteTargetMtime(T0);
  h.reloader.noteTargetMtime(T1);
  h.wait(RELOAD_DEBOUNCE_MS);
  busy = "throws";
  h.reloader.noteTargetMtime(T1);
  h.wait(0);
  assert.deepEqual(h.reloader.report(), { targetMtime: T1, reloadPending: true, reloadsFired: 0, reloadChecks: 2 });
  h.reloader.noteTargetMtime(null);
  h.wait(0);
  assert.equal(h.reloader.report().reloadChecks, 2);
  busy = "no";
  h.reloader.noteTargetMtime(T1);
  h.wait(0);
  h.wait(RELOAD_NOTICE_MS);
  assert.deepEqual(h.log, ["said", "reload"]);
});

test("a reader who starts something while the reload is being announced keeps the page, and it reloads when they are done", (t) => {
  let busy = false;
  const h = rig(t, { isBusy: () => busy });
  h.reloader.noteTargetMtime(T0);
  h.reloader.noteTargetMtime(T1);
  h.wait(RELOAD_DEBOUNCE_MS);
  busy = true;
  h.wait(RELOAD_NOTICE_MS);
  assert.deepEqual(h.log, ["said", "put off"]);
  assert.deepEqual([...h.page.window.sessionStorage.values.keys()], []);
  assert.deepEqual(h.reloader.report(), { targetMtime: T1, reloadPending: true, reloadsFired: 0, reloadChecks: 1 });
  h.reloader.noteTargetMtime(T1);
  h.wait(0);
  assert.deepEqual(h.log, ["said", "put off"]);
  busy = false;
  h.reloader.noteTargetMtime(T1);
  h.wait(0);
  h.wait(RELOAD_NOTICE_MS);
  assert.deepEqual(h.log, ["said", "put off", "said", "reload"]);
  assert.equal(h.reloader.report().reloadsFired, 1);
});

test("one thing that fails costs only itself", (t) => {
  const storage = tabStorage();
  const refusing: FakeTabStorage = {
    ...storage,
    setItem: (key, value) => {
      if (key === BLOCK_SNAPSHOT_KEY) throw new Error("full");
      storage.setItem(key, value);
    }
  };
  const h = rig(t, {
    storage: refusing,
    onPageChanged: () => {
      throw new Error("no rail");
    },
    railState: () => {
      throw new Error("no state");
    }
  });
  h.reloader.noteTargetMtime(T0);
  h.reloader.noteTargetMtime(T1);
  h.wait(RELOAD_DEBOUNCE_MS);
  h.wait(RELOAD_NOTICE_MS);
  assert.deepEqual(h.log, ["reload"]);
  assert.deepEqual([...storage.values.keys()], [VIEWPORT_MARKER_KEY, "lahe:reloaded-from"]);
});

test("stop clears the wait and the notice", (t) => {
  const h = rig(t);
  h.reloader.noteTargetMtime(T0);
  h.reloader.noteTargetMtime(T1);
  h.reloader.stop();
  h.wait(RELOAD_DEBOUNCE_MS * 2);
  assert.deepEqual(h.log, []);
  h.reloader.noteTargetMtime(T1);
  h.wait(0);
  h.reloader.stop();
  h.wait(RELOAD_NOTICE_MS);
  assert.deepEqual(h.log, ["said"]);
});
