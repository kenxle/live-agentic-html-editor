# vendor/stclair-doc-style

The St. Clair AI document style, and the three font families it asks for. This
is the default look for every new document LAHE puts in front of a reviewer:
rendered Markdown, and any HTML page an agent writes for review. A page that
already carries its own styles is never touched.

## What is here

| File | Where it came from |
| --- | --- |
| `system-tokens.css` | started as a copy of the personal repo's `lib/templates/system-tokens.css` (2026-09-30, `fbd13fcc`). LAHE's copy is now the official one, edited here |
| `document.css` | started as a copy of the personal repo's `lib/templates/document.css` (2026-09-30, `fbd13fcc`). LAHE's copy is now the official one, edited here. It has four components the personal copy lacks: links row, contents list, cross-reference line and status dot |
| `COMPONENTS.md` | written in this repo: an agent-facing catalog of every component class with minimal markup, built from `personal/docs/document-style-guide.md` and `personal/lib/templates/document-every-component.html`. Update it when a sync adds or renames a component |
| `lahe-markdown.css` | written in this repo, not a copy |
| `fonts/*.woff2` | Google Fonts, latin subset, fetched 2026-09-16 |
| `LICENSE` | SIL Open Font License 1.1, with all three font copyright lines |

On 2026-10-12 Ken decided that LAHE's copy of the style is the official one. The
personal repo's copy is no longer the source, so `system-tokens.css` and
`document.css` are edited here, and nothing is copied in from the personal repo.
The header comments in both files stay as written. The guide that explains the
style, `personal/docs/document-style-guide.md`, still lives in the personal repo
and may lag this folder.

`lahe-markdown.css` is LAHE's own layer, and it is thin on purpose. `document.css`
styles bare elements now: a class-free `ul` gets the sage dot, a class-free `ol`
gets the drawn numeral, and the table, blockquote, image and heading looks all
come from the base with no class needed. So the layer no longer restates any of
that. What it still carries is the part the base cannot know about: the
`@font-face` rules pointing at the vendored woff2 files, `color-scheme: light`,
ligatures off in code, the Mermaid block (a diagram is a `pre`, so it has to be
told not to look like a code block), LAHE's own furniture (`.frontmatter`,
`.lahe-readonly-note`, `.lahe-local-link`), the GFM task-list opt-out, the
tighter paragraph gap inside a list item, and the top margin on a nested list.

The layer sets no page column. `main` is a body child, so the base's one column
rule puts it in the 1080px column with the gutter, and the hero and the sections
inside it sit in that column. Two stylesheets each deciding the column is the
drift the style rebuild ended.

The renderer supplies the other half. `render()` in `src/server/rendering/markdown.ts`
reproduces the page shape that `personal/lib/scripts/build_styled_doc.py`
builds: the first H1 becomes a `<div class="hero">` title, everything up to the
first H2 is the lede inside it, and every H2 opens a numbered `section.sheet`.
The one class it still writes for the stylesheet is `.scrollx` around a table,
because the base does not wrap a bare table for horizontal scroll. When pandoc
is installed, the same page shape comes from the filter
`src/server/rendering/lahe_render.lua`, which also maps pandoc fenced divs onto the
components here (the table is in `COMPONENTS.md`, "Components in Markdown").
`.card` and `.cards` were added to `document.css` on 2026-10-18 for that
mapping. Mermaid gets
the palette through a theme object in that same file, since its theme variables
are read by JavaScript before any stylesheet exists and cannot be `var(--token)`;
each hex there is a token from `system-tokens.css`, named in a comment beside it.

## The fonts

Three variable woff2 files, latin subset, all under the SIL Open Font License.
Google's `css2` endpoint returns the same file for every weight of a family,
because each family ships as one variable font covering the range, so there are
three files rather than eight. Each `@font-face` declares the weight range.

| File | Family | Weights covered | Google Fonts version |
| --- | --- | --- | --- |
| `schibsted-grotesk-variable.woff2` | Schibsted Grotesk | 500 to 700 | v7 |
| `hanken-grotesk-variable.woff2` | Hanken Grotesk | 400 to 600 | v12 |
| `jetbrains-mono-variable.woff2` | JetBrains Mono | 400 to 500 | v24 |

The system fallback stacks in `system-tokens.css` stay in place, so a page that
cannot reach the files still gets a sane face rather than Times.

To update, fetch the `css2` URL in
`personal/lib/templates/document-skeleton.html` with a modern browser
User-Agent header so Google returns woff2 blocks, then fetch the `url(...)` out
of each latin block and copy the files over these. Update the versions above.

## Three decisions this folder records

1. **The fonts are vendored.** No network at runtime, which is the same rule
   that puts marked and mermaid here. They are not in `dependencies` and never
   will be.
2. **Light only.** The guide is a light system, so the Markdown renderer's old
   `prefers-color-scheme: dark` palette is gone and `color-scheme: light` is
   declared instead, which keeps the browser's own scrollbars and form controls
   on a light ground.
3. **One copy, two ways to reach it.** Rendered Markdown inlines the
   concatenated CSS, so a page saved to disk stays self-contained. An
   agent-authored HTML page links `./.lahe-doc-style.css`, which the static
   server resolves to these files from any served directory, the same basename
   fallback it already has for the Mermaid script. Fonts resolve the same way
   at `.lahe-fonts/<file>.woff2`.

`src/server/rendering/doc-style.ts` builds the bundle and names the served basenames;
`src/server/sites/page-answers.ts` holds the fallback.

## Paid styles attach after this base

This style is the base. A paid style does not replace it. It loads after it
and overrides its tokens, and the reviewer installs it with `lahe style add
<folder>`. Installed styles live in the state folder, not in this one. How they
are checked, served and carried by a page is in `docs/ongoing/STYLES.md`.
