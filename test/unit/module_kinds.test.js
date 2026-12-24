// read-when: Changing "type" in the root package.json or in a folder's own, or when lahe, lahe-verify or a script stops with "require is not defined".

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const REPO = path.join(__dirname, "..", "..");

const kindOf = (folder) => JSON.parse(fs.readFileSync(path.join(REPO, folder, "package.json"), "utf8")).type;

test("the repo is ES modules, and each folder that holds CommonJS says so itself", () => {
  assert.equal(kindOf("."), "module");
  for (const folder of ["bin", "scripts", "skills/verify-lahe/bin", "test"]) assert.equal(kindOf(folder), "commonjs", folder);
});

for (const [name, file, first] of [["lahe", "bin/lahe.js", /^usage: lahe /m], ["lahe-verify", "skills/verify-lahe/bin/lahe-verify", /^lahe-verify up /m]]) {
  test(name + " starts", () => {
    const ran = childProcess.spawnSync(process.execPath, [path.join(REPO, file), "--help"], { encoding: "utf8" });
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(ran.stdout, first);
  });
}
