// read-when: A test of the skill's words about a drain that exits 2 fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readSkillText } = require("../support/skill.js");

test("the skill says that a drain which exits 2 named what it could not read, and to run it again", () => {
  assert.match(readSkillText().replace(/\s+/g, " "), /A drain that exits 2 has named, on standard error, what it could not read\. Run it again\./);
});
