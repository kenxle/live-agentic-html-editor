// read-when: Changing panning, zooming, closing or the keys of the zoom view, or when these tests fail.
// not-for: The view on screen; see test/browser/zoom_viewer.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { createZoomView } = require("../../src/browser/review-layer/rail/zoom-view.ts");
const { fakePage } = require("./zoom_fake_page.js");

function setup() {
  const page = fakePage();
  const closes = [];
  const view = createZoomView({ document: page.doc, window: page.win, closed: () => closes.push(true) });
  const host = page.doc.body.appendChild(page.element("div"));
  host.attachShadow().appendChild(view.node);
  const copy = { node: page.element("img"), kind: "img", width: 1600, height: 1000, backdrop: "#ffffff" };
  view.open(copy);
  const key = (name, more) => {
    const event = view.node.fire("keydown", Object.assign({ key: name, shiftKey: false }, more));
    event.defaultPrevented = false;
    view.key(event);
    return event;
  };
  return { page, view, copy, closes, key };
}

const FIT = Math.min((1280 - 96) / 1600, (800 - 96) / 1000);

test("it opens fitted and focused, with the copy on its ground", () => {
  const { view, copy } = setup();
  assert.equal(view.node.hidden, false);
  assert.equal(view.node.getAttribute("role"), "dialog");
  assert.equal(view.node.getAttribute("aria-modal"), "true");
  assert.equal(view.node.getRootNode().activeElement, view.node);
  assert.equal(view.content.style.background, "#ffffff");
  assert.deepEqual(view.content.children, [copy.node]);
  assert.equal(view.shown().view.scale, FIT);
  assert.equal(view.content.style.width, 1600 * FIT + "px");
  assert.equal(view.shown().label, Math.round(FIT * 100) + "%");
});

test("the keys zoom, fit, show actual size and pan, and nothing else gets them", () => {
  const { view, key } = setup();
  const event = key("+");
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.stopped, true);
  assert.equal(view.shown().view.scale, FIT * 1.25);
  key("-");
  key("1");
  assert.deepEqual(view.shown().view, { scale: 1, x: -160, y: -100 });
  key("ArrowLeft");
  key("ArrowDown", { shiftKey: true });
  assert.deepEqual(view.shown().view, { scale: 1, x: -112, y: -292 });
  key("0");
  assert.equal(view.shown().view.scale, FIT);
  for (const name of [" ", "PageDown", "Home"]) assert.equal(key(name).defaultPrevented, true, name);
  const other = key("e");
  assert.equal(other.defaultPrevented, false);
  assert.equal(other.stopped, true, "a letter still reaches no one else");
});

test("Tab walks the five controls and wraps both ways", () => {
  const { view, key } = setup();
  const focused = () => view.node.getRootNode().activeElement;
  const order = ["out", "in", "fit", "actual", "close"].map((name) => view.controls[name]);
  for (const control of order) {
    key("Tab");
    assert.equal(focused(), control);
  }
  key("Tab");
  assert.equal(focused(), order[0]);
  key("Tab", { shiftKey: true });
  assert.equal(focused(), order[4]);
});

test("Escape and the close button close it once, and empty it", () => {
  const { view, closes, key } = setup();
  key("Escape");
  assert.equal(view.node.hidden, true);
  assert.equal(view.shown(), null);
  assert.deepEqual(view.content.children, []);
  view.close();
  assert.equal(closes.length, 1);
  const after = key("+");
  assert.equal(after.stopped, false, "a closed view takes no key");
});

test("a drag pans, and only a still press on the ground closes", () => {
  const { view, closes } = setup();
  view.content.rect = { left: 200, top: 100, width: 800, height: 500 };
  const at = (x, y) => ({ button: 0, pointerId: 7, clientX: x, clientY: y });
  view.node.fire("pointerdown", at(500, 300));
  view.node.fire("pointermove", at(520, 330));
  assert.equal(view.node.getAttribute("data-dragging"), "true");
  view.node.fire("pointerup", at(520, 330));
  assert.equal(view.node.getAttribute("data-dragging"), null);
  assert.equal(view.shown().view.x, (1280 - 1600 * FIT) / 2 + 20);
  assert.equal(closes.length, 0);

  view.node.fire("pointerdown", at(10, 700));
  view.node.fire("pointermove", at(40, 700));
  view.node.fire("pointerup", at(40, 700));
  view.node.fire("pointerdown", at(10, 700));
  view.node.fire("pointercancel", at(10, 700));
  assert.equal(closes.length, 0);
  view.node.fire("pointerdown", at(10, 700));
  view.node.fire("pointermove", at(12, 702));
  view.node.fire("pointerup", at(12, 702));
  assert.equal(closes.length, 1);
});

test("the wheel zooms toward the pointer and the page does not scroll", () => {
  const { view } = setup();
  const before = view.shown().view;
  const event = view.node.fire("wheel", { deltaY: -100, deltaMode: 0, ctrlKey: false, clientX: 400, clientY: 300 });
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.stopped, true);
  const next = view.shown().view;
  assert.ok(next.scale > before.scale);
  assert.ok(Math.abs((400 - next.x) / next.scale - (400 - before.x) / before.scale) < 1e-9);
  view.node.fire("gesturestart");
  view.node.fire("gesturechange", { scale: 2, clientX: 0, clientY: 0 });
  assert.equal(view.shown().view.scale, next.scale * 2);
});

test("a wheel turned during a drag keeps its zoom", () => {
  const { view } = setup();
  view.node.fire("pointerdown", { button: 0, pointerId: 7, clientX: 500, clientY: 300 });
  view.node.fire("wheel", { deltaY: -100, deltaMode: 0, ctrlKey: false, clientX: 500, clientY: 300 });
  const zoomed = view.shown().view.scale;
  view.node.fire("pointermove", { button: 0, pointerId: 7, clientX: 540, clientY: 300 });
  assert.equal(view.shown().view.scale, zoomed);
});

test("a click in the copy does nothing", () => {
  const { view } = setup();
  assert.equal(view.node.fire("click", { target: view.content }).defaultPrevented, true);
  assert.equal(view.node.fire("click", { target: view.controls.fit }).defaultPrevented, false);
});
