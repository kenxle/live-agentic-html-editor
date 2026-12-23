---
read-when: Deciding whether slice B5b (replay) can merge, or looking for what a replay pass costs on a large page.
---

# B5b check: three browsers and a pass

Checked at commit `19da7a39`. "Main" below is `ef451665`. No product code or test was changed.

## Short answer

- I found no failure that is clearly from B5b.
- One WebKit test failed more often on the branch than on main (the menu bar V5 test). It also fails on main. I do not know the cause.
- **A replay pass on an unchanged large page takes 50 ms or more.** With 300 records it did so in every sample. This breaks the no-long-task rule.

## Machine

A Linux virtual machine: 4 virtual CPUs (Intel Xeon, 2.3 GHz), 15 GB of memory, no swap. Node 24.24.0, pandoc 3.1.3. Headless Chromium 151.0.7922.34, Firefox 153.0, WebKit 26.5. Tests ran as an ordinary user, one run at a time. Browser runs used 4 workers and `--trace off`.

## Part 1: the checks

| Run | Passed | Failed | Skipped | Did not run |
| --- | --- | --- | --- | --- |
| `gate:unit` (lint passed; 4,729 tests) | 4,684 | 9 | 36 | 0 |
| `check:layer` | passed: both bundles current | | | |
| Chromium (1,013 tests, 12.9 min) | 993 | 3 | 9 | 8 |
| Firefox (1,013 tests, 17.2 min) | 992 | 6 | 15 | 0 |
| WebKit (1,013 tests, 16.9 min) | 991 | 6 | 14 | 2 |

The tests that did not run come after a failure in a serial group. All of them passed in the later runs of their file alone. I did not read the reason for each skip.

### Name lookup (known on main)

Node on this machine does not resolve `*.lahe.localhost`. Every case here ends in `getaddrinfo ENOTFOUND`, three times out of three on the branch and on main.

