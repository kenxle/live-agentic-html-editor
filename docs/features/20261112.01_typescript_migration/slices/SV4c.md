---
read-when: Reviewing or merging slice SV4c (answers, the check and review.json) of the TypeScript migration, or starting SV5b.
---

# SV4c: answers, the check and review.json

## Needs the orchestrator before the pull request

- **Read departures 1 and 2.** They narrow B105: what a repeated reply line may do when it is read a second time, and what counts as a change to a held item.
- **`origin/main` moved** (14 commits, B5b). A trial merge conflicts in `dist/lahe-layer.js`, `docs/tests/index.html` and `docs/ongoing/FREE_WRITING.md`. Nothing here was run against that main.
- **No `dist/` change from SV4c.** `npm run build:layer` left both committed bundles as they were.
- **Security review reads** `src/server/store/reply-files.ts` (spec section 13). `replies.ts` is worth the same read.
- **Run `npm run gate`.** It was not run here.

## Outcome

The ten SV4c modules are built under `src/server/store/`. The largest is `replies.ts`, 354 lines. `projection.js` (708 lines), `replies.js` (514), `handled_check.js` (779) and `review_owners.js` (128) now only forward.

D6 to D10 are built. D9's timer guard is carried, and B131 is built. `awaitsAnswer` is built and tested; nothing calls it.

## What a person or an agent will notice

- The same answer sent again counts when it releases a held item or shows another answer (D6). An agent whose `handled` was held fixes the page and runs the same command.
- A line cut inside a character is no longer reported as malformed (D7).
- After a restart old answers are not judged again, the session is not marked as at work by them, and a malformed line is not logged again (D8).
- A review that cannot be read or written is said once, tried again, and stops nothing else. A post or a drain about it now answers (D9, B131).
- Forty answers on one page are judged with one reading of it (D10).

## Departures from the spec

| # | Departure | Why |
| --- | --- | --- |
| 1 | A repeated line read a second time (the file already holds lines the log knows) counts only when it repeats the answer that holds the item and the page now shows the change | A copy that changed nothing leaves no event, so after a restart it looked new. With another answer showing by then, "shows another answer" folded it and brought the older answer back. Pinned by "a new folder never brings an older answer back" in `replies.test.ts`. A copy sent before the upgrade is looked at by this same narrower rule |
| 2 | "The item was held" is read as "was held, and this copy releases it" (or shows another answer) | A held item with the same answer and the page still wrong would add an event on every retry and on every restart |
| 3 | `CheckedReview` is `PairingReview & { agent_session_id?: unknown }`, not `Omit<ReviewMeta, "token">` | `ReviewMeta` has an index signature, so `Omit` drops every named field, `id` among them |
| 4 | `review-owners.ts` also exports `fileKey` | `catalog_actions.js` uses it |
| 5 | `review-files.ts` gained `metaOnDisk`, and `rebuild.ts` no longer exports or holds `readMeta` | The brief asked for another way to read the file. `metaOf` with no server holding the folder lists every review, which grew 40 answers from 1,676 to 1,836 file calls |
| 6 | Three fixture-scrub cases of `projection_incremental` stay in JavaScript | The scrub script is JavaScript, and a `.ts` file may not import it |
| 7 | Edits outside the spec's list, below | |

A check now needs a `meta.json` with a token, as every review's has. Before, any JSON object would do.

### Test edits

| Test | Edit |
| --- | --- |
| `compact_draft_history`, `helper_reads_only_the_tail`, `projection_incremental`, `test/fixtures/menubar/state.js` | `stringifyReview`, and `project` with `writeReviewJson` (section 8) |
| `reword_not_handled_floor` | The same `stringifyReview` change; section 8 does not list this file |
| `sites_mappers` (3 cases) | `t.mock.method(pageRoutes, "renderForFile", ...)` became `pageRoutes.deactivate(w.dir)`. A mock on the forwarder no longer reaches the import. Expectations unchanged |
| `review_many_sources`, `server/sites/rebuild.test.ts` | `readMeta` is gone |
| `reviews_leave_the_watch` | The full-disk case also asks `health` (the new real-server case of section 6) |

Outside the new modules: `catalog_actions.js` turns the `Set` from `owners` into the object it had (section 3), and `scripts/compact_draft_history.js` calls `stringifyReview` (section 1).

`reply_folding`'s "two reply files" case expected a second folder to report 2 accepted again. It reports 0 now (D8), in its new home.

## Findings

