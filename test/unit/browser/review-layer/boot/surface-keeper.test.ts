/*
 * read-when: The rail is gone after the page changed, or the page and Lahe fight over the host.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PUT_BACK_AT_ONCE,
  PUT_BACK_WAIT_MS,
  createSurfaceKeeper
} from "../../../../../src/browser/review-layer/boot/surface-keeper.ts";
import type { SurfaceKeeper } from "../../../../../src/browser/review-layer/boot/surface-keeper.ts";
import type { RailState } from "../../../../../src/browser/review-layer/rail/rail-types.ts";

type KeeperPage = Parameters<typeof createSurfaceKeeper>[0]["document"];

const RAIL: RailState = { collapsed: false, tab: "active", scroll: 150, focused: null };

function isPage(value: object): value is KeeperPage {
  return "documentElement" in value;
}

function isHost(value: object): value is HTMLElement {
  return "isConnected" in value;
}

function isRoot(value: object): value is ShadowRoot {
  return "addEventListener" in value;
}

function world() {
  const calls: string[] = [];
  const heard = new Map<string, () => void>();
  let now = 100000;
  let timers: { readonly id: number; readonly at: number; readonly run: () => void }[] = [];
  let made = 0;
  let pageHasFocus = false;
  let hasBody = true;
  let isIn = true;
  const host = {
    get isConnected() {
      return isIn;
    }
  };
  const field = {
    isConnected: true,
    contains: () => true,
    focus: () => {
      calls.push("focus");
    }
  };
  let focused: typeof field | null = null;
  const root = {
    get activeElement() {
      return isIn ? focused : null;
    },
    addEventListener: (type: string, run: () => void) => {
      heard.set(type, run);
    },
    removeEventListener: (type: string) => {
      heard.delete(type);
    }
  };
  const body = {
    append: () => {
      calls.push("append");
      isIn = true;
    }
  };
  const page = {
    body,
    querySelector: () => (hasBody ? body : null),
    documentElement: {
      append: () => {
        calls.push("append to html");
        isIn = true;
      }
    },
    get activeElement() {
      return pageHasFocus ? {} : page.body;
    }
  };
  if (!isPage(page) || !isHost(host) || !isRoot(root)) throw new Error("not a page");
  let scroll = 0;
  const keeper: SurfaceKeeper = createSurfaceKeeper({
    document: page,
    surface: () => ({ host, root }),
    rail: {
      root: null,
      read: () => ({ ...RAIL, scroll }),
      restore: (state) => {
        calls.push("scroll " + String(state.scroll));
      }
    },
    clock: {
      now: () => now,
      setTimeout: (run, ms) => {
        made += 1;
        timers.push({ id: made, at: now + ms, run });
        return made;
      },
      clearTimeout: (id) => {
        timers = timers.filter((timer) => timer.id !== id);
      }
    },
    again: () => {
      calls.push("again");
      keeper.putBack();
    }
  });
  return {
    keeper,
    calls,
    loseBody: () => {
      hasBody = false;
    },
    takeOut: () => {
      isIn = false;
    },
    pass: (ms: number) => {
      const until = now + ms;
      for (;;) {
        const next = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        now = next.at;
        timers = timers.filter((timer) => timer !== next);
        next.run();
      }
      now = until;
    },
    waits: () => timers.map((timer) => timer.at - now),
    scrollTo: (to: number) => {
      scroll = to;
      heard.get("scroll")?.();
    },
    focusRail: (on: boolean) => {
      focused = on ? field : null;
      heard.get(on ? "focusin" : "focusout")?.();
    },
    focusPage: () => {
      pageHasFocus = true;
    },
    listening: () => heard.size
  };
}

function fight(it: ReturnType<typeof world>, rounds: number): number {
  let back = 0;
  for (let round = 0; round < rounds; round += 1) {
    it.takeOut();
    if (it.keeper.putBack() === "put back") back += 1;
  }
  return back;
}

test("a host that is there is left alone", () => {
  const { keeper, calls } = world();
  assert.equal(keeper.isWaiting(), false);
  assert.equal(keeper.putBack(), "there");
  assert.deepEqual(calls, []);
});

test("the same host goes back into the body, or into the root element of a page that has none", () => {
  const it = world();
  it.takeOut();
  assert.equal(it.keeper.putBack(), "put back");
  assert.equal(it.calls[0], "append");
  it.loseBody();
  it.takeOut();
  it.keeper.putBack();
  assert.equal(it.calls.includes("append to html"), true);
});

test("the pane's scroll and the focus come back as they last were", () => {
  const it = world();
  it.scrollTo(40);
  it.focusRail(true);
  it.scrollTo(150);
  it.takeOut();
  it.keeper.putBack();
  assert.deepEqual(it.calls, ["append", "focus", "scroll 150"]);
});

test("the focus stays with a page that took it", () => {
  const it = world();
  it.focusRail(true);
  it.takeOut();
  it.focusPage();
  it.keeper.putBack();
  assert.equal(it.calls.includes("focus"), false);
});

test("a rail the reviewer had left does not take the focus back", async () => {
  const it = world();
  it.focusRail(true);
  it.focusRail(false);
  await Promise.resolve();
  it.takeOut();
  it.keeper.putBack();
  assert.equal(it.calls.includes("focus"), false);
});

test("the browser's own loss of focus, as the host is taken out, is not the reviewer leaving", async () => {
  const it = world();
  it.focusRail(true);
  it.takeOut();
  it.focusRail(false);
  await Promise.resolve();
  it.keeper.putBack();
  assert.equal(it.calls.includes("focus"), true);
});

test("a page that takes it out each time: five at once, then longer and longer waits, and never a longer one", () => {
  const it = world();
  assert.equal(fight(it, 3000), PUT_BACK_AT_ONCE);
  const waited: number[] = [];
  for (let turn = 0; turn < 6; turn += 1) {
    const [wait] = it.waits();
    assert.ok(wait !== undefined && it.waits().length === 1, "one timer");
    waited.push(wait);
    it.pass(wait);
    assert.equal(it.keeper.isOnPage(), true, "it goes on trying");
    assert.equal(fight(it, 3000), 0);
  }
  assert.deepEqual(waited, [...PUT_BACK_WAIT_MS, 15000, 15000]);
});

test("while it waits it says so, and another call starts no second wait", () => {
  const it = world();
  fight(it, 6);
  assert.equal(it.keeper.isOnPage(), false);
  assert.equal(it.keeper.isWaiting(), true);
  assert.equal(it.keeper.putBack(), "waiting");
  assert.equal(it.waits().length, 1);
});

test("fifteen quiet seconds after the last time, the count starts again, with no timer to say so", () => {
  const it = world();
  assert.equal(fight(it, 5), 5);
  assert.deepEqual(it.waits(), []);
  it.pass(14999);
  assert.equal(fight(it, 1), 0);
  const quiet = world();
  fight(quiet, 5);
  quiet.pass(15000);
  assert.equal(fight(quiet, 5), 5);
});

test("a slow page that rebuilds itself five times in fifteen seconds waits a quarter of a second", () => {
  const it = world();
  for (let round = 0; round < 5; round += 1) {
    assert.equal(fight(it, 1), 1);
    it.pass(2500);
  }
  assert.equal(fight(it, 1), 0);
  assert.deepEqual(it.waits(), [250]);
});

test("a page that redraws itself every two seconds has its rail most of the time", () => {
  const it = world();
  let away = 0;
  for (let redraw = 0; redraw < 60; redraw += 1) {
    if (fight(it, 1) === 0) away += it.waits()[0] ?? 0;
    it.pass(2000);
    assert.equal(it.keeper.isOnPage(), true, "redraw " + String(redraw));
  }
  assert.ok(away <= 60 * 250, String(away));
});

test("the reviewer's own act brings it back at once, whatever the wait", () => {
  const it = world();
  fight(it, 6);
  it.pass(250);
  fight(it, 1);
  assert.deepEqual(it.waits(), [1000]);
  it.keeper.bringBack();
  assert.equal(it.keeper.isOnPage(), true);
  assert.deepEqual(it.waits(), []);
  it.calls.length = 0;
  it.keeper.bringBack();
  assert.deepEqual(it.calls, [], "a host that is there is not moved");
});

test("a stop leaves no timer and no listener", () => {
  const it = world();
  fight(it, 6);
  it.keeper.stop();
  assert.deepEqual(it.waits(), []);
  assert.equal(it.listening(), 0);
});
