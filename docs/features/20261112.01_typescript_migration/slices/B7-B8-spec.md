---
read-when: Building or reviewing slice B7 or B8 of the TypeScript migration.
---

# B7 and B8 spec: the rail's tabs and the zoom viewer, rebuilt in four merges

These slices convert what the rail's cards hold and the zoom viewer. **B7:** `src/layer/zoom.js`, `tab_active.js`, `tab_edits.js`. **B8:** `src/layer/tab_done.js`. It is a rebuild to the behavior below, test first, not a translation.

**The rule everything serves.** A card is drawn again only when what it shows changed, and nothing the reviewer is typing in is ever locked, hidden, emptied or taken away. Today both halves are broken, and the second one loses words (section 2, "What a reply does to a record").

**Read this first if you read nothing else.** An answer that lands while the reviewer is rewording a sent comment in its card sends the old code into endless recursion. Measured: 943 storage writes, the comment at revision 471 (453 in a second run), marked done, with new words the agent never saw, and `RangeError` out of the reply poll. It needs only an answer that crosses the first key on the way, so a slow machine makes it likely. Section 11 recommends a small fix on main before either slice.

**The cut.** Four parts, each merged alone: **B7a** the zoom viewer; **B7b** the Active tab and the edit rows; **B8a** the Done tab's rules, with no page behind them; **B8b** its cards. B7a, B7b and B8a can be built side by side. B8b waits for B7b and B8a.

Line numbers are from `685ab0ed`. **Proved** means that a script ran it (section 12). Everything else was read.

Sources read whole: `CLAUDE.md`; `B6-spec.md`, `B6a.md`, `B10a.md`; `PERFORMANCE.md`; `CHOICE_BUTTONS.md`, `item_lifecycle.md`; `docs/ongoing/code/README.md` and the docs of the layer, `rail/`, `review/` and `storage/`; the target layout; the four old files; the modules already in `rail/`, `storage/` and `src/domain/` that these files call. Read in part, where they touch the slices: the plan, the architecture, `B10-spec.md`, `STYLE_GUIDE.md`, `MENU_BAR.md`, `FREE_WRITING.md`, `BULLETIN.md`, `index.js`, `overlay.js`, `sync.js`, `comments.js`, `replay.js`, and the tests in sections 6 and 8.

## 1. Scope

| Old file | Lines | Registers as | Part |
| --- | --- | --- | --- |
| `zoom.js` | 1,097 | `zoom` | B7a |
| `tab_active.js` | 1,322 | `tabActive` | B7b |
| `tab_edits.js` | 882 | `tabEdits` | B7b |
| `tab_done.js` | 2,720 | `tabDone` | B8a, B8b |

### New modules

Under `src/browser/review-layer/rail/`. Line counts are plans. The limit is 400.

| Part | Module | One job | Lines |
| --- | --- | --- | --- |
| B7a | `zoom-rules.ts` | Which picture earns a button, where it stands, and the arithmetic of a view. Numbers only | 110 |
| B7a | `zoom-picture.ts` | Reading a picture off the page, and the copy that is shown | 170 |
| B7a | `zoom-css.ts` | The rules, the words and the icon | 70 |
| B7a | `zoom-button.ts` | The magnifier: shown, kept, faded | 130 |
| B7a | `zoom-view.ts` | The full-window view: pan, zoom, keys, focus | 230 |
| B7a | `zoom-report.ts` | What specs ask of the closed root | 70 |
| B7a | `zoom.ts` | The host, the listeners on the page, and the pieces together | 200 |
| B7b | `elements.ts` | Writing to a node only when something differs. **B6b's module.** Whoever merges first creates it, with B6's signatures | 60 |
| B7b | `tabs/record-memory.ts` | Whether a card already shows this record | 50 |
| B7b | `tabs/message-box.ts` | A box in a card with a Send button, its draft, its lock | 170 |
| B7b | `tabs/active-types.ts` | What the Active tab needs of comments, store and rail. Types only | 60 |
| B7b | `tabs/active-row.ts` | A comment's or note's row | 170 |
| B7b | `tabs/choice-row.ts` | A choice press's row | 90 |
| B7b | `tabs/filed-elsewhere.ts` | The read-only list of comments filed in another review | 90 |
| B7b | `tabs/active-css.ts`, `tabs/edit-css.ts` | One sheet each | 90, 60 |
| B7b | `tabs/active.ts` | The Active tab | 180 |
| B7b | `tabs/edit-view.ts` | What an edit's row says, as data | 150 |
| B7b | `tabs/edit-row.ts` | One edit's nodes | 140 |
| B7b | `tabs/edit-wash.ts` | The wash over a committed run | 50 |
| B7b | `tabs/edits.ts` | The edit rows, undo and the list for export | 180 |
| B8a | `tabs/reply-events.ts` | Reading what the poll delivers, from `unknown` | 90 |
| B8a | `tabs/reply-fold.ts` | What one answer does to one record | 60 |
| B8a | `tabs/record-keeper.ts` | Records that a full storage refused, kept and tried again | 80 |
| B8a | `tabs/read-marks.ts` | Which answers were read, written once | 90 |
| B8a | `tabs/visits.ts` | What a visit to a tab marks, badges and points out | 140 |
| B8a | `tabs/reply-words.ts` | Every sentence of the Done tab and its toasts | 170 |
| B8a | `tabs/reply-toasts.ts` | When an answer is told on the page, and told again | 210 |
| B8a | `tabs/thread-view.ts` | A thread as data, and what of it is folded | 100 |
| B8a | `tabs/proofread.ts` | The proofreading question's two answers | 90 |
| B8a | `tabs/continuing.ts` | Follow-up, reopen, and the two answers, onto the record | 150 |
| B8b | `tabs/done-css.ts` | The sheet | 80 |
| B8b | `tabs/thread-node.ts` | A thread's nodes | 130 |
| B8b | `tabs/question-node.ts` | The question block | 130 |
| B8b | `tabs/done-cards.ts` | What each card holds, drawn when its record changed | 230 |
| B8b | `tabs/done.ts` | The Done tab: the pieces together | 260 |

`tabs/record-memory.ts` is needed by B7b and B8a. It is specified whole in section 10, so whichever merges first adds it and the other uses it.

### Other files that change

| File | Part | Change |
| --- | --- | --- |
| `src/shared/manifest.js` | all | section 10, "Bridges" |
| `src/layer/zoom.js`, `tab_active.js`, `tab_edits.js`, `tab_done.js` | a, b, b, B8b | become forwarders |
| `test/unit/layer_leaves_bridge.test.js` | all | the exported names |
| `test/unit/mark_done.test.js`, `menubar_summary.test.js`, `reply_seen.test.js` | B8a | two names read from `record.js` in place of `tab_done.js` |
| five browser specs and one support file | B7b | they boot the tab in a real rail (section 8) |
| `large_review.spec.js` | B7b, B8b | new cases |

**`index.js`, `editing.js`, `comments.js`, `overlay.js` and `rail-types.ts` do not change.** `Rail` serves both slices as it stands: every member the tabs call is in it, and a call through it compiled (section 12).

### What nothing uses, and goes

| What | Why it can go |
| --- | --- |
| The standalone panel of the Active tab: `PANEL_STYLE`, `PANEL_CLASS`, `PANEL_ATTR`, `PANEL_WIDTH`, `ROW_CLASS`, the pill, `collapse`, `isCollapsed`, `bounds`, `hintText`, `hintList`, the row's own state word and quote | Only five specs draw it. All its literal colors go with it |
| `.lahe-rail-more`, `.lahe-rail-hints`, `.lahe-rail-keys` in the hosted sheet | the rail's shortcuts panel took their job |
| `tabEdits.isHandEdit`, `undoRow`, `undoButton`, `lastUndo`, `exportDone`, `UNDO_*` on the module; looking up `LAHE.editing` and `LAHE.export` at run time | no reader; `index.js` always passes `editing` |
| `tabDone.replyStamp`, `needsToSeeReply`, `unseenReplyIds` and `hasWords` | copies of `src/domain/reply-unread.ts` |
| `counters`, `jumpToCard`, `markRepliesSeen`, `clearFresh`, `isMounted`, `ROW_CLASS`, `ASK_CLASS` on the Done tab | no reader outside unit cases that move |
| `answerOnto`'s second half (580 to 598) | the code under `typeof record.continueOnto === "function"`, which is always true |
| `setCardState` after `upsertCard`, in both tabs | `upsertCard` already draws the state. For a tool round the second call is wrong (A7) |
| `replyWaitCounts` | only its own test |
| `zoom`'s `unbind`, `returnFocus.origin` when it is not connected, the `document` and `window` guesses | `teardown` is the only caller; `index.js` passes both |

## 2. Behavior

"Held by focus" means that the rail's closed root has its active element in that card.

### Any card, in both slices

- **C1. Drawn when it changed.** A tab draws a card when its record differs from the one it last drew, when the day changed, when the card's node is another one, or when a fact beside the record changed (C3). Otherwise the refresh makes no call to the rail for it and writes nothing.
- **C2. Differs** means that a top-level field is not the same value. The store hands out one-level copies, so a record nobody wrote keeps the same nested objects. When another window wrote, every nested object is new and all cards are compared by drawing them once. That costs time and changes nothing on screen.
- **C3. Facts beside the record:** for a choice, the words of the pressed button on the page.
- **C4. A key draws one card.** An event `typed` draws that record's row, with no comparison and no look at another record.
- **C5. A write only when it differs.** No text, attribute or node is written when it already holds the value. So a selection, a caret, a hovered tip and a press in progress survive any refresh.
- **C6. The sheet** is asked for at every refresh through `ensureStyleSheet`, which answers at once when it is there.
- **C7. `unmount`** takes the tab's nodes out through `detachCardNode`, ends its note sessions and timers, and forgets what it drew. `mount` draws all again. A second `mount` does nothing.
- **C8. Text is text.** Every word from a record or a reply is set as text, never as markup. Agent text is cut by `boundData` with its marker visible, as today: `CONTEXT_MAX` for the name, `REPLY_TEXT_MAX` for the rest.

### The message box (`message-box.ts`): "Add another message" and the follow-up

Today these are two copies with one behavior.

- **M1. One box a card.** "Add another message" shows while the comment is `ready` and has no answer. The follow-up box shows while it has one. Never both.
- **M2. The words in the field are the truth.** They are saved as a draft on every `input`, in the same task. **No refresh writes to the field.** It is filled from the draft in two cases only: when the box is made, and when it goes from hidden to shown and is not held by focus. (D4, D5)
- **M3. A refused draft save** raises `STORAGE_QUOTA` on the rail, throws nothing and leaves the words. Send works on what the field holds. (D5) Any other error is thrown.
- **M4. Send** is off when the words are blank. The send key and the button do the same. Shift-Enter is a new line, and Enter that ends an input method's word is not a send.
- **M5. After a send that was taken** the field is empty, the draft is gone and Send is off. After one that was not, everything stays.
- **M6. In a read-only window** the field and the button are locked, not disabled. A press anywhere in the box, a click on Send or a typing key calls `nudgeRefusal`. Tab, arrows, Escape and chords do not. Nothing is saved.
- **M7. When an answer lands while the reviewer types in "Add another message",** the follow-up box is shown with the same words, and takes the focus, the caret and the selection in the same task. The next key goes on in it. The same when the caret stands in the card's note and nothing was reworded: the caret goes to the follow-up box. (D3) Today the box is hidden under the caret, and the next keys reach the page and its shortcuts.
- **M8. The card is not moved meanwhile.** That is the rail's rule R4: it goes to Done when the focus leaves it.

### The Active tab (`active.ts`, `active-row.ts`)

- **A1. What it draws:** comments, notes and choices from `comments.outstanding()`, but not the page note's own draft, and not a tool round (A7). Hand edits are `edits.ts`'s.
- **A2. A comment's row,** top to bottom: the reviewer's turn ("You", the time, the note as the bubble), the delete cross, the actions, "Add another message".
- **A3. The note is the field.** The node handed to `attachNoteEditor` is the same for the row's life. Its text is written only when the caret is not in it. `data-empty` is kept right also while typing. `setNoteEditorEnabled(id, false)` is called once the record has an answer, and never while the caret is in the note: M7 moves the caret first.
- **A4. Delete** calls `comments.remove(id)`, with no question. It is hidden once there is an answer.
- **A5. Send on a draft's card** exists only while the record is a draft with words. It calls `commit()` on `boxFor(id)`, else on `editInPlace(id, note)`.
- **A6. A choice's row** shows the pressed button's own words, then any added words, in one bubble that takes no typing. Its cross is called "Delete this answer" and its box "Add a message to this answer", with the placeholder "Add a message".
- **A7. A tool round is not in this tab.** Its card belongs to Done (`displayState`), and this tab puts no row in it and names no state for it. (D9) Proved: today a refresh of the Active tab makes the chip of such a finished card say "Open".
- **A8. A row goes** when its record is no longer in A1. The order is fixed: the row is forgotten first, then `detachNoteEditor`, `detachCardNode`, `releaseCard(id, "active")`. Ending the note's session can save, and that tells this tab again. Today the row is still there when that happens, which is one half of the recursion (F4).
- **A9. The page note box** stands open at the foot (`openNote({ host, focus: false })`). When its note is sent or deleted a new one opens in the same task. `ensureNoteBox()` opens one only when there is none.
- **A10. `showOthers(groups)`** draws comments filed in another review, read-only, with no control in it. The words are unchanged. It answers how many it drew. An entry that is not a record with a string id is skipped.
- **A11. Events:** `removed` drops the row. `typed` is C4, falling back to a refresh when the row does not exist. Every other event is a refresh, which by C1 draws the one record that changed.

### The edit rows (`edits.ts`, `edit-view.ts`)

- **E1. One row for each hand edit** of this page, whichever tab its card is in.
- **E2. An edit** shows the change sentence, then before struck through and after. Shared words over 40 characters at either end are cut to about six beside the change, with "..." where words are left out. **A deletion** shows before and "Deleted". **A format change** shows the words once, and what changed in the markup.
- **E3. The markup sentence** counts tags in `structureOf`: "added <strong>", "removed <em> x2", "took the bold off", "put the italic back", joined by commas, tags in alphabetical order, or "the markup changed".
- **E4. A run** leads with the two lines of `runSummary`, then its blocks by label, a moved tail marked ", moved". The pair is shown only when the anchor itself changed. The change sentence is not shown.
- **E5. The block list** is built again only when what it says changed.
- **E6. Undo** gives up its focus first, then calls `editing.undo(id)`. When it was not reverted the row says "Could not undo this: " and the reason, or "no reason given". The line goes at the next press.
- **E7. The wash.** After `committed`, each whole new block of a run is marked as changed text, a moved tail is not. A page where the anchor is not found gets none, and nothing is thrown.
- **E8. `exportList()`** gives the edits, newest first by `created_at`, to `exportRecords` with the slice scope and the label `hand-edits`. It answers `{ ok, reason, text, count, filename }` and never rejects.
- **E9. `rows()`** gives what the rows say as data, newest first, with the pair uncut.

