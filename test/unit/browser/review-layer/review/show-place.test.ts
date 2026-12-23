/*
 * read-when: A click on a card goes nowhere or to the wrong place, or open marks do not come back.
 * not-for: The scroll and the wash in a real browser; see test/browser/card_click_jump.spec.js.
 */

import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { createHighlights } from "../../../../../src/browser/review-layer/protection/highlight.ts";
import { repaintOpen } from "../../../../../src/browser/review-layer/review/show-place.ts";
import { STATE } from "../../../../../src/contract/record.ts";
import type { Item } from "../../../../../src/contract/record.ts";
import { createFixtures } from "../../../../support/data/record-fixtures.ts";
import { asDocument, fakePage } from "../rail/support/fake-dom.ts";

const fixtures = createFixtures({ seed: "show-place" });

function repaint(items: readonly Item[], options: { readonly broken?: string } = {}): readonly string[] {
  const calls: string[] = [];
  repaintOpen(items, {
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