| Run | File | Cases |
| --- | --- | --- |
| Unit | `markdown_linked_docs.test.js` | 1 |
| Unit | `markdown_review.test.js` | 1 |
| Unit | `review_command.test.js` | 1 |
| Unit | `write_command.test.js` | 6 |
| All three browsers | `markdown_render.spec.js` (document style from the helper) | 1 each |
| All three browsers | `static_site_folder.spec.js` (page with another review's script line) | 1 each |

### Other failures

| Browser | Test | What failed | Alone, on the branch | On main | Cause |
| --- | --- | --- | --- | --- | --- |
| Chromium | `large_review`, typing in an edit | longest task 102 ms, limit 100 | passed 3 of 3 (13 of 13 cases) | a different case (commit, 1,119 ms, limit 500) failed 1 of 3 | timing under 4 workers |
| Firefox | `ac2_walk` | the "save a note" click left the two runs in different states | passed 3 of 3 | not run | not known |
| Firefox | `reload_claim`, second-window chip | the window was still read-only after 5 s | passed 3 of 3 | not run | not known |
| Firefox | `library_stable_address`, V43 and V40 | `page.goto` on the Library never answered | failed 1 of 3 (V44 that time) | failed 1 of 3 | known on main |
| WebKit | `mark_done`, refused comment | the card was not closed within 10 s | passed 3 of 3 | not run | not known |
| WebKit | `ac2_walk` | the "save a note" click saved the note in one run and not in the other | failed 4 of 12 | failed 3 of 12 | not known; not from B5b |
| WebKit | `takeover_walk`, the real button | the comment made after the takeover did not reach `events.jsonl` in 10 s | failed 3 of 12 | failed 4 of 12 | not known; not from B5b |
| WebKit | `menubar_summary`, V5 second browser | the summary had cleared, but the log held no `reply.seen` line | failed 25 of 88 | failed 13 of 88 | not known |

The runs of 12 and 88 were made with `--repeat-each` and one worker, after the three single runs.

Two of these deserve a look. The first is not from B5b. For the second I cannot say:

- **`takeover_walk` in WebKit.** The test says a reviewer pressed "Review here instead", got the takeover, typed a comment, and the comment did not reach the log in time. That is either a slow test or a lost comment. I did not find out which.
- **V5 in WebKit.** The gap between branch and main may be chance. It moved a lot between blocks of 16 runs (main: 1 to 5 failures, branch: 4 or 5). Both fail at the same line with the same message.

## Part 2: what a pass costs

Chromium, `large-review.html` (10,080 elements in the document), the bundle of this branch. The fixture boots the real layer with no helper. Comments were made through the real comment surface. The 50 edits were typed with real keys and committed. Then the page was reloaded, so the first pass put the edits back and the measured passes found them in place.

"40 open records" is 40 open comments and nothing done. Each row is 21 passes of `LAHE.replay.runPass("manual")` after 3 that do not count, each in its own task. In the last case one paragraph with no record on it was changed just before each pass, outside the timing.

No measured pass wrote to the page, lost a record, failed, or wrote to a card.

### Normal speed (ms)

| Case | Median | Fastest | Slowest | Passes of 50 ms or more |
| --- | --- | --- | --- | --- |
| 40 open records, unchanged | 37 | 29 | 55 | 6 of 21 |
| 300 comments, unchanged | 64 | 54 | 120 | 21 of 21 |
| 50 edits in place, 250 comments, unchanged | 89 | 62 | 125 | 21 of 21 |
| the same, one paragraph changed before each pass | 96 | 62 | 169 | 21 of 21 |

### Processor slowed four times (ms)

| Case | Median | Fastest | Slowest | Passes of 50 ms or more |
| --- | --- | --- | --- | --- |
| 40 open records, unchanged | 228 | 171 | 687 | 21 of 21 |
| 300 comments, unchanged | 540 | 267 | 855 | 21 of 21 |
| 50 edits in place, 250 comments, unchanged | 354 | 277 | 871 | 21 of 21 |
| the same, one paragraph changed before each pass | 542 | 302 | 1,038 | 21 of 21 |

Load average (1 minute) while measuring was 0.4 to 1.3 on 4 CPUs. The slowed numbers swing widely, and the slowdown was often more than four times. Do not read the order of the slowed medians as meaningful.

### Where the time goes (third case)

A CPU profile of 60 passes run back to back, sampled every 50 µs, at normal speed: 6.6 s inside `runPass`, plus 0.24 s of garbage collection.

| Part | Share of the pass |
| --- | --- |
| Finding places | 59% |
| Reading the page (turning elements into words) | 35% |
| Comparing | 3% |
| The rest | 3% |

Each sample is counted in one row. Comparing is anything under `compare`. Reading is time in the page reading and text modules. Finding is the rest of the time under `placeOf` or `resolve`.

Time by function (self time):

| Function | File | Share |
| --- | --- | --- |
| `holdsProbe` (does this element's text hold these words) | `anchoring/candidates.ts` | 50% |
| `collectNodeText` | `domain/block-text.ts` | 8% |
| unnamed functions | `anchoring/page-reading.ts` | 6% |
| `innermostByWords` | `anchoring/candidates.ts` | 4% |
| `normalizeText` | `domain/text.ts` | 4% |
| `collapseSpaces` | `domain/text.ts` | 4% |
| `byStamp` | `anchoring/anchor.ts` | 4% |
| `restorePreformatted` | `domain/block-text.ts` | 3% |
| `textOf` | `domain/block-text.ts` | 2% |

Inclusive time: `placeOf` 93%, `resolve` 90%, `byWords` 74%, `byStamp` 15%, `applyAt` 5%, `compare` 3%, `paintChoicesOn` under 1%.

Why: each record is searched for again in each pass. The search by words starts at the body and tests the text of each element on the way down, and this fixture has 560 sections side by side. So the cost grows with records times page size. `applyItem` asks `placeOf` first and uses the element it already holds only when the search fails.

### Work whose answer cannot have changed

On an unchanged page with unchanged records, almost the whole pass. It wrote nothing and told no card anything, and its reading, finding and comparing (97% of the time) gave the same answers as the pass before. The page change counter and the record store could have said this before any of it was done. The things that can change without a change to the page are a record, the open edit, and the settling window.

In the changed-page case one paragraph with no record changed, and the pass still searched for all 300. It cost about the same as an unchanged page.

### The 50 ms rule

**A pass on an unchanged page breaks it.** A pass is one task. At 300 records every sample was 50 ms or more at normal speed. At 40 records the median was 37 ms and 6 of 21 were over. Slowed four times, every sample in every case was over, with medians of 228 to 542 ms. The rest between passes limits how often this happens. It does not make any one task shorter.

## What I did not run

- `check:menubar`, and nothing on a Mac.
- A measurement of main's bundle, so this says nothing about whether B5b made a pass faster or slower.
- A pass with a connected helper, with done records in the review, or with an edit open.
- A pass in Firefox or WebKit.
- A CPU profile of the other three cases.
- Main runs for the tests that passed three times alone on the branch.
