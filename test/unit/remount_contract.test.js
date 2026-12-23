// read-when: Changing how boot reads its config from the script tag, or when these tests fail.

// Boot's configuration, unit level.
//
// Owner: 2D (living in the page). Reading the script tag's config is a pure
// function of attributes. The remount contract's rules are in
// test/unit/browser/review-layer/boot/.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const layer = require("../../src/layer/index.js");
const protocol = require("../../src/shared/protocol.js");

test("boot reads its config from the script tag, and options win over it", () => {
  const attrs = {
    [protocol.SCRIPT_ATTR.REVIEW]: "rev-abc",
    [protocol.SCRIPT_ATTR.TOKEN]: "tok-1",
    [protocol.SCRIPT_ATTR.HELPER]: "http://127.0.0.1:9999"
  };
  const tag = {
    getAttribute: function (name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    }
  };
  const doc = { querySelector: () => null };

  const fromTag = layer.readScriptConfig(doc, tag);
  assert.deepEqual(fromTag, {
    review: "rev-abc",
    token: "tok-1",
    helper: "http://127.0.0.1:9999",
    // The two opt-ins are absent from an ordinary tag, which is the whole
    // point of them: a page gets frames refused and the rail on screen unless
    // it says otherwise.
    frames: null,
    start: null,
    // The notes flag is absent too: only a notes review's tag carries it.
    notes: null,
    // And the document mark (choice buttons): only a page the helper serves
    // itself carries it.
    documentPage: null,
    from: "currentScript"
  });

  const merged = layer.resolveConfig(doc, { review: "rev-other" }, tag);
  assert.equal(merged.review, "rev-other");
  assert.equal(merged.token, "tok-1");
  assert.equal(merged.documentPage, false);

  attrs[protocol.SCRIPT_ATTR.DOCUMENT] = protocol.DOCUMENT_ON;
  assert.equal(layer.resolveConfig(doc, {}, tag).documentPage, true, "the helper's mark arms choice groups");
  attrs[protocol.SCRIPT_ATTR.DOCUMENT] = "yes";
  assert.equal(layer.resolveConfig(doc, {}, tag).documentPage, false, "any other value is not the mark");
});

test("no script tag and no options means no configuration, and the helper default fills in", () => {
  const doc = { querySelector: () => null };
  const empty = layer.readScriptConfig(doc, null);
  assert.deepEqual(empty, { review: null, token: null, helper: null, frames: null, start: null, notes: null, documentPage: null, from: null });
  assert.equal(layer.resolveConfig(doc, {}, null).helper, protocol.DEFAULT_HELPER_ORIGIN);
});

test("the layer no longer refuses a non-loopback origin", () => {
  // The refusal that used to live in index.js broke the file:// case, which is
  // a supported primary one. It is gone, and this is the guard against it
  // coming back in a rewrite.
  assert.equal(typeof layer.isLoopbackOrigin, "undefined");
  const source = require("node:fs").readFileSync(require.resolve("../../src/layer/index.js"), "utf8");
  assert.equal(
    /return \{ booted: false, reason: "the layer refuses to initialize on a non-loopback origin/.test(source),
    false
  );
});
