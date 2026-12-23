---
read-when: Reviewing or merging slice SV5b2 (the reviews and what is written of them) of the TypeScript migration, or starting SV5b3.
---

# SV5b2: the reviews and what is written of them

## Needs the orchestrator before the pull request

- **Security review reads** `src/server/store/review-reading.ts` (spec section 11), and `createNew`, `create` in `review-changes.ts` with `unread` in `review-shelf.ts`: together they decide when a token is minted.
- **Read departures 1 to 8.** Each changes something the spec or the brief states.
- **Read findings 1 and 2.** Each can lose something a person had. Neither was fixed.
- **No `dist/` change.** `npm run check:layer` passes on the committed bundles.
- **Run `npm run gate`,** and on the Mac: Firefox, WebKit and `check:menubar`.

## Outcome

Six modules are built: `store/review-record.ts`, `store/review-reading.ts`, `store/review-shelf.ts`, `store/review-changes.ts`, `sites/page-times.ts` and `store/reviews.ts`. `reviews.js` forwards to `reviews.ts` and `window-table.ts`. `add.js` loads the one review it reuses. `review-fold.ts` has D22. D8, D10, D12, D13, D14 and D22 are in. D9 and D11, which were on main, are carried, and `helper_full_disk.test.js` passes with no edit. `routes.js` is untouched.

## What a person or an agent will notice

- A change the disk refused is not believed (D8). `lahe review retire` on a full disk fails each time until it is kept.
- A start says nothing of a review that is being made (D10).
- A review made again from its log keeps its notes mark (D12). The log line now says that pages, source, `--only` and a retirement are not in the log.
- One request is one write of `meta.json` and one of `service.json` (D13).
- `lahe add` with no server holding the review reads 1 `meta.json`, not every one, and repairs no other (D14).
- A record with no `rev`, posted twice, stays open (D22).
- A missing `meta.json` now also prints a `STARTUP ERROR` line that names it, before the recovery line.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | `readReview(dir, id, nowMs)` takes the time. `load(id)` passes infinity, so a command takes a log written a moment ago | Tests pass the clock in. A command asked for that review by name, and taking the log's token is what keeps `create` from minting a second one. A start and a request still leave a fresh log alone |
| 2 | The shelf has `unread(id): string \| null` where the spec has `onDisk(id): boolean` | The refusal of D11 says why |
| 3 | `create` refuses more than "could not be read": also a damaged `meta.json` whose log gives no token, and a log with a whole line and no token beside no `meta.json`. A log with no whole line is made over | The safer reading. The code on main mints a new token over the first |
| 4 | `create` for an id it does not hold reads the disk before it mints | The same rule. Before, a review on disk that this process had not loaded got a new token |
| 5 | `createReviewChanges` takes `ended(id)`, which forgets the window | `retire` ends the review itself, and W11 has to happen between its two writes |
| 6 | A held review is frozen one level deep, as `review-files.ts` freezes | `sites_binding.test.js` sorts `origins` in place |
| 7 | `reviews_leave_the_watch.test.js` is edited, which the spec does not list | It assigned `agent_session_id` on a held review, which is frozen now (V1). It watches the review of the session that exists instead; the four assertions are the same |
| 8 | Two cases the spec moves stay: `agent_sessions` 19 (it calls `review.js`) and `service_helper`'s "three origins in one review.write" (it calls the old route, which nothing else pins until SV5b3) | A case moves only if TypeScript modules alone run it |

Smaller:

- `ready-file.ts` keeps the name `ReadyReview`, now picked from `Review`.
- A review made again from its log is written with the same fields as before, plus `notes` when set.
- Given its first source again, a review now gets no `source_paths` at its next write. The old code kept the one-entry list in memory and wrote it then. Readers take the union of both fields.
- A `meta.json` behind a link is now "could not be read just now", not "the path rules refuse". It is still not followed.
- The words after "not learning review" are the reader's: shorter for a file that cannot be read.
- `server-sessions.md` named `reviews.js` as the holder of the owner rule; it names the new module.
- Commits carry the brief's co-author line and a session line.

## Findings

None was fixed. Each was found by reading; no test stages one.

