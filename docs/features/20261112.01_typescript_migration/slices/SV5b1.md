---
read-when: Reviewing or merging slice SV5b1 (windows, service.json and the Library's addresses) of the TypeScript migration, or starting SV5b2.
---

# SV5b1: windows, service.json and the Library's addresses

## Needs the orchestrator before the pull request

- **Security review reads** `src/server/store/window-holders.ts` and `src/server/library/site-plan.ts` (spec section 11).
- **Read departures 1 to 4.** Each changes something the spec states.
- **Read finding 1.** A second window can still take the review just after the computer sleeps.
- **No `dist/` change.** `npm run check:layer` passes on the committed bundles.
- **Run `npm run gate`,** and on the Mac: Firefox, WebKit, `check:menubar`, and one page after the computer slept.

## Outcome

Six modules are built: `store/window-table.ts`, `store/window-holders.ts`, `system/stall-clock.ts`, `store/ready-file.ts`, `library/site-plan.ts` and `library/sites.ts`. `catalog_sites.js` forwards. `reviews.js` is down to 1,287 lines and calls the new modules. `index.js` reads the holders just before requests are let in, runs the stall clock, and writes what is waiting on close. D1 to D4, D7 and D24 are in. `routes.js` is untouched.

## What a person or an agent will notice

- No "open in another window" because the server stood still or restarted (D1, D2). A window that died can block another for a little longer.
- A goodbye's secret is known for 60 seconds, not 5 (D3).
- `windows.json` and `service.json` are written less often (D4, D7). A `service.json` or `windows.json` that cannot be written is one log line, and the server goes on. This includes the first `service.json` of a start, which used to fail the start.
- `lahe status` prints the whole address (D24). The call was fixed on main already; now the type requires it.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | `service.json`: the first change in a second is written as soon as the request's code has run, before its answer. Later changes in that second wait and are one write. The spec expects two origins in one second to be one write; in two separate requests they are two | Two cases in `add_command.test.js` read the file the moment `add` returns. A plain one-second delay failed both, and no edit to them is allowed |
| 2 | On close, the whole window table is written, not only what is waiting, so `saved_at` is the time the server stopped | `restore` takes off the time between that write and the start. Without this, all the quiet time before a restart counts as a standstill, and a dead quiet window could block for 390 s more |
| 3 | `windows.json` may carry `stalled_ms` for a holder, the time already forgiven it. `readTable` answers `{holder, stalledMs}` for each review, and `writeTable` takes the same. The field is written only when it is not zero | Without it a second restart, or a restart soon after a standstill, dropped a holder that was not gone (W15). The test is "what a standstill forgave stays forgiven after two restarts" |
| 4 | A plain beat that is due is written by a timer of 0 ms, not at once | So that 250 beats in one turn are one write even when the last write is old |
| 5 | A server that finds another process's `service.json` writes neither file on close | A server that stops because another took its folder must not write over the new one's |
| 6 | Extra exports: `windowOf`, `TableEntry`, `ReadyReview`, `ReadyFile.superseded`, `movedPlanAt` | Each is used. `movedPlanAt` lets the L6 checks be tested, which SV4a's checks otherwise hide |
| 7 | `recordMoved` takes `SitePlan & {moved?: boolean}`; `RecordedPath` lives in `library/sites.ts` until SV5b2 | The reader's rows may carry `moved` |
| 8 | `createCatalogSites` no longer checks at run time for missing options; `reviews` may be `null` | The types require them |
| 9 | A plan's `contained` is `false` where the old object had no key | `SitePlan.contained` is a boolean |
| 10 | A claim with an empty `claim_nonce` keeps no tag | The old table wrote `null` for it |
| 11 | A retirement no longer rewrites `service.json` | Listed as dropped in section 1; done here with D7 |
| 12 | `window_lost_first_answer`, `window_release_race` and `window_sessions_restart` hold no case and are left as stubs | No file may be deleted |

## Findings

Ways the only window there is can still be told it is refused, beyond section 10's rows. None was fixed.

1. **Just after the computer sleeps.** Node's timers do not count the time asleep (from how libuv keeps time; not run on a Mac). So the stall clock's next tick can come up to 5 s after waking, and until then nothing is forgiven. Steps: a page holds a review; the computer sleeps for over 30 s (390 s if the page is unfocused); on waking, a second window's claim is read before the page's beat and before the tick. It is granted, and the first page is refused. Today's code does the same.
2. **A server that is killed, not stopped.** Steps: a window dies without a goodbye; the server runs on with nothing to write; it is killed and started again within 390 s. The next server counts all the time since the last write as a standstill, so the dead window blocks until its limit runs from the new start: 30 s, or 390 s when it was unfocused.
3. **A full disk at a grant, then a restart.** Steps: window A holds a review; window B takes it with "Review here" while the disk is full; the server is killed, or stops while the disk is still full, and starts again. The table still names A's secret, so B, now the only window, is refused for up to 30 s. Section 1's row "A claim" says the page is granted a new one; that is so only when no older holder is kept.
4. **A reload before the first grant arrived.** Steps: a page's first claim is granted and the page reloads before the answer. The new load has a new tag and no secret, and is refused for 30 s. It is row 4's family.

Other:

5. **No unit test pins the stall clock's wiring in `index.js`.** It takes a real standstill. It was checked with a script (see Proof).
6. **A late beat after a goodbye** seats a holder that is gone, and a new tab without the secret is refused for 30 s. Not new: today the same beat, after 5 s, seats one with a fresh secret. Row 3 of section 10 is true for the same tab only.

## What SV5b2 starts from

- `reviews.js` holds the reviews and makes `createWindowHolders` and `createReadyFile`. Its `stop`, `stalled`, `claimWindow` and `releaseWindow` are a few lines each.
- `ready.now()` is called when a review is learned or made, `ready.soon()` for origins and adoption. `commit` should end with one of the two.
- `ready-file.ts` takes `ReadyReview`; point it at `Review`.
- `RecordedPath` moves from `library/sites.ts` to `review-changes.ts`.
- The exports of `reviews.js` are the same as before. Section 1 drops some of them; that is SV5b2's.

## Section 5 rows of SV5b1

Each change was made to the real module, the tests run, and the line put back.

| Check | Change | Cases that failed |
| --- | --- | --- |
| Only the secret is a beat (W2) | take the window id too | 6 |
| A live holder refuses (W1) | grant always | 25 |
| Tag only while unproven (W3) | the unproven test taken out | 1 |
| The same | the tag kept once proven | 1 |
| The same | both | 2 |
| The same | any tag finds the grant | 21 |
| The tag's length (W3), new | any length | 1 |
| No window id in a refusal (W2) | add it | 1 |
| A new secret at a takeover (W1) | keep the old | 5 |
| A goodbye needs the secret (W9) | drop it | 1 |
| The secret given back ends (W10) | never | 2 |
| Ending a review forgets it (W11), new | keep it | 1 |
| `windows.json` is no link, owner-only | write it directly | 2 |
| Only what is vouched for (L3) | answer every plan | 7 |
| A notes site vouches for its file only | any notes site | 1 |
| Only a folder site vouches for a folder, new | any site | 2 |
| The landing page is inside (L2), new | drop it | 1 |
| Only page files (L2), new | drop it | 1 |
| The moved copy is a page (L6), new | drop it | 1 |
| The moved copy is inside its twin (L6), new | drop it | 1 |
| `/docs-old` is not in `/docs`, new | compare the start only | 1 |

For the two moved-copy rows the places are made by hand and given to `movedPlanAt`. The table writer used to hide a proven holder's tag, so keeping it failed nothing; the writer no longer does.

## Proof

One Linux machine, Node 24.24.0, Chromium. Tests ran as root.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`9a0c428c`) | 5,088 tests: 5,044 passed, 2 failed, 36 skipped |
| `npm run gate:unit`, final code (`31cf9f4f`) | 5,146 tests: 5,102 passed, 2 failed, 36 skipped; lint passed; no helper left running |
| The nine browser specs of section 7, one command | 28 passed, 0 failed, 1 skipped (the screenshot case of `library_stable_address`) |
| `npm run docs:tests` | run, committed |
| Helpers (`lahe.js serve`) before and after | 0 and 0 |

