---
read-when: Reviewing or merging slice B5b (replay) of the TypeScript migration.
---

# B5b: replay

## Changed in review

- **Read line by line against the old file:** `apply-record.ts`, `apply-run.ts`, `place-run.ts`, `conflict-answer.ts`, `run-conflict.ts`, `record-place.ts`, `page-write.ts`, `settling.ts`, `replay.ts`, and the compare and split modules. The choices listed under Departures stand.
- **A whole section is never the guessed place of a new block's paragraph.** The old file had a check for it, dead since `isPageSized` left the anchor engine, and the spec dropped it as dead. Without it the card asks about the section, and Keep mine writes one paragraph over all of it on the page. The test was seen failing: three paragraphs gone after one press. Now the record is lost, as with no guess.
- **Three browsers and a pass measured in a browser:** `B5b-check.md`. No failure there is clearly from this slice. A pass over an unchanged large page takes 64 ms at 300 comments, which breaks the 50 ms rule. It reads as much as the old code did; a change of its own follows.

## Outcome

`src/layer/replay.js` (4,370 lines) is now 28 modules (2,910 lines) under `src/browser/review-layer/review/`. Ten register as `LAHE.replay`; the old path forwards. `index.js` waits on `replay.onSettled` in place of its own timer. The B5a follow-ups are done.

## What a person or an agent will notice

- After a load, a missing passage is not called lost before the page was read once and two seconds passed, or while the page still draws, at most ten seconds (D1). The boot's yellow "what changed" marks and the page check move with it (D2).
- A guess on a whole section washes nothing. The card says `probable: somewhere in this section, words changed` (D3).
- One record that fails does not keep the other edits off the page (D4).
- A page that changes all the time leaves room between passes (D5).
- A caret beside a bold word stays there after a redraw (a B5a follow-up).
- Nothing else is meant to differ. Every sentence the agent reads is the same.

![Light](B5b/whole-section-guess-light.png)
![Dark](B5b/whole-section-guess-dark.png)

`probable_place.spec.js` takes both, so each run rewrites them. In the dark one the reply box is caught half way through its color change, because the test turns the page dark a moment before.

## Departures from the spec

| Departure | Why |
| --- | --- |
| Three modules more: `card-marks.ts` (say only what changed), `page-clock.ts` (the page's timers), `swappable-block.ts` (the block that holds an inline element's words) | Each is used by two or more modules and fits in none of the listed ones |
| **A guessed run anchor stays a guess on later passes** until the engine finds it or the reviewer answers | The old code remembered the element, and on the next pass took it for certain, so a guess could be written. R56 says never |
| **A remount inside an open window keeps the ten-second limit of the first pass** | R14 alone would never end the window on a page that remounts every second, and the page check and the second repaint now hang on its end |
| `Outcome` has a kind `run placed`, and `skipped` holds the element | A run's result has a branch and a write apart from each other, and a caller reads the element of a found comment |
| `CertainPlace` has no `how`; `certain` is private to `record-place.ts`, which has a function for each way to get one | Nothing read `how` |
| `applyItem`, `applyRun` and `markLost` take a `PageWatch` (settling, page changes) where the spec has `PageChanges` | `lost-state.ts` has to ask whether the page settles, and that lives in `replay.ts` |
| The facts of a pass also hold `laterRun`, `leaves` and the open edit | R21 and R61 want them once a pass |
| `onPageWrite` and `LeafIndex.wrote` name only what came, lazily | What went is seen when an entry is checked, and most passes never ask |
| `RecordResult.failed` is new; `replay.CONFLICT_TITLE` stays | `failed` counts in the summary. Two browser specs read the title; section 3 says nothing does |
| Each conflict node has its own copy of the stylesheet | The shared one left with the first answered card. Standing nodes are no longer refilled at each pass, so nothing would have put it back |
| A standing conflict's badge is set again when the versions changed, though code and message did not | Its detail holds both versions and would go stale |
| A guess whose mark is gone while the page is unchanged is painted again, without asking | Closing or handling a card clears marks |
| An owed pass rests like any page-change pass, so `replay_scheduler.test.js` waits for it by polling where it waited one task | R6. The assertions are the same |
| Teardown also drops a waiting pass | With the rest it could be two seconds away |
| `countsAsChange` moved from `reading-session.ts` to `page-reading.ts` and is exported | One rule for what counts as a page change |
| `test/fixtures/assets/replay-boot.js` no longer copies `summary.steps` | D14 removes it. It is outside the spec's list |
| `CHOICE_BUTTONS.md`, `CONTRACTS.md` and one comment in `index.js` | They named the old file |

