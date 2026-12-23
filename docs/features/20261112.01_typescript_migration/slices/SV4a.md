---
read-when: Reviewing or merging slice SV4a (which file and which review) of the TypeScript migration, or starting SV4b.
---

# SV4a: which file and which review a page address means

## Needs the orchestrator before the pull request

- **Security review reads** `src/server/sites/page-paths.ts`, `gone-worktree.ts` and `file-review.ts` (spec section 13).
- **No `dist/` change.** `npm run build:layer` left both committed bundles as they were.
- **Read the findings below.** Two statements in the spec cannot be done as written, and a few hand-written-file edge cases read differently.
- **Run `npm run gate`.** It was not run here.

## Outcome

The thirteen SV4a modules are built under `src/server/store/` (3) and `src/server/sites/` (10). The largest is 314 lines. The cycle is ended: `page_routes.js` takes committed records from the fold and no longer requires `projection.js`.

- `page_routes.js`: 2,632 lines to 1,002 (drawing and serving, for SV4b).
- `projection.js`: 1,182 lines to 708.
- `real_paths.js` and `review_files.js` forward.

## What a person or an agent will notice

Nothing. SV4a has no deliberate difference. The edge cases under Findings need a file written or edited by hand.

## Departures from the spec

| Departure | Why |
| --- | --- |
| `FoldedItem.replyRev` and `closedRev` are `number \| null \| undefined` | The old fold told "never set" from `null`. A record with no `rev` compares differently otherwise |
| `page_routes.js` keeps `registryEntry` and `movesFor` as names for `registryFor` | `each_page_comments` and `review_follows_document` call them, and no edit of those tests is listed |
| `page_routes.js` keeps `pickReview` taking `{filePaths, realFile, mounted}`, and `aliasesFor(dir, site)` | `sites_binding`, `review_follows_document` and `sites_mappers` call the old shapes |
| `projection_review_json` 208 stays in the old file | It asserts the projector's helper-log line, which is SV4c's. The fold's half is covered in `review-fold.test.ts` |
| The moved `mark_done` and `reword_not_handled_floor` cases write their `reply.folded` events by hand | The reply folder is SV4c's. The reply-folder cases that stay still run it |
| Helpers and header lines that the moved cases orphaned are gone from `mark_done`, `fix_round_f3_service` and `site_index` tests | Dead after the move |
| The compaction script's one-item slice carries the item and its reply's revision only | The old slice did, so the same drafts are dropped |
| `PERFORMANCE.md` lines 77 and 196 are unchanged; `server-sites.md` and `SERVING_ARCHITECTURES.md` each had one more name to point at its new file | Line 77 still names the projector's file |

## Findings

**About the spec**

1. **Section 5, "The main checkout is outside the state folder (B31 3)" cannot fail on its own.** The matching root must be inside the main checkout and outside the state folder, so a main checkout inside the state folder is refused again there, whatever the input. Removing that line alone failed nothing; removing both state checks fails `gone-worktree.test.ts`. Both lines stay.
2. **Section 6, "take `>=` for `>` in B43" cannot be seen.** Review folders are listed in ascending id order, so "the later one wins a tie" and "the higher id wins" pick the same review. The comparison passed with it. The stop used instead: ties to the lower id, seen at world 1.
3. **Section 1 says nothing outside `page_routes.js` uses `movesFor`.** A test does (see Departures).

**Where the new code reads differently, each only from a hand-written file**

| Input | Old | New | Why |
| --- | --- | --- | --- |
| A logged record whose id is a number | folded | dropped, "the carried record has no id" | B14: an item's id is text |
| A `ts` that is not text on `review.created` or `review.archived` | kept as it was | absent | `started_at` and `ended_at` are text |
| A `meta.json` with an `id` that is not text | that value | the folder's name | `ReviewMeta.id` is text |
| A target that is not text, or is empty | carried, and could throw | left out | B27 |
| A page path that is not text | turned into text | refused | the reading that refuses |

The fold comparison makes bad records, but not numeric ids, so the first row is from reading.

**Old behavior kept and worth a look**

