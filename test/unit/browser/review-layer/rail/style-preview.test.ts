/*
 * read-when: Changing what happens when styles are picked quickly, fail to load or are removed, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { DocumentStyleId } from "../../../../../src/browser/review-layer/rail/installed-styles.ts";
import { createKeptStyle } from "../../../../../src/browser/review-layer/rail/kept-style.ts";
import { createStylePreview } from "../../../../../src/browser/review-layer/rail/style-preview.ts";
import type { StylePreview, SwitchResult } from "../../../../../src/browser/review-layer/rail/style-preview.ts";
import { isStyleId } from "../../../../../src/contract/style-rules.ts";
import { fakePage } from "../support/fake-page-styles.ts";
import type { FakePage } from "../support/fake-page-styles.ts";
import { fakeStorage } from "../support/fake-storage.ts";
import type { FakeStorage } from "../support/fake-storage.ts";

const KEY = "lahe.style.v1:rev:/a.html";

function styleId(value: string): DocumentStyleId {
  if (!isStyleId(value)) throw new Error("not a style id: " + value);
  return value;
}

interface Setup {
  readonly page: FakePage;
  readonly storage: FakeStorage;
  readonly preview: StylePreview;
  readonly told: string[];
}

function setup(documentId = "international", stored: string | null = null): Setup {
  const page = fakePage(styleId(documentId));
  const storage = fakeStorage(stored === null ? {} : { [KEY]: stored });
  const preview = createStylePreview({
    page: page.styles,
    positions: page.positions,
    kept: createKeptStyle(() => storage, "rev", () => "/a.html"),
    nameOf: (id) => (id === "sample" ? "Sample" : null)
  });
  const told: string[] = [];
  preview.onSettled(() => {
    told.push("settled " + page.screen());
  });
  preview.onChange(() => {
    told.push("change " + page.screen());
  });
  return { page, storage, preview, told };
}

const sheet = (page: FakePage, at: number): FakePage["sheets"][number] => {
  const got = page.sheets[at];
  if (!got) throw new Error("no sheet " + String(at));
  return got;
};

async function settledNow(result: Promise<SwitchResult>): Promise<SwitchResult | "waiting"> {
  let got: SwitchResult | "waiting" = "waiting";
  void result.then((value) => {
    got = value;
  });
  for (let n = 0; n < 10; n += 1) await Promise.resolve();
  return got;
}

async function landed(at: Setup, id: string): Promise<SwitchResult> {
  const result = at.preview.preview(id);
  sheet(at.page, at.page.sheets.length - 1).answer(true);
  return result;
}

test("a pick changes nothing on screen until its sheet loads, keeps the choice and tells", async () => {
  const at = setup();
  const result = at.preview.preview("sample", { name: "Sample" });
  assert.equal(at.page.screen(), "international");
  assert.deepEqual(at.page.steps, ["load sample"]);
  assert.equal(at.storage.values.get(KEY), '{"id":"sample","name":"Sample"}');
  assert.deepEqual(at.told, ["change international"]);
  assert.equal(at.preview.isPreviewing(), true);
  assert.equal(at.preview.shown(), "sample");
  assert.equal(at.preview.previewName(), "Sample");
  assert.equal(at.preview.info().settled, false);
  assert.equal(await settledNow(result), "waiting");
  sheet(at.page, 0).answer(true);
  assert.equal(at.page.screen(), "sample", "swapped in the same task as the load");
  assert.deepEqual(await result, { ok: true, shown: "sample", documentId: "international", previewing: true });
});

test("a page without the house style, or a bad id, is not available and changes nothing", async () => {
  const at = setup();
  assert.deepEqual(await at.preview.preview("Bad Id"), { ok: false, reason: "not-available" });
  at.page.house = false;
  assert.deepEqual(await at.preview.preview("sample"), { ok: false, reason: "not-available" });
  assert.deepEqual(at.page.steps, []);
  assert.deepEqual(at.storage.writes, []);
  assert.deepEqual(at.told, []);
});

test("between two previews the screen never shows the house style", async () => {
  const at = setup();
  await landed(at, "sample");
  const second = at.preview.preview("folio");
  assert.equal(at.page.screen(), "sample");
  sheet(at.page, 1).answer(true);
  assert.equal(at.page.screen(), "folio");
  await second;
  assert.deepEqual(at.page.steps, ["load sample", "show sample", "load folio", "show folio"]);
});

test("the latest pick wins, and an overtaken one settles at once without its sheet", async () => {
  const at = setup();
  const first = at.preview.preview("sample");
  const second = at.preview.preview("folio");
  assert.deepEqual(await settledNow(first), { ok: false, superseded: true });
  assert.equal(sheet(at.page, 0).dropped, true);
  const third = at.preview.back();
  assert.deepEqual(await settledNow(second), { ok: false, superseded: true });
  assert.equal(sheet(at.page, 1).dropped, true);
  assert.equal((await third).ok, true);
  assert.equal(at.page.screen(), "international");
});

test("a pick waiting for fonts when another comes is superseded and moves nothing", async () => {
  const at = setup();
  at.page.holdFonts = true;
  const first = landed(at, "sample");
  const second = at.preview.preview("folio");
  at.page.releaseFonts();
  assert.deepEqual(await first, { ok: false, superseded: true });
  assert.deepEqual(at.page.restored, []);
  sheet(at.page, 1).answer(true);
  at.page.releaseFonts();
  assert.equal((await second).ok, true);
});

test("picking the document's own style is back, and International needs no sheet", async () => {
  const at = setup("sample");
  const international = at.preview.preview("international");
  assert.equal(at.page.screen(), "international", "swapped at once");
  assert.equal(at.page.sheets.length, 0);
  await international;
  const own = await at.preview.preview("sample");
  assert.equal(own.ok, true);
  assert.equal(at.preview.isPreviewing(), false);
  assert.equal(at.storage.values.has(KEY), false);
  assert.equal(at.page.screen(), "sample");
});

test("a sheet that fails leaves the preview on screen on, and puts it back in storage", async () => {
  const at = setup();
  const first = at.preview.preview("sample", { name: "Sample" });
  sheet(at.page, 0).answer(true);
  await first;
  const failing = at.preview.preview("folio", { name: "Folio" });
  sheet(at.page, 1).answer(false);
  assert.deepEqual(await failing, { ok: false, failed: "folio" });
  assert.equal(sheet(at.page, 1).dropped, true);
  assert.equal(at.page.screen(), "sample");
  assert.equal(at.preview.shown(), "sample");
  assert.equal(at.preview.previewName(), "Sample");
  assert.equal(at.storage.values.get(KEY), '{"id":"sample","name":"Sample"}');
  assert.equal(at.preview.info().settled, true);
  assert.equal(at.preview.removed(), null);
});

test("a sheet that fails with nothing else on returns the page to its own style and says which", async () => {
  const at = setup();
  const failing = at.preview.preview("sample");
  sheet(at.page, 0).answer(false);
  assert.deepEqual(await failing, { ok: false, removed: "sample" });
  assert.deepEqual(at.preview.removed(), { id: "sample", name: "Sample" });
  assert.equal(at.preview.isPreviewing(), false);
  assert.equal(at.storage.values.has(KEY), false);
  assert.equal(at.page.screen(), "international");
});

test("once the fonts are in, the reader is put back, then settled and change are told", async () => {
  const at = setup();
  at.page.holdFonts = true;
  const result = at.preview.preview("sample");
  sheet(at.page, 0).answer(true);
  at.told.length = 0;
  assert.equal(await settledNow(result), "waiting");
  assert.deepEqual(at.page.restored, []);
  at.page.releaseFonts();
  await result;
  assert.deepEqual(at.page.restored, [1]);
  assert.deepEqual(at.told, ["settled sample", "change sample"]);
  assert.equal(at.preview.info().settled, true);
});

test("keepPosition false captures and restores no position", async () => {
  const at = setup();
  const result = at.preview.preview("sample", { keepPosition: false });
  sheet(at.page, 0).answer(true);
  await result;
  assert.deepEqual(at.page.restored, [null]);
});

test("back ends the preview, forgets the choice and the removed line, and shows the document", async () => {
  const at = setup();
  const failing = at.preview.preview("sample");
  sheet(at.page, 0).answer(false);
  await failing;
  await at.preview.back();
  assert.equal(at.preview.removed(), null);
  await landed(at, "folio");
  const got = await at.preview.back();
  assert.deepEqual(got, { ok: true, shown: "international", documentId: "international", previewing: false });
  assert.equal(at.storage.values.has(KEY), false);
  assert.equal(at.page.steps.at(-1), "show document");
});

test("restore puts a kept preview back without moving the reader", async () => {
  const at = setup("international", '{"id":"sample","name":"Sample"}');
  const { landed: promise } = at.preview.restore();
  assert.ok(promise);
  assert.equal(at.preview.previewName(), "Sample");
  sheet(at.page, 0).answer(true);
  assert.equal((await promise).ok, true);
  assert.deepEqual(at.page.restored, [null]);
});

test("restore drops a style the document now carries, and an unreadable one", () => {
  for (const [documentId, stored] of [["sample", "sample"], ["international", "not json {"]] as const) {
    const at = setup(documentId, stored);
    assert.deepEqual(at.preview.restore(), { landed: null });
    assert.equal(at.storage.values.has(KEY), false, stored);
  }
});

test("restore on a page without the house style restores nothing and drops nothing", () => {
  const at = setup("international", "sample");
  at.page.house = false;
  assert.deepEqual(at.preview.restore(), { landed: null });
  assert.equal(at.storage.values.get(KEY), "sample");
  assert.deepEqual(setup().preview.restore(), { landed: null });
});

test("dropMissing ends a preview the list no longer has, and does nothing for none or International", async () => {
  const none = setup();
  none.preview.dropMissing(null);
  assert.equal(none.preview.removed(), null);
  assert.deepEqual(none.page.steps, []);

  const house = setup("sample");
  await house.preview.preview("international");
  house.preview.dropMissing(null);
  assert.equal(house.preview.removed(), null);
  assert.equal(house.preview.isPreviewing(), true);

  const at = setup();
  await landed(at, "folio");
  at.preview.dropMissing("Folio");
  assert.deepEqual(at.preview.removed(), { id: "folio", name: "Folio" });
  assert.equal(at.preview.isPreviewing(), false);
  assert.equal(at.storage.values.has(KEY), false);
  assert.equal(at.page.screen(), "international");
});

test("dismissing clears the removed line and tells; a listener that throws stops nothing", async () => {
  const at = setup();
  let later = 0;
  at.preview.onChange(() => {
    throw new Error("broken listener");
  });
  at.preview.onChange(() => {
    later += 1;
  });
  const failing = at.preview.preview("sample");
  sheet(at.page, 0).answer(false);
  assert.deepEqual(await failing, { ok: false, removed: "sample" });
  const before = later;
  at.preview.dismissRemoved();
  assert.equal(at.preview.removed(), null);
  assert.equal(later, before + 1);
});

test("info says what the page shows", async () => {
  const at = setup();
  assert.deepEqual(at.preview.info(), {
    usesHouseStyle: true,
    documentId: "international",
    shown: "international",
    previewing: false,
    settled: true,
    stored: null,
    removed: null,
    previewLinks: 0,
    disabledDocumentLinks: 0
  });
  await landed(at, "sample");
  assert.equal(at.preview.info().stored, "sample");
  assert.equal(at.preview.info().previewLinks, 1);
});
