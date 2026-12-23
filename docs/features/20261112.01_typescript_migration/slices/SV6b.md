---
read-when: Reviewing or merging slice SV6b (the Library's actions and its idle-session sweep) of the TypeScript migration.
---

# SV6b: the Library's actions, under src/server/library

## Needs the orchestrator before the pull request

- **Read line by line:** `open.ts`, `hand-over.ts`, `idle-sessions.ts`, `system/stop-ask.ts`. The first three get the security review.
- **Read departures 1 to 9.** Each differs from the spec or goes past it.
- **Expect one-line conflicts** with SV6a and SV6c in `src/shared/manifest.js`, `target_layout.md` and probably `docs/tests/index.html`. SV6a also edits `store/review-files.ts`, where this slice added one method (`unreadIds`).
- **No new sentence for a person** is in this slice. Read departure 6 about `not_written`.
- **Run `npm run gate`,** and on the Mac: Firefox, WebKit, `check:menubar`, one press of Launch. `npm run check:layer` passed on the committed bundles; no `dist/` change.

## Outcome

`action-bodies.ts`, `action-parts.ts`, `open.ts`, `hand-over.ts`, `actions.ts`, `idle-sessions.ts`, `listed-parts.ts` and `system/stop-ask.ts` are built. `catalog_actions.js` is a forwarder. `store.ts` has `setStars` and `setNames` (D10), `sites.ts` has `FoundHolder` (D11), `NotAsked` has `not_written` (D12). D9, D13, D14, D15 and D16 are in. `index.js` passes `alwaysOn`, and each step of its 15-second timer is caught by itself.

The last code commit is `a2a61184`.

## What a person or an agent will notice

- Open and Pick this up stamp nothing when nobody can tell which review holds a file.
- A full disk fails neither an Open that opened nor a Launch whose window is open.
- A star or a name on a folded row is one write, so it cannot be left half done.
- The server stops itself, once quiet, after the Library closed the last open session.
- New lines in `helper.log`: the D11 and D13 lines of the spec's wording table, one for a stopped sweep, one for a hand-over that could not be written down, and `held reviews tick failed: <why>`.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | The forwarder is `Object.assign({}, require(...))`, not the bare `require` | The forwarder test the spec names, a copy of SV5a's, asks for an ordinary object |
| 2 | `Failed.error.detail` in `http/route-types.ts` is `string \| null` | The old actions answer `detail: null`. With `""` the body on the wire would change. The file is SV5b3's |
| 3 | `idle-sessions.ts` hands `nowMs` to `owners`, and `store/review-files.ts` has `unreadIds()` | The line for a stopped sweep needs the review's id and the time. The line is written in `actions.ts` |
| 4 | `holderOf` says "cannot tell" for no holder while `cannotTell()` is true. A holder it did find is taken as known | A `meta.json` never read makes the lookup skip that review, so "none" would be a guess |
| 5 | A holder the reader cannot describe is not stamped. Before, it was | O3: another review holds the file |
| 6 | For `not_written` the page is unchanged, so it shows the plain `"<name>" is open in a new tab.` | "What it says for a hand-over nobody was asked for" has two readings. "No agent is attached to watch it." would be false here, so the plain line was taken. Read in `answers.ts`; no page test was added |
| 7 | A pick-up, a launch or a `via-agent` Open whose request cannot be written still fails with 500 | Nothing happened for the person, as today. D12 is about an Open that opened |
| 8 | In `open.ts` the owner check and the confirm question run after both turns and after the holder is asked | Everything from the last refusal to the hand-over is then one turn, so the agent asked about is the agent asked. The order of refusals is the spec's. A click that is refused now pays for `holderOf` |
| 9 | `CatalogActions.list` takes no `since`, the reader option is typed `{list, describeReview}`, and `NOT_ASKED` and `badBody` do not exist | `since` is SV6d's, `catalog.ts` is SV6a's, nothing used `NOT_ASKED`, and `route-types.ts` already has `badRequest` |

Smaller:

- The sweep's returned `kept` now also lists a session that owns a review and is busy, as section 4's module is written. Nothing reads `kept`. Its order, and `closed`'s, is the folder's and no longer sorted by id.
- The branch of the sweep's owners for a process that holds nothing stays, as section 4 says, though SV6-0's follow-up said SV6b would drop it. It goes when SV6a's `reviewIds` is there.
- A hand-over of a moved document logs the D11 line with the same words as Open ("Library Open of review ...").
- Old case 168 changed in shape: the session that is past the limit owns the review, so the owners are read on both sweeps without a close in between.
- Commits carry the brief's co-author line and a session line.
- The first baseline run overlapped my first edits, so it was thrown away. The baseline below is from a second clone of `df7489b9`.

## Repaired after the security review

The review found nothing that blocks a merge, and four narrow gaps. Each has a test that failed first.

- The sweep asked who owns a review once, then gave the server turns, so it could close a session that had just got its first review. New in this slice. It asks again before each close.
- A review that Open was asked for counted as the certain holder while another review's `meta.json` could not be read, so its stamp could take the page from that one. Old code too. `holderOf` now takes the asking review and says "cannot tell".
- A read that failed once and then worked was still "nobody holds it". Old code too. The answer now comes from one state of the held reviews.
- An agent that started on the session while Open gave its turns was cut off without the confirm question. With a hand-over, Open describes the review again in the last turn, which also covers a review retired meanwhile.

## Findings

None was fixed. Each was found by reading; no test stages one.

1. **A log that cannot be read while looking for a folder or linking holder** still reads as "no record there" (`sites/file-review.ts`, `committedRecords`). Open could then stamp over such a holder. D11 covers `meta.json` and the folder listing only.
2. **The holder is one turn old when Open binds.** Another request can run in that turn and change who holds the file. Today it is all one turn. The window is one turn of the loop.
3. **An owed launch answer is lost if the server stops.** The request then expires after 30 minutes and the row says nobody answered.

## What SV6a, SV6c and SV7 start from

- SV6a: `createCatalogActions` needs `reader.list(nowMs)` and `reader.describeReview(id, nowMs)`. `actions.ts` still asks `worldOf(dir)` for owners; `cannotTell(dir)` and `reviewIds()` can replace that, and then `ReviewOwners.owners` can go.
- SV6d: `list` in `actions.ts` copies the reader's answer and adds `state_dir` and `launch`.
- SV7: the timer's `step` in `index.js` is what each step needs when the file is converted.

## Section 5 rows of SV6b, and D9 to D16

Each change was made to the real file, the tests run, and the file put back. Every one failed at least one case. The confirm question on a read-only worktree copy failed none at first; a case was added.

| Check | Cases that failed |
| --- | --- |
| Safe review id (B1) | 1 |
| Files are this user's (O1, 6) | 4 |
| The same before a hand-over of a moved document (H3) | 1 |
| Confirm: Open, `via-agent` Open, worktree Open, Pick this up, launch by server | 1 each |
| `handoff` true only; `confirmed` true only, in Open and in a request | 1 each |
| Held by another is not stamped: Open; moved document | 4; 1 |
| Cannot tell (D11): in `open.ts`; in `sites.ts` | 1; 2 |
| Retired is not stamped: Open; moved document | 1; 1 |
| The holder's site is this user's | 1 |
| No launch on `legacy`; with no copy | 1; 1 |
| Missing is refused: Open; a request | 1; 1 |
| Action is one of two; unknown session; `legacy` has no name; not both | 1; 1; 2; 1 |
| Body parsed first (D14) | 1 |
| Only Library sessions; not taken over; second look (I1, I3) | 3; 3; 1 |
| Owns a review; live monitor; recent command | 2; 2; 1 |
| Cannot tell closes nothing: heartbeat, command, owners (D4) | 1; 1; 2 |
| Turns (D9): before the holder, before binding | 1; 1 |
| One write for a fold (D10) | 1 |
| Request not written (D12) | 1 |
| Answer owed; kept with its own time (D13) | 2; 1 |
| Others looked at once (D15) | 1 |
| Asks to stop; not when always on; not with another open; `index.js` passes `alwaysOn` (D16) | 1 each |
| One line for a stopped sweep; one for each reason a close fails | 1; 1 |
| The timer's flag is put back | 2 |
| Queue full; already theirs on Open; on Pick this up | 1 each |

## Proof

One Linux machine, Node 24.24.0, Chromium. Tests ran as root.

| Check | Result |
| --- | --- |
| `npm run gate:unit` on `df7489b9` | 6,251 tests: 6,213 passed, 2 failed, 36 skipped |
| `npm run gate:unit` on `a2a61184` | 6,315 tests: 6,277 passed, 2 failed, 36 skipped; lint passed |
| `catalog_library`, `library_stable_address`, `catalog_cross_site`, Chromium, on a bundle built from the branch | 11 passed, 1 skipped, 0 failed |
| `npm run check:layer` | passed |
| Processes with `lahe.js` and `serve`, before and after | 0 and 0 |

The same two cases fail before and after: `server/sites/heal.test.ts` "cannot be read once stable" and `sites_styles.test.js` "an error while answering a style". Root reads a file with no permissions.

**Not run:** `npm run gate`, `check:menubar`, the whole browser suite, the other browser specs, Firefox, WebKit, a Mac.

## Old against new

`df7489b9` against the branch. The scripts are outside the repository. Each side got its own copy of the same state folder, the same clock and the same `pidAlive`.

| What | Compared | Result |
| --- | --- | --- |
| Actions | 300 made-up folders, 29,062 answers: every answer, the list at the end, the log's lines, every file of the state folder but for times and random ids | 72 differences, all D14 (a wrong body for an unknown review is 400, not 409). Nothing else |
| The sweep | 1,000 runs of 20 ticks over 12 sessions with commands, heartbeats, takeovers, reviews and closings | Which closed at each tick, every `session.json` and the log: no difference. 7,478 closes. `kept` had 881 extra entries and none missing (above). The new side wrote `stop-when-quiet.json` in 9 runs (D16) |

**Shown to fail:** a stamp before the confirm question made 58 folders differ; a star that left one of a fold out, 234; `<=` for `<` at 30 minutes in the sweep, 404 runs.

**What the comparison did not reach.** The folders are smaller than section 8's: 0 to 11 reviews in up to 6 sessions. There were no damaged `review.json` or `session.json` files, no torn, compacted or very large logs, no old page server's records, and no read-only worktree row (20 folders had a removed worktree, which gave moved rows). Part a, the list, is SV6a's.

## Counted file calls

640 sessions, on the same made-up folder, old then new.

| Act | Old | New |
| --- | --- | --- |
| A sweep tick, no Library session | 641 | 1 |
| A sweep tick, 5 Library sessions | 684 | 46 |
| A star on a fold of 31 | 31 writes, 341 calls | 1 write, 11 calls |

Open's calls were not counted: the reader is unchanged. It gained two turns (D9), and one more look at the held reviews when no review holds the file.

## Old test cases accounted for

| Old file | Cases | Now |
| --- | --- | --- |
| `library_session_autoclose` | 76, 84, 92, 101, 110, 120, 128, 136, 168, 181, 190 moved | `server/library/idle-sessions.test.ts`; some pairs are one case there |
| `library_session_autoclose` | 62, 142, 198 stay | one case added: an always-on server is not asked to stop |
| `catalog_open_owner` | 57, 65, 73, 80 moved | `server/library/open.test.ts`; the old file is a header |
| `library/store.test.ts` | 10 calls renamed | two cases added |
| `library/sites.test.ts` | one assertion takes the new shape | two cases added |
| `library_one_failed_read` | unchanged | passes through the forwarder |

New: `server/library/open.test.ts`, `hand-over.test.ts`, `actions.test.ts`, `action-bodies.test.ts`, `idle-sessions.test.ts`, their helper `action-world.ts`, `server_forwarders_sv6b.test.js`, `library_timer_flag.test.js`.

## Line counts

| File | Lines |
| --- | --- |
| `catalog_actions.js`, before | 701 |
| `listed-parts.ts` (types) | 130 |
| `action-bodies.ts` | 75 |
| `action-parts.ts` | 78 |
| `open.ts` | 165 |
| `hand-over.ts` | 165 |
| `actions.ts` | 156 |
| `idle-sessions.ts` | 184 |
| `stop-ask.ts` | 14 |

## Follow-ups

- Board: finding 1, a holder that a log's failed read can hide.
- The unheld branch of the owners, after SV6a.
- A page test for `not_written`, with D12's sentence in SV6d.

## To delete at cleanup

- `test/unit/catalog_open_owner.test.js`: a header only, its cases moved.
- Outside the repository, in the builder's scratch folder under `/tmp`: a clone of `df7489b9`, the comparison scripts and their made-up folders, and logs.
