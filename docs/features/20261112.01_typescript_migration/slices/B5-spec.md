---
read-when: Building or reviewing slice B5 of the TypeScript migration.
---

# B5 spec: protection and replay, rebuilt as thirty-two modules

This slice converts two files. `src/layer/protect.js` keeps the block the reviewer is typing in from being changed by the page. `src/layer/replay.js` puts waiting edits back after a page redraws, says when a comment's passage is lost, and shows a conflict when the page and the reviewer disagree. It is a rebuild to the behavior below, test first, not a translation. Statements are numbered G1 to G31 (protection), N1 to N9 (changes in `anchoring/`) and R1 to R78 (replay).

**The rule everything serves.** The reviewer's own words survive a redraw, or the reviewer is told. Replay writes only where it is certain, only what is missing, and never into the block being edited. When it cannot be sure it writes nothing and says so. No comparison, sentence or order in R20 to R70 may change, except where section 7 says so.

The slice is two pull requests, **B5a** (protection and the shared reading) and **B5b** (replay). Section 11 has the cut.

Sources read: `CLAUDE.md`; the plan; the progress page; the B4 spec with its section 13; `B3.md`; `docs/ongoing/code/README.md` and the `browser-review-layer` docs for the root, `anchoring`, `editing` and `review`; `PERFORMANCE.md`; `FREE_WRITING.md`; `BRAND.md`; `docs/diagrams/replay_branches.md`, `protected_region.md`, `merge_on_load.md`, `item_lifecycle.md`; both old files whole; every caller of every export; the unit suites and browser specs named below. Read in part only: the architecture, `target_layout.md` (its browser table), the B3 and C5 specs, `FINGERPRINTING.md`.

What was run, all in Node, nothing in a browser: a script that finds the readers of every export; counts of real passes of the old files on a simulated page of 10,001 elements; throwaway versions of N1 to N8, compared with today's code on random pages; a type check of section 5. No test suite, gate, browser or helper was started. "Counted" below means one of those runs. Everything else comes from reading the code. Line numbers are from `daa127f3`.

## 1. Scope

| Old file | Lines | Registers as |
| --- | --- | --- |
| `src/layer/protect.js` | 1,199 | `protect` |
| `src/layer/replay.js` | 4,356 | `replay` |

### New modules

Under `src/browser/review-layer/protection/` (B5a):

| Module | One job | Registered |
| --- | --- | --- |
| `protect.ts` | The one open edit: marking it, releasing it, putting it back | yes, `protect`, first |
| `page-guard.ts` | The listeners that notice typing, a moved caret and a page change | yes |
| `morph-frameworks.ts` | The page frameworks Lahe knows, and their attributes and events | yes |
| `region-key.ts` | A name that finds a block again after it was rebuilt | yes |
| `caret-offset.ts` | The caret as a number of characters, and back | no |
| `block-snapshot.ts` | A copy of one block being edited, and putting it back | no |
| `run-snapshot.ts` | A copy of an edit that spans several blocks, and rebuilding it | no |

Under `src/browser/review-layer/review/` (B5b):

| Module | One job | Registered |
| --- | --- | --- |
| `replay.ts` | One pass: when it runs, over what, and what it answers | yes, `replay`, first |
| `replay-context.ts` | What a pass is given, its facts, its counters, the shape of its answers | yes |
| `settling.ts` | Whether the page is still drawing itself | yes |
| `mutation-gate.ts` | Which page changes wait for quiet | yes |
| `record-compare.ts` | The four-way compare | yes |
| `split-region.ts` | An edit whose paragraphs the page holds as separate blocks | yes |
| `conflicts.ts` | Which records are in conflict, and flagging one | yes |
| `conflict-answer.ts` | What Keep mine and Take the page's do | yes |
| `apply-record.ts` | Everything that happens to one record in a pass | yes |
| `page-check.ts` | Whether a handled edit's id is missing from the page | yes |
| `pass-schedule.ts` | One waiting pass, on a frame or a timer, with a rest between passes | no |
| `page-changes.ts` | Whether the page has changed since a moment | no |
| `split-pieces.ts` | A several-paragraph edit as pieces of text | no |
| `bindings.ts` | Where each record was last found | no |
| `record-place.ts` | The certain place of a record, or a refusal | no |
| `lost-state.ts` | Stamping a record lost, and taking the stamp off | no |
| `probable-place.ts` | The best guess for a lost record, and remembering it | no |
| `page-write.ts` | Every write of the reviewer's words to the page | no |
| `conflict-card.ts` | The two versions and two buttons shown on a card | no |
| `run-view.ts` | Facts about an edit that added blocks | no |
| `apply-run.ts` | An edit that added blocks: its anchor | no |
| `place-run.ts` | The same edit: its new blocks | no |
| `run-conflict.ts` | Holding such an edit, and taking the page's version of it | no |
| `leaf-index.ts` | Whether some words are already elsewhere on the page | no |
| `choice-paint.ts` | A decision group's pressed button and state | no |

A "run" below is an edit with new blocks: the reviewer pressed Enter and wrote more. Its first block is the "anchor".

### Other files

| File | Change | Part |
| --- | --- | --- |
| `domain/block-text.ts` | one export, `rawTextOf` (N4) | a |
| `anchoring/page-reading.ts`, `reading-session.ts` | the reading keeps what a write did not touch (N1 to N6) | a |
| `anchoring/likeness.ts` | nothing, if its memory is keyed on the reading object (N6); check it | a |
| `anchoring/blocks.ts` | the run walk stops when it has enough leaves (N7, N8) | a |
| `src/layer/replay.js` | subscribes to `protect.onRelease` at load, until B5b replaces the file | a |
| `src/layer/index.js` | the settled timer becomes `replay.onSettled` (R18) | b |
| `src/shared/manifest.js`, the bridge test, the two old paths as forwarders | as every slice | a, b |
| `test/browser/support/protect_page.js` 183 | stops returning `frameworks`, which nothing reads | a |

## 2. Behavior

"Today" gives the old line where the rule lives. A statement marked **new** is a deliberate difference, listed in section 7.

### Protection: the open edit (`protect.ts`)

- **G1. One at a time.** At most one edit is protected. `mark(element, options)` on another element first releases the one that was open, with its commit pass (324). Marking the same element again keeps protection and forgets what the page had tried to say.
- **G2. What marking does.** It finds or makes the region key (G9), writes `data-lahe-protected` (the name is `PROTECTED_ATTR` in `contract/markers.ts`), writes every framework's skip attribute, counts `marked`, and takes a snapshot. The skip attributes and the snapshot are each left out when their layer is off (G26).
- **G3. Two kinds of edit.** With a `blocks` function the edit is a run, and `blocks()` is asked each time, so a block added after the mark is protected at once. Without one it is a single block. Single blocks are still reached: `editing.js` `openLegacy` uses them for old records, list items, table cells, `dt`, `dd` and `figcaption`.
- **G4. What is protected.** `isProtected(el)`: the anchor itself; for a single block, anything inside it; for a run, any run block and anything inside one. The page's `main` or `body`, when it is the container of a run, does not protect its other children.
- **G5. What a veto covers.** `touches(el)` is G4 plus any element that contains the open edit. Only the veto uses it. `veto(el, event)` counts and cancels the event when `touches(el)`.
- **G6. Release.** `release(el)` answers false and does nothing when nothing is open or `el` is another element. Otherwise it takes off the marker and the skip attributes, drops the snapshot, and hands every release listener `{ item, element, pageSaid }`. `pageSaid` is what the page last tried to put in the block (G15), or null. A minted region key stays on the element, as today.
- **G7. The hand-over is never dropped. New.** With no write open, listeners run now, inside `release`. While Lahe is writing, they wait until the write has closed. Today one microtask is waited, and a release from inside a `write` call then runs its pass before the write closes: the pass is refused and `pageSaid` is lost, so a clash the agent caused is never shown. No product call does this today; found by reading 1145 to 1155 against `write-epoch.ts`. Wait by queueing again while `isWriting()`.
- **G8. No listener is an error.** `release` with no listener throws, naming `replay`, after protection has been lifted. Today it throws when `LAHE.replay` is missing. A silent miss would lose the commit pass.
- **G9. The region key.** The first of `data-review-region`, `data-region` and `id` with a value that has no `"` in it. Otherwise `data-lahe-region="r<n>-<ms>"` is written and used. Its selector is `[name="value"]`.
- **G10. `rebindTo(el)`** moves the marker and skip attributes to the element a tag change made. False when nothing is open or nothing is given. The old element loses only the marker, as today.

### Protection: noticing and putting back

- **G11. When a snapshot is taken.** On `mark`; when a caller asks (`snapshot()`); and on `input` and `keyup` inside the open edit (for a run, inside its host). Never while a restore is writing.
- **G12. A single block's snapshot** is its markup, text, caret, and those of `contenteditable`, `spellcheck`, `autocorrect`, `autocapitalize`, `tabindex` and `role` it carries.
- **G13. A run's snapshot** is, for each block, the tag, markup and text, and one caret as block number and offset for each end.
- **G14. Damaged or not.** A single block is whole when it is connected and its text is the same. A run is whole when it has the same number of blocks, each connected, with the same text, tag and markup. A whole edit is never written to. If the live caret is inside it, the snapshot takes the live caret.
- **G15. What the page tried to say.** Before a damaged block is put back, its text and markup are kept as `pageSaid`, the newest one winning. Only when it is the same element: a rebuilt element is not a change to this block. For a run only the anchor is kept, never for a container, and only when its text or markup differs.
- **G16. A single block put back.** Find it: the given element, or by its region key. Write its markup and surface attributes, move protection to it if it is a rebuilt element, focus it, and place the caret. All in one `write("protect_restore")`. A whole block whose caret has gone elsewhere is also put back this way, as today: that is what returns the caret after a redraw took the selection. A whole block that never had a caret is left alone.
- **G17. A run put back: finding the anchor.** The same element if connected; then the region key; then the caller's `refind`. For a container: the same element, else the page's only `main`, else `body`. Not found: count `restoreFailures`, write nothing, keep the snapshot. The next change tries again.
- **G18. A run put back: writing.** In one `write("protect_restore_run")`: remove the surviving run blocks other than the anchor; give the anchor back its tag; write its markup only when it differs, cleaned with whitespace kept; build each other block after it in order, or from the container's start point.
- **G19. A block that will not build** (empty, or refused by the block rules) is made as its own tag, or `p`, with the cleaned markup.
- **G20. Tell the editor, then the caret.** After the write, `onRestore(anchor)` runs. During that call only, `protectedBlocks()` gives the anchor and the rebuilt blocks; `editing.js` 2770 needs it. Then focus the host without scrolling, place the caret, and take a new snapshot.
- **G21. Counting.** `restores` when the caret was placed or none was owed, `restoreFailures` otherwise.
- **G22. The caret in an empty run block** goes to its start. If a selection ran over two blocks, the caret is put at its start.
- **G23. A restore never reads its own writes as damage.** Changes seen while restoring are ignored, and those left over at the end are taken and dropped.
- **G24. If a restore throws**, the restoring flag is lifted, the edit stays open and marked, the snapshot stays, and the next change tries again. Nothing the reviewer typed is only on the page: `editing.js` keeps the draft.

### Protection: the listeners (`page-guard.ts`)

- **G25. `install`** adds, on the document and in the capture phase: every framework's before-morph event, `input`, `keyup`, `selectionchange`; and one `MutationObserver` on the root element for child lists and text. A second `install` removes the first. `uninstall` removes all. No document is an error.
- **G26. Layers** can be chosen (`cooperative_skip`, `veto`, `snapshot_restore`); the default is all three, and an unknown name is an error. Only `protection_layers.spec.js` chooses, to prove each layer alone.
- **G27. Typing reads one block. New.** At `input` and `keyup` the observer's waiting changes are taken. Only blocks that hold one of them, or that the snapshot has no entry for, are read again; then the caret. A change is put to its block by walking up from its target. Without an observer every block is read.
- **G28. A page change reads what it touched. New.** For a batch of changes, check that the blocks are the same elements, in the same order, connected. Then read only the blocks a change landed in. If all are whole, keep the caret as in G14; else put the edit back.
- **G29. A moved caret reads no text. New.** At `selectionchange`, waiting changes are handled as G28. If there are none, and the blocks are still the same connected elements, only the caret is read.
- **G30. An explicit `snapshot()`** reads every block. Editing's commands (bold, a block type, undo) use it, once per command.
- **G31. A batch asks once.** `openEditTest()` gives a test for "inside the open edit" that asks `blocks()` once and walks up from the node. The mutation gate uses it for a whole batch.

### Changes in `anchoring/` (B5a)

