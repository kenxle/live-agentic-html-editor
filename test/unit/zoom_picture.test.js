// read-when: Changing which node stands for a picture or what the zoomed copy keeps, or when these tests fail.
// not-for: The copy drawn in a browser; see test/browser/zoom_viewer.spec.js.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { copyOf, earnsButton, onlyPictureIn, pictureOf } = require("../../src/browser/review-layer/rail/zoom-picture.ts");
const { fakePage } = require("./zoom_fake_page.js");

const BIG = { left: 100, top: 100, width: 600, height: 300 };

test("a picture is an img or the outermost svg around a node, and never one of Lahe's", () => {
  const page = fakePage();
  const outer = page.drawing(BIG);
  const inner = outer.appendChild(page.element("svg"));
  const rect = inner.appendChild(page.element("rect"));
  assert.equal(pictureOf(rect), outer);
  const image = page.doc.body.appendChild(page.element("img"));
  assert.equal(pictureOf(image), image);
  assert.equal(pictureOf(page.doc.body), null);
  assert.equal(pictureOf(null), null);
  outer.setAttribute("data-lahe", "chrome");
  assert.equal(pictureOf(rect), null);
});

test("a hidden or fully clear picture earns no button, and an image that has not loaded earns none", () => {
  const page = fakePage();
  const svg = page.drawing(BIG);
  assert.equal(earnsButton(svg, page.win), true);
  svg.computed = { visibility: "hidden" };
  assert.equal(earnsButton(svg, page.win), false);
  svg.computed = { opacity: "0" };
  assert.equal(earnsButton(svg, page.win), false);
  const image = page.element("img", { rect: BIG, complete: false, naturalWidth: 1600, naturalHeight: 800 });
  assert.equal(earnsButton(image, page.win), false);
  image.complete = true;
  assert.equal(earnsButton(image, page.win), true);
});

test("the one picture inside a node, and none when there are two", () => {
  const page = fakePage();
  const link = page.doc.body.appendChild(page.element("a"));
  const icon = link.appendChild(page.element("img", { rect: { left: 0, top: 0, width: 20, height: 20 }, complete: true }));
  const svg = link.appendChild(page.drawing(BIG));
  assert.equal(onlyPictureIn(link, page.win), svg);
  assert.ok(icon);
  link.appendChild(page.drawing(BIG));
  assert.equal(onlyPictureIn(link, page.win), null);
});

test("the copy of a drawing loses every link and handler, however deep, and the original keeps them", () => {
  const page = fakePage();
  const svg = page.drawing(BIG, { width: "1200", height: "600", onload: "boom()" });
  const link = svg.appendChild(page.element("a"));
  link.setAttribute("href", "#x");
  link.setAttribute("xlink:href", "#y");
  const nested = link.appendChild(page.element("g")).appendChild(page.element("rect"));
  nested.setAttribute("onload", "boom()");
  nested.setAttribute("OnClick", "boom()");
  nested.setAttribute("fill", "red");

  const copy = copyOf(svg, page.win);
  const all = [copy.node, ...copy.node.querySelectorAll("*")];
  const names = all.flatMap((node) => node.attributes.map((attribute) => attribute.name.toLowerCase()));
  assert.deepEqual(names.filter((name) => name.startsWith("on") || name.endsWith("href")), []);
  assert.ok(names.includes("fill"));
  assert.equal(nested.getAttribute("onload"), "boom()");
  assert.equal(link.getAttribute("href"), "#x");
});

test("the copy of a drawing is laid out by its box, against a viewBox, with what it inherited", () => {
  const page = fakePage();
  const svg = page.drawing(BIG, { width: "1200", height: "600" });
  svg.computed = { color: "rgb(1, 2, 3)", fontFamily: "serif" };
  const copy = copyOf(svg, page.win);
  assert.deepEqual([copy.kind, copy.width, copy.height], ["svg", 1200, 600]);
  assert.equal(copy.node.getAttribute("viewBox"), "0 0 1200 600");
  assert.equal(copy.node.getAttribute("width"), "100%");
  assert.equal(copy.node.style.color, "rgb(1, 2, 3)");
  assert.equal(copy.node.style.fontFamily, "serif");
  assert.equal(svg.getAttribute("width"), "1200");
});

test("the copy stands on the first ground behind the picture that is half opaque, else white", () => {
  const page = fakePage();
  const svg = page.drawing(BIG);
  assert.equal(copyOf(svg, page.win).backdrop, "#ffffff");
  page.doc.body.computed = { backgroundColor: "rgb(10, 20, 30)" };
  svg.computed = { backgroundColor: "rgba(9, 9, 9, 0.4)" };
  assert.equal(copyOf(svg, page.win).backdrop, "rgb(10, 20, 30)");
});

test("an image's copy has its source at its natural size, and a picture of no size has no copy", () => {
  const page = fakePage();
  const image = page.element("img", { src: "a.png", currentSrc: "b.png", alt: "plan", naturalWidth: 1600, naturalHeight: 1000 });
  const copy = copyOf(image, page.win);
  assert.deepEqual([copy.kind, copy.node.src, copy.node.alt, copy.width, copy.height], ["img", "b.png", "plan", 1600, 1000]);
  assert.equal(copy.node.draggable, false);
  assert.notEqual(copy.node, image);
  image.naturalWidth = 0;
  assert.equal(copyOf(image, page.win), null);
});
