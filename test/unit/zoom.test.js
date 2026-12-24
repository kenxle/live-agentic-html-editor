// read-when: Changing when the zoom viewer may appear, what it measures on a pointer move, or when these tests fail.
// not-for: The viewer in a browser; see test/browser/zoom_viewer.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const zoom = Object.assign({}, require("../../src/browser/review-layer/rail/zoom.ts"), require("../../src/browser/review-layer/rail/zoom-rules.ts"));
const { createRegistry } = require("../../src/browser/review-layer/listeners.ts");
const { fakePage } = require("./zoom_fake_page.js");

function setup(options) {
  const page = fakePage();
  const state = { blocked: false, hidden: false, root: null };
  const surface = () => {
    if (!state.root || !state.root.host.isConnected) {
      const host = page.doc.body.appendChild(page.element("div", { id: "lahe-surface-root" }));
      state.root = { host, root: host.attachShadow() };
    }
    return state.root;
  };
  const registry = createRegistry();
  const viewer = zoom.createZoom(
    Object.assign(
      {
        document: page.doc,
        window: page.win,
        listeners: registry,
        highlights: { surface, pageScheme: () => "light", isHidden: () => state.hidden },
        blocked: () => state.blocked,
        railOpen: () => false
      },
      options
    )
  );
  viewer.bind();
  const svg = page.drawing({ left: 100, top: 100, width: 600, height: 300 });
  const over = (target) => page.doc.fire("pointermove", { target });
  return { page, viewer, registry, svg, over, state, button: () => viewer.info().button };
}

test("the module carries the numbers a spec reads", () => {
  assert.deepEqual([zoom.MARGIN, zoom.MIN_SCALE, zoom.MAX_SCALE], [48, 0.1, 20]);
});

test("a pointer over a drawing of 400 parts judges it once", () => {
  const { page, svg, over, button } = setup();
  const parts = Array.from({ length: 400 }, () => svg.appendChild(page.element("rect")));
  over(parts[0]);
  assert.equal(button().shown, true);
  const { styles, rects } = page.counts;
  for (const part of parts) over(part);
  assert.equal(page.counts.styles, styles, "no computed style for another part");
  assert.ok(page.counts.rects - rects <= 2, "only info's own reading of the button");
  assert.equal(button().movesSeen, 401);
});

test("a picture that has not earned the button yet is judged at the next move", () => {
  const { svg, over, button } = setup();
  svg.rect = { left: 100, top: 100, width: 30, height: 30 };
  over(svg);
  assert.equal(button().shown, false);
  svg.rect = { left: 100, top: 100, width: 600, height: 300 };
  over(svg);
  assert.equal(button().shown, true, "a drawing that grew or finished loading under the pointer");
});

test("it judges again after a scroll, and after the pointer was off the picture", () => {
  const { page, svg, over, button } = setup();
  over(svg);
  assert.equal(button().shown, true);
  const { styles } = page.counts;
  page.win.fire("scroll");
  over(svg);
  assert.ok(page.counts.styles > styles, "judged again after the scroll");
  over(page.doc.body);
  page.runTimers();
  assert.equal(button().shown, false);
  svg.rect = { left: 100, top: 100, width: 30, height: 30 };
  over(svg);
  assert.equal(button().shown, false);
});

test("no button while blocked or hidden, and one that is up goes", () => {
  const { svg, over, state, button } = setup();
  over(svg);
  state.blocked = true;
  over(svg);
  assert.equal(button().shown, false);
  state.blocked = false;
  state.hidden = true;
  over(svg);
  assert.equal(button().shown, false);
  state.hidden = false;
  over(svg);
  assert.equal(button().shown, true);
});

test("a gate that throws counts as open", () => {
  const { svg, over, button } = setup({
    blocked: () => {
      throw new Error("no");
    }
  });
  over(svg);
  assert.equal(button().shown, true);
});

test("Tab goes from the page element to the button, and closing the view gives the focus back to it", () => {
  const { page, viewer, button } = setup();
  const link = page.doc.body.appendChild(page.element("a"));
  const image = link.appendChild(
    page.element("img", { rect: { left: 100, top: 100, width: 600, height: 300 }, complete: true, naturalWidth: 600, naturalHeight: 300 })
  );
  link.focus();
  page.doc.fire("focusin", { target: link });
  assert.equal(button().shown, true);
  const tab = page.doc.fire("keydown", { key: "Tab", shiftKey: false });
  assert.equal(tab.defaultPrevented, true);
  assert.equal(button().focused, true);
  assert.equal(viewer.open(image), true);
  assert.equal(viewer.info().viewer.open, true);
  assert.equal(button().shown, false);
  assert.equal(viewer.close(), true);
  assert.equal(viewer.close(), false);
  assert.equal(button().focused, true);
});

test("a view opened from elsewhere gives the focus back to the page element that had it", () => {
  const { page, viewer, svg } = setup();
  const field = page.doc.body.appendChild(page.element("input"));
  field.focus();
  assert.equal(viewer.open(svg), true);
  assert.notEqual(page.doc.activeElement, field);
  viewer.close();
  assert.equal(page.doc.activeElement, field);
});

test("a picture out of sight when the focus arrived gets its button at a later scroll", () => {
  const { page, svg, button } = setup();
  svg.rect = { left: 100, top: 900, width: 600, height: 300 };
  svg.focus();
  page.doc.fire("focusin", { target: svg });
  assert.equal(button().shown, false);
  svg.rect = { left: 100, top: 100, width: 600, height: 300 };
  page.win.fire("scroll");
  page.win.fire("scroll");
  assert.equal(page.frames.size, 1, "once a frame");
  page.runFrames();
  assert.equal(button().shown, true);
});

test("the host is built again when the surface was thrown away", () => {
  const { viewer, svg, over, state, button } = setup();
  over(svg);
  viewer.open(svg);
  state.root.host.remove();
  assert.equal(viewer.info().viewer.open, false);
  assert.equal(button().shown, false);
  over(svg);
  assert.equal(button().shown, true);
  assert.equal(state.root.root.children.length, 1);
});

test("teardown unbinds every listener and takes the host out", () => {
  const { viewer, registry, svg, over, state } = setup();
  over(svg);
  viewer.open(svg);
  assert.equal(registry.count("overlay"), 7);
  viewer.teardown();
  assert.equal(registry.count(), 0);
  assert.deepEqual(state.root.root.children, []);
});
