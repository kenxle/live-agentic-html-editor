/*
 * read-when: Changing src/server/sites/named-files.ts, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { addressesIn, filesNamed, filesUnderMounts } from "../../../../src/server/sites/named-files.ts";

const PREFIX = "/.lahe-source/ab12/";

function mount(t: TestContext): { readonly dir: string; readonly write: (name: string, text?: string) => string } {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "lahe-named-")));
  const before = process.env["LAHE_HOME_DIR"];
  process.env["LAHE_HOME_DIR"] = home;
  const dir = path.join(home, "m");
  fs.mkdirSync(dir);
  t.after(() => {
    if (before === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = before;
    fs.rmSync(home, { recursive: true, force: true });
  });
  return {
    dir,
    write: (name, text = name) => {
      const full = path.join(dir, name);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, text);
      return full;
    }
  };
}

test("links come first, entities are decoded, and a srcset names each address", () => {
  const html = '<img src="a.png"><a href=" b&amp;c.md ">x</a><img srcset="s1.png 1x, s2.png 2x"><object data=\'o.pdf\'></object>';
  assert.deepEqual(addressesIn(html, false), ["b&c.md", "a.png", "s1.png", "s2.png", "o.pdf"]);
  assert.deepEqual(addressesIn('<style>@import "i.css"; a{background:url(u.png)}</style>', true), ["i.css", "u.png"]);
});

test("only a regular, non-secret file inside its own mount is named, on the page's own origin", (t) => {
  const m = mount(t);
  const png = m.write("a.png");
  fs.mkdirSync(path.join(m.dir, "empty"));
  const outside = path.join(m.dir, "..", "o.txt");
  fs.writeFileSync(outside, "o");
  fs.symlinkSync(path.resolve(outside), path.join(m.dir, "out.txt"));
  const html = [
    "a.png",
    "out.txt",
    "../o.txt",
    "empty",
    "missing.png",
    "#x",
    "https://elsewhere.test/a.png",
    "/.lahe-source/ab12/%2e%2e/o.txt"
  ]
    .map((value) => '<img src="' + value + '">')
    .join("");
  assert.deepEqual(filesUnderMounts(html, PREFIX, { [PREFIX]: m.dir }), { files: [png], over: 0 });
});

test("a secret path is never named, though its mount holds it", (t) => {
  const m = mount(t);
  m.write("../.ssh/id_rsa");
  const home = path.dirname(m.dir);
  assert.deepEqual(filesNamed([".ssh/id_rsa"], PREFIX, { [PREFIX]: home }).files, []);
});

test("the limit keeps the links and counts the rest, and within keeps one folder", (t) => {
  const m = mount(t);
  const a = m.write("a.md");
  m.write("b.md");
  m.write("sub/c.md");
  const addresses = ["a.md", "b.md", "a.md", "sub/c.md"];
  assert.deepEqual(filesNamed(addresses, PREFIX, { [PREFIX]: m.dir }, { limit: 1 }), { files: [a], over: 2 });
  const within = { prefix: PREFIX, dir: path.join(m.dir, "sub") };
  assert.deepEqual(filesNamed(addresses, PREFIX, { [PREFIX]: m.dir }, { within }).files, [path.join(m.dir, "sub", "c.md")]);
});

test("a stylesheet is read one level deep, and only while it is small", (t) => {
  const m = mount(t);
  m.write("font.woff2");
  m.write("deep.css", "@import url(deeper.css);");
  m.write("deeper.css", "x");
  m.write("s.css", "a{src:url(font.woff2)} @import url(deep.css);");
  const names = (html: string): string[] =>
    filesUnderMounts(html, PREFIX, { [PREFIX]: m.dir }, { css: true }).files.map((file) => path.basename(file));
  assert.deepEqual(names('<link href="s.css">'), ["s.css", "font.woff2", "deep.css"]);
  m.write("s.css", "a{src:url(font.woff2)}" + " ".repeat(512 * 1024));
  assert.deepEqual(names('<link href="s.css">'), ["s.css"]);
});
