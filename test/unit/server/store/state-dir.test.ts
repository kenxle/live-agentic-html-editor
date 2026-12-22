/*
 * read-when: Changing src/server/store/state-dir.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import * as stateDir from "../../../../src/server/store/state-dir.ts";

function tempDir(t: TestContext): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-state-")));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function withEnv(t: TestContext, values: Readonly<Record<string, string | undefined>>): void {
  const saved = new Map<string, string | undefined>();
  const set = (name: string, value: string | undefined): void => {
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  };
  for (const [name, value] of Object.entries(values)) {
    saved.set(name, process.env[name]);
    set(name, value);
  }
  t.after(() => {
    for (const [name, value] of saved) set(name, value);
  });
}

function modeOf(target: string): number {
  return fs.statSync(target).mode & 0o777;
}

test("the state folder is the option, then LAHE_STATE_DIR, then XDG_STATE_HOME, then the home default", (t) => {
  const dir = tempDir(t);
  withEnv(t, { LAHE_STATE_DIR: path.join(dir, "env"), XDG_STATE_HOME: path.join(dir, "xdg") });
  assert.equal(stateDir.stateDir({ dir: path.join(dir, "asked") }), path.join(dir, "asked"));
  assert.equal(stateDir.stateDir(), path.join(dir, "env"));
  Reflect.deleteProperty(process.env, "LAHE_STATE_DIR");
  assert.equal(stateDir.stateDir(), path.join(dir, "xdg", "lahe"));
  Reflect.deleteProperty(process.env, "XDG_STATE_HOME");
  assert.equal(stateDir.stateDir({ allowInsideCheckout: true }), path.join(os.homedir(), ".local", "state", "lahe"));
});

test("the state folder refuses to sit inside a checkout, whether .git is a folder or a file", (t) => {
  const dir = tempDir(t);
  fs.mkdirSync(path.join(dir, "clone", ".git"), { recursive: true });
  fs.mkdirSync(path.join(dir, "worktree"));
  fs.writeFileSync(path.join(dir, "worktree", ".git"), "gitdir: elsewhere\n");
  for (const checkout of ["clone", "worktree"]) {
    const inside = path.join(dir, checkout, "state");
    assert.throws(() => stateDir.stateDir({ dir: inside }), {
      message:
        "the helper's state directory must sit outside any checkout, and " +
        inside +
        " is inside the one at " +
        path.join(dir, checkout) +
        ". A review history committed by an ordinary `git add -A` is a real loss with no attacker involved. Point LAHE_STATE_DIR somewhere else."
    });
    assert.equal(stateDir.stateDir({ dir: inside, allowInsideCheckout: true }), inside);
  }
});

test("a printed command names the state folder only when the default would miss it", (t) => {
  const dir = tempDir(t);
  withEnv(t, { LAHE_STATE_DIR: path.join(dir, "state"), XDG_STATE_HOME: undefined });
  const custom = path.join(dir, "elsewhere");
  assert.equal(stateDir.flagFor(custom), custom);
  assert.equal(stateDir.flagFor(path.join(dir, "state")), null);
  assert.equal(stateDir.flagFor(path.join(dir, "state") + "/."), null);
  assert.equal(stateDir.flagFor(""), null);
  assert.equal(stateDir.flagFor(null), null);
  assert.equal(stateDir.flagFor(7), null);
});

test("ensureDir creates the folder owner-only and tightens one that was looser", (t) => {
  const dir = tempDir(t);
  const made = path.join(dir, "a", "b");
  assert.equal(stateDir.ensureDir(made), made);
  assert.equal(modeOf(made), 0o700);
  fs.chmodSync(made, 0o755);
  stateDir.ensureDir(made);
  assert.equal(modeOf(made), 0o700);
});

test("an unsafe review id is refused, and a safe one is not", (t) => {
  const dir = tempDir(t);
  for (const id of ["../escape", "a/b", "..", "", ".hidden", "has space", "x".repeat(100)]) {
    assert.throws(() => stateDir.eventsPath(dir, id), {
      message:
        "review ids are path components, so they are limited to /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/. Got: " + JSON.stringify(id)
    });
  }
  assert.throws(() => stateDir.assertSafeReviewId(7), /path components/);
  assert.equal(stateDir.assertSafeReviewId("review-1"), "review-1");
  assert.equal(stateDir.eventsPath(dir, "review-1"), path.join(dir, "reviews", "review-1", "events.jsonl"));
});

test("a write outside the data directory is refused", (t) => {
  const dir = tempDir(t);
  assert.throws(() => stateDir.resolveWithin(dir, ["..", "elsewhere"]), {
    message: "refusing a write outside the helper's data directory: " + path.join(path.dirname(dir), "elsewhere")
  });
  for (const segment of ["/etc/passwd", "..\\..\\escape", "a\0b"]) {
    assert.throws(() => stateDir.resolveWithin(dir, ["reviews", segment]), {
      message: "resolveWithin: a path segment may not contain a separator: " + JSON.stringify(segment)
    });
  }
  assert.throws(() => stateDir.resolveWithin(dir, [""]), {
    message: "resolveWithin: every path segment must be a non-empty string"
  });
  assert.equal(stateDir.resolveWithin(dir, ["reviews", "review-1"]), path.join(dir, "reviews", "review-1"));
  assert.equal(stateDir.resolveWithin(dir, "styles"), path.join(dir, "styles"));
});

test("a symlink inside the data directory is refused rather than followed", (t) => {
  const dir = tempDir(t);
  const outside = tempDir(t);
  fs.mkdirSync(path.join(dir, "reviews", "review-2"), { recursive: true });
  fs.symlinkSync(outside, path.join(dir, "reviews", "review-1"));
  const link = path.join(dir, "reviews", "review-1");
  const message = "refusing to follow a symlink inside the helper's data directory: " + link;
  assert.throws(() => stateDir.eventsPath(dir, "review-1"), { message });
  assert.throws(() => stateDir.assertNotSymlink(link), { message });
  fs.symlinkSync(path.join(outside, "target.jsonl"), path.join(dir, "reviews", "review-2", "events.jsonl"));
  assert.throws(() => stateDir.eventsPath(dir, "review-2"), /symlink/);
  assert.equal(stateDir.assertNotSymlink(path.join(dir, "absent")), path.join(dir, "absent"));
  assert.equal(stateDir.assertNotSymlink(outside), outside);
});

test("an unsafe agent segment in a reply filename is refused", (t) => {
  const dir = tempDir(t);
  const unsafe = [
    "replies-../escape.jsonl",
    "replies-a/b.jsonl",
    "replies-.jsonl",
    "replies.jsonl.bak",
    "notes.jsonl",
    "replies-" + "x".repeat(65) + ".jsonl"
  ];
  for (const name of unsafe) {
    assert.throws(() => stateDir.replyFilePath(dir, "review-1", name), {
      message: "refusing a reply file name that is not replies.jsonl or replies-<agent>.jsonl: " + JSON.stringify(name)
    });
  }
  for (const name of ["replies.jsonl", "replies-claude.jsonl"]) {
    assert.equal(stateDir.replyFilePath(dir, "review-1", name), path.join(dir, "reviews", "review-1", name));
  }
});

test("the layout's names are the ones on disk", (t) => {
  const dir = tempDir(t);
  assert.deepEqual(stateDir.FILES, {
    ready: "service.json",
    helperLog: "helper.log",
    events: "events.jsonl",
    compactedIds: "events.jsonl.compacted-ids",
    review: "review.json",
    meta: "meta.json",
    windows: "windows.json",
    catalogRequests: "catalog-requests.jsonl",
    catalogAttach: "catalog-attach.json",
    catalogDelivered: "catalog-delivered.log",
    stopWhenQuiet: "stop-when-quiet.json",
    stateId: "state-id"
  });
  assert.equal(stateDir.STATIC_SERVERS_DIR, "static-servers");
  assert.equal(stateDir.DIR_MODE, 0o700);
  assert.equal(stateDir.FILE_MODE, 0o600);
  const session = path.join(dir, "agent-sessions", "s1");
  const review = path.join(dir, "reviews", "r1");
  const table: readonly (readonly [string, string])[] = [
    [stateDir.readyPath(dir), path.join(dir, "service.json")],
    [stateDir.stateIdPath(dir), path.join(dir, "state-id")],
    [stateDir.stopWhenQuietPath(dir), path.join(dir, "stop-when-quiet.json")],
    [stateDir.helperLogPath(dir), path.join(dir, "helper.log")],
    [stateDir.windowsPath(dir), path.join(dir, "windows.json")],
    [stateDir.reviewsRoot(dir), path.join(dir, "reviews")],
    [stateDir.agentSessionsRoot(dir), path.join(dir, "agent-sessions")],
    [stateDir.reviewDir(dir, "r1"), review],
    [stateDir.eventsPath(dir, "r1"), path.join(review, "events.jsonl")],
    [stateDir.compactedIdsPath(dir, "r1"), path.join(review, "events.jsonl.compacted-ids")],
    [stateDir.reviewJsonPath(dir, "r1"), path.join(review, "review.json")],
    [stateDir.metaPath(dir, "r1"), path.join(review, "meta.json")],
    [stateDir.agentSessionDir(dir, "s1"), session],
    [stateDir.agentSessionPath(dir, "s1"), path.join(session, "session.json")],
    [stateDir.endedDeliveredPath(dir, "s1"), path.join(session, "ended-delivered.log")],
    [stateDir.catalogDeliveredPath(dir, "s1"), path.join(session, "catalog-delivered.log")],
    [stateDir.wakeLogPath(dir, "s1"), path.join(session, "wake.log")],
    [stateDir.monitorPath(dir, "s1"), path.join(session, "monitor.json")],
    [stateDir.activityPath(dir, "s1"), path.join(session, "activity.json")],
    [stateDir.deliveredPath(dir, "s1"), path.join(session, "delivered.json")],
    [stateDir.staticServersRoot(dir, "s1"), path.join(session, "static-servers")],
    [stateDir.reviewArtifactsRoot(dir, "s1"), path.join(session, "review-artifacts")],
    [stateDir.staticServerPath(dir, "s1", "srv"), path.join(session, "static-servers", "srv.json")],
    [stateDir.catalogRequestsPath(dir), path.join(dir, "catalog-requests.jsonl")],
    [stateDir.catalogAttachPath(dir), path.join(dir, "catalog-attach.json")],
    [stateDir.stylesRoot(dir), path.join(dir, "styles")]
  ];
  for (const [actual, expected] of table) assert.equal(actual, expected);
  assert.throws(() => stateDir.agentSessionDir(dir, "../x"), /path components/);
  assert.throws(() => stateDir.staticServerPath(dir, "s1", "../x"), /path components/);
});

test("the ensure functions make every level owner-only", (t) => {
  const dir = path.join(tempDir(t), "state");
  const made = [
    stateDir.ensureReviewDir(dir, "r1"),
    stateDir.ensureAgentSessionDir(dir, "s1"),
    stateDir.ensureStaticServersRoot(dir, "s2"),
    stateDir.ensureReviewArtifactsRoot(dir, "s3"),
    stateDir.ensureStylesRoot(dir)
  ];
  assert.deepEqual(made, [
    stateDir.reviewDir(dir, "r1"),
    stateDir.agentSessionDir(dir, "s1"),
    stateDir.staticServersRoot(dir, "s2"),
    stateDir.reviewArtifactsRoot(dir, "s3"),
    stateDir.stylesRoot(dir)
  ]);
  const levels = [
    dir,
    stateDir.reviewsRoot(dir),
    stateDir.agentSessionsRoot(dir),
    stateDir.agentSessionDir(dir, "s2"),
    stateDir.agentSessionDir(dir, "s3"),
    ...made
  ];
  for (const level of levels) assert.equal(modeOf(level), 0o700, level);
});

test("writeAtomic replaces the whole file, owner-only, and refuses a symlink", (t) => {
  const dir = tempDir(t);
  const target = path.join(dir, "review.json");
  fs.writeFileSync(target, "old", { mode: 0o644 });
  assert.equal(stateDir.writeAtomic(target, "new"), target);
  assert.equal(fs.readFileSync(target, "utf8"), "new");
  assert.equal(modeOf(target), 0o600);
  assert.deepEqual(fs.readdirSync(dir), ["review.json"]);
  const link = path.join(dir, "link");
  fs.symlinkSync(target, link);
  assert.throws(() => stateDir.writeAtomic(link, "x"), /symlink/);
  assert.equal(fs.readFileSync(target, "utf8"), "new");
});

test("appendLine appends the text as given, creates owner-only, and refuses a symlink", (t) => {
  const dir = tempDir(t);
  const target = path.join(dir, "helper.log");
  assert.equal(stateDir.appendLine(target, "one"), target);
  stateDir.appendLine(target, "two\n");
  assert.equal(fs.readFileSync(target, "utf8"), "onetwo\n");
  assert.equal(modeOf(target), 0o600);
  const link = path.join(dir, "link");
  fs.symlinkSync(target, link);
  assert.throws(() => stateDir.appendLine(link, "x"), /symlink/);
});

test("a review is a notes review only when its meta says notes: true", (t) => {
  const dir = tempDir(t);
  stateDir.ensureReviewDir(dir, "r1");
  assert.equal(stateDir.isNotesReview(dir, "r1"), false);
  const cases: readonly (readonly [string, boolean])[] = [
    ['{"notes":true}', true],
    ['{"notes":"true"}', false],
    ["[]", false],
    ["null", false],
    ["{broken", false]
  ];
  for (const [text, expected] of cases) {
    fs.writeFileSync(stateDir.metaPath(dir, "r1"), text);
    assert.equal(stateDir.isNotesReview(dir, "r1"), expected, text);
  }
  assert.equal(stateDir.isNotesReview(dir, "../x"), false);
});

test("an unfinished last line is ended with one newline, and nothing else is written", (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "log.jsonl");
  assert.equal(stateDir.finishLastLine(file), false);
  assert.equal(fs.existsSync(file), false);
  for (const [before, finished] of [
    ["", false],
    ["one\n", false],
    ["one\ntwo", true]
  ] as const) {
    fs.writeFileSync(file, before);
    assert.equal(stateDir.finishLastLine(file), finished, JSON.stringify(before));
    assert.equal(fs.readFileSync(file, "utf8"), finished ? before + "\n" : before);
  }
});

test("finishing a last line refuses a symlink, finished or not", (t) => {
  const dir = tempDir(t);
  const outside = path.join(dir, "outside");
  const link = path.join(dir, "log.jsonl");
  fs.symlinkSync(outside, link);
  for (const content of ["half", "whole\n"]) {
    fs.writeFileSync(outside, content);
    assert.throws(() => stateDir.finishLastLine(link), /refusing to follow a symlink/);
    assert.equal(fs.readFileSync(outside, "utf8"), content);
  }
});
