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
  | No `meta.json`, but a log with events | missing | V4 | unknown |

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
| 9 | `review.write` only: no `Sec-Fetch-Site` header. **New (D20)** | 401 `AUTH_REFUSED` |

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
- **E6. Limits.** No limit on the number of events: tabs with an older script send their whole queue. The body's limit is step 3. The page sends at most 200 events and 1 MiB, and one event of up to 8,000,000 bytes, which leaves 388,608 bytes for the rest. *Ran:* one of 8,000,000 is stored. Over the limit the page sees a cut connection; SV7 should answer 413.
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
