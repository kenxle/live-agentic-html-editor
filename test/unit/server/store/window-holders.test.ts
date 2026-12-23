/*
 * read-when: Changing src/server/store/window-holders.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createEventLog } from "../../../../src/server/store/event-log.ts";
import { createWindowHolders, HEARTBEAT_SECONDS, QUIET_HEARTBEAT_SECONDS } from "../../../../src/server/store/window-holders.ts";
import type { ClaimAnswer, ClaimRequest, Granted, Refused, WindowHolders } from "../../../../src/server/store/window-holders.ts";
import { QUIET_STALE_AFTER_MS, STALE_AFTER_MS, writeTable } from "../../../../src/server/store/window-table.ts";

const REVIEW = "review-1";
const NONCE = "n_9f3a51c0d2e47b8866a1f0c3";

interface Rig {
  readonly dir: string;
  readonly at: { ms: number };
  readonly holders: WindowHolders;
  make(): WindowHolders;
  restarted(): WindowHolders;
  claim(request: ClaimRequest, review?: string): ClaimAnswer;
}

function rig(t: TestContext, start = "2026-09-11T03:30:00.000Z"): Rig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-holders-"));
  const at = { ms: Date.parse(start) };
  const log = createEventLog({ dir });
  const make = (): WindowHolders => createWindowHolders({ dir, log, now: () => at.ms });
  const holders = make();
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    dir,
    at,
    holders,
    make,
    restarted() {
      const next = make();
      next.restore();
      return next;
    },
    claim: (request, review = REVIEW) => holders.claim(review, request)
  };
}

function granted(answer: ClaimAnswer): Granted {
  assert.equal(answer.granted, true, "expected a grant, got: " + JSON.stringify(answer));
  return answer;
}

function refused(answer: ClaimAnswer): Refused {
  assert.equal(answer.granted, false, "expected a refusal, got: " + JSON.stringify(answer));
  return answer;
}

function windowsFile(dir: string): string {
  return path.join(dir, "windows.json");
}

test("a window whose first grant was lost is granted again, with the same secret", (t) => {
  const r = rig(t);
  const lost = granted(r.claim({ window_id: "win_1", claim_nonce: NONCE }));
  r.at.ms += 1200;
  const again = granted(r.claim({ window_id: "win_1", claim_nonce: NONCE }));
  assert.equal(again.session_secret, lost.session_secret, "the same grant, not a fresh secret");
  assert.equal(again.took_over, false);
  assert.equal(again.reason, null);
});

test("every queued re-ask from that window gets the same grant", (t) => {
  const r = rig(t);
  const first = granted(r.claim({ window_id: "win_1", claim_nonce: NONCE }));
  for (let i = 0; i < 8; i += 1) {
    r.at.ms += 50;
    const queued = granted(r.claim({ window_id: "win_1", claim_nonce: NONCE }));
    assert.equal(queued.session_secret, first.session_secret);
  }
  r.at.ms += 10000;
  granted(r.claim({ window_id: "win_1", session_secret: first.session_secret }));
});

test("another window is still refused while the first grant is unconfirmed", (t) => {
  const r = rig(t);
  r.claim({ window_id: "win_1", claim_nonce: NONCE });
  r.at.ms += 1000;
  const other = r.claim({ window_id: "win_2", claim_nonce: "n_other" });
  refused(other);
  assert.equal("session_secret" in other, false, "a refusal never carries a secret");
});

test("once the holder has beaten with its secret, the same window without it is refused", (t) => {
  const r = rig(t);
  const first = granted(r.claim({ window_id: "win_1", claim_nonce: NONCE }));
  r.at.ms += 10000;
  r.claim({ window_id: "win_1", session_secret: first.session_secret });
  assert.ok(!fs.readFileSync(windowsFile(r.dir), "utf8").includes(NONCE), "the tag is forgotten");
  r.at.ms += 1000;
  refused(r.claim({ window_id: "win_1", claim_nonce: NONCE }));
});

test("an unconfirmed grant is still recognized after the helper restarts", (t) => {
  const r = rig(t);
  const lost = granted(r.claim({ window_id: "win_1", claim_nonce: NONCE }));
  r.at.ms += 2000;
  const after = r.restarted();
  const again = granted(after.claim(REVIEW, { window_id: "win_1", claim_nonce: NONCE }));
  assert.equal(again.session_secret, lost.session_secret);
});

test("a holder restored from an older session table counts as proven", (t) => {
  const r = rig(t);
  r.claim({ window_id: "win_1", claim_nonce: NONCE });
  const table = fs.readFileSync(windowsFile(r.dir), "utf8").replace(/\n\s*"unconfirmed": true,/, "");
  assert.ok(!table.includes("unconfirmed"), "precondition: the field is gone");
  fs.writeFileSync(windowsFile(r.dir), table);
  r.at.ms += 2000;
  const after = r.restarted();
  refused(after.claim(REVIEW, { window_id: "win_1", claim_nonce: NONCE }));
});

test("the holder's window id without the page's nonce is still refused", (t) => {
  const r = rig(t);
  r.claim({ window_id: "win_1", claim_nonce: NONCE });
  r.at.ms += 1000;
  refused(r.claim({ window_id: "win_1" }));
  refused(r.claim({ window_id: "win_1", claim_nonce: "n_guess" }));
});

test("an unconfirmed grant goes stale on the ordinary clock, re-asks or not", (t) => {
  const r = rig(t);
  const lost = granted(r.claim({ window_id: "win_1", claim_nonce: NONCE }));
  for (let i = 0; i < 10; i += 1) {
    r.at.ms += 3000;
    r.claim({ window_id: "win_1", claim_nonce: NONCE });
  }
  r.at.ms += 2000;
  const other = granted(r.claim({ window_id: "win_2", claim_nonce: "n_other" }));
  assert.notEqual(other.session_secret, lost.session_secret);
});

test("a page tag of 128 characters finds its lost grant, one of 129 is not kept", (t) => {
  const r = rig(t);
  const long = "n".repeat(128);
  const first = granted(r.claim({ window_id: "w", claim_nonce: long }));
  assert.equal(granted(r.claim({ window_id: "w", claim_nonce: long })).session_secret, first.session_secret);
  r.claim({ window_id: "w", claim_nonce: "n".repeat(129) }, "review-2");
  refused(r.claim({ window_id: "w", claim_nonce: "n".repeat(129) }, "review-2"));
  assert.ok(!fs.readFileSync(windowsFile(r.dir), "utf8").includes("n".repeat(129)));
});

test("a claim with no window id is an error", (t) => {
  const r = rig(t);
  assert.throws(() => r.claim({ window_id: "" }), /window_id is required/);
});

test("a claim carrying the secret that just said goodbye keeps that secret, not a new one", (t) => {
  const r = rig(t);
  const first = granted(r.claim({ window_id: "win_1" }));
  r.at.ms += 160;
  assert.deepEqual(r.holders.release(REVIEW, first.session_secret), { released: true });
  r.at.ms += 346;
  const afterward = granted(r.claim({ window_id: "win_1", session_secret: first.session_secret }));
  assert.equal(afterward.session_secret, first.session_secret);
  assert.equal(afterward.took_over, false);
});

test("the page that replaces a reloaded one is not refused as a second window", (t) => {
  const r = rig(t);
  const first = granted(r.claim({ window_id: "win_1" }));
  r.at.ms += 160;
  r.holders.release(REVIEW, first.session_secret);
  r.at.ms += 346;
  r.claim({ window_id: "win_1", session_secret: first.session_secret });
  r.at.ms += 110;
  assert.deepEqual(r.holders.release(REVIEW, first.session_secret), { released: true });
  r.at.ms += 285;
  assert.equal(granted(r.claim({ window_id: "win_1" })).reason, null);
});

test("a secret stays claimable only for the moment after the goodbye", (t) => {
  const r = rig(t);
  const first = granted(r.claim({ window_id: "win_1" }));
  r.holders.release(REVIEW, first.session_secret);
  r.at.ms += 61 * 1000;
  const later = granted(r.claim({ window_id: "win_2", session_secret: first.session_secret }));
  assert.notEqual(later.session_secret, first.session_secret);
});

test("a live holder is still refused, released secret or not", (t) => {
  const r = rig(t);
  const first = granted(r.claim({ window_id: "win_1" }));
  r.at.ms += 100;
  r.holders.release(REVIEW, first.session_secret);
  r.at.ms += 100;
  granted(r.claim({ window_id: "win_2" }));
  r.at.ms += 100;
  assert.equal(refused(r.claim({ window_id: "win_1", session_secret: first.session_secret })).deposed, false);
});

test("ending a review forgets its holder and the secret given back", (t) => {
  const r = rig(t);
  const first = granted(r.claim({ window_id: "w1" }));
  r.holders.forget(REVIEW);
  assert.equal(r.holders.holderOf(REVIEW), null);
  const late = granted(r.claim({ window_id: "w1", session_secret: first.session_secret }));
  assert.notEqual(late.session_secret, first.session_secret, "a late beat does not bring it back");
  r.holders.release(REVIEW, late.session_secret);
  r.holders.forget(REVIEW);
  assert.notEqual(granted(r.claim({ window_id: "w1", session_secret: late.session_secret })).session_secret, late.session_secret);
});

test("a window holder is written to the state folder, owner-only, and read back by the next helper", (t) => {
  const r = rig(t);
  const first = granted(r.claim({ window_id: "win-a" }));
  const table = fs.readFileSync(windowsFile(r.dir), "utf8");
  assert.ok(table.includes('"window_id": "win-a"'));
  assert.ok(table.includes(first.session_secret));
  assert.equal(fs.statSync(windowsFile(r.dir)).mode & 0o777, 0o600);
  r.at.ms += 5000;
  const holder = r.restarted().holderOf(REVIEW);
  assert.equal(holder?.window_id, "win-a");
  assert.equal(holder.stale, false);
});

test("a windows.json that is a link is replaced by no write through it", (t) => {
  const r = rig(t);
  const elsewhere = path.join(r.dir, "elsewhere");
  fs.writeFileSync(elsewhere, "untouched");
  fs.symlinkSync(elsewhere, windowsFile(r.dir));
  granted(r.claim({ window_id: "w" }));
  assert.equal(fs.readFileSync(elsewhere, "utf8"), "untouched");
});

test("the page's heartbeat is recognized by a helper that has only read the table", (t) => {
  const r = rig(t);
  const secret = granted(r.claim({ window_id: "win-a" })).session_secret;
  r.at.ms += 4000;
  const beat = granted(r.restarted().claim(REVIEW, { window_id: "win-a", session_secret: secret }));
  assert.equal(beat.took_over, false);
  assert.equal(beat.session_secret, secret);
});

test("a holder that had already gone quiet is not restored, and the next window simply gets the review", (t) => {
  const r = rig(t);
  const secret = granted(r.claim({ window_id: "win-gone" })).session_secret;
  r.at.ms += STALE_AFTER_MS + 1000;
  r.claim({ window_id: "somebody" }, "review-2");
  const second = r.restarted();
  assert.equal(second.holderOf(REVIEW), null);
  const fresh = granted(second.claim(REVIEW, { window_id: "win-b", session_secret: secret }));
  assert.equal(fresh.took_over, false);
  assert.notEqual(fresh.session_secret, secret);
});

test("an explicit Review-here-instead says so, so the window it deposed acts at once", (t) => {
  const r = rig(t);
  const held = granted(r.claim({ window_id: "win-a" }));
  r.at.ms += 1000;
  assert.equal(granted(r.claim({ window_id: "win-b", takeover: true })).took_over, true);
  r.at.ms += 1000;
  const old = refused(r.claim({ window_id: "win-a", session_secret: held.session_secret }));
  assert.equal(old.deposed, true);
  assert.match(old.reason, /Review here instead/);
  assert.equal(refused(r.claim({ window_id: "win-c" })).deposed, false);
});

test("a holder that went silent was deposed by nobody", (t) => {
  const r = rig(t);
  const held = granted(r.claim({ window_id: "win-a" }));
  r.at.ms += STALE_AFTER_MS + 1;
  granted(r.claim({ window_id: "win-b", takeover: true }));
  assert.equal(refused(r.claim({ window_id: "win-a", session_secret: held.session_secret })).deposed, false);
});

test("the quiet window is 390 seconds, the slow beat offered is 300, on grants and refusals", (t) => {
  assert.equal(STALE_AFTER_MS, 30000);
  assert.equal(QUIET_STALE_AFTER_MS, 390000);
  assert.equal(QUIET_HEARTBEAT_SECONDS, 300);
  const r = rig(t);
  const grant = r.claim({ window_id: "a" });
  assert.equal(grant.quiet_heartbeat_seconds, 300);
  assert.equal(grant.heartbeat_seconds, HEARTBEAT_SECONDS);
  assert.equal(refused(r.claim({ window_id: "b" })).quiet_heartbeat_seconds, 300);
});

test("a quiet holder keeps the review through 389 seconds of silence and loses it at 391", (t) => {
  const r = rig(t);
  const secret = granted(r.claim({ window_id: "a" })).session_secret;
  granted(r.claim({ window_id: "a", session_secret: secret, quiet: true }));
  r.at.ms += 389000;
  assert.match(refused(r.claim({ window_id: "b" })).reason, /7 minutes/);
  r.at.ms += 2000;
  assert.equal(granted(r.claim({ window_id: "b" })).took_over, true);
});

test("Review here instead takes a quiet holder's review at once", (t) => {
  const r = rig(t);
  const secret = granted(r.claim({ window_id: "a", quiet: true })).session_secret;
  r.at.ms += 5000;
  assert.equal(granted(r.claim({ window_id: "b", takeover: true })).took_over, true);
  assert.equal(refused(r.claim({ window_id: "a", session_secret: secret, quiet: true })).deposed, true);
});

test("a holder that is not quiet is still taken after 30 seconds", (t) => {
  const r = rig(t);
  const secret = granted(r.claim({ window_id: "a" })).session_secret;
  r.claim({ window_id: "a", session_secret: secret, quiet: false });
  r.at.ms += 31000;
  granted(r.claim({ window_id: "b" }));
});

test("exactly 30 seconds of silence is not gone", (t) => {
  const r = rig(t);
  r.claim({ window_id: "a" });
  r.at.ms += 30000;
  refused(r.claim({ window_id: "b" }));
});

test("a quiet holder that beats again without quiet goes back to the 30 second window", (t) => {
  const r = rig(t);
  const secret = granted(r.claim({ window_id: "a", quiet: true })).session_secret;
  r.at.ms += 60000;
  r.claim({ window_id: "a", session_secret: secret });
  r.at.ms += 31000;
  granted(r.claim({ window_id: "b" }));
});

test("a first claim that says quiet is held for the quiet window too", (t) => {
  const r = rig(t);
  r.claim({ window_id: "a", quiet: true });
  r.at.ms += 300000;
  refused(r.claim({ window_id: "b" }));
});

test("a quiet holder is restored by a helper that restarts inside its window, and dropped after it", (t) => {
  const r = rig(t);
  r.claim({ window_id: "a", quiet: true });
  r.at.ms += 300000;
  const second = r.restarted();
  assert.equal(second.holderOf(REVIEW)?.stale, false);
  r.at.ms += 91000;
  r.claim({ window_id: "somebody" }, "review-2");
  assert.equal(r.restarted().holderOf(REVIEW), null);
});

test("only the secret is a beat: a rival that knows the holder's window id is refused", (t) => {
  const r = rig(t);
  const holder = granted(r.claim({ window_id: "holder-win" }));
  r.at.ms += 5000;
  refused(r.claim({ window_id: "holder-win" }));
  granted(r.claim({ window_id: "holder-win", session_secret: holder.session_secret }));
});

test("one window per review, refused without naming the holder, taken over when the beat goes quiet", (t) => {
  const r = rig(t);
  const first = granted(r.claim({ window_id: "w1" }));
  assert.ok(first.session_secret.length > 0);
  const second = refused(r.claim({ window_id: "w2" }));
  const sent = JSON.stringify(second);
  assert.ok(!sent.includes("w1"), "the holder's window id must not leak in a refusal");
  assert.ok(!sent.includes(first.session_secret), "nor its secret");
  assert.match(second.reason, /already open in another window/);
  r.at.ms += 20000;
  granted(r.claim({ window_id: "w1", session_secret: first.session_secret }));
  refused(r.claim({ window_id: "w2" }));
  r.at.ms += STALE_AFTER_MS + 1;
  const takeover = granted(r.claim({ window_id: "w2" }));
  assert.equal(takeover.took_over, true);
  assert.notEqual(takeover.session_secret, first.session_secret, "a takeover mints a fresh secret");
  assert.equal(r.holders.holderOf(REVIEW)?.window_id, "w2");
  refused(r.claim({ window_id: "w1", session_secret: first.session_secret }));
});

test("the refusal says how long, not an ISO timestamp", (t) => {
  const r = rig(t, "2026-08-18T02:48:36.137Z");
  const holder = granted(r.claim({ window_id: "w1" }));
  for (let i = 0; i < 24; i += 1) {
    r.at.ms += 10 * 1000;
    r.claim({ window_id: "w1", session_secret: holder.session_secret });
  }
  const no = refused(r.claim({ window_id: "w2" }));
  assert.ok(no.reason.includes("for the last 4 minutes"), no.reason);
  assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(no.reason));
  assert.match(no.since, /\d{4}-\d{2}-\d{2}T/);
});

test("a released review is free at once, with no wait for the clock", (t) => {
  const r = rig(t);
  const holder = granted(r.claim({ window_id: "w1" }));
  r.at.ms += 1000;
  refused(r.claim({ window_id: "w2" }));
  assert.deepEqual(r.holders.release(REVIEW, holder.session_secret), { released: true });
  granted(r.claim({ window_id: "w2" }));
});

test("a release is refused without the holder's own secret, so it cannot evict anybody", (t) => {
  const r = rig(t);
  const holder = granted(r.claim({ window_id: "w1" }));
  assert.deepEqual(r.holders.release(REVIEW, "not-the-secret"), { released: false });
  assert.deepEqual(r.holders.release(REVIEW, undefined), { released: false });
  refused(r.claim({ window_id: "w2" }));
  r.holders.release(REVIEW, holder.session_secret);
  assert.deepEqual(r.holders.release(REVIEW, holder.session_secret), { released: false });
});

test("open names the holders that are not gone, live measures from the last word", (t) => {
  const r = rig(t);
  r.claim({ window_id: "a" });
  r.at.ms += 40000;
  r.claim({ window_id: "b", quiet: true }, "review-2");
  assert.deepEqual(r.holders.open(), ["review-2"]);
  assert.deepEqual(r.holders.live().map((one) => [one.review, one.quiet_ms]), [["review-2", 0], [REVIEW, 40000]]);
  assert.deepEqual(r.holders.live(1000).map((one) => one.review), ["review-2"]);
  assert.equal(r.holders.lastSeen(REVIEW), r.at.ms - 40000);
  assert.equal(r.holders.lastSeen("nobody"), null);
});

test("a table that cannot be written is one log line, and the claim is answered", (t) => {
  const r = rig(t);
  const real = fs.writeFileSync;
  t.mock.method(fs, "writeFileSync", (file: fs.PathOrFileDescriptor, ...rest: [string, fs.WriteFileOptions?]) => {
    if (typeof file === "string" && file.includes("windows.json")) throw Object.assign(new Error("ENOSPC: full"), { code: "ENOSPC" });
    real(file, ...rest);
  });
  const first = granted(r.claim({ window_id: "w1" }));
  refused(r.claim({ window_id: "w2" }));
  assert.deepEqual(r.holders.release(REVIEW, first.session_secret), { released: true });
  const lines = fs.readFileSync(path.join(r.dir, "helper.log"), "utf8").split("\n");
  assert.equal(lines.filter((line) => line.includes("could not write the window session table")).length, 2);
});

test("a state folder that is gone is not made again by a save", (t) => {
  const r = rig(t);
  r.claim({ window_id: "w1" });
  fs.rmSync(r.dir, { recursive: true });
  r.holders.save();
  writeTable(r.dir, new Map(), r.at.ms);
  assert.equal(fs.existsSync(r.dir), false);
});

function writes(t: TestContext): () => number {
  const spy = t.mock.method(fs, "writeFileSync");
  return () => spy.mock.calls.filter((call) => String(call.arguments[0]).includes("windows.json")).length;
}

function seenAgain(r: Rig, holder: Granted, more: Partial<ClaimRequest> = {}): Granted {
  return granted(r.claim({ window_id: "w1", session_secret: holder.session_secret, ...more }));
}

test("D3: a goodbye, and the late beat 59 seconds later keeps the secret, 61 later does not", (t) => {
  for (const [after, same] of [[59000, true], [61000, false]] as const) {
    const r = rig(t);
    const first = granted(r.claim({ window_id: "w1" }));
    r.holders.release(REVIEW, first.session_secret);
    r.at.ms += after;
    assert.equal(seenAgain(r, first).session_secret === first.session_secret, same, String(after));
  }
});

test("D1: after the server stood still, a second window is refused and the holder granted", (t) => {
  const r = rig(t);
  const holder = granted(r.claim({ window_id: "w1" }));
  r.at.ms += 31000;
  r.holders.stalled(26000);
  refused(r.claim({ window_id: "w2" }));
  assert.equal(seenAgain(r, holder).session_secret, holder.session_secret);
});

test("with no standstill, 31 silent seconds still lose the review", (t) => {
  const r = rig(t);
  r.claim({ window_id: "w1" });
  r.at.ms += 31000;
  assert.equal(granted(r.claim({ window_id: "w2" })).took_over, true);
});

test("a standstill protects a holder for as long again, and at most 30 seconds", (t) => {
  for (const [late, protectedFor] of [[2000, 2000], [20000, 20000], [600000, 30000]] as const) {
    const r = rig(t);
    r.claim({ window_id: "w1" });
    r.at.ms += late + 40000;
    r.holders.stalled(late);
    r.at.ms += protectedFor;
    refused(r.claim({ window_id: "w2" }));
    r.at.ms += 1;
    granted(r.claim({ window_id: "w2" }));
  }
});

test("a dead holder under a standstill of 2 seconds in every 10 is gone within 60 seconds", (t) => {
  const r = rig(t);
  r.claim({ window_id: "w1" });
  let goneAfter = 0;
  for (let tenth = 1; tenth <= 6 && goneAfter === 0; tenth += 1) {
    r.at.ms += 10000;
    r.holders.stalled(2000);
    r.at.ms += 5000;
    if (r.holders.holderOf(REVIEW)?.stale === true) goneAfter = tenth * 15;
    r.at.ms -= 5000;
  }
  assert.ok(goneAfter > 0 && goneAfter <= 60, "gone after " + String(goneAfter));
});

test("a dead holder under a standstill of 31 seconds is gone within 31 seconds after the server is back", (t) => {
  const r = rig(t);
  r.claim({ window_id: "w1" });
  r.at.ms += 31000;
  r.holders.stalled(26000);
  refused(r.claim({ window_id: "w2" }));
  r.at.ms += 31000;
  granted(r.claim({ window_id: "w2" }));
});

test("a dead holder is gone after 390 seconds of working time, however often the server stands still", (t) => {
  const r = rig(t);
  r.claim({ window_id: "w1", quiet: false });
  let working = 0;
  while (working <= QUIET_STALE_AFTER_MS) {
    r.at.ms += 40000;
    r.holders.stalled(30000);
    working += 10000;
  }
  assert.equal(r.holders.holderOf(REVIEW)?.stale, true);
});

test("D2: a restart that took 31 or 389 seconds keeps the holder, 391 keeps nobody", (t) => {
  for (const [gap, kept] of [[31000, true], [389000, true], [391000, false]] as const) {
    const r = rig(t);
    const holder = granted(r.claim({ window_id: "w1" }));
    r.at.ms += gap;
    const next = r.restarted();
    if (kept) {
      refused(next.claim(REVIEW, { window_id: "w2" }));
      assert.equal(granted(next.claim(REVIEW, { window_id: "w1", session_secret: holder.session_secret })).session_secret, holder.session_secret);
    } else {
      assert.equal(next.holderOf(REVIEW), null, String(gap));
    }
  }
});

test("D2: a restored holder has 30 seconds from the start, and no more", (t) => {
  const r = rig(t);
  r.claim({ window_id: "w1" });
  r.at.ms += 100000;
  const next = r.restarted();
  r.at.ms += STALE_AFTER_MS;
  refused(next.claim(REVIEW, { window_id: "w2" }));
  r.at.ms += 1;
  granted(next.claim(REVIEW, { window_id: "w2" }));
});

test("D2: what a standstill forgave stays forgiven after two restarts", (t) => {
  const r = rig(t);
  const holder = granted(r.claim({ window_id: "w1" }));
  r.at.ms += 45000;
  r.holders.stalled(40000);
  r.claim({ window_id: "other" }, "review-2");
  r.at.ms += 1000;
  const second = r.restarted();
  second.claim("review-3", { window_id: "third" });
  r.at.ms += 1000;
  const third = r.make();
  third.restore();
  refused(third.claim(REVIEW, { window_id: "w2" }));
  granted(third.claim(REVIEW, { window_id: "w1", session_secret: holder.session_secret }));
});

test("a restart with no table holds nobody and refuses nobody", (t) => {
  const r = rig(t);
  const next = r.restarted();
  assert.deepEqual(next.open(), []);
  granted(next.claim(REVIEW, { window_id: "w1" }));
});

test("D4: a beat within 5 seconds of the last write is none, and then one", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const r = rig(t);
  const holder = granted(r.claim({ window_id: "w1" }));
  r.at.ms += 1000;
  seenAgain(r, holder);
  const count = writes(t);
  r.at.ms += 1000;
  seenAgain(r, holder);
  r.at.ms += 1000;
  seenAgain(r, holder);
  t.mock.timers.tick(3999);
  assert.equal(count(), 0);
  t.mock.timers.tick(1);
  assert.equal(count(), 1);
  t.mock.timers.tick(60000);
  assert.equal(count(), 1);
});

test("D4: 250 beats in one turn are one write", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const r = rig(t);
  const holders = Array.from(Array(250).keys(), (i) => ({ id: "r" + String(i), grant: granted(r.claim({ window_id: "w" }, "r" + String(i))) }));
  for (const { id, grant } of holders) r.claim({ window_id: "w", session_secret: grant.session_secret }, id);
  const count = writes(t);
  r.at.ms += 10000;
  for (const { id, grant } of holders) r.claim({ window_id: "w", session_secret: grant.session_secret }, id);
  t.mock.timers.tick(0);
  assert.equal(count(), 1);
});

test("D4: a holder comes, proves itself, changes quiet, goes or comes back: written at once", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const r = rig(t);
  const count = writes(t);
  const holder = granted(r.claim({ window_id: "w1" }));
  assert.equal(count(), 1, "comes");
  seenAgain(r, holder);
  assert.equal(count(), 2, "proven");
  r.at.ms += 1000;
  seenAgain(r, holder, { quiet: true });
  assert.equal(count(), 3, "goes quiet");
  r.at.ms += 1000;
  seenAgain(r, holder);
  assert.equal(count(), 4, "speaks up");
  r.at.ms += 31000;
  r.holders.stalled(0);
  seenAgain(r, holder);
  assert.equal(count(), 5, "comes back from being gone");
  r.holders.release(REVIEW, holder.session_secret);
  assert.equal(count(), 6, "goes");
});

test("D4: save writes what is waiting, and nothing for a table that was never used", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const r = rig(t);
  const count = writes(t);
  r.holders.save();
  assert.equal(count(), 0);
  const holder = granted(r.claim({ window_id: "w1" }));
  seenAgain(r, holder);
  r.at.ms += 1000;
  seenAgain(r, holder);
  const before = count();
  r.holders.save();
  assert.equal(count(), before + 1);
  t.mock.timers.tick(60000);
  assert.equal(count(), before + 1, "the waiting timer was spent");
});

test("D4: a holder silent for a day leaves the table at the next write", (t) => {
  const r = rig(t);
  r.claim({ window_id: "w1" });
  r.at.ms += 24 * 60 * 60 * 1000 + 1;
  r.claim({ window_id: "w2" }, "review-2");
  assert.equal(r.holders.holderOf(REVIEW), null);
  assert.ok(!fs.readFileSync(windowsFile(r.dir), "utf8").includes(REVIEW + '"'));
});
