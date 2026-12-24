---
read-when: Changing the default document style, or tracing how it was built.
---

# Default document style build

Board row: `LAHE-default-doc-style` in `docs/BULLETIN.md` (Ken, 2026-09-11).
Kicked off 2026-09-16. This file is the spec the builder works from and the
progress record. The board row keeps the "why"; this file keeps the "how". Paths are as of
then, before the source became TypeScript.

## What changes

Every new document LAHE puts in front of Ken gets the St. Clair AI document
style instead of the system-font default. Two surfaces:

1. Rendered Markdown (`src/server/rendering/markdown.ts`). The inline stylesheet is
   replaced with the vendored style.
2. Agent-authored HTML review pages. The lahe skill and AGENTS.md tell an agent
   to link one stylesheet that the helper serves beside any page.

Pages that already carry their own styles are never touched.

## Decisions (made 2026-09-16, the board row left these open)

- **Fonts are vendored.** Schibsted Grotesk (500, 600, 700), Hanken Grotesk
  (400, 500, 600), JetBrains Mono (400, 500), latin subset, woff2. All three are
  SIL Open Font License. No network at runtime. The `@font-face` rules point at
  the same served basenames as the stylesheet. System faces stay as fallbacks.
- **Light only.** The style guide is light only. The renderer drops its
  `prefers-color-scheme: dark` palette. `color-scheme: light` is declared so the
  browser's form controls and scrollbars match.
- **One vendored copy, two ways to reach it.** The CSS lives under
  `vendor/stclair-doc-style/`. Rendered Markdown inlines it, so a page saved to
  disk stays self-contained. For agent-authored pages the static servers also
  serve it at the fixed basename `.lahe-doc-style.css` from any directory,
  using the same basename fallback `page_routes.js` already has for the
  Mermaid script (around line 525). Fonts are served the same way at
  `.lahe-fonts/<file>.woff2`.

- **A file-name title is chrome.** A Markdown file with no `#` heading shows its file name as the hero title. `marked-body.ts` marks that `h1` (`data-lahe-file-title`) so free writing never counts it as a content block. On a blank notes page the first run goes after it. See `docs/ongoing/FREE_WRITING.md`.

## Source of truth for the style