### The zoom viewer

- **Z1. A picture** is an `img`, or the outermost `svg` around a node. Nothing inside Lahe counts.
- **Z2. A drawing earns a button** when both sides are 40 px or more, and one of: its shorter side is 120 or more; Mermaid drew it; its longer side is 300 or more and it is shown smaller than its own size. Its own size is its width and height in px, else its `viewBox`.
- **Z3. An image earns one** when it is loaded, both sides are 40 or more, and it is shown smaller than its natural size or its longer side is 300 or more.
- **Z4. Not** when it is hidden, fully clear, or the page is in edit state, pick mode or presenting, or Lahe is hidden.
- **Z5. The button** is 30 px, 8 px inside the top right corner of the part in sight, left of the open rail. No room, no button. It follows scroll and resize once a frame.
- **Z6. It fades** 250 ms after the pointer left both picture and button, never while it has the focus or the pointer.
- **Z7. A picture is judged once** while the pointer stays on it, however many parts it has, and again after a scroll or a resize. (D16)
- **Z8. The keyboard:** focus on a picture, or on an element with exactly one that earns a button, shows it. Tab goes to it, and from there back to where the focus was. A picture out of sight at that moment is tried again at the next scroll while the focus stays.
- **Z9. A click on the picture is the page's.** Only the button opens the view.
- **Z10. The view** covers the window and the rail. It opens fitted, 48 px of margin, scale 0.1 to 20. The page's scheme colors it, and the picture stands on the first ground behind it that is at least half opaque, else white.
- **Z11. The copy:** an `img` with the same source, or a deep clone of the drawing without `href`, `xlink:href` or any `on...` attribute, laid out at its size so that it stays sharp. A click in it does nothing.
- **Z12. The wheel** zooms toward the pointer, a pinch five times as fast. Drag pans. `+ - 0 1`, the arrows (48 px, 192 with Shift), Escape, and Tab through the five controls. While it is open no key reaches the page or Lahe's chords, and the page does not scroll.
- **Z13. It closes** by Escape, its button, or a click on the ground that moved 4 px or less. The focus goes back to the button or to the page element that had it.
- **Z14. The page is only read.** The picture and the page's markup are never written.

### What a reply does to a record (`reply-events.ts`, `reply-fold.ts`, `record-keeper.ts`)

The poll starts from zero on every load, so every load delivers every answer the review ever had.

- **F1. An event is read once, from `unknown`.** A folded reply without a known status, an item or a revision is dropped. It cannot stop the ones after it.
- **F2. An answer to the record's current revision** sets state, reply and `handled_not_on_page`, and removes a close. The reply before it is kept under `previous`. On `handled`, a lost region is found: `region.lost` is null and the anchor badges go.
- **F3. An answer changes nothing** when the reviewer closed the item, when a newer answer to the same revision is held, or when the record already says all of it. Then nothing is written and nothing is drawn. (D15)
- **F4. An answer to a comment being reworded waits.** While the record is a draft it is kept in memory and touches neither the record nor the card. When the wording ends, on `ready`, `reworded` or `closed`, and at each refresh: at the same revision the answer is applied; at a newer one it is an old answer (F5). (D1) Proved today: with `handled`, the recursion above; with a question or a refusal, the half-written words are saved at revision 2 with the old answer on them, as `ready` after a question, the note is locked and the caret is lost.
- **F5. An old answer is said once it is news.** "{agent} answered an older version of this, so it is still open. Nothing was lost." appears only when the item is not handled, has no answer, and its thread does not hold this answer. (D2) Proved today: after every reload, each card with a follow-up says it about the answer the reviewer had already replied to, and a handled card can say "it is still open".
- **F6. A full storage does not lose an answer.** The record is kept in memory, drawn from there, and written again at the next refresh or batch. `STORAGE_QUOTA` is raised. The other answers of the batch are applied. (D6) Proved today: one refused write throws away the whole batch until the next reload, because the poll's position has moved on.
- **F7. A batch is one refresh.** All events are applied, the marks are written once, then one refresh, then the toasts.
- **F8. A line the server could not read** raises `REPLY_LINE_MALFORMED` with "<file> line <n>: <reason>".
- **F9. A tool round** (the page check asking for an id) shows no message, no badge, no toast. Only a refusal is said, as the notice "The agent could not carry the id into the source: <reason>".

### Read and unread (`read-marks.ts`, `visits.ts`)

- **U1. What is unread** is `unseenReplyIds` in `src/domain/reply-unread.ts`. It is not repeated here.
- **U2. Read at once:** an answer that lands on the tab in sight, on a card that is not folded; one that does not need reading; and one to a tool round.
- **U3. A visit reads.** Selecting a tab, opening the rail on it, or mounting with it open reads its cards that are not folded. Not in a read-only window, and not while hidden.
- **U4. Opening a folded card** reads that one. Folding it takes its visit mark off when it was read.
- **U5. The X on its toast** and a press on it read it. Running out of time does not.
- **U6. The badge** on a tab counts the unread cards that are in that tab, and clears on arrival.
- **U7. The visit mark:** the cards that were unread on arrival keep `data-lahe-unseen` until another tab is selected, the rail collapses, or the tab is unmounted. `data-lahe-unread` stands only while the card is unread.
- **U8. What is written, and when.** The marks go to `lahe.seenreplies.v1:<review>` in the task that read them, once a batch, and only when they differ. The map holds only records that have an answer. For each answer that was unread and is now read, `sync.markReplySeen(item)` is called once.
- **U9. A mark from another browser** is adopted when it names the answer this record holds, and is not posted back.

### Telling it on the page (`reply-toasts.ts`)

- **N1. An answer that needs reading** gets its own toast with its words, unless its tab is in sight, the page is read-only or hidden, or this browser held that answer before. Never a count.
- **N2. The words:** the label "Question", "Not done" or "<agent> says"; the text cut at 1,200 characters on a word; one line, 120 at most, of what it is about.
- **N3. A question stays** until it is dealt with. Any other runs the rail's clock.
- **N4. Left unread, it comes back.** An answer whose toast ran out is told again 2 minutes later if it is still unread and not on screen, and then it stays. Up to three come back with their words, more as one count.
- **N5. On a load,** unread answers younger than 2 minutes are told as new. Older ones follow N4.
- **N6. Once per page.** What was told is remembered for the life of the page, through every remount, and forgotten when the record leaves the review. "Left the review" is asked of the whole review, not of this page.
- **N7. What could not be told is not lost.** When the window stops being read-only, what arrived meanwhile is told, and a sweep that came due is run. (D12) Today both are dropped until a reload. Leaving Present mode does it already.
- **N8. The count is taken down when one of the answers it counts is read,** and those still unread wait for the next sweep. (D11) Proved today: "4 replies are waiting" stands after one of the four was read.
- **N9. A press** opens the rail on the card's tab, clears a filter or a search that hides it, unfolds it, brings it into view, focuses it and reads it.

### A thread, an answer and a question on the card

- **T1. A thread** is the completed rounds, oldest first, without tool rounds, above the current exchange.
- **T2. Folded:** with more than two rounds, all from the oldest up to the last one, or up to the first that ended in a question or a refusal. One line holds them: "Show 1 earlier message", "Show N earlier messages", "Hide earlier messages".
- **T3. Opened by hand it stays open** until the thread gets longer, the tab is unmounted or the page is loaded. It is never stored.
- **T4. A round's nodes are kept.** A new round adds nodes. The ones that say the same are the same objects, and so is the earlier line: focus and a selection inside a thread survive a refresh. (D10) Proved today: a refresh throws both away.
- **T5. In a round:** the reviewer's note, and the change sentence when it differs and the item is not a run; earlier answers to the same revision; the answer's text, and the reason when it differs, or "Did this.", "Did not do this.", "Asked a question.".
- **T6. The current answer** is `setAgentMessage`. With no words it says "<agent> did this.", or "<agent> carried this change into the source." for a hand edit, and nothing at all when the page did not show the change.
- **T7. A question** gets its own block in place of `setAgentMessage`: "<agent> is asking", the time, the words. The card carries `data-lahe-asking` and stands first.
- **T8. The proofreading question** lists each fix as "Block N: <first words>", from and to, with "Use the fixes" and "Keep mine". "Use the fixes" is missing when a fix does not apply or touches the page's own words. Both are off in a read-only window, and change with it (D13).
- **T9. The Done row** shows the reviewer's latest words on a handled card. A handled item loses its highlight.
- **T10. The notice of a record.** Four kinds of record ask for a line: closed by the reviewer ("You marked this done."), handled but not on the page, a refused tool round, and a proofreading answer on its way. It is put back at a refresh when the card shows another. A record that asks for none leaves the card's notice alone. A new answer clears it.

### Sending it back to the agent (`continuing.ts`)

- **G1. A follow-up** needs words, an answer and a window that may write. It archives the round, moves the revision by one, sets `ready`, and is posted with `immediate: "ready"`.
- **G2. The order:** the event is queued, then the record is written, then the draft is cleared, then the rail is drawn. When queueing fails nothing has changed and the words stay.
- **G3. When storage refuses the record after the event was queued,** the record is kept by F6 and the card shows it as sent, because it is. (D7) Proved today: an error in the console, the words still in the box, and a second press sends the same revision again.
- **G4. After it:** `onContinued(next)` is called, the highlight comes back, Active is selected, a filter that hides the card is cleared, and the card gets the focus. After a proofreading answer the tab is the one the card is in.
- **G5. Reopening** by `reopen(id, options)` does nothing when a follow-up is being written. With `pageCheck` it is a tool round: nothing moves and nothing is said.
- **G6. The move is asserted** against the lifecycle table and throws when it is not allowed.
- **G7. What the card says after sending** is true at that moment (section 5).

### Cost, counted

`N` is records, half of them done. Counts are calls and writes, never time.

- **K1.** A refresh with nothing changed: one read of the list, at most `N` comparisons, no call to the rail for a card, no node written, no storage written. At `N` of 100 and of 1,000.
- **K2.** One changed record: the rail is called for that card only.
- **K3.** A batch of `M` events: one read of the marks, at most one write of them, one refresh. It writes as many records as changed.
- **K4.** `M` answers the page already holds: no write at all.
- **K5.** A key in a message box: one draft written, two attributes at most, no record read.
- **K6.** A pointer over one drawing of 400 parts: one judgment.

## 3. Callers

Found by a script over `src/`, `test/` and `scripts/`, then each opened and read. Call sites in `index.js`:

| Lines | Call, with its real arguments | Change |
| --- | --- | --- |
| 497 to 499 | `tab.refresh()`, `done.refresh()`, `editsTab.refresh()` after a client-side move. The store then answers for the new page, so the records of the old one are gone from `read` | none |
| 611 to 624 | `createActiveTab({ store: scopedStore, reviewId, comments, overlay: rail, host: rail.tabBody("active"), isReadOnly })`, `mount()`. `host` is null with no document | none |
| 628 to 668 | `createDoneTab({ store: scopedStore, allStore: store, reviewId, comments, overlay: rail, host, sync: () => sync, onContinued, isReadOnly, isHidden })`, `mount()`. `host` is not used. **`sync` is not made yet when `mount` runs**, so `sync()` answers undefined then, and a visit at mount posts no read marks. That stays | none |
| 642 to 657 | `onContinued(next)`: refreshes the Active tab and the edit rows, then schedules replay | none |
| 712, 713, 731, 732 | `done.setReadOnly()`, `tab.setReadOnly()`, no argument, on the way in and out. `isReadOnly()` already gives the new answer. The Done tab now also uses it for N7 and T8 | none |
| 730, 1060 | `tab.ensureNoteBox()` | none |
| 822 | `done.applyReplies(events)`: the raw events of one poll, of three types | none |
| 838 | `tab.refresh()` right after it | none |
| 979 to 994 | `createZoom({ document, window, highlights: comments.highlights, blocked, railOpen })`, `bind()`. `opts.zoom` replaces it whole | none |
| 1051, 1052, 2339 | `zoom.close()`, `zoom.hideButton()`, `zoom.teardown()` | none |
| 1083, 1084 | `done.toastWaiting()`, `done.sweepNeglected()` when presenting ends | none |
| 1289 to 1295 | `editsTab.rowCount()`, `editsTab.exportList()`; reads `ok` | none |
| 1309 to 1320 | `createEditsTab({ store: scopedStore, reviewId, overlay: rail, host: rail.tabBody("active"), editing, washModules: { anchor, blocks, highlight } })` | none |
| 1459 | `done.refresh()` after every event of `editing` but `typed` | none. With C1 it costs one comparison a record |
| 1476 to 1483 | after "Mark as done": `rail.upsertCard`, `setCardState`, then all three `refresh()` | none |
| 1717 | `done.reopen(id, { notice: "Your version is back in front of the agent." })` | none; the sentence is B12's (section 5) |
| 1773, 1774 | `tab.refresh()`, `done.refresh()` after a choice press | none |
| 2031 to 2045 | `unmount()` of all three, then new ones, around `rail.unmount()` and `rail.mount()` | none |
| 2149 | `tab.showOthers(answer.others)`: groups of `{ key, title, agent, records }` from the server | none |
| 2218 | `done.reopen(id, { note, notice: null, tool: "page_check_stamp", pageCheck: true })` | none |
| 2342 to 2344 | `unmount()` | none |

`editing.js` calls none of the four files. The tabs call it: `editing.onChange(listener)` with `(item, event)`, and `editing.undo(id)`, which answers `{ reverted, kind, reason }`.

**Between the slices.** The tabs do not know each other. They meet in the card, in the stored draft of a card (`readFollowupDraft(reviewId, id)`, one text for both boxes), and in one mark on the page: `data-lahe-add` on the first box's section, which `typingIn(card, "data-lahe-add")` finds for M7. The mark exists today, so B8b works beside the old `tab_active.js` too.

**The rail.** Each call goes through the object at the time of the call: `rail.upsertCard(item)`. Never take a member off it. `large_review` and `typing_cost` count by replacing members, and B6c swaps the object behind them.

