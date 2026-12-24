/*
read-when: Changing how Markdown pages render (diagrams, lists, fonts, tables), or when a rendered page looks wrong.
*/

"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { test, expect, startStaticServer } = require("../helpers");
const markdown = require("../../src/server/rendering/artifact.ts");

test("a fenced Mermaid flowchart renders as a diagram in generated Markdown HTML", async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-markdown-browser-"));
  const state = path.join(root, "state");
  const source = path.join(root, "SKILL.md");
  fs.writeFileSync(source, [
    "# Feature flow",
    "",
    "```mermaid",
    "flowchart TD",
    "  P0[Setup] --> P1[Review]",
    "```"
  ].join("\n"));
  const artifact = markdown.writeArtifact(state, "s_browser", source);
  const server = await startStaticServer({ root: path.dirname(artifact.target), label: "markdown-render" });

  try {
    await page.goto(server.origin + "/" + path.basename(artifact.target));
    await expect(page.locator(".mermaid svg")).toBeVisible();
    await expect(page.locator(".mermaid")).toContainText("Setup");
    await expect(page.locator("pre code")).toHaveCount(0);

    // Mermaid picks its own lavender unless it is handed a palette, and the
    // stylesheet cannot reach inside the SVG it draws. #ECECFF is that stock
    // fill; #e6effc is cobalt-tint, which is what the theme asks for.
    const fills = await page.evaluate(() => Array.from(
      document.querySelectorAll(".mermaid svg rect, .mermaid svg polygon"),
      (node) => getComputedStyle(node).fill
    ));
    expect(fills.length).toBeGreaterThan(0);
    expect(fills).not.toContain("rgb(236, 236, 255)");
    expect(fills).toContain("rgb(230, 239, 252)");
  } finally {
    await server.close();
  }
});

// The point of the structure pass: a rendered document is built out of the
// document style's own components, so document.css's chrome applies without
// this repo restating any of it. The hanging rule over a section head is the
// visible half of that, and it comes from a stylesheet we never edit.
test("a rendered section carries document.css's hanging rule", async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-markdown-sheet-"));
  const state = path.join(root, "state");
  const source = path.join(root, "REPORT.md");
  fs.writeFileSync(source, [
    "# Replay branches",
    "",
    "A lede paragraph.",
    "",
    "## The clean path",
    "",
    "Text."
  ].join("\n"));
  const artifact = markdown.writeArtifact(state, "s_sheet", source);
  const server = await startStaticServer({ root: path.dirname(artifact.target), label: "markdown-sheet" });

  try {
    await page.goto(server.origin + "/" + path.basename(artifact.target));
    await expect(page.locator("div.hero h1")).toHaveText("Replay branches");
    await expect(page.locator("section.sheet")).toHaveCount(1);
    await expect(page.locator("section.sheet .sheet-head .n")).toHaveText("Section 1");
    // --divider is 2px solid ink, and it is the only border on the head.
    await expect(page.locator("section.sheet .sheet-head"))
      .toHaveCSS("border-top", "2px solid rgb(31, 30, 26)");
  } finally {
    await server.close();
  }
});

// The page column and the list looks now come from document.css, which styles
// bare elements. Two things only a browser can answer: that a class-free list
// gets the sage dot, and that a task list does not, in both shapes marked
// emits. A loose task item (blank lines between items) puts the checkbox
// inside a paragraph, and the first pass at this missed it, so the item wore a
// dot and a checkbox at once.
test("a bare list takes the dot, a task list takes the checkbox, and the page sits in one column", async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-markdown-lists-"));
  const state = path.join(root, "state");
  const source = path.join(root, "LISTS.md");
  fs.writeFileSync(source, [
    "# Lists",
    "",
    "A lede.",
    "",
    "## Items",
    "",
    "- a bare bullet",
    "",
    "- [ ] a tight task",
    "- [x] a tight done task",
    "",
    "Prose between the two lists.",
    "",
    "- [ ] a loose task",
    "",
    "- [x] a loose done task"
  ].join("\n"));
  const artifact = markdown.writeArtifact(state, "s_lists", source);
  const server = await startStaticServer({ root: path.dirname(artifact.target), label: "markdown-lists" });

  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(server.origin + "/" + path.basename(artifact.target));

    const measured = await page.evaluate(() => {
      const bullet = document.querySelector("main ul:not([class]) li");
      const tasks = Array.from(document.querySelectorAll("main li"))
        .filter((li) => li.querySelector("input[type=checkbox]"))
        .map((li) => getComputedStyle(li, "::before").content);
      return {
        bulletMarker: getComputedStyle(bullet, "::before").width,
        bulletFill: getComputedStyle(bullet, "::before").backgroundColor,
        taskMarkers: tasks,
        mainWidth: Math.round(document.querySelector("main").getBoundingClientRect().width),
        mainPad: getComputedStyle(document.querySelector("main")).paddingLeft,
        overflow: document.documentElement.scrollWidth
      };
    });

    expect(measured.bulletMarker).toBe("7px");
    expect(measured.bulletFill).toBe("rgb(99, 122, 99)");
    expect(measured.taskMarkers.length).toBe(4);
    expect(measured.taskMarkers.every((value) => value === "none")).toBe(true);
    // --maxw is 1080 and --gutter is 28, declared once, by the page rule in
    // document.css. A second column anywhere would show up here.
    expect(measured.mainWidth).toBe(1080);
    expect(measured.mainPad).toBe("28px");
    expect(measured.overflow).toBe(1280);
  } finally {
    await server.close();
  }
});

