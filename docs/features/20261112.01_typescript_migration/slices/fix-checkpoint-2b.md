---
read-when: Merging the repairs checkpoint 2b asked for, or looking into an intermittent browser failure that was still open after them.
---

# The repairs from checkpoint 2b

## Short version

- **All eleven failures are fixed**, on the branch `claude/fix-checkpoint-2b`. One is a code change (a mouse move reads fewer blocks). The rest are test changes.
- **`gate:unit`:** 7,230 tests, 7,192 passed, 0 failed, 38 skipped, lint passed.
- **The eight changed spec files, once in each browser:** Chromium 174 passed, 2 skipped. Firefox 170 passed, **1 failed**, 5 skipped. WebKit 171 passed, 5 skipped.
- **That one failure is not one of the eleven** and was there before this work. It and two other intermittent failures turned up along the way. See "What is left".
- **`dist/` was not committed**, and product code changed, so `check:layer` will fail until the bundle is rebuilt.
- **Not run:** `npm run gate`, the whole browser suite, `check:menubar`, anything on macOS or Windows.

A Linux machine, as root, 4 workers, Node 24.24.0, pandoc 3.1.3. No `lahe.js serve` process before or after the runs.

## Each failure

"Old" is the test before the change, under the condition the record named. "New" is the repaired one under the same condition.

| # | What changed | How the old one was made to fail | Old | New |
| --- | --- | --- | --- | --- |
| 1 | Code: one `gapAt` call remembers whether each leaf holds words | The case as it was, WebKit: a move read 14 markups | failed | passed 3 of 3 in each browser |
| 2 | Waits until the drop point belongs to the run | 60 repeats, WebKit | 18 failed | 60 passed |
| 3 | Expects the one host to stay the only one; the name says so | The case as it was, each browser | failed | 6 passed, 3 times in each |
| 4 | Waits for `settled()` before watching | Watching kept on until the load settled | 3 of 3 failed | 3 of 3 passed |
| 5 | The time of day is left out of the comparison | A 61 s wait after the first reading | failed in all three | passed in all three |
| 6 | Waits poll every 100 ms; the reader's scroll is made in the page | 30 repeats of both cases, WebKit | 7 of 60 failed | 60 passed |
| 7 | A rebuilt file is dated at the present time | A rebuild, then a reload, counting loads | 2 loads, 8 of 8 | 1 load, 8 of 8 |
| 8 | Reads pending, tears down and reads again in one turn | Each frame held 200 ms, WebKit | 7 of 15 failed | 15 passed |
| 9 | One more key in the same call as the ten; counting starts as it comes up | A 1.2 s wait before the keys, each browser | read 12 for 10 | read 10 |
| 10 | The build that applies the edit carries the block's `data-lahe-id` | One more load after the answer, each browser | `ready` | `handled` |
| 11 | Skips only when the file or folder can still be read | Run as root | 2 failed | 2 skipped as root; 25 of 25 passed without root's right to read anything |

Notes on single failures:

- **1.** `leavesAfter` takes an optional map, and `gapAt` makes one for each call. `gap-finder.test.ts` counts the reads: 1 for each block, where the old code read 2. The why is in [browser-review-layer-editing.md](../../../ongoing/code/browser-review-layer-editing.md). `large_review.spec.js` then passed 46 of 46, 3 times each in WebKit and Chromium.
- **2.** The test is repaired; the behavior is not changed. In WebKit the edit bar can still cover a new line for a moment, and [browser-review-layer-editing.md](../../../ongoing/code/browser-review-layer-editing.md) says the bar never covers the caret's line.
- **4.** The unchanged file passed 3 of 3 by itself on this machine, so the condition was forced as above.
- **6.** A real wheel waits for a frame, so the test now sends a `wheel` event and calls `scrollTo` in one turn. With the layer changed to ignore the reader, the repaired case still failed. `pollPage` gained a `polling` option.
- **7.** The two named cases passed 32 of 32 unchanged here, so the proof is the load count. A file rebuilt after a page was asked for and before its first answer still loads that page twice, by design.

