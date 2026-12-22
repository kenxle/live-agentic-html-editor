/*
 * read-when: Changing how Markdown becomes a review page, or when a rendered page looks wrong.
 */

// Deterministic Markdown-to-review-HTML rendering. Agents never hand-roll this
// transformation, so list boundaries and block structure do not depend on the
// agent that happened to open the review.

"use strict";

var crypto = require("node:crypto");
var fs = require("node:fs");
var path = require("node:path");

// Both Markdown packages are vendored under vendor/, not installed: this tool
// runs from a git clone with no install step, so nothing may be resolved out of
// node_modules at runtime. See vendor/marked/README.md and
// vendor/mermaid/README.md for the versions and how to update them.
var markedPackage = require("../../vendor/marked/marked.cjs");
var marked = markedPackage.marked;
// pandoc is the one system dependency: when the machine has it, it renders
// the page (fenced divs and all) and marked is the fallback. See pandoc.js.
var pandoc = require("./pandoc.js");
var links = require("./markdown_links.js");
var tabIcon = require("./tab_icon.js");
var stateDir = require("./state_dir.js");
var styles = require("./styles.js");
var markers = require("../shared/markers.js");

var MARKDOWN_EXTENSIONS = links.MARKDOWN_EXTENSIONS;
var MERMAID_ASSET = ".lahe-mermaid-11.16.1.js";
var MERMAID_SOURCE = path.join(__dirname, "..", "..", "vendor", "mermaid", "mermaid.tiny.js");

// Mermaid draws in its own lavender unless it is handed a palette, and its
// theme variables are read by JavaScript before any stylesheet exists, so they
// cannot be var(--token). These literals are the tokens, copied by hand:
// #e6effc cobalt-tint, #0760c7 cobalt, #1f1e1a ink, #e7f1ed sage-tint,
// #637a63 sage, #f1ebfa purple-tint, #46188c purple, #55534b ink-soft,
// #f7f7f5 paper, #dcdad6 rule. Change one here only when the token moves in
// vendor/stclair-doc-style/system-tokens.css.
var MERMAID_THEME = {
  theme: "base",
  themeVariables: {
    fontFamily: "Hanken Grotesk, system-ui, sans-serif",
    primaryColor: "#e6effc", primaryBorderColor: "#0760c7", primaryTextColor: "#1f1e1a",
    secondaryColor: "#e7f1ed", secondaryBorderColor: "#637a63", secondaryTextColor: "#1f1e1a",
    tertiaryColor: "#f1ebfa", tertiaryBorderColor: "#46188c", tertiaryTextColor: "#1f1e1a",
    lineColor: "#55534b", textColor: "#1f1e1a",
    noteBkgColor: "#e7f1ed", noteBorderColor: "#637a63", noteTextColor: "#1f1e1a",
    clusterBkg: "#f7f7f5", clusterBorder: "#dcdad6",
    edgeLabelBackground: "#ffffff",
    actorBkg: "#e6effc", actorBorder: "#0760c7", actorTextColor: "#1f1e1a",
    signalColor: "#55534b", signalTextColor: "#1f1e1a",
    labelBoxBkgColor: "#e6effc", labelBoxBorderColor: "#0760c7",
    loopTextColor: "#1f1e1a", activationBkgColor: "#f1ebfa", activationBorderColor: "#46188c"
  }
};

var MERMAID_INIT = "mermaid.initialize(" +
  JSON.stringify(Object.assign({ startOnLoad: true, securityLevel: "strict" }, MERMAID_THEME)) + ");";

// The St. Clair AI document style, vendored under vendor/stclair-doc-style. It
// is the default look for every document LAHE renders, and for HTML pages an
// agent writes for review. See that folder's README for what was copied, from
// where, and the three decisions behind it.
//
// Two ways to reach one copy. A rendered Markdown artifact inlines the whole
// bundle, so a page saved to disk stays self-contained. A page an agent wrote
// links DOC_STYLE_ASSET, and static_servers.js resolves that basename to this
// same bundle from any served directory, the way it already does for the
// Mermaid script.
var DOC_STYLE_ASSET = ".lahe-doc-style.css";
// The inlined bundle carries this attribute, so the layer finds the house
// style the same way on a rendered page (this <style>) and on a page an agent
// wrote (a link to DOC_STYLE_ASSET).
var DOC_STYLE_ATTR = "data-lahe-doc-style";
var DOC_STYLE_DIR = path.join(__dirname, "..", "..", "vendor", "stclair-doc-style");
// Order matters: tokens first, then the components that read them, then LAHE's
// layer, which maps marked's bare elements onto those components.
var DOC_STYLE_SOURCES = ["system-tokens.css", "document.css", "lahe-markdown.css"].map(function (name) {
  return path.join(DOC_STYLE_DIR, name);
});

