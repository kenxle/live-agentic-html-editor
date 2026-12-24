/*
 * read-when: A click on a card goes nowhere or to the wrong place, or open marks do not come back.
 * not-for: The scroll and the wash in a real browser; see test/browser/card_click_jump.spec.js.
 */

import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { createHighlights } from "../../../../../src/browser/review-layer/protection/highlight.ts";
import { clearOthers, repaintOpen } from "../../../../../src/browser/review-layer/review/show-place.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import { asDocument, fakePage } from "../rail/support/fake-dom.ts";

const fixtures = createFixtures({ seed: "show-place" });

interface How { readonly broken?: string; readonly hasTime?: () => boolean; readonly count?: (count: number) => void }

function repaint(items: readonly Item[], options: How = {}): readonly string[] {
  const calls: string[] = [];
  const count = repaintOpen(items, {
    ...(options.hasTime ? { hasTime: options.hasTime } : {}),
    document: asDocument(fakePage()),
    comments: {
      highlights: {
        ...createHighlights({ document: null }),
        ensureStylesheet: () => {
          calls.push("stylesheet");
          return null;
        }
      },
      boxFor: () => null,
      repaint: (id) => {
        if (id === options.broken) throw new Error("this one cannot be painted");
        calls.push(id);
        return true;
      }
    }
  });
  options.count?.(count);
  return calls;
}

test("open comments and notes are painted, the stylesheet first; an edit and a handled comment are not", () => {
  const open = fixtures.comment({ state: STATE.READY });
  const draft = fixtures.comment({ state: STATE.DRAFT });
  const note = fixtures.note({ state: STATE.READY });
  const items = [fixtures.edit({ state: STATE.READY }), open, fixtures.comment({ state: STATE.HANDLED }), draft, note];
  assert.deepEqual(repaint(items), ["stylesheet", open.id, draft.id, note.id]);
});

test("one mark that cannot be painted does not stop the others, and is said once", () => {
  const said = mock.method(globalThis, "queueMicrotask", () => undefined);
  const [first, second, third] = [fixtures.comment({}), fixtures.comment({}), fixtures.comment({})];
  assert.deepEqual(repaint([first, second, third], { broken: second.id }), ["stylesheet", first.id, third.id]);
  assert.equal(said.mock.callCount(), 1);
  said.mock.restore();
});

test("a painting that runs out of time says how many records it went over, and always goes over one", () => {
  const items = [fixtures.edit({}), fixtures.comment({}), fixtures.comment({}), fixtures.comment({})];
  const ids = items.map((item) => item.id);
  const told: number[] = [];
  const count = (went: number): void => {
    told.push(went);
  };
  let asked = 0;
  assert.deepEqual(repaint(items, { count, hasTime: () => (asked += 1) < 3 }), ["stylesheet", ids[1], ids[2]]);
  assert.deepEqual(repaint(items.slice(1), { count, hasTime: () => false }), ["stylesheet", ids[1]]);
  assert.deepEqual(repaint(items, { count }), ["stylesheet", ids[1], ids[2], ids[3]]);
  assert.deepEqual(told, [3, 1, 4], "an edit has no mark and counts as gone over");
});

test("the marks of records that are not here go, but not the one whose box is open", () => {
  const [here, left, writing] = [fixtures.comment({}), fixtures.comment({}), fixtures.comment({})];
  const cleared: string[] = [];
  clearOthers([here], {
    highlights: { ...createHighlights({ document: null }), paintedIds: () => [here.id, left.id, writing.id] },
    boxFor: (id) => (id === writing.id ? openBox(id) : null),
    unpaint: (id) => {
      cleared.push(id);
      return true;
    }
  });
  assert.deepEqual(cleared, [left.id]);
});

type Box = NonNullable<ReturnType<Parameters<typeof clearOthers>[1]["boxFor"]>>;

function openBox(id: string): Box {
  const box: object = { id };
  if (!isBox(box)) throw new Error("not a box");
  return box;
}

function isBox(value: object): value is Box {
  return "id" in value;
}
