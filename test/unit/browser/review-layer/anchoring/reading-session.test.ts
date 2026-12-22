/*
 * read-when: Changing when a reading of the page is shared or dropped, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageReading } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import { readPage } from "../../../../../src/browser/review-layer/anchoring/page-reading.ts";
import { elementReadingOf, pageReadingOf, withPageReading } from "../../../../../src/browser/review-layer/anchoring/reading-session.ts";
import type { PageElement } from "../../../../../src/browser/review-layer/anchoring/page-element.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";
import { randomPage } from "../support/random-page.ts";

export function domTypesFit(root: Element, html: HTMLElement, doc: Document): void {
  withPageReading(doc, () => 1);
  withPageReading(root, () => 1);
  withPageReading(html, () => 1);
  pageReadingOf(root);
  elementReadingOf(html, { anyScope: true });
}

function page(watched: boolean): { doc: FakeDocument; p: FakeElement; other: FakeElement } {
  const doc = watched ? new FakeDocument().withWindow() : new FakeDocument();
  const p = doc.element("p", {}, "before");
  const other = doc.element("p", {}, "other");
  doc.body.append(doc.element("div", {}, p, other));
  return { doc, p, other };
}

test("inside a session every call with the root's scope shares one reading, and run's value is returned", () => {
  const { doc } = page(true);
  const value = withPageReading(doc, () => {
    assert.equal(pageReadingOf(doc.body), pageReadingOf(doc.body));
    assert.equal(elementReadingOf(doc.body), pageReadingOf(doc.body));
    return 7;
  });
  assert.equal(value, 7);
});

test("outside a session each call makes its own reading", () => {
  const { doc } = page(true);
  assert.notEqual(pageReadingOf(doc.body), pageReadingOf(doc.body));
  assert.notEqual(elementReadingOf(doc.body), elementReadingOf(doc.body));
});

test("a change made between two calls in the same task starts a new reading", () => {
  const changes: ((made: ReturnType<typeof page>) => void)[] = [
    (made) => { made.p.append("more"); },
    (made) => { made.p.parentNode?.remove(made.p); },
    (made) => {
      const text = made.p.childNodes[0];
      assert.ok(text);
      made.p.writeText(text, "after");
    },
    (made) => { made.p.setAttribute("class", "x"); },
    (made) => { made.p.setAttribute("data-lahe-id", "e1"); },
    (made) => { made.p.setAttribute("data-lahe", "chrome"); }
  ];
  for (const change of changes) {
    const made = page(true);
    withPageReading(made.doc, () => {
      const first = pageReadingOf(made.doc.body);
      change(made);
      const second = pageReadingOf(made.doc.body);
      assert.notEqual(second, first, change.toString());
      assert.equal(pageReadingOf(made.doc.body), second);
    });
  }
});

test("a session on an element, as a replay pass opens on body, shares one reading and sees a change", () => {
  const { doc, p } = page(true);
  withPageReading(doc.body, () => {
    const first = pageReadingOf(doc.body);
    assert.equal(pageReadingOf(doc.body), first);
    p.append("more");
    assert.notEqual(pageReadingOf(doc.body), first);
  });
});

test("a write inside a session keeps what the reading already knows of the rest of the page", () => {
  const { doc, p, other } = page(true);
  withPageReading(doc, () => {
    pageReadingOf(doc.body).words(doc.body);
    p.setText("after");
    const calls = doc.pageCalls(() => { assert.equal(pageReadingOf(doc.body).words(other), "other"); });
    assert.equal(calls, 0);
    assert.equal(pageReadingOf(doc.body).words(doc.body), "after other");
  });
});

test("Lahe's own other attributes are not a change", () => {
  const { doc, p } = page(true);
  withPageReading(doc, () => {
    const first = pageReadingOf(doc.body);
    p.setAttribute("data-lahe-protected", "1");
    p.setAttribute("data-lahe-pressed", "yes");
    assert.equal(pageReadingOf(doc.body), first);
  });
});

test("with no watcher every page call starts a new reading, and the one-element readers keep the current one", () => {
  const { doc } = page(false);
  withPageReading(doc, () => {
    const current = elementReadingOf(doc.body);
    assert.equal(elementReadingOf(doc.body), current);
    const renewed = pageReadingOf(doc.body);
    assert.notEqual(renewed, current);
    assert.equal(elementReadingOf(doc.body), renewed);
  });
  withPageReading(doc.body, () => {
    const current = elementReadingOf(doc.body);
    assert.notEqual(pageReadingOf(doc.body), current);
    withPageReading(doc.body, () => {
      assert.notEqual(elementReadingOf(doc.body), current);
    });
  });
});

test("a nested session for the same scope joins, one for another scope has its own, and the outer one comes back", () => {
  const { doc, p } = page(true);
  const inner = p.parentNode;
  assert.ok(inner);
  withPageReading(doc, () => {
    const outer = pageReadingOf(doc.body);
    withPageReading(doc, () => { assert.equal(pageReadingOf(doc.body), outer); });
    assert.notEqual(pageReadingOf(inner), outer);
    withPageReading(inner, () => {
      const nested = pageReadingOf(inner);
      assert.notEqual(nested, outer);
      assert.equal(pageReadingOf(inner), elementReadingOf(inner));
      assert.notEqual(pageReadingOf(doc.body), outer);
    });
    assert.equal(pageReadingOf(doc.body), outer);
  });
});

test("the watcher is disconnected and the session over when run returns or throws, and the throw passes through", () => {
  const { doc } = page(true);
  withPageReading(doc, () => { assert.equal(doc.watchers.size, 1); });
  assert.equal(doc.watchers.size, 0);
  assert.throws(
    () =>
      withPageReading(doc, () => {
        throw new Error("boom");
      }),
    /boom/
  );
  assert.equal(doc.watchers.size, 0);
  assert.notEqual(pageReadingOf(doc.body), pageReadingOf(doc.body));
});

test("with no root, run runs with no session", () => {
  const { doc } = page(true);
  assert.equal(withPageReading(null, () => 3), 3);
  assert.equal(withPageReading(undefined, () => pageReadingOf(doc.body) === pageReadingOf(doc.body)), false);
});

interface Answers {
  readonly words: string;
  readonly heading: string | null;
  readonly ordinal: number;
  readonly sides: readonly { before: string; after: string }[];
}

function answers(reading: PageReading, element: PageElement): Answers {
  return {
    words: reading.words(element),
    heading: reading.heading(element),
    ordinal: reading.tagOrdinal(element),
    sides: reading.rings(element).map((ring) => reading.sides(ring))
  };
}

for (const [seed, size] of [[1, 400], [2, 400], [3, 400], [5, 400], [6, 400], [8, 3000], [9, 3000], [12, 3000]] as const) {
  test("random page " + String(seed) + ": every element reads the same from a shared reading as from its own", () => {
    const doc = randomPage(seed, size, seed % 2 === 0 ? 24 : 8);
    const shared = readPage(doc.body);
    const elements = shared.elements();
    assert.ok(elements.length > size / 3, "most of the page is reached: " + String(elements.length));
    const step = size > 1000 ? 13 : 1;
    for (let i = 0; i < elements.length; i += step) {
      const element = elements[i];
      assert.ok(element);
      assert.deepEqual(answers(shared, element), answers(readPage(doc.body), element), "element " + String(i));
    }
  });
}
