/*
 * read-when: Changing src/server/rendering/markdown-source.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  artifactPath,
  assetPrefix,
  isMarkdown,
  readParts
} from "../../../../src/server/rendering/markdown-source.ts";

function tempDir(): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-source-")));
}

function write(dir: string, name: string, text: string): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return file;
}

function sixteen(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
}

test("Markdown is told by its extension, in any case", () => {
  assert.equal(isMarkdown("/a/b.md"), true);
  assert.equal(isMarkdown("/a/b.MarkDown"), true);
  assert.equal(isMarkdown("/a/b.html"), false);
  assert.equal(isMarkdown("/a/md"), false);
});

test("the parts are read with one leading zero-width mark dropped", () => {
  const dir = tempDir();
  for (const mark of ["\uFEFF", "\u200B", "\u200E"]) {
    const file = write(dir, "a.md", mark + "---\nx: 1\n---\nbody");
    assert.deepEqual(readParts(file, false), { frontmatter: "x: 1", body: "body" });
  }
  assert.equal(readParts(write(dir, "b.md", "\uFEFF\uFEFFbody"), false).body, "\uFEFFbody");
});

test("the artifact's path and the asset prefix are made from the source's path, the same for ever", () => {
  const dir = tempDir();
  const source = "/docs/My Notes (v2).md";
  assert.equal(assetPrefix(source), "/.lahe-source/" + sixteen("/docs") + "/");
  assert.equal(
    artifactPath(dir, "s_1", source),
    path.join(dir, "agent-sessions", "s_1", "review-artifacts", "My-Notes-v2--" + sixteen(source) + ".html")
  );
  assert.equal(path.basename(artifactPath(dir, "s_1", "/docs/.md")).startsWith("-md-"), true);
});

test("a notes page is read from a real file only", () => {
  const dir = tempDir();
  const file = write(dir, "note.md", "hi");
  assert.equal(readParts(file, true).body, "hi");
  const link = path.join(dir, "link.md");
  fs.symlinkSync(file, link);
  assert.throws(() => readParts(link, true), {
    message: link + " is a symlink; a notes page is read from a real file only (ELOOP)"
  });
  assert.equal(readParts(link, false).body, "hi");
});

test("a notes page with a second name, or that is a folder, is refused", () => {
  const dir = tempDir();
  const file = write(dir, "note.md", "hi");
  const second = path.join(dir, "second.md");
  fs.linkSync(file, second);
  assert.throws(() => readParts(second, true), {
    message: second + " has more than one hard link; a notes page is read from a file with one name only"
  });
  const folder = path.join(dir, "folder.md");
  fs.mkdirSync(folder);
  assert.throws(() => readParts(folder, true), { message: folder + " is not a regular file" });
});

test("a notes page that is a pipe is refused at once, and does not wait for a writer", { skip: process.platform === "win32" }, () => {
  const pipe = path.join(tempDir(), "note.md");
  execFileSync("mkfifo", [pipe]);
  const module = new URL("../../../../src/server/rendering/markdown-source.ts", import.meta.url).href;
  const script =
    "import(process.argv[1]).then(({ readParts }) => { try { readParts(process.argv[2], true); } catch (e) { console.log(e.message); } })";
  const answer = execFileSync(process.execPath, ["-e", script, module, pipe], { encoding: "utf8", timeout: 60000 });
  assert.equal(answer.trim(), pipe + " is not a regular file");
});

test("a file swapped for a link just before the open is refused, because the check is on the open itself", (t) => {
  const dir = tempDir();
  const file = write(dir, "note.md", "mine");
  const other = write(dir, "other.md", "theirs");
  const open = fs.openSync;
  t.mock.method(fs, "openSync", (target: fs.PathLike, flags: fs.OpenMode) => {
    fs.renameSync(file, path.join(dir, "moved.md"));
    fs.symlinkSync(other, file);
    return open(target, flags);
  });
  assert.throws(() => readParts(file, true), /is a symlink/);
});
