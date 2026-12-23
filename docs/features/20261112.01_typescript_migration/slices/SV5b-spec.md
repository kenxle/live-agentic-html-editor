---
read-when: Building or reviewing slice SV5b of the TypeScript migration.
---

# SV5b spec: the server's reviews and routes, rebuilt under `src/server/`

Written against `c2beb8b6` (SV3, SV4a and SV5a merged). SV4b and SV4c were being built then. A name of theirs is marked **[SV4b]** or **[SV4c]**. Check each against the merged file before you use it.

SV5b converts three server files. `reviews.js` keeps every review and says which window holds it. `routes.js` answers the page, the commands and the Library. `catalog_sites.js` says which address a Library row opens.

Most behavior stays. Running today's code turned up these faults. They matter most:

- **A full disk and a second window end the whole server.** Every log line can throw, and the last handler for errors writes one too. Shown on a disk that was really full: the server exited with code 1 (D5).
- **One failed read at the start can erase what a review knows.** A `meta.json` that could not be opened for a moment, for lack of file handles, is taken for damaged and written new. The review's pages, source and `--only` are gone for good (D9).
- **A change the disk refused is believed.** `lahe review retire` on a full disk fails, says "retired" when it is run again, and after a restart the review is back (D8).
- **"Open in another window", with one window open.** When the server stood still for 31 seconds, or its restart took that long, a second window gets the review and the first is refused (D1, D2).
- **A comment stored while the wake feed could not be written wakes nobody,** and the page never sends it again (D15).
- **33 of 64 checks that were broken on purpose failed no test** in the 36 unit files that cover these three. Each gets a test (section 5).

**Cut it in three, one after the other:** SV5b1, the windows, `service.json` and the Library's addresses; SV5b2, the reviews; SV5b3, the routes. Section 11 has the cut.

## 1. Scope

### Old files

| File | Lines | Comment | Blank | Code | Part |
| --- | --- | --- | --- | --- | --- |
| `reviews.js`: the holders, `windows.json`, `service.json` | about 700 | | | | 1 |
| `catalog_sites.js` | 338 | 124 | 28 | 186 | 1 |
| `reviews.js`: the rest | about 1,160 | | | | 2 |
| `routes.js` | 1,123 | 378 | 64 | 681 | 3 |
| **All three** | **3,322** | **1,223** | **194** | **1,905** | |

`reviews.js` is 1,861 lines: 721 of comment, 102 blank, 1,038 of code.

### New modules

All under `src/server/`. Each stays under 400 lines.

| Module | From | Its one job |
| --- | --- | --- |
| **SV5b1** | | |
| `store/window-table.ts` | `reviews.js` | `windows.json`, and what a command reads from it |
| `store/window-holders.ts` | `reviews.js` | which window holds a review |
| `system/stall-clock.ts` | new | noticing that the server itself stood still |
| `store/ready-file.ts` | `reviews.js` | `service.json` |
| `library/site-plan.ts` | `catalog_sites.js` | where a document would be served from, and whether anything vouches for it |
| `library/sites.ts` | `catalog_sites.js` | a row's address, and what Open names and stamps |
| **SV5b2** | | |
| `store/review-record.ts` | `reviews.js` | what the server holds of a `meta.json` |
| `store/review-reading.ts` | `reviews.js` | one review off the disk, or out of its log |
| `store/review-shelf.ts` | `reviews.js` | the reviews this process holds, and the one way a change is written |
| `store/review-changes.ts` | `reviews.js` | making, adopting, narrowing, stamping, retiring and ending a review |
| `sites/page-times.ts` | `reviews.js` | the time a page's reload check compares |
| `store/reviews.ts` | `reviews.js` | puts them together: what `index.js` and `lahe add` call |
| **SV5b3** | | |
| `http/route-match.ts` | `routes.js` | a method and a path to a route |
| `http/route-types.ts` | `routes.js` | a request, an answer, and what handlers are given |
| `http/request-bodies.ts` | `routes.js` | each body, parsed |
| `http/wake-lines.ts` | `routes.js` | the lines that wake an agent |
| `http/agent-answer.ts` | `routes.js` | what is waiting, and whether an agent is there |
| `http/review-routes.ts` | `routes.js` | health, the library, posts, claims, goodbyes, ending |
| `http/read-routes.ts` | `routes.js` | `review.read`, `records.read`, `replies.poll` |
| `http/write-route.ts` | `routes.js` | `review.write` |
| `http/cli-routes.ts` | `routes.js` | `site.bind`, `review.retire` |
| `http/library-routes.ts` | `routes.js` | the Library's and the menu bar's |
| `http/routes.ts` | `routes.js` | a name to its handler |

Six, six and eleven. No arrow points back:

```text
window-table                -> state-dir
window-holders              -> window-table
review-record               -> review-files (types)
review-reading              -> review-record
ready-file                  -> review-record (types)
review-shelf                -> review-reading, ready-file, review-files
review-changes              -> review-shelf, moved-page, gone-worktree
page-times                  -> review-record, heal, page-files, page-render [SV4b], rebuild [SV4b]
reviews                     -> all of the above
site-plan                   -> sites, site-index, markdown-source
library/sites               -> site-plan, gone-worktree, file-review
route-types                 -> reviews, sites, requests, agent-sessions (types)
the handlers                -> route-types, request-bodies, projection [SV4c]
routes                      -> the handlers
```

In part 1 `ready-file.ts` takes a small type of its own for the fields it writes. Part 2 points it at `Review`.

### Edits outside the new modules

| File | Edit | Part |
| --- | --- | --- |
| `src/server/store/event-log.ts:203, 392` | `helperLog` never throws; it answers `""` when the line could not be written (D5) | 1 |
| `src/service/index.js:516` | `reviews.loadSessions()` moves to just before `door.open()` (1312), so the 30 seconds start when requests do (D2) | 1 |
| `src/service/index.js`, after `door.open()` | `createStallClock({ onStall: (late) => reviews.stalled(late) }).start()` (D1) | 1 |
| `src/service/index.js:1391`, `close` | Stop the stall clock. `reviews.stop()` writes what is waiting (D4, D7) | 1 |
| `src/service/reviews.js` | Loses what part 1 takes, and calls it | 1 |
| `src/cli/commands/status.js:311` | `pages.tools.urlPathOf(plan, found)` (D24) | 1 |
| `src/cli/commands/add.js:1155` | `if (reuseId) reviews.load(reuseId);` in place of `reviews.loadFromDisk()` (D14) | 2 |
| `src/server/store/review-fold.ts:21, 144, 182, 221` | A close mark counts only when it is a number (D22) | 2 |
| `src/server/store/event-log.ts:177-198, 330-342` | Every rejection has a code (D17) | 3 |
| `src/contract/failures.ts`, `error-body.ts` | The row `PROTO_SERVER_ERROR`, status 500 (D17) | 3 |
| `src/contract/routes.ts` | `HEALTH_FIELD.REVIEW_RETIRED = "review_retired"` (D16); `refuse_browser: true` on `review.write` (D20) | 3 |
| `src/server/http/auth.ts:116-127` | The check of D20, after all the others | 3 |
| `src/service/index.js:382, 946-951, 953-963, 1008-1012, 1186-1191` | The code of a 500, no path in it, and `review_retired` (D16 to D18) | 3 |
| `src/shared/manifest.js` | Three entries move from `NON_BUNDLE_FILES` to `FORWARDERS`, owner `TypeScript SV5b` | each |

`HEALTH_FIELD` and the failure rows are in the browser's bundle. The orchestrator rebuilds `dist/` after part 3.

### Forwarders

```js
// src/service/catalog_sites.js, part 1
module.exports = Object.assign({}, require("../server/library/sites.ts"), { PAGE_EXTENSIONS: require("../server/library/site-plan.ts").PAGE_EXTENSIONS });
// src/service/reviews.js, part 2
module.exports = Object.assign({}, require("../server/store/reviews.ts"), require("../server/store/window-table.ts"));
// src/service/routes.js, part 3
module.exports = Object.assign({}, require("../server/http/routes.ts"), require("../server/http/route-match.ts"));
```

`reviews.ts` hands on `HEARTBEAT_SECONDS`, `QUIET_HEARTBEAT_SECONDS`, `RESCAN_INTERVAL_MS`, `mintToken` and `mintReviewId`: `ask_helper.js` and tests read them through the old path. Each part adds `server_forwarders_sv5b1.test.js`, `_sv5b2` or `_sv5b3`, a copy of `server_forwarders_sv5a.test.js` with its list. The first one lists `PAGE_EXTENSIONS` by itself.

**Dropped, because nothing outside the old file uses it:** `TOKEN_BYTES` and `RESCAN_TRACKED_MAX` on the module; the seven constants on the object `createReviews` answers; `saveSessions` on it (now `stop`); the `missingDependency` error and every `typeof deps.x === "function"` test in `routes.js`, `wake.appendReviewEnded` among them; the second reading of the whole log in `review.read`, `records.read` and `review.end`, which ran only for a test's smaller object; the write of `service.json` after a retirement, which changed no byte but the file's time.

## 2. Behavior

**New** marks a difference; the D number is in section 9. "Held" means in this process's memory. Everything else is today's behavior.

### Which window holds a review (`window-holders.ts`)

- **W1.** One window holds a review. A claim is answered by the first line that fits:

  | # | When | Answer | Table |
  | --- | --- | --- | --- |
  | 1 | The claim's secret is the holder's | Granted, the same secret, `took_over: false`. It is seen now, its `quiet` and window id are the claim's, and the grant is proven | saved (W12) |
  | 2 | The holder is unproven and not gone, and the claim has its page tag (`claim_nonce`) | Granted, the same secret. "Last seen" does not move | not written |
  | 3 | Nobody holds it, and the secret is the one given back in the last 60 s | Granted, that same secret, proven | written |
  | 4 | The holder is not gone, and the claim is no takeover | **Refused** | not written |
  | 5 | Anything else: nobody, a holder that is gone, or `takeover: true` | Granted with a new secret, unproven, with the claim's tag. `took_over` is true if somebody held it | written |

- **W2.** The secret alone proves the holder. The window id proves nothing, and is never told to anyone else.
- **W3.** A page tag counts only while the grant is unproven, and only up to 128 characters. The first claim with the secret forgets it.
- **W4. Gone.** A holder is gone when it has been silent longer than its window: 30 s, or 390 s when its last claim said `quiet`. Exactly 30 s is not gone.
- **W5. The server's own standstill does not count as silence.** Time in which the server stood still is taken off. For 30 s after a standstill, or after a start, no holder is taken for gone. A holder silent for more than 390 s of working time is gone whatever happened. **New (D1).**
- **W6. A standstill** is a timer of 5 s that fires 2 s or more late. It fires before any request that waited is answered: each request waits one more turn at the door. *Ran:* five requests that came during a 3 s block were all handled after the late tick.
- **W7. A refusal** has `granted`, `since`, the two beat times, `reason`, `deposed`, `took_over: false` and, from part 3, `code`. It never has the holder's window id or secret. The two sentences stay as they are.
- **W8.** `deposed` is true only for the secret of a holder that a person took the review from with Review here. A holder that went silent was deposed by nobody.
- **W9. A goodbye** needs the holder's secret. Then nobody holds the review. Any other goodbye changes nothing and answers `released: false`.
- **W10.** The secret given back is remembered for 60 s. **New (D3)**, today 5 s. Granting someone else, or ending the review, forgets it.
- **W11.** Ending a review removes its holder and the secret given back.
- **W12. `windows.json`** is written at once when a holder comes, goes, is proven, changes `quiet` or comes back from being gone. A plain beat is on disk within 5 s, and all beats of those 5 s are one write. **New (D4).** Today each beat of each page writes every holder.
- **W13.** A holder silent for a day leaves the table at the next write. **New (D4).** Today it stays until the server stops.
- **W14.** A table that cannot be written is one log line, and the claim is answered.
- **W15. A start** reads the table once, after everything else and just before requests are let in. A holder that was not gone when the table was last written is kept with its secret, and has 30 s from the start. **New (D2).** With more than 390 s between the last write and the start, nobody is kept. A missing or damaged table is an empty one.
- **W16.** `open()` is every review whose holder is not gone. `live(ms)` and `readLiveHolders` measure from when the page last spoke, with no allowance: they answer "is somebody here now".

### `service.json` (`ready-file.ts`)

- **R1.** It holds the port, the process, the start time, the versions, `pages`, `always_on`, `install`, and each review's token, origins and session. Keys and bytes as today, owner-only, beside and renamed.
- **R2.** It is written first when the server is ready, never before.
- **R3.** When this server comes to hold a review it did not hold, the file is written before the request is answered. `lahe add` reads it to decide whether it may write that review's log itself, so a late file would give one log two writers.
- **R4.** A change of origins or of the session is written within a second, and changes in that second are one write. **New (D7).** An old list of origins only makes `lahe add` ask again, which is safe.
- **R5.** A file that cannot be written is a log line. The request it belonged to goes on. **New (D7).**

### The Library's addresses (`site-plan.ts`, `library/sites.ts`)