1. **B105 as written is not safe across a restart** (departure 1).
2. **The spec's test for B124 does not test `review.json`.** `linked_docs_mappers` covers the lookup. Answering the page's own path in `review-projection.ts` failed nothing until a case was added.
3. **`CheckedReview` in section 4 loses its fields** (departure 3).
4. **The skill does not tell an agent that sending the same line again works.** `docs/CONTRACTS.md` does now. A line in the skill would let a held item clear without a new answer text.
5. **Matching a run sliced the rest of the page at every block.** It now takes only the blocks the matcher reads. Same verdicts, and no longer the page squared.

## What the next server slices start from

- `deps.projection` is the forwarder over `projection.ts`, `projector.ts`, `review-projection.ts` and `review-fold.ts`. `attach` and the functions beside it no longer answer `null`; `routes.js`'s `typeof` tests stay until SV5b.
- **SV5b, the wake line:** `awaitsAnswer(deps, reviewId, item, rev)` is there (spec section 3).
- `tickReview` answers `{wrote: false, summary: null}` when the look failed before the fold, and the accepted replies when only the write failed. It throws only for an unsafe review id.
- `stringify`, `regenerate`, `actionableItems` and `tick()`'s list of results are gone.
- `EventLog` has `has(reviewId, eventId)`.

## Section 5 rows of SV4c

Each change was made to the real module, the named files run, and the file written back. Numbers are failed cases.

| Check | Change | Failed |
| --- | --- | --- |
| The agent's name is a safe path part (B94), new | name rule out | `reply-files.test.ts` 1 |
| A reply file is a regular file (B94), new | test taken out | `reply-files.test.ts` 1 |
| A closed card and a draft take no answer (B103) | each judged as `ready` | `replies.test.ts` 7 |
| Drafts stay out (B123) | let in | `review-projection.test.ts` 1 |
| `linked_file` comes from the registry (B124) | the page's path | `linked_docs_mappers` **0**; after the added case, `review-projection.test.ts` 1 |
| Page text is in data fields | `quote` classed as an instruction | `review-projection.test.ts` 1 |

The other rows of section 5 are in code SV4a and SV4b built, and their records have them.

The differences, broken the same way:

| Difference | Change | Failed |
| --- | --- | --- |
| D6 | every copy has the first one's id | `replies.test.ts` 3 |
| Departure 1 | the guard out | `replies.test.ts` 1 |
| D7 | the offset worked out from decoded text | `reply-files.test.ts` 1 |
| D8 | `has` not asked | `replies.test.ts` 4 |
| D9 | the guard out of the look | `projector.test.ts` 2, `reviews_leave_the_watch` 2 |
| D10 | the reading not kept | `handled-check.test.ts` 1 |

Most of the new tests were written after their module, not before it. The table above is how they were seen to fail.

## Proof