The same two cases fail before and after, both because root can read a file with no permissions.

**Old against new** (`9a0c428c` against the branch). The scripts are outside the repository.

| What | Compared | Result |
| --- | --- | --- |
| Holders | 600 runs, 36,000 steps over two reviews and three windows: every answer, log line, holder and table entry. On the final code with 5 s in W10, today's rule in `restore` and no standstill | same. The "window sessions restored" line is left out: the new side writes at each restart, so it counts a dropped holder once |
| `service.json`, `windows.json` | 200 random sets: 929 reviews, 566 holders | same bytes after `stop()`, with 5 s in W10 and `saved_at` left out (departure 2). With 60 s, a late beat keeps its secret, as D3 says |
| Library sites | 300 worlds: 23,464 plans, 3,838 binds, 1,420 moved plans, 1,572 worktree sites, and `sites.json` | same, but for departure 9 |

**Shown to fail:** `<` for `<=` in W4 stopped the holders at run 1; `quiet` written as `false` stopped the files at set 5; binding without the deepest folder site stopped the worlds at world 3.

**A real server,** stopped with SIGSTOP for 31 s: a second window asking first was refused, then the holder granted. After a restart with the table set 45 s back: the same. The old code granted the second window and refused the holder both times.

**Writes counted,** 250 reviews:

