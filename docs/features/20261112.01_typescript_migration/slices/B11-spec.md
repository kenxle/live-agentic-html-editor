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

Tried in Chromium, Firefox and WebKit: 96 cases, equal in all three except Shift-Tab. "Start", "middle" and "end" are the caret's place in its unit. H is `h1` to `h6`.

- **K1. Letters, and Backspace or Delete inside a unit,** are the browser's own.
- **K2. Enter.**

  | Unit | Start | Middle | End |
  | --- | --- | --- | --- |
  | paragraph | an empty one stays above, the caret goes on in the text | two paragraphs | a new empty paragraph |
  | `h2` to `h4` | the same, both headings | two headings | a new empty **paragraph** |
  | `h1`, `h5`, `h6`, quote, `pre`, other blocks | as in the middle | the rest becomes a **paragraph**. **New** (D1) | a new empty paragraph |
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
- **T7. An answer that comes after the undo** makes the take-back that undo would have made, for the undone revision only, and not for "not handled". **What was undone is kept in browser storage. New** (D7): only edits the helper may have seen, the newest 50 of a review.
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
- **J6. A history call that names the same page costs nothing. New** (D19). Today each one is a whole remount. Many pages call `replaceState` while scrolling: 20 calls with 100 comments were 20 remounts and 19 long tasks of 69 to 88 ms. Same page means the same `pageKeyFor`; the host must be there. Changes to the page itself are the observer's.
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
| Opening an edit | 20,926 attributes, **one task of 234 ms** (142 to 173 for `editBlock` alone) | the page; records | One page reading, not five (O8). With B5c's kept reading `editBlock` took 40 and 74 ms with the old file. The rest is the search below |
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
| Undo of a record | 40,328 attributes, 13 ms | the page | one reading; 0.7 ms with B5c |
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
- It is not replay's `bindings`: those are filled only by a pass, and an edit just committed has none yet.

**`take-back.ts`.** Undo in this order: find the record; decide drop or take back; close an open edit of it without a commit; find the block; make the take-back or ask for the removal, and **save**; then write the page in one `write`; then `replay("undo")` in a microtask, after the write has closed. What is dropped and may have reached the helper goes to `keepUndone` first. "May have reached": `store.acknowledgedRev` is at or over its revision, or no such member is there to ask.

- Restoring a plain edit writes `before_html` as it is today: it is the page's own markup, taken before the edit and cleaned then (R8). A run's anchor goes through `writeBlock` or `cleanMarkup`.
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

In Node the old file requires the `.ts` modules itself, as `comments.js` did in B10a. `src/layer/editing.js` and `src/layer/inject.js` end as forwarders with a `FORWARDERS` entry. `layer_leaves_bridge.test.js` pins the names. No two modules of one entry may export the same name: `sittingIn`, `createX` and the constants were checked for this in the type check's sources by eye, not by the build.
