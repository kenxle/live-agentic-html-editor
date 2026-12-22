/*
 * read-when: Changing what a card's label or an agent's view of a commented element is read from, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { descriptorFor, isContainerOfBlocks, NEAR_MAX, subjectFor } from "../../../../../src/browser/review-layer/anchoring/describe.ts";
import { labelFor } from "../../../../../src/browser/review-layer/anchoring/regions.ts";
import { subjectHtmlOf } from "../../../../../src/domain/subject.ts";
import { FakeDocument } from "../support/fake-page.ts";
import type { FakeElement } from "../support/fake-page.ts";

function imageRow(specs: readonly Readonly<Record<string, string>>[]): { doc: FakeDocument; images: FakeElement[] } {
  const doc = new FakeDocument();
  const images = specs.map((spec) => doc.element("img", spec));
  doc.body.append(
    doc.element("h2", {}, "1. Wordmark on its ink rectangle"),
    doc.element("div", {}, ...images.map((image) => doc.element("div", {}, image)))
  );
  return { doc, images };
}

test("the descriptor holds the author's name, id, label, name, heading, place, tag and words", () => {
  const doc = new FakeDocument();
  const p = doc.element("p", { "data-review-region": "pitch", id: "p1", "aria-label": "Pitch" }, "  The pitch.  ");
  doc.body.append(doc.element("h2", {}, "Head"), doc.element("p", {}, "first"), p);
  assert.deepEqual(descriptorFor(p, doc.body), {
    authorName: "pitch",
    id: "p1",
    ariaLabel: "Pitch",
    name: null,
    heading: "Head",
    ordinal: 2,
    tag: "p",
    text: "The pitch."
  });
  assert.equal(descriptorFor(doc.body, doc.body).ordinal, 1);
  assert.equal(descriptorFor(doc.element("p", {}, " "), doc.body).text, null);
});

test("images wrapped one each are still counted 1, 2, 3 through the heading's section", () => {
  const { doc, images } = imageRow([{ src: "a.png" }, { src: "b.png" }, { src: "c.png" }]);
  assert.deepEqual(images.map((image) => descriptorFor(image, doc.body).ordinal), [1, 2, 3]);
});

test("an image is named by its file, without folder, query or fragment, else its alt", () => {
  const { doc, images } = imageRow([{ src: "a/b/logo@2x.png?v=3#top", alt: "Badge" }, { src: "", alt: " Square  badge " }, {}]);
  assert.deepEqual(images.map((image) => descriptorFor(image, doc.body).name), ["logo@2x.png", "Square badge", null]);
});

test("an embedded image has no file name, so it is labelled by its alt, else by heading and place", () => {
  const embedded = "data:image/png;base64,AAAA/BBBB==";
  const { doc, images } = imageRow([{ src: embedded, alt: "Chart 1" }, { src: embedded }]);
  const [named, unnamed] = images;
  assert.ok(named && unnamed);
  assert.equal(descriptorFor(named, doc.body).name, "Chart 1");
  assert.equal(labelFor(descriptorFor(named, doc.body)).label, "img Chart 1");
  assert.equal(descriptorFor(unnamed, doc.body).name, null);
  assert.doesNotMatch(labelFor(descriptorFor(unnamed, doc.body)).label, /BBBB/);
});

test("an svg is named by its title", () => {
  const doc = new FakeDocument();
  const chart = doc.element("svg", {}, doc.element("title", {}, "Revenue"));
  doc.body.append(chart, doc.element("svg"), doc.element("div", {}, "x"));
  assert.equal(descriptorFor(chart, doc.body).name, "Revenue");
  assert.equal(descriptorFor(doc.body.elements[1] ?? doc.body, doc.body).name, null);
});

test("the subject carries the raw src, the alt, the opening tag and the words nearest it", () => {
  const doc = new FakeDocument();
  const image = doc.element("img", { src: "logo-square-b@2x.png", alt: "Square badge, 70% fill", width: "400" });
  doc.body.append(doc.element("figure", {}, image, doc.element("figcaption", {}, "B, 70% fill")));
  assert.deepEqual(subjectFor(image, doc.body), {
    tag: "img",
    src: "logo-square-b@2x.png",
    alt: "Square badge, 70% fill",
    html: '<img src="logo-square-b@2x.png" alt="Square badge, 70% fill" width="400">',
    near: "B, 70% fill"
  });
});

test("near is the first worded sibling after, else the nearest before, cut to its limit, else nothing", () => {
  const doc = new FakeDocument();
  const image = doc.element("img", { src: "a.png" });
  doc.body.append(
    doc.element("figure", {}, doc.element("p", {}, "far before"), doc.element("p", {}, "x".repeat(NEAR_MAX + 40)), image, doc.element("p", {}, " "))
  );
  assert.equal(subjectFor(image, doc.body).near, "x".repeat(NEAR_MAX));
  const alone = new FakeDocument();
  const only = alone.element("img", { src: "a.png" });
  alone.body.append(only);
  assert.equal(subjectFor(only, alone.body).near, null);
  assert.equal(subjectFor(alone.body, alone.body).near, null);
});

test("the opening tag leaves out Lahe's own attributes and keeps a value from breaking out", () => {
  const doc = new FakeDocument();
  const image = doc.element("img", { src: "a.png", "data-lahe": "chrome", "data-lahe-protected": "1", alt: '"><script>alert(1)</script>' });
  doc.body.append(image);
  const html = subjectFor(image, doc.body).html ?? "";
  assert.doesNotMatch(html, /data-lahe/);
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /&quot;/);
});

test("an embedded src is written as the subject's pointer, stored once and handed back whole", () => {
  const src = "data:image/png;base64," + "A".repeat(20000) + "ENDOFIMAGE";
  const doc = new FakeDocument();
  const image = doc.element("img", { src, alt: "Chart 1" });
  doc.body.append(image);
  const subject = subjectFor(image, doc.body);
  assert.equal(subject.src, src);
  assert.equal(subject.html, '<img src="lahe:subject.src" alt="Chart 1">');
  assert.equal(subjectHtmlOf(subject), '<img src="' + src + '" alt="Chart 1">');
});

test("a media element's opening tag carries its source children", () => {
  const doc = new FakeDocument();
  const video = doc.element("video", { controls: "", poster: "p.jpg" },
    doc.element("source", { src: "clip.webm", type: "video/webm" }),
    doc.element("source", { src: "clip.mp4", type: "video/mp4" }),
    doc.element("track", {})
  );
  doc.body.append(video);
  assert.equal(
    subjectFor(video, doc.body).html,
    '<video controls="" poster="p.jpg"><source src="clip.webm" type="video/webm"><source src="clip.mp4" type="video/mp4">'
  );
});

test("an svg is written whole, with local names, without scripts, foreignObject or Lahe's nodes", () => {
  const doc = new FakeDocument();
  const chart = doc.element("svg", { viewBox: "0 0 1 1" },
    doc.element("linearGradient", { id: "g" }),
    doc.element("script", {}, "go()"),
    doc.element("foreignObject", {}, "html"),
    doc.element("g", { "data-lahe": "chrome" }),
    doc.element("text", {}, "Q1 & Q2")
  );
  doc.body.append(chart);
  assert.equal(
    subjectFor(chart, doc.body).html,
    '<svg viewBox="0 0 1 1"><linearGradient id="g"></linearGradient><text>Q1 &amp; Q2</text></svg>'
  );
});

test("a container of blocks has two or more worded blocks, looking through a wrapper holding the same words", () => {
  const doc = new FakeDocument();
  const two = doc.element("div", {}, doc.element("h2", {}, "a"), doc.element("p", {}, "b"));
  const wrapped = doc.element("main", {}, doc.element("div", {}, doc.element("h2", {}, "a"), doc.element("p", {}, "b")));
  const paragraph = doc.element("p", {}, doc.element("em", {}, "a"), doc.element("em", {}, "b"));
  const one = doc.element("div", {}, doc.element("p", {}, "a"), doc.element("p", {}, " "));
  const extra = doc.element("div", {}, "loose words", doc.element("p", {}, "b"));
  assert.equal(isContainerOfBlocks(two), true);
  assert.equal(isContainerOfBlocks(wrapped), true);
  assert.equal(isContainerOfBlocks(paragraph), false);
  assert.equal(isContainerOfBlocks(one), false);
  assert.equal(isContainerOfBlocks(extra), false);
});

test("describing reads at most twelve attributes for every element of the page", () => {
  const doc = new FakeDocument();
  for (let i = 0; i < 300; i += 1) {
    doc.body.append(doc.element("section", {}, doc.element("h2", {}, "S" + String(i)), doc.element("p", {}, "words " + String(i))));
  }
  const target = doc.body.elements[250]?.elements[1];
  assert.ok(target);
  const before = doc.calls.getAttribute;
  descriptorFor(target, doc.body);
  assert.ok(doc.calls.getAttribute - before <= 12 * 900, String(doc.calls.getAttribute - before));
});
