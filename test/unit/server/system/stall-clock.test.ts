/*
 * read-when: Changing src/server/system/stall-clock.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createStallClock, STALL_LATE_MS, STALL_TICK_MS } from "../../../../src/server/system/stall-clock.ts";
import type { StallClock } from "../../../../src/server/system/stall-clock.ts";

function rig(t: TestContext): { readonly at: { ms: number }; readonly late: number[]; readonly clock: StallClock } {
  const at = { ms: 1000 };
  const late: number[] = [];
  const clock = createStallClock({ onStall: (ms) => late.push(ms), now: () => at.ms });
  t.after(() => {
    clock.stop();
  });
  return { at, late, clock };
}

test("a timer 1,999 ms late is no standstill, 2,000 ms late is one", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const r = rig(t);
  r.clock.start();
  r.at.ms += STALL_TICK_MS + STALL_LATE_MS - 1;
  r.clock.tick();
  assert.deepEqual(r.late, []);
  r.at.ms += STALL_TICK_MS + STALL_LATE_MS;
  r.clock.tick();
  assert.deepEqual(r.late, [STALL_LATE_MS]);
});

test("two standstills in a row are each told, measured from the tick before", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const r = rig(t);
  r.clock.start();
  r.at.ms += 36000;
  r.clock.tick();
  r.at.ms += 12000;
  r.clock.tick();
  r.at.ms += STALL_TICK_MS;
  r.clock.tick();
  assert.deepEqual(r.late, [31000, 7000]);
});

test("the started clock ticks by itself every five seconds, and stop ends it", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const r = rig(t);
  r.clock.start();
  r.at.ms += 40000;
  t.mock.timers.tick(STALL_TICK_MS);
  assert.deepEqual(r.late, [35000]);
  r.clock.stop();
  r.at.ms += 40000;
  t.mock.timers.tick(STALL_TICK_MS);
  assert.deepEqual(r.late, [35000]);
});

test("a look between ticks tells a standstill at once, and the next tick does not tell it again", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const r = rig(t);
  r.clock.start();
  r.at.ms += STALL_TICK_MS + STALL_LATE_MS - 1;
  r.clock.look();
  assert.deepEqual(r.late, []);
  r.at.ms += 60000;
  r.clock.look();
  assert.deepEqual(r.late, [61999]);
  r.at.ms += STALL_TICK_MS;
  r.clock.tick();
  assert.deepEqual(r.late, [61999]);
});
