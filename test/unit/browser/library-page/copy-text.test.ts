/*
 * read-when: Changing src/browser/library-page/copy-text.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { copyText } from "../../../../src/browser/library-page/copy-text.ts";
import type { CopyField, CopyPlace } from "../../../../src/browser/library-page/copy-text.ts";

interface FakeField extends CopyField {
  readonly attributes: Map<string, string>;
}

interface FakeDocument {
  readonly log: string[];
  readonly fields: FakeField[];
  readonly made: FakeField[];
  readonly document: NonNullable<CopyPlace<FakeField>["document"]>;
}

interface Options {
  readonly result?: boolean;
  readonly throws?: boolean;
}

function fakeDocument(options: Options = {}): FakeDocument {
  const log: string[] = [];
  const fields: FakeField[] = [];
  const made: FakeField[] = [];
  return {
    log,
    fields,
    made,
    document: {
      body: {
        appendChild(field: FakeField) {
          fields.push(field);
          log.push("append");
        }
      },
      activeElement: {
        focus: () => {
          log.push("refocus");
        }
      },
      createElement(tag: "textarea") {
        assert.equal(tag, "textarea");
        const attributes = new Map<string, string>();
        const field: FakeField = {
          attributes,
          value: "",
          style: { position: "", top: "", left: "", opacity: "" },
          setAttribute: (name, value) => {
            attributes.set(name, value);
          },
          focus: () => {
            log.push("focus");
          },
          select: () => {
            log.push("select");
          },
          setSelectionRange: (from, to) => {
            log.push("range " + String(from) + "-" + String(to));
          },
          remove: () => {
            fields.splice(fields.indexOf(field), 1);
            log.push("remove");
          }
        };
        made.push(field);
        return field;
      },
      execCommand(name: string) {
        log.push("exec " + name + " of " + JSON.stringify(fields.map((f) => f.value)));
        if (options.throws === true) throw new Error("not allowed");
        return options.result ?? true;
      }
    }
  };
}

const ran = (fake: FakeDocument): boolean => fake.log.some((line) => line.startsWith("exec copy"));

export function domTypesFit(document: Document, navigator: Navigator): Promise<boolean> {
  return copyText<HTMLTextAreaElement>("", { clipboard: navigator.clipboard, document });
}

test("with the clipboard API, the text goes through it in the same turn and no field is made", async () => {
  const written: string[] = [];
  const fake = fakeDocument();
  const clipboard = {
    writeText: (text: string): Promise<void> => {
      written.push(text);
      return Promise.resolve();
    }
  };
  const pending = copyText("hello", { clipboard, document: fake.document });
  assert.deepEqual(written, ["hello"]);
  assert.equal(await pending, true);
  assert.deepEqual(fake.log, []);
});

test("without the clipboard API, the text is copied through a hidden field, and the field is gone after", async () => {
  const fake = fakeDocument();
  const pending = copyText("the hand-off message", { clipboard: undefined, document: fake.document });
  assert.ok(ran(fake), "the copy command ran before any await");
  assert.equal(await pending, true);
  assert.deepEqual(fake.log, ["append", "focus", "select", "range 0-20", 'exec copy of ["the hand-off message"]', "remove", "refocus"]);
  assert.equal(fake.fields.length, 0);
});

test("the hidden field is out of the way: read-only, off screen, not announced, not a tab stop", async () => {
  const fake = fakeDocument();
  await copyText("x", { clipboard: undefined, document: fake.document });
  const [field] = fake.made;
  assert.equal(field?.attributes.get("readonly"), "");
  assert.equal(field.attributes.get("aria-hidden"), "true");
  assert.equal(field.attributes.get("tabindex"), "-1");
  assert.equal(field.style.position, "fixed");
  assert.equal(field.style.left, "-9999px");
  assert.equal(field.style.opacity, "0");
});

test("when the API refuses or throws at once, the field still tries", async () => {
  for (const writeText of [
    (): Promise<void> => Promise.reject(new Error("denied")),
    (): Promise<void> => {
      throw new Error("no");
    }
  ]) {
    const fake = fakeDocument();
    assert.equal(await copyText("again", { clipboard: { writeText }, document: fake.document }), true);
    assert.ok(ran(fake));
  }
});

test("when the copy command says no or throws, the answer is false and the field is still removed", async () => {
  for (const options of [{ result: false }, { throws: true }]) {
    const fake = fakeDocument(options);
    assert.equal(await copyText("nope", { clipboard: undefined, document: fake.document }), false, JSON.stringify(options));
    assert.equal(fake.fields.length, 0);
  }
});

test("with no document and no API there is nothing to copy with, and the answer is false", async () => {
  assert.equal(await copyText("x", { clipboard: undefined, document: null }), false);
});

test("with no body or no copy command the answer is false", async () => {
  const fake = fakeDocument();
  assert.equal(await copyText("x", { clipboard: undefined, document: { ...fake.document, body: null } }), false);
});
