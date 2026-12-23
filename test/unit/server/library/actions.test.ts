/*
 * read-when: Changing src/server/library/actions.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { JSON_CONTENT_TYPE } from "../../../../src/contract/headers.ts";
import { isJsonObject } from "../../../../src/contract/json-object.ts";
import type { JsonObject } from "../../../../src/contract/json-object.ts";
import { createCatalogActions } from "../../../../src/server/library/actions.ts";
import { createCatalogStore, catalogPath } from "../../../../src/server/library/store.ts";
import { T0, world } from "./action-world.ts";
import type { World } from "./action-world.ts";

function actionsOn(w: World) {
  return createCatalogActions({
    dir: w.dir,
    reader: {
      list: () => Promise.resolve({ attached: null, notice: null, sessions: [] }),
      describeReview: (id, nowMs) => w.parts.reader.describeReview(id, nowMs)
    },
    queue: w.real,
    store: createCatalogStore({ dir: w.dir }),
    sessions: w.sessions,
    pages: w.parts.pages,
    launcher: w.parts.launcher,
    log: w.parts.log,
    uid: w.parts.uid,
    statFile: w.parts.statFile
  });
}

const FOLD = [...Array(31).keys()].map((index) => "r_" + String(index));

function writesTo(t: TestContext): string[] {
  const writes: string[] = [];
  const real = fs.writeFileSync;
  t.mock.method(fs, "writeFileSync", (file: string, data: string, options: fs.WriteFileOptions) => {
    writes.push(file);
    real(file, data, options);
  });
  return writes;
}

async function listed(actions: ReturnType<typeof actionsOn>, since: string | null): Promise<JsonObject> {
  const out = await actions.list(T0, since);
  assert.ok("catalogRaw" in out);
  assert.equal(out.status, 200);
  assert.equal(out.catalogRaw.contentType, JSON_CONTENT_TYPE);
  const value: unknown = JSON.parse(out.catalogRaw.bytes.toString("utf8"));
  assert.ok(isJsonObject(value));
  return value;
}

test("the list is the reader's, with the state folder, how Launch works and a stamp", async (t) => {
  const w = world(t);
  const { stamp, ...list } = await listed(actionsOn(w), null);
  assert.equal(typeof stamp, "string");
  assert.deepEqual(list, {
    attached: null,
    notice: null,
    sessions: [],
    state_dir: w.dir,
    launch: { direct: false, host: "claude" }
  });
});

test("a page that sends the stamp it holds is answered with the changes since it", async (t) => {
  const actions = actionsOn(world(t));
  const first = await listed(actions, null);
  assert.ok(typeof first["stamp"] === "string");
  const second = await listed(actions, first["stamp"]);
  assert.equal(second["since"], first["stamp"]);
  assert.deepEqual(second["gone"], []);
});

test("a star and a name go on every review of the row, in one write each", (t) => {
  const w = world(t);
  w.described({ review: "r_0", fold: FOLD });
  const actions = actionsOn(w);
  const writes = writesTo(t);
  const star = actions.star({ review: "r_0", starred: true }, T0);
  assert.ok("body" in star);
  assert.deepEqual(star.body, { review: "r_0", starred: true });
  assert.equal(writes.length, 1);
  const named = actions.rename({ review: "r_0", name: "  Coach brief  " }, T0);
  assert.ok("body" in named);
  assert.deepEqual(named.body, { review: "r_0", name: "Coach brief" });
  assert.equal(writes.length, 2);
  const data = createCatalogStore({ dir: w.dir }).read();
  assert.ok(data.ok);
  assert.equal(Object.keys(data.data.stars).length, 31);
  assert.equal(Object.keys(data.data.names).length, 31);
  assert.deepEqual(w.lines, ["catalog star review=r_0 age_days=0"]);
});

test("a disk that fills at the write leaves every byte and throws", (t) => {
  const w = world(t);
  w.described({ review: "r_0", fold: FOLD });
  const actions = actionsOn(w);
  actions.star({ review: "r_0", starred: true }, T0);
  const before = fs.readFileSync(catalogPath(w.dir), "utf8");
  t.mock.method(fs, "writeFileSync", () => {
    throw new Error("ENOSPC: full");
  });
  assert.throws(() => actions.star({ review: "r_0", starred: false }, T0), /ENOSPC/);
  assert.equal(fs.readFileSync(catalogPath(w.dir), "utf8"), before);
});

test("a catalog.json that cannot be read is answered and not written", (t) => {
  const w = world(t);
  w.described();
  fs.writeFileSync(catalogPath(w.dir), "{ torn");
  const out = actionsOn(w).star({ review: "r_doc", starred: true }, T0);
  assert.ok("error" in out);
  assert.deepEqual([out.status, out.error.code], [500, "PROTO_CATALOG_UNREADABLE"]);
  assert.equal(fs.readFileSync(catalogPath(w.dir), "utf8"), "{ torn");
});

test("a session is renamed only when it is there", (t) => {
  const w = world(t);
  const actions = actionsOn(w);
  const unknown = actions.rename({ session: "s_ghost", name: "x" }, T0);
  assert.ok("error" in unknown);
  assert.deepEqual([unknown.status, unknown.error.code, unknown.error.detail], [409, "PROTO_NOT_OPENABLE", "unknown session"]);
  const legacy = actions.rename({ session: "legacy", name: "x" }, T0);
  assert.equal("status" in legacy && legacy.status, 400);
  const known = actions.rename({ session: "s_doc", name: "Mine" }, T0);
  assert.ok("body" in known);
  assert.deepEqual(known.body, { session: "s_doc", name: "Mine" });
});

test("a body that is wrong is refused before the review is looked up", async (t) => {
  const w = world(t);
  const actions = actionsOn(w);
  const out = actions.star({ review: "nope", starred: "x" }, T0);
  assert.equal("status" in out && out.status, 400);
  await actions.request({ review: "nope", action: "x" }, T0);
  assert.deepEqual(w.events.filter((one) => one.startsWith("describe")), []);
});
