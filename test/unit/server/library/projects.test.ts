/*
 * read-when: Changing src/server/library/projects.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createProjects } from "../../../../src/server/library/projects.ts";

function world(t: TestContext): { readonly home: string; write(relative: string, text?: string): string } {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-projects-")));
  t.after(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });
  return {
    home,
    write(relative, text = "x") {
      const file = path.join(home, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      return file;
    }
  };
}

test("a document belongs to the nearest repository above it, and its path is shown from there", (t) => {
  const w = world(t);
  w.write("code/alpha/.git/HEAD");
  const file = w.write("code/alpha/docs/a b.md");
  const projects = createProjects(w.home);
  assert.deepEqual(projects.of(file), { name: "alpha", root: path.join(w.home, "code/alpha") });
  assert.equal(projects.shown(file), "docs/a b.md");
  assert.equal(projects.hint(path.dirname(file)), "~/code/alpha/docs");
});

test("a document outside every repository is shown from home, and one outside home in full", (t) => {
  const w = world(t);
  const projects = createProjects(w.home);
  const file = w.write("loose/a.md");
  assert.equal(projects.of(file), null);
  assert.equal(projects.shown(file), "~/loose/a.md");
  assert.equal(projects.hint(w.home), "~");
  assert.equal(projects.hint("/somewhere/else"), "/somewhere/else");
  assert.equal(projects.of(null), null);
  assert.equal(projects.shown(null), null);
  assert.equal(projects.hint(null), null);
});

test("a worktree belongs to its repository, by its .git file or by its path", (t) => {
  const w = world(t);
  w.write("code/alpha/.git/HEAD");
  w.write("other/wt/.git", "gitdir: " + path.join(w.home, "code/alpha/.git/worktrees/wt") + "\n");
  const projects = createProjects(w.home);
  assert.equal(projects.of(w.write("other/wt/a.md"))?.name, "alpha");
  const gone = path.join(w.home, "code/alpha/.claude/worktrees/w1/docs/a.md");
  assert.deepEqual(projects.of(gone), { name: "alpha", root: path.join(w.home, "code/alpha/.claude/worktrees/w1") });
  assert.equal(projects.shown(gone), "docs/a.md");
});

test("files under ~/.claude are claude config, whatever repository holds them", (t) => {
  const w = world(t);
  w.write(".claude/.git/HEAD");
  const file = w.write(".claude/skills/a.md");
  const projects = createProjects(w.home);
  assert.equal(projects.of(file)?.name, "claude config");
  assert.equal(projects.shown(file), "skills/a.md");
});

test("what is worked out is kept until it is forgotten", (t) => {
  const w = world(t);
  const file = w.write("code/alpha/a.md");
  const projects = createProjects(w.home);
  assert.equal(projects.of(file), null);
  w.write("code/alpha/.git/HEAD");
  assert.equal(projects.of(file), null);
  projects.forget();
  assert.equal(projects.of(file)?.name, "alpha");
});