- **L1.** The site a document would have, by the first that fits: a notes page: that file by itself. A Markdown source: its folder. A folder review: the folder, opened at the page `landing` names. A page file: its folder. Else none. Paths are real paths.
- **L2.** A landing page outside the folder gives no plan. A file that is no `.html`, `.htm`, `.md` or `.markdown` gives none.
- **L3. Vouched for.** A plan stands only if something a page cannot write served its root before: a notes site of that file; a folder site that holds the root; the CLI's own drawing of this Markdown for this session; or an old page server's record of the root or a folder above it. (security)
- **L4.** Asking names no site and writes nothing. Only `bindPlan` names one.
- **L5.** A file reviewed on its own lives at its path under the deepest folder site above it. A folder review keeps its own site.
- **L5a.** `urlPathOf` always takes the site that was found, or `null`. **New (D24).** *Ran:* `lahe status` leaves it out, and prints `http://docs…/a.html` for a page the Library opens at `http://docs…/guide/a.html`.
- **L6.** A document whose worktree is gone is planned at its main copy, only inside the matching folder of the main checkout, and only for a page file. (security)
- **L7.** `addressOf` is `null` until the pages port is bound.
- **L8.** `stamp` marks a review as served and drops its old loopback ports. `recordMoved` records the main copy: a Markdown file as a source, any other as a page.
- **L9.** `holderOf` is `holderOfFile` of SV4a. An error in it reads as "no holder". That can be false (section 10), and is SV6's to change with its caller.

### What the server holds of a review (`review-record.ts`, `review-reading.ts`, `review-shelf.ts`)

- **V1.** A held review is frozen. A change makes a new one. So what SV4a works out from a record is kept with it.
- **V2.** Missing fields read as today: no origins, no paths, session `legacy`, not `--only`, no notes.
- **V3. Reading one review** has five outcomes:

  | On disk | Outcome | At the start | When a request asks |
  | --- | --- | --- | --- |
  | A `meta.json` with a token | read | held | held; one log line; `service.json` (R3) |
  | No `meta.json`, and no log | none | nothing is said: the folder is being made. **New (D10)** | unknown |
  | `meta.json` is there and cannot be read: any error but "no such file" | unreadable | not held, one loud line, **nothing is written. New (D9)** | looked at again, at most every 3 s |
  | `meta.json` was read and is no JSON, or has no token | damaged | V4 | unknown; one log line |
  | No `meta.json`, but a log written to in the last minute | none, as above | nothing is said | unknown |
  | No `meta.json`, but an older log with events | missing | V4 | unknown |

  The minute is there because of C1: a command writes the log first, and a server that starts in between must not write that review's `meta.json` beside it.
- **V4. Made again from the log.** Token, session, origins in order, the notes mark (**new, D12**) and the time come from the log. The damaged bytes are kept beside it as `meta.json.damaged` first (**new, D9**). Then `meta.json` is written. The log cannot give the pages, the source, `--only` or a retirement: the loud line says so. Such a review answers on no page until a command records one. With no token in the log it is not held, and the loud line is today's.
- **V5. Never on a request.** Only a start, and `load(id)` in a command, makes a review again from its log. An unproven request cannot cause it. (security)
- **V6. Asked about a review it does not hold,** the server looks on disk once in 3 s for each id, and remembers 64 ids. The id must be safe, no link may be on the way, and the folder must be owner-only. (security)
- **V7. A start** reads each `meta.json` once, 50 reviews at a time, and answers `health` in between. All of it is read before any other request is let in. Nothing may wait: every answer depends on it. No event log is read, except to make a review again.
- **V8.** A folder whose name is no safe id is passed over with a log line.

### Changing a review (`review-changes.ts`)

- **C1. One order for every change: the log, then `meta.json`, then memory, then `service.json`.** **New (D8).** Today memory comes first, and `meta.json` before the log.
- **C2.** When the log or `meta.json` cannot be written, nothing is held, the request fails, and the same request does the whole of it again. A second copy of an event about origins or a session changes nothing when read back.
- **C3. One request is one write** of `meta.json`, one append and one `service.json`, whatever it changes. **New (D13).** The events and their order stay.
- **C4. Made.** `create` takes an id or makes one (`r` and 12 hex characters), makes a token of 64 hex characters, and appends `review.created`, then one `origin.registered` for each origin. For an id that is held it returns that review, with new origins and paths added.
- **C5.** `create` refuses an id whose folder holds a `meta.json` or a log this process could not read. **New (D11).** Today it makes a new token over the old, and the open page is locked out.
- **C6.** `create` for a review of another session throws, with today's words. With `adopt: true` a `legacy` review is adopted first.
- **C7. Adopted.** Only from `legacy`, only into a safe session id, once. Any other owner stands.
- **C8. Origins** are a set. One already there is nothing to do. Only a loopback `http` origin with a port can be removed.
- **C9. Paths.** A page is added to `target_paths` and becomes `target_path`. A source is added to `source_paths`. `source_path` stays the first, unless that file is gone and the new one is its main copy (B31 of SV4) or its pair (B34).
- **C10.** `settleFirstSource` does C9's last rule again once the new file has an address.
- **C11.** `isolate` sets `--only`. Nothing here unsets it. The notes mark is set only when the review is made.
- **C12. Served.** `stampServedByHelper` sets `served_at` and removes the old loopback ports, in one change.
- **C13. Ended.** One `review.archived` event, then W11. The review goes on taking events. Ending it twice makes two events.
- **C14. Retired.** First C13, then `retired_at`. A review retired already is answered as it is. A stop between the two leaves it ended and not retired; the command run again retires it.
- **C15.** No log line and no error holds a token. (security)

**A review's life**

