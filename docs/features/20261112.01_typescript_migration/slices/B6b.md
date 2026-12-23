---
read-when: Reviewing or merging slice B6b (the pieces of the rail that stand alone) of the TypeScript migration, or starting B6c.
---

# B6b: the pieces of the rail that stand alone

## Needs the orchestrator before the pull request

- **`rail-types.ts` is unchanged.**
- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then.
- **Decide one reading of the spec.** R102 says a new scheme closes what hangs open. The style list is left open, because its own preview is what changes the scheme: closing it broke `style_switcher.spec.js` ("a pick leaves the dropdown open").

## Outcome

Eighteen modules under `src/browser/review-layer/rail/` draw the head's controls, the search and filter, the problem chips, the two footer questions, the toasts, the grip, the pill and the move between the pill and the rail. All are registered in `LAHE.railParts`. `overlay.js` makes each one in `mount` and keeps the facts. It went from 7,166 to 4,682 lines. `LAHE.overlay` keeps every name it had.

## What a person or an agent will notice

- A problem chip's raw error is behind Details (D5).
- A review that could not be ended says "The review was not ended. Your work is kept in this browser. Try again in a moment.", with the reason behind Details (D6).
- A toast's 10 seconds start when it can be seen (D3).
- Two slow presses on the grip that a busy page delivers together no longer reset the width, and swipe speed is read the same way (D7).
- A "Copied" answer, or the focus on a chip's button, survives another chip coming or going, and a remount (D10).
- Opening or collapsing the rail copies only the cards that show (D11).
- Opening anything that hangs over the rail closes whatever else was open, and a new scheme closes it, except the style list (D14).
- The "..." menu now closes on Tab wherever the focus is, not only when it is on a menu item.

| | Before | After |
| --- | --- | --- |
| Chips, light | ![before](../shots/b6b-d5-before-light.png) | ![after](../shots/b6b-d5-after-light.png) |
| Chips, dark | ![before](../shots/b6b-d5-before-dark.png) | ![after](../shots/b6b-d5-after-dark.png) |
| Ending failed, light | ![before](../shots/b6b-d6-before-light.png) | ![after](../shots/b6b-d6-after-light.png) |
| Ending failed, dark | ![before](../shots/b6b-d6-before-dark.png) | ![after](../shots/b6b-d6-after-dark.png) |

## Departures from the spec

| Departure | Why |
| --- | --- |
| A new scheme leaves the style list open | See above |
| `createToastColumn` and `createRailGrip` take no `now` | Under D7 they read the events' own times, so nothing would use it |
| `toast-swipe.ts` gained `createSwipe`, and `rail-grip.ts` exports `createDoublePress` | D7 can be tested with no page |
| `elements.ts` also exports `createDetails`, and takes the few members it writes, not `Node` and `Element` | Chips, the refusal and the end panel share one Details; a fake can be typed with no cast |
| `popover.ts` takes structural types for the document, root, owner and button | The same |
| `FailureBook` has `reload()` | The old rail read the stored chips again at each mount and listed the standing ones first. The comparison found it |
| `Toast` has `paused` and `armed`, `ToastColumn` has `boxes(id)`, `StyleDropdown` has `open` and `isOpen`, `PaneHead` has `isFilterOpen`; also exported: `chipLines`, `spotFromRect` | The rail's self-reports and the tests need them |
| Also exported: `FOLD_ALL`, `FILTER_LABEL`, `FILTER_EMPTY`, `SEARCH_PLACEHOLDER`, `searchEmptyText`, `searchMatches`, `RAIL_KEY_STEP`, `RAIL_GRIP_LABEL`, `TOAST_MS`, `TOAST_OUT_MS` | `LAHE.overlay` keeps every name until B6c |
| The rail object lost `setReview`, `openFilterPopover`, `closeFilterPopover`, `closeStylePanel`, `toggleStylePanel`, `cancelEndReview`, `clickEnd` and `clearToasts` now, not in B6c | No reader anywhere, and the code behind each moved in this slice |
| A card's "Mark as done" menu uses the popup rule already, though cards are B6c's | R92 names it |
| A stored chip whose code this build does not know is dropped on load | A chip is typed by its code |
| `failures.add` no longer checks its argument itself | The type refuses it |
| Browser cases added beyond section 8: one in `rail_chips` (D10), `rail_menu` (D14), `rail_resize` (D7), `end_review` (D6), and three in `large_review` | Each difference seen failing on the old code |

## What B6c starts from

