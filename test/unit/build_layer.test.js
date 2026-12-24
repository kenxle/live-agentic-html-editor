// read-when: Changing how scripts/build-layer.js bundles the review layer or the Library page, or when these tests fail.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const build = require("../../scripts/build-layer.js");
const manifest = require("../../src/shared/manifest.js");
const pkg = require("../../package.json");

const VERSION = new RegExp("^" + pkg.version.replace(/\./g, "\\.") + "\\+[0-9a-f]{12}$");

const ENTRY = [
  'import { greet } from "./greet.ts";',
  "declare const LAHE_BUILD: string;",
  'Reflect.set(globalThis, "made", { version: LAHE_BUILD, again: LAHE_BUILD, greeting: greet("reviewer") });',
  ""
].join("\n");

const greeting = (word) => "export function greet(name: string): string {\n  return " + JSON.stringify(word + " ") + " + name;\n}\n";

let root;

test.before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-build-layer-"));
});

test.after(async () => {
  fs.rmSync(root, { recursive: true, force: true });
  await build.stop();
});

/** The entry built on its own, and what it left behind in a page. */
async function built(files) {
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text, "utf8");
  const code = await build.bundle({ root, entry: "entry.ts", title: "a test file" });
  const page = {};
  vm.createContext(page);
  vm.runInContext(code, page);
  return { code, made: page.made };
}

test("a file carries one version, the package version and a hash of its code, everywhere it says one", async () => {
  const { code, made } = await built({ "entry.ts": ENTRY, "greet.ts": greeting("hello") });
  assert.match(made.version, VERSION);
  assert.equal(made.again, made.version);
  assert.match(code, new RegExp("^/\\*\\n \\* a test file\\n \\* version " + made.version.replace(/[.+]/g, "\\$&") + "\\n"));
  assert.equal(made.greeting, "hello reviewer");
});

test("a file that never asks for its version has it in the first lines alone", async () => {
  const { code } = await built({ "entry.ts": 'import { greet } from "./greet.ts";\ngreet("you");\n', "greet.ts": greeting("hello") });
  const version = / \* version (\S+)/.exec(code)[1];
  assert.match(version, VERSION);
  assert.equal(code.split(version).length, 2);
});

test("building twice with no change gives the same bytes, and a source change gives a new version", async () => {
  const first = await built({ "entry.ts": ENTRY, "greet.ts": greeting("hello") });
  assert.equal((await built({})).code, first.code);
  const changed = await built({ "greet.ts": greeting("hi") });
  assert.equal(changed.made.greeting, "hi reviewer");
  assert.notEqual(changed.made.version, first.made.version);
});

test("the repo builds two files: the review layer and the Library page, the same bytes each time", async () => {
  const outputs = await build.buildAll();
  assert.deepEqual(
    outputs.map((output) => output.output),
    [manifest.BUNDLE_OUTPUT, manifest.LIBRARY_OUTPUT]
  );
  assert.deepEqual(await build.buildAll(), outputs);
});

test("the layer says one version on window.LAHE, in its first lines and as its own, and has no test code in it", async () => {
  const [layer] = await build.buildAll();
  const page = { document: { readyState: "loading", currentScript: null, addEventListener() {} }, crypto: globalThis.crypto };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(layer.contents, page);
  assert.match(page.LAHE.version, VERSION);
  assert.equal(page.LAHE.version, page.LAHE.layer.VERSION);
  assert.ok(layer.contents.includes(" * version " + page.LAHE.version + "\n"));
  assert.deepEqual(Object.keys(page.LAHE).sort(), ["layer", "version"]);
  assert.equal(layer.contents.includes("createFixtures"), false, "no fixture code reaches a reviewed page");
});

test("each file is built from one entry, which imports the rest", () => {
  assert.deepEqual(
    [manifest.builtFiles(), manifest.libraryFiles()].map((entries) => entries.map((entry) => entry.path)),
    [["src/browser/review-layer/main.ts"], ["src/browser/library-page/main.ts"]]
  );
});
