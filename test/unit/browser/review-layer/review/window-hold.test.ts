/*
 * read-when: A window is wrongly told that its review is open elsewhere, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { failure } from "../../../../../src/contract/failures.ts";
import { isJsonObject } from "../../../../../src/contract/json-object.ts";
import type { JsonObject } from "../../../../../src/contract/json-object.ts";
import type { Attention } from "../../../../../src/browser/review-layer/review/sync/attention.ts";
import type { Answer, HealthAnswer } from "../../../../../src/browser/review-layer/review/sync/requests.ts";
import { createWindowHold } from "../../../../../src/browser/review-layer/review/sync/window-hold.ts";
import type { WindowClaim } from "../../../../../src/browser/review-layer/storage/window-claim.ts";

const HOLDER = { window_id: "win", since: null, path: null };
const TAKEN: WindowClaim = { acquired: true, holder: HOLDER, failure: null, reason: null, unchecked: false };
const LOCKED: WindowClaim = {
  acquired: false,
  holder: HOLDER,
  failure: failure("SECOND_WINDOW_REFUSED", "the window"),
  reason: "This review is already open in the window.",
  unchecked: false
};
const HEALTH: HealthAnswer = { answered: true, addressKnown: true, olderThanPage: null, reviewRetired: false };

type Said = "grant" | "refuse" | "depose" | "silence";

interface Claim {
  readonly at: number;
  readonly route: string;
  readonly body: JsonObject;
  readonly keepalive: boolean;
  say(said: Said, secret?: string): void;
}

function answerFor(said: Said, secret: string): Answer {
  const beats = { heartbeat_seconds: 10, quiet_heartbeat_seconds: 300 };
  switch (said) {
    case "grant":
      return { kind: "ok", status: 200, body: { granted: true, session_secret: secret, ...beats } };
    case "refuse":
      return { kind: "refused", status: 409, body: { granted: false, reason: "open elsewhere", ...beats } };
    case "depose":
      return { kind: "refused", status: 409, body: { granted: false, deposed: true, reason: "taken", ...beats } };
    case "silence":
      return { kind: "failed", reason: "Failed to fetch" };
  }
}

function rig(t: TestContext, start: { readonly say?: Said; readonly kept?: string } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000000 });
  const world: { say: Said | null; lock: WindowClaim | "never"; health: HealthAnswer; attention: Attention } = {
    say: start.say ?? "grant",
    lock: TAKEN,
    health: HEALTH,
    attention: "focused"
  };
  const tab: { secret: string | null } = { secret: start.kept ?? null };
  const claims: Claim[] = [];
  const told: string[] = [];
  const counts = { health: 0, lock: 0, heard: 0, minted: 0 };
  const hold = createWindowHold({
    review: "review-1",
    store: {
      windowId: "win",
      claimWindow: () => {
        counts.lock += 1;
        return world.lock === "never" ? new Promise(() => undefined) : Promise.resolve(world.lock);
      },
      releaseWindow: () => undefined,
      sessionSecretFor: () => tab.secret,
      rememberSessionSecret: (...[, secret]) => {
        tab.secret = secret;
      }
    },
    requests: {
      askHealth: () => {
        counts.health += 1;
        return Promise.resolve(world.health);
      },
      send: (route, ask) =>
        new Promise((resolve) => {
          const parsed: unknown = JSON.parse(ask?.body ?? "{}");
          const claim: Claim = {
            at: Date.now(),
            route,
            body: isJsonObject(parsed) ? parsed : {},
            keepalive: ask?.keepalive === true,
            say: (said, secret) => {
              counts.minted += 1;
              resolve(answerFor(said, secret ?? "secret-" + String(counts.minted)));
            }
          };
          claims.push(claim);
          if (world.say !== null) claim.say(world.say);
        })
    },
    attention: () => world.attention,
    onHealth: () => told.push("health"),
    onVersionKnown: () => told.push("version"),
    onHeard: () => {
      counts.heard += 1;
    },
    onRefused: (info) => told.push("refused " + info.refusedBy),
    onHeld: () => told.push("held"),
    onFailure: (raised) => told.push("+" + raised.code),
    onRecovered: (code) => told.push("-" + code),
    onLimit: (text) => told.push(text === null ? "note off" : "note on")
  });
  t.after(() => {
    hold.stop();
    t.mock.timers.reset();
  });
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 30; i += 1) await Promise.resolve();
  };
  return {
    world,
    tab,
    claims,
    told,
    counts,
    hold,
    settle,
    claim(index: number): Claim {
      const found = claims.at(index);
      assert.ok(found, "no claim " + String(index));
      return found;
    },
    async tick(ms: number): Promise<void> {
      for (let left = ms; left > 0; left -= 100) {
        t.mock.timers.tick(Math.min(left, 100));
        await settle();
      }
    },
    async begin(): Promise<void> {
      void hold.start();
      await settle();
    },
    look(next: Attention): void {
      world.attention = next;
      hold.attention(next);
    }
  };
}

test("a start asks the version, the lock and the server, in that order, and holds", async (t) => {
  const r = rig(t, { kept: "kept" });
  await r.begin();
  assert.deepEqual(r.told.slice(0, 2), ["health", "version"]);
  assert.equal(r.counts.lock, 1);
  assert.equal(r.claims.length, 1);
  const { claim_nonce: nonce, ...body } = r.claim(0).body;
  assert.deepEqual(body, { review: "review-1", window_id: "win", session_secret: "kept", takeover: false, quiet: false });
  assert.ok(typeof nonce === "string" && nonce.length >= 16);
  assert.deepEqual(r.hold.state(), { kind: "holding", confirmed: true });
  assert.deepEqual(r.hold.lockState(), {
    checked: true, acquired: true, holder: HOLDER, refusedBy: null, reason: null, unchecked: false, helperGranted: true
  });
  assert.equal(r.tab.secret, "secret-1");
  await r.tick(10000);
  assert.equal(r.claims.length, 2);
  assert.equal(r.claim(1).body["session_secret"], "secret-1");
  assert.equal(r.claim(1).body["claim_nonce"], nonce, "one tag for the life of the page");
});

test("one refusal at a start, then a grant: the page was never read-only", async (t) => {
  const r = rig(t, { say: "refuse" });
  await r.begin();
  assert.deepEqual(r.hold.state(), { kind: "asking" });
  assert.equal(r.hold.lockState().checked, false);
  r.world.say = "grant";
  await r.tick(1200);
  assert.equal(r.hold.lockState().helperGranted, true);
  assert.ok(!r.told.some((line) => line.startsWith("refused") || line.startsWith("+")));
});

test("three refusals at a start make it read-only, 2.4 seconds on", async (t) => {
  const r = rig(t, { say: "refuse" });
  await r.begin();
  await r.tick(2300);
  assert.equal(r.hold.isReadOnly(), false);
  await r.tick(100);
  assert.equal(r.hold.isReadOnly(), true);
  assert.equal(r.claims.length, 3);
  assert.deepEqual(r.told.slice(-2), ["+SECOND_WINDOW_REFUSED", "refused helper"]);
  assert.ok(!r.told.includes("note on"), "the server saw the other window, so nothing is hidden from it");
  assert.equal(r.hold.lockState().acquired, false);
});

test("deposed at a start counts at once", async (t) => {
  const r = rig(t, { say: "depose" });
  await r.begin();
  assert.equal(r.hold.isReadOnly(), true);
  assert.equal(r.claims.length, 1);
});

test("refused by the browser's lock: read-only at once, and the kept secret goes nowhere", async (t) => {
  const r = rig(t, { say: "refuse", kept: "a copy of the other tab's" });
  r.world.lock = LOCKED;
  await r.begin();
  assert.deepEqual(r.hold.state(), { kind: "read_only", by: "lock", reason: LOCKED.reason });
  await r.tick(60000);
  assert.ok(r.claims.length >= 5, "it goes on asking");
  assert.ok(r.claims.every((claim) => claim.body["session_secret"] === undefined));
  assert.equal(r.hold.goodbye(), null, "and it gives nobody's review back");
});

test("a page that closes while the lock has not answered does not give back the review its copied secret names", async (t) => {
  const r = rig(t, { kept: "a copy of the other tab's" });
  r.world.lock = "never";
  await r.begin();
  assert.equal(r.hold.goodbye(), null);
  assert.equal(r.claims.length, 0);
});

test("no answer at a start: it holds, with the note up, and claims properly when anything is accepted", async (t) => {
  const r = rig(t, { say: "silence" });
  await r.begin();
  assert.deepEqual(r.hold.state(), { kind: "holding", confirmed: false });
  assert.equal(r.told.at(-1), "note on");
  assert.equal(r.hold.lockState().helperGranted, false);
  r.world.say = "grant";
  r.hold.serverIsBack();
  await r.settle();
  assert.equal(r.claims.length, 2);
  assert.equal(r.told.at(-1), "note off");
  r.hold.serverIsBack();
  assert.equal(r.claims.length, 2);
});

test("a beat goes every ten seconds from the last answer, one at a time", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = null;
  await r.tick(10000);
  assert.equal(r.claims.length, 2);
  void r.hold.beat();
  await r.tick(25000);
  assert.equal(r.claims.length, 2);
  r.claim(1).say("grant");
  await r.settle();
  await r.tick(9900);
  assert.equal(r.claims.length, 2);
  await r.tick(100);
  assert.equal(r.claims.length, 3);
});

test("unanswered beats wait their turn, count for nothing, and one refusal after them is one refusal", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = "silence";
  await r.tick(60000);
  assert.ok(r.claims.length <= 7, "six a minute: " + String(r.claims.length - 1));
  r.world.say = "refuse";
  await r.tick(10000);
  r.world.say = "grant";
  await r.tick(1200);
  assert.equal(r.hold.isReadOnly(), false);
  assert.ok(!r.told.some((line) => line.startsWith("refused")));
});

test("while claims go unanswered, polls that are answered do not bring a claim each", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = "silence";
  await r.tick(10000);
  const before = r.claims.length;
  for (let i = 0; i < 30; i += 1) {
    r.hold.serverIsBack();
    await r.tick(1000);
  }
  assert.ok(r.claims.length - before <= 4, String(r.claims.length - before));
});

test("three refused beats in a row lose the review; a grant between them starts the count over", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = "refuse";
  await r.tick(11200);
  assert.equal(r.hold.refusals(), 2);
  r.world.say = "grant";
  await r.tick(1200);
  assert.equal(r.hold.refusals(), 0);
  r.world.say = "refuse";
  await r.tick(12300);
  assert.equal(r.hold.isReadOnly(), false);
  await r.tick(200);
  assert.equal(r.hold.isReadOnly(), true);
});

test("deposed by a beat is at once, and the window can take it back", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = "depose";
  await r.hold.beat();
  assert.deepEqual(r.told.slice(-2), ["+SECOND_WINDOW_REFUSED", "refused helper"]);
  r.world.say = "grant";
  assert.deepEqual(await r.hold.takeover(), { ok: true });
  assert.equal(r.claim(-1).body["takeover"], true);
  assert.equal(r.claim(-1).body["session_secret"], undefined);
  assert.equal(r.hold.isReadOnly(), false);
  assert.equal(r.told.at(-1), "held");
  assert.ok(r.told.includes("-SECOND_WINDOW_REFUSED"));
});

test("a takeover says why it failed: refused, no answer, an older server", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = "refuse";
  assert.deepEqual(await r.hold.takeover(), { ok: false, why: "refused", reason: "The helper says open elsewhere" });
  r.world.say = "silence";
  assert.deepEqual(await r.hold.takeover(), {
    ok: false,
    why: "no_answer",
    reason: "Lahe did not answer, so this window is still read-only. Try again in a moment."
  });
  assert.equal(r.hold.isReadOnly(), false, "the window that holds the review goes on holding it");
});

test("without focus the beat is slow once the server has granted one that said so, and focus brings one at once", async (t) => {
  const r = rig(t);
  await r.begin();
  r.look("hidden");
  await r.tick(10000);
  assert.equal(r.claim(1).body["quiet"], true);
  assert.equal(r.hold.toldQuiet(), true);
  assert.equal(r.hold.nextBeatMs(), 300000);
  await r.tick(290000);
  assert.equal(r.claims.length, 2);
  r.look("focused");
  await r.settle();
  assert.equal(r.claims.length, 3);
  assert.equal(r.claim(2).body["quiet"], false);
  assert.equal(r.hold.nextBeatMs(), 10000);
});

test("answers out of order: an older grant never replaces a newer secret", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = null;
  const first = r.hold.takeover();
  const second = r.hold.takeover();
  r.claim(2).say("grant", "newer");
  await second;
  r.claim(1).say("grant", "older");
  await first;
  assert.equal(r.tab.secret, "newer");
});

test("a read-only window asks every ten seconds with focus, not without, and at once when it gets it", async (t) => {
  const r = rig(t, { say: "refuse" });
  await r.begin();
  await r.tick(2400);
  await r.tick(20000);
  assert.equal(r.claims.length, 5);
  r.look("visible");
  await r.tick(60000);
  assert.equal(r.claims.length, 5);
  r.world.say = "grant";
  r.look("focused");
  await r.settle();
  assert.equal(r.claims.length, 6);
  assert.equal(r.hold.isReadOnly(), false);
  assert.equal(r.told.at(-1), "held");
});

test("a goodbye is said once, with the secret, kept in the tab for the page that comes back, and no beat follows it", async (t) => {
  const r = rig(t);
  await r.begin();
  assert.notEqual(r.hold.goodbye(), null);
  assert.equal(r.claim(-1).route, "window.release");
  assert.deepEqual(r.claim(-1).body, { review: "review-1", session_secret: "secret-1" });
  assert.equal(r.claim(-1).keepalive, true);
  assert.equal(r.tab.secret, "secret-1");
  assert.equal(r.hold.goodbye(), null);
  const after = r.claims.length;
  await r.tick(60000);
  assert.equal(r.claims.length, after);
});

test("a page back from the browser's cache claims again, with the tab's secret", async (t) => {
  const r = rig(t);
  await r.begin();
  void r.hold.goodbye();
  await r.settle();
  const before = r.claims.length;
  void r.hold.resume();
  await r.settle();
  assert.equal(r.claim(before).body["session_secret"], "secret-1");
  assert.deepEqual(r.hold.state(), { kind: "holding", confirmed: true });
  await r.tick(10000);
  assert.equal(r.claims.length, before + 2, "and its beat goes on");
});

test("an older server makes the window read-only, posts nothing, and is asked again until it is replaced", async (t) => {
  const r = rig(t);
  r.world.health = { ...HEALTH, olderThanPage: 16 };
  await r.begin();
  assert.deepEqual(r.told, ["health", "+HELPER_CONTRACT_OLDER", "refused contract"]);
  assert.equal(r.claims.length, 0);
  const pressed = await r.hold.takeover();
  assert.equal(pressed.ok ? null : pressed.why, "older_server");
  await r.tick(10000);
  assert.equal(r.counts.health, 2);
  r.world.health = { ...HEALTH, answered: false };
  await r.tick(10000);
  assert.equal(r.hold.isReadOnly(), true, "no answer is no verdict on a server that was older");
  r.world.health = HEALTH;
  await r.tick(10000);
  assert.equal(r.hold.isReadOnly(), false);
  assert.ok(r.told.includes("-HELPER_CONTRACT_OLDER"));
  assert.equal(r.told.at(-1), "held");
});

test("every answered claim proves the connection, and an unanswered one does not", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = "refuse";
  await r.hold.beat();
  r.world.say = "silence";
  await r.hold.beat();
  assert.equal(r.counts.heard, 2);
});

test("a stopped window starts no beat when its claim is answered", async (t) => {
  const r = rig(t);
  r.world.say = null;
  void r.hold.start();
  await r.settle();
  r.hold.stop();
  r.claim(0).say("grant");
  await r.tick(60000);
  assert.equal(r.claims.length, 1);
});

test("Review here pressed while a start is still being refused ends that start as the holder", async (t) => {
  const r = rig(t, { say: "refuse" });
  const started = r.hold.start();
  await r.settle();
  r.world.say = "grant";
  assert.deepEqual(await r.hold.takeover(), { ok: true });
  assert.equal((await started).acquired, true);
  await r.tick(5000);
  assert.equal(r.claims.length, 2);
});

test("a takeover granted to a page that has gone starts nothing", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = null;
  const pressed = r.hold.takeover();
  void r.hold.goodbye();
  r.claim(1).say("grant");
  await pressed;
  await r.tick(60000);
  assert.equal(r.claims.length, 3);
});

test("a server that was replaced and a lock that is held say the new reason", async (t) => {
  const r = rig(t);
  r.world.health = { ...HEALTH, olderThanPage: 16 };
  await r.begin();
  r.world.health = HEALTH;
  r.world.lock = LOCKED;
  await r.tick(10000);
  assert.equal(r.told.at(-1), "refused lock");
  assert.equal(r.hold.isReadOnly(), true);
});

test("a beat still out when Review here is granted does not end the beats", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = null;
  void r.hold.beat();
  const pressed = r.hold.takeover();
  r.claim(2).say("grant");
  await pressed;
  await r.tick(12000);
  assert.equal(r.claims.length, 3, "one beat at a time");
  r.claim(1).say("silence");
  await r.settle();
  await r.tick(10000);
  assert.equal(r.claims.length, 4, "and the next one goes in its turn");
});

test("the browser's lock comes free: the window takes it, and only then asks with the tab's kept secret", async (t) => {
  const r = rig(t, { say: "refuse", kept: "this tab's own" });
  r.world.lock = LOCKED;
  await r.begin();
  await r.tick(10000);
  assert.equal(r.claim(-1).body["session_secret"], undefined);
  r.world.lock = TAKEN;
  await r.tick(10000);
  assert.equal(r.claim(-1).body["session_secret"], "this tab's own");
  assert.equal(r.hold.isReadOnly(), true, "the server has the last word");
  r.world.say = "grant";
  await r.tick(10000);
  assert.equal(r.hold.isReadOnly(), false);
  assert.equal(r.told.at(-1), "held");
});

test("a window the server refused goes on asking without a secret", async (t) => {
  const r = rig(t, { say: "refuse", kept: "old" });
  await r.begin();
  await r.tick(2400);
  await r.tick(20000);
  assert.ok(r.claims.slice(3).length >= 1);
  assert.ok(r.claims.slice(3).every((claim) => claim.body["session_secret"] === undefined));
});

test("a page that goes while the lock is asked again claims nothing", async (t) => {
  const r = rig(t, { say: "refuse", kept: "kept" });
  r.world.lock = LOCKED;
  await r.begin();
  await r.tick(9900);
  r.world.lock = TAKEN;
  const asked = r.hold.beat();
  assert.equal(r.hold.goodbye(), null);
  assert.equal(await asked, null);
  assert.equal(r.claims.length, 0);
});

test("a window that lost its review does not give it back for the window that has it", async (t) => {
  const r = rig(t);
  await r.begin();
  r.world.say = "depose";
  await r.hold.beat();
  assert.equal(r.hold.goodbye(), null);
  assert.ok(r.claims.every((claim) => claim.route === "window.claim"));
});