A pass finds one record, writes it, and finds the next, all inside one page reading. Today any write throws the whole reading away.

- **N1. `renew(changes)`** gives a reading that is right for the page as it now is. Every answer it gives equals the answer of a fresh `readPage` of the same scope. This is the whole contract, and N9 tests it.
- **N2. An attribute change that counts** (`counts` in `reading-session.ts`) gives null, and the whole page is read again. Replay's own attribute writes are Lahe's own names, which do not count, except a swapped tag, which is a child-list change.
- **N3. A child-list change at `t`** forgets `t`'s children, inner list and sibling places. If an element came or went, forget the element list and the tag index. Forget the stamp, author and choice indexes only if an element that came or went carries, or holds, `data-lahe-id`, `data-review-region` or `data-choice`.
- **N4. Words are put together from parts.** An element's words are its own loose text and its block children's words, in order, blanks left out, joined by one space. Loose text is `normalizeText(normalizeText(rawTextOf(...)))`: twice, because today's two cleans differ for an accent that follows a removed zero-width character. A `br` and a dropped tag have no words. A skipped block child is left out and does not split the loose text around it. So the first reading reads each node once, not once per container around it.
- **N5. For `t` and every ancestor up to the scope**, forget the words, the joined line and both signatures. Forget `t`'s own list of parts, and an ancestor's only when the child on the way down to `t` is not a block. Make the headings memory again after any change.
- **N6. A renewed reading is a new object** that shares the kept caches. `likeness.ts` keeps its looks in a `WeakMap` by reading, so new object means new looks. `current()` puts the new one on the session.
- **N7. The run walk stops early.** `matchRun` and `runClash` look at no more than `blocks.length + RUN_WALK_SLACK` leaves after the start, but `runWalk` reads every leaf from there to the end of the page. It takes `leavesAfter(body, start, blocks.length + RUN_WALK_SLACK)` instead. Same answers.
- **N8. `leavesAfter(root, from, limit)`** gives the first `limit` leaves of `leafWalk(root, from)`: walk up out of any leaf, tool node or file title the point is inside, then forward. A point outside `root` gives none. A point with no parent gives the first `limit` of the whole root, as `leafWalk` does; that one case was not in the comparison.
- **N9. Proof.** The builder's unit tests keep both comparisons, smaller: N1 on 40 random pages with 15 changes each, N8 on 100 pages, using `support/random-page.ts`. `support/fake-page.ts` must report `target`, `addedNodes` and `removedNodes` on each change. Each has a case that breaks one rule and expects a difference. Results of the throwaway versions are in section 9.

### Replay: when a pass runs (`replay.ts`, `pass-schedule.ts`)

- **R1. Reasons** are the eight in `REASON`. Any other throws in `schedule`.
- **R2. While Lahe is writing**, `schedule` remembers that a pass is owed (`noteExternalMutation`) and answers false. The owed pass runs as a `mutation` pass: a microtask after the end of a pass, or when a write closes with one owed (448 to 473).
- **R3. `boot` and `remount` open the settling window**, even when R2 refuses the pass. **New:** today a refused one does not.
- **R4. `{ immediate: true }`** runs the pass now. It also takes the place of a waiting one. **New:** today the waiting pass runs again a frame later on the same page.
- **R5. Otherwise one pass waits**, on an animation frame raced with a 50 ms timer; whichever comes first cancels the other. A second request while one waits is folded into it, and the first reason is the one reported.
- **R6. Rest between page-change passes. New.** A `mutation` pass starts no sooner than `min(4 x the last pass's length, 2,000 ms)` after the last pass ended. Nothing is dropped: the waiting pass runs when the rest is over. Any other reason ignores the rest, and shortens the wait of a pass that is resting. A page that changes on every frame, or a slow machine, then spends at most about a fifth of its time in replay.
- **R7. A commit pass** comes from `protect.onRelease`, which `replay.ts` subscribes to when it loads. It is immediate and carries the released edit. `editing.js` writes the record before it releases, so the pass sees the new words.
- **R8. A remount pass** comes from `inject.js`, and from protection never.

### Replay: the mutation gate (`mutation-gate.ts`)

- **R9. An inert batch** is one where every change is inside a skipped tag (`SKIP_TAGS`: a drawing, a script, a style) or inside the open edit. Tags are looked for by walking up from the target, on a detached node too. An empty batch is not inert.
- **R10. A batch that is not inert** asks for a pass now, even in the middle of a burst, and reports the change to `settling` (R16).
- **R11. An inert batch** arms one quiet pass, 250 ms after the last inert batch and no later than 2,000 ms after the first. Then R6 applies.
- **R12. Any pass cancels** the quiet one, since it read the page after those changes. Teardown cancels it too. Timer functions are looked up when the gate arms: a test page swaps them.

### Replay: settling (`settling.ts`)

- **R13. While the page is settling**, a record that cannot be found is not called lost (R33). It is owed a check.
- **R14. The window ends 2,000 ms after the first pass that follows a load or a remount. New:** today it is 2,000 ms after the request, so on a slow machine it can end before the page was read once.
- **R15. `noteSettling(ms)`** only ever makes the window longer, except that 0 or less closes it now. Two specs and the outcome suite use it.
- **R16. A page still drawing keeps the window open. New.** A real change (R10) while it is open moves its end to at least 500 ms later, but never past 10,000 ms after the pass of R14.
- **R17. When it ends**, if a check is owed, one immediate `settle` pass runs.
- **R18. Then `onSettled` listeners run**, once each. `index.js` 2166 to 2176 uses it in place of its own timer of `SETTLE_MS + 100`: repaint, page check, paint what changed. If no window is open when it subscribes, it waits for the next one to end. `index.js` still drops the call after a teardown. `SETTLE_MS` stays exported: `index.js` 422 uses it to steady the reading position.
- **R19. The timers do not keep a Node process alive.**

### Replay: one pass

- **R20. One reading for all of it.** Finding, comparing, guessing and painting choices happen inside one `withPageReading(root)`. **New:** choices are painted outside it today, each group reading the page again. `paintChoices()` on its own opens one too.
- **R21. Facts are worked out once per pass**: the items, items by id, the ids taken back by a later undo, and which later record owns a shared block. Today a run record works the last two out again from the whole list. `index.js` gives the items as a function; it is asked once per pass.
- **R22. In order.** Each record is found, compared and written before the next is found. So one record's write is seen by the next, as today.
- **R23. Guesses come last. New order, same answers.** A lost comment is pointed at its best place after every record has been written, because a guess never writes and a write changes what the page says. Results stay in item order.
- **R24. One bad record does not stop the others. New.** Today an error in one record (a full browser store in `persist`, a page that throws) ends the pass: later edits stay off the page, and nothing is reported after it. Now the record's result says it failed, `counters.recordsFailed` goes up, the rest of the pass runs, and the first error is thrown again from a microtask, so the console still shows it.
- **R25. After the records**: paint choices; keep the summary for `lastPass()`; let go of memory (R26); call `onPass(summary)`, ignoring its errors; run an owed pass (R2).
- **R26. Letting go.** A record the review no longer holds (`hasItem` is not true) loses its binding, its guess, its remembered loss and its conflict. A detached element is let go when its record can be found again by its words (not lost, has a probe, not an element pick). An element pick keeps it: it has nothing else.
- **R27. What the pass says to the rail** is only what changed. **New:** today a standing conflict sets the same badge twice and rewrites its node on every pass, and a standing guess repaints its card. Ask `cardBadges(id)` first; clear only a code that stands; set one only if its code or message differs. Fill a conflict's node only when what it shows changed. A rail without `cardBadges` gets the calls it gets today.

### Replay: one record (`apply-record.ts`)

In this order. The first that fits ends it.

- **R28. Not outstanding** (`isOutstanding`): nothing.
- **R29. Not replayable** (`isReplayable`: only `ready`, and not a tool round): nothing is written. A `not_handled` record also loses a standing conflict, of either kind, with `onResolved`, and a lost stamp, saved. The page then shows the file and the reviewer's words stay on the card.
- **R30. A decision**: find its group by name. Found: bind it, clear a lost stamp, write nothing. Not found: lost (R33).
- **R31. A record with run fields** goes to `apply-run.ts` (R50).
- **R32. Finding the place** (`record-place.ts`):
  1. The element of the commit, when this pass carries this record's commit.
  2. If the reviewer has this record open: count it as protected and stop. When the open edit names no record, the test is whether this record's bound element is protected.
  3. No reference: stop, nothing said.
  4. Resolve the saved reference once for each text the record is known by, until one binds: its after, `after`, its before, `before`, every earlier after, every accepted page text, the saved probe. Markup is read as text; blanks and repeats are left out. With none, resolve the reference as it is. If all fail, an ambiguous answer is kept over a missing one.
  5. A delete whose words are nowhere on the page (the engine says `NO_TEXT_MATCH`) is done: clear any lost stamp and conflict.
  6. The element it was last found at, if still connected.
  7. For a comment or note only: the one element with its id, when the engine refused because its words moved, unless that is a whole section compared with the quote (`refusesWholeElement`). Paint it as certain if it has no mark.
  8. Otherwise lost.
- **R33. Lost** (`lost-state.ts`). While settling: say nothing, owe a check, count `regionsLostDeferred`. Otherwise, if the record already carries the same code and reason, do nothing more. If not: a new region object with `lost: { code, reason, at }`, saved; clear the other anchor badges; set the badge. The words of `lostReason` (2494 to 2517) do not change. The agent reads them.
- **R34. A lost comment or note is also pointed at its best guess** (R46). An edit, a delete, a formatting change and a decision never are.
- **R35. A split edit** (R41) may move the place to the block that holds its first paragraph.
- **R36. Found**: bind the element, end any guess, then, if the element is inside the open edit, count it as protected and stop. Otherwise clear any lost stamp, saved.
- **R37. A comment or note** stops here: nothing to write.
- **R38. The commit check.** When the pass carries this record's commit, a displaced conflict on it ends. If the page had tried to put other words in the block (`pageSaid`), those words are compared as in R40. Fourth branch: a **displaced** conflict (R45), and nothing is written.
- **R39. Read the page's version**: the block's text with its breaks (`blockTextFromNode`), or its markup for a formatting change; its markup for R40's emphasis check; the following blocks for a split.
- **R40. The compare** (`record-compare.ts`), by `equalsInMode`:

  | In this order | Answer |
  | --- | --- |
  | delete, block gone | already applied |
  | delete, page says the before, or an accepted text | reapply |
  | delete, anything else | content changed |
  | page says the after, and emphasis from it is missing | reapply |
  | page says the after | already applied |
  | the after is split over this block and the next ones | already applied |
  | page says the before | reapply |
  | page says an earlier after | earlier revision |
  | page says an accepted text | reapply |
  | same words as the after, other line breaks | already applied |
  | same words as the before, other line breaks, and no more pieces than the before | reapply |
  | anything else | content changed |

  Line breaks decide nothing when before and after differ only in breaks. Emphasis is missing when a bold or italic run of the after is not covered on the page, or a "not bold" or "not italic" run is; only when the after's markup says what its text says. A compare with no page text throws, except for a delete.
- **R41. Split edits** (`split-pieces.ts`, `split-region.ts`). Only for an edit whose after has a line break and more than one non-blank piece. Pieces are spelled by whole blocks in order; a block may hold several. Typography (quotes, dashes) is read past only for a split, and only when before and after do not differ by typography alone. The run of blocks is looked for at the element, and inside it only when the compare says content changed; it must start in exactly one place. A text node with words between blocks ends the run; a tool node is passed over.
- **R42. Already applied**: count `regionsSkippedEqual`, clear an ordinary conflict, write nothing.
- **R43. Reapply and earlier revision write**, in one `write("replay")`, and clear an ordinary conflict. But first, if the block after this one already says the edit's second piece, only the first piece is written (its own markup when it splits into the same pieces, inline only). If this block already says the first piece, writing would double the reviewer's words: nothing is written, count `regionsRefusedDuplicate`, and it is a conflict. An earlier revision also sets the notice `EARLIER_REVISION_MESSAGE`.
- **R44. What is written** (`page-write.ts`): a delete removes the element; a formatting change writes `after_html`; an edit writes `after_html` when it says what `after` says, otherwise the text with `br` for each line break.
- **R45. Content changed is a conflict**, and nothing is written. An ordinary conflict ends by itself when a later pass finds R42 or R43. A **displaced** one does not: the page already holds the reviewer's words, so every later pass would call it applied. Only an answer, a new commit, or R29 ends it.

### Replay: guesses (`probable-place.ts`)

