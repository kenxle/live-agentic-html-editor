---
read-when: Reviewing or merging slice SV5b3 (the routes) of the TypeScript migration, or starting SV6 or SV7.
---

# SV5b3: the routes

## Needs the orchestrator before the pull request

- **Security review reads** `src/server/http/write-route.ts`, `cli-routes.ts`, `wake-lines.ts`, the edit in `auth.ts`, and `otherName` with `misnamed` in `src/server/store/review-shelf.ts`.
- **Two commits wait for the owner.** `a96f49b2` is D20, `review.write` refuses browsers. `631744f9` is the new words of a 500. Each is alone, and nothing rests on it. Refusing D20 means leaving out that commit; it also carries its two doc sentences and its pinned route row.
- **Rebuild `dist/`.** `HEALTH_FIELD.REVIEW_RETIRED`, `refuse_browser` and the row `PROTO_SERVER_ERROR` are in the browser's bundles. `check:layer` was not run for that reason, and will fail until they are rebuilt.
- **Run `npm run gate`,** and on the Mac: Firefox, WebKit, `check:menubar`, and finding 1.
- **Read departures 1 to 8, and findings 1 to 4.**

## Outcome

Eleven modules are built under `src/server/http/`: `route-match.ts`, `route-types.ts`, `request-bodies.ts`, `wake-lines.ts`, `agent-answer.ts`, `review-routes.ts`, `read-routes.ts`, `write-route.ts`, `cli-routes.ts`, `library-routes.ts` and `routes.ts`. `src/service/routes.js` forwards. D15 to D19, D21, D23 and D20 are in. Both of the brief's tightenings are in.

## What a person or an agent will notice

- A comment whose wake line could not be written still wakes the agent (D15).
- A retired review's own page is told `review_retired: true` in `health` (D16). Nothing reads it until B9c.
- A fault inside the server is `PROTO_SERVER_ERROR`, with no path and no error text, and the page that asked can read it (D17, D18). A refused claim and every rejected event have a code.
- A retired review takes no `review.write` (D19). Ending a review no longer reads its log (D21). The sentence about 16 origins names the right one (D23).
- A browser cannot call `review.write` (D20, waiting).
- A page that posts an event only the server writes has that event refused.
- A request for another letter case of a review's id is "unknown review".

## The page's events

Every honest sender of `events.append` was looked for in `src/browser`, `src/layer`, `src/cli` and the git history of the layer.

| Sender | Events |
| --- | --- |
| The review layer (`review/sync/item-events.ts`) | `item.created`, `item.content`, `item.ready`, `item.deleted`, `item.closed`, `reply.seen` |
| `src/layer/tab_done.js`, when there is no sync client | `item.ready` |
| `src/cli/` | none. `lahe add` writes the log itself, and only with no server holding the review |

Refused, with `EVENT_TYPE_UNKNOWN`: `review.created`, `review.adopted`, `origin.registered`, `origin.removed`, `page.visited`, `item.reopened`, `reply.folded`, `reply.rejected`, `review.archived`. No honest sender posts one of the four the brief named.

`item.reopened` was posted by the layer until 2026-08-18 and by no release since. A tab that still holds one in its queue has it refused and the card marked. `wake-lines.ts` still wakes for it, as K1 says, and a unit case pins that.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | The rebuilt modules were written before their new tests. The moved cases then ran on them, and every new check was broken on purpose to see a case fail. The two tightenings and D20 were test first | Written down because the brief asked for test first |
| 2 | `src/domain/item-status.ts`: `isUnansweredReady` takes any record with `state`, `reply` and `handled_not_on_page`. Not a listed file | The rail's count is made from projected items, which are not `Item` |
| 3 | `EventLog.append` takes a third argument, the types a sender may post | The refusal has to come after the duplicate check, so an event on disk is never answered as refused, and only the log knows the ids |
| 4 | Extra exports: `payOwed`, `retiredRefusal`, `otherName`. New test support the spec does not list: `test/unit/server/http/support/rig.ts` beside `test/helpers/route_deps.js` | A `.ts` test cannot import a `.js` helper |
| 5 | Pinned tests edited beyond the spec's list: the health field names in `contract/routes.test.ts`, the count of codes in `failures.test.ts`, the rejection codes in `event-log.test.ts`; `route_deps` in `run_refusal_real_route` and `helper_reads_only_the_tail` for the cases that stayed | Each pins something a named difference changes |
| 6 | The menu bar routes' 500 also says `PROTO_SERVER_ERROR`; its sentence did not change | F1 says a handler that throws |
| 7 | An event whose `item` is no text adds no wake line. Before, any value did | The line goes into a file an agent reads |
| 8 | A line saying a review ended is not owed when the feed fails | K3 sits under the post. Follow-up |

Smaller: `deps.pagesPort` is gone from `index.js`, nothing read it. Commits carry the brief's co-author line and no session line, except this one.

