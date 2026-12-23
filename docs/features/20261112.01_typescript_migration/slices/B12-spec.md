---
read-when: Building or reviewing slice B12 (the page's entry file) of the TypeScript migration.
---

# B12 spec: how Lahe starts on a page, joins its parts, and goes away

This slice converts `src/layer/index.js` (2,676 lines). It reads the script tag, builds every part of the page's side, joins them, starts them, and takes them down. It is a rebuild to the behavior below, test first, not a translation. After it no old layer file is left but the forwarders.

Written against `5538e524` (`ts/b12-entry`). B11b, B11c and B11d were being built; `B11b.md` did not exist yet. B12 is built after B11d, and its line numbers for `index.js` are those of this commit.

Words used here: **the host** is the one element that holds everything Lahe draws. **A pass** is one run of replay over the records. **Held** is the Hold switch. **The queue** is the stored list of events the server has not accepted. **Placed** means that the first pass has put the saved edits back.

## Contents

1. Scope. 2. Behavior. 3. Order: what must come before what. 4. What stays public. 5. Cost, and the load in pieces. 6. Limits. 7. Words on screen and in no record, and the reverse. 8. Module design. 9. Tests. 10. Old against new. 11. Differences. 12. Security. 13. Comments and docs. 14. What was carried in, and the board. 15. Order of work, and the cut. 16. Open questions. 17. What was run.

## 1. Scope

### New modules

"Pure" means no DOM type and no global: a Node test hands it everything. "Wiring" means that it holds no rule a test could turn round, only calls in an order. All paths are under `src/browser/review-layer/`.

| Module | Its one job | Kind | Part |
| --- | --- | --- | --- |
| `boot/script-config.ts` | what the script tag says, and what a missing or bad value means | pure | a |
| `boot/frame-rule.ts` | a page inside a frame does not start | pure | a |
| `boot/this-page.ts` | which page this is now, and whether it changed | pure | a |
| `storage/page-store.ts` | the store, showing this page's records only | pure | a |
| `review/record-book.ts` | the list that replay, the load and the style panel read, one record changed at a time | pure | a |
| `review/after-save.ts` | what follows a saved change: queue it, then draw it | rule | a |
| `review/sync/never-queued.ts` | which saved records the queue never got | pure | a |
| `boot/access.ts` | when comment and edit keys work: placed, held by this window, not presenting | rule | a |
| `boot/surface-keeper.ts` | the host is on the page, and comes back with its scroll and focus | rule | a |
| `boot/reader-activity.ts` | whether someone just touched the page | pure | a |
| `rail/rail-chords.ts` | the two chords for the rail, and where the focus goes | rule | a |
| `rail/style-desk.ts` | the Document style panel's list, names and one request | rule | a |
| `review/review-ends.ts` | "Review here instead", and ending a review | rule | a |
| `review/show-place.ts` | a click on a card goes to its place; open marks are painted again | DOM | a |
| `review/reload/changed-marks.ts` | the marks on what the agent changed | DOM | a |
| `review/check-once.ts` | the page check asks once for each record in a load | rule | a |
| `boot/old-address.ts` | comments made at this page's old address | rule | a |
| `boot/reader-place.ts` | the kept style, then the reader's place after a reload | wiring | a |
| `boot/loading.ts` | the load in pieces: what comes first, and how long a piece may take | pure | b |
| `boot/page-breath.ts` | the browser's next task | DOM | b |
| `boot/one-copy.ts` | one copy of the script on a page | pure | c |
| `boot/public-handle.ts` | what `window.__lahe` shows | wiring | c |
| `boot/boot.ts` | builds, joins and starts the parts; takes them down | wiring | c |
| `main.ts` | the entry: one copy, start from the tag, `window.LAHE` | wiring | c |

`boot.ts` is the only long one. If it passes 300 lines, the callbacks handed to `createSync` go to `boot/sync-joins.ts`. No file may pass 400.

### Other files that change

| File | Change | Part |
| --- | --- | --- |
| `boot/inject.ts` 91, 101, 170, 186 | asks the keeper whether the host is there, not the page for an id (H2) | a |
| `protection/surface.ts` | does not make a second host while the first exists; a page element with Lahe's id is not Lahe's (H3, H6) | a |
| `protection/highlight.ts` `paint` | answers null and reports once, where the browser has no Highlight API; today it throws (F3) | a |
| `src/contract/failures.ts` | one code, `HIGHLIGHTS_UNSUPPORTED` (F3) | a |
| `review/lost-state.ts` 48 | the badge of a lost record is asked for on every pass, as `card-marks.ts` already allows (R9) | a |
| `rail/tabs/done.ts`, `done-cards.ts`, `rail/tabs/edits.ts` | a dropped row releases its card (P4) | a |
| `review/reload/block-scan.ts` | `createPathReader` is the only path reader left; `blockPath` goes | a |
| `review/sync/sync.ts` | queues what was never queued, at the start and when an answer comes (R6) | a |
| `rail/rail-types.ts`, `rail.ts`, `rail-draw.ts` | one new member, `expectCards(counts: Readonly<Record<TabName, number>> or null)`: while it is set, the tabs and the pill draw these numbers in place of the cards' own tally. `boot.ts` sets it from the book at the start and after each saved change, and clears it when the load is in (L7). Not tried | b |
| `rail/empty-pane.ts` 24 | stops at the first block with content (L8) | b |
| `contract/flush.ts` | `fitsKeepalive` goes; the number stays, the server's comment and a spec read it | c |
| `scripts/build-layer.js` | one entry, `main.ts`, no registrations, no guard text | c |
| `src/shared/manifest.js` | `LAYER_FILES` becomes one entry; `index.js` is a forwarder | c |
| `test/support/layer-tools.ts` (new) | what tests read inside (section 4) | c |

### Dropped, because nothing uses it

Found by a search of `src/`, `test/`, `scripts/` and `skills/`, then opened.

| Dropped | Why |
| --- | --- |
| `boot`'s options `store`, `rail`, `comments`, `sync`, `editing`, `zoom`, `exporter`, `styleSwitch`, `onRemount`, `frames`, `start`, `notes`, `documentPage` | no caller passes one. The five that boot by hand pass `review`, `token`, `helper`, `startSync` only |
| `ensureRoot`'s rebuild path (`comments.closeAll`, unmount all, mount again) | it runs only when the host is missing and nobody holds the node. The node is always held |
| the `typeof x === "function"` tests around parts of Lahe | the types say it |
| `handle.revertCheck`, `handle.paintWhatChanged`, `handle.protect`, `handle.merge`, `__lahe.statusLog` | no reader |
| `storage/merge.ts` in the page's file | no caller (`LAHE-merge-has-no-caller`). The file stays for the owner's decision; the bundle no longer carries it |
| `contract/protocol.ts` in the page's file | a barrel that only old files and tests read |
| the Node branch of `index.js`, and its comments (72 KB of 123 KB) | section 13 |

`setTurnTime` was said to have only `overlay.js` as a reader. That is out of date: `rail/card-node.ts` calls it. It stays.

## 2. Behavior

Each statement gets at least one test. "**New**" marks a difference, with its number in section 11.

### Whether to start

- **A1.** The tag is read from the running script, else from the first `script[data-lahe-review]` on the page. An option given to `boot` wins over the tag. A missing server address is `DEFAULT_HELPER_ORIGIN`.
- **A2.** `aliases`, `pathAliases` and `spellings` are JSON lists. A value that is no list, or longer than `ALIAS_MAX`, is an empty list. An entry that is not a plain loopback origin, an absolute path (`isPathAlias`) or a spelling (`isSpelling`) is left out.
- **A3.** `notes` and `documentPage` are true for their one value only. `start` is hidden for `hidden`, in any case of letters. `frames` allows for `allow`, in any case.
- **A4.** A page in a frame does nothing: no host, no listener, no storage, no request. `LAHE.layer.skipped` is `"framed"`, and `boot` answers `{ booted: false, skipped, reason, version }`. A `top` that throws when it is read is a frame. No `top` is not a frame. This is asked before the review id, so a frame with no id is silent.
- **A5.** `boot` with no review id throws, and names the attribute. The page's own start with no tag does nothing and says nothing.
- **A6.** The page's own start runs when the document is parsed. A second `boot` gives the first one's handle.
- **A7.** One copy runs on a page. A second script does nothing at all while a copy runs, or while one waits for the document to be parsed. A waiting copy that then did not start does not stop a later one. After a teardown a new copy may start.
- **A8. New (D1).** A start that throws takes down what it built: no host, no listener, no timer is left, `window.__lahe` is not set, and the error reaches the console. Today a rail with no working button stays on the page.
- **A9.** There is no refusal of an address that is not loopback. A page opened from disk starts.

### What is on screen, and what can be typed

- **L1. The first task** reads the tag, puts a kept style on, builds the rail's frame, the note box and the queue's status, binds comment gestures, and starts the sync client. Cards are not drawn in it. The tab numbers and the pill show the whole count at once (L7).
- **L2. The first pass** runs at the next frame, or after 50 ms in a page that is not painted. It puts back saved edits, deletions, blocks and decisions only, so that they are on screen first.
- **L3. New (D2).** Edit gestures are bound in the task that ends the first pass, not before. Until then an edit chord does what it does on a page without Lahe. With no saved record that writes to the page there is nothing to overwrite, and they are bound in the first task. *Why:* a block opened before its saved edit was put back is read as the page has it, and the next key saves that over the reviewer's words. Shown: a record "... FIRST" became "... SECOND", at revision 2, with FIRST in no record.
- **L4.** Comment gestures work from the first task. A comment made while cards are still coming is saved, queued and drawn at once, like any other.
- **L5. New (D3).** The rest comes in pieces, each its own task: a pass over all records; the first reading of the page's blocks; the marks of open comments; the cards, Active first, newest first, then Done.
- **L6.** Naming a record brings it in. A reply, a badge or a notice from replay, a conflict, a click on a toast, "Your version is back", a rail put back with a card in focus: each draws that record's card before it does anything else, whatever piece the load has reached.
- **L7.** While cards come, a tab's number and the pill count records, not drawn cards. The rail counts its cards, so it is told the numbers until the load is in (`expectCards`, section 1). The end of a review, Copy and Export read the whole store at any time, so they never see half a load.
- **L8.** The rail asks whether the page is empty only until it finds one block with content. Today that reads every block, 50 to 64 ms of the first task.
- **L9.** The rail as it was before Lahe's own reload: open or closed, and its tab, in the first task; scroll and focus once that tab's cards are in, unless the reviewer has scrolled or typed since.
- **L10.** Fixed until everything is in: `settled()` is false. It is true when the settling window has ended **and** the load is in.
- **L11.** A hidden page loads too. The pieces do not use timers, which a hidden page gets once a second.
- **L12.** A page with at most 30 records draws its cards in the first task, as today, so a small review never fills in front of the reader. The rest of the order is the same.

### When a part cannot start

- **F1. Site storage is blocked.** Lahe starts, comments work until the page goes, and nothing says that they will not last. As today (board row `LAHE-blocked-storage-says-nothing`).
- **F2. Storage is full.** Lahe starts and shows what is stored. The first refused save raises the chip.
- **F3. New (D4).** A browser with no Highlight API: Lahe starts, and comments, edits and the agent's answers work. No mark is painted, and one chip says so. Today the first comment throws, and every load after it leaves the page with a dead rail and nothing sent.
- **F4.** A policy that blocks requests: the rail works, the chip is the sync client's, and work stays in the browser.
- **F5.** One record that cannot be drawn or painted does not stop the others. It is said once in the console.
- **F6.** The client that talks to the server answers late or not at all: nothing on the page waits for it. Only "read this tab's answers" and committing a crashed edit wait for the claim.

### The host

- **H1.** One host, closed. It is Lahe's by the node that was made, not by an id.
- **H2.** A page change that leaves the host off the page puts **the same node** back. Open boxes, their words and the caret position are the same objects.
- **H3. New (D5).** While the host exists off the page, nothing builds a second one: whoever asks for the surface gets the first. Today a caller that asks in the moment between makes a new empty host; the check by id then finds it, and the rail is gone until a reload, while `isMounted()` says true. Shown.
- **H4. New (D6).** The pane's scroll, and the focus and selection inside the rail or a box, come back with the host, unless the page took the focus somewhere itself. The scroll and focus are noted at each scroll and focus change inside the root, because the browser drops both before anyone is told.
- **H5. New (D7).** A page that takes the host out again each time: five times at once, then Lahe waits 250 ms, 1 s, 4 s, then 15 s between tries, and goes on trying. The count starts again after 15 quiet seconds. Today both sides answer each other without an end inside one task: 3,000 rounds in 2.2 s with not one timer run, so the page is frozen for good.
- **H6. New (D8).** A page element with Lahe's id does not stop the start. Today it throws and nothing runs.

### Moving inside an app

- **P1.** A remount clears the listeners it is about to bind, puts the host back, reads which page this is, binds what may be bound, reads the store, and asks for a pass. In that order, in one task.
- **P2.** The page is read before anything is bound, so a comment made next carries the page it is on.
- **P3.** `rebind` does not bind keys in a window that lost the review, while presenting, or before the first pass.
- **P4. New (D9).** After a move to another page, no card, mark or number of the page that was left stands. That includes Done cards, hand edits and highlights. Records are not touched. Coming back shows them again. An open box stays open with its words, and saves them for the page it was made on.
- **P5. New (D10).** After a page swaps its whole `<body>`, saved edits come back without a reload, now and at later changes. Replay and Lahe's observer are given the document, not the body of the start.
- **P6.** A remount on the same page draws only cards that changed. Today it names every card: 403 calls and 1,821 storage reads at 400 records.
- **P7.** A visit that brings two signs (`pushState`, then `turbo:load`) runs two remounts, as today. The second finds nothing to do.
- **P8.** A page that comes back from the browser's page cache is a remount.
- **P9.** The rail takes the page's light or dark ground again at every remount, and asks again whether the page uses the house style.

### Who may write: another window, and Present mode

- **W1.** Comment and edit keys are bound exactly when the page is placed, this window holds the review, and the reviewer is not presenting. One function decides, and every change of one of the three goes through it.
- **W2.** Losing the review: the chip goes, boxes close with their words saved, keys are unbound, an open edit ends as B11 says, controls lock, the panel shows. A second refusal only draws the panel again. The highlights and the rail stay.
- **W3.** Getting it back: keys as W1, the note box is there again, controls unlock, panel and chip go, edits that a dead page left as drafts are committed and put on the page, and **last** the clash message is asked for again.
- **W4.** Presenting hides the rail, the marks and the zoom button, closes boxes and unbinds keys. The sync client, the claim and the reload guard go on. Coming back paints the marks, tells what was answered meanwhile, and asks for the clash message.
- **W5.** A page that starts hidden never binds its keys. Today it binds and unbinds them.
- **W6.** "Review here instead": the browser's lock first, then the server, because the two refuse for different reasons. Still refused: the panel, when read-only; else the chip. No answer from the server raises nothing in a window that holds the review.
- **W7.** The chord that shows the rail again works in every state. While presenting it is the only key Lahe takes.
- **W8.** In a read-only window a comment or edit chord is taken and the panel pulses.
- **W9.** The rail chord opens on the first control and gives the focus back on closing, but only if the focus was in the rail. A focus holder that is gone gives it to the body.

### After a change is saved

- **R1.** A saved change is queued, then drawn. So a card never says Ready while its event is held.
- **R2.** The order for each kind is in section 3. No caller outside `after-save.ts` draws a card for a change it queued.
- **R3.** Only the changed record is read again. The list replay reads is the same list with that one entry replaced, added or taken out.
- **R4.** A record that replay changed (lost, found again, Keep mine) is written, queued as `existing`, then drawn. **New (D11):** today it is drawn before it is queued. When storage is full the card shows what replay found, a chip says why it will not last, and nothing is queued.
- **R5.** Nothing that follows a save stops what called it. A refused queue is a chip, never an error out of a timer or a key.
- **R6. New (D12).** A record that was saved and whose event the full storage refused is queued later: when the next answer comes from the server, at the next save that lands, and at the next load. Shown today: a comment is saved as Ready, the queue refuses its events, storage gets room, and the agent never hears of it. The card says Ready for good.
- **R7.** A deleted comment: its card goes, `deleteItem` is queued, a decision's mark goes. The Hold count is right at once. (It is already: section 14.)
- **R8.** Taking an edit back puts "You took this back. The agent is asked to remove it from the source." on the card it takes back.
- **R9. New (D13).** A record that is still lost after a reload shows its badge. Today the badge is set only when the loss is news, so after a reload the record says lost, `review.json` says lost, and the card says nothing.
- **R10.** "Mark as done" closes only what `canClose` allows and only in a window that may write: written, `closeItem`, drawn, tabs refreshed, the decision's mark painted.
- **R11.** A press on a decision: queued, drawn, both tabs, the mark on its group. A group says "kept" while its own ready event for this revision is in the queue, and that alone.

### Answers

- **N1.** Accepted answers are first compared with undone edits, then folded by the Done tab, then the decisions are painted, then the Active tab is refreshed, then the style panel. The Done tab before the Active tab, in one task.
- **N2.** The open tab is read when the claim is answered.

### After the page has settled

- **Y1.** Marks of open comments are painted again, but not a handled one's and not one whose box is open.
- **Y2.** The page check runs once, and once more if the server first says later that the source can hold an id. It asks for each record at most once in a load. A window that may not write skips it; **new (D14)**: it runs when the window gets the review.
- **Y3.** What the agent changed is marked, only after a reload that Lahe made for a new file. Not marked: over 4,000 blocks; the page's own movers; blocks hidden from sight; a block being edited or with an open box.
- **Y4.** Then this page's blocks are noted for the next reload.

### Leaving, reloading, going away

- **Z1.** Lahe's own reload waits while an edit is open, a box is busy, **an edit holds words that storage refused (new, D15)**, or a trusted key, press, wheel or touch was within ten seconds.
- **Z2.** Before the reload saves its reading, a scan that is owed is taken.
- **Z3.** The kept style goes on before the reader is put back. **New (D16):** the reader is put back when the style has landed, however long that takes, and not after 1.5 seconds. If the reader scrolled, typed or pressed first, they stay where they are.
- **Z4.** `teardown` stops the sync client first (it gives the review back), then the load, the observers, replay's timers, the owed scan, protection, editing, zoom, comments, tabs, rail. It removes `window.__lahe` if it is this copy's.
- **Z5. New (D17).** After a teardown no listener of Lahe is left. Today five are: four that watch for activity and the rail chord. The chord then still takes the page's key, and after a second start it switches both rails.
- **Z6.** `boot` after `teardown` on the same page starts as on a fresh one, with the same records.

## 3. Order: what must come before what

"Type" says whether the wrong order can be written at all.

| # | First | Then | If swapped | Test | Type |
| --- | --- | --- | --- | --- | --- |
| O1 | frame rule | review id | a frame without an id throws in a window nobody looks at | `framed_boot` | no: 4 lines, read them |
| O2 | the kept style | the reader's place | the reader lands by the wrong layout | `style_switcher_keep` | `putReaderBack` does both |
| O3 | the rail is mounted | tabs are made | `tabBody` gives null and a tab draws nothing | `agent_replies` | a tab takes a host; hand it `HTMLElement`, not null |
| O4 | tabs listen to comments | `after-save` listens | the Done tab folds a waiting answer over the newer record | `done.test.ts` | no: order test |
| O5 | the record is stored | its event is queued | the server confirms words the browser does not have | `comment-records.test.ts`, `edit-records.test.ts` | no |
| O6 | the event is queued | the card is drawn | the card says Ready while held | new `after-save.test.ts`, `rail_hold` | **yes:** `drawQueued` takes a `Queued`, which only `queue` makes |
| O7 | the record's list is updated | anything reads it | a pass runs one record behind | new `after-save.test.ts` | no |
| O8 | edits are back on the page | edit keys are bound | saved words are overwritten (L3) | new case 2 | `access.placed()` is called in one place |
| O9 | protection and replay are configured | the first pass | the commit pass has no records | `replay_branches` | no |
| O10 | the edit rows exist | Done is refreshed | Reopen stays at the top of a handled edit's card | `edits_tab` | no |
| O11 | all parts exist | `sync.start()` | an answer finds no Done tab | `agent_replies` | `const`: the compiler refuses use before it is made |
| O12 | the claim is answered | `readOpenTab`, `recoverWithdrawn` | a read-only window marks answers as read | `rail_second_window` | no |
| O13 | which page this is | bind, then merge | a comment carries the page that was left | `multi_page_review` | `bind` takes `page.now()` |
| O14 | listeners cleared | bound again | they pile up | `living_in_the_page` | in `inject.ts` |
| O15 | Done folds an answer | Active is refreshed | the caret is lost with "Add another message" | `one_reply_box` | no: order test |
| O16 | an owed scan is taken | the reload saves | the reviewer's edit is marked as the agent's | `page_script` | no |
| O17 | the queue is drained | the end event | the last words miss the end | `end_review` | in `sync.endReview` |
| O18 | the browser's lock | the server's claim | the button cannot work with no server | `takeover_walk` | `takeReviewHere` does both |
| O19 | the highlight stylesheet | the first paint | the page reading is thrown away in the middle | none; read | `repaintOpen` does both |
| O20 | `sync.stop()` | everything else in teardown | a late answer reaches parts that are gone | new case 9 | no |

`Queued` is an object with a key that `after-save.ts` does not export. No cast is needed to make one, and nobody else can. Tried: `drawQueued(rail, item)` and `drawQueued(rail, { item })` are refused. In the same way a `Store` is not a `PageStore`.

**The `var` that hid the order.** The old file reads `handle`, `tab`, `settledOnce`, `styleList` and `sync` in functions made before them. With `const` the compiler catches a direct use, not one inside a function that runs too early. Three run early today: `nameOf` in `styles.restore()`, and `isReadOnly` and `sync` in the tabs' `mount`. `boot.ts` makes `access` before the tabs, and `style-desk.ts` answers null for a name it does not know yet.

## 4. What stays public

### `window.LAHE`

The page's file sets two things: `version` and `layer`. `layer` has `VERSION`, `boot`, `booted`, `skipped`, `SKIPPED_FRAMED`, `isFramed`, `frameDecision`, `readScriptConfig`, `resolveConfig`.

Everything else on `window.LAHE` is there for tests. No page, server file, script or skill reads it (searched: `src/service`, `src/server`, `src/cli`, `scripts/`, `skills/`, `docs/ongoing`). The Library page's file puts nothing there. So the inner names leave the shipped file. 49 browser specs, 7 fixture scripts and 4 support files read them. They read three kinds of thing:

| They read | Examples | From now on |
| --- | --- | --- |
| **what a running copy is doing**, on a page that booted | `replay.isSettling`, `quietPassPending`, `conflictIds`, `conflictFor`, `counters`, `runPass`, `noteSettling`, `resolveConflict`, `schedule`; `protect.counters`; `sync.stableBlocks`, `lastSteady`, `lastReloadRestore`; `highlight.shared` | `__lahe.handle.replay`, `.protection`, `.reload`, and `.comments.highlights`, which is there today |
| **a pure function or constant** | `record.newItem`, `record.pageFrom`, `protocol`, `normalize`, `gestures`, `failures.failure`, `zoom.MARGIN`, `comments.POPOVER_KEYS`, `overlay.TAB` | `toolsBundle()`, below; or the spec requires the module in Node and passes the value in |
| **a part, on a page where nothing booted** | `comments.createComments`, `store.shared`, `overlay.createRail`, `editing.createEditing`, `anchor.mint`, `blocks`, `pointing.bestGuess`, `protect`, `replay.configure` | `toolsBundle()` in place of `layerBundle()` |

`test/support/layer-tools.ts` imports `main.ts`'s own modules and sets `window.LAHE.<name>` with today's names. esbuild builds it in memory, beside the layer, in `test/browser/support/bundles.js`. In one file each module exists once, so a spec that boots and reads `LAHE.replay` from this file reads the running copy. Bodies of the specs stay as they are; what changes is which file they load.

| Where the page gets the script | Which file |
| --- | --- |
| `page.addScriptTag({ content })`, and `support/comment_page`, `protect_page`, `replay_run_page` | `toolsBundle()` |
| a fixture page with `/dist/lahe-layer.js` from `startStaticServer` | the static server answers that path with `toolsBundle()`. It also stops these specs from testing a stale `dist/` |
| `withLayer`, and a real server | the shipped file. The specs that read inner state use `__lahe.handle` (`change_highlight`, `probable_place`, `steady_reload`, `reveal_deck`, `free_writing_flow_fix_rail`); those that need a pure function require it in Node (`agent_replies`, `free_writing_seams`, `quote_expand`, `window_goodbye`, `takeover_walk`, `paragraph_break`, `style_switcher`, `selection_popover`) |

**Two traps.** `page_script.spec.js` 267 replaces `LAHE.sync.blockTextsIn` to see when the page is read. A module's function cannot be replaced from outside; the case counts reads of `textContent` in place of it. `export_stub.js` puts its stand-in at `LAHE.export`, which `edits.ts` no longer asks for since B7b. Find out what still uses the stub, and drop it if nothing does.

`large_review` replaces methods on objects of the handle (`rail.upsertCard`, `doneTab().refresh`) and counts the calls. So the new code calls them through their object, `rail.upsertCard(...)`, and does not pass the bare function on.

### `window.__lahe`

Readers are counted as files under `test/`, `scripts/` and `skills/verify-lahe/` that hold the name.

| Name | Readers | |
| --- | --- | --- |
| `booted` 93, `handle` 84, `items` 82, `rail` 63, `focusedBoxQuote` 50, `isEditing` 46, `counters` 35, `itemById` 34, `editState` 31, `review` 21, `interactionBusy` 18, `status` 16, `failures` 16, `replayNow` 16, `cardIds` 11, `flaggedIds` 9, `store` 6, `allItems` 6, `present` 6, `rootId` 6, `style` 5, `itemForElement` 5, `pickMode` 5, `page` 4, `settled` 3, `stylePanel` 3, `listenerCount` 3, `remount` 3, `exporter` 3, `startSync` 2, `teardown` 2, `focusedBoxText` 2, `listenerGroups` 2, `version`, `choices`, `emphasizedText`, `lastPass`, `lastRemount`, `remountLog`, `merge`, `sinceInteraction` 1 each | | keep |
| `statusLog` at the top level | 0 (one on the handle) | drop at the top level |
| `handle`: `sync` 42, `comments` 29, `editing` 27, `doneTab()` 18, `rail` 15, `store` 14, `tab()` 12, `review` 10, `editsTab()` 4, `changedBlocks` 3, `counters` 3, `styleList` 2, `allStore` 2, `page` 2, `injector` 2, `zoom`, `styleSwitch`, `choices`, `items`, `remount`, `statusLog`, `interactionBusy` 1 | | keep |
| `handle.config` | 0 | keep, **without the token** (D18) |
| `handle.replay`, `handle.protection`, `handle.reload` | new | what moved from `LAHE` |
| `counters`: 17 of replay, remounts and the load, and protection's 5 | 1 to 24 | keep, as getters over the live numbers |

`skills/verify-lahe` reads `booted`, `version`, `review`, `rail`, `editState`, `stylePanel` and `choices`. A person at the console has the same names.

`tab()`, `doneTab()` and `editsTab()` stay functions, though the tabs are now made once. Specs call them.

### How the file is built

- One entry, `src/browser/review-layer/main.ts`, `format: "iife"`. No generated registration, no `lahe-register:`, no `modules` or `registers`, no check that two modules export one name, no external `require`.
- The version is a content hash, so it cannot be known before the build. `main.ts` reads one constant, `declare const LAHE_BUILD: string`, which esbuild's `define` sets to a fixed 19-character placeholder; the build then hashes the text and replaces the placeholder in it. In Node, where nothing defines it, `typeof LAHE_BUILD === "undefined"` gives `0.0.0-dev`. The banner stays, `window.LAHE.version` keeps its form `x.y.z+12 hex`.
- **The guard moves into `main.ts`.** It was in the build because every module registered itself before any could run. When nothing registers, a module that is only evaluated changes nothing outside. That must be held: a test runs the file twice in a `vm` page with recorders on `window`, `document`, `history` and storage, and the second run may only read `__lahe`, `__laheStarting` and `document.readyState`. *One thing to settle:* `storage/store.ts` and `rail/rail.ts` make a `shared` store and rail as they load, and the store writes a window id. Drop both when nothing imports them (`comments.ts` 111 falls back to the store: make the option required). `highlight.shared` and `listeners.shared` touch nothing at load.
- The file gets smaller: 1,342,269 bytes today (322,782 gzipped). The modules that `index.js` and `editing.js` import come to 962,233 without the two. With their code and no comments (51 KB and 135 KB) that is about **1.15 MB, 14 percent less**. This is an estimate; the builder writes the real number down.
- `check:layer`, `dist/lahe-library.js` and the pinned esbuild do not change.

## 5. Cost, and the load in pieces

### Counted today

400 records, 200 open and 200 done, on `large-review.html` (10,000 elements), real start, no server, Chromium, one 4-core Linux machine. "Whole list" is how often a copy of all records was filtered. Storage reads include the two short stamp reads that each question to the store costs.

| Path | Whole list | Cards named | Storage reads | Storage writes | Attributes read | Long task |
| --- | --- | --- | --- | --- | --- | --- |
| A key in a comment box | 1 | 2 | 31 | 4 | 82 | none |
| Closing that box | 4 | 0 | 26 | 0 | 2,814 | none |
| A comment made and sent | 9 | 6 | 72 | 13 | 4,537 | none, 22 ms |
| A key in an edit | 1 | 2 | 620 | 4 | 426 | none |
| A commit | 4 | 2 | 647 | 4 | 16,332 | none |
| One changed paragraph | 0 | 0 | 609 | 0 | 0 | none |
| One answer | 5 | 2 | 24 | 3 | 1,505 | none, 6 ms |
| A remount, same page | 1 | 403 | 1,821 | 0 | 10,486 | none, 11 ms |
| Nothing for half a second | 0 | 0 | 0 | 0 | 0 | none |

- **609 reads for one paragraph:** after each pass replay asks `hasItem` for each open record, and each question reads two stamps and an index. It grows with the open records. The same reads are in "a key in an edit", whose quiet pass was in the count.
- **16,332 attributes in a commit** are the owed scan of all blocks, in its own task (B11e).
- **A poll tick** was not counted here: `large_review` holds it at two reads, and `index.js` adds none.

### What the new code does

| Path | New | Held by |
| --- | --- | --- |
| Any saved record | the book reads **that one record**; no copy of the list. The tabs' own refresh still reads the list once | `record-book.test.ts`; `large_review`: whole lists per key 0, per saved comment at most 4 |
| A pass | the book answers `isInReview` from one set of ids, made when the whole store's list changed. 609 reads become at most 10 | `large_review`, new case: storage reads in a pass at 100 and 300 open records are equal |
| A remount, same page | one reading of the list; tabs compare and draw nothing | new case: 0 cards named, at most 30 storage reads |
| 100 records lost at once | 100 single reads, not 100 whole lists | `after-save.test.ts` |
| Marks after a reload | one `createPathReader` for all changed blocks | `changed-marks.test.ts`: siblings read at most once |

A list that takes one record at a time was run against one read whole: 300 lists of 200 random saves, removals and moves, 60,000 steps, no difference. The list keeps the store's order: a changed record stays at its place, a new one goes last.

### The load

One start was two tasks here, **120 to 292 ms** and **115 to 207 ms**. (`PERFORMANCE.md` has one of 0.7 s, on the owner's machine and before B8b.) A profile of the first:

| Work | About |
| --- | --- |
| finding 200 open comments to paint them, on a reading of the page that is then thrown away | 68 ms |
| drawing 400 cards, 14,600 nodes | 60 ms |
| the empty-page question, over every block | 50 ms |
| the browser's first layout | 55 ms |
| the first reading of all blocks | 15 ms |

The second is the first pass. It reads the page **again**, because the first reading was nobody's to keep.

**The plan was tried,** as a patch to a scratch copy of the old file: the first pass over edits, then a pass over everything, then block texts, marks and cards in pieces of 12 ms.

| | Longest tasks, three loads |
| --- | --- |
| Today | 292 and 207; 276 and 207; 179 and 120 |
| Pieces, but one pass and the marks before it | 101; 79; 97 |
| Pieces as below | 61 and 50; 58 and 56; 60 |

The same 400 cards, 200 and 200, and 200 marks came out. What is left over 50 ms is the first task, and L8 was not in the trial: it takes 50 of its 60 ms.

**The pieces:**

| Piece | Work | A piece can be cut |
| --- | --- | --- |
| 1. first task | L1 | no; about 15 to 30 ms after L8, plus the browser's layout |
| 2. `edits` | the first pass, over records that write to the page. It begins the kept reading of the page (about 43 ms once) | no |
| 3. `places` | keys for editing; a pass over all records, on that reading (about 30 ms for 200) | no; see below |
| 4. | this page's block texts (10 to 15 ms) | no |
| 5. `marks` | open comments painted, each found on the kept reading | after each comment |
| 6. `open cards`, `done cards` | records let in, tabs refreshed | after each step; the step doubles after a piece under 6 ms and halves after one over 12 |
| 7. `in` | all let in; scroll and focus of a restored rail; `whenIn` | |

- **The tabs do not change,** and the rail by one member (section 1). They get a store and a comments object whose lists leave out what is not in yet (`loading.admitted`). They draw only what changed, so each refresh draws the new ones. **Only the two list readers are narrowed.** `readItem` answers for every record, and `editing` and `comments` get the full store: an editing surface that cannot see a record would make a second one for the same block.
- **Specs that read cards right after `booted`** go on working, because their pages are under L12's 30 records. `large_review` and `start_and_stop` wait for `settled()`. A spec that presses the edit chord right after a reload with a saved edit has to wait for the first pass: look for these with the lists of section 9 before anything else in part b.
- **A fixed step of ten is too slow.** With the processor slowed six times, 400 cards took more than two and a half seconds, because every refresh compares all cards already in. Hence the doubling.
- **`nextTask`** is a `MessageChannel`. A timer runs once a second in a hidden tab. Input still comes between two messages.
- **What a person sees.** The page at once. Their edits at the next frame. The rail's frame with the right numbers, the note box, and Active cards from the top, newest first; on this machine all within half a second. Then marks. Done fills behind its tab. If they open Done early, it fills in front of them.
- **No typed word can be lost.** Typed in a comment: the comment surface has the full store and is bound in piece 1. Tried, slowed six times, five loads each at five moments of the load: a comment by the real chord and seven keys. All words were in the box and in one record, every time, in the old file and in the pieces; the keys were answered in 545 to 770 ms against 817 to 2,452. Typed in an edit: not possible before piece 3 (L3), and from then on the page shows the saved words.
- **A pass over many hundred open records** can pass 50 ms in piece 3 on a slower machine. It can be cut only inside replay, which keeps answers between passes by "used in the last pass". It is not cut here: open question 3.

**The first drawing of the Done tab** (about 220 ms at 400 records in B8b's count) needs no slice of its own. Piece 6 is that step: no task of it was long in the trial. Drawing a Done card's inside only when its pane is shown would save nodes, but a card's words are what the pane's search and the folded line read, so it would add a state "there, but empty" to both. Recommended: do not do it.

### `large_review` cases

Keep all 37. Change: "loading a large review has no task near the old freeze" from 1,200 ms to the file's own `LONG_TASK_LIMIT_MS` (100), once L8 is in. Add: storage reads in a pass at two sizes; whole lists per key and per saved comment; a remount on the same page; the load draws each card once.

## 6. Limits

| Limit | On a machine that is slow and not broken | New |
| --- | --- | --- |
| `INTERACTION_BUSY_MS` 10 s | a reload comes later; every poll asks again | keep |
| `STYLE_RESTORE_WAIT_MS` 1.5 s | **wrong there:** the reader is put back by the old layout, and the style then moves the page under them | gone; wait for `landed` (Z3). It always settles: the stylesheet loads or fails |
| the frame, or 50 ms, before the first pass | the pass comes later, and edit keys with it (L3). Not lost | keep; replay's |
| the settling window, 2 to 10 s | counted from the end of the first pass | keep; replay's |
| 0 ms before a page check asked for by `onStampCarriable` | order only | gone: `check-once` is called when both facts are known |
| `STATUS_KEPT` 200 | a list for specs | keep |
| the owed scan, 250 ms | later, and taken before a reload | keep |
| 30 records drawn at once (L12) | a few more milliseconds in the first task | new |
| `SLICE_MS` 12, step 5 to 80 | a piece that took longer makes the next smaller. Nothing is thrown away or started over | new |
| host fights: 5 at once, then 250 ms, 1, 4, 15 s | a slow page that rebuilds itself five times in 15 s waits a quarter second for its rail | new |
| never-queued records | asked at each answer from the server, only while one is known; and once at a load | new, no timer |
| `CHECK_REOPEN_COOLDOWN_MS`, one minute | replay's | keep |

There is no retry here that starts work over, and no wait after which something is given up.

## 7. Words on screen and in no record, and the reverse

"Shown" was run in Chromium on this commit.

| State | Reached today? | New |
| --- | --- | --- |
| **On screen, in no record** | | |
| Words of an edit that ended while storage was full: the surface was torn down (Present mode, a lost review) | yes, shown: `isEditing()` is false, 0 records, and Lahe's reload may come and lose them | D15: `isBusy` counts what editing still holds. B11d must give it: `editing.waiting()` |
| An edit of a block whose saved edit was not back yet | yes, shown: the earlier words are in no record | cannot be opened (L3) |
| Words typed in the first moments of a load | no | no |
| A box left open on a page that was left | its words are saved for that page, shown | the same |
| **In a record, not on screen** | | |
| A saved edit after the body was swapped | yes, shown: not put back at the swap or at later changes | P5 |
| Every card, after a second host was made | yes, shown | H3 |
| Cards still to come during a load | new, for well under a second here | numbers count records (L7); naming one brings it in (L6) |
| **In a record, and the agent never hears** | | |
| The queue refused what the store took | yes, shown | D12 |
| The page went away with room for the record and none for the event | the same | D12, at the next load |
| **A card says something that is not so** | | |
| Ready, while held | not for comments or edits, shown: they are queued before they are told. For a record that replay changed: drawn first, queued after. The next status line draws it again; with Hold on and nothing else queued, a confirmed comment that went lost read Ready, and the button said that nothing was queued, with its event in the queue, shown | D11 |
| A stale Hold count after a held comment is deleted | **no longer,** shown: 2, then 1, at once. The count asks the store, and the record is gone before anyone is told | a case holds it |
| Nothing, though the record is lost | yes, shown, after every reload | D13 |
| A Done card, an edit's card or a mark of a page that was left | yes, shown: 2 of 3 cards and the mark stay, with 0 records here | D9 |
| "Open" on a card whose answer storage refused | B8a's finding, by reading | the Active tab is told by `applyReplies`; unchanged: a refresh of Done repairs it |
| `isMounted()` true with no rail on the page | yes, shown | H3 |
| Nothing at all works, with a rail drawn | yes, shown: no Highlight API and one open comment | D1, D4 |

## 8. Module design

### Rules every module follows

- The rules of `docs/ongoing/code/README.md`: no `any`, no `as` but `as const`, no `!`, no comment but the header, named exports with explicit types, no exported `let`, a `.ts` imports only `.ts`.
- `boot/` may import from every folder. No other folder imports from `boot/`. So there is no cycle.
- Nothing runs when a module is loaded, except in `main.ts`. (Section 4, the guard.)
- A module that needs a clock, storage or the page's address is handed it.
- Call a part through its object where a spec counts the calls (section 4).
- Use what exists: `tolerateStorageQuota`, `pageFrom`, `pageKeyFor`, `samePage`, `isPathAlias`, `isSpelling`, `paintQuoteOf`, `closeItem`, `canClose`, `isReplayable`, `isRevert`, `endReviewCounts`, `END_REVIEW`, `PDF`, `gestureFor`, `isInsideOverlay`, `withPageReading`, `createPathReader`, `createOwedScan`, `panelView`, `noteWords`, `isWaiting`.

The signatures below were compiled with `tsc -b` under the repository's settings and passed its ESLint rules. With them went a file, not part of the slice, that joins them to the real `createRail`, `createStore`, `createComments`, `createSync`, the three tabs, `createChoices`, `createZoom`, `createExport`, `createConflictToasts`, `install` of `inject.ts` and of `page-guard.ts`, and replay's `configure`, with the real `document` and `window`; `createEditing` was the interface of `B11-spec.md`. **Every part of the page fits as it is typed today.** A builder may add what a test needs; a changed or missing member is a departure to write down.

### Part a, the rules

#### `boot/script-config.ts`

read-when: Changing what the script tag may say, or what a missing or wrong value does.

```ts
import type { PageAddresses } from "./this-page.ts";

export interface TagReader { getAttribute(name: string): string | null }
export interface TagFinder { querySelector(selector: string): TagReader | null }
export interface TagConfig {
  readonly review: string | null;
  readonly token: string | null;
  readonly helper: string | null;
  readonly frames: string | null;
  readonly start: string | null;
  readonly notes: string | null;
  readonly documentPage: string | null;
  readonly from: "currentScript" | "selector" | null;
  readonly aliases?: readonly string[];
  readonly pathAliases?: readonly string[];
  readonly spellings?: readonly string[];
}
export interface BootOptions {
  readonly review?: string;
  readonly token?: string | null;
  readonly helper?: string | undefined;
  readonly startSync?: boolean;
  readonly script?: TagReader | null;
  readonly document?: Document;
  readonly window?: Window & typeof globalThis;
}
export interface BootConfig extends PageAddresses {
  readonly review: string | null;
  readonly token: string | null;
  readonly helper: string;
  readonly frames: string | null;
  readonly startsHidden: boolean;
  readonly notes: boolean;
  readonly documentPage: boolean;
  readonly from: "options" | TagConfig["from"];
}
export declare function readScriptConfig(page: TagFinder | null, script?: TagReader | null): TagConfig;
export declare function resolveConfig(page: TagFinder | null, options: BootOptions, script?: TagReader | null): BootConfig;
```

#### `boot/frame-rule.ts`

read-when: Lahe starts inside a frame, or does not start in one that asked for it.

```ts
export declare const SKIPPED_FRAMED: "framed";
export interface FrameDecision {
  readonly framed: boolean;
  readonly skip: boolean;
  readonly reason: typeof SKIPPED_FRAMED | null;
}
export declare const FRAMED_REASON: string;
export declare function isFramed(win: { readonly top?: unknown } | null): boolean;
export declare function frameDecision(win: { readonly top?: unknown } | null, frames: string | null): FrameDecision;
```

#### `boot/this-page.ts`

read-when: A record carries the wrong page, or a client-side move is read as the same page.

```ts
import type { Item } from "../../../contract/record.ts";
import type { PageLocation, PageView } from "../../../domain/page-identity.ts";

export interface PageAddresses {
  readonly aliases: readonly string[];
  readonly pathAliases: readonly string[];
  readonly spellings: readonly string[];
}
export interface ThisPage {
  now: () => PageView;
  look: () => PageView;
  moved: () => boolean;
  holds: (item: Item) => boolean;
}
export declare function createThisPage(options: {
  readonly location: () => PageLocation;
  readonly title: () => string;
  readonly addresses: PageAddresses;
}): ThisPage;
```

#### `storage/page-store.ts`

read-when: A part of Lahe sees a record of another page, or misses one of this page.

```ts
import type { Item } from "../../../contract/record.ts";
import type { Store } from "./store.ts";

export type PageStore = Store & { readonly isPageStore: true };
export declare function createPageStore(whole: Store, isHere: (item: Item) => boolean): PageStore;
```

#### `review/record-book.ts`

read-when: Replay, a card or the load reads a list of records that is behind the store.

```ts
import type { Item } from "../../../contract/record.ts";
import type { PageStore } from "../storage/page-store.ts";

export interface RecordBook {
  all: () => readonly Item[];
  took: (id: string) => Item | null;
  reread: () => readonly Item[];
  isInReview: (id: string) => boolean;
}
export declare function createRecordBook(options: {
  readonly store: Pick<PageStore, "read" | "readItem">;
  readonly whole: Pick<PageStore, "readItem">;
  readonly reviewId: string;
}): RecordBook;
```

#### `review/after-save.ts`

read-when: A saved change is not sent, or its card says something else than the queue.

```ts
import type { Item } from "../../../contract/record.ts";
import type { EditEvent } from "../editing/edit-records.ts";
import type { ChangeNote, CommentEvent } from "./comment-records.ts";
import type { RecordOptions, Sync } from "./sync/sync-types.ts";
import type { RecordBook } from "./record-book.ts";
import type { Rail } from "../rail/rail-types.ts";

declare const isQueued: unique symbol;
export interface Queued { readonly item: Item; readonly [isQueued]: true }
export interface AfterSave {
  comment: (item: Item, event: CommentEvent, madeOn: Element | null, note?: ChangeNote) => void;
  edit: (item: Item, event: EditEvent) => void;
  placed: (item: Item) => void;
  closed: (item: Item) => void;
  pressed: (item: Item) => void;
}
export declare function postOptions(event: CommentEvent, note?: ChangeNote): RecordOptions | undefined;
export declare function queue(sync: Pick<Sync, "recordItem">, item: Item, options?: RecordOptions): Queued;
export declare function drawQueued(rail: Pick<Rail, "upsertCard">, queued: Queued): void;
export declare function createAfterSave(options: {
  readonly book: RecordBook;
  readonly rail: Pick<Rail, "upsertCard" | "removeCard" | "setCardNotice" | "setCardState">;
  readonly sync: Pick<Sync, "recordItem" | "deleteItem" | "closeItem">;
  readonly write: (item: Item) => "saved" | "refused";
  readonly bindElement: (id: string, element: Element) => void;
  readonly paintChoices: () => void;
  readonly refreshOpen: () => void;
  readonly refreshDone: () => void;
  readonly oweScan: () => void;
}): AfterSave;
```

#### `review/sync/never-queued.ts`

read-when: A change is in the browser and never reached Lahe, though Lahe answers.

```ts
import type { Item } from "../../../../contract/record.ts";
import type { QueuedEvent } from "../../storage/outbox.ts";

export declare function neverQueued(facts: {
  readonly items: readonly Item[];
  readonly queued: readonly QueuedEvent[];
  readonly acceptedRev: (id: string) => number | null;
}): readonly Item[];
```

#### `boot/access.ts`

read-when: Comment or edit keys work when they should not, or are dead when they should work.

```ts
import type { RefusalInfo } from "../rail/rail-types.ts";

export interface AccessFacts {
  readonly isPlaced: boolean;
  readonly isReadOnly: boolean;
  readonly isPresenting: boolean;
}
export declare function mayWrite(facts: AccessFacts): boolean;
export interface Access {
  isReadOnly: () => boolean;
  mayWrite: () => boolean;
  arm: () => void;
  lost: (info: RefusalInfo) => void;
  held: () => void;
  present: (presenting: boolean) => void;
  placed: () => void;
}
export interface AccessParts {
  readonly isPresenting: () => boolean;
  readonly armGestures: () => void;
  readonly disarmGestures: () => void;
  readonly lockCards: () => void;
  readonly showRefusal: (info: RefusalInfo) => void;
  readonly hideRefusal: () => void;
  readonly heldAgain: () => void;
}
export declare function createAccess(parts: AccessParts): Access;
```

#### `boot/surface-keeper.ts`

read-when: The rail is gone after the page changed, or the page and Lahe fight over the host.

```ts
import type { RailState } from "../rail/rail-types.ts";
import type { Surface } from "../protection/surface.ts";

export interface KeptRail {
  read: () => RailState;
  restore: (state: RailState) => void;
}
export interface SurfaceKeeper {
  isOnPage: () => boolean;
  putBack: () => "there" | "put back" | "waiting";
  noteRail: () => void;
  stop: () => void;
}
export declare const PUT_BACK_AT_ONCE: 5;
export declare const PUT_BACK_WAIT_MS: readonly [250, 1000, 4000, 15000];
export declare function createSurfaceKeeper(options: {
  readonly document: Pick<Document, "body" | "documentElement">;
  readonly surface: () => Surface;
  readonly rail: KeptRail;
  readonly clock: { now(): number; setTimeout(run: () => void, ms: number): number; clearTimeout(timer: number): void };
  readonly again: () => void;
}): SurfaceKeeper;
```

#### `boot/reader-activity.ts`

read-when: The page reloads under someone who is working, or never reloads.

```ts
import type { ListenerRegistry, ListenerTarget } from "../listeners.ts";

export interface ActivityEvent { readonly isTrusted?: boolean }
export interface ReaderActivity {
  since: () => number;
  busyMs: (ms?: number) => number;
  isRecent: () => boolean;
}
export declare const INTERACTION_BUSY_MS: 10000;
export declare function createReaderActivity(options: {
  readonly document: ListenerTarget<ActivityEvent>;
  readonly listeners: Pick<ListenerRegistry, "on">;
  readonly now: () => number;
}): ReaderActivity;
```

#### `rail/rail-chords.ts`

read-when: A chord that hides, shows or opens the rail does nothing or takes the page's key.

```ts
import type { ListenerRegistry } from "../listeners.ts";
import type { Rail } from "../rail/rail-types.ts";

export type ChordAct = "present" | "nudge" | "toggle rail" | "the page's";
export declare function chordAct(
  event: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey">,
  facts: { readonly isReadOnly: boolean; readonly isPresenting: boolean }
): { readonly act: ChordAct; readonly preventDefault: boolean };
export declare function bindRailChords(options: {
  readonly document: Document;
  readonly listeners: Pick<ListenerRegistry, "on">;
  readonly rail: Rail;
  readonly isReadOnly: () => boolean;
  readonly isLahes: (node: Element) => boolean;
}): void;
```

#### `rail/style-desk.ts`

read-when: The Document style panel names, asks for or waits on the wrong style.

```ts
import type { Item } from "../../../contract/record.ts";
import type { Rail } from "./rail-types.ts";
import type { DocumentStyleId, StyleList } from "./installed-styles.ts";
import type { StyleSwitch } from "./style-switch.ts";

export interface StyleDesk {
  nameOf: (id: DocumentStyleId) => string | null;
  refresh: () => void;
  load: () => Promise<StyleList>;
  ask: (id: DocumentStyleId) => Item | null;
  list: () => { readonly loaded: boolean; readonly styles: readonly { readonly id: string; readonly name: string }[] };
}
export declare function createStyleDesk(options: {
  readonly styles: StyleSwitch;
  readonly rail: Pick<Rail, "setStyleAvailable" | "setStyleView" | "onStylePanel">;
  readonly records: () => readonly Item[];
  readonly mintNote: (words: string) => Item | null;
}): StyleDesk;
```

#### `review/review-ends.ts`

read-when: Review here instead, or ending a review, says or does the wrong thing.

```ts
import type { Failure } from "../../../contract/failures.ts";
import type { Item } from "../../../contract/record.ts";
import type { EndAnswer, Rail } from "../rail/rail-types.ts";
import type { EditsTab } from "../rail/tabs/edits.ts";
import type { Store } from "../storage/store.ts";
import type { Sync } from "./sync/sync-types.ts";
import type { TakeoverAnswer } from "./sync/window-hold.ts";

export declare function takeReviewHere(options: {
  readonly reviewId: string;
  readonly store: Pick<Store, "claimWindow">;
  readonly sync: Pick<Sync, "takeover">;
  readonly rail: Pick<Rail, "markRefusalPending" | "showRefusal">;
  readonly isReadOnly: () => boolean;
  readonly onFailure: (failure: Failure) => void;
}): Promise<TakeoverAnswer>;
export declare function endReview(options: {
  readonly records: () => readonly Item[];
  readonly sync: Pick<Sync, "endReview">;
  readonly rail: Pick<Rail, "promptEndReview" | "selectTab" | "setActiveFilter">;
  readonly edits: () => Pick<EditsTab, "rowCount" | "exportList">;
}): Promise<EndAnswer>;
```

#### `review/show-place.ts`

read-when: A click on a card goes nowhere or to the wrong place, or open marks do not come back.

```ts
import type { Item } from "../../../contract/record.ts";
import type { Comments } from "./comments.ts";

export declare function showOnPage(id: string, on: {
  readonly document: Document;
  readonly highlights: Comments["highlights"];
  readonly locate: (id: string) => Element | null;
  readonly item: (id: string) => Item | null;
}): boolean;
export declare function repaintOpen(items: readonly Item[], on: {
  readonly document: Document;
  readonly comments: Pick<Comments, "highlights" | "boxFor" | "repaint">;
  readonly hasTime?: () => boolean;
}): number;
```

#### `review/reload/changed-marks.ts`

read-when: A mark for what the agent changed is on a block someone is working in, or slow.

```ts
import type { Comments } from "../comments.ts";
import type { BlockSnapshot } from "./changed-blocks.ts";

export declare function markWhatChanged(before: BlockSnapshot | null, on: {
  readonly document: Document;
  readonly comments: Pick<Comments, "highlights" | "openBoxes">;
  readonly isProtected: (element: Element) => boolean;
}): { readonly marked: number; readonly texts: readonly string[] | null };
```

#### `review/check-once.ts`

read-when: The page check asks twice, or not at all.

```ts
import type { Item } from "../../../contract/record.ts";

export interface CheckOnce { run: () => readonly string[] }
export declare function createCheckOnce(options: {
  readonly body: () => Element | null;
  readonly records: () => readonly Item[];
  readonly stampCarriable: () => boolean | null;
  readonly mayWrite: () => boolean;
  readonly reopen: (id: string) => void;
}): CheckOnce;
```

#### `boot/old-address.ts`

read-when: A page at a stable address lacks comments made at its old one.

```ts
import type { Item } from "../../../contract/record.ts";
import type { HeldRecords } from "../review/sync/held-records.ts";
import type { PageAddresses } from "./this-page.ts";

export declare function asksForOldRecords(hostname: string, addresses: PageAddresses): boolean;
export declare function bringOldRecords(options: {
  readonly read: () => Promise<HeldRecords>;
  readonly mayWrite: () => boolean;
  readonly isHere: (item: Item) => boolean;
  readonly adopt: (records: readonly Item[]) => readonly Item[];
  readonly showOthers: (groups: HeldRecords["others"]) => void;
  readonly adopted: (items: readonly Item[]) => void;
}): Promise<readonly Item[]>;
```

#### `boot/reader-place.ts`

read-when: A reload with a style preview, or without one, puts the reader in the wrong place.

```ts
import type { StyleSwitch } from "../rail/style-switch.ts";

export declare function putReaderBack(win: Window & typeof globalThis, reviewId: string, styles: Pick<StyleSwitch, "restore">): void;
```

### Part b, the load

#### `boot/loading.ts`

read-when: Something is slow, or missing, in the first seconds of a large review.

```ts
import type { Item } from "../../../contract/record.ts";

export interface Breath {
  readonly now: () => number;
  readonly nextTask: (run: () => void) => () => void;
}
export type LoadStage = "edits" | "places" | "marks" | "open cards" | "done cards" | "in";
export interface LoadWork {
  readonly records: () => readonly Item[];
  readonly placeEdits: () => void;
  readonly placeAll: () => void;
  readonly paint: (items: readonly Item[], hasTime: () => boolean) => number;
  readonly drawCards: () => void;
  readonly readBlocks: () => void;
}
export interface Loading {
  start: () => void;
  stage: () => LoadStage;
  isIn: (id: string) => boolean;
  letIn: (ids: readonly string[]) => void;
  admitted: (items: readonly Item[]) => readonly Item[];
  forPass: (items: readonly Item[]) => readonly Item[];
  whenPlaced: (run: () => void) => void;
  whenIn: (run: () => void) => void;
  finishNow: () => void;
  stop: () => void;
}
export declare const SLICE_MS: 12;
export declare function createLoading(breath: Breath, work: LoadWork): Loading;
```

#### `boot/page-breath.ts`

read-when: The load stands still, or freezes the page, in one browser.

```ts
import type { Breath } from "./loading.ts";

export declare function pageBreath(win: Window & typeof globalThis): Breath;
```

### Part c, the entry

#### `boot/one-copy.ts`

read-when: Lahe starts twice on one page, or not at all after a teardown.

```ts
export interface CopyMarks {
  isBooted: () => boolean;
  isStarting: () => boolean;
  setStarting: (starting: boolean) => void;
}
export interface LoadingPage {
  readonly readyState: string;
  addEventListener(type: "DOMContentLoaded", run: () => void, options: { readonly once: true }): void;
}
export type Turn = "run now" | "run when parsed" | "another copy runs";
export declare function takeTurn(marks: CopyMarks, page: LoadingPage, run: () => void): Turn;
```

#### `boot/public-handle.ts`

read-when: Changing what a page, a test or a person at the console can read of Lahe.

```ts
import type { Item } from "../../../contract/record.ts";
import type { PageView } from "../../../domain/page-identity.ts";
import type { conflictFor, conflictIds } from "../review/conflicts.ts";
import type { resolveConflict } from "../review/conflict-answer.ts";
import type * as replay from "../review/replay.ts";
import type { counters as replayCounters } from "../review/replay-context.ts";
import type { counters as protectionCounters } from "../protection/protect.ts";
import type { stableBlocks } from "../review/reload/changed-blocks.ts";
import type { lastReloadRestore } from "../review/reload/reading-place.ts";
import type { lastSteady } from "../review/reload/steady-page.ts";
import type { StyleDesk } from "../rail/style-desk.ts";
import type { Comments } from "../review/comments.ts";
import type { Choices } from "../review/choices.ts";
import type { Exporter } from "../review/export.ts";
import type { Sync } from "../review/sync/sync-types.ts";
import type { Editing } from "../editing/editing.ts";
import type { BuiltRail } from "../rail/rail-options.ts";
import type { StyleSwitch } from "../rail/style-switch.ts";
import type { ActiveTab } from "../rail/tabs/active.ts";
import type { DoneTab } from "../rail/tabs/done-types.ts";
import type { EditsTab } from "../rail/tabs/edits.ts";
import type { Zoom } from "../rail/zoom.ts";
import type { PageStore } from "../storage/page-store.ts";
import type { Store } from "../storage/store.ts";
import type { Injector, Remount } from "./inject.ts";
import type { BootConfig } from "./script-config.ts";

export interface BootCounters {
  merges: number;
  cardsDrawn: number;
  revertChecks: number;
  revertReopens: number;
  changesPainted: number;
  adopted: number;
  othersShown: number;
}
export interface RunningReplay
  extends Pick<
    typeof replay,
    "isSettling" | "quietPassPending" | "noteSettling" | "runPass" | "schedule" | "lastPass" | "boundIds"
  > {
  readonly counters: typeof replayCounters;
  readonly conflictIds: typeof conflictIds;
  readonly conflictFor: typeof conflictFor;
  readonly resolveConflict: typeof resolveConflict;
}
export interface RunningReload {
  readonly stableBlocks: typeof stableBlocks;
  readonly lastSteady: typeof lastSteady;
  readonly lastReloadRestore: typeof lastReloadRestore;
}
export interface Handle {
  readonly booted: true;
  readonly version: string;
  readonly review: string;
  readonly config: Omit<BootConfig, "token">;
  readonly page: PageView;
  readonly store: PageStore;
  readonly allStore: Store;
  readonly rail: BuiltRail;
  readonly comments: Comments;
  readonly editing: Editing;
  readonly choices: Choices<Element>;
  readonly zoom: Zoom;
  readonly styleSwitch: StyleSwitch;
  readonly sync: Sync;
  readonly exporter: Exporter;
  readonly injector: Injector;
  readonly counters: BootCounters;
  readonly replay: RunningReplay;
  readonly protection: { readonly counters: typeof protectionCounters };
  readonly reload: RunningReload;
  readonly askForStyle: StyleDesk["ask"];
  readonly styleList: StyleDesk["list"];
  tab: () => ActiveTab;
  editsTab: () => EditsTab;
  doneTab: () => DoneTab;
  items: () => readonly Item[];
  settled: () => boolean;
  changedBlocks: () => readonly string[];
  statusLog: () => readonly string[];
  interactionBusy: (ms?: number) => number;
  present: (next?: boolean) => boolean;
  remount: (reason?: string) => Remount;
  teardown: () => void;
}
export interface NotBooted {
  readonly booted: false;
  readonly reason: string;
  readonly version: string;
  readonly skipped?: "framed";
}
export interface PublicHandle {
  readonly booted: true;
  readonly version: string;
  readonly handle: Handle;
  readonly counters: Readonly<Record<string, number>>;
}
export declare function publicHandle(handle: Handle): PublicHandle;
```

#### `boot/boot.ts`

read-when: Changing the order in which Lahe is built, joined, started or taken down.

```ts
import type { Handle, NotBooted } from "./public-handle.ts";
import type { BootOptions } from "./script-config.ts";

export declare function boot(options: BootOptions): Handle | NotBooted;
export declare function booted(): Handle | null;
```

#### `main.ts`

read-when: Lahe does not start, or `window.LAHE` lacks something.

No exports. `declare const LAHE_BUILD: string;` and four calls: `takeTurn`, `readScriptConfig`, `boot`, `Object.assign`.

### How the hard parts work

**`record-book.ts`.** Holds the page's list. `took(id)` reads that one record and replaces, adds or removes its entry; `reread` reads the list whole, for a start, a move and a remount. `isInReview` answers from the ids of the **whole** store: a set, filled by `reread` and kept by `took`; an id that is not in it is asked of the store once, so a record made by another tab is not called gone. Replay stamps a lost region on the object it was handed, so an entry that did not change stays the same object.

**`after-save.ts`.** The one place that joins a saved change to the queue, the rail and the tabs. For each kind, in this order:

| Kind | Order |
| --- | --- |
| comment: opened, typed, reworded, ready | `book.took`; bind the element it was made on; queue; draw |
| comment: closed | nothing. The state was posted by the key or by Send |
| comment: removed | `book.took`; card away; `deleteItem`; marks of decisions if it was one |
| edit | the scan is owed, but not for `typed`; `book.took`; draw, or card away when the store no longer has it; the notice on the card it takes back; Done refreshed, but not for `typed`. Editing has queued it already |
| placed: replay changed it | write; refused: draw and stop. Else `book.took`; queue as `existing`; draw |
| closed by the reviewer | write; `closeItem`; `book.took`; draw; card state; Active, edits, Done; decisions |
| pressed | `book.took`; draw; Active; Done; decisions. `choices.ts` has written and queued it |

`postOptions` is pure: `ready` gives `{ immediate: "ready" }`, a note that says "withdrawn" gives `{ withdrawnFromReady: true }`, all else nothing. For an edit the proof that it is queued comes from the listener's contract (`edit-records.ts` queues before it tells), so `edit` draws with `rail.upsertCard`; that line has the one comment-free reason in the folder doc.

**`never-queued.ts`.** Pure. A record is named when it is `ready` and unanswered, its `rev` is over what the server accepted, and no event for it is in the queue. `sync.ts` asks at the start, once the window holds the review, and queues each as `recordItem(item, { immediate: "ready" })`. While the page lives, `sync.recordItem` that meets a full storage remembers the id and tries again at the next good answer and the next queued event. *Checked by reading:* `markAcknowledged` is called for every accepted event with a record, and `adopt` confirms what it takes in, so an ordinary old record is not named. *A record from before those marks existed* has no accepted revision and would be sent once more. The server takes an event it knows as a repeat and wakes nobody twice for one revision (`browser-review-layer-review.md`, "Revisions"). The builder proves that with a real server before turning it on.

**`access.ts`.** Three facts, one rule: `mayWrite = isPlaced && !isReadOnly && !isPresenting`. Every change calls `arm` or `disarm` from the outcome, not from the change. `held()` runs its steps as W3 lists them; the clash message is last because it asks `isHidden`, which reads this state. `rebind` calls `arm()`, which binds again when it may and does nothing else.

**`surface-keeper.ts`.** `isOnPage` is `surface().host?.isConnected`, on the host that was first made. `putBack` appends that node to `body`, or to `documentElement` when there is none, then restores scroll and focus from the last `noteRail`. The scroll is noted on `scroll` in the capture phase of the root, the focus on `focusin`. Focus comes back only when the page's `activeElement` is the body or nothing. A selection in a text area is kept by the browser; one in a card's note is noted as text offsets. After five put-backs with less than 15 s between them, it answers "waiting" and sets one timer, which calls `again`.

**`inject.ts`** gets `isHostOnPage: () => boolean` in place of `getElementById`. Its observer, its `popstate` and history hooks do not change. A remount in a waiting time runs all other steps.

**`surface.ts`.** `current()` builds when there is no host, and otherwise returns the one there is, on the page or off it. `remove()` forgets it. The error about a second one goes: a second copy of Lahe is stopped by the guard, and a page's element is not ours.

**`page-store.ts`.** A copy of the store's members with `read` and `readItem` narrowed, as today. The mark `isPageStore` makes it a type of its own, so that the rail, the sync client, Copy and Export, which need the whole review, are given the whole one on purpose.

**`loading.ts`.** Holds no DOM. `start` puts the first piece in `nextTask`; the first pass is asked for as today, and `placeEdits` is told when it ran (replay's `onPass`). `forPass` gives replay only the kinds that write until the stage is over `edits`. `letIn` may be called at any time and by anyone. `finishNow` runs what is left in one go: `Copy`, `Export` and `End review` do not need it; a spec does. `stop` ends it, for a teardown. A piece that throws is said once in the console, and the next piece runs.

**`replay`'s cards.** `configure({ cards })` gets the rail with `setCardNotice`, `setCardBadge` and `attachCardNode` preceded by `loading.letIn([id])` and a refresh of that tab. Without it a notice for a card that is not there yet is lost, because replay says "an earlier version was on the page" once.

**`boot.ts`, in order.** Config; frame; id; style and reader's place; store, page, book; rail mounted; comments; access; loading; tabs; sync (made, not started); actions; editing; zoom; edit rows; Done refreshed; rail put back; chords; present; after-save joined; style desk; protection; clash message; replay configured; decisions; card click; observer on the document; keeper and injector started; policy count; sync started; first pass asked for; old address; settled. Each part that must be taken down is pushed on one list as it is made; `teardown` and a failed start (A8) both run that list, `sync.stop` first, the rest last to first. Every push is one line, so nothing can be made and not taken down.

**`main.ts`.** `takeTurn(...)`, then the tag, then `boot`. It sets `window.LAHE` with `Object.assign`, so a name a page put there stays.

### Bridges

After parts a and b the old `index.js` still runs and reads the new modules off `LAHE.bootRules` and, for those in other folders, off the names their folder registers today:

| Entry in `LAYER_FILES`, just before `index.js` | `registers` | `modules` |
| --- | --- | --- |
| `boot/script-config.ts` | `bootRules` | the eighteen of part a, and `loading`, `page-breath` in part b |

No two of them export one name (checked: the names of section 8 are all different). In Node `index.js` requires them itself. Part c removes this entry and all others.

## 9. Tests

### Old unit cases, accounted for

Every case that loads `src/layer/index.js`, reads its text, or tests the build that part c changes.

| Case | Becomes |
| --- | --- |
| `framed_boot.test.js` 23, 30, 37, 49, 56 | move to `boot/frame-rule.test.ts` |
| `framed_boot.test.js` 67 (boot in a frame mounts nothing) | moves to `boot/boot.test.ts` |
| `framed_boot.test.js` 82 | moves to `boot/script-config.test.ts` |
| `remount_contract.test.js` 17, 59 | move to `boot/script-config.test.ts` |
| `remount_contract.test.js` 66 (no refusal of other origins; it reads the file's text) | moves to `boot/boot.test.ts` as behavior: a `file:` page and `http://example.test` both start |
| `fix_round_f3_sync.test.js` 192 (the notes flag) | moves to `boot/script-config.test.ts` |
| `fix_round_f3_sync.test.js` 110, 131, 139, 148 | stay. They are the sync client's; only the `require` of `index.js` goes |
| `conflict-toast.test.ts` 442 (it reads the text of `exitReadOnly`) | moves to `boot/access.test.ts` as behavior: getting the review back ends with the clash message |
| `c5_bridges.test.js` 59 (the Node entry) | dropped: there is no Node branch. `script-config.ts` is imported directly |
| `c5_bridges.test.js` 31 | stays until F1: it tests forwarders |
| `c5_bridges.test.js` 43 | first half dropped: nothing is registered. Its last line, no fixture code in the page's file, moves to `build_layer.test.js` |
| `layer_leaves_bridge.test.js` 123 | stays until F1; `editing` and `index` join it |
| `layer_leaves_bridge.test.js` 135 | becomes the check of `layer-tools.ts`: each name holds what its module exports |
| `layer_leaves_bridge.test.js` 148 | dropped: no old file asks the namespace for anything |
| `build_layer.test.js` 41, 48, 53, 67, 74, 81, 89, 97, 129 | dropped with registrations, manifest order and external `require`. They test nothing that is left |
| `build_layer.test.js` 103, 109, 116, 136, 149 | stay. 136 looks for the version by behavior, `LAHE.version === LAHE.layer.VERSION`, not for the text `var VERSION` |
| `build_layer_one_copy.test.js` 52, 61, 73, 80, 88 | move to `boot/one-copy.test.ts`; 61 and 73 are also run on the real file, twice in one `vm` page |
| `build_layer_one_copy.test.js` 97 | stays |

42 cases: 17 move, 12 stay, 2 change what they check (`c5_bridges` 43, `layer_leaves_bridge` 135), 11 are dropped. `test/fixtures/build_layer/` has no reader after that.

### New unit files

`boot/`: `script-config`, `frame-rule`, `one-copy`, `this-page`, `access`, `reader-activity`, `surface-keeper`, `loading`, `old-address`, `boot`. `review/`: `record-book`, `after-save`, `review-ends`, `check-once`. `review/sync/never-queued`. `review/reload/changed-marks`. `rail/`: `rail-chords`, `style-desk`. `storage/page-store`.

- `after-save.test.ts` records every call in one list, and compares the list for each row of the table in section 8. That is how O6 and O7 can fail: swap two lines.
- `loading.test.ts` runs on a fake clock whose tasks cost what the test says: pieces stop at 12 ms; the step doubles and halves; `letIn` before, during and after; `stop` in each stage; a piece that throws.
- `access.test.ts` goes through all 8 states and every change between two of them, 24: keys are bound exactly where W1 says.
- `boot.test.ts` starts on the fake page of `test/support`. For each part, the part's maker throws once: no listener, no host and no timer is left (A8).

### New browser spec, `test/browser/start_and_stop.spec.js`

Each fails on the bundle before the slice, but those marked "holds".

1. A script that throws half way leaves no host (D1).
2. **Keys sent before the first pass** do not open an edit; after it the block shows the saved words, and typing keeps them (D2).
3. 400 records at a slowed processor: a comment typed at five moments is in one record; at the end every record has one card (D3).
4. A reply, a clash and "Your version is back" for a record whose card is not in yet (L6).
5. No Highlight API, with an open comment: the rail works, a reply folds, one chip (D4).
6. Something asks for the surface while the host is off the page: one host, the first one (D5).
7. The body is swapped with the focus in a note and the pane scrolled: both are back (D6).
8. A page that removes the host at every change: a timer runs within 100 ms, and after the page stops the rail is back (D7).
9. Teardown, then a start: listeners as on a fresh page; the chord moves one rail (D17). An answer that arrives during the teardown throws nothing.
10. A page element with Lahe's id (D8).
11. A move with a Done card, an edit and a mark; and back (D9).
12. A swapped body: the edit is on it, and comes back after a later change (D10).
13. The queue refuses once: sent after the next answer, and after a reload (D12, with a real server).
14. A lost comment after a reload shows its badge (D13).
15. A style that lands after 3 seconds; and one where the reader scrolled first (D16).
16. Holds: the Hold count after a held comment is deleted; "held" on an edit's card at once.
17. An edit that storage refused holds off the reload (D15).

### Browser specs to run, by name

- **Every part:** `page_script`, `living_in_the_page`, `bfcache_restore`, `framed_boot`, `multi_page_review`, `editing_navigation`, `auto_reload`, `steady_reload`, `change_highlight`, `highlights_after_reload`, `late_render_highlights`, `lost_anchor_settles`, `rail_second_window`, `takeover_walk`, `reload_claim`, `present_mode`, `rail_hotkey`, `page_hotkeys_fenced`, `rail_hold`, `end_review`, `mark_done`, `pdf_button`, `card_click_jump`, `style_switcher`, `style_switcher_keep`, `choice_buttons`, `conflict_toast`, `agent_replies`, `one_reply_box`, `edit_words_kept`, `comment_words_kept`, `csp_refusal`, `each_page_comments`, `comments_follow_move`, `cp1_walk`, `cp2_walk`, `large_review`, `start_and_stop`.
- **Part b also:** `edits_tab`, `edits_undo_rows`, `reply_toast`, `active_filter`, `card_collapse`, `rail_durability`, `rail_focus`, `replay_branches`, `free_writing_flow_fix_rail`, `free_writing_seams`, `reveal_deck`, `live_chart_observer`.
- **Part c also:** the 49 specs that read `LAHE` (section 4), `bundle_registration`, `ac1_walk`, `menubar_summary`, `print`, `harness_selftest`. Then the orchestrator runs the whole suite: this part changes how every spec gets its script.

**Engines.** Chromium for all. Firefox and WebKit for `start_and_stop`, `bfcache_restore`, `living_in_the_page`, `steady_reload`, `rail_focus` and `rail_hotkey`: focus after a node is moved, `MessageChannel` beside input, and scroll differ there. The headless browser refuses the page cache, so a real restore needs a person, in Safari and Firefox.

## 10. Old against new

A script outside the repository. Two pages in one browser, the bundle before the part and the one after, real start, no server; a made-up server (as in B9c) for a third of the runs.

**The walk:** 10 seeds of 200 steps on `blog.html`, `lists.html`, `md_render.html`, `multi` pages of the app fixture, and one large page with 100 records. A step is one of:

- a comment by chord, a key in it, Send, close, delete; an edit, keys, Escape, undo; a press on a decision; Mark as done;
- an answer: handled, not handled, a question, to an old revision, for a record that is gone;
- `pushState` to another page and back, `replaceState` to the same, `turbo:load`, `turbo:morph`, the host removed, `body` swapped, a persisted `pageshow`;
- the review lost, taken back; Present mode on, off; Hold on, off; the rail opened, closed, a tab, a card folded;
- the page changes a paragraph, removes one with a record, puts it back;
- storage refuses, takes again; a reload; a teardown and a start.

| Equal after each step, once the load is in | Except |
| --- | --- |
| records, in order, without ids and times | D2 |
| events in the queue, in order for each record | D11, D12 |
| the order of calls: store, queue, rail | D11; whole lists read; cards named and not changed |
| the page's markup without Lahe's attributes; the marks by name and words | D9, D10 |
| the rail's markup; numbers, chips, toasts, the panel | D3 while loading, D9, D13 |
| focus, caret, scroll of the pane | D6 |
| listeners by group | D17, W5 |

Then the new side alone: after each step no record has two cards, no card is without a record of this page, every ready record is accepted, queued or remembered as refused, and keys are bound exactly as W1 says.

**Steady runs,** from B5b, B10b and B11: ids by order; old against old on each seed first; look twice before calling a settled difference; wait for `settled()`; the pointer off the page.

**Show that it can fail:** draw before the queue; leave one kind out of `forPass`'s second stage; bind edits at the start; drop one `off` in the teardown list; let the book miss a removal. Each must stop the walk.

## 11. Differences from today

| # | Difference | Noticed? | If refused |
| --- | --- | --- | --- |
| D1 | A failed start leaves nothing behind | a dead rail no longer stands there | keep the half-built rail; O20 and A8's test go |
| D2 | No editing before the saved edits are back | no: a fraction of a second | words can be lost; only by the owner's word |
| D3 | Cards come in pieces | on a large review: the page answers at once, and cards arrive within a second | one task, as today; part b is not built |
| D4 | Lahe runs without the Highlight API | people on old browsers | throw at the start with A8's cleanup |
| D5 | No second host | the rail no longer vanishes | none |
| D6 | Scroll and focus come back with the rail | yes, on pages that redraw their body | leave out `noteRail` |
| D7 | Lahe steps back from a page that throws it out | the page no longer freezes; the rail may be missing for up to 15 s | a lower or higher first number |
| D8 | An element with Lahe's id does not stop it | hardly | none |
| D9 | Cards and marks of a page that was left go | yes, in apps | leave the rail as it is |
| D10 | Edits come back on a swapped body | yes, in apps | hand over the body |
| D11 | Queue, then draw, for replay's changes | with Hold on | none |
| D12 | What a full storage kept from the queue is sent later | the agent hears of it | none; or only the part while the page lives |
| D13 | The badge of a lost comment after a reload | yes | none |
| D14 | The page check runs when the window gets the review | an agent may be asked for an id it dropped | skip it, as today |
| D15 | A reload waits for words that storage refused | no | none |
| D16 | The reader is put back when the style has landed | with a slow style | another number |
| D17 | Teardown leaves no listener | no | none |
| D18 | No token on `__lahe.handle.config` | no reader | keep it |
| D19 | The page's file has no inner names on `window.LAHE` | people who type them at the console | ship `layer-tools` for them |

### Words, for the owner

| Today | New |
| --- | --- |
| none (the page's console says "highlight: this browser has no CSS Custom Highlight API...") | chip: "This browser can't mark your comments on the page. They are saved and sent as usual. A newer browser shows the marks." |
| "Your version is back in front of the agent." | the same |
| "You took this back. The agent is asked to remove it from the source." | the same |
| "The review is still open in another window." | the same |

One new sentence. It goes in the last code commit of part a, alone.

## 12. Security

### Whom this code can and cannot stop

The page's own scripts run beside Lahe. They can read the script tag, browser storage and `window.__lahe`, call every function there, and send events. So a hostile page can read the token, make records, press Send, end the review and take Lahe down. Nothing in this slice changes that, and nothing here may pretend to. What the checks protect is a page that is **not** hostile, against frames, second copies, other pages' records and stale markers; and the agent, against words posing as another page's.

### What is trusted, and who can read it

| Thing | Where it is | Who can read it |
| --- | --- | --- |
| the review's token | the script tag; the requests' header; today also `__lahe.handle.config.token` | any script on the page, by the tag. D18 takes the second copy away, which narrows accidents (a printed handle), not an attacker |
| the window's secret | `sessionStorage`; in the sync client | any script on the page's origin. Not on the handle, and must not be |
| the server's address | the tag | the same |
| the closed root | `highlights.surface()` on the handle gives it | any script on the page. "Closed" is against accidents |
| records of the review's other pages | `__lahe.allItems()`, storage | any script on that origin |

`boot(options)` is callable by the page: it can start Lahe on a review of its choice, but has no token for one it was not given.

### The checks

None is left out, moved behind another, or merged.

| Check | Protects | Test | Fails when |
| --- | --- | --- | --- |
| a frame does not start (A4) | the window claim, against the same page framed by its own notes window | `frame-rule.test.ts`, `framed_boot` | `isFramed` answers false |
| `frames` only for its one value | the same | `frame-rule.test.ts` 56's case | any value allows |
| aliases: loopback form, path form, length (A2) | records of other sites from being read as this page's | `script-config.test.ts`: a public origin, `//host`, 1,000 entries | a filter is left out |
| `notes`, `document` only for their one value | an ordinary dev page from choice buttons that take its clicks | `script-config.test.ts` | `Boolean(value)` |
| `samePage` at the one read (page store) | a record of page A from being edited, answered or lost on page B | `page-store.test.ts`, `multi_page_review` | `read` is not narrowed |
| decisions arm only on a page the server serves | the page's own buttons | `choice_buttons` | `isDocument` is always true |
| old records: only this page's, checked by `isValidItem`, never a draft, never in a read-only window | the store | `old-address.test.ts`, `each_page_comments` | the filter goes |
| only trusted events count as activity | the reload guard, from the page's own events | `reader-activity.test.ts` | `isTrusted` is not asked |
| one copy, by a name on `window` (A7) | replay and the claim | `one-copy.test.ts` | the mark is not set while loading |
| the host by its node (H1) | against a page element that has the id | new case 10 | asked by id |
| the end, close, press and PDF actions ask `isReadOnly` | another window's review | `rail_second_window`, `mark_done`, `pdf_button` | the question goes |
| words in notices and chips are text | the rail | the rail's own suites | markup is set |

**For the owner.** (1) D18. (2) **The guard trusts two names on `window`,** as accepted in B11: a page can keep Lahe from starting. (3) D8 means that a page element with Lahe's id no longer stops Lahe; it could look like the rail to a person. It can today with any id. (4) D12 posts records again after a full storage. They are the reviewer's own, by the same token, and the server drops repeats.

## 13. Comments and docs

`index.js` is 58 percent comments. Each reason below goes to the folder doc, in the section of the module that now owns the rule. Dates and names of people stay out; the reason stays.

### File headers

Every new file opens with one `read-when`, as given in section 8.

### Folder docs

| Doc, section | What it takes from `index.js` |
| --- | --- |
| `browser-review-layer.md`, "`boot/`: starting" (new) | the order of section 3 with its reasons; why one tag is the whole contract; why a missing review id is loud and a missing tag is silent; why an address that is not loopback is not refused (a page opened from disk is a supported case) |
| the same, "Frames" | the speaker notes window that framed the same deck and fought over the claim |
| the same, "One copy of the script" | now in `main.ts`; why it could not be before; the test that holds it |
| the same, "The host" | the same node, never a new one: every part keeps something inside its closed root; the fight and its waits; why scroll and focus are noted beforehand |
| the same, "Who may write" | the three facts; why `unbind` and never `teardown` for a lost review (it took the shared surface away, and the next gesture died); one surface for each fact: the panel, not the chip; present mode is hidden, not off |
| the same, "Loading in pieces" | section 5's table and rules; why only the two list readers are narrowed; why naming a record lets it in; why no timers |
| `browser-review-layer-review.md`, `record-book.ts`, `after-save.ts` | one record at a time; replay stamps the object it was handed; queue, then draw; the store is asked and not the event, because an undone edit's card came back as a ghost; replay's posts are `existing`, or they wake an agent for a field nobody typed |
| the same, `show-place.ts` | three honest answers to a click; the passage in the middle; what a repaint may cover is in `repaint-range.ts` |
| the same, `check-once.ts` | the thirteen rounds in thirty-six minutes, and the three things that hold it |
| the same, `review-ends.ts` | drained, ended, then the list; the list has its moment at the close; both refusals are asked, each for its own reason |
| `browser-review-layer-sync.md`, `never-queued.ts`, `changed-marks.ts` | what a full storage kept back; why a page that changes by itself is no agent's edit; the comparison is fair because replay's edits are on both sides |
| `browser-review-layer-rail.md`, `rail-chords.ts`, `style-desk.ts` | the capture phase; a key made the choice, so it is kept; whose focus is given back; a hidden control keeps the focus in Firefox; one request at a time; a server that restarts has removed no style |
| `browser-review-layer-storage.md`, `page-store.ts` | filtered, never deleted; 78 cards of another page; who gets the whole store and why |

### Other docs

`CONTRACTS.md` ("How a shared module loads", and any path of `index.js`), `docs/ongoing/code/README.md` (registrations, and what `window.LAHE` is), `PERFORMANCE.md` (rule 2's `index.js`; "The load"; "A commit"; the table; the cases), `CHOICE_BUTTONS.md`, `docs/diagrams/merge_on_load.md` (its boot steps), `module_map.md` (the page's side is done), `parts/target_layout.md` (the row of `index.js`, with the 24 files), `test/helpers/README.md` (what `counters` and `handle` carry; which bundle a spec gets), `CLAUDE.md` ("Directory layout" names `src/layer`: leave it to F1).

## 14. What was carried in, and the board

### Carried in

| Carried | Settled |
| --- | --- |
| `index.js` refreshes its whole list for each saved record | R3, `record-book.ts` |
| the Hold count is stale after a held comment is deleted | **already gone:** shown 2, then 1, at once. The rail's count asks the store since B6c. Case 16 holds it |
| a card says Ready while held | gone for comments and edits, shown. Left for replay's changes: D11 |
| putting the rail back loses its scroll and focus | D6. Shown: 150 to 0, and the focus to the body |
| `blockPath` for each changed block | `createPathReader`, in `changed-marks.ts`; `blockPath` goes |
| replay is handed `document.body` once | D10: the document, for replay and for the observer |
| compare the host's node | H1, H3, and `inject.ts` |
| `STYLE_RESTORE_WAIT_MS` | D16 |
| `isEditing` should count `waiting()` | D15. `isEditing` keeps its meaning; `isBusy` asks both. `Editing` in `B11-spec.md` has no `waiting`: **B11d adds `waiting: () => readonly string[]`**, or part a does if B11d has merged |
| replay throws out of its timer when storage is full | half gone: the store's write is caught since B11a, the queue's is not. R4 and R5 catch both |
| Done cards and edits of a page that was left | D9 |
| the guard moves to `main.ts` | section 4 |
| `applyReplies` before `refresh`; the same store object; `readOpenTab` after the claim | N1; the tabs are made once now, so one object; N2 |
| the first drawing of the Done tab | a step of part b (section 5) |
| what nothing calls | section 1, and `fitsKeepalive` |

### Board rows

| Row | This slice |
| --- | --- |
| `LAHE-body-swap-keeps-old-root` | settles it (D10) |
| `LAHE-left-page-cards-stay` | settles it (D9) |
| `LAHE-replay-throws-on-full-storage` | settles it (R4, R5, D12) |
| `LAHE-large-review-load` | settles it at 400 records; the first task depends on L8 |
| `LAHE-quiet-pass-after-typing` | B5c settled the pass. This takes away its 600 storage reads |
| `LAHE-list-edit-reload-page-check` | settles the part "a read-only window skips the check, and getting the review back does not retry it" (D14). The frozen browsers are not explained |
| `LAHE-blocked-storage-says-nothing` | leaves it; easy later: `boot.ts` is where one question to the store would raise a chip |
| `LAHE-merge-has-no-caller` | leaves it. It is no longer in the page's file |
| `LAHE-tests-reach-the-real-helper` | makes it easy: the static server hands out the test file, which can set its own default address |
| `LAHE-early-rebuild-no-reload` | B9a settled it for pages; nothing here |
| `LAHE-reload-claim-chip-flake`, `LAHE-window-goodbye-firefox-flake` | leaves them. W3's order is the same |
| `LAHE-outbox-is-one-list` | leaves it. With D12 a refused queue is repaired, not made smaller |
| `LAHE-limits-under-load-rest` | leaves it |
| `LAHE-rail-covers-page-on-phone`, `LAHE-one-home-for-styles`, `LAHE-zoom-theme-copy` | nothing here |

The first three were named in the brief; they are not in `BULLETIN.md` on this branch. New rows to open: a pass over many hundred open records in pieces (question 3); the third thing that reads every block at a commit is the owed scan, still 16,000 attributes; a review with no storage.

## 15. Order of work, and the cut

Too much for one builder in one pull request. Three parts, one after the other. Each merges on its own, and Lahe starts after each.

**B12a, the rules. Opus.** `index.js` keeps its order and its wiring and calls the new modules.

1. `script-config`, `frame-rule`, `this-page`, `page-store`, `record-book`, with tests. `index.js` uses them.
2. `after-save`, and the three `onChange` and `persist` bodies go. O6. D11.
3. `access`, `reader-activity`, `rail-chords`, `review-ends`, `style-desk`. D14, D15, D17 (two lines in `teardown`).
4. `show-place`, `changed-marks`, `check-once`, `old-address`, `reader-place`. D16.
5. `surface.ts`, `surface-keeper`, `inject.ts`, the document for replay. D5, D6, D7, D8, D10.
6. The tabs release cards (D9); `lost-state` (D13); `never-queued` (D12), last, after the check with a real server; the Highlight API (D4), its sentence alone in the last commit.

*The old file in between:* about 900 lines: the order of building, the callbacks to `createSync`, `publish`, the handle, the start.

**B12b, the load in pieces. Opus.** `loading`, `page-breath`, `empty-pane` (L8 first, alone: it is the largest single gain), replay's cards port, D2 and D3, the counts, the slowed runs. *The old file:* the same, with `loading.start()` where `merge()` was.

**B12c, the entry. Sonnet, or Opus if one is free.** `one-copy`, `public-handle`, `boot`, `main`; the build; the manifest; `layer-tools`; the specs' way to the script; D1, D18, D19; the forwarder. Most of it is mechanical, and the walk of section 10 judges it. *After it:* `index.js`, `editing.js`, `rail_parts.js`, `reload_parts.js` and `sync_parts.js` are forwarders or stubs, listed "To delete at cleanup". `overlay.js` and the rest go in F1, when no unit test asks for them.

**Order.** B12a can start before B11d merges, if it leaves `index.js` 946 to 975 alone. B12b needs `record-book`, `access` (D2) and `show-place` from a. B12c needs B11d, a and b.

**Between b and c** a day of use by the owner is worth more than another suite: b changes what a load looks like.

**Pictures** for the progress page, light and dark: the rail at 100 ms, 300 ms and 1 s of a large load, before and after; the chip of D4; a lost comment after a reload (D13).

**The review** reads line by line: `after-save.ts`, `access.ts`, `surface-keeper.ts`, `loading.ts`, `never-queued.ts`, the list in `boot.ts`, `oneCopy` in `main.ts`.

**Builders read in full:** the same principles as in `B11-spec.md` section 12; `PERFORMANCE.md`; `browser-review-layer.md`; `B8b.md` and `B9c.md`.

## 16. Open questions

The spec is written as if each recommendation were accepted.

1. **No editing before the saved edits are back (D2)?** The other way is to keep today's gap, where a very early key can overwrite saved words. **Recommended: yes.**
2. **What does a browser without the Highlight API get (D4)?** The architecture names that API as the one thing Lahe needs. Working without marks, or refusing at the start with one line in the console. **Recommended: work without marks,** with the one new sentence.
3. **Cut a pass over many hundred records into pieces?** It needs a change in replay's memories. **Recommended: a board row.** One pass over 300 was 30 ms on a page already read.
4. **How long may Lahe stay away from a page that throws it out (D7)?** **Recommended: up to 15 s,** as written. A page that redraws its body on a timer of a few seconds then has its rail most of the time.
5. **Send again what a full storage kept from the queue, at the next load (D12)?** Old records without an accepted revision would be sent once more. **Recommended: yes, after the builder has shown with a real server that no agent is woken twice.** If that fails: only while the page lives.
6. **Take the token off the handle (D18)?** **Recommended: yes.**
7. **Take the inner names off `window.LAHE` (D19)?** Tests lose nothing. **Recommended: yes.**
8. **Draw a Done card's inside only when its pane is shown?** **Recommended: no** (section 5).
9. **Swapped bodies: hand replay the document (D10)?** It then also hears changes in `<head>`. They match no record and cost a look at each batch. **Recommended: yes.**

## 17. What was run

One Linux machine, 4 cores, Node 24.24.0, headless Chromium. Scripts are outside the repository. No suite was run. No product code was written. No `lahe.js serve` was started.

| Run | Result |
| --- | --- |
| The load of 400 records on 10,000 elements, by phase, three loads; a profile | section 5 |
| The load in pieces, as a patch to a scratch copy: three forms, three loads each | section 5 |
| Words typed at five moments of a slowed load, old and pieces | 5 of 5 kept in each |
| Counts on ten paths | section 5 |
| An edit opened before the first pass | the earlier words lost from the record |
| The body swapped | the edit not put back, at the swap or later. With the document handed over and observed (two words in the old bundle): put back, and a later change got its pass |
| A caller asks for the surface while the host is off the page | another host; the rail gone; no remount |
| The host taken out at every change | 3,000 rounds, 2.2 s, no timer ran |
| The host taken out once | scroll 150 to 0; focus lost |
| A page element with Lahe's id | the start throws |
| No Highlight API and one open comment | the start throws; the rail's frame stays |
| Storage full at the start; storage blocked | it starts; the first save is refused; nothing said when blocked |
| The queue refuses, then takes | the comment is never queued |
| Teardown, start, teardown | 5 listeners left each time; the chord moves two rails |
| A move with a Done card, an edit and a mark | they stay |
| Hold: delete, edit, a record that went lost | section 7 |
| A lost comment, reloaded | no badge |
| An edit torn down with storage full | not counted as busy |
| Two tags; a page that starts hidden | one copy; keys unbound until shown |
| One record at a time against the whole list | 60,000 steps, equal |
| The signatures, with a file that joins all parts | `tsc -b` and ESLint clean; three wrong uses refused |
| The size of the page's file without registrations | an estimate, section 4 |

**Only read, not run:** the page cache; D9's fix; D12's answer from a real server; D16 with a slow style; the takeover paths; the page check when the review comes back (D14); Firefox and WebKit; anything on a Mac. **Not built:** any module of section 1. `loading` was tried as a patch without `letIn`, the doubling step, L8, L12, `expectCards` or the restored rail.

## Hand-back

**Size.** 74 statements, 24 modules, 19 deliberate differences. 42 old unit cases: 17 move, 12 stay, 2 change what they check, 11 are dropped. One new browser spec, 17 cases.

**What someone would notice.**

- The rail no longer vanishes when a page redraws its body, and keeps its scroll and focus.
- Cards and marks of a page that was left go. Saved edits come back on a swapped body.
- A page that keeps removing Lahe no longer freezes.
- A large review answers at once; cards arrive within a second.
- A comment that a full storage kept from the queue is sent later.
- A lost comment says so after a reload.
- An old browser gets Lahe without marks. One new sentence, in section 11.

**Security, for the owner.** The token leaves `__lahe.handle.config`; nobody reads it there, and the script tag still shows it. No check gets weaker.

**Work that grew too fast.** Each pass reads storage three times for each open record. A remount names every card. The first task reads every block to ask whether the page is empty (50 ms).

**Limits changed.** The 1.5 s wait for a style goes. New: pieces of 12 ms, 30 records at once, and waits of 250 ms to 15 s against a page that throws Lahe out.

**Open questions,** with what I recommend:

1. No editing before saved edits are back: yes.
2. Work without the Highlight API: yes, without marks.
3. Cut one long pass into pieces: a board row.
4. Stay away up to 15 s from a page that removes Lahe: yes.
5. Send again at the next load what the queue refused: yes, once a real server has shown that no agent is woken twice.
6. Token off the handle: yes.
7. Inner names off `window.LAHE`; tests get their own file: yes.
8. Draw Done cards only when shown: no.
9. Hand replay the document: yes.

**Cut it in three.** a, the rules (Opus). b, the load in pieces (Opus). c, the entry, the build and the tests' way in (Sonnet). In that order; c also waits for B11d, which must give `editing.waiting()`. Lahe starts after each.

**Proved by running,** in Chromium: every fault above, the overwritten edit, the start that throws, listeners left by a teardown, Ready while held for replay's changes, the swapped body's fix, and all counts. The load in pieces was tried on a scratch copy: longest task 58 to 61 ms, from 179 to 292; no typed word was lost in five slowed loads. All signatures compile against the real modules. The stale Hold count no longer happens.

**Only read:** the page cache, the takeover paths, the page check when a review comes back, a slow style, the server's answer to a repeat, Firefox, WebKit, a Mac. The smaller file (about 14 percent) is an estimate. `expectCards`, the doubling step and every module of section 1 are not built.

## 18. Decisions of the orchestrator

These win over the sections above.

1. **The nine questions of section 16 are settled as recommended,** with these changes.
2. **Question 2, the browser without the Highlight API (D4), is the owner's.** The binding architecture names that API as the one thing Lahe needs. Build D4 whole, behavior and sentence, as the last code commit of part a, alone, so that it can be held out by one revert. Nothing else may rest on it.
3. **D2: keys for editing are bound when the first pass has ended, also when it ended with an error.** One record that cannot be placed (F5) must never leave the page without editing. A test for that.
4. **D7, the page that throws Lahe out.** The count that starts again after 15 quiet seconds is kept by the time of the last put-back, not by a timer. When the page's own work makes the machine slow, five put-backs in one task and five in 15 seconds are not the same thing. Both lead to the first wait of 250 ms, and no wait is ever longer than 15 seconds. The reviewer's own act (the chord that shows the rail, or a comment chord) puts the host back at once, whatever the wait.
5. **D12: nothing is sent again at a load until a real server has shown that no agent is woken twice** for one revision, and that a record the agent has answered is not opened again. If either fails, keep only the part while the page lives, and say so in the record.
6. **D15 needs `editing.waiting()`, which B11d adds.** Part a leaves D15 out. B11d makes it, with the line in `isBusy`.
7. **D18 and D19** are part c. No check is changed by them.
8. **L8, the empty-page question, is one small commit** and the largest single gain. It moves to part a, as its first commit after step 1.
9. **The order of the parts:** a now, beside B11b, B11c and B11d; b when a is merged; c when b and B11d are merged. The owner uses b for a while before c is merged, if that costs no waiting.