- **R46. The guess** is B4's `bestGuess`. The card's notice is `probable: ` and the reason, as in B4's P2. The passage wears the `PROBABLE` mark. The record stays lost and the guess is saved nowhere.
- **R47. A whole section gets no wash, and the card says so. New.** When `refusesWholeElement(element, quote)`, with the quote from the item in hand, nothing is painted, any mark for the id is cleared, and the notice is `probable: somewhere in this section, words changed`. Clicking the card still scrolls there. Today `quoteFor` (2223) reads `ctx.items` only when it is a list; `index.js` passes a function, so the quote is always null and the whole section is washed.
- **R48. The same page gives the same guess. New.** The last guess of each lost record is kept with the page-change count and the saved reference it was made from. While both are the same, and the guessed element is connected, it stands: nothing is asked, painted or said. Finding the place for certain (R32) is still tried on every pass.
- **R49. What counts as a page change** (`page-changes.ts`): an observer on the root for child lists, text and attributes, opened when the first record is lost and closed at teardown. Lahe's own attributes do not count, except `data-lahe-id` and `data-lahe-tool`. Changes inside the open edit do not count; a release does. No guess is a write: `writeRegion` takes only a `CertainPlace`, and it also throws if its element is the record's standing guess.

### Replay: an edit with new blocks (`apply-run.ts`, `place-run.ts`)

- **R50. Taken back** by a later undo: nothing. Then the open edit check, as R32.2.
- **R51. Its anchor is compared on its own terms** (`runAnchorView`): only the anchor's after, and each earlier revision's anchor, never the whole sitting. For a take-back, the before with the removed blocks cut off its end.
- **R52. Finding the anchor.** For the start of a container: `body` when the record says so; else the root if it is a `main`; else the only `main`; with no `main`, `body`, unless the record's tag was `main`. Several give none. Otherwise resolve with `placement` and the tag the anchor was changed to; for an undo, the tag of the edit it undoes. Then the last bound element. Then a guess, only when the anchor itself was changed and the engine did not say ambiguous: the guess's own block; never `main`, `body`, a tool node, an empty block or a detached one. None: lost.
- **R53. A tag change** applies to the nearest swappable block with the same words. None: the tag is left alone.
- **R54. Then** bind, open edit check, clear lost, as R36. If any block's tag or markup is not one Lahe writes, write nothing.
- **R55. The anchor was not touched** by any revision: do not compare it. A commit check (R38) and the compare (R40) otherwise.
- **R56. Content changed, or the anchor is a guess: hold** (R64). A guessed anchor is never written.
- **R57. A clash in the new blocks** (`runClashFor`, with blocks a later record owns shown as that record left them): if the page's words there were accepted before, write the reviewer's blocks over them; if a later record owns the block, no clash; else hold (R65). A clash is looked for before the anchor is written.
- **R58. Write the anchor** when R55's answer is reapply or earlier revision, or when only its tag is wrong. The markup goes through `writeBlock`; if refused, through `cleanMarkup`.
- **R59. A take-back** removes each listed block that stands whole after the anchor, and nothing else.
- **R60. Each new block, in order:**

  | On the page after the anchor | What happens |
  | --- | --- |
  | a later record owns it | passed over |
  | whole | tag put back if wrong, with a note; its markup written again if emphasis is missing, it changed between list and text, or it shows an earlier revision of this block |
  | partly there, or split | left alone |
  | missing, but an earlier revision's block stands whole | that block is written over |
  | missing, but the next leaf has its words | taken as it |
  | missing, five words or more, and those words are elsewhere on the page | not added; a note says it is further down |
  | missing | inserted after the block before it, or at the start point |

- **R61. "Elsewhere on the page"** is asked of one list of leaves per pass, made the first time it is needed, and told of every write by `onPageWrite`. An entry is believed only if its element is still connected and still says those words. **New:** today the list is made again for each run record.
- **R62. "The next leaf"** is `leavesAfter(body, insertPointAfter(last), 1)`.
- **R63. The notes** (wrong tag; further down) are cleared at the start of each placing, the first only when no block this page load swapped is left. Their words (3703, 3814) do not change. By R27 a note that comes straight back is not cleared and set again.
- **R64. Holding a changed anchor** (3856): a conflict on the anchor, with the run note. The anchor is not written. The new blocks are still placed, unless they clash, so the reviewer's new text stays on the page.
- **R65. Holding a clash in a block** (3946): a conflict between the reviewer's blocks and that leaf. Nothing is written at all.

### Replay: conflicts (`conflicts.ts`, `conflict-card.ts`, `conflict-answer.ts`)

- **R66. Flagging** keeps `{ id, yours, theirs, displaced, at, run, blockClash, shown }`, counts `regionsConflicted` the first time, sets the `REPLAY_NEITHER_MATCHES` badge and attaches the node. The page hears of a new conflict through `onPass` and `conflictIds()`.
- **R67. The node** shows both versions in full, with the part between their common start and end marked, and two buttons. It is the same node for as long as the conflict stands, so focus and scroll stay. All the words and styles of 1706 to 1760 and 3148 to 3167 stay. For a run the second button says "Take the page's, keep my new text".
- **R68. Clearing** blanks the node, hides it and takes it off the card. A card that holds focus keeps the blank node, and the next pass takes it off.
- **R69. Keep mine** on a plain record: accept the page's text into the record and save it **before** writing, so that if the page stops there the next pass reads it as reapply. Then write as R43. If some paragraph still is not on the page, the conflict stands with `KEEP_MINE_PARTIAL_MESSAGE`. Otherwise clear lost, save, clear the conflict, `onResolved`. On a `not_handled` record: accept, save, `reopen(id)`, clear; nothing is written. No place on the page: refused with the reason, and the conflict stands.
- **R70. Take the page's** on a plain record: `editing.retire(id)`, and only if it says retired, clear and remove the card. Nothing is written. On a run's anchor: a new revision whose anchor is the page's, saved, and the new blocks placed. On a run's block: a new revision with the page's words in place of the clashing blocks. Keep mine on a run writes the anchor, or the blocks over the clashing leaf. Unknown choices are refused.

### Replay: choices, the page check, and asking where a record is

