// read-when: Changing which kinds of file lint allows under src/ (lint_source_kinds.js), its import cycle check (lint_cycles.js), or when these tests fail.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { importCycles } = require("../../scripts/lint_cycles.js");
const { strayFiles } = require("../../scripts/lint_source_kinds.js");

const REPO = path.join(__dirname, "..", "..");

function folder(t, files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-lint-source-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  return dir;
}

/** The cycles among some .ts files, as names without the folder. */
function cyclesIn(t, files) {
  const dir = folder(t, files);
  return importCycles(Object.keys(files).map((name) => path.join(dir, name))).map((cycle) => cycle.map((file) => path.relative(dir, file)));
}

test("only .ts files, tsconfig.json and the pandoc filter belong under src/", (t) => {
  const fine = ["src/domain/text.ts", "src/domain/tsconfig.json", "src/server/rendering/lahe_render.lua", "src/domain/.DS_Store"];
  const stray = ["src/domain/other.lua", "src/domain/x.js", "src/domain/x.txt", "src/server/sites/package.json"];
  const dir = folder(t, Object.fromEntries(fine.concat(stray).map((name) => [name, "\n"])));
  assert.deepEqual(strayFiles(dir), stray);
});

test("the old files that wait for the owner's yes are let through until then, and nothing else in their folders is", (t) => {
  const waiting = ["src/browser/package.json", "src/cli/commands/add.js", "src/cli/index.js", "src/layer/catalog/view_model.js"];
  const stray = ["src/cli/watch/old.js", "src/shared/notes.md"];
  const dir = folder(t, Object.fromEntries(waiting.concat(stray).map((name) => [name, "\n"])));
  assert.deepEqual(strayFiles(dir), stray);
  assert.deepEqual(strayFiles(dir, []), waiting.concat(stray).sort());
});

test("the real tree passes both checks", () => {
  const source = fs.readdirSync(path.join(REPO, "src"), { recursive: true }).filter((name) => name.endsWith(".ts"));
  assert.ok(source.length > 300);
  assert.deepEqual(strayFiles(REPO), []);
  assert.deepEqual(importCycles(source.map((name) => path.join(REPO, "src", name))), []);
});

test("two files that import each other are a cycle, and so are three in a ring", (t) => {
  assert.deepEqual(cyclesIn(t, { "a.ts": 'import { b } from "./b.ts";', "b.ts": 'export * from "./a.ts";' }), [["a.ts", "b.ts", "a.ts"]]);
  assert.deepEqual(
    cyclesIn(t, { "a.ts": 'import "./b.ts";', "b.ts": 'import { c } from "./in/c.ts";', "in/c.ts": 'import { type A } from "../a.ts";' }),
    [["a.ts", "b.ts", "in/c.ts", "a.ts"]]
  );
});

test("a file met twice, an import of types alone and an import() are no cycle", (t) => {
  assert.deepEqual(
    cyclesIn(t, {
      "a.ts": 'import { b } from "./b.ts";\nimport { c } from "./c.ts";',
      "b.ts": 'import { c } from "./c.ts";\nimport type { A } from "./a.ts";',
      "c.ts": 'export type { B } from "./b.ts";\nexport const late = () => import("./a.ts");'
    }),
    []
  );
});
