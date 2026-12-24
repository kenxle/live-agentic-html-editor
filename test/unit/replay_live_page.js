// read-when: Writing a unit test that runs whole replay passes over run records, or when its page lacks a DOM write replay uses.

// The shared fake page with the writes replay makes: markup in, elements in
// and out, and a tag swapped. A page is written as markup, so a test can show
// replay the page an agent has just rebuilt.

"use strict";

const { FakeDocument, FakeElement, FakeNode } = require("./browser/review-layer/support/fake-page.ts");
const anchor = Object.assign({}, require("../../src/browser/review-layer/anchoring/anchor.ts"), require("../../src/browser/review-layer/anchoring/mint-reference.ts"), require("../../src/browser/review-layer/anchoring/describe.ts"), require("../../src/browser/review-layer/anchoring/element-readers.ts"), require("../../src/browser/review-layer/anchoring/page-tree.ts"), require("../../src/browser/review-layer/anchoring/reading-session.ts"), require("../../src/browser/review-layer/anchoring/reference.ts"));
const record = require("../../src/domain/item-revisions.ts");
const replay = require("../../src/browser/review-layer/review/replay.ts");
const { blockText } = require("../../src/domain/block-text.ts");
const { buildRunAfter } = require("../../src/domain/run-record.ts");

const PIECE = /<(\/?)([a-z][a-z0-9-]*)([^>]*)>|([^<]+)/g;
const TEXT_NODE = 3;

function decoded(text) {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, "\u00A0").replace(/&amp;/g, "&");
}

class LiveText extends FakeNode {
  constructor(text) {
    super(TEXT_NODE, text);
  }

  remove() {
    this.parentNode?.remove(this);
  }
}

class LiveElement extends FakeElement {
  addEventListener() {}

  getElementsByTagName(tag) {
    return this.querySelectorAll(tag);
  }

  get innerHTML() {
    return super.innerHTML;
  }

  set innerHTML(html) {
    this.empty();
    const open = [this];
    for (const [, close, tag, attributes, text] of html.matchAll(PIECE)) {
      if (text !== undefined) {
        open.at(-1).append(new LiveText(decoded(text)));
      } else if (close) {
        open.pop();
      } else {
        const made = this.ownerDocument.createElement(tag);
        for (const [, name, value] of attributes.matchAll(/([a-z-]+)="([^"]*)"/g)) made.setAttribute(name, value);
        open.at(-1).append(made);
        if (tag !== "br") open.push(made);
      }
    }
  }

  get textContent() {
    return super.textContent;
  }

  set textContent(text) {
    this.empty();
    if (text !== "") this.append(new LiveText(text));
  }

  empty() {
    for (const child of [...this.childNodes]) super.remove(child);
  }

  appendChild(child) {
    this.append(child);
    return child;
  }

  insertBefore(child, before) {
    if (before === null) return this.appendChild(child);
    const after = this.childNodes.slice(this.childNodes.indexOf(before)).filter((node) => node !== child);
    this.append(child, ...after);
    return child;
  }

  replaceChild(next, old) {
    this.insertBefore(next, old);
    super.remove(old);
    return old;
  }

  replaceWith(...next) {
    for (const node of next) this.parentNode.insertBefore(node, this);
    this.remove();
  }

  remove(child) {
    if (child) super.remove(child);
    else this.parentNode?.remove(this);
  }
}

class LiveDocument extends FakeDocument {
  constructor(html) {
    super();
    this.body = new LiveElement(this, "body", {});
    this.body.innerHTML = "<main>" + html + "</main>";
  }

  get main() {
    return this.body.elements[0];
  }

  createElement(tag) {
    return new LiveElement(this, tag, {});
  }

  createTextNode(text) {
    return new LiveText(text);
  }

  html() {
    return this.main.innerHTML.replace(/ data-lahe-id="[^"]*"/g, "");
  }
}

function livePage(html) {
  return new LiveDocument(html).withWindow();
}

/** The record of an edit on the block at `at`, with the reference the page gives it. */
function runRecord({ page, at = 0, anchor: after, tag = null, blocks = [], placement = "after_anchor", ...rest }) {
  const doc = livePage(page);
  const element = placement === "after_anchor" ? doc.main.elements[at] : doc.main;
  const ref = anchor.mint({ element, root: doc });
  ref.stamp = null;
  const before = placement === "after_anchor" ? element.innerHTML : "";
  const whole = buildRunAfter(after ?? before, blocks);
  return record.newItem({
    kind: "edit",
    state: "ready",
    before: buildRunAfter(before, []).after,
    before_html: before,
    after: whole.after,
    after_html: whole.after_html,
    anchor_after_html: after ?? before,
    anchor_tag_after: tag,
    new_blocks: blocks,
    placement,
    region: { ref, label: "", lost: null },
    page_origin: "http://127.0.0.1:4000",
    page_path: "/page.html",
    ...rest
  });
}

/** The record of a plain edit on the block at `at`, spelled as the editor stores it; `after` is markup. */
function editRecord({ page, at, after, kind = "edit" }) {
  const doc = livePage(page);
  const element = doc.main.elements[at];
  const ref = anchor.mint({ element, root: doc });
  ref.stamp = null;
  const isDelete = kind === "delete";
  return record.newItem({
    kind,
    state: "ready",
    before: blockText(element.innerHTML),
    before_html: element.innerHTML,
    after: isDelete ? null : blockText(after),
    after_html: isDelete ? null : after,
    region: { ref, label: "", lost: null },
    page_origin: "http://127.0.0.1:4000",
    page_path: "/page.html"
  });
}

/** What a page load forgets: which element each record was on. */
function loadAgain() {
  replay.cancelQuietPass();
  replay.runPass("manual", { root: null, document: null, items: [], cards: null, onPass: null, hasItem: () => false });
}

/** Runs passes and says what the page read after each one, and whether it wrote. */
function passes(doc, items, count) {
  const cards = { setCardBadge() {}, clearCardBadge() {}, setCardNotice() {}, attachCardNode() {}, detachCardNode() {} };
  const seen = [];
  for (let i = 0; i < count; i += 1) {
    const { results, wrote, failed } = replay.runPass("manual", {
      root: doc,
      document: doc,
      items,
      cards,
      protect: { isProtected: () => false }
    });
    doc.endTask();
    seen.push({ html: doc.html(), wrote, failed, results });
  }
  return seen;
}

module.exports = { editRecord, livePage, loadAgain, runRecord, passes };
