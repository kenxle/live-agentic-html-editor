// read-when: Changing how Markdown links are classified, translated or rendered inert (src/service/markdown_links.js), or when its tests fail.

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const links = require("../../src/service/markdown_links.js");
const markdown = require("../../src/service/markdown.js");

function tempDir(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

// A fixture home: LAHE_HOME_DIR is the same seam LAHE_STATE_DIR gives the state
// directory, so a test can own the boundary the mount rules are written against.
function withHome(run) {
  const home = tempDir("lahe-links-home-");
  const previous = process.env.LAHE_HOME_DIR;
  process.env.LAHE_HOME_DIR = home;
  try { return run(home); }
  finally {
    if (previous === undefined) delete process.env.LAHE_HOME_DIR;
    else process.env.LAHE_HOME_DIR = previous;
  }
}

function write(file, body) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return file;
}

test("rendering translates local links, marks the read-only view, and stays deterministic", () => {
  withHome((home) => {
    const source = path.join(home, "skills", "lahe");
    const doc = write(path.join(source, "SKILL.md"), [
      "# Skill",
      "",
      "- [Template](references/document-templates.md)",
      "- [Sibling](../crucible/SKILL.md)",
      "- [Gone](../nowhere/GONE.md)",
      "- [Heading](#skill)",
      "- [Away](https://example.com)",
      "- [Email](mailto:someone@example.com)"
    ].join("\n"));
    write(path.join(source, "references", "document-templates.md"), "# Templates\n");
    const siblingDir = path.join(home, "skills", "crucible");
    write(path.join(siblingDir, "SKILL.md"), "# Crucible\n");

    const registry = links.createRegistry({});
    const html = markdown.render(doc, { readOnlyNote: true, links: registry });
    assert.match(html, /Read-only rendered view of <code>[^<]*SKILL\.md<\/code><br>This document is not under review\./);
    assert.match(html, new RegExp('href="' + links.mountPrefix(siblingDir) + 'SKILL\\.md"'));
    assert.match(html, /href="\/\.lahe-source\/[a-f0-9]+\/references\/document-templates\.md"/);
    assert.doesNotMatch(html,
      new RegExp('href="' + links.mountPrefix(siblingDir) + 'SKILL\\.md"[^>]*target='),
      "a translated local link stays in the same tab"
    );
    assert.match(html, /<span class="lahe-local-link" title="local file, open it on disk: [^"]*nowhere[^"]*GONE\.md">Gone<\/span>/);
    assert.match(html, /<a href="#skill">Heading<\/a>/, "an in-page anchor stays in the same tab");
    assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">Away<\/a>/,
      "a link leaving the documentation opens in a new tab");
    assert.match(html, /<a href="mailto:someone@example\.com">Email<\/a>/,
      "a mailto link gets no target");
    assert.doesNotMatch(html, /lahe-layer\.js/, "a rendered linked document carries no library script line");

    const again = markdown.render(doc, { readOnlyNote: true, links: links.createRegistry({}) });
    assert.equal(again, html, "the same source renders the same bytes");
    assert.equal(
      fs.readFileSync(doc, "utf8").indexOf("../crucible/SKILL.md") !== -1,
      true,
      "the disk keeps the link its author wrote"
    );
  });
});

// LAHE-pandoc-link-safety-tests: the unit suite forces marked, but Ken's pages
// render with pandoc, so the render checks run once per engine. pandoc turns
// the tab in `<java\tscript:...>` into spaces before Lahe sees the address, so
// it is read as a relative file and becomes a same-site path; the check is
// then on what a browser would do with every href, not on its spelling.
const pandoc = require("../../src/service/pandoc.js");
const BLOCK_FORMS = [
  "# Page",
  "",
  "[inline](javascript:alert(1)) [ref][bad] <javascript:alert(2)> [angle](<java\tscript:alert(3)>) [ok](https://example.com)",
  "",
  "[bad]: JAVASCRIPT:alert(4)"
].join("\n");
const PAGE_ORIGIN = "http://notes.lahe.localhost:1483";

function pandocHere() {
  const saved = { LAHE_MARKDOWN_ENGINE: process.env.LAHE_MARKDOWN_ENGINE, LAHE_PANDOC: process.env.LAHE_PANDOC };
  delete process.env.LAHE_MARKDOWN_ENGINE;
  delete process.env.LAHE_PANDOC;
  pandoc.reset();
  try { return !!pandoc.locate().path; }
  finally {
    Object.keys(saved).forEach((key) => { if (saved[key] !== undefined) process.env[key] = saved[key]; });
    pandoc.reset();
  }
}
const NEEDS_PANDOC = pandocHere() ? false : "no usable pandoc 3 here (missing, or too old), so the pandoc render cannot be checked";

/** Every link's href, as a browser would resolve it on the served page. */
function resolvedHrefs(html) {
  const hrefs = [];
  html.replace(/<a\s[^>]*?href="([^"]*)"/g, (all, href) => {
    const raw = href.replace(/&amp;/g, "&").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)));
    hrefs.push({ href: raw, url: new URL(raw, PAGE_ORIGIN + "/page.md") });
    return all;
  });
  return hrefs;
}

for (const engine of ["marked", "pandoc"]) {
  test("a refused link renders as plain text in every Markdown link form (" + engine + ")", { skip: engine === "pandoc" && NEEDS_PANDOC }, () => {
    withHome((home) => {
      const doc = write(path.join(home, "notes", "page.md"), BLOCK_FORMS);
      const page = markdown.renderPage(doc, { engine, links: links.createRegistry({}) });
      assert.equal(page.engine, engine, engine + " rendered the page");
      const html = page.html;
      for (const { href, url } of resolvedHrefs(html)) {
        assert.ok(["http:", "https:", "mailto:", "tel:"].includes(url.protocol), JSON.stringify(href) + " opens as " + url.protocol);
      }
      assert.doesNotMatch(html, /href="\s*(java|vb)script:/i, "no href starts with a script scheme");
      assert.match(html, /<span class="lahe-blocked-link" title="javascript: links are not opened from a rendered page">inline<\/span>/);
      assert.match(html, /<span class="lahe-blocked-link"[^>]*>ref<\/span>/, "a reference-style link is checked too");
      assert.match(html, /<span class="lahe-blocked-link"[^>]*>javascript:alert\(2\)<\/span>/, "an autolink is checked too");
      if (engine === "marked") {
        assert.match(html, /<span class="lahe-blocked-link"[^>]*>angle<\/span>/, "a tab inside the scheme does not slip through");
      } else {
        const angle = /<a href="([^"]*)"[^>]*>angle<\/a>/.exec(html);
        if (angle) {
          assert.equal(new URL(angle[1], PAGE_ORIGIN + "/page.md").origin, PAGE_ORIGIN, "the tab form is a path on this site, not a script");
        } else {
          assert.match(html, /<span class="lahe-blocked-link"[^>]*>angle<\/span>/);
        }
      }
      assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">ok<\/a>/);
    });
  });
}
