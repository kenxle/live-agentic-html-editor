/*
 * read-when: Changing src/server/rendering/markdown.ts or the body a page gets, or when one of these tests fails.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FILE_TITLE_ATTR, FILE_TITLE_VALUE } from "../../../../src/contract/markers.ts";
import { writeArtifact } from "../../../../src/server/rendering/artifact.ts";
import { FONT_ASSET_DIR, FONT_ASSETS, styleSheet } from "../../../../src/server/rendering/doc-style.ts";
import { createRegistry, mountPrefix } from "../../../../src/server/rendering/markdown-links.ts";
import { render, renderPage } from "../../../../src/server/rendering/markdown.ts";
import { locate } from "../../../../src/server/rendering/pandoc-install.ts";
import { reset } from "../../../../src/server/rendering/pandoc.ts";
import { TAB_ICON_LINK, withTabIcon } from "../../../../src/server/rendering/tab-icon.ts";

function tempDir(prefix: string): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

test("Markdown rendering preserves block structure, applies reading styles, and prepares Mermaid", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-markdown-render-"));
  const source = path.join(root, "SKILL.md");
  fs.writeFileSync(source, [
    "---",
    "name: example",
    "---",
    "",
    "# Workflow",
    "",
    "- Prior bullet",
    "",
    "The main agent acts as Product Manager. Your role is to ensure that the feature is fully documented, that agents can follow it, and that it works.",
    "",
    "![Diagram](assets/diagram.png)",
    "",
    "```mermaid",
    "flowchart TD",
    "  A --> B",
    "```",
    "",
    "```js",
    "const untouched = true;",
    "```",
    "",
    "[External](https://example.com)"
  ].join("\n"));

  const html = render(source);
  assert.match(html, /<ul>\s*<li>Prior bullet<\/li>\s*<\/ul>\s*<p>The main agent acts/);
  assert.doesNotMatch(html, /<li>Prior bullet[\s\S]*The main agent acts[\s\S]*<\/li>/);
  assert.match(html, /<summary>Document metadata<\/summary>/);
  assert.match(html, /src="\/\.lahe-source\/[a-f0-9]+\/assets\/diagram\.png"/);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">/,
    "a link leaving the documentation opens in a new tab");
  assert.match(html, /--ink:#1f1e1a/, "generated Markdown carries the St. Clair AI tokens");
  assert.match(html, /--purple:#46188c/, "generated Markdown carries the St. Clair AI tokens");
  assert.match(html, /max-width: ?var\(--read\)/, "the reading measure comes from the --read token");
  assert.match(html, /color-scheme: ?light/, "the document style is light only");
  assert.doesNotMatch(html, /prefers-color-scheme/, "no dark palette survives in the document style");
  assert.match(html, /@font-face/, "the vendored faces are declared");
  assert.match(html, /\.lahe-fonts\/schibsted-grotesk-variable\.woff2/);
  assert.match(html, /<pre class="mermaid">flowchart TD\n  A --&gt; B<\/pre>/);
  assert.match(html, /\.lahe-mermaid-11\.16\.1\.js/);
  assert.match(html, /mermaid\.initialize\(\{[^)]*"securityLevel":"strict"/);
  assert.match(html, /"theme":"base"/, "diagrams draw in the document palette, not Mermaid's own");
  assert.match(html, /<pre><code class="language-js">const untouched = true;<\/code><\/pre>/);
});

test("a link out of the documentation opens in a new tab; a link that stays inside it does not", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-markdown-newtab-"));
  const source = path.join(root, "DOC.md");
  fs.writeFileSync(path.join(root, "SIBLING.md"), "# Sibling\n");
  fs.writeFileSync(source, [
    "# Doc",
    "",
    "- [Outside](https://example.com/page)",
    "- [Sibling doc](SIBLING.md)",
    "- [Section](#doc)",
    "- [Email](mailto:someone@example.com)",
    "- [Protocol relative](//example.com/page)"
  ].join("\n"));

  const html = render(source);
  assert.match(html, /<a href="https:\/\/example\.com\/page" target="_blank" rel="noopener noreferrer">Outside<\/a>/,
    "an http link leaving the documentation opens in a new tab");
  assert.match(html, /<a href="[^"]*SIBLING\.md">Sibling doc<\/a>/,
    "a link to a sibling document we render stays in the same tab");
  assert.match(html, /<a href="#doc">Section<\/a>/, "an in-page anchor stays in the same tab");
  assert.match(html, /<a href="mailto:someone@example\.com">Email<\/a>/,
    "a mailto link gets no target, since it hands off to another app");
  assert.match(html, /<a href="\/\/example\.com\/page" target="_blank" rel="noopener noreferrer">Protocol relative<\/a>/,
    "a protocol-relative link is outside the documentation, so it opens in a new tab");
});

function renderSource(prefix: string, lines: readonly string[]): string {
  const root = tempDir(prefix);
  const source = path.join(root, "DOC.md");
  fs.writeFileSync(source, lines.join("\n"));
  return render(source);
}

test("a document becomes a hero and one numbered section per H2", () => {
  const html = renderSource("lahe-markdown-shape-", [
    "# Replay branches",
    "",
    "What happens when an edit cannot be replayed.",
    "",
    "## The clean path",
    "",
    "Text.",
    "",
    "## The drifted path",
    "",
    "| case | result |",
    "| --- | --- |",
    "| moved | re-anchor |",
    "",
    "- a bullet",
    "",
    "1. a step",
    "",
    "## The lost path",
    "",
    "```sh",
    "## this is a shell comment, not a heading",
    "```"
  ]);

  const hero = /<div class="hero">([\s\S]*?)<\/div>/.exec(html)?.[1];
  assert.ok(hero !== undefined, "the hero wrapper is emitted");
  assert.match(hero, /<h1 id="replay-branches">Replay branches<\/h1>/, "the first H1 is the hero title");
  assert.match(hero, /<p>What happens when an edit cannot be replayed\.<\/p>/,
    "everything up to the first H2 is the lede, and it sits in the hero");

  assert.equal((html.match(/<section class="sheet[^"]*">/g) ?? []).length, 3,
    "three H2s open three sections, and the fenced '## ' line opens none");
  assert.doesNotMatch(html, /class="sheet first"/, "no section carries the old first class; every section supplies its own top space");
  for (const n of [1, 2, 3]) {
    assert.match(html, new RegExp('<span class="n">Section ' + String(n) + "</span>"),
      "sections are numbered from 1 in document order");
  }
  assert.match(html, /<div class="sheet-head"><h2 id="the-clean-path">The clean path<\/h2>/, "the H2 is the section's head");
  assert.match(html, /<pre><code class="language-sh">## this is a shell comment/,
    "the fenced line stays code");

  assert.match(html, /<div class="scrollx"><table>/, "a table is wrapped for horizontal scroll");
  assert.match(html, /<ul>\s*<li>a bullet<\/li>/, "an unordered list is left bare");
  assert.match(html, /<ol>\s*<li>a step<\/li>/, "an ordered list is left bare");
  assert.doesNotMatch(html, /class="dot"/, "no list carries the old dot class");
  assert.doesNotMatch(html, /class="wrap/, "the hero no longer carries the old wrap class");
});

test("a section that follows the title with nothing in between still supplies its own top space", () => {
  const html = renderSource("lahe-markdown-first-", ["# Straight in", "", "## First thing", "", "Text."]);
  assert.doesNotMatch(html, /class="sheet first"/, "no section carries the old first class; every section supplies its own top space");
});

test("a heading keeps its inline markup, and a document with no H1 still gets a hero", () => {
  const withMarkup = renderSource("lahe-markdown-inline-", [
    "# Title",
    "",
    "## The `render` function and [the doc](https://example.com)"
  ]);
  assert.match(withMarkup,
    /<h2 id="the-render-function-and-the-doc">The <code>render<\/code> function and <a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">the doc<\/a><\/h2>/,
    "a code span or a link in an H2 survives into the sheet head, and still opens in a new tab");

  const noTitle = renderSource("lahe-markdown-notitle-", ["Just a paragraph.", "", "## A section", "", "Text."]);
  assert.match(noTitle, /<div class="hero">\s*<h1 data-lahe-file-title="file-name">DOC\.md<\/h1>/,
    "with no H1 the hero falls back to the title the renderer already computes");
  assert.match(noTitle, /<div class="hero">[\s\S]*<p>Just a paragraph\.<\/p>/,
    "content before the H1 goes into the lede rather than vanishing");
});

test("the document style is one bundle, and a written artifact carries its own faces", () => {
  const css = styleSheet();

  assert.doesNotMatch(css, /@import/, "no @import survives in the middle of the bundle");
  assert.match(css, /--read:68ch/, "the tokens file leads");
  assert.match(css, /ul:where\(:not\(\[class\]\), \.dot\)/, "document.css follows it");
  assert.match(css, /\.lahe-readonly-note/, "LAHE's own layer comes last");

  assert.equal((css.match(/max-width:\s*var\(--maxw\)/g) ?? []).length, 1,
    "exactly one rule sets the page column, and it is the base's");
  assert.doesNotMatch(css, /font-size:\s*16px/, "no rule in the bundle hard-codes a body size");
  assert.doesNotMatch(css, /body\s*>\s*main/, "nothing sets a second column on main");

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-markdown-fonts-"));
  const source = path.join(root, "NOTE.md");
  fs.writeFileSync(source, "# Note\n\nOne paragraph.\n");
  const artifact = writeArtifact(path.join(root, "state"), "s_fonts", source);
  const fontDir = path.join(path.dirname(artifact.target), FONT_ASSET_DIR);
  for (const name of FONT_ASSETS) {
    assert.equal(fs.existsSync(path.join(fontDir, name)), true, name + " is copied beside the artifact");
  }
});

const FILE_TITLE = FILE_TITLE_ATTR + '="' + FILE_TITLE_VALUE + '"';

function renderText(name: string, text: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-md-title-"));
  const source = path.join(root, name);
  fs.writeFileSync(source, text);
  return render(source);
}

test("an empty Markdown file marks its file-name title as chrome", () => {
  const html = renderText("notes.md", "");
  assert.ok(html.indexOf("<h1 " + FILE_TITLE + ">notes.md</h1>") !== -1);
});

test("a Markdown file with no # heading marks its file-name title", () => {
  const html = renderText("plain.md", "Just a paragraph.\n\n## A section\n\nMore.\n");
  assert.ok(html.indexOf(FILE_TITLE) !== -1);
  assert.equal(html.split(FILE_TITLE).length, 2, "only the hero title carries it");
});

test("a Markdown file with a # heading does not carry the marker", () => {
  const html = renderText("titled.md", "# A real title\n\nWords.\n");
  assert.equal(html.indexOf(FILE_TITLE_ATTR), -1);
  assert.ok(html.indexOf("<h1 id=\"a-real-title\">A real title</h1>") !== -1);
});

test("the rendered empty file matches the empty-notes fixture, ids aside", () => {
  const fixtures = path.join(import.meta.dirname, "..", "..", "..", "fixtures", "free_writing");
  const fixture = path.join(fixtures, "empty_notes.html");
  const html = renderText("empty_notes.md", fs.readFileSync(path.join(fixtures, "empty_notes.md"), "utf8"));
  if (process.env["LAHE_REGEN_FIXTURES"] === "1") {
    fs.writeFileSync(fixture, html);
    return;
  }
  const expected = fs.readFileSync(fixture, "utf8");
  const ids = (s: string): string => s.replace(/\sid="[^"]*"/g, "").trim();
  assert.equal(ids(html), ids(expected),
    "test/fixtures/free_writing/empty_notes.html is out of date. If you changed the document style " +
    "(vendor/stclair-doc-style) or the renderer on purpose, regenerate it with " +
    "LAHE_REGEN_FIXTURES=1 node --test test/unit/server/rendering/markdown.test.ts and commit the fixture.");
});

test("every Markdown heading gets the GitHub-style id an in-page link names", () => {
  const html = renderText("headings.md", [
    "# The Title",
    "",
    "Lede with [jump](#6-sub-agents-reviews-and-personas).",
    "",
    "## 6. Sub-agents, reviews, and personas",
    "",
    "### `code` & **bold** [link](https://example.com)",
    "",
    "### Repeat",
    "### Repeat",
    "### Repeat-1",
    "",
    "> ## In a quote",
    "",
    "- item",
    "",
    "  #### In a list",
    "",
    "## Ünïcode café!",
    "",
    "```md",
    "## Not a heading",
    "```"
  ].join("\n"));
  assert.deepEqual(html.match(/<h[1-6][^>]*>/g), [
    "<h1 id=\"the-title\">",
    "<h2 id=\"6-sub-agents-reviews-and-personas\">",
    "<h3 id=\"code--bold-link\">",
    "<h3 id=\"repeat\">",
    "<h3 id=\"repeat-1\">",
    "<h3 id=\"repeat-1-1\">",
    "<h2 id=\"in-a-quote\">",
    "<h4 id=\"in-a-list\">",
    "<h2 id=\"ünïcode-café\">"
  ]);
  assert.match(html, /<a href="#6-sub-agents-reviews-and-personas">jump<\/a>/, "the anchor link stays in the page");
  assert.match(html, /<div class="sheet-head"><h2 id="6-sub-agents-reviews-and-personas">6\. Sub-agents, reviews, and personas<\/h2>/,
    "a section heading keeps its sheet-head wrapper");
});

test("a heading id keeps GitHub's edge cases and stays out of the layer's ids", () => {
  const html = renderText("edges.md", [
    "## <a name=\"install\"></a> Install",
    "## Logo ![x](a.png)",
    "## Use `&amp;` literally",
    "## Caf&#233; A&nbsp;B",
    "## Lahe surface root",
    "## `lahe-highlight-styles`"
  ].join("\n"));
  assert.deepEqual(html.match(/<h2[^>]*>/g), [
    "<h2 id=\"-install\">",
    "<h2 id=\"logo-\">",
    "<h2 id=\"use-amp-literally\">",
    "<h2 id=\"café-ab\">",
    "<h2 id=\"section-lahe-surface-root\">",
    "<h2 id=\"section-lahe-highlight-styles\">"
  ]);
});

function withHome(run: (home: string) => void): void {
  const home = tempDir("lahe-links-home-");
  const previous = process.env["LAHE_HOME_DIR"];
  process.env["LAHE_HOME_DIR"] = home;
  try { run(home); }
  finally {
    if (previous === undefined) delete process.env["LAHE_HOME_DIR"];
    else process.env["LAHE_HOME_DIR"] = previous;
  }
}

function write(file: string, body: string): string {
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

    const registry = createRegistry({});
    const html = render(doc, { readOnlyNote: true, links: registry });
    assert.match(html, /Read-only rendered view of <code>[^<]*SKILL\.md<\/code><br>This document is not under review\./);
    assert.match(html, new RegExp('href="' + mountPrefix(siblingDir) + 'SKILL\\.md"'));
    assert.match(html, /href="\/\.lahe-source\/[a-f0-9]+\/references\/document-templates\.md"/);
    assert.doesNotMatch(html,
      new RegExp('href="' + mountPrefix(siblingDir) + 'SKILL\\.md"[^>]*target='),
      "a translated local link stays in the same tab"
    );
    assert.match(html, /<span class="lahe-local-link" title="local file, open it on disk: [^"]*nowhere[^"]*GONE\.md">Gone<\/span>/);
    assert.match(html, /<a href="#skill">Heading<\/a>/, "an in-page anchor stays in the same tab");
    assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">Away<\/a>/,
      "a link leaving the documentation opens in a new tab");
    assert.match(html, /<a href="mailto:someone@example\.com">Email<\/a>/,
      "a mailto link gets no target");
    assert.doesNotMatch(html, /lahe-layer\.js/, "a rendered linked document carries no library script line");

    const again = render(doc, { readOnlyNote: true, links: createRegistry({}) });
    assert.equal(again, html, "the same source renders the same bytes");
    assert.equal(
      fs.readFileSync(doc, "utf8").indexOf("../crucible/SKILL.md") !== -1,
      true,
      "the disk keeps the link its author wrote"
    );
  });
});

const BLOCK_FORMS = [
  "# Page",
  "",
  "[inline](javascript:alert(1)) [ref][bad] <javascript:alert(2)> [angle](<java\tscript:alert(3)>) [ok](https://example.com)",
  "",
  "[bad]: JAVASCRIPT:alert(4)"
].join("\n");
const PAGE_ORIGIN = "http://notes.lahe.localhost:1483";

function pandocHere(): boolean {
  const names = ["LAHE_MARKDOWN_ENGINE", "LAHE_PANDOC"] as const;
  const saved = names.map((name) => [name, process.env[name]] as const);
  for (const name of names) Reflect.deleteProperty(process.env, name);
  reset();
  try {
    return locate().path !== null;
  } finally {
    for (const [name, value] of saved) if (value !== undefined) process.env[name] = value;
    reset();
  }
}
const NEEDS_PANDOC = pandocHere() ? false : "no usable pandoc 3 here (missing, or too old), so the pandoc render cannot be checked";

function resolvedHrefs(html: string): { readonly href: string; readonly url: URL }[] {
  return [...html.matchAll(/<a\s[^>]*?href="([^"]*)"/g)].map((found) => {
    const raw = (found[1] ?? "")
      .replace(/&amp;/g, "&")
      .replace(/&#\d+;/g, (entity) => String.fromCharCode(Number(entity.slice(2, -1))));
    return { href: raw, url: new URL(raw, PAGE_ORIGIN + "/page.md") };
  });
}

for (const engine of ["marked", "pandoc"] as const) {
  test("a refused link renders as plain text in every Markdown link form (" + engine + ")", { skip: engine === "pandoc" && NEEDS_PANDOC }, () => {
    withHome((home) => {
      const doc = write(path.join(home, "notes", "page.md"), BLOCK_FORMS);
      const page = renderPage(doc, { engine, links: createRegistry({}) });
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
          assert.equal(new URL(angle[1] ?? "", PAGE_ORIGIN + "/page.md").origin, PAGE_ORIGIN, "the tab form is a path on this site, not a script");
        } else {
          assert.match(html, /<span class="lahe-blocked-link"[^>]*>angle<\/span>/);
        }
      }
      assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">ok<\/a>/);
    });
  });
}

test("a rendered Markdown document carries the same icon the module spells", () => {
  const root = tempDir("lahe-tab-icon-");
  const source = path.join(root, "note.md");
  fs.writeFileSync(source, "# A note\n\nBody.\n");
  const html = render(source);
  assert.ok(html.includes(TAB_ICON_LINK));
  assert.equal(withTabIcon(html), html);
});

test("a page says whether it has a diagram, and only a mermaid code block is one", () => {
  const root = tempDir("lahe-md-mermaid-");
  const source = path.join(root, "a.md");
  fs.writeFileSync(source, "```mermaid\nflowchart TD\n```\n");
  assert.equal(renderPage(source).mermaid, true);
  fs.writeFileSync(source, "The file is .lahe-mermaid-11.16.1.js.\n\n<pre class=\"mermaid\">raw</pre>\n");
  assert.equal(renderPage(source).mermaid, false);
});
