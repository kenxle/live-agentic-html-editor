/*
 * read-when: Changing src/server/library/document-checks.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { mainCopyOf, ownScriptLineFile, pageFileIn, worktreeOf } from "../../../../src/server/library/document-checks.ts";

interface World {
  readonly top: string;
  readonly repo: string;
  readonly gone: (rest: string) => string;
  write(file: string, text?: string): string;
  link(target: string, file: string): string;
}

function world(t: TestContext): World {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-doccheck-")));
  const repo = path.join(top, "repo");
  fs.mkdirSync(repo);
  t.after(() => {
    fs.rmSync(top, { recursive: true, force: true });
  });
  return {
    top,
    repo,
    gone: (rest) => path.join(repo, ".claude", "worktrees", "wt", rest),
    write(file, text = "<p>x</p>") {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      return file;
    },
    link(target, file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.symlinkSync(target, file);
      return file;
    }
  };
}

test("a worktree path is split into its repository, the worktree's root and the rest", () => {
  assert.deepEqual(worktreeOf("/r/.claude/worktrees/w/a/b.html"), { repo: "/r", root: "/r/.claude/worktrees/w", rest: "a/b.html" });
  assert.deepEqual(worktreeOf("/r/.claude/worktrees/w"), { repo: "/r", root: "/r/.claude/worktrees/w", rest: null });
  assert.equal(worktreeOf("/r/docs/a.html"), null);
  assert.equal(worktreeOf("/.claude/worktrees/w/a.html"), null);
});

test("the main copy of a gone worktree's page is the real path of the repository's own file", (t) => {
  const w = world(t);
  const file = w.write(path.join(w.repo, "docs", "a.html"));
  assert.equal(mainCopyOf(w.gone("docs/a.html")), file);
});

test("a document that is still there has no main copy", (t) => {
  const w = world(t);
  w.write(path.join(w.repo, "a.html"));
  assert.equal(mainCopyOf(w.write(w.gone("a.html"))), null);
});

test("the main copy has no hidden part, as it is named", (t) => {
  const w = world(t);
  w.write(path.join(w.repo, "plain", "a.html"));
  w.link(path.join(w.repo, "plain"), path.join(w.repo, ".secret"));
  assert.equal(mainCopyOf(w.gone(".secret/a.html")), null);
});

test("the main copy has no hidden part after links are followed", (t) => {
  const w = world(t);
  w.write(path.join(w.repo, ".git", "a.html"));
  w.link(path.join(w.repo, ".git"), path.join(w.repo, "docs"));
  assert.equal(mainCopyOf(w.gone("docs/a.html")), null);
});

test("the main copy is inside the repository by its real path", (t) => {
  const w = world(t);
  const outside = w.write(path.join(w.top, "outside-of-the-repository", "page.html"));
  w.link(outside, path.join(w.repo, "page.html"));
  assert.equal(mainCopyOf(w.gone("page.html")), null);
});

for (const [what, mark] of [
  ["a single quote", "'"],
  ["a double quote", "\""],
  ["a backtick", "`"],
  ["a backslash", "\\"],
  ["a control character", "\u0007"]
] as const) {
  test("a main copy named with " + what + " is refused, though the file it leads to is clean", (t) => {
    const w = world(t);
    const real = w.write(path.join(w.repo, "clean.html"));
    w.link(real, path.join(w.repo, "a" + mark + "b.html"));
    assert.equal(mainCopyOf(w.gone("a" + mark + "b.html")), null);
  });

  test("a main copy whose real path has " + what + " is refused, though its name is clean", (t) => {
    const w = world(t);
    const real = w.write(path.join(w.repo, "a" + mark + "b.html"));
    w.link(real, path.join(w.repo, "clean.html"));
    assert.equal(mainCopyOf(w.gone("clean.html")), null);
  });
}

test("the main copy is a page by its real name", (t) => {
  const w = world(t);
  const real = w.write(path.join(w.repo, "keys.json"), "{}");
  w.link(real, path.join(w.repo, "keys.md"));
  assert.equal(mainCopyOf(w.gone("keys.md")), null);
});

test("the main copy is a plain file", (t) => {
  const w = world(t);
  fs.mkdirSync(path.join(w.repo, "folder.html"));
  assert.equal(mainCopyOf(w.gone("folder.html")), null);
});

test("the main copy is this user's", (t) => {
  const w = world(t);
  w.write(path.join(w.repo, "a.html"));
  const real = process.getuid;
  assert.ok(real);
  const owner = real();
  process.getuid = () => owner + 1;
  t.after(() => {
    process.getuid = real;
  });
  assert.equal(mainCopyOf(w.gone("a.html")), null);
});

test("a file counts as this review's own only when it holds this review's script line", (t) => {
  const w = world(t);
  const tag = (id: string) => "<script src=\"x\" data-lahe-review=\"" + id + "\"></script>";
  const mine = w.write(path.join(w.top, "mine.html"), "<body>" + tag("r_other") + tag("r_me") + "</body>");
  const other = w.write(path.join(w.top, "other.html"), "<body>" + tag("r_other") + "</body>");
  assert.equal(ownScriptLineFile(mine, "r_me"), mine);
  assert.equal(ownScriptLineFile(other, "r_me"), null);
  assert.equal(ownScriptLineFile(null, "r_me"), null);
  assert.equal(ownScriptLineFile(w.top, "r_me"), null);
  assert.equal(
    ownScriptLineFile(mine, "r_me", () => {
      throw new Error("no file handles");
    }),
    null
  );
});

test("a file over 8 MiB is not read for its script line", (t) => {
  const w = world(t);
  const file = w.write(path.join(w.top, "big.html"), "<script data-lahe-review=\"r_me\"></script>");
  fs.appendFileSync(file, Buffer.alloc(8 * 1024 * 1024));
  assert.equal(ownScriptLineFile(file, "r_me"), null);
});

test("a folder opens on a page its comments name", (t) => {
  const w = world(t);
  const page = w.write(path.join(w.top, "site", "a b", "p.html"));
  assert.equal(pageFileIn(path.join(w.top, "site"), "/a%20b/p.html?q=1#x"), page);
  assert.equal(pageFileIn(path.join(w.top, "site"), "p.html"), null);
  assert.equal(pageFileIn(path.join(w.top, "site"), "/missing.html"), null);
  assert.equal(pageFileIn(path.join(w.top, "site"), "/a%20b"), null);
  assert.equal(pageFileIn(path.join(w.top, "site"), "/%zz.html"), null);
});

test("the page a folder opens on is inside it by its real path", (t) => {
  const w = world(t);
  const outside = w.write(path.join(w.top, "outside", "p.html"));
  w.link(outside, path.join(w.top, "site", "p.html"));
  assert.equal(pageFileIn(path.join(w.top, "site"), "/p.html"), null);
});

test("the page a folder opens on has no hidden part, and climbs nowhere", (t) => {
  const w = world(t);
  w.write(path.join(w.top, "site", ".hidden", "p.html"));
  w.write(path.join(w.top, "site", "sub", "p.html"));
  assert.equal(pageFileIn(path.join(w.top, "site"), "/.hidden/p.html"), null);
  assert.equal(pageFileIn(path.join(w.top, "site"), "/sub/%2E%2E/sub/p.html"), null);
  assert.equal(pageFileIn(path.join(w.top, "site"), "/sub%2Fp.html"), null);
});
