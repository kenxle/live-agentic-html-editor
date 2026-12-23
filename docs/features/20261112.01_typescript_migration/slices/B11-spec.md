---
read-when: Building or reviewing slice B11 of the TypeScript migration.
---

# B11 spec: editing on the page, and how Lahe starts and comes back

This slice converts two files. `src/layer/editing.js` lets the reviewer change words, blocks and lists on the page, saves each change as a record, and takes it back. `src/layer/inject.js` puts Lahe back when the page throws it out. It is a rebuild to the behavior below, test first, not a translation.

**The rule everything serves.** Words the reviewer sees in the page are in a record, or the reviewer is told. Today that fails in the ways section 7 lists. The worst were found by running the old code:

- **Undo of an ordinary rewording does not work.** It answers "the region this record points at is not on the page" unless the new text still holds the whole old text. Shown in Chromium, Firefox and WebKit, and in the bundles of v0.3.0, v0.4.0 and main (T3).
- **Enter inside an `h1`, `h5`, `h6`, a quote, a `pre` or a bare `div` loses the second half.** Leaving the edit takes those words off the page, and the record says that the reviewer deleted them. Shown in all three engines for `h1` (R4).
- **An edit reopened after a reload becomes a second record,** whose "before" is the first edit's words (O5).
- **Words are lost when storage is full at the open or at the end of an edit,** after a client-side move, and when Present mode starts in the middle of a first edit (S5, S7, E5).
- **A mouse move with an edit open reads every block of the page:** 65 to 112 ms a frame on 10,000 elements (V9).

Statements are numbered by subject: S (saving), O (opening), K (keys), P (pasting, dropping, input methods), R (what a record holds), F (types and formatting), E (ending), T (taking back), Q (the page changes), V (what is drawn), J (starting and coming back).

**Words used here.** An *edit* is one stretch of writing, from opening a block to leaving it. Its first block is the *anchor*; blocks the reviewer adds are *new blocks*; together they are a *run*. A *unit* is a line the caret can be on: a block, or one item of a list. A *single block* is a table cell, a term, a caption, an old record or one list item from an old record: it has no run (the old code calls it "legacy").

Sources read whole: `CLAUDE.md`; the B10 spec, `B10a.md`, `B10b.md`, `B5a.md`, `B5b.md`, `B4.md`, `B5c.md` (on its branch); `target_layout.md`; `FREE_WRITING.md`, `PERFORMANCE.md`, `protected_region.md`, `merge_on_load.md`; `docs/ongoing/code/README.md` and the docs of the layer, `editing/` and `protection/`; `editing.js`, `inject.js`; the TypeScript modules they call. Read in part, by their headings and by search: the B2, B4, B5, B6, B7-B8, B9 and C5 specs; the architecture and plan of the migration; the first architecture; the free writing brief; `OUTBOX_COALESCING.md`, `FINGERPRINTING.md`, `SERVING_ARCHITECTURES.md`, `CONTRACTS.md`, `BULLETIN.md`. **Not read:** the free writing plan and reviews, and the folder docs of `contract`, `domain`, `review`, `rail`, `storage` and `sync` beyond search hits. `B6b.md` and `B7b.md` did not exist yet.

Line numbers are from `00142a6f`. Section 14 says what was run.

## 1. Scope

| Old file | Lines | Registers as |
| --- | --- | --- |
| `src/layer/editing.js` | 6,099 | `editing` |
| `src/layer/inject.js` | 382 | `inject` |

New modules under `src/browser/review-layer/`. Each stays under 400 lines. "Page" says whether it touches the DOM; the ones that do not are tested in Node.

| Module | One job | Page | Part |
| --- | --- | --- | --- |
| `editing/run-fields.ts` | What the blocks of an edit become as record fields | no | a |
| `editing/edit-record.ts` | The record a key, a commit, a recovery or a deletion writes | no | a |
| `editing/edit-records.ts` | The one way an edit is saved, queued, told and removed | no | a |
| `editing/edit-session.ts` | One edit's record: keys, taking back from ready, commit | no | a |
| `editing/draft-clock.ts` | When a long edit's draft is saved | no | a |
| `editing/moved-words.ts` | Which words of a split block are the page's own | no | a |
| `editing/size-limit.ts` | How full an edit is | no | a |
| `editing/edit-origin.ts` | The region, context and page of a new record | yes | a |
| `editing/record-finder.ts` | Which record a block belongs to, and where a record is | yes | a |
| `editing/take-back.ts` | Undo, retire, deleting a block, the late answer | yes, writes | a |
| `storage/undone-edits.ts` | Undone edits, kept until their answer comes | no | a |
| `editing/key-rules.ts` | What each key and input event means | no | b |
| `editing/step-history.ts` | Undo and redo inside one edit | no | b |
| `editing/open-blocks.ts` | The blocks of the open edit, in order | yes | b |
| `editing/edit-caret.ts` | The caret as unit and offset | yes | b |
| `editing/block-reading.ts` | Reading a block; reading an edit again only where it changed | yes | b |
| `editing/block-writes.ts` | Splitting, joining, deleting and inserting | yes, writes | b |
| `editing/block-types.ts` | Paragraph, headings, lists | yes, writes | b |
| `editing/format-words.ts` | Bold, italic, and the attributes that make an element editable | yes, writes | b |
| `editing/edit-words.ts` | Every word the editor shows | no | c |
| `editing/edit-styles.ts` | Its stylesheet | no | c |
| `editing/bar-place.ts` | Where the bar goes. Numbers only | no | c |
| `editing/nearby-text.ts` | The text above and below the frame; the caret's line | yes | c |
| `editing/page-room.ts` | Blank room below the page while writing | yes | c |
| `editing/type-menu.ts`, `editing/edit-bar.ts` | The menu and the bar | yes | c |
| `editing/edit-frame.ts` | Placing frame and bar, and following the block | yes | c |
| `editing/gap-finder.ts` | The gap under the pointer | yes | c |
| `editing/write-here-line.ts` | "+ Write here" | yes | c |
| `editing/writing-aids.ts` | The placeholder and the screen reader line | yes | c |
| `editing/run-edit.ts` | An open edit with a run | yes | d |
| `editing/cell-edit.ts` | An open single block | yes | d |
| `editing/page-events.ts` | The listeners on the page, and describing an event | yes | d |
| `editing/editing.ts` | Putting the pieces together | yes | d |
| `boot/inject.ts` | The remount contract | yes | e |
| `boot/route-hooks.ts` | Noticing a client-side move | yes | e |
| `review/reload/owed-scan.ts` | The page scan a commit owes, a moment later | no | e |

**The only modules that write to the reviewed page** are `block-writes.ts`, `block-types.ts`, `format-words.ts` and `take-back.ts`. Each write is inside `write(reason, ...)` of `write-epoch.ts`. A fifth way is `Highlights.setPageRoom`, which is B4's.

Other files changed:

| File | Change | Part |
| --- | --- | --- |
| `storage/store.ts` | spreads `createUndoneEdits(backing)` | a |
| `src/layer/index.js` 1748 | `persist` for replay goes through `tolerateStorageQuota` (S9) | a |
| `review/taken-blocks.ts` (new, 30 lines), `review/page-write.ts` | `writeRegion` keeps where a deleted block was, for T5 | a |
| `protection/run-snapshot.ts` | `rebuildBlock` puts the edge spaces back (Q5) | e |
| `protection/page-guard.ts` | reads the caret on `pointerup` too (Q6) | e |
| `src/layer/index.js` 1409 | owes the scan (section 4) | e |
| `domain/gestures.ts` 131 | the panel's words (D20) | c |
| `scripts/build-layer.js` | the one-copy guard (J8) | e |
| `src/shared/manifest.js`, the bridge test, two forwarders | as every slice | all |

`overlay.js`, the tabs, `comments.ts`, `replay.ts` and `rail-types.ts` do not change.

## 2. Behavior

"New" marks a deliberate difference (section 7). Where engines matter it is said; statements with no engine note were the same in the runs of section 14, or do not depend on the engine.

### Saving

- **S1. A record exists as soon as an edit is open.** It is a draft with no `after`, saved before anything is drawn and queued for the helper. No listener hears it, so no card is drawn. The first change is told as `typed`.
- **S2. Every change is saved in its own task,** before anything is drawn: a key, a paste, Enter, a type, a format, an undo step. The exception is S3.
- **S3. A long edit's draft waits for a pause.** At 16,384 bytes of new-block markup or more, a key is saved 300 ms after the last one, and at the latest with the first key that comes 1,500 ms after the first unsaved one. A block change, the key that takes a sent edit back (S6) and every way of ending save at once.
- **S4. A key is content, not a revision.** `rev` moves only at a commit.
- **S5. The edit holds its own newest record.** Every later step starts from it. The other fields come from storage each time, so an answer folded in meanwhile is kept. If storage has no such record for this page (refused at the open, or the address moved), the edit's own copy is used and saved for the page it was made on. **New** (D4, D5). Today every key and the commit then do nothing.
- **S6. Rewording a sent edit takes it back.** The first change of a `ready` record makes it a draft and says `withdrawnFromReady`, once. Going back to exactly what it was makes it `ready` again. **Only a `ready` record, and only one this edit took back. New** (D12): if the agent answered while the block was open, typing does not change the state; the commit makes a new revision.
- **S7. A refused save** (browser storage is full) keeps the words on the page and in the edit, adds the `STORAGE_QUOTA` failure through `onFailure`, tells no listener, queues nothing and throws nothing. Any other error is thrown. Refused records are tried again with the next key, at the end of the edit, at `bind()`, and after any other save of an edit that lands.
- **S8. Save, queue, then tell. New** (D15). Today listeners hear before the queue is written. A listener that ends the edit then puts the older draft into the queue after the committed record. Shown with a made listener; none in the product does it.
- **S9. A replay pass that cannot save a "lost" stamp adds the chip** and goes on. **New** (D13). Since B5b the error no longer stops the pass, but it goes to the console as an uncaught one. Shown.

### Opening

- **O1. Cmd-Shift-E** (Ctrl on other systems) opens the block that holds the caret. A list item opens its whole list, with the caret where it was. The caret does not move. With no caret in any block it starts *edit state*: no block is open, the bar shows its hint, and a click on a block opens it.
- **O2. What a press does.**

  | Press | No edit, no edit state | Edit state | An edit is open |
  | --- | --- | --- | --- |
  | on a block | the page's | the click opens it | inside the edit: moves the caret. Elsewhere: ends the edit (E1) |
  | in a gap between two blocks, on their container | the page's | starts writing there | ends the edit, starts writing there |
  | on "+ Write here" | | starts writing there | the same |
  | on the bar, its menu | | nothing ends | nothing ends |
  | on the rail | | leaves edit state | ends the edit |
  | on a scrollbar, or with another button | the page's | the page's | nothing ends |
  | the pill's Edit | as O1 | as O1 | as O1 |

  A plain click never opens an edit. A press that ends an edit still reaches the page: a link is followed.
- **O3. The chord with the rail focused** gives focus back to the page and does O1 at the last page caret. With a text field of the rail focused it does nothing.
- **O4. What can hold new blocks.** Not a table cell, a term, a caption, or a block whose parent is a table part or a list. Those open as a single block, as do records from before free writing whose markup nests blocks, and records anchored on one list item.
- **O5. One block, one record.** An open or `ready` edit of this block, or of a run that holds it, is opened again: same id, `before` from the record and never from the page. It is found by the element this page remembers, else as replay finds it: by each text the record is known by (`placeOf`). **New** (D3): today only the text of the first `before` is tried, so after a reload a second record is made.
- **O6. A record lets go of its block** when it is handled (unless `handled_not_on_page`), not handled, or a run whose words the agent placed and asked about. Then the block is the page's own, and typing there makes a new record.
- **O7. An empty notes page** (`lahe write`, notes review only) opens ready to type, once, a task after `bind`: a new paragraph at the start of the only `main`, else `body`. Not when the page has a content block (the front matter box is none) or an edit for the page's start waits to be put back.
- **O8. The page's facts are read once.** Region, label, heading and subject come from `targetOfElement` in `comment-target.ts`, inside one page reading; `context.quote` is null. The new record equals today's.

### Keys, with a run

Tried in Chromium, Firefox and WebKit: 96 cases, equal in all three except Shift-Tab. "Start", "middle" and "end" are the caret's place in its unit.

- **K1. Letters, and Backspace or Delete inside a unit,** are the browser's own.
- **K2. Enter.** A run can only grow after its anchor, so a title or quote cannot be pushed down by an empty line; there Enter at the start is refused.

  | Unit | Start | Middle | End |
  | --- | --- | --- | --- |
  | paragraph | an empty one stays above, the caret goes on in the text | two paragraphs | a new empty paragraph |
  | `h2` to `h4` | the same, both headings | two headings | a new empty **paragraph** |
  | `h1`, `h5`, `h6`, quote, `pre`, other blocks | nothing happens. **New** (D1): today the whole text goes into a second block and is lost | the rest becomes a **paragraph**. **New** (D1) | a new empty paragraph |
  | list item | an empty item above | two items | a new item; in an empty last item: ends the list, new paragraph after it |

  The space at the split goes. Bold around the split goes on in both halves. A selection is deleted first.
- **K3. Shift-Enter** is a line break, everywhere. At the end of a unit a second `br` holds the line open; it is not in the record.
- **K4. Backspace at the start of a unit** joins it to the unit before, across blocks and items; the caret stays between them. In the first unit it does nothing. **Delete at the end** joins the next one; in the last unit it does nothing. **New** (D18): deleting a word or to the line's edge does the same at an edge. Today the browser joins and leaves an empty paragraph until the commit. Shown.
- **K5. A selection over several units** that is deleted or typed over keeps the head of the first and the tail of the last as one unit. The anchor always stays, if empty.
- **K6. Undo** (Cmd-Z) and **redo** (Cmd-Shift-Z; also Ctrl-Y off the Mac) walk the edit's own steps: a burst of typing is one step and ends after 1,000 ms without a key; every block change, paste, format and type is one step; a Markdown shortcut is two, so one undo gives the typed characters back. At most 100 steps and 4,000,000 characters. The step puts back words, tags, blocks and caret. It never leaves the edit.
- **K7. Tab** goes to the bar's first control that can be used. **New for quotes and cells** (D10): the menu is off there, and in a quote Tab does nothing; in a cell it leaves with the edit open, and typing then goes nowhere. Shift-Tab is the browser's: in Chromium and WebKit it leaves the page here and the edit ends; in Firefox nothing happens.
- **K8. Escape** closes the bar's menu, else goes from any bar control back to the text, else ends the edit. From the menu button that is so today; from the others it does nothing. **New** (D10).
- **K9. Cmd-Enter** ends the edit.
- **K10. Arrows, Home, End, Page keys** are the browser's. On key-up, if the caret has left the edit, the edit ends. Inside the edit they cross blocks freely.
- **K11. Cmd-A** selects the whole edit and nothing outside it.
- **K12. The next key goes into the open edit. New** (D11). If an edit is open and nothing has focus (a comment written over it was sent), a key without Cmd or Ctrl first puts focus and caret back. Today the letters go nowhere while the frame still says "Editing". Shown.
- **K13. Everything else that would change the page outside the edit is refused** at `beforeinput`: any change whose selection or target range is not wholly inside, formats other than bold and italic (Cmd-U does nothing), lists or rules an engine offers.

### Keys, in a single block

- **K14.** As above, except: Enter always makes a nested `<p>` inside the block (its first line stays bare); Backspace at the start and Delete at the end do nothing; arrows that leave the block do **not** end the edit; no menu, no hotkeys, no shortcuts. **New** (D17): undo is the edit's own there too. Today it is the browser's, which cannot undo Enter. Shown.

### Pasting, dropping, input methods

