// read-when: Checking that the unit test harness is wired up.

// Trivial passing unit test. Proves the unit test harness (node:test, Node's
// built-in test runner) is wired up. Replace/extend once real modules land.

const test = require("node:test");
const assert = require("node:assert/strict");

test("sanity: arithmetic works", () => {
  assert.equal(1 + 1, 2);
});
