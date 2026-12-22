---
read-when: Changing a file in src/browser/review-layer/protection/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/protection/`: what Lahe draws on the page, and how it stays out of the way

This folder holds `highlight.ts`, `highlight-names.ts`, `surface-names.ts`, `whole-paint.ts`, `painted-ranges.ts`, `passing-marks.ts`, `page-stylesheet.ts`, `surface.ts`, `page-scheme.ts` and `typing-fence.ts`. The old path `src/layer/highlight.js` forwards here until the finishing slice of the [TypeScript migration](../../features/20261112.01_typescript_migration/parts/target_layout.md).

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## What Lahe may do to the reviewer's page

One stylesheet, one host element, and names in the browser's highlight registry. No page element is ever wrapped, given a class or changed to draw something: a wrapper is a change the agent would find in its source and replay would find in its way. `::highlight()` rules work only from a stylesheet of the page, which is why there is one. It also says what `<not-bold>` and `<not-italic>` mean, which only an element Lahe put there can match, and hides the focus ring of the element a writing session made editable.

A browser with no CSS Custom Highlight API fails loud: `paint` throws and names the API rather than leaving comments silently unpainted. `teardown` removes the names from the registry too, so nothing is left behind.

## `highlight.ts`, `highlight-names.ts`, `surface-names.ts`

`highlight.ts` puts the pieces together and is the only module that touches `CSS.highlights`, `Highlight` and `window`. With no window it still loads and answers as with no document, because unit tests load the old callers in Node.

The names start with `lahe-`, so a page using the API itself cannot collide with ours. The marks on the page are the rail's indigo, not its amber: amber means "this needs you", and a commented passage does not. The changed mark is the one yellow, and it means the agent, always. The page's own changes never get it. The probable mark is the comment wash at less than half its strength with a dashed underline, because a guess must not look like a find; background and text decoration are the two properties all three engines paint.

`setActive` takes only `false`, and only turns an active mark back. Closing a box used to turn a probable mark into a comment mark, so a guess looked certain until the next pass. The way from probable to certain is a new `paint` with the comment name, after the element was found.

## `painted-ranges.ts`

The registry holds live ranges, which the browser moves with the text. Each paint touches its own range: rebuilding a name for each paint made 4,000 changed blocks cost 8 million steps. A page may clear the registry, so Lahe compares its own set before each change. While hidden (Present mode) every mark is remembered and none is registered, so a paint made during a talk does not reach the projector and nothing is resolved again on the way back.

Each range belongs to one id within a name; every caller makes its own. Emphasis reuses a comment's range under another name, which is why emphasis does not change the mark under it.

## `passing-marks.ts`

The clock starts at the first frame, because a mark is made at the busiest moment of a load, and on a loaded Mac its time was over before it was drawn. Marks made before that frame share it and one set of timers: after an agent's rewrite there can be 4,000 of them. The fade is three rules of falling strength, not a transition, because engines do not animate a highlight reliably. With reduced motion the steps are skipped.

## `whole-paint.ts`

A one-line comment saved against `main` once washed the whole document. The check asks for two blocks of words, so a short quote in a long paragraph still shows. It compares the length first, since that is the cheap half. Replay also asks it before taking a stamp as a certain place, so a record the highlighter would never paint is reported lost rather than found and bare.

## `page-stylesheet.ts`

The colors sit inside `@media not print`, not in a print rule that undoes them: a highlight has no "no color" to go back to. The room at the bottom of the page for free writing is a `:root::after` rule and never a node, so an open edit never sees it as a page change; its height is set through the CSSOM so a scroll is cheap. A page that replaces its whole `head` takes the sheet with it, so the sheet is asked whether it is still in the document.

## `surface.ts`

One host for the rail, the boxes, the zoom view and the toasts, with a closed root. A second one throws, because that would mean two rails. When a page's rebuild removes it, `index.js` puts the same element back: a new one would leave the reviewer's open box in the old. Its style is inline, and print and Present mode hide it by one rule each against `:host`, inside the root, so the page gets no second stylesheet. A style kept for a root that is gone is made again.

## `page-scheme.ts`

The page decides, not the system: a white page on a dark Mac gets a light rail.

## `typing-fence.ts`

From outside a closed root, a key pressed in a field looks as if it came from the host, so the page's shortcut handlers cannot tell the reviewer is typing: a space in a comment advanced a slide. Every closed root needs its own fence, nested ones too, because the outer root sees only the inner host. It listens on the way up, so the field's own handlers have run, and it never prevents the default. Keys on buttons pass through.