- **P1. Paste is plain text.** A blank line starts a new block, a line end is a line break. The clipboard's `text/plain` is used and nothing else, `<b>` stays the four characters. **New in a single block** (D9): today the browser's rich paste runs there, with headings, links and pictures that load from their address. Shown. There a blank line is K14's nested paragraph.
- **P2. A drop** puts the plain text at the drop point, inside the edit only. Dragging words inside the edit copies them and does not move them, as today (open question 5).
- **P3. Cut** inside the edit is a delete. A cut that reaches outside does nothing.
- **P4. An input method's word** (also a dead key, dictation) is the browser's until it is finished. Only then is it posted, and only then does it count as a change (S6). **New** (D8): each step is saved in this browser, not queued, so a crash loses nothing. Today nothing is saved until the word is finished. Shown for a dead key and for Japanese.
- **P5. A key that belongs to an input method does nothing else. New** (D8): with `isComposing` or key code 229, Escape, Enter and Cmd chords are not Lahe's. Today Escape, which only closes the word list, ends the edit. Shown in Chromium through the protocol; a real input method was not run. **Engines matter:** WebKit sends the end of the word before its keydown, with code 229.
- **P6. A word composed outside the edit** cannot be stopped. The block is put back when it ends, and the edit ends.
- **P7. The limits:** 400 new blocks, 200,000 bytes of their markup, 4 MiB for the record. At 90 percent the bar says so. At the limit a key, a paste line or a new block is refused and the bar says that. A paste keeps what fitted.

### What a record holds

- **R1. One edit is one record,** whatever it spans: `before` and `before_html` of the anchor, pinned at the first opening and never taken again; the anchor's markup and tag now; the new blocks in order; `placement`; and `after`, `after_html` for the whole.
- **R2. Three shapes.** *Run*: there is a new block, a new tag, a list anchor or a page-start edit. *Plain*: one block's words changed and the record never had run fields: only `after` and `after_html`. *Cleared*: it had them and every new block is gone again: the run fields are written empty. A reopened run whose blocks were not found on the page stays *run*.
- **R3. A new block is stored as `cleanBlock` returns it:** text, `strong`, `em`, `br`, the two reset tags, `li`. A link or picture gives up its tag; the link's words stay.
- **R4. A block with words is never left out and never taken off the page. New** (D1). When `cleanBlock` refuses a block that has words, it is stored as a paragraph with those words, one line break between inner blocks. Reached by K2's split, and by "Paragraph" on an item that holds a nested list. Shown.
- **R5. `from_anchor`** marks a new block that is exactly words of the anchor's `before`, moved by a split. With one typed word in it, the whole block is new.
- **R6. Changed or not** is decided against `before`: text as text, markup as structure. Same text and other structure, or only another tag, is `format_only`. White space and line wrapping are no change.
- **R7. Numbering.** The first commit is revision 1. Each later commit that differs from what the edit opened with is one more. Deleting a block that has a record is one more. A take-back is a new record at 1.
- **R8. Nothing Lahe adds reaches a record:** the anchor's markup goes through `cleanMarkup`, a new block through `cleanBlock`.

### Types and formatting

- **F1. Six types:** paragraph, heading (`h2`), subheading, small heading, bulleted, numbered; by menu, hotkey or shortcut, one function for all. The shortcut counts only when it is all there is before the caret.
- **F2. On a list,** the two list types change the whole list; Paragraph works in the last item only and takes it out of the list. On another block (`h1`, quote, `pre`) the menu reads "Other block" and is off.
- **F3. Bold and italic go both ways.** On words that look bold the button takes bold off: the tag goes; if they still look bold, the page's style sheet does it, and `<not-bold>` says otherwise. No `style` attribute is left by Lahe, and none of the page's own is touched. Taking a whole `<not-bold>` back leaves no change.
- **F4. Engines matter here most.** Each writes its own markup for "not bold", and Firefox writes nothing for italic. `formatting_toggle`, `italic_sticks` run in all three.
- **F5. Delete** takes the caret's item when its list has another; else the caret's new block; else, with no new blocks, the anchor, as a `delete` record. With new blocks and the caret in the anchor it is off.

### Ending

- **E1. What ends an edit:** Escape, Cmd-Enter, a press or click outside, an arrow out, the window losing focus, opening another block, the page being left (`pagehide`; also `beforeunload`), Present mode, another window taking the review. Never the page removing the block, and never an element's own `blur`.
- **E2. Ending is once.** The edit is closed before the page is touched, so nothing it causes ends it again.
- **E3. In this order:** read the blocks; save (S8); take the edit's attributes off; take empty new blocks and items off; hide the frame; lift protection, which runs replay's commit pass on the saved record. **New order** (D4): saving comes first.
- **E4. The outcomes.**

  | At the end | What happens |
  | --- | --- |
  | nothing changed, first time open | the draft goes, told as `discarded` |
  | nothing changed since it was opened again | nothing |
  | changed back to the page's own `before`, once committed | `ready` again if this edit took it back; no new revision |
  | changed | `ready`, with `change` for the agent, told as `committed`, posted at once |
  | the save is refused | **the edit stays open**, with the chip. **New** (D4) |

- **E5. An ending that cannot wait** (leaving, Present mode, another window) closes the edit in any case. Words that could not be saved stay in memory and are tried again (S7). **New** (D6): Present mode and losing the review commit, too. Today they drop the edit and leave a draft with no Send on its card.
- **E6. Leaving the page** queues the record and asks sync for the closing post. `beforeunload` alone is not leaving: `sync.mayLeave()`.
- **E7. A draft edit left by a page that died is committed** by the next page that holds the review, at `start` or when it gets the review: every edit that has a change. **New for a first edit without new blocks** (D6). Today it stays a draft for good; only its Undo and "Mark as done" are offered. The brief's R5 wants it kept.

### Taking back