| Members used | By |
| --- | --- |
| `ensureStyleSheet`, `batchCards`, `upsertCard`, `attachCardNode`, `cardNode` | all three tabs |
| `detachCardNode`, `releaseCard`, `isHeld`, `nudgeRefusal`, `failures.add` | Active, Done |
| `prependCardNode`, `attachCardContinuation`, `setAgentMessage`, `setCardNotice`, `clearCardBadge`, `getCard` (its `notice`), `setTabNewCount`, `onTabSelect`, `onCollapse`, `onCardCollapse`, `currentTab`, `isCollapsed`, `isCardCollapsed`, `setCardCollapsed`, `collapse`, `selectTab`, `revealCard`, `showToast`, `dismissToast`, `toastInfo` | Done |

**Read by specs and fixtures, so they stay:** on the Active tab `rowCount`, `focusNote`, `noteBox` with its `input`, `ensureNoteBox`, `otherCardCount`, `otherControlCount`, `othersText`; on the edits tab `rows`, `rowCount`, `exportList`, `lastExport`; on the Done tab `applyReplies`, `reopen`, `followUp`, `followup`, `focusFollowup`, `question`, `questionIds`, `thread`, `rowCount`, `unseenIds`, `announcedIds`, `neglectDelay`, and `refresh`, which `large_review` replaces; on the zoom `info`, `probe`, `probeRect`, and `MARGIN`, `MIN_SCALE`, `MAX_SCALE` on the module.

### Arguments that surprised

- `comments.onChange` tells this tab **before** `index.js` posts the record, because the tab was made first. So the tab may not decide anything from the outbox.
- A comment listener can run inside another call of this tab: ending a note session saves, and saving tells. Every method must have put its own state right before it calls out (A8).
- `applyReplies` gets answers for records of other pages of the review. `readItem` answers null for them. They are skipped, and come again when that page loads.
- `sync.recordItem` answers null in a window that lost its claim a moment ago. That is a refused send: nothing is changed.
- `toastInfo().toasts[].key` is the only thing the rail knows of an answer. The key is `reply:<id>:<stamp>` and may end in `:waiting`. The stamp holds colons.

## 4. Cost and limits

### What each operation costs

Chromium on one Linux machine, `large-review.html` (over 10,000 elements), the real boot, both bundles built the same way. 160 open comments, 320 handled ones, a third of those with a thread, 80 handled edits. "Writes" are attribute and node writes. Milliseconds are single runs and only show the size. "Trial" is the old code with C1, F3 and one write of the marks put in by hand, under **today's rail**.

| Operation | Now | What grows | Trial |
| --- | --- | --- | --- |
| Refresh the Done tab, nothing changed | 2,400 rail calls, 335,207 attribute reads, 89,596 writes, 20,010 nodes made, **420 ms** | `N`, and `N` squared in the rail | no call, no write, 1 ms |
| Refresh the Active tab, nothing changed | 322 rail calls, 7,264 writes, 72 ms | `N` | none, 1 ms |
| Refresh the edit rows, nothing changed | 80 rail calls, 2,819 writes, 560 nodes made | `N` | none, 1 ms |
| **One answer arrives** (a poll tick with news) | 2,411 rail calls, 89,915 writes, **301 ms**, then 23 ms for the Active tab | `N` | 11 rail calls, 339 writes, 8 ms and 1 ms |
| **Every load: 401 known answers come again** | 1,203 storage writes, **5.6 million characters written**, 4,010 rail calls, **one task of 2,028 ms** | **`N` squared**: the marks are read and written whole for each answer | no write, no rail call, 8 ms |
| A follow-up sent | 2,815 rail calls, 100,050 writes, 777 ms | `N` | 9 rail calls, 291 writes, 152 ms. What is left is finding the passage again (`comments.repaint`) and the rail |
| Commit an edit (240 handled comments) | 2,002 rail calls, 73,991 writes, 276,616 attribute reads, 247 ms | `N` | 2 rail calls, 91 writes, 72 ms. What is left is replay's and the page reading in `index.js` 1435 |
| Open a comment box | 326 rail calls, 8,604 writes, 146 ms | `N` | 4 rail calls, 1,359 writes, 128 ms, most of it `mint` |
| Send a comment | 325 rail calls, 7,349 writes, 26 ms | `N` | 3 rail calls, 104 writes, 4 ms |
| Close its box | 324 rail calls, 7,310 writes, 41 ms | `N` | no rail call, 1 write, 3 ms |
| A key in a comment box | 3 rail calls, 125 writes, 5,685 attribute reads | the rail's search for a place (B6c) | the same |
| A poll tick with no news | nothing in the tabs | nothing | the same |
| A page change with no move to another page | nothing in the tabs | nothing | the same |
| Fold or unfold one card | 3 writes, 1 ms | the marks, by the records | the same |
| Select a tab | 24,061 characters of marks written, 5 ms | `N`, one short text a record | written only when they differ |
| The pointer over 400 parts of one drawing | 1,602 computed styles, 800 rectangles | the drawing's parts | 4 and 2 (K6, not tried) |
| 100 moves over text | 500 attribute reads | nothing | the same |

The same counts at 40 open, 80 and 20 handled show the growth: a Done refresh 23,807 attribute reads against 335,207; the known answers 0.5 million characters against 5.6 million.

**What still grows, left as it is.**

- A refresh reads the list and compares each record: at 560 records under 1 ms, no page work.
- The follow-up drafts are one stored text for the review. A key writes all drafts that wait. There are few.
- **The first drawing.** `done.mount` with 400 handled records made 24,117 nodes and took about 280 ms, inside the load's longest task of about 800 ms. No comparison helps there. Open question 1.
- Dragging the zoom view sets four sizes for each move, and the browser draws the whole copy again. That is what keeps it sharp.

**Under 50 ms from these slices alone:** a refresh, an answer, the known answers of a load, sending and closing a comment. **Not:** the load, a commit (72 ms), a follow-up (152 ms), opening a box (128 ms). Who has the rest is in section 14.

### With the old rail, and with the new one

| | Old `overlay.js` under it | The rail of B6c |
| --- | --- | --- |
| C1, K1 to K4 | as in the table: they save all the rail's work for unchanged cards | the same counts. The rail's own calls are then cheap too, so C1 saves mostly the thread and row nodes |
| One changed card | 11 rail calls, each searching the pane for a place | the same calls, no search |
| `batchCards` at the end of a refresh | the rail looks for every Send button twice | not at all |

**Measure again after B6c:** the milliseconds of an answer, a follow-up, a commit and the load, and the attribute reads of a key. The number of rail calls must be the same as in the table. If B6c is there first, the "Now" column has to be taken from the bundle the builder starts from.

### Every limit, and what a slow machine does to it

| Limit | What it does | On a machine that is slow, not broken | Verdict |
| --- | --- | --- | --- |
| The reply poll's position (`sync.js` 2623) | moves on before the answers are handled | **not a time, and the one that throws work away.** Anything that throws in `applyReplies` loses the rest of the batch until a reload: a full storage, the recursion | F1, F4, F6: no event can stop another, and nothing it does throws for an expected reason |
| `NEGLECT_MS`, 2 min | an unread answer is told again | late, never early. **A sweep that comes due while the window is read-only is dropped** | keep the value; N7 |
| The same 2 minutes on a load, against the answer's own time | new or old news | a load that took long may call an answer old. It is then told and stays, which is the safe side | keep |
| `HIDE_DELAY_MS`, 250 | the magnifier fades | the page was held busy for 600 ms with the pointer on its way to the button: Chromium handled the pointer first and the button stayed (one try). Not known for the other browsers. The worst case is moving the pointer again | keep |
| One frame for placing the button | it follows a scroll | late | keep |
| 1,200 and 120 characters, 40 and 6 for the cut, 3 toasts | sizes | not affected | keep |

There is no retry, no poll and no request in these files. F4 and F6 keep work in memory with no time limit: it goes when it is done or the page does, and a load delivers every answer again.

## 5. Every sentence, and when it is false

"Slow" means that everything is up and only late.

| What it says today | When it is false | Can slowness alone do it? | What the new code says |
| --- | --- | --- | --- |
| "claude answered an older version of this, so it is still open. Nothing was lost." | after a reload, about an answer the reviewer already replied to, and on a **handled** card when two polls split the answers (**proved** both). In 24,000 random steps the old rule said it 11,265 times, 7,319 of them about an answer that was settled | **yes**: a slow server splits the backlog over polls. A reload alone does it too | the same words, only when F5 holds. The new rule: 0 of 3,286 |
| "Done" on a card whose new words nobody has seen | an answer lands during a rewording (**proved**) | **yes**. It takes an answer sent before the server heard of the first key | the answer waits (F4) |
| "Follow-up sent. It is back in front of the agent." | with Hold on it is held (**proved**). With the server away or slow it is in the browser | **yes** | **changed,** see below |
| "Issue reopened. The unchanged request is back in front of the agent." | the same | **yes** | nobody reaches it in the product: both callers of `reopen` pass a notice. Dropped; the follow-up's sentence is the default |
| "Your version is back in front of the agent." | the same | **yes** | unchanged. It is `index.js` 1717, so B12's (section 14) |
| "Waiting on the agent", after a proofreading answer | with Hold on, the agent has nothing yet | hardly: with Hold on only. The card's chip says "Held" beside it | unchanged; a fixed test names it |
| The chip "Open" on a finished card | during a tool round, after any refresh of the Active tab (**proved**) | yes, for as long as the agent takes | the chip stays "Done" (A7) |
| "4 replies are waiting." | as soon as one of them is read (**proved**) | no | the toast goes (N8) |
| "claude says this is done, but I could not find the change on your page. It is still open." | when the page is built after the server looked | **yes**, but in the server: the check runs once, when the answer comes | unchanged here. Section 14 carries it to SV4 |
| "You marked this done." | never | no | unchanged |
| "claude did this.", "claude carried this change into the source." for an answer with no words | it repeats the agent's claim | no | unchanged |
| "The agent could not carry the id into the source" | never | no | unchanged |
| "Could not undo this: <reason>" | never; the reason is `editing.js`'s and may be technical | no | unchanged; B11 |
| The tip of Undo: "Put this region back the way the page had it, and drop this record." | on a handled edit: the record stays, and the agent is asked to remove the change | no | open question 3 |
| "Filed with “X”, worked by Y..." | the moment of the load | hardly | unchanged |
| "Open in another window" | the lock's words, B4's | B6's table | unchanged |

None of the four files says that something is down, not available or not registered.

### Words that change, for the owner

| Where | Old | New |
| --- | --- | --- |
| The card, after a follow-up | Follow-up sent. It is back in front of the agent. | Follow-up saved. It is on its way to the agent. |
| The same, with Hold on | (the same as above) | Follow-up saved. It waits with your other held messages. |

## 6. Old unit tests, accounted for

Counted by a script that finds each `test(` line. The nine suites named here ran on the unchanged code: 169 passed, 0 failed (`menubar_summary` was not run).

