/*
 * read-when: A test of the notice about comments that wait fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { readAgentAnswer } from "../../../../../src/browser/review-layer/rail/agent-answer.ts";
import type { AgentAnswer } from "../../../../../src/browser/review-layer/rail/agent-answer.ts";
import { createOverdueNotice } from "../../../../../src/browser/review-layer/rail/overdue-notice.ts";
import type { OverdueNotice } from "../../../../../src/browser/review-layer/rail/overdue-notice.ts";
import type { ToastSpec } from "../../../../../src/browser/review-layer/rail/rail-types.ts";
import { bannerView, statusView } from "../../../../../src/browser/review-layer/rail/status-words.ts";
import type { BannerView } from "../../../../../src/browser/review-layer/rail/status-words.ts";
import type { StoragePort } from "../../../../../src/browser/review-layer/storage/browser-storage.ts";
import { deniedStorage, fakeStorage } from "../support/fake-storage.ts";

const NOW = Date.parse("2026-09-16T20:00:00.000Z");
const ago = (minutes: number): string => new Date(NOW - minutes * 60000).toISOString();

function waiting(item: string | null, since: string | null, name: string | null = "lahe updates 9/16"): AgentAnswer {
  const answer = readAgentAnswer({
    state: since === null ? "none" : "waiting",
    listening: true,
    oldest_unanswered_at: since,
    oldest_unanswered_item: item,
    session_name: name
  });
  assert.ok(answer);
  return answer;
}

interface World {
  readonly raised: ToastSpec[];
  readonly opened: () => number;
  readonly see: (answer: AgentAnswer, presenting?: boolean) => void;
}

function world(storage: StoragePort | null): World {
  const raised: ToastSpec[] = [];
  let opened = 0;
  const notice: OverdueNotice = createOverdueNotice(
    storage,
    "r_toast",
    (spec) => {
      raised.push(spec);
      return "toast-" + String(raised.length);
    },
    () => {
      opened += 1;
    }
  );
  const banner = (answer: AgentAnswer): BannerView => bannerView(statusView({ status: "stored", answer, standing: null, now: NOW }), answer);
  return {
    raised,
    opened: () => opened,
    see: (answer, presenting = false) => {
      notice.see(banner(answer), answer, presenting);
    }
  };
}

test("crossing the rule raises one notice, keyed to the review, the oldest waiting item and its wait-start", () => {
  const { raised, see, opened } = world(fakeStorage());
  see(waiting("itm_first", ago(1)));
  assert.equal(raised.length, 0);
  see(waiting("itm_first", ago(12)));
  see(waiting("itm_first", ago(12)));
  assert.equal(raised.length, 1);
  const notice = raised.at(0);
  assert.ok(notice);
  assert.equal(notice.key, "overdue:r_toast:itm_first:" + ago(12));
  assert.equal(notice.label, "Comments waiting");
  assert.equal(
    notice.text,
    "Nothing has come back on your comments in 12m. Check the agent named lahe updates 9/16. Open the rail to hand this doc to a new agent."
  );
  notice.onOpen?.();
  assert.equal(opened(), 1);
});

test("a reload does not raise the same notice again, and no storage still raises it", () => {
  const storage = fakeStorage();
  world(storage).see(waiting("itm_first", ago(12)));
  const after = world(storage);
  after.see(waiting("itm_first", ago(12)));
  assert.equal(after.raised.length, 0);
  for (const none of [null, deniedStorage()]) {
    const without = world(none);
    without.see(waiting("itm_first", ago(12)));
    assert.equal(without.raised.length, 1);
  }
});

test("a follow-up that puts the same item back into waiting gets a new notice", () => {
  const { raised, see } = world(fakeStorage());
  see(waiting("itm_first", ago(40)));
  see(waiting(null, null));
  see(waiting("itm_first", ago(11)));
  assert.deepEqual(raised.map((spec) => spec.key), ["overdue:r_toast:itm_first:" + ago(40), "overdue:r_toast:itm_first:" + ago(11)]);
});

test("answering the oldest late item while another is still late raises nothing more", () => {
  const { raised, see } = world(fakeStorage());
  see(waiting("itm_oldest", ago(30)));
  see(waiting("itm_next", ago(20)));
  assert.equal(raised.length, 1);
});

test("with no waiting item named, no notice is keyed on a time alone", () => {
  const { raised, see } = world(fakeStorage());
  see(waiting(null, ago(12)));
  assert.equal(raised.length, 0);
});

test("while presenting nothing is raised and nothing is spent", () => {
  const { raised, see } = world(fakeStorage());
  see(waiting("itm_first", ago(12)), true);
  assert.equal(raised.length, 0);
  see(waiting("itm_first", ago(12)));
  assert.equal(raised.length, 1);
});

test("a name is filled in literally, and fifty keys are kept", () => {
  const storage = fakeStorage();
  const name = "fix $& bug $` and $'";
  const { raised, see } = world(storage);
  for (let at = 0; at < 60; at += 1) {
    see(waiting("itm_" + String(at), ago(12), name));
    see(waiting(null, null));
  }
  assert.ok(raised.at(0)?.text.includes("named " + name + "."));
  const kept: unknown = JSON.parse(storage.values.get("lahe:overdue-notices:r_toast") ?? "[]");
  assert.ok(Array.isArray(kept));
  assert.deepEqual([kept.length, kept[49]], [50, "overdue:r_toast:itm_59:" + ago(12)]);
});
