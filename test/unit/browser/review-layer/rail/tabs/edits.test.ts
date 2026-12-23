/*
 * read-when: A test of the edit rows fails.
 * not-for: How the rows look; see test/browser/edits_tab.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { isHandEdit } from "../../../../../../src/contract/record.ts";
import type { Item } from "../../../../../../src/contract/record.ts";
import { configure } from "../../../../../../src/browser/review-layer/review/export.ts";
import type { RecordsOptions } from "../../../../../../src/browser/review-layer/review/export.ts";
import { createEditsTab } from "../../../../../../src/browser/review-layer/rail/tabs/edits.ts";
import type { EditingSurface, UndoAnswer } from "../../../../../../src/browser/review-layer/rail/tabs/edits.ts";
import type { WashModules } from "../../../../../../src/browser/review-layer/rail/tabs/edit-wash.ts";
import { createFixtures } from "../../../../../support/data/record-fixtures.ts";
import { asDocument, asElement, fakePage } from "../support/fake-dom.ts";
import { fakeRail } from "../support/fake-rail.ts";

const fixtures = createFixtures({ seed: "b7b-edits" });

const NO_WASH: WashModules = {
  anchor: {
    resolve: () => {
      throw new Error("no page");
    }
  },
  blocks: {
    runElementsFor: () => {
      throw new Error("no page");
    }
  },
  highlight: { shared: { markChanged: () => false } }
};

function world(records: readonly Item[], answer: UndoAnswer = { reverted: true }) {
  const page = fakePage();
  const rail = fakeRail(page);
  const undone: string[] = [];
  const state = { items: [...records], undone };
  let listener: ((item: Item, event: string) => void) | null = null;
  const editing: EditingSurface = {
    onChange: (run) => {
      listener = run;
      return () => {
        listener = null;
      };
    },
    undo: (id) => {
      state.undone.push(id);
      return answer;
    }
  };
  const tab = createEditsTab({
    document: asDocument(page),
    store: { read: () => state.items },
    reviewId: "rev_edits",
    overlay: rail.rail,
    host: asElement(rail.pane),
    editing,
    washModules: NO_WASH
  });
  return { page, rail, state, tab, tell: (item: Item, event: string) => listener?.(item, event) };
}

const upserts = (calls: readonly string[]): string[] => calls.filter((call) => call.startsWith("upsert"));

test("there is one row for each hand edit and none for anything else", () => {
  const records = [fixtures.edit(), fixtures.deletion(), fixtures.formatOnly(), fixtures.comment(), fixtures.note()];
  const w = world(records);
  w.tab.mount();
  assert.equal(w.tab.rowCount(), records.filter(isHandEdit).length);
  assert.equal(w.tab.rowCount(), 3);
  assert.equal(w.rail.card(records[3]?.id ?? ""), null);
});

test("a refresh with nothing changed calls the rail for no card and writes no node", () => {
  for (const size of [100, 1000]) {
    const records = [...Array(size).keys()].map((at) => fixtures.edit({ id: "it_" + String(at) }));
    const w = world(records);
    w.tab.mount();
    w.rail.calls.length = 0;
    w.page.world.writes = 0;
    w.tab.refresh();
    assert.deepEqual(upserts(w.rail.calls), [], String(size));
    assert.equal(w.page.world.writes, 0, String(size));
  }
});

test("one changed record is the only one drawn again", () => {
  const records = [fixtures.edit({ id: "it_a" }), fixtures.edit({ id: "it_b" })];
  const w = world(records);
  w.tab.mount();
  w.rail.calls.length = 0;
  w.state.items = [records[0] ?? fixtures.edit(), { ...(records[1] ?? fixtures.edit()), state: "handled" }];
  w.tab.refresh();
  assert.deepEqual(upserts(w.rail.calls), ["upsert it_b"]);
});

test("a key draws one row without reading the others", () => {
  const records = [fixtures.edit({ id: "it_a" }), fixtures.edit({ id: "it_b" })];
  const w = world(records);
  w.tab.mount();
  w.rail.calls.length = 0;
  let reads = 0;
  Object.defineProperty(w.state, "items", {
    get: () => {
      reads += 1;
      return records;
    }
  });
  const typed = records[1] ?? fixtures.edit();
  w.tell({ ...typed, after: "new words" }, "typed");
  assert.deepEqual(upserts(w.rail.calls), ["upsert it_b"]);
  assert.equal(reads, 0);
});

test("a new day draws every row again", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-05-01T10:00:00Z").getTime() });
  const w = world([fixtures.edit()]);
  w.tab.mount();
  w.rail.calls.length = 0;
  t.mock.timers.setTime(new Date("2026-05-03T10:00:00Z").getTime());
  w.tab.refresh();
  assert.equal(upserts(w.rail.calls).length, 1);
});

test("a record that is gone loses its row, and unmount takes every row out", () => {
  const records = [fixtures.edit({ id: "it_a" }), fixtures.edit({ id: "it_b" })];
  const w = world(records);
  w.tab.mount();
  w.state.items = [records[0] ?? fixtures.edit()];
  w.tab.refresh();
  assert.equal(w.tab.rowCount(), 1);
  assert.equal(w.rail.card("it_b")?.querySelector(".lahe-edits"), null);
  const released = (): readonly string[] => w.rail.calls.filter((call) => call.startsWith("release"));
  assert.deepEqual(released(), ["release it_b active"]);
  w.tab.unmount();
  assert.deepEqual(released(), ["release it_b active"], "the cards of an unmounted tab are the rail's to take down");
  assert.equal(w.tab.rowCount(), 0);
  assert.equal(w.rail.card("it_a")?.querySelector(".lahe-edits"), null);
  w.tab.mount();
  assert.equal(w.tab.rowCount(), 1);
});

test("Undo gives up the focus, asks the editing surface, and says why it could not", () => {
  const item = fixtures.edit({ id: "it_a" });
  const w = world([item], { reverted: false, reason: "the region is gone" });
  w.tab.mount();
  const button = w.rail.card("it_a")?.querySelector("[data-lahe-act='undo']");
  assert.ok(button);
  button.focus();
  button.fire("click");
  assert.deepEqual(w.state.undone, ["it_a"]);
  assert.equal(w.page.world.active, null);
  assert.equal(w.rail.card("it_a")?.querySelector("[data-lahe-undo-failed]")?.textContent, "Could not undo this: the region is gone");
});

test("an undo with no reason says so, and the line goes at the next press", () => {
  const item = fixtures.edit({ id: "it_a" });
  let answer: UndoAnswer = { reverted: false };
  const w = world([item]);
  const tab = createEditsTab({
    document: asDocument(w.page),
    store: { read: () => [item] },
    reviewId: "rev_edits",
    overlay: w.rail.rail,
    host: asElement(w.rail.pane),
    editing: { onChange: () => () => {}, undo: () => answer },
    washModules: NO_WASH
  });
  tab.mount();
  const card = w.rail.card("it_a");
  const button = card?.querySelector("[data-lahe-act='undo']");
  const said = (): string | undefined => card?.querySelector("[data-lahe-undo-failed]")?.textContent;
  button?.fire("click");
  assert.equal(said(), "Could not undo this: no reason given");
  answer = { reverted: true };
  button?.fire("click");
  assert.equal(said(), "");
});

test("a row the undo made is drawn again once the undo has returned, and no other", () => {
  const item = fixtures.edit({ id: "it_a" });
  const other = fixtures.edit({ id: "it_b" });
  const revert = fixtures.edit({ id: "it_revert" });
  const page = fakePage();
  const rail = fakeRail(page);
  const state = { items: [item, other] };
  let listener: ((made: Item, event: string) => void) | null = null;
  const tab = createEditsTab({
    document: asDocument(page),
    store: { read: () => state.items },
    reviewId: "rev_edits",
    overlay: rail.rail,
    host: asElement(rail.pane),
    editing: {
      onChange: (run) => {
        listener = run;
        return () => {};
      },
      undo: () => {
        state.items = [item, other, revert];
        listener?.(revert, "reverted");
        rail.calls.push("queued");
        return { reverted: true };
      }
    },
    washModules: NO_WASH
  });
  tab.mount();
  rail.calls.length = 0;
  rail.card("it_a")?.querySelector("[data-lahe-act='undo']")?.fire("click");
  const after = rail.calls.slice(rail.calls.indexOf("queued") + 1);
  assert.deepEqual(upserts(after), ["upsert it_revert"]);
});

test("with Hold on, a card still saying ready is drawn again, so its chip can say held", () => {
  const w = world([fixtures.edit({ id: "it_a" }), fixtures.edit({ id: "it_b" })]);
  w.tab.mount();
  w.rail.card("it_a")?.setAttribute("data-state", "ready");
  w.rail.card("it_b")?.setAttribute("data-state", "held");
  w.rail.calls.length = 0;
  w.tab.refresh();
  assert.deepEqual(upserts(w.rail.calls), []);
  w.rail.held = true;
  w.tab.refresh();
  assert.deepEqual(upserts(w.rail.calls), ["upsert it_a"]);
});

test("rows() gives what the rows say, newest first, with the pair uncut", () => {
  const older = fixtures.edit({ id: "it_old", created_at: "2026-01-01T00:00:00.000Z" });
  const newer = fixtures.edit({ id: "it_new", created_at: "2026-02-01T00:00:00.000Z" });
  const w = world([newer, older]);
  const rows = w.tab.rows();
  assert.deepEqual(rows.map((row) => row.id), ["it_new", "it_old"]);
  assert.equal(rows[0]?.before, newer.before);
  assert.equal(rows[0].after, newer.after);
});

test("exportList hands the edits newest first to the export with the slice scope", async () => {
  const older = fixtures.edit({ id: "it_old", created_at: "2026-01-01T00:00:00.000Z" });
  const newer = fixtures.edit({ id: "it_new", created_at: "2026-02-01T00:00:00.000Z" });
  const got: { ids: readonly string[]; options: RecordsOptions | undefined }[] = [];
  configure({
    exportRecords: (records, options) => {
      got.push({ ids: records.map((item) => item.id), options });
      return Promise.resolve({ ok: true, action: "export_records", scope: "slice", text: "the list", filename: "f.txt" });
    }
  });
  const w = world([older, newer]);
  const answer = await w.tab.exportList();
  assert.deepEqual(answer, { ok: true, reason: null, text: "the list", count: 2, filename: "f.txt" });
  assert.deepEqual(got, [{ ids: ["it_new", "it_old"], options: { scope: "slice", label: "hand-edits" } }]);
  assert.equal(w.tab.lastExport(), answer);
});

test("a failed export answers ok false and never rejects", async () => {
  configure(null);
  const w = world([fixtures.edit()]);
  const answer = await w.tab.exportList();
  assert.equal(answer.ok, false);
  assert.match(answer.reason ?? "", /export/i);
  assert.equal(answer.count, 1);
  assert.equal(answer.text, null);
});

test("edits that come in during a load are drawn alone, and a comment among them is not", () => {
  const [first, second, third] = [fixtures.edit(), fixtures.edit(), fixtures.edit()];
  const w = world([first]);
  w.tab.mount();
  w.state.items = [first, second, third];
  w.rail.calls.length = 0;
  w.tab.drawNew([second, fixtures.comment()]);
  assert.deepEqual(upserts(w.rail.calls), ["upsert " + second.id]);
  assert.equal(w.tab.rowCount(), 2);
  w.tab.refresh();
  assert.equal(w.tab.rowCount(), 3);
});