## Findings

Found by reading unless it says otherwise. None was fixed.

1. **The case check has not met a disk that ignores case.** It rests on `fs.realpathSync.native` answering the name as the disk has it. Steps on a Mac: make a review `rabc123`, ask `health` or post for `RABC123` with its token, expect 404 "unknown review"; then `create` for `RABC123` must refuse. If macOS hands back the spelling asked for, the check does nothing there, and the folder's listing is the other choice. Linux tests hand the function both names.
2. **A post that was taken can look refused after a retirement.** Steps: a page posts a comment; the events are stored and the answer is lost; the review is retired; the page posts again. It gets 410 and says the review takes no more comments, though the comment is in the log. The code before does the same.
3. **`review.end` can end a review and answer 500.** Steps: the archive event is written; reading the fold for `outstanding_kept` then fails. The page is told the end failed. Before, the log read stood in the same place.
4. **A log that already holds a forged event is still believed.** A `review.created` or origin event posted by a page before this change is read by a later rebuild from the log. Only new posts are refused.
5. **A wake line owed at a restart is lost,** unless the page posts the event again. `lahe monitor` still finds the work (K3 says so).
6. **`lahe add` reusing an id in the wrong case** would be told "Run the command again", which would not help. It mints ids, so only a hand-made one can get there.

## What happens to a post, by case

| Case | Answer | The page |
| --- | --- | --- |
| Disk full at the log | 500, nothing claimed | keeps the words, posts again. Whole lines that landed come back as duplicates, and a waiting one wakes (D15) |
| Disk full at `review.json` or the feed | 200 | the words are stored; the line is owed |
| The log cannot be read | 500 | keeps the words |
| The same post twice | 200, all `accepted` | drops them |

## What SV6 and SV7 start from

- `index.js` builds the whole `RouteRequest` at all four calls, and `deps` satisfies `RouteDeps`. SV7 can type it.
- `index.js` holds `retiredAtItsAddress`, `readableBy` and `serverError`. They move with it.
- SV7: a body over the limit is still a cut connection; answer 413.
- SV6: `holderOf` still cannot tell "none" from "cannot tell".
- B9c: read `review_retired` in `health` and say `PROTO_REVIEW_RETIRED`.

## Section 5 rows of SV5b3

Each change was made to the real module, the tests run, and the line put back.

| Check | Change | Cases that failed |
| --- | --- | --- |
| Retired takes no events | skip it | 2 |
| Retired takes no write (D19), new | skip it | 1 |
| `events` is a list, new | drop it | 1 |
| The stored review is the checked one | keep the event's | 1 |
| Origins that may be registered | take any | 2 |
| 16 origins | drop it | 1 |
| Adoption needs a waiting pick-up | drop it | 3 |
| Of this review, new | drop it | 1 |
| A pick-up, not a launch, new | drop it | 1 |
| Of a review from before sessions, new at the route | drop it | 1 |
| `--only` never widens (C11), new at the route | write what was sent | 1 |
| The notes mark is read, not set, new | answer `true` | 1 |
| No browser (D20), new | seen red before the check was written | 3 |
| The poll carries replies only | all events | 2 |
| `legacy` has no feed, new | drop it | 2 |
| A line only for what is stored, new | drop it | 3 |
| Only ready events wake | all | 1 |
| `presence` is not the rail's | leave it in | 1 |
| An asset is a name in a list | decode it, take the last part | 1 |
| The Library's path is matched raw, new | parse it first | 1 |
| "Seen" is the time of a real list | mark another time | 2 |
| Only the owner retires | drop it | 2 |
| The session id is safe, new | drop it | 1 |
| `site.bind`: absolute root, real path, mode, no hidden entry, absolute links, new | drop each | 1 each |
| `stamp: false` leaves the review, new | stamp | 1 |
| Summary: version, no hand-off, safe id | drop each | 2, 2, 1 |
| `health` has no review data; "seen" is a time | add each | 1, 2 |
| No path in a 500 (D18), new | answer the message | 1 |
| A fault is readable only by an origin that may ask (F3) | any origin | 0 at first; a case was added, then 1 |
| Retired is told at its own address only (D16) | any origin | 1 |
| D15: stored before gets a line; not once answered; a failed line is owed | drop each | 1, 2, 2 |
| A page's events only | allow all | 1 |
| Another letter case: asked, loaded, made | drop each | 1, 2, 1 |

## Proof

One Linux machine, Node 24.24.0, Chromium. Tests ran as root. Final code: `631744f9`. One test case was added after it, in `aae63ccf`; the gate was run again there, and the browser specs and comparisons were run on `631744f9`.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`2c4c2430`) | 5,551 tests: 5,506 passed, 3 failed, 36 skipped |
| `npm run gate:unit` on `aae63ccf` | 5,600 tests: 5,556 passed, 2 failed, 36 skipped; lint passed; no helper left running |
| The fourteen browser specs of section 7, one command, on a fresh build | 147 passed, 0 failed, 1 skipped (a screenshot case) |
| Helpers (`lahe.js serve`) before and after | 0 and 0 |

