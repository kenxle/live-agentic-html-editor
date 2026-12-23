// read-when: Changing when the magnifier shows, stays or goes, or when these tests fail.
// not-for: The button on screen; see test/browser/zoom_viewer.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { createZoomButton } = require("../../src/browser/review-layer/rail/zoom-button.ts");
const { fakePage } = require("./zoom_fake_page.js");

function setup(spot) {
  const page = fakePage();
  const opened = [];
  const places = { now: spot === undefined ? { left: 10.4, top: 20.6 } : spot };
  const button = createZoomButton({
    document: page.doc,
    window: page.win,
    spot: () => places.now,
    open: (picture) => opened.push(picture)
  });
  const host = page.doc.body.appendChild(page.element("div"));
  host.attachShadow().appendChild(button.node);
  const picture = page.drawing({ left: 0, top: 0, width: 600, height: 300 });
  return { page, button, picture, opened, places, shown: () => button.node.getAttribute("data-shown") === "true" };
}

test("it is a named button with the magnifier in it", () => {
  const { button } = setup();
  assert.equal(button.node.type, "button");
  assert.equal(button.node.getAttribute("aria-label"), "Zoom: open a full-screen view");
  assert.equal(button.node.title, "Zoom: open a full-screen view");
  assert.match(button.node.innerHTML, /^<svg/);
});

test("showing puts it on the picture's spot, and no spot means no button", () => {
  const { button, picture, places, shown } = setup();
  assert.equal(button.show(picture, null), true);
  assert.equal(button.node.style.transform, "translate(10px,21px)");
  assert.equal(shown(), true);
  assert.equal(button.picture(), picture);
  places.now = null;
  assert.equal(button.show(picture, null), false);
  assert.equal(shown(), false);
  assert.equal(button.picture(), null);
});

test("it fades a while after the pointer leaves, unless the pointer or the focus is on it", () => {
  const { page, button, picture, shown } = setup();
  button.show(picture, null);
  button.leave();
  assert.equal(button.isWaitingToHide(), true);
  assert.equal(shown(), true);
  page.runTimers();
  assert.equal(shown(), false);

  button.show(picture, null);
  button.leave();
  button.node.fire("pointerenter");
  assert.equal(button.isWaitingToHide(), false);
  button.leave();
  assert.equal(button.isWaitingToHide(), false, "the pointer is on the button");
  button.node.fire("pointerleave");
  assert.equal(button.isWaitingToHide(), true);
  button.keep();
  assert.equal(button.isWaitingToHide(), false);

  button.node.focus();
  button.leave();
  page.runTimers();
  assert.equal(shown(), true, "it has the focus");
  button.node.blur();
  page.runTimers();
  assert.equal(shown(), false);
});

test("a second leave does not start the wait again", () => {
  const { page, button, picture } = setup();
  button.show(picture, null);
  button.leave();
  const [first] = page.timers.keys();
  button.leave();
  assert.deepEqual([...page.timers.keys()], [first]);
});

test("a press opens the view of its picture and does nothing else", () => {
  const { button, picture, opened } = setup();
  button.show(picture, null);
  const event = button.node.fire("click");
  assert.deepEqual(opened, [picture]);
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.stopped, true);
});

test("hiding gives up the focus", () => {
  const { button, picture, shown } = setup();
  button.show(picture, null);
  button.node.focus();
  const root = button.node.getRootNode();
  button.hide();
  assert.equal(root.activeElement, null);
  assert.equal(shown(), false);
});

test("Tab goes back to where the focus was, and Shift-Tab stops there", () => {
  const { page, button, picture } = setup();
  const link = page.doc.body.appendChild(page.element("a"));
  button.show(picture, link);
  assert.equal(button.origin(), link);
  button.node.focus();
  const back = button.node.fire("keydown", { key: "Tab", shiftKey: true });
  assert.equal(page.doc.activeElement, link);
  assert.equal(back.defaultPrevented, true);
  button.node.focus();
  const on = button.node.fire("keydown", { key: "Tab", shiftKey: false });
  assert.equal(page.doc.activeElement, link);
  assert.equal(on.defaultPrevented, false);
});

test("it follows its picture, and goes when the picture leaves no room", () => {
  const { button, picture, places, shown } = setup();
  button.show(picture, null);
  places.now = { left: 5, top: 5 };
  button.follow();
  assert.equal(button.node.style.transform, "translate(5px,5px)");
  places.now = null;
  button.follow();
  assert.equal(shown(), false);
});