var FONT_ASSET_DIR = ".lahe-fonts";
var FONT_SOURCE_DIR = path.join(DOC_STYLE_DIR, "fonts");
var FONT_ASSETS = [
  "hanken-grotesk-variable.woff2",
  "jetbrains-mono-variable.woff2",
  "schibsted-grotesk-variable.woff2"
];

var styleCache = null;

// document.css opens with an @import of system-tokens.css, which is correct
// when the two are served as separate files and wrong once they are one string:
// an @import has to come before every other rule, and the tokens are already
// above it here. Dropping the line is the only edit made to a vendored file,
// and it happens at read time so the copy on disk stays byte-identical to the
// personal repo's.
function stripTokenImport(css) {
  return String(css).replace(/^\s*@import\s+url\(\s*["']system-tokens\.css["']\s*\)\s*;\s*$/m, "");
}

function styleSheet() {
  if (styleCache === null) {
    styleCache = DOC_STYLE_SOURCES.map(function (file) {
      return stripTokenImport(fs.readFileSync(file, "utf8"));
    }).join("\n");
  }
  return styleCache;
}

function isMarkdown(file) {
  return MARKDOWN_EXTENSIONS.indexOf(path.extname(file).toLowerCase()) !== -1;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;");
}

// THE STYLE LINE (the style switcher). A document carries an installed style
// in one frontmatter line, `lahe-style: <id>`: exactly that key at the start
// of the line, optional spaces, an id by the styles.js rule, optional trailing
// spaces. No quotes, lower case only. The first such line wins. Anything else
// is no style, and an id is checked here before it reaches a link or a file
// system call, because a frontmatter value is untrusted page data.
var STYLE_LINE = /^lahe-style:[ ]*([^ ]*)[ ]*$/;

/**
 * The style a frontmatter block names, or null. `international` is the house
 * style and links nothing, but it is still the style line.
 *
 * @returns {{id: string, line: number} | null} `line` is its index in the block
 */
function styleFromFrontmatter(frontmatter) {
  if (typeof frontmatter !== "string") return null;
  var lines = frontmatter.split(/\r?\n/);
  for (var i = 0; i < lines.length; i += 1) {
    var match = STYLE_LINE.exec(lines[i]);
    if (match && styles.isStyleId(match[1])) return { id: match[1], line: i };
  }
  return null;
}

/** True when the block holds the style line and nothing else but blank lines. */
function onlyStyleLine(frontmatter, style) {
  if (!style) return false;
  return frontmatter.split(/\r?\n/).every(function (line, index) {
    return index === style.line || line.trim() === "";
  });
}

// A block with nothing between its fences is still frontmatter. Going back to
// the International Style removes the only line a block held, lahe-style: <id>,
// and the two fences left behind would otherwise render as two rules.
function splitFrontmatter(source) {
  var match = String(source).match(/^---\r?\n(?:([\s\S]*?)\r?\n)?---(?:\r?\n|$)/);
  if (!match) return { frontmatter: null, body: String(source) };
  return { frontmatter: match[1] || "", body: String(source).slice(match[0].length) };
}

function assetPrefix(source) {
  return "/.lahe-source/" + crypto.createHash("sha256").update(path.dirname(path.resolve(source))).digest("hex").slice(0, 16) + "/";
}

function isRelativeUrl(value) {
  return !!value && value.charAt(0) !== "/" && value.charAt(0) !== "#" && !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value) && value.slice(0, 2) !== "//";
}

function rewriteRelativeUrls(html, prefix) {
  return String(html).replace(/\b(href|src)="([^"]*)"/g, function (whole, attr, value) {
    return isRelativeUrl(value) ? attr + "=\"" + prefix + value + "\"" : whole;
  });
}

