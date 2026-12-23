/*
 * read-when: Changing src/server/library/launch-handoff.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { handoffFor, launchRoot, projectFolder } from "../../../../src/server/library/launch-handoff.ts";
import type { LaunchedReview } from "../../../../src/server/library/launch-handoff.ts";

const REQUEST = { id: "cq_1111111111111111", session: "s_doc" };

function tempDir(): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-handoff-")));
}

function homeAt(t: TestContext, home: string): void {
  const saved = process.env["HOME"];
  process.env["HOME"] = home;
  t.after(() => {
    process.env["HOME"] = saved;
  });
}

test("the launch folder comes from the record the reader vouched for, by the review's kind", () => {
  const paths = { candidate: "/repo/docs/brief.html", verified_path: "/legacy/page.html" };
  assert.equal(launchRoot({ kind: "static", site: { root: "/site" }, ...paths }), "/site");
  assert.equal(launchRoot({ kind: "static", site: { root: "/notes/today.html", mode: "page-only" }, ...paths }), "/notes");
  assert.equal(launchRoot({ kind: "static", site: { root: "/site", worktree: true }, ...paths }), null);
  assert.equal(launchRoot({ kind: "static", site: { root: "" }, ...paths }), null);
  assert.equal(launchRoot({ kind: "static", ...paths }), null);
  assert.equal(launchRoot({ kind: "worktree", ...paths }), "/repo/docs/brief.html");
  assert.equal(launchRoot({ kind: "worktree" }), null);
  assert.equal(launchRoot({ kind: "legacy", ...paths }), "/legacy/page.html");
  assert.equal(launchRoot({ kind: "legacy" }), null);
  assert.equal(launchRoot({ kind: "dev-server", ...paths }), null);
  assert.equal(launchRoot(null), null);
});

test("the project folder is the nearest repository below the home folder, else the document's folder", (t) => {
  const home = tempDir();
  fs.mkdirSync(path.join(home, ".git"));
  homeAt(t, home);
  const notes = path.join(home, "notes");
  const repo = path.join(home, "code", "proj");
  fs.mkdirSync(notes);
  fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
  fs.mkdirSync(path.join(repo, "docs"));
  fs.writeFileSync(path.join(notes, "plan.html"), "<p>plan</p>");
  assert.equal(projectFolder(path.join(notes, "plan.html")), notes);
  assert.equal(projectFolder(path.join(repo, "docs", "gone", "brief.html")), repo);
  assert.equal(projectFolder(repo), repo);
  assert.equal(projectFolder(path.join(home, "top.html")), home);
  assert.equal(projectFolder(null), null);
  assert.equal(projectFolder(""), null);
});

test("the walk stops at the home folder's real path too", (t) => {
  const home = tempDir();
  fs.mkdirSync(path.join(home, ".git"));
  const link = path.join(tempDir(), "home-link");
  fs.symlinkSync(home, link);
  homeAt(t, link);
  const notes = path.join(home, "notes");
  fs.mkdirSync(notes);
  assert.equal(projectFolder(notes), notes);
});

test("a folder with a control character in it is no folder", () => {
  const folder = path.join(tempDir(), "a\nb");
  fs.mkdirSync(folder);
  assert.equal(projectFolder(folder), null);
});

test("no hand-off for a legacy review, a worktree review with no copy, or a session that cannot be taken over", () => {
  const dir = tempDir();
  const plain: LaunchedReview = { kind: "static" };
  assert.equal(handoffFor(dir, null, REQUEST, null), null);
  assert.equal(handoffFor(dir, { kind: "legacy" }, REQUEST, null), null);
  assert.equal(handoffFor(dir, { kind: "worktree", candidate: null }, REQUEST, null), null);
  assert.equal(handoffFor(dir, plain, { id: REQUEST.id, session: "legacy" }, null), null);
  assert.equal(handoffFor(dir, plain, { id: REQUEST.id, session: "x; y" }, null), null);
});

test("the hand-off names the takeover with this request, and only a worktree copy adds the serve line", () => {
  const dir = tempDir();
  const plain = handoffFor(dir, { kind: "static" }, REQUEST, "coach activity") ?? "";
  assert.match(plain, /lahe session takeover s_doc .*--request cq_1111111111111111/);
  assert.match(plain, /"coach activity"/);
  assert.equal(plain.includes("lahe review "), false);
  const copy = handoffFor(dir, { kind: "worktree", candidate: "/repo/docs/brief.html" }, REQUEST, "") ?? "";
  assert.match(copy, /lahe session takeover s_doc .*--request cq_1111111111111111/);
  assert.ok(
    copy.endsWith(
      "\n\nThe worktree this document was reviewed in is gone. After the takeover, serve the main repository's copy so I can keep reading it:\n\n    lahe review /repo/docs/brief.html --session s_doc --state-dir " +
        dir +
        "\n"
    ),
    copy
  );
});

test("a path or a state folder the shell would split is one quoted word", () => {
  const dir = path.join(tempDir(), "my state");
  const candidate = "/repo/my docs/a$(touch x);b.html";
  const message = handoffFor(dir, { kind: "worktree", candidate }, REQUEST, null) ?? "";
  assert.ok(
    message.includes("    lahe review '/repo/my docs/a$(touch x);b.html' --session s_doc --state-dir '" + dir + "'\n"),
    message
  );
});
