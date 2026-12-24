/*
 * read-when: Changing src/cli/review/notes-path.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { prepareNotes } from "../../../../src/cli/review/notes-path.ts";
import { folder } from "../server/rig.ts";

function appearsAfterTheFirstLook(t: TestContext, file: string, make: () => void): void {
  const look: (at: fs.PathLike) => fs.Stats = fs.lstatSync;
  let looked = false;
  t.mock.method(fs, "lstatSync", (at: fs.PathLike) => {
    if (at === file && !looked) {
      looked = true;
      make();
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    }
    return look(at);
  });
}

function why(file: string): string {
  const found = prepareNotes(file);
  assert.equal(found.state, "refused");
  return found.why;
}

describe("a new notes file", () => {
  test("is made empty, and its folder is named by its real path", (t) => {
    const dir = folder(t);
    fs.mkdirSync(path.join(dir, "real"));
    fs.symlinkSync(path.join(dir, "real"), path.join(dir, "linked"));
    const file = path.join(dir, "linked", "n.md");
    assert.deepEqual(prepareNotes(file), { state: "ready", file, folder: path.join(dir, "real"), created: true });
    assert.equal(fs.readFileSync(file, "utf8"), "");
    assert.deepEqual(prepareNotes(file), { state: "ready", file, folder: path.join(dir, "real"), created: false });
  });
});

describe("a file that appears between the look and the making", () => {
  test("is opened as it is, and nothing is written over it", (t) => {
    const file = path.join(folder(t), "n.md");
    appearsAfterTheFirstLook(t, file, () => {
      fs.writeFileSync(file, "somebody's words\n");
    });
    const found = prepareNotes(file);
    assert.equal(found.state === "ready" && found.created, false);
    assert.equal(fs.readFileSync(file, "utf8"), "somebody's words\n");
  });

  test("is refused when it is a link, and nothing is made where it leads", (t) => {
    const dir = folder(t);
    const file = path.join(dir, "n.md");
    appearsAfterTheFirstLook(t, file, () => {
      fs.symlinkSync(path.join(dir, "elsewhere.md"), file);
    });
    assert.match(why(file), /appeared as a symlink while lahe write was creating it; refused$/);
    assert.equal(fs.existsSync(path.join(dir, "elsewhere.md")), false);
  });

  test("is refused when it is another file's second name", (t) => {
    const dir = folder(t);
    const file = path.join(dir, "n.md");
    fs.writeFileSync(path.join(dir, "other.md"), "other\n");
    appearsAfterTheFirstLook(t, file, () => {
      fs.linkSync(path.join(dir, "other.md"), file);
    });
    assert.match(why(file), /more than one hard link/);
  });
});

test("what is refused at the first look", (t) => {
  const dir = folder(t);
  const real = path.join(dir, "real.md");
  fs.writeFileSync(real, "real\n");
  fs.symlinkSync(real, path.join(dir, "link.md"));
  fs.symlinkSync(path.join(dir, "gone.md"), path.join(dir, "dangling.md"));
  fs.mkdirSync(path.join(dir, "folder.md"));
  assert.match(why(path.join(dir, "link.md")), /is a symlink/);
  assert.match(why(path.join(dir, "dangling.md")), /is a symlink/);
  assert.match(why(path.join(dir, "folder.md")), /is not a regular file$/);
  assert.match(why(path.join(dir, "a.txt")), /takes a \.md or \.markdown file, got "a\.txt"$/);
  assert.match(why(path.join(dir, "none", "a.md")), /does not exist; lahe write makes no folders$/);
  assert.match(why(path.join(real, "a.md")), /is not a folder$/);
  fs.linkSync(real, path.join(dir, "twice.md"));
  assert.match(why(path.join(dir, "twice.md")), /more than one hard link/);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["dangling.md", "folder.md", "link.md", "real.md", "twice.md"]);
});