| | Who | What proves it | Undone by |
| --- | --- | --- | --- |
| Made | `lahe`, on disk, before the server is asked | the state folder is the owner's | nothing |
| Found again | `lahe review` (SV4a's B45); the server, by id | | |
| Its page moved | `site.bind`, the Library's Open | C9 | |
| Given to a session | adoption, from `legacy` only | a pick-up waiting for that session | nothing |
| Taken over | `lahe session takeover`: the session changes hands, the review's owner does not | | |
| Ended | the reviewer, or a retirement | the token | nothing: see section 13, question 4 |
| Retired | the owning session | the CLI secret | nothing. The file gets a new review |

### The time a page compares (`page-times.ts`)

- **T1.** A page on a site: its saved copy is drawn if its source changed, then the answer is `pageTime` of its file **[SV4b]**. No line is written into the file.
- **T2.** A linked page (`/.lahe-source/`): `pageTime` of the file SV4a's `linkedFileForPage` names, else `null`.
- **T3.** Any other page: the saved copy is drawn, then each recorded page is looked at, and a script line a build dropped is put back (`heal.ts`). The answer is the asking page's own time. With several pages and no page that fits exactly one, it is `null`.
- **T4.** In a recorded folder the page's own file is looked at. It must be strictly inside the folder, and is never written. (security)
- **T5.** T3's answer is kept 500 ms for the same page and list.
- **T6.** An error in drawing is a log line and never fails the poll.
- **T7.** `isBehind` maps the page the same way and asks **[SV4b]** `isBehind`.

### Every route, and the order of its checks

`index.js` does steps 1 to 6 and stays JavaScript until SV7. A page's request goes through:

| # | Check | Refused with |
| --- | --- | --- |
| 1 | The Host is this computer's | 400 `PROTO_BAD_HOST` |
| 2 | The route exists | 404 `PROTO_BAD_REQUEST` |
| 3 | The body is at most 8,388,608 bytes | the connection is cut, no answer |
| 4 | `x-lahe-client` is `layer` or `cli` | 400 `PROTO_MISSING_CUSTOM_HEADER` |
| 5 | A post is JSON by its type | 415 `PROTO_UNSUPPORTED_MEDIA_TYPE` |
| 6 | The review is known (V6) | 404 `PROTO_UNKNOWN_REVIEW` |
| 7 | The token is the review's | 401 `PROTO_UNAUTHORIZED` |
| 8 | The origin is one of the review's, or a site the review answers on | 403 `PROTO_FORBIDDEN_ORIGIN` |
| 9 | `review.write` only: no `Sec-Fetch-Site` header. **New (D20)** | 403 `PROTO_CROSS_SITE` |

The review's id is read from the address first, then from the body. Handlers use only the id that was checked. A body that is not JSON is `null`, and is refused after the checks, so a stranger learns nothing from it. A refusal of 1 to 9 carries no header that lets a page read it: that is the rule of D11 of the architecture, and it stays.

**Then each handler, in this order:**

| Route | Checks after that, in order | Answer |
| --- | --- | --- |
| `health` | none; only step 1 applies | `ok`, versions, `started_at`, `catalog_seen_at`; and H1 |
| `library.get` | none | the script |
| `events.append` | retired: 410 `PROTO_REVIEW_RETIRED`. `events` is no list: 400 | E1 to E6 |
| `review.write` | **retired: 410, new (D19)**. An origin that may not be registered: 400, names it. Over 16 origins: 400. `adopt_session` without a waiting pick-up of this review for that session, or a review with an owner: 409 | M1 |
| `review.read`, `records.read`, `replies.poll` | none | P1 to P6 |
| `window.claim` | no `window_id`: 400 | 200, or 409 with W7 |
| `window.release` | none | 200, `released` true or false |
| `review.end` | none | `ended_at`, `outstanding_kept`, `woke` |
| `site.bind` | review id, absolute `root`, `mode`, `entry` with no hidden part: 400. Unknown review: 404. `root` not there, or refused by the registry: 400 | name, origin, url, root, ending |
| `review.retire` | review id, session id: 400. Unknown: 404. Another session's: 403 `PROTO_NOT_OWNER` | `review`, `retired_at` |
| `catalog.*` | those of `catalog_actions.js`. An unknown asset: 404 | its answer |
| `summary.read`, `summary.open` | version: 409 `SUMMARY_VERSION`; then the review id: 400 | the summary; an address or `null` |

`site.bind` and `review.retire` need the CLI secret, `summary.*` a signed proof, `catalog.*` the Library's token, all checked by SV3's modules before the handler.

- **H1.** A page that names its review is told `address_known`. When that review is retired, and the page's address would be good but for that, it is also told `review_retired: true`. **New (D16).** Another website still learns nothing: the answer for a real review and an invented one is the same to it.

### A post (`review-routes.ts`, `wake-lines.ts`)

- **E1.** An event is stored when its line is in `events.jsonl`. All new events of a post are one write, in the order they came.
- **E2.** The answer names every event once. `accepted`: on disk, now or before. `stored`: now. `duplicates`: before. `rejected`: never, with `code` and `reason`. `seq` is the log's last number. The status is 200 even when every event was rejected.
- **E3. Codes of a rejection.** `CHOICE_REFUSED` and the run's codes are today's. **New (D17):** `EVENT_NOT_AN_OBJECT`, `EVENT_ID_MISSING`, `EVENT_TYPE_UNKNOWN`, `READ_MARK_REFUSED`. An event without an id has none to name.
- **E4. When the write fails** the answer is 500 and no event is claimed as stored. Whole lines that did land are found at the next post and come back as duplicates. A half line is ended there and never counts.
- **E5.** Then the review is folded and `review.json` written, then the wake lines. An agent that wakes reads `review.json`, so the order stays. A fold that fails does not fail the post (B131 **[SV4c]**).
- **E6. Limits.** No limit on the number of events: tabs with an older script send their whole queue. The body's limit is step 3. The page sends at most 200 events and 1 MiB, and one event of up to 8,000,000 bytes, which leaves 388,608 bytes for the rest. *Ran:* one of about 8,000,000 is stored, and a body over the limit is cut off. Over the limit the page sees a cut connection; SV7 should answer 413.
- **K1.** `item.ready` and `item.reopened` add one line to the feed of the owning session. `legacy` has no feed.
- **K2.** An event stored now adds its line. An event stored **before** adds one only when `awaitsAnswer` **[SV4c]** says that the item still waits at that revision. The feed refuses a second line for the same item and revision. **New (D15).**
- **K3.** A line that could not be written is owed. It is tried again, before any other, at the next post, poll or read of a review of that session. **New (D15).** The page was told "accepted" and never sends the event again. What is owed is in memory: after a restart `lahe monitor` still finds the work.
- **K4.** Ending a review adds one line, once in the feed's life. A feed that cannot be written fails neither the post nor the end.

### The other handlers

- **M1. `review.write`** does, in one change: adoption, origins, paths, `--only`, the source hint as one `page.visited` event. It answers `origins`, `recorded_source`, `recorded_paths`, `only_recorded_pages`, `adopted_into`, `notes` and `seq`, as today. Asked twice, it ends in the same state, with one more `page.visited`.
- **M2.** The sentence for too many origins names the first origin that does not fit. **New (D23).** Today it names the last one in the list, which may be one the review has.
- **M3. `site.bind`** takes the root's real path, names or finds the site, records `linked` files that are absolute, then stamps the review (C12) and settles its first source, unless `stamp` is `false`.
- **P1. `review.read`** puts the review on the reply timer, unless `once=1`, and folds it. While an answer waits for a drawing it waits up to 500 ms, once. The body is `review.json` with `seq`, `page_last_seen_at`, `last_heal_at`, `draft_count` and `replies_waiting`.
- **P2. `records.read`** answers SV4a's `pageRecords`.
- **P3. `replies.poll`** answers reply events after `since` (not a number: 0), `seq`, `target_mtime`, `stamp_carriable` and `agent_liveness`. While the page's own drawing is behind it waits up to 500 ms, once.
- **P4.** An answer an agent just gave marks its session as active.
- **P5.** What waits is counted once for each `seq` of a log. The oldest is dated from when it last became work, and an item held open by the page check from its reply.
- **P6.** A review with no session never says that no agent is listening.
- **P7. `review.end`** finds the owner before it ends the review, and counts ready items from the kept fold. **New (D21)**, a cost only.
- **P8.** Only an authenticated list marks the Library as seen. `summary.open` never hands anything to an agent.

### When something inside fails

- **F1.** A handler that throws is a 500 with `PROTO_SERVER_ERROR`, and the checked origin may read it. **New (D17):** today the code is `PROTO_BAD_REQUEST` and the sentence "The request was malformed."
- **F2.** Its `detail` says "Lahe's log has the reason." The reason goes to the log. **New (D18).** *Ran:* today a page gets the state folder's path.
- **F3.** An error outside a handler is answered so that a page can read it when the preflight would let that origin ask. **New (D17).**
- **F4.** A log line that cannot be written is dropped. **New (D5).**

### What is written, and a stop half way

| Act | Writes, in order | Stopped, or refused, half way |
| --- | --- | --- |
| Making a review | log; `meta.json`; its id in `meta-writes.log` (from a command) | Log only: the next start makes it whole (V4). The command failed and a second run makes another review |
| Origins, adoption | log; `meta.json`; `service.json` | Log only: asked again, it is all done again. `service.json` missing: the next write has it |
| Paths, `--only`, stamp | `meta.json` | Not done; asked again |
| Retiring | log; `windows.json`; `meta.json` | Ended, not retired; asked again |
| A claim | `windows.json` | The old table: the page's secret is unknown to the next server, and the page is granted a new one |
| A post | log; `review.json`; the feed | E4; the next look writes `review.json`; K2, K3 |

Full disk: each of these is refused or logged, and the server lives.

## 3. Callers

Every use of every export in `src` and `scripts`, found by script and read. All go through the forwarders. **Edit** marks a call that changes.

| Caller | Call | Arguments |
| --- | --- | --- |
| **Reviews** | | |
| `index.js:273` | `createReviews({ dir, log })` | no `now`: the real clock |
| `index.js:503` | `reviews.loading(50)`, stepped with `next()` | |
| `index.js:516` | `loadSessions()` | **Edit:** moves (section 1) |
| `index.js:534, 538` | `get(reviewId)`, handed to `reviewAnswersOnSite` | the id from the request, unchecked: any text or `null`. So `get` takes `unknown` |
| `index.js:567` | the object itself, to `createAuth`: `ensureKnown(id)`, `configOf(id)` | the same |
| `index.js:594` | `create({ id, origins, agent_session_id: sessionId \|\| undefined })` | tests and the harness only |
| `index.js:600, 602` | `list()`, `registerOrigin(id, origin)` for each origin and review | the same |
| `index.js:787` | `originHeld(origin)` | the preflight's origin |
| `index.js:925` | `touch(id, header)` | the client header |
| `index.js:1217, 1306` | `writeReadyFile({ port, started_at, pages, always_on, install })` | `install` may be `null` |
| `self-stop.ts:178` | `openWindowReviews()` | reads the length |
| `summary.js:283` | `openWindowReviews()`, `holderOf(id)` | reads `quiet` |
| `projection.js:656` | `lastSeenAt(id)`, `get(id).agent_session_id` | `OpenReviews` of SV4c **[SV4c]** |
| `add.js:1154-1166` | `createReviews`, `loadFromDisk()`, `create(spec)` | `spec.id` only for a reused review; `target_path`, `source_path` may be `null`; `adopt` a boolean. **Edit:** `load(reuseId)` |
| `ask_helper.js:39` | `RESCAN_INTERVAL_MS` | |
| `serve.js:149`, `session.js:201, 273` | `readLiveHolders(dir, LIVE_WINDOW_MS, now?)`, `liveReviewerSentence(holders, { forced: true }?)` | `now` may be `undefined` |
| `scripts/measure_idle_requests.js:177-298` | `create`, `claimWindow`, `releaseWindow(id, body)`, `holderOf` | |
| `scripts/measure_moved_lookup.js:130, 151` | `helper.reviews.create(…)` | |
| **Routes** | | |
| `index.js:339, 708, 810, 1098` | `isCatalogPath(req.url)` | the raw address |
| `index.js:359-361, 802, 845, 852, 860, 866` | `matchSummaryRoute`, `matchSiteRoute`, `matchCatalogRoute`, `matchRoute`, `isSummaryPath` | `req.method`; the parsed path, or the raw address for the Library |
| `index.js:932, 1007, 1134, 1182` | `handlerFor(name)(request, deps)` | the site and Library calls pass no `review`, `origin` or `query`: they are `undefined`, not `null`. The four calls build the whole `RouteRequest` from part 3 on. **Edit** |
| **Library sites** | | |
| `index.js:623` | `createCatalogSites({ dir, sites, reviews, port, log })` | |
| `status.js:326` | the same with `reviews: {}` and no `log` | **Edit:** `reviews: null` |
| `catalog_actions.js:110`, `catalog_reader.js:149` | `readOnly(dir)` | when nothing was handed in |
| `catalog_reader.js:1122` | `planOf({ sourcePath, servedPath, notes, sessionId, records, landing })` | paths may be `null`; `records` are read off the disk |
| `status.js:296` | the same, `records: []` | in a `try` |
| `catalog_reader.js:1131-1174, 1374` | `siteFor`, `urlPathOf(plan, found)`, `addressOf`, `movedPlanOf(docPath)`, `worktreeSiteFor(docPath)`, `answersFrom()` | `found` may be `null` |
| `status.js:310` | `siteFor(plan)`, `urlPathOf(plan)`, `addressOf` | **Edit:** `urlPathOf(plan, found)` (D24) |
| `catalog_actions.js:208-308` | `bindPlan`, `holderOf`, `stamp(id, nowMs)`, `recordMoved(id, d.site)`, `pathUnder(bound, file)`, `addressOf` | `d.site` is the reader's row, which has more fields than a plan |

`claimWindow` and `releaseWindow` keep their names on `createReviews`'s object. So do `liveHolders` and `holderOf`: 12 files under `test/` and `scripts/` call them.

**Who else reads the files.** `service.json`'s `reviews`: `add.js` 570 and 1237 (does the server hold it, with which token and origins) and `status.js` 1231, 1236 and 1300 (a hint, and tokens). `windows.json`: `readLiveHolders` only.

## 4. Module design

SV1's to SV4's rules hold. `fs` and `crypto` are default imports, called through the object. What comes off the disk or the wire is `unknown` until parsed. Stored and sent keys keep their snake_case.

The signatures below were compiled together under the repo's strict settings, with a file of calls that uses the arguments of section 3, and with SV4b's and SV4c's names as stubs copied from `SV4-spec.md`. The first three modules were written whole. They pass ESLint, and today's unit tests pass on them but for the edits of section 7.

Three choices carry the design:

- **`commit(change)` is the only way a review is written.** C1's order is in one function, so no change can get it wrong.
- **`FoundReview` tells "not there" from "cannot be read" from "damaged".** Today all three lead to the same rewrite.
- **`RouteDeps` has no optional field.** A test that calls a handler builds it with a helper, `test/helpers/route_deps.js`.

### SV5b1

#### `src/server/store/window-table.ts`

```ts
export const STALE_AFTER_MS: number = 30 * 1000;
export const QUIET_STALE_AFTER_MS: number = 390 * 1000;
export const LIVE_WINDOW_MS: number = 120 * 1000;
export interface Holder {
  readonly window_id: string;
  readonly session_secret: string;
  readonly since: string;
  readonly since_ms: number;
  readonly last_seen: number;
  readonly quiet: boolean;
  readonly deposed_secret: string | null;
  readonly unconfirmed: boolean;
  readonly claim_nonce: string | null;
}
export interface HolderTable {
  readonly savedAt: number | null;
  readonly holders: ReadonlyMap<string, Holder>;
}
export interface QuietReview {
  readonly review: string;
  readonly quiet_ms: number;
}
export function readTable(dir: string): HolderTable;
export function writeTable(dir: string, holders: ReadonlyMap<string, Holder>, nowMs: number): void;
export function readLiveHolders(dir: string, withinMs: number = LIVE_WINDOW_MS, nowMs: number = Date.now()): QuietReview[];
export function liveReviewerSentence(holders: readonly QuietReview[], options: { readonly forced?: boolean } = {}): string;
```

#### `src/server/store/window-holders.ts`

```ts
export const HEARTBEAT_SECONDS = 10;
export const QUIET_HEARTBEAT_SECONDS = 300;
export const RELEASE_GRACE_MS: number = 60 * 1000; // 5 * 1000 until D3
export const BEAT_SAVE_MS: number = 5 * 1000;
export const FORGET_AFTER_MS: number = 24 * 60 * 60 * 1000;
export interface ClaimRequest {
  readonly window_id: string;
  readonly session_secret?: string | undefined;
  readonly takeover?: boolean | undefined;
  readonly quiet?: boolean | undefined;
  readonly claim_nonce?: string | undefined;
}
interface ClaimFields {
  readonly since: string;
  readonly heartbeat_seconds: number;
  readonly quiet_heartbeat_seconds: number;
}
export interface Granted extends ClaimFields {
  readonly granted: true;
  readonly reason: null;
  readonly took_over: boolean;
  readonly session_secret: string;
}
export interface Refused extends ClaimFields {
  readonly granted: false;
  readonly reason: string;
  readonly deposed: boolean;
  readonly took_over: false;
}
export type ClaimAnswer = Granted | Refused;
export interface HolderNow {
  readonly window_id: string;
  readonly since: string;
  readonly stale: boolean;
  readonly quiet: boolean;
}
export interface LiveHolder {
  readonly review: string;
  readonly window_id: string;
  readonly since: string;
  readonly quiet_ms: number;
}
export interface WindowHolders {
  claim(reviewId: string, request: ClaimRequest): ClaimAnswer;
  release(reviewId: string, secret: string | undefined): { readonly released: boolean };
  forget(reviewId: string): void;
  holderOf(reviewId: string): HolderNow | null;
  live(withinMs?: number): LiveHolder[];
  open(): string[];
  lastSeen(reviewId: string): number | null;
  restore(): void;
  save(): void;
  stalled(lateMs: number): void;
}
export interface WindowHoldersOptions {
  readonly dir: string;
  readonly log: HelperLog;
  readonly now?: (() => number) | undefined;
}
export function createWindowHolders(options: WindowHoldersOptions): WindowHolders;
```

The heart of it, as it compiled and ran. `stalledMs` grows by each standstill, and by the time between the last write of the table and a start. `stalledBefore` is its value when the holder last spoke.

```ts
function silentFor(one: Held): number {
  return now() - one.holder.last_seen - (stalledMs - one.stalledBefore);
}

function isStale(one: Held): boolean {
  const silent = silentFor(one);
  if (silent <= windowOf(one.holder)) return false;
  return silent > QUIET_STALE_AFTER_MS || now() - forgivenAt > STALE_AFTER_MS;
}

function saveSoon(): void {
  const wait = savedAt + BEAT_SAVE_MS - now();
  if (wait <= 0 || wait > BEAT_SAVE_MS) save();
  else waiting ??= setTimeout(save, wait).unref();
}
```

`save` and `stop` make the state folder. When the folder is gone they must not: the server stops itself because of that, and would put it back.

#### `src/server/system/stall-clock.ts`

```ts
export const STALL_TICK_MS = 5000;
export const STALL_LATE_MS = 2000;
export interface StallClockOptions {
  readonly onStall: (lateMs: number) => void;
  readonly now?: (() => number) | undefined;
}
export interface StallClock {
  start(): void;
  tick(): void;
  stop(): void;
}
export function createStallClock(options: StallClockOptions): StallClock;
```

#### `src/server/store/ready-file.ts`

```ts
import type { HelperLog } from "./helper-log.ts";
import type { Review } from "./review-record.ts";

export const READY_SAVE_MS = 1000;
export interface ReadyDetails {
  readonly port: number;
  readonly started_at?: string | undefined;
  readonly pages?: unknown;
  readonly always_on?: boolean | undefined;
  readonly install?: unknown;
}
export interface ReadyFile {
  port(): number | null;
  write(details: ReadyDetails): void;
  now(): void;
  soon(): void;
  stop(): void;
}
export function createReadyFile(options: {
  readonly dir: string;
  readonly log: HelperLog;
  readonly reviews: () => Iterable<Review>;
}): ReadyFile;
```

#### `src/server/library/site-plan.ts`

```ts
import type { SiteMode } from "../sites/site-entry.ts";
import type { Sites } from "../sites/sites.ts";

export const PAGE_EXTENSIONS: readonly string[] = [".html", ".htm", ".md", ".markdown"];
export interface OldServerRecord {
  readonly root?: unknown;
  readonly logical_root?: unknown;
  readonly mounts?: unknown;
}
export interface Document {
  readonly sourcePath: string | null;
  readonly servedPath: string | null;
  readonly notes: boolean;
  readonly sessionId: string;
  readonly records: readonly OldServerRecord[];
  readonly landing: (folder: string) => string | null;
}
export interface SitePlan {
  readonly mode: SiteMode;
  readonly root: string;
  readonly file: string;
  readonly contained: boolean;
}
export interface MovedPlan extends SitePlan {
  readonly moved: true;
  readonly twin: string;
}
export function within(file: string, root: string): boolean;
export function isPageFile(file: string): boolean;
export function urlPathUnder(root: string, file: string): string;
export function planOf(dir: string, sites: Sites, document: Document): SitePlan | null;
```

#### `src/server/library/sites.ts`

```ts
import type { SiteIndex } from "../sites/site-index.ts";
import type { Sites } from "../sites/sites.ts";
import type { NamedSite } from "../sites/site-entry.ts";
import type { RecordedPath } from "../store/review-changes.ts";
import type { Document, MovedPlan, SitePlan } from "./site-plan.ts";

export interface StampedReviews {
  ensureKnown(id: string): unknown;
  get(id: string): unknown;
  stampServedByHelper(id: string, at: string): unknown;
  recordPaths(id: string, paths: RecordedPath): unknown;
}
export interface PlanBound extends NamedSite {
  readonly created: boolean;
  readonly urlPath: string;
}
export interface LibrarySites {
  answersFrom(): { readonly sites: SiteIndex; readonly port: number | null };
  planOf(document: Document): SitePlan | null;
  movedPlanOf(file: unknown): MovedPlan | null;
  worktreeSiteFor(file: unknown): { readonly name: string; readonly urlPath: string } | null;
  siteFor(plan: SitePlan): NamedSite | null;
  urlPathOf(plan: SitePlan, found: NamedSite | null): string;
  addressOf(name: string, urlPath: string): string | null;
  pathUnder(bound: NamedSite, file: string): string | null;
  holderOf(file: string): string | null;
  bindPlan(plan: SitePlan): PlanBound;
  stamp(reviewId: string, nowMs: number): void;
  recordMoved(reviewId: string, plan: SitePlan | MovedPlan | null): void;
}
export interface LibrarySitesOptions {
  readonly dir: string;
  readonly sites: Sites;
  readonly reviews: StampedReviews | null;
  readonly port: () => number | null;
  readonly log?: ((line: string) => void) | undefined;
}
export function createCatalogSites(options: LibrarySitesOptions): LibrarySites;
export function readOnly(dir: string): LibrarySites;
```

### SV5b2

#### `src/server/store/review-record.ts`

```ts
import type { SafeId } from "../../contract/safe-id.ts";
import type { ReviewMeta } from "./review-files.ts";

export const LEGACY_OWNER = "legacy";
export interface Review extends ReviewMeta {
  readonly id: SafeId;
  readonly token: string;
  readonly origins: readonly string[];
  readonly target_path: string | null;
  readonly target_paths: readonly string[];
  readonly source_path: string | null;
  readonly source_paths?: readonly string[] | undefined;
  readonly agent_session_id: string;
  readonly only_recorded_pages: boolean;
  readonly notes: boolean;
  readonly created_at: string;
  readonly served_at?: string | null | undefined;
  readonly retired_at?: string | undefined;
}
export function mintToken(): string;
export function mintReviewId(): SafeId;
export function reviewOf(id: SafeId, meta: ReviewMeta): Review;
export function targetPathsOf(review: Review): readonly string[];
```

#### `src/server/store/review-reading.ts`

```ts
import type { SafeId } from "../../contract/safe-id.ts";
import type { LoggedEvent } from "../../contract/events.ts";
import type { Review } from "./review-record.ts";

export type FoundReview =
  | { readonly state: "read"; readonly review: Review }
  | { readonly state: "none" }
  | { readonly state: "unreadable"; readonly why: string }
  | { readonly state: "damaged"; readonly why: string };
export function readReview(dir: string, id: SafeId): FoundReview;
export function reviewFromLog(id: SafeId, events: readonly LoggedEvent[]): Review | null;
export function keepDamaged(dir: string, id: SafeId): void;
```

#### `src/server/store/review-shelf.ts`

```ts
import type { SafeId } from "../../contract/safe-id.ts";
import type { WireEvent } from "../../contract/events.ts";
import type { EventLog } from "./event-log.ts";
import type { ReadyFile } from "./ready-file.ts";
import type { Review } from "./review-record.ts";

export const RESCAN_INTERVAL_MS = 3000;
export const RESCAN_TRACKED_MAX = 64;
export interface Change {
  readonly review: Review;
  readonly events: readonly WireEvent[];
  readonly said: readonly string[];
}
export interface ReviewShelf {
  get(id: unknown): Review | null;
  list(): string[];
  all(): Iterable<Review>;
  ensureKnown(id: unknown): Review | null;
  load(id: string): Review | null;
  onDisk(id: SafeId): boolean;
  loading(count: number): Generator<undefined, void>;
  commit(change: Change): Review;
}
export function createReviewShelf(options: {
  readonly dir: string;
  readonly log: EventLog;
  readonly ready: ReadyFile;
  readonly now: () => number;
}): ReviewShelf;
```

#### `src/server/store/review-changes.ts`

```ts
import type { Review } from "./review-record.ts";
import type { ReviewShelf } from "./review-shelf.ts";

export interface NewReview {
  readonly id?: string | undefined;
  readonly origins?: readonly string[] | undefined;
  readonly target_path?: string | null | undefined;
  readonly source_path?: string | null | undefined;
  readonly agent_session_id?: string | undefined;
  readonly only_recorded_pages?: boolean | undefined;
  readonly notes?: boolean | undefined;
  readonly adopt?: boolean | undefined;
}
export interface RecordedPath {
  readonly target_path?: string | null | undefined;
  readonly source_path?: string | null | undefined;
}
export interface ReviewWrite {
  readonly adopt: string | null;
  readonly origins: readonly string[];
  readonly paths: RecordedPath | null;
  readonly only: boolean;
  readonly source: { readonly hint: string; readonly page: string | null } | null;
}
export interface ReviewChanges {
  create(input?: NewReview): Review;
  write(id: string, write: ReviewWrite): Review;
  adopt(id: string, sessionId: string): Review;
  registerOrigin(id: string, origin: string | null | undefined): Review;
  removeOrigin(id: string, origin: string): Review;
  recordPaths(id: string, paths: RecordedPath): Review | null;
  settleFirstSource(id: string): boolean;
  isolate(id: string): boolean;
  stampServed(id: string, at?: string): Review;
  stampServedByHelper(id: string, at?: string): Review;
  retire(id: string, at?: string): Review;
  end(id: string): { readonly ended_at: string };
}
export function createReviewChanges(options: { readonly dir: string; readonly shelf: ReviewShelf; readonly now: () => number }): ReviewChanges;
```

#### `src/server/sites/page-times.ts`

```ts
import type { HelperLog } from "../store/helper-log.ts";
import type { Review } from "../store/review-record.ts";

export interface PageTimes {
  timeFor(review: Review, origin: string | null, pagePath: string | null): string | null;
  isBehind(review: Review, origin: string | null, pagePath: string | null): boolean;
  lastHealAt(reviewId: string): string | null;
}
export function targetForPage(targets: readonly string[], pagePath: string | null): string | null;
export function pageUnderFolder(folder: string, pagePath: string | null): string | null;
export function createPageTimes(options: {
  readonly dir: string;
  readonly log: HelperLog;
  readonly bundle: string;
  readonly now: () => number;
  readonly helperOrigin: () => string;
}): PageTimes;
```

#### `src/server/store/reviews.ts`

```ts
import type { ReviewAuthConfig } from "../../contract/request-checks.ts";
import type { EventLog } from "./event-log.ts";
import type { ReadyDetails } from "./ready-file.ts";
import type { ReviewChanges } from "./review-changes.ts";
import type { Review } from "./review-record.ts";
import type { ClaimAnswer, ClaimRequest, HolderNow, LiveHolder } from "./window-holders.ts";

export interface Reviews extends Omit<ReviewChanges, "end"> {
  loadFromDisk(): void;
  loading(count: number): Generator<undefined, void>;
  load(id: string): Review | null;
  get(id: unknown): Review | null;
  ensureKnown(id: unknown): Review | null;
  list(): string[];
  endReview(id: string): { readonly ended_at: string };
  isNotes(id: string): boolean;
  isRetired(id: string): boolean;
  sourcePath(id: string): string | null;
  configOf(id: unknown): ReviewAuthConfig;
  originHeld(origin: string): boolean;
  touch(id: string, client: unknown): string | null;
  lastSeenAt(id: string): string | null;
  targetMtime(id: string, pagePath: string | null, pageOrigin: string | null): string | null;
  pageIsBehind(id: string, pagePath: string | null, pageOrigin: string | null): boolean;
  lastHealAt(id: string): string | null;
  writeReadyFile(details: ReadyDetails): void;
  loadSessions(): void;
  claimWindow(id: string, request: ClaimRequest): ClaimAnswer;
  releaseWindow(id: string, request: { readonly session_secret?: string | undefined }): { readonly released: boolean };
  holderOf(id: string): HolderNow | null;
  liveHolders(withinMs?: number): LiveHolder[];
  openWindowReviews(): string[];
  stalled(lateMs: number): void;
  stop(): void;
}
export function createReviews(options: { readonly dir: string; readonly log: EventLog; readonly now?: (() => number) | undefined }): Reviews;
```

### SV5b3

#### `src/server/http/route-match.ts`

```ts
import type { CATALOG_ROUTES, ROUTES, SITE_ROUTES, SUMMARY_ROUTES } from "../../contract/routes.ts";

export type LibraryRoute = (typeof CATALOG_ROUTES)[number];
export interface LibraryMatch {
  readonly route: LibraryRoute;
  readonly assetName: string | null;
}
export function matchRoute(method: unknown, pathname: string): (typeof ROUTES)[number] | null;
export function matchSiteRoute(method: unknown, pathname: string): (typeof SITE_ROUTES)[number] | null;
export function matchSummaryRoute(method: unknown, pathname: string): (typeof SUMMARY_ROUTES)[number] | null;
export function matchCatalogRoute(method: unknown, rawPath: unknown): LibraryMatch | null;
export function isSummaryPath(pathname: string): boolean;
export function isCatalogPath(rawPath: unknown): boolean;
```

#### `src/server/http/route-types.ts`

```ts
import type { FailureCode } from "../../contract/failures.ts";
import type { RouteName } from "../../contract/routes.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import type { CatalogState } from "./catalog-check.ts";
import type { SessionStore } from "../sessions/agent-sessions.ts";
import type { RequestQueue } from "../library/requests.ts";
import type { Sites } from "../sites/sites.ts";
import type { EventLog } from "../store/event-log.ts";
import type { Reviews } from "../store/reviews.ts";

export interface RouteRequest {
  readonly routeName: RouteName;
  readonly review: SafeId | null;
  readonly origin: string | null;
  readonly query: Readonly<Record<string, string>>;
  readonly body: unknown;
  readonly requestId: string;
  readonly assetName?: string | null | undefined;
}
export interface ReviewRequest extends RouteRequest {
  readonly review: SafeId;
}
export interface Answered {
  readonly status: number;
  readonly body: unknown;
}
export interface Raw {
  readonly status: number;
  readonly raw: { readonly contentType: string; readonly text: string };
}
export interface LibraryRaw {
  readonly status: number;
  readonly catalogRaw: { readonly contentType: string; readonly bytes: Buffer };
}
export interface Failed {
  readonly status: number;
  readonly error: { readonly code: FailureCode | "SUMMARY_VERSION"; readonly detail: string };
}
export type Outcome = Answered | Raw | LibraryRaw | Failed;
export interface LibraryActions {
  list(nowMs: number): Promise<Outcome>;
  open(body: unknown, nowMs: number): Promise<Outcome>;
  star(body: unknown, nowMs: number): Outcome;
  rename(body: unknown, nowMs: number): Outcome;
  request(body: unknown, nowMs: number): Outcome | Promise<Outcome>;
}
export interface RouteDeps {
  readonly dir: string;
  readonly log: EventLog;
  readonly reviews: Reviews;
  readonly agentSessions: SessionStore;
  readonly library: { readonly source: string };
  readonly catalog: CatalogState;
  readonly catalogActions: LibraryActions;
  readonly catalogQueue: Pick<RequestQueue, "pendingFor">;
  readonly summary: { read(): unknown };
  readonly sites: Sites;
  readonly printedPort: () => number | null;
  readonly now: () => number;
  readonly version: string;
  readonly startedAt: string;
}
export type Handler = (request: RouteRequest, deps: RouteDeps) => Outcome | Promise<Outcome>;
export type ReviewHandler = (request: ReviewRequest, deps: RouteDeps) => Outcome | Promise<Outcome>;
export function badRequest(detail: string): Failed;
```

#### `src/server/http/request-bodies.ts`

```ts
import type { SafeId } from "../../contract/safe-id.ts";
import type { SiteMode } from "../sites/site-entry.ts";
import type { ClaimRequest } from "../store/window-holders.ts";
import type { RecordedPath } from "../store/review-changes.ts";

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly detail: string };
export interface WriteBody {
  readonly origins: readonly string[];
  readonly adoptSession: unknown;
  readonly paths: RecordedPath | null;
  readonly only: boolean;
  readonly source: { readonly hint: string; readonly page: string | null } | null;
  readonly notes: boolean;
}
export interface BindBody {
  readonly review: SafeId;
  readonly root: string;
  readonly mode: SiteMode;
  readonly entry: string | undefined;
  readonly mounts: unknown;
  readonly containing: boolean;
  readonly linked: readonly string[] | null;
  readonly stamp: boolean;
}
export function parseEvents(body: unknown): Parsed<readonly unknown[]>;
export function parseClaim(body: unknown): Parsed<ClaimRequest>;
export function parseRelease(body: unknown): { readonly session_secret: string | undefined };
export function parseReviewWrite(body: unknown): Parsed<WriteBody>;
export function parseRetire(body: unknown): Parsed<{ readonly review: SafeId; readonly session: SafeId }>;
export function parseBind(body: unknown): Parsed<BindBody>;
export function parseSummaryOpen(body: unknown): Parsed<{ readonly review: SafeId }>;
```

#### `src/server/http/wake-lines.ts`

```ts
import type { AppendResult } from "../store/event-log.ts";
import type { ReviewRequest, RouteDeps } from "./route-types.ts";

export function ownerSessionOf(reviewId: string, deps: Pick<RouteDeps, "reviews">): string | null;
export function appendWakeLines(request: ReviewRequest, deps: RouteDeps, events: readonly unknown[], result: AppendResult): number;
export function wakeOnReviewEnd(deps: RouteDeps, reviewId: string, owner: string | null): boolean;
```

#### `src/server/http/agent-answer.ts`

```ts
import type { Liveness } from "../sessions/liveness.ts";
import type { Tick } from "../store/projection.ts";
import type { RouteDeps } from "./route-types.ts";

export interface WaitingWork {
  readonly unanswered: number;
  readonly oldest: string | null;
  readonly oldestItem: string | null;
  readonly lastReplyAt: string | null;
}
export type RailLiveness = Omit<Liveness, "presence">;
export function waitingWork(reviewId: string, deps: RouteDeps): WaitingWork;
export function agentLiveness(reviewId: string, deps: RouteDeps, owner: string | null): RailLiveness;
export function noteReplyActivity(deps: RouteDeps, tick: Tick, owner: string | null): void;
```

#### `src/server/http/review-routes.ts`

```ts
import type { Handler, ReviewHandler } from "./route-types.ts";

export const health: Handler;
export const libraryGet: Handler;
export const eventsAppend: ReviewHandler;
export const windowClaim: ReviewHandler;
export const windowRelease: ReviewHandler;
export const reviewEnd: ReviewHandler;
```

#### `src/server/http/read-routes.ts`

```ts
import type { ReviewHandler } from "./route-types.ts";

export const reviewRead: ReviewHandler;
export const recordsRead: ReviewHandler;
export const repliesPoll: ReviewHandler;
```

#### `src/server/http/write-route.ts`

```ts
import type { ReviewHandler } from "./route-types.ts";

export const reviewWrite: ReviewHandler;
```

#### `src/server/http/cli-routes.ts`

```ts
import type { Handler } from "./route-types.ts";

export const siteBind: Handler;
export const reviewRetire: Handler;
```

#### `src/server/http/library-routes.ts`

```ts
import type { Handler } from "./route-types.ts";

export const catalogPage: Handler;
export const catalogAsset: Handler;
export const catalogList: Handler;
export const catalogOpen: Handler;
export const catalogStar: Handler;
export const catalogRename: Handler;
export const catalogRequest: Handler;
export const summaryRead: Handler;
export const summaryOpen: Handler;
```

#### `src/server/http/routes.ts`

```ts
import type { CatalogRouteName, ReviewRouteName, RouteName, SiteRouteName, SummaryRouteName } from "../../contract/routes.ts";
import type { Handler } from "./route-types.ts";

export const HANDLERS: Readonly<Record<ReviewRouteName, Handler>>;
export const CATALOG_HANDLERS: Readonly<Record<CatalogRouteName, Handler>>;
export const SITE_HANDLERS: Readonly<Record<SiteRouteName, Handler>>;
export const SUMMARY_HANDLERS: Readonly<Record<SummaryRouteName, Handler>>;
export function handlerFor(name: RouteName): Handler;
```

#### Checks on strings that become types

| Today | Becomes |
| --- | --- |
| A holder with fields added one by one over the years | `Holder`, parsed whole when read |
| `reason` text and flags on one answer object | `Granted` or `Refused` |
| `null` for four different ends of a read | `FoundReview` |
| A body tested field by field in the handler | `Parsed<T>` |
| `outcome.error`, `outcome.raw`, `outcome.catalogRaw`, or none | `Outcome`, a union |
| Four checks at load that a route has a handler | `Record<ReviewRouteName, Handler>` and three like it: a missing one does not compile |

`HANDLERS` wraps each `ReviewHandler`, and throws when the review is `null`. Only `health` and `library.get` get none.

## 5. Security

The rules are D11 (every request proves itself), D12 (page text is data) and the path rules of the original architecture. **No check is weakened, moved or merged.** The checks before a handler are SV3's; this slice adds one behind them (D20).

### Who may call, and what proves it

| Routes | Who | Proof |
| --- | --- | --- |
| `health`, `library.get` | any page | none. They hold no review data. `address_known` and `review_retired` need the review's id and its own address |
| `events.append`, `review.read`, `records.read`, `replies.poll`, `window.*`, `review.end` | the page of that review; a command | the review's token and one of its origins |
| `review.write` | `lahe add` only, in all of `src/` | the same, and with D20 no browser |
| `site.bind`, `review.retire` | a command | the CLI secret, and no `Origin` |
| `catalog.*` | the Library's page | its token, exact origin, `Sec-Fetch-Site` |
| `summary.*` | the menu bar app | a signed proof |

**Which path a request may name.** `page_path` is mapped by SV4a's rules, and T4 for a folder. `target_path` and `source_path` in `review.write` are recorded as text and never opened by it. `root` and `linked` in `site.bind` are absolute, and the registry refuses home itself, `/` and the state folder. A review or session id is a path part only after `isSafeId`.

**Whose words reach a file or a command.** The page's records go to `events.jsonl` as data. Its window id goes to `windows.json` and one log line; its page tag to `windows.json`. The log escapes control characters and cuts a line at 4,000 characters. Nothing from a request reaches a command.

**What an answer never has:** a holder's window id or secret, another review's id or token, a draft, the state folder's path (new for a 500, D18). **What a log line never has:** a token or a secret.

### For the owner

| # | Change | Looser or tighter | Recommendation |
| --- | --- | --- | --- |
| **S1** (D20) | `review.write` refuses a request that a browser sent. Any script on a page under review can read its token, and today it can record any path as that review's page. Then the page rule gives that file the token, and the file counts as held (`LAHE-page-sets-target-path`). A browser puts `Sec-Fetch-Site` on every request to this computer, and a script cannot remove or change it. *Ran in Chromium* from three kinds of page, one of them trying to clear it. No command sends it, and nothing in `src/layer` calls the route. *Tried on a copy:* a request with the header gets 403, and the 19 cases of `helper_kept_on_failed_ask` pass. Safari before 16.4 does not send it | Tighter | **Yes** |
| S2 (D18) | A page no longer reads a path or an error's text in a 500 | Tighter | Yes |
| S3 (D19) | A retired review takes no origins and no paths | Tighter | Yes |
| S4 (D1, D2) | A holder that died can keep its review up to 30 s longer after a standstill or a start | Looser, in time only | Yes: the other way, a live page loses it |
| S5 (D3) | A secret given back is known for 60 s, not 5 | Looser. It opens only a review that nobody holds, which its token opens anyway | Yes |
| S6 (D16) | `health` says that a review is retired, to a page at that review's own address | Looser by one fact | Yes |

D20 is a commit of its own. Nothing else rests on it.

### Each check, and a way to show that its test can fail

64 changes were made in a copy of today's code, and 36 unit files run. 31 made a case fail. **33 did not**, and are marked **new**. Other files were not run, so a check marked new may be held by one of them. The builder makes each change in the new module, sees the test fail, puts it back, and hands back this table.

| Check | Protects | Test | The change that must fail it |
| --- | --- | --- | --- |
| **SV5b1** | | | |
| Only the secret is a beat (W2) | the holder's words | `service_helper` 204, `window_lost_first_answer` 107 | take the window id too |
| A live holder refuses (W1) | two windows writing | `quiet_tab_polling` 809 and 15 more | grant always |
| The tag only while unproven (W3) | the same | `window_lost_first_answer` 137, 107 | drop each half |
| The tag's length (W3) | the table's size | **new**: 129 characters are not kept | any length |
| No window id in a refusal (W2) | a rival's replay | `service_helper` 159 | add it |
| A new secret at a takeover (W1) | the deposed window coming back | `quiet_tab_polling` 825 | keep the old |
| A goodbye needs the secret (W9) | the holder | `review_write_hardening` 314 | drop it |
| The secret given back ends (W10) | | `window_release_race` 110 | never end it |
| Ending a review forgets it (W11) | a late beat bringing it back | **new** | keep it |
| `windows.json` is no link, owner-only | writing elsewhere; the secrets | `window_sessions_restart` 67; the link **new** | write it directly |
| Only what is vouched for (L3) | any file named in a record | `library_open_sites` 511, `catalog_kind_rule` 44 | answer every plan |
| A notes site vouches for its file only (L3) | the same | `library_open_sites` 511 | any notes site |
| Only a folder site vouches for a folder (L3) | a notes page's neighbours | **new** | any site |
| The landing page is inside (L2) | files outside the folder | **new** | drop it |
| Only page files (L2) | keys and other files | **new**: a `.pem` has no plan | drop it |
| The moved copy is inside its twin, and a page (L6) | the checkout's other files | **new**, one for each. SV4a's checks stand before them: answer `movedPlaceIn` by hand | drop each |
| `/docs-old` is not in `/docs` | a neighbour folder | **new** | compare the start only |
| **SV5b2** | | | |
| A safe id before the disk (V6) | a path | **new**: `../x` makes no call. `metaPath` holds behind it | drop it |
| The folder is owner-only (V6) | a folder somebody else put there | **new**: mode 755 is not learned | drop it |
| One look in 3 s (V6) | work a stranger can cause | `service_helper` 311 | drop it |
| 64 ids (V6) | memory | **new**: the 65th leaves the first out, which may look again | drop it |
| No repair on a request (V5) | writes a stranger can cause | **new** | repair |
| Unsafe folder names (V8) | a path | **new**. `metaPath` holds behind it: check the log's words | drop it |
| Another session's review (C6) | its owner | `agent_sessions` 19 | drop it |
| A real owner stands (C7) | the same | `review_adopt` 43 | drop it |
| A safe session id (C7) | a path; the prompt | **new**: `a/b` and `legacy` | drop it |
| Only loopback ports are removed (C8) | a person's dev server | `reviews_remove_origin` 36 | drop it |
| A page inside its folder (T4) | the time of any file | `target_mtime` 218 | drop it |
| Only the page counts as seen | a false "page connected" | **new**: `cli` moves nothing | drop it |
| No token in the log (C15) | the review | **new**: every change, then search the log for the token and the secret | log it |
| **SV5b3** | | | |
| Retired takes no events | a review its owner closed | `review_retire` 60 | skip it |
| Retired takes no write (D19) | the same | **new** | skip it |
| `events` is a list | one log line that is no event | **new**: an object is a 400 | drop it |
| The stored review is the checked one | writing into another review | `event-log.test.ts` 76 | keep the event's |
| Origins that may be registered | the token working from any site | `review_write_hardening` 68, 85 | take any |
| 16 origins | the same | `review_write_hardening` 92 | drop it |
| Adoption needs a waiting pick-up | a page moving itself into an agent's work | `review_adopt` 80, 88 | drop it |
| Of this review, and a pick-up, not a launch | the same | **new**, one for each | drop each |
| Of a review from before sessions | another agent's review | `review_adopt` 111 fails only through C7: **new** at the route, 409 | drop it |
| `--only` never widens (C11) | the token on more pages | **new** at the route: `false` changes nothing. `static_site_folder` 127 stays green | write what was sent |
| The notes mark is read, not set | long texts left unchecked | **new** | answer `true` |
| No browser (D20) | S1 | **new**: each value of the header | drop it |
| The poll carries replies only | drafts | `target_mtime` 43 | all events |
| `legacy` has no feed | a folder named by a review | **new** | drop it |
| A line only for what is stored | an agent woken for refused words | **new**: a rejected ready event | drop it |
| Only ready events wake | an agent's turns | `wake_feed` 75 | all |
| `presence` is not the rail's | | `agent_liveness` 127 | leave it in |
| An asset is a name in a list | any file | `catalog_auth` 469 | decode it, take the last part |
| The Library's path is matched raw | an asset name that becomes a route | **new**: `/catalog/assets/../../lahe/v1/catalog/list` is an unknown asset | parse it first |
| "Seen" is the time of a real list | a server kept up by a page | `catalog_routes` 373, 389 | mark another time |
| Only the owner retires | another agent's review | `review_retire` 49 | drop it |
| The session id is safe | | **new** | drop it |
| `site.bind`: absolute root, real path, mode, no hidden entry, absolute links | a folder nobody meant | **new**, one for each. `sites.bind` holds behind some | drop each |
| `stamp: false` leaves the review | another session's review | **new** | stamp |
| The summary's version; no hand-off; a safe id | | `summary_routes` 199, 251; the id **new** | drop each |
| `health` has no review data; "seen" is a time | ids and the token on an open route | `service_helper` 335, `catalog_auth` | add each |
| No path in a 500 (D18) | the machine's folders | **new** | answer the message |

**Read, and not changed:** a script on a page under review can post, claim and end that review. That is D11's stated remainder. The CLI secret is sent as it is (`LAHE-cli-secret-signed-proof`).

## 6. Cost

*Ran:* every synchronous `fs` call counted in a real server, at 100, 1,000 and 7,300 reviews, with up to 250 sessions and 250 pages that hold a review. "Looks" are stats of every kind. Processor time is one run on a quiet machine.

| What | 100 reviews | 7,300 reviews | Grows with | New |
| --- | --- | --- | --- | --- |
| A start | 111 reads, 729 looks | **7,311 reads, 44,079 looks**, 0.5 s in slices | reviews: each `meta.json` once | the same reads. The folder is listed once less |
| A poll | 9 reads, 17 looks, nothing written | the same | nothing | the same or fewer (SV4) |
| A post of one comment | 1 log line, `review.json`, 1 wake line | the same | the review's own records | the same |
| A claim or beat | 34 KB written | **85 KB for 250 holders** | **every window that ever held one** | nothing, or one write in 5 s for all |
| 250 pages, one beat each | | **250 writes, 21 million characters, every 10 s** | **the square of the open pages** | 2 writes, about 170,000 |
| A new review, asked about | `service.json`, 22 KB | **1.57 MB**, 23 ms | every review | the same, once (R3) |
| One new origin | 22 KB | **1.57 MB**, 18 ms | the same | at most once a second |
| `site.bind` with two old ports | 3 `meta.json`, 2 `service.json` | **3.1 MB**, 35 ms | reviews times ports | 1 and at most 1 |
| `site.bind` again | 1 `meta.json` | the same | nothing | the same |
| Open in the Library, the first time | 7 reads, 205 looks | at 3,000: 7 reads, 260 looks, 0.65 MB | `service.json` | once a second at most |
| The same again | 5 reads, 203 looks | at 3,000: 258 looks | 64 reviews looked at in turn (SV4a) | the same |
| The 15 s timer | 1,520 looks | 2,120 looks, 251 reads | sessions; 200 reviews in turn | the same. SV6's |
| `review.end` | reads the review's whole log | the same | the review's log | the kept fold (D21) |
| **`lahe add` with no server holding the review** | 103 reads | **7,303 reads, 29,240 looks**, 0.28 s | every review | 1 read. `add.js` itself still reads them all to match a path: the CLI slice |

**Pin in tests**, by counting: 250 beats in one turn are one write; a beat within 5 s of the last write is none, and then one; three origins and a path in one `review.write` are one write of `meta.json`, one append and one of `service.json`; a poll writes nothing; a start with 300 reviews reads 300 `meta.json`; `load(id)` reads one.

`service.json` still lists every review. To end that, `add.js` and `status.js` have to ask for one review and not read them all. Leave it to the CLI slice and SV7.

## 7. Tests

### Old cases, accounted for

286 cases in 30 files use the three old files for more than a fixture. 94 move, 2 are dropped, 190 stay. New files are under `test/unit/server/`, `.test.ts`.

| Old file (cases) | Moves | Stays |
| --- | --- | --- |
| **SV5b1** | | |
| `window_lost_first_answer` (8) | 60, 77, 95, 107, 121, 137, 159, 171 to `store/window-holders` | |
| `window_release_race` (4) | 55, 84, 110, 126 to `store/window-holders`. **110 edited** (D3) | |
| `window_sessions_restart` (5) | 67, 101, 121, 143 to `store/window-holders`. **121 edited** (D2); 171 to `store/window-table` | |
| `quiet_tab_polling` (41) | 794, 800, 809, 825, 837, 845, 854, 861 to `store/window-holders` | 31: the page's side. 716 goes in part 2, 879 in part 3 |
| `service_helper` (9) | 159, 204 to `store/window-holders` | 99, 335, 357: a real server. Four go in part 2 |
| `review_write_hardening` (15) | 207, 285, 314 to `store/window-holders` | 237, 251, 266: `index.js`. Four go in part 2, five in part 3 |
| **SV5b2** | | |
| `quiet_tab_polling` | 716 to `store/reviews` | |
| `service_helper` | 227, 259 to `store/review-reading`; 284, 311 to `store/review-shelf` | |
| `review_write_hardening` | 122, 169, 192 to `sites/page-times`; 152 to `store/review-changes` | |
| `reviews_remove_origin` (3) | 23, 36, 50 to `store/review-changes` | |
| `review_adopt` (7) | 28, 43, 51, 59 to `store/review-changes` | three go in part 3 |
| `agent_sessions` (1) | 19 to `store/review-changes` | |
| `static_site_folder` (6) | 113 to `store/review-changes` | 48, 70, 101, 164: commands. 127 goes in part 3 |
| `target_mtime` (17) | 110, 192, 218, 236 to `sites/page-times` | 255: a doc; 297, 319, 327, 336, 349, 356, 365, 382: the page's side (B9a). Four go in part 3 |
| `heal_script_line` (7) | 66, 95, 104, 127, 138, 154 to `sites/page-times` | 172 goes in part 3 |
| **SV5b3** | | |
| `quiet_tab_polling` | 879 to `http/request-bodies` | |
| `review_write_hardening` | 57, 68, 85, 92, 110 to `http/write-route` | |
| `review_adopt` | 80, 88, 111 to `http/write-route` | |
| `static_site_folder` | 127 to `http/write-route` | |
| `target_mtime` | 43, 60, 85, 145 to `http/read-routes` | |
| `heal_script_line` | 172 to `http/read-routes` | |
| `end_review` (10) | 107, 131, 158, 285, 314, 330 to `http/review-routes` | 222, 247, 259: the page's side. **Dropped: 344**, a handler called without its parts, which no longer compiles |
| `wake_feed` (4) | 75, 89, 136 to `http/wake-lines` | 22: the sessions |
| `agent_liveness` (16) | 127, 212, 272, 522, 635 to `http/agent-answer` | 11: the rail and `livenessFrom` |
| `held_release_clock` (7) | 153 to `http/agent-answer` | 75, 88, 101, 107, 115, 148: the log and the fold |
| `helper_reads_only_the_tail` (15) | 192, 245, 268 to `http/read-routes` | 11: the projector. **Dropped: 223**, an answer without a projector |
| `run_refusal_real_route` (2) | 70 to `http/review-routes` | 96: the page's side |
| `sites_lahe_names` (3) | 86 to `http/cli-routes` | 30, 68 |
| `session_names` (8) | 121 to `http/agent-answer` | 7: commands |
| **No case moves** | | |
| `sync_lost_first_grant` (2), `helper_not_replaced` (3), `service_paths` (1), `review_files` (5), `review_retire` (2), `health_address` (4), `rebuild_not_the_agents_job` (32), `library_trusted_paths` (7), `sites_mappers` (24), `sites_binding` (18) | | 98: a real server, a command, or SV4's modules |

A case moves only if TypeScript modules alone run it by then. **Files that make a review with `createReviews` and need no edit:** `batch_reply_own_answers`, `catalog_*`, `codex_monitor`, `handoff_page_names`, `launch_folder`, `lean_agent_output`, `library_*`, `monitor_command`, `no_stale_excuse`, `pandoc_slow`, `session_list`, `status_*`, `summary_routes`.

### Stayed cases that change

Only these. Another pinned test that fails is a bug in the slice.

| Case | Edit | Part |
| --- | --- | --- |
| `contract/routes.test.ts`, "exactly these ten" | `refuse_browser` on `review.write` | 3 |
| `contract/failures.test.ts`, `contract/protocol.test.ts` | the row `PROTO_SERVER_ERROR` | 3 |
| `rebuild_not_the_agents_job` 138, 155, 167, 183; `sites_mappers`; `library_trusted_paths`; `pandoc_slow` | the rig takes its parts from `route_deps.js` | 3 |
| `review-fold.test.ts`, the case about no `rev`, if there is one | the item stays ready (D22) | 2 |

### New cases

The rows marked **new** in section 5, the counts of section 6, and:

| File | Case |
| --- | --- |
| `store/window-holders` | A 31 s standstill, then a second window, then the holder: refused, granted (D1). The same with no standstill: today's answers. A dead holder under a standstill every 10 s: gone after 390 s of working time |
| | A restart after 31 s, 389 s and 391 s; after a table that was already stale when written; with no table (D2) |
| | A goodbye, and the late beat 59 s and 61 s later (D3) |
| | The disk full: a claim, a refusal, a goodbye all answer. The folder gone: `stop` does not make it again |
| `system/stall-clock` | Late by 1,999 ms and by 2,000; two in a row; `stop` |
| `store/ready-file` | A new review: written before `commit` returns. Two origins in a second: one write. `ENOSPC`: one log line, and the next change writes it |
| `library/site-plan` | Each row of L1; each of the four reasons of L3 alone |
| `store/review-reading` | `EMFILE`, `EACCES`, `EIO`, no such file, half a file, no token, a folder being made, a log 59 s and 61 s old with no `meta.json`. The file's bytes afterwards (D9, D10) |
| `store/review-shelf` | Unreadable at the start, readable later: the next request finds it. The bytes of `meta.json` never moved |
| `store/review-changes` | For each change: `ENOSPC` at the log, at `meta.json`, at `service.json`; what is held; the same request again; a new process (D8). An id with an unreadable file: refused (D11) |
| `http/wake-lines` | Stored before and still waiting: a line. Answered since: none. Adopted by a new session with answered work: none. The feed failing once, then a poll: the line, once (D15) |
| `http/review-routes` | Each code of E3. 0, 200 and 5,000 events. The fold failing: 200, and the line is written |
| `helper_full_disk.test.js` | A real server whose `appendFileSync` and `writeFileSync` throw `ENOSPC`: a refused second window, a goodbye, an unknown review, a post. Each is answered, the server lives, and the page can read the 500 (D5, D17) |
| `health_address.test.js` | A retired review's own page, another page, another website (D16) |

**Traps**

- **`HANDLERS` of the old file took small objects.** `route_deps.js` builds the whole one over a temp folder. Its projector lives as long as the process: a new folder for each case.
- **The clock.** `createReviews` takes `now`; today `saved_at` and `touch` use the real clock beside it. The new code uses one clock. A case that reads `saved_at` or a time in an answer must set `now`.
- Never wait for a timer. `save`, `tick` and `stop` are called by hand.
- `chmod 000` stops nobody who runs as root. Replace `fs.readFileSync` to make a read fail.
- Stop each real server by the pid in its own `service.json`. Count `ps -axo command | grep -c "[l]ahe.js serve"` before and after. **A stopped test run leaves its server behind:** it happened twice while this spec was written.

### Browser specs

By name, in Chromium, on a bundle built from the branch; put `dist/` back with `git checkout -- dist/`.

| Part | Specs |
| --- | --- |
| SV5b1 | `window_goodbye`, `reload_claim`, `duplicate_tab`, `takeover_walk`, `rail_second_window`, `quiet_tab_polling`, `helper_restart_holds`, `catalog_library`, `library_stable_address` |
| SV5b2 | `auto_reload`, `steady_reload`, `helper_restart_holds`, `stable_addresses_sites`, `stable_addresses_mappers`, `comments_follow_move`, `review_follows_document`, `multi_page_review` |
| SV5b3 | `page_messages`, `status_truth`, `end_review`, `rail_agent_liveness`, `agent_replies`, `choice_buttons`, `free_writing_seams`, `graceful_failure`, `catalog_page`, `catalog_cross_site`, `menubar_summary`, `auto_reload`, `probable_place`, `change_highlight` |

Nothing is drawn differently, so no screenshot is needed. Each part ends with `npm run gate:unit`.

## 8. Old against new

A script outside the repo, for each part. It loads the old side from a copy of the commit the part started from, gives both the same input, one clock and one source of random bytes, and stops at the first difference.

| Part | What | Input | Must be equal |
| --- | --- | --- | --- |
| 1 | Holders | Random runs of 60 steps over two reviews and three windows: beats, claims with and without the tag, takeovers, wrong secrets, goodbyes, restarts, jumps in time to the edge of each limit. No standstill, 5 s in W10, and W15 with today's rule | Every answer, every log line, who holds what. *Ran by the writer:* 445 runs, 26,700 steps, no difference |
| 1 | `service.json`, `windows.json` | 200 random sets of reviews and holders | Bytes, after `stop()` |
| 1 | Library sites | 300 worlds as in SV4a's comparison, each recorded path, with each kind of old record | `planOf`, `siteFor`, `urlPathOf`, `addressOf`, `movedPlanOf`, `worktreeSiteFor`, `bindPlan`, and `sites.json` |
| 2 | Changes | 2,000 random runs of 40 steps: every function of `ReviewChanges`, odd ids, odd origins, repeats, a restart, a damaged `meta.json`, a lost one | Every answer and error; `events.jsonl` but for time and random ids; `meta.json` byte for byte. Expected: D9 to D13 |
| 2 | Times | The worlds of part 1 with files rewritten, removed and rebuilt, and 40 page paths each | `targetMtime`, the pages' bytes |
| 3 | Requests | A real server on each side, own state folder, port 0. Every route, with each header right, wrong, missing and repeated; bodies that are no JSON, arrays, wrong types, empty, `__proto__` keys; two reviews, one retired; posts of 0 to 300 events with repeats and bad ones; then a restart and the same again | Status, headers but the request id, body; then the whole state folder but for times and random ids. Expected: D15 to D23 |

**Show that it can fail.** Part 1: `<` for `<=` in W4: *ran, stopped in the first run.* Part 2: write `meta.json` before the log; leave a second source out. Part 3: tick after the wake line; leave `duplicates` out of `accepted`. Hand back the counts and the stops.

## 9. Deliberate differences

"Shown" means that today's code was run and did it.

| # | What changes | Noticed? | If refused |
| --- | --- | --- | --- |
| **SV5b1** | | | |
| D1 | The server's own standstill is not held against a page. Shown: after 31 s a second window was granted and the holder refused | **By the reviewer:** one false "open in another window" less. A window that really died can block another for 30 s more | `stalled` does nothing |
| D2 | Nor is the time of a restart. Shown | the same | today's rule in `restore` |
| D3 | The secret given back is known for 60 s | No | 5 s |
| D4 | Beats are written together, and a day-old holder leaves the table. Shown: 250 writes for 250 beats | No | write each |
| D5 | A log line that cannot be written fails nothing. Shown: a full disk and a refused window ended the server | **By everyone, then** | no good way |
| D7 | `service.json` within a second for origins and sessions; a failed write is a log line | No | write at once |
| D24 | `lahe status` prints the page's whole address. Shown | **By an agent** | |
| **SV5b2** | | | |
| D8 | A change is believed only once it is on disk. Shown for an origin and a retirement | **By an agent, then:** the second run does it | no good way |
| D9 | A `meta.json` that cannot be read is left alone, and damaged bytes are kept. Shown: `EMFILE` once, and pages, source, `--only` and notes were gone | **By the reviewer, then:** the rail stays on the page | no good way |
| D10 | No alarm for a folder that is being made. Shown | In the log | |
| D11 | No new token over an unread review. Shown | **By an agent, then:** an error in place of a locked-out page | |
| D12 | The notes mark comes back from the log. Shown | No | |
| D13 | One request, one write. Shown: 4 of `meta.json` and 3 of `service.json` for one stamp | No | |
| D14 | `lahe add` loads one review, not all, and repairs no other | No | |
| D22 | A record with no `rev`, posted twice, stays open. Shown: it reads as closed | Only for a line written by hand | leave it |
| **SV5b3** | | | |
| D15 | A stored comment with no wake line gets one. Shown | **By an agent:** it wakes | |
| D16 | Health says "retired" | **By the reviewer,** once the page reads it (question 2) | |
| D17 | Codes: rejections, a refused claim, a fault inside the server | **By a page:** "Lahe is running but could not save" can be told from a refusal | |
| D18 | No path in a 500. Shown | By an agent that reads the body | |
| D19 | A retired review refuses `review.write`. Shown: it took a new origin and `/etc/passwd` as its page | No | |
| D20 | `review.write` refuses browsers. **Security, its own commit** | No | leave the commit out |
| D21 | Ending a review does not read its log | No | |
| D23 | The right origin in the sentence about 16 | By an agent | |

D6 is not used.

### Wording that changes, for the owner

| Where | Today | New |
| --- | --- | --- |
| A 500, `PROTO_SERVER_ERROR` | The request was malformed. | Lahe could not do this just now. |
| Its remedy | | Try again. If it keeps happening, ask your agent to look at Lahe's log. |
| Its detail | the error's own text | Lahe's log has the reason. |
| `helper.log`, D9 | STARTUP ERROR: review `<id>` has an unreadable meta.json (`<why>`) | STARTUP ERROR: review `<id>`: its meta.json could not be read just now (`<why>`). Nothing was changed, and it is read again when it is asked for |
| `helper.log`, V4 | review `<id>` recovered from its log after `<why>` | the same, then: Its pages, its source, --only and any retirement are not in the log. Run lahe review on its file to record them again |
| `lahe add`, D11 | (a new token, silently) | review `<id>` is on disk and could not be read (`<why>`). Nothing was changed. Run the command again |

The sentences about another window stay. The first says "wait 30 seconds after it stops responding", which stays true: after a standstill it can be up to 60.

## 10. Slow, and not broken

"Slow" is a processor load of 50 to 90.

| Limit | What it does | When the machine is slow | Verdict |
| --- | --- | --- | --- |
| 30 s, 390 s | a silent holder is gone | The server's own delay counted against the page | Kept, without the server's own time (D1, D2). A page whose **own** timers run late by over 20 s still loses it when a second window asks |
| 10 s, 300 s | the beat asked of a page | A late beat has 20 s, or 90 s, to spare | Kept |
| 5 s, late by 2 s | the stall clock | It fires more often, and forgives for 30 s each time. W5's 390 s end that | New |
| 5 s, now 60 s | a secret given back | A beat sent before the goodbye and read long after it seated a window that is gone | Changed (D3) |
| 5 s | beats written together | A crash loses at most that much of "last seen", which W15 forgives | New |
| 1 s | `service.json` written together | Later, never lost | New |
| 3 s, 64 ids | a look for an unknown review | "Unknown" is said for up to 3 s after a first miss. `lahe review` writes the review before it asks, and waits 3.1 s | Kept |
| 120 s | "somebody is reviewing", for a command that would replace the server | A tab without focus speaks every 300 s and reads as nobody. The replacement costs it nothing now (D2) | Kept |
| 500 ms | T5, and the wait for a drawing | The next poll has it | Kept |
| 1 min | a log with no `meta.json` is a review in the making | A command that needs longer between its two writes meets a server that makes the review again without its pages. The command's own file then replaces it | New |
| 50 reviews | a slice of the start | More turns, nothing dropped | Kept |
| 16 origins, 128 characters, 8 MiB | sizes | Not time | Kept |
| none | a retry | Nothing in these files retries, but the owed wake lines (K3): once with each request, never in a loop | |

Nothing here throws away finished work and starts over.

### Every false statement when everything is up

| # | Says | When it is false | Slowness alone? | New |
| --- | --- | --- | --- | --- |
| 1 | "this review is already open in another window" | To the holder, after the server stood still and another window asked first (*ran*) | **Yes** | Gone (D1) |
| 2 | the same | To the holder, after a restart of more than 30 s (*ran*) | **Yes** | Gone (D2) |
| 3 | the same | To a page alone, after a late beat of its dead self came more than 5 s after the goodbye | **Yes** | Within 60 s, gone (D3) |
| 4 | the same | To a page alone, whose first claim was read after its goodbye: a grant nobody has | **Yes**, seldom | Stands for 30 s. B9's three refusals and its question every 10 s soften it |
| 5 | the same | To a page alone, after a crash or a lost goodbye | No | Stands for 30 s, or 390 s |
| 6 | "another window took this review" | Never: only a person's press says it (W8) | | |
| 7 | "No such review" (404) | Its `meta.json` could not be opened at that moment | Yes, when file handles run out | Stands for 3 s, then looked at again. It is never written over (D9) |
| 8 | the same | Within 3 s of a miss, for a review made since | Yes | Stands. Commands wait for it |
| 9 | "This page isn't registered" (403) | An origin the disk refused, answered as registered, gone after a restart (*ran*) | No: a full disk | Gone (D8) |
| 10 | the same, on a retired review's page | The address is good and the review is retired (*ran*: the 410 never reaches a page on a stable address, because the origin check refuses first) | No | Health says so (D16) |
| 11 | the same, at `<name>.lahe` just after a start | The name check has not run yet | **Yes** | SV7 |
| 12 | "retired at …" | It was not kept (*ran*) | No: a full disk | Gone (D8) |
| 13 | "review ended" in the Library | The reviewer went on commenting after End review. The mark never goes | No | Stands. Question 4 |
| 14 | "The request was malformed" | Anything that failed inside the server (*ran*) | Yes, when a limit of the system is hit | Gone (D17) |
| 15 | "STARTUP ERROR … its edits are unreachable" | A review a command is making at that moment (*ran* with an empty folder) | **Yes** | Gone (D10) |
| 16 | "no page has connected yet" | A page opened before a restart, whose holder was dropped from the table | **Yes** | Gone with D2, but for a page that speaks to the new server later than somebody asks |
| 17 | "0 waiting" | The fold could not be read | No | Gone with B131 **[SV4c]**: the error is not turned into a zero |
| 18 | The Library's Open puts the rail of the wrong review on a page | `holderOf` failed, and "no holder" is taken as an answer | Yes, seldom. Read, not run | Stands. SV6: tell "none" from "cannot tell" |
| 19 | Accepted, and no agent woken | The feed failed once (*ran*) | No | Gone (D15) |

## 11. Order of work, and the cut

**Three parts, one after the other. Each merges on its own.** 3,322 lines are too many for one builder, and the three have different risks.

| | SV5b1 | SV5b2 | SV5b3 |
| --- | --- | --- | --- |
| Holds | windows, `service.json`, the Library's addresses | the reviews and what is written of them | the routes |
| Old code | about 1,040 lines | about 1,160 | 1,123 |
| New modules | 6 | 6 | 11 |
| Needs | SV4a, which is here. **It can start now** | SV5b1 and SV4b | SV5b2 and SV4c |
| Risk | the rules of W1 to W5 | C1's order, D9 | the order of the checks |
| Builder | Sonnet | Sonnet | Sonnet |

SV5b1 is the part to read line by line. Its two window modules and the stall clock were written and run for this spec, so the builder has the rules of section 4 and a comparison that is known to work.

SV4b edits three places in `reviews.js` (section 3 of its spec). None is in SV5b1's part. If both are open at once, merge SV4b first.

Each step is test first, and committed when its own tests pass.

**SV5b1**

1. `event-log.ts` (D5), with `helper_full_disk.test.js`. Unless it is on main by then (question 1)
2. `window-table.ts`, then `window-holders.ts` with today's rules; the comparison
3. D3 and D4, then `stall-clock.ts` with D1 and D2, and the edits in `index.js`
4. `ready-file.ts` (D7)
5. `site-plan.ts`, `library/sites.ts`, the forwarder, `status.js` (D24), its comparison
6. `reviews.js` over the new modules; section 5's rows; docs; browser specs; hand-back

*In between:* `reviews.js` holds the reviews and calls the new modules. `routes.js` is untouched.

**SV5b2**

1. `review-record.ts`, `review-reading.ts` (D9, D10, D12)
2. `review-shelf.ts` with `commit` (D8), then `review-changes.ts` (D11, D13)
3. `page-times.ts`, carrying SV4b's edits
4. `reviews.ts`, the forwarder, `add.js` (D14), `review-fold.ts` (D22); the comparison
5. Section 5's rows; docs; browser specs; hand-back

*In between:* `routes.js` reaches the reviews through the forwarder. Its `typeof` tests are all true.

**SV5b3**

1. `route-match.ts`, `route-types.ts`, `request-bodies.ts`, `test/helpers/route_deps.js`
2. `wake-lines.ts` (D15), `agent-answer.ts`
3. `failures.ts`, `event-log.ts`'s codes (D17); `review-routes.ts` (D21), `read-routes.ts`, `write-route.ts` (D19, D23)
4. `cli-routes.ts`, `library-routes.ts`, `routes.ts`, the forwarder; `index.js` (D16, D17, D18); the comparison
5. Section 5's rows; docs; browser specs
6. D20, alone, as the last code commit; hand-back

**Linux with Chromium is enough to build all three.** For the Mac, at the checkpoint: Firefox and WebKit, `check:menubar`, and one look at a page after the computer slept, which a test clock only imitates.

**Security review:** `window-holders`, `site-plan`, `review-reading`, `write-route`, `cli-routes`, and the edit in `auth.ts`.

## 12. Docs, what was carried in, and the board

### File headers

| File | `read-when` |
| --- | --- |
| `window-table.ts` | Changing windows.json, the file that remembers which window holds each review, or how a command tells that somebody is reviewing. |
| `window-holders.ts` | Changing which window holds a review, when a holder counts as gone, or what a refused window is told. |
| `stall-clock.ts` | Changing how the server notices that it stood still itself, or what it forgives afterwards. |
| `ready-file.ts` | Changing service.json, how commands find the running server, or when it is written. |
| `site-plan.ts` | Changing where the Library would serve a document from, or what may vouch for a folder. |
| `library/sites.ts` | Changing how the Library's Open picks a site and address for a review's document. |
| `review-record.ts` | Adding or changing a field of a review's meta.json. |
| `review-reading.ts` | Changing how a review is read off the disk, or what happens when its meta.json is damaged or missing. |
| `review-shelf.ts` | Changing which reviews the server holds, how it finds a new one, or the order in which a change is written. |
| `review-changes.ts` | Changing how a review is made, adopted, narrowed, stamped, ended or retired. |
| `page-times.ts` | Changing what makes an open page reload, or when a reload does not come. |
| `reviews.ts` | Changing what the server's other parts may ask of the reviews. |
| `route-match.ts` | Changing how an address is matched to a route. |
| `route-types.ts` | Changing what a route handler is given or may answer. |
| `request-bodies.ts` | Changing what a request's body may hold. |
| `wake-lines.ts` | Changing what wakes an agent, or when a comment woke nobody. |
| `agent-answer.ts` | Changing what the rail hears about waiting work or the agent. |
| `review-routes.ts` | Changing health, or how events are posted, a window claimed or a review ended. |
| `read-routes.ts` | Changing what a page or a command reads of a review, or the reply poll. |
| `write-route.ts` | Changing what `lahe add` may change on a review the server holds. |
| `cli-routes.ts` | Changing how a command binds a review to an address or retires it. |
| `library-routes.ts` | Changing a route of the Library or the menu bar. |
| `routes.ts` | Adding a route handler, or when a route answers wrongly or not at all. |

### Where the why goes

Drafts. Adjust them to the code as built.

**`docs/ongoing/code/server-store.md`**

> ## `window-holders.ts`: which window holds a review
>
> Two windows writing one review lose each other's words, so one holds it. **The secret is the proof.** It was the window's id once. Any window that read the id in a refusal could send it back and be taken for the holder. So a refusal names nothing.
>
> A grant can be lost: a server that stood still answers after the page gave up. The page asks again with nothing, and was told that its own review was open elsewhere. The tag it makes for each load finds that grant. Once the secret has come back, the tag is forgotten.
>
> **Taking over needs no secret.** The window that takes over never had it. The review's token is the trust, and a person pressed the button.
>
> **The server's own time does not count.** A holder used to be judged by the clock on the wall. A server that stood still for 31 seconds then gave the review to whoever asked first, and refused the page that had never left. A timer that fires late says how long the server was away. That time is taken off, and everyone gets 30 seconds, because the claims that waited are still to be read. The timer runs before them: a request waits one more turn at the door.
>
> A restart is the same thing, longer. The table says when it was last written. A holder that was fine then is fine now.
>
> The limit of 390 seconds of working time is there because a server that is late every few seconds would otherwise keep a dead window for ever.
>
> A page that reloads says goodbye, and a claim it sent before can be read after. It used to be granted with a new secret that nobody alive had. So the secret given back is known for a minute.
>
> `windows.json` was written with every beat of every page. A plain beat waits up to five seconds for others.
>
> ## `ready-file.ts`
>
> `lahe add` asks this file whether the server holds a review, before it dares to write that review's log. So a review the server has just learned is in the file before the request is answered. Everything else in it may be a second late.
>
> ## `review-reading.ts`: not there, not readable, damaged
>
> These three used to be one case, "make it again from the log". The log does not know the pages, the source, `--only` or a retirement. One moment without file handles was enough to lose them for good. Only a file that was read and makes no sense is made again, and its bytes are kept.
>
> A folder with no `meta.json` and no log is a review that a command is making right now.
>
> A request never repairs anything. It has proved nothing yet.
>
> ## `review-shelf.ts` and `review-changes.ts`: one order
>
> The log, then `meta.json`, then memory. With memory first, a change that the disk refused was believed: asked again, the server said "done already", and after a restart it was gone. The log comes first because it can be added to twice without harm, and because a review with a log line and no `meta.json` is made whole at the next start. The other way round it could not be.
>
> `--only` and the notes mark go one way. A script on the page can read the token, and widening is what it would ask for.
>
> A retired review is ended first and marked second, so a stop between them is mended by running the command again.

**`docs/ongoing/code/server-sites.md`**: `page-times.ts`. Why a file is looked at when a page asks and not watched; why a folder's own time says nothing; why a linked page and a page in a folder never get a script line written; why `null` means "say nothing". All from `reviews.js:936-1183`.

**`docs/ongoing/code/server-library.md`**: `site-plan.ts` and `library/sites.ts`. Open serves nothing new, because a page can write any path into a review; what vouches; the site is chosen as `lahe review` chooses it. From `catalog_sites.js:5-30`.

**`docs/ongoing/code/server-http.md`**

> ## The handlers
>
> A handler gets the id that was checked. It never reads one from the body.
>
> **A stored comment must wake somebody.** The page takes "accepted" as the end of it, so a line the feed could not take is the server's debt. It is kept and tried again. An event stored before gets a line only when its item still waits: a review adopted by a new session has a feed that never had the old lines, and that agent would wake for finished work.
>
> The review is folded before the line is written, because the agent that wakes reads `review.json` at once.
>
> **`review.write` is for commands.** Its token is one that any script on the page can read. A browser marks every request to this computer with `Sec-Fetch-Site`, and no script can take that off. So the mark is the refusal.
>
> **A fault is not a refusal.** A page that hears "malformed" gives its words up; one that hears "could not do this just now" sends them again.

Also there: transitions and not typing wake an agent; the count is kept by `seq`; the oldest item is dated from its last change; a held item is dated from its reply. From `routes.js:551-825`.

**Other docs**

| Where | Edit | Part |
| --- | --- | --- |
| `docs/CONTRACTS.md` 1022 to 1080 | The allowance for a standstill and a restart; 60 s; when `windows.json` is written | 1 |
| `docs/CONTRACTS.md` 892, 920, 969 to 1010 | `review.write` refuses browsers and retired reviews | 3 |
| `docs/CONTRACTS.md`, `health`, `events.append`, the error table | `review_retired`; the codes; `PROTO_SERVER_ERROR` | 3 |
| `docs/CONTRACTS.md` 1394; `docs/ongoing/LIBRARY.md` 23, 25, 76; `docs/ongoing/ARCHITECTURE.md` 93; `docs/ongoing/OUTBOX_COALESCING.md` 44 | The new paths | 1, 3 |
| `docs/ongoing/code/server-store.md` 89 | The quirk is gone (D22) | 2 |
| `docs/ongoing/PERFORMANCE.md` | Section 6's rows for beats, `service.json` and `lahe add` | 1, 2 |
| `docs/diagrams/review_round_trip.md`, `session_ownership.md` | Paths, if they name one. No arrow changes | 3 |
| `parts/target_layout.md` | The 23 modules for the three rows | each |

`quiet_tab_polling` 899, `target_mtime` 255 and `agent_liveness` 629 read the route table in the docs. Run `npm run docs:tests` at the end of each part.

Left out as history: task owners, dates and names, spec numbers, and the notes about a `wait` route and the page servers.

### What was carried in

| Carried in | Settled |
| --- | --- |
| A stored ready event with no wake line gets one | K2 and K3 (D15). Duplicates alone are not enough: when only the feed fails, the page hears "accepted" and never sends the event again. Shown |
| `typeof wake.appendReviewEnded` | Dropped, with the 26 other tests of that kind |
| The server's own standstill | W5, W6, W15 (D1, D2) |
| Health says that a review is retired | H1 (D16). It is the only way a page on a stable address can hear it: the origin check refuses its posts before the 410 |
| A fault that a page can read | F1 to F3. A handler's 500 could be read already. Not readable were a fault outside one and a body that is too large. The second is SV7's |
| 200 events, 1 MiB, 8,000,000 bytes | E6 |
| A refusal with no code | E3, W7, F1. Every HTTP refusal had one, but the refused claim. Four rejections of an event had none |
| A record with no `rev`, posted twice | It can still happen, through a post too: the server does not ask for a `rev`. Shown. D22 ends it in the fold. It is not refused at the door: that would drop somebody's words |

### The board

| Row | This slice |
| --- | --- |
| `LAHE-wake-line-lost-on-full-disk` | Settles it (D15) |
| `LAHE-limits-under-load-rest`, part 2 | Settles it (D1, D2) |
| `LAHE-status-address-without-folder` | Settles it (D24). Reproduced |
| `LAHE-page-sets-target-path` | Settles it, if D20 is a yes |
| `LAHE-work-per-review-on-disk` | Settles the share of repeated writes of `service.json`. A new review still writes it whole |
| `LAHE-helper-boot-storm` | Leaves it. A start reads each `meta.json` once and no log. The orchestrator can close the row |
| `LAHE-window-goodbye-firefox-flake`, `LAHE-reload-claim-chip-flake` | Help a little (D3). B9c has the likely cure |
| `LAHE-heal-half-written-page` | Leaves it. `heal.ts` |
| `LAHE-cli-secret-signed-proof` | Leaves it. After SV5b3 the two routes are in one file |
| `LAHE-library-quiet-close-no-self-stop`, `LAHE-library-dismiss-and-hide`, `LAHE-library-sweep-cost` | Leaves them: SV6 |
| `LAHE-plain-status-takes-minutes` | Leaves it. One request for all reviews would be a new handler in `read-routes.ts` |
| `LAHE-title-recorded-late` | Leaves it. `review.read` could record a title when a page first asks |
| `LAHE-idle-battery-cost` | Adds one small timer, 12 times a minute |
| `LAHE-menubar-connection-reuse`, `LAHE-static-site-folder-port-race`, `LAHE-stable-addresses-small-followups`, `LAHE-linked-files-rebuild` | Leaves them |
| `LAHE-tests-reach-the-real-helper` | Leaves it. New tests here use port 0 and their own folder |

**Rows to add:** question 4 (a review that was ended and goes on); `holderOf` tells "none" from "cannot tell" (SV6); a body that is too large is answered 413 (SV7); `lahe add` reads every review to match a path (CLI).

### What the next slices must do

- **SV6:** `holderOf`; drop `readOnly(dir)`'s use inside the reader if nothing needs it.
- **SV7:** answer 413; `index.js`'s four calls of `handlerFor`; the name check just after a start (row 11 of section 10).
- **B9b or B9c:** read `review_retired` in the answer of `health`, and say `PROTO_REVIEW_RETIRED`. Until then the flag does nothing.

## 13. Open questions

The spec is written as if each recommendation were accepted.

1. **Fix D5 on main now?** A full disk and one refused window end the server today. The fix is one function in `event-log.ts`. *Tried:* with it, 60 refused claims on a full disk were all answered and the server lived. D9 loses what a review knows and is a few lines more in `loadEntry`. **Recommend yes for both, as one small pull request.**
2. **Who reads `review_retired`?** Recommend B9c, which has the chips. One field and one branch.
3. **D20: `review.write` refuses browsers.** The owner's word. **Recommend yes.** It closes a board row, and no command and no page is touched by it.
4. **Should a review that was ended, and gets a new comment, stop being "ended"?** Today the mark stays for ever, the menu bar leaves the review out, and ending it a second time wakes nobody. It is a change of the fold and of the domain. Recommend a slice of its own.
5. **S4: a window that died can block another for up to 30 s more,** after a standstill or a start. Recommend yes. "Review here" takes it at once, as today.
6. **The words of section 9.** Recommend them. The owner sees old beside new.
7. **A review made again from its log has no `--only`.** It answers on no page until a command records one, so nothing is opened by it. Recommend no more than the log line. The other way is a new event for each narrowing.
8. **Should `service.json` stop listing every review?** Recommend yes, with the CLI slice: it needs two commands changed first.

## 14. What was run for this spec

One Linux machine, 4 cores, Node 24.24, Chromium. The scripts are outside the repository. Every server had its own state folder and port 0.

| Run | Result |
| --- | --- |
| 14 probes of `reviews.js`, 11 of a real server over HTTP | the "shown" and "ran" marks above |
| A real server on a file system of 400 KB, filled | it exited with code 1 at the 43rd refused claim; with D5 it answered all 60 |
| 64 changes to the checks, against 36 unit files | 31 caught, 33 not |
| 37 unit files, unchanged | 0 failed |
| Counts of file calls at 100, 1,000, 3,000 and 7,300 reviews | section 6 |
| The window modules and the stall clock, written whole | compile, pass ESLint; ten old unit files give three failures: the two edits of section 7, and one that reads a doc left out of the copy |
| Old holders against new | 445 runs, 26,700 steps, equal; one planted fault stopped it |
| D20 and D22 on a copy | 11 unit files: one failure, the pinned list of routes |
| All signatures of section 4, with the calls of section 3 | compile |
| `Sec-Fetch-Site` from three kinds of page in Chromium | always sent; a script could not clear it |

No body was written for SV5b2's and SV5b3's modules. No browser spec, no full suite, nothing in Firefox, in WebKit or on a Mac was run.

## Hand-back

**Size.** 87 statements. 23 modules for three files (3,322 lines). 286 old cases in 30 files: 94 move, 190 stay, 2 dropped.

**What someone would notice**

- A full disk no longer ends the server (D5).
- No "open in another window" because the server stood still or restarted (D1, D2). A window that died can block another for up to 30 s longer.
- A retirement or an origin the disk refused is not believed (D8).
- One failed read at a start no longer erases a review's pages, source and `--only` (D9).
- A comment whose wake line failed still wakes the agent (D15).
- A retired review's page can be told so (D16), once the page reads it.
- `lahe status` prints whole addresses (D24).

**Security, for the owner.** One new check: `review.write` refuses browsers (D20). It stops a page from recording any file as its own. D18 and D19 tighten. D1 to D3 loosen in time only. D16 tells a page one more fact. Yes to each. Of 64 checks broken on purpose, 33 failed no test in 36 files; each gets one.

**Work that grew too fast**

- Each beat wrote every holder: 21 million characters every 10 s with 250 pages. Now one write in 5 s.
- `service.json` (1.57 MB) once for each origin. Now once a second at most.
- `lahe add` read all 7,300 reviews twice. Now once.
- Left: a new review writes `service.json` whole.

**Limits changed.** The 30 s and 390 s leave out the server's own time. A secret given back: 60 s, was 5. New: a 5 s stall clock, 5 s for beats, 1 s for `service.json`, 1 minute for a review being made.

**Open questions, with my recommendation**

1. D5 and D9 on main now, as one small pull request: yes.
2. `review_retired` is read by B9c: yes.
3. D20: yes, the owner's word.
4. An ended review with a new comment: its own slice.
5. 30 s more for a dead window: yes.
6. The new words: yes, shown beside the old.
7. A rebuilt review lacks `--only`: log it.
8. `service.json` without the list of reviews: with the CLI slice.

**The cut.** SV5b1, windows, `service.json` and Library addresses: can start now. SV5b2, reviews: after SV4b. SV5b3, routes: after SV4c. One Sonnet builder each, on Linux with Chromium.

**Proved by running.** The faults marked "shown" or "ran", on today's code. The crash, on a file system that was really full. The counts at 7,300 reviews. The new window modules: written, compiled, equal to the old over 26,700 random steps, and stopped by a planted fault. D20 and D22 on a copy. What Chromium sends. The signatures compile.

**Only read.** Row 18 of the false statements, the cases with a reordered goodbye, SV4b's and SV4c's names, and what the callers do with an answer. D8 to D19 were not built. No browser spec, no full suite, nothing on a Mac.

## 15. Settled by the orchestrator

This section wins over earlier ones.

1. **D5, D9 and D11 are on main already,** as a small fix of their own: `helperLog` in `event-log.ts` drops a line it cannot write and answers `""`; `reviews.js` tells a `meta.json` that cannot be read from a damaged one, keeps the damaged bytes as `meta.json.damaged`, and `create` refuses an id that could not be read. `test/unit/helper_full_disk.test.js` pins them. It also mended `review-files.ts`, which this spec did not see: a read that failed was remembered until the file changed. SV5b2 carries all of it. V3's rows "no `meta.json`, and no log" and "written to in the last minute" (D10) are still to build. D24's call in `status.js` went with the same fix.
2. **W5 changes.** After a standstill, no holder is taken for gone for **as long again as the standstill lasted, and at most 30 s**. After a start it is 30 s. The time the server stood still is taken off as written. Why: the clock calls anything over two seconds a standstill, and a loaded Mac has many. With 30 s for each, a window that crashed would block its review for up to 390 s, where it is 30 s today, and "open in another window" with one window open is the fault this slice is to end. The new case: a dead holder under a standstill of 2 s in every 10 is gone within 60 s; under one of 31 s it is gone within 31 s after the server is back.
3. `review_retired` (D16) is read by B9c. SV5b3 only writes it.
4. **D20 waits for the owner's word.** SV5b3 builds it as its last code commit but one, alone. It merges only on a yes.
5. **The new words of section 9 wait for the owner too,** but for the lines of `helper.log`. SV5b3's last code commit, alone.
6. Question 4 (a review that was ended and goes on) and question 8 (`service.json` without the list of reviews) go on the board. Question 7: the log line is enough.
7. **The cut stands:** SV5b1, then SV5b2, then SV5b3, each from the merge of the one before.