### A second fault found in a failure 5 test

"With Hold on, a comment made while cards come in" failed once in WebKit with 37 held where 1 was expected: 3 of 20 repeats in a probe. The fixture wrote 36 comments for another page straight into storage and never marked them as sent. Every start sent them, and Hold counted them if it went on first. The product is right to hold what was never sent. The fixture now marks them as sent. It then passed 30 of 30.

### Whole files, three times alone

| File | Browsers | Result |
| --- | --- | --- |
| `large_review` | WebKit, Chromium | 46 passed each run |
| `free_writing_host` | WebKit | 26 passed, 3 skipped each run |
| `highlight_page` | all three | 6 passed each run |
| `zoom_viewer` | WebKit | 20 passed, 2 skipped each run |
| `start_and_stop` | WebKit | 58 passed each run |
| `start_and_stop` | Firefox | run 1 passed 58; runs 2 and 3 had 1 failure each |
| `graceful_failure` | Chromium, Firefox | 7 passed each run |
| `live_chart_observer` | WebKit | 4 passed each run |
| `reverted_edit` | WebKit | 4 passed each run |

## What is left

Three intermittent failures, none among the eleven and none fixed here.

1. **A page error, "too much recursion", in Firefox. Cause unknown. This one could be a fault in the code.** It happened once, in `start_and_stop.spec.js`, "the reader opens Done, folds all of it, and searches": every comparison passed, and the list of page errors held that message. No stack was caught. It did not come back in 16 repeats of that case, 4 runs of the "a load in pieces" group or 6 runs of the whole file with a probe that prints stacks. It was not tried on the old code.
2. **`start_and_stop.spec.js:263`, "a swapped body gives back the pane's scroll".** Firefox. The pane reads 5770 where the test just set 150, before the body is swapped. 7 of 30 repeats; 4 of 30 with the spec as it was before this work. A guess, not checked: a scroll to the note box, started by the typing, lands after the test sets the position.
3. **`live_chart_observer.spec.js`, "thirty redraws inside the commented svg".** WebKit, `--repeat-each=15` on the file: 3 of 15 timed out waiting for one more replay pass. It passed in every run of the file by itself. It was not tried on the old code.

## Choices made without asking

- The Hold fixture was repaired, though checkpoint 2b did not name that fault: it is in one of failure 5's two tests.
- pandoc stayed at the machine's 3.1.3. The unit run counts it as not usable, so 27 pandoc tests skipped, where checkpoint 2b's 3.6.4 ran them. No change here touches rendering.
- `gate:unit` ran in a clean worktree of the last code commit. In the main checkout it failed on one test, which found timed sleeps in the uncommitted probe specs.
- Each commit ends with the line the brief gave, with a session line above it.
- `libnss-myhostname` was installed with apt-get.

## To delete at cleanup

- `test/browser/zz_probe_*.spec.js`: uncommitted probe specs used for the proofs above.
- The worktree named `clean` in the session's scratch folder.
- The rest of that scratch folder: logs, small scripts and copies of two source files.
- `test-results/` in the checkout.

## After the review

The orchestrator read every change and joined main (nothing conflicted; both bundles rebuilt). All eleven are accepted as they are.

- **The recursion in Firefox** ("What is left", 1): the rail's drawing was read and holds no loop, and nothing is guessed. `errorsOn` in `start_and_stop.spec.js` now keeps the stack of such an error, so the next time it says where it was. On the board as LAHE-firefox-recursion-once.
- **The pane's scroll in Firefox** ("What is left", 2) is mended: Firefox scrolls to the caret some frames after a key, over the position the test had set. The test now sets it until it stays. It failed on the Mac before the change; after it, 60 repeats in Firefox passed.
- **The redraws in WebKit** ("What is left", 3) are on the board as LAHE-redraw-pass-webkit-flake.
