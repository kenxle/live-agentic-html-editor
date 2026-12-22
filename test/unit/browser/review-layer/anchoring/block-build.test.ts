/*
 * read-when: Changing src/browser/review-layer/anchoring/block-build.ts, or when one of these tests fails.
 * not-for: The same builders on a real document; see test/browser/blocks_kernel.spec.js.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { swapTag, writeBlock } from "../../../../../src/browser/review-layer/anchoring/block-build.ts";

interface Made {
  readonly tag: string;
  readonly children: (Made | string)[];
  appendChild(child: Made | string): void;
}

function recorder(): {
  readonly log: string[];
  readonly doc: { createElement(tag: string): Made; createTextNode(data: string): string };
} {
  const log: string[] = [];
  const element = (tag: string): Made => ({
    tag,
    children: [],
    appendChild(child) {
      log.push("append " + tag + " " + (typeof child === "string" ? JSON.stringify(child) : child.tag));
      this.children.push(child);
    }
  });
  return {
    log,
    doc: {
      createElement(tag) {
        log.push("element " + tag);
        return element(tag);
      },
      createTextNode(data) {
        log.push("text " + data);
        return data;
      }
    }
  };
}

function shape(made: Made | string | null): unknown {
  if (made === null || typeof made === "string") return made;
  return [made.tag, ...made.children.map(shape)];
}

export function domTypesFit(doc: Document, el: HTMLElement): void {
  const built: HTMLElement | null = writeBlock("p", "x", doc);
  const swapped: HTMLElement | null = swapTag(built ?? el, "h2");
  swapTag(swapped, "p");
}

test("a block is built only from constants and text nodes, decoded", () => {
  const { log, doc } = recorder();
  const made = writeBlock("P", 'Fish &amp; <b onclick="x()">chips</b> &lt;3<br>ok<br>', doc);
  assert.deepEqual(shape(made), ["p", "Fish & ", ["strong", "chips"], " <3", ["br"], "ok"]);
  assert.deepEqual(log, [
    "element p",
    "text Fish & ",
    'append p "Fish & "',
    "element strong",
    "append p strong",
    "text chips",
    'append strong "chips"',
    "text  <3",
    'append p " <3"',
    "element br",
    "append p br",
    "text ok",
    'append p "ok"'
  ]);
});

test("a list is built from its items", () => {
  const { doc } = recorder();
  assert.deepEqual(shape(writeBlock("ul", "<li>One</li><li>Two</li>", doc)), ["ul", ["li", "One"], ["li", "Two"]]);
});

test("the two formatting resets are built, and nesting closes in order", () => {
  const { doc } = recorder();
  const made = writeBlock("p", "<em>a<not-italic>b</not-italic></em>c<not-bold>d</not-bold>", doc);
  assert.deepEqual(shape(made), ["p", ["em", "a", ["not-italic", "b"]], "c", ["not-bold", "d"]]);
});

test("a tag outside the six, or markup the cleaner refuses, builds nothing", () => {
  for (const [tag, html] of [
    ["script", "alert(1)"],
    ["div", "words"],
    ["p", "<img src=x onerror=alert(1)>"]
  ]) {
    const { log, doc } = recorder();
    assert.equal(writeBlock(tag ?? "", html ?? "", doc), null);
    assert.deepEqual(log, []);
  }
});

interface Swapped {
  readonly nodeType: number;
  readonly tagName: string;
  readonly attributes: { name: string; value: string }[];
  firstChild: string | null;
  parentNode: { replaceChild(next: Swapped, old: Swapped): void } | null;
  readonly ownerDocument: { createElement(tag: string): Swapped };
  readonly children: string[];
  setAttribute(name: string, value: string): void;
  appendChild(child: string): void;
}

function tree(): { replaced: [Swapped, Swapped][]; element(tag: string): Swapped } {
  const replaced: [Swapped, Swapped][] = [];
  function element(tag: string): Swapped {
    const made: Swapped = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      attributes: [],
      parentNode: { replaceChild: (next, old) => replaced.push([next, old]) },
      ownerDocument: { createElement: element },
      children: [],
      get firstChild() {
        return made.children[0] ?? null;
      },
      set firstChild(value) {
        throw new Error("not written: " + String(value));
      },
      setAttribute(name, value) {
        made.attributes.push({ name, value });
      },
      appendChild(child) {
        made.children.push(child);
        const from = source;
        if (from !== null && from !== made) from.children.splice(from.children.indexOf(child), 1);
      }
    };
    return made;
  }
  let source: Swapped | null = null;
  return {
    replaced,
    element(tag) {
      source = element(tag);
      return source;
    }
  };
}

test("swapTag moves every attribute and child to the new tag and takes the old one's place", () => {
  const made = tree();
  const el = made.element("p");
  el.setAttribute("data-lahe-id", "stamp1");
  el.setAttribute("id", "p2");
  el.children.push("one", "two");
  const next = swapTag(el, "H2");
  assert.ok(next !== null && next !== el);
  assert.equal(next.tagName, "H2");
  assert.deepEqual(next.attributes, [
    { name: "data-lahe-id", value: "stamp1" },
    { name: "id", value: "p2" }
  ]);
  assert.deepEqual(next.children, ["one", "two"]);
  assert.deepEqual(el.children, []);
  assert.deepEqual(made.replaced, [[next, el]]);
});

test("swapTag refuses a tag outside the six, a non-element and a detached element, changing nothing", () => {
  const made = tree();
  const el = made.element("p");
  assert.equal(swapTag(el, "script"), null);
  assert.equal(swapTag(el, "div"), null);
  assert.equal(swapTag(null, "h2"), null);
  assert.equal(swapTag({ ...el, nodeType: 3 }, "h2"), null);
  el.parentNode = null;
  assert.equal(swapTag(el, "h2"), null);
  assert.deepEqual(made.replaced, []);
});

test("swapTag hands back the element itself when it already has the tag", () => {
  const made = tree();
  const el = made.element("h3");
  assert.equal(swapTag(el, "H3"), el);
  assert.deepEqual(made.replaced, []);
});
