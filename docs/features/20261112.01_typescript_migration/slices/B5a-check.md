---
read-when: Checking what was run on slice B5a before it was merged.
---

# B5a: the check before merge

Commit checked: `7d3ec77e`. Compared against `origin/main` at `bbab7a3d`. No code was changed.

Linux, 4 cores, Node 24, tests run as an ordinary user. Firefox 153.0, WebKit 26.5, Chromium 151.

## Result

- Firefox and WebKit: no failures in the listed specs.
- Chromium: one failure, the long task limit while typing in an edit on the large review. It also fails on main, and this commit does not make it worse.

## Runs

The three browser runs used the same 27 spec files, four workers, one run at a time.

| Run | Passed | Failed | Skipped | Did not run | Time |
| --- | --- | --- | --- | --- | --- |
| `npm run gate:unit` (lint and unit) | 4598 | 0 | 36 | 0 | 262 s |
| `npm run check:layer` | both bundles current | 0 | 0 | 0 | 1 s |
| Firefox | 184 | 0 | 4 | 0 | 234 s |
| WebKit | 184 | 0 | 4 | 0 | 252 s |
| Chromium | 181 | 1 | 1 | 5 | 165 s |
| Chromium, the 5 that did not run, by line | 5 | 0 | 0 | 0 | 53 s |

The 5 did not run because `large_review.spec.js` runs its cases in order and stops at the first failure. All 5 passed when run by line.

Skipped: `bfcache_restore.spec.js:70` in all three browsers. In Firefox and WebKit also `free_writing_host.spec.js` lines 181, 315 and 385.

## Failures

### Chromium, `large_review.spec.js:332`, "typing in an edit repaints one card, never the Done tab, with no long task"

First error line: `Error: the longest task while typing, ms` (expected less than 100, received 124).

| Where | Fails | Longest task, when recorded (ms) |
| --- | --- | --- |
| This commit, in the full Chromium run | 1 of 1 | 124 |
| This commit, alone | 0 of 3 | passed |
| Main, alone (same case, line 287 there) | 2 of 3 | 132 and 121 |

The same case was then run with one added line that prints the longest task, in an uncommitted copy of the spec, five runs per tree, one tree after the other:

| Tree | With the repo's trace setting (ms) | Median | With `--trace=off` (ms) | Median |
| --- | --- | --- | --- | --- |
| This commit | 55, 86, 72, 51, 78 | 72 | 66, 80, 73, 112, 74 | 74 |
| Main | 88, 92, 87, 73, 103 | 88 | 157, 75, 79, 99, 98 | 98 |

Cause, from a CPU profile of the typing window in both trees: a replay pass runs while the keys are being typed or just after. It resolves a record by its words, which reads the text of the whole 10,000 element page in one task (`runPass`, `applyRecord`, `resolveRegion`, `resolve`, `byStamp` and `byWords`). Profiled, that task took about 90 to 160 ms. Unprofiled it sits close to the 100 ms limit, so the case passes or fails with the machine's speed and load. Main has the same pass in the same call chain.

Also seen, and not the cause: with the repo's trace setting, Playwright's own page snapshot shows as a task of about 85 to 95 ms (profiled) on this page. The failure still happens with tracing off.

Worth knowing: tasks of 50 ms or more in this window appeared in every recorded run on both trees. The project's responsiveness rule is under 50 ms; the test allows 100.

## The other known failures

"`large_review` line 287" can be read two ways, so both are given.

| Test | Here |
| --- | --- |
| The case at line 287 on main, "typing in an edit" (line 332 here) | failed in the full run, passed 3 of 3 alone (above) |
| Line 287 in this commit's file (inside the case at `:277`) | passed |
| WebKit, `takeover_walk` 80, `mark_done` 350, `free_writing_seams` 413 | not run, not in the list |
| Firefox, `catalog_cross_site` 392, `catalog_library` 175, `library_stable_address` 156 | not run, not in the list |

## Not run

- The full browser suite: only the listed specs.
- `check:menubar` and `npm run gate`.
- On main: only the one failing case.

## Helper processes

Processes with both `lahe.js` and `serve` on the command line: 0 before the runs, 0 after.

## Notes on the run

- `a.b.lahe.localhost` answered with 127.0.0.1 after installing `libnss-myhostname`; the hosts line was left as it was.
- A spec rewrote one committed screenshot, `slices/B4/probable-after-reword.png`. It is not part of this commit.