- `overlay.js` still owns the cards, the refresh, the frame, the status dot, the banner, the tabs and the preferences.
- The popup group is `popovers` in `createRail`. A new hanging thing calls `popovers.add`.
- `failures`, `toasts` (the stack) and the search words live for the life of the rail. Every other piece is made at each mount, except the chip rows, which are kept so an opened Details stays open.
- The reports in `overlay.js` find the pieces' nodes by class. `rail-report.ts` takes them over.
- `pillFacts` is filled in two places (the Hold chrome and the tab counts) and drawn by `pill.draw`.

## Proof

One Linux machine, 4 cores, Node 24.24.0, Chromium.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`ec878b3d`) | 4,861 tests: 4,817 passed, 2 failed, 36 skipped, 6 todo |
| `npm run gate:unit` on the final code (`a04e699a`) | 4,898 tests: 4,854 passed, 2 failed (the same two), 36 skipped, 6 todo; lint passed; no helper left running; about 220 s |
| Section 8 "every part" and "B6a also" (20 files), one command | 178 passed, 2 skipped, 0 failed |
| Section 8 "B6b also" (16 files), beside it | 94 passed, 0 failed |
| Both browser commands, wall time | 224 s |

The two unit failures: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence". The 2 skipped are the screenshot cases of `zoom_viewer.spec.js`.

An earlier final gate run had a third failure, which was mine: two new cases waited with `setTimeout`. They wait for a frame now.

`lahe.js serve` processes before and after: 0 and 0.

### Counts of work, on `large-review.html` with 362 records

| Operation | Old | New |
| --- | --- | --- |
| Nodes copied to close or open the rail (Done tab) | 15,323 | 280 |
| Cards whose words are read when one changes during a search | 320 | 1 |
| DOM writes to add a fourth chip | 5 | 1 |
| DOM writes to open the menu | 2 | 2 |
| DOM writes for a changed storage status | 24 | 19 |

## The old rail against the new

The old side is the branch's start, `ec878b3d`. The scripts are outside the repository: two pages, one bundle each, the same seed and a paused clock, random steps on the rail object and real clicks and keys.

| Run | Comparisons | Differences |
| --- | --- | --- |
| 8 seeds of 1,000 steps on 60 cards | 8,000 | 0 |
| 300 steps on 400 cards | 300 | 0 |
| Pictures of section 9 that B6b touches, 28 scenes light and dark, 1280 by 800, scale 2 | 56 | 0 pixels |

**Writes.** DOM writes: 351,799 old, 308,846 new. 9 of the 8,300 steps counted more for the new rail, each a remount: the kept chip list leaves the old, detached tree and is still watched for one tick, while the old rail built its list where nothing was watching yet. Storage writes were equal.

**What the comparison leaves out, and why.** Chip and end panel Details (D5, D6); the label of a chip's copy button (D10); scroll while the pane's height differs, which D5 causes; Escape before a step that opens or closes something over another, and before Tab (D14, Tab); the focus taken off a chip button before a chip step (D10).

**Found by it and fixed:** a card that changed and then moved tab was judged by the old tab's search; chips after a remount were in another order and had lost a stored field.

**Each can fail.** The "+N more" words, the pill's held count and the filter button's attribute, each changed in the new bundle, were reported.

## Old test cases

Section 6 gives 6 cases to part b.

- Moved to `failure-list.test.ts`: `storage_quota_typing` 361, `sync_client` 216, 228 and 413.
- Stay until B6c, since they need `createRail`: `active_filter` 147 and `unanswered_prominence` 253. Their pure rules are also in `pane-search.test.ts` and `clipboard.test.ts`.

None was dropped, and no suite became empty.

## Tests seen failing first

- The new module suites failed because the module or the export did not exist, except `elements`, `popover` and `clipboard`, whose tests and modules were written in one step, so they were not seen failing.
- D5, D6, D7 (the double press), D10, D11, D14 and the one-card search each have a browser case that failed on the old code and passes now.
- D3 is held by `toast-stack.test.ts`, which the old rail has no module for. The swipe half of D7 is held by `toast-swipe.test.ts` only.

## Line counts

| | Lines |
| --- | --- |
| `overlay.js` before and after | 7,166 and 4,682 |
| The eighteen modules | about 2,470, none over 255 |
| New unit suites | about 750 |

## Not verified

Firefox, WebKit, the rest of the browser suite, `check:layer`, `check:menubar`, and nothing on a Mac. No one used a page by hand. `rail_chips` sends Alt+Shift+Tab in WebKit, which has not been run.

## Follow-ups

- `PERFORMANCE.md`'s new rules and cases are B6c's edit (spec section 13).
- `toast-screen.ts`, `head-menu.ts`, `style-dropdown.ts` and the other drawing pieces have no unit suite; the browser specs hold them.

## To delete at cleanup

- `test-results/`: Playwright output.
