---
read-when: Changing a file in src/browser/review-layer/protection/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/protection/`: keeping an open edit safe, and what Lahe draws on the page

This folder holds two things. The open edit: `protect.ts`, `page-guard.ts`, `morph-frameworks.ts`, `region-key.ts`, `caret-offset.ts`, `block-snapshot.ts` and `run-snapshot.ts`. What Lahe draws: `highlight.ts`, `highlight-names.ts`, `surface-names.ts`, `whole-paint.ts`, `painted-ranges.ts`, `passing-marks.ts`, `page-stylesheet.ts`, `surface.ts`, `page-scheme.ts` and `typing-fence.ts`. The old paths `src/layer/protect.js` and `src/layer/highlight.js` forward here until the finishing slice of the [TypeScript migration](../../features/20261112.01_typescript_migration/parts/target_layout.md).

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `protect.ts` and the files beside it: the open edit

Three layers, because each fails alone. An attribute asks the framework to leave the block. A canceled event stops one that asks first. A copy puts the block back after one that does neither. Turbo needs the second even with the first: it skips a marked element only when the new page has it too. Lahe does not work out which framework a page runs: an attribute a framework does not know does nothing, and a wrong guess costs the reviewer their caret, so it writes and listens for all of them. `protection_layers.spec.js` turns on one layer at a time, or a run could not say which one saved the caret.

The veto covers any element that contains the block. Morphing a frame above it destroys it just the same.

A whole block is never written to. The caret in use is right and the copy is out of date: `selectionchange` arrives as a task, a page change as a microtask, so a change in between once put the caret back where it had been, and a typed sentence went in at the front of the paragraph.

What the page tried to say is kept before it is written over. Otherwise an agent that rewrote this very block is swallowed: the page holds the reviewer's words, the record holds the same, and nothing says the source moved. A block that is whole and only lost its caret is put back too, and nothing is kept: the page said nothing new. A block the page built new is not a change to this block; it is the server's own version.

Protection does not know replay. It tells whoever listens that an edit was released, and throws if nobody does, because the commit pass is what puts the words into the page for good. The old path `src/layer/protect.js` loads replay for that reason, so a unit test that loads only the editor still has a listener. The hand-over waits until no write is open; a pass asked for during a write is refused.

A restore gives the whole editing surface back, not only the words. A rebuilt block is ordinary page markup, with nothing editable on it, and a restore of the text alone works for exactly one keystroke. `onRestore` is where the editor moves its session onto the new elements.

### `page-guard.ts`: what is read, and when

Typing reads one block. It used to read all of them, four times a key. The browser's own list of changes says where a change landed: the guard walks up from each one and hands over every element it passed, and a block that is not among them is not read. An attribute the page changes is not in that list, so it is seen when its block next changes; an explicit `snapshot()` reads everything.

Taking the list at a key means the observer is not called for it afterwards. So the guard takes it only when the key was in the open edit, and if a block is off the page at that moment it runs the repair itself, one microtask later.

The caret is also read on `pointerup`. `selectionchange` arrives as a task, so a redraw right after a click once sent the caret back to where it was before the click.

If the edit is off the page and cannot be found, its copy is kept and each page change tries again. A key typed beside it does not read the lost blocks, so what the page did to them never replaces the reviewer's words. The changes that came while it was lost are used up, and nothing inside a detached block is observed at all, so an edit whose last check did not end well (`isUnsure`) is read whole at the next one.

### `region-key.ts`, `caret-offset.ts`

A rebuild makes a new element, so a block is remembered by an attribute the page's own markup carries, and the caret by a number of characters. A name Lahe had to make itself does not come back with a rebuild; then the editor's own `refind` looks for the block by its words. A value with a quote in it is passed over, because escaping it in a selector differs between browsers.

A caret may sit in an element and not in its text, beside a `br` or a bold word. It counts the text before it.

### `block-snapshot.ts`, `run-snapshot.ts`

A single block is still edited alone in old records, list items, table cells, terms and captions. Its copy is put back as it was. A run is rebuilt after its anchor. The page's server has never heard of the new blocks, so a redraw drops all of them.

A run block counts as damaged when its markup changed, not only its words: a redraw that kept the words and dropped the bold was once taken as the truth by the next copy. The new blocks are made before anything is removed, so a block that cannot be made leaves the page as it was. A block the page's own rules refuse keeps its tag and its cleaned markup. A rebuilt block goes through the run allowlist, which trims it, so the spaces at its two ends are added again as text nodes: without them a space typed just before a redraw was lost. The anchor is the page's own and may hold a link, so it is cleaned, not rebuilt, and its spaces stay: folded, a space typed just before the redraw was gone, and the next word ran into the last.

## What Lahe may do to the reviewer's page

One stylesheet, one host element, and names in the browser's highlight registry. No page element is ever wrapped, given a class or changed to draw something: a wrapper is a change the agent would find in its source and replay would find in its way. `::highlight()` rules work only from a stylesheet of the page, which is why there is one. It also says what `<not-bold>` and `<not-italic>` mean, which only an element Lahe put there can match, and hides the focus ring of the element a writing session made editable.

A browser with no CSS Custom Highlight API gets everything but the marks: `paint` answers null and tells once, and one chip says that comments are saved and sent but not marked (`HIGHLIGHTS_UNSUPPORTED`). It once threw, and after the first comment every load left a rail that did nothing and sent nothing. `teardown` removes the names from the registry too, so nothing is left behind.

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

One host for the rail, the boxes, the zoom view and the toasts, with a closed root. Whoever asks gets the one there is, on the page or not. It once threw when the host was off the page, so a gesture in that moment died, and it looked for the host by id, so a page's own element with that id stopped Lahe. When a page's rebuild removes it, `boot/surface-keeper.ts` puts the same element back: a new one would leave the reviewer's open box in the old. Its style is inline, and print and Present mode hide it by one rule each against `:host`, inside the root, so the page gets no second stylesheet. A style kept for a root that is gone is made again.

## `page-scheme.ts`

The page decides, not the system: a white page on a dark Mac gets a light rail.

## `typing-fence.ts`

From outside a closed root, a key pressed in a field looks as if it came from the host, so the page's shortcut handlers cannot tell the reviewer is typing: a space in a comment advanced a slide. Every closed root needs its own fence, nested ones too, because the outer root sees only the inner host. It listens on the way up, so the field's own handlers have run, and it never prevents the default. Keys on buttons pass through.
