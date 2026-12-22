/*
 * read-when: A test of what a second window sees in place of a working field fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { isLocked, isTypingKey, setLocked } from "../../../../../src/browser/review-layer/rail/locked-controls.ts";
import type { LockControl } from "../../../../../src/browser/review-layer/rail/locked-controls.ts";

export function domTypesFit(field: HTMLTextAreaElement, button: HTMLButtonElement, key: KeyboardEvent): boolean[] {
  setLocked(field, true);
  setLocked(button, false);
  return [isLocked(field), isTypingKey(key)];
}

interface Fake extends LockControl {
  readonly attributes: Map<string, string>;
  writes: number;
}

function control(field: boolean, placeholder: string | null = null): Fake {
  const attributes = new Map<string, string>(placeholder === null ? [] : [["placeholder", placeholder]]);
  return {
    attributes,
    writes: 0,
    ...(field ? { value: "", readOnly: false } : { value: "" }),
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute(name, value) {
      this.writes += 1;
      attributes.set(name, value);
    },
    removeAttribute(name) {
      this.writes += 1;
      attributes.delete(name);
    }
  };
}

test("a locked field is read only and says where the review is, and unlocking puts it back", () => {
  const field = control(true, "Say something");
  setLocked(field, true);
  assert.equal(isLocked(field), true);
  assert.equal(field.readOnly, true);
  assert.equal(field.attributes.get("aria-disabled"), "true");
  assert.equal(field.attributes.get("data-lahe-locked"), "true");
  assert.equal(field.attributes.get("placeholder"), "Open in another window");
  assert.equal(
    field.attributes.get("title"),
    "This review is open in another window. Press “Review here instead” in the panel above to work here."
  );
  const writes = field.writes;
  setLocked(field, true);
  assert.equal(field.writes, writes, "locking twice writes nothing");

  setLocked(field, false);
  assert.equal(isLocked(field), false);
  assert.equal(field.readOnly, false);
  assert.deepEqual([...field.attributes], [["placeholder", "Say something"]]);
  const after = field.writes;
  setLocked(field, false);
  assert.equal(field.writes, after);
});

test("a caller that says nothing rather than false leaves an unlocked field alone", () => {
  const field = control(true, "Add another message");
  Reflect.apply(setLocked, undefined, [field, undefined]);
  assert.equal(field.writes, 0);
  assert.equal(field.attributes.get("placeholder"), "Add another message");
});

test("a locked button gets no title and no placeholder", () => {
  const button = control(false);
  setLocked(button, true);
  assert.deepEqual([...button.attributes.keys()].sort(), ["aria-disabled", "data-lahe-locked"]);
  setLocked(button, false);
  assert.deepEqual([...button.attributes], []);
});

test("nothing given, nothing done", () => {
  setLocked(null, true);
  setLocked(undefined, false);
  assert.equal(isLocked(null), false);
  assert.equal(isLocked(undefined), false);
});

test("a typing key is a character, Enter, Backspace or Delete, with no Command, Control or Option", () => {
  const key = (name: string, held: "metaKey" | "ctrlKey" | "altKey" | null = null): boolean =>
    isTypingKey({ key: name, metaKey: held === "metaKey", ctrlKey: held === "ctrlKey", altKey: held === "altKey" });
  for (const name of ["a", " ", "?", "Enter", "Backspace", "Delete"]) assert.equal(key(name), true, name);
  for (const name of ["Tab", "Escape", "ArrowDown", "Shift"]) assert.equal(key(name), false, name);
  for (const held of ["metaKey", "ctrlKey", "altKey"] as const) assert.equal(key("a", held), false, held);
});