// The style is inlined into a rendered artifact, but the faces are not: they
// are three files copied beside it. This is the check that the copy lands and
// the browser actually uses them, rather than falling back to system-ui and
// nobody noticing until a document looks wrong in front of Ken.
test("a rendered document is set in the vendored faces", async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-markdown-fonts-"));
  const state = path.join(root, "state");
  const source = path.join(root, "REPORT.md");
  fs.writeFileSync(source, ["# A rendered heading", "", "One paragraph of body copy.", "", "`inline code`"].join("\n"));
  const artifact = markdown.writeArtifact(state, "s_fonts", source);
  const server = await startStaticServer({ root: path.dirname(artifact.target), label: "markdown-fonts" });

  try {
    await page.goto(server.origin + "/" + path.basename(artifact.target));
    await page.evaluate(() => document.fonts.ready);

    const heading = page.locator("h1");
    await expect(heading).toHaveCSS("font-family", /^"?Schibsted Grotesk"?/);
    await expect(page.locator("code")).toHaveCSS("font-family", /^"?JetBrains Mono"?/);

    // toHaveCSS only proves the declaration won. This proves the woff2 loaded.
    const loaded = await page.evaluate(() => ({
      display: document.fonts.check('600 20px "Schibsted Grotesk"'),
      body: document.fonts.check('400 17px "Hanken Grotesk"'),
      mono: document.fonts.check('400 15px "JetBrains Mono"')
    }));
    expect(loaded).toEqual({ display: true, body: true, mono: true });
  } finally {
    await server.close();
  }
});

// The other half of the "one copy, two ways to reach it" decision. A page an
// agent wrote for review links ./.lahe-doc-style.css, and the directory it sits
// in has no such file. The helper answers it from the vendored copy, the same
// basename fallback the Mermaid script already relies on.
test("an agent-authored page gets the document style from the helper", async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-doc-style-"));
  const state = path.join(root, "state");
  fs.writeFileSync(path.join(root, "page.html"), [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>Options</title>',
    '<link rel="stylesheet" href="./.lahe-doc-style.css">',
    "</head><body><main><h1>Three options</h1><p>Pick one.</p></main></body></html>"
  ].join("\n"));

  // The helper serves the page at its stable address, as `lahe review` would.
  const service = require("../../src/server/main.ts");
  const helper = await service.serve({ port: 0, stateDir: state, quiet: true, pagesPort: 0 });
  try {
    const bound = helper.sites.bind({ root: fs.realpathSync(root), mode: "folder", entry: "page.html" });
    const origin = "http://" + bound.name + ".lahe.localhost:" + helper.pagesPort;

    const css = await page.request.get(origin + "/.lahe-doc-style.css");
    expect(css.status()).toBe(200);
    expect(css.headers()["content-type"]).toMatch(/^text\/css/);
    expect(await css.text()).toContain("--ink:#1f1e1a");

    const font = await page.request.get(origin + "/.lahe-fonts/schibsted-grotesk-variable.woff2");
    expect(font.status()).toBe(200);
    expect(font.headers()["content-type"]).toBe("font/woff2");

    await page.goto(origin + "/page.html");
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator("h1")).toHaveCSS("font-family", /^"?Schibsted Grotesk"?/);
  } finally {
    await helper.close();
  }
});

