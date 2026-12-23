/*
 * read-when: Changing src/server/library/list-answers.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { joinList } from "../../../../src/browser/library-page/held-list.ts";
import type { HeldList } from "../../../../src/browser/library-page/held-list.ts";
import { isJsonObject } from "../../../../src/contract/json-object.ts";
import type { JsonObject } from "../../../../src/contract/json-object.ts";
import type { LibraryList, ListedReview, ListedSession } from "../../../../src/contract/library-list.ts";
import { reviewOrder, sessionOrder } from "../../../../src/domain/library-changes.ts";
import { createListAnswers, GONE_KEPT, ROWS_A_TURN, SESSIONS_A_TURN } from "../../../../src/server/library/list-answers.ts";
import type { ListAnswers } from "../../../../src/server/library/list-answers.ts";

function review(id: string, last: string, over: Partial<ListedReview> = {}): ListedReview {
  return {
    id,
    title: id,
    display_name: id,
    file: id + ".html",
    folder: null,
    path_hint: "~/docs",
    project_path: null,
    fold_kind: null,
    project: null,
    last,
    waiting: 0,
    total: 1,
    counts_as_of: last,
    ended: false,
    retired: false,
    served_url: null,
    openable: "yes",
    kind: "static",
    starred: false,
    custom_name: null,
    unreadable: false,
    request: null,
    pages: [],
    folded_from: [],
    address: null,
    moved: false,
    ...over
  };
}

function session(id: string, reviews: ListedReview[], over: Partial<ListedSession> = {}): ListedSession {
  const ordered = [...reviews].sort(reviewOrder);
  return {
    id,
    name: id,
    name_from_page: false,
    custom_name: null,
    projects: [],
    watching: null,
    away: null,
    last: ordered[0]?.last ?? null,
    reviews: ordered,
    ...over
  };
}

function listOf(sessions: ListedSession[], over: Partial<LibraryList> = {}): LibraryList {
  return {
    attached: null,
    notice: null,
    state_dir: null,
    launch: { direct: false, host: null },
    sessions: [...sessions].sort(sessionOrder),
    ...over
  };
}

const at = (minute: number): string => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

function answers(epoch = "abcd0123"): { readonly made: ListAnswers; readonly turns: () => number } {
  let turns = 0;
  return {
    made: createListAnswers({
      epoch,
      nextTurn: () => {
        turns += 1;
        return Promise.resolve();
      }
    }),
    turns: () => turns
  };
}

async function ask(made: ListAnswers, list: LibraryList, since: string | null): Promise<JsonObject> {
  const value: unknown = JSON.parse((await made.answer(list, since)).toString("utf8"));
  assert.ok(isJsonObject(value));
  return value;
}

function stampOf(value: JsonObject): string {
  const stamp = value["stamp"];
  assert.ok(typeof stamp === "string");
  return stamp;
}

function sessionsOf(value: JsonObject): readonly JsonObject[] {
  const sessions = value["sessions"];
  assert.ok(Array.isArray(sessions));
  return sessions.filter(isJsonObject);
}

function rowsOf(value: JsonObject): readonly (string | undefined)[] {
  return sessionsOf(value).flatMap((one) => {
    const reviews = one["reviews"];
    assert.ok(Array.isArray(reviews));
    return reviews.filter(isJsonObject).map((row) => (typeof row["id"] === "string" ? row["id"] : undefined));
  });
}

test("with no stamp the answer is the whole list, with a stamp", async () => {
  const { made } = answers();
  const list = listOf([session("s_1", [review("r_1", at(1))]), session("s_2", [])], { state_dir: "/x", notice: "PROTO_CATALOG_UNREADABLE" });
  const value = await ask(made, list, null);
  const { stamp, ...rest } = value;
  assert.equal(typeof stamp, "string");
  assert.equal("since" in value, false);
  assert.deepEqual(rest, JSON.parse(JSON.stringify(list)));
});

test("with nothing changed the answer has no session, the same stamp, and is small", async () => {
  const { made } = answers();
  const list = listOf([session("s_1", [review("r_1", at(1))])]);
  const first = await ask(made, list, null);
  const bytes = await made.answer(listOf([...list.sessions]), stampOf(first));
  assert.ok(bytes.length < 200, String(bytes.length));
  const second = await ask(made, list, stampOf(first));
  assert.deepEqual(second["sessions"], []);
  assert.deepEqual(second["gone"], []);
  assert.equal(second["since"], first["stamp"]);
  assert.equal(second["stamp"], first["stamp"]);
});

test("a row built again with the same text is no change", async () => {
  const { made } = answers();
  const first = await ask(made, listOf([session("s_1", [review("r_1", at(1))])]), null);
  const second = await ask(made, listOf([session("s_1", [review("r_1", at(1))])]), stampOf(first));
  assert.deepEqual(second["sessions"], []);
  assert.equal(second["stamp"], first["stamp"]);
});

test("one changed row is sent with its session's own fields and no other row", async () => {
  const { made } = answers();
  const kept = review("r_1", at(1));
  const other = session("s_2", [review("r_3", at(3))]);
  const before = listOf([session("s_1", [kept, review("r_2", at(2))]), other]);
  const first = await ask(made, before, null);
  const after = listOf([session("s_1", [kept, review("r_2", at(2), { waiting: 1 })]), other]);
  const value = await ask(made, after, stampOf(first));
  assert.deepEqual(rowsOf(value), ["r_2"]);
  assert.deepEqual(sessionsOf(value).map((one) => one["id"]), ["s_1"]);
  assert.deepEqual(sessionsOf(value)[0]?.["gone_reviews"], []);
  assert.equal(sessionsOf(value)[0]?.["name"], "s_1");
});

test("a review that left its session is named, and a session that left is in gone", async () => {
  const { made } = answers();
  const first = await ask(made, listOf([session("s_1", [review("r_1", at(1)), review("r_2", at(2))]), session("s_2", [review("r_3", at(3))])]), null);
  const value = await ask(made, listOf([session("s_1", [review("r_2", at(2))])]), stampOf(first));
  assert.deepEqual(value["gone"], ["s_2"]);
  assert.deepEqual(sessionsOf(value)[0]?.["gone_reviews"], ["r_1"]);
  assert.deepEqual(rowsOf(value), []);
});

test("a session that left is a change of its own, so the stamp moves and the next answer does not name it again", async () => {
  const { made } = answers();
  const stays = session("s_1", [review("r_1", at(1))]);
  const first = await ask(made, listOf([stays, session("s_2", [])]), null);
  const value = await ask(made, listOf([stays]), stampOf(first));
  assert.notEqual(value["stamp"], first["stamp"]);
  assert.deepEqual((await ask(made, listOf([stays]), stampOf(value)))["gone"], []);
});

test("a session that left and came back is in both, with every row", async () => {
  const { made } = answers();
  const one = session("s_1", [review("r_1", at(1))]);
  const first = await ask(made, listOf([one]), null);
  await ask(made, listOf([]), stampOf(first));
  const value = await ask(made, listOf([one]), stampOf(first));
  assert.deepEqual(value["gone"], ["s_1"]);
  assert.deepEqual(rowsOf(value), ["r_1"]);
});

test("a change of what stands above the sessions moves the stamp and sends no session", async () => {
  const { made } = answers();
  const one = session("s_1", [review("r_1", at(1))]);
  const first = await ask(made, listOf([one]), null);
  const value = await ask(made, listOf([one], { attached: { session: "s_9", name: null, watching: true, closed: false } }), stampOf(first));
  assert.notEqual(value["stamp"], first["stamp"]);
  assert.deepEqual(value["sessions"], []);
  assert.ok(isJsonObject(value["attached"]));
});

test("only a stamp of this start, no newer than the present one, is answered with changes", async () => {
  const { made } = answers("abcd0123");
  const list = listOf([session("s_1", [review("r_1", at(1))])]);
  const first = stampOf(await ask(made, list, null));
  assert.equal(first, "abcd0123.1");
  const strange = ["", "1", "abcd0124.1", "abcd0123.2", "../x", "abcd0123.1234567890123", "abcd0123.1 ", "ABCD0123.1", "abcd0123.-1", "abcd0123.1,abcd0123.1"];
  for (const since of strange) {
    const value = await ask(made, list, since);
    assert.equal("since" in value, false, since);
    assert.deepEqual(rowsOf(value), ["r_1"], since);
  }
  assert.equal((await ask(made, list, first))["since"], first);
});

test("two pages each hold their own stamp", async () => {
  const { made } = answers();
  const kept = review("r_1", at(1));
  const early = stampOf(await ask(made, listOf([session("s_1", [kept])]), null));
  const late = stampOf(await ask(made, listOf([session("s_1", [kept, review("r_2", at(2))])]), null));
  const list = listOf([session("s_1", [kept, review("r_2", at(2)), review("r_3", at(3))])]);
  assert.deepEqual(rowsOf(await ask(made, list, early)), ["r_3", "r_2"]);
  assert.deepEqual(rowsOf(await ask(made, list, late)), ["r_3"]);
});

test("past 1,000 sessions that left, an older stamp gets the whole list", async () => {
  const { made } = answers();
  const many = [...Array(GONE_KEPT + 1).keys()].map((n) => session("s_" + String(n), []));
  const old = stampOf(await ask(made, listOf(many), null));
  const value = await ask(made, listOf([session("s_new", [])]), old);
  assert.equal("since" in value, false);
  const next = await ask(made, listOf([session("s_new", [])]), stampOf(value));
  assert.equal(next["since"], value["stamp"]);
});

test("one agent's heartbeat costs under 1 KB at 100 rows and at 2,000", async () => {
  for (const rows of [100, 2000]) {
    const { made } = answers();
    const others = [...Array(rows / 20).keys()].map((n) =>
      session("s_" + String(n), [...Array(20).keys()].map((k) => review("r_" + String(n) + "_" + String(k), at(k))))
    );
    const first = stampOf(await ask(made, listOf(others), null));
    const [head, ...rest] = others;
    assert.ok(head);
    const watched = { ...head, watching: { session: head.id, name: "agent", state: "working" as const, last_active: at(90) } };
    const bytes = await made.answer(listOf([watched, ...rest]), first);
    assert.ok(bytes.length < 1024, String(rows) + " rows: " + String(bytes.length));
  }
});

test("a long list is taken and sent a slice at a time", async () => {
  const many = [...Array(SESSIONS_A_TURN * 4).keys()].map((n) => session("s_" + String(n), []));
  const sessions = answers();
  await sessions.made.answer(listOf(many), null);
  assert.equal(sessions.turns(), 4);
  const rows = [...Array(5).keys()].map((n) =>
    session("s_" + String(n), [...Array(ROWS_A_TURN).keys()].map((k) => review("r_" + String(n) + "_" + String(k), at(k))))
  );
  const made = answers();
  await made.made.answer(listOf(rows), null);
  assert.equal(made.turns(), 10);
});

test("two asks at once are taken in turn", async () => {
  const made = createListAnswers({ epoch: "abcd0123", nextTurn: () => new Promise((resolve) => setImmediate(resolve)) });
  const rows = [...Array(ROWS_A_TURN * 3).keys()].map((k) => review("r_" + String(k), at(k)));
  const one = session("s_1", rows);
  const two = session("s_2", [review("r_x", at(1))]);
  const [first, second] = await Promise.all([ask(made, listOf([one]), null), ask(made, listOf([one, two]), null)]);
  assert.equal(sessionsOf(first).length, 1);
  assert.equal(sessionsOf(second).length, 2);
  assert.notEqual(first["stamp"], second["stamp"]);
});

interface Page {
  held: HeldList | null;
  late: unknown[];
}

interface World {
  sessions: Map<string, ListedSession>;
  attached: LibraryList["attached"];
  left: ListedSession[];
  made: number;
}

function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

function pick<T>(random: (below: number) => number, from: readonly T[]): T | undefined {
  return from[random(from.length)];
}

function put(world: World, one: ListedSession, reviews: readonly ListedReview[]): void {
  const ordered = [...reviews].sort(reviewOrder);
  world.sessions.set(one.id, { ...one, reviews: ordered, last: ordered[0]?.last ?? null });
}

function newReview(world: World, random: (below: number) => number): ListedReview {
  world.made += 1;
  return review("r_" + String(world.made), at(random(40)));
}

function changeWorld(world: World, random: (below: number) => number): void {
  const one = pick(random, [...world.sessions.values()]);
  const row = one === undefined ? undefined : pick(random, one.reviews);
  const rest = one === undefined ? [] : one.reviews.filter((other) => other !== row);
  switch (random(12)) {
    case 0:
      if (one && row) put(world, one, [...rest, { ...row, waiting: random(3), last: at(random(40)) }]);
      return;
    case 1:
      if (one && row) put(world, one, [...rest, { ...row }]);
      return;
    case 2:
      if (one) put(world, one, [...one.reviews, newReview(world, random)]);
      return;
    case 3:
      if (one && row) put(world, one, rest);
      return;
    case 4: {
      const to = pick(random, [...world.sessions.values()]);
      if (one && row && to && to.id !== one.id) {
        put(world, one, rest);
        put(world, to, [...to.reviews, row]);
      }
      return;
    }
    case 5:
      if (one) {
        const watching = random(2) === 0 ? null : { session: one.id, name: null, state: "working" as const, last_active: at(random(60)) };
        world.sessions.set(one.id, { ...one, watching });
      }
      return;
    case 6:
      if (one) {
        world.sessions.delete(one.id);
        world.left.push(one);
      }
      return;
    case 7: {
      const back = world.left.splice(random(world.left.length + 1), 1)[0];
      if (back) put(world, back, random(2) === 0 ? back.reviews : [newReview(world, random)]);
      return;
    }
    case 8:
      world.made += 1;
      put(world, session("s_" + String(world.made), []), [newReview(world, random)]);
      return;
    case 9:
      world.attached = random(2) === 0 ? null : { session: "s_a", name: null, watching: random(2) === 0, closed: false };
      return;
    default:
  }
}

function join(page: Page, value: unknown): "joined" | "ask-whole" {
  const joined = joinList(page.held, value);
  assert.notEqual(joined.kind, "unreadable");
  if (joined.kind === "ask-whole") return "ask-whole";
  if (joined.kind !== "unreadable") page.held = joined.held;
  return "joined";
}

test("pages that lose, delay and repeat answers hold the whole list after the next good one", async () => {
  for (let seed = 1; seed <= 50; seed += 1) {
    const random = randomFrom(seed * 7919);
    const world: World = { sessions: new Map(), attached: null, left: [], made: 0 };
    let made = answers("00000001").made;
    let starts = 1;
    const pages: Page[] = [0, 1, 2].map(() => ({ held: null, late: [] }));
    const list = (): LibraryList => listOf([...world.sessions.values()], { attached: world.attached });

    async function good(page: Page, where: string): Promise<void> {
      const now = list();
      const value = await ask(made, now, page.held?.stamp ?? null);
      assert.equal(join(page, value), "joined", where);
      const held = page.held?.value;
      assert.ok(held);
      const wanted: unknown = JSON.parse(JSON.stringify(now));
      assert.deepEqual({ sessions: held["sessions"], attached: held["attached"] }, isJsonObject(wanted) && { sessions: wanted["sessions"], attached: wanted["attached"] }, where);
    }

    for (let step = 0; step < 30; step += 1) {
      for (let changes = random(4); changes > 0; changes -= 1) changeWorld(world, random);
      if (random(40) === 0) {
        starts += 1;
        made = answers(starts.toString(16).padStart(8, "0")).made;
      }
      for (const [index, page] of pages.entries()) {
        const where = "seed " + String(seed) + " step " + String(step) + " page " + String(index);
        const doing = random(6);
        if (doing === 0) await good(page, where);
        else if (doing === 1) await made.answer(list(), page.held?.stamp ?? null);
        else if (doing === 2) page.late.push(await ask(made, list(), page.held?.stamp ?? null));
        else if (doing === 3 && page.late.length > 0) {
          const slot = random(page.late.length);
          const value = page.late[slot];
          if (random(2) === 0) page.late.splice(slot, 1);
          if (join(page, value) === "ask-whole") join(page, await ask(made, list(), null));
        }
      }
    }
    for (const [index, page] of pages.entries()) await good(page, "seed " + String(seed) + " end page " + String(index));
  }
});
