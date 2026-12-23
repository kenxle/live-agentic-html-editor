/*
 * read-when: Something is slow, or missing, in the first seconds of a large review.
 * not-for: What a reader can do between two pieces; see test/browser/start_and_stop.spec.js.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { DRAWN_AT_ONCE, LONGEST_SLICE_MS, SLICE_MS, createLoading } from "../../../../../src/browser/review-layer/boot/loading.ts";
import type { LoadStage, LoadWork, Loading } from "../../../../../src/browser/review-layer/boot/loading.ts";
import { KIND, STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

const fixtures = createFixtures({ seed: "loading" });
const at = (minute: number): string => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

const open = (minute: number): Item => fixtures.comment({ state: STATE.READY, created_at: at(minute), updated_at: at(minute) });
const done = (minute: number): Item => ({ ...open(minute), state: STATE.HANDLED });
const edit = (minute: number): Item => fixtures.edit({ state: STATE.READY, created_at: at(minute), updated_at: at(minute) });
const many = (count: number, make: (minute: number) => Item): readonly Item[] => [...Array(count).keys()].map((minute) => make(minute));
const ids = (items: readonly Item[]): readonly string[] => items.map((item) => item.id);

interface Costs { readonly between?: number; readonly pass?: number; readonly mark?: number; readonly card?: number; readonly blocks?: number }

function world(records: readonly Item[], costs: Costs = {}, broken: Partial<Record<keyof LoadWork, () => boolean>> = {}) {
  let now = 0;
  let task: (() => void) | null = null;
  const log: string[] = [];
  const said: unknown[] = [];
  const painted: string[] = [];
  const passes: (readonly string[])[] = [];
  const drawn = new Set<string>();
  const tasks: { readonly stage: LoadStage; readonly took: number; readonly drew: number }[] = [];
  const page = { records };

  const breaks = (what: keyof LoadWork): void => {
    if (broken[what]?.() === true) throw new Error(what + " broke");
  };
  const pass = (what: "placeEdits" | "placeAll") => (): void => {
    log.push(what);
    now += costs.pass ?? 0;
    breaks(what);
    passes.push(ids(loading.forPass(page.records)));
  };
  const loading: Loading = createLoading(
    {
      now: () => now,
      nextTask: (run) => {
        assert.equal(task, null, "one task is asked for at a time");
        task = run;
        return () => {
          task = null;
        };
      }
    },
    {
      records: () => page.records,
      readPage: () => {
        log.push("page");
        breaks("readPage");
      },
      placeEdits: pass("placeEdits"),
      placeAll: pass("placeAll"),
      readBlocks: () => {
        log.push("blocks");
        now += costs.blocks ?? 0;
        breaks("readBlocks");
      },
      paint: (items, hasTime) => {
        log.push("paint");
        breaks("paint");
        let count = 0;
        for (const item of items) {
          if (count > 0 && !hasTime()) break;
          count += 1;
          now += costs.mark ?? 0;
          painted.push(item.id);
        }
        return count;
      },
      drawCards: (items) => {
        log.push("cards");
        now += items.length * (costs.card ?? 0);
        breaks("drawCards");
        for (const item of items) drawn.add(item.id);
      },
      refreshCards: () => {
        log.push("refresh");
        breaks("refreshCards");
        for (const item of loading.admitted(page.records)) drawn.add(item.id);
      },
      failed: (error) => {
        said.push(error);
      }
    }
  );

  function turn(): boolean {
    const run = task;
    if (!run) return false;
    task = null;
    now += costs.between ?? 0;
    const [stage, began, had] = [loading.stage(), now, drawn.size];
    run();
    tasks.push({ stage, took: now - began, drew: drawn.size - had });
    return true;
  }
  function toEnd(): void {
    for (let turns = 0; turn(); turns += 1) assert.ok(turns < 5000, "the load ends");
  }
  function until(stage: LoadStage): void {
    while (loading.stage() !== stage) assert.ok(turn(), "the load reaches " + stage);
  }
  return { loading, page, log, said, painted, passes, drawn, tasks, turn, toEnd, until, isAsleep: () => task === null };
}

describe("the order of the pieces", () => {
  test("nothing is done in the task that starts the load", () => {
    const it = world(many(60, open));
    it.loading.start();
    assert.deepEqual(it.log, []);
    assert.equal(it.loading.stage(), "page");
  });

  test("the page, edits, places, blocks, marks, open cards, done cards, each in a task of its own", () => {
    const it = world([...many(40, open), ...many(40, done)]);
    it.loading.start();
    it.toEnd();
    const stages = it.tasks.map((task) => task.stage);
    assert.deepEqual([...new Set(stages)], ["page", "edits", "places", "blocks", "marks", "open cards", "done cards"]);
    for (const once of ["page", "placeEdits", "placeAll", "blocks"]) assert.equal(it.log.filter((what) => what === once).length, 1, once);
    assert.equal(it.loading.stage(), "in");
  });

  test("the first pass gets hand edits and decisions only, the second gets every record", () => {
    const records = [open(1), edit(2), { ...open(4), kind: KIND.CHOICE }, done(3)];
    const it = world(records);
    it.loading.start();
    it.toEnd();
    assert.deepEqual(it.passes, [[ids(records)[1], ids(records)[2]], ids(records)]);
    assert.equal(it.loading.forPass(records), records, "and every later pass");
  });

  test("with nothing but edits there is one pass, not the same one twice", () => {
    const it = world(many(3, edit));
    it.loading.start();
    it.toEnd();
    assert.equal(it.passes.length, 1);
  });

  test("a piece draws the records it lets in and no others, and one refresh ends the load", () => {
    const it = world([...many(100, open), ...many(100, done)]);
    it.loading.start();
    it.toEnd();
    assert.equal(it.log.filter((what) => what === "refresh").length, 1);
    assert.equal(it.log.at(-1), "refresh");
    assert.equal(it.tasks.reduce((sum, task) => sum + task.drew, 0), 200);
    assert.equal(it.tasks.at(-1)?.drew, 0, "nothing was left for the refresh");
  });

  test("open cards come first, the newest first, so that each comes in below the last", () => {
    const records = [...many(40, done), ...many(40, open)];
    const it = world(records);
    it.loading.start();
    it.toEnd();
    assert.deepEqual([...it.drawn].length, 80);
    const batches: string[][] = [];
    const again = world(records);
    let had = 0;
    again.loading.start();
    while (again.turn()) {
      batches.push([...again.drawn].slice(had));
      had = again.drawn.size;
    }
    const minute = new Map(records.map((item) => [item.id, Date.parse(item.updated_at)]));
    const isOpen = new Set(ids(records.slice(40)));
    const came = batches.filter((batch) => batch.length > 0);
    const openOnes = came.map((batch) => batch.filter((id) => isOpen.has(id)));
    let oldest = Infinity;
    for (const batch of openOnes.filter((each) => each.length > 0)) {
      const times = batch.map((id) => minute.get(id) ?? 0);
      assert.ok(Math.max(...times) < oldest);
      oldest = Math.min(...times);
    }
    const lastOpen = came.findLastIndex((batch) => batch.some((id) => isOpen.has(id)));
    assert.ok(came.slice(0, lastOpen).every((batch) => batch.every((id) => isOpen.has(id))), "no done card before the last open one");
  });
});

describe("how long a piece takes", () => {
  test("marks stop at the limit, and at least one is painted however slow it is", () => {
    const quick = world(many(100, open), { mark: 1 });
    quick.loading.start();
    quick.toEnd();
    const marks = quick.tasks.filter((task) => task.stage === "marks");
    assert.ok(marks.every((task) => task.took <= SLICE_MS), JSON.stringify(marks));
    assert.equal(quick.painted.length, 100);

    const slow = world(many(100, open), { mark: 50 });
    slow.loading.start();
    slow.toEnd();
    assert.equal(slow.tasks.filter((task) => task.stage === "marks").length, 100);
    assert.equal(new Set(slow.painted).size, 100);
  });

  test("the step doubles after a quick piece and halves after a slow one, between 5 and 80", () => {
    const steps = (card: number): readonly number[] => {
      const it = world(many(600, open), { card });
      it.loading.start();
      it.toEnd();
      return it.tasks.map((task) => task.drew).filter((drew) => drew > 0);
    };
    assert.deepEqual(steps(0).slice(0, 7), [5, 10, 20, 40, 80, 80, 80]);
    assert.deepEqual(steps(0.5).slice(0, 5), [5, 10, 20, 20, 20]);
    assert.deepEqual(steps(1).slice(0, 4), [5, 10, 10, 10]);
    assert.ok(steps(5).every((drew) => drew === 5));
  });

  test("where the page itself takes long between two pieces, a piece may take as long, up to forty", () => {
    const longest = (between: number): number => {
      const it = world(many(600, open), { between, card: 1, mark: 1 });
      it.loading.start();
      it.toEnd();
      return Math.max(...it.tasks.map((task) => task.took));
    };
    assert.equal(longest(0), 12, "marks fill the slice");
    assert.equal(longest(25), 25);
    assert.equal(longest(400), LONGEST_SLICE_MS);
  });

  test("a slower machine gets more pieces and the same cards", () => {
    const records = [...many(100, open), ...many(100, done)];
    const run = (card: number) => {
      const it = world(records, { card, mark: card });
      it.loading.start();
      it.toEnd();
      return it;
    };
    const [quick, slow] = [run(0.01), run(3)];
    assert.ok(slow.tasks.length > quick.tasks.length);
    assert.deepEqual([...slow.drawn].sort(), [...quick.drawn].sort());
    assert.deepEqual(slow.painted, quick.painted);
  });
});

describe("a small review", () => {
  test("at most thirty records are in from the first task, and the rest of the order is the same", () => {
    const it = world(many(DRAWN_AT_ONCE, open));
    assert.equal(it.loading.coming().length, 0);
    assert.equal(it.loading.admitted(it.page.records).length, DRAWN_AT_ONCE);
    it.loading.start();
    it.toEnd();
    assert.deepEqual(it.log, ["page", "placeEdits", "placeAll", "blocks", "paint", "refresh"]);
    assert.equal(world(many(DRAWN_AT_ONCE + 1, open)).loading.coming().length, DRAWN_AT_ONCE + 1);
  });

  test("a page with no record still gets its pass and its end", () => {
    const it = world([]);
    let ended = 0;
    it.loading.whenIn(() => {
      ended += 1;
    });
    it.loading.start();
    it.toEnd();
    assert.deepEqual(it.log, ["placeEdits", "blocks", "refresh"]);
    assert.equal(ended, 1);
  });
});

describe("letting a record in by name", () => {
  for (const stage of ["page", "edits", "places", "blocks", "marks", "open cards", "done cards"] as const) {
    test("in the stage " + stage + ", its card is drawn before letIn answers", () => {
      const it = world([...many(40, done), ...many(40, open)]);
      it.loading.start();
      it.until(stage);
      const last = it.loading.coming().at(0);
      assert.ok(last);
      assert.equal(it.loading.isIn(last.id), false);
      it.loading.letIn([last.id]);
      assert.equal(it.loading.isIn(last.id), true);
      assert.ok(it.drawn.has(last.id));
      it.toEnd();
      assert.equal(it.drawn.size, 80);
    });
  }

  test("many names are one drawing; a name that is in, or not of this page, is none", () => {
    const it = world(many(60, open));
    it.loading.start();
    it.loading.letIn(ids(it.page.records).slice(0, 20));
    assert.equal(it.log.filter((what) => what === "cards").length, 1);
    it.loading.letIn(ids(it.page.records).slice(0, 20));
    it.loading.letIn(["itm_of_another_page"]);
    assert.equal(it.log.filter((what) => what === "cards").length, 1);
    assert.equal(it.loading.isIn("itm_of_another_page"), false);
    it.toEnd();
    it.loading.letIn(["itm_after_the_load"]);
    assert.equal(it.loading.isIn("itm_after_the_load"), true);
  });
});

describe("a record the load has never heard of", () => {
  test("is shown at every piece: a full storage kept it out of the list, and its card is the only place with its words", () => {
    const it = world([...many(40, done), ...many(40, open)]);
    const unstored = open(90);
    it.loading.start();
    do {
      const shown = ids(it.loading.admitted([...it.page.records, unstored]));
      assert.ok(shown.includes(unstored.id), "at " + it.loading.stage());
      assert.equal(shown.length, 81 - it.loading.coming().length, "and nothing that is still to come");
    } while (it.turn());
  });
});

describe("a page that moves while the load runs", () => {
  test("the load goes on with the page that is there, at every piece", () => {
    const [left, next] = [[...many(50, open), edit(60)], [...many(45, open), ...many(45, done), edit(70)]];
    const count = (() => {
      const it = world(left);
      it.loading.start();
      it.toEnd();
      return it.tasks.length;
    })();
    for (let piece = 0; piece < count; piece += 1) {
      const it = world(left);
      it.loading.start();
      for (let done = 0; done < piece; done += 1) it.turn();
      const [passesBefore, paintedBefore] = [it.passes.length, it.painted.length];
      it.drawn.clear();
      it.page.records = next;
      it.loading.again();
      it.toEnd();
      const theirs = new Set(ids(left));
      assert.ok(it.passes.slice(passesBefore).every((pass) => pass.every((id) => !theirs.has(id))), "a pass at piece " + String(piece));
      assert.ok(it.painted.slice(paintedBefore).every((id) => !theirs.has(id)), "a mark at piece " + String(piece));
      assert.ok([...it.drawn].every((id) => !theirs.has(id)), "a card at piece " + String(piece));
      assert.ok(ids(next).every((id) => it.drawn.has(id)), "every card at piece " + String(piece));
      assert.equal(it.loading.stage(), "in");
    }
  });

  test("a page that comes back at every piece does not start the load over", () => {
    const it = world([...many(100, open), ...many(100, done)]);
    it.loading.start();
    let turns = 0;
    while (it.turn()) {
      it.loading.again();
      turns += 1;
    }
    const plain = world([...many(100, open), ...many(100, done)]);
    plain.loading.start();
    plain.toEnd();
    assert.equal(turns, plain.tasks.length);
    assert.equal(new Set(it.painted).size, it.painted.length, "no mark twice");
  });

  test("a move to a small page shows all its cards at once", () => {
    const it = world(many(60, open));
    it.loading.start();
    it.page.records = many(10, open);
    it.loading.again();
    assert.equal(it.loading.coming().length, 0);
  });

  test("a remount paints again what the load has painted, and leaves the rest to the load", () => {
    const it = world(many(60, open), { mark: 1 });
    const { records } = it.page;
    it.loading.start();
    assert.deepEqual(it.loading.marked(records), []);
    it.until("marks");
    it.turn();
    assert.deepEqual([...ids(it.loading.marked(records))].sort(), [...it.painted].sort());
    it.until("open cards");
    assert.equal(it.loading.marked(records), records);
  });
});

describe("a piece that fails", () => {
  const works = ["readPage", "placeEdits", "placeAll", "readBlocks", "paint", "drawCards", "refreshCards"] as const;
  for (const what of works) {
    test(what + ": the pieces after it run, it is said once, and every record is in", () => {
      const records = [edit(90), ...many(40, open), ...many(40, done)];
      const it = world(records, {}, { [what]: () => true });
      const told: string[] = [];
      it.loading.whenPlaced(() => told.push("placed"));
      it.loading.whenIn(() => told.push("in"));
      it.loading.start();
      it.toEnd();
      assert.deepEqual(told, ["placed", "in"]);
      assert.equal(it.said.length, 1);
      assert.equal(it.loading.coming().length, 0);
      for (const other of ["page", "placeEdits", "placeAll", "blocks", "paint", "cards", "refresh"]) assert.ok(it.log.includes(other), other);
    });

    test(what + ", once: nothing is missing at the end", () => {
      let times = 0;
      const it = world([edit(90), ...many(40, open), ...many(40, done)], {}, { [what]: () => (times += 1) === 1 });
      it.loading.start();
      it.toEnd();
      assert.equal(it.drawn.size, 81);
      if (what !== "paint") assert.equal(new Set(it.painted).size, 81);
      else assert.equal(new Set(it.painted).size, 80, "the one that broke is not tried for ever");
    });
  }

  test("a listener that throws does not stop the next one, or the load", () => {
    const it = world([edit(1)]);
    const told: string[] = [];
    const broken = (): never => {
      throw new Error("a listener");
    };
    it.loading.whenPlaced(broken);
    it.loading.whenPlaced(() => told.push("placed"));
    it.loading.whenIn(broken);
    it.loading.whenIn(() => told.push("in"));
    it.loading.start();
    it.toEnd();
    assert.deepEqual(told, ["placed", "in"]);
    assert.equal(it.said.length, 1, "the same words are said once");
  });

  test("a name that is let in and cannot be drawn does not throw at whoever named it", () => {
    const it = world(many(60, open), {}, { drawCards: () => true });
    it.loading.start();
    it.loading.letIn(ids(it.page.records).slice(0, 1));
    assert.equal(it.said.length, 1);
  });
});

describe("who waits for the load", () => {
  test("with a saved edit, placed comes in the task that ends the first pass and not before", () => {
    const it = world([edit(1), ...many(40, open)]);
    const told: string[] = [];
    it.loading.whenPlaced(() => told.push(it.log.join(" ")));
    it.loading.start();
    it.turn();
    assert.equal(told.length, 0);
    it.turn();
    assert.equal(told.join(), "page placeEdits");
    it.loading.whenPlaced(() => told.push("late"));
    assert.equal(told.join(), "page placeEdits,late", "whoever asks later is told at once");
    it.toEnd();
    assert.equal(told.length, 2);
  });

  test("with nothing to put back, placed comes in the first task", () => {
    const it = world(many(40, open));
    let placed = 0;
    it.loading.whenPlaced(() => {
      placed += 1;
    });
    it.loading.start();
    assert.equal(placed, 1);
    it.toEnd();
    assert.equal(placed, 1);
  });

  test("in comes after the last card", () => {
    const it = world(many(60, open));
    const had: number[] = [];
    const count = (): void => {
      had.push(it.drawn.size);
    };
    it.loading.whenIn(count);
    it.loading.start();
    it.toEnd();
    assert.deepEqual(had, [60]);
    it.loading.whenIn(count);
    assert.deepEqual(had, [60, 60], "whoever asks later is told at once");
  });
});

describe("ending it", () => {
  const stages = ["page", "edits", "places", "blocks", "marks", "open cards", "done cards"] as const;
  for (const stage of stages) {
    test("finishNow in the stage " + stage + " does all that is left, in one go", () => {
      const it = world([edit(90), ...many(100, open), ...many(100, done)], { mark: 5, card: 5 });
      const told: string[] = [];
      it.loading.whenPlaced(() => told.push("placed"));
      it.loading.whenIn(() => told.push("in"));
      it.loading.start();
      it.until(stage);
      it.loading.finishNow();
      assert.equal(it.loading.stage(), "in");
      assert.equal(it.drawn.size, 201);
      assert.equal(new Set(it.painted).size, 201);
      assert.deepEqual(told, ["placed", "in"]);
      assert.ok(it.isAsleep());
    });

    test("stop in the stage " + stage + " does nothing more and tells nobody", () => {
      const it = world([edit(90), ...many(100, open), ...many(100, done)], { mark: 5, card: 5 });
      it.loading.start();
      it.until(stage);
      const told: string[] = [];
      if (stage === "page" || stage === "edits") it.loading.whenPlaced(() => told.push("placed"));
      it.loading.whenIn(() => told.push("in"));
      const had = it.log.length;
      it.loading.stop();
      it.loading.letIn(ids(it.page.records));
      it.loading.again();
      it.loading.finishNow();
      assert.ok(it.isAsleep());
      assert.equal(it.log.length, had);
      assert.deepEqual(told, []);
    });
  }

  test("stop from inside a piece leaves no task behind", () => {
    const it = world([edit(1), ...many(40, open)]);
    it.loading.whenPlaced(() => {
      it.loading.stop();
    });
    it.loading.start();
    it.until("edits");
    it.turn();
    assert.ok(it.isAsleep());
  });
});
