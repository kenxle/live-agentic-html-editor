/*
 * read-when: Changing the words or rows of the style dropdown, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { DocumentStyleId, InstalledStyle } from "../../../../../src/browser/review-layer/rail/installed-styles.ts";
import { installedStylesFrom } from "../../../../../src/browser/review-layer/rail/installed-styles.ts";
import { WORDS, panelView } from "../../../../../src/browser/review-layer/rail/style-panel.ts";
import type { NotePart, PanelState, PanelView } from "../../../../../src/browser/review-layer/rail/style-panel.ts";
import { isStyleId, isStyleName } from "../../../../../src/contract/style-rules.ts";
import type { StyleName } from "../../../../../src/contract/style-rules.ts";

function id(value: string): DocumentStyleId {
  if (!isStyleId(value)) throw new Error("not a style id: " + value);
  return value;
}

function name(value: string): StyleName {
  if (!isStyleName(value)) throw new Error("not a style name: " + value);
  return value;
}

const HOUSE = id("international");
const SAMPLE = id("sample");
const LIST: InstalledStyle[] = installedStylesFrom({
  styles: [
    { id: "sample", name: "Sample", palette: ["#ffffff"] },
    { id: "sample-dark", name: "Sample Dark" }
  ]
});

function view(state: Partial<PanelState> = {}): PanelView {
  return panelView({
    shown: HOUSE,
    documentId: HOUSE,
    list: LIST,
    listLoaded: true,
    waiting: false,
    removed: null,
    knownNames: {},
    ...state
  });
}

const noteText = (parts: readonly NotePart[] | undefined): string =>
  (parts ?? []).map((part) => ("text" in part ? part.text : "code" in part ? part.code : part.kbd)).join("");

test("previewing: the words, the primary action and Back", () => {
  const v = view({ shown: SAMPLE });
  assert.equal(v.status, "Previewing Sample. The document uses International Style.");
  assert.deepEqual(v.indicator, { state: "preview", text: "Previewing Sample" });
  assert.equal(v.ask, "Ask the agent to use Sample");
  assert.equal(v.askId, SAMPLE);
  assert.equal(v.back, true);
  assert.equal(WORDS.BACK, "Back to the document's style");
  assert.deepEqual(v.rows.map((r) => [r.id, r.name, r.inDocument, r.checked]), [
    ["international", "International Style", true, false],
    ["sample", "Sample", false, true],
    ["sample-dark", "Sample Dark", false, false]
  ]);
  assert.deepEqual(v.notes, []);
});

test("waiting: the waiting line and no second button", () => {
  const v = view({ shown: SAMPLE, waiting: true });
  const words = "Sent to the agent. Waiting for it to add Sample to this page.";
  assert.equal(v.status, words);
  assert.deepEqual(v.indicator, { state: "waiting", text: words });
  assert.equal(v.ask, null);
  assert.equal(v.askId, null);
  assert.equal(v.back, true);
});

test("waiting to go back to International says the agent returns the page", () => {
  const v = view({ shown: HOUSE, documentId: SAMPLE, waiting: true });
  assert.equal(v.status, "Sent to the agent. Waiting for it to return this page to International Style.");
});

test("not previewing: no indicator, no ask, no back, and waiting changes nothing", () => {
  const v = view({ shown: SAMPLE, documentId: SAMPLE });
  assert.equal(v.status, "The document uses Sample.");
  assert.equal(v.indicator, null);
  assert.equal(v.ask, null);
  assert.equal(v.back, false);
  assert.deepEqual(v.rows.filter((r) => r.inDocument).map((r) => r.id), ["sample"]);
  assert.deepEqual(v.rows.filter((r) => r.checked).map((r) => r.id), ["sample"]);
  assert.deepEqual(view({ shown: SAMPLE, documentId: SAMPLE, waiting: true }), v);
});

test("nothing installed: International alone and the add line with its link", () => {
  const v = view({ list: [] });
  assert.deepEqual(v.rows.map((r) => [r.id, r.checked, r.inDocument]), [["international", true, true]]);
  assert.deepEqual(v.notes.map((parts) => parts.map((p) => ("text" in p ? p.text : "code" in p ? p.code : p.kbd)).join("")), [
    "Get more styles. Add one with lahe style add <folder>, or ask your agent to."
  ]);
  const first = v.notes[0]?.[0];
  assert.equal(first && "link" in first ? first.link : null, "https://www.stclair.ai/lahe-styles.html");
});

test("a document style that is not installed: International checked and the missing line", () => {
  const v = view({ shown: id("foo"), documentId: id("foo") });
  assert.equal(v.status, "");
  assert.deepEqual(v.rows.filter((r) => r.checked).map((r) => r.id), ["international"]);
  assert.deepEqual(v.rows.filter((r) => r.inDocument).map((r) => r.id), []);
  assert.deepEqual(v.notes.map(noteText), ["This document asks for foo, which is not installed here. Showing International Style."]);
  assert.deepEqual(v.notes[0]?.[1], { code: "foo" });
});

test("a removed style: the removed line, and the button marked until it is dismissed", () => {
  const words = "Textbook is no longer installed, so the page is back to its own style.";
  const v = view({ removed: { id: id("textbook"), name: name("Textbook") } });
  assert.deepEqual(v.notes.map(noteText), [words]);
  assert.deepEqual(v.indicator, { state: "removed", text: words });
  const unnamed = view({ list: [], removed: { id: id("textbook"), name: null } });
  assert.deepEqual(unnamed.notes[0], [
    { code: "textbook" },
    { text: " is no longer installed, so the page is back to its own style." }
  ]);
});

test("a previewed style missing from a loaded list reads as removed", () => {
  const words = "Sample is no longer installed, so the page is back to its own style.";
  const v = view({ shown: SAMPLE, list: [], knownNames: { sample: name("Sample") } });
  assert.equal(v.ask, null);
  assert.equal(v.back, false);
  assert.equal(v.status, "The document uses International Style.");
  assert.deepEqual(v.rows.filter((r) => r.checked).map((r) => r.id), ["international"]);
  assert.equal(v.rows.some((r) => r.id === SAMPLE), false);
  assert.equal(noteText(v.notes[0]), words);
  assert.deepEqual(v.indicator, { state: "removed", text: words });
});

test("before the list answers a preview is named by its stored name, or by its id with no hover line", () => {
  const named = view({ shown: SAMPLE, list: [], listLoaded: false, knownNames: { sample: name("Sample") } });
  assert.deepEqual(named.indicator, { state: "preview", text: "Previewing Sample" });
  const unnamed = view({ shown: SAMPLE, list: [], listLoaded: false });
  assert.deepEqual(unnamed.indicator, { state: "preview", text: null });
  assert.equal(unnamed.status, "Previewing sample. The document uses International Style.");
  assert.deepEqual(unnamed.rows.map((r) => [r.id, r.name, r.checked]), [
    ["international", "International Style", false],
    ["sample", "sample", true]
  ]);
  assert.deepEqual(unnamed.notes, []);
});
