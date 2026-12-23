---
read-when: Reviewing or merging slice B7a (the zoom viewer) of the TypeScript migration, or starting B7b, B8b, B6c or B12.
---

# B7a: the zoom viewer

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then.
- **One browser test fails on the branch's start as well as here:** `page_hotkeys_fenced.spec.js` 210, "typing in the rail's own fields never reaches the page" (see Findings). The full gate will show it until it is fixed.

## Outcome

Seven modules under `src/browser/review-layer/rail/` hold the zoom viewer: `zoom-rules.ts`, `zoom-picture.ts`, `zoom-css.ts`, `zoom-button.ts`, `zoom-view.ts`, `zoom-report.ts` and `zoom.ts`. They register as `LAHE.zoom` (`zoom`, `zoom-rules`). `src/layer/zoom.js` is an 11-line forwarder, down from 1,097 lines. The viewer no longer reads `LAHE.railParts`: `zoom-css.ts` imports the tokens from `rail-theme.ts`.

## What a person or an agent will notice

Nothing on screen. The one difference is work: a pointer over a drawing of 400 parts costs 3 computed styles where it cost 398 (D16).

## Departures from the spec

| Departure | Why |
| --- | --- |
| `test/unit/zoom.test.js` is not left empty for removal. It holds the new cases for `createZoom` (when the button may show, K6, focus, rebuild, teardown) | Its old cases all moved, and these test the module it was named for |
| Also new: `test/unit/zoom_picture.test.js`, `test/unit/zoom_view.test.js`, and the helper `test/unit/zoom_fake_page.js` | The spec names `zoom-button` and the moved cases. The view's keys and the inert copy had only browser specs. A fake element cannot be typed without a cast, so these are `.js` |
| The fake page's `setTimeout` is written as a property | `no_arbitrary_sleeps` matched the method name. Nothing waits on it |
| `leave()` also serves the pointer leaving the window. The old code cleared "pointer over the button" there; now the button's own `pointerleave` does it | The signature has one method for both, and browsers send `pointerleave` in that case |
| `view` and `zoom.ts` are 308 and 335 lines against 230 and 200 planned | Both are under the 400 limit |
| The folder doc has five paragraphs beyond the spec's text | The old file's comments held traps (WebKit's focus order, what earns a button) that would have been lost |
| Commit messages carry a `Claude-Session` line above the brief's co-author line | The session's own rule; the brief's line is still last |

## Findings

- **`page_hotkeys_fenced.spec.js` 210 fails at `4da328e4`.** The test types in the card's note, then folds a `handled` reply and expects `folded`; it gets nothing. It looks like the fix of PR #144 doing its job (an answer to a comment being reworded now waits), with this spec not updated. Read, not proved.
- **The button is not placed again when the rail opens or closes under a resting pointer.** It stays where it was, which can be on top of the open rail, until a scroll or until the pointer moves to another picture. Old and new alike.
- `src/shared/manifest.js` still says, in the `railParts` and `rail_parts.js` entries, that `zoom.js` reads them. Those entries are not this slice's. B6c drops them.

## What the next part starts from

- After B7a nothing outside `overlay.js` reads `LAHE.railParts` for the zoom viewer's sake.
- `index.js` is unchanged: `createZoom`, `bind`, `close`, `hideButton`, `teardown`, `info`, `probe`, `probeRect` are called as before. `unbind` and `isOpen` are gone (D17).

## Proof

One Linux machine, Node 24.24.0, Chromium. "Start" is `4da328e4`; "final" is `a6054db8`.

| Check | Result |
| --- | --- |
| `npm run gate:unit` at the start, before any change | 5,008 tests: 4,964 passed, 2 failed, 36 skipped, 6 todo |
| `npm run gate:unit`, final | 5,043 tests: 4,999 passed, 2 failed (the same two), 36 skipped, 6 todo; lint passed; no helper left running |
| `bundle_registration`, `rail_design`, `rail_focus`, `typing_cost`, `cp1_walk`, `ac3_walk` | 28 passed |
| `zoom_viewer`, `present_mode`, `page_hotkeys_fenced`, `style_switcher` | 59 passed, 1 failed (above), 2 skipped |
| `large_review`, alone | 12 passed |

The two unit failures, both runs: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence". The 2 skipped browser cases are the screenshot cases of `zoom_viewer.spec.js`, which need `LAHE_ZOOM_SHOTS`.

The failing browser test was run alone on the final code and in a copy of the start: it fails the same way in both.

`lahe` helpers running before and after: 0 and 0.

**Not run:** Firefox, WebKit, a Mac, and the rest of the browser suite.

**Tests first.** The rules and picture cases were seen to fail before their modules existed. The button, view and `createZoom` cases were written before their code but not run until after it; each was then shown to fail by breaking its rule in a copy.

## The old viewer against the new

The old side is the start's tree and its own bundle. The scripts are outside the repository.

| Run | Comparisons | Differences |
| --- | --- | --- |
| Rules and `svgOwnSize`, 100,000 random inputs for each | 800,000 | 0 |
| The sheet, byte for byte | 2,904 bytes | 0 |
| The tree in the closed root, on a fake page | 13 nodes | 0 |
| Random zoom steps, both bundles side by side in Chromium: 8 seeds of 150 | 1,200 steps | 0 (one step needed a second reading) |
| Picture 7: button and view, drawing and image, rail open and closed, light and dark, 1280 by 800 at scale 2 | 24 pictures | 0 pixels |
| K6, 400 pointer moves over a drawing of 400 parts | computed styles and rectangles of the drawing | old 398 and 399; new 3 and 4 |

**Each can fail.** `MIN_SIDE` one higher: 3,452 differences in the rules. One radius in the sheet: the bytes and the tree differ. The button's inset one higher: 3 of 8 steps differ, and 12 of 24 pictures.

**The page run's noise.** Its first form differed from itself, the old bundle against the old, through animated key scrolling, random ids written into the page, and pointer events Chromium sends late after a scroll. With those removed, old against old was 0 of 1,200 before old against new was read.

## Old test cases accounted for

All 13 cases of the old `test/unit/zoom.test.js` moved, with the same outcome. Line numbers are the old file's.

| Old lines | Now in |
| --- | --- |
| 19, 24, 31, 36, 44, 52, 62, 67, 74, 105, 125 | `test/unit/browser/review-layer/rail/zoom-rules.test.ts` |
| 88, 97 | `test/unit/browser/review-layer/rail/zoom-picture.test.ts` |

## Line counts

| File | Lines |
| --- | --- |
| `zoom-rules.ts`, `zoom-picture.ts`, `zoom-css.ts` | 90, 142, 55 |
| `zoom-button.ts`, `zoom-view.ts`, `zoom-report.ts`, `zoom.ts` | 126, 308, 46, 335 |
| `src/layer/zoom.js` | 11, was 1,097 |

## Follow-ups

- Fix or update `page_hotkeys_fenced.spec.js` 210 on main.
- A board row for the button left in place when the rail opens or closes.

## To delete at cleanup

- `test-results/` in the worktree: output of the browser runs.
- `.tsbuild/` in the worktree: the compiler's output.
- The session's scratch folder under `/tmp`: the two extracted trees, the comparison scripts and pictures. `/tmp` is the system's to clear.
