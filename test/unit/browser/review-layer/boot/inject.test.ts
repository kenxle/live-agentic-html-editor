/*
 * read-when: Changing what a remount does, what starts one, or when Lahe comes back too often or not at all.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { CLEARED_GROUPS, install } from "../../../../../src/browser/review-layer/boot/inject.ts";
import type { InjectDocument, InjectEvent, InjectWindow, Injector } from "../../../../../src/browser/review-layer/boot/inject.ts";
import { GROUP, createRegistry } from "../../../../../src/browser/review-layer/listeners.ts";
import { FRAMEWORKS } from "../../../../../src/browser/review-layer/protection/morph-frameworks.ts";

type Handler = (event: InjectEvent) => void;

function fakeTarget(): {
  addEventListener: (type: string, handler: Handler) => void;
  removeEventListener: (type: string, handler: Handler) => void;
  fire: (type: string, facts?: Omit<InjectEvent, "type">) => void;
  types: () => string[];
} {
  const bound: { readonly type: string; readonly handler: Handler }[] = [];
  return {
    addEventListener(type, handler) {
      bound.push({ type, handler });
    },
    removeEventListener(type, handler) {
      const at = bound.findIndex((one) => one.type === type && one.handler === handler);
      if (at !== -1) bound.splice(at, 1);
    },
    fire(type, facts) {
      for (const one of bound.filter((entry) => entry.type === type)) one.handler({ ...facts, type });
    },
    types: () => bound.map((one) => one.type)
  };
}

function page(options: { readonly hasHost?: boolean } = {}) {
  let hasHost = options.hasHost ?? true;
  const calls: string[] = [];
  let isWaiting = false;
  let changed: (() => void) | null = null;
  let observing = false;
  let address = { origin: "http://app.test", pathname: "/first", href: "http://app.test/first" };
  const docTarget = fakeTarget();
  const winTarget = fakeTarget();
  const goTo = (url: string | URL | null | undefined): void => {
    if (url === null || url === undefined) return;
    const next = new URL(url, address.href);
    address = { origin: next.origin, pathname: next.pathname, href: next.href };
  };
  const browserHistory: InjectWindow["history"] = {
    pushState: (...args) => {
      goTo(args[2]);
    },
    replaceState: (...args) => {
      goTo(args[2]);
    }
  };
  const history = { ...browserHistory };
  const document: InjectDocument = {
    ...docTarget,
    documentElement: {}
  };
  const window: InjectWindow = {
    ...winTarget,
    get location() {
      return address;
    },
    history,
    MutationObserver: class {
      constructor(callback: () => void) {
        changed = callback;
      }
      observe(): void {
        observing = true;
      }
      disconnect(): void {
        observing = false;
      }
    }
  };
  const registry = createRegistry();
  return {
    document,
    window,
    docTarget,
    winTarget,
    history,
    browserHistory,
    registry,
    calls,
    removeHost: () => {
      hasHost = false;
    },
    wait: () => {
      isWaiting = true;
    },
    mutate: () => {
      if (observing) changed?.();
    },
    isObserving: () => observing,
    start(): Injector {
      const injector = install({
        document,
        window,
        registry,
        isHostOnPage: () => hasHost,
        isHostWaiting: () => isWaiting,
        ensureRoot: () => {
          calls.push("ensureRoot");
          hasHost = true;
          return true;
        },
        rebind: () => {
          calls.push("rebind " + String(registry.count(GROUP.COMMENTS)));
          registry.on(document, "keydown", () => undefined, true, GROUP.COMMENTS);
        },
        merge: () => calls.push("merge"),
        onRemount: (remount) => calls.push("told " + remount.reason)
      });
      injector.start();
      return injector;
    }
  };
}

test("a remount clears first, then puts the host back, binds, merges and asks for a pass", () => {
  const fake = page();
  const injector = fake.start();
  injector.remount("first");
  fake.calls.length = 0;
  fake.removeHost();

  const remount = injector.remount("turbo:morph");

  assert.deepEqual(fake.calls, ["ensureRoot", "rebind 0", "merge", "told turbo:morph"]);
  assert.equal(remount.replayScheduled, true);
  assert.equal(remount.rootWasMissing, true);
  assert.equal(remount.rootRecreated, true);
});

test("the groups a remount clears are the document, navigation, comment and editing ones", () => {
  assert.deepEqual([...CLEARED_GROUPS].sort(), [GROUP.DOCUMENT, GROUP.NAVIGATION, GROUP.COMMENTS, GROUP.EDITING].sort());
});

test("a hundred remounts leave the listener count where it was", () => {
  const fake = page();
  const injector = fake.start();
  injector.remount("boot-equivalent");
  const settled = fake.registry.groups();

  for (let i = 0; i < 100; i += 1) injector.remount("turbo:morph");

  assert.deepEqual(fake.registry.groups(), settled);
  assert.equal(injector.counters.remounts, 101);
  assert.ok(injector.counters.handlersCleared > 0);
});

test("the host is only rebuilt when it is gone", () => {
  const fake = page();
  const injector = fake.start();
  injector.remount("turbo:morph");
  assert.equal(injector.counters.rootsRecreated, 0);
  fake.removeHost();
  injector.remount("turbo:morph");
  assert.equal(injector.counters.rootsRecreated, 1);
});

test("every framework's morph event, a Turbo load and going back or forward remount", () => {
  const fake = page();
  const injector = fake.start();
  for (const framework of FRAMEWORKS) fake.docTarget.fire(framework.morphEvent);
  fake.docTarget.fire("turbo:load");
  fake.winTarget.fire("popstate");

  assert.deepEqual(
    injector.log().map((remount) => remount.reason),
    [...FRAMEWORKS.map((framework) => framework.morphEvent), "turbo:load", "popstate"]
  );
});

test("a fresh load's pageshow does nothing, a restored page's remounts once", () => {
  const fake = page();
  const injector = fake.start();
  fake.winTarget.fire("pageshow", { persisted: false });
  assert.equal(injector.counters.remounts, 0);

  fake.winTarget.fire("pageshow", { persisted: true });
  assert.equal(injector.counters.remounts, 1);
  assert.equal(injector.counters.bfcacheRestores, 1);
  assert.equal(injector.last()?.reason, "pageshow-persisted");
  assert.equal(injector.last()?.persisted, true);
});

test("a history call that names the same page costs nothing, twenty times over", () => {
  const fake = page();
  const injector = fake.start();
  for (let i = 0; i < 20; i += 1) fake.window.history.replaceState({}, "", "/first?at=" + String(i) + "#part");
  fake.window.history.pushState({}, "", "/first");

  assert.equal(injector.counters.remounts, 0);
  assert.equal(injector.counters.historyHooks, 21);
  assert.deepEqual(fake.calls, []);
});

test("a history call that moves to another page remounts, and only once for that page", () => {
  const fake = page();
  const injector = fake.start();
  fake.window.history.pushState({}, "", "/second");
  fake.window.history.replaceState({}, "", "/second?tab=2");
  fake.window.history.replaceState({}, "", "/first");

  assert.deepEqual(
    injector.log().map((remount) => remount.reason),
    ["history:pushState", "history:replaceState"]
  );
});

test("a history call on the same page remounts when the host has gone", () => {
  const fake = page();
  const injector = fake.start();
  fake.removeHost();
  fake.window.history.replaceState({}, "", "/first");
  assert.equal(injector.counters.remounts, 1);
});

test("after going back, the page gone to is the one history calls are compared with", () => {
  const fake = page();
  const injector = fake.start();
  fake.browserHistory.pushState({}, "", "/second");
  fake.winTarget.fire("popstate");
  fake.window.history.replaceState({}, "", "/second");
  assert.equal(injector.counters.remounts, 1);
});

test("a page change remounts only when it took the host", () => {
  const fake = page();
  const injector = fake.start();
  fake.mutate();
  assert.equal(injector.counters.remounts, 0);

  fake.removeHost();
  fake.mutate();
  assert.equal(injector.counters.remounts, 1);
  assert.equal(injector.counters.mutationFallbacks, 1);
});

test("while the host waits to go back, a page change or a history call starts nothing, and a morph still remounts", () => {
  const fake = page();
  const injector = fake.start();
  fake.removeHost();
  fake.wait();
  for (let i = 0; i < 20; i += 1) {
    fake.mutate();
    fake.history.replaceState({}, "", "/first");
  }
  assert.equal(injector.counters.remounts, 0);
  fake.docTarget.fire("turbo:morph");
  assert.equal(injector.counters.remounts, 1);
});

test("starting twice hooks and binds once", () => {
  const fake = page();
  const injector = fake.start();
  const bound = fake.registry.count();
  const hooked = fake.history.pushState;
  injector.start();
  assert.equal(fake.registry.count(), bound);
  assert.equal(fake.history.pushState, hooked);
});

test("teardown takes the observer, the history hooks and the listeners away", () => {
  const fake = page();
  const injector = fake.start();
  injector.watchForCspRefusal({ serverOrigin: "http://127.0.0.1:7817" });
  injector.teardown();

  assert.equal(fake.isObserving(), false);
  assert.equal(fake.history.pushState, fake.browserHistory.pushState);
  assert.equal(fake.history.replaceState, fake.browserHistory.replaceState);
  assert.equal(fake.registry.count(), 0);
});

test("teardown keeps a history hook the page added later, and ours does nothing more", () => {
  const fake = page();
  const injector = fake.start();
  const ours = fake.history.pushState.bind(fake.history);
  const theirs: InjectWindow["history"]["pushState"] = (...args) => {
    ours(...args);
  };
  fake.history.pushState = theirs;

  injector.teardown();
  fake.window.history.pushState({}, "", "/second");

  assert.equal(fake.history.pushState, theirs);
  assert.equal(injector.counters.remounts, 0);
});

test("only a refusal to connect to the helper is counted", () => {
  const fake = page();
  const injector = fake.start();
  injector.watchForCspRefusal({ serverOrigin: "http://127.0.0.1:7817" });
  fake.docTarget.fire("securitypolicyviolation", { effectiveDirective: "img-src", blockedURI: "http://127.0.0.1:7817/a" });
  fake.docTarget.fire("securitypolicyviolation", { effectiveDirective: "connect-src", blockedURI: "http://elsewhere.test/" });
  fake.docTarget.fire("securitypolicyviolation", { violatedDirective: "connect-src", blockedURI: "http://127.0.0.1:7817/e" });
  assert.equal(injector.counters.cspRefusals, 1);
});