- **T1. Undo puts one record's `before` back** on its block and removes the record, here and at the helper. No other record and no other block changes. An open edit of that record closes without a commit.
- **T2. If the agent has acted** (handled, or a reply on a ready one: `undoTakesBack`), a take-back record goes out instead, `ready`, at once. A handled record stays; an answered `ready` one leaves. A second undo of the same record is refused with its sentence.
- **T3. The block is found as in O5. New** (D2). If it cannot be found nothing changes and the reason is returned.
- **T4. A run's own blocks go:** the ones this page remembers, and the ones matched from the insert point on with none skipped. A page block with the same words stays. The anchor gets its old tag and markup, cleaned.
- **T5. A deleted block** goes back beside the neighbor it had, as the same node. **New** (D7): after a reload too, because replay hands over what it takes out. Today that undo fails. Shown.
- **T6. Save first, then the page. New** (D14). When the record cannot be removed or the take-back not saved, the page stays as it is and the row says why. The same for deleting a block. Today a refused delete takes the block off the page with no record and no way back. Shown.
- **T7. An answer that comes after the undo** makes the take-back that undo would have made, for the undone revision only, and not for "not handled". **What was undone is kept in browser storage. New** (D7): only edits that were committed at least once, the newest 50 of a review.
- **T8. `retire(id)`** removes the record and leaves the page alone (the conflict card's "Take the page's").

### When the page changes under an edit

- **Q1. Protection puts the edit back** (B5's G11 to G24); editing moves onto the new elements (`rebind`): attributes, listeners, blocks, which words were moved. It is not a commit and not an opening.
- **Q2. The words kept are the reviewer's, also at the end.** A page listener that rewrites or replaces the block on the very key that ends the edit does not win, because protection runs between two listeners. So today; tried with both. Keep both as cases. A page that changes the block and ends the edit inside one listener of its own can still win; no case was found.
- **Q3. If the page takes the block away for good** the edit stays open, no key reaches it, and the frame hides (today a 12 px square stands in the window's corner). The end commits what was typed, and replay decides where it goes. Shown.
- **Q4. While an edit is open the page does not reload itself** (`isEditing`).
- **Q5. A space at the edge of a new block survives a redraw. New** (D16). `writeBlock` trims it; `rebuildBlock` adds the entry's own edge spaces again as text nodes. No rule of the allowlist changes.
- **Q6. The caret is also read on `pointerup`. New** (D16), so a redraw just after a click does not send it back one move.
- **Q7. A listener ending the edit from inside a save** is safe: the edit has set what it remembers, and the queue is written, before anyone hears (S8). B10b's follow-up about comments does not hold for a commit today, because the session is cleared first; it does hold for the queue's order.

### What is drawn

- **V1. Nothing is drawn on the page.** Frame, bar, menu, line, placeholder and screen reader line are in the closed surface. The page gets only the attributes of the element being edited, and one style rule for room.
- **V2. The frame** goes round the blocks the edit made or changed and the caret's block, 6 px outside.
- **V3. The bar** sits in the gap above the frame when it fits; else below, one line further down when there is room for "+ Write here"; never over the caret's line, nor off the window. It is cut down to its buttons when narrow.
- **V4. The bar's parts and words** as today: "Editing", type menu (run only), B, I, "Delete block" or "Delete item", the hint or a notice. Pressing one keeps the caret. The menu: arrows, Home, End, Enter, Escape, Tab; opens upward without room.
- **V5. Room.** While an edit is open the page has blank room below, 45% of the window. After it, only what the scroll place still needs. No jump.
- **V6. The caret's line stays in view** and above the bar after a key or paste, by an instant scroll.
- **V7. "+ Write here"** shows in the gap under the pointer, also below the last block (64 px), 10 px of slack over a block's edge; it stays while the pointer is on it; it goes when the pointer leaves, on the rail, on a blur, and when the edit ends.
- **V8. The placeholder** "Start writing" stands over an empty new block until the first key. The screen reader line says where writing starts, the new type, and "Sent to the agent".
- **V9. Following the page costs one look a frame.** See section 4.
- **V10. Cmd-Shift-E with no caret outlines nothing.** The panel says "editable areas will be outlined". It never was so. The words change (D20).

### Starting and coming back

- **J1. A start** is `boot` in `index.js` (B12's): from the script tag when the document is parsed, once; in a frame only when the tag allows it.
- **J2. Lahe comes back after:** a framework's morph event (the list of `morph-frameworks.ts`), `turbo:load`, `popstate`, `pageshow` with `persisted`, a client-side move (`pushState`, `replaceState`), and when a page change left no surface host.
- **J3. In this order,** in the same task: clear the listener groups `document`, `navigation`, `comments`, `editing`; put the host back if it is gone; bind again; merge the store; ask for a replay pass. Clearing first is the point: a hundred morphs leave the count of listeners as it was.
- **J4. What survives:** the surface host with rail, boxes, bar (the same node is put back), open comments, the open edit (its listeners are bound again; protection returns its blocks), waiting words, marks. **What is built again:** listeners; the page's name; the rail's cards when the page is another one. Only when the host itself is lost is the surface made new; boxes are then closed, drafts kept.
- **J5. A client-side move** with an edit open does not end it. Its words belong to the page it was opened on (S5).
- **J6. A history call that names the same page costs nothing. New** (D19). Today each one is a whole remount. Many pages call `replaceState` while scrolling: 20 calls with 100 comments were 20 remounts and 19 long tasks of 68 to 88 ms. Same page means the same `pageKeyFor`; the host must be there. Changes to the page itself are the observer's.
- **J7. `popstate`, `turbo:load`, a morph and a restore** always remount, as today.
- **J8. The first copy wins. New** (D21). When the script is run a second time (two tags, or a framework that runs body scripts at each visit), nothing of the second copy is registered or started. Today it replaces every module on `window.LAHE` and then throws: replay stops, and edits no longer come back. Shown.
- **J9. `watchForCspRefusal`** counts refusals of the helper's address, for the page's status. The chip is sync's.
- **J10. `teardown`** removes the observer, the hooks and the listeners. It puts a history function back only if it is still Lahe's own; else it leaves it and its own does nothing more. **New,** read only: today it would throw away a hook the page added later.

## 3. Callers

Found by a search over `src/`, `test/` and `scripts/`, then each opened and read. `index.js` stays JavaScript. **No call in it has to change** but the two edits of section 1 (1409, 1748).

| Caller | What it passes | Change |
| --- | --- | --- |
| `index.js` 951 | `createEditing({ store: scopedStore, reviewId, page, sync, notes: bool, railTextFocus: () => bool, onFailure })`. **`scopedStore` is a copy of the store's members made once, and its `readItem` answers null for a record of another page.** So a member added to the store is there; and S5 is needed | none |
| `index.js` 729, 971, 1060, 2066 | `bind({ page })`. The last on every remount, with the new page | none |
| `index.js` 714, 1055, 2335 | `teardown()`: another window, Present mode, the layer's end. `bind` may follow it | none |
| `index.js` 743, 2096 | `recoverWithdrawn().length`, once the window holds the review | none |
| `index.js` 819 | `replyAfterUndo(event.item, event.rev, event.reply && event.reply.status)`, for each accepted answer of the whole review, most of them for records nobody undid | none |
| `index.js` 845, 986, 1789, 2488 | `isEditing()` | none |
| `index.js` 987, 1790 | `isInEditState()` | none |
| `index.js` 1397 | `onChange((item, event) => ...)`: it looks at `event !== "typed"` and `reverts`, then asks the store | none |
| `index.js` 1658 | `rebind(element)`, from protection's restore. The new blocks come from `protectedBlocks()` during that call only | none |
| `index.js` 1702 to `conflict-answer.ts` 65 | `editing.retire(id)`, read for `retired` and `reason` | none |
| `index.js` 1314 to `tab_edits.js` 460, 604 | `onChange((item, event))`; `undo(id)`, read for `reverted` and `reason` | none |
| `index.js` 2491, 2495 | `state()`, `itemFor(element)`: for specs | none |
| `index.js` 2051 | `inject.install({ document, window, ensureRoot, rebind, merge, onRemount: fn or null })` | none |
| `index.js` 2085, 2318, 2394, 2582, 2585 | `watchForCspRefusal({ helperOrigin })`, `remount`, `counters[name]`, `log()`, `last()` | none |
| `comments.ts` | looks for `.lahe-edit-bar` in the surface root | the class stays |
| the pill's Edit | sends a real keydown of the chord to the document | O1 |

**What B11 calls:** the rail: nothing. `highlights.surface()`, `addSurfaceStyle("editing", css)`, `ensureStylesheet`, `pageRoom`, `setPageRoom`; `protect.mark`, `release`, `rebindTo`, `snapshot`, `protectedBlocks`; `replay.schedule`; `sync.recordItem(item, options)`, `deleteItem`, `commitOnUnload`, `mayLeave`; `targetOfElement` and, through it, `headingTextFor`. If B9c has renamed the last two of sync, take its names. `placeOf` in `record-place.ts` needs only `root` and `document` of its context; call it with `replaying()`.

**Removed, no reader anywhere** (searched in `src/`, `test/` and the fixtures): on the instance `setReview`, `setPage`, `isNotes`, `flushDraft`, `editBlockAtCaret`, `leaveEditState`, `openAfter`, `openMenu`, `closeMenu`, `setBlockType`, `typeActions`, `historyStep`, `FRAME_CLASS`, `BAR_CLASS`, `HINT_FINISH`; the option `window`; on the module `FORMATTING_MECHANISM`, `FRAME_STYLE`, `BREAK_SHAPE`, `FORMAT_SHAPE`, `TOOL_ATTR`, `MODE`, `FIRST_WORDS` and every number no test reads. The fallback heading walk (4447 to 4453) can never run. `counters` is read only by `scripts/measure_draft_write_cost.js`: change the script to count `innerHTML` reads, as `large_review` does. On `inject`: `REMOUNT_TRIGGERS`, `REMOUNT_ORDER`, `HISTORY_HOOKS`, `MORPH_EVENTS`, `OVERLAY_ROOT_ID`, `replayReason`, `byTrigger`, `rootMissing`, `isInstalled`, `registry`: read only by tests that move, or by nobody.

Read by specs only, so they stay: `state` (with `historyChars`), `sessionElements`, `barInfo`, `lineInfo`, `placeholderInfo`, `buttonNode`, `frameRect`, `frameLabel`, `announcements`, `liveText`, `openEmptyPage`, `setNotes`, `enterEditState`, `elementFor`, `format`, `deleteBlock`, `commit`.

## 4. Cost and limits

### Counted

Chromium, one idle Linux machine, `large-review.html` (10,092 elements), 41 to 61 open records. "Markup" is reads of `innerHTML`; "boxes" is reads of a rectangle. Times are for scale only.

| Operation | Today | Grows with | New |
| --- | --- | --- | --- |
| Opening an edit | 20,926 attributes, **one task of 234 ms** (142 to 173 for `editBlock` alone) | the page; records | One page reading, not one for each fact (O8). With B5c's kept reading `editBlock` took 40 and 74 ms with the old file. The rest is the search below |
| Is there a record for this block? | 13.5 ms, twice; then each run record reads the page again | records times page | Remembered elements first; the others inside one reading. 0.2 ms with B5c |
| **A mouse move over the page with an edit open** | **28,018 attributes, 2,800 markup reads (367,740 characters), 2,803 boxes, each frame. 65 to 112 ms** | the page | About 30 hit tests upward from the pointer, then the block found and the one after it: 3 ms (below) |
| The same on a press (`writeInGap`) | the same | the page | the same |
| **An edit open, nothing happening** | each frame 3 boxes, 9 texts looked at, 10 attributes, 1 style, and a forced layout; with 300 new blocks **303 boxes and 303 steps, 18,483 a second** | the edit | Each frame 2 boxes: the first and last framed block. All else only when one moved, or a key, caret move, scroll or resize came |
| A key, short edit | 4 markup reads, about 100 texts, 4 writes to storage | the unsent queue (the store's) | 1 markup read of the unit's block, the same writes |
| A key, 300 new blocks | 1,814 text steps, 607 boxes, every block's bytes counted again | the edit | The block's own; sizes are kept for each block |
| A caret move | 20 attributes, 2 texts | | the same |
| Enter with 300 new blocks | 605 markup reads, 203,748 characters, **88 ms** | the edit | The two blocks of the split. The record's exact size is measured only when the estimate passes 90% |
| A commit | 36,896 attributes, 2,906 texts; 17 ms here, then replay and the rail | the page | No scan in the commit's task (below) |
| The first key of a burst | a copy of every block's markup | the edit | A step keeps the strings of blocks not touched |
| Undo of a record | 40,328 attributes, 13 ms, to find the place (it was refused, D2) | the page | the remembered element, else one reading; 0.7 ms with B5c |
| `replaceState` by the page | a remount: 40 to 51 ms in the call and a pass of about 70 | records, page | nothing (J6) |
| A remount | listeners, store, a pass | records | the same |

**The commit's scan of the page** (`index.js` 1409, `noteStableBlocks(blockTextsIn(doc))`): 2,800 texts, 11 ms, at each event but `typed`. Its purpose: at a later reload, a block the page changed by itself is not painted as the agent's work; so the list must hold the reviewer's own change.

- *Taking the edited block alone* fails, as B9 said: replay may put another element in its place. It also fails when an edit adds a block, because the list is compared by position and all later ones move.
- *`createPathReader` helps only in part.* It gives a cheap path for each block inside one scan, so a change of words in place could be patched by path. A new or deleted block shifts the paths after it, and the scan is needed anyway. Two rules for that are not worth it. (It came with B9a, not B4.)
- *So the scan is owed, not dropped* (`owed-scan.ts`). A commit, undo or deletion owes it; it runs once, 250 ms after the last one, in its own task. A reload in between only finds the page's own movers not left out, and the page does not reload that soon after an action. With B5c merged the words come from its kept facts. **B12** may move the call.

**The gap under the pointer.** A throwaway version of the rule: from the pointer go up 6 px at a time and hit-test at the pointer's column and at 20 and 40 px to each side; the first block that is a leaf (the outermost list counts as one) is A; the block after it, B, comes from `leavesAfter(body, after A, 1)`; then today's test on A and B; stop when a block was found straight above and the pointer is not in its gap. Against today's rule on five fixture pages, 7,500 random points, 1,967 in a gap: 5 differences, all at the outer edge of a column or beside a table cell. The builder repeats this and may keep up to that many.

### Large-review cases

Every case of `large_review.spec.js` stays. New: ten mouse moves with an edit open read at most ten markups each; a second with an edit of 300 blocks open and nothing moving reads at most three boxes a frame; ten keys in that edit read ten markups; Enter in it reads at most six; opening an edit reads each attribute at most twice an element; twenty `replaceState` calls make no remount and no pass; a commit's own task reads no leaf text.

### Still over 50 ms

Opening an edit, until B5c merges and perhaps after (74 ms once). A commit with the rail's and replay's part (B6c, B7b, B5c, B12). A 300-block edit writes its whole record at each block change: 900,000 characters with 40 records unsent, most of it the one-list outbox (`LAHE-outbox-is-one-list`).

### Limits

| Limit | On a slow machine that is not broken | Verdict |
| --- | --- | --- |
| `DRAFT_IDLE_MS` 300, `DRAFT_MAX_WAIT_MS` 1,500, from 16,384 bytes | the save comes later, never not: each ending saves first. A crash costs at most what was typed since | keep |
| `TYPING_BURST_IDLE_MS` 1,000 | a late timer makes one undo step longer | keep |
| 100 steps, 4,000,000 characters | the oldest step goes; no words | keep |
| 0 ms: the paste flag, the empty page | order only. The paste flag guards against Firefox's second event; replace it by "this event was handled" | the flag goes |
| one frame: bar, line, frame | later drawing | keep |
| 120 ms fades | looks | keep |
| 200 texts looked at beside the frame | a bar in the second-best place | keep |
| the scan, 250 ms after a commit | later, not lost; a waiting one is run before a reload is saved | new |
| 50 undone edits | the oldest answer that comes after an undo makes no take-back | new; today a reload forgets all |
| 400 blocks, 200,000 bytes, 4 MiB | not times | keep |
| `LOG_LIMIT` 50 remounts | a list for specs | keep |

There is no retry and no poll. Nothing starts over.

## 5. Module design

### Rules every module follows

- The rules of `docs/ongoing/code/README.md`: no `any`, no `as` but `as const`, no `!`, no comment but the header, named exports with explicit types, no exported `let`, a `.ts` imports only `.ts`.
- The modules marked "no" under "Page" in section 1 name no DOM type and are handed what they need (clocks, storage, a function that measures). A unit test holds each.
- Nothing here calls the rail. What the rail must show goes through `onChange` and `onFailure`.
- `review/` may not import from `editing/` anything but `write-epoch.ts`; `editing/` may import from `review/`: `comment-target.ts`, `record-place.ts`, `replay-context.ts`, `replay.ts` (`schedule`, `REASON`), `taken-blocks.ts`, and the types of `box-place.ts`. So there is no cycle.
- With no `document`, `createEditing` still loads and answers: undo says that the block is not on the page, nothing is drawn.
- Use what exists: `tolerateStorageQuota`, `newItem`, `bumpRev`, `historyEntry`, `isDraft`, `isReplayable`, `editChangeText`, `runChangeText`, `buildRunAfter`, `blocksBytes`, `recordBytes`, `revertOf`, `takenBackIds`, `undoTakesBack`, `canDelete`, `replyApplies`; `enterIntentFor`, `edgeDeleteFor`, `historyIntentFor`, `blockTypeChord`, `markdownShortcutFor`, `formatIntentFor`, `gestureFor`; `insertPointAfter`, `startPointIn`, `hostFor`, `canHoldRun`, `runElementsFor`, `leavesAfter`, `swapTag`, `writeBlock`; `cleanBlock`, `cleanMarkup`, `blockText`; `markChrome`, `isInsideOverlay`; `listeners.on` with `GROUP.EDITING`.

The signatures below were compiled with `tsc -b` under the repository's settings and passed its ESLint rules, with a file that calls `createEditing`, `createUndoneEdits`, `createPageRoom`, `originOf`, `install` and `hookRoutes` with the real `document`, `window`, `store.shared`, `highlight.shared`, `listeners.shared` and a `Rail`, and hands the result to replay's `configure` and to protection's `install`. That file is not part of the slice. A builder may add what a test needs; a changed or missing member is a departure to write down.

### Part a, the words and the records

#### `editing/run-fields.ts`

```ts
import type { Item, Kind, Placement, RunBlock } from "../../../contract/record.ts";

export interface BlockVersion {
  readonly text: string | null;
  readonly html: string | null;
}
export interface WrittenBlock {
  readonly tag: string;
  readonly markup: string;
  readonly words: string;
  readonly moved: string | null;
}
export interface Sitting {
  readonly anchor: BlockVersion;
  readonly anchorTagAfter: string | null;
  readonly blocks: readonly RunBlock[];
  readonly placement: Placement;
}
export interface SittingStart {
  readonly before: BlockVersion;
  readonly anchorTag: string;
  readonly isContainer: boolean;
  readonly hadRunFields: boolean;
  readonly hasUnseenRun: boolean;
}
export type RecordShape = "run" | "plain" | "cleared";
export interface Verdict {
  readonly changed: boolean;
  readonly kind: Extract<Kind, "edit" | "format_only"> | null;
}
export declare function storedBlock(block: WrittenBlock): RunBlock | null;
export declare function shapeOf(sitting: Sitting, start: SittingStart): RecordShape;
export declare function compareVersions(before: BlockVersion, after: BlockVersion): Verdict;
export declare function verdictOf(sitting: Sitting, before: BlockVersion): Verdict;
export declare function isSameSitting(one: Sitting, other: Sitting): boolean;
export declare function sittingIn(item: Item): Sitting;
```

#### `editing/edit-record.ts`

```ts
import type { Item } from "../../../contract/record.ts";
import type { NewItemInput } from "../../../domain/item-revisions.ts";
import type { BlockVersion, RecordShape, Sitting } from "./run-fields.ts";

export type EditOrigin = Pick<
  NewItemInput,
  "page_origin" | "page_path" | "page_title" | "page_seq" | "source_hint" | "region" | "context"
>;
export declare function openedEdit(before: BlockVersion, origin: EditOrigin): Item;
export declare function draftEdit(item: Item, sitting: Sitting, shape: RecordShape): Item;
export declare function committedEdit(item: Item, sitting: Sitting, shape: RecordShape, wasCommitted: boolean): Item | null;
export declare function recoveredEdit(item: Item): Item | null;
export declare function deletedBlock(before: BlockVersion, origin: EditOrigin, existing: Item | null): Item;
export declare function wasCommitted(item: Item): boolean;
export declare function letsGoOfBlock(item: Item): boolean;
export declare function isNestedShape(item: Item): boolean;
```

#### `editing/edit-records.ts`

```ts
import type { Failure } from "../../../contract/failures.ts";
import type { Item } from "../../../contract/record.ts";
import type { UndoneEdits } from "../storage/undone-edits.ts";

export type EditEvent = "typed" | "committed" | "discarded" | "deleted" | "undone" | "reverted";
export type EditListener = (item: Item, event: EditEvent) => void;
export type Kept = "saved" | "refused";
export interface EditPost {
  readonly immediate?: "ready";
  readonly existing?: true;
  readonly withdrawnFromReady?: true;
}
export interface EditSync {
  recordItem: (item: Item, options?: EditPost) => unknown;
  deleteItem: (item: Item) => unknown;
  commitOnUnload?: () => unknown;
  mayLeave?: () => unknown;
}
export interface EditStore extends Partial<UndoneEdits> {
  read: (reviewId: string) => readonly Item[];
  readItem: (reviewId: string, id: string) => Item | null;
  write: (reviewId: string, item: Item) => unknown;
  remove: (reviewId: string, id: string) => boolean;
}
export interface EditRecords {
  all: () => readonly Item[];
  current: (id: string) => Item | null;
  open: (item: Item) => Kept;
  save: (item: Item, event: EditEvent, post?: EditPost) => Kept;
  drop: (item: Item, event: Extract<EditEvent, "discarded" | "undone">) => Kept;
  waiting: () => readonly string[];
  retry: () => void;
  onChange: (listener: EditListener) => () => void;
}
export declare function createEditRecords(options: {
  readonly store: EditStore;
  readonly reviewId: string;
  readonly sync: Pick<EditSync, "recordItem" | "deleteItem"> | null;
  readonly onFailure: ((failure: Failure) => void) | null;
}): EditRecords;
```

#### `editing/edit-session.ts`

```ts
import type { Item } from "../../../contract/record.ts";
import type { EditRecords, Kept } from "./edit-records.ts";
import type { Sitting, SittingStart } from "./run-fields.ts";

export type CommitOutcome =
  | { readonly kind: "committed"; readonly item: Item }
  | { readonly kind: "unchanged" }
  | { readonly kind: "refused" };
export interface EditSession {
  readonly id: string;
  item: () => Item;
  key: (sitting: Sitting) => Kept;
  keyWhileComposing: (sitting: Sitting) => Kept;
  commit: (sitting: Sitting, options: { readonly isLeaving: boolean }) => CommitOutcome;
}
export declare function createEditSession(options: {
  readonly item: Item;
  readonly isNew: boolean;
  readonly start: SittingStart;
  readonly opened: Sitting;
  readonly records: Pick<EditRecords, "current" | "save" | "drop">;
}): EditSession;
```

#### `editing/draft-clock.ts`

```ts
export declare const DRAFT_DEFER_BYTES: 16384;
export declare const DRAFT_IDLE_MS: 300;
export declare const DRAFT_MAX_WAIT_MS: 1500;
export interface EditClock {
  now(): number;
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(timer: number): void;
}
export interface DraftClock {
  key: (bytes: number, mustSaveNow: boolean) => void;
  flush: () => void;
  cancel: () => void;
  isWaiting: () => boolean;
}
export declare function createDraftClock(clock: EditClock, save: () => void): DraftClock;
```

#### `editing/moved-words.ts`

```ts
export interface SplitWords {
  readonly head: string | null;
  readonly tail: string | null;
}
export declare function foldWords(raw: string): string;
export declare function movedOffAnchor(anchorBefore: string | null, tailWords: string): string | null;
export declare function movedOnSplit(moved: string | null, headWords: string, tailWords: string): SplitWords;
export declare function isOnlyMovedWords(words: string, moved: string | null): boolean;
```

#### `editing/size-limit.ts`

```ts
export declare const CEILING_WARN_RATIO: 0.9;
export declare const RUN_BYTES_FACTOR: 8;
export declare const RUN_BLOCK_OVERHEAD: 96;
export interface RunSize {
  readonly blocks: number;
  readonly bytes: number;
}
export interface SizeLimit {
  note: (size: RunSize) => void;
  allows: (more: RunSize) => boolean;
  ratio: () => number;
}
export declare function createSizeLimit(measure: () => number): SizeLimit;
```

#### `editing/edit-origin.ts`

```ts
import type { PageView } from "../../../domain/page-identity.ts";
import type { EditOrigin } from "./edit-record.ts";

export type EditPage = Partial<Pick<PageView, "origin" | "path" | "title" | "seq" | "source_hint">>;
export declare function originOf(element: Element, page: Document, view: EditPage | null): EditOrigin;
```

#### `editing/record-finder.ts`

```ts
import type { Item } from "../../../contract/record.ts";
import type { EditRecords } from "./edit-records.ts";
import type { NewBlock } from "./open-blocks.ts";

export interface FoundEdit {
  readonly item: Item;
  readonly anchor: Element;
  readonly added: readonly NewBlock[];
}
export interface RecordFinder {
  remember: (id: string, anchor: Element, added?: readonly Element[]) => void;
  forget: (id: string) => void;
  placeOf: (item: Item) => Element | null;
  editOn: (block: Element) => FoundEdit | null;
  ownBlocks: (item: Item, anchor: Element) => readonly Element[];
}
export declare function createRecordFinder(options: {
  readonly document: Document;
  readonly records: Pick<EditRecords, "all" | "current">;
}): RecordFinder;
```

#### `editing/take-back.ts`

```ts
import type { Item, Kind } from "../../../contract/record.ts";
import type { ReplyStatus } from "../../../contract/replies.ts";
import type { UndoneEdits } from "../storage/undone-edits.ts";
import type { EditPage } from "./edit-origin.ts";
import type { EditRecords } from "./edit-records.ts";
import type { RecordFinder } from "./record-finder.ts";

export interface UndoResult {
  readonly reverted: boolean;
  readonly kind: Kind | null;
  readonly reason: string | null;
  readonly revert?: string | null;
}
export interface RetireResult {
  readonly retired: boolean;
  readonly kind: Kind | null;
  readonly reason: string | null;
}
export interface TakeBack {
  deleteBlock: (block: Element, existing: Item | null) => Item | null;
  undo: (id: string) => UndoResult;
  retire: (id: string) => RetireResult;
  answeredAfterUndo: (id: string, rev: unknown, status: ReplyStatus | null | undefined) => string | null;
}
export declare function createTakeBack(options: {
  readonly document: Document;
  readonly reviewId: string;
  readonly records: EditRecords;
  readonly finder: RecordFinder;
  readonly undone: UndoneEdits;
  readonly page: () => EditPage | null;
  readonly leaveSession: (id: string) => void;
  readonly replay: (reason: "commit" | "undo") => void;
}): TakeBack;
```

#### `storage/undone-edits.ts`

```ts
import type { Context, Item, Region } from "../../../contract/record.ts";
import type { StoragePort } from "./browser-storage.ts";

export declare const UNDONE_KEPT: 50;
export interface UndoneEdit {
  readonly item: Item;
  readonly region: Region;
  readonly context: Context;
}
export interface UndoneEdits {
  undoneEdit: (reviewId: string, id: string) => UndoneEdit | null;
  keepUndone: (reviewId: string, undone: UndoneEdit) => void;
  dropUndone: (reviewId: string, id: string) => void;
}
export declare function createUndoneEdits(storage: StoragePort): UndoneEdits;
```

#### `review/taken-blocks.ts`

```ts
export interface TakenBlock {
  readonly block: Element;
  readonly parent: Node;
  readonly next: Node | null;
}
export declare function keepTaken(id: string, taken: TakenBlock): void;
export declare function takenBlock(id: string): TakenBlock | null;
export declare function forgetTaken(id: string): void;
```


### Part b, writing on the page

#### `editing/key-rules.ts`

```ts
import type { BlockTag, EnterIntent, HistoryIntent } from "../../../domain/gestures.ts";

export interface InputFacts {
  readonly inputType: string;
  readonly isComposing: boolean;
  readonly isInSession: boolean;
  readonly isShiftEnter: boolean;
  readonly spansUnits: boolean;
  readonly isCollapsed: boolean;
  readonly atUnitStart: boolean;
  readonly atUnitEnd: boolean;
  readonly isFirstUnit: boolean;
  readonly isLastUnit: boolean;
}
export type InputDecision =
  | { readonly kind: "browser" }
  | { readonly kind: "typing" }
  | { readonly kind: "refuse" }
  | { readonly kind: "enter"; readonly isLine: boolean }
  | { readonly kind: "delete span" }
  | { readonly kind: "merge"; readonly with: "previous" | "next" }
  | { readonly kind: "type over" }
  | { readonly kind: "insert plain" }
  | { readonly kind: "history"; readonly step: HistoryIntent };
export declare function decideInput(facts: InputFacts): InputDecision;

export interface TypeFacts {
  readonly blockTag: string;
  readonly isItem: boolean;
  readonly isLastItem: boolean;
}
export declare function allowedTypes(facts: TypeFacts): ReadonlySet<BlockTag>;
export declare function tailTagFor(tag: string): string;
export declare function growsEdit(intent: EnterIntent): boolean;
export declare function plainPieces(text: string): readonly (readonly string[])[];
export declare function isInputMethodKey(event: { readonly isComposing?: boolean; readonly keyCode?: number }): boolean;
```

#### `editing/step-history.ts`

```ts
import type { EditClock } from "./draft-clock.ts";

export declare const SESSION_HISTORY_MAX: 100;
export declare const SESSION_HISTORY_MAX_CHARS: 4000000;
export declare const TYPING_BURST_IDLE_MS: 1000;
export interface StepBlock {
  readonly tag: string;
  readonly html: string;
  readonly moved: string | null;
}
export interface Step<Caret> {
  readonly anchor: StepBlock | null;
  readonly blocks: readonly StepBlock[];
  readonly caret: Caret | null;
}
export interface StepHistory {
  change: () => void;
  key: () => void;
  endBurst: () => void;
  undo: () => boolean;
  redo: () => boolean;
  report: () => { readonly undo: number; readonly redo: number; readonly chars: number };
}
export declare function createStepHistory<Caret>(options: {
  readonly clock: EditClock;
  readonly take: (last: Step<Caret> | null) => Step<Caret>;
  readonly put: (step: Step<Caret>) => void;
}): StepHistory;
```

#### `editing/open-blocks.ts`

```ts
import type { Placement } from "../../../contract/record.ts";

export interface NewBlock {
  element: Element;
  moved: string | null;
}
export interface OpenBlocks {
  readonly placement: Placement;
  readonly isContainer: boolean;
  anchor: () => Element;
  added: () => readonly NewBlock[];
  all: () => readonly Element[];
  blockAt: (node: Node | null) => Element | null;
  unitAt: (node: Node | null) => Element | null;
  unitBeside: (unit: Element, side: "previous" | "next") => Element | null;
  unitsBetween: (first: Element, last: Element) => readonly Element[];
  itemToDelete: (node: Node | null) => Element | null;
  host: () => Element | null;
  insertAfter: (block: Element, added: Element, moved: string | null) => void;
  replace: (old: Element, next: Element) => void;
  remove: (block: Element) => void;
  adopt: (anchor: Element, added: readonly Element[]) => void;
  touched: () => ReadonlySet<Element>;
  touch: (node: Node | null) => void;
  touchAll: () => void;
  settle: () => void;
}
export declare function unitsOf(block: Element): readonly Element[];
export declare function anchorBlockFor(element: Element): Element;
export declare function createOpenBlocks(options: {
  readonly anchor: Element;
  readonly placement: Placement;
  readonly added: readonly NewBlock[];
}): OpenBlocks;
```

#### `editing/edit-caret.ts`

```ts
import type { OpenBlocks } from "./open-blocks.ts";

export interface UnitSpot {
  readonly unit: number;
  readonly offset: number;
}
export interface EditCaret {
  readonly start: UnitSpot;
  readonly end: UnitSpot;
}
export declare function liveRange(view: Window): Range | null;
export declare function caretTo(view: Window, node: Node, offset: number): void;
export declare function caretToEnd(view: Window, element: Element): void;
export declare function isAtStart(range: Range, unit: Element): boolean;
export declare function isAtEnd(range: Range, unit: Element): boolean;
export declare function caretIn(blocks: OpenBlocks, range: Range | null): EditCaret | null;
export declare function placeCaretIn(blocks: OpenBlocks, caret: EditCaret, view: Window): boolean;
```

#### `editing/block-reading.ts`

```ts
import type { OpenBlocks } from "./open-blocks.ts";
import type { BlockVersion, Sitting, WrittenBlock } from "./run-fields.ts";

export declare function versionOf(element: Element): BlockVersion;
export declare function writtenBlock(element: Element, moved: string | null): WrittenBlock;
export declare function hasWords(element: Element): boolean;
export interface SittingReader {
  read: () => Sitting;
  size: () => { readonly blocks: number; readonly bytes: number };
}
export declare function createSittingReader(blocks: OpenBlocks, anchorTag: string): SittingReader;
```

#### `editing/block-writes.ts`

```ts
import type { EnterIntent } from "../../../domain/gestures.ts";
import type { OpenBlocks } from "./open-blocks.ts";

export interface WriteAt {
  readonly blocks: OpenBlocks;
  readonly view: Window;
  readonly anchorBefore: string | null;
}
export declare function writeEnter(at: WriteAt, range: Range, intent: EnterIntent): void;
export declare function writeBreakIn(cell: Element, range: Range, isLine: boolean, view: Window): void;
export declare function mergeUnits(at: WriteAt, first: Element, second: Element): void;
export declare function deleteSpan(at: WriteAt, range: Range): void;
export declare function writeText(at: WriteAt, range: Range, words: string): void;
export declare function deleteItem(at: WriteAt, item: Element): void;
export declare function deleteAdded(at: WriteAt, block: Element): void;
export declare function addParagraphAfter(at: WriteAt, block: Element): Element;
export declare function takeOutEmpty(blocks: OpenBlocks): void;
```

#### `editing/block-types.ts`

```ts
import type { BlockTag } from "../../../domain/gestures.ts";
import type { WriteAt } from "./block-writes.ts";

export interface TypeState {
  readonly label: string;
  readonly tag: string | null;
  readonly allowed: ReadonlySet<BlockTag>;
}
export declare function typeStateAt(at: WriteAt, unit: Element | null): TypeState;
export declare function writeType(at: WriteAt, unit: Element, tag: BlockTag): void;
```

#### `editing/format-words.ts`

```ts
import type { FormatCommand, FormatIntent } from "../../../domain/gestures.ts";

export interface FormatResult {
  readonly command: FormatCommand;
  readonly applied: boolean;
  readonly intent: FormatIntent;
}
export declare const EDITABLE_ATTRS: Readonly<Record<string, string>>;
export interface EditableHost {
  readonly element: Element;
  restore: () => void;
}
export declare function makeEditable(element: Element, options: { readonly isRunHost: boolean }): EditableHost;
export declare function prepareCommands(page: Document): void;
export declare function writeFormat(page: Document, scope: Element, command: FormatCommand): FormatResult;
```


### Part c, what is drawn

#### `editing/edit-words.ts`

```ts
export declare const LABEL_EDITING: "Editing";
export declare const HINT_FINISH: "Cmd-Enter or Esc to finish";
export declare const HINT_EDIT_STATE: "Click + Write here to add text. Esc to finish.";
export declare const INSERT_LINE_LABEL: "+ Write here";
export declare const DELETE_BLOCK_LABEL: "Delete block";
export declare const DELETE_ITEM_LABEL: "Delete item";
export declare const PLACEHOLDER: "Start writing";
export declare const CEILING_WARN: string;
export declare const CEILING_FULL: string;
export declare const NOT_SAVED: string;
export declare const UNDO_ALREADY_TAKEN_BACK: string;
export declare function writingAfter(blockWords: string): string;
export declare const WRITING_AT_START: "Writing at the start of the page";
export declare const SENT: "Sent to the agent";
```

#### `editing/edit-styles.ts`

```ts
export declare const FRAME_CLASS: "lahe-edit-frame";
export declare const BAR_CLASS: "lahe-edit-bar";
export declare const EDIT_STYLE: string;
```

#### `editing/bar-place.ts`

```ts
import type { Edges, PlaceFacts } from "../review/box-place.ts";

export declare const BAR_ROOM: 40;
export declare const BAR_GAP: 4;
export declare const FRAME_PAD: 6;
export interface BarFacts extends Pick<PlaceFacts, "viewport" | "railRoom"> {
  readonly frame: Edges;
  readonly barHeight: number;
  readonly textAbove: number | null;
  readonly textBelow: number | null;
  readonly caretLine: Pick<Edges, "top" | "bottom"> | null;
}
export interface BarSpot {
  readonly left: number;
  readonly top: number | null;
  readonly bottom: number | null;
  readonly side: "above" | "below";
}
export declare function barSpotFor(facts: BarFacts): BarSpot;
export declare function scrollToReveal(line: Pick<Edges, "top" | "bottom">, viewportHeight: number, barHeight: number): number;
export declare function roomWanted(viewportHeight: number): number;
```

#### `editing/nearby-text.ts`

```ts
export declare const TEXTS_LOOKED_AT: 200;
export declare function textBottomAbove(first: Element, edge: number): number | null;
export declare function textTopBelow(last: Element, edge: number): number | null;
export declare function caretLine(range: Range | null, view: Window): { readonly top: number; readonly bottom: number } | null;
```

#### `editing/page-room.ts`

```ts
import type { Highlights } from "../protection/highlight.ts";
import type { ListenerRegistry } from "../listeners.ts";

export interface PageRoom {
  keep: () => void;
  release: () => void;
  drop: () => void;
}
export declare function createPageRoom(options: {
  readonly window: Window;
  readonly document: Document;
  readonly highlights: Pick<Highlights, "pageRoom" | "setPageRoom">;
  readonly listeners: Pick<ListenerRegistry, "on">;
}): PageRoom;
```

#### `editing/type-menu.ts`

```ts
import type { BlockTag, Platform } from "../../../domain/gestures.ts";

export interface TypeMenu {
  readonly button: HTMLButtonElement;
  readonly list: HTMLElement;
  readonly rows: readonly HTMLButtonElement[];
  allow: (label: string, current: string | null, allowed: ReadonlySet<BlockTag>) => void;
  isOpen: () => boolean;
  open: (row: number) => boolean;
  close: () => boolean;
}
export declare function createTypeMenu(options: {
  readonly document: Document;
  readonly platform: Platform;
  readonly pick: (tag: BlockTag) => void;
  readonly backToText: () => void;
}): TypeMenu;
```

#### `editing/edit-bar.ts`

```ts
import type { BlockTag, FormatCommand, Platform } from "../../../domain/gestures.ts";
import type { TypeState } from "./block-types.ts";

export interface BarState {
  readonly mode: "run" | "legacy" | "no block";
  readonly type: TypeState | null;
  readonly remove: "block" | "item" | "off";
  readonly notice: string | null;
}
export interface BarActions {
  readonly format: (command: FormatCommand) => void;
  readonly setType: (tag: BlockTag) => void;
  readonly remove: () => void;
  readonly backToText: () => void;
}
export interface EditBar {
  readonly node: HTMLElement;
  show: (state: BarState) => void;
  hide: () => void;
  fit: (room: number) => void;
  focusFirst: () => boolean;
  isMenuOpen: () => boolean;
  closeMenu: (returnFocus: boolean) => boolean;
  holds: (x: number, y: number) => boolean;
  buttonNode: (name: string) => Element | null;
  report: () => BarReport | null;
}
export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cx?: number;
  readonly cy?: number;
}
export interface BarReport {
  readonly rect: PixelRect;
  readonly label: string;
  readonly hint: string | null;
  readonly notice: boolean;
  readonly typeVisible: boolean;
  readonly typeLabel: string;
  readonly typeDisabled: boolean;
  readonly formatVisible: boolean;
  readonly deleteVisible: boolean;
  readonly menuOpen: boolean;
  readonly menuUp: boolean;
  readonly menuRect: PixelRect | null;
  readonly typeRect: PixelRect;
  readonly focused: string | null;
  readonly rows: readonly {
    readonly tag: string;
    readonly label: string;
    readonly chord: string;
    readonly markdown: string;
    readonly disabled: boolean;
    readonly rect: PixelRect | null;
  }[];
}
export declare function createEditBar(options: {
  readonly document: Document;
  readonly platform: Platform;
  readonly actions: BarActions;
}): EditBar;
```

#### `editing/edit-frame.ts`

```ts
import type { EditBar, PixelRect } from "./edit-bar.ts";
import type { PageRoom } from "./page-room.ts";

export interface FrameSubject {
  readonly elements: readonly Element[];
  readonly caret: Range | null;
}
export interface EditFrame {
  show: () => void;
  hide: () => void;
  changed: (options?: { readonly reveal: boolean }) => void;
  rect: () => PixelRect | null;
  forget: () => void;
}
export declare function createEditFrame(options: {
  readonly document: Document;
  readonly window: Window;
  readonly surface: () => ShadowRoot | null;
  readonly bar: EditBar;
  readonly room: PageRoom;
  readonly subject: () => FrameSubject | null;
}): EditFrame;
```

#### `editing/gap-finder.ts`

```ts
import type { Edges } from "../review/box-place.ts";

export interface PageGap extends Edges {
  readonly block: Element;
  readonly y: number;
}
export declare const LINE_SLACK: 10;
export declare function gapAt(page: Document, x: number, y: number, options: { readonly strict: boolean }): PageGap | null;
```

#### `editing/write-here-line.ts`

```ts
import type { PixelRect } from "./edit-bar.ts";

export interface WriteHereLine {
  pointerMoved: (event: MouseEvent) => void;
  pointerAway: () => void;
  holds: (x: number, y: number) => boolean;
  remove: () => void;
  report: () => {
    readonly rect: PixelRect;
    readonly label: string;
    readonly opacity: string;
    readonly transition: string;
    readonly after: string | null;
  } | null;
}
export declare function createWriteHereLine(options: {
  readonly document: Document;
  readonly window: Window;
  readonly surface: () => ShadowRoot | null;
  readonly isWanted: () => boolean;
  readonly keepClearOf: () => readonly PixelRect[];
  readonly write: (after: Element) => void;
}): WriteHereLine;
```

#### `editing/writing-aids.ts`

```ts
import type { PixelRect } from "./edit-bar.ts";

export interface WritingAids {
  placeholderOn: (unit: Element | null) => void;
  say: (words: string) => void;
  forget: () => void;
  placeholder: () => { readonly text: string; readonly rect: PixelRect } | null;
  said: () => readonly string[];
}
export declare function createWritingAids(options: {
  readonly document: Document;
  readonly window: Window;
  readonly surface: () => ShadowRoot | null;
}): WritingAids;
```


### Part d, the open edit

#### `editing/run-edit.ts`

```ts
import type { BlockTag, FormatCommand } from "../../../domain/gestures.ts";
import type { TypeState } from "./block-types.ts";
import type { EditClock } from "./draft-clock.ts";
import type { CommitOutcome, EditSession } from "./edit-session.ts";
import type { FormatResult } from "./format-words.ts";
import type { NewBlock } from "./open-blocks.ts";
import type { Placement } from "../../../contract/record.ts";
import type { SittingStart } from "./run-fields.ts";

export interface EditReport {
  readonly mode: "run" | "legacy";
  readonly anchorTag: string | null;
  readonly placement: Placement | null;
  readonly runTags: readonly string[];
  readonly type: TypeState | null;
  readonly ceilingRatio: number;
  readonly historyDepth: number;
  readonly redoDepth: number;
  readonly historyChars: number;
}
export interface OpenEditing {
  readonly session: EditSession;
  readonly block: () => Element;
  blocks: () => readonly Element[];
  holds: (node: Node | null) => boolean;
  changed: () => readonly Element[];
  caretUnit: () => Element | null;
  focus: () => void;
  keydown: (event: KeyboardEvent) => boolean;
  keyup: (event: KeyboardEvent) => void;
  caretMoved: () => void;
  format: (command: FormatCommand) => FormatResult;
  setType: (tag: BlockTag) => boolean;
  removeAtCaret: () => "removed" | "refused" | "whole block";
  writeAfter: (block: Element) => void;
  moveTo: (element: Element) => boolean;
  rebind: () => void;
  leave: (options: { readonly isLeaving: boolean }) => CommitOutcome;
  drop: () => void;
  report: () => EditReport;
}
export interface EditingHost {
  readonly document: Document;
  readonly window: Window & typeof globalThis;
  readonly clock: EditClock;
  readonly end: (reason: string) => void;
  readonly changed: () => void;
  readonly say: (words: string) => void;
}
export declare function openRunEdit(options: {
  readonly host: EditingHost;
  readonly session: EditSession;
  readonly start: SittingStart;
  readonly anchor: Element;
  readonly placement: Placement;
  readonly added: readonly NewBlock[];
  readonly refind: () => Element | null;
}): OpenEditing;
```

#### `editing/cell-edit.ts`

```ts
import type { EditSession } from "./edit-session.ts";
import type { EditingHost, OpenEditing } from "./run-edit.ts";

export declare function openCellEdit(options: {
  readonly host: EditingHost;
  readonly session: EditSession;
  readonly block: Element;
}): OpenEditing;
```

#### `editing/page-events.ts`

```ts
import type { GestureInput } from "../../../domain/gestures.ts";
import type { ListenerRegistry } from "../listeners.ts";

export interface EditFacts {
  readonly isEditing: boolean;
  readonly isEditState: boolean;
  readonly isMenuOpen: boolean;
  readonly holds: (node: Node | null) => boolean;
}
export interface PageEventActions {
  readonly keydown: (event: KeyboardEvent) => void;
  readonly keyup: (event: KeyboardEvent) => void;
  readonly pressed: (event: MouseEvent) => void;
  readonly clicked: (event: MouseEvent) => void;
  readonly caretMoved: () => void;
  readonly pointerMoved: (event: MouseEvent) => void;
  readonly pointerAway: () => void;
  readonly windowLeft: () => void;
  readonly pageLeaving: (event: Event) => void;
}
export interface PageEvents {
  bind: () => number;
  release: () => void;
}
export declare function describeEvent(event: KeyboardEvent | MouseEvent, facts: EditFacts, view: Window): GestureInput | null;
export declare function createPageEvents(options: {
  readonly document: Document;
  readonly window: Window;
  readonly listeners: Pick<ListenerRegistry, "on">;
  readonly actions: PageEventActions;
}): PageEvents;
```

#### `editing/editing.ts`

```ts
import type { Failure } from "../../../contract/failures.ts";
import type { Item } from "../../../contract/record.ts";
import type { ReplyStatus } from "../../../contract/replies.ts";
import type { FormatCommand } from "../../../domain/gestures.ts";
import type { Highlights } from "../protection/highlight.ts";
import type { BarReport, PixelRect } from "./edit-bar.ts";
import type { EditPage } from "./edit-origin.ts";
import type { EditListener, EditStore, EditSync } from "./edit-records.ts";
import type { FormatResult } from "./format-words.ts";
import type { RetireResult, UndoResult } from "./take-back.ts";
import type { WritingAids } from "./writing-aids.ts";
import type { WriteHereLine } from "./write-here-line.ts";

export interface EditingOptions {
  readonly store?: EditStore;
  readonly reviewId: string;
  readonly page?: EditPage | null;
  readonly document?: Document | null;
  readonly sync?: EditSync | null;
  readonly highlights?: Highlights;
  readonly notes?: boolean;
  readonly railTextFocus?: () => boolean;
  readonly onFailure?: (failure: Failure) => void;
}
export interface EditingState {
  readonly open: boolean;
  readonly mode: "run" | "legacy" | null;
  readonly itemId: string | null;
  readonly blockId: string | null;
  readonly before: string | null;
  readonly editState: boolean;
  readonly anchorTag?: string | null;
  readonly placement?: string | null;
  readonly runTags?: readonly string[];
  readonly menuLabel?: string;
  readonly menuDisabled?: boolean;
  readonly enabledTypes?: Readonly<Record<string, boolean>>;
  readonly ceilingRatio?: number;
  readonly historyDepth?: number;
  readonly redoDepth?: number;
  readonly historyChars?: number;
}
export interface Editing {
  onChange: (listener: EditListener) => () => void;
  bind: (options?: { readonly page?: EditPage }) => { readonly bound: boolean; readonly listeners: number };
  unbind: () => void;
  teardown: () => void;
  rebind: (element: Element) => boolean;
  setNotes: (notes: boolean) => void;
  editBlock: (block: Element | null) => EditingState | null;
  commit: (options?: { readonly reason?: string }) => Item | null;
  deleteBlock: (block?: Element | null) => Item | null;
  format: (command: FormatCommand) => FormatResult | null;
  undo: (id: string) => UndoResult;
  retire: (id: string) => RetireResult;
  replyAfterUndo: (id: string, rev: unknown, status?: ReplyStatus | null) => string | null;
  recoverWithdrawn: () => readonly Item[];
  isEditing: () => boolean;
  isInEditState: () => boolean;
  enterEditState: () => EditingState;
  openEmptyPage: () => EditingState | null;
  itemFor: (element: Element) => Item | null;
  elementFor: (item: Item) => Element | null;
  state: () => EditingState;
  sessionElements: () => readonly Element[];
  frameRect: () => PixelRect | null;
  frameLabel: () => string | null;
  buttonNode: (name: string) => Element | null;
  barInfo: () => BarReport | null;
  lineInfo: WriteHereLine["report"];
  placeholderInfo: WritingAids["placeholder"];
  announcements: WritingAids["said"];
  liveText: () => string | null;
}
export declare function createEditing(options: EditingOptions): Editing;
```


### Part e, the page script

#### `boot/inject.ts`

```ts
import type { ListenerGroup, ListenerRegistry } from "../listeners.ts";

export type RemountReason = "turbo:load" | "popstate" | "pageshow-persisted" | "mutation" | "history:pushState" | "history:replaceState" | (string & {});
export interface Remount {
  readonly reason: RemountReason;
  readonly at: number;
  readonly persisted: boolean;
  readonly rootWasMissing: boolean;
  readonly rootRecreated: boolean;
  readonly handlersCleared: number;
  readonly replayScheduled: boolean;
}
export interface InjectCounters {
  remounts: number;
  rootsRecreated: number;
  handlersCleared: number;
  mutationFallbacks: number;
  bfcacheRestores: number;
  historyHooks: number;
  cspRefusals: number;
}
export declare const CLEARED_GROUPS: readonly ListenerGroup[];
export interface Injector {
  readonly counters: InjectCounters;
  start: () => void;
  remount: (reason?: RemountReason) => Remount;
  teardown: () => void;
  watchForCspRefusal: (options: { readonly helperOrigin?: string | null }) => void;
  log: () => readonly Remount[];
  last: () => Remount | null;
}
export interface InjectOptions {
  readonly document: Document;
  readonly window: Window & typeof globalThis;
  readonly registry?: ListenerRegistry;
  readonly ensureRoot: () => boolean;
  readonly rebind: () => void;
  readonly merge: () => void;
  readonly onRemount?: ((remount: Remount) => void) | null;
}
export declare function install(options: InjectOptions): Injector;
```

#### `boot/route-hooks.ts`

```ts
export interface RouteHistory {
  pushState: History["pushState"];
  replaceState: History["replaceState"];
}
export type RouteCall = "pushState" | "replaceState";
export declare function hookRoutes(history: RouteHistory, onRoute: (call: RouteCall) => void): () => void;
```

#### `review/reload/owed-scan.ts`

```ts
export declare const SCAN_QUIET_MS: 250;
export interface OwedScan {
  owe: () => void;
  take: () => boolean;
  cancel: () => void;
}
export declare function createOwedScan(options: {
  readonly clock: { setTimeout(run: () => void, ms: number): number; clearTimeout(timer: number): void };
  readonly scan: () => void;
}): OwedScan;
```

### How the hard parts work

**`edit-session.ts`.** Holds: the last item, what the edit opened with, whether the record was ever committed, whether this edit took it back from `ready`.

- `key` takes `records.current(id)`, or its own last item when that is null, puts in the fields of `draftEdit` and the state (S6), remembers that item, and only then saves it as `typed`. It returns "refused" when storage was full. The post options are today's: `existing` when the edit was not new; `withdrawnFromReady` on the one key that takes it back.
- `keyWhileComposing` stores and tells nobody (P4).
- `commit` answers E4's table. "Refused" leaves everything as it was, so the caller can stay open. With `isLeaving` it leaves the item in `records.waiting()`.
- It never reads the page. It gets a `Sitting`.

**`edit-records.ts`.** The one place that calls `store.write`, `store.remove`, `sync.recordItem` and `sync.deleteItem`.

- `save`: write; queue; tell. A refused write keeps the item in memory by id and goes no further. A save that lands takes its own id off, then tries the others once, and queues each that lands with the options it was refused with.
- `open` writes and queues but does not tell (S1).
- `drop`: remove from storage first; only when that landed, `deleteItem` and tell. A refused removal answers "refused" and nothing changed.
- `current` and `all` lay the waiting items over the stored ones.

**`record-finder.ts`.** Remembers one anchor element and the new blocks for each id. `placeOf(item)`: the remembered anchor while it is connected; else `placeOf` of `record-place.ts` with `placement` and `tagAfter`, which tries each text the record is known by. `editOn(block)` asks the remembered elements first, then all outstanding edits (O6) in one `withPageReading`: first the anchors, then the runs. An element taken off the page is forgotten.

- **A tag change moves the memory** to the new element (`replace` in `open-blocks.ts` tells it).
- Replay keeps its own memory of places (`bindings`). The two are not joined: replay's is filled only by a pass, and an edit that is still open must not be in it.

**`take-back.ts`.** Undo in this order: find the record; decide drop or take back; close an open edit of it without a commit; find the block; make the take-back or ask for the removal, and **save**; then write the page in one `write`; then `replay("undo")` in a microtask, after the write has closed. What is dropped and may have reached the helper goes to `keepUndone` first. "May have reached": it was committed at least once (`wasCommitted`).

- Restoring a plain edit writes `cleanMarkup(before_html, { keepWhitespace: true })`. The markup was cleaned when it was taken (R8), so for a true record nothing changes (D24). A run's anchor goes through `writeBlock` or `cleanMarkup`, as today.
- A deletion's place is `takenBlock(id)`, kept both by `deleteBlock` here and by replay's `writeRegion`. It goes when the record goes.

**`undone-edits.ts`.** One stored list per review, key `lahe.undone.v1:<review>`, newest last, `{ item, region, context }`. Reading keeps only entries whose item passes `isValidItem` and whose region and context are objects. A write refused by a full storage keeps the entry in memory and is not an error: the undo itself has worked.

**`open-blocks.ts`.** Units are worked out for one block when asked (`unitsOf`), and neighbors by `nextElementSibling` in a list or the next block; no list of all units for each key. `touch(node)` marks the block a change landed in; `settle` clears the marks once the edit was read.

**`block-reading.ts`.** The reader keeps, for each block, its stored form and its bytes, and reads again only the touched ones. `Sitting` is put together from the kept parts. The whole `after` is joined only when the record is written, not at every key of a long edit.

**`step-history.ts`.** `take(last)` gives the state now and hands back the same strings for blocks not touched since `last`. A key inside a burst takes nothing.

**`key-rules.ts`.** `decideInput` is one table over `inputType` and the facts of `InputFacts`; `run-edit.ts` and `cell-edit.ts` carry out what it says and decide nothing. Its order is today's: input method; outside the edit; history; Enter; deletes; paste and drop; formats; text; every other `insert...` refused. `tailTagFor` gives the tag when `isWritableBlockTag` says so, else `p`.

**`run-edit.ts` and `cell-edit.ts`** give the same `OpenEditing`. `editing.ts` holds at most one, and never asks which it is but for the report.

**`edit-frame.ts`.** One frame loop while an edit is open. Each tick reads the first and last framed block's box and compares with the last ones. It places everything again when they moved, or when `changed()` was called since. Scroll, resize, a key and a caret move call `changed()`. When `subject()` has no connected element, the frame hides (Q3). The bar's fit is asked only when the text, the width or the place changed: today it clears two styles and measures on every frame.

**`gap-finder.ts`.** Section 4. It ignores Lahe's own nodes in the hit list, which stand over the page.

**`editing.ts`.** `teardown` commits first (E5). `bind` calls `records.retry()`.

**`inject.ts`.** The observer's callback asks only whether the host is there. `route-hooks.ts` calls the browser's function first, then `onRoute`; `inject.ts` compares `pageKeyFor(pageFrom(...))` before and after and remounts on a difference or a missing host. If a later script wrapped the function too, unhooking makes ours pass through (J10).

**The one-copy guard** is one line that `build-layer.js` writes around the layer's code, not a module: by the time a module runs, the second copy's others have registered themselves. `if (!(window.__lahe && window.__lahe.booted)) { ... }`. When B12 ends the registrations, the guard moves into `main.ts`.

### Bridges

| Part | Manifest entry | `registers` | `modules` |
| --- | --- | --- | --- |
| a | `editing/edit-records.ts`, just before `editing.js` | `editRules` | the ten of part a under `editing/` |
| a | `storage/store.ts` keeps its entry | | |
| b | the same entry | `editRules` | and the eight of part b |
| c | `editing/edit-bar.ts`, after it | `editView` | the eleven of part c |
| d | `editing/editing.ts` at the old file's place; the two above go | `editing` | itself, `edit-words.ts`, `size-limit.ts`, `step-history.ts` |
| e | `boot/inject.ts` at the old file's place | `inject` | itself |

In Node the old file requires the `.ts` modules itself, as `comments.js` did in B10a. `src/layer/editing.js` and `src/layer/inject.js` end as forwarders with a `FORWARDERS` entry. `layer_leaves_bridge.test.js` pins the names. No two modules of one entry may export the same name; a script found none among the values above.

## 6. Tests

### Old unit cases, accounted for

By a script that lists every `test(` line in the files that load `editing.js` or `inject.js`, leaving out the cases that use neither.

| Old file | Cases for this slice | Move | Stay | Dropped |
| --- | --- | --- | --- | --- |
| `editing_surface.test.js` | 22 | 20 | 0 | 2 |
| `editing_run.test.js` | 5 | 4 | 0 | 1 |
| `reopened_edit.test.js` | 9 | 8 | 1 | 0 |
| `storage_quota_typing.test.js` | 2 of 5 | 2 | 0 | 0 |
| `reword_not_handled_floor.test.js` | 3 | 0 | 3 | 0 |
| `free_writing_f1_fixes.test.js` | 3 of 5 | 2 | 0 | 1 |
| `remount_contract.test.js` | 7 of 10 | 4 | 0 | 3 |
| **Total** | **51** | **40** | **4** | **7** |

New files are under `test/unit/browser/review-layer/`, in the folder of the module.

| Line | Case | Now | Covers |
| --- | --- | --- | --- |
| `editing_surface` 32, 43, 60, 76 | what capture reads: words, typed breaks, rewrapped lines, nothing | `block-reading.test.ts`, `versionOf` | R6, R8 |
| 80, 89, 110 | an edit; markup alone; re-indented markup | `run-fields.test.ts` | R6 |
| 121 | the commands are closed to two | dropped: `FormatCommand` is a type | `gestures.test.ts` |
| 134, 179 | `styleWithCSS` off; the attributes of an editable element | `format-words.test.ts` | F3, V1 |
| 140 | what each formatting gesture writes | dropped: the table is private | F3, by `formatting_toggle` in three engines |
| 154, 167 | bold taken off styled text; the engine's own spelling | `run-fields.test.ts` | R6, F3 |
| 187 | committing with nothing open | `editing.test.ts` | E2 |
| 194, 257, 269, 288, 311 | undo: no such record; which states drop; twice; the helper's copy; a draft never sent | `take-back.test.ts` | T1, T2 |
| 339, 362, 381 | a break read back; the change line; an empty break | `run-fields.test.ts`, with the markup written out | K2, K3, R6 |
| `editing_run` 21, 25, 42 | the pinned words; the hint is the gesture table's | `edit-words.test.ts` | V4 |
| 47 | the numbers | `step-history.test.ts`, `size-limit.test.ts` | K6, P7 |
| 53 | protection offers two members | dropped: the compiler says so | |
| `reopened_edit` 127, 140, 154, 166, 183 | opening alone; the first key; typed back; the commit; a first commit | `edit-session.test.ts` | S4, S6, E4, R7 |
| 225 | a crash while reworded, as the server's file shows it | **stays**: it joins the forwarder to the server's code | E7 |
| 256 | recovery leaves a first draft alone, and the open edit | `edit-record.test.ts`; the open edit in `editing.test.ts`. **The first half turns round** (D6) | E7 |
| 286, 302 | a run draft is committed; an empty one is not | `edit-record.test.ts` | E7 |
| `storage_quota_typing` 191, 218 | a commit with storage full; any other error | `edit-records.test.ts`. **191 changes:** the edit stays open (D4) | S7 |
| `reword_not_handled_floor` 252, 272, 282 | typing over a refused edit | **stay**: they join `sync.js` and the server | O6 |
| `free_writing_f1_fixes` 78, 99 | the size estimate is never too small | `size-limit.test.ts`, with `recordBytes(committedEdit(...))` | P7 |
| 117 | the source spells no placement | dropped for `editing.js`: take it out of the list and drop line 135. The rest of the case stays | |
| `remount_contract` 66, 76, 88 | the list of triggers; the morph names; the written order | dropped: they test constants. Three behavior cases take their place | J2, J3 |
| 93, 112, 152, 178 | the groups; clear before bind, 100 times; the host only when gone; `pageshow` | `inject.test.ts` | J2 to J4 |

`editing_surface` and `editing_run` end up empty; the builder lists them for removal.

### New unit files

| File | Proves |
| --- | --- |
| `edit-records.test.ts` | S1, S7, S8 (a listener that commits inside `typed`: the queue ends with the committed record), the retry |
| `edit-session.test.ts` | S4 to S6, E4, E5, P4, an answer folded in while open |
| `edit-record.test.ts`, `run-fields.test.ts`, `moved-words.test.ts` | R1 to R7, E7 |
| `take-back.test.ts` | T1, T2, T6, T7 over a new store on the same storage; storage refusing |
| `undone-edits.test.ts` | the 50; bad stored values are left out |
| `draft-clock.test.ts`, `step-history.test.ts`, `size-limit.test.ts` | S3, K6, P7, each on a fake clock |
| `key-rules.test.ts` | the whole table of K1 to K14 and P1 to P5 as facts in, decision out |
| `bar-place.test.ts` | V3, V5, V6 |
| `inject.test.ts`, `route-hooks.test.ts`, `owed-scan.test.ts` | J2 to J7, J9, J10; the scan |

A module that writes to the page is proved in the browser. Do not build a second DOM.

### New browser spec

`test/browser/edit_words_kept.spec.js`, on the free writing fixtures and `edits-tab-doc.html` with the real boot. One case for each, all of which fail on the old bundle except the last two:

1. Enter in the middle of `h1`, `h5`, quote, `pre`, `div`: both halves on the page and in the record, also after Escape and a reload.
2. "Paragraph" on an item with a nested list keeps the inner words.
3. Undo of a word changed in the middle, of a heading, of an edit with a new block; from the row.
4. Reworded, reloaded, reworded again: one record, revision 2, the first `before`.
5. Storage refused at the open, then taken again: the next key saves.
6. Storage refused for the last keys, then Escape: the edit stays open; storage back, Escape: committed whole.
7. A client-side move with an edit open, more keys, Escape: ready, for the first page.
8. Present mode in the middle of a first edit: committed. A crash in the middle of one: committed by the next load.
9. An undo, a reload, then the late answer: a take-back.
10. A deletion, a reload, undo: the block is back beside its neighbor.
11. Escape during a composition (through the protocol): the edit is open.
12. A rich paste in a table cell: plain, and no request for the picture.
13. Tab in a cell, then Escape: back in the cell. A comment sent over an open edit, then letters: they are in the edit.
14. Undo, delete and a commit without a change while storage refuses: nothing half done, protection lifted, no error on the console.
15. A page that calls `replaceState` 20 times: no remount. A second copy of the script: an edit still comes back.
16. A page listener that rewrites, or replaces, the block on the ending key.
17. The table of K2 to K10 as one loop, 96 cases, expected values written out.

Engines: 1, 11, 12, 13 and 17 in all three; the rest in Chromium.

### Browser specs to run, by name

Run with no other browser run open. A script checked that each exists.

- **Every part, the editing list (36):** `free_writing_bottom_room`, `free_writing_capture`, `free_writing_empty`, `free_writing_flow_fix`, `free_writing_flow_fix_rail`, `free_writing_host`, `free_writing_line_lifecycle`, `free_writing_r14`, `free_writing_repaint`, `free_writing_seams`, `free_writing_types`, `free_writing_undo`, `free_writing_undo_reload`, `f1_editing_fixes`, `editing_before_pinned`, `editing_change_intent`, `editing_commit_outside`, `editing_navigation`, `editing_two_regions`, `editing_undo`, `edits_tab`, `edits_undo_rows`, `paragraph_break`, `formatting_toggle`, `formatting_survives`, `italic_sticks`, `delete_list_item`, `typing_caret_vs_repaint`, `typing_cost`, `restore_keeps_spaces`, `protection_layers`, `cp2_mid`, `undo_reaches_helper`, `no_duplicate_text`, `split_not_conflict`, `restructured_run_stays`.
- **Also with them (6):** `keep_mine_live_page`, `conflict_toast`, `present_mode`, `takeover_walk`, `reverted_edit`, `living_in_the_page`.
- **Part d:** `ac1_walk`, `ac2_walk`, `ac3_walk`, `cp2_walk`, `auto_reload`, `card_click_jump`, `change_highlight`, `choice_buttons`, `copy_export`, `end_review`, `graceful_failure`, `live_chart_observer`, `mark_done`, `probable_place`, `rail_design`, `send_key`, `status_truth`, `style_switcher`, `zoom_viewer`, `selection_popover`, `comment_words_kept`, `print`, `replay_run_anchor`, `replay_run_insert`, `replay_run_fix_round`, `replay_run_flow_fix`, `bundle_registration`, `window_goodbye`.
- **Part e:** `living_in_the_page`, `bfcache_restore`, `framed_boot`, `csp_refusal`, `app_fixture`, `multi_page_review`, `linked_docs_rail`, `change_highlight`, `auto_reload`, `steady_reload`, `bundle_registration`, `restore_keeps_spaces`, `typing_caret_vs_repaint`, `free_writing_repaint`.
- **Cost:** `large_review`, after each part.

The first two lists, 327 cases, took 5.7 minutes with four workers here.

## 7. Deliberate differences

"Shown" means that the old behavior was reproduced by running it. "Tried" means that the change was made in a scratch copy of the old file and the first two lists of section 6 passed with it: 324 passed, 2 skipped, 1 failed. The failure ("crash mid-sitting, sigkill") waited too long for the page check; it passed 12 of 12 alone with the change and 12 of 12 without. It is a known flake (`LAHE-list-edit-reload-page-check`). Trying does not test the builder's code.

| # | Old | New | Noticed? |
| --- | --- | --- | --- |
| D1 | **Enter in the middle of `h1`, `h5`, `h6`, a quote, `pre` or `div`: the second half left the page and the record.** The agent was told to delete it. The same for an item with a nested list made a paragraph. Shown | The rest is a paragraph; a block with words is always stored (K2, R4). The split tried | **yes**, both |
| D2 | **Undo refused most rewordings:** "Could not undo this". Shown | It works (T3). Tried | **yes**, a person |
| D3 | **After a reload the same block got a second record,** with the first edit's words as `before`. Shown | One record, next revision (O5). Tried | **yes**, both |
| D4 | **With storage full: an edit opened then saved nothing, ever; keys at the end were lost at Escape;** the page showed the words. Shown | The words are held and tried again; the edit stays open when its end cannot be saved (S5, S7, E4) | **yes**, a person |
| D5 | **After a client-side move the edit saved nothing more** and stayed a draft of the old page. Shown | It goes on, for its own page (S5) | **yes**, both |
| D6 | **Present mode, another window or a crash in a first edit left a draft for good.** The card has no Send. Shown | It is committed (E5, E7). Tried. The other way: a Send button on the card (the tabs') | **yes**, both |
| D7 | An answer after undo and reload was dropped, so the words came back into the page. A deletion could not be undone after a reload. Shown | Both work (T5, T7) | **yes**, both |
| D8 | Escape that closes an input method's list ended the edit; an unfinished word was in no record. Shown through the protocol | P4, P5. The keys tried | **yes**, who writes with one |
| D9 | A rich paste in a table cell kept headings, links and remote pictures. Shown | Plain text (P1). Tried | **yes**, a person |
| D10 | Tab in a cell left with the edit open; in a quote it did nothing; Escape on B did nothing. Shown | K7, K8 | **yes**, a person |
| D11 | After sending a comment over an open edit, letters went nowhere. Shown | They go into the edit (K12) | **yes**, a person |
| D12 | An edit answered while its block was open became a draft at the first key, and `ready` when typed back: the agent was asked again. Shown | The state stays until a commit (S6). Tried | an agent |
| D13 | A passage lost while storage is full threw to the console. Shown | A chip (S9) | hardly |
| D14 | With storage full a refused delete took the block away with no record; a refused undo changed the page first; a commit without a change threw and left the block protected, so replay skipped it. The first and last shown | T6, E3 | **yes**, a person |
| D15 | Listeners heard before the queue was written. Shown with a made listener | S8 | no |
| D16 | A redraw dropped a space at the edge of a new block, and could send the caret back one move. Read only | Q5, Q6 | a person |
| D17 | Undo in a table cell did not undo Enter. Shown | K14 | a person |
| D18 | Deleting a word at a block's start left an empty paragraph. Shown | K4 | hardly |
| D19 | `replaceState` while scrolling froze the page: about 70 ms each. Shown | J6 | **yes**, as speed |
| D20 | The panel promised an outline that never was there | The words, below | a person |
| D21 | A second copy of the script stopped replay. Shown | J8. Tried by hand on two pages, not with the specs | **yes**, on such a page |
| D22 | Hovering read the page each frame; so did an open edit its blocks | Section 4. In 5 of 7,500 points at a column's edge the line shows elsewhere or not | as speed |
| D23 | Names nobody reads | gone | no |
| D24 | **Undo wrote a record's stored markup into the page as it was,** so a changed record could run code. Shown | It is cleaned first (section 8) | no |

**If one is refused,** keep the old outcome by leaving out: D1 nothing, it cannot be kept; D3 the texts in `editOn`; D4 the "refused" branch of `commit`; D6 the first-draft branch of `recoveredEdit` and the commit in `teardown`; D9 the paste rule of `cell-edit.ts`; D10 to D12, D17 and D18 one line each in `key-rules.ts` or the session; D16 the two lines in `protection/`; D19 the comparison in `inject.ts`; D21 the guard. The rest are repairs with no other side.

### Words, for the owner

| Where | Old | New |
| --- | --- | --- |
| Shortcuts panel, Cmd-Shift-E with no selection (`gestures.ts` 131) | "As you hover, editable areas will be outlined. Click an area to hand edit it. Esc to finish." | "Click a block to edit it, or + Write here to add text. Esc to finish." |
| The bar, when the end of an edit could not be saved | nothing | "Not saved yet: this browser's storage is full. Keep this page open." |
| Undo refused because storage is full (the row adds "Could not undo this: ") | an error on the console | "this browser's storage is full" |
| Undo, block not found | "the region this record points at is not on the page", "the anchor this record points at is not on the page" | "its passage is not on this page" |

No other word changes. The panel's line can also be made true by drawing the outline; that is a feature and not here.

## 8. Security

### Whom this code can and cannot stop

The reviewed page's own scripts run in the same window as Lahe. They can read and write `localStorage`, call `window.__lahe`, change the page and send any event. So a page can put words into an open edit, end it, or change a record, and nothing here can prevent that. What the checks below protect is (1) the page against markup that came from somewhere else: the clipboard, a drop, a stored record, the server; and (2) the agent against markup posing as Lahe's or as instructions. Page text in a record stays data (`before`, `after`, `new_blocks`), as `CONTRACTS.md` has it.

### What becomes markup, and what stays text

| Input | Becomes |
| --- | --- |
| paste, drop | text nodes, `br` and new paragraphs. Never markup |
| page text read back | an anchor: `cleanMarkup`. A new block: `cleanBlock`, an allowlist |
| a record's `before_html`, on undo | `writeBlock`, which builds only the allowlist; else `cleanMarkup` |
| undo and redo steps | the edit's own `innerHTML`, from memory, never from storage |
| agent text | none. This code shows no agent text |
| the first words of a block, in the screen reader line | `textContent` |

### The checks

No check is left out, moved behind another, or merged. "Fails when" is how to show that the test can fail.

| Check | Protects | Test | Fails when |
| --- | --- | --- | --- |
| `beforeinput` refuses a change that reaches outside the edit (K13) | the page's other blocks | `free_writing_host`, the cases named "every block outside keeps its outerHTML" | the target range is not asked |
| Only `text/plain` is taken from a paste or drop (P1, P2) | the page: no scripts, no remote pictures | `free_writing_host`, "a paste of formatted HTML", "a rich drop"; case 12 of the new spec | `text/html` is read |
| `cleanBlock` on each new block, at capture | the record, the agent | `free_writing_capture`; the domain's `run-blocks` tests | the raw markup is stored |
| R4's fallback stores **words only,** and goes through `cleanBlock` again | the same | `run-fields.test.ts`: a refused block with a script, a handler and an `li` in it | the refused markup is stored |
| `cleanMarkup` on the anchor (R8) | the record | `editing_undo`, "no record carries anything the library added" | the raw markup is stored |
| Undo writes cleaned markup (T4, **D24**) | the page, from a changed record | `f1_editing_fixes`, "a before_html the run allowlist refuses"; a new one for a plain edit with `onerror` | the raw string is written |
| `rebuildBlock` adds edge spaces as text nodes (Q5) | the page | `f1_editing_fixes`, "the restore rebuilds run blocks through the allowlist" | the entry's markup is set |
| Undone edits from storage pass `isValidItem` | the queue, from broken values | `undone-edits.test.ts` | the check is taken out |
| A take-back is made only for the undone revision, accepted, and not "not handled" (T7) | the source, from a wrong removal | `take-back.test.ts`, `free_writing_seams` | the revision is not compared |
| Every Lahe node is marked, and events on it are not page events | the page's edit from the rail's keys | `rail_focus`, `page_hotkeys_fenced` | `isInsideOverlay` is not asked |
| The size limits before a write (P7) | storage, the server | `free_writing_types`, "at 90 percent", "multibyte" | `allows` answers true |

### What `inject` trusts

| Input | What is trusted | If the page forges it |
| --- | --- | --- |
| morph, `turbo:load`, `popstate`, `pageshow` events | that something changed | a remount: work, no loss |
| `history.pushState` and `replaceState` | the address the browser then shows, not the arguments | the page may move among its own paths, as it can anyway |
| `securitypolicyviolation` | the directive and the start of the blocked address, for a count | a wrong count |
| the id of the surface host | that the host is there | a page element with this id makes Lahe think it is there, as today. Compare the node, not the id: `index.js` holds it; **carry to B12** |
| `window.__lahe.booted`, for the one-copy guard (J8) | that a copy runs | a page can keep Lahe from starting. It can do that today in other ways |

### For the owner

1. **D24** and the plain paste in cells (D9) close two ways for outside markup to reach the page. No check gets weaker.
2. **Replay has the same hole and is not in this slice:** `page-write.ts` 75 writes `after_html` of a plain edit without cleaning it. Shown: a stored record with an `onerror` ran its code at the next load. The fix is one call to `cleanMarkup(..., { keepWhitespace: true })`. Whoever can change a stored record is mostly the page itself, so the danger is small; a record that came from the server or another address is the case that matters. **Recommended: do it in part a,** with its own test, since that part touches the file.
3. **The one-copy guard** trusts a name on `window`. Recommended: accept.

## 9. Words on screen and in no record, and the reverse

Every state found, by walking each exit of the old file and by the runs of section 14.

| State | Reached today? | New |
| --- | --- | --- |
| **On screen, in no record** | | |
| Storage full at the open; everything typed after | yes, shown | held, tried again (S5, S7) |
| Storage full for the last keys, then any ending | yes, shown | stays open, or held in memory (E4, E5) |
| After a client-side move | yes, shown | saved for its page |
| The second half of a split, before the ending; after it, nowhere | yes, shown | stored (R4) |
| An input method's unfinished word | yes, shown | stored in the browser |
| A long edit's last 300 to 1,500 ms | yes, shown; lost only in a crash | the same, by choice |
| Two edits on one block in one window | no: opening a second one ends the first | |
| The same review in two tabs | no: the second is read-only. The one that loses the review ends its edit (E5) | |
| A comment box over the edit | no words lost, but letters after it go nowhere: shown | K12 |
| A key while the block is off the page | the key does nothing, so no word is on screen. Shown | the same |
| The page rewrites its own markup with `innerHTML +=` during an edit | **the reverse:** the new blocks stand twice on the page, once in the record. Shown | left: protection's. A board row |
| Words the page itself puts into the open block | they are taken as the reviewer's. Shown | left: nobody can tell them apart |
| **In a record, not on screen** | | |
| A first edit after Present mode, a crash or a lost review, reloaded | yes, shown | committed, and replay shows it |
| An undo that storage refused after the page was changed | by reading | T6 |
| A deletion that storage refused | the reverse: the block is gone, no record. Shown | T6 |
| The answer to an undone edit, after a reload | the source keeps the words, no card. Shown | T7 |
| Replay cannot find the anchor | the card says "lost": B5's | |
| A `not_handled` edit | on purpose: the page is the file | |
| A picture or link in a split's second half | the link's words stay; its address and the picture are in no record, until the page loads again. Shown | left (open question 4) |

## 10. The old file against the new

The builder keeps the scripts outside the repository and writes the totals in `B11a.md` to `B11e.md`. The old side of each part is the bundle before that part, so only its own changes can differ. **D-numbers of a part are checked on the new side alone.**

- **Part a, in Node.** Random `Sitting`s, 20,000: the record of `draftEdit`, `committedEdit`, `recoveredEdit` against the old file run over a fake element. Then lists of 60 steps, 400 of them: open, key, typed back, commit, reopen, answer, undo, late answer, delete. Equal: stored records, queued posts with their options, events. Then the new side alone with storage refusing, taking again, and reloads, 600 lists: after each step the last words typed are in storage or in `waiting()`, and no revision was sent with two wordings.
- **Part b, in Chromium.** One operation at a time on random blocks (bold, `br`, links, nested lists, blank text): split, join, delete a span, insert, each type, bold and italic. Equal: the page's markup and the caret as unit and offset.
- **Part c, pictures.** Bar in its five states, menu down and up, frame with one and three blocks, line, placeholder, a narrow window; light and dark: byte for byte, before colors move to tokens. Then once more with tokens, looked at by a person. `gapAt`: 7,500 points on five pages, at most 5 different, each looked at. `barSpotFor` against the old numbers on 10,000 random facts.
- **Part d, a walk,** on `blog.html`, `lists.html`, `md_render.html`, `edits-tab-doc.html` and `formatting-doc.html`; old bundle and new, real boot, no server; 8 seeds of 300 steps a page:
  - open by chord, by click in edit state, by a gap, by the line; click in, out, on a link, on the rail;
  - letters, space, the shortcuts, Enter, Shift-Enter, Backspace, Delete, word deletes, arrows with and without Shift, Home, End, Tab, Escape, Cmd-A, B, I, Z, Y, the six hotkeys;
  - paste of one line, three blocks, markup; a drop; cut; a composition through the protocol;
  - each bar button, the menu by keys;
  - the page: replace the block, its parent, all of `main`; change its words, tag or a neighbor; put a block above; remove it; a morph event;
  - undo from the row; delete; Present mode; blur; scroll; resize; a client-side move and back; storage refusing and taking; a reload.

  | Must be equal after each step | Except |
  | --- | --- |
  | records in the order they were made, without ids and times | D1 to D7, D12, D14 |
  | posts: state, `rev`, options, order for each item | D15 |
  | events told | D15 |
  | `main`'s markup without Lahe's own attributes | D1, D9, D17, D18 |
  | caret, focus, open or not, the state report | D4, D8, D10, D11 |
  | bar, line, placeholder, screen reader line | D22 |
  | words on screen in no record | the new side: only while storage refuses |

- **Part e.** 100 remounts of each kind; equal: the listener count by group, the order of the five steps, the log. D19 and D21 alone.

**Keeping the walk steady,** from `B5b.md` and `B10b.md`: replace ids by order; leave a region's `lost` out of the immediate look, as replay stamps it on its own time; look again after a longer wait before calling a settled difference; run old against old on each seed first, and put aside a seed that differs from itself; no slide deck. New here: stop the 1,000 ms burst timer from deciding (mock the page's clock, or wait 1,100 ms before each undo); put the pointer off the page unless the step is about it, or the line's loop changes what is drawn; keep the outbox short, the write of a long one moves timers.

**Show that it can fail** first: save a key on a 50 ms timer; leave `moved` out of a split; read the stored record at the commit in place of the edit's own; drop one touched block from the reader. Each must be reported.

## 11. Comments and docs to move

### File headers

| File | `read-when` |
| --- | --- |
| `editing.ts` | A caller needs a new editing operation, or an edit does not come back after a remount or a takeover. |
| `edit-session.ts` | An edit's state or revision is wrong after typing, typing back or leaving. |
| `edit-records.ts` | An edit is not saved, is saved and not sent, or is told to the rail at the wrong time. |
| `edit-record.ts` | An edit's record has the wrong kind, change text or fields after a commit or a crash. |
| `run-fields.ts` | New blocks are missing from a record, or a change is called no change. |
| `draft-clock.ts` | Changing how often a long edit is saved while typing. |
| `moved-words.ts` | The agent adds words a second time after a paragraph was split. |
| `size-limit.ts` | The bar says an edit is full too early, too late or not at all. |
| `edit-origin.ts` | An edit carries the wrong region, heading or page. |
| `record-finder.ts` | Undo says a passage is not on the page, or a second record appears for one block. |
| `take-back.ts` | Undoing an edit or a deletion does the wrong thing, here or for the agent. |
| `undone-edits.ts` | Undone words come back after a reload. |
| `taken-blocks.ts` | An undone deletion does not go back to its place. |
| `key-rules.ts` | Changing what a key, a paste or an input method does in an open edit. |
| `step-history.ts` | Cmd-Z inside an edit takes back too much or too little. |
| `open-blocks.ts` | The wrong block or list item is taken for the caret's. |
| `edit-caret.ts` | The caret lands in the wrong place after Enter, a join or a type change. |
| `block-reading.ts` | Typing in a long edit is slow, or a record holds old words. |
| `block-writes.ts` | Enter, Backspace, paste or Delete item leaves the wrong blocks. |
| `block-types.ts` | Changing a block to a heading, list or paragraph goes wrong. |
| `format-words.ts` | Bold or italic does not stick, or leaves a style attribute. |
| `edit-words.ts` | Changing a word the editor shows. |
| `edit-styles.ts` | Changing how the bar, the frame or "+ Write here" looks. |
| `bar-place.ts` | The bar covers the text, or the page scrolls wrongly while writing. |
| `nearby-text.ts` | The bar takes a place where there is text. |
| `page-room.ts` | The page jumps when an edit opens or ends. |
| `type-menu.ts` | The block-type menu's keys or rows are wrong. |
| `edit-bar.ts` | Adding a control to the edit bar. |
| `edit-frame.ts` | The frame does not follow its block, or an open edit costs work while idle. |
| `gap-finder.ts` | "+ Write here" is offered at the wrong place, or hovering is slow. |
| `write-here-line.ts` | "+ Write here" stays, flickers or does not show. |
| `writing-aids.ts` | The placeholder or the screen reader line is wrong. |
| `run-edit.ts` | A key, paste or bar button does nothing in an edit with several blocks. |
| `cell-edit.ts` | Editing a table cell, a term or a caption goes wrong. |
| `page-events.ts` | An edit ends when it should not, or does not when it should. |
| `inject.ts` | Lahe does not come back after the page changed, or comes back too often. |
| `route-hooks.ts` | A client-side move is not noticed. |
| `owed-scan.ts` | The reviewer's own change is marked as the agent's after a reload. |

### Folder docs

Read each long comment before its code goes, and check it against this text; a reason that is missing goes in too. `docs/ongoing/code/browser-review-layer-editing.md` gains:

> **What an edit must not lose.** `before` is pinned at the first opening. If it moved to the last committed words, replay would never match the source again and the agent would get a change that is none. A commit is the reviewer leaving, never the page pulling the block out from under them. There is one commit for each edit: taking `contenteditable` off fires `blur`, and a listener on it once committed a second time. So the edit is closed first, and there is no blur listener on the block.
>
> **`edit-records.ts`, `edit-session.ts`.** The edit holds its newest record itself. It once read it back from storage at each key, so an edit opened with a full storage, or on a page that had moved on, typed into nothing. A refused save is never posted: the helper would confirm words this browser does not have, and the next load would keep the older ones. The queue is written before anyone is told, so nobody can put a newer record in front of an older one.
>
> *A key is not a revision.* Counting keys made every answer stale on arrival.
>
> *Taking back from ready* happens at the first changed key, and is posted at once, so that the agent does not act on words being rewritten. Only a `ready` record is taken back. A refused edit is not on the page; typing there makes a new card.
>
> **`run-fields.ts`, `moved-words.ts`.** A literal agent must be able to follow the record word for word. Splitting a paragraph moves the page's words into a new block; marked `from_anchor`, they are not added again. With one typed word in it, the whole block is new: the anchor's markup leaves the moved words out, so each word is there once. A block that cannot be stored as it is, is stored as a paragraph. It was once left out, and Enter in a title deleted half of it.
>
> **`record-finder.ts`.** An edit's reference holds the words from before the edit. The page now shows the words after it. Searching for the first alone found nothing, and undo refused nearly every rewording since at least v0.3.0. The undo specs passed because their edits left the old text whole.
>
> **`take-back.ts`.** Undo asks nobody. What it leaves depends on whether the agent has acted: if not, the record goes; if so, the agent must be asked to take the words out, or the next rebuild brings them back. The answer can come after the undo, even after a reload. A block of the page that carries the words of a run's later block is not the reviewer's and stays.
>
> **`key-rules.ts`, `block-writes.ts`.** The browsers do not agree on what Enter makes. So Lahe cancels it and writes the blocks itself, and then has to do the same for each delete across an edge. Within one block the browser is right and is left alone. A composition cannot be canceled; one that starts outside the edit is put back at its end. `execCommand` stays for bold and italic: splitting a selection that begins inside a tag is what it is good at. What it writes for "not bold" is not kept: HTML has no tag for it, each browser writes a style attribute, and cleaning dropped it, so the change was no change.
>
> *A `br` at the end of a block needs a second one* or the new line has no height. It is cleaned away.
>
> **`edit-frame.ts`, `bar-place.ts`, `page-room.ts`.** The bar once stood on the sentence before the edit, which is the one a writer reads back. It stands in the page's own gap, or below. The room at the end is a style rule, not a node, or replay would see a page change. It goes slowly, or the page would jump under a writer at its end.
>
> **`gap-finder.ts`, `write-here-line.ts`.** A press in the gap that misses the line starts writing all the same: a near miss once ended the edit and the typing went nowhere. The line is fixed to the window, so it looks each frame whether its block has moved.
>
> **`page-events.ts`.** A press on the rail ends the edit too; one left open there stayed a draft that no agent saw. A press on a scrollbar does not. The bar is told apart by its place on the screen, since a closed root hides the node.

`docs/ongoing/code/browser-review-layer.md` gains `boot/`: the order of a remount and why clearing comes first; that a restore from the browser's page cache runs no script, so `pageshow` is its only sign; that the hooks are put on once; why a history call on the same page does nothing; the one-copy guard and what a second copy broke. `browser-review-layer-storage.md` gains `undone-edits.ts`; `-sync.md` gains `owed-scan.ts`; `-review.md` gains `taken-blocks.ts`; `-protection.md` the edge spaces and `pointerup`.

### Other docs

| Doc | Edit | Part |
| --- | --- | --- |
| `docs/ongoing/FREE_WRITING.md` | the new paths; `h1` and quotes split into a paragraph; the known limits that go | a, d |
| `docs/ongoing/PERFORMANCE.md` | "How it is held" gains the cases of section 4; a rule: a hover asks what is under the pointer, never the page | c, e |
| `docs/ongoing/OUTBOX_COALESCING.md` 88, 227, 247 | the new paths; refused edits are held and tried again | a |
| `docs/diagrams/item_lifecycle.md` | a first edit left as a draft is committed by the next page | a |
| `docs/CONTRACTS.md` 318, 770 | the new names | b, d |
| `CLAUDE.md`, the two board rows | nothing | |
| `parts/target_layout.md` | the modules | each |

### Colors

`B6-spec.md` asks for tokens in place of literal colors. Nothing puts `RAIL_TOKENS` on the surface today; `edit-styles.ts` puts them on `:host` of its own sheet. Four colors are a token's value exactly and change now: `#3c56a5` (`--accent`), `#2c3f7d` (`--accent-ink`), and in the dark `#93a7ea`, `#b7c4f2`. The others are near a token, not equal (`#111111` and `--ink` `#15171c`; `#1b1b1d` and the dark `--paper` `#1c2028`; the 4.5% and 10% washes). They stay as named constants at the top of the file. Moving them changes the look, for the owner (open question 6).

### Board rows

| Open row | What this slice does |
| --- | --- |
| LAHE-free-writing-repaint-drops-edge-space | **Settles it** (Q5) |
| LAHE-repaint-caret-one-move-back | **Settles the click half** (Q6). For a key the snapshot is still taken on key-up |
| LAHE-edit-hover-outline-check | **Settles it:** there is no outline; the words change (V10) |
| LAHE-keep-mine-merges-blocks | Leaves it. It is `writeText` in `page-write.ts`, replay's. Easy later: it could write new blocks as `insertBlock` does |
| LAHE-quiet-pass-after-typing | Leaves it. B5c is its cure |
| LAHE-list-edit-reload-page-check | Leaves it. Met once here, in a run with four workers; no cause found |
| LAHE-free-writing-seams-crash-flake | Leaves it. 24 of 24 runs with one worker passed, old and changed |
| LAHE-untouched-anchor-rewritten | Leaves it. Replay's |
| LAHE-file-title-edit-contract | Leaves it. The agent contract's |
| LAHE-anchor-markup-denylist | Leaves it. The domain's; D24 leans on it |
| LAHE-outbox-is-one-list | Leaves it. The store's; it is most of what a key writes |
| LAHE-one-home-for-styles | Makes it easy: one file for the editor |
| LAHE-idle-battery-cost | Helps a little: an open edit no longer measures itself 60 times a second |
| LAHE-early-rebuild-no-reload | Leaves it. B9's |
| LAHE-rich-paste, LAHE-tiptap-later | Out: features |

New rows to open: the new blocks stand twice after `innerHTML +=` (protection); dragging words inside an edit copies them; a picture in a split's second half; undoing a deletion the agent has already made, after a reload (open question 3).

## 12. Carried in, order of work, and who builds it

### What was carried into B11

| Carried | Settled |
| --- | --- |
| `undoneUnanswered` until a reload | T7, `undone-edits.ts` |
| The commit's scan | Owed, 250 ms later. `createPathReader` helps for words changed in place, not for a new block (section 4) |
| A listener that ends the session it is told by | Not for the commit; yes for the order of the queue. S8 |
| Removing a passage while storage is full | Since B5b it no longer stops the pass; the uncaught error becomes a chip (S9) |
| Headings from `comment-target.ts` | `targetOfElement` gives region and context whole (O8) |
| Colors by value | above |
| The board rows | above |

### The cut

Five parts, five pull requests, one after another but e, which can go at any time. **`editing.js` works after each,** as it calls the new modules through `LAHE.editRules` and `LAHE.editView`.

**B11a, the words and the records. Opus.** Holds nearly all the lost words, so it goes first.

1. `run-fields`, `edit-record`, `moved-words`, `size-limit`, `draft-clock`, with their tests. The Node comparison.
2. `undone-edits`, `edit-records`, `edit-session`. The refusing-storage run.
3. `edit-origin`, `record-finder`, `taken-blocks`, `take-back`.
4. The old file uses them: `openRun`, `openLegacy`, `captureTyping`, `writeRunDraft`, `commit`, `commitRun`, `deleteBlock`'s record, `undo`, `retire`, `replyAfterUndo`, `recoverWithdrawn`, `itemFor`, `elementFor` lose their own rules. One line each for `tailTagFor` and the input method's key. D1 to D8, D12 to D15, D24, and with the owner's word the clean in `page-write.ts`.
5. `edit_words_kept` 1 to 11, 14 and 16; the editing lists.

*The old file in between:* everything that reads or writes the page, and everything drawn. It hands a `Sitting` to the session.

**B11b, writing on the page. Opus.**

1. `key-rules`, `step-history`, with tests.
2. `open-blocks`, `edit-caret`, `block-reading`.
3. `block-writes`, `block-types`, `format-words`. The comparison.
4. The old file's handlers call `decideInput` and these. D9, D17, D18. Cases 12 and 17; the 300-block cases of `large_review`.

*The old file in between:* the listeners, the open edit, everything drawn.

**B11c, what is drawn. Sonnet.** `edit-words`, `edit-styles`, `bar-place`, `nearby-text`, `page-room`; `type-menu`, `edit-bar`; `edit-frame`; `gap-finder`, `write-here-line`; `writing-aids`. Pictures first, then tokens. D20, D22; the hover and idle cases of `large_review`. It touches other functions of the old file than b, but let it follow b: the bar asks `typeStateAt`.

*The old file in between:* about 900 lines: the two kinds of open edit, the listeners, `createEditing`.

**B11d, the open edit. Opus.** `run-edit`, `cell-edit`, `page-events`, `editing.ts`; the forwarder; D10, D11; case 13; the walk; the longest spec list.

**B11e, the page script. Sonnet.** `route-hooks`, `inject`, the guard, `owed-scan` and `index.js` 1409, the two lines in `protection/`. D16, D19, D21; case 15.

**Safe one at a time?** Yes. After each part `LAHE.editing` and `LAHE.inject` have every name that something reads. Each part ends with the old rule gone, not beside the new one.

**Engines.** Linux with Chromium builds all five. b and d are where engines differ: their builder also runs the engine cases of section 6 in Firefox and WebKit. Both were installed on a Linux machine for this spec and ran. An input method and a real Mac stay with a person: Japanese and a dead key, in Safari and Chrome, before d merges.

**After:** B5c should merge before c, B9c before d. B12 follows d and e.

**The review** reads line by line: `edit-session.ts` and `edit-records.ts` (S5 to S8, E4); `run-fields.ts` (R4) and `moved-words.ts`; `take-back.ts` (T4, T6); `key-rules.ts`; `block-writes.ts`; `gap-finder.ts`; the guard.

**Pictures** on the progress page, light and dark: a split title before and after Escape (D1), the bar that says "Not saved yet" (D4), the shortcuts panel (D20).

**Builders read in full:** Laziness Protocol, Subtract Before You Add, Minimize Reader Load, Migrate Callers Then Delete Legacy APIs, Redesign From First Principles, Type System Discipline, Test Behavior Not Implementation, Prove It Works; `PERFORMANCE.md`; `FREE_WRITING.md`; `B5a.md`.

## 13. Open questions

Each has a recommendation, and the spec is written as if it were accepted.

1. **Fix undo (D2) and the split (D1) in the old file now?** Each is a few lines, tried here with 42 specs. Words are deleted from the reviewer's source today. **Recommended: yes, as one small pull request before B11a.** B11a then carries the behavior and the cases.
2. **Commit a first edit after a crash, Present mode or a lost review (D6)?** It overturns a pinned test ("left for the reviewer"), but its card has no way to send it. The other way is a Send on the card, in B7b's files. **Recommended: commit.**
3. **Undo a deletion that the agent has already made, after a reload?** The block is not in the source and its place is not known, so undo refuses, as today. It could send the take-back without showing anything. **Recommended: a board row.** The reviewer would see a card and no block.
4. **A picture or a link in the second half of a split** is not in the new block's record. Keeping them means a wider allowlist for new blocks, which the server checks too. **Recommended: a board row.** The words are safe, and `from_anchor` tells the agent that they are the page's own.
5. **Dragging words inside an edit copies them. Make it move?** **Recommended: a board row.** Nothing is lost.
6. **Move the remaining colors to the rail's tokens?** It shifts greys and the dark ground a little. **Recommended: yes, after c, with pictures for the owner.**
7. **Clean `after_html` in replay's writer** (section 8)? **Recommended: yes, in part a.**
8. **An edit whose end cannot be saved stays open (D4).** The other way is to close it and hold the words in memory; then the page can lose them at the next redraw, and nothing on the page says so. **Recommended: stay open.**
9. **"Your browser may run the script twice" (D21):** guard in the build now, or wait for B12? **Recommended: now.** It is one line, and a page of such a framework loses replay without a word.

## 14. What was run for this spec

One Linux machine with 4 cores, Node 24.24.0, Chromium, some runs in Firefox and WebKit. Scripts are outside the repository. No suite was run whole. No `lahe.js serve` was running before or after.

| Run | Result |
| --- | --- |
| Lost words: 21 short scripts through the real boot | every "Shown" of sections 7 and 9 |
| Keys: 96 cases in each of three engines | equal but Shift-Tab |
| Undo and reopening, in the bundles of v0.3.0, v0.4.0, main and this branch | the same failure in all four |
| Splits: 14 kinds of block | D1, and which blocks are safe |
| Counts on the large page | section 4 |
| The old file with D1, D2, D3, D6, D8's keys, D9 and D12 changed: 42 specs | 327 cases: 324 passed, 2 skipped, 1 failed (a flake, section 7) |
| The same, six unit files | `reopened_edit` failed one case, the one D6 turns round; 44 passed in five others |
| B5c's branch, timed with the old `editing.js` | section 4 |
| The gap rule: 7,500 points | 5 differences |
| The one-copy guard on two hand-made pages | edits come back |
| `replaceState` 20 times with 100 comments | 20 remounts, 19 long tasks |
| A stored record with an `onerror` | ran on undo and at a load |
| The signatures | `tsc -b` and ESLint clean |

**Only read, not run:** D16; J10; `S9`'s chip; that an undone edit's answer reaches a reloaded page (from B9's D14); what Turbo Drive does with body scripts (from its documentation, simulated here); real input methods; anything on a Mac. **Not built:** any module of section 1. The rules of `edit-session.ts` and `edit-records.ts` were not tried as code; B10a's, which they follow, were.

## 15. Settled by the orchestrator

This section wins over earlier ones.

1. **All nine open questions: as recommended.**
   - 1: undo, the second record and the split are fixed in the old file ahead of B11a, in PR #157, with `test/browser/edit_words_kept.spec.js` (8 cases). B11a carries that behavior into the new modules and adds the missing cases to the file.
   - 2: a first edit that a crash, Present mode or another window ends is committed (D6).
   - 3, 4, 5: board rows, opened.
   - 6: the colors move after part c, with pictures for the owner.
   - 7: `page-write.ts` cleans `after_html`, in part a, with a test that shows the hole first.
   - 8: an edit whose end cannot be saved stays open (D4).
   - 9: the one-copy guard, in part e.
2. **A record with new blocks is found by its anchor view.** `placeOf` for a record with run fields must be asked with `runAnchorView`, as `elementOf` in `replay.ts` does since PR #157. Asked with the record as it stands, it looked for the whole text and answered with the wrong element.
3. **The words of section 7 are the owner's,** and are rows of a table on the progress page. Each part builds its behavior with today's words where a sentence exists, and puts new sentences in its last code commit, alone. Where none exists today, use the proposed one and say so.
4. **The cut stands:** a, b, c and d in that order; e at any time.

## Hand-back

**Size.** 93 statements, 38 modules, 24 deliberate differences. 51 old unit cases: 40 move, 4 stay, 7 dropped. `index.js` changes in two places.

**What someone would notice.**

- Enter in the middle of a title, quote or `pre` no longer loses the second half (D1).
- Undo works on ordinary rewordings, and on a deletion after a reload (D2, D7).
- One block keeps one record after a reload (D3).
- Words survive a full storage, a client-side move, Present mode and a crash (D4 to D6).
- Pasting into a table cell is plain (D9). Tab, Escape and undo work there (D10, D17).
- Letters typed after sending a comment go into the open edit (D11).
- Four texts change.

**Security, for the owner.** Undo wrote a record's stored markup uncleaned; the spec cleans it (D24). Replay does the same in `page-write.ts` 75, outside this slice: fix it in part a. Both ran code when tried.

**Work that grew too fast.** Each mouse move with an edit open read the whole page, 65 to 112 ms; the new rule takes 3 ms. An open edit measured all its blocks each frame. Each `replaceState` of a page was a remount and a pass of about 70 ms. Opening an edit took 234 ms, and may stay over 50 ms until B5c is in.

**Limits changed.** None of the old ones. New: 50 undone edits kept, and the commit's page scan runs 250 ms later.

**Open questions,** with what I recommend:

1. Fix undo and the split in the old file now, before B11a: **yes**. They delete text from sources today.
2. Commit first edits left as drafts: yes.
3. Undo a deletion the agent has made, after a reload: a board row.
4. Pictures and links in a split's second half: a board row.
5. Dragging words copies them: a board row.
6. Remaining colors to tokens: yes, after part c, with pictures.
7. Clean replay's markup: yes, in part a.
8. An edit that cannot be saved stays open: yes.
9. The guard against a second copy of the script: now.

**Cut it in five.** a, words and records (Opus). b, writing on the page (Opus). c, what is drawn (Sonnet). d, the open edit (Opus). e, the page script (Sonnet, at any time). `editing.js` works after each.

**Proved by running.** Every difference marked "Shown". Undo and reopening fail the same way in v0.3.0, v0.4.0 and main; undo and the `h1` split in three engines. 96 key cases in each. The changes marked "Tried", in a patched old file: 42 browser specs, 324 passed, 2 skipped, 1 failed, a known flake that then passed 12 of 12. The gap rule: 5 differences in 7,500 points. The signatures compile and lint.

**Only read.** D16, J10, real input methods, Turbo's own behavior, anything on a Mac. D4, D5, D7, D10, D11, D14 and D17 to D19 were shown as faults, but their cures were not tried. No module was built.
