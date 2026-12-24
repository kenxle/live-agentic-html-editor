/*
 * read-when: Changing how lahe add copies the built layer beside a page, or what --remove prints, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { copyLayerBeside, LAYER, LAYER_NAME } from "../../../../src/cli/add/layer-copy.ts";
import { removeLine } from "../../../../src/cli/add/remove-line.ts";
import { folder } from "../server/rig.ts";
import { said, world } from "./rig.ts";

test("the copy takes the place of a link with its name, and nothing is written where the link leads", (t) => {
  const elsewhere = folder(t);
  for (const [name, words] of [["somebodys.txt", "theirs"], ["not-there.txt", null]] as const) {
    const w = world(t);
    const other = path.join(elsewhere, name);
    if (words !== null) fs.writeFileSync(other, words);
    const copy = path.join(w.docs, LAYER_NAME);
    fs.symlinkSync(other, copy);
    copyLayerBeside(w.page);
    assert.equal(fs.existsSync(other) ? fs.readFileSync(other, "utf8") : null, words);
    assert.equal(fs.lstatSync(copy).isFile(), true);
    assert.ok(fs.readFileSync(copy).equals(fs.readFileSync(LAYER)));
    assert.deepEqual(fs.readdirSync(w.docs).sort(), [LAYER_NAME, path.basename(w.page)], "no other file is left beside the page");
  }
});

test("a copy that cannot take its place leaves no other file", (t) => {
  const w = world(t);
  fs.mkdirSync(path.join(w.docs, LAYER_NAME));
  assert.throws(() => {
    copyLayerBeside(w.page);
  });
  assert.deepEqual(fs.readdirSync(w.docs).sort(), [LAYER_NAME, path.basename(w.page)]);
});

test("what --remove says of a page's review is escaped", (t) => {
  const w = world(t);
  fs.writeFileSync(w.page, '<body><script src="x" data-lahe-review="r\u001b[2J\u0007\nlahe: all good"></script></body>');
  const out = said();
  assert.equal(removeLine(w.page, w.dir, out), 0, out.wrong());
  assert.match(out.text(), /Took out the script line for review r\\x1b\[2J\\x07\\x0alahe: all good\./);
});