function realOr(target) {
  try { return fs.realpathSync(target); } catch (err) { return path.resolve(target); }
}

// The document's own directory is already served under its asset prefix, so a
// link that lands back in it reuses that mount instead of registering another.
function keyedMount(prefix, resolved) {
  var dir = path.dirname(realOr(resolved));
  var mounts = {};
  mounts[prefix] = dir;
  mounts[links.mountPrefix(dir)] = dir;
  return mounts;
}

function titleFrom(source, body) {
  var heading = String(body).match(/^#\s+(.+)$/m);
  return heading ? heading[1].replace(/[*_`]/g, "").trim() : path.basename(source);
}

// A title taken from the file name is not in the file, so it is page chrome:
// the layer never anchors to it and the handled check never reads it as a
// block (docs/features/20260928.01_free_writing, "Empty page and lahe write").
function fileTitleAttr(source, body, title) {
  if (title !== path.basename(source)) return "";
  return " " + markers.FILE_TITLE_ATTR + "=\"" + markers.FILE_TITLE_VALUE + "\"";
}

function artifactPath(dir, sessionId, source) {
  var resolved = path.resolve(source);
  var hash = crypto.createHash("sha256").update(resolved).digest("hex").slice(0, 16);
  var base = path.basename(resolved, path.extname(resolved)).replace(/[^A-Za-z0-9_-]+/g, "-") || "document";
  return path.join(stateDir.reviewArtifactsRoot(dir, sessionId), base + "-" + hash + ".html");
}

// The page shape build_styled_doc.py in the personal repo builds, and the shape
// the St. Clair AI document style is drawn for: a hero holding the title and
// whatever runs before the first H2, then one numbered section per H2. The
// split reads marked's tokens rather than the rendered HTML, so a "## " inside
// a fenced code block is a code token and cannot open a section.
//
// Anything before the first H1 goes into the lede as well, the way the Python
// does it. It is rare, and the alternative is content that silently vanishes.
function splitSections(tokens) {
  var heading = null;
  var lede = [];
  var sections = [];
  var current = null;
  tokens.forEach(function (token) {
    if (token.type === "heading" && token.depth === 1 && heading === null && current === null) {
      heading = token;
      return;
    }
    if (token.type === "heading" && token.depth === 2) {
      current = { heading: token, body: [] };
      sections.push(current);
      return;
    }
    (current ? current.body : lede).push(token);
  });
  return { heading: heading, lede: lede, sections: sections };
}

// GitHub's heading anchors, the way github-slugger builds them: the heading's
// visible text, lowercased, with punctuation dropped and each space turned into
// a hyphen, and a repeat taking -1, -2 and so on. Matching GitHub means a
// "[text](#some-heading)" link works the same here and on github.com. The ids
// are handed out in document order before anything renders, because the hero
// and the sections are rendered out of order (the lede runs before the H1).
function headingText(tokens) {
  return (tokens || []).map(function (token) {
    if (token.type === "image" || token.type === "html") return "";
    if (token.tokens) return headingText(token.tokens);
    // A code span's text is the code as written; everything else is source
    // text, where "&#233;" or "&amp;" means its character. A named entity the
    // decoder does not know ("&eacute;") is dropped rather than spelled into
    // the slug as a word.
    if (token.type === "codespan" || token.type === "escape") return token.text;
    // A no-break space is not a space to GitHub's slugger, so it is dropped
    // there; the shared decoder folds it to a plain space for the handled check.
    var text = String(token.text || "").replace(/&nbsp;/gi, "\u00a0");
    return decodeEntities(text).replace(/&[a-zA-Z][a-zA-Z0-9]*;/g, "");
  }).join("");
}

// The renderer escapes the reviewer's punctuation (an apostrophe is written
// `&#39;`), and Markdown source may spell a character as an entity. The
// handled check reads rendered text, and attrOf reads the pandoc filter's link
// attributes, through this same function.
var NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " "
};

function decodeEntities(text) {
  return String(text)
    .replace(/&#[xX]([0-9a-fA-F]+);/g, function (whole, hex) {
      var code = parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/&#(\d+);/g, function (whole, dec) {
      var code = parseInt(dec, 10);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/&([a-zA-Z]+);/g, function (whole, name) {
      var lower = name.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower) ? NAMED_ENTITIES[lower] : whole;
    });
}

// No trim: github-slugger keeps the hyphen a leading image or tag leaves
// behind ("## <a name=x></a> Install" is "#-install" on GitHub too). The one
// departure from GitHub is the review layer's own namespace: the layer finds
// its mount point and stylesheet by "lahe-" ids, and a heading named "Lahe
// surface root" taking one would stop the rail mounting. Those slugs gain a
// "section-" prefix.
function slugify(text) {
  var slug = text.toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
    .replace(/ /g, "-");
  return /^lahe-/.test(slug) ? "section-" + slug : slug;
}

// github-slugger's repeat rule: the second "Repeat" is repeat-1, and a later
// heading whose own slug is taken moves on to the next free number.
function createSlugger() {
  var seen = Object.create(null);
  return function (text) {
    var base = slugify(text);
    var slug = base;
    if (seen[base] !== undefined) {
      do {
        seen[base] += 1;
        slug = base + "-" + seen[base];
      } while (seen[slug] !== undefined);
    } else {
      seen[base] = 0;
    }
    if (seen[slug] === undefined) seen[slug] = 0;
    return slug;
  };
}

function headingIds(tokens) {
  var ids = new Map();
  var slug = createSlugger();
  (function walk(list) {
    (list || []).forEach(function (token) {
      if (token.type === "heading") {
        ids.set(token, slug(headingText(token.tokens)));
        return;
      }
      if (token.tokens) walk(token.tokens);
      if (token.items) walk(token.items);
    });
  })(tokens);
  return ids;
}

// The pandoc engine writes its headings with no id (gfm_auto_identifiers is
// off, so its ids cannot drift from these), and they get the same ids here,
// read off the written HTML: tags dropped, entities decoded once, the way a
// browser's text reads. A code span's "&amp;" is written "&amp;amp;", so it
// still reads as typed. Numbered in the order written, which is document order
// except for a heading placed before the H1, which the filter writes after it.
function addHeadingIds(html) {
  var slug = createSlugger();
  return html.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, function (whole, depth, inner) {
    var id = slug(decodeEntities(inner.replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, "\u00a0")));
    return id ? "<h" + depth + " id=\"" + escapeHtml(id) + "\">" + inner + "</h" + depth + ">" : whole;
  });
}