1. **A review whose `meta.json` is gone, at a restart within a minute of its last event.** Steps: a page is posting; `meta.json` is removed; the server starts again within 60 s. The start takes it for a review being made (V3) and says nothing, and a request never repairs (V5), so the page gets "unknown review" until a later start. `lahe review` on the file does not help: it matches by `meta.json`, so it makes a new review and the words stay in the old log.
2. **Damaged bytes that could not be kept are written over later.** Steps: `meta.json` is damaged and the disk is full at the start; the copy fails and the file is left, and the review is held from its log. The disk gets room; any change (a stamp, a new origin) writes `meta.json`, and the damaged bytes, which may name the pages, are gone. The code on main does the same.
3. **A second damage writes over the first copy.** `meta.json.damaged` is one file. Steps: damaged, made again (without pages), damaged again, made again. The first copy, which named the pages, is replaced.
4. **The cost of the log going first (C1).** Steps: adoption with the disk full at `meta.json`. The log has `review.adopted`, so `review.json`, which is folded from the log, names the new session, while `meta.json` and the server say `legacy`. Asking again mends it. If nobody does and `meta.json` is later lost, the review is made again with the owner the command was told had failed. An origin in that state comes back the same way.
5. **A command whose `meta-writes.log` line cannot be written** says it failed after `meta.json` is in place. Steps: a full disk between the two writes of `lahe add`. A server that did not hold the review reads the changed file when it is asked for it.
6. **A damaged review that cannot be made again is reported twice by `lahe add`:** `load` and then `create` each read it.
7. **`docs/ongoing/code/domain.md` names a `heldForPhrase`** that is in no source file. Not from this slice.

Beyond what the spec settles: a retired review made again from its log takes events again.

## What SV5b3 starts from

- `routes.js` reaches the reviews through the forwarder; its `typeof deps.reviews.x` tests are all true.
- `Reviews.write(id, { adopt, origins, paths, only, source })` does `review.write` as one change. Only `create` uses its parts today.
- The old `service_helper` case about three origins (departure 8) moves to `http/write-route`.
- `Reviews` is exported from `store/reviews.ts`; the object has no constants on it and no `saveSessions`.

## Section 5 rows of SV5b2

Each change was made to the real module, the tests of the slice run, and the line put back.

| Check | Change | Cases that failed |
| --- | --- | --- |
| A safe id before the disk (V6), new | drop it | 1 |
| The folder is owner-only (V6), new | drop it | 1 |
| One look in 3 s (V6) | drop it | 2 |
| 64 ids (V6), new | no limit | 1 |
| No repair on a request (V5), new | repair | 1 |
| Unsafe folder names (V8), new | drop it | 1 |
| Another session's review (C6) | drop it | 4 |
| A real owner stands (C7) | drop it | 1 |
| A safe session id (C7), new | drop it | 1 |
| Only loopback ports are removed (C8) | drop it | 2 |
| A page inside its folder (T4) | drop it | 2 |
| Only the page counts as seen, new | drop it | 1 |
| No token in the log (C15), new | log it | 1 |

## Proof

One Linux machine, Node 24.24.0, Chromium. Tests ran as root. Final code: `63e7548f`.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`07aa17cf`) | 5,363 tests: 5,319 passed, 2 failed, 36 skipped |
| `npm run gate:unit`, final code | 5,452 tests: 5,408 passed, 2 failed, 36 skipped; lint passed; no helper left running |
| The eight browser specs of section 7, one command, final code | 34 passed, 0 failed |
| `npm run check:layer` | passed |
| `npm run docs:tests` | run, committed |
| Helpers (`lahe.js serve`) before and after | 0 and 0 |

The same two cases fail before and after (`heal.test.ts` "cannot be read once stable", `sites_styles.test.js` "an error while answering a style"), both because root can read a file with no permissions.

**A real server, killed** (`review_killed_between_writes.test.js`, kept): SIGKILL after each write that can be reached while making a review (the log, `meta.json`, `service.json`), after a post reached the log, and while registering an origin (the same three). Started again, the review answers with its token and its words. For the log alone the log says "recovered from its log after its meta.json is missing"; started again at once, nothing is said and the command that makes it gets the same token. The `meta-writes.log` point is a command's and was not killed.

**Old against new** (`07aa17cf` against the branch). The scripts are outside the repository.

