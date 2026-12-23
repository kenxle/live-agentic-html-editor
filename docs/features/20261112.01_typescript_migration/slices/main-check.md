---
read-when: Checking how the whole suite on main did in three browsers on Linux in December 2026.
---

# Full run on main, three browsers

Two tests failed, one in the unit suite and one in Firefox. Neither is a confirmed defect. One test assumes something untrue. The cause of the other is not known. Chromium and WebKit had no failures.

## What ran

- Commit: `15243db0`, which is main at `52294eae` plus the brief.
- Run date: 2026-12-22 (2026-12-23 UTC).
- Linux (Ubuntu 24.04), Node 24.24.0, 4 cores, as an ordinary user who owns the checkout.
- One run at a time.

| Run | Passed | Failed | Skipped | Time |
| --- | --- | --- | --- | --- |
| `npm run gate:unit` (lint passed) | 4777 | 1 | 36 | 4.4 min, of which tests 3.4 min |
| `npm run check:layer` | both bundles current | 0 | 0 | under 1 s |
| Chromium, whole browser suite | 1018 | 0 | 9 | 15.0 min |
| Firefox, whole browser suite | 1011 | 1 | 15 | 17.2 min |
| WebKit, whole browser suite | 1013 | 0 | 14 | 21.1 min |

`large_review`, "typing in an edit", passed in all three browsers.

Processes running `lahe.js serve`: 0 before the runs and 0 after.

## Failures

### Unit: `page_routes_carried`, "a page recorded on its own keeps its own review while the folder review takes the rest"

Cause: the test assumes something untrue.

- The assertion for `index.html` failed. It got the single-page review, not the folder review.
- Alone, the file passed 3 of 3 times.
- The test makes two reviews, one straight after the other. It expects the second to be newer.
- Both can get the same `created_at`, to the millisecond. Then `newer` in `src/service/page_routes.js` breaks the tie on the review id, which is random.
- Both reviews serve the folder, so either can answer for `index.html`. That is the intended rule.
- Proof: with the timestamp held fixed, the test failed 13 of 20 runs.

A person is unlikely to meet this, because it needs two reviews made in the same millisecond. A fix in the test would be to give the two reviews different creation times.

### Firefox: `window_goodbye`, "a closed tab leaves the review free for the next window, with no clock to wait out"

Cause: not known.

- The test closes a tab, then opens a new window on the same page. The helper did not grant the new window the review.
- It failed once, in the full Firefox run. Alone, the file passed 3 of 3 times. Repeated 40 times in a row, both tests in the file passed all 80 runs.
- A likely explanation, not proven: the closing page sends its release without waiting for an answer (`releaseOnUnload` in `src/layer/sync.js`). Under load, the new window's claim may arrive first, or Firefox may drop the release as the tab closes.
- If it happened to a person, the new window would say the review is open in another window until the helper's staleness clock ran out.

## Skips worth knowing about

The pandoc render was not tested. This machine has pandoc 3.1.3, and Lahe judges it too old, because `pandoc --list-extensions=gfm` there does not list `tex_math_gfm`, one of the extensions `src/server/rendering/pandoc.ts` asks for. So the pandoc unit tests and the `markdown_pandoc` browser spec skipped. Some skip messages say pandoc 3 is not installed, which is not so here.

This may matter to people: 3.1.3 is the version this Linux release installs. Someone with it would get the fallback Markdown renderer. I did not check what the rail tells them.

## Not run

- `npm run check:menubar` and the menu bar app tests: they need a Mac.
- The pandoc tests above.
- Tests for IPv6 loopback and for a case-insensitive disk: this machine has neither.
- The other skipped browser tests: screenshot tests, the back/forward cache test, the scrollbar drag tests, and in Firefox and WebKit some free writing tests.

## Setup notes

- The WebKit download was refused by one mirror and succeeded from another. All three browsers installed.
- `.localhost` names resolved to a loopback address.