- **R71. Painting choices.** The newest record of each group decides. The group gets `data-lahe-choice-state`; the button with that answer gets `data-lahe-pressed`; any other element wearing either loses it. Only differences are written, in one `write`. A group not on the page is passed over. "Kept" is `isKept(item)`, or `acknowledged !== true` without one.
- **R72. The page check** (`page-check.ts`) is asked once per load. It names a record only when all of these hold: it is a hand edit, handled, not answered from a check before, not checked in the last 60 seconds, not taken back; its words (every new block's, or its after) are on the page; its id is not on the page; and the helper said the source can carry an id. No answer from the helper means no.
- **R73. `pageTextOf`** leaves out Lahe's own nodes. The page's text is normalized once per check, not once per record.
- **R74. `locate(id)`** for a card click: a decision's group; for a lost record its guess, or null; else the bound element if connected; else resolve as R32.4. It binds nothing.
- **R75. `bindElement`** remembers where a new record was made. The next pass must not drop it even if its item list is behind (R26 asks `hasItem`).

### If the layer stops part way

- **R76. Every write is safe to repeat.** After a reload each record is compared again: what was written reads as already applied, what was not reads as the before. A run stopped between two blocks finds the first ones whole and adds the rest. A tag swapped but not refilled is put right the same way.
- **R77. Records are saved before the page is written** whenever an answer changes them (R69, R70). A lost stamp is saved before its badge is shown.
- **R78. What is never written to the page**: a guess; a conflict; a record that is not `ready`; anything inside the open edit; a second copy of words that are already there; a block or tag outside the writable set. In memory only, and safe to lose: bindings, guesses, conflicts (found again by the next pass, except a displaced one, which today is also lost at a reload), the settling window, the quiet pass.

## 3. Callers

Found by a script over `src/`, `test/` and `scripts/`, comments left out, then each opened and read.

| Caller | What it passes | Change |
| --- | --- | --- |
| `index.js` 1647 | `protect.install({ document, onRestore: (el) => editing.rebind(el) })` | none |
| `index.js` 2328, 2329 | `replay.cancelQuietPass()`, `protect.uninstall()` | none. `cancelQuietPass` also stops the settling timer and the page-change observer |
| `index.js` 1910 | `protect.isProtected(el)`, up to 4,000 blocks after a reload | none |
| `index.js` 1685 | `replay.configure({ root: doc.body \|\| doc, items: () => items, cards: rail, protect, document, editing, reopen, onPass, isKept, onResolved, hasItem, persist })` | none. `items` is a function: R47's bug came from missing that |
| `index.js` 654, 2585 | `schedule(REPLY)`, `schedule(MANUAL)`, both `{ immediate: true }` | none |
| `index.js` 744, 2090, 2097, 2135 | `schedule(BOOT)` | none |
| `index.js` 1986 | `noteMutations(records)`, real `MutationRecord`s from an observer on `body` | none |
| `index.js` 422, 2175 | `SETTLE_MS` | 422 none; 2166 to 2176 becomes `onSettled` (R18) |
| `index.js` 761, 799, 824, 1463, 1478, 1797, 2563 | `paintChoices()` | none |
| `index.js` 1496, 1826 | `bindElement(id, element)`, `locate(id)` | none |
| `index.js` 1670, 2493, 2503 | `conflictIds()`, `lastPass()`; it reads `reason`, `wrote`, `conflicts`, `lost`, and of each result `item`, `branch`, `wrote`, `reason` | none |
| `index.js` 2212, 2217, 2221, 2228 | `pageTextOf(body)`; `pageCheckOptions(body, { stampCarriable })`, true, false or null; `pageCheckIds(items, text, options)`; `STAMP_LOST_NOTE` | none |
| `index.js` 2363 to 2407 | seven replay counters, the protection counters, read live | none: the objects stay the same objects |
| `inject.js` 76, 218, 380 | `protect.MORPH_EVENTS`; `schedule(REMOUNT) === true` | none |
| `editing.js` 1599 | `mark(anchorEl, { reason, item, blocks, host, refind, container, placement })` | none |
| `editing.js` 2709 | `mark(block, { reason, item })`, the single-block edit | none |
| `editing.js` 1200, 1637, 2074, 2433, 3718 | `snapshot()` | none |
| `editing.js` 2933 | `snapshot(session.block)` | none |
| `editing.js` 2770, 2010 | `protectedBlocks()` during `onRestore`; `rebindTo(nextEl)` | none |
| `editing.js` 3334 to 3610, 4142, 5930 | `release(el)`, 14 places, none inside a `write` | none |
| `editing.js` 5538 to 5542 | `schedule(reason)` from a microtask | none |
| `protect.js` 1147 | `replay.schedule(COMMIT, { immediate: true, commit })` | becomes `onRelease` (R7) |
| `replay.js` | `isProtected`, `protectedItemId` | direct imports |

Read by specs and fixtures only, so they stay on the registered object: `replay.context`, `conflictFor` (with `run`), `resolveConflict`, `EARLIER_REVISION_MESSAGE`, `KEEP_MINE_PARTIAL_MESSAGE`, `noteSettling`, `isSettling`, `QUIET_MAX_WAIT_MS`, `quietPassPending`, `runPass`, `applyRecord`, `boundIds`, `BRANCH`, `splitRegion`, `pageCheckReasonFor`; `protect.LAYER`, `regionKeyFor`, `displacedChange`, `protectedElement`, `touches`, `veto`, `resetCounters`, `SKIP_ATTRIBUTES`, `BEFORE_MORPH_EVENTS`, `PROTECTED_ATTRIBUTE`, `FRAMEWORKS`.

Removed, no reader: `protect.LAYERS`, `REGION_KEY_ATTRIBUTES`, `SURFACE_ATTRIBUTES`, `detect`, `restore`, `lastFailure`; `replay.CONFLICT_TITLE` and the four button and side labels, `REASONS`, `PASS_ORDER`, `BRANCHES`, `PROBABLE_NOTICE`, `probableElement`, `QUIET_MS`, `uniqueness`. Removed, read only by old unit tests that move to the module: `replay.formattingLost`, `compare`'s old four arguments, `isInertMutation`, `isInertBatch`, `createMutationGate`, `runAnchorView`, `runConflictLine`, `TAKE_THEIRS_RUN_LABEL`, `CHECK_REOPEN_COOLDOWN_MS`, `PAGE_CHECK_REASON`. Some of these names come back because their whole module registers; nothing may rely on it.

The four pass steps with hooks (`fold_replies`, `merge_store`, `retire_handled`, `update_rail`) were never given a hook by the product. They go. So does the `isPageSized` branch of `guessedAnchor` (3414 to 3418): the engine has not exported it since B3, so it has not run since.

### Who opens a page reading

| Loop | Who opens it |
| --- | --- |
| a pass: resolve, compare, guess, paint choices | `runPass`, on `root` (`body`) |
| `paintChoices()` alone | itself, on `root`. New |
| a conflict answer, `locate` | nobody: one record |
| `rebuildRun`, `openRun`'s `refind` | nobody: one record |

`root` is `body` in the product, `document.body` in the four fixture pages, and a stand-in in the outcome suites.

### Text checks that become types

| Old check | New |
| --- | --- |
| a result object with a mix of fields | `Outcome`, made flat once by `resultOf` |
| "a probable place never receives a write", an error at run time | `CertainPlace` and `ProbablePlace`; the error stays as well |
| `verdict.via`, `reason` and `considered`, each maybe missing | B3's `Resolution` |
| a write plan with nulls | `SplitWritePlan` |
| `snap.run` | `kind: "block"` or `"run"` |
| `domText` null for a missing block | `PageState \| null` |
| branch and layer names | `Verdict`, `ProtectionLayer` |

## 4. Hot paths and limits

### What each hot operation costs

Counted on 10,001 elements (100 sections of a heading and 98 paragraphs). A "page call" is one read of an attribute, a child list, a first child or a text. Reading the page's words once is 20,003.

| Operation | Old | New |
| --- | --- | --- |
| Pass over 300 comments, nothing changed | 30,305 page calls; 1,800 rail calls | one reading, about 20,400; 300 rail reads, no rail write |
| Pass that writes 50 edits, with 250 comments | 1,530,655, which is 51 readings | one reading and what was written |
| the same, only finding the 300 places | 2,055,606 | **20,455, counted with the throwaway version** |
| The same page again | 30,405 | one reading |
| 1, 10, 100 lost comments | 169,815; 1,068,078; 10,050,708 | B4 shares the page reads, so 100 cost what 1 does |
| the same lost comments, page not changed | the same again, and each card repainted | nothing asked, nothing said (R48) |
| 30 decision groups, painting only | 909,240: one reading each, on every pass, sync answer and reply | one reading, or none inside a pass (R20) |
| 1, 10, 50 runs, already on the page | 70,232; 432,995; 2,060,955, on every pass | per run, a few leaves after its anchor (N7) |
| 1, 10, 50 runs, being added | 90,323; 904,040; 4,538,200 | the same, plus one list of leaves if a block of five words or more is missing (R61) |
| Which edits were taken back | the whole list, for each run | once a pass (R21) |
| A key in an open edit of `n` blocks | markup and text of all `n` blocks, about four times: at `input`, at `keyup`, after the change, after the caret | the block typed in, once (G27 to G29) |
| A page change outside the edit | `n` blocks read; `isProtected` asks every block about every change: 200 changes and 400 blocks is 80,000 `contains` calls | the list of blocks, and one walk up per change |

### What still grows, left as it is

- **Every pass reads the page's words once**, so it is as long as the page. Keeping the reading between passes would end that. It needs an observer that always runs and care with nodes changed while off the page. Open question 1.
- **After a write**, the words of each container around the block are joined again from kept parts: short work, but as long as the container.
- **Finding a lost place again** is tried on every pass, from the shared reading.
- **`index.js` `persist`** refreshes the whole list for each saved record, so 100 records going lost at once is 100 refreshes. It happens once. B12's; carry it.
- **`store.readItem`** for `hasItem` is a kept map lookup and a copy. Left alone.

### Limits, and what a loaded Mac does to them

| Limit | What it does | When the Mac is loaded and nothing is wrong | Verdict |
| --- | --- | --- | --- |
| `SETTLE_MS`, 2,000 | how long a missing passage is not called lost | today it runs from the request. The page may not have drawn, and the first pass may not even have run. The record is stamped lost and the agent is told, wrongly | Keep the value, start it at the end of the first pass, and let a page that is still changing extend it (R14, R16) |
| `SETTLE_MAX_MS`, 10,000. New | the end of that extension | a chart that never stops must not hide a real loss for good | New |
| `SETTLE_RECHECK_SLACK_MS`, 50; the `+ 100` in `index.js` | two timers guessing when the window is over | they can fire in either order, or late | Gone: one end, then the listeners in order (R17, R18) |
| No rest between passes | | a page that changes all the time, with passes of 400 ms, spends all its time in replay | Rest four times the last pass, at most 2,000 ms (R6) |
| `FRAME_FALLBACK_MS`, 50 | runs a pass on a page that is not painting | the timer wins more often. One pass either way | Keep |
| `QUIET_MS`, 250, and `QUIET_MAX_WAIT_MS`, 2,000 | wait for a drawing or a typist to pause | late timers give a later pass, never a lost one | Keep; the rest applies after |
| `CHECK_REOPEN_COOLDOWN_MS`, 60,000 | at most one id request a minute per record | the agent answers slowly and could be asked twice; an answered check never opens again, and it is asked once per load | Keep |
| `FOLD_MEMO_MAX`, 500 | size of a memory | not a time | Keep |

Nothing here is thrown away and started over: a pass always runs to its end, a refused pass is owed, and a waiting one is folded, never dropped.

## 5. Module design

### Rules every module follows

- The rules of `docs/ongoing/code/README.md`: no `any`, no `as` but `as const`, no `!`, no comment but the header, named exports with explicit types, no exported `let`, a `.ts` imports only `.ts`, under 400 lines.
- `review/` may import `protection/` and `anchoring/`. `protection/` never imports `review/`. That is the end of the two-way tie.
- **Pure modules** know no DOM: they take text, markup, numbers, a clock, or the smallest structural type that does the job, and are tested in Node. They are marked "pure" below. The rest take real DOM types, as `highlight.ts` does, and are covered by the outcome suite (section 6) and the browser specs.
- A clock is handed in wherever a module waits, so tests move time by hand.
- Module state lives in these places only: `protect.ts` (the open edit, its counters), `page-guard.ts` (what is installed), `replay-context.ts` (the context, the counters), `bindings.ts` (where each record was last found), `probable-place.ts` (standing guesses), `conflicts.ts` (flagged conflicts and their nodes), `place-run.ts` (blocks whose tag was swapped back), `split-pieces.ts` (the fold memo), `replay.ts` (the schedule, the settling window, the gate, the last summary).
- In the `.ts` signatures below, `export declare` marks a value. They were compiled together, and with B3's modules and B4's signatures, under the repository's strict settings.

### Changes in `domain/` and `anchoring/`

`domain/block-text.ts` gains one export: the same text `blockTextFromNode` collects, before it is normalized, with preformatted characters restored.

```ts
import type { TextSourceNode } from "./block-text.ts";
export declare function rawTextOf(node: TextSourceNode, skip: (node: TextSourceNode) => boolean): string;
```

`anchoring/page-reading.ts` gains `renew`, and `reading-session.ts` passes it the changes:

```ts
import type { TextSourceNode } from "../../../domain/block-text.ts";
import type { PageElement } from "./page-element.ts";
import type { PageReading } from "./page-reading.ts";

export interface ChangedNode extends TextSourceNode {
  readonly parentElement: PageElement | null;
}
export interface PageChange {
  readonly type: string;
  readonly attributeName: string | null;
  readonly target: ChangedNode;
  readonly addedNodes: ArrayLike<ChangedNode>;
  readonly removedNodes: ArrayLike<ChangedNode>;
}
export interface RenewableReading extends PageReading {
  renew(changes: readonly PageChange[]): PageReading | null;
}
```

`PageChange` moves from `reading-session.ts` to `page-reading.ts` with three more fields, and `renew` goes on `PageReading` itself; the name `RenewableReading` is only for this block. `null` means "read the whole page again".

`anchoring/blocks.ts` gains `leavesAfter`, used by `runWalk`:

```ts
import type { BlockElement, BlockNode, InsertPoint } from "./blocks.ts";
export declare function leavesAfter<N extends BlockNode<N>, E extends N & BlockElement<N, E>>(
  root: (E & BlockElement<N, E>) | null, from: InsertPoint<N>, limit: number
): readonly E[];
```

### `protection/morph-frameworks.ts` (pure)

```ts
export interface MorphFramework {
  readonly name: string;
  readonly skipAttribute: string;
  readonly beforeMorphEvent: string;
  readonly morphEvent: string;
}
export declare const FRAMEWORKS: readonly MorphFramework[];
export declare const SKIP_ATTRIBUTES: readonly string[];
export declare const BEFORE_MORPH_EVENTS: readonly string[];
export declare const MORPH_EVENTS: readonly string[];
```

### `protection/region-key.ts` (pure)

```ts
export interface KeyedElement {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
}
export interface RegionKey {
  readonly attribute: string;
  readonly value: string;
  readonly selector: string;
  readonly minted: boolean;
}
export declare const MINTED_REGION_ATTRIBUTE: "data-lahe-region";
export declare function regionKeyFor(element: KeyedElement): RegionKey;
export declare function findRegion<E>(key: RegionKey, doc: { querySelector(selector: string): E | null }): E | null;
```

### `protection/caret-offset.ts`

```ts
export interface TextSpot {
  readonly start: number;
  readonly end: number;
}
export declare function offsetWithin(element: Element, node: Node, offset: number): number | null;
export declare function liveCaretIn(element: Element): TextSpot | null;
export declare function placeCaret(element: Element, spot: TextSpot): boolean;
```

`placeCaret` puts the caret at the start of an element that holds no text only when asked with 0, which is the run's case (G22). For a single block with no text it answers false, as today; `block-snapshot.ts` asks `offsetWithin` first.

### `protection/block-snapshot.ts` and `run-snapshot.ts`

```ts
import type { TextSpot } from "./caret-offset.ts";

export interface BlockSnapshot {
  readonly kind: "block";
  readonly html: string;
  readonly text: string;
  readonly attributes: ReadonlyMap<string, string>;
  caret: TextSpot | null;
}
export declare function takeBlockSnapshot(element: Element): BlockSnapshot;
export declare function blockIsWhole(snapshot: BlockSnapshot, element: Element): boolean;
export declare function putBlockBack(snapshot: BlockSnapshot, element: HTMLElement): boolean;
```

```ts
import type { TextSpot } from "./caret-offset.ts";

export interface RunEntry {
  readonly element: Element;
  readonly tag: string;
  readonly html: string;
  readonly text: string;
}
export interface RunCaret {
  readonly start: { readonly block: number; readonly offset: number };
  readonly end: { readonly block: number; readonly offset: number };
}
export interface RunSnapshot {
  readonly kind: "run";
  readonly container: boolean;
  readonly entries: readonly RunEntry[];
  readonly caret: RunCaret | null;
}
export interface BuiltRun {
  readonly anchor: Element;
  readonly run: readonly Element[];
}
export declare function takeRunSnapshot(blocks: readonly Element[], container: boolean): RunSnapshot;
export declare function rereadRun(snapshot: RunSnapshot, blocks: readonly Element[], touched: ReadonlySet<Element>): RunSnapshot;
export declare function runIsWhole(snapshot: RunSnapshot, blocks: readonly Element[], touched: ReadonlySet<Element> | "all"): boolean;
export declare function runCaretIn(blocks: readonly Element[]): RunCaret | null;
export declare function rebuildRun(snapshot: RunSnapshot, blocks: readonly Element[], anchor: Element): BuiltRun;
export declare function placeRunCaret(blocks: readonly Element[], caret: RunCaret | null): boolean;
export type { TextSpot };
```

### `protection/protect.ts`

```ts
import type { Item } from "../../../contract/record.ts";
import type { BuiltRun } from "./run-snapshot.ts";

export declare const PROTECTED_ATTRIBUTE: string;
export declare const LAYER: {
  readonly COOPERATIVE_SKIP: "cooperative_skip";
  readonly VETO: "veto";
  readonly SNAPSHOT_RESTORE: "snapshot_restore";
};
export type ProtectionLayer = (typeof LAYER)[keyof typeof LAYER];
export interface ProtectCounters {
  marked: number;
  vetoes: number;
  snapshots: number;
  restores: number;
  restoreFailures: number;
}
export interface MarkOptions {
  readonly reason?: string;
  readonly item?: Item["id"] | null;
  readonly blocks?: () => readonly (Element | null | undefined)[] | null;
  readonly host?: () => Element | null;
  readonly refind?: () => Element | null;
  readonly container?: boolean;
  readonly placement?: Item["placement"] | null;
}
export interface PageVersion {
  readonly text: string;
  readonly html: string;
}
export interface ReleasedEdit {
  readonly item: Item["id"] | null;
  readonly element: Element;
  readonly pageSaid: PageVersion | null;
}
export declare const counters: ProtectCounters;
export declare function resetCounters(): void;
export declare function useLayers(layers: readonly ProtectionLayer[]): void;
export declare function mark(element: Element, options?: MarkOptions): void;
export declare function release(element?: Element | null): boolean;
export declare function onRelease(listener: (released: ReleasedEdit) => void): () => void;
export declare function isProtected(element: Element | null | undefined): boolean;
export declare function openEditTest(): (node: Node) => boolean;
export declare function touches(element: Element | null | undefined): boolean;
export declare function veto(element: Element | null, event?: Pick<Event, "preventDefault">): boolean;
export declare function protectedElement(): Element | null;
export declare function protectedItemId(): string | null;
export declare function protectedBlocks(): BuiltRun | null;
export declare function displacedChange(): PageVersion | null;
export declare function rebindTo(element: Element | null): boolean;
export declare function snapshot(element?: Element): void;
export declare function snapshotAfterTyping(target: Node | null, touched: ReadonlySet<Element> | "all"): void;
export declare function noteCaret(): void;
export declare function repairOpenEdit(touched: ReadonlySet<Element> | "all", onRestore: (element: Element) => void): boolean;
```

If this passes 400 lines, the run half of `repairOpenEdit` moves to `run-snapshot.ts`.

### `protection/page-guard.ts`

```ts
import type { ProtectionLayer } from "./protect.ts";

export interface GuardOptions {
  readonly document?: Document;
  readonly layers?: ProtectionLayer | readonly ProtectionLayer[];
  readonly onRestore?: (element: Element) => void;
}
export declare function install(options?: GuardOptions): { readonly layers: readonly ProtectionLayer[]; uninstall(): void };
export declare function uninstall(): void;
```

### `review/replay-context.ts`

```ts
import type { Failure } from "../../../contract/failures.ts";
import type { Item } from "../../../contract/record.ts";
import type { Guess } from "../anchoring/pointing.ts";
import type { Highlights } from "../protection/highlight.ts";
import type { ReleasedEdit } from "../protection/protect.ts";

export interface ReplayCards {
  setCardBadge?(id: string, failure: Failure): unknown;
  clearCardBadge?(id: string, code: string): unknown;
  cardBadges?(id: string): readonly { readonly code: string; readonly message?: string }[];
  setCardNotice?(id: string, notice: string | null): unknown;
  attachCardNode?(id: string, node: Element): unknown;
  detachCardNode?(id: string, node: Element): unknown;
  holdsFocus?(id: string): boolean;
  removeCard?(id: string): unknown;
}
export interface OpenEdit {
  isProtected(element: Element): boolean;
  protectedItemId?(): string | null;
}
export interface Retiring {
  retire(id: string): { readonly retired: boolean; readonly reason?: string | null } | null;
}
export interface ReplayContext {
  root: Document | Element | null;
  document: Document | null;
  items: (() => readonly Item[]) | readonly Item[] | null;
  cards: ReplayCards | null;
  protect: OpenEdit | null;
  highlights: Highlights | null;
  pointing: { bestGuess(stored: unknown, root: Document | Element | null): Guess<Element> } | null;
  editing: Retiring | null;
  persist: ((item: Item) => void) | null;
  reopen: ((id: string) => unknown) | null;
  hasItem: ((id: string) => boolean) | null;
  isKept: ((item: Item) => boolean) | null;
  onPass: ((summary: PassSummary) => void) | null;
  onResolved: ((id: string) => void) | null;
}
export type ReplayOverrides = Partial<ReplayContext> & { readonly commit?: ReleasedEdit; readonly element?: Element };
export interface PassFacts {
  readonly items: readonly Item[];
  readonly commit: ReleasedEdit | null;
  readonly element: Element | null;
  itemWithId(id: string): Item | null;
  isTakenBack(id: string): boolean;
}
export type Replaying = Readonly<ReplayContext> & PassFacts;
export type Outcome =
  | { readonly kind: "skipped"; readonly why: "not outstanding" | "not replayed" | "taken back" | "no reference" | "not writable" | "nothing to write" }
  | { readonly kind: "protected"; readonly element: Element | null }
  | { readonly kind: "lost"; readonly reason: string; readonly deferred: boolean }
  | { readonly kind: "applied"; readonly element: Element | null }
  | { readonly kind: "written"; readonly element: Element; readonly earlierRevision: boolean }
  | { readonly kind: "conflict"; readonly element: Element; readonly yours: string | null; readonly theirs: string; readonly wrote: boolean }
  | { readonly kind: "failed"; readonly error: unknown };
export interface RecordResult {
  readonly item: Item;
  readonly branch: "already_applied" | "reapply" | "earlier_revision" | "content_changed" | null;
  readonly wrote: boolean;
  readonly lost: boolean;
  readonly deferred: boolean;
  readonly reason: string;
  readonly element: Element | null;
}
export interface PassSummary {
  readonly reason: string;
  readonly epoch: number;
  readonly wrote: number;
  readonly skipped: number;
  readonly conflicts: number;
  readonly lost: number;
  readonly failed: number;
  readonly results: readonly RecordResult[];
}
export interface ReplayCounters {
  passes: number;
  regionsWritten: number;
  regionsSkippedProtected: number;
  regionsSkippedEqual: number;
  regionsEarlierRevision: number;
  regionsConflicted: number;
  regionsRefusedDuplicate: number;
  regionsWroteMissingPiece: number;
  regionsLost: number;
  regionsLostDeferred: number;
  regionsLostCleared: number;
  regionsProbable: number;
  regionsProbableCleared: number;
  recordsFailed: number;
  choicesPainted: number;
}
export declare const counters: ReplayCounters;
export declare function resetCounters(): void;
export declare const context: ReplayContext;
export declare function configure(next: Partial<ReplayContext>): ReplayContext;
export declare function replaying(overrides?: ReplayOverrides): Replaying;
export declare function resultOf(item: Item, outcome: Outcome): RecordResult;
```

`pointing` and `highlights` are null in the product and stay only because the outcome suite hands in stand-ins for them. The old `anchor` and `hooks` entries go.

Inside the slice a record's answer is an `Outcome`. `resultOf` makes the flat shape `lastPass()` and the specs read today, with today's `reason` texts. It is the one place those texts are spelled.

A failure with its own message is `{ ...failure(code, detail), message }`.

### `review/pass-schedule.ts` (pure), `settling.ts` (pure)

```ts
export interface PassClock {
  now(): number;
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(timer: number): void;
  requestAnimationFrame: ((run: () => void) => number) | null;
  cancelAnimationFrame(frame: number): void;
}
export declare const FRAME_FALLBACK_MS: 50;
export declare const REST_FACTOR: 4;
export declare const REST_MAX_MS: 2000;
export interface PassSchedule {
  request(rested: boolean): void;
  ran(startedAt: number, endedAt: number): void;
  restLeft(): number;
  cancel(): void;
}
export declare function createPassSchedule(clock: PassClock, run: () => void): PassSchedule;
```

```ts
import type { PassClock } from "./pass-schedule.ts";

export declare const SETTLE_MS: 2000;
export declare const SETTLE_AFTER_CHANGE_MS: 500;
export declare const SETTLE_MAX_MS: 10000;
export interface Settling {
  open(): void;
  passEnded(): void;
  pageChanged(): void;
  noteSettling(ms?: number): number;
  isSettling(): boolean;
  owe(): void;
  onSettled(listener: () => void): () => void;
  cancel(): void;
}
export declare function createSettling(clock: PassClock, recheck: () => void): Settling;
```

### `review/mutation-gate.ts` (pure)

```ts
import type { PassClock } from "./pass-schedule.ts";

export interface GateNode {
  readonly nodeType: number;
  readonly tagName?: string;
  readonly parentNode: GateNode | null;
}
export interface GateChange {
  readonly target: GateNode;
}
export declare const QUIET_MS: 250;
export declare const QUIET_MAX_WAIT_MS: 2000;
export declare function isInertBatch(changes: readonly GateChange[], insideOpenEdit: (node: GateNode) => boolean): boolean;
export interface MutationGate {
  note(changes: readonly GateChange[]): boolean;
  pending(): boolean;
  cancel(): void;
}
export declare function createMutationGate(options: {
  readonly clock: () => PassClock;
  readonly schedule: () => boolean;
  readonly insideOpenEdit: () => (node: GateNode) => boolean;
}): MutationGate;
```

`clock` is a function because the page's timers are looked up when the gate arms, not when it is made (R12).

### `review/page-changes.ts`

```ts
export interface PageChanges {
  version(): number;
  bump(): void;
  stop(): void;
}
export declare function watchPageChanges(root: Document | Element, insideOpenEdit: () => (node: Node) => boolean): PageChanges | null;
```

`null` when the page has no `MutationObserver`: then nothing is remembered between passes.

### `review/split-pieces.ts`, `record-compare.ts`, `run-view.ts` (pure)

```ts
import type { Item } from "../../../contract/record.ts";

export declare const FOLD_MEMO_MAX: 500;
export declare function piecesOf(value: string): readonly string[];
export declare function splitPieces(item: Item): readonly string[] | null;
export declare function mayFold(item: Item): boolean;
export declare function samePiece(a: string, b: string, fold: boolean): boolean;
export declare function foldedWords(text: string): string;
export declare function blocksSpell(blocks: readonly string[], pieces: readonly string[], fold: boolean): boolean;
export declare function splitApplied(item: Item, domText: string, following: readonly string[] | null): boolean;
export declare function pieceMarkup(item: Item, pieces: readonly string[], index: number): string | null;
```

```ts
import type { Item } from "../../../contract/record.ts";

export declare const BRANCH: {
  readonly ALREADY_APPLIED: "already_applied";
  readonly REAPPLY: "reapply";
  readonly EARLIER_REVISION: "earlier_revision";
  readonly CONTENT_CHANGED: "content_changed";
};
export type Verdict =
  | { readonly branch: typeof BRANCH.ALREADY_APPLIED }
  | { readonly branch: typeof BRANCH.REAPPLY }
  | { readonly branch: typeof BRANCH.EARLIER_REVISION; readonly earlierAfter: string }
  | { readonly branch: typeof BRANCH.CONTENT_CHANGED };
export interface PageState {
  readonly text: string;
  readonly html?: string | null;
  readonly following?: readonly string[] | null;
}
export declare function compare(item: Item, page: PageState | null): Verdict;
export declare function formattingLost(item: Item, html: string): boolean;
export declare function missingEmphasis(afterHtml: string, html: string): boolean;
export declare function markupSaysAfter(item: Item): boolean;
```

`compare(item, null)` means the block is not on the page. Only a delete may be asked that; any other kind throws, as today.

```ts
import type { Item, RunBlock } from "../../../contract/record.ts";
import type { HandedOver } from "../../../domain/run-record.ts";

export interface LaterRun {
  readonly item: Item;
  readonly handed: HandedOver;
}
export declare function runAnchorView(item: Item): Item;
export declare function anchorUntouched(item: Item, view: Item): boolean;
export declare function runBlocksWritable(item: Item): boolean;
export declare function laterRun(item: Item, items: readonly Item[]): LaterRun;
export declare function showsEarlierRevision(item: Item, index: number, leafHtml: string): boolean;
export declare function runTagHint(item: Item, undone: Item | null): string | null;
export declare function blockTypeName(tag: string): string;
export declare function firstWordsOf(html: string): string;
export declare function runConflictLine(item: Item, shown: boolean): string;
export type { RunBlock };
```

### `review/split-region.ts`

```ts
import type { Item } from "../../../contract/record.ts";

export interface SplitRegion {
  readonly element: Element;
  readonly following: readonly string[];
}
export type SplitWritePlan =
  | { readonly kind: "whole" }
  | { readonly kind: "nothing"; readonly restIsThere: boolean }
  | { readonly kind: "first"; readonly text: string; readonly html: string | null; readonly restIsThere: boolean };
export declare function followingTexts(element: Element, count: number): readonly string[];
export declare function splitRegion(item: Item, element: Element, searchInside: boolean): SplitRegion | null;
export declare function splitWritePlan(item: Item, element: Element): SplitWritePlan;
```

### `review/bindings.ts` (pure), `record-place.ts`

```ts
export interface Bindings<E> {
  bind(id: string, element: E): void;
  of(id: string): E | null;
  live(id: string): E | null;
  ids(): readonly string[];
  forget(id: string): void;
}
export declare function createBindings<E extends { readonly isConnected: boolean }>(): Bindings<E>;
```

```ts
import type { Item } from "../../../contract/record.ts";
import type { Resolution, ResolveOptions } from "../anchoring/anchor.ts";
import type { Bindings } from "./bindings.ts";
import type { Replaying } from "./replay-context.ts";

export type Refusal = Extract<Resolution<Element>, { readonly bound: false }>;
export interface CertainPlace {
  readonly kind: "certain";
  readonly element: Element;
  readonly how: "found" | "bound" | "stamped" | "committed" | "container";
}
export type Place = CertainPlace | { readonly kind: "refused"; readonly refusal: Refusal } | { readonly kind: "no reference" };
export declare const bindings: Bindings<Element>;
export declare function placeOf(item: Item, on: Replaying, options?: ResolveOptions): Place;
export declare function certain(element: Element, how: CertainPlace["how"]): CertainPlace;
```

A write takes a `CertainPlace`. A guess has another type, `ProbablePlace`, so handing one to a write does not compile. `certain` is called in `record-place.ts`, for the element of a commit, and for a run's container; nowhere else, and a lint-free grep in review can check it.

### `review/lost-state.ts`, `probable-place.ts`

```ts
import type { Item } from "../../../contract/record.ts";
import type { Refusal } from "./record-place.ts";
import type { Outcome, Replaying } from "./replay-context.ts";

export declare function lostReason(refusal: Refusal): string;
export declare function markLost(item: Item, refusal: Refusal, on: Replaying): Outcome;
export declare function clearLost(item: Item, on: Replaying): boolean;
```

```ts
import type { Item } from "../../../contract/record.ts";
import type { Guess } from "../anchoring/pointing.ts";
import type { PageChanges } from "./page-changes.ts";
import type { Replaying } from "./replay-context.ts";

export interface ProbablePlace {
  readonly kind: "probable";
  readonly element: Element;
  readonly reason: string;
  readonly wholeSection: boolean;
}
export declare const PROBABLE_NOTICE: "probable";
export declare function probableReason(guess: Extract<Guess<Element>, { readonly via: string }>, wholeSection: boolean): string;
export declare function pointAt(item: Item, on: Replaying, changes: PageChanges | null): ProbablePlace | null;
export declare function forgetGuess(id: string, found: Element | null, on: Replaying): boolean;
export declare function probableElement(id: string): Element | null;
export declare function guessedIds(): readonly string[];
export declare function guessedRunAnchor(item: Item, view: Item, on: Replaying, changes: PageChanges | null): Element | null;
```

`guessedRunAnchor` gives a plain element because only `holdRun` takes it, and `holdRun` never writes the anchor.

### `review/page-write.ts`

```ts
import type { Item, RunBlock } from "../../../contract/record.ts";
import type { InsertPoint } from "../anchoring/blocks.ts";
import type { CertainPlace } from "./record-place.ts";
import type { SplitWritePlan } from "./split-region.ts";

export declare function writeRegion(place: CertainPlace, item: Item, plan: Exclude<SplitWritePlan, { readonly kind: "nothing" }>, reason?: "replay" | "replay.keep_mine"): void;
export declare function writeRunAnchor(place: CertainPlace, view: Item, tagAfter: string | null, reason?: "replay" | "replay.keep_mine"): Element;
export declare function swapBlockTag(element: Element, tag: string): Element | null;
export declare function refillBlock(element: Element, block: RunBlock): boolean;
export declare function insertBlock(point: InsertPoint<Node>, block: RunBlock, doc: Document): Element | null;
export declare function removeBlock(element: Element): void;
export declare function replaceLeaf(leaf: Element, blocks: readonly RunBlock[]): readonly Element[] | null;
export declare function onPageWrite(listener: (gone: readonly Element[], come: readonly Element[]) => void): () => void;
```

Every write replay makes to the page's words goes through this module, each inside `write(...)`. `onPageWrite` is how the leaf index (R61) hears about them. Choice attributes are the one write outside it (`choice-paint.ts`).

### `review/conflict-card.ts`, `conflicts.ts`, `conflict-answer.ts`

```ts
export type ConflictChoice = "keep_mine" | "take_theirs";
export interface RunNote {
  readonly line: string;
  readonly blocks: readonly { readonly tag: string; readonly words: string }[];
}
export interface ConflictView {
  readonly yours: string | null;
  readonly theirs: string;
  readonly run: RunNote | null;
  readonly takeLabel: string;
}
export declare const TAKE_THEIRS_RUN_LABEL: "Take the page's, keep my new text";
export declare function makeConflictNode(doc: Document, id: string, choose: (id: string, choice: ConflictChoice) => void): HTMLElement;
export declare function fillConflictNode(node: HTMLElement, view: ConflictView): void;
export declare function blankConflictNode(node: HTMLElement): void;
export declare function commonEnds(a: string, b: string): { readonly head: string; readonly tail: string };
```

```ts
import type { Item } from "../../../contract/record.ts";
import type { ConflictChoice, RunNote } from "./conflict-card.ts";
import type { Outcome, Replaying } from "./replay-context.ts";

export interface FlaggedConflict {
  readonly id: string;
  readonly yours: string | null;
  readonly theirs: string;
  readonly displaced: boolean;
  readonly at: string;
  readonly run: boolean;
  readonly blockClash: boolean;
  readonly shown: boolean;
}
export interface Clash {
  readonly theirs: string;
  readonly displaced: boolean;
  readonly run?: boolean;
  readonly blockClash?: boolean;
  readonly yours?: string;
  readonly message?: string;
  readonly note?: RunNote;
  readonly shown?: boolean;
}
export declare function whenChosen(choose: (id: string, choice: ConflictChoice) => void): void;
export declare function flagConflict(item: Item, element: Element, clash: Clash, on: Replaying): Outcome;
export declare function clearConflict(id: string, on: Replaying): void;
export declare function dropConflict(id: string, on: Replaying): void;
export declare function endDisplaced(id: string): void;
export declare function conflictFor(id: string): FlaggedConflict | null;
export declare function conflictIds(): readonly string[];
```

`clearConflict` leaves a displaced conflict standing (R45). `dropConflict` clears any.

```ts
import type { ConflictChoice } from "./conflict-card.ts";

export declare const KEEP_MINE_PARTIAL_MESSAGE: string;
export type ConflictAnswer =
  | { readonly resolved: true; readonly choice: ConflictChoice; readonly reason: null }
  | { readonly resolved: false; readonly choice: string; readonly reason: string };
export declare function resolveConflict(id: string, choice: string): ConflictAnswer;
```

### `review/apply-record.ts`, `apply-run.ts`, `place-run.ts`, `run-conflict.ts`, `leaf-index.ts`

```ts
import type { Item } from "../../../contract/record.ts";
import type { PageChanges } from "./page-changes.ts";
import type { Outcome, Replaying } from "./replay-context.ts";

export declare const EARLIER_REVISION_MESSAGE: string;
export declare function applyItem(item: Item, on: Replaying, changes: PageChanges | null): Outcome;
```

```ts
import type { Item } from "../../../contract/record.ts";
import type { PageChanges } from "./page-changes.ts";
import type { Outcome, Replaying } from "./replay-context.ts";

export declare function applyRun(item: Item, on: Replaying, changes: PageChanges | null): Outcome;
```

```ts
import type { Item } from "../../../contract/record.ts";
import type { Replaying } from "./replay-context.ts";

export interface PlacedRun {
  readonly inserted: number;
  readonly removed: number;
  readonly rewritten: number;
  readonly elsewhere: number;
}
export declare function placeRun(item: Item, anchor: Element, on: Replaying): PlacedRun;
```

```ts
import type { Item } from "../../../contract/record.ts";
import type { RunClashElement } from "../anchoring/blocks.ts";
import type { Outcome, Replaying } from "./replay-context.ts";

export interface HeldAnchor {
  readonly element: Element;
  readonly theirs: string;
  readonly displaced: boolean;
}
export declare function holdRun(item: Item, view: Item, held: HeldAnchor, on: Replaying): Outcome;
export declare function holdBlockClash(item: Item, anchor: Element, clash: RunClashElement<Element>, on: Replaying): Outcome;
export declare function clashAccepted(item: Item, clash: RunClashElement<Element>): boolean;
export declare function takePageBlock(item: Item, clash: RunClashElement<Element>): Item;
export declare function takePageAnchor(item: Item, anchor: Element): Item;
```

```ts
export interface LeafIndex {
  holds(words: string, except: ReadonlySet<Element>): boolean;
  wrote(gone: readonly Element[], come: readonly Element[]): void;
}
export declare function createLeafIndex(leaves: () => readonly Element[], wordsOf: (leaf: Element) => string): LeafIndex;
export declare function nextLeafAfter(last: Element): Element | null;
```

### `review/choice-paint.ts`, `page-check.ts`

```ts
import type { Replaying } from "./replay-context.ts";
export declare function paintChoicesOn(on: Replaying): number;
```

```ts
import type { Item } from "../../../contract/record.ts";
import type { TextSourceNode } from "../../../domain/block-text.ts";

export declare const STAMP_LOST_NOTE: string;
export declare const CHECK_REOPEN_COOLDOWN_MS: 60000;
export declare const PAGE_CHECK_REASON: { readonly STAMP: "stamp" };
export interface PageCheckOptions {
  readonly stamps: ReadonlySet<string> | null;
  readonly stampCarriable: boolean | null;
  readonly now: number;
}
export declare function pageCheckReasonFor(item: Item, pageText: string, options: PageCheckOptions): "stamp" | null;
export declare function pageCheckIds(items: readonly Item[], pageText: string, options: PageCheckOptions): readonly string[];
export interface StampedPage {
  querySelectorAll(selector: string): Iterable<{ getAttribute(name: string): string | null }>;
}
export declare function pageTextOf(root: TextSourceNode | null): string;
export declare function pageCheckOptions(
  root: StampedPage | null, given?: { readonly stampCarriable?: boolean | null; readonly now?: number }
): PageCheckOptions;
```

`pageCheckIds` normalizes the page's text once, not once per record as today.

### `review/replay.ts`

```ts
import type { Item } from "../../../contract/record.ts";
import type { GateChange } from "./mutation-gate.ts";
import type { PassSummary, RecordResult, ReplayOverrides } from "./replay-context.ts";

export declare const REASON: {
  readonly REMOUNT: "remount"; readonly MUTATION: "mutation"; readonly REPLY: "reply"; readonly COMMIT: "commit";
  readonly UNDO: "undo"; readonly MANUAL: "manual"; readonly BOOT: "boot"; readonly SETTLE: "settle";
};
export type PassReason = (typeof REASON)[keyof typeof REASON];
export declare function schedule(reason: PassReason, options?: { readonly immediate?: boolean }): boolean;
export declare function runPass(reason: PassReason, overrides?: ReplayOverrides): PassSummary;
export declare function applyRecord(item: Item, overrides?: ReplayOverrides): RecordResult;
export declare function lastPass(): PassSummary | null;
export declare function paintChoices(overrides?: ReplayOverrides): number;
export declare function locate(id: string, overrides?: ReplayOverrides): Element | null;
export declare function bindElement(id: string, element: Element | null): void;
export declare function boundIds(): readonly string[];
export declare function noteMutations(changes: readonly GateChange[]): boolean;
export declare function quietPassPending(): boolean;
export declare function cancelQuietPass(): void;
export declare function noteSettling(ms?: number): number;
export declare function isSettling(): boolean;
export declare function onSettled(listener: () => void): () => void;
```

`counters` and `resetCounters` live in `replay-context.ts`, because most modules count and none of them may import `replay.ts`.

### Bridges

| Manifest `path` | `registers` | `modules`, in order | Part |
| --- | --- | --- | --- |
| `src/browser/review-layer/protection/protect.ts` | `protect` | `protect`, `page-guard`, `morph-frameworks`, `region-key` | a |
| `src/browser/review-layer/review/replay.ts` | `replay` | `replay`, `replay-context`, `settling`, `mutation-gate`, `record-compare`, `split-region`, `conflicts`, `conflict-answer`, `apply-record`, `page-check` | b |

Both keep their place in `LAYER_FILES`, with `owner: "TypeScript B5"` and a `why`. `src/layer/protect.js` and `src/layer/replay.js` become forwarders of the same modules in the same order, listed in `FORWARDERS`. In the bridge test, `EXPORTS.protect` and `EXPORTS.replay` list every export of those modules, and `FORWARDED` gains both.

**The forwarder of `protect.js` also loads replay**, after it sets its own exports: `module.exports = Object.assign(...); require("./replay.js");`. In Node, unit suites that load only `editing.js` release protection, and G8 throws without a listener. Today that case is met by a late `require`. If a check refuses a forwarder with two statements, add `require("../../src/layer/replay.js")` to the suites that then throw, and say so in `B5.md`. In the browser the bundle always loads both.

In B5a, `src/layer/replay.js` gets one line at load: `protectModule.onRelease(...)`, turning the released edit into today's `commit` object (`observed` and `observedHtml` from `pageSaid`). It is still a plain script then.

### Tests

New files, beside the modules' folders under `test/unit/browser/review-layer/`:

| File | What it holds |
| --- | --- |
| `anchoring/page-reading.test.ts`, `reading-session.test.ts`, `blocks.test.ts` (added to) | N1 to N9 |
| `protection/morph-frameworks.test.ts`, `region-key.test.ts` | the moved cases; G9 |
| `review/pass-schedule.test.ts` | R2, R4 to R6: a page that changes 100 times during a 100 ms pass; an immediate pass takes the waiting one; time moved by hand |
| `review/settling.test.ts` | R3, R14 to R18: a first pass that ends 5 s late still gives 2 s; changes extend to 10 s and no further; the check runs before the listeners |
| `review/mutation-gate.test.ts` | the moved cases |
| `review/record-compare.test.ts`, `split-pieces.test.ts` | the moved cases; one per row of R40 |
| `review/run-view.test.ts`, `page-check.test.ts` | the moved cases |
| `review/bindings.test.ts`, `leaf-index.test.ts`, `conflict-card.test.ts` (`commonEnds`) | R26, R61 |

The registered objects are tested from outside, in plain JavaScript through the forwarders, by the suites section 6 says stay. New cases go in the same way, because those stand-in pages are not real `Element`s and the rules allow no cast:

| New case | In |
| --- | --- |
| a release inside a `write` still hands over what the page said (G7) | `protect_vocabulary.test.js` |
| a key in a run of 400 blocks reads one block (G27); a caret move reads none (G29); a page change elsewhere reads none (G28) | a new `protect_reads.test.js`, counting reads on stand-in blocks |
| one record whose `persist` throws: the others are written, `recordsFailed` is 1, the error is thrown afterwards (R24) | `replay_pass.test.js` |
| a guess on a whole section: no paint, the notice of R47, with `items` as a function and as a list | the same |
| a lost comment, the page unchanged: no second guess, no rail call; one text changed: a new guess (R48) | the same, with a stand-in observer |
| a standing conflict, a second pass: no badge, notice or node call (R27) | the same |
| ten decision groups: one page reading (R20) | the same |

`large_review.spec.js` gains four cases, on its page of 10,000 elements: 50 edits put back onto a rebuilt page read it no more than twice; 20 runs already in place read no more than ten leaves each; 20 lost comments on an unchanged page ask for no guess and repaint no card; a key in an edit of 40 blocks reads the markup of one.

Never write a test that reads a clock to judge speed. Count.

## 6. Old unit tests, accounted for

147 cases in eight files. 61 move, 2 are dropped, 84 stay.

| File | Cases | Move | Dropped | Stay |
| --- | --- | --- | --- | --- |
| `replay_pass.test.js` | 65 | 14 | 0 | 51 |
| `replay_run.test.js` | 11 | 10 | 1 | 0 |
| `replay_scheduler.test.js` | 4 | 0 | 0 | 4 |
| `reverted_edit.test.js` | 29 | 22 | 1 | 6 |
| `observer_gate.test.js` | 12 | 10 | 0 | 2 |
| `refused_not_replayed.test.js` | 8 | 0 | 0 | 8 |
| `protect_vocabulary.test.js` | 11 | 2 | 0 | 9 |
| `flow_fix_g2.test.js` | 7 | 3 | 0 | 4 |

| Lines | Goes to | Covers |
| --- | --- | --- |
| `replay_pass` 765 | `record-compare.test.ts` | R40, emphasis |
| `replay_pass` 1310, 1316, 1321, 1327, 1338, 1346, 1352, 1361, 1366 | the same | R40, R41 |
| `replay_pass` 1529, 1537, 1545, 1552 | the same | R41, typography |
| `replay_run` 42, 49, 59, 66, 73 | `run-view.test.ts` | R51 |
| `replay_run` 199, 210 | the same | R67, the run's line |
| `replay_run` 172 (one test for each of four pages), 180, 191 | `page-check.test.ts` | R72 |
| `replay_run` 223 | dropped: `test/unit/domain/text.test.ts` 116 has it | |
| `reverted_edit` 73, 81, 86, 92, 102 | `page-check.test.ts` | R72, who is asked |
| `reverted_edit` 159, 173 | the same | R73 |
| `reverted_edit` 189, 195, 199, 204, 211, 221, 227, 233, 241 | the same | R72 |
| `reverted_edit` 259, 300, 323, 328, 343, 364 | the same | R72, cooldown and the helper's answer |
| `reverted_edit` 111 | dropped: it checks that names removed long ago are still missing. The bridge test pins the list of names | |
| `observer_gate` 64, 75, 89, 107, 134 | `mutation-gate.test.ts` | R9 |
| `observer_gate` 185, 204, 216, 231, 252 | the same | R10 to R12 |
| `protect_vocabulary` 97 | `region-key.test.ts` | G9 |
| `protect_vocabulary` 152 | `morph-frameworks.test.ts` | the table matches the fixture engines |
| `flow_fix_g2` 103, 112, 120 | `page-check.test.ts` | R72 |

**What stays is the outcome suite.** It drives whole passes, conflicts and protection through the registered objects, on stand-in pages, and it is the fixed description of behavior for this slice. A builder may change these lines and no others; report any other case that will not pass:

- `replay_scheduler` 28, 86, 134, 193: the witness is `onPass` in place of the removed `hooks.update_rail`.
- `replay_pass` 1451: its `compare` assertion moves to `record-compare.test.ts`; the pass stays.
- `replay_pass` 1494: counts reads on its own stand-in nodes in place of patching `normalize`, which the new code does not call.
- The stand-in elements in `replay_pass` and `refused_not_replayed` gain `isConnected`, true until a test says otherwise. Today a missing value counts as "not connected" at 2848 and as "connected" at 2003 and 2411. If a case then answers differently, stop and look: in a browser the value is always there.
- `protect_vocabulary` 138: the pass it counts comes through `onRelease`.

Staying as they are in `reverted_edit` (275, 286, 349, 384, 399, 404) and `flow_fix_g2` (78, 88, 128, 152): they test the record and the rail.

Other files that load these two: `harness_stub_vocabulary.test.js` 76, 102, `remount_contract.test.js` 66, 76, `editing_run.test.js` 67: unchanged, and they pin names that stay. `free_writing_f1_fixes.test.js` 117 reads the source of `protect.js` for a spelled placement: point that part at the seven protection modules.

## 7. Deliberate differences

| # | Old | New | Why | Test | Noticed? |
| --- | --- | --- | --- | --- | --- |
| D1 | a missing passage may be called lost 2 s after a load was asked for | 2 s after the first pass, longer while the page is still changing, at most 10 s more (R14, R16) | on a slow machine it was called lost before the page had drawn, and the agent was told | `settling.test.ts`, `lost_anchor_settles` | **Reviewer:** a true "lost" can come later on a page that keeps drawing. **Agent:** fewer false ones |
| D2 | the page check, the second repaint and the yellow "what changed" marks come 2.1 s after boot | when the window closes (R18) | the same window, one end | `reverted_edit.spec.js`, `change_highlight` | **Reviewer:** the yellow marks can come later on such a page |
| D3 | a guess on a whole section washes all of it faintly | no wash; the card says `probable: somewhere in this section, words changed` (R47) | a wash over everything points at nothing | `replay_pass` new case, `probable_place` | **Reviewer** |
| D4 | an error in one record ends the pass | the others go on; the error is thrown afterwards (R24) | a full store must not keep later edits off the page | new case | **Reviewer**, only when something fails |
| D5 | a page that always changes gets passes back to back | a rest of four pass lengths, at most 2 s (R6) | the page freezes on a loaded machine | `pass-schedule.test.ts` | Rarely: an edit can come back up to 2 s later on a page too slow for replay |
| D6 | standing conflicts and guesses repaint their cards on every pass | only a change is said (R27, R48) | work on a hot path for nothing | new cases, `large_review` | No |
| D7 | a guess is made again on every pass | made again when the page changed (R48, R49) | the same | new case | No |
| D8 | guesses are made as each record is met | after all records (R23) | a write threw away what a guess had read | outcome suite | No. A guess now sees the edits of the same pass, as it would one pass later |
| D9 | a pass asked for now leaves the waiting one to run too | takes its place (R4) | the second read the same page | `pass-schedule.test.ts` | No |
| D10 | a refused `boot` or `remount` does not open the window | it does (R3) | the page was reloaded either way | `settling.test.ts` | No |
| D11 | a release inside a write loses what the page said | waits for the write to close (G7) | a clash would never be shown | new case | No: nothing does it today |
| D12 | an attribute changed by the page inside a run block is seen at the next change anywhere | when that block next changes (G28) | finding it means reading every block at every change | `protect_reads.test.js` | No. The words are never affected, and an explicit snapshot reads all |
| D13 | choices are painted outside the pass's reading | inside (R20) | one reading per group | new case | No |
| D14 | pass summaries have `steps` | gone, with the hooks; `failed` is new | nothing reads it | type | No |

The conflict card, its words and buttons, every "lost" sentence the agent reads, and every note about a run stay letter for letter.

## 8. Fixed behavior tests, and the browser specs to run

These do not change, apart from the lines in section 6. The builder runs each in Chromium, one file at a time.

**B5a:** `protection_layers`, `typing_caret_vs_repaint`, `free_writing_repaint`, `free_writing_host`, `free_writing_capture`, `f1_editing_fixes`, `editing_undo`, `restore_keeps_spaces`, `cp2_mid`, `anchor_engine`, `replay_run_anchor`, `replay_run_insert`, `large_review`, `bundle_registration`.

**B5b**, in this order:

- Replay itself: `replay_branches`, `replay_human_and_agent`, `replay_old_records`, `replay_run_anchor`, `replay_run_check`, `replay_run_fix_round`, `replay_run_flow_fix`, `replay_run_insert`, `split_not_conflict`, `no_duplicate_text`, `formatting_survives`, `formatting_toggle`, `paragraph_break`.
- Lost, probable, settling: `lost_anchor_settles`, `probable_place`, `late_render_highlights`, `live_chart_observer`, `oversized_records`, `reverted_edit`, `change_highlight`.
- Conflicts: `conflict_toast`, `keep_mine_live_page`, `graceful_failure`.
- Choices: `choice_buttons`, `choice_style`.
- The whole loop: `cp2_mid`, `cp2_walk`, `ac3_walk`, `edits_tab`, `edits_undo_rows`, `free_writing_flow_fix`, `free_writing_flow_fix_rail`, `free_writing_line_lifecycle`, `free_writing_r14`, `free_writing_seams`, `free_writing_undo`, `free_writing_undo_reload`, `undo_reaches_helper`, `bfcache_restore`, `reveal_deck`.
- Speed: `large_review`, `typing_cost`. Then the B5a list again.

`change_highlight` and `reverted_edit` wait for the settled moment. If one times out, check D1 and D2 before calling it a flake.

A screenshot goes with D3: the card with the new words, light and dark, from the run of `probable_place`.

## 9. The old files against the new

The old files are at `daa127f3`. Load them beside the new ones, or build the old bundle from that commit.

### Already run, on throwaway versions

These check the rules, not the builder's code.

| Check | Size | Result |
| --- | --- | --- |
| A renewed reading against a fresh one (N1 to N6): words, both signatures, tag number, heading, rings, sides, inner lists, the element list, and all four indexes | 300 random pages, 25 changes each, 861,632 comparisons; 6,948 partial renewals | 0 different |
| the same, with N5's rule for the scope's own words left out on purpose | 30,378 comparisons | 182 different, so it can fail |
| `leavesAfter` against the front of `leafWalk` (N8) | 24,000 on 400 random pages, 16,353 not empty | 0 different |
| Finding 300 records while 50 of them are written, old reading and new | a page of 100 sections, and one flat section of 1,500 paragraphs | the same number found: 300 of 300, and 291 of 300 |

### The builder's runs

**The compare, in Node.** Old `compare` and `splitRegion` against the new ones, on 20,000 random pairs of a record and a page. Make the record with `src/shared/record_fixtures.js` and change it: kinds; one to four paragraphs; bold and italic; curled quotes and dashes; up to three earlier revisions; accepted texts. Make the page's text from the before, the after, an earlier after, an accepted text, each split, joined, rewrapped, or with one word changed. Equal: the branch, and `earlierAfter`. No exception. Count how often each of the four branches came up; each must pass 500. To show it can fail, swap two rows of R40 and see it reported.

**Whole passes, in Chromium.** Two copies of one page, the old bundle in one and the new in the other, each with its own stand-in rail that writes down its calls. Drive both with the same 1,000 random steps, from `support/random-page.ts`'s kind of page with 12 records of every kind on it. Steps: replace a block; replace a section by the same markup, by the markup before the edits, or with one word changed; delete or move a block; swap a tag; split or join a paragraph; change an attribute; press a conflict button; open an edit on a record, type, redraw its block, release; mark a record handled or not handled; run a pass. Set the settling window by hand with `noteSettling(0)`.

| Must be equal after each step | Except |
| --- | --- |
| the page's `innerHTML` | |
| each record as saved, without its times | |
| each result: `branch`, `wrote`, `lost`, `reason` | |
| the conflicts: id, both versions, `run` | |
| what each card shows: badges by code and message, notice, node | the notice of a guess on a whole section (D3) |
| marks by id and name | the same guess (D3) |
| the protection and replay counters | `passes`, `regionsProbable` (D7, D9), `recordsFailed` |
| the number of rail calls | the new one is never higher (D6) |

A guess may differ within one pass when an edit in the same pass changed the page (D8); run a second pass with no change and it must be equal. Any other difference is a stop: report it to the orchestrator with the seed and the steps.

To show it can fail, do each of these once and see it reported: write a conflict's text anyway; skip the check of the open edit; drop one page change in `renew`.

**Counts.** Repeat the counts of section 4 with the new files on the same simulated page, and put old and new side by side in `B5.md`.

## 10. Comments to move

The old files' comments are the why. The code keeps only its header. Read each long comment before its code goes, and check it against the text below; a reason that is missing here goes in too.

### File headers

| File | `read-when` |
| --- | --- |
| `protect.ts` | The page changes the block a reviewer is typing in, or an edit commits without its replay pass. |
| `page-guard.ts` | Typing in an open edit reads too much, or a page change is not noticed. |
| `morph-frameworks.ts` | Adding a page framework that changes elements in place. |
| `region-key.ts` | A rebuilt block is not found again while it is being edited. |
| `caret-offset.ts` | The caret lands in the wrong place after a redraw. |
| `block-snapshot.ts` | An edit in a list item or a table cell is not put back after a redraw. |
| `run-snapshot.ts` | An edit that spans several blocks is not put back after a redraw. |
| `replay.ts` | Changing when a replay pass runs, or what it does before and after the records. |
| `replay-context.ts` | Replay needs something new from the page, or a caller reads a pass's result. |
| `pass-schedule.ts` | Replay runs too often, too late, or twice. |
| `settling.ts` | A record is called lost while the page is still drawing, or a real loss is said late. |
| `mutation-gate.ts` | A page change should wait for quiet, or a drawing that redraws itself starts replay. |
| `page-changes.ts` | A guess for a lost comment is out of date. |
| `record-compare.ts` | Replay writes an edit it should not, or calls a landed edit a conflict. |
| `split-pieces.ts` | Changing how an edit of several paragraphs is compared. |
| `split-region.ts` | The page holds one edit as several blocks and replay doubles it or calls it a conflict. |
| `bindings.ts` | A record forgets where it was, or keeps an old element alive. |
| `record-place.ts` | A record is found at the wrong place, or not found when it is there. |
| `lost-state.ts` | Changing what the reviewer or the agent is told about a lost record. |
| `probable-place.ts` | A lost comment's guess is wrong, missing, or made too often. |
| `page-write.ts` | Changing what replay writes to the page. |
| `conflicts.ts` | A conflict is missing, or does not go away. |
| `conflict-card.ts` | Changing how the two versions look on a card. |
| `conflict-answer.ts` | Keep mine or Take the page's does the wrong thing. |
| `apply-record.ts` | Changing what happens to one record in a pass, or in what order. |
| `run-view.ts` | A new fact is needed about an edit that added blocks. |
| `apply-run.ts` | The block above a reviewer's new blocks is not put back, or is held. |
| `place-run.ts` | A reviewer's new block is missing, doubled, or in the wrong place. |
| `run-conflict.ts` | A conflict on an edit that added blocks says or keeps the wrong thing. |
| `leaf-index.ts` | A block is added that is already further down the page. |
| `choice-paint.ts` | A decision's pressed button is wrong after a redraw. |
| `page-check.ts` | A handled edit is asked for its id again, or never. |

### Folder docs

`docs/ongoing/code/browser-review-layer-protection.md`, which B4 makes, gains (B5a):

> **`protect.ts` and the files beside it: the open edit.** Three layers, because each fails alone. An attribute asks the framework to leave the block. A canceled event stops one that asks first. A copy puts the block back after one that does neither. Turbo needs the second even with the first: it skips a marked element only when the new page has it too.
>
> The veto covers any element that contains the block. Morphing a frame above it destroys it just the same.
>
> A whole block is never written to. The caret in use is right and the copy is out of date: `selectionchange` arrives as a task, a page change as a microtask, so a change in between once put the caret back where it had been, and a typed sentence went in at the front of the paragraph.
>
> What the page tried to say is kept before it is written over. Otherwise an agent that rewrote this very block is swallowed: the page holds the reviewer's words, the record holds the same, and nothing says the source moved.
>
> Protection does not know replay. It tells whoever listens that an edit was released, and throws if nobody does, because the commit pass is what puts the words into the page for good. The hand-over waits until no write is open; a pass asked for during a write is refused.
>
> Typing reads one block. It used to read all of them, four times a key.

`browser-review-layer-anchoring.md` gains (B5a):

> **A reading that survives a write.** Replay finds a record, writes it, finds the next. Each write threw the reading away, so 50 edits read the page 51 times. `renew` forgets only the changed place and the containers around it. An attribute change forgets everything: too many answers depend on attributes, and a pass writes none that count. The random comparison in `page-reading.test.ts` is what holds this; a new kind of answer in `PageReading` must be added to it and to `renew`.
>
> **The run walk stops early.** The matcher looks at two leaves more than the run has blocks, so reading further was for nothing, for every run, on every pass.

`browser-review-layer-review.md` gains (B5b):

> **`replay.ts` and the files beside it: putting the reviewer's words back.** A redraw throws away everything on the page, so each waiting record is found and compared again. It writes in two of four cases: the page is back at the before, or shows an earlier version. In the fourth, both have changed, and it writes nothing: the reviewer picks.
>
> **Already applied is asked first**, and a split before the before. An edit written twice is the worst thing this code can do; it did, when agents wrote each paragraph as its own block and replay added them all again above.
>
> **Accept, save, then write.** Keep mine once wrote first. The page stopped in between, and the same question came back at every load.
>
> **A displaced conflict stays.** The page tried to change the block while the reviewer was in it, and protection put it back. Every later pass finds the reviewer's words, so only this memory knows.
>
> **Lost is not said while the page draws.** A diagram replaces its text a moment after the load. The window starts at the end of the first pass, because on a loaded machine the page was not even read once in the first two seconds. A page still changing extends it, to a limit: a chart that never stops must not hide a real loss.
>
> **The bound element before lost.** Its words changed but the element is the one the record was on.
>
> **A certain place and a probable one are two types.** The agent must never get an edit on a guess, and a write takes only the first.
>
> **A refused record is not replayed.** The page then shows the file. Lines the agent had good reason to refuse once stayed on the page for days.
>
> **A run's anchor and its blocks are judged apart.** A changed paragraph above must not hold back three new ones below. If a block's words are further down the page, the agent put them there; a second copy is worse than a wrong place.
>
> **The rest after a pass.** Replay on a page that never stops changing would leave no time to type.
>
> **One failed record.** A full browser store throws on the first save. The other edits still belong on the page, and the error still reaches the console.

### Other docs

| Doc | Edit | Part |
| --- | --- | --- |
| `docs/ongoing/PERFORMANCE.md` | "How it is held" gains the four cases. Rules: a pass reads the page once, whatever it writes; a run reads its own blocks and two more; a pass that changes nothing tells the rail nothing; a key reads the block it was typed in. The open item "quiet replay pass after typing" (151) is counted again, and closed if it is under the limit | a, b |
| `docs/diagrams/protected_region.md` | release tells a listener; it does not call replay | a |
| `docs/diagrams/replay_branches.md` | the new paths; the order "applied, split, before, earlier, accepted, line breaks"; one failed record | b |
| `docs/diagrams/finding_the_region.md`, `docs/ongoing/FINGERPRINTING.md` | only where they name the two files, `quoteFor` or the whole-section guess | b |
| `docs/ongoing/FREE_WRITING.md` | the paths of protection and replay | a, b |
| `parts/target_layout.md` 103, 104 | the new modules | a, b |

## 11. Who builds it

**Opus, in two pull requests.** One builder can do both, one after the other. Each merges alone and leaves the product working.

**B5a, about a third of the work.** It speeds up today's `replay.js` at once: the page reading and the run walk are its two largest costs.

1. `rawTextOf`; `support/fake-page.ts`; `renew` with its random comparison; `reading-session.ts`. All of `anchoring/`'s suites pass unchanged.
2. `leavesAfter` and `runWalk`, with the comparison.
3. `morph-frameworks`, `region-key`, `caret-offset`, `block-snapshot`, `run-snapshot`.
4. `protect.ts`, `page-guard.ts`; the subscription in the old `replay.js`; the bridge and the forwarder; `protect_vocabulary` and the reading counts.
5. The B5a specs, the `large_review` case for a key, the docs.

**B5b.**

1. The pure modules: `split-pieces`, `record-compare`, `run-view`, `page-check`, `pass-schedule`, `settling`, `mutation-gate`, `bindings`, `leaf-index`. Then the compare run of section 9, before anything is built on them.
2. `replay-context`, `page-changes`, `split-region`, `record-place`, `page-write`, `lost-state`, `probable-place`.
3. `conflict-card`, `conflicts`, `run-conflict`, `place-run`, `apply-run`, `apply-record`, `conflict-answer`, `choice-paint`.
4. `replay.ts`, the bridge, the forwarder; the outcome suite.
5. `index.js` and `onSettled`. The whole-pass run of section 9, then the specs, the counts, the screenshot, the docs.

Do not cut B5b in two. The plain edit and the run share the compare, the conflicts and the writer, and half a replay beside the old one would mean two things writing to the page.

The review reads line by line: `renew`; `apply-record.ts` (R32, R38, R45); `conflict-answer.ts` (R69); `place-run.ts` (R60); `protect.ts` (G7, G14).

**A Linux machine with Chromium is enough** to build it. This comes from reading the specs, not from a run there. Nothing here needs a Mac. Firefox and WebKit stay with the orchestrator at the checkpoint, and matter more than usual for B5a: carets and `selectionchange` differ between browsers.

B5a waits for B4 only for the manifest, the protection doc and `likeness.ts`. B5b needs B4's `bestGuess`, `shared` and `refusesWholeElement`. B11 waits for both.

The builder's contract names these principles: Laziness Protocol, Subtract Before You Add, Minimize Reader Load, Migrate Callers Then Delete Legacy APIs, Redesign From First Principles, Type System Discipline, Test Behavior Not Implementation, Prove It Works; and `PERFORMANCE.md`, read in full.

## 12. Open questions

Each has a recommendation, and the spec is written as if it were accepted.

1. **Keep the page reading between passes?** Then a pass on an unchanged page would read nothing. It needs an observer that always runs and a proof for nodes changed while off the page. Recommended: not here. One reading is about 20,000 page calls. In Node, on a stand-in page and a loaded machine, finding 250 records with one reading took 131 ms of processor time, which says little about a browser. Measure in a browser after B5b, and make it a small slice if it is over the limit.
2. **Let a page that is still drawing put off "lost" for up to 10 seconds (D1)?** Recommended: yes. A false "lost" goes to the agent and costs a round; a true one a few seconds later costs nothing.
3. **The words for a whole-section guess (D3):** `probable: somewhere in this section, words changed`. It keeps the word "probable" first, like every other guess. Recommended: accept.
4. **Rest four times the last pass, at most 2 seconds (D5)?** Recommended: yes. It shows only where a pass takes longer than a frame or two.
5. **A displaced conflict is forgotten at a reload.** That is today's behavior: the page then holds what the file says, and the ordinary compare decides. Recommended: leave it. Saving it would be a new field on the record.

## 13. Orchestrator decisions

All five recommendations in section 12 are accepted, and so is the cut into B5a and B5b, one Opus builder after the other.

- **Question 1.** After B5b, the orchestrator measures a replay pass in a real browser on the 10,000-element page. If an unchanged page costs 50 ms or more, keeping the reading between passes becomes a slice of its own before checkpoint 3.
- **Question 2.** The new limit of 10 seconds is a limit on waiting, not on work: when it is reached, the record is called lost and is still looked for on every later pass.
- **R24.** A record that failed is tried again on the next pass like any other. Its error is logged once for each different message, not once a pass.
- **Carried to B12:** `index.js` `persist` refreshes the whole list for each saved record.
