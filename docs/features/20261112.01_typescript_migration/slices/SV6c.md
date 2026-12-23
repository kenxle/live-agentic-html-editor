---
read-when: Reviewing or merging slice SV6c (the menu bar's count) of the TypeScript migration, or starting SV6a, SV6d or SV7.
---

# SV6c: the menu bar's count

## Needs the orchestrator before the pull request

- **Read `unread.ts`, `cutoff.ts`, `kept-parts.ts` and `summary.ts`** in `src/server/menu-bar/`.
- **SV6a must keep one thing the old reader does** (finding 1). The summary learns that a review could not be read from `notRead` on `reviewPart`'s answer, or from a throw. A reader that does neither can give a count that is too low with `still_reading` false.
- **Run `npm run gate`,** and on the Mac: Firefox, WebKit and `check:menubar` (the app decodes the three fixtures, which gained `still_reading`).
- **The app's words and icon for `still_reading`** are the owner's (spec section 15, point 3). No Swift changed.
- **No `dist/` change.** `npm run check:layer` passes on the committed bundles.

## Outcome

Nine modules are built: `contract/menu-summary.ts`, and `menu-text.ts`, `cutoff.ts`, `unread.ts`, `reply-watch.ts`, `kept-parts.ts`, `kept-sessions.ts`, `sections.ts` and `summary.ts` under `server/menu-bar/`. `server/library/listed-parts.ts` has the bytes of section 4. `src/service/summary.js` is a forwarder. `catalog_reader.js` takes `menuText` from the new module. `index.js` is untouched. D17, D19 and D20 are in, and SV6-0's D1 and D3 are carried over with U4.

## What a person or an agent will notice

- The answer has `still_reading`. The installed app passes over it, so the menu looks as before.
- After a restart the number is right sooner: the newest logs are read first.
- A poll does at most 30 ms of work. The rest goes on between other work, without waiting for the next poll.
- A new line can appear in `helper.log`: `summary: summary.json could not be read just now (<why>). The time it had still counts`, once until it reads again.
- No new sentence for a person, so there is no wording commit.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | A ninth module, `kept-sessions.ts` | Keeping the sessions is a job of its own, and `summary.ts` stays readable |
| 2 | `summary.ts`, `kept-parts.ts` and `kept-sessions.ts` declare what they need of a reader (`SummaryReader`, `PartReader`, `SessionReader`) where the spec writes `Pick<LibraryReader, …>` | `library/reader.ts` is SV6a's and is not here. The types also name `notRead`, `partial` and `unknown`, which the old reader sets |
| 3 | `KeptParts.work` answers whether more is queued, `behind()` is added, and the options take `forgotten(reviewId)` | `still_reading` needs to know about a failed listing or read, and the reply watcher has to forget a review that is gone |
| 4 | `still_reading` is also true while a review has never been read successfully, or a session has not had its first read | Its count is then too low, which is what the field says |
| 5 | Rows folded while `catalog.json` could not be read are folded again at the next beat | With D19 a session whose reviews do not change would keep the page's title until the catalog moved. A catalog damaged for good costs one refold of those sessions each 15 s |
| 6 | A log whose `stat` fails for another reason than "not there" keeps its count. Before, it counted nothing | "A waiting question must never vanish from the count" |
| 7 | A review said by `touched` before the first listing, and not in it, is not read. The old code read it | It put a linked review folder's id in the answer. A new review is in the next beat's listing |
| 8 | Old folds are swept once a minute, during a count. An idle server keeps the last ones until something is counted | A sweep at every count made the first look grow with the square of the reviews |
| 9 | `fake_helper.js`, which section 7 lists, is not edited | It serves the fixtures' bytes |
| 10 | `docs/ongoing/code/contract.md` got half a line | It names the new types |

Smaller: the commits end with the brief's co-author line and carry no session line, except this record's. The line names a model other than the one this session ran as.

## Findings

1. **SV6a's `reviewPart` has no way to say "not read".** Its types give `PlacedReview`. The old reader sets `notRead` when one of a review's own files could not be read, and the summary then keeps what it held, or leaves the review out and says `still_reading`. SV6a should set the same, or throw.
2. **A reply file whose fold fails once** is still not folded again until the file moves (SV6-0's finding 5, unchanged).
3. **A file that can never be read** keeps `still_reading` true for good. That is true, since the count may be low. The app should be able to live with it.
4. **The first look costs about 3 more file calls a review** until SV6a removes the reader's own count: one to order by log time, and two in the new counter. See the table below.

## What the other parts of SV6 and SV7 start from

- SV6a: the summary calls `reviewIds()`, `reviewPart(id, { since: Infinity })`, `foldParts(parts)` (only the changed sessions' parts, or all after a rename), `sessionIds()`, `sessionAt(id, nowMs)`, `sessionKey(id)`. `null` from either listing is handled. Drop the `since` argument with `unreadOf`. `menuText` can leave the reader: `menubar_summary.test.js` still calls it there in one case.
- SV6a: `menubar_summary.test.js` 733 and 741 call `reader.reviewPart("r_a")`, and `sessionsAt` cases are section 7's.
- `listed-parts.ts` and the manifest line are the only shared places. `target_layout.md` changed one row.
- SV7: `index.js` passes `createSummary` the same options as before.

## Section 5 rows of SV6c, and the differences

Each change was made to the module, the tests run, and the line put back.

| Check or difference | Change | Cases that failed |
| --- | --- | --- |
| Retired is in no section | show it | 3 |
| Ended never waits | count it | 3 |
| A gone file never waits | count it | 5 |
| Nor a read-only copy, new | count it | 2 |
| No absolute path (M11) | show it | 3 |
| No control characters | show raw | 7 |
| Cleaned in the text itself | raw title | 6 |
| The title's length | 1,200 | 4 |
| A session's name in the reviewer's words, new | show raw | 2 |
| A linked reply file (M8) | follow it | 3 |
| A linked review folder, new | list it | 1 |
| D17 | keep folds | 1 |
| Pieces of 256 KiB | 64 times that | 3 |
| The cutoff's own millisecond | `<=` | 1 |
| A reply with no time | count it | 1 |
| D19 | fold every session | 1 |
| D20, `still_reading` | always false | 3 |
| D20, newest first | by id | 2 |
| Work goes on between polls | stop at the poll | 1 |
| D3, a cutoff not readable | write it new | 9 |
| U4, a full disk | take the later time | 3 |
| D1, a review not read | count it as read | 3 |
| D1, a failed listing | take it for empty | 10 |
| Rows folded without names | never again | 1 |
| A new file in the log's place | continue the old fold | **0**: a second check in `readPiece` covers the same, and only the case of an equal length needs the first |

## Old against new (section 8, part c)

The scripts are outside the repository. 300 made-up folders: 9,214 reviews, 20 with a real git worktree, 3 with a log over 5 MiB, 11,991 changes, window holders that come and go, 50,400 polls, then every slot of the beat once more. Old side: a copy of the start commit. Each side had its own copy of the state folder and the same documents.

| Row | Polls that differ | Notes |
| --- | --- | --- |
| Unlimited budget | 0 | `generated_at` and `still_reading` aside |
| A small budget, the answer | 0 | 1,379 answers said `still_reading`, 1,783 polls left work over. During the first look no count was above the old one |
| `summary.json` and the folder | 0 | 64,252 files. Left out: the contents of `review.json`, `session.json` and `helper.log`, times each side stamps itself, and the state folder's own path |

The reply fold in the script is a stand-in that appends one `reply.folded` for each new line, not the server's `foldOnce`.

**Seen to fail:** counting a reply at the cutoff's own millisecond as before it stopped at folder 5, first poll; leaving a changed session out stopped at folder 0, third poll.

The comparison found two real differences, both fixed (`28ab3966`): the slice of each beat was one beat off, and two keys of `sessions.connected` came in another order.

## Counted file calls

Made-up folders, one comment a review, one in twelve with a question waiting, up to 100 sessions. Synchronous `fs` calls in one poll, budget unlimited.

| Poll | Old, 200 | New, 200 | Old, 5,000 | New, 5,000 |
| --- | --- | --- | --- | --- |
| Nothing changed | 151 | 151 | 3,751 | 3,751 |
| A beat | 252 | 252 | 5,867 | 5,827 |
| One review written to | 208 | 186 | 3,883 | 3,786 |
| The first look | 8,435 | 8,835 | 201,710 | 211,710 |

At 5,000 the poll after one write took 41 ms of work before and 16 to 26 ms after. The whole first look, run as one task for the count, took about 1.0 s before and 1.1 to 1.2 s after; with the real budget it is in 30 ms pieces.

## Old test cases accounted for

| Cases | What happened |
| --- | --- |
| `menubar_summary` "menuText removes lone surrogates…" | Moved to `server/menu-bar/menu-text.test.ts` |
| Its cases that count one review through the reader | They use `createUnreadReplies` |
| The three fixtures | `still_reading: false` |
| The four budget cases, and "an open session nobody watched…" | Pass unchanged |
| The other `menubar_summary` cases, `summary_routes`, `library_one_failed_read` | Unchanged, and pass |

New: eight files under `test/unit/server/menu-bar/`, `server_forwarders_sv6c.test.js`, and one case in `menubar_summary` for a linked review folder.

## Lines

`summary.js` was 976 lines, 613 of them code. The nine new modules are 1,208 lines; the largest is `kept-parts.ts`, about 300.

## Proof

Linux, Node 24, as root.

| Run | Result |
| --- | --- |
| `npm run gate:unit` before any change | 6,210 passed, 4 failed, 36 skipped |
| The two of those that are not about root, `helper_kept_on_failed_ask`, run alone | 19 passed. Source was edited while the baseline ran, which restarts a test's server |
| `npm run gate:unit` on the final code | 6,277 passed, 2 failed, 36 skipped |
| `menubar_summary`, Chromium, on a bundle built from the branch | 8 passed, 0 failed |
| `npm run check:layer` | passes |
| Processes with `lahe.js` and `serve`, before and after | 0 and 0 |

The two failures are about a file with no permissions, which root reads anyway: `server/sites/heal.test.ts` and `sites_styles.test.js`.

**Not run:** `npm run gate`, the whole browser suite, `check:menubar`, Firefox, WebKit, a Mac, the installed app against this server, a real full disk, and counts at 7,300 reviews.

## Follow-ups

- The app reads `still_reading` (Mac, the owner's words).
- SV6a: finding 1.

## To delete at cleanup

Nothing in the repository. The comparison and counting scripts, a copy of the start commit and logs are in the session's scratch folder under `/tmp`, with made-up state folders `/tmp/lahe-sv6c-cmp-*`.
