/*
 * read-when: Changing src/server/rendering/artifact.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { writeArtifact } from "../../../../src/server/rendering/artifact.ts";
import { FONT_ASSET_DIR, FONT_ASSETS, MERMAID_ASSET } from "../../../../src/server/rendering/doc-style.ts";
import { PandocPendingError } from "../../../../src/server/rendering/pandoc-process.ts";
import { install } from "../../../../src/server/rendering/style-install.ts";

const FIXTURES = path.join(import.meta.dirname, "..", "..", "..", "fixtures", "styles");
const PAGE = "---\nlahe-style: sample\n---\n# Doc\n\n```mermaid\nflowchart TD\n  A --> B\n```\n";

interface World {
  readonly state: string;
  readonly source: string;
}

function world(text = PAGE): World {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-artifact-")));
  const style = path.join(root, "sample");
  fs.cpSync(path.join(FIXTURES, "sample"), style, { recursive: true });
  const state = path.join(root, "state");
  assert.equal(install(state, style).ok, true);
  const source = path.join(root, "doc.md");
  fs.writeFileSync(source, text);
  return { state, source };
}

function renames(t: TestContext): () => string[] {
  const rename = t.mock.method(fs, "renameSync");
  return () => rename.mock.calls.map((call) => String(call.arguments[1]));
}

test("the page, its fonts, its diagram script and its style are written, and the page is answered for", () => {
  const w = world();
  const written = writeArtifact(w.state, "s_art", w.source);
  const beside = path.dirname(written.target);
  for (const name of FONT_ASSETS) assert.ok(fs.existsSync(path.join(beside, FONT_ASSET_DIR, name)), name);
  assert.ok(fs.existsSync(path.join(beside, MERMAID_ASSET)));
  assert.ok(fs.existsSync(path.join(beside, ".lahe-styles", "sample", "style.css")));
  assert.equal(written.assetRoot, path.dirname(w.source));
  assert.match(written.assetPrefix, /^\/\.lahe-source\/[a-f0-9]{16}\/$/);
  assert.deepEqual(written.linkMounts, []);
  assert.deepEqual(written.linked, []);
  assert.equal(written.linkFilesPast, 0);
});

test("drawing the same page again writes one file, the page, edited or not", (t) => {
  const w = world();
  const first = writeArtifact(w.state, "s_art", w.source);
  const written = renames(t);
  const copied = t.mock.method(fs, "copyFileSync");
  writeArtifact(w.state, "s_art", w.source);
  assert.deepEqual(written(), [first.target]);
  fs.writeFileSync(w.source, PAGE + "\nMore words.\n");
  writeArtifact(w.state, "s_art", w.source);
  assert.deepEqual(written(), [first.target, first.target]);
  assert.equal(copied.mock.callCount(), 0);
  assert.match(fs.readFileSync(first.target, "utf8"), /More words\./);
});

test("a page that only names the diagram script's file gets no script", () => {
  const w = world("# Doc\n\nThe script is ./" + MERMAID_ASSET + " beside the page.\n");
  const written = writeArtifact(w.state, "s_art", w.source);
  assert.equal(fs.existsSync(path.join(path.dirname(written.target), MERMAID_ASSET)), false);
});

test("a link planted where a font or the script goes is refused, and the page is not written", () => {
  for (const planted of [path.join(FONT_ASSET_DIR, FONT_ASSETS[0] ?? ""), MERMAID_ASSET, FONT_ASSET_DIR]) {
    const w = world();
    const target = writeArtifact(w.state, "s_art", w.source).target;
    const spot = path.join(path.dirname(target), planted);
    const outside = path.join(path.dirname(w.source), "outside");
    fs.writeFileSync(outside, "kept");
    fs.renameSync(spot, spot + ".moved");
    fs.symlinkSync(outside, spot);
    fs.renameSync(target, target + ".moved");
    assert.throws(() => writeArtifact(w.state, "s_art", w.source), /refusing to follow a symlink/, planted);
    assert.equal(fs.readFileSync(outside, "utf8"), "kept");
    assert.equal(fs.existsSync(target), false);
  }
});

test("a page that cannot be drawn yet leaves everything as it was", (t) => {
  const w = world();
  const prior = process.env["LAHE_PANDOC"];
  const engine = process.env["LAHE_MARKDOWN_ENGINE"];
  t.after(() => {
    if (prior === undefined) delete process.env["LAHE_PANDOC"];
    else process.env["LAHE_PANDOC"] = prior;
    if (engine !== undefined) process.env["LAHE_MARKDOWN_ENGINE"] = engine;
  });
  const slow = path.join(path.dirname(w.source), "pandoc");
  fs.writeFileSync(
    slow,
    [
      "#!/bin/sh",
      'case "$1" in',
      "  --version) echo 'pandoc 3.9'; exit 0 ;;",
      "  --list-extensions=gfm) printf '%s\\n' +fenced_divs +gfm_auto_identifiers +yaml_metadata_block +tex_math_dollars +tex_math_gfm; exit 0 ;;",
      "esac",
      "exec sleep 1"
    ].join("\n") + "\n",
    { mode: 0o755 }
  );
  process.env["LAHE_PANDOC"] = slow;
  delete process.env["LAHE_MARKDOWN_ENGINE"];
  assert.throws(() => writeArtifact(w.state, "s_art", w.source, { background: true }), PandocPendingError);
  const artifacts = path.join(w.state, "agent-sessions", "s_art", "review-artifacts");
  assert.deepEqual(fs.readdirSync(artifacts), []);
});
