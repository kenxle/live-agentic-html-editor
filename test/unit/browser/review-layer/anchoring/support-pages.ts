/*
 * read-when: An anchor engine test needs a page of paragraphs or an article.
 */

import assert from "node:assert/strict";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

export interface Page {
  readonly doc: FakeDocument;
  readonly blocks: readonly FakeElement[];
}

export function pageOf(texts: readonly string[], tag = "p"): Page {
  const doc = new FakeDocument();
  const blocks = texts.map((text) => doc.element(tag, {}, text));
  doc.body.append(...blocks);
  return { doc, blocks };
}

export function article(paragraphs: readonly string[]): Page {
  const doc = new FakeDocument();
  const blocks = paragraphs.map((text) => doc.element("p", { class: "para__body" }, text));
  doc.body.append(doc.element("main", {}, ...blocks.map((block) => doc.element("section", { class: "para" }, block))));
  return { doc, blocks };
}

export function at(page: Page, index: number): FakeElement {
  const found = page.blocks[index];
  assert.ok(found, "no block " + String(index));
  return found;
}