- A record with no `rev` posted twice reads as closed by the reviewer (both sides of the comparison are absent). Every writer sends a revision.
- `page_routes_carried` "a page recorded on its own keeps its own review" failed once in a full run: two reviews made in one millisecond, and the higher id won. The old rule is the same. It passed 8 of 8 alone and in the final gate. It is a flake worth a board row.

## What SV4b starts from

- `page_routes.js` holds the script tag, the Markdown drawing, Lahe's own pages and `createPageRoutes`, and calls the new modules.
- Its `module.exports` is `Object.assign` of the ten `sites/` modules and its own names. **A plain forwarder would break the tests above** that use `registryEntry`, `movesFor`, the old `pickReview` shape and `aliasesFor(dir, site)`. SV4b keeps those four, or lists the test edits.
- `urlDirOf` is in `page-paths.ts`, `filesUnderMounts` in `named-files.ts`, `hasOwnReview` in `file-review.ts`.
- `LOG_NOTE_CAP` is still exported; SV4b drops it.

## Section 5 rows of SV4a

Each change was made to the real module, the named tests run, and the line put back.

| Check | Change | Failed cases |
| --- | --- | --- |
| Dot segments (B24) | test taken out | `sites_pages` 1, `page-paths` 1 |
| Encoded slash and backslash | taken out | `page-paths` 1 |
| NUL and backslash | taken out | `page-paths` 1 |
| Mount only under its literal prefix (B25) | decoded path only | `sites_pages` 1 |
| Mount's folder under home | `mountableDir` left out | `mount_files` 1 |
| Notes page serves itself only | name check out | `sites_pages` 1 |
| Named file inside its mount (B54) | left out | `mount_files` 1 |
| Named file is no secret | left out | `mount_files` 1 |
| Linked page names only its own folder | `within` left out | `mount_files` 1 |
| Git agrees the worktree is gone (B31 2) | skipped | `review_follows_document` 2 |
| Main checkout under home | skipped | `review_follows_document` 1 |
| Main checkout is the one recorded | skipped | `review_follows_document` 1 |
| Main checkout outside the state folder | skipped | **none** (finding 1) |
| The same, with the root's state check out too | skipped | `gone-worktree` 1 |
| Matching root stays inside (B31 4) | skipped | `review_follows_document` 1 |
| Copy stays inside (B31 5) | skipped | `review_follows_document` 1, `gone-worktree` 1 |
| Pair outside the state folder (B35) | skipped | `comments_follow_move` 1, `moved-page` 1 |
| Pair is a site's page | skipped | `comments_follow_move` 2 |
| Retired reviews, in `pickReview` (B42) | skipped | `review_retire` 1, `file-review` 1 |
| Retired reviews, in the Origin check (B46) | skipped | `review_retire` 1, `file-review` 1 |
| `--only` (B42) | skipped | `sites_binding` 2, `sites_linked_docs` 2 |
| `--only` in the Origin check (B46), new | skipped | `file-review` 1 |
| Mounted page gets only a linking review | tier 2 let apply | `sites_linked_docs` 1 |
| Only a listed review (B42 3) | skipped | `sites_linked_docs` 1, `sites_binding` 1 |
| Only a listed review (B39) | skipped | `linked_docs_mappers` 2, `page-files` 1 |
| Old addresses belong to the review's folders (B40) | skipped | `each_page_comments` 1, `page-files` 1 |
| Groups name no review (B49) | review id as key | `each_page_comments` 1, `page-records` 1 |
| Groups hold no draft (B47) | drafts let in | `each_page_comments` 1, `file-review` 1 |
| A close is not claimed (B4) | carried value kept | `review-fold` 1 |
| A read mark is not claimed (B4) | carried value kept | `review-fold` 1 |
| The received time (B4), new | carried value kept | `review-fold` 1 |
| Reply at a new revision (B7), new | carried value kept | `review-fold` 1 |
| A close names the revision (B8) | skipped | `review-fold` 1 |
| Old lines are checked (B3) | choice check out | `choice_kernel` 1, `review-fold` 1 |
| `meta` is frozen (B20), new | not frozen | `review-files` 1 |

