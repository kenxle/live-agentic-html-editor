/*
 * read-when: Changing src/server/library/reader.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createReader } from "../../../../src/server/library/reader.ts";
import type { LibraryReaderOptions } from "../../../../src/server/library/reader.ts";
import { hold, release, wrote } from "../../../../src/server/store/review-files.ts";

const NOW = Date.parse("2026-12-01T00:00:00.000Z");

interface World {
  readonly dir: string;
  review(id: string, meta?: object, items?: number): void;
  session(id: string): void;
}

function world(t: TestContext): World {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-reader-")));
  t.after(() => {
    release(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    dir,
    review(id, meta = {}, items = 0) {
      const folder = path.join(dir, "reviews", id);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, "meta.json"), JSON.stringify({ id, token: "t", created_at: "2026-10-01T00:00:00.000Z", ...meta }));
      const page = { path: "/a.html", title: "A", items: Array.from({ length: items }, () => ({ state: "ready" })) };
      fs.writeFileSync(path.join(folder, "review.json"), JSON.stringify({ pages: [page], review: {} }));
    },
    session(id) {
      const folder = path.join(dir, "agent-sessions", id);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, "session.json"), JSON.stringify({ schema: 1, id, name: "name of " + id }));
    }
  };
}

function queueSaying(session: string): LibraryReaderOptions["queue"] {
  return {
    requestsAt: () => () => null,
    readAttached: () => ({ session, name: null, at: null, watching: true, closed: false })
  };
}

test("an id that is no safe id is refused before any file is looked at", (t) => {
  const reader = createReader({ dir: world(t).dir });
  const names = ["readFileSync", "statSync", "lstatSync", "readdirSync", "openSync", "existsSync"] as const;
  const mocks = names.map((name) => t.mock.method(fs, name));
  assert.equal(reader.describeReview("../x", NOW), null);
  for (const mock of mocks) assert.equal(mock.mock.callCount(), 0);
});

test("a review that is not there is null", (t) => {
  assert.equal(createReader({ dir: world(t).dir }).describeReview("r_none", NOW), null);
});

test("legacy is never the attached agent", async (t) => {
  const w = world(t);
  w.session("s1");
  assert.equal((await createReader({ dir: w.dir, queue: queueSaying("legacy") }).list(NOW)).attached, null);
  assert.deepEqual((await createReader({ dir: w.dir, queue: queueSaying("s1") }).list(NOW)).attached, {
    session: "s1",
    name: "name of s1",
    watching: true,
    closed: false
  });
});

test("describing a review changed since the last list answers from the disk", async (t) => {
  const w = world(t);
  w.session("s1");
  w.session("s2");
  w.review("r1", { agent_session_id: "s1" });
  w.review("r2", { agent_session_id: "s1", target_path: "/gone/b.html" });
  hold(w.dir);
  const reader = createReader({ dir: w.dir });
  await reader.list(NOW);
  w.review("r1", { agent_session_id: "s2", retired_at: "2026-11-01T00:00:00.000Z" });
  wrote(w.dir, "r1");
  const described = reader.describeReview("r1", NOW);
  assert.deepEqual([described?.session, described?.retired, described?.fold], ["s2", true, ["r1"]]);
});

test("a list over a reviews folder that has never been listed is an error, and the next ask is right", async (t) => {
  const w = world(t);
  w.review("r1");
  const reader = createReader({ dir: w.dir });
  const refused = t.mock.method(fs, "readdirSync", () => {
    throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
  });
  await assert.rejects(reader.list(NOW));
  assert.equal(reader.reviewIds(), null);
  assert.equal(reader.sessionIds(), null);
  refused.mock.restore();
  assert.equal((await reader.list(NOW)).sessions.length, 1);
  assert.deepEqual(reader.reviewIds(), ["r1"]);
});

test("a list that cannot list the reviews again shows what it listed", async (t) => {
  const w = world(t);
  w.review("r1");
  const reader = createReader({ dir: w.dir });
  await reader.list(NOW);
  const refused = t.mock.method(fs, "readdirSync", () => {
    throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
  });
  assert.equal((await reader.list(NOW)).sessions[0]?.reviews.length, 1);
  refused.mock.restore();
});

test("a part says whether one of its review's own files could not be read, or only another thing it is placed by", (t) => {
  const w = world(t);
  w.session("s1");
  w.review("r1", { agent_session_id: "s1" }, 2);
  const servers = path.join(w.dir, "agent-sessions", "s1", "static-servers");
  const log = path.join(w.dir, "reviews", "r1", "review.json");
  fs.mkdirSync(servers);
  let refused = "";
  const { readdirSync, openSync, readFileSync } = fs;
  const refuse = (file: unknown): void => {
    if (refused !== "" && String(file) === refused) throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
  };
  t.mock.method(fs, "readdirSync", (...args: Parameters<typeof readdirSync>) => {
    refuse(args[0]);
    return readdirSync(...args);
  });
  t.mock.method(fs, "openSync", (...args: Parameters<typeof openSync>) => {
    refuse(args[0]);
    return openSync(...args);
  });
  t.mock.method(fs, "readFileSync", (...args: Parameters<typeof readFileSync>) => {
    refuse(args[0]);
    return readFileSync(...args);
  });
  const said = (blocked: string): object => {
    refused = blocked;
    const { notRead, partial, info } = createReader({ dir: w.dir }).reviewPart("r1");
    return { notRead, partial, total: info.summary.total };
  };
  assert.deepEqual(said(""), { notRead: false, partial: false, total: 2 });
  assert.deepEqual(said(servers), { notRead: false, partial: true, total: 2 });
  assert.deepEqual(said(log), { notRead: true, partial: true, total: 0 });
  const reader = createReader({ dir: w.dir });
  refused = "";
  reader.reviewPart("r1");
  w.review("r1", { agent_session_id: "s1" }, 13);
  refused = log;
  const missed = reader.reviewPart("r1");
  assert.deepEqual([missed.notRead, missed.partial, missed.info.summary.total], [true, true, 2]);
  refused = "";
  const read = reader.reviewPart("r1");
  assert.deepEqual([read.notRead, read.partial, read.info.summary.total], [false, false, 13]);
});
