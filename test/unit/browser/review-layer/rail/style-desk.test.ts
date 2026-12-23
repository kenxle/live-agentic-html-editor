/*
 * read-when: The Document style panel names, asks for or waits on the wrong style.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { installedStylesFrom } from "../../../../../src/browser/review-layer/rail/installed-styles.ts";
import type { DocumentStyleId, StyleList } from "../../../../../src/browser/review-layer/rail/installed-styles.ts";
import type { StyleHandlers } from "../../../../../src/browser/review-layer/rail/rail-types.ts";
import { createStyleDesk } from "../../../../../src/browser/review-layer/rail/style-desk.ts";
import type { StyleDesk } from "../../../../../src/browser/review-layer/rail/style-desk.ts";
import type { PanelView } from "../../../../../src/browser/review-layer/rail/style-panel.ts";
import { HOUSE_ID, HOUSE_NAME } from "../../../../../src/browser/review-layer/rail/style-switch.ts";
import type { StyleSwitch } from "../../../../../src/browser/review-layer/rail/style-switch.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { isStyleId, isStyleName } from "../../../../../src/contract/style-rules.ts";
import type { StyleName } from "../../../../../src/contract/style-rules.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";

function idOf(value: string): DocumentStyleId {
  if (!isStyleId(value)) throw new Error("not a style id: " + value);
  return value;
}

function nameOf(value: string): StyleName {
  if (!isStyleName(value)) throw new Error("not a style name: " + value);
  return value;
}

const SAMPLE = idOf("sample");
const LISTED: StyleList = { answer: "list", styles: installedStylesFrom({ styles: [{ id: "sample", name: "Sample" }] }) };
const EMPTY: StyleList = { answer: "list", styles: [] };
const UNANSWERED: StyleList = { answer: "unanswered", styles: [] };

function world(start: { readonly previewing?: StyleName | null; readonly house?: boolean } = {}) {
  const calls: string[] = [];
  const records: Item[] = [];
  let listReads = 0;
  let answer = LISTED;
  let shown: DocumentStyleId = start.previewing === undefined ? HOUSE_ID : SAMPLE;
  let view: PanelView | null = null;
  let changed = (): void => undefined;
  let handlers: StyleHandlers = {};
  const done = { ok: false, superseded: true } as const;
  const styles: StyleSwitch = {
    usesHouseStyle: () => start.house !== false,
    documentStyle: () => HOUSE_ID,
    shown: () => shown,
    isPreviewing: () => shown !== HOUSE_ID,
    previewName: () => start.previewing ?? null,
    removed: () => null,
    preview: (id, how) => {
      calls.push("preview " + id + " " + String(how?.name));
      return Promise.resolve(done);
    },
    back: () => {
      calls.push("back");
      return Promise.resolve(done);
    },
    restore: () => ({ landed: null }),
    dropMissing: (name) => {
      calls.push("drop " + String(name));
      shown = HOUSE_ID;
    },
    dismissRemoved: () => {
      calls.push("dismiss");
    },
    onSettled: () => undefined,
    onChange: (run) => {
      changed = run;
    },
    info: () => {
      throw new Error("the desk does not report");
    },
    fetchList: () => {
      calls.push("fetch");
      return Promise.resolve(answer);
    }
  };
  const desk: StyleDesk = createStyleDesk({
    styles,
    rail: {
      setStyleAvailable: (available) => {
        calls.push("available " + String(available));
        return available;
      },
      setStyleView: (next) => {
        view = next;
        return next;
      },
      onStylePanel: (given) => {
        handlers = given;
        return () => undefined;
      }
    },
    records: () => {
      listReads += 1;
      return records;
    },
    mintNote: (words) => {
      const note = createFixtures({ seed: "desk" }).note({ state: STATE.READY, note: words });
      records.push(note);
      return note;
    }
  });
  return {
    desk,
    calls,
    records,
    view: () => view,
    listReads: () => listReads,
    handlers: () => handlers,
    preview: (id: DocumentStyleId) => {
      shown = id;
      changed();
    },
    answerWith: (next: StyleList) => {
      answer = next;
    }
  };
}

test("the list is not asked for at a start, only when the panel opens", async () => {
  const { desk, calls, handlers } = world();
  assert.deepEqual(calls, ["available true"]);
  assert.deepEqual(desk.list(), { loaded: false, styles: [] });
  await handlers().open?.();
  assert.equal(calls.includes("fetch"), true);
  assert.deepEqual(desk.list().styles.map((style) => style.name), ["Sample"]);
});

test("a preview that came back with the page is named before the list answers, and the list is asked for", () => {
  const { desk, calls, view } = world({ previewing: nameOf("Sample") });
  assert.equal(desk.nameOf(SAMPLE), "Sample");
  assert.match(view()?.status ?? "", /Previewing Sample/);
  assert.equal(calls.includes("fetch"), true);
});

test("a style nobody has named yet has no name, and the house style always has one", () => {
  const { desk } = world();
  assert.equal(desk.nameOf(SAMPLE), null);
  assert.equal(desk.nameOf(HOUSE_ID), HOUSE_NAME);
});

test("a page without the house style has no panel", () => {
  const { calls, view } = world({ house: false });
  assert.deepEqual(calls, ["available false"]);
  assert.equal(view(), null);
});

test("asking for the style on screen sends one note, and none while it waits", () => {
  const it = world();
  it.preview(SAMPLE);
  assert.match(it.desk.ask(SAMPLE)?.note ?? "", /lahe-style: sample/);
  assert.equal(it.desk.ask(SAMPLE), null, "one request at a time");
  assert.equal(it.records.length, 1);
  assert.match(it.view()?.status ?? "", /Waiting for it to add/);
});

test("a style that is not on screen is not asked for", () => {
  const { desk, records } = world();
  assert.equal(desk.ask(SAMPLE), null);
  assert.equal(records.length, 0);
});

test("a preview of a style that the list no longer has is ended, by the name it was known by", async () => {
  const it = world({ previewing: nameOf("Sample") });
  await it.desk.load();
  it.calls.length = 0;
  it.answerWith(EMPTY);
  await it.desk.load();
  assert.deepEqual(it.calls, ["fetch", "drop Sample", "available true"]);
});

test("a server that does not answer has removed no style", async () => {
  const it = world({ previewing: nameOf("Sample") });
  await it.desk.load();
  it.answerWith(UNANSWERED);
  await it.desk.load();
  assert.equal(it.calls.includes("drop Sample"), false);
  assert.equal(it.desk.list().loaded, true);
  assert.equal(it.desk.list().styles.length, 1);
});

test("with no preview, drawing the panel reads no records", () => {
  const it = world();
  it.desk.refresh();
  assert.equal(it.listReads(), 0);
});

test("a pick is handed over with the name it is known by", async () => {
  const it = world();
  await it.desk.load();
  void it.handlers().pick?.(SAMPLE);
  void it.handlers().back?.();
  void it.handlers().dismiss?.();
  assert.deepEqual(it.calls.slice(-3), ["preview sample Sample", "back", "dismiss"]);
});