| Act | Old | New |
| --- | --- | --- |
| 250 beats in one turn, 10 s after the last write | 250 of `windows.json`, 21,055,250 characters | 1, 84,221 characters |
| Two origins in one turn | 2 of `service.json`, 2 of `meta.json` | 1 and 2 |
| Two origins 200 ms apart | 2 and 2 | 2 and 2 |
| One new review, asked about | 1 of `service.json` | 1 |
| One new review, made by the server | 1 of `service.json`, 2 of `meta.json` | 1 and 2 |

## Old test cases accounted for

30 moved, none dropped.

| Old file | Cases | New file |
| --- | --- | --- |
| `window_lost_first_answer` | 8 | `store/window-holders` |
| `window_release_race` | 4 (110 now 61 s, D3) | `store/window-holders` |
| `window_sessions_restart` | 4 (121 now writes the table after the holder is gone, D2) | `store/window-holders` |
| `window_sessions_restart` | 1 | `store/window-table` |
| `quiet_tab_polling` | 8 (the restart case writes the table after 390 s, D2) | `store/window-holders` |
| `service_helper` | 2 | `store/window-holders` |
| `review_write_hardening` | 3 | `store/window-holders` |

New: test files for the six modules, `server_forwarders_sv5b1.test.js`, and two cases in `service_helper.test.js` for `service.json`.

## Line counts

| Module | Lines |
| --- | --- |
| `store/window-table.ts` | 159 |
| `store/window-holders.ts` | 351 |
| `system/stall-clock.ts` | 45 |
| `store/ready-file.ts` | 127 |
| `library/site-plan.ts` | 129 |
| `library/sites.ts` | 138 |

## Not run

- The full browser suite, Firefox and WebKit.
- `npm run gate` as one command, and `check:menubar` (needs a Mac).
- macOS and Windows, and a real computer sleep.

## Follow-ups

- A board row for finding 1: a claim could look at how late the stall clock is before it judges a holder.
- `docs/ongoing/OUTBOX_COALESCING.md` names `routes.js`; SV5b3 moves it.

## To delete at cleanup

- `test/unit/window_lost_first_answer.test.js`: an empty stub, its cases moved.
- `test/unit/window_release_race.test.js`: the same.
- `test/unit/window_sessions_restart.test.js`: the same.
- `.tsbuild/` and `test-results/` in the checkout (gitignored).
- In the build machine's scratch folder: copies of the old and planted trees, the comparison, mutation and count scripts and their logs. The machine is thrown away.
