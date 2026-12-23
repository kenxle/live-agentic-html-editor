/*
 * read-when: Changing which card notes take typing, or when these tests fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createCardNotes } from "../../../../../src/browser/review-layer/review/card-notes.ts";
import type { CardNotes } from "../../../../../src/browser/review-layer/review/card-notes.ts";
import { FakeDocument } from "../support/fake-page.ts";

function isDocument(value: unknown): value is Document {
  return typeof value === "object" && value !== null;
}

function isElement(value: unknown): value is HTMLElement {
  return typeof value === "object" && value !== null;
}

interface Rig {
  readonly notes: CardNotes;
  readonly node: HTMLElement;
  readonly detached: string[];
  readonly focused: string[];
  readonly answered: { now: boolean };
  focus: () => void;
}

function rig(): Rig {
  const page: unknown = { createElement: () => ({ setAttribute: () => undefined, contentEditable: "plaintext-only" }) };
  assert.ok(isDocument(page));
  const fake = new FakeDocument().element("div");
  const listeners = new Set<() => void>();
  const plain: unknown = Object.assign(fake, {
    addEventListener: (type: string, run: () => void) => type === "focus" && listeners.add(run),
    removeEventListener: (type: string, run: () => void) => type === "focus" && listeners.delete(run)
  });
  assert.ok(isElement(plain));
  const detached: string[] = [];
  const focused: string[] = [];
  const answered = { now: false };
  const notes = createCardNotes({
    document: page,
    label: () => "Your comment.",
    isAnswered: () => answered.now,
    onFocus: (id) => focused.push(id),
    onDetach: (id) => {
      detached.push(id);
      if (detached.length < 5) notes.detach(id);
    }
  });
  return {
    notes,
    node: plain,
    detached,
    focused,
    answered,
    focus: () => {
      for (const run of listeners) run();
    }
  };
}

const editable = (node: HTMLElement): boolean => node.getAttribute("contenteditable") !== "false";

test("a note takes typing only while this window has its gestures", () => {
  const { notes, node } = rig();
  notes.attach("a", node);
  assert.equal(editable(node), false);
  notes.setAllowed(true);
  assert.equal(editable(node), true);
  notes.setAllowed(false);
  assert.equal(editable(node), false);
});

test("an answered comment's note stays read-only through a remount", () => {
  const { notes, node } = rig();
  notes.attach("a", node);
  notes.setAllowed(true);
  notes.setEnabled("a", false);
  notes.setAllowed(true);
  assert.equal(editable(node), false);
});

test("focus starts a session, except on an answered comment", () => {
  const { notes, node, focused, answered, focus } = rig();
  notes.attach("a", node);
  focus();
  answered.now = true;
  focus();
  assert.deepEqual(focused, ["a"]);
});

test("detaching ends the session once, even when ending it detaches the note again, and stops listening", () => {
  const { notes, node, detached, focused, focus } = rig();
  notes.attach("a", node);
  assert.equal(notes.nodeOf("a"), node);
  assert.equal(notes.detach("a"), true);
  assert.equal(notes.detach("a"), false);
  assert.equal(notes.nodeOf("a"), null);
  focus();
  assert.deepEqual([detached, focused], [["a"], []]);
});
