/*
 * read-when: Changing src/server/menu-bar/reply-watch.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createReplyWatch } from "../../../../src/server/menu-bar/reply-watch.ts";
import type { ReplyWatch } from "../../../../src/server/menu-bar/reply-watch.ts";

interface World {
  readonly dir: string;
  readonly folded: string[];
  readonly lines: string[];
  readonly watch: ReplyWatch;
  folder(id: string): string;
  replies(id: string): string;
}

function world(t: TestContext, foldReplies?: (id: string) => void): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-reply-watch-"));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const folded: string[] = [];
  const lines: string[] = [];
  const folder = (id: string): string => path.join(dir, "reviews", id);
  return {
    dir,
    folded,
    lines,
    watch: createReplyWatch({ dir, foldReplies: foldReplies ?? ((id) => folded.push(id)), log: (line) => lines.push(line) }),
    folder,
    replies(id) {
      fs.mkdirSync(folder(id), { recursive: true });
      const file = path.join(folder(id), "replies-claude.jsonl");
      fs.writeFileSync(file, "");
      return file;
    }
  };
}

const never = (): boolean => false;
const always = (): boolean => true;

test("on the first look a reply file at least as new as the log folds, an older one does not", (t) => {
  const w = world(t);
  const newer = w.replies("r_new");
  const older = w.replies("r_old");
  for (const id of ["r_new", "r_old"]) fs.writeFileSync(path.join(w.folder(id), "events.jsonl"), "");
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(older, past, past);
  fs.utimesSync(newer, new Date(), new Date(Date.now() + 1000));
  assert.deepEqual(w.watch.fold(["r_new", "r_old"], never), ["r_new"]);
  assert.deepEqual(w.folded, ["r_new"]);
  assert.deepEqual(w.watch.fold(["r_new", "r_old"], never), []);
});

test("an appended line folds at the next ask, and an unchanged file never again", (t) => {
  const w = world(t);
  const file = w.replies("r_a");
  w.watch.fold(["r_a"], never);
  w.folded.length = 0;
  fs.appendFileSync(file, "{}\n");
  assert.deepEqual(w.watch.fold(["r_a"], never), ["r_a"]);
  assert.deepEqual(w.watch.fold(["r_a"], never), []);
});

test("past the budget one review folds, and the rest at the next ask", (t) => {
  const w = world(t);
  const files = ["r_a", "r_b", "r_c"].map((id) => w.replies(id));
  w.watch.fold(["r_a", "r_b", "r_c"], never);
  w.folded.length = 0;
  files.forEach((file) => {
    fs.appendFileSync(file, "{}\n");
  });
  assert.deepEqual(w.watch.fold(["r_a", "r_b", "r_c"], always), ["r_a"]);
  assert.deepEqual(w.watch.fold(["r_a", "r_b", "r_c"], always), ["r_b"]);
  assert.deepEqual(w.watch.fold(["r_a", "r_b", "r_c"], always), ["r_c"]);
});

test("a linked reply file, and a linked review folder, are passed over", (t) => {
  const w = world(t);
  const target = path.join(w.dir, "busy.log");
  fs.writeFileSync(target, "one\n");
  fs.mkdirSync(w.folder("r_link"), { recursive: true });
  fs.symlinkSync(target, path.join(w.folder("r_link"), "replies-claude.jsonl"));
  w.replies("r_real");
  fs.symlinkSync(w.folder("r_real"), w.folder("r_folder"));
  assert.deepEqual(w.watch.fold(["r_link", "r_folder"], never), []);
  fs.appendFileSync(target, "two\n");
  assert.deepEqual(w.watch.fold(["r_link", "r_folder"], never), []);
});

test("a fold that fails is one log line and no review folded", (t) => {
  const w = world(t, () => {
    throw new Error("refused");
  });
  w.replies("r_a");
  assert.deepEqual(w.watch.fold(["r_a"], never), []);
  assert.deepEqual(w.lines, ["summary: could not fold the replies of review r_a: refused"]);
});

test("a folder that cannot be listed is looked at again at the next ask", (t) => {
  const w = world(t);
  w.replies("r_a");
  const refused = t.mock.method(fs, "readdirSync", () => {
    throw Object.assign(new Error("EMFILE: refused"), { code: "EMFILE" });
  });
  assert.deepEqual(w.watch.fold(["r_a"], never), []);
  refused.mock.restore();
  assert.deepEqual(w.watch.fold(["r_a"], never), ["r_a"]);
});