function idAttr(ids, token) {
  var slug = ids.get(token);
  return slug ? " id=\"" + escapeHtml(slug) + "\"" : "";
}

// marked resolves reference-style links while lexing, but the parser still
// reads tokens.links, and a fresh array built by the split carries none.
// Handing the lexer's table back keeps a [text][ref] link working in a section.
function parseChunk(parser, tokens, referenceLinks) {
  if (!tokens.length) return "";
  var chunk = tokens.slice();
  chunk.links = referenceLinks;
  return parser.parse(chunk);
}

// A scheme like "mailto:" or "tel:" hands off to another app rather than
// opening a page, so a new tab would just sit there empty after the handoff.
// Anything else with a scheme (or a protocol-relative "//host" link, which has
// none) is a page leaving the documentation, and gets one.
function linkScheme(href) {
  var match = String(href || "").match(/^([A-Za-z][A-Za-z0-9+.-]*):/);
  return match ? match[1].toLowerCase() : null;
}

function newTabTarget(href) {
  var scheme = linkScheme(href);
  if (scheme === "mailto" || scheme === "tel") return "";
  return " target=\"_blank\" rel=\"noopener noreferrer\"";
}

// ---------------------------------------------------------------------------
// The pandoc page
// ---------------------------------------------------------------------------

// A page pandoc did not render, whose source has a fenced div, carries this
// meta. The rail sees it and shows its own fixed line (src/layer/overlay.js);
// the page never supplies the words. Spelled in src/shared/markers.js.
var RENDER_NOTE_META = "<meta name=\"" + markers.RENDER_NOTE_NAME + "\" content=\"pandoc\">";