| Old file | Cases | Move | Stay | Lines that move |
| --- | --- | --- | --- | --- |
| `zoom` | 13 | 13 | 0 | all |
| `tab_edits_rows` | 8 | 8 | 0 | all |
| `block_changes` | 22 | 1 | 21 | 325 |
| `rail_run_cards` | 5 | 5 | 0 | all |
| `done_tab_replies` | 59 | 55 | 4 | all but 1005, 1021, 1031, 1044 (B6c's) |
| `reply_toast` | 29 | 28 | 0 | all but 119, dropped |
| `card_collapse` | 7 | 4 | 3 | 66, 83, 94, 198 (115, 148, 167 are B6c's) |
| `reply_seen` | 15 | 4 | 11 | 128, 294, 315, 324 |
| `mark_done` | 11 | 0 | 11 | |
| `menubar_summary` | 37 | 0 | 37 | |
| **Total** | **206** | **118** | **87** | dropped: **1** |

"Moves" means rewritten in TypeScript with the same outcome. "Stays" means that the case tests the server, sync or the rail.

**Dropped:** `reply_toast` 119. It tests `replyWaitCounts`, which nothing calls. What it holds is `unseenReplyIds` (tested in the domain) and `waitingSentence` (85, moves).

| Moving cases | New file | Part | Covers |
| --- | --- | --- | --- |
| `zoom` 19, 24, 31, 36, 74 | `zoom-rules.test.ts` | B7a | Z2, Z3 |
| 44, 52, 62, 67, 105, 125 | `zoom-rules.test.ts` | B7a | Z5, Z10, Z12 |
| 88, 97 | `zoom-picture.test.ts` | B7a | Z2 |
| `tab_edits_rows` 20 | `edits.test.ts` | B7b | E1 |
| 37, 46, 54, 62, 79, 101, 110 | `edit-view.test.ts` | B7b | E2, E3 |
| `block_changes` 325 | `edit-wash.test.ts` | B7b | E7 |
| `rail_run_cards` 23, 42, 50, 66, 75 | `proofread.test.ts` | B8a | T8, G1 |
| `card_collapse` 66, 83, 94 | `thread-view.test.ts` | B8a | T2 |
| `done_tab_replies` 480, 492, 496, 507, 522, 544, 555, 565 | the rule is in `test/unit/domain/reply-unread.test.ts`. A case that is already there is not written twice; the builder lists each with the line that holds it | B8a | U1 |
| 580, 592, 608 | `read-marks.test.ts` | B8a | U6, U8 |
| 141, 156, 178, 195, 220, 293, 304, 314, 441 | `reply-fold.test.ts`, `reply-words.test.ts`, `done.test.ts` | B8a, b | F2, F5, C8 |
| 233 | `reply-events.test.ts`, `done.test.ts` | B8a, b | F8 |
| 324, 336, 360, 385, 403, 421, 449 | `continuing.test.ts` | B8a | G1 to G6 |
| 615 to 978 (21 cases) | `visits.test.ts`, with the badge and the pill's jewel in `done.test.ts` | B8a, b | U2 to U7 |
| 1072 to 1158 (6 cases) | `reply-fold.test.ts`, `reply-words.test.ts` | B8a | F9, G5 |
| `reply_toast` 46, 56, 61, 66, 71 | `reply-toasts.test.ts` | B8a | N1 |
| 77, 85, 95 | `reply-words.test.ts` | B8a | N2 |
| 247 to 565 (19 cases) | `reply-toasts.test.ts` | B8a | N1 to N6 |
| 578 | `reply-fold.test.ts` | B8a | F3 |
| `reply_seen` 128 | goes into the bridge test: `tabDone` no longer carries the two names | B8a | |
| 294, 315, 324 | `read-marks.test.ts` | B8a | U8, U9 |
| `card_collapse` 198 | `visits.test.ts` | B8a | U3, U4 |

Outcomes that change, so the new case says the new thing:

- `done_tab_replies` 156 and 178 keep the stale notice; each gains the twin where it is not said (F5).
- 421 expects the error to be thrown for any failed record write. It keeps that for an error that is not a full storage, and gains the twin for a full one (G3).

Until B8b a moved case that needs `createDoneTab` runs against the old file through the bridge. `mark_done` 324, 326 and `menubar_summary` 284 read `unseenReplyIds` from `src/shared/record.js` instead. Suites that end up empty, for removal at cleanup: `zoom`, `tab_edits_rows`, `rail_run_cards`, `reply_toast`.

## 7. Deliberate differences

| # | Old | New | Test | Noticed? | If it is refused |
| --- | --- | --- | --- | --- | --- |
| D1 | An answer took a comment out from under a rewording, up to endless recursion | It waits (F4) | `reply-fold`, new case in `inline_reword` | **yes**, a person and an agent: no half sentence is sent, no answer lost | cannot be: it is lost work |
| D2 | The "older version" notice came back at each load | Only when it is news (F5) | `reply-fold`, `one_reply_box` | **yes**, a person | keep `isKnown` out of `foldReply`; the handled card must still not say "open" |
| D3 | An answer hid the box the reviewer was typing in | Words and caret move to the follow-up box (M7) | new case in `one_reply_box` | **yes**, a person | the box stays until the focus leaves it, and its Send sends a follow-up. Two boxes stand for a moment |
| D4 | After a follow-up, "Add another message" showed the words again, with Send on | Empty (M2) | `one_reply_box` | **yes**, a person | no reason to |
| D5 | With a full storage a follow-up could not be sent, and a refresh wiped it | It can, and nothing is wiped; a chip says why (M3) | `message-box`, new case in `comment_words_kept` | **yes**, a person | no reason to |
| D6 | With a full storage the answers of a whole poll were lost until a reload | All are shown (F6) | `record-keeper`, `done` | **yes**, a person | the refused record is skipped, the others applied |
| D7 | A follow-up whose record was refused threw, and could be sent twice | Sent once, shown as sent (G3) | `continuing` | **yes**, a person; an agent got the same revision twice | no reason to |
| D8 | "It is back in front of the agent" | Section 5 | `reply-words` | **yes**, a person | B8b leaves out its last commit |
| D9 | A finished card in a tool round said "Open", and held a hidden Active row | "Done", no row (A7) | `active`, `mark_done` | hardly | no reason to |
| D10 | A refresh took focus and selection out of a thread | They stay (T4) | new case in `card_collapse` | hardly | the thread is rebuilt when its record changed |
| D11 | "N replies are waiting" stood after some were read | It goes; the rest are told again (N8) | `reply-toasts` | **yes**, a person | it stays until all are read, as today |
| D12 | Answers that came while read-only were not told after a takeover | They are (N7) | `reply-toasts`, `takeover_walk` | **yes**, a person | leave out the call in `setReadOnly` |
| D13 | The two proofreading buttons kept their lock until some refresh | They change with the window (T8) | `done` | hardly | no reason to |
| D14 | Each refresh put every card's state, message and notice again | Only when the record changed; T10 for the notice | section 9 | no | no reason to |
| D15 | Each load wrote every answered record and the marks once for each | Nothing (F3) | `large_review` | no | no reason to |
| D16 | Each part of a drawing was judged alone | Once a picture (Z7) | `zoom` | no | no reason to |
| D17 | The names of section 1 | Gone | the bridge test | no | |
| D18 | The line above each proofreading fix was `rgba(128,128,128,.25)`, because `--rule` does not exist | `var(--line)` | a picture | hardly | keep the literal |
| D19 | A tool that took `LAHE.export` away got "The export module is not on this page" | It is imported, so it cannot be missing | see section 8 | no | |

A change in looks is not part of these slices, but for D18.

## 8. Fixed behavior tests, and the browser specs to run

No case is edited except these, and each part says so in its report:

| Spec | Change | Part |
| --- | --- | --- |
| `comments_highlights` 40 to 56, `element_subject` 33 to 47, `heading_context` 30 to 44, `print` 37 to 53, `selection_popover` 46 to 66 | the boot, once for all, in a new `test/browser/support/comment_page.js`: a rail from `createRail({ store, reviewId })`, `mount()`, and the tab in `rail.tabBody("active")`. What they expect stays | B7b |
| `comments_highlights` 596, 613, 667; `print` 140, 209; `selection_popover` 378 | `tab.bounds()` and `tab.collapse(x)` become `rail.geometry()` and `rail.collapse(x)`. The left edge is `geometry().rail.left - 48`, or `pill.left - 28`: the reach of the shadow, as `bounds()` had it | B7b |
| `comments_highlights` 547, "every gesture appears as a readable hint line" | it read the list of the panel only specs drew. It reads the shortcuts panel, the way `rail_menu` 330 does, and expects every line of `panelLines()` there | B7b |
| `edits_tab` 344, "with the export namespace gone" | dropped (D19). A failed export is held by `exportList` answering `ok: false`, in `edits.test.ts` | B7b |

If `comments_highlights` 18 (the pixel case) fails at 900 px because the real rail is wider than the old panel, that is the crop, not the page: the crop comes from `geometry()`.

Run by name, in Chromium, at most two commands at once. A script checked that each exists.

**Every part:** `bundle_registration`, `rail_design`, `rail_focus`, `large_review`, `typing_cost`, `cp1_walk`, `ac3_walk`.

**B7a also:** `zoom_viewer`, `present_mode`, `page_hotkeys_fenced`, `style_switcher`.

**B7b also:**
- comments on cards: `comments_highlights`, `element_subject`, `heading_context`, `print`, `selection_popover`, `inline_reword`, `reword_rev`, `one_reply_box`, `comment_words_kept`, `board_fixes_three`, `send_key`, `card_click_jump`, `each_page_comments`, `choice_buttons`, `pdf_button`, `probable_place`, `reveal_deck`, `mark_done`, `rail_hold`, `active_filter`;
- edits: `edits_tab`, `edits_undo_rows`, `editing_undo`, `undo_reaches_helper`, `reverted_edit`, `free_writing_undo`, `free_writing_empty`, `free_writing_flow_fix_rail`, `end_review`;
- the page around them: `living_in_the_page`, `bfcache_restore`, `multi_page_review`, `rail_second_window`.

**B8a and B8b also:** `agent_replies`, `one_reply_box`, `reply_toast`, `card_collapse`, `mark_done`, `board_fixes_three`, `send_key`, `inline_reword`, `comment_words_kept`, `card_click_jump`, `free_writing_seams`, `reverted_edit`, `undo_reaches_helper`, `edits_tab`, `rail_hold`, `rail_agent_liveness`, `active_filter`, `present_mode`, `rail_second_window`, `takeover_walk`, `conflict_toast`, `split_not_conflict`, `choice_buttons`, `graceful_failure`, `reveal_deck`, `page_hotkeys_fenced`, `quiet_tab_polling`, `reload_claim`, `auto_reload`, `multi_page_review`, `living_in_the_page`, `bfcache_restore`, `end_review`.

**New cases.** In `large_review`:
- B7b: "opening, sending and closing a comment upserts one card each", "a refresh of the Active tab and the edit rows with nothing changed calls the rail for no card";
- B8b: "a refresh of the Done tab with nothing changed writes nothing", "one answer upserts one card", "320 known answers write nothing to storage", "a commit upserts no Done card".

In `inline_reword` (B8a): an answer of each of the three kinds lands while the note is being typed in; the words, the caret and revision 1 stay; after Send the record is at revision 2 and `ready`. **Write it first and see it fail.** In `one_reply_box` (B8b): D3 with a question and with a handled answer, going on with real keys. In `card_collapse` (B8b): the focus on "Show earlier messages" through an answer to another card.

`mark_done.spec.js` rewrites two tracked pictures: do not commit them.

## 9. The old files against the new

The builder of each part runs its share, keeps the scripts outside the repository, and writes the totals in the slice's report. The old side is the bundle of `685ab0ed` with the same rail as the new side, so only the tabs differ.

**Rules in Node, no page.** B7a: `zoom-rules` and `svgOwnSize` over 100,000 random sizes. B7b: `editView` against the old `rowText`, `focusPair`, `structuralSummary` over 20,000 made-up records, runs among them. B8a: `foldReply` against the stored record of the old tab over 400 runs of 60 steps, as this spec did (57,930 comparisons, 0 differences but for the 747 answers that F4 holds); `thread-view`, `reply-words`, `proofread`, `read-marks` the same way.

**In a page.** Two copies of `edits-tab-doc.html`, one bundle each, the same seed, a clock both share and moved by hand. Eight seeds of 1,000 steps on 60 records, and one of 300 steps on 400. Steps, at random:

- a comment, note, choice and edit made, typed in, sent, closed, deleted, undone;
- a batch of 1 to 20 events: answers of the three kinds, with and without words, files, a flag and fixes, at the current and at an older revision, accepted and not, a line that could not be read, a read mark; the whole backlog again; the backlog split in two;
- a follow-up, the two proofreading answers, a reopen by the page check and by "Keep mine", "Mark as done";
- a letter in the note, in each box and in a page box; the caret moved; the focus taken away;
- a tab selected, the rail collapsed and opened, a card folded, all folded, "Show earlier messages" pressed, a toast pressed, closed and run out, time moved on;
- Hold, presenting, read-only and back, a client-side move, the root taken away and built again, a load;
- all three `refresh()` with nothing changed.

After each step, let two frames pass and compare:

| Must be equal | Except |
| --- | --- |
| the rail's tree: tags, classes, attributes, text, in order | the chip and the Active row of a tool round (D9); the notice of D2 and D8; the box of D4; a notice that another file set on a card whose record asks for one, until the next refresh |
| for the field in use: the node, words, caret, selection, focus | D1 and D3: end the step there and start again from the new side's state |
| the records in storage, without `updated_at` | D1; and a record that differs only in the order of its fields |
| the marks, the drafts, the outbox (types, items, revisions, order), the calls to `markReplySeen` | how often the marks were written (D15) |
| the toasts, their words and order; the badges; the marks on cards | D11, D12 |
| `document.body` without Lahe's host | |
| the number of node and attribute writes, and of storage writes: the new never above the old | |

Give no answer to a draft unless the step is about D1, so that D1 hides nothing else.

**Full storage, new side only.** 600 random lists with one write in five refused. After each list storage takes everything again and a refresh runs. Then: every word typed in a box is in the box, a draft or a record; every accepted answer is on its card; no revision was queued with two wordings.

**To show that it can fail,** break one rule first and see it reported: compare all fields but `reply`; keep an old answer instead of the newer one; put a round's reason before its text; read a folded card on a visit. For `foldReply` it was done: with one field turned round, 1,749 of 57,930 differ.

**Pictures.** Both bundles, light and dark, 1280 by 800, device scale 2, animations off, the caret hidden, fixed times, compared pixel by pixel with `test/helpers/pixels.js`, budget 0:

1. Active: a draft, an open comment with the box, a held one, a choice with added words, a page note being typed in, the read-only list.
2. The delete cross hovered. The note hovered and in use.
3. Edits: an edit cut in the middle, a deletion, a format change, a run with a moved tail, a refused undo.
4. Done: a handled comment with files, one closed by the reviewer, one not on the page, a handled edit, an unread one.
5. A thread of five rounds, folded and open. A question. A proofreading question with three fixes (D18 apart).
6. The follow-up box with words, empty, and locked.
7. The zoom button and view, a drawing and an image.
8. A question's toast, a refusal's, and the count.

## 10. Module design

### Rules every module follows

- The rules of `docs/ongoing/code/README.md`: no `any`, no `as` but `as const`, no `!`, no comment but the header, named exports with explicit types, no exported `let`, a `.ts` imports only `.ts`.
- **What it says is apart from the nodes.** `*-view.ts`, `*-words.ts` and `*-rules.ts` have no page behind them.
- **Every write goes through `elements.ts`.** A row keeps the nodes it made. No `querySelector` for a node of its own.
- **Put your own state right before you call out** (A8). A listener may come back into the tab.
- The clock, the timers and storage are handed in.
- Module state: what each review was told on this page, `lifeOf` in `reply-toasts.ts`. Nothing else.
- A function a caller may take off its object is a property, not a method, as in B4.

These signatures were compiled under the repository's strict settings with the real DOM types and the real `Rail`, `Store`, `Highlights`, `Item` and anchor modules, and with a call of each `create...` as `index.js` makes it. A wrong assignment was put in once and was refused. `foldReply` and `readPolledEvent` are real bodies: they ran in the comparison above. `sameRecord` is a real body and was only compiled; the trial used the same rule in the old code.

### B7a: the zoom viewer

#### `zoom-rules.ts`

```ts
export interface Size { readonly width: number; readonly height: number }
export interface View { readonly scale: number; readonly x: number; readonly y: number }
export interface Spot { readonly left: number; readonly top: number }
export declare const MARGIN: 48;
export declare const MIN_SCALE: 0.1;
export declare const MAX_SCALE: 20;
export declare const KEY_ZOOM: 1.25;
export declare const PAN_STEP: 48;
export declare const BUTTON_SIZE: 30;
export declare function svgQualifies(shown: Size, own: Size | null, mermaid: boolean): boolean;
export declare function imgQualifies(shown: Size, natural: Size): boolean;
export declare function buttonSpot(
  picture: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
  window: Size, railLeft: number | null
): Spot | null;
export declare function fitView(window: Size, picture: Size): View;
export declare function zoomAbout(view: View, scale: number, x: number, y: number): View;
export declare function wheelFactor(event: Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">, pageHeight: number): number;
export declare function percentLabel(scale: number): string;
```

#### `zoom-picture.ts`

```ts
import type { Size } from "./zoom-rules.ts";

export type Picture = HTMLImageElement | SVGSVGElement;
export interface PictureCopy extends Size {
  readonly node: HTMLImageElement | SVGSVGElement;
  readonly kind: "img" | "svg";
  readonly backdrop: string;
}
export declare function svgOwnSize(svg: Pick<SVGSVGElement, "getAttribute" | "viewBox">): (Size & { readonly viewBox: boolean }) | null;
export declare function pictureOf(node: EventTarget | null): Picture | null;
export declare function earnsButton(picture: Picture, win: Window): boolean;
export declare function onlyPictureIn(node: Element, win: Window): Picture | null;
export declare function copyOf(picture: Picture, win: Window): PictureCopy | null;
```

#### `zoom-css.ts`

```ts
export declare const ZOOM_CSS: string;
export declare const MAGNIFIER_ICON: string;
export declare const ZOOM_WORDS: {
  readonly OPEN: string; readonly DIALOG: string; readonly TOOLBAR: string; readonly ZOOM_IN: string;
  readonly ZOOM_OUT: string; readonly FIT: string; readonly ACTUAL: string; readonly CLOSE: string;
};
```

#### `zoom-button.ts`

```ts
import type { Picture } from "./zoom-picture.ts";
import type { Spot } from "./zoom-rules.ts";

export interface ZoomButton {
  readonly node: HTMLButtonElement;
  show(picture: Picture, from: Element | null): boolean;
  keep(): void;
  leave(): void;
  hide(): void;
  follow(): void;
  picture(): Picture | null;
  origin(): Element | null;
  isWaitingToHide(): boolean;
}
export declare function createZoomButton(options: {
  readonly document: Document;
  readonly window: Window;
  readonly spot: (picture: Picture) => Spot | null;
  readonly open: (picture: Picture) => void;
}): ZoomButton;
```

#### `zoom-view.ts`

```ts
import type { PictureCopy } from "./zoom-picture.ts";
import type { View } from "./zoom-rules.ts";

export type ZoomControl = "out" | "in" | "fit" | "actual" | "close";
export interface ZoomView {
  readonly node: HTMLElement;
  readonly content: HTMLElement;
  readonly controls: Readonly<Record<ZoomControl, HTMLButtonElement>>;
  open(copy: PictureCopy): void;
  close(): void;
  key(event: KeyboardEvent): void;
  shown(): { readonly copy: PictureCopy; readonly view: View; readonly label: string } | null;
}
export declare function createZoomView(options: {
  readonly document: Document;
  readonly window: Window;
  readonly closed: () => void;
}): ZoomView;
```

#### `zoom-report.ts`

```ts
import type { ZoomControl } from "./zoom-view.ts";

export interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface ZoomReport {
  readonly button: {
    readonly shown: boolean; readonly focused: boolean; readonly hidePending: boolean; readonly opacity: number;
    readonly movesSeen: number; readonly rect: Box | null; readonly targetId: string | null; readonly targetTag: string | null;
  };
  readonly viewer: { readonly open: false } | {
    readonly open: true; readonly kind: "img" | "svg"; readonly scale: number; readonly x: number; readonly y: number;
    readonly width: number; readonly height: number; readonly label: string; readonly scheme: string | null;
    readonly contentRect: Box; readonly markup: string | null; readonly src: string | null;
    readonly controls: Readonly<Record<ZoomControl, Box>>;
  };
}
export declare function boxOf(node: Element): Box;
```

#### `zoom.ts`

```ts
import type { ListenerRegistry } from "../listeners.ts";
import type { Highlights } from "../protection/highlight.ts";
import type { Box } from "./zoom-report.ts";
import type { ZoomReport } from "./zoom-report.ts";
import type { Picture } from "./zoom-picture.ts";

export interface ZoomOptions {
  readonly document: Document;
  readonly window: Window & typeof globalThis;
  readonly highlights?: Pick<Highlights, "surface" | "pageScheme" | "isHidden">;
  readonly listeners?: ListenerRegistry;
  readonly blocked: () => boolean;
  readonly railOpen: () => boolean;
}
export interface Zoom {
  bind: () => void;
  teardown: () => void;
  open: (picture: Picture) => boolean;
  close: () => boolean;
  hideButton: () => void;
  info: () => ZoomReport;
  probe: (selector: string, property: string) => string | null;
  probeRect: (selector: string) => Box | null;
}
export declare function createZoom(options: ZoomOptions): Zoom;
```

### B7b: the Active tab and the edit rows

`elements.ts` is B6b's, with the signatures of `B6-spec.md`, section 10. These slices need `maker`, `setText`, `setAttribute` and `setHidden`.

#### `tabs/record-memory.ts`

```ts
import type { Item } from "../../../../contract/record.ts";

export interface RecordMemory {
  isDrawn(item: Item, card: HTMLElement | null, also: string): boolean;
  drew(item: Item, card: HTMLElement | null, also: string): void;
  forget(id: string): void;
  ids(): readonly string[];
  clear(): void;
}
export function sameRecord(first: Item, second: Item): boolean {
  const a = Object.entries(first);
  const b = new Map<string, unknown>(Object.entries(second));
  return a.length === b.size && a.every(([field, value]) => b.has(field) && Object.is(b.get(field), value));
}
export declare function createRecordMemory(): RecordMemory;
```

#### `tabs/message-box.ts`

```ts
import type { Failure } from "../../../../contract/failures.ts";
import type { SendKey } from "../../../../domain/gestures.ts";
import type { MakeElement } from "../turn.ts";

export interface BoxLook {
  readonly section: string;
  readonly mark: "data-lahe-add" | "data-lahe-followup";
  readonly field: string;
  readonly fieldId: string;
  readonly rows: number;
  readonly actions: string;
  readonly button: string;
  readonly label: string;
  readonly placeholder: string;
}
export interface BoxPort {
  readonly readDraft: () => string;
  readonly writeDraft: (words: string) => void;
  readonly clearDraft: () => void;
  readonly onFailure: (failure: Failure) => void;
  readonly sendKey: () => SendKey;
  readonly isHeld: () => boolean;
  readonly isReadOnly: () => boolean;
  readonly nudge: () => void;
  readonly send: (words: string) => boolean;
}
export interface MessageBox {
  readonly node: HTMLElement;
  readonly field: HTMLTextAreaElement;
  show(shown: boolean): void;
  paint(): void;
  takeOver(from: HTMLTextAreaElement): void;
}
export declare const ADD_LOOK: BoxLook;
export declare const FOLLOW_UP_LOOK: BoxLook;
export declare function createMessageBox(make: MakeElement, id: string, look: BoxLook, port: BoxPort): MessageBox;
export declare function typingIn(card: HTMLElement | null, mark: BoxLook["mark"]): HTMLTextAreaElement | null;
```

#### `tabs/active-types.ts`

```ts
import type { Item } from "../../../../contract/record.ts";
import type { CommentListener } from "../../review/comment-records.ts";
import type { Store } from "../../storage/store.ts";
import type { MakeElement } from "../turn.ts";
import type { Rail } from "../rail-types.ts";

export interface NoteHandle {
  readonly id: string;
  readonly input: HTMLElement | null;
  focus: () => HTMLElement | null;
}
export interface TabComments {
  outstanding: () => readonly Item[];
  onChange: (listener: CommentListener) => () => void;
  openNote: (options: { readonly host: HTMLElement; readonly focus: false }) => NoteHandle;
  boxFor: (id: string) => { commit: () => Item | null } | null;
  editInPlace: (id: string, note: HTMLElement) => { commit: () => Item | null } | null;
  attachNoteEditor: (id: string, note: HTMLElement) => unknown;
  detachNoteEditor: (id: string) => boolean;
  setNoteEditorEnabled: (id: string, enabled: boolean) => unknown;
  appendToNote: (id: string, words: string) => Item | null;
  remove: (id: string) => boolean;
}
export type DraftStore = Pick<Store, "readSendKey" | "readFollowupDraft" | "writeFollowupDraft" | "clearFollowupDraft">;
export type ActiveRail = Pick<
  Rail,
  | "ensureStyleSheet" | "batchCards" | "upsertCard" | "attachCardNode" | "detachCardNode" | "releaseCard"
  | "cardNode" | "isHeld" | "nudgeRefusal" | "failures"
>;
export interface RowPort {
  readonly make: MakeElement;
  readonly comments: TabComments;
  readonly store: DraftStore;
  readonly rail: ActiveRail;
  readonly reviewId: string;
  readonly isReadOnly: () => boolean;
  readonly page: Document;
}
```

#### `tabs/active-row.ts`

```ts
import type { Item } from "../../../../contract/record.ts";
import type { RowPort } from "./active-types.ts";

export interface ActiveRow {
  readonly node: HTMLElement;
  draw(item: Item): void;
  lock(): void;
}
export declare function createActiveRow(port: RowPort, item: Item): ActiveRow;
```

#### `tabs/choice-row.ts`

```ts
import type { ActiveRow } from "./active-row.ts";
import type { Item } from "../../../../contract/record.ts";
import type { RowPort } from "./active-types.ts";

export declare function createChoiceRow(port: RowPort, item: Item): ActiveRow;
```

#### `tabs/filed-elsewhere.ts`

```ts
import type { MakeElement } from "../turn.ts";

export interface FiledElsewhere {
  readonly node: HTMLElement;
  draw(groups: unknown): number;
  count(): number;
}
export declare function createFiledElsewhere(make: MakeElement): FiledElsewhere;
```

#### `tabs/active.ts`

```ts
import type { ActiveRail, DraftStore, NoteHandle, TabComments } from "./active-types.ts";

export interface ActiveTabOptions {
  readonly document?: Document | null;
  readonly comments: TabComments;
  readonly store: DraftStore;
  readonly reviewId: string;
  readonly overlay: ActiveRail;
  readonly host: HTMLElement | null;
  readonly isReadOnly?: () => boolean;
}
export interface ActiveTab {
  mount: () => void;
  unmount: () => void;
  refresh: () => void;
  setReadOnly: () => void;
  ensureNoteBox: () => NoteHandle | null;
  noteBox: () => NoteHandle | null;
  focusNote: () => HTMLElement | null;
  rowCount: () => number;
  showOthers: (groups: unknown) => number;
  otherCardCount: () => number;
  othersText: () => string;
  otherControlCount: () => number;
}
export declare function createActiveTab(options: ActiveTabOptions): ActiveTab;
```

#### `tabs/edit-view.ts`

```ts
import type { Item, Kind } from "../../../../contract/record.ts";
import type { RunSummary } from "../run-summary.ts";

export interface EditView {
  readonly kind: Kind;
  readonly said: string;
  readonly run: RunSummary | null;
  readonly pair: { readonly before: string; readonly after: string; readonly emptyAfter: boolean } | null;
  readonly structure: string;
}
export declare const DELETED_TEXT: "Deleted";
export declare function focusPair(before: string, after: string): { readonly before: string; readonly after: string };
export declare function structuralSummary(beforeHtml: string, afterHtml: string): string;
export declare function wholePair(item: Item): { readonly before: string; readonly after: string };
export declare function editView(item: Item): EditView;
```

#### `tabs/edit-row.ts`

```ts
import type { EditView } from "./edit-view.ts";
import type { MakeElement } from "../turn.ts";

export interface EditRow {
  readonly node: HTMLElement;
  draw(view: EditView): void;
  say(refusal: string): void;
  release(): void;
}
export declare function createEditRow(make: MakeElement, id: string, undo: () => void): EditRow;
```

#### `tabs/edit-wash.ts`

```ts
import type { Item, RunBlock } from "../../../../contract/record.ts";
import type * as anchor from "../../anchoring/anchor.ts";
import type * as blocks from "../../anchoring/blocks.ts";
import type { Highlights } from "../../protection/highlight.ts";

export interface WashModules {
  readonly anchor: Pick<typeof anchor, "resolve">;
  readonly blocks: Pick<typeof blocks, "runElementsFor">;
  readonly highlight: { readonly shared: Pick<Highlights, "markChanged"> };
}
export declare function washIndexes(newBlocks: readonly RunBlock[] | undefined): readonly number[];
export declare function washRun(item: Item, page: Document, modules: WashModules): number;
```

#### `tabs/edits.ts`

```ts
import type { Item } from "../../../../contract/record.ts";
import type { Rail } from "../rail-types.ts";
import type { RunSummary } from "../run-summary.ts";
import type { WashModules } from "./edit-wash.ts";

export interface UndoAnswer { readonly reverted: boolean; readonly reason?: string | null }
export interface EditingSurface {
  onChange: (listener: (item: Item, event: string) => void) => () => void;
  undo?: (id: string) => UndoAnswer | null | undefined;
}
export interface ListExport {
  readonly ok: boolean; readonly reason: string | null; readonly text: string | null;
  readonly count: number; readonly filename?: string;
}
export interface EditRowReport {
  readonly id: string; readonly kind: Item["kind"]; readonly before: string; readonly after: string;
  readonly structure: string; readonly said: string | null; readonly run: RunSummary | null;
}
export interface EditsTabOptions {
  readonly document?: Document | null;
  readonly store: { read: (reviewId: string) => readonly Item[] };
  readonly reviewId: string;
  readonly overlay: Pick<Rail, "batchCards" | "upsertCard" | "attachCardNode" | "cardNode" | "ensureStyleSheet">;
  readonly host: HTMLElement | null;
  readonly editing: EditingSurface;
  readonly washModules: WashModules;
}
export interface EditsTab {
  mount: () => void;
  unmount: () => void;
  refresh: () => void;
  rowCount: () => number;
  rows: () => readonly EditRowReport[];
  exportList: () => Promise<ListExport>;
  lastExport: () => ListExport | null;
}
export declare function createEditsTab(options: EditsTabOptions): EditsTab;
```

### B8a: the Done tab's rules

#### `tabs/reply-events.ts`

```ts
import { isJsonObject } from "../../../../contract/json-object.ts";
import type { JsonObject } from "../../../../contract/json-object.ts";
import { isItemState } from "../../../../contract/record.ts";
import type { FoldedReply, ItemState } from "../../../../contract/record.ts";
import { REPLY_STATUSES } from "../../../../contract/replies.ts";
import type { Suggestion } from "../../../../contract/replies.ts";

export interface FoldedEvent {
  readonly kind: "folded";
  readonly item: string;
  readonly rev: number;
  readonly accepted: boolean;
  readonly state: ItemState | null;
  readonly notOnPage: boolean;
  readonly reply: FoldedReply;
}
export interface RejectedEvent { readonly kind: "rejected"; readonly detail: string }
export interface SeenEvent { readonly kind: "seen"; readonly item: string; readonly stamp: string }
export type PolledEvent = FoldedEvent | RejectedEvent | SeenEvent;

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

function suggestionsOf(value: unknown): readonly Suggestion[] {
  const list: readonly unknown[] = Array.isArray(value) ? value : [];
  return list.flatMap((entry) => {
    if (!isJsonObject(entry)) return [];
    const { block, from, to } = entry;
    return typeof block === "number" && typeof from === "string" && typeof to === "string" ? [{ block, from, to }] : [];
  });
}

function replyOf(value: unknown, at: string | null): FoldedReply | null {
  const reply = isJsonObject(value) ? value : {};
  const status = REPLY_STATUSES.find((known) => known === reply["status"]);
  if (status === undefined) return null;
  const files: readonly unknown[] = Array.isArray(reply["files"]) ? reply["files"] : [];
  return {
    status,
    agent: text(reply["agent"]),
    reason: text(reply["reason"]),
    text: text(reply["text"]),
    files: [...files],
    at,
    user_needs_to_see_reply: reply["user_needs_to_see_reply"] === true,
    ...(reply["proofread"] === true ? { proofread: true, suggestions: suggestionsOf(reply["suggestions"]) } : {})
  };
}

function rejected(event: JsonObject): RejectedEvent {
  const line = event["line"];
  const where = typeof line === "number" || typeof line === "string" ? String(line) : "?";
  return {
    kind: "rejected",
    detail: (text(event["file"]) ?? "a reply file") + " line " + where + ": " + (text(event["reason"]) ?? "unreadable")
  };
}

export function readPolledEvent(value: unknown): PolledEvent | null {
  if (!isJsonObject(value)) return null;
  if (value["event"] === "reply.rejected") return rejected(value);
  const item = text(value["item"]);
  if (item === null) return null;
  if (value["event"] === "reply.seen") {
    const stamp = text(value["stamp"]);
    return stamp === null ? null : { kind: "seen", item, stamp };
  }
  if (value["event"] !== "reply.folded") return null;
  const reply = replyOf(value["reply"], text(value["ts"]));
  const rev = value["rev"];
  if (reply === null || typeof rev !== "number") return null;
  const state = value["state"];
  return {
    kind: "folded", item, rev, reply,
    accepted: value["accepted"] === true,
    state: isItemState(state) ? state : null,
    notOnPage: value["handled_not_on_page"] === true
  };
}
```

#### `tabs/reply-fold.ts`

```ts
import { STATE } from "../../../../contract/record.ts";
import type { Item } from "../../../../contract/record.ts";
import { isClosedByReviewer, isDraft } from "../../../../domain/item-status.ts";
import { replyApplies } from "../../../../domain/lifecycle.ts";
import { retainReplies, threadOf } from "../../../../domain/thread.ts";
import type { FoldedEvent } from "./reply-events.ts";

export type Fold =
  | { readonly kind: "nothing" }
  | { readonly kind: "wait" }
  | { readonly kind: "stale" }
  | { readonly kind: "folded"; readonly next: Item };

const NOTHING: Fold = { kind: "nothing" };

function isKnown(item: Item, event: FoldedEvent): boolean {
  return threadOf(item).some(
    (round) =>
      round.rev === event.rev &&
      [round.agent, ...(round.agent.previous ?? [])].some((reply) => reply.at === event.reply.at)
  );
}

export function foldReply(item: Item, event: FoldedEvent): Fold {
  if (isClosedByReviewer(item)) return NOTHING;
  if (!event.accepted || !replyApplies(item, event.rev)) {
    const waiting = item.state !== STATE.HANDLED && !item.reply;
    return waiting && !isKnown(item, event) ? { kind: "stale" } : NOTHING;
  }
  if (isDraft(item)) return { kind: "wait" };
  const held = item.reply;
  if (held?.at && event.reply.at && event.reply.at < held.at) return NOTHING;
  const next: Item = {
    ...item,
    state: event.state ?? item.state,
    reply: retainReplies(item, event.reply),
    handled_not_on_page: event.notOnPage
  };
  if (next.state === STATE.HANDLED && next.region.lost) next.region = { ...next.region, lost: null };
  const same =
    next.reply === held && next.state === item.state && next.region === item.region &&
    next.handled_not_on_page === item.handled_not_on_page;
  return same ? NOTHING : { kind: "folded", next };
}
```

#### `tabs/record-keeper.ts`

```ts
import type { Failure } from "../../../../contract/failures.ts";
import type { Item } from "../../../../contract/record.ts";
import type { Store } from "../../storage/store.ts";

export interface RecordKeeper {
  items(): readonly Item[];
  item(id: string): Item | null;
  keep(item: Item): "stored" | "kept";
  retry(): readonly Item[];
}
export declare function createRecordKeeper(
  store: Pick<Store, "read" | "readItem" | "write">, reviewId: string, onFailure: (failure: Failure) => void
): RecordKeeper;
```

#### `tabs/read-marks.ts`

```ts
import type { Item } from "../../../../contract/record.ts";
import type { ReadMarks } from "../../../../domain/reply-unread.ts";
import type { Store } from "../../storage/store.ts";
import type { TabName } from "../rail-names.ts";

export type UnreadByTab = Readonly<Partial<Record<TabName, readonly string[]>>>;
export declare function marksAfter(items: readonly Item[], prior: ReadMarks, read: (item: Item) => boolean): ReadMarks;
export declare function unreadByTab(items: readonly Item[], marks: ReadMarks): UnreadByTab;
export interface ReadMarkBook {
  marks(): ReadMarks;
  read(items: readonly Item[], covers: (item: Item) => boolean): void;
  adopt(item: Item | null, stamp: string): boolean;
}
export declare function createReadMarks(
  store: Pick<Store, "readSeenReplies" | "writeSeenReplies">, reviewId: string, post: (item: Item) => unknown
): ReadMarkBook;
```

#### `tabs/visits.ts`

```ts
import type { Item } from "../../../../contract/record.ts";
import type { Rail } from "../rail-types.ts";
import type { TabName } from "../rail-names.ts";
import type { ReadMarkBook, UnreadByTab } from "./read-marks.ts";

export interface Visits {
  arrive(tab: TabName, items: readonly Item[]): void;
  leave(): void;
  opened(id: string, items: readonly Item[]): void;
  folded(id: string, items: readonly Item[]): void;
  paint(items: readonly Item[]): ReadonlySet<string>;
  isWatching(tab: TabName): boolean;
  unseen(): UnreadByTab;
  fresh(): { readonly tab: TabName | null; readonly ids: readonly string[] };
  marked(): readonly string[];
  drop(): void;
}
export declare function createVisits(
  rail: Pick<Rail, "cardNode" | "currentTab" | "isCollapsed" | "isCardCollapsed" | "setTabNewCount">, marks: ReadMarkBook
): Visits;
```

#### `tabs/reply-words.ts`

```ts
import type { FoldedReply, Item } from "../../../../contract/record.ts";
import type { StoredReply } from "../../../../domain/values.ts";
import type { ChoicePage } from "../choice-answer.ts";

export declare function agentName(reply: Pick<FoldedReply, "agent"> | null): string;
export declare function agentTurn(item: Item): StoredReply | null;
export declare function reviewerWords(item: Item, page: ChoicePage | null): string;
export declare function noticeOf(item: Item): string | null | undefined;
export declare function staleNotice(agent: string): string;
export declare function followUpNotice(held: boolean): string;
export declare function toastLabel(reply: FoldedReply): string;
export declare function toastText(reply: FoldedReply): string;
export declare function aboutLine(item: Item): string;
export declare function clip(text: string | null, max: number): string;
export declare function waitingSentence(counts: { readonly total: number; readonly questions: number }): string;
```

#### `tabs/reply-toasts.ts`

```ts
import type { Item } from "../../../../contract/record.ts";
import type { Rail } from "../rail-types.ts";

export interface PageLife {
  readonly announced: Set<string>;
  readonly neglected: Set<string>;
  count: { readonly toast: string; readonly ids: readonly string[] } | null;
}
export declare function lifeOf(reviewId: string): PageLife;
export declare function forgetPageLife(reviewId?: string): void;

export declare const NEGLECT_MS: 120000;
export interface ToastsPort {
  readonly rail: Pick<Rail, "showToast" | "dismissToast" | "toastInfo">;
  readonly life: PageLife;
  readonly item: (id: string) => Item | null;
  readonly unread: () => readonly Item[];
  readonly isQuiet: () => boolean;
  readonly isWatching: (item: Item) => boolean;
  readonly open: (id: string) => void;
  readonly openTabOf: (ids: readonly string[]) => void;
  readonly read: (id: string) => void;
  readonly now: () => number;
  readonly timers: Pick<Window, "setTimeout" | "clearTimeout"> | null;
}
export interface ReplyToasts {
  arrived(id: string): string | null;
  waiting(): number;
  sweep(): number;
  settled(unread: ReadonlySet<string>): void;
  forget(live: ReadonlySet<string>): void;
  delay(ms?: number): number;
  start(): void;
  stop(): void;
}
export declare function createReplyToasts(port: ToastsPort): ReplyToasts;
```

#### `tabs/thread-view.ts`

```ts
import type { Item, ThreadRound } from "../../../../contract/record.ts";
import type { ArchivedReply } from "../../../../contract/record.ts";

export interface ThreadTurn {
  readonly side: "you" | "agent";
  readonly who: string;
  readonly at: string | null;
  readonly text: string;
  readonly files: readonly string[];
}
export interface ThreadView {
  readonly rounds: readonly (readonly ThreadTurn[])[];
  readonly folded: number;
  readonly hiddenTurns: number;
  readonly pending: ThreadTurn | null;
}
export declare function roundStartsExpanded(agent: Pick<ArchivedReply, "status"> | null, index: number, total: number): boolean;
export declare function foldedRoundCount(rounds: readonly Pick<ThreadRound, "agent">[]): number;
export declare function threadView(item: Item): ThreadView | null;
export declare function earlierWords(open: boolean, hiddenTurns: number): string;
```

#### `tabs/proofread.ts`

```ts
import type { Item } from "../../../../contract/record.ts";

export declare const PROOFREAD: {
  readonly USE_LABEL: "Use the fixes"; readonly USE_TEXT: "Use the fixes you listed. Change nothing else.";
  readonly KEEP_LABEL: "Keep mine"; readonly KEEP_TEXT: "Keep mine as written. No changes.";
  readonly WAITING: "Waiting on the agent";
};
export interface FixView { readonly where: string; readonly from: string; readonly to: string }
export interface ProofreadOffer { readonly useFixes: Item | null; readonly fixes: readonly FixView[] }
export declare function proofreadOffer(item: Item): ProofreadOffer | null;
export declare function keepMineRecord(item: Item): Item;
export declare function answeredProofread(item: Item): boolean;
```

#### `tabs/continuing.ts`

```ts
import type { Item, ToolRoundName } from "../../../../contract/record.ts";
import type { RecordKeeper } from "./record-keeper.ts";

export interface TabSync {
  recordItem: (item: Item, options: { readonly immediate: "ready" }) => unknown;
  markReplySeen: (item: Item) => unknown;
}
export interface ReopenOptions {
  readonly note?: string | null;
  readonly notice?: string | null;
  readonly pageCheck?: boolean;
  readonly tool?: ToolRoundName | null;
}
export type Continued =
  | { readonly kind: "refused" }
  | { readonly kind: "sent"; readonly next: Item; readonly quiet: boolean; readonly notice: string | null };
export interface Continuing {
  followUp(id: string, words: string): Continued;
  answerProofread(id: string, answer: "use" | "keep"): Continued;
  reopen(id: string, options: ReopenOptions): Continued;
}
export declare function createContinuing(port: {
  readonly records: RecordKeeper;
  readonly post: (item: Item) => boolean;
  readonly readDraft: (id: string) => string;
  readonly clearDraft: (id: string) => void;
  readonly isReadOnly: () => boolean;
  readonly isHeld: () => boolean;
}): Continuing;
```

### B8b: the Done tab's cards

#### `tabs/thread-node.ts`

```ts
import type { MakeElement } from "../turn.ts";
import type { ThreadView } from "./thread-view.ts";

export interface ThreadNode {
  readonly node: HTMLElement;
  draw(view: ThreadView, day: string): void;
}
export declare function createThreadNode(make: MakeElement): ThreadNode;
```

#### `tabs/question-node.ts`

```ts
import type { Item } from "../../../../contract/record.ts";
import type { MakeElement } from "../turn.ts";

export interface QuestionNode {
  readonly node: HTMLElement;
  draw(item: Item, day: string): void;
  lock(readOnly: boolean): void;
}
export declare function createQuestionNode(make: MakeElement, id: string, answer: (which: "use" | "keep") => void): QuestionNode;
```

#### `tabs/done-cards.ts`

```ts
import type { Item } from "../../../../contract/record.ts";
import type { Rail } from "../rail-types.ts";
import type { MakeElement } from "../turn.ts";
import type { BoxPort, MessageBox } from "./message-box.ts";

export interface DoneCards {
  draw(item: Item, day: string): boolean;
  drop(live: ReadonlySet<string>): void;
  thread(id: string): HTMLElement | null;
  question(id: string): HTMLElement | null;
  questionIds(): readonly string[];
  box(id: string): MessageBox | null;
  rowCount(): number;
  lock(): void;
  clear(): void;
}
export declare function createDoneCards(port: {
  readonly page: Document;
  readonly make: MakeElement;
  readonly rail: Pick<
    Rail,
    | "upsertCard" | "getCard" | "cardNode" | "attachCardNode" | "prependCardNode" | "attachCardContinuation"
    | "detachCardNode" | "releaseCard" | "setAgentMessage" | "setCardNotice"
  >;
  readonly box: (id: string) => BoxPort;
  readonly answer: (id: string, which: "use" | "keep") => void;
  readonly unpaint: (id: string) => void;
}): DoneCards;
```

#### `tabs/done.ts`

```ts
import type { Item } from "../../../../contract/record.ts";
import type { Rail } from "../rail-types.ts";
import type { TabName } from "../rail-names.ts";
import type { Store } from "../../storage/store.ts";
import type { ReopenOptions, TabSync } from "./continuing.ts";
import type { UnreadByTab } from "./read-marks.ts";

export type DoneStore = Pick<
  Store,
  | "read" | "readItem" | "write" | "queueEvent" | "readSeenReplies" | "writeSeenReplies"
  | "readFollowupDraft" | "writeFollowupDraft" | "clearFollowupDraft" | "readSendKey"
>;
export interface DoneTabOptions {
  readonly document?: Document | null;
  readonly store: DoneStore;
  readonly allStore?: Pick<Store, "read">;
  readonly reviewId: string;
  readonly overlay: Rail;
  readonly comments?: { readonly repaint: (id: string) => unknown; readonly unpaint: (id: string) => unknown };
  readonly sync?: () => TabSync | null | undefined;
  readonly onContinued?: (next: Item) => void;
  readonly isReadOnly?: () => boolean;
  readonly isHidden?: () => boolean;
}
export interface Applied {
  readonly kind: "folded" | "refused" | "rejected" | "seen";
  readonly item: string | null;
  readonly toast: boolean;
}
export interface DoneTab {
  mount: () => void;
  unmount: () => void;
  refresh: () => void;
  applyReplies: (events: unknown) => readonly Applied[];
  reopen: (id: string, options?: ReopenOptions) => Item | null;
  followUp: (id: string, words: string) => Item | null;
  setReadOnly: () => void;
  toastWaiting: () => number;
  sweepNeglected: () => number;
  neglectDelay: (ms?: number) => number;
  followup: (id: string) => HTMLElement | null;
  focusFollowup: (id: string) => HTMLElement | null;
  thread: (id: string) => HTMLElement | null;
  question: (id: string) => HTMLElement | null;
  questionIds: () => readonly string[];
  rowCount: () => number;
  unseenIds: () => readonly string[];
  unseenByTab: () => UnreadByTab;
  markedIds: () => readonly string[];
  freshIds: () => readonly string[];
  freshTab: () => TabName | null;
  announcedIds: () => readonly string[];
  neglectedIds: () => readonly string[];
}
export declare function createDoneTab(options: DoneTabOptions): DoneTab;
```

The three `*-css.ts` files under `tabs/` each export one `string`: `ACTIVE_CSS`, `EDIT_CSS`, `DONE_CSS`.
### Notes on the parts that are easy to get wrong

- **`record-memory.ts`.** `drew` is called after the drawing, never before: a drawing that threw is done again. `also` is the day and the fact of C3, joined. `card` is `rail.cardNode(id)`, compared by identity, so a card the rail made again is drawn again. `forget` for each id that is not in the list any more.
- **Never trust "unchanged" for a record that someone changes in place.** A script looked for a nested write in `editing.js`, `replay.js`, `sync.js` and `index.js` and found none: each replaces a top-level field. The comparison of section 9 freezes every nested object it hands out, so a new one would throw.
- **`active.ts`, A8.** Three steps in this order: `rows.delete(id)`, then the calls out, then nothing that reads the row.
- **`message-box.ts`.** `show(true)` fills the field from the draft only when it was hidden and does not hold the focus. `takeOver` copies value, `selectionStart` and `selectionEnd`, focuses, and sets them again, because focusing may move the caret. It saves the draft first. An input method's unfinished word is ended by it; the words are already saved.
- **M7 across the two tabs.** `index.js` calls `done.applyReplies` first and `tab.refresh` after it, in one task. So the Done tab makes the follow-up box and takes the focus over, and the Active tab then hides a box nobody is in. Keep that order in B12.
- **`record-keeper.ts`.** `items()` lays the kept records over the stored ones and `item(id)` does the same. `keep` lets any error out that is not a full storage. A kept record is dropped when storage holds a higher revision of it.
- **`reply-fold.ts` decides, `done.ts` acts.** The waiting answers are a list in `done.ts`, in the order they came, cut to one per item and time. `done.ts` listens to `comments.onChange` for `ready`, `reworded` and `closed` of an item that has one waiting, and looks at the others at each refresh. Edits come by the refresh `index.js` runs after `committed`.
- **`read-marks.ts`.** `isUnreadReply(item, before[id])` decides what is posted, so an answer that never was unread is not.
- **`visits.ts`.** The ids that were unread are taken before the marks are written. Its marks go on `rail.cardNode(id)` and only when they differ.
- **`reply-toasts.ts`.** One sweep at a time. `settled(unread)` takes down the count (N8) and each `:waiting` toast whose answer was read. A key is cut at the first and the last colon, never split.
- **`done-cards.ts`.** The order of the calls for one card is that of the old refresh: `upsertCard`, thread, notice, box, answer or question, `unpaint`, row. The drawn tree depends on it. The question is taken off with `detachCardNode`; the old code took it out of the page only, and the rail put it back at its next mount.
- **`thread-node.ts`.** Keep the nodes of the rounds that are equal from the start of the list, replace the rest. The day counts, because the times are written by it.
- **`question-node.ts`.** The first words of a block come from `blockText` in `src/domain/block-text.ts`. The old code parsed the markup into a `template`.
- **`zoom.ts`.** The host is made at the first need and again when the surface was built anew. `highlights.surface()` answers for both. The listeners are bound once, in the group `overlay`.

### Bridges

| Part | Manifest entry | `registers` | `modules`, in order |
| --- | --- | --- | --- |
| B7a | `rail/zoom.ts`, at `zoom.js`'s place | `zoom` | `zoom`, `zoom-rules` |
| B7b | `rail/tabs/active.ts`, at `tab_active.js`'s place | `tabActive` | `active` |
| B7b | `rail/tabs/edits.ts`, at `tab_edits.js`'s place | `tabEdits` | `edits` |
| B8a | `rail/tabs/reply-fold.ts`, just before `tab_done.js` | `doneWords` | the ten modules of B8a, `record-memory` |
| B8b | `rail/tabs/done.ts`, at `tab_done.js`'s place; the `doneWords` entry goes | `tabDone` | `done` |

- The four old files become forwarders: `index.js` 74 to 80 requires them in Node.
- In B8a `tab_done.js` reads `LAHE.doneWords` in the browser and requires the modules in Node, as `comments.js` does with `commentWords`. No forwarder is made for it.
- `zoom-css.ts` imports `RAIL_TOKENS` and `RAIL_TOKENS_DARK` from `rail-theme.ts`. So nothing outside `overlay.js` reads `LAHE.railParts` after B7a, and B6c can drop it.
- `send-button.ts`, `locked-controls.ts`, `turn.ts`, `run-summary.ts`, `choice-answer.ts`, `time-words.ts`, `icons.ts` and `rail-names.ts` are imported from their files. In one bundle they are the same modules that `LAHE.highlight` and `LAHE.railParts` hold, so the tip that `setSendTip` stores is shared.
- The tabs take no names from `LAHE.overlay`. `overlay.shared` loses its last reader with the standalone panel; B6c drops it.

### Styles and tokens

| What | Now | New |
| --- | --- | --- |
| The hosted sheet of the Active tab | already reads `var(--token)` everywhere | the same text, without the hint rules nobody draws |
| `PANEL_STYLE`, all of it literal colors | the standalone panel | gone |
| The edit rows' sheet | tokens. It is put in the pane as a `<style>` | the same text through `ensureStyleSheet("tab_edits", ...)`. Specs that look for `data-lahe-edits-style`: none |
| The Done sheet | tokens, but for one literal behind `--rule`, a name that does not exist | `var(--line)` (D18) |
| The zoom viewer | the rail's two token strings, `--dim`, a shadow and a white ground | the same |

### Security

Nothing here opens a new way in. Four things must stay as they are, each with a test:

- Agent and record text is only ever `textContent` (C8): `agent_replies` 1982, and a unit case that gives `<img onerror>` as an agent's name, a file, a fix and a review's title.
- The copied drawing loses `href`, `xlink:href` and every `on...` attribute, and a click in it is stopped (Z11): `zoom_viewer` 422, and a new unit case with an `onload` on a nested element.
- A read-only window writes nothing: no draft, no mark, no answer to a question.
- An event from the poll is parsed before use (F1).

### Tests

New, under `test/unit/browser/review-layer/rail/` and `rail/tabs/`: those named in section 6, and `zoom-button`, `record-memory`, `message-box`, `active`, `record-keeper`, `done`. What a browser draws is held by the specs.

- `done.test.ts` and `active.test.ts` use a fake rail that records its calls in order. The counting cases K1 to K4 use 100 and 1,000 records and expect the same number at both.
- `message-box` takes the few members of a field it uses. If a fake cannot be typed as an element without a cast, the case goes to a `.js` file at the top of `test/unit/`, as `rail_turn.test.js` did in B6a.
- Write the sentences out in the tests. Do not import them.
- A case for A8: a fake `detachNoteEditor` that calls the listener with `reworded`. The old order never ends.

## 11. Order of work, and the cut

**Before the slices: a small fix on main, recommended.** Two changes in the old files end the recursion and the half-sent rewording:

1. `tab_active.js` 1106, `dropRow`: take the row out of `rows` before `comments.detachNoteEditor(id)`.
2. `tab_done.js` 2243, `foldedReply`: when the item is a draft and the event was accepted, return without touching it. The next load delivers the answer again.

Tried in a copy: with all three kinds of answer the words, the caret and revision 1 stay, and Send makes revision 2. The five unit suites of the Done tab pass on it (121 passed, 0 failed). It takes one unit case and one case in `inline_reword`. The slices then replace it.

**B7a, the zoom viewer. A Sonnet builder.** About 1,000 lines.

1. `zoom-rules`, `zoom-picture`, `zoom-css`. Compare the sheet with the old string byte for byte.
2. `zoom-button`, `zoom-view`, `zoom-report`, `zoom`; the bridge; the forwarder.

*Needs:* nothing but B6a. *Shares:* no file with the others but the manifest and the bridge test.

**B7b, the Active tab and the edit rows. A Sonnet builder.** About 1,350 lines.

1. `comment_page.js` and the five specs, **on the old tab with a host.** They must pass before the tab changes.
2. `elements` if B6b has not merged, `record-memory`, `message-box`.
3. `edit-view`, `edit-row`, `edit-wash`, `edits`; its bridge.
4. `active-row`, `choice-row`, `filed-elsewhere`, `active`; its bridge.

*Exports to B8b:* `message-box`, `record-memory`.

**B8a, the Done tab's rules. An Opus builder.** About 1,180 lines, and about 900 out of `tab_done.js`.

1. The failing case in `inline_reword`.
2. `reply-events`, `reply-fold`, `record-keeper`; `foldedReply` and `applyReplies` become calls of them (D1, D2, D6, D15).
3. `read-marks`, `visits`.
4. `reply-words`, `reply-toasts` (D11, D12).
5. `thread-view`, `proofread`, `continuing` (D7).
6. C1 in the old `refreshNow` with `record-memory` (D14). This is where the large cost goes, so it does not wait for B8b.

After it `tab_done.js` still makes and writes all nodes.

**B8b, the Done tab's cards. An Opus builder.** About 830 lines.

1. `thread-node`, `question-node` (D10, D18).
2. `done-cards` with `message-box` (D3, D4, D5, D13).
3. `done`; the bridge; the forwarder. The page run of section 9 with the pictures.
4. D8 as the last code commit, alone, so that it can be left out.

*Needs:* B7b for the box, B8a for the rules.

**Which first.** B8a brings the most: it ends the lost words and takes the freeze out of every load, every answer and every commit. If only one builder is free, the order is B8a, B7b, B8b, B7a. With more, B7a, B7b and B8a go side by side, then B8b.

**Files they share:** `src/shared/manifest.js` and the bridge test (one entry each), `record-memory.ts` (B7b and B8a; the text of section 10), `large_review.spec.js` and `one_reply_box.spec.js` (cases added), the folder doc (a section each). B7b and B6b share `elements.ts`.

**Is it safe to merge each alone?** Yes. B7b beside the old Done tab, and the new Done tab beside the old Active tab, meet only in the card, the draft and `data-lahe-add`, which do not change. B8a leaves the file half and half, so B8b should follow it.

**A Linux machine with Chromium is enough** to build. At the checkpoint Firefox and WebKit matter for three things: the focus and caret of M7, the focus order of Z8 (WebKit tells the focus before it scrolls), and presses in a card that is being drawn. The fixed specs hold the last two.

**The review** of B8a and B8b reads `reply-fold.ts`, `continuing.ts`, `record-keeper.ts` and `done.ts` line by line.

The builders' contracts name: Laziness Protocol, Subtract Before You Add, Minimize Reader Load, Migrate Callers Then Delete Legacy APIs, Type System Discipline, Test Behavior Not Implementation, Prove It Works; and `PERFORMANCE.md`, read in full.

## 12. What was run for this spec

One Linux machine, Node 24.24.0, Chromium. The scripts are outside the repository.

| Run | Result |
| --- | --- |
| Work for each operation, real boot, at 140 and at 560 records | section 4 |
| The same with C1, F3 and one write of the marks patched into the old files | section 4, "Trial" |
| A commit, a remount, folds, pointer moves, at 360 records | section 4 |
| Mounting the Done tab again with 400 handled records | 24,117 nodes, 269 to 288 ms, three runs |
| An answer while a comment is reworded: the three kinds | handled: `RangeError`, revision 471 and 453 in two runs. Question and refusal: revision 2, note locked |
| The same with the two-change fix | revision 1 and the caret kept, revision 2 after Send |
| An answer while typing in "Add another message": question, handled | the next six keys reached neither box |
| The old notice after a follow-up; the count after a read; the words left in the box; Hold; a tool round's chip; a refresh under focus and selection in a thread; answers in a read-only window | as sections 2 and 5 say |
| A full storage: a draft, an answer, a follow-up | words wiped and Send off; the batch lost; the same revision queued twice |
| The magnifier with the page busy for 600 ms | the button stayed |
| `foldReply` against the old tab, 400 runs of 60 steps | 57,930 comparisons, 0 differences beside 747 answers held for a draft; with a rule broken, 1,749 |
| The signatures of section 10 | compile, with the calls of `index.js`; a wrong one is refused |
| ESLint on six of the modules | clean |
| Nine unit suites, unchanged code | 169 passed, 0 failed |

No browser spec was run, and nothing in Firefox or WebKit. The trial is a patch of the old code, not the new modules. `lahe` helpers running before and after: 0 and 0.

## 13. Comments to move

### File headers

| File | `read-when` |
| --- | --- |
| `zoom-rules.ts` | A picture gets a magnifier it should not, or none; or changing how far the zoom goes. |
| `zoom-picture.ts` | The zoomed copy looks wrong, or something in it can still act. |
| `zoom-css.ts` | Changing how the magnifier or the zoom view looks, or its words. |
| `zoom-button.ts` | The magnifier stands in the wrong place, stays, or goes too early. |
| `zoom-view.ts` | Changing panning, zooming or the keys of the zoom view. |
| `zoom-report.ts` | A browser spec needs to know something about the zoom viewer. |
| `zoom.ts` | Changing when the zoom viewer may appear, or it is gone after a remount. |
| `record-memory.ts` | A card keeps showing an old record, or is drawn at every refresh. |
| `message-box.ts` | Words typed in a card's box are lost, or its Send is on or off wrongly. |
| `active-types.ts` | The Active tab needs something more of the comments, the store or the rail. |
| `active-row.ts` | Changing what a comment's card holds in the Active tab. |
| `choice-row.ts` | Changing what a choice press's card holds. |
| `filed-elsewhere.ts` | Changing the read-only list of comments filed in another review. |
| `active-css.ts` | Changing how the Active tab's rows or the note box look. |
| `active.ts` | A comment is missing from the Active tab, or stays after it was answered. |
| `edit-view.ts` | Changing what an edit's card says. |
| `edit-row.ts` | Changing how an edit's card is built, or its Undo button. |
| `edit-wash.ts` | A committed run does not wear its wash, or a moved tail does. |
| `edit-css.ts` | Changing how an edit's row looks. |
| `edits.ts` | An edit has no row, undo from its card fails, or the saved list of edits is wrong. |
| `reply-events.ts` | Reading a new field of what the reply poll delivers. |
| `reply-fold.ts` | An answer is applied to the wrong revision, applied twice, or not at all. |
| `record-keeper.ts` | An answer or a follow-up is lost when the browser's storage is full. |
| `read-marks.ts` | An answer reads as new again, or is never marked read. |
| `visits.ts` | A tab's badge or a card's "new" mark is wrong. |
| `reply-words.ts` | Changing a sentence of the Done tab or of an answer's toast. |
| `reply-toasts.ts` | An answer is told twice, too late, or not at all. |
| `thread-view.ts` | Changing which earlier messages of a thread are folded away. |
| `proofread.ts` | Changing the two answers to a proofreading question. |
| `continuing.ts` | Changing what a follow-up or a reopen does to the record. |
| `done-css.ts` | Changing how threads, questions or the follow-up box look. |
| `thread-node.ts` | A thread loses its place, its focus or its fold on a refresh. |
| `question-node.ts` | Changing how an agent's question looks on a card. |
| `done-cards.ts` | A card in Done holds the wrong thing, or a refresh of Done is slow. |
| `done.ts` | Changing what happens when answers arrive, or when a tab is visited. |

### Folder doc

`docs/ongoing/code/browser-review-layer-rail.md` gets these sections. Each part adds its own.

> **The tabs draw what changed.** Every event of a review ends in a refresh of a tab, and every load delivers every answer again. Drawing all cards each time cost 0.4 s for the Done tab with 400 handled records, and 2 s for a load's answers. So a card remembers the record it shows. The store hands out one-level copies, so comparing the top-level fields is enough: a record nobody wrote keeps its nested objects. Whoever changes a nested object in place breaks this.
>
> **`message-box.ts`.** What is in the field is the truth, and the stored draft is a copy of it. The old boxes were filled from storage at each refresh, so a full storage emptied them. A card has one box: before an answer it adds to the comment, after one it continues the thread. When the answer lands under the reviewer's hands, the caret goes along. A box that disappears sends the next keys to the page, and the page may have shortcuts.
>
> **`active-row.ts`.** The note is the field: "do we really need a button for 'reword'?" The node the reviewer reads and the node they type in are one, since swapping them on click is a row rebuilt under a caret. The words of "Add another message" join the comment and open no round, because a round is a finished exchange.
>
> **`active.ts`.** Taking a row away ends its note session, and ending a session can save, which tells the tab. The row is forgotten first. When it was not, an answer that crossed a rewording recursed until the stack was full.
>
> **`edit-view.ts`.** Three kinds, three readings. A long paragraph with its change at the end read as two equal lines once the card cut them to three, so the pair is cut around the change. The two reset tags are Lahe's own, because HTML has no element for "not bold", and are said in words.
>
> **`edits.ts`.** Undo gives up the focus first, because the rail does not remove a card that holds it, and an empty card stayed behind. Every edit can be undone, a handled one too: the undo then asks the agent to take the change out.
>
> **`reply-fold.ts`.** An answer belongs to the revision it names. An answer to a comment that is being reworded waits: the server took it before it heard of the first key. An older answer to the same revision, delivered again, is not news; an agent once answered twice, 15 seconds apart, and each load told the first answer again. A handled fix is expected to change its passage, so its "could not be matched" goes with it. The "older version" notice is for an answer that the reviewer has not seen; about one that is already in the thread it was false.
>
> **`record-keeper.ts`.** The poll has moved on by the time an answer is applied, so an answer that cannot be stored must be kept, or it is gone until a reload.
>
> **`visits.ts`.** The badge clears on arrival, and the cards keep their mark for the visit: the badge said four, and the reviewer has to see which four. Opening the rail on the tab it was on is a visit too. A folded card is not read, its words are off the screen. A refused window opens the rail by itself, so that is not a visit.
>
> **`reply-toasts.ts`.** The message, not a count: a count costs the same interruption and says nothing. Running out of time is not reading. What was told is kept outside the tab, because a client-side move builds the tab again and once told everything again.
>
> **`thread-view.ts`.** Only the start of a thread folds, so what is below the line reads in order. A round that needs an answer is never folded.
>
> **`question-node.ts`.** A question is an agent standing still, so it is the loudest thing on a card: place, a border all the way round, the largest words. It has no button of its own, because the box is right below it. The proofreading question has exactly two answers, so it gets two.
>
> **`done-cards.ts`.** One place for each fact: the agent's words are the rail's, the change is the edit row's, the reviewer's words are this row's. The page check's round is between two tools and is drawn nowhere.
>
> **`continuing.ts`.** The event is queued before the record is written, because the event holds the whole record: whatever fails after it, the agent gets the words. There is no Reopen button. Sending words is what reopens an item, and now always says why.
>
> **`zoom.ts` and its parts.** The button and not the click, because on an app page a picture is often a link. The page's DOM is only read. The copy lives in a closed root, where the ids that Mermaid styles by cannot meet the original's. It is laid out at its zoomed size and not scaled, so the browser draws the lines again. Keys are caught on the window, before the layer's own chords: the edit chord over an open view once started an edit behind it.

### Other docs

| Doc | Edit | Part |
| --- | --- | --- |
| `docs/ongoing/PERFORMANCE.md` | rule 2 names the new files; the open items "a commit repaints every Done card" and "the rail on a comment event" are closed with new numbers; the load item says what the first drawing costs; the new cases | B7b, B8a, B8b |
| `docs/ongoing/STYLE_GUIDE.md` 55, 179, 337 | `zoom.ts`; the line about `PANEL_STYLE` goes | B7a, B7b |
| `docs/ongoing/MENU_BAR.md` 27 | `read-marks.ts` | B8a |
| `docs/ongoing/BRAND.md` 24 | `active-row.ts`, `reply-words.ts` | B7b, B8a |
| `docs/ongoing/CHOICE_BUTTONS.md` 86 | the new paths | B7b, B8b |
| `docs/ongoing/OUTBOX_COALESCING.md` 46, 164 | `continuing.ts`, `reply-fold.ts` | B8a |
| `docs/CONTRACTS.md` 54, 517, 526 | the example of a layer name; the new paths | B7b, B8a |
| `docs/diagrams/item_lifecycle.md` | one bullet: an answer that crosses a rewording waits in the page | B8a |
| `docs/ongoing/ARCHITECTURE.md` 87 | the names | B7b, B8b |
| `docs/ongoing/code/browser-review-layer-review.md` 54 | `tabs/edits.ts` imports `export.ts` | B7b |
| `parts/target_layout.md` | the new modules for the four rows | each |

## 14. Open questions

The spec is written as if every recommendation were accepted.

1. **Draw the inside of a Done card only when its pane is first shown?** The first drawing of 400 cards takes about 280 ms of the load's 800, for a pane that is mostly hidden then. Specs, and the jump from a toast, read a card's thread and box while Done is hidden, so it is a change of its own. Recommended: after B8b, as the way to close LAHE-large-review-load.
2. **The small fix on main before the slices (section 11)?** Recommended: yes, today.
3. **The tip of Undo.** Old: "Put this region back the way the page had it, and drop this record." New, true for both cases: "Take this edit back. If the agent already made it, the agent is asked to take it out." Recommended: yes, in B7b, shown to the owner first.
4. **The words of D8.** Recommended: change them, and show both.
5. **M7: move the caret, or leave the box until the focus goes?** Recommended: move it. The reviewer goes on typing, and the card has one box.
6. **When a held answer meets a newer revision, show its words too?** Today the notice says that there was one, not what it said. Recommended: not here; it belongs to LAHE-second-reply-replaces-first.

### Carried to other slices

- **B6c:** after B7a and B7b nothing but `overlay.js` itself reads `LAHE.railParts`, and nothing reads `overlay.shared`.
- **B9:** the poll moves its position before `onReplies` ran (`sync.js` 2623). An error in any listener then costs answers until a reload. Move it after, or guard each listener. And `sync.js` 2335 takes the position from the first **post** when no poll was answered yet, which skips every answer that came while the page was closed. Read, not run.
- **B9:** hand `applyReplies` typed events. `readPolledEvent` can move there as it is.
- **B10b:** the note's session tells `reworded` from inside `detachNoteEditor`. A8 is ready for it; keep the order.
- **B12:** the sentence at `index.js` 1717. The page reading at 1435 is most of what a commit still costs. Keep `done.applyReplies` before `tab.refresh`.
- **SV4:** the check of a handled answer runs once, when the answer comes. A page that is built a moment later leaves "I could not find the change on your page" standing.

### Board rows

| Row | These slices |
| --- | --- |
| LAHE-commit-repaints-every-done-card | settles it in B8a. A commit stays over 50 ms for other reasons, which the row's note should say |
| LAHE-large-review-load | takes the 2 s of answers after the load away (B8a). The first drawing stays: question 1 |
| LAHE-zoom-theme-copy | settled by B6a; B7a makes the import direct |
| LAHE-one-home-for-styles | settles the tab's part (B7b) |
| LAHE-second-reply-replaces-first | the card already shows earlier answers (`reply.previous`); check it and close the row, or keep it for question 6 |
| LAHE-blocked-storage-says-nothing | leaves it. The boxes now survive it for the life of the page |
| LAHE-chip-click-test-misses | may settle it: a follow-up redraws one card, not all. Not known |
| LAHE-list-edit-reload-page-check | leaves it: the page check is `index.js`'s |
| LAHE-webkit-toast-x-opens-rail-flake | leaves it: B6b's |
| LAHE-keeper-handoff-followup | makes it easy: a new reply status is one member in `reply-events`, `reply-fold` and `reply-words` |
| LAHE-agent-name-default, LAHE-agent-name-default-partial | leave them: `agentName` is the one place the name is read |
| LAHE-agent-reply-can-pose-as-reviewer, LAHE-reply-cut-at-2000 | leave them: the text that leaves Lahe, not the card |
| LAHE-outbox-is-one-list | leaves it. K4 writes nothing, so a load no longer adds to it |
| LAHE-send-key-everywhere | leaves it |
| LAHE-gate-rewrites-mark-done-shots | leaves it |
| LAHE-verification-map-coverage | leaves it |
| new | the B9 and SV4 items above, if those slices do not take them |

## Hand-back

**Size.** 100 statements, 35 new modules besides B6b's `elements.ts`. 206 old unit cases: 118 move, 87 stay, 1 dropped. One browser case dropped; five specs get a new boot. `Rail` serves as it is.

**Worst find.** An answer that lands while a sent comment is being reworded in its card makes the old code recurse until the stack is full: revision 471, marked done, with words no agent saw. A question or a refusal saves half a sentence at a new revision. Slowness makes it likely. **Section 11 has a tried two-change fix for main. Recommended at once.**

**What someone would notice.**
- An answer under "Add another message" takes words and caret into the follow-up box. Today the next keys reach the page.
- Full storage no longer wipes or drops replies.
- "Answered an older version" no longer comes back at each load.
- "4 replies are waiting" goes once one was read.
- Answers that came while read-only are told after a takeover.
- **For the owner:** "It is back in front of the agent" becomes "It is on its way to the agent", or "It waits with your other held messages".

**Security.** Nothing needs the owner.

**Work that grew too fast,** at 560 records, trial against today:
- the known answers of every load: 2,028 ms and 5.6 million characters written, to 8 ms and none;
- one answer: 301 ms to 8;
- a commit (360 records): 247 to 72;
- a refresh of Done: 420 to 1;
- a comment opened or sent: every open card drawn, to one.

**Still over 50 ms:** the load, a commit, a follow-up, opening a box. Mostly other files.

**Limits changed.** No value. An answer that cannot be applied or stored now waits, and a reminder that comes due while read-only is told later.

**Open questions, with my recommendation.**
1. Draw a Done card's inside only when shown: later, on its own.
2. The fix on main first: yes.
3. A truer tip for Undo: yes, shown to the owner.
4. The follow-up's words: yes.
5. Move the caret with the answer: yes.
6. Show the words of an answer that came too late: not here.

**The cut.** B7a zoom, Sonnet. B7b Active tab and edit rows, Sonnet. B8a Done's rules, Opus. B8b Done's cards, Opus. The first three side by side; B8b after B7b and B8a. With one builder, B8a first. Shared: the manifest, the bridge test, `record-memory.ts`, two specs. Linux with Chromium is enough.

**For B9:** the poll moves on before its answers are handled, so any error there loses them until a reload.

**Proved by running:** the counts, every fault marked proved, the fix, the rule for an answer against the old one (57,930 comparisons), and that the signatures in this file compile. **Only read:** most other statements, the callers, `sync.js`, and everything about Firefox and WebKit. No new module was built, no browser spec run; milliseconds are single runs.

## 15. Settled by the orchestrator

This section wins over earlier ones.

1. **The small fix of section 11 is on main** (PR #144). It goes a little further than the two changes tried here: an accepted answer to a draft is kept (`waitingAnswers` in `tab_done.js`) and applied at the first refresh after the rewording ends, instead of waiting for the next load. The old code to compare with is main with that fix, so B8a's comparison must show no difference for F4 but the ones of its order: today the answer waits for a refresh, F4 names the events. The three cases in `inline_reword` and the five in `done_tab_replies` are there already. They stay and must pass.
2. **Questions 1, 5 and 6: as recommended.** The first drawing of Done is a slice of its own after B8b. The caret moves with the answer (M7). The words of a late answer stay with their board row.
3. **Questions 3 and 4 are words, and the owner's.** They are on the progress page. B7b leaves Undo's tip as it is. B8b keeps D8 as its last code commit, alone.
4. **The cut stands.** B7a, B7b and B8a are built side by side; B8b follows B7b and B8a.
5. **`elements.ts` is B6b's.** It is being built now. B7b creates it with the signatures of B6's spec if it is not on main, and says so in its record.
