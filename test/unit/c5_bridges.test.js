// read-when: Changing a forwarder or bundle entry of the lifecycle, merge, regions, uniqueness or review format modules, or when one of these tests fails.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const vm = require("node:vm");

const build = require("../../scripts/build-layer.js");
const manifest = require("../../src/shared/manifest.js");

const REPO_ROOT = path.join(__dirname, "..", "..");

const EXPORTS = {
  lifecycle: ["ACTOR", "applyReply", "assertTransition", "canClose", "canDelete", "canTransition", "closeItem", "replyApplies", "undoTakesBack"],
  merge: ["CONTENT_FIELDS", "REASON", "mergeItem", "mergeLists"],
  regions: ["LABEL_MAX", "labelFor", "lostFromMint", "pinLabel"],
  uniqueness: ["MATCH", "REASON", "REASON_FAILURE_CODE", "contextMatches", "selectUnique"],
  review_format: [
    "AFTER_HISTORY_MAX", "BEFORE_MAX", "CONTEXT_MAX", "DATA_FIELDS", "FILE_NAMES", "INTENT_FIELDS", "LINKED_PAGE_PREFIX",
    "PROJECTED", "PROJECTED_FIELD_CLASS", "PROOFREAD_MIN_WORDS", "REPLY_FILES_MAX", "REPLY_TEXT_MAX", "SCHEMA",
    "TEMP_SUFFIX", "TRUNCATION_MARKER", "boundData", "boundFiles", "boundHistory", "countItems", "isLinkedPage",
    "knownHint", "movedHint", "pageGroups", "pageSourceFor", "projectItem", "projectReview", "renderText", "requireReview",
    "slideContext", "stringifyReview", "truncationMarker"
  ]
};

test.after(() => build.stop());

test("each old path is a plain writable object with exactly the new modules' names", () => {
  for (const [name, names] of Object.entries(EXPORTS)) {
    const old = require("../../src/shared/" + name + ".js");
    assert.deepEqual(Object.keys(old).sort(), [...names].sort(), name);
    const kept = old[names[0]];
    old[names[0]] = "replaced";
    assert.equal(old[names[0]], "replaced", name);
    old[names[0]] = kept;
  }
  assert.equal(typeof require("../../src/shared/record_fixtures.js").createFixtures, "function");
});

test("in a page each name holds the same exports, and the record fixtures are not in the bundle", async () => {
  const entries = manifest.LAYER_FILES.filter((entry) => (entry.registers || []).some((name) => Object.hasOwn(EXPORTS, name)));
  const code = await build.bundle({ root: REPO_ROOT, entries, title: "c5 bridges", namespace: true });
  const page = { document: {} };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(code, page);
  for (const [name, names] of Object.entries(EXPORTS)) {
    assert.deepEqual(Object.keys(page.LAHE[name]).sort(), [...names].sort(), name);
  }
  assert.equal(page.LAHE.record_fixtures, undefined);

  const whole = await build.bundle({ root: REPO_ROOT, entries: manifest.LAYER_FILES, title: "c5 bridges", namespace: true });
  assert.equal(whole.includes("createFixtures"), false, "no fixture code reaches a reviewed page");
});

test("the layer's Node entry exports its pure helpers without the old barrel", () => {
  const layer = require("../../src/layer/index.js");
  assert.equal(typeof layer.readScriptConfig, "function");
  assert.equal(
    Object.keys(require.cache).some((file) => file.endsWith(path.join("shared", "contracts.js"))),
    false
  );
});
