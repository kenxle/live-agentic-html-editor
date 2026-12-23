---
read-when: Building or reviewing slice B7 or B8 of the TypeScript migration.
---

# B7 and B8 spec: the rail's tabs and the zoom viewer, rebuilt in four merges

These slices convert what the rail's cards hold and the zoom viewer. **B7:** `src/layer/zoom.js`, `tab_active.js`, `tab_edits.js`. **B8:** `src/layer/tab_done.js`. It is a rebuild to the behavior below, test first, not a translation.

**The rule everything serves.** A card is drawn again only when what it shows changed, and nothing the reviewer is typing in is ever locked, hidden, emptied or taken away. Today both halves are broken, and the second one loses words (section 2, "What a reply does to a record").

**Read this first if you read nothing else.** An answer that lands while the reviewer is rewording a sent comment in its card sends the old code into endless recursion. Measured: 943 storage writes, the comment at revision 471, marked done, with new words the agent never saw, and `RangeError` out of the reply poll. It needs only an answer that crosses the first key on the way, so a slow machine makes it likely. Section 11 recommends a small fix on main before either slice.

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
- **F4. An answer to a comment being reworded waits.** While the record is a draft it is kept in memory and touches neither the record nor the card. When the wording ends, on `ready`, `reworded` or `closed`, and at each refresh: at the same revision the answer is applied; at a newer one it is an old answer (F5). (D1) Proved today: with `handled`, the recursion above; with a question or a refusal, the half-written words are sent at a new revision, the note is locked and the caret is lost.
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
