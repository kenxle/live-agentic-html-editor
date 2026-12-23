/*
 * read-when: Changing what a refused event does to its card, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { failure } from "../../../../../src/contract/failures.ts";
import type { Failure } from "../../../../../src/contract/failures.ts";
import { createRefusals, parsePostAnswer } from "../../../../../src/browser/review-layer/review/sync/refusals.ts";

function rig(options: { readonly full?: boolean; readonly throws?: boolean } = {}) {
  const table = new Map<string, Failure>();
  const log: string[] = [];
  const failures: Failure[] = [];
  const full = (): never => {
    throw Object.assign(new Error("full"), { failure: failure("STORAGE_QUOTA") });
  };
  const refusals = createRefusals({
    review: "review-1",
    store: {
      markRefused: (...args) => {
        if (options.full === true) full();
        table.set(args[1], args[2]);
      },
      clearRefused: (...args) => {
        table.delete(args[1]);
      },
      refusedFor: (...args) => {
        log.push("read " + args[1]);
        return table.get(args[1]) ?? null;
      }
    },
    onFailure: (raised) => failures.push(raised),
    onItemRefused: (id) => {
      log.push("told " + id);
      if (options.throws === true) throw new Error("listener");
    }
  });
  return { refusals, table, log, failures };
}

const sent = [
  { event_id: "a", item: "it_a", event: "item.ready" },
  { event_id: "b", item: "it_b", event: "item.content" },
  { event_id: "c", item: "it_c", event: "reply.seen" }
];

test("an answer of the wrong types is an empty one, and ids like __proto__ are only ids", () => {
  const empty = { accepted: [], rejected: [] };
  for (const body of [null, 7, "x", [], { accepted: "a", rejected: {} }, { accepted: null }]) {
    assert.deepEqual(parsePostAnswer(body), empty, JSON.stringify(body));
  }
  assert.deepEqual(
    parsePostAnswer({
      accepted: ["a", 7, null, "__proto__"],
      rejected: [null, "b", { event_id: 3 }, { event_id: "b", code: 9, reason: "<b>no</b>" }]
    }),
    { accepted: ["a", "__proto__"], rejected: [{ event_id: "b", code: null, reason: "<b>no</b>" }] }
  );
});

test("a refusal with no code leaves the queue and marks its item, and a refused read mark says nothing", () => {
  const r = rig();
  const answer = parsePostAnswer({
    accepted: [],
    rejected: [{ event_id: "a", reason: "unknown event type" }, { event_id: "c" }, { event_id: "stranger" }]
  });
  assert.deepEqual(r.refusals.settle(sent, answer), ["a", "c"]);
  const raised = r.table.get("it_a");
  assert.equal(raised?.code, "RUN_EVENT_REFUSED");
  assert.deepEqual(raised.detail, { item: "it_a", helper_code: null, reason: "unknown event type" });
  assert.deepEqual([...r.table.keys()], ["it_a"]);
  assert.deepEqual(r.log.filter((line) => line.startsWith("told")), ["told it_a"]);
  assert.equal(r.refusals.refusalFor("it_a")?.code, "RUN_EVENT_REFUSED");
});

test("a later event of the item that is accepted clears its refusal, from memory too", () => {
  const r = rig();
  r.refusals.settle(sent, parsePostAnswer({ rejected: [{ event_id: "a", code: "X" }] }));
  r.refusals.settle(sent, parsePostAnswer({ accepted: ["a"] }));
  assert.equal(r.refusals.refusalFor("it_a"), null);
  assert.equal(r.table.size, 0);
});

test("a refusal kept by an earlier load is read once, and then from memory", () => {
  const r = rig();
  r.table.set("it_b", failure("RUN_EVENT_REFUSED"));
  for (let i = 0; i < 4; i += 1) assert.equal(r.refusals.refusalFor("it_b")?.code, "RUN_EVENT_REFUSED");
  assert.deepEqual(r.log, ["read it_b"]);
});

test("a full storage is a chip, and a listener that throws breaks nothing", () => {
  const full = rig({ full: true, throws: true });
  assert.deepEqual(full.refusals.settle(sent, parsePostAnswer({ rejected: [{ event_id: "a" }, { event_id: "b" }] })), ["a", "b"]);
  assert.deepEqual(full.failures.map((each) => each.code), ["STORAGE_QUOTA", "STORAGE_QUOTA"]);
  assert.deepEqual(full.log.filter((line) => line.startsWith("told")), ["told it_a", "told it_b"]);
  assert.equal(full.refusals.refusalFor("it_b")?.code, "RUN_EVENT_REFUSED", "this load still knows");
});

test("an event too big to send marks its item the same way", () => {
  const r = rig();
  r.refusals.tooBig(sent[0] ?? { event_id: "a" });
  assert.equal(r.table.get("it_a")?.code, "RUN_EVENT_REFUSED");
  r.refusals.tooBig(sent[2] ?? { event_id: "c" });
  assert.equal(r.table.size, 1);
});
