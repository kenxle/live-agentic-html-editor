---
read-when: Checking what was run on slice B4 before it was merged.
---

# B4 check before merge

**Result:** one browser failure, Firefox `catalog_library.spec.js:175`, which is on the list of failures already seen on main at 15478df5. Everything else that ran passed.

**Commit checked:** 83990eea (the head of `ts/b4-pointing`).

Node 24.24.0, Playwright 1.62.1, Linux, tests run as an ordinary user that owns the checkout. Each run was on its own.

## Runs

| Run | Passed | Failed | Skipped | Did not run | Time |
| --- | --- | --- | --- | --- | --- |
| `npm run gate:unit` (lint and unit) | 4567 | 0 | 36 | 0 | 239 s |
| `npm run check:layer` | pass, both bundles current | 0 | n/a | n/a | 1 s |
| Chromium, the 42 named specs | 265 | 0 | 3 | 0 | 319 s |
| Firefox, the same specs | 262 | 1 | 3 | 2 | 384 s |
| WebKit, the same specs | 265 | 0 | 3 | 0 | 434 s |
| Firefox, `catalog_library.spec.js:242` and `:274` by line | 2 | 0 | 0 | 0 | 14 s |

The specs: every one that section 8 of `B4-spec.md` names, `highlight_page`, and for SV2a `rail_durability`, `helper_restart_holds`, `agent_replies`, `stable_addresses_sites` and `catalog_library`.

The 3 skipped browser cases are the same in all three browsers: `bfcache_restore.spec.js:70` and the two screenshot cases at `zoom_viewer.spec.js:500`.

## Failures

| Browser and test | First error line | Alone | On main | Cause |
| --- | --- | --- | --- | --- |
| Firefox, `catalog_library.spec.js:175`, "Open a closed review: the document lands in a new tab with its rail, takes a comment, and the stub agent's answer shows" | `Test timeout of 90000ms exceeded.` | not rerun | not rerun | not studied: another session has this one |

The spec runs its cases in order, so this failure stopped the two after it (`:242` and `:274`). Both passed in Firefox when run by line.

## The other known failures

| Test | Here |
| --- | --- |
| Chromium, `large_review.spec.js` line 287 (inside the case at `:276`) | passed |
| Firefox, `catalog_library` 175 | failed |
| WebKit, `takeover_walk` 80, `mark_done` 350, `free_writing_seams` 413 | not run, not in the list |
| Firefox, `catalog_cross_site` 392, `library_stable_address` 156 | not run, not in the list |

## Not run

- The full browser suite: only the named specs.
- `check:menubar` and `npm run gate`.
- Anything on main: a second worktree was set up with its own `npm ci`, and no test needed it.

## Helper processes

Processes with both `lahe.js` and `serve` on the command line: 0 before the runs, 0 after.

## Setup notes

The hosts line of `/etc/nsswitch.conf` had `dns` before `myhostname`. After moving `myhostname` ahead, `a.b.lahe.localhost` answered with 127.0.0.1.

## Files the run rewrote

Some specs write their screenshots over committed pictures: four under `docs/features/20261107.03_board_small_fixes_three/` and `slices/B4/probable-after-reword.png`. They are not part of this commit.
