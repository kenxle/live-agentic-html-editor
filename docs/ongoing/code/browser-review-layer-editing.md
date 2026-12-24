---
read-when: Changing a file in src/browser/review-layer/editing/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/editing/`: the review layer's editing code

This folder is the review layer's editor: opening a block, what each key means, every write to the open blocks, what is drawn round them, what an edit stores and when, and how it is taken back. `editing.ts` puts it together and is registered as `LAHE.editing`. `src/layer/editing.js` only forwards to it, for `index.js` in Node.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `write-epoch.ts`: keeping Lahe's own writes from waking replay

The problem: replay writes a region; the MutationObserver watching the page sees that write and schedules another replay pass; that pass writes again, or at best compares and skips, and the observer sees it, and the loop runs until something else stops it. On a page that also repaints on a timer, the two interleave, with the reviewer's caret inside.

The rule has three parts, and all three are needed. The first two alone lose mutations, and the third alone is a race.

1. Every mutation the tool makes to the reviewed page happens inside `write(reason, fn)`. No exceptions, including a one-line `textContent` assignment and the rail attaching a highlight.
2. `write` raises the depth synchronously, runs `fn`, and lowers the depth in a microtask, not when `fn` returns. This is the part that is easy to get wrong. A MutationObserver's callback is a microtask queued at the moment of the first mutation, which happens inside `fn`, so a microtask queued after `fn` runs after the observer. The observer sees the epoch open for exactly the batch holding the tool's own writes, and for nothing after.
3. The observer asks `isWriting()` first and returns without scheduling when it is true. It still notes that something happened (`noteExternalMutation`), because a page repaint can land in the same batch as a tool write, and dropping it silently is how a real repaint goes unnoticed.

The owed pass must be run, not just remembered. When the depth unwinds to zero with a mutation owed, the epoch calls its `onIdle` listeners, whoever opened it. Replay used to consume the flag only at the end of its own passes, so a repaint that collided with any other write (an edit session opening, a format command, an undo, protect restoring a snapshot) was remembered and never run, and the page kept whatever the repaint put there until something unrelated happened. The epoch is the only place that knows every one of its openings, so the wake-up belongs to it. A listener calls `takePendingExternal` and decides for itself. The flag stays set until a listener, or anyone, takes it.

The epoch number advances once per write. Replay stamps the number it last ran at, so a pass that wakes with no new write and no outside mutation can finish without touching the page.

An exception inside `fn` still closes the epoch. Otherwise the depth would stay above zero and mute the observer for the rest of the session.

`reason` is checked at run time, because the type `string` admits an empty name, and the first question every replay bug asks is who scheduled this. The reasons are not recorded. `fn` and the listener are not checked, because the types guarantee them.

There is one epoch per page, made when the module loads, and the module's own functions act on it. The old code reached it two ways (an `epoch.shared` object and four delegates); that second surface is gone. Tests make their own epoch with `createEpoch`.

## What an edit must not lose

An *edit* is one stretch of writing, from opening a block to leaving it. Its first block is the *anchor*; blocks the reviewer adds after it are *new blocks*. A *sitting* is the edit as it stands: the anchor, its tag and the new blocks. The rule everything serves: words the reviewer sees in the page are in a record, or the reviewer is told.

`before` is pinned at the first opening. If it moved to the last committed words, replay would never match the source again and the agent would get a change that is none. A commit is the reviewer leaving, never the page pulling the block out from under them. There is one commit for each edit: taking `contenteditable` off fires `blur`, and a listener on it once committed a second time. So the edit is closed first, and there is no blur listener on the block.

## `edit-records.ts`, `edit-session.ts`: saving

The edit holds its newest record itself. It once read it back from storage at each key, so an edit opened with a full storage, or on a page that had moved on, typed into nothing.

A refused save is never posted: the helper would confirm words this browser does not have, and the next load would keep the older ones. It is kept by id and tried again with the next save that lands and at `bind`. The queue is written before anyone is told, so nobody can put a newer record in front of an older one.

There are three ways to save. `save` keeps what storage refuses. `saveNow` leaves no trace when it is refused: a deletion, a take-back or a commit is all or nothing, and a held one would land later behind the reviewer's back. `keep` stores and tells nobody, for a word an input method has not finished. `saveNow` and `drop` take a function that runs once storage has said yes and before the listeners hear, which is where the page is written: the listeners read the page.

*What waits is laid over what is stored.* The edit owns its words, revision and history; everything else is the stored record's, so an answer that came meanwhile stays.

*A key is not a revision.* Counting keys made every answer stale on arrival.

*Taking back from ready* happens at the first changed key, and is posted at once, so that the agent does not act on words being rewritten. Only a `ready` record is taken back, and only one this edit took back is given back. If the agent answered while the block was open, typing leaves the state alone and the commit makes a new revision. A refused edit is not on the page; typing there makes a new card.

*An end that cannot be saved keeps the edit open.* The committed record is not held then, only the words as a draft. A held commit could go out by itself and then be followed by other words at the same revision. An end that cannot wait (the page is leaving, Present mode) does hold it.

*A window that lost the review does not commit.* Its queue takes nothing any more, so a `ready` record there would never be sent and nothing would look for it again. The words stay a draft, and the window that holds the review next commits them.

## `edit-record.ts`: what is written

A draft left by a page that died is committed by the next page that holds the review: a first edit too. Its card has no Send, so left alone it stayed a draft for good.

A deletion in the middle of a first edit takes over that edit's draft. It is one write, so it lands or it does not. It leaves no orphan draft at the helper, and `before` is the page's words rather than the half-typed ones. A deletion drops the fields of an edit with blocks when there are no blocks in them: with those fields replay read the deletion of a reworded list as an edit, and the list came back at the next load.

## `run-fields.ts`, `moved-words.ts`: new blocks

A literal agent must be able to follow the record word for word. Splitting a paragraph moves the page's words into a new block; marked `from_anchor`, they are not added again. With one typed word in it, the whole block is new: the anchor's markup leaves the moved words out, so each word is there once.

A block that cannot be stored as it is, is stored as a paragraph of its words, one line for each block inside it. It was once left out, and Enter in a title deleted half of it. Only its words are taken, as text, and they pass the allowlist again.

The record has three shapes. *Run*: there is a new block, a new tag, a list or a page-start edit. *Plain*: one block's words changed. *Cleared*: an earlier draft had new blocks and all are gone, so the fields are written empty, or an old block would ride into the commit. A reopened edit whose blocks were not on the page stays *run*: the reviewer never saw them, so did not take them away.

Whether something changed since the edit opened is asked of the exact markup. Compared by words, taking a picture out of a sent edit would be no change and would be dropped.

## `draft-clock.ts`, `size-limit.ts`: long edits

A long edit's key is saved on a pause, 1.5 seconds late at most. A crash can cost that much and nothing else can, because every ending saves first.

A whole record is up to 4 MB, so it is not measured at each key. Each byte typed is counted eight times, since the words are in the record up to six times and some are escaped. An estimate over a limit is checked against the real size before anything is refused.

The first block counts too (`anchorBytes`). It was once left out, and a new limit was made at every block change to make up for it, which measured the whole record at each Enter. Now a new limit is made only from nine tenths on, so that what a deletion frees counts at once.

## `record-finder.ts`: which record, and where

An edit's reference holds the words from before the edit. The page now shows the words after it. Searching for the first alone found nothing, and undo refused nearly every rewording since at least v0.3.0. The undo specs passed because their edits left the old text whole. So a record is searched for as replay does it, by every text it is known by, and an edit with new blocks by its anchor's words alone.

The element this page remembers is asked first. It is right where a search cannot be: several blocks with the same words, or a block emptied of them. Replay keeps its own memory of places. The two are not joined: replay's is filled only by a pass, and an open edit must not be in it.

## `take-back.ts`: undo, deletions, late answers

Undo asks nobody. What it leaves depends on whether the agent has acted: if not, the record goes; if so, the agent must be asked to take the words out, or the next rebuild brings them back. The answer can come after the undo, even after a reload. A block of the page that carries the words of a run's later block is not the reviewer's and stays.

*The record first, then the page.* A refused save once left the page changed and the record as it was. The take-back's reference is therefore made while the page still shows the words to be taken out. That is what the source holds, so the take-back names the tag the source has.

Markup from a record is cleaned before it goes into the page. A record can come from the helper or another address, and its markup once ran code.

Undoing a deletion shows the block with the words from before its record, not with what was typed into it before Delete: no record holds those any more.

## `key-rules.ts`, `block-writes.ts`, `block-types.ts`: writing on the page

The browsers do not agree on what Enter makes. In a bare paragraph Chromium and WebKit write a nested block and Firefox a `br`; for Shift-Enter WebKit writes the block. So which break the agent was told of once depended on the reviewer's browser. Lahe cancels the key at `beforeinput` and writes the blocks itself, and then has to do the same for each delete across an edge, by letter, by word or to the line's edge. Within one block the browser is right and is left alone.

`decideInput` is one table over the event's `inputType` and a few facts. Its order matters: an input method first, because a composition cannot be canceled; then whatever reaches outside the edit, which is refused; then history, Enter, deletes, plain text, formats and typing. Any other `insert...` an engine offers (a list, a rule, a link) is refused, or it would write markup no record can hold.

*What reaches outside* is asked of the selection and of the event's target range. Firefox names a selection of whole blocks by their place in the host, or by the blank text beside them. That is outside every block, so Cmd-A and then a letter once did nothing there. `input-target.ts` asks what such a target covers, and Lahe then writes the change itself: left to Firefox, the block would go with its words.

*A canceled `beforeinput` sends no `input` event.* So nothing tells protection or the record of a write of ours, and `afterWrite` in `open-edit.ts` does it after each one. Without the first, protection takes the new block for a redraw and puts the old words back.

*A `br` at the end of a block needs a second one* or the new line has no height. It is cleaned away. An empty block gets one for the same reason.

*A block that cannot be written as a new one* (`h1`, a quote, `pre`) is split into itself and a paragraph. A new block can only follow the anchor, so Enter at the start of a title does nothing.

*The space at a split goes*, from both halves, as in every editor. In a table cell it stays, as it always has.

*Paste and drop take `text/plain` and never ask for the rest.* A table cell once took the browser's rich paste, with headings, links and pictures that loaded from their address.

*An input method.* A key it uses is its own: Escape closes its list and Enter takes a word (`isInputMethodKey`). WebKit sends the end of the word before that key's `keydown`, which then says only code 229. A composition that starts outside the edit is put back at its end. When the page takes the block away in the middle of a word, no `compositionend` comes. A key that is not the input method's says that the word is over; without that every later key passed as part of it, Enter was the browser's own, and nothing was sent.

## `step-history.ts`: the edit's own undo

Lahe writes blocks itself, so the browser's undo no longer matches the page. A step is the state before a change: the markup and tag of each block, and the caret. A burst of typing is one step, and so are a word from an input method, a paste, a block change, and bold or italic. A Markdown shortcut is two, so one undo gives the typed characters back.

Most blocks are the same in every step, and share one string. Characters are counted once for each string, however many steps hold it. Putting a step back leaves the blocks alone that already say what it says.

The caret is a character offset, so after a redo of Shift-Enter, or of Enter in a table cell, it stands at the end of the line above and not on the new one. Protection's caret has the same limit.

## `open-blocks.ts`, `edit-caret.ts`, `block-reading.ts`: which block, and reading it

A *unit* is a line the caret can be on: a block, or one item of a list. Units are worked out for one block when asked, and the block of a node by walking up from it, so a key in an edit of 300 blocks costs what it costs in one of three.

Whoever writes to a block touches it. `block-reading.ts` keeps each block's markup, stored form and size, and reads again only what was touched. Forgetting to touch a block after a write leaves old words in the record: every write here does it, and for the browser's own changes `open-edit.ts` touches what the selection spans, or everything when the selection does not say. A page change the edit did not make is not read; protection answers for it.

`takeOutEmpty` asks the record's own rule whether a new block has words, so a block that is in the record is never taken off the page.

## `format-words.ts`: bold and italic

`execCommand` stays for bold and italic, though it is deprecated: splitting a selection that begins inside a tag is what it is good at. `styleWithCSS` is off, so that it writes tags.

What it writes for "not bold" is not kept. HTML has no tag for it, each browser writes a style attribute (Firefox writes nothing for italic), and cleaning dropped it, so the change was no change. Lahe asks first which way the button goes, off what the words look like. A style the engine added becomes `<not-bold>` or `<not-italic>`; one that was there before is the page's and stays. If the words still look bold and there was nothing to convert, the page's style sheet does it, and the selection is wrapped.

Bold on a whole passage marked not bold takes the mark off, so bold, not bold, bold leaves no change. On half of one, the engine puts the emphasis inside the mark, which reads right both ways.

WebKit sends `beforeinput` and `input` for a command a script runs. `open-edit.ts` ignores those while its own command runs, and stops ignoring them even when the command fails: a flag left standing once made every later key unsaved, or one press would be two steps.

An editable block has spelling correction and the like turned off: the platform must not change a word and have it recorded as the reviewer's. The attributes the page had are put back at the end.

## `editing.ts`, `open-edit.ts`, `run-edit.ts`, `cell-edit.ts`: the open edit

At most one edit is open. There are two kinds. An edit of a block that can be followed by new blocks (`run-edit.ts`), and one of a single block that cannot: a table cell, a term, a caption, or a record from before new blocks could be written (`cell-edit.ts`). `open-edit.ts` holds what both do with a key, a paste, a drop, a composition and a format, and asks an `EditKind` for the rest. Both give the same `OpenEditing`. Only `openOn` in `editing.ts` knows which kind it opens; the bar, the frame, the placeholder and `state()` ask the open edit what to show.

*One ending.* `end` closes the edit before anything else happens, so nothing it causes ends it again. Then: read the blocks and save; take the edit's attributes off; take empty new blocks off; hide what is drawn; lift protection, which runs replay's commit pass on the saved record. Lifted earlier, that pass would read a draft and skip it. When the save is refused and the ending can wait, the edit is open again as it was.

*An error in one place must not leave the edit half alive.* A page can patch a DOM method, a card may fail to draw, a store may throw. Each step of opening and ending an edit therefore runs through `attempt`: its error is thrown a moment later, where the console and an error reporter see it, and the next step runs. It once was that a listener's error at the commit left the page editable, the bar on the screen and nothing listening. An end whose saving failed counts as refused, so the edit stays open and its words stay in it. What a write leaves half done, protection puts back, since its snapshot is taken after a write and not before.

*The host* is the element that was made editable, not the one the rule would pick now. A page can put a block beside the open one, and the rule then answers with another parent. Protection once asked the rule, took no snapshot of Lahe's own writes, and undid each Enter.

*An edit that moves to another element takes its attributes along.* The page can build the block again in another place, or from its own live markup with `contenteditable` in it. The old host once stayed editable after the edit, or the new one was given Lahe's own attributes back at the end as if they were the page's. `makeEditable` is told which host the edit came from: that one is put back at once, and a value that is Lahe's own is not taken for the page's.

*Words held in memory* (`waiting`): an ending that cannot wait closes the edit even when storage refused its words. No edit is open then, so `isBusy` in `index.js` asks for them too, or Lahe's own reload would lose them. They are tried again at the next key, the next save that lands, and `bind`.

*A window that lost the review* writes its open edit as a draft and drops it (see saving, above).

*A blank notes page* opens ready to type once, a task after `bind` (`empty-page.ts`). A page that is only still loading has no content block either, so nothing but a notes review does this.

## `page-events.ts`, `edit-gestures.ts`, `gap-press.ts`, `page-caret.ts`

A press on the rail ends the edit too; one left open there stayed a draft that no agent saw. A press on a scrollbar does not: a drag of it sends a press and no click. The bar is told apart by its place on the screen, since a closed root hides the node. Both `pointerdown` and `mousedown` are heard, because not every engine and test sends both; ending is once, so the pair costs nothing. In a gap the pair is one press, and its click is taken too, or it would end the edit it has just opened. There is no blur listener on the block, and the window's own blur is told from one that only passed through it.

*Tab* goes to the bar's first control that can be used: Bold, where the menu is off or not there. Escape or Shift-Tab comes back to the text with its caret.

*A key when nothing has focus.* After a comment on the open edit was sent, focus is on the page's body while the frame still says "Editing". The next key, unless Cmd or Ctrl is down, first puts focus and caret back (`takeFocusBack`). The caret goes behind the words that were selected and does not select them again: the first letter would replace the very words the comment is about.

*The last caret* is noted when it moves and at each key. Chromium tells of a moved caret once a frame, so after fast typing the news comes when the comment box already has the focus. Chromium and WebKit then name the place of Lahe's host in the page as the caret, which is no place to go back to and is not noted. The open edit keeps its own last caret: an undo from the rail moves the page's, and the bar would lose the block it is about.

## What is drawn: `edit-frame.ts`, `bar-place.ts`, `page-room.ts`

Nothing is drawn on the page. The frame, the bar, the menu, "+ Write here", the placeholder and the screen reader line are in the closed surface. The page gets the editing attributes and one style rule for room.

The bar once stood over whatever was above the frame, which is the sentence a writer reads back while continuing it. It stands in the page's own gap above the frame, pinned by its bottom edge so that a height read as zero on the first frame cannot make it jump, or below. Below, when there is space, it leaves the first line of it to "+ Write here". It never covers the caret's line: a frame that runs past the window pins the bar to the window's bottom, which is where the line goes after Enter.

While an edit is open the page has blank room below it, 45% of the window, or the last line could not be scrolled above the bar. The room is a style rule and not a node, or replay would see a page change. After the edit it shrinks to what the scroll place still needs, or the page would jump under a writer at its end.

**One look a frame.** `edit-frame.ts` reads the box of the first and last framed block once a frame, and the surface host's inline style, where the rail says how wide it is. It places everything again when one of them changed, or when `changed()` was called: a key, a caret move, a write, a scroll, a resize. A picture that loads or a section that opens above the block moves it, so no event is needed for those. A scroll that reveals the caret waits for that placing, so the change is laid out and the bar is measured with the words it now has. The blocks between the first and the last are measured only when the list or the ends' sides change, or when they do not stand one under the other.

A block the page took away for good hides the frame and leaves the edit open; the end commits what was typed.

## `gap-finder.ts`, `write-here-line.ts`: "+ Write here"

A hover asks what is under the pointer and never reads the page. It once read every block on each mouse move: 2,800 markups a frame on a large page. From the pointer it looks upward, 6 px at a time, at the pointer's column and at 20 and 40 px to each side. The first block that is a leaf (the outermost list counts as one) is the block above; `leavesAfter` gives the one after it; the pointer is in their gap or it is not. It stops at a block straight above, unless the pointer is only in that block's top edge, which is the slack of the gap before it.

It differs from a walk of every block in places a hit test cannot see: beside the outer edge of a column or a table cell, and when the block above the gap is scrolled off the top of the window. There no line is offered. A pointer far out in a margin looks all the way to the top of the window, a few hundred hit tests, about 10 ms on 10,000 elements.

On that climb each block is asked about twice: as itself, and as the one after the block above it. Whether a leaf holds words is read from its markup, so one call of `gapAt` remembers each leaf's answer (`leavesAfter` takes the map). The map is dropped when the call returns, because the page changes between two moves. Without it one move read 14 blocks' markup in WebKit, where `large_review.spec.js` allows 10.

A press in the gap that misses the line starts writing all the same: a near miss once ended the edit and the typing went nowhere. The line is fixed to the window, so while it shows it looks each frame whether its block moved.

## `edit-bar.ts`, `type-menu.ts`, `writing-aids.ts`, `edit-styles.ts`, `edit-drawing.ts`

`edit-drawing.ts` makes the five drawn parts and takes them away together. A page can throw Lahe's host out; `boot/surface-keeper.ts` puts the same one back, with all five in it. The frame still asks for the root each time it places, and the bar, the placeholder and the screen reader line go where it goes, so none is left behind in a root that is off the page. The placeholder also stays on its block when the page scrolls.

A press on the bar is canceled, so the caret stays in the block and bold applies to it. Where focus does move to the menu button, the caret is kept first (`keepCaret`) and given back (`backToText`). The bar is shown as one `BarState`, so no control keeps what an earlier edit left on it.

The placeholder is drawn over an empty new block. The screen reader line is cleared before it is set, so the same words twice are heard twice.

The page picks light or dark, not the system: the surface host carries the page's scheme. A dark system over a light page once put a black bar on a white document. Only the accent is a token so far.