The other rows of section 5 are checks in code SV4a did not move (serving, the reply files, `review.json`).

## Proof

One Linux machine, Node 24.24.0, Chromium. Tests ran as root.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`e8c36449`) | 4,814 tests: 4,776 passed, 2 failed, 36 skipped; 249 s |
| `npm run gate:unit`, final code (`3ea1bf77`) | 4,899 tests: 4,861 passed, 2 failed, 36 skipped; lint passed; no helper left running; 278 s |
| The seven browser specs of section 6, one command | 27 passed, 0 failed; 22 s |
| `npm run docs:tests` | run, committed |
| Helpers (`lahe.js serve`) before and after | 0 and 0 |

The same two cases fail before and after, both because root can read a file with no permissions: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line".

**Old against new** (`3f2c319c` against the branch):

| What | Compared | Result |
| --- | --- | --- |
| Fold | 4,010 folds: the 5 fixture logs and 2,000 random sequences, each whole and in pieces; 147,838 events, 16,246 drop reasons | same |
| Paths | 50,000 request paths, 26,407 decoded, 51,944 places on three sites | same |
| Named files | 659 pages from `docs/` and `test/fixtures/`, 3,295 comparisons, 10,498 files named | same |
| Which file and which review | 300 worlds, and 600 more with another seed: 43,652 `pickReview`, 38,973 `fileOfItem`, 10,913 `holderOfFile`, 12,991 `fileForPage` in the larger run | same |

**Shown to fail:** skipping B6's exception stopped the fold comparison (random sequence 9); giving a tie to the lower id stopped the worlds comparison (world 1).

**Cost,** synchronous file calls, old and new:

| Path | 100 paragraphs, 30 records | 10,000 paragraphs, 300 records |
| --- | --- | --- |
| A page load, HTML | 22 and 22 | 22 and 22 |
| A page load, Markdown already drawn | 143 and 143 | 1,223 and 1,223 |
| `pageRecords` with no items of its own | 8 and 8 | 8 and 8 |

The counts differ from the spec's table because this counted more calls. `review.read` was not counted: SV4a does not touch it.

## Old test cases accounted for

17 listed for SV4a. 16 moved; 1 stays (Departures).

| Old file | Cases | New file |
| --- | --- | --- |
| `fix_round_f3_service` | 25, 40 | `store/review-fold` |
| `reply_seen` | 135, 167, 199, 234 | `store/review-fold` |
| `mark_done` | 154, 174, 194, 210, 221, 240 | `store/review-fold` |
| `reword_not_handled_floor` | 298, 427, 443 | `store/review-fold` |
| `site_index` | 211 | `sites/page-files` |
| `projection_review_json` | 208 | stays |

New test files: one for each of the thirteen modules, and `server_forwarders_sv4a.test.js`.

## Line counts

| Module | Lines |
| --- | --- |
| `store/review-fold.ts` | 314 |
| `store/real-paths.ts` | 101 |
| `store/review-files.ts` | 277 |
| `sites/site-registry.ts` | 111 |
| `sites/page-paths.ts` | 81 |
| `sites/recorded-files.ts` | 113 |
| `sites/gone-worktree.ts` | 262 |
| `sites/moved-page.ts` | 133 |
| `sites/old-origins.ts` | 125 |
| `sites/page-files.ts` | 197 |
| `sites/file-review.ts` | 243 |
| `sites/page-records.ts` | 120 |
| `sites/named-files.ts` | 151 |

## Not run

- The full browser suite, Firefox and WebKit.
- `npm run gate` as one command, and `check:menubar` (needs a Mac).
- macOS and Windows, including the cases for a disk where two names differ only in case.

## Follow-ups

- A board row for the same-millisecond tie in `page_routes_carried`.
- The rev-less record that reads as closed.

## To delete at cleanup

- `.tsbuild/` and `test-results/` in the checkout (gitignored).
- In the build machine's scratch and temp folders: two copies of the old tree, the comparison, mutation and cost scripts, their logs and temp worlds. The machine is thrown away.
