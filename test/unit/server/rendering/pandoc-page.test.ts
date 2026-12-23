/*
 * read-when: Changing Markdown rendering through pandoc, its house components or the fallback to marked, or when these tests fail or skip.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { FILE_TITLE_ATTR, FILE_TITLE_VALUE, RENDER_NOTE_NAME } from "../../../../src/contract/markers.ts";
import { writeArtifact } from "../../../../src/server/rendering/artifact.ts";
import { styleSheet } from "../../../../src/server/rendering/doc-style.ts";
import { hasFencedDiv, renderPage } from "../../../../src/server/rendering/markdown.ts";
import type { PageOptions, RenderedPage } from "../../../../src/server/rendering/markdown.ts";
import { locate } from "../../../../src/server/rendering/pandoc-install.ts";
import { engineKey, reset } from "../../../../src/server/rendering/pandoc.ts";

function setEnv(name: string, value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, name);
  else process.env[name] = value;
}

function withEnv<T>(values: Readonly<Record<string, string | undefined>>, fn: () => T): T {
  const saved = Object.keys(values).map((name) => [name, process.env[name]] as const);
  for (const [name, value] of Object.entries(values)) setEnv(name, value);
  reset();
  try {
    return fn();
  } finally {
    for (const [name, value] of saved) setEnv(name, value);
    reset();
  }
}

const HAVE_PANDOC = withEnv({ LAHE_MARKDOWN_ENGINE: undefined, LAHE_PANDOC: undefined }, () => !!locate().path);
const NEEDS_PANDOC = HAVE_PANDOC ? false : "pandoc 3 is not installed here, so the pandoc render cannot be checked";

function folder(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lahe-pandoc-render-"));
}

function renderWith(text: string, options?: PageOptions | null, name?: string): RenderedPage {
  const root = folder();
  const source = path.join(root, name || "doc.md");
  fs.writeFileSync(source, text);
  return renderPage(source, { engine: "pandoc", ...options });
}

function bodyOf(html: string): string {
  return html.slice(html.indexOf("<main"), html.indexOf("</main>"));
}

function pandocBody(text: string, name?: string): string {
  const page = renderWith(text, null, name);
  assert.equal(page.engine, "pandoc", "pandoc rendered the page");
  return bodyOf(page.html);
}

function literalFenceLines(html: string): string[] {
  const text = bodyOf(html).replace(/<pre[\s\S]*?<\/pre>/g, "").replace(/<[^>]+>/g, "");
  return text.split("\n").filter((line) => /^\s*:{3,}/.test(line));
}

function failingPandoc(): string {
  const script = path.join(folder(), "pandoc");
  fs.writeFileSync(script, [
    "#!/bin/sh",
    "case \"$1\" in",
    "  --version) echo 'pandoc 3.9.0.2'; exit 0 ;;",
    "  --list-extensions=gfm) printf '%s\\n' +fenced_divs +gfm_auto_identifiers +yaml_metadata_block +tex_math_dollars +tex_math_gfm; exit 0 ;;",
    "esac",
    "echo boom >&2; exit 3"
  ].join("\n") + "\n");
  fs.chmodSync(script, 0o755);
  return script;
}

const POSIX = process.platform === "win32" ? "the stand-in pandoc is a shell script" : false;

test("a page whose pandoc fails still renders, with marked", { skip: POSIX }, () => {
  withEnv({ LAHE_MARKDOWN_ENGINE: undefined, LAHE_PANDOC: failingPandoc() }, () => {
    const page = renderWith("# T\n\n::: callout-req\nR1\n:::\n", { engine: undefined });
    assert.equal(page.engine, "marked");
    assert.match(page.note ?? "", /could not render/);
    assert.match(page.html, /<h1 id="t">T<\/h1>/);
  });
});

test("the page cache key changes when pandoc goes from missing to found", { skip: NEEDS_PANDOC }, () => {
  const missing = withEnv({ LAHE_MARKDOWN_ENGINE: undefined, LAHE_PANDOC: "none" }, () => engineKey());
  const found = withEnv({ LAHE_MARKDOWN_ENGINE: undefined, LAHE_PANDOC: undefined }, () => engineKey());
  assert.notEqual(missing, found);
  assert.match(found, /^pandoc:/);
});

test("a requirement run is one eyebrow label over every item, ids kept as anchors", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody("# T\n\n::: callout-req\n**R1.** One\n:::\n\n::: {.callout-req #r2}\n**R2.** Two\n:::\n");
  assert.equal(body.split('<p class="eyebrow">Requirement</p>').length, 2, "one label for the run");
  assert.match(body, /<p class="eyebrow">Requirement<\/p>\n<p><strong>R1\.<\/strong> One<\/p>\n<span id="r2"><\/span>\n<p><strong>R2\.<\/strong> Two<\/p>/);
  assert.doesNotMatch(body, /callout-req/);
});

test("a heading or paragraph between two callouts ends the run", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody("::: callout-req\nOne\n:::\n\nBetween.\n\n::: callout-req\nTwo\n:::\n");
  assert.equal(body.split('<p class="eyebrow">Requirement</p>').length, 3);
});

test("non-goals are an eyebrow and plain content, even when they open with a heading", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody("::: callout-nongoal\n### Out\n- Not this\n:::\n");
  assert.match(body, /<p class="eyebrow">Non-goals<\/p>\n<h3 id="out">Out<\/h3>\n<ul>\n<li>Not this<\/li>\n<\/ul>/);
  assert.doesNotMatch(body, /<section class="callout/);
});

test("each insight kind gets its panel and label; an author's label wins", { skip: NEEDS_PANDOC }, () => {
  const cases = [
    ["callout-metric", '<div class="insight callout-metric" data-label="Metrics">'],
    ["callout-suggest", '<div class="insight callout-suggest" data-label="Suggestion">'],
    ["callout-question", '<div class="insight insight--caveat callout-question" data-label="Open question">'],
    ["callout-flag", '<div class="insight insight--caveat callout-flag" data-label="Red flag">'],
    ["callout-warn", '<div class="insight insight--caveat callout-warn">'],
    ["callout-note", '<div class="insight callout-note" data-label="Note">'],
    ["callout", '<div class="insight">']
  ] as const;
  cases.forEach(([kind, open]) => {
    const body = pandocBody("::: " + kind + "\nText.\n:::\n");
    assert.ok(body.indexOf(open + "\n<p>Text.</p>\n</div>") !== -1, kind + " -> " + open + "\n" + body);
  });
  const labelled = pandocBody('::: {.callout-question data-label="Ask Ken"}\nQ\n:::\n');
  assert.match(labelled, /data-label="Ask Ken"/);
  assert.doesNotMatch(labelled, /Open question/);
  const insight = pandocBody('::: {.insight .insight--caveat data-label="What this means"}\nx\n:::\n');
  assert.match(insight, /<div class="insight insight--caveat" data-label="What this means">/);
});

test("report kinds map onto their house twins", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody([
    ":::: stat-row",
    "::: stat",
    "**73%**",
    "",
    "conceptual, not prompt skill",
    ":::",
    "::::",
    "",
    "::: pullquote",
    "\"The line.\"",
    "",
    "— A Person ([source](https://example.com/q))",
    ":::",
    "",
    "::: keytakeaway",
    "Copy the *grammar*.",
    ":::",
    "",
    "::: eyebrow",
    "Competitive landscape",
    ":::",
    "",
    "::: rimage",
    "![Product UI](images/ui.png)",
    "",
    "Screenshot: example.com, fair use",
    ":::",
    "",
    "::: xref",
    "[Appendix](#appendix-a)",
    ":::"
  ].join("\n"));
  assert.match(body, /<div class="stats">\n<div class="stat">\n<p class="stat-value"><strong>73%<\/strong><\/p>\n<p class="stat-meta">conceptual, not prompt skill<\/p>\n<\/div>\n<\/div>/);
  assert.match(body, /<blockquote class="pullquote">\n<p>&quot;The line\.&quot;<\/p>\n<footer>— A Person \(<a href="https:\/\/example\.com\/q" target="_blank" rel="noopener noreferrer">source<\/a>\)<\/footer>\n<\/blockquote>/);
  assert.match(body, /<div class="callout">\n<p>Copy the <em>grammar<\/em>\.<\/p>\n<\/div>/);
  assert.match(body, /<p class="eyebrow">Competitive landscape<\/p>/);
  assert.match(body, /<figure class="plate">\n<img src="\/\.lahe-source\/[a-f0-9]+\/images\/ui\.png" alt="Product UI" \/>\n<figcaption>Screenshot: example\.com, fair use<\/figcaption>\n<\/figure>/);
  assert.match(body, /<div class="xref">\n<p><a href="#appendix-a">Appendix<\/a><\/p>\n<\/div>/);
});

test("a card grid becomes .cards, and a card's bold first line its name", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody(":::: cardgrid\n::: card\n**Structure first**\n\nBehavior loads first.\n:::\n\n::: card\n**Examples**\n\n- one\n:::\n::::\n");
  assert.match(body, /<div class="cards">\n<div class="card">\n<h4 id="structure-first">Structure first<\/h4>\n<p>Behavior loads first\.<\/p>\n<\/div>\n<div class="card">\n<h4 id="examples">Examples<\/h4>/);
});

test("an unknown kind is a plain div with its inside rendered, even when it opens with a heading", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody("::: beattable\n### Beat\n**bold** text\n:::\n");
  assert.match(body, /<div class="beattable">\n<h3 id="beat">Beat<\/h3>\n<p><strong>bold<\/strong> text<\/p>\n<\/div>/);
});

test("same-count nesting and a five-colon fence both nest", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody("::: outer\n::: inner\nx\n:::\n:::\n\n::::: cardgrid\n::: card\ny\n:::\n:::::\n");
  assert.match(body, /<div class="outer">\n<div class="inner">\n<p>x<\/p>\n<\/div>\n<\/div>/);
  assert.match(body, /<div class="cards">\n<div class="card">\n<p>y<\/p>\n<\/div>\n<\/div>/);
});

test("a ::: line inside a code fence stays literal code", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody("::: callout-note\n```\n::: not a div\n```\nafter\n:::\n");
  assert.match(body, /<pre><code>::: not a div<\/code><\/pre>/);
  assert.match(body, /<p>after<\/p>\n<\/div>/);
});

test("the choice-buttons brief shape renders with no literal fence line", { skip: NEEDS_PANDOC }, () => {
  const page = renderWith("# Brief\n\n## Non-Goals\n\n::: callout-nongoal\n- Not on live sites.\n- Not mobile.\n:::\n");
  assert.deepEqual(literalFenceLines(page.html), []);
});

test("hero and one numbered sheet per top-level H2; an H2 in a div or a fence does not split", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody([
    "# Title *em*",
    "",
    "Lede.",
    "",
    "## First [link](https://e.com)",
    "",
    "::: card",
    "## Inside a card",
    ":::",
    "",
    "```",
    "## inside code",
    "```",
    "",
    "## Second"
  ].join("\n"));
  assert.match(body, /<div class="hero">\n<h1 id="title-em">Title <em>em<\/em><\/h1>\n<p>Lede\.<\/p>\n<\/div>\n<section class="sheet">\n<div class="sheet-head">\n<h2 id="first-link">First <a href="https:\/\/e\.com" target="_blank" rel="noopener noreferrer">link<\/a><\/h2>\n<span class="n">Section 1<\/span><\/div>/);
  assert.equal((body.match(/<section class="sheet">/g) || []).length, 2);
  assert.match(body, /<span class="n">Section 2<\/span><\/div>\n<\/section>\s*$/);
  assert.match(body, /<div class="card">\n<h2 id="inside-a-card">Inside a card<\/h2>/);
});

test("no # heading: the file name is the title, marked as chrome; an empty file still has its hero", { skip: NEEDS_PANDOC }, () => {
  const empty = pandocBody("", "notes.md");
  assert.ok(empty.indexOf("<h1 " + FILE_TITLE_ATTR + "=\"" + FILE_TITLE_VALUE + "\">notes.md</h1>") !== -1, empty);
  const plain = pandocBody("Words.\n\n## A\n\nMore.\n", "plain.md");
  assert.equal(plain.split(FILE_TITLE_ATTR).length, 2);
});

test("links: relative and translated stay in the tab, external opens a new one, a missing file is inert", { skip: NEEDS_PANDOC }, () => {
  const root = folder();
  fs.writeFileSync(path.join(root, "other.md"), "# Other\n");
  const source = path.join(root, "doc.md");
  fs.writeFileSync(source, [
    "[sibling](other.md \"T&q\") [ext](https://e.com/?a=1&b=2) [mail](mailto:a@b.c) [gone](../../nowhere/missing.md) [anchor](#x)",
    "",
    "[ref link][r]",
    "",
    "[r]: other.md"
  ].join("\n"));
  const page = renderPage(source, { engine: "pandoc" });
  const body = bodyOf(page.html);
  assert.match(body, /<a href="\/\.lahe-source\/[a-f0-9]+\/other\.md" title="T&amp;q">sibling<\/a>/);
  assert.match(body, /<a href="https:\/\/e\.com\/\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">ext<\/a>/);
  assert.match(body, /<a href="mailto:a@b\.c">mail<\/a>/);
  assert.match(body, /<span class="lahe-local-link" title="local file, open it on disk: [^"]*missing\.md">gone<\/span>/);
  assert.match(body, /<a href="#x">anchor<\/a>/);
  assert.match(body, />ref link<\/a>/);
  assert.doesNotMatch(body, /data-lahe-link|lahe-link /, "every tag and marker the filter wrote is gone");
});

test("a raw-HTML anchor faking the link tag is never classified", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody('<a data-lahe-link="x:1" href="https://e.com">raw</a> and [md](https://e.com)\n');
  assert.match(body, /<a data-lahe-link="x:1" href="https:\/\/e\.com">raw<\/a>/, "raw HTML passes through untouched, as under marked");
  assert.match(body, /<a href="https:\/\/e\.com" target="_blank" rel="noopener noreferrer">md<\/a>/);
});

test("link text holding raw HTML still swaps whole when the link is inert", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody("[a <b>bold</b> one](../../nowhere/gone.md)\n");
  assert.match(body, /<span class="lahe-local-link" title="[^"]*">a <b>bold<\/b> one<\/span>/);
});

test("Mermaid and code blocks keep marked's markup; task items are bare checkboxes; tables scroll", { skip: NEEDS_PANDOC }, () => {
  const page = renderWith("```mermaid\nflowchart TD\n  A --> B\n```\n\n```JS extra\nlet a = 1 < 2;\n```\n\n- [ ] open\n- [x] done\n\n| a | b |\n|---|---|\n| 1 | 2 |\n");
  assert.match(page.html, /<pre class="mermaid">flowchart TD\n  A --&gt; B<\/pre>/);
  assert.match(page.html, /\.lahe-mermaid-11\.16\.1\.js/);
  assert.match(page.html, /<pre><code class="language-js">let a = 1 &lt; 2;<\/code><\/pre>/);
  assert.match(page.html, /<ul>\n<li><input disabled="" type="checkbox"> open<\/li>\n<li><input checked="" disabled="" type="checkbox"> done<\/li>\n<\/ul>/);
  assert.match(page.html, /<div class="scrollx">\n<table>/);
});

test("a quote in text or inline code stays escaped, so href= in prose is never rewritten", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody('Use `<link href="./style.css">` and src="./a.png" in words. ![a "q"](i.png)\n');
  assert.match(body, /<code>&lt;link href=&quot;\.\/style\.css&quot;&gt;<\/code>/);
  assert.match(body, /src=&quot;\.\/a\.png&quot; in words/);
  assert.match(body, /alt="a &quot;q&quot;"/);
});

test("an eyebrow keeps a list that follows its line; label= on two metrics keeps both labels", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody('::: eyebrow\nKicker\n\n- item\n:::\n\n::: {.callout-metric label="A"}\nx\n:::\n\n::: {.callout-metric label="B"}\ny\n:::\n');
  assert.match(body, /<p class="eyebrow">Kicker<\/p>\n<ul>\n<li>item<\/li>/);
  assert.match(body, /data-label="A"/);
  assert.match(body, /data-label="B"/);
});

test("words marked shows stay words: no math, no swallowed --- block", { skip: NEEDS_PANDOC }, () => {
  const body = pandocBody("Paths $HOME/$PATH stay.\n\n---\ntitle: kept\n---\n");
  assert.match(body, /\$HOME\/\$PATH stay\./);
  assert.match(body, /title: kept/);
});

test("frontmatter and the style line still work under pandoc", { skip: NEEDS_PANDOC }, () => {
  const page = renderWith("---\nname: example\n---\n\n# T\n");
  assert.match(page.html, /<summary>Document metadata<\/summary>/);
  assert.match(page.html, /<h1 id="t">T<\/h1>/);
  assert.ok(page.html.indexOf("<h1 id=\"t\">") < page.html.indexOf("<summary>Document metadata</summary>"), "the box comes after the body");
});

test("hasFencedDiv sees a fence line outside code only", () => {
  assert.equal(hasFencedDiv("::: callout-req\nx\n:::\n"), true);
  assert.equal(hasFencedDiv(":::: stat-row\n"), true);
  assert.equal(hasFencedDiv("```\n::: not\n```\n"), false);
  assert.equal(hasFencedDiv("~~~~\n:::\n~~~~\n"), false);
  assert.equal(hasFencedDiv("text :: not a fence\n"), false);
});

test("without pandoc a page with fenced divs renders with marked and carries the rail's notice", () => {
  withEnv({ LAHE_MARKDOWN_ENGINE: undefined, LAHE_PANDOC: "none" }, () => {
    const root = folder();
    const source = path.join(root, "doc.md");
    fs.writeFileSync(source, "# T\n\n::: callout-req\nR1\n:::\n");
    const page = renderPage(source);
    assert.equal(page.engine, "marked");
    assert.ok(page.html.indexOf('<meta name="' + RENDER_NOTE_NAME + '" content="pandoc">') !== -1);
    assert.match(page.note ?? "", /pandoc is not installed/);
  });
});

test("without pandoc a page with no fenced div is today's page: no notice, no log line", () => {
  const root = folder();
  const source = path.join(root, "doc.md");
  fs.writeFileSync(source, "# T\n\nWords.\n");
  const forced = withEnv({ LAHE_MARKDOWN_ENGINE: "marked", LAHE_PANDOC: undefined }, () => renderPage(source));
  const missing = withEnv({ LAHE_MARKDOWN_ENGINE: undefined, LAHE_PANDOC: "none" }, () => renderPage(source));
  assert.equal(missing.html, forced.html, "byte-identical to the forced marked page");
  assert.equal(missing.note, null);
  assert.equal(missing.html.indexOf(RENDER_NOTE_NAME), -1);
});

test("a forced marked never carries the notice", () => {
  withEnv({ LAHE_MARKDOWN_ENGINE: "marked" }, () => {
    const page = renderWith("::: callout-req\nR1\n:::\n", { engine: undefined });
    assert.equal(page.html.indexOf(RENDER_NOTE_NAME), -1);
    assert.equal(page.note, null);
  });
});

test("writeArtifact logs the missing-pandoc line once to the helper log", () => {
  withEnv({ LAHE_MARKDOWN_ENGINE: undefined, LAHE_PANDOC: "none" }, () => {
    const root = folder();
    const state = path.join(root, "state");
    const source = path.join(root, "doc.md");
    fs.writeFileSync(source, "::: callout-req\nR1\n:::\n");
    writeArtifact(state, "s_note", source);
    writeArtifact(state, "s_note", source);
    const log = fs.readFileSync(path.join(state, "helper.log"), "utf8");
    assert.equal(log.split("pandoc is not installed").length, 2, log);
  });
});

test("the house stylesheet carries the new card components", () => {
  const css = styleSheet();
  assert.match(css, /\.cards\{/);
  assert.match(css, /\.card\{/);
});

test("pandoc's headings get the same ids as marked's", { skip: NEEDS_PANDOC }, () => {
  const text = [
    "# The Title",
    "## 6. Sub-agents, reviews, and personas",
    "### `code` & **bold** [link](https://example.com)",
    "### Repeat",
    "### Repeat",
    "### Repeat-1",
    "> ## In a quote",
    "",
    "- item",
    "",
    "  #### In a list",
    "",
    "## <a name=\"install\"></a> Install",
    "## Use `&amp;` literally",
    "## Caf&#233; A&nbsp;B",
    "## Lahe surface root",
    "::: callout-note",
    "### Inside a callout",
    ":::"
  ].join("\n\n");
  const headings = (html: string): string[] => html.match(/<h[1-6][^>]*>/g) ?? [];
  const viaPandoc = headings(pandocBody(text));
  const viaMarked = headings(renderWith(text, { engine: "marked" }).html);
  assert.ok(viaPandoc.indexOf("<h2 id=\"6-sub-agents-reviews-and-personas\">") !== -1, JSON.stringify(viaPandoc));
  assert.ok(viaPandoc.indexOf("<h2 id=\"section-lahe-surface-root\">") !== -1, JSON.stringify(viaPandoc));
  assert.ok(viaPandoc.indexOf("<h3 id=\"inside-a-callout\">") !== -1, JSON.stringify(viaPandoc));
  assert.deepEqual(viaPandoc.filter((h) => h !== "<h3 id=\"inside-a-callout\">"), viaMarked.filter((h: string) => h !== "<h3 id=\"inside-a-callout\">"));
});

test("the rail's notice names why the page is plain: missing, or failed", { skip: POSIX }, () => {
  const text = "::: callout-req\nR1\n:::\n";
  withEnv({ LAHE_MARKDOWN_ENGINE: undefined, LAHE_PANDOC: failingPandoc() }, () => {
    const page = renderWith(text);
    assert.ok(page.html.indexOf('<meta name="' + RENDER_NOTE_NAME + '" content="failed">') !== -1);
    assert.equal(page.askAgainAt, null);
    assert.match(page.note ?? "", /pandoc could not render a page/);
  });
});

test("a source handed over as already read is drawn from those words, and the file is not read", () => {
  const root = folder();
  const source = path.join(root, "gone.md");
  const page = renderPage(source, { engine: "marked", parts: { frontmatter: null, body: "# Held\n\nFrom memory.\n" } });
  assert.match(page.html, /From memory\./);
});