**A result of D3 that section 7 does not name:** a comment on a container with a short quote, found again for certain after a guess, is no longer washed whole by replay either. The quote now reaches the highlighter, which refuses it.

## Proof

One Linux machine with 4 cores, Node 24.24.0, Chromium, tests run as an ordinary user.

| Check | Result |
| --- | --- |
| `gate:unit` before any change (`7d3ec77e`) | lint passed; 4,634 tests: 4,597 passed, 1 failed, 36 skipped; 201 s |
| `gate:unit` on the final code | lint passed; 4,656 tests: 4,620 passed, 0 failed, 36 skipped; no helper left running; 208 s |
| The specs of section 8 for B5b and the B5a list, Chromium, one command | 390 passed, 0 failed, 2 skipped; 349 s |
| `lahe.js serve` processes before and after | 0, 0 |

The 2 skipped: the persisted-restore case of `bfcache_restore.spec.js`, which this Chromium refuses, and the screenshots of `choice_style.spec.js`. They ran in one command and not one file at a time. `large_review.spec.js` also passed three times alone, 13 of 13 (80 to 88 s).

The two halves of the gate (`lint`, `test:unit`) ran side by side. The one failure before was "a page recorded on its own keeps its own review" in `page_routes_carried.test.js`. It did not come back in two later runs, and no file of this slice touches it. I did not look for its cause.

No code or test changed after these runs. Only this record did.

**The large review**, longest task in ms, one run at a time. The first three rows are runs of the spec's own cases. Single runs move a lot here, so the last three rows take old and new in turns.

| | Old | New |
| --- | --- | --- |
| Loading (limit 1,200) | 627, 679, 640; later 609, 1,063, 631 | 800, 802, 803 |
| Typing in an edit (limit 100) | 61, 51, 100; later 57, 54, 55 | 70, 54, 63 |
| A commit (limit 500) | 262, 370; later 234, 370, 239 | 395, 369, 486 |
| Loading, nine of each in turns, median | 833 (609 to 969) | 799 (514 to 1,016) |
| A commit, five of each in turns, median | 320 (305 to 400) | 251 (237 to 331) |
| One pass over the open review, nine of each in turns, median | 52 (43 to 66) | 50 (36 to 59) |

The first rows looked slower, so I measured in turns; there is no difference I can show. The old code failed its typing limit once, at exactly 100. The counts are the same before and after, in every run: 20 card repaints and 40 Send button repaints for ten keys, 0 Done refreshes; 683 card repaints and 6 Send button repaints for a commit.

## The old files against the new

The scripts are outside the repository. The old side is `7d3ec77e`.

| Run | Size | Differences |
| --- | --- | --- |
| `compare` and `splitRegion`, Node | 20,000 pairs (content changed 9,653, applied 5,269, reapply 4,363, earlier revision 715) and 40,000 searches for a split, 4,495 found | 0 |
| Whole passes, Chromium | 108 seeds of 60 steps: 6,588 states, 6,891 passes, 6,336 records written, 145 conflicts answered | 0 |
| Rail calls in the same run | old 621,612, new 3,042 | |

**With a rule broken on purpose:** the before asked ahead of the split, 24 differences in 20,000 pairs. A conflict's text written anyway, the open edit not checked, and one page change dropped in `renew`: each seen within ten seeds.

**What the pass run leaves out of the comparison:** `passes`, `regionsProbable` and `recordsFailed`, as the spec says; `regionsProbableCleared`, which follows from D8; the mark and notice of a guess on a whole section, and any old mark the highlighter would refuse with the comment's quote (D3); and an emptied conflict node waiting for focus to leave, which the new code takes off at the next pass, as R68 says, and the old one kept if the record had since been lost.

