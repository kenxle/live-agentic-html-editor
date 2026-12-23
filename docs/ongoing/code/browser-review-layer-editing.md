---
read-when: Changing a file in src/browser/review-layer/editing/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/editing/`: the review layer's editing code

This folder holds the review layer's editing code: what an edit stores, when, and how it is taken back. The page side, meaning the listeners, Enter, the bar and the frame, is still `src/layer/editing.js`, which calls these modules as `LAHE.editRules`. It moves here in the later parts of slice B11 of the [TypeScript migration](../../features/20261112.01_typescript_migration/parts/target_layout.md).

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

## `record-finder.ts`: which record, and where

An edit's reference holds the words from before the edit. The page now shows the words after it. Searching for the first alone found nothing, and undo refused nearly every rewording since at least v0.3.0. The undo specs passed because their edits left the old text whole. So a record is searched for as replay does it, by every text it is known by, and an edit with new blocks by its anchor's words alone.

The element this page remembers is asked first. It is right where a search cannot be: several blocks with the same words, or a block emptied of them. Replay keeps its own memory of places. The two are not joined: replay's is filled only by a pass, and an open edit must not be in it.

## `take-back.ts`: undo, deletions, late answers

Undo asks nobody. What it leaves depends on whether the agent has acted: if not, the record goes; if so, the agent must be asked to take the words out, or the next rebuild brings them back. The answer can come after the undo, even after a reload. A block of the page that carries the words of a run's later block is not the reviewer's and stays.

*The record first, then the page.* A refused save once left the page changed and the record as it was. The take-back's reference is therefore made while the page still shows the words to be taken out. That is what the source holds, so the take-back names the tag the source has.

Markup from a record is cleaned before it goes into the page. A record can come from the helper or another address, and its markup once ran code.

Undoing a deletion shows the block with the words from before its record, not with what was typed into it before Delete: no record holds those any more.
