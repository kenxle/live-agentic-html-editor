/*
 * read-when: A second script tag starts a second Lahe, or a page has none.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { takeTurn } from "../../../../../src/browser/review-layer/boot/one-copy.ts";
import type { Turn } from "../../../../../src/browser/review-layer/boot/one-copy.ts";

type Ran = readonly string[];

interface FakePage {
  readonly ran: Ran;
  load: (name?: string, start?: () => void) => Turn;
  parsed: () => void;
  tearDown: () => void;
  readonly asked: Ran;
}

function page(readyState: string): FakePage {
  const ran: string[] = [];
  const asked: string[] = [];
  const heard: (() => void)[] = [];
  let state = readyState;
  let isBooted = false;
  let isStarting = false;
  const marks = {
    isBooted: () => {
      asked.push("booted");
      return isBooted;
    },
    isStarting: () => {
      asked.push("starting");
      return isStarting;
    },
    setStarting: (starting: boolean) => {
      asked.push("starting is " + String(starting));
      isStarting = starting;
    }
  };
  const document = {
    get readyState() {
      asked.push("readyState");
      return state;
    },
    addEventListener: (type: string, run: () => void) => {
      asked.push(type);
      heard.push(run);
    }
  };
  return {
    ran,
    asked,
    load: (name = "copy", start = () => { isBooted = true; }) =>
      takeTurn(marks, document, {
        publish: () => {
          ran.push(name + " published");
        },
        start: () => {
          ran.push(name + " started");
          start();
        }
      }),
    parsed: () => {
      state = "interactive";
      for (const run of heard.splice(0)) run();
    },
    tearDown: () => {
      isBooted = false;
    }
  };
}

const nothing = (): void => undefined;

test("on a parsed page the first copy is published and then starts, at once", () => {
  for (const state of ["interactive", "complete"]) {
    const at = page(state);
    assert.equal(at.load(), "run now");
    assert.deepEqual(at.ran, ["copy published", "copy started"], state);
  }
});

test("while the page is parsed the first copy is published at once, and starts when the page is ready", () => {
  const at = page("loading");
  assert.equal(at.load(), "run when parsed");
  assert.deepEqual(at.ran, ["copy published"]);
  at.parsed();
  assert.deepEqual(at.ran, ["copy published", "copy started"]);
});

test("once a copy has booted, a second one asks once and does nothing", () => {
  const at = page("complete");
  at.load("first");
  const before = at.asked.length;
  assert.equal(at.load("second"), "another copy runs");
  assert.deepEqual(at.ran, ["first published", "first started"]);
  assert.deepEqual(at.asked.slice(before), ["booted"]);
});

test("two tags in one document: the first has not booted yet, and the second still does nothing", () => {
  const at = page("loading");
  at.load("first");
  const before = at.asked.length;
  assert.equal(at.load("second"), "another copy runs");
  assert.deepEqual(at.asked.slice(before), ["booted", "starting"]);
  at.parsed();
  assert.deepEqual(at.ran, ["first published", "first started"]);
});

test("a copy that did not boot does not stop a later one once the page has loaded", () => {
  const at = page("loading");
  at.load("first", nothing);
  at.parsed();
  assert.equal(at.load("second"), "run now");
  assert.deepEqual(at.ran, ["first published", "first started", "second published", "second started"]);
});

test("a copy whose start throws as the page is ready does not stop a later one", () => {
  const at = page("loading");
  at.load("first", () => {
    throw new Error("the start broke");
  });
  assert.throws(() => { at.parsed(); }, /the start broke/);
  assert.equal(at.load("second"), "run now");
});

test("after a teardown a new copy starts", () => {
  const at = page("complete");
  at.load("first");
  at.tearDown();
  assert.equal(at.load("second"), "run now");
  assert.equal(at.ran.at(-1), "second started");
});