// LAHE-inline-code-forces-sideways-scroll: a long path in inline code in a
// heading widened the page at phone width (784px and 810px pages in a 390px
// viewport on the Seneschal walk), because only p, li and dd wrapped anywhere.
// Set LAHE_SHOTS_DIR to keep a screenshot of the page; the gate writes none.
test("a long path in inline code wraps at phone width instead of widening the page", async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-markdown-phone-"));
  const state = path.join(root, "state");
  const source = path.join(root, "REPORT.md");
  const long = "docs/features/20261014.01_seneschal_report/scripts/build_the_report_from_the_walk_output.py";
  fs.writeFileSync(source, [
    "# Fix `" + long + "`",
    "",
    "A lede with `" + long + "` in it.",
    "",
    "## Where `" + long + "` runs",
    "",
    "| `" + long + "` | What |",
    "| --- | --- |",
    "| `" + long + "` | the build |"
  ].join("\n"));
  const artifact = markdown.writeArtifact(state, "s_phone", source);
  const server = await startStaticServer({ root: path.dirname(artifact.target), label: "markdown-phone" });

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(server.origin + "/" + path.basename(artifact.target));
    await expect(page.locator("div.hero h1 code")).toHaveCount(1);
    const widths = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      h1: document.querySelector("div.hero h1").scrollWidth,
      h2: document.querySelector("section.sheet h2").scrollWidth
    }));
    expect(widths.page, JSON.stringify(widths)).toBeLessThanOrEqual(widths.viewport);
    expect(await page.locator("div.hero h1 code").evaluate((el) => getComputedStyle(el).overflowWrap)).toBe("anywhere");
    // In a table the column sizing td chose stays as it was.
    expect(await page.locator("td code").evaluate((el) => getComputedStyle(el).overflowWrap)).toBe("break-word");
    expect(await page.locator("th code").evaluate((el) => getComputedStyle(el).overflowWrap)).toBe("break-word");
    if (process.env.LAHE_SHOTS_DIR) {
      await page.screenshot({ path: path.join(process.env.LAHE_SHOTS_DIR, "phone_inline_code.png"), fullPage: true });
    }
  } finally {
    await server.close();
  }
});

// LAHE-style-print-wide-tables: on paper .scrollx cannot scroll, so a wide
// table printed cut off at the margin, and one long path pushed the other
// columns off the page. Set LAHE_SHOTS_DIR to keep the PDF.
test("a wide table fits the printed page, breaking code but not words", async ({ page }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lahe-markdown-print-"));
  const state = path.join(root, "state");
  const source = path.join(root, "WIDE.md");
  const long = "docs/features/20261014.01_seneschal_report/scripts/build_the_report_from_the_walk_output_and_more.py";
  fs.writeFileSync(source, [
    "# Wide table",
    "",
    "| File | Owner | Purpose |",
    "| --- | --- | --- |",
    "| `" + long + "` | forge | builds the report |"
  ].join("\n"));
  const artifact = markdown.writeArtifact(state, "s_print", source);
  const server = await startStaticServer({ root: path.dirname(artifact.target), label: "markdown-print" });

  try {
    // About a Letter page's printable width at 96 dpi.
    await page.setViewportSize({ width: 700, height: 900 });
    await page.goto(server.origin + "/" + path.basename(artifact.target));
    await page.emulateMedia({ media: "print" });
    const fit = await page.evaluate(() => {
      const box = document.querySelector(".scrollx");
      return {
        overflow: getComputedStyle(box).overflowX,
        table: box.querySelector("table").getBoundingClientRect().width,
        box: box.getBoundingClientRect().width
      };
    });
    expect(fit.overflow, JSON.stringify(fit)).toBe("visible");
    expect(fit.table, JSON.stringify(fit)).toBeLessThanOrEqual(fit.box + 1);
    // Words break only between words: a header split mid-word is worse than a long row.
    expect(await page.locator("th").first().evaluate((el) => getComputedStyle(el).overflowWrap)).not.toBe("anywhere");
    expect(await page.locator("td").last().evaluate((el) => getComputedStyle(el).overflowWrap)).not.toBe("anywhere");
    if (process.env.LAHE_SHOTS_DIR) {
      await page.pdf({ path: path.join(process.env.LAHE_SHOTS_DIR, "print_wide_table.pdf"), format: "Letter" });
    }
  } finally {
    await server.close();
  }
});
