/*
 * read-when: Changing src/server/sites/rebuild.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { writeArtifact } from "../../../../src/server/rendering/artifact.ts";
import { install } from "../../../../src/server/rendering/style-install.ts";
import { createRebuilder, readMeta, renderableOf, waitsFor } from "../../../../src/server/sites/rebuild.ts";
import type { RebuiltReview } from "../../../../src/server/sites/rebuild.ts";

const SESSION = "s_rebuild_unit";
const LINK = '<link rel="stylesheet" href="./.lahe-styles/sample/style.css">';

interface World {
  readonly state: string;
  readonly source: string;
  readonly target: string;
  readonly review: RebuiltReview;
  readonly lines: string[];
  readonly log: { helperLog(line: string): void };
}

function folder(name: string): string {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), name)));
}

function setEnv(name: string, value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, name);
  else process.env[name] = value;
}

let ticks = 0;

function save(file: string, text: string): void {
  fs.writeFileSync(file, text);
  ticks += 1;
  const at = new Date(Date.now() + ticks * 10_000);
  fs.utimesSync(file, at, at);
}

function world(t: TestContext, state = path.join(folder("lahe-rebuild-state-"), "state")): World {
  const before = process.env["LAHE_MARKDOWN_ENGINE"];
  setEnv("LAHE_MARKDOWN_ENGINE", "marked");
  t.after(() => {
    setEnv("LAHE_MARKDOWN_ENGINE", before);
  });
  const source = path.join(folder("lahe-rebuild-doc-"), "doc.md");
  fs.writeFileSync(source, "# Doc\n\nWords.\n");
  const { target } = writeArtifact(state, SESSION, source);
  const lines: string[] = [];
  const review = { id: "rev_rebuild", source_path: source, target_path: target, agent_session_id: SESSION };
  return { state, source, target, review, lines, log: { helperLog: (line) => lines.push(line) } };
}

function page(w: World): string {
  return fs.readFileSync(w.target, "utf8");
}

test("a review with no source at all is not a re-render candidate", () => {
  const dir = path.join(folder("lahe-rebuild-none-"), "state");
  assert.equal(renderableOf(dir, { id: "r", target_path: "/tmp/x.html" }), null);
  assert.equal(renderableOf(dir, { id: "r", source_path: "/tmp/x.txt", target_path: "/tmp/x.html", agent_session_id: SESSION }), null);
  assert.equal(readMeta(dir, "../up"), null);
  assert.equal(readMeta(dir, "r_none"), null);
});

test("V7: adding the style line to a reviewed source re-renders the artifact with the link", (t) => {
  const state = path.join(folder("lahe-rebuild-style-"), "state");
  const copy = path.join(folder("lahe-rebuild-sample-"), "sample");
  fs.cpSync(path.join(import.meta.dirname, "..", "..", "..", "fixtures", "styles", "sample"), copy, { recursive: true });
  assert.equal(install(state, copy).ok, true);
  const w = world(t, state);
  assert.equal(page(w).indexOf(".lahe-styles"), -1);
  save(w.source, "---\nlahe-style: sample\n---\n# Doc\n\nWords.\n");
  const outcome = createRebuilder({ dir: w.state }).refresh(w.review);
  assert.equal(outcome.rendered, true, outcome.reason);
  assert.ok(page(w).indexOf(LINK) !== -1);
  assert.equal(page(w).indexOf("Document metadata"), -1);
  assert.ok(fs.existsSync(path.join(path.dirname(w.target), ".lahe-styles", "sample", "style.css")));
});

test("two asks with a save between them each see their own version, on one clock value", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const w = world(t);
  const rebuilder = createRebuilder({ dir: w.state, log: w.log });
  save(w.source, "# Doc\n\nOne.\n");
  assert.equal(rebuilder.refresh(w.review).reason, "source-is-newer");
  save(w.source, "# Doc\n\nTwo.\n");
  assert.equal(rebuilder.refresh(w.review).reason, "source-is-newer");
  assert.match(page(w), /Two\./);
  assert.equal(rebuilder.refresh(w.review).reason, "artifact-is-current");
});

test("a save after the source was read and before the copy is written is drawn by the next ask", (t) => {
  const w = world(t);
  const rebuilder = createRebuilder({ dir: w.state });
  save(w.source, "# Doc\n\nRead.\n");
  const real = fs.mkdirSync;
  let once = true;
  t.mock.method(fs, "mkdirSync", (...args: Parameters<typeof fs.mkdirSync>) => {
    if (once && String(args[0]).endsWith(".lahe-fonts")) {
      once = false;
      fs.writeFileSync(w.source, "# Doc\n\nSaved meanwhile.\n");
    }
    return Reflect.apply(real, fs, args);
  });
  assert.equal(rebuilder.refresh(w.review).rendered, true);
  assert.equal(rebuilder.refresh(w.review).rendered, true);
  assert.match(page(w), /Saved meanwhile\./);
});

test("a copy this process did not draw is current when it is not older than the source", (t) => {
  const w = world(t);
  assert.equal(createRebuilder({ dir: w.state }).refresh(w.review).reason, "artifact-is-current");
});

test("a failing draw is tried once, then again when the source changes or a minute passes", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const w = world(t);
  const rebuilder = createRebuilder({ dir: w.state, log: w.log });
  save(w.source, "# Doc\n\nBroken.\n");
  const real = fs.renameSync;
  let writes = 0;
  let broken = true;
  t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
    if (String(to) === w.target) {
      writes += 1;
      if (broken) throw Object.assign(new Error("ENOSPC: no space left on device, rename"), { code: "ENOSPC" });
    }
    real(from, to);
  });
  assert.equal(rebuilder.refresh(w.review).reason, "render-failed");
  assert.equal(rebuilder.refresh(w.review).reason, "same-failure");
  t.mock.timers.tick(59_999);
  assert.equal(rebuilder.refresh(w.review).reason, "same-failure");
  assert.equal(writes, 1);
  t.mock.timers.tick(1);
  assert.equal(rebuilder.refresh(w.review).reason, "render-failed");
  assert.equal(writes, 2);
  save(w.source, "# Doc\n\nChanged.\n");
  assert.equal(rebuilder.refresh(w.review).reason, "render-failed");
  assert.equal(writes, 3);
  assert.deepEqual(w.lines, [
    "review rev_rebuild: could not write the saved copy of " + w.source + ": ENOSPC: no space left on device, rename"
  ]);
  broken = false;
  save(w.source, "# Doc\n\nWorks.\n");
  assert.equal(rebuilder.refresh(w.review).rendered, true);
});

test("a source that cannot be drawn keeps the copy and says so; a source not there says that", (t) => {
  const w = world(t);
  const rebuilder = createRebuilder({ dir: w.state, log: w.log });
  const link = w.source + ".real";
  fs.renameSync(w.source, link);
  assert.equal(rebuilder.refresh(w.review).reason, "source-missing");
  assert.equal(rebuilder.refresh(w.review).reason, "source-missing");
  assert.deepEqual(w.lines.splice(0), [
    "review rev_rebuild: the Markdown behind this page is not there right now, so its saved copy was not drawn again"
  ]);
  fs.symlinkSync(link, w.source);
  const later = new Date(Date.now() + 100_000);
  fs.utimesSync(link, later, later);
  assert.equal(rebuilder.refresh({ ...w.review, notes: true }).reason, "render-failed");
  assert.match(w.lines[0] ?? "", /could not re-render .* keeps the render it has: .*symlink/);
});

test("waitsFor names a file only for an answer that is not drawn yet", () => {
  assert.equal(waitsFor(null, "/x"), false);
  assert.equal(waitsFor({ rendered: true, reason: "source-is-newer" }, "/x"), false);
});
