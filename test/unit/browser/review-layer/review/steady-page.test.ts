/*
 * read-when: Changing how the page is held still while it finishes arriving, or when one of these tests fails.
 * not-for: The same in a real browser; see test/browser/steady_reload.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { STEADY_HIDE_MS, lastSteady, steadyAfterReload } from "../../../../../src/browser/review-layer/review/reload/steady-page.ts";
import type { SteadyPage } from "../../../../../src/browser/review-layer/review/reload/steady-page.ts";
import { steadyFake } from "./fake-steady.ts";

export function domTypesFit(win: Window): SteadyPage {
  return steadyAfterReload(win, { text: "words", offset: 0 });
}

const PLACE = { text: "the passage", offset: 100, settleMs: 1000 };

test("the page is hidden, corrected on the first frame and shown with its own style again", () => {
  const h = steadyFake({ style: "color: red", top: 130 });
  const page = steadyAfterReload(h.window, PLACE);
  assert.equal(lastSteady(), page);
  assert.equal(h.style(), "color: red;opacity:0");
  assert.equal(h.hasTimer(STEADY_HIDE_MS), true);
  h.frame();
  assert.deepEqual(h.scrolls, [937]);
  assert.equal(h.style(), "color: red;opacity:1;transition:opacity 120ms linear");
  h.run(140);
  assert.equal(h.style(), "color: red");
  assert.equal(page.state().corrections, 1);
});

test("a page that had no style attribute gets none back, and one that never draws is still shown", () => {
  const h = steadyFake({ style: null, top: 100 });
  const page = steadyAfterReload(h.window, PLACE);
  h.run(STEADY_HIDE_MS);
  h.run(140);
  assert.equal(h.style(), null);
  assert.deepEqual(page.state(), { corrections: 0, revealed: true, stopped: false, hidden: true, reduced: false });
});

test("a drift of two pixels is left alone", () => {
  const h = steadyFake({ top: 102 });
  steadyAfterReload(h.window, PLACE).correct();
  assert.deepEqual(h.scrolls, []);
});

test("the block is put back on load, when fonts are ready and at the end of the settling", async () => {
  const h = steadyFake({ top: 100 });
  const page = steadyAfterReload(h.window, PLACE);
  h.frame();
  h.moveTo(150);
  h.emit("load");
  h.moveTo(150);
  await h.fontsReady();
  h.moveTo(150);
  h.run(PLACE.settleMs + 50);
  assert.equal(page.state().corrections, 3);
  assert.equal(page.state().stopped, true);
  assert.equal(h.listening(), 0);
});

test("the reader's scroll, key, press, wheel or touch ends it, and our own scroll does not", () => {
  for (const act of ["keydown", "pointerdown", "wheel", "touchstart"]) {
    const h = steadyFake({ top: 130 });
    const page = steadyAfterReload(h.window, PLACE);
    h.emit(act);
    assert.equal(page.state().stopped, true, act);
    assert.equal(page.correct(), false, act);
    assert.equal(h.listening(), 0, act);
  }
  const h = steadyFake({ top: 130 });
  const page = steadyAfterReload(h.window, PLACE);
  h.frame();
  h.emit("scroll");
  assert.equal(page.state().stopped, false);
  h.window.scrollY += 40;
  h.emit("scroll");
  assert.equal(page.state().stopped, true);
  assert.equal(page.stop(), false);
});

test("with reduced motion nothing is hidden, and with no words nothing is listened for", () => {
  const still = steadyFake({ reduced: true, top: 130 });
  const page = steadyAfterReload(still.window, PLACE);
  assert.equal(still.style(), null);
  still.frame();
  assert.deepEqual(still.scrolls, [937]);
  assert.equal(page.state().hidden, false);

  const none = steadyFake({ top: 130 });
  const idle = steadyAfterReload(none.window, { text: "", offset: 0 });
  assert.equal(idle.state().revealed, true);
  assert.equal(none.listening(), 0);
});
