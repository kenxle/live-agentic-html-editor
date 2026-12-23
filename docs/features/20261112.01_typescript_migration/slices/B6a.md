---
read-when: Reviewing or merging slice B6a (the rail's words, rules and styles) of the TypeScript migration, or starting B6b, B6c, B7, B8 or B9.
---

# B6a: the rail's words, rules and styles

## Needs the orchestrator before the pull request

- **The contract grew by three names, and lost or changed none.** `rail-names.ts` also exports `CARD_COLLAPSED_ATTR`, `CARD_LATE_ATTR` and `HAND_EDIT_ATTR`. The stylesheet modules and `overlay.js` must spell them alike, and the spec gave them no home. `rail-types.ts` is the spec's text unchanged.
- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then.
- **One large-review case fails on the build machine with the old bundle and the new one alike** (see Proof). Run it on a faster machine.

## Outcome

Nineteen modules under `src/browser/review-layer/rail/` hold what the rail says, decides and looks like: sixteen registered as `LAHE.railParts`, the five stylesheet files that `rail-theme.ts` joins, and `rail-types.ts` (types only). `overlay.js` and `zoom.js` read them and lost their own copies. `overlay.js` went from 9,051 to 7,114 lines. `LAHE.overlay` keeps every name it had.

## What a person or an agent will notice

Nothing. The sentences are today's words, the stylesheet is the old string byte for byte, and the pictures match pixel for pixel.

## Departures from the spec

| Departure | Why |
| --- | --- |
| `rail-names.ts` has the three card marks above | One spelling for the stylesheet and the cards |
| Also exported: `DOT_WORDS`, `HELPER_RESTART_MESSAGE` (status words), `RAIL_MAX_FRACTION`, `RAIL_MAX_MARGIN` (width), `TOAST_SWIPE_FRACTION`, `SWIPE_VELOCITY_WINDOW_MS` (swipe), `isBlankStartDraft` (card words) | `LAHE.overlay` keeps every name until B6c, and `overlay.js` still needs them for that. B6c can make each private |
| Each `*-css.ts` file holds one stretch of the sheet, not one region: the tabs, panes and search row are in `head-css.ts`; the banner, the style and shortcut panels and the pill are in `foot-css.ts`. Three headers are worded to match | The sheet had to stay byte for byte, so the files keep its order |
| The full test of `turn.ts` is `test/unit/rail_turn.test.js`; `turn.test.ts` holds the DOM-fits check and one case | A fake element cannot be typed as `HTMLElement` without a cast, and `test:unit` runs `.js` files only at the top of `test/unit/` |
| `overlay.js` reads the agent's answer once, when it arrives (R72). `agentState()` still returns the raw string | A caller that changed the object afterwards would no longer be seen; `sync.js` hands over a new one each time |
| `cardWait` asks `!item.handled_not_on_page` where the old code asked `=== true` | Lint refuses the comparison; the field is a boolean |
| `sampleSwipeVelocity` and `shouldDismissSwipe` no longer accept `null` | The types refuse it. The two old assertions about `null` did not move |
| The `R113` to `R118` cases are `test(..., { todo: true })` | Lint does not allow `test.todo` |

## What may be imported, and from where

All from `src/browser/review-layer/rail/`.

| Slice | Imports |
| --- | --- |
| all | `Rail` and its parts from `rail-types.ts`; names from `rail-names.ts` |
| B6b | `end-review-words.ts`, `head-words.ts`, `icons.ts`, `rail-width.ts`, `toast-swipe.ts`, `time-words.ts`, `Standing` and `StatusView` from `status-words.ts` |
| B6c | `agent-answer.ts`, `status-words.ts`, `card-wait.ts`, `card-words.ts`, `card-place.ts` (`placeIn` has no caller until then), `run-summary.ts`, `choice-answer.ts`, `turn.ts`, `RAIL_CSS` |
| B7, B8 | `fillTurn`, `setTurnTime` (`turn.ts`), `runSummary`, `choiceAnswerText` (pass the document), `captionTimeLabel`, `CHEVRON_ICON`; B7's zoom: `RAIL_TOKENS`, `RAIL_TOKENS_DARK` |
| B9 | `STATUS` (`rail-names.ts`), `LIMIT_SEPARATE_STORAGE_NO_HELPER` (`status-words.ts`) |

## Proof

One Linux machine, Node 24.24.0, Chromium.

| Check, on the final code (`3921c6ea`) | Result |
| --- | --- |
| `npm run gate:unit` before any change (`8b39f21a`) | 4,605 tests: 4,567 passed, 2 failed, 36 skipped, 0 todo |
| `npm run gate:unit` | 4,649 tests: 4,605 passed, 2 failed (the same two), 36 skipped, 6 todo; lint passed; no helper left running; 263 s |
| Section 8 "every part" specs (13 files), one command | 69 passed, 1 failed, 5 did not run (all in `large_review`); 83 s |
| Section 8 "B6a also" specs (7 files), beside it | 95 passed, 2 skipped; 120 s |
| `large_review` again, alone, without the keystroke case | 8 passed |

The two unit failures, on both runs: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence".

The 2 skipped are the screenshot cases of `zoom_viewer.spec.js`, which need `LAHE_ZOOM_SHOTS`.

**The one browser failure.** In the run beside the other command, the load case saw a 1,415 ms task against 1,200; alone it passed. Alone, "typing in an edit ... with no long task" saw a longest task over its 100 ms limit. Run back to back: old bundle 111 and 110 ms, new bundle 100 and 105 ms. It is this machine. That case's other assertions come after the failing one and were not reached.

`lahe` helpers running before and after: 0 and 0.

## The old rail against the new

The old side is `c87dbcfe`. The scripts are outside the repository.

| Run | Comparisons | Differences |
| --- | --- | --- |
| `RAIL_CSS` against the old string | 32,772 bytes | 0 |
| Every sentence: status, agent state, wait, listening, name, refusal (27,600 cases) | 220,800 | 0 |
| Every card word, place, width, swipe and turn function, the constants and the export names (40,000 made-up records) | 619,465 | 0 |
| Icons; `zoom.js`'s color declarations | 8; 22 | 0; 0 |
| Pictures of section 9, light and dark, scale 2, the zoom button and view among them | 68 pictures | 0 pixels; the rail trees equal |
| Random steps in Chromium: 8 seeds of 1,000 on 60 cards, and 700 on 400 cards (400 of them filling it) | 8,700 steps | 0; the new never wrote more |

**Each can fail.** A rule of the stylesheet changed by a pixel; a quiet threshold off by one (570 differences); the punctuation left on a cut line (1,833); one path point of an icon and one shade of the accent; three colors and the grip's width (pictures); a card placed after its equal (step 18).

**What the scripts needed to be steady.** The pictures wait until two shots match; before that the old bundle differed from itself. The step runs use a paused fake clock. The `zoom.js` host now also carries the rail's other tokens, which no rule of it reads.

## Old test cases

Section 6 gives 51 cases to part a. 34 pure ones moved out of the old suites. 17 need a rail and stay where they are until B6c, with their rules also stated in the new suites: six in `agent_liveness` (653, 677, 714, 738, 756, 917), one in `rebuild_not_the_agents_job` (519) and ten in `unanswered_prominence`. None was dropped. The extra lines inside `unanswered_prominence` about the pill and the notice belong to B6c. No old suite became empty.

## Tests seen failing first

Every new module suite and `rail_turn.test.js` failed because the module did not exist. `rail-theme.test.ts` passed at once: it compares two values that were already equal. `choice-answer.test.ts` was first written with the wrong class name and failed against the module.

## Not verified

Firefox, WebKit, the rest of the browser suite, `check:layer`, `check:menubar`, and nothing on a Mac. No one used a page by hand.

## Line counts

| | Lines |
| --- | --- |
| `overlay.js` before and after | 9,051 and 7,114 |
| The nineteen modules | about 1,830, 620 of them stylesheet |
| `src/layer/rail_parts.js` | 25 |
| New unit suites | about 1,120 |

## Follow-ups

- B6c drops `rail_parts.js`, the `railParts` entry and the names of spec section 3.
- `test/browser/large_review.spec.js`'s 100 ms keystroke limit has no margin on a slower machine.

## To delete at cleanup

- `test-results/`: Playwright output.