The two failures are the root ones (`heal.test.ts` "cannot be read once stable", `sites_styles.test.js` "an error while answering a style"). The third of the baseline, a case in `page_routes_carried.test.js`, passed when run alone and in the final gate. The baseline's run overlapped the first edits to new files; nothing imported them yet.

**Old against new** (`2c4c2430` against the final code). The scripts are outside the repository. A real server on each side, ten seeded runs, each with 1,800 random requests (every route, headers right, wrong, missing, repeated and empty, bodies that are no JSON or have wrong types, posts of 0 to 300 events with repeats and bad ones), one retired review, and a restart half way. Then the state folders, and what `review.json` held at the instant each wake line was written.

| Total | Count |
| --- | --- |
| Answers and wake lines compared | 19,276 |
| Files compared | 166 |
| Unexplained differences | 0 |
| D16, `health` of the retired review | 140 |
| D17, a rejection's code; a refused claim's code | 479; 80 |
| D15, a line written earlier for an id posted twice with other content (the generator reuses ids) | 1 run |
| The background look for a monitor had answered on one side only | 1 |

**Shown to fail:** `duplicates` left out of `accepted` gave 35 differences in one run; the tick moved after the wake line gave 28, 12 and 30 in three. The second is seen only because of the snapshot at each wake line.

The random requests did not reach D19, D21, D23, D20 or the page's refused events: they were left out so the two states stay equal. Unit cases hold each.

**Counted,** one server, old then new:

| Act | Old | New |
| --- | --- | --- |
| A post of one record | 2 appends, 3 file writes, 1 rename, 16 looks | the same |
| A poll with nothing new | 3 reads, 17 looks, no write | the same |
| A heartbeat | 1 write, 1 rename | the same |
| `review.write` with three origins | 6 appends, 10 writes, 4 renames, 29 looks | 4, 6, 2, 13 |
| Ending a review with 5,002 events | 1 read of the whole log | 0 |

The same 200 events posted again to a review with 2,000 items take a few milliseconds: each duplicate ready event asks the kept fold once.

## Old test cases accounted for

37 moved, 2 dropped (`end_review`, a handler called without its parts; `helper_reads_only_the_tail`, an answer without a projector).

| Old file | Cases | New file, under `test/unit/server/http/` |
| --- | --- | --- |
| `quiet_tab_polling` | 1 | `request-bodies` |
| `review_write_hardening` | 5 | `write-route` |
| `review_adopt` | 3 | `write-route` |
| `static_site_folder` | 1 | `write-route` |
| `service_helper` (three origins) | 1 | `write-route` |
| `target_mtime` | 4 | `read-routes` |
| `heal_script_line` | 1 | `read-routes` |
| `helper_reads_only_the_tail` | 3 | `read-routes` |
| `end_review` | 6 | `review-routes` |
| `run_refusal_real_route` | 1 | `review-routes` |
| `wake_feed` | 3 | `wake-lines` |
| `agent_liveness` | 5 | `agent-answer` |
| `held_release_clock` | 1 | `agent-answer` |
| `session_names` | 1 | `agent-answer` |
| `sites_lahe_names` | 1 | `cli-routes` |

Helpers that only the moved cases used were removed with them.

## Line counts

| Module | Lines |
| --- | --- |
| `route-match.ts` | 60 |
| `route-types.ts` | 81 |
| `request-bodies.ts` | 136 |
| `wake-lines.ts` | 104 |
| `agent-answer.ts` | 99 |
| `review-routes.ts` | 90 |
| `read-routes.ts` | 86 |
| `write-route.ts` | 69 |
| `cli-routes.ts` | 73 |
| `library-routes.ts` | 57 |
| `routes.ts` | 69 |
| `service/routes.js` | 7, from 1,125 |

## Not run

- The full browser suite, Firefox and WebKit.
- `npm run gate` as one command, `check:layer` and `check:menubar`.
- macOS and Windows.
- A disk that was really full, and a disk that ignores case.
- Section 8's comparisons of parts 1 and 2: theirs.

## Follow-ups

- Owe the end line too (departure 8).
- Board rows for findings 2, 3 and 4.
- `docs/BULLETIN.md`: `LAHE-wake-line-lost-on-full-disk` is settled, and `LAHE-page-sets-target-path` if D20 is a yes.

## To delete at cleanup

- `test/unit/review_adopt.test.js`: an empty stub, its cases moved.
- `test/unit/heal_script_line.test.js`: the same.
- `.tsbuild/` and `test-results/` in the checkout (gitignored).
- In the build machine's scratch folder: the copy of the old tree, two planted trees, the comparison, count and mutation scripts and their logs. The machine is thrown away.
