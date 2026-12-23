/*
 * read-when: Changing src/server/library/fold-rows.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { foldRows } from "../../../../src/server/library/fold-rows.ts";
import type { FoldedRows, PlacedReview, ReviewFacts } from "../../../../src/server/library/listed-parts.ts";
import { createProjects } from "../../../../src/server/library/projects.ts";
import type { CatalogRead } from "../../../../src/server/library/store.ts";

interface Fields extends Partial<ReviewFacts> {
  readonly id: string;
  readonly foldable?: boolean;
  readonly moved?: string;
}

function part({ foldable = false, moved, ...fields }: Fields): PlacedReview {
  return {
    info: {
      unreadable: false,
      sessionId: "s1",
      createdMs: 1,
      lastMs: 1,
      countsAsOfMs: null,
      summary: { title: null, pages: [], waiting: 0, ready: 0, total: 0, ended: false },
      docPath: null,
      sourcePath: null,
      servedPath: null,
      notes: false,
      retired: false,
      origins: [],
      ...fields
    },
    kind: "static",
    openable: "yes",
    origin: null,
    candidate: null,
    site:
      moved === undefined
        ? null
        : { mode: "folder", root: null, file: moved, url_path: "/", name: null, address: null, worktree: false, moved: true },
    record: null,
    unreadable: false,
    foldable
  };
}

const none: CatalogRead = { ok: true, data: { schema: 1, stars: {}, names: {}, session_names: {} } };

function fold(parts: readonly PlacedReview[], names: CatalogRead = none): FoldedRows {
  return foldRows(parts, names, createProjects("/home/p"), () => "ok");
}

function shape(folded: FoldedRows): unknown {
  return folded.sessions.flatMap((session) =>
    session.rows.map((row) => [session.id, row.foldKind ?? null, row.parts.map((one) => one.info.id).join(","), row.displayName])
  );
}

const titled = (title: string) => ({ title, pages: [], waiting: 0, ready: 0, total: 0, ended: false });

test("old single pages fold by folder; other rows fold by document; a session is never crossed", () => {
  const got = fold([
    part({ id: "a", foldable: true, docPath: "/d/one.html" }),
    part({ id: "b", foldable: true, docPath: "/d/two.html", lastMs: 2 }),
    part({ id: "c", docPath: "/d/one.html" }),
    part({ id: "d", docPath: "/x/m.md", summary: titled("M") }),
    part({ id: "e", docPath: "/x/m.md", lastMs: 5 }),
    part({ id: "f", docPath: "/x/m.md", sessionId: "s2" }),
    part({ id: "g", docPath: "/x/m.md", unreadable: true }),
    part({ id: "h", foldable: true, docPath: "/only/alone.html" })
  ]);
  assert.deepEqual(shape(got), [
    ["s1", null, "c", "one.html"],
    ["s1", "document", "e,d", "m.md"],
    ["s1", null, "g", "m.md"],
    ["s1", "folder", "b,a", "d"],
    ["s1", null, "h", "alone.html"],
    ["s2", null, "f", "m.md"]
  ]);
});

test("a moved document folds with a review of its main copy", () => {
  const got = fold([part({ id: "a", docPath: "/main/a.html" }), part({ id: "b", docPath: "/gone/a.html", moved: "/main/a.html" })]);
  assert.deepEqual(shape(got), [["s1", "document", "b,a", "a.html"]]);
});

test("a legacy review with no document folds by its one page's path and title", () => {
  const page = (title: string) => ({ ...titled(title), pages: [{ path: "/p", title, count: 1 }] });
  const got = fold([
    part({ id: "a", sessionId: "legacy", summary: page("P") }),
    part({ id: "b", sessionId: "legacy", summary: page("P") }),
    part({ id: "c", sessionId: "legacy", summary: page("Q") }),
    part({ id: "d", summary: page("P") })
  ]);
  assert.deepEqual(shape(got), [
    ["legacy", "document", "b,a", "P"],
    ["legacy", null, "c", "Q"],
    ["s1", null, "d", "P"]
  ]);
});

test("the lead is the newest by work, then by when it was made, then the higher id", () => {
  const same = { docPath: "/d/a.html" };
  const lead = (parts: readonly PlacedReview[]) => fold(parts).sessions[0]?.rows[0]?.lead.info.id;
  assert.equal(lead([part({ ...same, id: "a", lastMs: 2 }), part({ ...same, id: "b", lastMs: 1 })]), "a");
  assert.equal(lead([part({ ...same, id: "a", createdMs: 3 }), part({ ...same, id: "b", createdMs: 2 })]), "a");
  assert.equal(lead([part({ ...same, id: "a", createdMs: null }), part({ ...same, id: "b", createdMs: null })]), "b");
});

test("the name is the title, else the file, else the folder, else the id", () => {
  const name = (fields: Fields) => fold([part(fields)]).sessions[0]?.rows[0]?.displayName;
  assert.equal(name({ id: "a", docPath: "/d/a.html", summary: titled("T") }), "T");
  assert.equal(name({ id: "a", docPath: "/d/a.html" }), "a.html");
  assert.equal(name({ id: "a" }), "a");
});

test("a row is starred when any of its reviews is, and takes the lead's name, else another's", () => {
  const parts = [part({ id: "a", docPath: "/d/a.html", lastMs: 2 }), part({ id: "b", docPath: "/d/a.html" })];
  const named = (stars: Record<string, string>, names: Record<string, string>) => {
    const row = fold(parts, { ok: true, data: { schema: 1, stars, names, session_names: { s1: "card" } } }).sessions[0];
    return [row?.rows[0]?.starred, row?.rows[0]?.customName, row?.customName];
  };
  assert.deepEqual(named({ b: "2026" }, { b: "from b" }), [true, "from b", "card"]);
  assert.deepEqual(named({}, { a: "from a", b: "from b" }), [false, "from a", "card"]);
});

test("a catalog file that cannot be used gives a notice and no stars", () => {
  const got = fold([part({ id: "a" })], { ok: false, code: "PROTO_CATALOG_UNREADABLE", error: "x" });
  assert.equal(got.notice, "PROTO_CATALOG_UNREADABLE");
  assert.equal(got.sessions[0]?.rows[0]?.starred, false);
  assert.deepEqual(got.sessionNames, {});
});
