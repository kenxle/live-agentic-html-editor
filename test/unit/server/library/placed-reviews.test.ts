/*
 * read-when: Changing what the Library keeps between two lists, src/server/library/placed-reviews.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import type { ListedReview } from "../../../../src/contract/library-list.ts";
import { createCatalog } from "../../../../src/server/library/catalog.ts";
import type { Catalog } from "../../../../src/server/library/catalog.ts";
import { createOldServers } from "../../../../src/server/library/old-servers.ts";
import { createOwnPages } from "../../../../src/server/library/own-page.ts";
import { createPlacedReviews } from "../../../../src/server/library/placed-reviews.ts";
import type { PlacedReviews } from "../../../../src/server/library/placed-reviews.ts";
import { createProjects } from "../../../../src/server/library/projects.ts";
import { createReviewReader } from "../../../../src/server/library/review-facts.ts";
import { createSessionsSeen } from "../../../../src/server/library/sessions-seen.ts";
import { createCatalogStore } from "../../../../src/server/library/store.ts";
import { createCatalogSites } from "../../../../src/server/library/sites.ts";
import { createSites } from "../../../../src/server/sites/sites.ts";
import type { Sites } from "../../../../src/server/sites/sites.ts";
import { hold, release, wrote } from "../../../../src/server/store/review-files.ts";

const NOW = Date.parse("2026-12-01T00:00:00.000Z");

interface World {
  readonly dir: string;
  readonly home: string;
  readonly reader: Catalog & Pick<PlacedReviews, "touched">;
  readonly sites: Sites;
  readonly placings: string[];
  meta(id: string, fields?: object): void;
  doc(id: string): string;
  rows(): Promise<Map<string, ListedReview>>;
  settle(): void;
}

function idOf(index: number): string {
  return "r" + String(index).padStart(5, "0");
}

function world(t: TestContext, count: number): World {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-kept-")));
  const dir = path.join(top, "state");
  const home = path.join(top, "home");
  fs.mkdirSync(path.join(dir, "reviews"), { recursive: true });
  t.after(() => {
    release(dir);
    fs.rmSync(top, { recursive: true, force: true });
  });
  const doc = (id: string): string => path.join(home, "p", id, "a.html");
  const meta = (id: string, fields: object = {}): void => {
    const folder = path.join(dir, "reviews", id);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, "meta.json"),
      JSON.stringify({ id, token: "t", target_path: doc(id), created_at: new Date(NOW - 1000).toISOString(), ...fields })
    );
  };
  for (let i = 0; i < count; i += 1) {
    const id = idOf(i);
    fs.mkdirSync(path.dirname(doc(id)), { recursive: true });
    fs.writeFileSync(doc(id), "<title>P " + id + "</title>");
    const session = "s" + String(i % 40);
    meta(id, { agent_session_id: session });
    fs.writeFileSync(
      path.join(dir, "reviews", id, "review.json"),
      JSON.stringify({ pages: [], generated_at: new Date(NOW - count * 1000 + i * 1000).toISOString(), review: {} })
    );
  }
  for (let i = 0; i < 40 && i < count; i += 1) {
    const folder = path.join(dir, "agent-sessions", "s" + String(i));
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "session.json"), JSON.stringify({ schema: 1, id: "s" + String(i) }));
  }
  const settle = (): void => {
    const old = new Date(Date.now() - 60000);
    for (const root of [path.join(dir, "agent-sessions"), path.join(dir, "reviews")]) {
      fs.utimesSync(root, old, old);
      for (const name of fs.readdirSync(root)) fs.utimesSync(path.join(root, name), old, old);
    }
  };
  settle();
  hold(dir);
  const sites = createSites({ dir, home });
  sites.load();
  sites.bind({ root: path.join(home, "p"), mode: "folder", entry: "index.html" });
  const placings: string[] = [];
  const reviews = createReviewReader({ dir, ownPages: createOwnPages() });
  const sessions = createSessionsSeen({ dir });
  const placed = createPlacedReviews({
    dir,
    reader: {
      keyOf: (id) => reviews.keyOf(id),
      reading: (id, meta) => {
        placings.push(id);
        return reviews.reading(id, meta);
      }
    },
    sessions,
    servers: createOldServers(dir),
    sites: createCatalogSites({ dir, sites, reviews: null, port: () => 1483 })
  });
  const store = createCatalogStore({ dir });
  const catalog = createCatalog({
    placed,
    sessions,
    projects: createProjects(home),
    names: () => store.read(),
    queue: { requestsAt: () => () => null, readAttached: () => null }
  });
  const reader = {
    list: (nowMs: number) => catalog.list(nowMs),
    touched: (id: string) => {
      placed.touched(id);
    }
  };
  return {
    dir,
    home,
    reader,
    sites,
    placings,
    meta,
    doc,
    settle,
    async rows() {
      const list = await reader.list(NOW);
      return new Map(list.sessions.flatMap((session) => session.reviews).map((review) => [review.id, review]));
    }
  };
}

function placedAgain(placings: readonly string[]): string[] {
  return [...placings].sort();
}

test("with nothing changed nothing is placed again, and the same rows are the same objects", async (t) => {
  const w = world(t, 30);
  const first = await w.rows();
  w.placings.length = 0;
  const again = await w.rows();
  assert.deepEqual(placedAgain(w.placings), []);
  for (const [id, row] of again) assert.equal(row, first.get(id), id);
});

test("a touched review is placed again, and no other", async (t) => {
  const w = world(t, 30);
  await w.rows();
  w.placings.length = 0;
  w.reader.touched(idOf(3));
  await w.rows();
  assert.deepEqual(placedAgain(w.placings), [idOf(3)]);
});

test("a review whose meta.json changed is placed again", async (t) => {
  const w = world(t, 30);
  await w.rows();
  w.meta(idOf(4), { agent_session_id: "s4", retired_at: "2026-11-01T00:00:00.000Z" });
  wrote(w.dir, idOf(4));
  w.placings.length = 0;
  const rows = await w.rows();
  assert.deepEqual(placedAgain(w.placings), [idOf(4)]);
  assert.equal(rows.get(idOf(4))?.retired, true);
});

test("a new site over 3 of 600 reviews places those 3 again, and no others", async (t) => {
  const w = world(t, 600);
  const root = path.join(w.home, "p", "group");
  fs.mkdirSync(root, { recursive: true });
  const three = ["g1", "g2", "g3"];
  for (const id of three) {
    fs.writeFileSync(path.join(root, id + ".html"), "<title>" + id + "</title>");
    w.meta(id, { target_path: path.join(root, id + ".html"), agent_session_id: "s1" });
    wrote(w.dir, id);
  }
  await w.rows();
  w.sites.bind({ root, mode: "folder", entry: "g1.html" });
  w.placings.length = 0;
  const rows = await w.rows();
  assert.deepEqual(placedAgain(w.placings), three);
  assert.match(rows.get("g2")?.address ?? "", /\/g2\.html$/);
});

test("a site's mounts changed in place are seen", async (t) => {
  const w = world(t, 30);
  const root = path.dirname(w.doc(idOf(2)));
  const bound = w.sites.bind({ root, mode: "folder", entry: "a.html" });
  await w.rows();
  const before = process.env["LAHE_HOME_DIR"];
  process.env["LAHE_HOME_DIR"] = w.home;
  t.after(() => {
    if (before === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = before;
  });
  assert.equal(w.sites.addMounts(bound.name, { "/.lahe-source/ab/": root }), true);
  w.placings.length = 0;
  await w.rows();
  assert.deepEqual(placedAgain(w.placings), [idOf(2)]);
});

test("a document that goes away shows within one list when its row is near, and in turn when not", async (t) => {
  const w = world(t, 600);
  await w.rows();
  const near = idOf(599);
  const far = idOf(0);
  fs.renameSync(w.doc(near), w.doc(near) + ".away");
  fs.renameSync(w.doc(far), w.doc(far) + ".away");
  const first = await w.rows();
  assert.equal(first.get(near)?.openable, "missing");
  let lists = 1;
  let rows = first;
  while (rows.get(far)?.openable !== "missing") {
    rows = await w.rows();
    lists += 1;
    assert.ok(lists <= 2, "within reviews / 200 lists");
  }
});

test("a session that closed or whose record went bad marks its rows without placing by another cause", async (t) => {
  const w = world(t, 8);
  await w.rows();
  const record = path.join(w.dir, "agent-sessions", "s1", "session.json");
  fs.writeFileSync(record + ".new", "{");
  fs.renameSync(record + ".new", record);
  const rows = await w.rows();
  assert.equal(rows.get(idOf(1))?.unreadable, true);
  assert.equal(rows.get(idOf(2))?.unreadable, false);
});

test("a review that is gone leaves the list, and a new one joins it", async (t) => {
  const w = world(t, 8);
  await w.rows();
  fs.renameSync(path.join(w.dir, "reviews", idOf(1)), path.join(w.home, "taken-away"));
  w.meta("r_new", { agent_session_id: "s1" });
  wrote(w.dir, "r_new");
  const rows = await w.rows();
  assert.equal(rows.has(idOf(1)), false);
  assert.equal(rows.has("r_new"), true);
});

async function calls(t: TestContext, count: number): Promise<number> {
  const w = world(t, count);
  await w.rows();
  await w.rows();
  const names = ["statSync", "lstatSync", "readFileSync", "readdirSync", "openSync", "readSync", "existsSync"] as const;
  const mocks = names.map((name) => t.mock.method(fs, name));
  const native = t.mock.method(fs.realpathSync, "native");
  await w.rows();
  let total = native.mock.callCount();
  native.mock.restore();
  for (const mock of mocks) {
    total += mock.mock.callCount();
    mock.mock.restore();
  }
  return total;
}

test("a list with nothing changed costs the same with 600 reviews and with 2,400", async (t) => {
  const few = await calls(t, 600);
  const many = await calls(t, 2400);
  assert.ok(many <= few + 40, String(many) + " calls against " + String(few));
  assert.ok(few < 4000, "at most 4,000 looks: " + String(few));
});

test("an ask during a look gets the next one, and two asks share it", async (t) => {
  const w = world(t, 600);
  await w.rows();
  const running = w.reader.list(NOW);
  w.meta("r_during", { agent_session_id: "s1" });
  wrote(w.dir, "r_during");
  const one = w.reader.list(NOW);
  const two = w.reader.list(NOW);
  assert.equal(one, two);
  await running;
  const ids = (await one).sessions.flatMap((session) => session.reviews).flatMap((review) => [review.id, ...review.folded_from]);
  assert.ok(ids.includes("r_during"));
});

test("a review.json another process wrote is seen at the next list when the row is near", async (t) => {
  const w = world(t, 8);
  await w.rows();
  const page = { path: "/a.html", title: "A", items: [{ state: "ready" }] };
  fs.writeFileSync(path.join(w.dir, "reviews", idOf(2), "review.json"), JSON.stringify({ pages: [page], review: {} }));
  w.placings.length = 0;
  assert.equal((await w.rows()).get(idOf(2))?.waiting, 1);
  assert.deepEqual(placedAgain(w.placings), [idOf(2)]);
});
