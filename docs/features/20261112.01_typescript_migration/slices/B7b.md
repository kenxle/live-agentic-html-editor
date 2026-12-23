---
read-when: Reviewing or merging slice B7b (the Active tab and the edit rows) of the TypeScript migration, or starting B8b.
---

# B7b: the Active tab and the edit rows

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then.
- **One browser case fails, and failed before this slice:** `reveal_deck.spec.js:577`, "keys typed into each of the rail's four fields never reach the deck". It fails the same way on the branch's start (`4da328e4`): `applyReplies` answers `[]` where the spec expects one folded reply. Probably the answer now waits because the card is a draft (PR #144); not proved.
- **`main` has moved** since the branch was cut (up to the merge of PR #156). Nothing was merged in here.
- **`elements.ts`, its test and `fake-element.ts` are copies of `claude/b6b-rail-pieces`,** byte for byte as of its `3e44132f`.
- **Commit `2db857ce` does not build on its own.** It left out `edits.ts`, which `c0b19afa`, the next commit, adds.
- **Read the findings about Hold.** Two of them are older faults that this slice makes easier to see.

## Outcome

The Active tab and the edit rows are fifteen modules under `src/browser/review-layer/rail/tabs/`. `tab_active.js` and `tab_edits.js` are forwarders. A card is drawn only when its record, the day or the pressed button's words change. The standalone panel is gone.

| Path, on the large-review page (160 open, 320 done, 80 done edits) | Old: rail calls, writes, attribute reads | New |
| --- | --- | --- |
| Refresh the Active tab, nothing changed | 322, 7,430, 32,596 | 0, 0, 1,127 |
| Refresh the edit rows, nothing changed | 81, 2,212, 6,781 (560 nodes made) | 0, 0, 0 |
| Open a comment box | 326, 7,528, 49,280 | 3, 105, 20,305 |
| A key in the box | 3, 111, 5,691 | 2, 76, 5,687 |
| Send the comment | 325, 7,521, 35,784 | 2, 90, 6,799 |
| Close its box | 324, 7,476, 32,948 | 0, 0, 1,134 |
| Commit an edit | 2,483, 47,908, 399,389 | 2,402, 45,713, 395,417 |

A commit is still large: it is the Done tab's refresh, which is B8's. Milliseconds were not measured.

## What a person or an agent will notice

- A finished card in a tool round stays "Done" and in Done (D9). The old tab moved it to Active, said "Open" and counted it there.
- An answered comment's note is not locked while the caret is in it. It locks at the first refresh after the caret leaves. Until B8b moves the caret, the reviewer can go on typing there.
- "Add another message" is empty when it comes back after a follow-up (D4, the add box's side).
- With a full storage, typing in "Add another message" keeps the words, raises the chip and can still be sent (M3). Unit tests only.
- A large review opens and sends comments with much less work.

Otherwise nothing: the pictures match pixel for pixel. Undo's tip has today's words.

## Departures from the spec

| Departure | Why |
| --- | --- |
| `tabs/row-parts.ts`, a module the spec does not list | A comment's row and a choice's row share the turn, the cross and the box |
| `tabs/held-chip.ts`, and while Hold is on a card still saying Ready is drawn again | See the first finding. Without it C1 left a held edit's card saying Ready. With Hold on, a card sent before Hold is also drawn at each refresh |
| Undo draws the rows it made once more after `editing.undo` returns | The revert's card is first drawn before its event is queued |
| Every Active row says again, at every refresh, whether its note can be typed in (`lock`) | `comments.bind` turns every note on, answered ones too. It writes only when that differs |
| The edits tab's `overlay` also asks `detachCardNode` and `isHeld` | C7 says rows go through `detachCardNode`; the second is for Hold |
| `createEditRow`'s `undo` can be `null` | `EditingSurface.undo` is optional. `null` keeps the old disabled button and its tip |
| The add box keeps `data-answered`, and `disabled` while answered | The old attributes, so the two trees compare equal |
| The add box's Send has no empty `title` attribute | The old code set a title and then cleared it |
| `comments_highlights` 547 no longer expects "Enter when done with this comment. Shift-Enter for a new line." | The shortcuts panel words it "Send your comment. Shift-Enter for a new line.", which the case now expects. The old sentence is still pinned in `gestures.test.ts` and `comments_surface.test.js` |
| `comment_page.js` also holds `railLeftEdge` and `shortcutsText` | The five specs share them |
| `tab_edits_rows.test.js` is emptied, not removed | Builders delete nothing |
| Commits end with the brief's `Co-Authored-By` line | As the brief says |

## Findings

1. **A card can say Ready while it is held.** `editing.persist` tells its listeners before it queues the event, and the rail repaints held chips only when the status line or the agent's age ticks. The old tabs' redraw of every card at the next event hid it. The tabs now cover it while Hold is on. The real fix is in `index.js` or the rail (B12, B6c). Replay's `persist` in `index.js` has the same order.
2. **The Hold count is stale after a held comment is deleted.** `index.js` removes the card before `sync.deleteItem` takes the event out of the queue. It was so before; the old tabs' extra redraws repainted the count at the next event, and now it waits for the next card that changes. Not fixed: nothing in a tab runs after the event leaves.
3. **A remount or leaving Present turns every note back on,** answered ones too, until the next refresh. The same in old and new.
4. **A card held by focus is out of order until focus leaves** (the rail's R4). The old tabs' redraws could shuffle its neighbours past it meanwhile. Every other card stands in the same order.

## What the next part starts from

B8b imports `createMessageBox`, `FOLLOW_UP_LOOK` and `typingIn` from `tabs/message-box.ts`, and `createRecordMemory` from `tabs/record-memory.ts`. `message-box.ts` reads `data-answered` off its own section for the add box. `record-memory.ts` is section 10's text; B8a writes the same file.

## Proof

One Linux machine, Node 24.24.0, Chromium.

| Check, on the final code | Result |
| --- | --- |
| `npm run gate:unit` before any change (`4da328e4`) | 5,008 tests: 4,964 passed, 2 failed, 36 skipped, 6 todo |
| `npm run gate:unit` | 5,065 tests: 5,021 passed, 2 failed (the same two), 36 skipped, 6 todo; lint passed |
| Every-part specs (7 files) | 42 passed |
| Comment specs (20 files, two commands) | 123 passed, 1 failed (`reveal_deck`, above) |
| Edit specs (9 files) | 51 passed |
| Page specs (4 files) | 11 passed, 1 skipped |
| Also `agent_replies`, `takeover_walk`, `present_mode` | 34 passed |

The two unit failures, on both runs, are the root-permission cases: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence".

The two new `large_review` cases fail on the old tabs: 42 cards drawn on opening a box, and 82 on an idle refresh.

`lahe` helpers running before and after: 0 and 0.

## The old tabs against the new

The old side is the bundle of `4da328e4`, which has the same rail. The scripts are outside the repository.

| Run | Comparisons | Differences |
| --- | --- | --- |
| `editView`, `wholePair`, `washIndexes`, `structuralSummary` against the old functions, 20,000 made-up records, 3,959 of them runs | 160,000 | 0 |
| Random steps in Chromium: 8 seeds of 1,000 on 60 records | 64,000 | 0 after the allowances below |
| The same, 300 steps on 400 records | 2,400 | 0 after the allowances below |
| Pictures 1 to 3 of section 9, light and dark, scale 2 | 18 pictures | 0 pixels |

Node writes and storage writes: the new total is lower for nodes and equal for storage in every run. In one 300-step run of seed 8, ten steps wrote more nodes than the old. Two later runs of the same seed, one of 300 and one of 1,000 steps, logged each such step and had none. The cause is not known.

**Each can fail.** The old side of the Node run with a deletion not marked empty: 5,761 differences. A changed cross label: caught at the first step. A changed weight and underline in the Active and edit sheets, and a changed size in the edit sheet: the pictures that show them differ.

**Allowed in the step runs,** each found as a difference first and then traced:

| Allowance | Why |
| --- | --- |
| Tool-round cards, the counts that include them, and clicks in them | D9 |
| The number in "Send N held messages" | Finding 2 |
| The place of the focused card | Finding 4 |
| The place in the tree of the foot and the filed-elsewhere list | They stand by flex `order` |
| `<style>` nodes | The edit sheet moved to `ensureStyleSheet`, and the hint rules are gone |
| Counter ids of file lists, toast rectangles, key order of the stored fold map, times below a second, the time on the fetch chip | Not behavior |

**What the step runs did not do:** a read-only window, a client-side move to another page, the root taken away and built again (the remount step only rebinds), and pressing or closing a toast. Choice records were written to the store, not pressed. No answer was given to a draft. The read-only and page-move paths are held by the browser specs.

## Old test cases

| Old | Now |
| --- | --- |
| `tab_edits_rows` 20 | `edits.test.ts`, "there is one row for each hand edit" |
| `tab_edits_rows`, the other seven | `edit-view.test.ts` |
| `block_changes` 325 | `edit-wash.test.ts` |
| `edits_tab`, "with the export namespace gone" | dropped (D19); `edits.test.ts`, "a failed export answers ok false" |

## Tests seen failing first

`message_box.test.js` and each new module suite failed before their module existed. The undo case and the two Hold cases failed against the code before the fix. The two `large_review` cases were written after the code and shown to fail on the old bundle.

## Not verified

Firefox, WebKit, the rest of the browser suite, `check:layer`, `check:menubar`, nothing on a Mac, and no one used a page by hand. Section 9's full-storage run was not run: it is about answers. No new case was added to `comment_words_kept` or `one_reply_box`.

## Line counts

| | Lines |
| --- | --- |
| `tab_active.js` and `tab_edits.js` before | 1,325 and 882 |
| The two forwarders | 7 each |
| Fifteen modules under `tabs/`, without the copied `elements.ts` | about 1,320, 80 of them stylesheet |
| New unit suites and their fakes | about 1,470 |

## Follow-ups

- Finding 1's real fix, and finding 2, in the slices that own `index.js` and the rail.
- The `reveal_deck` case needs a fix on `main`.

## To delete at cleanup

- `test/unit/tab_edits_rows.test.js`: holds no case.
- `test-results/`: Playwright output.
- In the session's scratch folder: the comparison scripts and their output, and a git worktree of `4da328e4` (`git worktree remove`).