One Linux machine, Node 24.24.0, Chromium, pandoc 3.8.3 (from pandoc's GitHub releases). Tests ran as root.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`b2908223`) | 5,055 tests: 5,036 passed, 2 failed, 11 skipped |
| `npm run gate:unit`, final code (`a82ccd44`) | 5,088 tests: 5,069 passed, 2 failed, 11 skipped; lint passed; no helper left running |
| The eleven browser specs of section 6, and `stable_addresses_mappers` (it calls the check), one command | 89 passed, 0 failed; 3.1 min |
| `npm run docs:tests` | run, committed |
| Helpers (`lahe.js serve`) before and after | 0 and 0 |

The same two cases fail before and after, both because root can read a file with no permissions: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line".

The browser run was on `1f5c0e12`'s code. Only tests and docs changed after it. It rewrote four pictures under `docs/features/`; they were put back.

**Old against new** (`3f2c319c` against the branch):

| What | Compared | Result |
| --- | --- | --- |
| Verdicts | 8,834 items (3,834 edits from the fixture logs, 5,000 made), 353,360 verdicts over pages with the change made, half made, reworded, moved, repeated and not made; `checkable`, and both values of "nothing written" | same |
| Answers with no repeated line | 1,000 sequences, 6,697 reply lines in two files, torn, stale and malformed, pages that say yes, no, cannot tell and not yet: the log, `review.json` and `held` after every step | 993 same, 7 first differ by D7, 0 unexplained |
| Answers with repeated lines | 1,000 sequences, 6,387 reply lines | 822 same, 140 first differ by D6 in the log, 32 by D6 in `held` (a copy that changes nothing is no longer held waiting), 6 by D7, 0 unexplained |
| A new process over those logs, no lines waiting for a page | 922 and 890 logs | no repeats: the new side appended nothing, the old 3 events. Repeats: the new side appended 8, each releasing a held item (departure 1) |

**Shown to fail:** counting a passage found twice as found stopped the verdict comparison (item 0). Leaving `files` out of the event stopped the answer comparison (sequence 0).

## Cost

Synchronous file calls, file reads, hashes and readings of the page, old and new. A 10,000-paragraph page and 300 records, unless said.

| Path | Old | New |
| --- | --- | --- |
| One `handled` answer to an edit | 124 calls, 19 reads, 2 hashes, 1 reading | 77 calls, 8 reads, 2 hashes, 1 reading |
| 40 at once, after that one | 1,676 calls, 320 reads, 41 hashes, **40 readings**, 2.3 s CPU | 1,676 calls, 320 reads, 41 hashes, **0 readings**, 0.16 s |
| The first look after a restart, 120 old answers | 3,906 calls, 962 reads, 121 hashes, **120 readings**, 5.8 s | 66 calls, 2 reads, 121 hashes, **0 readings**, 0.02 s |
| An idle tick, 10 reviews | 58 calls | 58 calls |
| A monitor's quiet poll, 601 reviews | 262 calls | 262 calls |

The call counts differ from the spec's table because this counted more calls. No browser code changed, so `large_review.spec.js` has no new case.

## Old test cases accounted for

108 listed for SV4c. 105 moved, 3 stay (departure 6).

| Old file | Cases | New file, under `test/unit/server/store/` |
| --- | --- | --- |
| `projection_review_json` | 22 | `review-projection` |
| `projection_review_json` | 2 | `projector` |
| `projection_review_json` | 1 (the writer) | `review-writer`, there already |
| `projection_incremental` | 5 | `review-projection` |
| `projection_incremental` | 5 | `projector` |
| `projection_incremental` | 1 (`log.since`) | `event-log`, there already |
| `projection_incremental` | 3 | stay |
| `review_json_skip` | 5 | `projector` |
| `reviews_leave_the_watch` | 2 | `projector` |
| `reply_folding` | 1 | `reply-files` |
| `reply_folding` | 14 | `replies` |
| `handled_check_run` | 17 | `run-verdict` |
| `rebuild_not_the_agents_job` | 2 | `replies` and `page-verdict` |
| `rebuild_not_the_agents_job` | 2 | `handled-check` |
| `rebuild_not_the_agents_job` | 22 | `page-verdict` |
| `mark_done` | 3 | `replies` |
| `reword_not_handled_floor` | 1 (a loop of 4) | `replies` |

The `page-verdict` cases used to run a whole fold. They now draw the page, ask `verdictFor` and apply the lifecycle. The one assertion that went through `review.json` is in `projector.test.ts`.

`projection_review_json`'s malformed-event case, listed for SV4a, stays where it was.

New test files: `reply-files`, `replies`, `page-verdict`, `run-verdict`, `handled-check`, `review-projection`, `projector`, `review-owners`, and `server_forwarders_sv4c.test.js`.

## Line counts

| Module | Lines |
| --- | --- |
| `store/reply-files.ts` | 94 |
| `store/replies.ts` | 354 |
| `store/page-reading.ts` | 52 |
| `store/page-verdict.ts` | 117 |
| `store/run-verdict.ts` | 118 |
| `store/handled-check.ts` | 197 |
| `store/review-projection.ts` | 85 |
| `store/projector.ts` | 330 |
| `store/projection.ts` | 81 |
| `store/review-owners.ts` | 91 |

`store/event-log.ts`, SV2's, is 403 lines with `has`.

## Not run

- The full browser suite, Firefox and WebKit.
- `npm run gate` as one command, `check:layer` and `check:menubar`.
- macOS and Windows.
- A live server with a real agent.

## Follow-ups

- A line in the skill: a held `handled` clears when the same line is sent again after the fix (finding 4).
- The spec's two board rows: judge a held answer again when the page changes, and a reply file rewritten longer.

## To delete at cleanup

- `test/unit/reply_folding.test.js`, `test/unit/handled_check_run.test.js` and `test/unit/review_json_skip.test.js`, now empty stubs.
- `.tsbuild/` and `test-results/` in the checkout (gitignored).
- On the build machine, thrown away with it: the scratch folder (a copy of the old tree, the comparison, breaking and cost scripts, logs), the temp worlds those made, and the installed pandoc.
