/*
 * read-when: Changing what the page accepts from the installed style list or a stylesheet address, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HOUSE_PALETTE,
  createStyleList,
  installedStylesFrom,
  isHouseSheetHref,
  styleIdFromHref
} from "../../../../../src/browser/review-layer/rail/installed-styles.ts";
import type { ListRequest, ListResponse, StyleList } from "../../../../../src/browser/review-layer/rail/installed-styles.ts";
import { isHexColour } from "../../../../../src/contract/style-rules.ts";

test("the list drops a bad id, a bad name, the house id and a repeat, and keeps six good colours", () => {
  const got = installedStylesFrom({
    styles: [
      { id: "textbook", name: "Textbook", description: "Warm serif", palette: ["#fffdf7", "red", "#1a1a1a", "#abc;x"], extra: 1 },
      { id: "Bad Id", name: "Bad" },
      { id: "folio", name: "<img src=x onerror=alert(1)>" },
      { id: "international", name: "Fake house" },
      { id: "textbook", name: "Textbook again" },
      { id: "ledger", name: "Ledger", palette: "not a list", description: 4 },
      { id: "poster", name: "Poster", palette: ["#1", "#2", "#3", "#4", "#5", "#6", "#7"].map((c) => c + "00") },
      { id: "long", name: "Long", description: "d".repeat(400) },
      null,
      "text"
    ]
  });
  assert.deepEqual(got.map((s) => s.id), ["ledger", "long", "poster", "textbook"]);
  assert.deepEqual(got[3], { id: "textbook", name: "Textbook", description: "Warm serif", palette: ["#fffdf7", "#1a1a1a"] });
  assert.deepEqual(got[0]?.palette, []);
  assert.equal(got[0].description, "");
  assert.equal(got[2]?.palette.length, 6);
  assert.equal(got[1]?.description.length, 300);
});

test("two styles of one name are ordered by id, and a list that is not a list is empty", () => {
  const same = installedStylesFrom({ styles: [{ id: "b", name: "Same" }, { id: "a", name: "Same" }] });
  assert.deepEqual(same.map((s) => s.id), ["a", "b"]);
  for (const junk of [null, undefined, "x", 3, {}, { styles: "x" }, []]) assert.deepEqual(installedStylesFrom(junk), []);
});

test("a style link is recognised by its tail, and its id is checked", () => {
  assert.equal(styleIdFromHref("./.lahe-styles/textbook/style.css"), "textbook");
  assert.equal(styleIdFromHref("http://127.0.0.1:9/sub/.lahe-styles/sample-dark/style.css"), "sample-dark");
  assert.equal(styleIdFromHref("/.lahe-styles/sample/style.css?v=2"), "sample");
  for (const bad of ["./.lahe-styles/Bad/style.css", "./.lahe-styles/a/b/style.css", "./styles/sample/style.css", null]) {
    assert.equal(styleIdFromHref(bad), null, String(bad));
  }
  assert.equal(isHouseSheetHref("./.lahe-doc-style.css"), true);
  assert.equal(isHouseSheetHref("http://127.0.0.1:9/x/.lahe-doc-style.css?v=1"), true);
  assert.equal(isHouseSheetHref("./my-doc-style.css"), false);
  assert.equal(isHouseSheetHref(null), false);
});

test("International Style's strip is six colours from the house tokens", () => {
  assert.equal(HOUSE_PALETTE.length, 6);
  for (const colour of HOUSE_PALETTE) assert.equal(isHexColour(colour), true, colour);
});

interface Asked {
  readonly address: string;
  readonly request: ListRequest;
}

function asking(
  answer: () => Promise<ListResponse>,
  base = "http://127.0.0.1:9/docs/a.html"
): { asked: Asked[]; fetchList: () => Promise<StyleList> } {
  const asked: Asked[] = [];
  const fetchList = createStyleList({
    baseAddress: () => base,
    fetch: (address, request) => {
      asked.push({ address, request });
      return answer();
    }
  });
  return { asked, fetchList };
}

const responding = (status: number, body: () => Promise<unknown>): (() => Promise<ListResponse>) => {
  return () => Promise.resolve({ ok: status >= 200 && status < 300, status, json: body });
};

test("the list is asked for beside the page, uncached, and answered as a list", async () => {
  const { asked, fetchList } = asking(responding(200, () => Promise.resolve({ styles: [{ id: "sample", name: "Sample" }] })));
  const got = await fetchList();
  assert.equal(got.answer, "list");
  assert.deepEqual(got.styles.map((s) => s.id), ["sample"]);
  assert.deepEqual(asked, [
    { address: "http://127.0.0.1:9/docs/.lahe-styles/index.json", request: { cache: "no-store", credentials: "same-origin" } }
  ]);
});

test("a server that answers without a list is none; one that does not answer is unanswered", async () => {
  const none: (() => Promise<ListResponse>)[] = [
    responding(404, () => Promise.resolve(null)),
    responding(403, () => Promise.resolve(null)),
    responding(200, () => Promise.reject(new SyntaxError("not json"))),
    responding(200, () => Promise.resolve({ styles: "x" })),
    responding(200, () => Promise.resolve([]))
  ];
  for (const answer of none) assert.deepEqual(await asking(answer).fetchList(), { answer: "none", styles: [] });
  const unanswered: (() => Promise<ListResponse>)[] = [
    () => Promise.reject(new TypeError("Failed to fetch")),
    responding(500, () => Promise.resolve(null)),
    responding(503, () => Promise.resolve(null))
  ];
  for (const answer of unanswered) assert.deepEqual(await asking(answer).fetchList(), { answer: "unanswered", styles: [] });
});

test("a file page asks nothing", async () => {
  const { asked, fetchList } = asking(responding(200, () => Promise.resolve({})), "file:///tmp/a.html");
  assert.deepEqual(await fetchList(), { answer: "none", styles: [] });
  assert.deepEqual(asked, []);
});

test("asking again while a request is in flight gives the same answer and sends nothing", async () => {
  let release: (response: ListResponse) => void = () => undefined;
  const { asked, fetchList } = asking(() => new Promise((resolve) => {
    release = resolve;
  }));
  const first = fetchList();
  const second = fetchList();
  assert.equal(first, second);
  assert.equal(asked.length, 1);
  release({ ok: false, status: 404, json: () => Promise.resolve(null) });
  await first;
  void fetchList();
  assert.equal(asked.length, 2);
});
