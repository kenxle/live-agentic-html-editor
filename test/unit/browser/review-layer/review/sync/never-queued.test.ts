/*
 * read-when: A change is in the browser and never reached Lahe, though Lahe answers.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { neverQueued } from "../../../../../../src/browser/review-layer/review/sync/never-queued.ts";
import { createSync } from "../../../../../../src/browser/review-layer/review/sync/sync.ts";
import type { Sync } from "../../../../../../src/browser/review-layer/review/sync/sync-types.ts";
import type { FetchPort } from "../../../../../../src/browser/review-layer/review/sync/requests.ts";
import { STATE } from "../../../../../../src/contract/record.ts";
import type { Item } from "../../../../../../src/contract/record.ts";
import { bumpRev } from "../../../../../../src/domain/item-revisions.ts";
import { createFixtures } from "../../../../../support/data/record-fixtures.ts";
import { fakeStorage } from "../../support/fake-storage.ts";
import { REVIEW, storeOver } from "../../support/store-fixtures.ts";

const fixtures = createFixtures({ seed: "never-queued" });
const ready = (): Item => fixtures.comment({ state: STATE.READY });
const REPLY = { status: "question", agent: "agent", reason: null, text: "Which?", files: [], at: "2026-09-10T16:30:00.000Z" } as const;

function named(items: readonly Item[], facts: { readonly queued?: readonly string[]; readonly accepted?: Readonly<Record<string, number>> } = {}) {
  const queued = (facts.queued ?? []).map((item, at) => ({ event_id: "evt_" + String(at), item }));
  return neverQueued({ items, queued, acceptedRev: (id) => facts.accepted?.[id] ?? null }).map((item) => item.id);
}

test("a ready record that is neither queued nor accepted at its revision is named", () => {
  const item = ready();
  const reworded = bumpRev(ready(), { note: "other words" });
  assert.deepEqual(named([item]), [item.id]);
  assert.deepEqual(named([reworded], { accepted: { [reworded.id]: reworded.rev - 1 } }), [reworded.id]);
});

test("a record that waits in the queue, or that the server has, is not named", () => {
  const item = ready();
  assert.deepEqual(named([item], { queued: [item.id] }), []);
  assert.deepEqual(named([item], { accepted: { [item.id]: item.rev } }), []);
});

test("a draft, a record the agent answered and one that is done are not named", () => {
  const items = [
    fixtures.comment({ state: STATE.DRAFT }),
    { ...ready(), reply: REPLY },
    fixtures.comment({ state: STATE.HANDLED }),
    fixtures.comment({ state: STATE.NOT_HANDLED })
  ];
  assert.deepEqual(named(items), []);
});

interface World {
  readonly sync: Sync;
  readonly chips: readonly string[];
  readonly posted: readonly { readonly item: string; readonly event: string; readonly rev: number }[];
  readonly queuedIds: () => readonly unknown[];
  refuseQueue: (refuse: boolean) => void;
  store: (item: Item) => void;
}

function world(): World {
  const backing = fakeStorage();
  const store = storeOver(backing);
  const chips: string[] = [];
  const posted: { item: string; event: string; rev: number }[] = [];
  const answer: FetchPort = (...[, init]) => {
    const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : {};
    const events: { event_id: string; item: string; event: string; rev: number }[] = eventsIn(body);
    posted.push(...events.map(({ item, event, rev }) => ({ item, event, rev })));
    const said = { ok: true, granted: true, accepted: events.map((event) => event.event_id), rejected: [], events: [], seq: 1 };
    return Promise.resolve(new Response(JSON.stringify(said), { status: 200 }));
  };
  const sync = createSync({
    review: REVIEW,
    token: "t",
    store,
    document: null,
    window: null,
    fetch: answer,
    onFailure: (failure) => {
      chips.push(failure.code);
    }
  });
  return {
    sync,
    chips,
    posted,
    queuedIds: () => store.pendingEvents(REVIEW).map((event) => event["item"]),
    refuseQueue: (refuse) => {
      backing.refuse = refuse ? "lahe.outbox.v1:" : null;
    },
    store: (item) => {
      store.write(REVIEW, item);
    }
  };
}

function eventsIn(body: unknown): { event_id: string; item: string; event: string; rev: number }[] {
  if (typeof body !== "object" || body === null || !("events" in body) || !Array.isArray(body.events)) return [];
  return body.events.filter(
    (event: unknown): event is { event_id: string; item: string; event: string; rev: number } =>
      typeof event === "object" && event !== null && "event_id" in event && "item" in event
  );
}

test("a queue that is full raises a chip, throws at nobody, and the record goes at the next event that is taken", (t) => {
  const it = world();
  t.after(() => it.sync.stop());
  const [refused, later] = [ready(), ready()];
  it.store(refused);
  it.refuseQueue(true);
  assert.equal(it.sync.recordItem(refused, { immediate: "ready" }), null);
  assert.deepEqual(it.chips, ["STORAGE_QUOTA"]);
  assert.deepEqual(it.queuedIds(), []);

  it.refuseQueue(false);
  it.store(later);
  it.sync.recordItem(later, { immediate: "ready" });
  assert.deepEqual(it.queuedIds(), [later.id, refused.id]);
});

test("it goes with the next good answer of the server too, with nothing else to say", async (t) => {
  const it = world();
  t.after(() => it.sync.stop());
  const item = ready();
  it.store(item);
  it.refuseQueue(true);
  it.sync.recordItem(item, { immediate: "ready" });
  await it.sync.poll();
  assert.deepEqual(it.posted, [], "still full");
  it.refuseQueue(false);
  await it.sync.poll();
  await it.sync.flush();
  assert.deepEqual(it.posted, [{ item: item.id, event: "item.ready", rev: item.rev }]);
});

test("a hundred records that were refused raise one more chip at a try that is refused again, not a hundred", async (t) => {
  const it = world();
  t.after(() => it.sync.stop());
  it.refuseQueue(true);
  for (let i = 0; i < 100; i += 1) {
    const item = ready();
    it.store(item);
    it.sync.recordItem(item, { immediate: "ready" });
  }
  const before = it.chips.length;
  await it.sync.poll();
  assert.equal(it.chips.length, before + 1);
  it.refuseQueue(false);
  await it.sync.poll();
  assert.equal(new Set(it.queuedIds()).size, 100);
  assert.equal(it.queuedIds().length, 100, "each of them once");
});

test("a record deleted or answered meanwhile is not sent", async (t) => {
  const it = world();
  t.after(() => it.sync.stop());
  const item = ready();
  it.store(item);
  it.refuseQueue(true);
  it.sync.recordItem(item, { immediate: "ready" });
  it.refuseQueue(false);
  it.store({ ...item, state: STATE.HANDLED, reply: { ...REPLY, status: "handled" } });
  await it.sync.poll();
  assert.deepEqual(it.queuedIds(), []);
});

test("a load queues what an earlier page could not, once this window holds the review", async (t) => {
  const it = world();
  t.after(() => it.sync.stop());
  const item = ready();
  it.store(item);
  it.store(fixtures.comment({ state: STATE.DRAFT }));
  const lock = await it.sync.start();
  assert.equal(lock.acquired, true);
  await it.sync.flush();
  assert.deepEqual(it.posted.map((event) => event.item), [item.id]);
});