/**
 * True when the Markdown has a fenced-div line (three or more colons at the
 * start) outside a code fence: the pages a missing pandoc actually changes.
 */
function hasFencedDiv(body) {
  var fence = null;
  var lines = String(body).split(/\r?\n/);
  for (var i = 0; i < lines.length; i += 1) {
    var line = lines[i];
    var open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (open && open[1].charAt(0) === fence.charAt(0) && open[1].length >= fence.length && /^ {0,3}[`~]+\s*$/.test(line)) fence = null;
      continue;
    }
    if (open) { fence = open[1]; continue; }
    if (/^ {0,3}:{3,}/.test(line)) return true;
  }
  return false;
}

function attrOf(attrs, name) {
  var match = new RegExp("(?:^|\\s)" + name + "=\"([^\"]*)\"").exec(attrs);
  return match ? decodeEntities(match[1]) : null;
}

// Every link the filter wrote is <a ... data-lahe-link="NONCE:n" ...>text</a>
// followed by <!--/lahe-link NONCE:n-->. The marker pins the end, so the swap
// is exact even when the link text holds raw HTML; the nonce means an anchor
// in the author's raw HTML is never touched, the same as under marked.
function linkPattern() {
  return new RegExp("<a\\s([^>]*?)\\s?data-lahe-link=\"" + pandoc.NONCE + ":(\\d+)\"([^>]*)>([\\s\\S]*?)</a><!--/lahe-link " +
    pandoc.NONCE + ":\\2-->", "g");
}

function sourceNote(sourcePath) {
  return "<p class=\"lahe-readonly-note\">Read-only rendered view of <code>" + escapeHtml(sourcePath) +
    "</code><br>This document is not under review.</p>";
}

/**
 * The Markdown source's text. With noFollow (a notes review, security review
 * 5) the file is opened once without following a symlink, checked on that
 * same handle to be a regular file with one link, and read from it, so a swap
 * between a check and the read cannot point the render somewhere else.
 */
function readSource(file, noFollow) {
  if (!noFollow) return fs.readFileSync(file, "utf8");
  var nofollow = fs.constants.O_NOFOLLOW;
  if (!nofollow && fs.lstatSync(file).isSymbolicLink()) {
    throw new Error(file + " is a symlink; a notes page is read from a real file only");
  }
  var fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (nofollow || 0));
  } catch (err) {
    if (err.code === "ELOOP") throw new Error(file + " is a symlink; a notes page is read from a real file only (ELOOP)");
    throw err;
  }
  try {
    var stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error(file + " is not a regular file");
    if (stat.nlink > 1) throw new Error(file + " has more than one hard link; a notes page is read from a file with one name only");
    return fs.readFileSync(fd, "utf8");
  } finally {
    fs.closeSync(fd);
  }
}

/** The source's frontmatter and its body, the way every render reads them. */
function readParts(resolved, noFollow) {
  return splitFrontmatter(readSource(resolved, noFollow === true).replace(/^[\u200B\u200C\u200D\u200E\u200F\uFEFF]/, ""));
}

/**
 * Start pandoc on this source in the helper if it has not drawn it. Throws the
 * pending error pandoc.js describes until the render is ready.
 */
function prepare(source, options) {
  var resolved = path.resolve(source);
  pandoc.render(readParts(resolved, options && options.noFollow).body, { background: resolved });
}

/**
 * The rendered page, and the style its frontmatter names (null for none or
 * for the house style).
 *
 * `background` is the helper's: it never waits for pandoc, and a page that is
 * not drawn yet throws the pending error pandoc.js describes.
 *
 * @returns {{html: string, styleId: string|null, engine: string, note: string|null}}
 */
function renderPage(source, options) {
  var opts = options || {};
  var resolved = path.resolve(source);
  var parts = readParts(resolved, opts.noFollow);
  var prefix = opts.assetPrefix || assetPrefix(resolved);
  var registry = opts.links || links.createRegistry({ mounts: keyedMount(prefix, resolved) });
  var sourceDir = path.dirname(realOr(resolved));
  var containsMermaid = false;
  var renderer = new markedPackage.Renderer();
  // One link, written the same way by both engines: marked hands over its
  // token, the pandoc pass hands over what it read off the tag.
  function writeLink(href, titleText, text) {
    var title = titleText ? " title=\"" + escapeHtml(titleText) + "\"" : "";
    var decision = links.classify(href, sourceDir, registry);
    if (decision.kind === "translate") {
      return "<a href=\"" + escapeHtml(decision.url) + "\"" + title + ">" + text + "</a>";
    }
    if (decision.kind === "inert") {
      // Not a 404 and not a custom protocol: a plain span that says where the
      // file is, so the reviewer knows the link is local rather than broken.
      var because = decision.reason === "too-many"
        ? "this page links more than " + links.FILE_LIMIT + " files; open it on disk: "
        : "local file, open it on disk: ";
      return "<span class=\"lahe-local-link\" title=\"" + because +
        escapeHtml(decision.target) + "\">" + text + "</span>";
    }
    if (decision.kind === "blocked") {
      // A link type outside the allow list (a script-running one among them)
      // keeps its words and loses its address, with a title saying why.
      return "<span class=\"lahe-blocked-link\" title=\"" + escapeHtml(decision.scheme) +
        ": links are not opened from a rendered page\">" + text + "</span>";
    }
    // relative and anchor links stay in the same tab, same as translate above;
    // external links (including protocol-relative //host ones) leave the
    // documentation, so they open in a new tab unless they hand off to another
    // app (mailto:, tel:) rather than opening a page.
    var target = decision.kind === "external" ? newTabTarget(href) : "";
    return "<a href=\"" + escapeHtml(href) + "\"" + title + target + ">" + text + "</a>";
  }
  renderer.link = function (token) {
    return writeLink(token.href, token.title, this.parser.parseInline(token.tokens));
  };
  renderer.code = function (token) {
      var language = String(token.lang || "").trim().split(/\s+/)[0].toLowerCase();
      if (language === "mermaid") {
        containsMermaid = true;
        return "<pre class=\"mermaid\">" + escapeHtml(token.text) + "</pre>\n";
      }
      var className = language ? " class=\"language-" + escapeHtml(language) + "\"" : "";
      return "<pre><code" + className + ">" + escapeHtml(token.text) + "</code></pre>\n";
    };
  // document.css styles a bare <ul> and a bare <ol> on its own, so marked's
  // lists need no class from here. A bare <table> is the one thing it does not
  // wrap for horizontal scroll, so .scrollx is still written, at the token
  // level, so nothing has to post-process the HTML hunting for tags.
  var defaultTable = renderer.table;
  renderer.table = function (token) {
    return "<div class=\"scrollx\">" + defaultTable.call(this, token) + "</div>\n";
  };

  var title = titleFrom(resolved, parts.body);
  var engine = opts.engine === "marked" || opts.engine === "pandoc" ? opts.engine : null;
  var outcome = engine === "marked"
    ? { html: null, reason: "forced", note: null }
    : pandoc.render(parts.body, { ignoreEnv: engine === "pandoc", background: opts.background ? resolved : null });
  var body;
  if (outcome.html !== null) {
    body = finishPandoc(outcome.html);
  } else {
    body = markedBody();
  }
  // The rail's notice, and the helper log's line, only for a page the
  // missing pandoc changed. A forced marked says nothing.
  var noted = outcome.html === null && outcome.reason !== "forced" && hasFencedDiv(parts.body);

  // The filter wrote the hero, the sheets, the code blocks and the fenced
  // divs. What is left needs this render's folder and registry: the file-name
  // title and each link.
  function finishPandoc(html) {
    var out = String(html);
    var placeholder = "<div class=\"hero\">\n<!--lahe:file-title-->";
    if (out.indexOf(placeholder) === 0) {
      out = "<div class=\"hero\">\n<h1" + fileTitleAttr(resolved, parts.body, title) + ">" + escapeHtml(title) + "</h1>" +
        out.slice(placeholder.length);
    }
    out = out.replace(linkPattern(), function (whole, before, n, after, text) {
      var attrs = before + " " + after;
      return writeLink(attrOf(attrs, "href") || "", attrOf(attrs, "title"), text);
    });
    if (out.indexOf("<pre class=\"mermaid\">") !== -1) containsMermaid = true;
    return addHeadingIds(out);
  }

  function markedBody() {
    var lexed = marked.lexer(parts.body, { gfm: true, breaks: false });
    var page = splitSections(lexed);
    var ids = headingIds(lexed);
    renderer.heading = function (token) {
      return "<h" + token.depth + idAttr(ids, token) + ">" + this.parser.parseInline(token.tokens) +
        "</h" + token.depth + ">\n";
    };
    // One parser for the whole document. Constructing it is what sets
    // renderer.parser, which renderer.link and the headings below both read.
    var parser = new markedPackage.Parser({ gfm: true, breaks: false, renderer: renderer });
    var lede = parseChunk(parser, page.lede, lexed.links);
    var blocks = [
      "<div class=\"hero\">",
      page.heading
        ? "<h1" + idAttr(ids, page.heading) + ">" + parser.parseInline(page.heading.tokens) + "</h1>"
        : "<h1" + fileTitleAttr(resolved, parts.body, title) + ">" + escapeHtml(title) + "</h1>",
      lede,
      "</div>"
    ];
    page.sections.forEach(function (section, index) {
      // Every section carries its own top space now, whether or not a lede
      // sits between it and the hero, so the renderer never tucks the first
      // one underneath.
      blocks.push(
        "<section class=\"sheet\">",
        "<div class=\"sheet-head\"><h2" + idAttr(ids, section.heading) + ">" + parser.parseInline(section.heading.tokens) +
          "</h2><span class=\"n\">Section " + (index + 1) + "</span></div>",
        parseChunk(parser, section.body, lexed.links),
        "</section>"
      );
    });
    return blocks.join("\n");
  }
  body = rewriteRelativeUrls(body, prefix);
  var style = styleFromFrontmatter(parts.frontmatter);
  var styleId = style && style.id !== styles.RESERVED_ID ? style.id : null;
  // A paid style is written to load after the house style, so its link goes
  // directly after the inlined bundle, in the head, outside the body's
  // relative-URL rewrite. A missing style still gets its link: the page server
  // answers it with a 404 and the rail names the missing style.
  var styleLink = styleId ? styles.linkTag(styleId) : "";
  // The box goes after the body, so the top of the page is the hero. The source
  // file keeps its frontmatter at the top; only the rendered position moves.
  var metadata = parts.frontmatter === null || parts.frontmatter.trim() === "" || onlyStyleLine(parts.frontmatter, style)
    ? ""
    : "<details class=\"frontmatter\"><summary>Document metadata</summary><pre data-block=\"Frontmatter\"><code>" +
      escapeHtml(parts.frontmatter) + "</code></pre></details>";
  var html = [
    "<!doctype html>",
    "<html lang=\"en\"><head><meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
    "<title>" + escapeHtml(title) + "</title>",
    tabIcon.TAB_ICON_LINK,
    "<style " + DOC_STYLE_ATTR + ">",
    styleSheet(),
    "</style>" + styleLink + (noted ? RENDER_NOTE_META : "") + "</head><body><main data-container=\"Markdown document\">",
    typeof opts.note === "string" ? opts.note : (opts.readOnlyNote ? sourceNote(resolved) : ""),
    body,
    metadata,
    "</main>",
    containsMermaid ? "<script src=\"./" + MERMAID_ASSET + "\"></script><script>" + MERMAID_INIT + "</script>" : "",
    "</body></html>"
  ].join("\n");
  return {
    html: html,
    styleId: styleId,
    engine: outcome.html !== null ? "pandoc" : "marked",
    // The helper-log sentence, for callers that know the state folder.
    note: noted || outcome.reason === "failed" ? outcome.note : null
  };
}

function render(source, options) {
  return renderPage(source, options).html;
}

// One helper-log line per state directory and message for the life of this
// process. A rebuild re-renders on every source change, and a line per render
// would bury everything else in helper.log under one unchanging sentence.
var said = Object.create(null);
function sayOnce(dir, line) {
  var key = path.resolve(dir) + "\u0000" + line;
  if (said[key]) return;
  said[key] = true;
  try {
    require("./log.js").createEventLog({ dir: dir }).helperLog(line);
  } catch (err) {
    // Diagnostic only; a render that cannot log still renders.
  }
}

function copyFonts(dir) {
  var target = path.join(dir, FONT_ASSET_DIR);
  fs.mkdirSync(target, { recursive: true });
  FONT_ASSETS.forEach(function (name) {
    fs.copyFileSync(path.join(FONT_SOURCE_DIR, name), path.join(target, name));
  });
}

/**
 * @param {{noFollow?: boolean, background?: boolean}} [options] noFollow for a
 *   notes review: see readSource. background for the helper: see renderPage.
 *   A render that is not ready throws before anything is written.
 */
function writeArtifact(dir, sessionId, source, options) {
  var noFollow = !!(options && options.noFollow === true);
  stateDir.ensureReviewArtifactsRoot(dir, sessionId);
  var target = artifactPath(dir, sessionId, source);
  var prefix = assetPrefix(source);
  var registry = links.createRegistry({ mounts: keyedMount(prefix, path.resolve(source)) });
  var page = renderPage(source, { assetPrefix: prefix, links: registry, noFollow: noFollow, background: !!(options && options.background) });
  var html = page.html;
  if (page.note) sayOnce(dir, "markdown: " + page.note);
  if (html.indexOf("./" + MERMAID_ASSET) !== -1) {
    fs.copyFileSync(MERMAID_SOURCE, path.join(path.dirname(target), MERMAID_ASSET));
  }
  // The stylesheet is inlined, so the only thing the artifact still reaches for
  // is the type. Copying the faces beside it is what lets the file be opened
  // from disk, or moved somewhere with no helper running, and still look right.
  copyFonts(path.dirname(target));
  // A kept style travels with the file the same way: its checked stylesheet
  // and fonts are copied beside the artifact, so a page saved to disk still
  // shows it (R8). A page server never serves this copy. A style that is not
  // installed, or fails a rule, is copied as nothing, and a copy that cannot
  // be written never costs the render.
  if (page.styleId) {
    try { styles.copyBeside(dir, page.styleId, path.dirname(target)); }
    catch (err) {
      // The served page still shows the installed style; only a copy opened
      // from disk misses it, so it is said once rather than thrown.
      sayOnce(dir, "could not copy style " + page.styleId + " beside " + target + ": " +
        styles.clean((err && err.message) || String(err)));
    }
  }
  stateDir.writeAtomic(target, html);
  return {
    target: target,
    assetPrefix: prefix,
    assetRoot: path.dirname(path.resolve(source)),
    linkMounts: registry.added.slice(),
    linked: registry.linked.slice(),
    linkFilesPast: registry.past
  };
}

module.exports = {
  decodeEntities: decodeEntities,
  MARKDOWN_EXTENSIONS: MARKDOWN_EXTENSIONS,
  MERMAID_ASSET: MERMAID_ASSET,
  MERMAID_SOURCE: MERMAID_SOURCE,
  MERMAID_THEME: MERMAID_THEME,
  DOC_STYLE_ASSET: DOC_STYLE_ASSET,
  DOC_STYLE_ATTR: DOC_STYLE_ATTR,
  DOC_STYLE_SOURCES: DOC_STYLE_SOURCES,
  FONT_ASSET_DIR: FONT_ASSET_DIR,
  FONT_SOURCE_DIR: FONT_SOURCE_DIR,
  FONT_ASSETS: FONT_ASSETS,
  FILE_LIMIT: links.FILE_LIMIT,
  styleSheet: styleSheet,
  copyFonts: copyFonts,
  isMarkdown: isMarkdown,
  splitFrontmatter: splitFrontmatter,
  styleFromFrontmatter: styleFromFrontmatter,
  assetPrefix: assetPrefix,
  rewriteRelativeUrls: rewriteRelativeUrls,
  artifactPath: artifactPath,
  sourceNote: sourceNote,
  hasFencedDiv: hasFencedDiv,
  // Which engine renders right now, for a render cache's key.
  engineKey: pandoc.engineKey,
  prepare: prepare,
  within: pandoc.within,
  rendering: pandoc.busy,
  rendered: pandoc.settled,
  render: render,
  renderPage: renderPage,
  writeArtifact: writeArtifact
};