| What | Compared | Result |
| --- | --- | --- |
| Changes | 2,000 runs of 40 steps, 80,000 steps, 27,018 of which threw: every answer and error, `events.jsonl`, `meta.json` and `meta.json.damaged` byte for byte; restarts, damaged and lost files | No difference but: the notes mark kept after a recovery (D12: 5,058 comparisons, and 38 of `isNotes`); the one-entry `source_paths` above (658) |
| Times | 300 worlds, 12,000 page paths, 4,169 after a heal, 474 after a redraw: `targetMtime`, `pageIsBehind`, `lastHealAt` and the pages' bytes | No difference. `pageIsBehind` was never true: the engine was marked |

What the comparison cannot show: it staged no full disk (D8), D10 was kept out by dating the logs back, D11 did not arise, and D13 changes no final bytes. Unit cases hold those.

**Shown to fail:** `meta.json` written before the log stopped the changes at run 0; a second source left out stopped them at run 6; a 700 ms keep in `page-times` stopped the times at world 22.

The comparison found three faults in the first committed version, fixed in `82862845`: an empty `source_path` kept as a first source nothing could replace; an extra write of `meta.json` when a first source was given again; an origin that is no text named without quotes in a refusal. A fourth, a `null` session read as a session, was found by rereading and fixed with them.

**Counted,** 250 reviews, old then new:

| Act | Old | New |
| --- | --- | --- |
| One stamp with two old ports | 3 writes of `meta.json`, 2 appends to the log, 1 of `service.json`, 38 looks | 1, 1, 1, 22 looks |
| One new origin | 1 of `meta.json`, 1 append, 1 of `service.json` | the same |
| One tick, nothing changed | 2 looks, no write | the same |
| `lahe add` writing to disk | 250 reads of `meta.json`, 2 folder listings, 1,003 looks | 1 read, 0 listings, 3 looks |

The `lahe add` row drives the calls `add.js` makes, not the command; the command's own path match still reads every `meta.json`. The old side writes `service.json` once for a stamp, because SV5b1 already batches it. A start's counts were not re-measured; a unit case pins 300 reads for 300 reviews.

## Old test cases accounted for

26 moved, none dropped, 2 of the spec's 28 stayed (departure 8).

| Old file | Cases | New file |
| --- | --- | --- |
| `quiet_tab_polling` | 1 | `store/reviews` |
| `service_helper` | 1 (learned from disk) | `store/review-shelf` |
| `service_helper` | 1 (hammering) | `store/review-shelf` |
| `service_helper` | 1 (in `service.json` before the answer) | `store/reviews` |
| `review_write_hardening` | 3 | `sites/page-times` |
| `review_write_hardening` | 1 (path matching) | `store/review-changes` |
| `reviews_remove_origin` | 3 | `store/review-changes` |
| `review_adopt` | 4 | `store/review-changes` |
| `static_site_folder` | 1 | `store/review-changes` |
| `target_mtime` | 4 | `sites/page-times` |
| `heal_script_line` | 6 | `sites/page-times` |

The two `service_helper` cases the spec sends to `review-reading` are about learning and the 3 s look, which live in the shelf. New: test files for the six modules, `server_forwarders_sv5b2.test.js`, `review_killed_between_writes.test.js`, one case in `review-fold.test.ts`.

## Line counts

| Module | Lines |
| --- | --- |
| `store/review-record.ts` | 70 |
| `store/review-reading.ts` | 108 |
| `store/review-shelf.ts` | 240 |
| `store/review-changes.ts` | 326 |
| `store/reviews.ts` | 141 |
| `sites/page-times.ts` | 151 |
| `service/reviews.js` | 5, from 1,287 |

## Not run

- The full browser suite, Firefox and WebKit.
- `npm run gate` as one command, and `check:menubar` (needs a Mac).
- macOS and Windows.
- A disk that was really full. Full disks were staged by making the write throw.

## Follow-ups

- Board rows for findings 1, 2 and 3.
- Fix the `heldForPhrase` sentence in `domain.md`.

## To delete at cleanup

- `test/unit/reviews_remove_origin.test.js`: an empty stub, its cases moved.
- `.tsbuild/` and `test-results/` in the checkout (gitignored).
- In the build machine's scratch folder: the copy of the old tree, the three planted trees, the comparison, count and mutation scripts and their logs. The machine is thrown away.
