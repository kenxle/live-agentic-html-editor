// read-when: Changing the one-copy guard the build writes around the review layer, or when a second script tag breaks a reviewed page.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const build = require("../../scripts/build-layer.js");

let root;
let code;
let library;

test.before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-one-copy-"));
  fs.writeFileSync(path.join(root, "probe.js"), "globalThis.copies = (globalThis.copies || 0) + 1;\n", "utf8");
  const entries = [{ path: "probe.js" }];
  code = await build.bundle({ root, entries, title: "one copy", namespace: true });
  library = await build.bundle({ root, entries, title: "library", namespace: false });
});

test.after(async () => {
  fs.rmSync(root, { recursive: true, force: true });
  await build.stop();
});

/** A page: the script globals, a document that is still parsing or done. */
function page(readyState) {
  const heard = [];
  const sandbox = {
    document: {
      readyState,
      addEventListener: (type, run) => heard.push({ type, run })
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  return {
    sandbox,
    run: (script) => vm.runInContext(script || code, sandbox),
    parsed() {
      sandbox.document.readyState = "interactive";
      for (const one of heard.splice(0)) if (one.type === "DOMContentLoaded") one.run();
    }
  };
}

test("a first copy runs whole on a fresh page, loading or loaded", () => {
  for (const state of ["loading", "interactive", "complete"]) {
    const one = page(state);
    one.run();
    assert.equal(one.sandbox.copies, 1, state);
    assert.match(one.sandbox.LAHE.version, /\+/, state);
  }
});

test("once a copy has booted, a second registers and starts nothing", () => {
  const one = page("complete");
  one.run();
  const kept = { marker: true };
  one.sandbox.LAHE = kept;
  one.sandbox.__lahe = { booted: true };
  one.run();
  assert.equal(one.sandbox.copies, 1);
  assert.equal(one.sandbox.LAHE, kept);
  assert.equal(kept.version, undefined);
});

test("two tags in one document: the first has not booted yet, and the second still does nothing", () => {
  const one = page("loading");
  one.run();
  one.run();
  assert.equal(one.sandbox.copies, 1);
});

test("a copy that did not boot does not stop a later one once the page has loaded", () => {
  const one = page("loading");
  one.run();
  one.parsed();
  one.run();
  assert.equal(one.sandbox.copies, 2);
});

test("after a teardown has taken the page global away, a new copy starts", () => {
  const one = page("complete");
  one.run();
  one.sandbox.__lahe = { booted: true };
  delete one.sandbox.__lahe;
  one.run();
  assert.equal(one.sandbox.copies, 2);
});

test("the Library page's file has no guard", () => {
  assert.equal(library.includes("__lahe"), false);
});
