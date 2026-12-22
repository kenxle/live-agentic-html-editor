---
read-when: Building or reviewing slice B10 of the TypeScript migration.
---

# B10 spec: comments, rebuilt as twenty-one modules

This slice converts `src/layer/comments.js`: how a reviewer points at something, opens a box, types, sends, adds to and deletes a comment. It is a rebuild to the behavior below, test first, not a translation.

**The rule everything serves.** A word the reviewer typed is never lost. Today it can be, in the ways section 7 lists (D1 to D5). Each was reproduced by running the old code.

Statements are numbered by subject: W (words), T (what a comment is tied to), O (what is offered), B (the box), K (keys and buttons), N (a card's own note), Q (painting again), L (lists, listeners and leaving).

Sources read whole: `CLAUDE.md`; the architecture, the plan, the target layout and the progress page; the B4 spec; `B2.md` to `B4.md`; `docs/ongoing/code/README.md` and the folder docs of the layer, `review/`, `editing/` and `protection/`; `PERFORMANCE.md`; `BRAND.md`; `item_lifecycle.md`, `review_round_trip.md`, `finding_the_region.md`; `comments.js`; every caller of every export. Read in part, where they touch comments: the B2, B3 and B5 specs, the docs of `storage/` and `rail/`, `FINGERPRINTING.md`, `STYLE_GUIDE.md`, `OUTBOX_COALESCING.md`, `BULLETIN.md`. Sections 4, 7 and 9 say what was run. Line numbers are from `c87dbcfe`.

## 1. Scope

| Old file | Lines | Code lines | Registers as |
| --- | --- | --- | --- |
| `src/layer/comments.js` | 3,454 | 2,050 | `comments` |

New modules, all in `src/browser/review-layer/review/`. None shares a name with a B5b module. Each stays under 400 lines, so SP1 has nothing to split here.

| Module | One job | Part |
| --- | --- | --- |
| `quote-text.ts` | Comparing the reviewer's words with the page's, and pointing a character back at its place | a |
| `repaint-range.ts` | What a repaint may cover | a |
| `selection-region.ts` | Which element a selection is about | a |
| `slide-context.ts` | Which slide of a deck a page note was written on | a |
| `comment-target.ts` | Turning a selection or an element into a region and a context | a |
| `comment-records.ts` | The one way a comment is saved, told to listeners, and removed | a |
| `comment-session.ts` | One stretch of typing: draft, reword, send, leave | a |
| `box-size.ts` | How big the box is, and where its corner may be. Numbers only | b |
| `box-fit.ts` | Measuring the text and applying the size | b |
| `box-place.ts` | Where a box opens beside its passage | b |
| `box-drag.ts` | Moving the box by its grip | b |
| `box-styles.ts`, `pill-styles.ts` | The two stylesheets, text unchanged | b |
| `comment-box.ts` | The box's nodes, buttons and keys; the same session in a card's note | b |
| `note-text.ts` | Reading an editable note as plain text; its caret | b |
| `card-notes.ts` | Which card notes take typing | b |
| `element-pick.ts` | Pick mode and its outline | b |
| `selection-pill.ts` | The Comment and Edit pill | b |
| `pill-offer.ts` | When the pill may show | b |
| `page-gestures.ts` | The listeners on the page | b |
| `comments.ts` | Putting the pieces together | b |

"Part" is the cut in section 11. Other files changed: `src/shared/manifest.js`, `src/layer/comments.js` (a forwarder at the end), `layer_leaves_bridge.test.js`. **`overlay.js`, `index.js`, `tab_active.js`, `tab_done.js` and `editing.js` do not change.**

## 2. Behavior

### Words: saved, sent, never lost

- **W1. A record exists as soon as an anchored box does.** It is a draft with an empty note, saved before the box is drawn, and told as `opened`.
- **W2. The page note waits.** The note box at the foot of the Active tab is always there. Its record is made by the first key, in the same task.
- **W3. Every change of the text is saved before anything else happens**: before the box is resized, before a listener hears. Not on a timer. This covers typing, paste, dictation and an input method's unfinished word.
- **W4. A key is content, not a revision.** `rev` does not move while typing.
- **W5. The session holds the newest words itself.** Every later step (Send, close, the next key) starts from them, never from an older stored copy. The other fields come from storage each time, so an answer folded in meanwhile is kept. If storage has no such record for this page, the session's own last copy is used. (D1, D3)
- **W6. A refused save** (browser storage is full) keeps the words in the box, adds the `STORAGE_QUOTA` failure through `onFailure`, tells no listener and throws nothing. This holds for a key, a Send, a close, an added message and a delete. Any other error is still thrown. (D2)
- **W7. Refused words are tried again** with the next key, with Send, on close, and after any other save that lands. Until then `outstanding()` gives the record with those words, and `busyBoxes()` names it, so Lahe does not reload the page over them.
- **W8. A box whose words could not be saved does not close** on Escape or Send. `closeAll()` takes it down, does not throw, and goes on to the next box; W7 still holds the words.
- **W9. What ends typing without losing anything:**

  | Event | The box | The words |
  | --- | --- | --- |
  | A click outside an anchored box | stays open, loses focus | saved; the helper is told now (L5) |
  | Escape in an anchored box | closes | the draft stays, with a card |
  | Escape in the page note box | stays, loses focus (D6) | saved, still in the box |
  | A click outside a card's note | the session ends (N4) | kept |
  | A page redraw | stays, same node, same caret, same place | saved |
  | A client-side move to another page | stays | saved; they belong to the page they were made on, and Send works (D3) |
  | A reload, a crash, a closed tab | gone | the draft is a card with its own Send. A page note's draft too; the box at the foot is empty |
  | Another window takes the review, or Present mode | closes | the draft is a card |
  | The rail's host has to be built again | closes | the draft is a card |

- **W10. Rewording a sent comment takes it back.** The first key that changes a `ready` record makes it a `draft`, and says so (`withdrawnFromReady`), once. Typing the sent words back exactly makes it `ready` again. A record in another state keeps its state while typing.
- **W11. One rewording is one revision.** It moves when the session ends with other words than it started with: by Send, or by closing.
- **W12. A draft is new only if this page made it and it was never sent.** Such a draft is first sent at revision 1. Any other draft may be a sent comment that a reload caught in the middle of a rewording, so Send moves its revision. (D4)
- **W13. A record is dropped only by the reviewer's Delete.** Its box goes first, saving nothing. A comment opened and left empty stays an empty draft (open question 3).

### What a comment is tied to

- **T1. The quote** is the selection's text, trimmed, whole. For a picked element, its whole text, trimmed.
- **T2. The ends count only where words are selected.** The first and last text nodes holding at least one selected visible character decide. A triple click ends at the start of the next block; that block is not part of it.
- **T3. One block:** the smallest element holding those two nodes.
- **T4. Several blocks:** the first one. The reviewer's quote is still kept whole.
- **T5. Unless nearly all of an element is selected.** If the selection covers at least 0.9 of the visible characters of the smallest element holding it, that element is the region. Spaces, skipped elements (`SKIP_TAGS`) and Lahe's own nodes are not counted, on either side.
- **T6. Nothing visible selected:** the element around the range. (No comment is made, because the quote is blank.)
- **T7. A picked element.** Inside a drawing, the outermost `svg`. `context.element` is its tag and `context.subject` describes it. A selection has neither.
- **T8. The region** is `mint`'s reference, the label from `descriptorFor`, and `lostFromMint`. A label that cannot be made is null. `context.prefix` and `suffix` are the reference's; `context.heading` is `headingTextFor`.
- **T9. The element in T3 to T7 is what listeners are given** as "made on", once, with the first event that is told. (D7)
- **T10. A page note** has an empty region and context. In a deck, its first visible character also records the slide: number, total, whether it is counted, id, heading and text, both cut to 160. Only when exactly one slide in one deck is present.
- **T11. The page's facts are read once.** Mint, label, heading and subject share one `withPageReading`.

### What a selection or a hover offers

- **O1. The pill.** 150 ms after the selection last changed, with no button held, a pill offers Comment and Edit.
- **O2. Not** when: the selection is empty or blank; it is inside Lahe; it is inside an element with `contenteditable="true"`; pick mode is on; a box has focus; this window has no gestures.
- **O3. A held button means the drag is not over.** The pill hides on press and stays hidden until release, also across a remount. A release Lahe did not hear is noticed at the next pointer move with no button down. (D8)
- **O4. Where.** Above the last line of the selection, centered on its right end. After an upward drag, above the first line, centered on its left end. Below when there is no room above. 8 px from the window's edges and from the rail.
- **O5. It hides** at once when the selection goes, on scroll, on Escape (the key still reaches the page), when a box opens, and in pick mode.
- **O6. Its buttons** keep the selection. Comment does what Cmd-Shift-C does. Edit sends a real Cmd-Shift-E (Ctrl on other systems) to the document. Hover or focus shows the keys. The pill cannot be selected.
- **O7. Pick mode.** Cmd-Shift-C with nothing selected. The element under the pointer gets an outline, drawn over the page and never on it. A click comments on it and is kept from the page. Escape leaves. `html` and `body` get no outline. An outlined element the page has since replaced is not used; the element clicked is. (D9)
- **O8. Plain reading.** With pick mode off, moving the mouse, clicking and scrolling change nothing and stop no event.

### The box

- **B1. One box per record.** Opening an id that has one gives the same node. Several boxes may be open.
- **B2. Its parts and looks do not change**: grip, quote, text field, Delete, Send. The stylesheet's text is the same.
- **B3. Where it opens.** To the right of the passage's block when it fits between that block and the rail; else 10 px under the passage, or above it when there is no room. Kept off an open edit bar.
- **B4. It is fixed to the window.** It does not follow a scroll, a redraw or a resize. `replaceOpenBoxes()` puts every box back beside its passage, except one the reviewer dragged.
- **B5. Its size** follows the text as `sizeFor` says (the rules of `growthFor`, unchanged): 288 px wide, up to 432; a text field from its resting height up to what 40% of the window allows, then it scrolls. Typing forward never makes it smaller. Deleting text and leaving the box do.
- **B6. Dragging** moves it by the grip, 16 px inside the window. Focus and caret stay. The place is not remembered after it closes.
- **B7. The passage** wears the active mark while its box is open and the comment mark after.

### Keys and buttons

- **K1. The send key** (Enter, or Cmd-Enter by setting) and the Send button do the same: finish the rewording, make it `ready`, tell `ready`, close the box.
- **K2. Blank text:** Send is off and the send key does nothing. Shift-Enter is a new line. Enter that ends an input method's word is not a send.
- **K3. Hold** changes only what the button says ("Send to queue"). The record is `ready` either way; sync keeps it back.
- **K4. Escape** in a box leaves pick mode if it is on, else closes the box (or W9 for the page note). Cmd-Shift-C in a box starts pick mode; the box stays.
- **K5. Delete** removes the record and closes the box, with no question. The page note has it only when it holds words.
- **K6. Neither button takes focus** when pressed.

### A card's own note

- **N1. The note on a card is the field.** One node, never replaced. It takes typing while this window has its gestures and the record has no answer.
- **N2. Focus starts a session**, the same one a box runs. Nothing is written until a key changes the text.
- **N3. The send key** sends and leaves the caret there; typing on is the next rewording.
- **N4. Clicking away** ends the session: other words move the revision, and the record stays a draft if the reviewer had taken it back.
- **N5. Escape** sends the new words back if the comment was `ready` when the session began. With no change it writes nothing (D10). With the text cleared it does not send, and the draft stays (D5).
- **N6. Send on a draft's card** sends, and ends the session unless the caret is in the note. (D11)
- **N7. A remount never makes the note read-only on the way**, so the caret stays. `unbind()` does make it read-only.
- **N8. Adding a message** closes an open box of that record first, then joins it to the note after a blank line, at a new revision, as `reworded`. Null, and nothing changed, when the text is blank, there is no such record, an agent has answered, or the save was refused. (D2)

### Painting again

- **Q1.** `repaint(id)` finds the record's place and paints one of these, first match first:
  1. for a region with no words: the whole element;
  2. the quote, when it is in the element exactly once;
  3. the quote running on past the element, when the nearest ancestor that has it (up to the page scope) has it exactly once and it starts inside the element;
  4. the whole element, when its text is at most twice as long as the saved text;
  5. nothing. It answers false.
- **Q2. Words are compared** with runs of white space as one space and invisible characters left out. Skipped elements and Lahe's nodes are not read. Nothing is put between two text nodes.
- **Q3. The ancestors are read only when they can matter.** Step 3 needs the end of the element's text to be the start of the quote. If it is not, stop.
- **Q4. An element's text is read once per page reading**, for all records together.

### Lists, listeners and leaving

- **L1. `outstanding()`** is every record not handled, newest `updated_at` first; of two alike, the later one first.
- **L2. Listeners** hear `(item, event, madeOn, note)`, in the order they were added. A listener that fails because storage is full does not stop the next. Any other error is thrown.
- **L3. `busyBoxes()`**: boxes with focus or with words in them, plus W7. An empty box without focus is not busy.
- **L4. `mintReadyNote(words)`** saves a ready note with no box. Blank words throw.
- **L5. `onLeave`** is called when a box loses focus and when it closes.
- **L6. `bind()`** may be called again and again: the same listeners, no more. `unbind()` hides the pill, locks the notes and leaves boxes alone. `teardown()` leaves nothing.

## 3. Callers

Found by a script over `src/`, `test/` and `scripts/`, comments left out, then each opened and read.

### Between `comments.js` and `overlay.js` (slice B6)

**There is no direct call, either way.** Neither file names the other. `index.js` and `tab_active.js` stand between them, and neither changes here. So B6 and B10 may merge in either order. What passes through, with the names and arguments both slices keep:

| From | Through | To |
| --- | --- | --- |
| the rail's "Save as PDF", `rail.onAction(PDF.ACTION, fn)` | `index.js` 928 | `comments.mintReadyNote(PDF.REQUEST, page)` |
| the rail's style panel, `rail.onStylePanel({...})` | `index.js` 1596 | `comments.mintReadyNote(words, page)` |
| Present mode, `rail.onPresent(fn)` | `index.js` 1048, 1054 | `closeAll()`, `unbind()`, `bind({ page })` |
| the send key switch, `rail.onSendKey(fn)` | `index.js` 1061 | `refreshSendKeyLabels()` |
| `onFailure(failure)` | `index.js` 559 | `rail.failures.add(failure)` |
| `onChange(item, event, madeOn, note)` | `index.js` 1469 | `rail.removeCard(id)`; `rail.upsertCard(item)` |
| `onChange(item, event)` | `tab_active.js` 461 (432 without a rail) | `rail.upsertCard`, `setCardState`, `attachCardNode`, `detachCardNode`, `releaseCard`, `batchCards` |

They also share these facts on the page. Neither slice may change them alone:

| Fact | Written by | Read by |
| --- | --- | --- |
| `--lahe-rail-allowance` on the surface host | `overlay.js` 7845 | `railRoomOf`: the box and the pill keep clear of the rail |
| `[data-lahe-send]` on the box's Send button, inside `highlights.surface().root` | `paintSendButton`, from the box | `overlay.js` 3934, `paintSendButtons(root, held)` |
| the card's note, a real `contenteditable` node inside the card | `card-notes.ts` | `overlay.js` `holdsFocus`, `activeElementInfo` and `isInteractiveTarget`, by `isContentEditable` |
| `.lahe-edit-bar` in the surface root | `editing.js` | `placeBeside` |

### Every other caller

| Caller | What it passes | Change |
| --- | --- | --- |
| `index.js` 555; the specs and fixtures pass no `store` and read `LAHE.store.shared`, so that stays the default | `createComments({ store: scopedStore, reviewId, page, onFailure, onLeave })`. **`scopedStore.readItem` answers null for a record of another page.** That is where D3 came from | none |
| `index.js` 569, 728, 1054, 2061 | `bind({ page })`. The last on every remount | none |
| `index.js` 707, 713, 2031, 2335 | `closeAll()`, `unbind()`, `teardown()` | none |
| `index.js` 843 | `busyBoxes().length` | none |
| `index.js` 977, 1375, 1823 to 1838, 1916, 1937, 1964, 2303, 2502 | `comments.highlights` | none |
| `index.js` 980, 1784, 2543 | `pickMode().active` | none |
| `index.js` 1381, 1382 | `boxFor(id)`, then `repaint(id)`, for every open comment, inside one page reading on `doc` | none |
| `index.js` 1604 | `replaceOpenBoxes()` | none |
| `index.js` 1792, `editing.js` 4413 | `headingTextFor(element, doc)`: a choice group or an edited block, and the document | none |
| `index.js` 1914 | `openBoxes()`, each `.id` | none |
| `index.js` 2528, 2535 | `focusedBox()`, then `.item.context.quote`, `.id`, `.input.value` or `.input.textContent` | none |
| `tab_active.js` 474, 486, 1123 | `openNote({ host: footEl, focus: false })`; `boxFor(noteHandle.id)`; `noteHandle.focus()` | none |
| `tab_active.js` 596 | `outstanding().filter(...)`: it needs an array of its own | none |
| `tab_active.js` 709, 1021, 1109, 1189 | `attachNoteEditor(id, note)`, `setNoteEditorEnabled(id, !reply)`, `detachNoteEditor(id)` | none |
| `tab_active.js` 725, 946 | `remove(id)` | none |
| `tab_active.js` 809 | `appendToNote(id, text)`; on null it keeps the text. On a full store it got a record, and emptied the field (D2) | none |
| `tab_active.js` 1053 | `boxFor(id) \|\| editInPlace(id, note)`, then `.commit()` | none |
| `tab_done.js` 1359, 1363 | `unpaint(id)`, `repaint(id)`, one record, outside a page reading | none; `repaint` opens its own |

Read by browser specs and fixtures only, so they stay: `reopen(id)`; `openBox({ page, range })` (`rail-harness.js`); `commentOnSelection`, `commentOnElement`, `enterPickMode`, `exitPickMode`, `selectionPopover`, `selectionPopoverStyles`; on a handle `type`, `markReady`, `commitReword`, `close`, `size`, `placement`, `node`; on the module `POPOVER_KEYS`, `POPOVER_DELAY_MS`.

**Removed, no reader anywhere:** `BOX_CLASS`, `INPUT_CLASS`, `OUTLINE_CLASS`, the three `PILL_*` classes, `POPOVER_ACTIONS`, `BOX_STYLE`, `selectionElementOf` on the module (now a direct import); `setReview`, `setPage`, `items`, `noteEditor`, `hideSelectionPopover` on the instance, with its copies of the constants; `grip`, `send`, `grow`, `discard`, `discardDraft`, `replace` on a handle given out. Also the `window` option, `openBox`'s `kind`, `element`, `region`, `heading`, `host`, `placement` and `deferred`, `openNote`'s `page` and `deferred`, `reopen`'s options, and the arguments of the two `commentOn` calls: nobody passes one that matters. **Removed, read only by unit tests that move:** `hintReady`, `growthFor`, the size numbers, the quote functions, `createdOnIds`.

**What B11 (`editing`) may rely on:** `headingTextFor(element, page)` from `comment-target.ts`; that the pill's Edit button sends a real keydown on the document; that boxes look for `.lahe-edit-bar` in the surface root.

## 4. Hot paths and limits

### Counted

Chromium, the page of `large-review.html` (10,092 elements) with 301 open comments, through the real boot. `getAttribute` calls unless said. Times are one idle Linux machine, for scale only.

| Operation | Today | New |
| --- | --- | --- |
| **Repaint 300 comments whose words changed** (each load, each merge after an agent's rewrite) | **6,096,172 node lists read, 6,115,128 calls, one task of 11.4 s** | 3,000 nodes, 900 calls, 9 ms (Q3, Q4). **Fixed here** |
| Repaint 300 whose words are in place | 21,070 | the same |
| Comment on one paragraph, this file's part | 20,218: the page read twice | 10,119: once (T11) |
| Comment on a selection of three sections | 98,618, and 81,203 tree steps | about 10,200, and 89 nodes. **Fixed here** |
| Working out what a selection is about | 17 ms for three sections; grows with the element around it | 0.1 ms; the selection's ends, its own text, and the rest only until a tenth of it is passed |
| A key in a box, this file's part | 1 record read, 1 record and its stamp written, 2 rectangles, 2 computed styles | the same without the styles (read once, when the box opens) |
| A key in a comment on a whole page of 265,657 characters | 1.6 million characters written, 27 ms | the same. See below |
| A selection change | the selected text built as one string, each time, also during a drag | during a drag, nothing. Else once, when the pill is due |
| A mouse move, reading | nothing | nothing |
| A mouse move in pick mode | a climb, 1 rectangle, 5 style writes | styles only when the outline moves |
| A scroll | 2 attribute writes | none unless the pill is up |
| A page redraw (`bind`) | 1 attribute read a card's note | the same: one a note, 301 here |

### What still goes over 50 ms

- **Opening a comment.** One `mint` on 10,000 elements took 75 to 78 ms here, because it looks at every element to see that the words are there once. That is the anchor engine's. This slice brings the click from about 111 ms to 75, not under 50. **Carry:** measure again after B5b with its question 1 (a reading kept between passes), or let `mint` search the page's text once before it walks.
- **The rail, on the same click.** Of 273 ms for opening a box and 234 for Send, about half and nearly all was the rail and its tabs: every event but `typed` repaints all 300 cards of the Active tab, twice for Send. **Carry to B7**: `opened`, `ready`, `reworded` and `closed` change one row.
- **`index.js` copies the whole list on every key** (`refreshItems`). Cheap at 300. **Carry to B12.**

A key in a comment on a whole page writes the quote again each time. It stays under the limit here. The fix is to store the quote apart from the note, which is the store's to do. Not here.

### Limits

There is one time in the file, and no retry or poll.

| Limit | What it does | On a slow machine that is not broken | Verdict |
| --- | --- | --- | --- |
| `POPOVER_DELAY_MS`, 150 ms | the pill waits this long after the last selection change | the pill comes later. Nothing is lost, and Cmd-Shift-C does not wait for it | keep |
| "a button is held" | keeps the pill away during a drag | today a remount or a window `blur` in the middle ends it, and both are likelier when events come late. The pill then stands in the way of the drag | D8 |
| 0.9 of the text; twice the saved text; 40% of the window; 24 px a line | sizes | not times | keep |

Two orders matter when a task takes long. The box takes focus in the same task that opens it: keys pressed meanwhile are delivered after that task, into the box. Never open it in one task and focus it in a later one. And a save is never put off to a timer or a frame.

## 5. Module design

### Rules every module follows

- The rules of `docs/ongoing/code/README.md`: no `any`, no `as` but `as const`, no `!`, no comment but the header, named exports with explicit types, no exported `let`, a `.ts` imports only `.ts`.
- `comment-session.ts`, `comment-records.ts`, `quote-text.ts`, `box-size.ts`, `cornerFor`, `spotFor` and `createPillOffer` do not touch the DOM. What they need is handed in, so a unit test can hold them.
- With no `document`, `createComments` still loads and answers; sessions work and nothing is drawn.
- Use what exists: `failures.tolerateStorageQuota`, `gestureFor`, `newItem`, `bumpRev`, `isDraft`, `isReady`, `paintQuoteOf`, `markChrome`, `isInsideOverlay`, `isSkipped`, `headingOf`, `scopeFor`, `isBlockTag`, `highlights.addSurfaceStyle`.
- The only module state is one `WeakMap` in `repaint-range.ts`, from a page reading to the texts read under it. A new reading, also one B5's `renew` gives, starts empty.

The signatures below were compiled with `tsc -b` under the repository's settings and passed its ESLint rules, with a file that calls them with the real `document`, `window`, `highlight.shared` and `store.shared`. That file is not part of the slice.

### `quote-text.ts`

```ts
export interface TextPlace {
  readonly text: string;
  readonly at: number;
}
export declare const PAINT_MAX_TEXT_RATIO: 2;
export declare function collapseForMatch(raw: string | null | undefined): string;
export declare function rawIndexOfCollapsed(raw: string, index: number): number;
export declare function soleIndexOf(text: string, words: string): number;
export declare function tailBegins(text: string, quote: string): boolean;
export declare function paintableSize(saved: string | null | undefined, found: string): boolean;
```

### `repaint-range.ts`

```ts
import type { Item } from "../../../contract/record.ts";

export declare function repaintRange(element: Element, item: Pick<Item, "region" | "context">, page: Document): Range | null;
```

### `selection-region.ts`

```ts
export declare const WHOLE_SELECTION_SHARE: 0.9;
export declare function selectionElementOf(range: Range | null | undefined): Element | null;
```

### `slide-context.ts`

```ts
import type { SlideContext } from "../../../contract/record.ts";

export declare function slideContextOf(page: Document | null): SlideContext | null;
```

### `comment-target.ts`

```ts
import type { Context, Region } from "../../../contract/record.ts";
import type { PageElement, PageRoot } from "../anchoring/page-element.ts";

export interface CommentTarget {
  readonly range: Range;
  readonly element: Element | null;
  readonly region: Region;
  readonly context: Context;
}
export declare function headingTextFor(element: PageElement | null | undefined, page: PageRoot | null | undefined): string | null;
export declare function elementForPick(node: EventTarget | null): Element | null;
export declare function targetOfSelection(selection: Selection | null, page: Document): CommentTarget | null;
export declare function targetOfElement(element: Element, page: Document): CommentTarget;
```

### `comment-records.ts`

```ts
import type { Failure } from "../../../contract/failures.ts";
import type { Item } from "../../../contract/record.ts";
import type { PageView } from "../../../domain/page-identity.ts";
import type { CommentTarget } from "./comment-target.ts";

export type CommentEvent = "opened" | "typed" | "reworded" | "ready" | "closed" | "removed";
export interface ChangeNote {
  readonly withdrawnFromReady: true;
}
export type CommentListener = (item: Item, event: CommentEvent, madeOn: Element | null, note?: ChangeNote) => void;
export type CommentPage = Partial<Pick<PageView, "origin" | "path" | "title" | "seq" | "source_hint">>;
export interface CommentStore {
  read: (reviewId: string) => readonly Item[];
  readItem: (reviewId: string, id: string) => Item | null;
  write: (reviewId: string, item: Item) => unknown;
  remove: (reviewId: string, id: string) => boolean;
}
export type Kept = "saved" | "refused";
export interface CommentRecords {
  current: (id: string) => Item | null;
  save: (item: Item, event: CommentEvent, note?: ChangeNote) => Kept;
  tell: (item: Item, event: CommentEvent) => void;
  mint: (target: Pick<CommentTarget, "region" | "context" | "element">, page: CommentPage) => Item;
  mintNote: (page: CommentPage) => Item;
  mintReadyNote: (words: string, page: CommentPage) => Item | null;
  append: (id: string, words: string) => Item | null;
  remove: (id: string) => boolean;
  outstanding: () => readonly Item[];
  unsaved: () => readonly string[];
  neverSent: (id: string) => boolean;
  onChange: (listener: CommentListener) => () => void;
}
export declare function createCommentRecords(options: {
  readonly store: CommentStore;
  readonly reviewId: string;
  readonly onFailure: ((failure: Failure) => void) | null;
}): CommentRecords;
```

### `comment-session.ts`

```ts
import type { Item, SlideContext } from "../../../contract/record.ts";
import type { CommentRecords } from "./comment-records.ts";

export interface CommentSession {
  item: () => Item;
  type: (words: string) => Item;
  send: () => Item | null;
  settle: () => Item | null;
  leave: () => Item | null;
}
export declare function createCommentSession(options: {
  readonly item: Item;
  readonly records: Pick<CommentRecords, "current" | "save" | "neverSent">;
  readonly slide: (() => SlideContext | null) | null;
}): CommentSession;
```

### `box-size.ts`

```ts
export declare const BOX_WIDTH: 288;
export declare const INPUT_MIN_HEIGHT: 66;
export declare const BOX_MAX_VIEWPORT_SHARE: 0.4;
export declare const BOX_WIDTH_CAP: 480;
export declare const BOX_EDGE: 16;
export declare const SHRINK_BAND: 24;

export interface Viewport {
  readonly width: number;
  readonly height: number;
}
export interface Corner {
  readonly top: number;
  readonly left: number;
}
export interface BoxMeasure {
  readonly contentHeight: number;
  readonly restHeight: number;
  readonly lineHeight: number;
  readonly chromeHeight: number;
  readonly heldLines: number;
  readonly heldHeight: number;
  readonly mayShrink: boolean;
  readonly corner: Corner;
  readonly viewport: Viewport;
}
export interface BoxSize extends Corner {
  readonly width: number;
  readonly inputHeight: number;
  readonly lines: number;
  readonly capped: boolean;
}
export declare function sizeFor(measure: BoxMeasure): BoxSize;
export declare function dragTo(corner: Corner, box: Viewport, viewport: Viewport): Corner;
```

### `box-fit.ts`

```ts
import type { BoxSize, Corner } from "./box-size.ts";

export interface BoxFit {
  readonly mirror: HTMLElement;
  fit: (options: { readonly mayShrink: boolean; readonly corner: Corner | null }) => BoxSize | null;
}
export declare function createBoxFit(options: {
  readonly box: HTMLElement;
  readonly field: HTMLTextAreaElement;
  readonly moves: boolean;
  readonly window: Window;
}): BoxFit;
```

### `box-place.ts`

```ts
import type { Corner, Viewport } from "./box-size.ts";

export interface Edges {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}
export interface PlaceFacts {
  readonly passage: Edges | null;
  readonly columnRight: number | null;
  readonly editBar: Edges | null;
  readonly railRoom: number;
  readonly viewport: Viewport;
}
export declare const RAIL_ROOM_DEFAULT: 340;
export declare function cornerFor(facts: PlaceFacts): Corner;
export declare function railRoomOf(page: Document | null, view: Window | null): number;
export declare function placeBeside(box: HTMLElement, range: Range | null, surface: ShadowRoot, view: Window): void;
```

### `box-drag.ts`

```ts
import type { Corner } from "./box-size.ts";

export declare function createBoxDrag(options: {
  readonly box: HTMLElement;
  readonly grip: HTMLElement;
  readonly window: Window;
  readonly onMove: (corner: Corner) => void;
}): void;
```

### `box-styles.ts`

```ts
export declare const BOX_CLASS: "lahe-comment-box";
export declare const INPUT_CLASS: "lahe-comment-input";
export declare const MIRROR_CLASS: "lahe-comment-mirror";
export declare const OUTLINE_CLASS: "lahe-pick-outline";
export declare const BOX_STYLE: string;
```

### `pill-styles.ts`

```ts
export declare const PILL_CLASS: "lahe-sel-pill";
export declare const PILL_BTN_CLASS: "lahe-sel-act";
export declare const PILL_TIP_CLASS: "lahe-sel-tip";
export declare const PILL_STYLE: string;
```

### `comment-box.ts`

```ts
import type { Item } from "../../../contract/record.ts";
import type { SendKey } from "../../../domain/gestures.ts";
import type { CommentSession } from "./comment-session.ts";

export type Placement = "anchored" | "inline" | "in-note";
export interface BoxReport {
  readonly width: number;
  readonly height: number;
  readonly top: number;
  readonly left: number;
  readonly dragged: boolean;
  readonly sendDisabled: boolean | null;
  readonly input: { readonly width: number; readonly height: number } | null;
  readonly grip: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
}
export interface CommentHandle {
  readonly id: string;
  readonly item: Item;
  readonly node: HTMLElement | null;
  readonly input: HTMLElement | null;
  readonly placement: Placement;
  focus: () => HTMLElement | null;
  type: (words: string) => Item;
  markReady: () => Item | null;
  commit: () => Item | null;
  commitReword: () => Item | null;
  close: () => Item | null;
  size: () => BoxReport | null;
}
export interface OpenBox extends CommentHandle {
  takeDown: () => void;
  replace: () => boolean;
  holdsFocus: () => boolean;
  words: () => string;
}
export interface BoxHost {
  readonly document: Document | null;
  readonly window: Window | null;
  readonly sendKey: () => SendKey;
  readonly isHeld: () => boolean;
  readonly surface: () => ShadowRoot | null;
  readonly passage: (id: string) => Range | null;
  readonly remove: (id: string) => boolean;
  readonly closed: (id: string) => void;
  readonly left: () => void;
  readonly pick: { readonly isActive: () => boolean; readonly start: () => void; readonly stop: () => void };
}
export declare function openCommentBox(options: {
  readonly session: CommentSession;
  readonly host: BoxHost;
  readonly range: Range | null;
  readonly inside: HTMLElement | null;
}): OpenBox;
export declare function openNoteSession(options: {
  readonly session: CommentSession;
  readonly host: BoxHost;
  readonly note: HTMLElement;
}): OpenBox;
```

### `note-text.ts`

```ts
export declare function plainTextOf(node: Node | null | undefined): string;
export declare function caretToEnd(node: HTMLElement, view: Window): void;
export declare function editableValue(page: Document): "plaintext-only" | "true";
```

### `card-notes.ts`

```ts
export interface CardNotes {
  attach: (id: string, node: HTMLElement) => void;
  detach: (id: string) => boolean;
  nodeOf: (id: string) => HTMLElement | null;
  setEnabled: (id: string, enabled: boolean) => void;
  setAllowed: (allowed: boolean) => void;
  isAllowed: () => boolean;
  relabel: () => void;
  detachAll: () => void;
}
export declare function createCardNotes(options: {
  readonly document: Document | null;
  readonly label: () => string;
  readonly isAnswered: (id: string) => boolean;
  readonly onFocus: (id: string, node: HTMLElement) => void;
  readonly onDetach: (id: string) => void;
}): CardNotes;
```

### `element-pick.ts`

```ts
export interface PickState {
  readonly active: boolean;
  readonly outlining: string | null;
  readonly element: Element | null;
}
export interface ElementPick {
  start: () => PickState;
  stop: () => PickState;
  state: () => PickState;
  isActive: () => boolean;
  over: (target: EventTarget | null) => void;
  take: (target: EventTarget | null) => Element | null;
  forget: () => void;
}
export declare function createElementPick(options: {
  readonly document: Document | null;
  readonly surface: () => ShadowRoot | null;
}): ElementPick;
```

### `selection-pill.ts`

```ts
import type { Viewport } from "./box-size.ts";
import type { Edges } from "./box-place.ts";

export type PillAction = "comment" | "edit";
export type PillPlacement = "above" | "below";
export declare const POPOVER_KEYS: Readonly<Record<PillAction, readonly string[]>>;
export interface PillSpot {
  readonly top: number;
  readonly left: number;
  readonly placement: PillPlacement;
}
export interface PixelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface PillReport {
  readonly visible: boolean;
  readonly placement: PillPlacement;
  readonly rect: PixelBox;
  readonly buttons: readonly {
    readonly action: PillAction;
    readonly label: string;
    readonly keys: readonly string[];
    readonly rect: PixelBox;
  }[];
  readonly tooltip: {
    readonly visible: boolean;
    readonly for: PillAction | null;
    readonly keys: readonly string[] | null;
    readonly text: string | null;
  };
}
export interface PillStyleReport {
  readonly userSelect: string | null;
  readonly drag: string | null;
  readonly buttons: readonly (string | null)[];
}
export interface SelectionPill {
  show: (range: Range, upward: boolean) => void;
  hide: () => void;
  isShown: () => boolean;
  setDragging: (dragging: boolean) => void;
  report: () => PillReport;
  styles: () => PillStyleReport;
  forget: () => void;
}
export declare function spotFor(facts: {
  readonly end: Edges;
  readonly upward: boolean;
  readonly size: Viewport;
  readonly railRoom: number;
  readonly viewport: Viewport;
}): PillSpot;
export declare function createSelectionPill(options: {
  readonly document: Document | null;
  readonly window: (Window & typeof globalThis) | null;
  readonly surface: () => ShadowRoot | null;
  readonly run: (action: PillAction) => void;
}): SelectionPill;
```

### `pill-offer.ts`

```ts
import type { SelectionPill } from "./selection-pill.ts";

export declare const POPOVER_DELAY_MS: 150;
export interface OfferClock {
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(timer: number): void;
}
export interface OfferedSelection {
  readonly range: Range;
  readonly upward: boolean;
}
export interface PillOffer {
  selectionMoved: () => void;
  pressed: () => void;
  released: () => void;
  pointerMoved: (buttons: number) => void;
  withdraw: () => void;
  reset: () => void;
}
export declare function offeredSelection(page: Document, view: Window): OfferedSelection | null;
export declare function createPillOffer(options: {
  readonly clock: OfferClock;
  readonly pill: Pick<SelectionPill, "show" | "hide" | "isShown" | "setDragging">;
  readonly isSelected: () => boolean;
  readonly offered: () => OfferedSelection | null;
  readonly isBusy: () => boolean;
}): PillOffer;
```

### `page-gestures.ts`

```ts
import type { ElementPick } from "./element-pick.ts";
import type { PillOffer } from "./pill-offer.ts";

export interface PageGestures {
  bind: () => number;
  release: () => void;
}
export declare function createPageGestures(options: {
  readonly document: Document;
  readonly window: Window | null;
  readonly pick: ElementPick;
  readonly offer: PillOffer;
  readonly isTyping: () => boolean;
  readonly commentOnSelection: () => void;
  readonly commentOnElement: (element: Element) => void;
}): PageGestures;
```

### `comments.ts`

```ts
import type { Failure } from "../../../contract/failures.ts";
import type { Item } from "../../../contract/record.ts";
import type { SendKey } from "../../../domain/gestures.ts";
import type { Highlights } from "../protection/highlight.ts";
import type { CommentHandle } from "./comment-box.ts";
import type { CommentListener, CommentPage, CommentStore } from "./comment-records.ts";
import type { PickState } from "./element-pick.ts";
import type { PillReport, PillStyleReport } from "./selection-pill.ts";

export interface CommentsStore extends CommentStore {
  isHeld: (reviewId: string) => boolean;
  readSendKey: () => SendKey;
}
export interface CommentsOptions {
  readonly store?: CommentsStore;
  readonly reviewId: string;
  readonly page?: CommentPage | null;
  readonly document?: Document | null;
  readonly highlights?: Highlights;
  readonly onFailure?: (failure: Failure) => void;
  readonly onLeave?: () => void;
}
export interface Comments {
  readonly highlights: Highlights | null;
  onChange: (listener: CommentListener) => () => void;
  bind: (options?: { readonly page?: CommentPage }) => { readonly bound: boolean; readonly listeners: number };
  unbind: () => void;
  teardown: () => void;
  commentOnSelection: () => CommentHandle | null;
  commentOnElement: (element: Element | null) => CommentHandle | null;
  openBox: (options?: { readonly quote?: string; readonly range?: Range; readonly page?: CommentPage }) => CommentHandle;
  openNote: (options?: { readonly host?: HTMLElement; readonly focus?: boolean }) => CommentHandle;
  reopen: (id: string) => CommentHandle;
  editInPlace: (id: string, note?: HTMLElement) => CommentHandle | null;
  attachNoteEditor: (id: string, note: HTMLElement) => void;
  detachNoteEditor: (id: string) => boolean;
  setNoteEditorEnabled: (id: string, enabled: boolean) => void;
  refreshSendKeyLabels: () => void;
  appendToNote: (id: string, words: string) => Item | null;
  mintReadyNote: (words: string, page?: CommentPage) => Item | null;
  remove: (id: string) => boolean;
  unpaint: (id: string) => boolean;
  repaint: (id: string) => boolean;
  outstanding: () => readonly Item[];
  boxFor: (id: string) => CommentHandle | null;
  openBoxes: () => readonly CommentHandle[];
  focusedBox: () => CommentHandle | null;
  busyBoxes: () => readonly { readonly id: string }[];
  closeAll: () => void;
  replaceOpenBoxes: () => number;
  enterPickMode: () => PickState;
  exitPickMode: () => PickState;
  pickMode: () => PickState;
  selectionPopover: () => PillReport;
  selectionPopoverStyles: () => PillStyleReport;
}
export declare function createComments(options: CommentsOptions): Comments;
```

### How the hard parts work

**`comment-session.ts`.** Holds: the last item, the words last sent or settled, whether the record is `sent`, `new` or `unknown` (W12), whether it was `ready`, and the slide.

- `type` takes `records.current(id)`, or the last item when that is null, and puts in the words, the state (W10), the slide and `updated_at`. It remembers that item, then saves it as `typed`. It returns the item also when the save was refused.
- `settle` is W11 and nothing for a draft that was not `sent`. `send` is `settle`, then W12's extra revision, then `ready`. Both return null when a save was refused, and then nothing they remember has moved.
- `leave` is N5.

**`comment-records.ts`.** The one place that calls `store.write` and `store.remove`.

- `save` writes, and tells listeners only when the write landed. The helper must never confirm words this browser does not have (`OUTBOX_COALESCING.md`).
- A refused save keeps the note, state, slide and time by id. `current` and `outstanding` lay them over the stored record. A save that lands takes its own id off, then tries the others once.
- `mint` remembers the element and gives it to the first event told, then forgets it. That replaces a map which kept a page's old nodes alive.

**`selection-region.ts`.** Do not walk the element around the range.

1. From the range's start go forward to the first text node with a visible selected character; from its end, backward.
2. For T5, count the selection's own characters first. Then count what is outside, from the front of the element, and stop as soon as it is more than a ninth of that.
3. Walk down and pass over skipped subtrees. Today every text node climbs to the element to ask, which was 78,000 of the 98,618 calls. A selection can start inside a skipped element: begin counting after that element.

**`repaint-range.ts`.** Read an element with `isSkipped` as one list of text nodes with their start. Keep it by element, by `pageReadingOf(scope)`. `tailBegins(text, quote)` is Q3: some end of `text` is a start of `quote`. `repaint` in `comments.ts` runs in `withPageReading(document)`.

**`pill-offer.ts`.** `selectionMoved` hides the pill when nothing is selected, does nothing more while a button is held, and else starts the 150 ms again. Only the timer asks `offered()`, which builds the text. `pointerMoved(buttons)` with 0 counts as a release. `reset` is for `unbind`; a second `bind` must not call it.

**`comment-box.ts`.** Copy the text field's computed style to the mirror once. The surface root gets the stylesheet through `addSurfaceStyle` only: today it gets two copies. The rail's root gets one, by root.

### Bridge

| Manifest `path` | `registers` | `modules`, in order |
| --- | --- | --- |
| `review/comments.ts` | `comments` | itself, `comment-target.ts`, `selection-pill.ts`, `pill-offer.ts` |

The entry keeps its place. `LAHE.comments` then holds 11 names: `createComments`; `headingTextFor`, `elementForPick`, `targetOfSelection`, `targetOfElement`; `POPOVER_KEYS`, `spotFor`, `createSelectionPill`; `POPOVER_DELAY_MS`, `offeredSelection`, `createPillOffer`. Nothing may rely on the ones not named in section 3. `src/layer/comments.js` becomes a forwarder over the same four, with a `FORWARDERS` entry; `editing.js` requires it in Node. `layer_leaves_bridge.test.js` pins the names. `inject.js` and the bridge test of `remount_contract.test.js` read `listeners.GROUP.COMMENTS`, which stays.

### Tests

New, under `test/unit/browser/review-layer/review/`:

| File | Proves |
| --- | --- |
| `comment-session.test.ts` | W3 to W6, W10 to W12, K1, K2, N3 to N5 |
| `comment-records.test.ts` | W1, W2, W6, W7, W13, T9, N8, L1, L2, L4 |
| `comment-target.test.ts` | T7, T8, T10, `headingTextFor(null)` |
| `selection-region.test.ts` | T2 to T6, and the counts of section 4 at two sizes |
| `quote-text.test.ts` | Q2, Q3, step 4 of Q1 |
| `box-size.test.ts`, `box-place.test.ts` | B3, B5, B6 |
| `pill-offer.test.ts`, `selection-pill.test.ts` | O1, O3, O5; O4 |
| `note-text.test.ts` | line breaks from `br` and from wrapped lines |
| `comments.test.ts` | `createComments` with no document; W8, L3, L5; `domTypesFit` |

`fake-page.ts` has no ranges to walk. Where T2 to T6 need a real one, prove them in the browser spec instead; do not build a second DOM.

One new spec, `test/browser/comment_words_kept.spec.js`, on `edits-tab-doc.html` with the real boot. One case for each of: Escape in the page note box; a client-side move, then Send; a reload in the middle of a rewording, then Send at revision 2; storage refused for one key, then Send; storage refused on "Add another message"; Send on a card, and `busyBoxes()` empty after; Escape in an untouched and in a cleared note; a passage deleted after a triple-click comment is said to be lost; a remount in the middle of a drag; a pass over W9.

`large_review.spec.js` gains three cases on its page: 300 comments with other words repainted read no more than ten nodes a record; a comment over three sections reads at most twelve attributes an element; a drag of twenty selection changes calls `Selection.toString` not once.

## 6. Old unit tests, accounted for

By a script that lists every `test(` line in the files that make a comment surface. A case in a loop counts once.

| Old file | Cases for this slice | Move | Stay | Dropped |
| --- | --- | --- | --- | --- |
| `comments_surface.test.js` | 33 | 25 | 0 | 8 |
| `storage_quota_typing.test.js` | 5 | 4 | 1 | 0 |
| `draft_flush_cadence.test.js` | 1 | 1 | 0 | 0 |
| `style_switch.test.js` | 1 | 1 | 0 | 0 |
| **Total** | **40** | **31** | **1** | **8** |

| Line | Case | Now | Covers |
| --- | --- | --- | --- |
| `comments_surface` 29 | the on-card hint is spelled once, and follows the send key | dropped: `hintReady` goes, and the label is `hintFor`'s words | `gestures.test.ts` 535 |
| 37 | a comment box mints a draft and every keystroke is durable at once | `comment-session.test.ts` | W1, W3, W4 |
| 52 | Cmd-Enter marks it ready, and one rewording after that bumps the revision once | the same | W11 |
| 79 | a rewording ended with Esc still commits at one revision | the same | W11 |
| 98 | editing a ready comment drops it to draft, and the commit still moves the revision once | the same | W10, W11 |
| 124 | reopening and typing the same words back is not a rewording | the same | W10 |
| 137 | the note box standing open at the foot mints nothing until it is typed in | `comment-records.test.ts` | W2 |
| 150 | closing keeps the draft; only the reviewer's own delete removes it | the same | W13 |
| 165 | deleting an item lets go of the node it was made on | the same, as "only the first event carries the node" | T9 |
| 176 | outstanding is newest first, and a handled item is not outstanding | the same | L1 |
| 220, 227, 243, 263, 277, 300, 313, 328 | the eight cases of the box's size and drag | `box-size.test.ts` | B5, B6 |
| 352 | the paint rule collapses both sides the same way | `quote-text.test.ts` | Q2 |
| 361 | the reviewer's words are located only when exactly one place holds them | the same | Q1 |
| 372 | a whole-element paint stops at twice the region | the same | Q1 |
| 403 | a character of the collapsed text can be pointed back | the same | Q1 |
| 480 | a heading wrapped in a sibling div is still the heading above | dropped | `page-headings.test.ts` 64 |
| 492 | an icon before its panel heading does not borrow the preceding panel's | dropped | the same, 34 |
| 501 | a paragraph before a new heading still belongs to the preceding heading | `page-headings.test.ts` | B3's headings |
| 507 | a constructor tag is not a heading in any lookup direction | the same | the same |
| 517 | a heading several levels down inside an earlier sibling is found | the same | the same |
| 527 | the nearest heading in document order wins, whatever its level | dropped | the same file, 15 |
| 540 | of two headings in one wrapper, the later one is the nearer | dropped | the same, 64 |
| 552 | a sectioning ancestor's own first-child heading is the context | dropped | the same, 15 |
| 566 | the element's own heading is its content, not its context | `page-headings.test.ts` | the same |
| 573 | a page with no heading above the element reports none | dropped; its `null` element goes to `comment-target.test.ts` | the same, 27 |
| 582 | a heading far back is still found, and no element is looked at twice | dropped | the same, 86 and 103 |
| `storage_quota_typing` 59 | typing into a comment when storage is full keeps the words and raises one failure | `comment-records.test.ts` | W6, W7 |
| 102 | a surface with nowhere to report a failure still does not throw | the same | W6 |
| 119 | a comment write that fails for any other reason is still loud | the same | W6 |
| 148 | a comment keystroke whose write was refused does not post | **stays**: it joins this slice to `sync.js`, which is not converted. It reads the forwarder | W6 |
| 379 | the comment records this drives are real records | `comment-records.test.ts` | W1 |
| `draft_flush_cadence` 371 | closing a comment box tells the host the reviewer left it | `comments.test.ts` | L5 |
| `style_switch` 18 | the keep request is one ready note with the exact words, and no box | `comments.test.ts` | L4 |

`comments_surface.test.js` and `style_switch.test.js` end up empty; the builder lists them for removal.

## 7. Deliberate differences

"Shown" means the old behavior was reproduced by running it. "Tried" means the change was made in a scratch copy of the old file, and the 36 specs marked in section 8 passed with it (202 passed, 0 failed). A tried change shows that the specs allow the behavior. It does not test the builder's code.

| # | Old | New | Noticed by a person or an agent? |
| --- | --- | --- | --- |
| D1 | **Words typed while storage was full were lost at Send.** "abc" saved, " def" refused, Enter sent "abc" and closed the box. Shown | Send takes what is in the box (W5, W8). Tried | **yes**, both |
| D2 | **"Add another message" with storage full emptied the field and saved nothing.** Shown. A close with storage full threw, and stopped the window half way into read-only. Shown | The text stays; a chip says storage is full; closing goes on (W6 to W8, N8). Tried, but not W7's later tries in a browser, nor `closeAll` taking the box down; section 9's Node run covers the tries | **yes**, a person |
| D3 | **After a client-side move, Enter in an open box did nothing**, with an error in the console. Shown | It sends, for the page the comment was made on (W5). Tried | **yes**, a person |
| D4 | **A reload in the middle of a rewording lost the wake.** The new words were sent at the revision the agent had already been told of. The wake feed writes one line per item and revision, so no agent was woken; and an answer to the old words counted for the new. Shown in the page; the wake half was read in `wake-feed.ts` | Such a Send moves the revision (W12). A draft never sent before a reload is then first sent at 2. Tried | **yes**, an agent |
| D5 | **Clearing a sent comment and pressing Escape sent a blank one** to the agent. Shown | It stays a draft (N5). Tried | **yes**, both |
| D6 | **Escape in the page note box took the box away** until a reload, and its draft's card had no text field and no Send. Shown | The box and its words stay; focus leaves (W9). Tried | **yes**, a person |
| D7 | A triple click, or a selection over several blocks, gave replay the element around the range, often `body`, as the place. If the passage was then deleted, the comment was not said to be lost until a reload. Shown | The region's own element (T9). Tried | **yes**, both: "lost" is said |
| D8 | A remount or a window `blur` in the middle of a drag showed the pill under the hand. Shown | Only a release does (O3). Tried | **yes**, a person |
| D9 | If the page replaced the outlined element before the click, the comment was made on the old one. Read only | The element under the click (O7) | on such a page |
| D10 | Escape in an untouched sent note sent it again and moved the time on its card. Shown | Nothing is written (N5). Tried | **yes**, a person |
| D11 | **Send on a draft's card left its session open.** The page then counted as busy for good, so it never reloaded itself after the agent's rebuild, and the passage was not painted again. Shown (`busyBoxes`) | The session ends (N6). Tried | **yes**, a person |
| D12 | The box's stylesheet was twice in the surface root. Shown | Once | no |
| D13 | The made-on element came with every event | With the first (T9) | no |

The box and the pill look the same. Nothing here is a change of look.

## 8. Fixed behavior tests, and the browser specs to run

These outcome checks do not move. `large_review` gains cases and `comment_words_kept` is new; no existing case is edited. The builder runs these by name in Chromium, with no other browser run open. A script checked that each exists.

- Run against the tried changes (36): `comments_highlights`, `selection_popover`, `selection_pill_drag`, `inline_reword`, `reword_rev`, `agent_replies`, `one_reply_box`, `highlights_after_reload`, `element_subject`, `heading_context`, `oversized_records`, `whole_page_selection`, `late_render_highlights`, `page_hotkeys_fenced`, `cp1_walk`, `cp2_walk`, `ac1_walk`, `ac3_walk`, `living_in_the_page`, `reveal_deck`, `auto_reload`, `takeover_walk`, `board_fixes_three`, `style_switcher`, `print`, `send_key`, `present_mode`, `probable_place`, `comments_follow_move`, `lost_anchor_settles`, `multi_page_review`, `mark_done`, `rail_hold`, `pdf_button`, `card_click_jump`, `quiet_tab_polling`.
- Also: `ac2_walk`, `always_on_stale_replace`, `each_page_comments`, `rail_resize`, `card_collapse`, `helper_restart_holds`, `zoom_viewer`, `choice_buttons`, `active_filter`, `graceful_failure`, `bfcache_restore`, `rail_durability`, `free_writing_line_lifecycle`, `bundle_registration`.
- Cost: `large_review`, `typing_cost`.

They take about five minutes for the first list with three workers on four cores. No test reads the source text of `comments.js`.

## 9. The old file against the new

The builder keeps the scripts outside the repository and writes the totals in `B10.md`. The old file is `git show c87dbcfe:src/layer/comments.js`.

**Part a, in Chromium, on random pages.** Two functions each side, over 250 pages and 4 seeds: `selectionElementOf(range)`, and `repaint` with a highlighter that only keeps the range. Pages hold nested blocks, blank text, invisible characters, `svg`, `style` and `template`. A third of the elements grow after their reference was made. Quotes are taken from inside the element, across its end, from elsewhere, and changed.

| Must be equal | Except |
| --- | --- |
| the element; the range's four ends, or null | nothing |

A throwaway version of the rules in section 5 was run this way: 15,600 repaints (2,024 refused, 3,047 running on past the element) and 15,366 selections, no difference. It can fail: without the once-only check, 13 of 1,780 repaints differed, and with a share of 0.8, 41 of 1,751 selections. A first run found one real mistake, a selection that starts inside an `svg`. The random numbers matter: a weak generator gave 3,500 repaints with none running on, and proved nothing.

**The session, in Node.** Old `comments.js` with no document against `comment-records` and `comment-session`: 400 lists of 60 steps (open, type, send, close, reopen, add, delete), comparing the stored records and every event told. Then the new side alone with storage refusing and taking again and the page reloading: 600 lists. After each step, each record in `outstanding()` holds the last words typed into it, and no revision was ever sent with two wordings.

A throwaway version of the two modules, 244 lines, compiled under the repository's settings, was run this way. 23,808 steps gave 6 differences, all of them D4's extra revision. With refusals and 1,310 reloads, 186,505 checks found no lost word. It can fail: reading the stored note in place of `outstanding()` lost 13,071. (A reload came only when nothing was waiting: words a full storage refused do not survive one, and nothing can make them.)

**Part b, in Chromium, on two copies of one page**, old bundle and new, real boot, no helper. One seeded list of at least 300 steps, 8 seeds, on `edits-tab-doc.html` and `reveal-deck.html`:

- select: words, a block, several blocks, all, by triple click, upward, by a held drag; press the pill's buttons; the two chords;
- hover and click in pick mode; Escape;
- type, delete, clear, paste, Shift-Enter, the send key, Send, Delete, drag the grip; two boxes at once;
- the page note; a card's note; Send on a card; add a message; delete a card; Hold on and off; the send key switched;
- replace a passage, remove it, put one above it, change its words; scroll; resize; a style switch (`replaceOpenBoxes`); `remount`;
- `closeAll` with `unbind`, then `bind`; a client-side move and back; storage refusing and taking again; a reload.

After each step compare:

| Must be equal | Except |
| --- | --- |
| the records in storage in the order they were made: kind, state, `rev`, note, quote, context, region without its id and times, page | D1 to D5, D10 |
| the events told: name, state, `rev`, note, the last argument, and the made-on element where one is given | the same; D7, D13 |
| the queued posts: type, `rev`, state | the same |
| for each box: placement, place, size, words, Send on or off and its label, focus | D6, D11 |
| painted ids, names and texts; pick mode and its outline; the pill's place and buttons | D8, D9, D11 |
| the page's `outerHTML` without Lahe's host and `data-lahe-id` | |
| words on screen that are in no record | the new side: only while storage refuses |

Run each excepted step on the new side alone and check it against its statement. Replace ids by the order they were made, and leave times out but for "moved or not". Any other difference is a stop: report it with its steps.

**Show that it can fail** first: save on a timer of 50 ms instead of at once; then put the session's words away and read the stored note at Send. Both must be reported.

## 10. Comments to move

### File headers

| File | `read-when` |
| --- | --- |
| `comments.ts` | A caller needs a new comment operation, or comments do not come back after a remount or a takeover. |
| `comment-session.ts` | A comment's words, state or revision are wrong after typing, sending or leaving it. |
| `comment-records.ts` | A comment is not saved, is saved and not sent, or comes back after it was deleted. |
| `comment-target.ts` | A comment carries the wrong quote, heading, subject or label. |
| `selection-region.ts` | A comment on a selection is tied to the wrong element, or to the whole page. |
| `slide-context.ts` | A note on a slide deck names the wrong slide, or none. |
| `quote-text.ts` | A comment's quote is not found in text that holds it. |
| `repaint-range.ts` | A comment is painted over too much, too little or not at all after a reload. |
| `comment-box.ts` | Changing what the comment box holds, or what a key or button in it does. |
| `box-size.ts` | The comment box jumps, grows wrongly or leaves the window. |
| `box-fit.ts` | The comment box has the wrong height for its text. |
| `box-place.ts` | A comment box opens over its passage, the rail or the edit bar. |
| `box-drag.ts` | Moving the comment box by its grip fails or loses the caret. |
| `box-styles.ts` | Changing how the comment box or the pick outline looks. |
| `pill-styles.ts` | Changing how the selection pill looks. |
| `note-text.ts` | Line breaks are lost or doubled in a card's note, or its caret jumps. |
| `card-notes.ts` | A card's note takes typing when it should not, or does not when it should. |
| `element-pick.ts` | Pick mode outlines or takes the wrong element. |
| `selection-pill.ts` | The pill is in the wrong place, or its buttons do the wrong thing. |
| `pill-offer.ts` | The pill shows during a drag, does not show, or does not go away. |
| `page-gestures.ts` | Adding a listener on the reviewed page for comments, or one piles up. |

### Folder doc

`docs/ongoing/code/browser-review-layer-review.md` gains these sections. Read each long comment before its code goes, and check it against this text; a reason that is missing here goes in too.

> **`comment-session.ts`, `comment-records.ts`: the words.** A key is saved in its own task, before anything is drawn. The session keeps the newest words itself. It once read them back from storage at Send, so words a full storage had refused were thrown away, and a page that had moved on in the browser sent nothing.
>
> *Revisions.* The agent's answer names a revision, and an answer to an older one is refused. Counting every key made each answer stale the moment the reviewer touched the box: one sentence went from 1 to 29. So keys are content, and one rewording is one revision. A draft left by a reload may be a sent comment caught in the middle of one, and nothing on the record says so. It is sent at a new revision, because at the old one no agent is woken.
>
> *Taking it back.* The first changed key makes a sent comment a draft: nobody should act on words being rewritten. Typing them back puts it back.
>
> *A refused save tells nobody.* If it did, the helper would confirm words this browser does not hold, and the next load would keep the older ones.
>
> *Delete takes the box down first, saving nothing.* Closing saves, and a deleted draft came back that way.
>
> **`selection-region.ts`: what a selection is about.** A triple click ends at the start of the next block, so the element around both ends was the whole page, and any change on it washed all of it. Ends that select nothing visible do not count. A selection over several blocks is tied to its first, because their parent is often the page. A reviewer who selects nearly all of something means that thing.
>
> **`repaint-range.ts`: finding may be loose, painting may not.** A record may be found in an element that only contains its words, because an agent wraps paragraphs. While a page is still drawing, that element can hold the whole document, and once every comment painted all of it. A missing wash comes a moment later; a wash over everything is a map that says nothing. Twice the length is the limit because an agent's addition is a sentence, and a container is twenty times the passage. The ancestors are read only when the element's last words begin the quote: without that check, 300 rewritten comments read the page 300 times and froze it for eleven seconds.
>
> **`comment-box.ts` and the `box-*` files.** A box is never made again while it is open. Its size is measured on a hidden copy at the starting width; measured on the field itself, the box changed the width that decided its size, and shook at each key. It opens beside the passage because under it, it hid what the reviewer was writing about. It stays where it is when the page scrolls or redraws.
>
> **`card-notes.ts`, `note-text.ts`.** The words on the card are the field: one node, read and typed in. It is `contenteditable` and not a text area, so nothing is swapped under a caret. A note is not made read-only on the way through a remount: the browser takes the caret out, and the rest of the sentence once drove a slide deck.
>
> **`pill-offer.ts`, `selection-pill.ts`.** During a drag the pill stood in the hand's way, the selection flipped, and the passage could not be selected. So it waits for the release and stands at the end the hand is not on. A remount is not a release. A release outside the window is seen at the next move with no button down. The press on its buttons is the one event Lahe takes, because it would clear the selection.
>
> **`element-pick.ts`.** The outline is a rectangle in Lahe's own surface. The page's element is never marked.

### Other docs

| Doc | Edit | Part |
| --- | --- | --- |
| `docs/ongoing/PERFORMANCE.md` | "How it is held" gains the three cases. Open items gain: one `mint` on 10,000 elements; a full tab refresh at each comment event but `typed` | a, b |
| `docs/ongoing/OUTBOX_COALESCING.md` 88, 228, 248, 256 | the new paths; refused words are held and tried again | a |
| `docs/diagrams/item_lifecycle.md` | one bullet: a draft found after a reload is sent at a new revision | a |
| `docs/ongoing/STYLE_GUIDE.md` 338 | the new paths | b |
| `docs/CONTRACTS.md` 394 | the row names `review/comments.ts` | b |
| `parts/target_layout.md` | the new modules | a, b |

### Board rows

| Open row | What this slice does |
| --- | --- |
| LAHE-one-home-for-styles, the only open row that names `comments.js` | Makes it easy: every color of the box and pill is in two files. Looks do not change here |
| LAHE-reveal-deck-drag-flake ("no pill while the button is held") | May settle it. D8 is two ways to get exactly that, but no run tied the flake to either. Leave the row open and note this |
| LAHE-send-key-everywhere | Leaves it. The store's |
| LAHE-outbox-is-one-list | Leaves it. The store's |
| LAHE-blocked-storage-says-nothing | Leaves it. Nothing is refused there, so W6 does not speak |
| LAHE-anchor-repeated-sections | Leaves it. The anchor engine's |
| LAHE-stale-highlight-registry | Leaves it: the ids are replay's to clear |

LAHE-readonly-click-feedback and LAHE-send-disabled-when-empty name the box and are done.

## 11. Order of work, and who builds it

**Cut it in two pull requests.** Each merges alone. Part a is about a third of the code, holds ten of the thirteen differences, and ends the eleven-second freeze, so it should not wait for the other.

**B10a, the words and the places.** The old `comments.js` stays and calls the new modules.

1. `quote-text`, `repaint-range`, `selection-region`, `slide-context`, `comment-target`, with their tests. Then part a of section 9, before anything uses them.
2. `comment-records`, `comment-session`, with their tests. Then the session run of section 9.
3. One manifest entry before `comments.js`: `path` `comment-records.ts`, `registers: ["commentWords"]`, `modules` the seven. The old file reads `LAHE.commentWords`, and requires the modules in Node. It loses its own copies: the quote functions, the region walk, the slide, `openBox`'s record, `type`, `flushReword`, `markReady`, `persist`, `appendToNote`, `mintReadyNote`, `remove`, `outstanding`, `repaint`. Cases of `comments_surface.test.js` that read a removed export move now.
4. D6 and D11 are one line each in the old file; make them now. So: D1 to D7, D10, D11 and D13 are in part a.
5. `comment_words_kept`, two of the `large_review` cases, the first spec list, the docs marked a.

**B10b, what is on the screen.**

1. `box-size`, `box-place`, `note-text`, `pill-offer`, with tests.
2. The two style files (compare their text with the old constants, byte for byte), `box-fit`, `box-drag`, `comment-box`, `card-notes`.
3. `element-pick`, `selection-pill`, `page-gestures`.
4. `comments.ts`; the bridge; the forwarder. The `commentWords` entry goes.
5. Part b of section 9, all specs of section 8, the drag case of `large_review`, the docs marked b.

**A Sonnet builder is enough for both**, one after the other. Give the review to a stronger model, with `comment-session.ts` and `comment-records.ts` (W5 to W12), `selection-region.ts` (T5) and `pill-offer.ts` (O3) named as the places to read line by line.

B10 needs B4 and nothing of B5, B6 or B7. With B5b merged first, the review folder's doc and the manifest are the only shared files. A Linux machine with Chromium is enough. Firefox and WebKit stay with the orchestrator, and matter for B10b: carets and `contenteditable` differ.

D6 changes what is on the screen, so its progress page carries a picture of the note box after Escape, light and dark.

The builder's contract names these principles: Laziness Protocol, Subtract Before You Add, Minimize Reader Load, Migrate Callers Then Delete Legacy APIs, Redesign From First Principles, Type System Discipline, Test Behavior Not Implementation, Prove It Works; and `PERFORMANCE.md`, read in full.

## 12. Open questions

Each has a recommendation, and the spec is written as if it were accepted.

1. **Send every draft found after a reload at a new revision (D4)?** It costs a number: a comment first sent at 2. The other way is a new field that says "was sent", which the helper and older pages would have to know. Recommended: the new revision.
2. **Escape in the page note box leaves the box and its words (D6)?** While it holds unsent words the page does not reload itself, as today after a click outside. The other way is to file the draft as a card and give an empty box, which needs a change in `tab_active.js`. Recommended: leave it, and let B7 decide about the card.
3. **Drop a comment opened and closed with nothing typed?** Today each leaves an empty draft and a card. Recommended: not here. It is a change of behavior the reviewer would see, and dropping records is the one thing this file must not get wrong. Put it on the board.
4. **Who brings opening a comment under 50 ms?** Recommended: a small slice on `mint` after B5b, measured in a browser. See section 4.
5. **Merge part a before B5b and B6?** Recommended: yes. It touches neither, and D1, D2 and the freeze are live today.

## Hand-back

**Size.** 63 statements, 21 modules, 13 deliberate differences. 40 old unit cases: 31 move, 1 stays, 8 dropped. No caller file changes, `overlay.js` included: it and `comments.js` make no direct call to each other, so B6 and B10 merge in either order.

**What someone would notice.**

- Words typed while storage is full are no longer dropped at Send, nor by "Add another message" (D1, D2).
- Enter works in a box left open across a client-side move (D3).
- A rewording cut off by a reload is sent at a new revision, so the agent is woken (D4).
- Escape no longer sends a blank comment, sends an untouched one again, or takes the page note box away (D5, D6, D10).
- A comment made by triple click is said to be lost when its passage is deleted (D7).
- The pill stays away during a drag (D8).
- After Send on a draft's card, the page reloads itself again (D11).

**Work that grew too fast.** Repainting 300 comments whose words had changed read the page 300 times: 11.4 seconds in one task. The new rule took 9 ms. A comment on three sections read 98,618 attributes; reading the page once is about 10,200.

**Still over 50 ms.** Opening a comment on 10,000 elements: one `mint` takes about 75 ms, and the rail then repaints every card. Carried to the anchor engine and B7.

**Limits.** The only time, 150 ms before the pill, stays. A held button now ends only with a release.

**Open questions,** with what I recommend:

1. Send any draft found after a reload at a new revision: yes.
2. Escape leaves the page note box and its words: yes.
3. Drop comments opened and left empty: not here; a board row.
4. Who makes `mint` faster: a small slice after B5b.
5. Merge the first half before B5b and B6: yes.

**Cut it in two.** B10a: the words, the places, the freeze. B10b: the box, the pill, the gestures. Each merges alone. Sonnet for both, one after the other, reviewed by a stronger model.

**Proved by running.**

- Every difference but D9, on the old code. For D4, the revision; that no agent is woken comes from reading the wake feed.
- D1 to D8, D10 and D11 in a patched scratch copy of the old file: 36 browser specs, 202 passed, 0 failed.
- The repaint and selection rules against the old: 30,966 comparisons, no difference.
- The saving and session rules, as throwaway modules in Node: no word lost in 186,505 checks.
- The signatures, under the repository's compiler settings and lint.

**Only read.** D9; what the rail does with a card whose words are not saved yet; the second spec list in section 8; Firefox and WebKit. Times come from one idle Linux machine. No box, pill or gesture module was built.

## 13. The orchestrator's decisions

These win over anything above that says otherwise.

1. **All five open questions are settled as recommended,** and so are the thirteen differences. Question 3 (comments opened and left empty) is a board row. Question 4 (`mint` on a big page) is a small slice after B5b.
2. **B10a starts now** and merges as soon as it is green, before B5b and B6. B10b starts from its merge.
3. **The pictures of D6** go in `docs/features/20261112.01_typescript_migration/shots/` as `b10a-*.png`: the note box before and after Escape, light and dark, from a made-up test page.
4. **W7 and `closeAll` with a full storage were never tried in a browser.** `comment_words_kept` covers both: a refused key and then a save that lands, and Present mode while storage refuses.
