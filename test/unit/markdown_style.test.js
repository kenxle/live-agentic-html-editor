// read-when: Changing how a Markdown document's lahe-style frontmatter line picks its stylesheet, or when its tests fail.

// A Markdown document carries its style in one frontmatter line,
// `lahe-style: <id>`, which the renderer turns into one stylesheet link after
// the house style, and a written artifact gets the style's files beside it.
//
// Plan rows V6 (R8, Markdown carries the style), V7 (a rebuild picks it up)
// and V25 (two style lines, service half), in
// docs/features/20260930.01_style_switcher/03_plan_style_switcher.md.
//
// Node-only.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const markdown = require("../../src/service/markdown.js");
const styles = require("../../src/service/styles.js");
const rebuild = require("../../src/service/rebuild.js");
const stateDirModule = require("../../src/service/state_dir.js");

const FIXTURES = path.join(__dirname, "..", "fixtures", "styles");
const SESSION = "s_markdown_style";
const LINK = "<link rel=\"stylesheet\" href=\"./.lahe-styles/sample/style.css\">";

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function stateWithSample() {
  const state = path.join(tempDir("lahe-md-style-state-"), "state");
  const copy = path.join(tempDir("lahe-md-style-src-"), "sample");
  fs.cpSync(path.join(FIXTURES, "sample"), copy, { recursive: true });
  assert.equal(styles.install(state, copy).ok, true);
  return state;
}

function source(text, name) {
  const file = path.join(tempDir("lahe-md-style-doc-"), name || "doc.md");
  fs.writeFileSync(file, text);
  return file;
}

function besideArtifact(target) {
  return path.join(path.dirname(target), ".lahe-styles");
}

test("V7: adding the style line to a reviewed source re-renders the artifact with the link", () => {
  const state = stateWithSample();
  const doc = source("# Doc\n\nWords.\n");
  const first = markdown.writeArtifact(state, SESSION, doc);
  assert.equal(fs.readFileSync(first.target, "utf8").indexOf(".lahe-styles"), -1);

  fs.writeFileSync(doc, "---\nlahe-style: sample\n---\n# Doc\n\nWords.\n");
  const later = new Date(Date.now() + 10000);
  fs.utimesSync(doc, later, later);

  const rebuilder = rebuild.createRebuilder({ dir: state });
  const outcome = rebuilder.refresh({ id: "review-style", source_path: doc, target_path: first.target, agent_session_id: SESSION });
  assert.equal(outcome.rendered, true, outcome.reason);
  const html = fs.readFileSync(first.target, "utf8");
  assert.ok(html.indexOf(LINK) !== -1);
  assert.equal(html.indexOf("Document metadata"), -1);
  assert.ok(fs.existsSync(path.join(besideArtifact(first.target), "sample", "style.css")));
});
