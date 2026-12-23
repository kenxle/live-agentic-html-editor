/*
 * read-when: Changing the handled check on run records and on bold or italic edits, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { STATE } from "../../../../src/contract/record.ts";
import type { Item } from "../../../../src/contract/record.ts";
import { revertOf } from "../../../../src/domain/revert.ts";
import { render } from "../../../../src/server/rendering/markdown.ts";
import { readPage } from "../../../../src/server/store/page-reading.ts";
import { checkable, verdictFor } from "../../../../src/server/store/page-verdict.ts";
import { createFixtures } from "../../../support/data/record-fixtures.ts";

function verdict(html: string, item: Item, nothingWritten: boolean): boolean | null {
  return verdictFor([readPage(html)], item, nothingWritten);
}

const fx = () => createFixtures({ seed: "handledrun" });
const WRITTEN = false;
const NOTHING_WRITTEN = true;

let n = 0;
function page(source: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-hcrun-"));
  n += 1;
  const file = path.join(dir, "post" + String(n) + ".md");
  fs.writeFileSync(file, source);
  return render(file);
}

const WORKED_SOURCE = [
  "# Post",
  "",
  "What changed",
  "",
  "## What the chat window cost me zqxcanary",
  "",
  "I lost my place **every** time zqxcanary",
  "",
  "- scrolling",
  "- re-asking zqxcanary",
  ""
].join("\n");

function fixtureItem(wanted: (name: string, item: Item) => boolean): Item {
  const found = fx()
    .runFixtures()
    .find((one) => wanted(one.name, one.item));
  assert.ok(found);
  return found.item;
}

function worked(): Item {
  return fixtureItem((name) => name === "worked example");
}

test("a correct run with an h2 passes, with a section label between blocks", () => {
  const html = page(WORKED_SOURCE);
  assert.ok(html.indexOf("Section 1") !== -1, "the render has the section label");
  assert.equal(checkable(worked()), true);
  assert.equal(verdict(html, worked(), WRITTEN), true);
  assert.equal(verdict(html, worked(), NOTHING_WRITTEN), true);
});

test("a run whose second block is missing is held open, written or not", () => {
  const html = page(WORKED_SOURCE.replace("I lost my place **every** time zqxcanary\n\n", ""));
  assert.equal(verdict(html, worked(), WRITTEN), false);
  assert.equal(verdict(html, worked(), NOTHING_WRITTEN), false);
});

test("two runs answered handled, one placed: the skipped one is held open", () => {
  const f = fx();
  const placed = f.runItem({ new_blocks: [{ tag: "p", html: "The first new paragraph zqxcanary" }] });
  const skipped = f.runItem({
    before: "Another anchor",
    before_html: "Another anchor",
    anchor_after_html: "Another anchor",
    new_blocks: [{ tag: "p", html: "The second new paragraph zqxcanary" }]
  });
  const html = page("What changed\n\nThe first new paragraph zqxcanary\n\nAnother anchor\n");
  assert.equal(verdict(html, placed, WRITTEN), true);
  assert.equal(verdict(html, skipped, WRITTEN), false, "judged although the source was written");
});

test("a run whose words became raw HTML in the source is held open, though the source was written", () => {
  const item = fixtureItem((name, one) => name.includes("special") || JSON.stringify(one.new_blocks ?? null).includes("&lt;b&gt;"));
  const raw = "What changed\n\nUse <b> & *stars* _under_ `code` # not a heading 1. not a list \"straight\" 'quotes' -- dashes zqxcanary\n";
  assert.equal(verdict(page(raw), item, WRITTEN), false);
});

test("a run holding 'a < b & c', correctly escaped, passes", () => {
  const item = fx().runItem({ new_blocks: [{ tag: "p", html: "Is a &lt; b &amp; c true zqxcanary" }] });
  const html = page("What changed\n\nIs a &lt; b &amp; c true zqxcanary\n");
  assert.equal(verdict(html, item, WRITTEN), true);
});

test("straight quotes rendered curly, and -- rendered as a dash, pass", () => {
  const item = fx().runItem({ new_blocks: [{ tag: "p", html: "She said \"yes\" and 'no' -- then left zqxcanary" }] });
  const html = page("What changed\n\nShe said “yes” and ‘no’ — then left zqxcanary\n");
  assert.equal(verdict(html, item, WRITTEN), true);
});

function rewordedAnchorRun(): Item {
  return fx().runItem({
    before: "The old anchor sentence has six words",
    before_html: "The old anchor sentence has six words",
    anchor_after_html: "The new anchor sentence has six words",
    new_blocks: [{ tag: "p", html: "Then a fresh paragraph zqxcanary" }]
  });
}

test("a reworded anchor: changed on the page with the run placed, it passes", () => {
  const html = page("The new anchor sentence has six words\n\nThen a fresh paragraph zqxcanary\n");
  assert.equal(verdict(html, rewordedAnchorRun(), WRITTEN), true);
});

test("a reworded anchor: the old words left on the page, it is held open", () => {
  const html = page("The old anchor sentence has six words\n\nThen a fresh paragraph zqxcanary\n");
  assert.equal(verdict(html, rewordedAnchorRun(), WRITTEN), false);
});

test("a start_of_container run skips the anchor and passes", () => {
  const item = fixtureItem((name, one) => name !== "" && one.placement === "start_of_container");
  const lines = (item.new_blocks ?? []).map((b) => (b.tag === "h2" ? "## " : "") + b.html.replace(/<[^>]+>/g, ""));
  const html = page(lines.join("\n\n") + "\n");
  assert.equal(verdict(html, item, WRITTEN), true);
  assert.equal(verdict(html, item, NOTHING_WRITTEN), true);
});

test("a format_only bold edit where the agent wrote nothing is held open (the R14 bold-two-words case)", () => {
  const item = fx().formatOnly({
    before: "Make these two words stand out.",
    after: "Make these two words stand out.",
    before_html: "Make these two words stand out.",
    after_html: "Make these <strong>two words</strong> stand out."
  });
  assert.equal(checkable(item), true);
  const html = page("Make these two words stand out.\n");
  assert.equal(verdict(html, item, NOTHING_WRITTEN), false);
});

test("the same bold edit with the bold in the source passes", () => {
  const item = fx().formatOnly({
    before: "Make these two words stand out.",
    after: "Make these two words stand out.",
    before_html: "Make these two words stand out.",
    after_html: "Make these <strong>two words</strong> stand out."
  });
  const html = page("Make these **two words** stand out.\n");
  assert.equal(verdict(html, item, NOTHING_WRITTEN), true);
  assert.notEqual(verdict(html, item, WRITTEN), false);
});

test("a comment and a delete are still not checked", () => {
  const f = fx();
  assert.equal(checkable(f.comment()), false);
  assert.equal(checkable(f.deletion()), false);
});

function takeBack(): Item {
  const item = worked();
  item.state = STATE.HANDLED;
  return revertOf(item);
}

const TAKEN_BACK_SOURCE = ["# Post", "", "What changed", "", "Something the page already had afterwards.", ""].join("\n");

test("a take-back of placed blocks is checkable", () => {
  assert.equal(checkable(takeBack()), true);
});

test("a take-back answered handled with the blocks still on the page is held", () => {
  const html = page(WORKED_SOURCE);
  assert.equal(verdict(html, takeBack(), WRITTEN), false);
  assert.equal(verdict(html, takeBack(), NOTHING_WRITTEN), false);
});

test("a take-back that removed one block of three is held", () => {
  const partial = ["# Post", "", "What changed", "", "## What the chat window cost me zqxcanary", "", "I lost my place **every** time zqxcanary", ""].join("\n");
  assert.equal(verdict(page(partial), takeBack(), WRITTEN), false);
});

test("a take-back whose blocks are gone passes", () => {
  assert.equal(verdict(page(TAKEN_BACK_SOURCE), takeBack(), WRITTEN), true);
});

test("an ordinary take-back is still not checked", () => {
  const edit = fx().edit();
  edit.state = STATE.HANDLED;
  assert.equal(checkable(revertOf(edit)), false);
});
