/*
 * read-when: Changing when a window is refused a review (window-claim.ts, window-session.ts), or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createStore } from "../../../../../src/browser/review-layer/storage/store.ts";
import type { Store } from "../../../../../src/browser/review-layer/storage/store.ts";
import { RELOAD_WAIT_MS } from "../../../../../src/browser/review-layer/storage/window-claim.ts";
import type { LockPort, WindowClaim } from "../../../../../src/browser/review-layer/storage/window-claim.ts";
import type { ListableStorage } from "../../../../../src/browser/review-layer/storage/browser-storage.ts";
import { deniedStorage, fakeStorage } from "../support/fake-storage.ts";
import { REVIEW, lockGiving } from "../support/store-fixtures.ts";

const HOLDER = "lahe.holder.v1:" + REVIEW;
const WINDOW_ID = "lahe.window.id.v1";
const LOCK = "lahe.window.v1:" + REVIEW;

interface FakeLocks extends LockPort {
  readonly requests: { name: string; wait: boolean }[];
  readonly released: number[];
  held: boolean;
  grantWaiting: () => unknown;
}

function fakeLocks(held: boolean): FakeLocks {
  const waiting: ((lock: unknown) => Promise<void> | null)[] = [];
  const locks: FakeLocks = {
    requests: [],
    released: [],
    held,
    request(name, options, answer) {
      const wait = options.ifAvailable !== true;
      locks.requests.push({ name, wait });
      if (wait && locks.held) {
        waiting.push(answer);
        return new Promise(() => {});
      }
      if (locks.held) return Promise.resolve(answer(null));
      locks.held = true;
      const number = locks.requests.length;
      const keeping = answer({ name }) ?? Promise.resolve();
      return keeping.then(() => {
        locks.held = false;
        locks.released.push(number);
      });
    },
    grantWaiting() {
      locks.held = false;
      return waiting.shift()?.({ name: "granted" });
    }
  };
  return locks;
}

function pageAt(t: TestContext, pathname: string): void {
  Object.defineProperty(globalThis, "location", { configurable: true, value: { pathname } });
  t.after(() => Reflect.deleteProperty(globalThis, "location"));
}

function claimStore(backing: ListableStorage, locks: LockPort | null, sessionBacking = fakeStorage()): Store {
  return createStore({ backing, locks, sessionBacking });
}

const heldBy = (windowId: string, extra: Readonly<Record<string, unknown>> = {}): string =>
  JSON.stringify({ window_id: windowId, since: null, path: "/docs/report.html", ...extra });

async function settledNow(claim: Promise<WindowClaim>): Promise<WindowClaim | "waiting"> {
  let got: WindowClaim | "waiting" = "waiting";
  void claim.then((value) => {
    got = value;
  });
  for (let n = 0; n < 10; n += 1) await Promise.resolve();
  return got;
}

test("the window id is minted once per tab and kept in session storage", () => {
  const session = fakeStorage();
  const first = claimStore(fakeStorage(), null, session);
  assert.match(first.windowId, /^win_/);
  assert.equal(session.values.get(WINDOW_ID), first.windowId);
  assert.equal(claimStore(fakeStorage(), null, session).windowId, first.windowId);
  const denied = createStore({ backing: fakeStorage(), locks: null, sessionBacking: deniedStorage() });
  assert.match(denied.windowId, /^win_/);
});

test("the helper's secret is kept per review in session storage, and never throws", () => {
  const session = fakeStorage();
  const store = claimStore(fakeStorage(), null, session);
  assert.equal(store.sessionSecretFor(REVIEW), null);
  store.rememberSessionSecret(REVIEW, "s3cret");
  assert.equal(session.values.get("lahe.session.v1:" + REVIEW), "s3cret");
  assert.equal(store.sessionSecretFor(REVIEW), "s3cret");
  assert.equal(store.sessionSecretFor("other"), null);
  store.rememberSessionSecret(REVIEW, null);
  assert.equal(store.sessionSecretFor(REVIEW), null);
  const denied = createStore({ backing: fakeStorage(), locks: null, sessionBacking: deniedStorage() });
  assert.doesNotThrow(() => { denied.rememberSessionSecret(REVIEW, "x"); });
  assert.equal(denied.sessionSecretFor(REVIEW), null);
});

test("with no Web Locks, or a failing request, the claim is acquired unchecked", async () => {
  const failing: LockPort = { request: () => Promise.reject(new Error("no")) };
  const throwing: LockPort = {
    request: () => {
      throw new Error("no");
    }
  };
  for (const locks of [null, failing, throwing]) {
    const claim = await claimStore(fakeStorage(), locks).claimWindow(REVIEW);
    assert.equal(claim.acquired, true);
    assert.equal(claim.unchecked, true);
  }
});

test("a free lock is taken, recorded, and kept until release", async (t) => {
  pageAt(t, "/docs/report.html");
  const storage = fakeStorage();
  const locks = fakeLocks(false);
  const store = claimStore(storage, locks);
  const claim = await store.claimWindow(REVIEW);
  assert.equal(claim.acquired, true);
  assert.equal(claim.unchecked, false);
  assert.equal(claim.failure, null);
  assert.equal(claim.reason, null);
  assert.deepEqual(locks.requests, [{ name: LOCK, wait: false }]);
  const holder: unknown = JSON.parse(storage.values.get(HOLDER) ?? "");
  assert.deepEqual(holder, claim.holder);
  assert.equal(claim.holder.window_id, store.windowId);
  assert.equal(claim.holder.path, "/docs/report.html");
  assert.ok(Date.parse(claim.holder.since ?? "") > 0);
  assert.deepEqual(locks.released, []);
  store.releaseWindow(REVIEW);
  await Promise.resolve();
  assert.deepEqual(locks.released, [1]);
  assert.equal(storage.values.has(HOLDER), false);
  assert.doesNotThrow(() => { store.releaseWindow(REVIEW); });
});

test("release leaves another window's holder record", () => {
  const storage = fakeStorage({ [HOLDER]: heldBy("win_other") });
  claimStore(storage, fakeLocks(true)).releaseWindow(REVIEW);
  assert.ok(storage.values.has(HOLDER));
});

test("a lock held by another window refuses at once, naming it", async () => {
  const since = new Date(Date.now() - 4 * 60 * 1000).toISOString();
  const storage = fakeStorage({ [HOLDER]: heldBy("win_other", { since }) });
  const locks = fakeLocks(true);
  const claim = await claimStore(storage, locks).claimWindow(REVIEW);
  const where = "the window on docs/report.html, open for the last 4 minutes";
  assert.equal(claim.acquired, false);
  assert.equal(claim.reason, "This review is already open in " + where + ".");
  assert.equal(claim.failure.code, "SECOND_WINDOW_REFUSED");
  assert.equal(claim.failure.detail, where);
  assert.equal(locks.requests.length, 1);
});

test("the refusal leaves out what the record does not say", async () => {
  const cases: [string | null, string][] = [
    [JSON.stringify({ window_id: "w", path: "/" }), "the window on /"],
    [JSON.stringify({ window_id: "w", path: "/notes/index.html" }), "the window on notes/index.html"],
    [JSON.stringify({ window_id: "w" }), "the window"],
    [null, "another window"],
    ["{no", "another window"],
    ['"text"', "another window"]
  ];
  for (const [value, where] of cases) {
    const storage = fakeStorage(value === null ? {} : { [HOLDER]: value });
    const claim = await claimStore(storage, lockGiving(false)).claimWindow(REVIEW);
    assert.equal(claim.failure?.detail, where, String(value));
  }
});

test("a holder record that cannot be written or read never stops the claim", async () => {
  const refused = fakeStorage();
  refused.refuse = HOLDER;
  assert.equal((await claimStore(refused, fakeLocks(false)).claimWindow(REVIEW)).acquired, true);
  const unreadable = fakeStorage({ [HOLDER]: "{no" });
  assert.equal((await claimStore(unreadable, fakeLocks(true)).claimWindow(REVIEW)).acquired, false);
  assert.equal((await claimStore(refused, null).claimWindow(REVIEW)).acquired, true);
});

test("a reload waits for the old page's lock, and is acquired when it comes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const session = fakeStorage({ [WINDOW_ID]: "win_mine" });
  const storage = fakeStorage({ [HOLDER]: heldBy("win_mine") });
  const locks = fakeLocks(true);
  const claim = claimStore(storage, locks, session).claimWindow(REVIEW);
  assert.equal(await settledNow(claim), "waiting");
  assert.deepEqual(locks.requests.map((one) => one.wait), [false, true]);
  t.mock.timers.tick(RELOAD_WAIT_MS - 1);
  assert.equal(await settledNow(claim), "waiting");
  const kept = locks.grantWaiting();
  assert.ok(kept instanceof Promise);
  const got = await claim;
  assert.equal(got.acquired, true);
  t.mock.timers.tick(10);
});

test("a second live tab with a copied window id is refused after the wait, and gives a late grant back", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const session = fakeStorage({ [WINDOW_ID]: "win_mine" });
  const storage = fakeStorage({ [HOLDER]: heldBy("win_mine") });
  const locks = fakeLocks(true);
  const claim = claimStore(storage, locks, session).claimWindow(REVIEW);
  await settledNow(claim);
  t.mock.timers.tick(RELOAD_WAIT_MS);
  const got = await claim;
  assert.equal(got.acquired, false);
  assert.match(got.reason, /docs\/report\.html/);
  assert.equal(locks.grantWaiting(), null);
});

test("a later claim never waits: it answers when this page holds the lock, else asks once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const session = fakeStorage({ [WINDOW_ID]: "win_mine" });
  const locks = fakeLocks(false);
  const storage = fakeStorage();
  const store = claimStore(storage, locks, session);
  await store.claimWindow(REVIEW);
  const again = await store.claimWindow(REVIEW);
  assert.equal(again.acquired, true);
  assert.equal(again.unchecked, false);
  assert.equal(locks.requests.length, 1, "it did not ask for its own lock");

  store.releaseWindow(REVIEW);
  await Promise.resolve();
  locks.held = true;
  storage.values.set(HOLDER, heldBy("win_mine"));
  const refused = await settledNow(store.claimWindow(REVIEW));
  assert.notEqual(refused, "waiting");
  assert.equal(refused !== "waiting" && refused.acquired, false);
  assert.equal(locks.requests.length, 2);
});

test("RELOAD_WAIT_MS is five seconds", () => {
  assert.equal(RELOAD_WAIT_MS, 5000);
});