**Differences met while building it, all explained:** the stand-in rail first stood where the guard could see it, so fewer card writes gave fewer failed repairs; the highlighter's stylesheet did the same once.

**Not covered by it:** the settling window (closed by hand), passes started by timers, edits with new blocks while they are open in the editor, and real key presses. The unit and browser suites hold those.

## What a pass reads

Chromium, `large-review.html` with its 10,000 elements. A page call is one read of an attribute, a child list, a first child, a text or a markup, so the numbers are not those of section 4, which counted in Node. "Old" already has B5a's page reading and run walk.

| Operation | Old | New |
| --- | --- | --- |
| 300 comments, nothing changed | 33,545 page calls; 1,800 rail writes | 33,545; 300 rail reads, 0 writes |
| 50 edits put back, 250 comments | 60,054; 1,850 rail writes | 60,004; 350 reads, 0 writes |
| the same page again | 57,421; 1,850 rail writes | 57,371; 350 reads, 0 writes |
| 1, 10, 100 lost comments, first pass | 86,790; 86,556; 84,216 | the same |
| the same, page unchanged | the same again; 1, 10, 100 guesses, each said on its card | 56,553; 56,391; 54,771; 0 guesses, nothing said |
| 1, 10, 50 runs added | 76,245; 253,572; 1,045,612 | 76,245; 76,965; 80,165 |
| 1, 10, 50 runs in place | 56,642; 57,281; 60,121 | the same |
| 30 decision groups, painting only | 916,410 | 30,665 |
| 30 decision groups, a whole pass | 946,955 | 30,665 |

A pass that puts 50 edits back reads 17,543 texts on a page of 16,247. Which edits were taken back, and which later record owns a block, is worked out once a pass.

## Old test cases

As section 6 says, with these counts: `replay_pass` 51 stay of 65, 7 new; `replay_run` 0 stay; `replay_scheduler` 4; `reverted_edit` 6; `observer_gate` 2; `refused_not_replayed` 8; `flow_fix_g2` 4; `protect_vocabulary` unchanged.

- The twelve shapes of a handled run that must not be reopened are three cases in `page-check.test.ts`. The check takes the page's text and no markup, so a lost bold or a wrong tag cannot reach it.
- Three lines of `observer_gate` that passed no change, or a change with no target, went: the types refuse them.
- "Split review 3" in `replay_pass.test.js` still passes the old `observed` field, which nothing reads now, so it checks less than it did. I left it, as I was told to change no other line. A new case covers the same with `pageSaid`.
- `replay_run_fix_round.spec.js` counts page walks by replacing `leafWalk` on the registered object. The new code imports it, so that count is always 0. The large-review cases and the table above hold it now.

## Tests seen failing first

- The seven new cases of `replay_pass.test.js` on the old file. The one about the commit fails there only because its input has the new shape.
- "Twenty lost comments", the whole-section guess and the caret beside a bold word, on the old bundle.

**Not seen failing:** the unit tests of the pure modules, which were written just after their modules, not before; and "fifty edits" and "twenty runs" of `large_review.spec.js`, which B5a's work already made pass.

## Not run

Firefox, WebKit, the rest of the browser suite, `check:layer`, `check:menubar`, and nothing on a Mac. No one has used a page by hand.

## Line counts

| | Lines |
| --- | --- |
| Old `replay.js` | 4,370 |
| 28 new modules | 2,910 |
| Forwarder | 19 |

## Follow-ups

- A pass over an unchanged page still reads the page once (open question 1).
- `page_routes_carried.test.js` failed once here before any change (above).
- `split review 3` and the `leafWalk` count (above) can be tidied when someone may change them.
- `index.js` `persist` refreshes the whole list for each saved record. Carried to B12, as decided.

## To delete at cleanup

- `test/unit/replay_run.test.js`: a header only, its cases moved.
- `test-results/`: Playwright output.