Since 2026-10-12 this repo's `vendor/stclair-doc-style/` is the official
International Style (Ken's call). Edit the style here. Other builders read it
from here at build time: feature-forge's doc build inlines it on every build,
and the research-report build is a board row to follow. The personal repo's
`lib/templates/` copy is legacy until the Personal board row that moves its
users over is done. New reusable parts go in as components and get a line in
`vendor/stclair-doc-style/COMPONENTS.md` (the links row `.toplinks`, the
contents list, the cross-reference `.xref` and the status dots came in that
way, pull request 60).

The prose spec is still `personal/docs/document-style-guide.md`.

## The Markdown adaptation

marked emits bare elements with no classes. `document.css` styles classed
components (`ul.dot`, `table.boxed`, `.sheet`, `.wrap`). So the vendored copy is
three files:

- `system-tokens.css`: taken whole, header included, never edited locally.
- `document.css`: taken whole.
- `lahe-markdown.css`: LAHE's own layer, written for this build. Maps bare
  elements onto the guide's components:
  - `body > main`: one reading column, `max-width: var(--read)` (68ch),
    centred, declared in exactly one place. Ken's rule from the style review:
    the column was once declared in five places and drifted.
  - `table`: the boxed look. Full borders, cobalt-tint header row, no zebra.
  - `ul`: sage dot bullets. `ol`: the guide's numbered list.
  - `blockquote`: the tinted panel (sage tint), not a single-side border.
  - `pre`, `code`: JetBrains Mono on cobalt tint.
  - `h1` to `h4`: Schibsted Grotesk 600, sentence case is the author's job.
  - `a`: `--link`, underline 1px, offset 3px.
  - `.frontmatter`, `.lahe-readonly-note`, `.lahe-local-link`: restyled with
    tokens (ink-faint text, rule-coloured lines). Keep the class names; tests
    and the layer look for them.
  - `.mermaid`: transparent background, centred, `svg` max-width 100%. Mermaid
    must keep rendering.
- No em dashes, pills, gradients, shadows, all caps, or single-side coloured
  borders anywhere in the new CSS.

## Files to touch

- `vendor/stclair-doc-style/` (new): the three CSS files, `fonts/` with the
  woff2 files, `LICENSE` (OFL text for the fonts; the CSS is Ken's own), and
  `README.md` naming the source path, copy date, font versions, and the
  light-only decision.
- `src/server/rendering/markdown.ts`: replace the inline `<style>` block with the
  concatenated vendored CSS plus `@font-face` rules; export the asset
  basenames the way `MERMAID_ASSET` is exported; copy fonts beside the artifact
  in `writeArtifact` the way the Mermaid script is copied.
- `src/service/page_routes.js`: extend the basename fallback so
  `.lahe-doc-style.css` and `.lahe-fonts/*` resolve to the vendored files from
  any served directory.
- `test/unit/server/rendering/markdown.test.ts`: the `max-width:52rem` assertion goes;
  assert the tokens are present (`--ink:#1f1e1a`, `--purple:#46188c`) and that
  no `prefers-color-scheme` rule remains.
- `test/browser/markdown_render.spec.js`: a Mermaid fixture still renders an
  `svg`; the served `.lahe-doc-style.css` returns `text/css`; a heading's
  computed font-family starts with Schibsted Grotesk (proves the woff2 loaded).
- `AGENTS.md` and `~/.claude/skills/lahe/SKILL.md`: a short "authoring a page
  for review" rule: a new HTML page written to be looked at links
  `./.lahe-doc-style.css` and nothing else for base styling; an existing styled
  page is left alone. Not the contract text; this is authoring guidance, not
  reply workflow.
- `CLAUDE.md` vendor list: add the new folder and the fonts.
- `docs/BULLETIN.md`: tick the row when done, with the three decisions noted.

Not touched: `src/shared/manifest.js` (nothing new under `src/`),
`src/shared/review_format.js`, `dist/` (the orchestrator rebuilds it).

## Gate

`npm run gate:builder`. The builder does not commit `dist/`.

## Progress

- 2026-09-16: spec written, builder dispatched in a worktree.
- 2026-09-16: built on branch `worktree-agent-a8224ae010a3fc21b`. Everything in
  "Files to touch" is done, including the fonts: the network was reachable, so
  three latin-subset woff2 files are vendored for real. One thing worth knowing
  that the spec did not anticipate. Google's `css2` endpoint returns the SAME
  file for every weight of a family, because each of the three ships as one
  variable font covering the range, so `fonts/` holds three files rather than
  eight and each `@font-face` declares a weight range. The other departure:
  `document.css` opens with an `@import` of `system-tokens.css`, which is wrong
  once the files are concatenated, since an `@import` has to come before every
  other rule. `doc-style.ts` drops that line as it reads, so the vendored copies
  stay byte-identical to the personal repo's. `npm run gate:builder` is green.
- 2026-09-16: Ken reviewed that first pass and said it was not close enough to
  his reference document. The gap was not type or colour, both of which had
  landed. It was structure. His reference pages are built by
  `personal/lib/scripts/build_styled_doc.py`, which turns a document into a
  hero and a run of numbered sections; ours was still one long column of bare
  tags with a stylesheet over it.

  `render()` now does what that script does, in JavaScript:

  - the first H1 becomes the title inside `div.wrap.hero`, and everything up to
    the first H2 is the lede inside it
  - every H2 opens a `section.sheet` with a `.sheet-head` carrying the heading
    and a `Section N` label, numbered from 1
  - the first section gets the extra `first` class only when there is no lede,
    which is what pulls the hanging rule up under the title
  - every table is wrapped in `div.scrollx`, and every unordered list gets
    `class="dot"`

  The split is done on marked's token array, not with regexes over the rendered
  HTML the way the Python does it. That is the one deliberate departure, and it
  is what makes a `## ` line inside a fenced code block safe by construction: it
  is a code token, so it cannot open a section. The list and table classes go on
  through `renderer.list` and `renderer.table` for the same reason.

  `lahe-markdown.css` gave the page column back. It used to set a reading
  column on `body > main`, which now fights the hero and the sections, both of
  which carry the 1080px column and the inset themselves from `document.css`.
  What is left in our layer is the gaps: the reading measure on prose inside a
  section, rhythm for h3 and h4, a bottom margin on `.scrollx`, and the hero's
  inset for the read-only note (above the hero) and the frontmatter (after the
  last section, since 2026-11-05), which have no component around them. The dot-bullet rules are gone, since
  `document.css` draws them now.

  Mermaid was still drawing in its stock lavender next to a cobalt and sage
  page. Its theme variables are read by JavaScript before any stylesheet
  exists, so they cannot be `var(--token)`. `MERMAID_THEME` in `doc-style.ts`
  carries the hexes with a comment naming the token each one came from, and
  `securityLevel: "strict"` is unchanged.

  Tests: the unit suite gained the page shape (hero, section count, numbering,
  the fenced `## `, `.scrollx`, `ul.dot`, the `first` class, inline markup in a
  heading, a document with no H1). Three older assertions moved with the code:
  two that looked for a bare `<ul>` now look for `ul.dot`, and the one that
  proved LAHE's layer sorts last used `body > main`, which this change removes.
  The browser lane gained the two checks only a browser can answer: that
  `document.css`'s hanging rule lands on a rendered section head, and that a
  Mermaid node is filled with cobalt-tint rather than the stock lavender.

- 2026-09-16, later: the style system rebuild landed in the personal repo, and
  this repo took it whole. Spec:
  `docs/features/20260916.01_doc_style_refresh/01_spec_doc_style_refresh.md`.

  The rebuilt `document.css` styles BARE elements, and declares the column once
  as a rule about the page: every direct child of the body gets `--maxw` and
  `--gutter`. So the two halves swapped jobs. `main` is a body child, so the
  base now gives the page its 1080px column and its 28px inset, and the hero
  and the sections sit inside it rather than each carrying a column of their
  own. A class-free `ul` gets the sage dot, a class-free `ol` gets the drawn
  numeral, and the headings, tables, blockquotes and images all have a house
  look with no class needed.

  `lahe-markdown.css` dropped everything the base now does: the column, every
  font size, the heading margins, the list look, the table look, the blockquote
  look, the image radius, the `hr`. What is left is the faces, `color-scheme`,
  ligatures off in code, the Mermaid block, LAHE's own furniture, the task-list
  opt-out, the paragraph gap inside a list item, and the nested-list margin.

  Two look changes are decisions, not fallout: a table is the base's naked
  ruled table rather than the boxed cobalt-header one, and a blockquote is the
  base's hairline quote rather than a sage tint. Both are the guide's defaults.

  The renderer stopped writing classes: `class="dot"` now opts a list OUT of
  the house look, and `.wrap` was a column the hero no longer needs, so the
  hero is `<div class="hero">`. `.scrollx` stays, because the base does not
  wrap a bare table for horizontal scroll.

  Measured in Chromium at 1280px, on a document served through `lahe review`:
  `main` 1080 wide with a 28px inset, the hero and all three sections 1024 wide
  inside it, the hanging rule 2px solid ink on every section head, a section
  paragraph at 647px (the 68-character measure), the bullet marker a 7px sage
  dot, no dot on a task item, the image clamped to the measure, and no page
  overflow. A document with no H1 and one with no H2 measure the same.

  One bug found by measuring: marked renders a loose task list (blank lines
  between items) with the checkbox inside a paragraph, so an opt-out that only
  names `li > input` leaves that item wearing a dot and a checkbox at once. The
  selector names both shapes now, and a browser test pins it.

  Open question for Ken: a Markdown image is always wrapped in a paragraph, and
  the base gives prose the reading measure, so an image renders at 647px rather
  than the full 1024px column. That is the base's behaviour, not this repo's.
