---
read-when: Reviewing or merging slice SV6a (the Library's reader) of the TypeScript migration, or doing its step 6 after SV6b and SV6c.
---

# SV6a: the Library's reader

## Needs the orchestrator before the pull request

- **Merge SV6b and SV6c first**, then this branch. Expect a line each in the manifest and `target_layout.md`, and lines in `src/service/index.js`.
- **Security review reads** `src/server/library/document-checks.ts` and `placing.ts` line by line. The table below shows each check failing without it.
- **Read departures 1 to 10.** Each differs from the spec or adds to it.
- **Step 6 is left** (below).
- **No `dist/` change.** `npm run check:layer` passes on the committed bundles.
- **Run `npm run gate`,** and on the Mac: Firefox, WebKit and `check:menubar`.

## Changed by the orchestrator

- **Step 6 is done.** `old-summary-reads.ts` is empty and waits for cleanup. `reviewIds()` and `sessionIds()` answer `null` for a listing that failed. `reviewPart` keeps `notRead` and `partial`, because SV6c reads both, and they differ again: departure 7 had made them one.
- **Departure 7 is taken back.** The security review showed that a log which cannot be read made a click act on where the review used to be. Only the counts and the last work are kept now, as K7 says.
- **A click looks at its own `meta.json`** even when no Lahe process wrote it.
- **A review that cannot be placed is one bad row.** This fault was in the old reader too: a target path with half a surrogate pair, or a session folder that is a link, emptied the whole list.

## Outcome

Steps 1 to 5 of the spec's section 11 are done. `catalog_reader.js` forwards to `server/library/reader.ts`. D7 and D8 are in. The server hands the reader its queue and calls `touched`. `requestFor` is gone. No new sentence: this part has none.

| Commit | What |
| --- | --- |
| `d957c6cd` | Step 1: listed-parts, document-checks, projects, old-servers |
| `f3ccc059` | Step 2: last-worked, own-page, review-facts, placing, sessions-seen |
| `8982e368` | Step 3: fold-rows, row-answer |
| `a5f3568a` | Step 4 |
| `9b05aacd` | Step 5: the forwarder and the wiring |
| `987a44d1` | A case for each cause of a row being placed again |
| `1c27c721` | Fewer stats per list |
| `1a35b2d0` | Docs |

## What a person or an agent will notice

- An open Library with nothing changed does far less work at a large state folder.
- A row outside the 200 newest, starred and waiting ones whose document was deleted, renamed or brought back can show it up to 10 minutes later (D7). A click on it is right at once.
- A long log no longer holds the server in one turn (D8).

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | The forwarder is `Object.assign({}, require(...))`, not a bare `require` | The forwarder test the spec asks to copy needs an ordinary object, as every other forwarder is |
| 2 | `reviewIds()` and `sessionIds()` **throw** when the listing failed just now; they do not answer `null` | The old `summary.js` calls them, and it handles a throw. SV6c was built on the old reader, which throws. Step 6 can turn it to `null` |
| 3 | `old-summary-reads.ts` holds `menuText`, the two menu limits and the unread fold. `reviewPart` still takes `{since}` and adds `unread`, `notRead` and `partial`; `sessionAt` still answers `unknown` | The old summary uses all of them until SV6c is merged |
| 4 | A turn ends at 20 ms **or** at 20 reviews placed (200 rows answered) | `catalog_kept_rows` pins that the longest turn does not grow with the reviews. Time alone failed it: a warm process does more in 20 ms |
| 5 | An old server's records are also read again when the session's folder moved (K5) | `library_open_sites` "a gone worktree the registry never saw" writes a record between two lists |
| 6 | A process that holds no reviews lists the folder itself, reads each `meta.json` with its own `readFile`, and checks every one for a change at each list | Commands and tests. `catalog_reader` and `catalog_kept_rows` count those reads |
| 7 | A review that could not be wholly read keeps its whole earlier placement, not the earlier value of the one file | Simpler; it is placed again at the next list |
| 8 | A `meta.json` with no token is still read by the reader | As today. The server's held copy refuses it |
| 9 | Files outside the spec's list: `findOwnJson` in `store/found-file.ts` (a state file never read through a link); `SiteIndex.all()` in `sites/site-index.ts` (there was no way to list the sites for K2); a new module `library/site-changes.ts` | Each is small and has one job |
| 10 | Interfaces differ from section 4: `PlacedReviews` has no `held` and adds `listFailed`, `metaOf`, `certain`; `SessionsSeen` adds `failed`, `again` and the option `folderMoved`; `OldServersSeen` adds `certain`; `ReviewFiles` adds `ids` and `listFailed` beside `reviewIds(dir)` and `cannotTell(dir)` | Found while building; nothing unused is exported |

Smaller:

- The hidden-part check on the real path reads only what follows the repository's own path, so that the "inside the repository" check can be seen to fail alone. No path is treated differently.
- Commits carry the brief's co-author line. All but the first also carry a session line.
- `row-answer` keeps the earlier answer object for an unchanged row (K9).

## What the other parts of SV6 and SV7 start from

- SV6b: `reviewIds(dir)` and `cannotTell(dir)` are exported by `store/review-files.ts`.
- The server's one reader is told of each log it writes. A route that writes a `meta.json` is seen through `review-files.ts` as before.
- **SV6c: check whether its summary reads `notRead`, `partial` or `unknown`.** If it does, step 6 must keep that one.

## Step 6, what it will take away

Once SV6b and SV6c are merged:

- `src/server/library/old-summary-reads.ts`, and with it the exports `menuText`, `MENU_TITLE_MAX`, `MENU_PATH_HINT_MAX`.
- `reviewPart`'s second argument and its `unread`, `notRead`, `partial`.
- `sessionAt`'s `unknown` (`SeenNow`).
- The throw of `reviewIds()` and `sessionIds()`, for `null` (departure 2).
- The `reader` case "until SV6c, one review's part carries its unread replies".

## Findings

1. **One of my broken-on-purpose runs started a real server on port 7817,** the trap section 7 names (`library_trusted_paths` with `verified_path` given to every kind). I stopped it by its pid. The same file passes and leaves nothing running on the real code.
2. **More calls than the spec's 4,000 when nothing is vouched for.** A row Lahe cannot serve is placed again at each look (K8): 5,312 calls at 7,300, against 2,120 when every page is under a site. The count pinned at 600 and 2,400 is under 4,000.
3. **The comparison has no folder over 61 reviews,** so every row in it is near. D7's lag is held by unit cases, not by the comparison.
4. A record added to a session that already has a `static-servers` folder is not seen until a click describes a review of that session (K5).

## Proof

One Linux machine, 4 cores, Node 24.24.0, Chromium, tests as root.

| Run | Result |
| --- | --- |
| `npm run gate:unit` before any change | 6,251 tests: 6,213 passed, 2 failed, 36 skipped |
| `npm run gate:unit`, final code | 6,362 tests: 6,324 passed, 2 failed, 36 skipped |
| `catalog_library`, `catalog_page`, `library_stable_address`, `library_large`, `menubar_summary`, Chromium, bundle built from the branch | 53 passed, 0 failed, 2 skipped (screenshots) |
| `npm run check:layer` | passed |
| `npm run docs:tests` | run, committed |
| Processes with `lahe.js` and `serve`, before any test and at the end | 0 and 0 (finding 1 in between) |

The same two cases fail before and after (`heal.test.ts` "cannot be read once stable", `sites_styles.test.js` "an error while answering a style"): root reads a file with no permissions.

**Not seen red first.** `document-checks`' tests failed on the missing module before it was written. Most other modules were written in the same step as their tests. Each check below, and each cause of placing again, was seen to fail with its line taken out.

## Old against new

Section 8, part a. The old reader from `3ebb4eff`, a new one for each ask; the new reader kept through the folder's life. 300 made-up folders, 0 to 61 reviews, 1 to 8 sessions, 20 with real `git worktree`s, three logs over 5 MiB, then 40 changes each with a list after each. Compared as text: the list, `describeReview`, every part, `foldParts`, `sessionAt`, and every byte and time of the state folder. The scripts are outside the repository.

| Run | Lists | Rows | Descriptions | Session answers | Differences |
| --- | --- | --- | --- | --- | --- |
| Everything placed again each time | 12,300 | 217,199 | 79,242 | 67,076 | 0 (one stop, below) |
| With what is kept | 12,300 | 217,199 | 79,242 | 67,076 | 0 |

The one stop was `sessionAt`'s `settled` in folder 237: the old side looks second, and the folder's two seconds ran out between the two. That folder then matched three times running, and its shard (225 to 299) finished with no difference.

**Shown to fail:** folding a document by its folder stopped folder 0 at change 24; `>` for `>=` at `FOLD_CUTOFF` stopped folder 0 at its first ask.

## Section 5 rows of SV6a

Each change was made to the real module, the named tests run, and the line put back.

| Check | Change | Cases that failed |
| --- | --- | --- |
| A linked state file is not read (G5) | read it | 3 (session and records); 1 (a review's files) |
| A session's record names itself | take any id | 1 |
| Main copy: no hidden part as named | drop it | 1 |
| Main copy: no hidden part after links | drop it | 1 |
| Main copy: inside the repository by real path | drop it | 1 |
| No quote or control character, as named | drop it | 5 |
| No quote or control character, by real path | drop it | 5 |
| It is a page | drop it | 1 |
| It is this user's | drop it | 1 |
| Only a server's record starts P5 | start it always | 1 |
| The record's root is inside a worktree | drop it | 1 |
| The script line names this review (P6) | take any | 1 |
| `verified_path` only for `legacy` | give the path | 3 |
| The landing page is inside by real path | drop it | 1 |
| It has no hidden part | drop it | 1 |
| No absolute path outside home | show it | 1 |
| No `..` from a mount | drop it | 1 |
| No `..` from the root | drop it | 1 |
| The mount's inner path is not shown | show it | 1 |
| `legacy` is never the attached agent | drop it | 1 |
| A safe id before anything (describe) | drop it | 1 |
| A `primary` that is no safe id (N3) | use it | 1 |
| An older hand-over's heartbeat (N4) | drop it | 1 |

Keeping: touched 1, `meta.json` changed 1, a site over the document 2, a look at the document 1, a look at the log and `review.json` 1, describe answering from what is kept (K7) 1.

## Counted file calls

Synchronous calls for one list with nothing changed, held reviews, 6 items each.

| Reviews | Old | New | New, nothing vouched for |
| --- | --- | --- | --- |
| 100 | 862 | 606 | 1,382 |
| 1,000 | 5,902 | 1,866 | 5,042 |
| 7,300 | 42,262 | 2,120 | 5,312 |

First list at 7,300: 182,625 calls before, 131,309 now. After one new site at 7,300: 115,262 before, 2,139 now. With nothing vouched for, the old reader made 100,638 calls a list.

Pinned by counting, in `test/unit/server/library/`: a second list costs the same with 600 and 2,400 reviews; one `touched` places that review alone; a new site over 3 of 600 places 3.

## Old test cases accounted for

One dropped: `catalog_reader` "an answer stays on its row until ANSWER_SHOWN_MS" (the queue's rule, pinned in `requests.test.ts`). Edited as section 7 lists: `catalog_reader` (a small made-up queue in `setup`, and the cases wired to the real queue), `catalog_launch`, `launch_by_kind`, `status_catalog`, `library_command`, `requests.test.ts` (`requestsAt(at)(id)`), `menubar_summary` 731 and 739. No other pinned case changed. New: test files under `test/unit/server/library/` for the new modules (`site-changes` is held by `placed-reviews.test.ts`), `server_forwarders_sv6a.test.js`, and one case in `found-file.test.ts`.

## Line counts

| Module | Lines |
| --- | --- |
| `listed-parts` | 130 |
| `review-facts` | 338 |
| `last-worked` | 51 |
| `own-page` | 113 |
| `document-checks` | 118 |
| `projects` | 115 |
| `old-servers` | 112 |
| `placing` | 168 |
| `sessions-seen` | 335 |
| `placed-reviews` | 262 |
| `site-changes` | 68 |
| `fold-rows` | 127 |
| `row-answer` | 125 |
| `catalog` | 186 |
| `reader` | 162 |
| `old-summary-reads` | 124 |
| `service/catalog_reader.js` | 5, from 1,981 |

## Not run

- The full browser suite, Firefox and WebKit.
- `npm run gate` as one command, and `check:menubar` (needs a Mac).
- macOS and Windows.
- A real server at 7,300 reviews over HTTP. The counts above call the reader directly.
- Section 8 parts b to d belong to the other parts.

## Follow-ups

- Step 6, above.
- A board row for finding 2, if 4,000 matters when nothing is vouched for.

## To delete at cleanup

- `/tmp/lahe-cmp-XxbyaW`: a made-up folder left by a comparison run I stopped.
- `/tmp/lahe-trusted-paths-*`: the state folders of test runs, among them the one of finding 1.
- In the build session's scratch folder: the copy of the old tree, the frozen and planted copies of the new one, the comparison, count and mutation scripts and their logs.
- `.tsbuild/` and `test-results/` in the checkout (gitignored).
