---
read-when: Building or reviewing slice SV6 of the TypeScript migration.
---

# SV6 spec: the Library's list, its actions and the menu bar's summary, rebuilt under `src/server/`

Written against `bee80c0a` (SV5a, SV5b1 and SV5b2 merged). SV5b3, the routes, was being built then. A name of its is marked **[SV5b3]**. Check each against the merged file before you use it.

SV6 converts three server files. `catalog_reader.js` builds the Library's list. `catalog_actions.js` does what its buttons ask, and closes the Library's own idle sessions. `summary.js` counts what waits for the menu bar.

Most behavior stays. Running today's code turned up these faults. They matter most:

- **One failed read can empty the menu bar's count for good.** `summary.json` holds the time before which no reply counts. When it could not be read once, for lack of file handles, it was written new with the time of that moment. Two waiting questions became zero, for ever (D3).
- **One failed listing of the reviews folder empties the server's list of reviews** until somebody makes a new one. The menu bar says 0, the Library is empty, and no file has a review any more, so an open page would lose its comments' review (D1, D2).
- **One failed read closes the session of a working agent.** The sweep takes a heartbeat it could not read for no heartbeat (D4).
- **One failed read of a review's `meta.json` says "File is gone"** until the file changes or the server restarts (D1).
- **A slow agent's session is moved with no question asked.** Its card says "not listening" 46 seconds after a heartbeat, while its process is alive (D5).
- **After a restart the count is too low, and nothing says so.** The first answer said 0, the truth was 75 (D20).
- **A launch that opened its window is answered as failed** when the disk is full at that moment, and the row says later that nobody answered (D13).
- **30 of 60 checks that were broken on purpose failed no test** in the 16 unit files that cover these three. Each gets one (section 5).

**Cut it in five.** SV6-0, a small pull request of fixes in the old files, now. Then SV6a, the reader; SV6b, the actions and the sweep; and SV6c, the summary, side by side. Then SV6d, which sends the page only what changed. Section 11 has the cut.

## 1. Scope

### Old files

| File | Lines | Comment and blank | Code | Part |
| --- | --- | --- | --- | --- |
| `src/service/catalog_reader.js` | 1,981 | 604 | 1,377 | SV6a; `unreadOf` and `menuText` SV6c |
| `src/service/catalog_actions.js` | 676 | 244 | 432 | SV6b |
| `src/service/summary.js` | 904 | 344 | 560 | SV6c |

### New modules

Under `src/server/` unless a path says otherwise. Each stays under 400 lines.

| Module | Its one job |
| --- | --- |
| **Written whole in section 4. SV6-0 adds it** | |
| `store/found-file.ts` | a small JSON file: read, not there, damaged, or not readable just now |
| **Types only. The first of SV6a, SV6b and SV6c to merge brings it; the others have the same bytes** | |
| `library/listed-parts.ts` | what is known of one review and one row |
| **SV6a** | |
| `library/review-facts.ts` | one review off the disk |
| `library/last-worked.ts` | the time of the newest work in a log |
| `library/own-page.ts` | a review's name and its leading page |
| `library/document-checks.ts` | which file a recorded path may lead to |
| `library/projects.ts` | a row's project, and how a path is shown |
| `library/old-servers.ts` | the records of old page servers |
| `library/placing.ts` | a row's kind, and whether Open can open it |
| `library/sessions-seen.ts` | who is on a session |
| `library/placed-reviews.ts` | what is kept between two asks, and what is looked at again |
| `library/fold-rows.ts` | reviews into rows, and their names |
| `library/row-answer.ts` | a row as the page gets it |
| `library/catalog.ts` | the list |
| `library/reader.ts` | puts them together, and describes one review |
| **SV6b** | |
| `library/action-bodies.ts` | each body, parsed |
| `library/action-parts.ts` | what the actions share: who is another agent, the owner check, the log line |
| `library/open.ts` | Open |
| `library/hand-over.ts` | Pick this up and Launch |
| `library/actions.ts` | list, star, rename, and the rest put together |
| `library/idle-sessions.ts` | closing the Library's own idle sessions. **Written whole for this spec** |
| `system/stop-ask.ts` | `stop-when-quiet.json`. **Written whole** |
| **SV6c** | |
| `src/contract/menu-summary.ts` | the answer's types |
| `menu-bar/menu-text.ts` | text that is safe in a menu |
| `menu-bar/cutoff.ts` | `summary.json` |
| `menu-bar/unread.ts` | one review's unread replies |
| `menu-bar/reply-watch.ts` | answers on documents nobody has open |
| `menu-bar/kept-parts.ts` | which review is looked at when, and what is left |
| `menu-bar/sections.ts` | the menu's five sections |
| `menu-bar/summary.ts` | the answer |
| **SV6d** | |
| `src/domain/library-changes.ts` | the list's order, and bringing a held list up to date. **Written whole** |
| `library/list-answers.ts` | the whole list, or only what changed. **Written whole** |
| `src/browser/library-page/held-list.ts` | the list the page holds. **Written whole** |

Two, thirteen, seven, eight and three. No arrow points back:

```text
listed-parts                 -> site-plan, contract (types)
review-facts                 -> last-worked, own-page, review-files, review-fold, domain/review-json
placing                      -> document-checks, old-servers, sites, listed-parts
sessions-seen                -> liveness, session-names, found-file
placed-reviews               -> review-facts, placing, sessions-seen, old-servers, review-files
fold-rows, row-answer        -> projects, document-checks (types)
catalog                      -> placed-reviews, fold-rows, row-answer, requests
reader                       -> all of SV6a
action-parts                 -> requests, sites, launch, route-types [SV5b3] (types)
open                         -> action-parts, hand-over
hand-over                    -> action-parts, launch-handoff
actions                      -> open, hand-over, idle-sessions, action-bodies, store
unread                       -> review-fold, reply-unread
kept-parts, sections         -> listed-parts, unread, menu-text
summary                      -> all of SV6c, reader (types)
list-answers                 -> contract (types)
```

### Edits outside the new modules

| File | Edit | Part |
| --- | --- | --- |
| `src/server/store/review-files.ts:135, 145` | A listing that failed changes nothing and is tried again. A `meta.json` that cannot be read just now keeps what was held (D2) | 0 |
| `src/service/catalog_reader.js:195, 344, 400, 1083, 1556` | What could not be read is not kept, and a failed listing is an error (D1); the presence takes the computer's start (D5) | 0 |
| `src/service/summary.js:150, 439, 631, 655` | D1, D3 | 0 |
| `src/service/catalog_actions.js:628` | D4 | 0 |
| `src/server/sessions/liveness.ts:126` | `presence` asks `monitorAlive` (D5) | 0 |
| `src/server/store/review-files.ts` | `reviewIds()`: every review folder's id, a damaged one too, from what is held. `cannotTell()`: is there a review whose `meta.json` could never be read | a |
| `src/service/index.js:270, 630-634` | `onAppend` also calls `catalogReaderInstance.touched(reviewId)`. `queue: catalogQueue` in place of `queueInputs(…)` | a |
| `src/server/library/requests.ts:80, 279` | `requestFor` goes | a |
| `src/server/library/store.ts` | `setStar` and `setName` take a list of ids and write once (D10) | b |
| `src/server/library/sites.ts:105` | `holderOf` tells "none" from "cannot tell" (D11) | b |
| `src/contract/library-list.ts` | `NotAsked` gains `not_written` (D12) | b |
| `src/service/index.js:635, 1268-1289` | `alwaysOn: alwaysOn` handed to the actions (D16). The timer's flag is put back whatever failed (section 10) | b |
| `src/service/index.js` | nothing: `createSummary` keeps its options | c |
| `src/contract/library-list.ts` | `LibraryListAnswer`, `ChangedSession`, `LibraryChanges` | d |
| `src/server/http/route-types.ts`, `library-routes.ts` **[SV5b3]** | `list(nowMs, since)`; `catalogList` hands on `request.query["since"]` | d |
| `src/service/index.js:1148` | the Library's request carries its query. SV5b3 builds the whole `RouteRequest`; check that `query` is the parsed one and not empty | d |
| `src/browser/library-page/`: `helper-client.ts`, `list-asker.ts`, `list-reader.ts`, `library.ts`, `answers.ts`, `wording.ts` | section 4 | d |
| `src/shared/manifest.js` | Three entries move from `NON_BUNDLE_FILES` to `FORWARDERS`, owner `TypeScript SV6` | a, b, c |

`library-list.ts` holds types only, so no edit to it changes a bundle. SV6d changes `dist/lahe-library.js`. The orchestrator rebuilds it.

### Forwarders

```js
// src/service/catalog_reader.js, SV6a
module.exports = require("../server/library/reader.ts");
// src/service/catalog_actions.js, SV6b
module.exports = require("../server/library/actions.ts");
// src/service/summary.js, SV6c
module.exports = Object.assign({}, require("../server/menu-bar/summary.ts"), { SUMMARY_FILE: require("../server/menu-bar/cutoff.ts").SUMMARY_FILE, LIST_MAX: require("../server/menu-bar/sections.ts").LIST_MAX });
```

Each part adds `server_forwarders_sv6a.test.js`, `_sv6b` or `_sv6c`, a copy of `server_forwarders_sv5a.test.js` with its list.

**Dropped, because nothing outside the old file or a test uses it:**

- `requestFor`, in the queue and as the reader's fallback, and `queueInputs`. The reader takes the queue itself.
- `attachment`, `requestsAt` as options of the reader; `opts.attachment` answering `null` stays the default when no queue is given.
- `sessionsAt` on the reader (one test), and `sessionOpen` in the actions (nothing).
- `readOnly(dir)` inside the actions. The type requires `pages`, and `index.js` passes it. **Inside the reader it stays:** `lahe session name` and `lahe library serve` make a reader with no site tools, and need its kinds.
- The second 24-hour rule for an answered request in the reader. The queue has it (`ANSWER_SHOWN_MS` in `requestsAt`).
- The second copy of the review's three paths, their keys, and the listing of sessions in `summary.js` and in the sweep.

## 2. Behavior

**New** marks a difference; the D number is in section 9. "Held" means in this process's memory. Everything else is today's behavior.

### A read that fails

- **G1. Four answers.** Reading a file of the state folder is `read`, `none` (no such file), `damaged` (read, and no JSON object, or a folder in its place), or `unreadable` (any other error). **New (D1).** Today the last three are one.
- **G2. `unreadable` is never kept.** It is read again at the next ask. A row, a session or a count that was known stays as it was. **New (D1).** *Ran:* today one `EMFILE` on `meta.json` makes the row "missing" on every later list.
- **G3. A folder that cannot be listed changes nothing.** What was listed stays, and it is listed again next time. With nothing listed yet: the list fails with 500, the summary with a signed 500. Never an empty answer. **New (D1).** *Ran:* today the list has status 200 and no rows, and the menu bar's count stayed 0 on five beats, until the end of the run.
- **G4. A damaged file costs its own row and nothing else.** The row says `unreadable: true`.
- **G5.** No file is read through a link inside the state folder. A linked file reads as damaged. (security)

### One review (`review-facts.ts`, `last-worked.ts`, `own-page.ts`)

- **F1.** From `meta.json`: the owner, the paths, the origins, the notes mark, the retirement and the time it was made. In the server it is the held copy of `review-files.ts`; no file is read for it.
- **F2.** From `review.json`: the pages, the counts, whether it ended. When the log is newer than `review.json`, or there is none, and the log is at most 5 MiB (`REPROJECT_MAX_BYTES`), the log is folded in place of it. A larger log is never read whole: the counts are `review.json`'s, and `counts_as_of` says from when.
- **F3. `last`** is the `ts` of the newest event that is work. `NOT_WORK_EVENTS` are not. The log is read backwards in pieces of 64 KiB, at most 5 MiB. With no such event: `review.json`'s `generated_at`, else `created_at`. **Never a file's own time.**
- **F4.** `waiting` counts items for which `isUnansweredReady` is true, `ready` the items in state `ready`, `total` all.
- **F5. The leading page** is the one whose file name is the review's `target_path`'s. With none, the page with most items. It names the review. With no title at all, the title comes from the file: `<title>` of the built page, else the first `# ` heading of the Markdown, from its first 64 KiB, at most 200 characters.
- **F6.** A `source_path` that is gone is replaced by the first of `source_paths` that is there.
- **F7.** An owner that is no safe id, or none, is `legacy`.
- **F8. A long log is folded in pieces** of 256 KiB, and others are answered in between. **New (D8).** *Ran:* a review with a log of 10.4 MB takes 113 to 120 ms in one turn today.

### Where a review goes, and what a click may do (`placing.ts`, `document-checks.ts`)

- **P1. The kind:**

  | Kind | When |
  | --- | --- |
  | `legacy` | the owner is `legacy` |
  | `dev-server` | no old server's record covers its file, its target is no page file on disk, and one of its origins has a port that no old server had |
  | `worktree` | P4, P5 |
  | `static` | anything else |

- **P2. `openable`:**

  | Answer | When |
  | --- | --- |
  | `yes` | kind `static`, the document is there, and `planOf` (SV5b1) has a plan for it |
  | `yes` | the document is gone, and `movedPlanOf` names its main copy. The row says `moved: true` |
  | `yes` | the document is gone, and a site of that worktree shows the main copy read-only. Kind `worktree` |
  | `via-agent` | the document is there, and nothing of the above |
  | `via-agent` | P5 |
  | `via-agent` | no document on record |
  | `missing` | the document is gone, and nothing of the above; or `meta.json` is damaged |
  | what was known, else `via-agent` | `meta.json` cannot be read just now. **New (D1)** |

- **P3.** Asking names no site and writes nothing.
- **P4.** A moved document is an ordinary row at its main copy: its path line, its project and its fold are the main copy's.
- **P5. A worktree no site knew.** Only when an old server's record has a root inside a worktree and covers the file. The main copy must pass every check: under the repository by its real path, no hidden part before or after links are followed, a page by its real name, a plain file, the user's own, no quote, backslash or control character. The real path is what is handed on. (security)
- **P6. A legacy document counts as this review's own** only when the file, at most 8 MiB, carries this review's script line. (security)
- **P7. The page a folder opens on:** the first page with comments that is an `.html` or `.htm` file strictly inside the folder by its real path, with no hidden part; else the folder's entry page. (security)

### Rows (`fold-rows.ts`)

- **W1. A row never crosses a session.** Within one session, in this order:
  1. Reviews made before `FOLD_CUTOFF` whose document is one `.html` or `.htm` file, and none of whose files is damaged, fold by the document's folder. Two or more make one row, `fold_kind: "folder"`. A folder on disk with that ending does not fold.
  2. The other rows fold by document, but not a review with a damaged file: the main copy for a moved one, else the document's path. `fold_kind: "document"`.
  3. A legacy review with no document folds by its one page's path and title.
- **W2. The lead** is the review with the newest `last`, then the newest `created_at`, then the higher id. **A click on the row acts on the lead.** `folded_from` has the others, sorted.
- **W3. The name:** the folder's name for a folder fold; else the title, else the file's name, else its folder's name, else the review's id.
- **W4.** A row is starred when any of its reviews is. Its `custom_name` is the lead's, else the first of the others that has one.
- **W5.** `waiting` and `total` are sums over the fold. `counts_as_of` is the oldest time among reviews whose counts are behind, else the lead's.
- **W6.** Reviews in a session: newest `last` first, then the higher id. Sessions: newest `last` first, then the lower id. This order is spelled once, in `src/domain/library-changes.ts` (SV6d); until then in `catalog.ts`.

### Each field of a row (`row-answer.ts`)

| Field | From |
| --- | --- |
| `id` | the lead |
| `title`, `display_name`, `file`, `folder` | W3. For a folder fold `file` is null and `title` the folder's name |
| `path_hint` | the document's folder, home written as `~` |
| `project_path` | the document's path from its project's root, else its `~` path |
| `project` | the repository's name. A worktree's is its owner's. Under `~/.claude` it is "claude config" |
| `last`, `waiting`, `total`, `counts_as_of` | F3, W5 |
| `ended`, `retired`, `kind`, `openable` | the lead |
| `address` | the site's address, once it has a site |
| `served_url` | the same, but null for a read-only worktree copy |
| `moved` | P2 |
| `starred`, `custom_name` | `catalog.json`, W4 |
| `unreadable` | any review of the fold has a damaged file, or its session's record is damaged |
| `request` | the queue's latest for **the lead**: `requestsAt` |
| `pages` | every page of every review in the fold, once by path. `source` is its file's path as `project_path` is, or null |
| `fold_kind`, `folded_from` | W1, W2 |

- **W7. Never in a row:** a comment's text, a token, an absolute path outside home, the inner path of a `.lahe-source` mount. (security)

### Who is on a session (`sessions-seen.ts`)

- **N1. One rule.** `presence` of `sessions/liveness.ts`:

  | Answer | When |
  | --- | --- |
  | `listening` | a heartbeat of this `handoff_rev`, however old, whose process is alive, written since the computer started. **New (D5).** Today only for 45 s |
  | `working` | else, a `lahe` command in the last 10 minutes. **New (D6),** today 2 |
  | `away` | else, and something was heard once |
  | nothing | nothing was ever heard, or the session is `legacy` |

- **N2.** So the card, the header, the queue, the sweep, the menu bar and the question before a hand-over all agree: `presence` is not `away` exactly when `isListening` is true.
- **N3.** The agent is the heartbeat's `primary`, when that is a safe id; else the session itself.
- **N4.** When the session is `away`, its heartbeat is of the present hand-over, and its `primary` is another session that is not away, that agent is on this session too. An agent that took a session over watches it from its own.
- **N5.** `last_active` is the later of the heartbeat and the command.
- **N6.** A session is **closed** when its record has `closed_at`. The list does not say it, and shows whoever is on it. The menu bar counts it neither as open nor as connected.
- **N7.** "Busy" is `working`. The rail's own `working` is another rule (10 minutes, and only while something waits) and is not touched.
- **N8.** `attached` is the queue's `readAttached`, and null for `legacy`. When the attached session is closed, `closed` is true.

### What is looked at, and when (`placed-reviews.ts`, `catalog.ts`)

- **K1. The first ask reads every review,** in slices. Several asks at once share one look; an ask that comes during a look gets the next one.
- **K2. After that, a list builds again only:** a review whose log this server wrote (`touched`), one whose held `meta.json` is another object than last time, one whose document is under the root of a site that was added, changed or removed, and one that K3 finds changed. **New (D7).** Today it looks at every file of every review, and one new site builds every row again.
- **K3. A look** is a stat of the review's log, `review.json` and document, and the document's real path. Each list looks at:
  - the 200 newest reviews, starred and waiting ones first;
  - 200 others in turn, so that 7,300 take under ten minutes, as `review-files.ts` does.
- **K4. Sessions:** one stat of each open session's folder, and of 100 closed ones in turn. The three files are read again when the folder moved, or moved in the last two seconds, or when one could not be read.
- **K5. An old server's records** are read at the first ask and again only when an action describes a review of that session. Nothing writes them any more.
- **K6. A row's project** is worked out with the row, not every minute.
- **K7. An action always looks at the disk** for its own review and the others of its session. So a kept row may be out of date, and a click never acts on it.
- **K8.** A folder review, and one whose document is gone or cannot be served, is placed again whenever it is looked at: what would change the answer is somewhere else.
- **K9.** The same row is the same object from one list to the next. SV6d rests on it.
- **K10. No turn is longer than 20 ms of work** (`TURN_MS`), measured, in place of today's count of units. One file cannot be split, but for a log (F8).

### The list's answer

- **L1.** `{attached, notice, sessions, state_dir, launch}`, the shape of `src/contract/library-list.ts`, in today's key order.
- **L2.** `notice` is `PROTO_CATALOG_UNREADABLE` when `catalog.json` is there and cannot be used. Then no row has a star or a name of the reviewer's.
- **L3.** A session is listed only when it has a review. Its `projects` are its rows', sorted.
- **L4.** When nothing changed, the text is the same.
- **L5. SV6d: only what changed.** The page sends the `stamp` of the list it holds, `?since=<stamp>`. **New (D21).**

  | `since` | Answer |
  | --- | --- |
  | none, not a stamp, of another start of the server, newer than the present one, or older than what is remembered | the whole list, with a `stamp` |
  | a stamp of this server | `stamp`, `since`, `attached`, `notice`, `state_dir`, `launch`, the changed sessions, and `gone`, the ids of sessions that left |

- **L6.** A changed session has all its own fields, but only its changed reviews, and `gone_reviews`, the ids of those that left. The page puts both in order by W6.
- **L7.** A session that left and came back is in `gone` and in `sessions`. The page takes it out first. *Ran:* without that, the comparison stopped at a row that should have been gone.
- **L8.** Sessions that left are remembered, up to 1,000. Then an older stamp gets the whole list.
- **L9.** The answer is built from kept text, a slice at a time.

### Open (`open.ts`)

- **O1. The checks, in this order.** Nothing is named, stamped or queued before the last one.

  | # | Check | Refused with |
  | --- | --- | --- |
  | 1 | the body (B1) | 400 `PROTO_BAD_REQUEST` |
  | 2 | the review is known | 409 `PROTO_NOT_OPENABLE`, "unknown review" |
  | 3 | it is not `missing` | the same, "missing" |
  | 4 | `via-agent`: a hand-over was asked for | the same, "via-agent: …" |
  | 5 | `via-agent`: an agent is attached and listening | 409 `PROTO_NO_AGENT` |
  | 6 | the files and the root are this user's, and there. Not for a read-only worktree copy | 409 `PROTO_NOT_OPENABLE` |
  | 7 | with a hand-over: another agent is on the session, and the reviewer has not confirmed | 409 `PROTO_CONFIRM_NEEDED` |

- **O2. `via-agent`:** a pick-up is queued, `url` is null. That is all Open does.
- **O3. Which review holds the file** (`holderOf`):

  | Answer | Open goes to | Stamps | `held_by` |
  | --- | --- | --- | --- |
  | this review, or none | the file's own address | this review, unless it is retired; and records the main copy of a moved one | null |
  | another review | the address where that one answers, when its site holds the file and is this user's; else the file's own | nothing | its id and name |
  | **cannot tell. New (D11)** | the file's own address | nothing, and a log line | null |

- **O4.** `url` is null, and refused with "the helper is not serving pages", while the pages port is not bound.
- **O5. The hand-over comes last.** Nothing is asked when the attached agent owns the session or is on it. `not_asked` says why nobody was asked: `no_agent`, `queue_full`, `request_pending`, or **`not_written`, new (D12)**: the request could not be written down. The address is answered in each case. *Ran:* today a full disk there fails the whole Open, after the review was stamped.
- **O6. A second click** finds the site, stamps again, and says `request_pending`.
- **O7.** One `catalog open …` line in the log when it opened, none when it was refused.
- **O8.** A turn of the event loop is given away between describing the review, asking who holds the file, and binding. **New (D9).**

### Pick this up and Launch (`hand-over.ts`)

- **H1. The checks, in this order:** the body; the review is known; it is not `missing`; a launch needs a session (`legacy`: 409 `PROTO_NO_LAUNCH`) and, for a `worktree` row, a main copy (the same). Then, for a launch this server runs itself: somebody is on the session and it is not confirmed, `PROTO_CONFIRM_NEEDED`. For anything else: `PROTO_NO_AGENT`; H2; `PROTO_CONFIRM_NEEDED`.
- **H2.** A pick-up of a row that opens, by an agent that has it already, queues nothing and answers `request_id: null`.
- **H3.** Past every refusal, a moved document gets its address, and is stamped unless another review holds it, or it cannot be told.
- **H4.** Then the request is written: ids only.
- **H5. A launch by the server** writes the request, names the session after the document if it has no name, opens the window, and writes the answer. **Once the window is open the answer is "launched".** An answer that cannot be written is owed, and tried again at each list and each request. **New (D13).**
- **H6. A second click** while one waits: `PROTO_REQUEST_PENDING`, and no second window. More than five waiting: `PROTO_QUEUE_FULL`.
- **H7.** A name read off a page never enters the hand-off. (security)

### Star and rename (`actions.ts`)

- **S1.** Both act on every review of the row, looked up when the click arrives.
- **S2. One change of the map, one write** of `catalog.json`. **New (D10).** *Ran:* 31 writes for a fold of 31 today, and a disk that filled at the 11th left the row starred with 21 stars and answered an error.
- **S3.** The page sends the wanted state, not "the other one", so a second click with the same state changes nothing.
- **S4.** A damaged or unreadable `catalog.json` is never written: 500 `PROTO_CATALOG_UNREADABLE`.
- **S5.** A name is cut and cleaned by `cleanName`. Empty takes it away. The answer has the name that was kept.
- **S6.** `{session, name}` names a session's card. `legacy` has no name; both `review` and `session` is a 400; a session that is not there is 409.
- **S7.** A name of the reviewer's never reaches an agent. (security)

### Bodies (`action-bodies.ts`)

- **B1.** A body is `unknown` until its parser has read it. `review` is a safe id. `handoff` and `confirmed` are true only when they are `true`. `starred` is a boolean, `name` a string, `action` one of two. Nothing else is looked at.
- **B2.** The whole body is parsed before the review is looked up. **New (D14):** `{review: "nope", starred: "x"}` is 400, not 409. Both refuse.

### Closing the Library's own idle sessions (`idle-sessions.ts`)

- **I1. Every 15 seconds. A session is closed when all of this is true:**
  - its record says `created_by: "library"`: bare `lahe library` made it;
  - it is open, and `handoff_rev` is 0: nobody took it over;
  - it owns no review;
  - no heartbeat of it has a live process (`monitorAlive`);
  - it was made, and ran its last command, at least 30 minutes ago.
- **I2. It never closes** any other session, one that anything above could not be read for (**new, D4**), or one while a review's owner cannot be told (**new, D4**). *Ran:* today one failed read of `activity.json`, `monitor.json` or of its review's `meta.json` closes it.
- **I3.** The record, the heartbeat and the command are read again just before it closes.
- **I4. What it looks at:** the sessions folder's time; each open Library session; 32 closed ones in turn. A session that is not the Library's is looked at once in the server's life: `created_by` never changes. **New (D15).**
- **I5.** Closing writes `session.json`, then the `closed` line in the wake feed. A close that fails is one log line for each reason, and is tried again at each tick.
- **I6. When it closed the last open session** it writes `stop-when-quiet.json`, as `lahe session close` does, unless the server always runs. **New (D16).** The server then stops by its own rule: two minutes with no open session, no open page and no Library.

### What waits for you (`unread.ts`, `cutoff.ts`)

- **U1. A reply is unread** by the one rule of `src/domain/reply-unread.ts`: a question, a `not_handled`, or one flagged for the reviewer with words in it; not a tool round, not on a card the reviewer closed, and not the reply its `reply.seen` names.
- **U2.** It counts only when it came at or after the cutoff. One with no time never counts.
- **U3. The cutoff** is `seeded_at` in `summary.json`, written once, at the app's first poll ever. A missing or damaged file is written new. **One that cannot be read just now is left alone,** and the held time counts. With none held, the poll is a 500. **New (D3).**
- **U4.** A cutoff that cannot be written, on a full disk, is held in memory, and written on a later beat. **New (D3).** Today the poll fails.
- **U5. A document counts once:** a row with one or more unread replies is one. Not a review that is retired or ended, whose file is gone, or that a gone worktree shows read-only: no page could take the mark away.
- **U6. Taken away by:** opening the card (`reply.seen`), Mark as done, a new comment or a new revision, a newer reply, deleting the item, ending or retiring the review, the file going away. The first five on the next poll, the file within a beat.
- **U7. A restart** keeps the cutoff and every mark: they are on disk. The count is built again (M3).

### The menu's answer (`summary.ts`, `sections.ts`, `kept-parts.ts`)

- **M1.** The fields of `docs/CONTRACTS.md`, 1230 to 1241, none changed and none gone, and one more: `still_reading`. `summary_version` stays 1: the installed app decodes named fields and passes over others (read in `LaheMenuBar.swift` 61 to 98, not run).
- **M2.** Waiting on you is never cut. The other lists show 8 and `more`. The orders stay.
- **M3. `still_reading` is true** while a review has not had its first look since the start, or one known to have changed is not read yet, or a list or the cutoff could not be read and nothing was held. The counts are then too low, or old. **New (D20).**
- **M4. The first look** goes through reviews in the order of their log's time, newest first, so the count is right long before the look ends. **New (D20).** From the start of the server, in slices of 30 ms, and only when `summary.json` is there: with no app nobody reads it.
- **M5. A poll does at most 30 ms of work,** and always at least one piece. A long log is a piece at a time (F8). What is left goes on between other work.
- **M6. Every poll:** a stat of `catalog.json`; the reviews this server wrote to; the reply files of reviews with an item in state `ready`; the window holders, from memory.
- **M7. Every 15 seconds (a beat):** `summary.json`; the lists, when a folder moved; the sessions (as K4); each review with an unread reply, and its document; a fortieth of the others.
- **M8. A reply file that moved** is folded once with `foldOnce`, whether or not a page has the document open. A linked file is passed over. (security)
- **M9. Only the sessions whose reviews changed are folded again.** **New (D19).** Today one changed review folds all 7,300.
- **M10.** A review that cannot be read is left out, with one log line until it reads again. When it was in the answer before, it stays as it was. **New (D1).**
- **M11.** Titles and paths lose control, format and lone surrogate characters and line separators, and are cut at 120 and 200 characters. Outside home only the file's name is shown. (security)
- **M12.** A fold is kept in memory for an hour after its log last grew; the counts stay. **New (D17).** *Ran:* 26 MB of heap for 3,000 reviews with 24 MB of logs today.

### What is written, and a stop half way

| Act | Writes, in order | Stopped, or refused, half way |
| --- | --- | --- |
| List, describe | nothing | |
| Summary | `summary.json`, once ever; what folding a reply writes (SV4) | U4 |
| Open | `sites.json` for a new site; the stamp: log, then `meta.json` (SV5b2); the request | Named and not stamped: the next Open stamps. Request not written: D12 |
| Star, rename | `catalog.json`, beside and renamed | The old file, whole |
| Pick this up | as Open for a moved document; the request | Not asked; ask again |
| Launch | the request; `session.json`; two files under `launches/`; the answer | Request only: it waits for 30 minutes, then expires, and the row says so. Window open and no answer: D13 |
| Closing an idle session | `session.json`; the wake feed; `stop-when-quiet.json` | Closed with no wake line: the monitor sees `closed_at` itself. No ask: the server stays up, as today |

Files made by hand or by an older build: G4.

## 3. Callers

Every use of every export in `src`, `scripts` and `docs`, found by search and read. All go through the forwarders. **Edit** marks a call that changes. The TypeScript calls were compiled against section 4 with these arguments.

| Caller | Call | Arguments |
| --- | --- | --- |
| **The reader** | | |
| `index.js:630` | `createReader(Object.assign({ dir, pidAlive: opts.pidAlive, pages: catalogSiteTools }, queueInputs(catalogQueue)))` | `opts.pidAlive` is `undefined` but in tests. **Edit:** `createReader({ dir, pidAlive, pages, queue: catalogQueue })` |
| `index.js:270` | none today | **Edit:** `if (catalogReaderInstance) catalogReaderInstance.touched(reviewId)`. The log is made before the reader, so the variable moves up, as `summary` did |
| `status.js:905` | `createReader({ dir, pages: sitePages(dir, readyOf(dir)).tools })`, then `describeReview(request.review, nowMs)` | reads `kind`, `origin`, `display_name`, `path`, `candidate`; hands the whole to `launchRoot` and `handoffFor` |
| `session.js:618` | `createReader({ dir }).describeReview(args.fromReview, opts.now)` | the review is what was typed: any text, so an unsafe id is `null`. `opts.now` may be `undefined`. Reads `session`, `display_name` |
| `library.js:391` | `createReader({ dir }).describeReview(request.review, nowMs)` | reads `kind`, `path`, `verified_path`, `review`, `candidate` |
| `catalog_actions.js:128, 291`, then `action-parts` and `open.ts` | `describeReview(id, nowMs)`; `list(nowMs)` | the id is checked, or comes from `holderOf` |
| `summary.js`, then SV6c | `reviewIds()`, `reviewPart(id, { since })`, `foldParts(parts)`, `sessionIds()`, `sessionAt(id, nowMs)`, `sessionKey(id)` | **Edit** in SV6a: `reviewPart(id)` has no second argument and no `unread` |
| `docs/features/20261012.01_menu_bar_app/scripts/time_catalog.js` | `createReader({ dir })` | history; left |
| **The actions** | | |
| `index.js:635` | `createCatalogActions({ dir, reader, queue, store, sessions, pages, pidAlive, uid: opts.uid, log })` | **Edit:** `alwaysOn: alwaysOn` |
| `routes.js:867-881`, `http/library-routes.ts` **[SV5b3]** | `list(deps.now())`; `open`, `star`, `rename`, `request` with `(request.body, deps.now())` | today `request.body \|\| {}`. The parsers take anything, so the builder hands on `request.body` as it is. **Edit** in SV6d: `list(deps.now(), request.query["since"] ?? null)` |
| `routes.js:992`, `summaryOpen` **[SV5b3]** | `open({ review, handoff: false }, deps.now())` | turns `PROTO_NOT_OPENABLE` into `url: null`, and hands on any other refusal |
| `index.js:1261` | `sweepLibrarySessions(atMs)` | a number, or the server's clock |
| **The summary** | | |
| `index.js:650` | `createSummary({ log, foldReplies, dir, reader, reviews, now, version, startedAt, alwaysOn, libraryUrl })` | `foldReplies(id)` is `projection.foldOnce(deps, id)` |
| `index.js:271, 1254, 1401` | `touched(reviewId)`, `warm()`, `stop()` | |
| `routes.js:978`, `summaryRead` **[SV5b3]** | `read()` | synchronous, and stays so |
| **Changed by this slice, called elsewhere** | | |
| `LibrarySites.holderOf` | only the actions | **Edit** (D11) |
| `CatalogStore.setStar`, `setName` | only the actions, and tests | **Edit** (D10). `lahe session name` calls the session store's `setName`, another function |
| `RequestQueue.requestFor` | only tests | dropped |
| `CATALOG.WORKING_MS` | `liveness.ts` only | dropped with D6 |

**Who else reads the files.** `catalog.json`: only `library/store.ts`. `summary.json`: only the summary. `monitor.json` and `activity.json`: `liveness.ts`'s callers, `codex_monitor.js:92` and `monitor.js:230` with 45 seconds of their own (CLI slice). `stop-when-quiet.json`: `self-stop.ts` reads it; `session.js:212` writes it with a copy of `stop-ask.ts`, which the CLI slice drops.

**Correction to the brief.** There is no `src/domain/liveness.ts`. The shared rule is `isListening` and `monitorAlive` in `src/server/sessions/liveness.ts`. The queue uses it since SV5a. The rail uses `livenessFrom` there. `presence`, in the same file, is the one that still counts 45 seconds.

## 4. Module design

SV1's to SV5b's rules hold. `fs` is a default import, called through the object. What comes off the disk or the wire is `unknown` until parsed. Stored and sent keys keep their snake_case.

Everything below compiled together under the repo's strict settings, with SV5b3's `route-types.ts` as a stub, and passes ESLint. Where a function has no body here, the builder writes it.

Six choices carry the design:

- **`Found<T>` has four states,** so "cannot tell" cannot be read as "none" by leaving out a check. `reviewIds()` and `sessionIds()` answer `null` for it.
- **The reader is handed to the actions and to the summary.** Both compile against `listed-parts.ts`, which today's JavaScript reader already fits. That is what lets SV6a, SV6b and SV6c be built at the same time.
- **A generator reads one review** (`reading`, `counting`): it gives way after each piece of a long log. The list runs it with turns in between; the summary runs it until its 30 ms are over. Same code, same answer.
- **A row that did not change is the same object.** So what is sent to the page is found by comparing objects, not texts.
- **`describeReview` never trusts what is kept.** It places its own review and the others of its session again (K7).
- **One reader in the server.** The summary's first look fills the list's rows, and the other way round.

How `placed-reviews.ts` finds what a new site touches: it keeps, for each site name, the text of the fields that decide a plan (`root`, `mode`, `entry`, `mounts`, `main_checkout`, `worktree_root`), and compares when `sites.index()` is another object. Entries are changed in place, so comparing the entries themselves finds nothing. Then it takes the reviews whose document is under a changed root, by the paths it holds.

`look(near)` yields when its turn is used up. Its result is the whole map of placed reviews.

In `open.ts` the turn of O8 is `await new Promise((resolve) => { setImmediate(resolve); })`. After each, nothing read before is used again but the description, whose files the next step checks itself.

#### `src/server/library/sites.ts`, `store.ts`, `src/server/store/review-files.ts`: what changes

```ts
// sites.ts, SV6b
export type FoundHolder =
  | { readonly known: true; readonly review: string | null }
  | { readonly known: false; readonly why: string };
// in LibrarySites: holderOf(file: string): FoundHolder;

// store.ts, SV6b
// in CatalogStore, in place of setStar and setName:
//   setStars(reviewIds: readonly string[], starred: boolean, at: string): CatalogRead;
//   setNames(reviewIds: readonly string[], name: string): NameWritten;

// review-files.ts, SV6a
export function reviewIds(dir: string): readonly string[] | null;
export function cannotTell(dir: string): boolean;
```

`owners` for the sweep is `() => (cannotTell(dir) ? null : new Set(read(dir).map(…agent_session_id…)))`. Until SV6a is merged, SV6b uses `isHeld(dir)`, `read(dir)` and today's `createReviewOwners` for a process that holds nothing, as `catalog_actions.js:597-612` does.

### SV6-0

#### `src/server/store/found-file.ts`

```ts
import fs from "node:fs";
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";

export type Found<T> =
  | { readonly state: "read"; readonly value: T }
  | { readonly state: "none" }
  | { readonly state: "damaged" }
  | { readonly state: "unreadable"; readonly why: string };

export type ReadText = (file: string, encoding: "utf8") => string;

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : null;
}

export function isMissing(error: unknown): boolean {
  const code = codeOf(error);
  return code === "ENOENT" || code === "ENOTDIR";
}

export function whyOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function findJson(file: string, readFile: ReadText = (name, encoding) => fs.readFileSync(name, encoding)): Found<JsonObject> {
  let text: string;
  try {
    text = readFile(file, "utf8");
  } catch (error) {
    if (isMissing(error)) return { state: "none" };
    return codeOf(error) === "EISDIR" ? { state: "damaged" } : { state: "unreadable", why: whyOf(error) };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { state: "damaged" };
  }
  return isJsonObject(value) ? { state: "read", value } : { state: "damaged" };
}
```

### Types for SV6a, SV6b and SV6c

#### `src/server/library/listed-parts.ts`

```ts
import type { FoldKind, Openable, ReviewKind, WatchingAgent } from "../../contract/library-list.ts";
import type { SiteMode } from "../sites/site-entry.ts";
import type { OldServerRecord } from "./site-plan.ts";

export interface CountedPage {
  readonly title: string | null;
  readonly path: string | null;
  readonly count: number;
}

export interface ReviewCounts {
  readonly title: string | null;
  readonly pages: readonly CountedPage[];
  readonly waiting: number;
  readonly ready: number;
  readonly total: number;
  readonly ended: boolean;
}

export interface ReviewFacts {
  readonly id: string;
  readonly unreadable: boolean;
  readonly sessionId: string;
  readonly createdMs: number | null;
  readonly lastMs: number;
  readonly countsAsOfMs: number | null;
  readonly summary: ReviewCounts;
  readonly docPath: string | null;
  readonly sourcePath: string | null;
  readonly servedPath: string | null;
  readonly notes: boolean;
  readonly retired: boolean;
  readonly origins: readonly string[];
}

export interface PlacedSite {
  readonly mode: SiteMode | null;
  readonly root: string | null;
  readonly file: string | null;
  readonly contained?: boolean | undefined;
  readonly url_path: string;
  readonly name: string | null;
  readonly address: string | null;
  readonly worktree: boolean;
  readonly moved?: boolean | undefined;
  readonly mounts?: Readonly<Record<string, string>> | undefined;
}

export interface PlacedReview {
  readonly info: ReviewFacts;
  readonly kind: ReviewKind;
  readonly openable: Openable;
  readonly origin: string | null;
  readonly candidate: string | null;
  readonly site: PlacedSite | null;
  readonly record: OldServerRecord | null;
  readonly unreadable: boolean;
  readonly foldable: boolean;
}

export interface Unread {
  readonly count: number;
  readonly questions: number;
  readonly newest_at: string | null;
}

export interface SummaryPart extends PlacedReview {
  readonly unread: Unread;
}

export interface LibraryRow<Part extends PlacedReview = PlacedReview> {
  readonly parts: readonly Part[];
  readonly lead: Part;
  readonly foldKind?: FoldKind | undefined;
  readonly folder?: string | undefined;
  readonly title: string | null;
  readonly file: string | null;
  readonly folderName: string | null;
  readonly pathHint: string | null;
  readonly docHint: string | null;
  readonly displayName: string;
  readonly starred: boolean;
  readonly customName: string | null;
}

export interface SessionRows<Part extends PlacedReview = PlacedReview> {
  readonly id: string;
  readonly state: string;
  readonly rows: readonly LibraryRow<Part>[];
  readonly customName: string | null;
}

export interface FoldedRows<Part extends PlacedReview = PlacedReview> {
  readonly sessions: readonly SessionRows<Part>[];
  readonly notice: "PROTO_CATALOG_UNREADABLE" | null;
  readonly sessionNames: Readonly<Partial<Record<string, string>>>;
}

export interface DescribedReview {
  readonly review: string;
  readonly session: string;
  readonly display_name: string;
  readonly title: string | null;
  readonly path: string | null;
  readonly kind: ReviewKind;
  readonly openable: Openable;
  readonly candidate: string | null;
  readonly origin: string | null;
  readonly site: PlacedSite | null;
  readonly served_path: string | null;
  readonly verified_path: string | null;
  readonly watching: WatchingAgent | null;
  readonly retired: boolean;
  readonly last: string;
  readonly fold: readonly string[];
}

export interface SessionNow {
  readonly id: string;
  readonly closed: boolean;
  readonly name: string | null;
  readonly started_at: string | null;
  readonly watching: WatchingAgent | null;
  readonly key: string;
  readonly settled: boolean;
}
```

### SV6a

#### `src/server/library/review-facts.ts`

```ts
import type { ReviewMeta } from "../store/review-files.ts";
import type { ReadText } from "../store/found-file.ts";
import type { OwnPages } from "./own-page.ts";
import type { ReviewFacts } from "./listed-parts.ts";

export const LOG_PIECE_BYTES: number = 256 * 1024;

export interface ReadReview {
  readonly facts: ReviewFacts;
  readonly certain: boolean;
}

export interface ReviewReader {
  keyOf(id: string): string;
  reading(id: string, meta: ReviewMeta | null): Generator<undefined, ReadReview>;
}

export interface ReviewReaderOptions {
  readonly dir: string;
  readonly ownPages: OwnPages;
  readonly readFile?: ReadText | undefined;
}

export function createReviewReader(options: ReviewReaderOptions): ReviewReader;
```

#### `src/server/library/last-worked.ts`

```ts
export function newestWorkIn(file: string, size: number): number | null;
```

#### `src/server/library/own-page.ts`

```ts
import type { ReviewCounts } from "./listed-parts.ts";

export interface OwnPages {
  first(counts: ReviewCounts, servedPath: string | null, sourcePath: string | null): ReviewCounts;
}

export function createOwnPages(): OwnPages;
```

#### `src/server/library/document-checks.ts`

```ts
import type { ReadText } from "../store/found-file.ts";

export interface WorktreePath {
  readonly repo: string;
  readonly root: string;
  readonly rest: string | null;
}

export function worktreeOf(file: string): WorktreePath | null;
export function mainCopyOf(file: string): string | null;
export function ownScriptLineFile(file: string | null, reviewId: string, readFile?: ReadText): string | null;
export function pageFileIn(folder: string, urlPath: string | null): string | null;
```

#### `src/server/library/projects.ts`

```ts
export interface Project {
  readonly name: string;
  readonly root: string;
}

export interface Projects {
  of(file: string | null): Project | null;
  shown(file: string | null): string | null;
  hint(folder: string | null): string | null;
  forget(): void;
}

export function createProjects(home: string): Projects;
```

#### `src/server/library/old-servers.ts`

```ts
import type { OldServerRecord } from "./site-plan.ts";

export interface OldServers {
  readonly records: readonly OldServerRecord[];
  readonly bad: boolean;
}

export interface OldServersSeen {
  of(sessionId: string): OldServers;
  again(sessionId: string): void;
}

export function createOldServers(dir: string): OldServersSeen;
export function covering(records: readonly OldServerRecord[], file: string): OldServerRecord | null;
```

#### `src/server/library/placing.ts`

```ts
import type { PlacedReview, ReviewFacts } from "./listed-parts.ts";
import type { OldServers } from "./old-servers.ts";
import type { SessionFacts } from "./sessions-seen.ts";
import type { LibrarySites } from "./sites.ts";

export interface PlacedWith {
  readonly session: SessionFacts["state"];
  readonly servers: OldServers;
}

export function placeReview(facts: ReviewFacts, on: PlacedWith, sites: LibrarySites): PlacedReview;
```

#### `src/server/library/sessions-seen.ts`

```ts
import type { AwayAgent, WatchingAgent } from "../../contract/library-list.ts";
import type { SessionNow } from "./listed-parts.ts";

export const CLOSED_A_LOOK = 100;

export type AgentOnSession =
  | { readonly state: "none" }
  | { readonly state: "watching"; readonly agent: WatchingAgent }
  | { readonly state: "away"; readonly agent: AwayAgent };

export interface SessionFacts {
  readonly state: "ok" | "bad" | "missing";
  readonly closed: boolean;
  readonly name: string | null;
  readonly nameFromPage: boolean;
}

export interface SessionsSeen {
  ids(): readonly string[] | null;
  look(ids: Iterable<string>): void;
  factsOf(id: string): SessionFacts;
  agentOn(id: string, nowMs: number): AgentOnSession;
  sessionAt(id: string, nowMs: number): SessionNow;
  keyOf(id: string): string;
}

export interface SessionsSeenOptions {
  readonly dir: string;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
}

export function createSessionsSeen(options: SessionsSeenOptions): SessionsSeen;
```

#### `src/server/library/placed-reviews.ts`

```ts
import type { PlacedReview } from "./listed-parts.ts";
import type { OldServersSeen } from "./old-servers.ts";
import type { ReviewReader } from "./review-facts.ts";
import type { SessionsSeen } from "./sessions-seen.ts";
import type { LibrarySites } from "./sites.ts";

export const NEAR_REVIEWS = 200;
export const TURN_REVIEWS = 200;
export const TURN_MS = 20;

export interface PlacedReviews {
  touched(id: string): void;
  ids(): readonly string[] | null;
  now(id: string): PlacedReview;
  held(id: string): PlacedReview | null;
  look(near: Iterable<string>): AsyncGenerator<undefined, ReadonlyMap<string, PlacedReview>>;
}

export interface PlacedReviewsOptions {
  readonly dir: string;
  readonly reader: ReviewReader;
  readonly sessions: SessionsSeen;
  readonly servers: OldServersSeen;
  readonly sites: LibrarySites;
  readonly clock?: (() => number) | undefined;
}

export function createPlacedReviews(options: PlacedReviewsOptions): PlacedReviews;
```

#### `src/server/library/fold-rows.ts`

```ts
import type { CatalogRead } from "./store.ts";
import type { FoldedRows, PlacedReview } from "./listed-parts.ts";
import type { Projects } from "./projects.ts";
import type { SessionFacts } from "./sessions-seen.ts";

export function foldRows<Part extends PlacedReview>(
  parts: Iterable<Part>,
  names: CatalogRead,
  projects: Projects,
  stateOf: (sessionId: string) => SessionFacts["state"]
): FoldedRows<Part>;
```

#### `src/server/library/row-answer.ts`

```ts
import type { ListedRequest, ListedReview } from "../../contract/library-list.ts";
import type { LibraryRow, PlacedReview } from "./listed-parts.ts";
import type { Projects } from "./projects.ts";

export function pageSource(placed: PlacedReview, urlPath: string | null, projects: Projects): string | null;
export function rowAnswer(row: LibraryRow, request: ListedRequest | null, projects: Projects): ListedReview;
```

#### `src/server/library/catalog.ts`

```ts
import type { LibraryList } from "../../contract/library-list.ts";
import type { PlacedReviews } from "./placed-reviews.ts";
import type { Projects } from "./projects.ts";
import type { RequestQueue } from "./requests.ts";
import type { SessionsSeen } from "./sessions-seen.ts";
import type { CatalogRead } from "./store.ts";

export type ListedReviews = Omit<LibraryList, "state_dir" | "launch">;

export interface Catalog {
  list(nowMs: number): Promise<ListedReviews>;
}

export interface CatalogOptions {
  readonly placed: PlacedReviews;
  readonly sessions: SessionsSeen;
  readonly projects: Projects;
  readonly names: () => CatalogRead;
  readonly queue: Pick<RequestQueue, "requestsAt" | "readAttached">;
}

export function createCatalog(options: CatalogOptions): Catalog;
```

#### `src/server/library/reader.ts`

```ts
import type { ReadText } from "../store/found-file.ts";
import type { Catalog } from "./catalog.ts";
import type { DescribedReview, FoldedRows, PlacedReview, SessionNow } from "./listed-parts.ts";
import type { RequestQueue } from "./requests.ts";
import type { LibrarySites } from "./sites.ts";

export interface LibraryReader extends Catalog {
  describeReview(reviewId: string, nowMs?: number): DescribedReview | null;
  touched(reviewId: string): void;
  reviewIds(): readonly string[] | null;
  reviewPart(reviewId: string): PlacedReview;
  foldParts<Part extends PlacedReview>(parts: readonly Part[]): FoldedRows<Part>;
  sessionIds(): readonly string[] | null;
  sessionAt(sessionId: string, nowMs: number): SessionNow;
  sessionKey(sessionId: string): string;
}

export interface LibraryReaderOptions {
  readonly dir: string;
  readonly home?: string | undefined;
  readonly readFile?: ReadText | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly pages?: LibrarySites | undefined;
  readonly queue?: Pick<RequestQueue, "requestsAt" | "readAttached"> | undefined;
}

export function createReader(options: LibraryReaderOptions): LibraryReader;
```

### SV6b

#### `src/server/library/action-bodies.ts`

```ts
import type { HandOver } from "../../contract/library-list.ts";
import type { SafeId } from "../../contract/safe-id.ts";

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly detail: string };
export interface OpenBody {
  readonly review: SafeId;
  readonly handoff: boolean;
  readonly confirmed: boolean;
}
export interface StarBody {
  readonly review: SafeId;
  readonly starred: boolean;
}
export type RenameBody =
  | { readonly kind: "review"; readonly review: SafeId; readonly name: string }
  | { readonly kind: "session"; readonly session: SafeId; readonly name: string };
export interface RequestBody {
  readonly review: SafeId;
  readonly action: HandOver;
  readonly confirmed: boolean;
}
export function parseOpen(body: unknown): Parsed<OpenBody>;
export function parseStar(body: unknown): Parsed<StarBody>;
export function parseRename(body: unknown): Parsed<RenameBody>;
export function parseRequest(body: unknown): Parsed<RequestBody>;
```

#### `src/server/library/action-parts.ts`

```ts
import type { FailureCode } from "../../contract/failures.ts";
import type { CatalogLogAction } from "../../contract/library.ts";
import type { Failed } from "../http/route-types.ts";
import type { SessionStore } from "../sessions/agent-sessions.ts";
import type { Launcher } from "./launch.ts";
import type { DescribedReview } from "./listed-parts.ts";
import type { AttachedNow, RequestQueue } from "./requests.ts";
import type { LibrarySites } from "./sites.ts";

export interface ActionParts {
  readonly dir: string;
  readonly reader: { describeReview(reviewId: string, nowMs: number): DescribedReview | null };
  readonly queue: Pick<RequestQueue, "append" | "answer" | "readAttached">;
  readonly sessions: Pick<SessionStore, "read" | "setName">;
  readonly pages: LibrarySites;
  readonly launcher: Launcher;
  readonly log: (line: string, nowMs: number) => void;
  readonly uid: number | null;
  readonly statFile: (file: string) => { readonly uid: number };
}

export function failed(code: FailureCode, detail?: string): Failed;
export function badBody(detail: string): Failed;
export function logAction(parts: ActionParts, action: CatalogLogAction, described: DescribedReview, nowMs: number): void;
export function liveAgent(parts: ActionParts, nowMs: number): AttachedNow | null;
export function watchedByAnother(described: DescribedReview, agent: AttachedNow | null): boolean;
export function alreadyTheirs(described: DescribedReview, agent: AttachedNow | null): boolean;
export function ownedByUser(parts: ActionParts, described: DescribedReview): boolean;
```

#### `src/server/library/open.ts`

```ts
import type { NotAsked } from "../../contract/library-list.ts";
import type { Answered, Failed } from "../http/route-types.ts";
import type { OpenBody } from "./action-bodies.ts";
import type { ActionParts } from "./action-parts.ts";

export interface OpenedBody {
  readonly url: string | null;
  readonly request_id: string | null;
  readonly not_asked: NotAsked | null;
  readonly held_by: { readonly review: string; readonly name: string } | null;
  readonly retired: boolean;
}

export function openReview(parts: ActionParts, body: OpenBody, nowMs: number): Promise<(Answered & { readonly body: OpenedBody }) | Failed>;
```

#### `src/server/library/hand-over.ts`

```ts
import type { HandOver } from "../../contract/library-list.ts";
import type { Answered, Failed } from "../http/route-types.ts";
import type { RequestBody } from "./action-bodies.ts";
import type { ActionParts } from "./action-parts.ts";
import type { DescribedReview } from "./listed-parts.ts";
import type { NewAnswer } from "./requests.ts";

export type Asked =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly code: "PROTO_REQUEST_PENDING" | "PROTO_QUEUE_FULL" | "PROTO_BAD_REQUEST"; readonly detail?: string }
  | { readonly ok: false; readonly code: "not_written"; readonly detail: string };

export interface OwedAnswers {
  answer(answer: NewAnswer, nowMs: number): void;
  settle(nowMs: number): void;
}

export function createOwedAnswers(parts: ActionParts): OwedAnswers;
export function ask(parts: ActionParts, action: HandOver, described: DescribedReview, forWhom: string, nowMs: number): Asked;
export function settleMoved(parts: ActionParts, described: DescribedReview, nowMs: number): Failed | null;
export function requestReview(parts: ActionParts, owed: OwedAnswers, body: RequestBody, nowMs: number): Promise<Answered | Failed>;
```

#### `src/server/library/actions.ts`

```ts
import type { NotAsked } from "../../contract/library-list.ts";
import type { Outcome } from "../http/route-types.ts";
import type { SessionStore } from "../sessions/agent-sessions.ts";
import type { ActionParts } from "./action-parts.ts";
import type { Catalog } from "./catalog.ts";
import type { Swept } from "./idle-sessions.ts";
import type { Launcher } from "./launch.ts";
import type { RequestQueue } from "./requests.ts";
import type { LibrarySites } from "./sites.ts";
import type { CatalogStore } from "./store.ts";

export const NOT_ASKED: { readonly NO_AGENT: "no_agent"; readonly QUEUE_FULL: "queue_full"; readonly REQUEST_PENDING: "request_pending"; readonly NOT_WRITTEN: "not_written" } = {
  NO_AGENT: "no_agent",
  QUEUE_FULL: "queue_full",
  REQUEST_PENDING: "request_pending",
  NOT_WRITTEN: "not_written"
} satisfies Record<string, NotAsked>;

export interface CatalogActions {
  list(nowMs: number, since?: string | null): Promise<Outcome>;
  open(body: unknown, nowMs: number): Promise<Outcome>;
  star(body: unknown, nowMs: number): Outcome;
  rename(body: unknown, nowMs: number): Outcome;
  request(body: unknown, nowMs: number): Promise<Outcome>;
  sweepLibrarySessions(nowMs: number): Promise<Swept>;
}

export interface CatalogActionsOptions {
  readonly dir: string;
  readonly reader: Catalog & ActionParts["reader"];
  readonly queue: RequestQueue;
  readonly store: CatalogStore;
  readonly sessions: SessionStore;
  readonly pages: LibrarySites;
  readonly log: (line: string, nowMs: number) => void;
  readonly launcher?: Launcher | undefined;
  readonly alwaysOn?: boolean | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly uid?: number | null | undefined;
  readonly statFile?: ActionParts["statFile"] | undefined;
}

export function createCatalogActions(options: CatalogActionsOptions): CatalogActions;
```

#### `src/server/system/stop-ask.ts`

```ts
import { stopWhenQuietPath, writeAtomic } from "../store/state-dir.ts";

export function askStopWhenQuiet(dir: string, nowMs: number, why: string): boolean {
  try {
    writeAtomic(stopWhenQuietPath(dir), JSON.stringify({ asked_at: new Date(nowMs).toISOString(), why }, null, 2) + "\n");
    return true;
  } catch {
    return false;
  }
}
```

#### `src/server/library/idle-sessions.ts`

```ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CATALOG } from "../../contract/library.ts";
import { isSafeId } from "../../contract/safe-id.ts";
import type { AgentSession, SessionStore } from "../sessions/agent-sessions.ts";
import { handoffRev, monitorAlive, pidAlive } from "../sessions/liveness.ts";
import { findJson, whyOf } from "../store/found-file.ts";
import type { Found, ReadText } from "../store/found-file.ts";
import { activityPath, agentSessionsRoot, monitorPath } from "../store/state-dir.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import { askStopWhenQuiet } from "../system/stop-ask.ts";

export const SESSIONS_A_TURN = 50;
export const CLOSED_A_TICK = 32;

const SETTLE_MS = 2000;

export interface IdleSessionsOptions {
  readonly dir: string;
  readonly sessions: Pick<SessionStore, "read" | "close">;
  readonly owners: () => ReadonlySet<string> | null;
  readonly log: (line: string, nowMs: number) => void;
  readonly alwaysOn?: boolean | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly readFile?: ReadText | undefined;
}

export interface Swept {
  readonly closed: readonly string[];
  readonly kept: readonly string[];
}

export interface IdleSessions {
  sweep(nowMs: number): Promise<Swept>;
}

type Seen = "another's" | { readonly key: string; readonly session: AgentSession };
type Verdict = "close" | "keep" | "not-ours";

function textAt(found: Found<JsonObject>): string | undefined {
  const at = found.state === "read" ? found.value["at"] : undefined;
  return typeof at === "string" ? at : undefined;
}

export function createIdleSessions(options: IdleSessionsOptions): IdleSessions {
  const { dir, sessions } = options;
  const alive = options.pidAlive ?? pidAlive;
  const root = agentSessionsRoot(dir);
  const seen = new Map<string, Seen>();
  const refused = new Map<string, string>();
  let rootKey: string | null = null;
  let ids: readonly string[] = [];
  let turn = 0;

  function listed(): readonly string[] {
    const stat = fs.statSync(root, { throwIfNoEntry: false });
    if (stat === undefined) return [];
    const key = Date.now() - stat.mtimeMs > SETTLE_MS ? String(stat.mtimeMs) + ":" + String(stat.ino) : null;
    if (key !== null && key === rootKey) return ids;
    const entries = fs.readdirSync(root, { withFileTypes: true });
    ids = entries.filter((entry) => entry.isDirectory() && isSafeId(entry.name)).map((entry) => entry.name);
    rootKey = key;
    const here = new Set(ids);
    for (const id of seen.keys()) if (!here.has(id)) seen.delete(id);
    return ids;
  }

  function look(id: string): AgentSession | null {
    const held = seen.get(id);
    if (held === "another's") return null;
    const stat = fs.lstatSync(path.join(root, id, "session.json"), { throwIfNoEntry: false });
    if (stat === undefined) return null;
    const key = [stat.size, stat.mtimeMs, stat.ctimeMs, stat.ino].join(":");
    if (held?.key === key) return held.session;
    let session: ReturnType<SessionStore["read"]>;
    try {
      session = sessions.read(id);
    } catch {
      return null;
    }
    if (session === null || session.synthetic === true) return null;
    if (session.created_by !== CATALOG.CREATED_BY_LIBRARY) {
      seen.set(id, "another's");
      return null;
    }
    seen.set(id, { key, session });
    return session;
  }

  function dueThisTick(): readonly string[] {
    const all = listed();
    const closed = all.filter((id) => {
      const held = seen.get(id);
      return held !== undefined && held !== "another's" && Boolean(held.session.closed_at);
    });
    const from = closed.length === 0 ? 0 : turn % closed.length;
    turn = from + CLOSED_A_TICK;
    const waits = new Set([...closed.slice(from), ...closed.slice(0, from)].slice(CLOSED_A_TICK));
    return all.filter((id) => seen.get(id) !== "another's" && !waits.has(id));
  }

  function quietSince(session: AgentSession, commandAt: string | undefined): number {
    const times = [session.created_at, commandAt].map((at) => Date.parse(at ?? "")).filter((at) => !Number.isNaN(at));
    return Math.max(0, ...times);
  }

  function verdictOn(session: AgentSession, nowMs: number): Verdict {
    if (session.closed_at || handoffRev(session) > 0) return "not-ours";
    const beat = findJson(monitorPath(dir, session.id), options.readFile);
    const command = findJson(activityPath(dir, session.id), options.readFile);
    if (beat.state === "unreadable" || command.state === "unreadable") return "keep";
    if (beat.state === "read") {
      const { pid, handoff_rev: rev } = beat.value;
      const heard = { ...(typeof pid === "number" ? { pid } : {}), ...(typeof rev === "number" ? { handoff_rev: rev } : {}), at: textAt(beat) };
      if (monitorAlive(heard, 0, alive, nowMs - os.uptime() * 1000)) return "keep";
    }
    return nowMs - quietSince(session, textAt(command)) < CATALOG.LIBRARY_SESSION_IDLE_MS ? "keep" : "close";
  }

  function closes(id: string, nowMs: number): boolean {
    try {
      const latest = sessions.read(id);
      if (latest === null || latest.synthetic === true || verdictOn(latest, nowMs) !== "close") return false;
      sessions.close(id);
    } catch (error) {
      const why = whyOf(error);
      if (refused.get(id) !== why) options.log("Library sweep could not close idle Library session " + id + ": " + why, nowMs);
      refused.set(id, why);
      return false;
    }
    refused.delete(id);
    options.log("Library sweep closed session " + id + ": started by lahe library, no reviews, quiet", nowMs);
    return true;
  }

  function isLastOpen(): boolean {
    try {
      return listed().every((id) => Boolean(sessions.read(id)?.closed_at));
    } catch {
      return false;
    }
  }

  async function sweep(nowMs: number): Promise<Swept> {
    const closed: string[] = [];
    const kept: string[] = [];
    let owning: ReadonlySet<string> | null | undefined;
    let due: readonly string[];
    try {
      due = dueThisTick();
    } catch {
      return { closed, kept };
    }
    for (const [index, id] of due.entries()) {
      if ((index + 1) % SESSIONS_A_TURN === 0) {
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      }
      const session = look(id);
      if (session === null) continue;
      const verdict = verdictOn(session, nowMs);
      if (verdict === "not-ours") continue;
      if (verdict === "keep") {
        kept.push(id);
        continue;
      }
      owning ??= options.owners();
      if (owning === null) kept.push(id);
      else if (!owning.has(id)) (closes(id, nowMs) ? closed : kept).push(id);
    }
    if (closed.length > 0 && options.alwaysOn !== true && isLastOpen()) {
      askStopWhenQuiet(dir, nowMs, "the Library closed the last open agent session, which was quiet");
    }
    return { closed, kept };
  }

  return { sweep };
}
```

### SV6c

#### `src/contract/menu-summary.ts`

```ts
export interface WaitingDocument {
  readonly review: string;
  readonly title: string;
  readonly path_hint: string;
  readonly open: boolean;
  readonly questions: number;
  readonly unread: number;
  readonly newest_at: string;
}
export interface MenuRow {
  readonly review: string;
  readonly title: string;
  readonly path_hint: string;
}
export interface ConnectedSession {
  readonly session: string;
  readonly name: string;
  readonly presence: "listening" | "working";
  readonly last_heard_at: string;
  readonly review: string | null;
}
export interface Capped<T> {
  readonly more: number;
  readonly items: readonly T[];
}
export interface MenuSections {
  readonly waiting_on_you: { readonly count: number; readonly documents: readonly WaitingDocument[] };
  readonly waiting_on_agents: { readonly count: number; readonly more: number; readonly documents: readonly (MenuRow & { readonly waiting: number })[] };
  readonly open_documents: Capped<MenuRow & { readonly focused: boolean }> & { readonly count: number };
  readonly sessions: { readonly open: number; readonly connected: Capped<ConnectedSession> & { readonly count: number } };
  readonly recent: Capped<MenuRow & { readonly last: string }>;
}
export interface MenuSummary extends MenuSections {
  readonly summary_version: 1;
  readonly generated_at: string;
  readonly still_reading: boolean;
  readonly helper: { readonly version: string; readonly started_at: string; readonly always_on: boolean };
  readonly library_url: string;
}
```

#### `src/server/menu-bar/menu-text.ts`

```ts
export const MENU_TITLE_MAX = 120;
export const MENU_PATH_HINT_MAX = 200;
export function menuText(value: unknown, max: number): string | null;
```

#### `src/server/menu-bar/cutoff.ts`

```ts
import type { ReadText } from "../store/found-file.ts";

export const SUMMARY_FILE = "summary.json";
export interface Cutoff {
  held(): number | null;
  at(nowMs: number): number;
}
export function createCutoff(options: { readonly dir: string; readonly log: (line: string) => void; readonly readFile?: ReadText | undefined }): Cutoff;
```

#### `src/server/menu-bar/unread.ts`

```ts
import type { Unread } from "../library/listed-parts.ts";

export const LOG_PIECE_BYTES: number = 256 * 1024;
export const FOLD_KEPT_MS: number = 60 * 60 * 1000;
export interface UnreadReplies {
  counting(reviewId: string, sinceMs: number): Generator<undefined, Unread>;
  forget(reviewId: string): void;
}
export function createUnreadReplies(options: { readonly dir: string; readonly now: () => number }): UnreadReplies;
```

#### `src/server/menu-bar/reply-watch.ts`

```ts
export interface ReplyWatch {
  fold(ready: Iterable<string>, due: () => boolean): readonly string[];
  forget(reviewId: string): void;
}
export interface ReplyWatchOptions {
  readonly dir: string;
  readonly foldReplies: (reviewId: string) => unknown;
  readonly log: (line: string) => void;
}
export function createReplyWatch(options: ReplyWatchOptions): ReplyWatch;
```

#### `src/server/menu-bar/kept-parts.ts`

```ts
import type { LibraryReader } from "../library/reader.ts";
import type { SummaryPart } from "../library/listed-parts.ts";
import type { UnreadReplies } from "./unread.ts";

export const FULL_PASS_BEATS = 40;
export interface KeptParts {
  touched(reviewId: string): void;
  beat(sinceMs: number): void;
  work(until: () => boolean): void;
  left(): number;
  all(): Iterable<SummaryPart>;
  ready(): Iterable<string>;
  changedSessions(): ReadonlySet<string>;
  rebuilt(): readonly string[];
}
export interface KeptPartsOptions {
  readonly dir: string;
  readonly reader: Pick<LibraryReader, "reviewIds" | "reviewPart">;
  readonly unread: UnreadReplies;
  readonly log: (line: string) => void;
}
export function createKeptParts(options: KeptPartsOptions): KeptParts;
```

#### `src/server/menu-bar/sections.ts`

```ts
import type { MenuSections } from "../../contract/menu-summary.ts";
import type { LibraryRow, SessionNow, SummaryPart } from "../library/listed-parts.ts";

export const LIST_MAX = 8;
export interface MenuRowFacts {
  readonly review: string;
  readonly ids: readonly string[];
  readonly sessionId: string;
  readonly row: LibraryRow<SummaryPart>;
  readonly lastMs: number;
  readonly waiting: number;
  readonly unread: number;
  readonly questions: number;
  readonly newestMs: number | null;
}
export type Windows = ReadonlyMap<string, { readonly focused: boolean }>;
export function factsOf(row: LibraryRow<SummaryPart>): MenuRowFacts;
export function sectionsOf(
  rows: readonly MenuRowFacts[],
  windows: Windows,
  sessions: Iterable<SessionNow>,
  sessionNames: Readonly<Partial<Record<string, string>>>,
  nowMs: number
): MenuSections;
```

#### `src/server/menu-bar/summary.ts`

```ts
import type { MenuSummary } from "../../contract/menu-summary.ts";
import type { LibraryReader } from "../library/reader.ts";
import type { Reviews } from "../store/reviews.ts";

export { SUMMARY_VERSION } from "../../contract/protocol.ts";
export const BUDGET_MS = 30;
export interface Summary {
  read(): MenuSummary;
  touched(reviewId: string): void;
  warm(): Promise<boolean>;
  stop(): void;
  pendingCount(): number;
  lastRebuilt(): readonly string[];
  readonly FULL_PASS_BEATS: number;
}
export interface SummaryOptions {
  readonly dir: string;
  readonly reader: Pick<LibraryReader, "reviewIds" | "reviewPart" | "foldParts" | "sessionIds" | "sessionAt" | "sessionKey">;
  readonly reviews: Pick<Reviews, "openWindowReviews" | "holderOf">;
  readonly version: string;
  readonly startedAt: string;
  readonly libraryUrl: () => string;
  readonly alwaysOn?: boolean | undefined;
  readonly now?: (() => number) | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly foldReplies?: ((reviewId: string) => unknown) | undefined;
  readonly budgetMs?: number | undefined;
  readonly workClock?: (() => number) | undefined;
  readonly schedule?: ((run: () => void) => unknown) | undefined;
}
export function createSummary(options: SummaryOptions): Summary;
```

### SV6d

#### `src/domain/library-changes.ts`

```ts
import type { ChangedSession, LibraryChanges, ListedReview, ListedSession } from "../contract/library-list.ts";

type Order = -1 | 0 | 1;

function newestFirst(a: string | null, b: string | null): Order {
  const left = a ?? "";
  const right = b ?? "";
  return left === right ? 0 : left < right ? 1 : -1;
}

export function reviewOrder(a: Pick<ListedReview, "id" | "last">, b: Pick<ListedReview, "id" | "last">): number {
  return newestFirst(a.last, b.last) || (a.id < b.id ? 1 : -1);
}

export function sessionOrder(a: Pick<ListedSession, "id" | "last">, b: Pick<ListedSession, "id" | "last">): number {
  return newestFirst(a.last, b.last) || (a.id < b.id ? -1 : 1);
}

function changedReviews(held: readonly ListedReview[], change: ChangedSession): readonly ListedReview[] {
  if (change.reviews.length === 0 && change.gone_reviews.length === 0) return held;
  const left = new Set([...change.gone_reviews, ...change.reviews.map((review) => review.id)]);
  return [...held.filter((review) => !left.has(review.id)), ...change.reviews].sort(reviewOrder);
}

function changedSession(held: ListedSession | undefined, change: ChangedSession): ListedSession {
  return {
    id: change.id,
    name: change.name,
    name_from_page: change.name_from_page,
    custom_name: change.custom_name,
    projects: change.projects,
    watching: change.watching,
    away: change.away,
    last: change.last,
    reviews: changedReviews(held?.reviews ?? [], change)
  };
}

export function applyChanges(held: readonly ListedSession[], changes: Pick<LibraryChanges, "sessions" | "gone">): readonly ListedSession[] {
  const byId = new Map(held.map((session) => [session.id, session]));
  for (const id of changes.gone) byId.delete(id);
  for (const change of changes.sessions) byId.set(change.id, changedSession(byId.get(change.id), change));
  return [...byId.values()].sort(sessionOrder);
}
```

#### `src/server/library/list-answers.ts`

```ts
import crypto from "node:crypto";
import type { LibraryList, ListedReview, ListedSession } from "../../contract/library-list.ts";

export const GONE_KEPT = 1000;
export const SESSIONS_A_TURN = 50;
export const ROWS_A_TURN = 200;

const STAMP = /^([0-9a-f]{8})\.(\d{1,12})$/;

interface KeptRow {
  readonly review: ListedReview;
  readonly rev: number;
  readonly text: string;
}

interface KeptSession {
  readonly head: string;
  readonly headRev: number;
  readonly rowsRev: number;
  readonly rows: ReadonlyMap<string, KeptRow>;
  readonly goneRows: ReadonlyMap<string, number>;
}

export interface ListAnswers {
  answer(list: LibraryList, since: string | null): Promise<Buffer>;
}

export interface ListAnswersOptions {
  readonly nextTurn: () => Promise<void>;
  readonly epoch?: string | undefined;
}

function headOf(session: ListedSession): string {
  const { id, name, projects, watching, away, last } = session;
  const { name_from_page: fromPage, custom_name: customName } = session;
  return JSON.stringify({ id, name, name_from_page: fromPage, custom_name: customName, projects, watching, away, last }).slice(0, -1);
}

function topOf(list: LibraryList): string {
  const { attached, notice, state_dir: stateDir, launch } = list;
  return JSON.stringify({ attached, notice, state_dir: stateDir, launch }).slice(0, -1);
}

function newer(from: ReadonlyMap<string, number>, since: number): string[] {
  return [...from].filter(([, rev]) => rev > since).map(([id]) => id);
}

export function createListAnswers(options: ListAnswersOptions): ListAnswers {
  const epoch = options.epoch ?? crypto.randomBytes(4).toString("hex");
  let kept = new Map<string, KeptSession>();
  let top = "";
  let rev = 0;
  let oldest = 0;
  let last: Promise<void> = Promise.resolve();
  const gone = new Map<string, number>();

  function sinceOf(asked: string | null): number | null {
    const found = asked === null ? null : STAMP.exec(asked);
    if (found === null || found[1] !== epoch) return null;
    const number = Number(found[2]);
    return number >= oldest && number <= rev ? number : null;
  }

  function sessionNow(session: ListedSession, next: number): KeptSession {
    const before = kept.get(session.id);
    const head = headOf(session);
    const rows = new Map<string, KeptRow>();
    const goneRows = new Map(before?.goneRows);
    let moved = before === undefined;
    for (const review of session.reviews) {
      const held = before?.rows.get(review.id);
      if (held?.review === review) {
        rows.set(review.id, held);
        continue;
      }
      const text = JSON.stringify(review);
      const same = held !== undefined && held.text === text;
      rows.set(review.id, { review, rev: same ? held.rev : next, text });
      goneRows.delete(review.id);
      if (!same) moved = true;
    }
    for (const id of before?.rows.keys() ?? []) {
      if (rows.has(id)) continue;
      goneRows.set(id, next);
      moved = true;
    }
    return {
      head,
      headRev: before?.head === head ? before.headRev : next,
      rowsRev: moved ? next : (before?.rowsRev ?? next),
      rows,
      goneRows
    };
  }

  async function take(list: LibraryList): Promise<void> {
    const next = rev + 1;
    const now = new Map<string, KeptSession>();
    let moved = false;
    let rows = 0;
    for (const [index, session] of list.sessions.entries()) {
      const latest = sessionNow(session, next);
      if (latest.headRev === next || latest.rowsRev === next) moved = true;
      now.set(session.id, latest);
      rows += session.reviews.length;
      if (rows >= ROWS_A_TURN || (index + 1) % SESSIONS_A_TURN === 0) {
        rows = 0;
        await options.nextTurn();
      }
    }
    for (const id of kept.keys()) {
      if (now.has(id)) continue;
      gone.set(id, next);
      moved = true;
    }
    const topNow = topOf(list);
    if (topNow !== top) {
      top = topNow;
      moved = true;
    }
    kept = now;
    if (moved) rev = next;
    if (gone.size > GONE_KEPT) {
      oldest = rev;
      gone.clear();
    }
  }

  async function whole(): Promise<Buffer> {
    const pieces = [Buffer.from(top + ',"stamp":' + JSON.stringify(epoch + "." + String(rev)) + ',"sessions":[', "utf8")];
    let rows = 0;
    let comma = "";
    for (const session of kept.values()) {
      const reviews = [...session.rows.values()].map((row) => row.text).join(",");
      pieces.push(Buffer.from(comma + session.head + ',"reviews":[' + reviews + "]}", "utf8"));
      comma = ",";
      rows += session.rows.size;
      if (rows >= ROWS_A_TURN) {
        rows = 0;
        await options.nextTurn();
      }
    }
    pieces.push(Buffer.from("]}", "utf8"));
    return Buffer.concat(pieces);
  }

  function changes(since: number, asked: string): string {
    const sessions = [...kept.values()]
      .filter((session) => session.headRev > since || session.rowsRev > since)
      .map(
        (session) =>
          session.head +
          ',"reviews":[' +
          [...session.rows.values()]
            .filter((row) => row.rev > since)
            .map((row) => row.text)
            .join(",") +
          '],"gone_reviews":' +
          JSON.stringify(newer(session.goneRows, since)) +
          "}"
      );
    return (
      top +
      ',"stamp":' +
      JSON.stringify(epoch + "." + String(rev)) +
      ',"since":' +
      JSON.stringify(asked) +
      ',"sessions":[' +
      sessions.join(",") +
      '],"gone":' +
      JSON.stringify(newer(gone, since)) +
      "}"
    );
  }

  async function answered(list: LibraryList, since: string | null): Promise<Buffer> {
    await take(list);
    const from = sinceOf(since);
    return from === null || since === null ? whole() : Buffer.from(changes(from, since), "utf8");
  }

  return {
    answer(list, since) {
      const mine = last.then(() => answered(list, since));
      last = mine.then(
        () => undefined,
        () => undefined
      );
      return mine;
    }
  };
}
```

#### `src/browser/library-page/held-list.ts`

```ts
import { isJsonObject } from "../../contract/json-object.ts";
import type { JsonObject } from "../../contract/json-object.ts";
import type { LibraryChanges, ListedSession } from "../../contract/library-list.ts";
import { applyChanges } from "../../domain/library-changes.ts";

export interface HeldList {
  readonly stamp: string | null;
  readonly top: string;
  readonly value: JsonObject & { readonly sessions: readonly ListedSession[] };
}

export type Joined =
  | { readonly kind: "same"; readonly held: HeldList }
  | { readonly kind: "new"; readonly held: HeldList }
  | { readonly kind: "ask-whole" }
  | { readonly kind: "unreadable" };

function hasRows(value: unknown): boolean {
  return isJsonObject(value) && typeof value["id"] === "string" && Array.isArray(value["reviews"]) && value["reviews"].every((row) => isJsonObject(row) && typeof row["id"] === "string");
}

function isWhole(value: JsonObject): value is HeldList["value"] {
  return Array.isArray(value["sessions"]) && value["sessions"].every(hasRows);
}

function isChanges(value: JsonObject): value is JsonObject & LibraryChanges {
  const sessions = value["sessions"];
  return (
    typeof value["stamp"] === "string" &&
    Array.isArray(value["gone"]) &&
    Array.isArray(sessions) &&
    sessions.every((one) => hasRows(one) && isJsonObject(one) && Array.isArray(one["gone_reviews"]))
  );
}

function topOf(value: JsonObject): string {
  return JSON.stringify([value["attached"], value["notice"], value["state_dir"], value["launch"]]);
}

export function joinList(held: HeldList | null, value: unknown): Joined {
  if (!isJsonObject(value)) return { kind: "unreadable" };
  const top = topOf(value);
  if (value["since"] === undefined) {
    if (!isWhole(value)) return { kind: "unreadable" };
    return { kind: "new", held: { stamp: typeof value["stamp"] === "string" ? value["stamp"] : null, top, value } };
  }
  if (!isChanges(value)) return { kind: "unreadable" };
  if (held === null || held.stamp !== value.since) return { kind: "ask-whole" };
  const { attached, notice, state_dir: stateDir, launch, stamp } = value;
  if (value.sessions.length === 0 && value.gone.length === 0 && top === held.top) return { kind: "same", held: { ...held, stamp } };
  const sessions = applyChanges(held.value.sessions, value);
  return { kind: "new", held: { stamp, top, value: { attached, notice, state_dir: stateDir, launch, sessions } } };
}
```
### SV6d, the page's side

| File | Edit |
| --- | --- |
| `helper-client.ts` | `list(since: string \| null)`. The path gets `?since=` and `encodeURIComponent(since)` when there is one |
| `list-asker.ts` | `ask` is handed the held stamp. A new verdict, "again", asks once more at once, with none |
| `list-reader.ts` | Parses the text, then `joinList`. "same" keeps the library as it is. "ask-whole" is the new verdict |
| `library.ts` | Reads only sessions whose object is new, and keeps the cards of the others: a `Map` from the raw session to what was read of it, thrown away when `liveAgent` turns from none to some or back, because `NEEDS_AGENT` rests on that. `byReview` is made again |
| `answers.ts`, `wording.ts` | `not_written` (section 9) |

**An open old page and the new server.** The server that brings the new code is a new process, so its token is new. The old page gets 401, says "Lahe restarted, reload this page.", and stops asking. If it could ask, it would send no `since` and get the whole list with one field more, which `library.ts` passes over. **A new page and an old server** cannot meet: the server sends the page's script.

**The page's numbers stay right.** `list-asker.ts` counts lists, and a kept star or name waits for a list that was asked for after it. A change answer is such a list.

### Checks on strings that become types

| Today | Becomes |
| --- | --- |
| `{state: "ok" \| "bad" \| "missing"}` for every kind of failure | `Found<T>` |
| `[]` for a folder that could not be listed | `readonly string[] \| null` |
| `null` for "no holder" and for "cannot tell" | `FoundHolder` |
| `watchingOf` and `awayOf`, each asking `agentOf` again | `AgentOnSession` |
| `outcome` or `described` on one object | `Parsed<T>` and `Failed` |
| `queued.ok`, `queued.code`, a thrown error | `Asked` |

## 5. Security

The rules are D11 (every request proves itself), D12 (page text is data) and the path rules of the original architecture. **No check is weakened, moved or merged.** Two change, both listed below. The checks before a handler are SV3's and SV5b3's.

### Who may call, and what proves it

| Routes | Who | Proof |
| --- | --- | --- |
| `catalog.list`, `open`, `star`, `rename`, `request` | the Library's page | its token, the `catalog` client header, `Sec-Fetch-Site: same-origin`; for a post JSON and the exact `Origin` |
| `summary.read`, `summary.open` | the menu bar app | a signed proof |
| the reader in a command | whoever runs `lahe` | the state folder is theirs |

**Which path a request may name: none.** A body names a review, a session, an action and a name. `since` is a stamp of 8 hex digits, a dot and up to 12 digits, compared and never put into anything. A review or session id becomes part of a path only after `isSafeId`, and `resolveWithin` stands behind that.

**What a review's own paths may do.** They are page text: a page can write them. They lead to a site only through `planOf` and `movedPlanOf` (SV5b1's rules), to a file for an agent only through P5 and P6, and to a file that is read only for its first 64 KiB, for a title.

**Whose words reach a file or a command.** The reviewer's name for a row goes to `catalog.json`, and nowhere else. A page's title can name a session (H5), marked as read off a page, and a hand-off leaves such a name out (H7). `osascript` gets what `launch.ts` allows (SV5a).

**What an answer never has:** W7; for the menu, M11 besides. **What a log line never has:** a comment's text, a title, a token. A line of an Open has the action, the review's id and its age in days. A line about a file that could not be read has the system's message, which can hold a path: that is the log, not an answer.

### For the owner

| # | Change | Looser or tighter | Recommendation |
| --- | --- | --- | --- |
| **S1** (D5, D6) | A session counts as somebody's for longer: as long as the agent's monitor runs, or 10 minutes after its last command. The question before a hand-over comes in more cases | Tighter | Yes |
| **S2** (D11) | When nobody can tell which review holds a file, Open gives the address and stamps nothing | Tighter: today it stamps, and the page's comments can go to the wrong review | Yes |
| S3 (D14) | A malformed body is refused before the review is looked up | Neither: both refuse | Yes |
| S4 (D1) | When a session's files cannot be read, its last known agent counts | Tighter: today it counts as nobody's, and the session moves with no question | Yes |

### Each check, and a way to show that its test can fail

60 changes were made in copies of today's code, one at a time, and the 16 unit files of section 7 run (all but `review_follows_document`). 30 made a case fail. **30 did not**, and are marked **new**. A check marked new may be held by a file that was not run. The builder makes each change in the new module, sees the test fail, puts it back, and hands back this table.

| Check | Protects | Test | The change that must fail it |
| --- | --- | --- | --- |
| **SV6a** | | | |
| A linked state file is not read (G5) | reading elsewhere | `menubar_summary` 726 | read it |
| A session's record names itself | a copied record | **new** | take any id |
| The main copy has no hidden part, as named | `.env`, `.git` | **new**. Three checks stand behind each other: call `mainCopyOf` with a case only this one stops | drop it |
| The same after links are followed | the same | **new** | drop it |
| It is inside the repository by its real path | a link out | **new**: a link to a page outside with no hidden part | drop it |
| No quote or control character, as named, and by its real path | the command an agent is told to run | **new**, one for each. `worktree_candidate_safety` 37 fails only when both go | drop each |
| It is a page | keys | `catalog_reader` 418, `worktree_candidate_safety` 46 | drop it |
| It is this user's | another's file | `catalog_reader` 446 | drop it |
| Only a server's record starts P5 | a path a page wrote | `library_open_sites` 346, `library_trusted_paths` 216 | start it always |
| The script line names this review (P6) | another review's page | `library_trusted_paths` 153 | take any |
| `verified_path` only for `legacy` | a page's path taken for proof | `library_trusted_paths` 124, 141, 153 | give the path |
| The landing page is inside, by its real path (P7) | files outside | **new**: a link inside the folder. `planOf` holds behind it | drop it |
| It has no hidden part | | `catalog_routes` 711 | drop it |
| No absolute path outside home is shown (W7) | the machine's folders | **new** | show it |
| A page's source does not climb with `..`, from a mount and from the root | the same | **new**, one for each | drop each |
| The mount's inner path is not shown | | **new**: a mount the site no longer has | show it |
| `legacy` is never the attached agent | a hand-over to nobody | **new** | drop it |
| A safe id before anything (describe) | a path | **new**: `../x` makes no file call | drop it |
| A `primary` that is no safe id is not used (N3) | a path | **new**: `../x` in `monitor.json` | drop it |
| An older hand-over's heartbeat speaks for nobody (N4) | an agent that was replaced | **new** | drop it |
| **SV6b** | | | |
| The review id is safe (B1) | a path | `catalog_routes` 204, by its words | drop it |
| The files are this user's (O1, 6) | another's folder served | `catalog_open_owner` 57, `catalog_routes` 252 | answer yes |
| The same before a hand-over of a moved document (H3) | the same | **new** | drop it |
| Another agent is asked about: Open | an agent cut off | `catalog_routes` 290, 575; `library_open_sites` 621 | drop it |
| The same: Open of a `via-agent` row | the same | **new** | drop it |
| The same: Pick this up | the same | `catalog_routes` 290, `library_open_sites` 290 | drop it |
| The same: a launch by the server | the same | **new**. `catalog_launch` 134 stays green | drop it |
| `confirmed` and `handoff` are `true`, not "something" | a yes nobody gave | **new**, one for each: `1`, `"false"`, `{}` | take any |
| A file another review holds is not stamped (O3) | the page's comments | `library_open_sites` 447, 661 | stamp |
| The same for a moved document (H3) | the same | **new** | stamp |
| Cannot tell stamps nothing (D11) | the same | **new** | take it for none |
| A retired review is not stamped | a review its owner closed | `library_open_sites` 460 | stamp |
| The holder's site is this user's | another's folder | **new** | drop it |
| No launch on `legacy` | an agent hunting for a session | `launch_by_kind` 122 | allow |
| No launch with no copy | the same | **new** | allow |
| Missing is refused | | `catalog_routes` 204 | allow |
| The action is one of two | the queue's file | **new**. `append` holds behind it: check the words | drop it |
| A session that is not there has no name | `catalog.json` | `catalog_routes` 773 | drop it |
| `legacy` has no name (S6) | | **new**. The unknown-session check holds behind it: check the status | drop it |
| Not both at once (S6) | | `catalog_routes` 773 | drop it |
| Only the Library's own sessions (I1) | **an agent at work** | `library_session_autoclose` 136 | close any |
| Not one taken over | the same | **new**. `library_session_autoclose` 128 stays green: the second look (I3) holds behind it | drop it |
| The second look before closing (I3) | the same | **new**: a takeover between the two looks | drop it |
| Not one that owns a review | the same | the same file, 120, 181 | drop it |
| Not one with a live monitor | the same | 101, 110 | drop it |
| Not one with a recent command | the same | 92 | drop it |
| Not when something could not be read (D4) | the same | **new**: one for the heartbeat, the command, the owners | take it for none |
| **SV6c** | | | |
| Retired is in no section | | `menubar_summary` 289 | show it |
| Ended, or with its file gone, never waits | a count nobody can clear | 289, 543, 555 | count it |
| Nor a read-only copy | the same | **new** | count it |
| No absolute path (M11) | the machine's folders | 447 | show it |
| No control characters in a title | a title that reads as another | 447, 656, 757 | show it raw |
| In the text itself; its length | the app's decoder | 308, 649; 308, 447 | drop each |
| A session's name in the reviewer's words is cleaned too | the same | **new** | show it raw |
| A linked reply file is passed over (M8) | reading elsewhere; work at every poll | 883 | follow it |
| A linked review folder is not listed | the same | **new** | list it |
| **SV6d** | | | |
| `since` is a stamp of this start | an answer that leaves something out | **new**: another start's, a newer number, `../x`, 13 digits, an array | take the number alone |

**Read, and not changed:** a script on a reviewed page that knows a review's token can still name the title of that review's page, and so of its row. That is D12's stated remainder.

## 6. Cost

*Ran:* every synchronous `fs` call counted, with 100, 1,000 and 7,300 reviews of 6 items, 40, 100 and 640 sessions of which 20, 60 and 254 open, 1 site for 3 reviews, and one waiting review in 12. "Looks" are stats of every kind and real paths. Times are single runs on a quiet machine with 4 cores; they are given to compare, not to pin.

| What | 100 | 1,000 | 7,300 | Grows with | New |
| --- | --- | --- | --- | --- | --- |
| **The first list** | 3,506 looks, 423 reads | 26,309, 3,303 | **188,924 looks, 23,823 reads, 96 MB read, 4.5 s of CPU**, longest turn 94 ms | reviews | The same reads but the held `meta.json`: 7,300 fewer. Turns of 20 ms |
| **A list, nothing changed** | 1,135 | 7,705 | **55,135 looks, 641 folder listings**, 0.6 to 0.9 s of CPU | reviews | At most 4,000 looks and no listing, at any size: 254 open sessions, 100 closed, 200 near and 200 in turn |
| The same, a minute later | | 10,159 | | reviews: projects are worked out again | as above (K6) |
| **After one new site** | | **19,455 looks**, twice the CPU | | reviews | as above, and the reviews under that site |
| **One agent at work** | 1,162 looks, **79 KB sent** | 7,732, 728 KB | 55,162 looks, **5.4 MB sent every 15 s** | reviews | the session alone. *Ran:* 408 bytes in place of 6.7 MB; one row, 1.3 KB; nothing new, 152 bytes |
| Writing the answer as text | 1 ms | 8 ms | **74 ms in one turn** | reviews | *Ran:* 20 ms the longest turn for a whole list, 1.5 ms for changes |
| **The sweep, a tick** | 40 looks, 1 listing | 100 | **640** | every session ever made | *Ran:* **1 look**, and one stat and two reads for each open Library session |
| `review-files.ts`, its tick | 1,120 | 1,120 | 1,120 | nothing | not touched |
| **A summary poll, idle** | 13 | 110 | 793 looks, 0 reads | reviews with an unanswered item | the same (below) |
| **A beat** | 59, 1 read | 351 | 2,335 looks, 1 read | open sessions, a fortieth of the reviews, waiting ones | the same or fewer |
| One review written to | 89, 4 reads | 246, 10 ms | 1,466 looks, 4 reads, **42 ms in one turn** | **reviews: every row is folded again** | its session's rows (D19) |
| The first look after a start | 2 polls | 16 | 66 polls of 30 ms | reviews | the same work, newest first |
| **Open** | 203 looks | 252 | in a real server 267 to 283 looks, 3 writes, **45 to 167 ms in one turn** | reviews, in memory: 37 ms to describe (it lists the folder and copies a map of all), 29 ms to find who holds the file | Describing takes the session's reviews from what is held. The holder is SV4a's and stays 29 ms, in a turn of its own (O8) |
| **A star** | 50, 1 write | 99, 1 write | 113 looks, 1 write; **31 writes for a fold of 31** | the fold | 1 write |
| A command that describes one review | 490 looks, 115 reads | 4,244, 1,036 | **29,488 looks, 7,342 reads** | reviews: each `meta.json` | the same. A command holds nothing |

**The idle poll's 793 looks stay.** They are one stat of the folder and one of each reply file of every review with an unanswered item, so that an agent's answer on a closed document shows within one poll. An answer can be a line a tool appended to the file, and such a line moves nothing else. Looking at old ones in turn would make the owner wait up to ten minutes for a question.

**Pin in tests, by counting:**

- a second list with nothing changed: the same number of calls, but for one stat a session, with 600 and with 2,400 reviews;
- one `touched`: that review's files, and no other's;
- one new site over 3 of 600 reviews: 3 placed again;
- a tick with 640 sessions and none of the Library's: 1 call. The old case (198) counts the longest turn; keep it;
- a star on a fold of 31: one write;
- a poll after one written review: `foldParts` is handed that session's parts, and no others;
- a log of 10 MB: no piece folds more than 256 KiB of it;
- a change answer with one heartbeat: under 1 KB, with 100 and with 2,000 rows;
- `test/unit/browser/library-page/size.test.ts` and `library_large.spec.js` 85: one agent's time reads one session's rows.

**Turns.** No single task may hold the server for 50 ms. Left over it: nothing in these files. In others: `holderOfFile` goes through every held review for each Open, 29 ms at 7,300 (a row for the board), and folding one answer can draw a page (SV4c).

## 7. Tests

### Old cases, accounted for

293 cases in 17 files use the three old files. 16 move, 1 is dropped, 276 stay. New files are under `test/unit/server/`, `.test.ts`.

Most stay for one reason: they rest on `test/fixtures/catalog_state.js` or `test/fixtures/menubar/state.js`, which are JavaScript, and a `.ts` test may not import those. They go through the forwarder to the new code, so they are the best proof that the list and the count did not change. T1 moves them with their fixtures.

| Old file (cases) | Moves | Stays |
| --- | --- | --- |
| `catalog_reader` (65) | **Dropped: 549**, the reader's own copy of the 24-hour rule. `requests.test.ts` 340 to 354 pins the queue's | 64: 136, 150, 157, 169, 176, 184, 194 (once for each zone), 211 to 537, 558 to 1012 |
| `catalog_kept_rows` (5) | | all: 43, 96, 155, 163, 172 |
| `worktree_candidate_safety` (3) | | all: 37, 46, 54 |
| `catalog_kind_rule` (5) | | all: 37, 44, 58, 65, 96 |
| `library_trusted_paths` (7) | | all: 124, 141, 153, 165, 174, 192, 216 |
| `launch_by_kind` (9) | | all: 56, 65, 74, 85, 91, 122 (65, 74 and 122 run once for each kind) |
| `handoff_page_names` (5) | | all: 64, 73, 97, 114, 125 |
| `library_handoff` (2) | | both: 31, 55 |
| `status_catalog` (18) | | all: 80 to 418 |
| `review_follows_document` (31) | | all: 169 to 629 |
| `catalog_open_owner` (4) | 57, 65, 73, 80 to `library/open` (SV6b) | |
| `catalog_launch` (10) | | all: 83 to 240 |
| `catalog_routes` (34) | | all: 187 to 773 |
| `library_open_sites` (26) | | all: 103 to 682 |
| `library_session_autoclose` (14) | 76, 84, 92, 101, 110, 120, 128, 136, 168, 181, 190 to `library/idle-sessions` (SV6b) | 62: a command; 142, 198: a real server |
| `menubar_summary` (38) | 649 to `menu-bar/menu-text` (SV6c) | 37: 166 to 626, 656 to 1035 |
| `summary_routes` (17) | | all: 107 to 449 |

### Stayed cases that change

Only these. Another pinned test that fails is a bug in the slice.

| Case | Edit | Part |
| --- | --- | --- |
| `catalog_reader` 475, 484, 782, 791, 802, 811; `catalog_routes` 575, 588, 604, 698; `menubar_summary` 926; `sessions/liveness.test.ts` 152, 158 | *Ran:* these fail with D5. Where the case means "this agent is gone", its process is made dead (`pidAlive` answers false for its number) and not its heartbeat old. 484, "stale exactly at 45 seconds", turns round: an old heartbeat with a live process listens, with a dead one it does not | 0 |
| `catalog_reader` 707, and `test/fixtures/catalog_list.json` | One session's agent was away by its heartbeat's age. Give it a dead process, so that the file's bytes stay | 0 |
| `sessions/liveness.test.ts` 152, 162; `catalog_reader` 782, 791; `catalog_routes` 588, 604; `contract/library.test.ts` 15 | D6: `WORKING_MS` is gone, `RECENT_COMMAND_MS` in its place. 162 turns round: the card and the queue agree | 0, the commit of D6 |
| `catalog_reader` 104, 505, 575, 614, 634, 762; `catalog_launch` 59, 165; `launch_by_kind` 106; `status_catalog` 385 | `queue: queue` for `queueInputs(queue)`. A case with a made-up request or attach hands in a small queue | a |
| `catalog_launch` 102, 177; `library_command` 231, 250, 295; `library/requests.test.ts`, 22 lines | `requestsAt(at)(id)` for `requestFor(id, at)` | a |
| `menubar_summary` 253 to 286, 612, 616 | The count of one review comes from `createUnreadReplies`, through a small helper in the test | c |
| `menubar_summary` 731, 739 | `sessionIds().map(sessionAt)` for `sessionsAt` | a |
| `library_session_autoclose` 168, as it moves | The first sweep reads the owners only when a session is about to be closed: its time goes past the 30 minutes, with a live monitor on a second one. *Ran:* the other cases pass on the new module unchanged | b |
| `library/store.test.ts`, 10 calls | `setStars`, `setNames` | b |
| `menubar_summary` 166 to 189, `test/fixtures/menubar/summary*.json`, `fake_helper.js` | `still_reading` | c |
| `menubar_summary` 963, 986, 1018, 1035 | They count reviews for each poll. A piece can now be less than a review: they count the end, the answer, and that no poll runs past its budget by more than a piece | c |
| `catalog_routes` 373 and others that read the list over HTTP | None: `stamp` is one more field | d |
| `browser/library-page/helper-client`, `list-asker`, `list-reader` tests | The new argument and verdict | d |

### New cases

The rows marked **new** in section 5, the counts of section 6, and:

| File | Case | Part |
| --- | --- | --- |
| `test/unit/library_one_failed_read.test.js` | One `EMFILE` each at: listing `reviews`, listing `agent-sessions`, `meta.json`, `session.json`, `summary.json`, `monitor.json`, `activity.json`, an `events.jsonl`. After each: the list, the count, the held reviews, the open sessions and `summary.json`'s bytes, at once and at the next ask. The same with `EACCES` and `EIO`. With nothing read before: an error, and the next ask is right | 0 |
| `store/found-file` | The four answers; an array; a folder in its place; a link to nothing | 0 |
| `library/review-facts` | Each row of F1 to F8. A log of 10 MB: the pieces, and the same facts as in one go. A torn last line | a |
| `library/placing` | Each row of P1 and P2 | a |
| `library/fold-rows` | W1 to W6 as tables, with equal times | a |
| `library/placed-reviews` | Each of K2's four causes alone. A site's `mounts` changed in place. A document that goes away: within one list when it is near, within `reviews / 200` lists when not | a |
| `library/sessions-seen` | N1's four rows at each limit; a heartbeat from before the computer started; a session taken over; `primary` closed | a |
| `library/reader` | `describeReview` of a review changed since the last list: the disk's answer (K7) | a |
| `library/open` | Every row of O1, with every earlier check passing and the next one failing, to pin the order. O3's third row. The queue's disk full: 200, the address, `not_written` | b |
| `library/hand-over` | H1's order. The window open and the answer not written: "launched", and the row says so after the next list. Two clicks at once: one window | b |
| `library/actions` | S2: the disk full at the write leaves every byte | b |
| `library/idle-sessions` | I1 to I6. The last open session closed: the ask is written; with another open: not; `alwaysOn`: not. A close that fails three times: one line | b |
| `menu-bar/cutoff` | Missing, damaged, unreadable with and without a held time; a disk that is full and then is not | c |
| `menu-bar/unread` | Each way of U6. A log that grows while it is counted in pieces | c |
| `menu-bar/summary` | `still_reading`: true at the first poll of 200 reviews, true after a failed listing, false when all is read. Two waiting replies in the two newest logs of 5,000: right in the first poll | c |
| `domain/library-changes`, `library/list-answers` | The random runs of section 8, 50 of them, with a fixed seed. A session that leaves and comes back (L7). Two pages with their own stamps. 1,001 sessions gone | d |
| `browser/library-page/held-list` | Each verdict. `since` that is not the held stamp: "ask-whole" | d |

**Traps**

- **`fs.readFileSync` is taken at the start by today's reader** (`opts.readFile || fs.readFileSync`). A test that replaces it later counts nothing. The new code calls it through the object.
- **A folder's time settles after two seconds.** A test that counts must set the times back, as `catalog_kept_rows` 124 does.
- **A clock from the past.** With `now` before the computer's start, every heartbeat is from before it. `sessions-seen.ts` works the start out from the time it is given (`nowMs - os.uptime() * 1000`).
- `chmod 000` stops nobody who runs as root. Replace the `fs` function.
- **A broken check can start a real server.** One of the 60 changes made `lahe library serve` go through, and left a server on port 7817 behind. Set `LAHE_PAGES_PORT=0`, and count `ps -axo command | grep -c "[l]ahe.js serve"` after each change.

### Browser specs

By name, in Chromium, on a bundle built from the branch; put `dist/` back with `git checkout -- dist/`.

| Part | Specs |
| --- | --- |
| SV6-0, SV6a | `catalog_library`, `catalog_page`, `library_stable_address`, `library_large`, `menubar_summary` |
| SV6b | `catalog_library`, `library_stable_address`, `catalog_cross_site` |
| SV6c | `menubar_summary` |
| SV6d | `catalog_library`, `catalog_page`, `library_drawing`, `library_large`, `library_stable_address`, `catalog_cross_site` |

Only SV6d can show something new, one sentence (D12). A screenshot of the row that says it. Each part ends with `npm run gate:unit`.

## 8. Old against new

A script outside the repo, for each part. It loads the old side from a copy of the commit the part started from, gives both the same folder, clock and `pidAlive`, and stops at the first difference.

**The made-up folders** (300, random): 0 to 60 reviews in 1 to 8 sessions, `legacy` among them; made before and after `FOLD_CUTOFF`; HTML, Markdown with and without a drawing, notes, folders, dev servers, no document; documents there, gone, moved by a link, in a live and in a removed worktree (real `git worktree`, 20 folders); logs that are missing, torn, compacted, ahead of `review.json`, over 5 MiB (3 folders); damaged `meta.json`, `review.json`, `session.json`, `catalog.json`; retired and ended ones; renames and stars on leads and on others; heartbeats fresh, old, dead, from an older hand-over, with another `primary`; old servers' records with mounts.

| Part | What | Input | Must be equal |
| --- | --- | --- | --- |
| a | The list, `describeReview` of every review, `foldParts`, `sessionAt` | The folders, then 40 random changes to each (a write to a log, a new review, a new site, a document moved, a session closed, a rename), with a list after each. The new side keeps its reader; the old one has a new reader each time | The text, byte for byte. Expected: none on files that can be read, from SV6-0 on. The folder afterwards: every byte and time |
| b | Every action | The folders, each review, with every mix of `handoff`, `confirmed`, an agent that is attached, gone, another's, the owner; each action twice; launchers that open and fail | The answer; then the whole state folder but for times and random ids; the log's lines. Expected: D10 (the number of writes, not the bytes), D14 |
| b | The sweep | 1,000 random runs of 20 ticks over 12 sessions with commands, heartbeats, takeovers, reviews and closings in between | Which are closed, and when; `session.json`; the log. Expected: D16's file |
| c | The summary | The folders with 40 changes, polled every 5 s, with window holders that come and go. Replies of each kind before and after the cutoff | The answer but for `generated_at` and `still_reading`, once `still_reading` is false. While it is true, no count is above the final one |
| c | Its files | the same | `summary.json`, and the folder's bytes |
| d | Changes against the whole | 300 runs of 30 steps with three pages that each miss some answers | What the page holds equals the whole list. *Ran by the writer:* 9,000 steps each with six seeds, no difference; 5.9 million characters sent for 27.9 |

**Show that it can fail.** a: fold by the lead's folder and not the document's; `<=` for `<` at `FOLD_CUTOFF`. b: stamp before the confirm; leave one of a fold out of a star. The sweep: `<` for `<=` at 30 minutes. c: count at the cutoff's own millisecond as before it; leave a session out when it changed. d: take `gone` after `sessions`: *ran, stopped in the first run.* Hand back the counts and the stops.

## 9. Deliberate differences

"Shown" means that today's code was run and did it.

| # | What changes | Noticed? | If refused |
| --- | --- | --- | --- |
| **SV6-0** | | | |
| D1 | What could not be read is not taken for missing, and is not kept. Shown: a row "missing" and a session with no name until a restart; an empty list with status 200; a count of 0 on every beat after | **By the reviewer, then** | no good way |
| D2 | One failed listing no longer empties the server's reviews. Shown: 30 held reviews became none, and stayed so; the file of an open page had no review | **By the reviewer, then:** the comments stay on the page | no good way |
| D3 | A cutoff that cannot be read is left alone, and one that cannot be written does not fail the poll. Shown: two waiting replies gone for good, and `summary.json` with a new time | **By the reviewer, then** | no good way |
| D4 | The sweep closes nothing when it cannot tell. Shown for a heartbeat, a command and an owner | **By an agent, then:** its session stays | no good way |
| D5 | A live monitor listens, however old its heartbeat. Shown: at 46 s the card said away, and the session moved with no question | **By the reviewer:** fewer "not listening", and a question before a slow agent is cut off | revert the commit |
| D6 | An agent counts as working for 10 minutes after its last command, not 2. The queue's rule since SV5a | **By the reviewer:** the question also comes for an agent that ran its last command up to 10 minutes ago and has gone since | revert the commit: the card and the header then disagree between 2 and 10 minutes |
| **SV6a** | | | |
| D7 | A list looks again only at what changed, at what is near, and at the rest in turn | A row outside the 200 newest, starred and waiting ones whose **document** was deleted, renamed or came back shows it up to 10 minutes later. A click on it is right at once (K7) | raise `NEAR_REVIEWS` |
| D8 | A long log is folded in pieces. Shown: 113 to 120 ms in one turn | No | |
| **SV6b** | | | |
| D9 | Open gives the server a turn between its steps. Shown: 45 to 167 ms in one | No | |
| D10 | A star or a rename is one write. Shown: 31 for 31, and a half-done one | No | |
| D11 | When it cannot tell which review holds a file, Open stamps nothing. Shown by answering for it: the row's review was stamped, and took the page from the other | **By the reviewer, then** | no good way |
| D12 | A hand-over that could not be written down does not fail the Open. Shown: `ENOSPC` after the stamp | **By the reviewer, then:** the document opens, and one sentence | answer `no_agent` |
| D13 | A launch that opened its window says so. Shown: one window, an error, and "didn't answer" half an hour later | **By the reviewer, then** | no good way |
| D14 | The body is parsed first | No | look the review up first |
| D15 | The sweep looks only at the Library's own sessions. Shown: 640 looks a tick, now 1 | No | |
| D16 | Closing the last open session asks the server to stop once quiet | The server stops, two minutes later, when no page is open and nobody has the Library | leave the call out |
| **SV6c** | | | |
| D17 | A review's fold leaves memory an hour after its log last grew | No | |
| D19 | Only a changed session's rows are folded again. Shown: 42 ms for one changed review | No | |
| D20 | The answer says `still_reading`, and looks at the newest logs first. Shown: 0 after a start, and 75 in truth | **By the reviewer,** when the app reads the field (question 3). Before: the right number comes sooner | |
| **SV6d** | | | |
| D21 | Only what changed is sent. Shown: 5.4 MB every 15 s for one agent at work | No | never send a stamp |

D18 is not used.

### Wording that changes, for the owner

| Where | Today | New |
| --- | --- | --- |
| The Library, a row, D12 | the sentence of a fault inside the server, as if nothing had opened | Opened. No agent was asked: Lahe could not write the request down. |
| The menu bar, the first header while `still_reading`, D20, in the app | Waiting on you: 2 | Waiting on you: 2 so far |
| The menu bar's icon while `still_reading` and the count is 0 | the filled mark, "nothing waiting" | the question mark, "can't tell" |
| `helper.log`, D1 | summary: left out review `<id>`, which could not be read: `<why>` | the same; and: Library: review `<id>` could not be read just now (`<why>`). It is read again at the next look |
| `helper.log`, D3 | | summary: summary.json could not be read just now (`<why>`). The time it had still counts |
| `helper.log`, D11 | | Library Open of review `<id>`: could not tell which review holds its file (`<why>`). Nothing was stamped |
| `helper.log`, D13 | | catalog launch `<request>`: its answer could not be written (`<why>`). It is tried again |

"is listening", "is working, last active …", "last active …, not listening" and "stopped watching" stay as they are. They are true more often.

## 10. Slow, and not broken

"Slow" is a processor load of 50 to 90.

| Limit | What it does | When the machine is slow | Verdict |
| --- | --- | --- | --- |
| 45 s | a heartbeat counted as fresh | A loop of the monitor takes longer, and its agent was "away" | Gone from the card (D5). `monitor.js` and `codex_monitor.js` still use it: CLI slice |
| 2 min | a command counted as work | An agent thinking, or waiting for a build, was "away" | 10 minutes (D6) |
| 10 min | the same, now | An agent that works for longer with no `lahe` command and no monitor reads as away | Kept: the queue's rule |
| 15 s | the page's wait between lists | Counted from the end of the last answer. A slow list only makes the next one later | Kept |
| 15 s | the sweep, `review-files`' tick, the icon's check | One run at a time. The flag that says "running" is put back only when the last step went well: an error in the middle would stop all three until a restart (read, not run). **Edit in SV6b:** each step is caught by itself, and the flag always goes back | Changed |
| 30 min | an idle Library session | Longer in truth. Nothing slow makes it shorter: I1 needs a dead process | Kept |
| 30 min | a request, a launch | SV5a's | Kept |
| 24 h | an answered request leaves its row | | Kept, in the queue alone |
| 7 days | "This week" | The page's | Kept |
| 20 ms | a turn of the list | More turns. The answer is as long in coming as the processor is busy, and never thrown away | Was a count of units, up to 94 ms a turn |
| 30 ms | a poll's work | Less is done in each, the rest between polls. `still_reading` until it is done | Kept, and said (D20) |
| 5 s | the app's wait between polls | The app's | Kept |
| 4 s | the app's patience | A poll that waits behind another task for longer shows "can't tell" for one poll. True: `LAHE-menubar-cant-tell-flicker` | Kept: Swift |
| 10 min | reviews, sites and closed sessions looked at in turn | Longer with a page that asks less often. The summary's beat goes on as long as the app asks | Kept, and now the list's (D7) |
| 5 MiB | a log that is folded when `review.json` is behind | Not time | Kept |
| 60 s | projects worked out again | Every fourth list cost a third more looks | Gone (K6) |
| 1 h | a fold kept in memory | Folded again when the log grows | New |
| 1,000 | sessions that left | A whole list, once | New |
| none | a retry | D13's owed answer: once at each list or request. D4's failed close: at each tick, one log line | |

Nothing here throws away finished work and starts over. A list that a page no longer waits for is finished, and the next one starts from it.

### Every false statement when everything is up

| # | Says | When it is false | Slowness alone? | New |
| --- | --- | --- | --- | --- |
| 1 | "{agent} last active …, not listening", on a card | Its monitor's loop passed 45 s (*ran*) | **Yes** | Gone (D5) |
| 2 | the same | It works on an answer for over 2 minutes, its monitor ended to hand the comment over | **Yes** | After 10 minutes (D6) |
| 3 | the same | Its heartbeat could not be read, and no older one is held | No: file handles run out | Until the next look, 15 s |
| 4 | "no agent listening" | An agent that only tails the wake feed and ran no command for 10 minutes | No | Stands. `isListening` never asks `lsof` (SV3a) |
| 5 | "is listening" | The monitor's process number belongs to another program now, with no restart between | No | Stands (SV3a) |
| 6 | "is listening" | The monitor lives and its agent's window is stuck | No | Stands |
| 7 | "{agent} is attached but has stopped watching" | SV5a's rule: only 4 | | |
| 8 | No question before a session moves | 1, 2 or 3 (*ran* for 1) | **Yes** | Gone but for 3 and 4 |
| 9 | "File is gone. Open unavailable." | `meta.json` could not be read once (*ran:* until a restart) | No | Gone (D1) |
| 10 | the same | The document came back, or was deleted, and the row is not near | No | Up to 10 minutes. The click is right |
| 11 | "Some of this review's records can't be read." | Once true, said for ever (*ran*) | No | Gone (D1) |
| 12 | "No reviews yet." | The folder could not be listed (*ran*) | No | Gone: "couldn't load the list", and the old list stays |
| 13 | A review is missing from the list | A new one, made after the look had passed | Yes, by one list | Stands: an ask during a look gets the next one |
| 14 | The menu bar's count is too low | After a restart, until every review was looked at (*ran:* 0 for 75) | **Yes:** longer the slower it is | Said (D20), and the newest first |
| 15 | the same, for good | `summary.json` or the folder could not be read once (*ran*) | No | Gone (D1, D3) |
| 16 | The count is too high | A reply was read in a page whose mark has not arrived | Yes, until the page's next post | Stands |
| 17 | the same | A page with an old script posts no mark | No | Stands until a reload |
| 18 | "sessions: open 0" | The folder could not be listed (*ran*) | No | Gone (D1) |
| 19 | "Couldn't save the star" | Some of a fold had been changed (*ran*) | No: a full disk | Gone (D10): true when it is said |
| 20 | Open failed | The review was stamped, and the page would open (*ran*) | No: a full disk | Gone (D12) |
| 21 | Launch failed; "the Library didn't answer" | The window is open (*ran*) | No: a full disk | Gone (D13), unless the server stops before the disk has room |
| 22 | "This file's review is …" is not said, and the page shows other comments | `holderOf` failed | Seldom | Gone (D11) |
| 23 | `last active`, "This week" | The log could not be opened once: the row took `review.json`'s time (*ran*), and kept it | No | Gone (D1) |
| 24 | "is listening" on the Library's agent, and its session closed under it | D4 (*ran*) | No | Gone |
| 25 | "review ended", though the reviewer went on | SV5b's row 13 | No | Stands; on the board |
| 26 | Waiting, with nothing left to do | An item held by the page check whose change is there by now (`LAHE-library-dismiss-and-hide`) | No | Stands: SV4c's rule |

## 11. Order of work, and the cut

**Five parts. Each merges on its own.** 3,561 lines are too many for one builder, and one of them, SV6-0, should not wait.

| | SV6-0 | SV6a | SV6b | SV6c | SV6d |
| --- | --- | --- | --- | --- | --- |
| Holds | D1 to D6, in the old files | the reader | the actions, the sweep | the summary | only what changed |
| Old code | 6 places | about 1,850 lines | 676 | 904, and 130 of the reader | |
| New modules | 1 | 13 | 7, of which 2 are written | 8 | 3, all written |
| Needs | nothing. **It can start now** | SV6-0 | SV6-0, SV5b3 | SV6-0 | SV6a, SV6b, SV5b3 |
| Risk | what counts as "cannot tell" | P5 to P7, and K2 | O1's order, I1 | what is still to be read | the page's list |
| Builder | the orchestrator, or Sonnet | Sonnet | Sonnet | Sonnet | Sonnet |

**SV6a, SV6b and SV6c are built side by side,** each from the merge of SV6-0. They share one new file, `listed-parts.ts`, with the bytes of section 4, so git merges it with no conflict. They touch different old files, and different lines of `index.js`. The manifest and `target_layout.md` conflict by a line each.

**Merge SV6b and SV6c first, in either order, and SV6a after them.** Until then both work with the old reader, which has the same functions and shapes. SV6c calls `reviewPart(id, { since: Infinity })`: the old reader then counts nothing itself (it stops at the log's time), and the new count is SV6c's. SV6a's last step takes that argument, `unreadOf`, `menuText` and the fold of replies away, when nothing uses them.

Each step is test first, and committed when its own tests pass.

**SV6-0**

1. `found-file.ts`; `library_one_failed_read.test.js`, seen to fail
2. The change below, which was tried: the stagings of section 14 answer right with it, and all 618 cases of 10 old unit files and `server/store` pass. A folder in the file's place (`EISDIR`) counts as damaged, because `summary_routes` 339 rests on it
3. D5, a commit of its own: in `liveness.ts` `monitorAlive(input.monitor, rev, alive, input.bootedAtMs)` for `monitorFresh` on the line of `presence`; in `catalog_reader.js`, `presenceOf`, `bootedAtMs: nowMs - os.uptime() * 1000`. With its tests' edits
4. D6, a commit of its own

```diff
--- src/server/store/review-files.ts
+++ src/server/store/review-files.ts
@@ -103,2 +103,6 @@
 
+function isMissing(error: unknown): boolean {
+  return error instanceof Error && "code" in error && error.code === "ENOENT";
+}
+
 function rootKeyOf(root: string): string | null {
@@ -136,2 +140,6 @@
     const text = file === null || stat === null ? null : textOf(file);
+    if (stat !== null && text === null && before !== undefined && before.meta !== null) {
+      held.set(id, { key: null, meta: before.meta });
+      return;
+    }
     const meta = text === null ? null : parseMeta(id, parsed(text));
@@ -145,4 +153,2 @@
     if (listed && key !== null && key === rootKey) return [];
-    rootKey = key;
-    listed = true;
     let entries: fs.Dirent[];
@@ -150,5 +156,8 @@
       entries = fs.readdirSync(root, { withFileTypes: true });
-    } catch {
+    } catch (error) {
+      if (!isMissing(error)) return [];
       entries = [];
     }
+    rootKey = key;
+    listed = true;
     const before = held;
--- src/service/catalog_actions.js
+++ src/service/catalog_actions.js
@@ -597,2 +597,12 @@
 
+  /** Is this file there and not readable just now? Then nothing is known. */
+  function cannotTell(file) {
+    try {
+      fs.readFileSync(file, "utf8");
+      return false;
+    } catch (err) {
+      return err.code !== "ENOENT";
+    }
+  }
+
   function monitorLive(sessionId, session, nowMs) {
@@ -628,3 +638,3 @@
       if (owning[sessionId]) continue;
-      if (monitorLive(sessionId, session, nowMs)) {
+      if (cannotTell(stateDir.monitorPath(dir, sessionId)) || cannotTell(stateDir.activityPath(dir, sessionId)) || monitorLive(sessionId, session, nowMs)) {
         out.kept.push(sessionId);
--- src/service/catalog_reader.js
+++ src/service/catalog_reader.js
@@ -196,2 +196,4 @@
       result = { state: "bad", stat: stat };
+      // Not read is not damaged: it is read again at the next ask.
+      if (err && err.code) return result;
     }
@@ -344,2 +346,3 @@
     };
+    if (held.session.state === "bad") held.settled = false;
     sessionSnaps[sessionId] = held;
@@ -1082,2 +1085,3 @@
     } catch (err) {
+      if (err.code !== "ENOENT") throw err;
       return [];
@@ -1555,2 +1559,3 @@
     } catch (err) {
+      if (err.code !== "ENOENT") throw err;
       return [];
--- src/service/summary.js
+++ src/service/summary.js
@@ -150,3 +150,8 @@
     } catch (err) {
-      // Missing or corrupt: seeded fresh below.
+      // Missing or corrupt: seeded fresh below. Not readable just now: the
+      // cutoff already held, and nothing is written over it.
+      if (err.code && err.code !== "ENOENT" && err.code !== "EISDIR") {
+        if (sinceMs !== null) return sinceMs;
+        throw err;
+      }
     }
@@ -468,6 +473,10 @@
     if (since === null) return Promise.resolve(false);
+    try {
+      sessionIdList = reader.sessionIds();
+      ids = reader.reviewIds();
+    } catch (err) {
+      return Promise.resolve(false);
+    }
     sinceMs = since;
-    sessionIdList = reader.sessionIds();
     var sessionQueue = sessionIdList.slice();
-    ids = reader.reviewIds();
     pending = ids.slice();
@@ -630,3 +639,10 @@
     var key = settledKey(sessionsRoot);
-    if (first || key === null || key !== sessionsRootKey) sessionIdList = reader.sessionIds();
+    if (first || key === null || key !== sessionsRootKey) {
+      try {
+        sessionIdList = reader.sessionIds();
+      } catch (err) {
+        if (first) throw err;
+        key = null;
+      }
+    }
     sessionsRootKey = key;
@@ -654,3 +670,10 @@
     var key = settledKey(reviewsRoot);
-    if (first || key === null || key !== reviewsRootKey) ids = reader.reviewIds();
+    if (first || key === null || key !== reviewsRootKey) {
+      try {
+        ids = reader.reviewIds();
+      } catch (err) {
+        if (first) throw err;
+        key = null;
+      }
+    }
     reviewsRootKey = key;
```

This is the smallest change to the old files. It does not have U4 (the cutoff held in memory when the disk is full); SV6c brings that. It reads a candidate's two files twice, which SV6b ends.

**SV6a**

1. `listed-parts.ts`, `document-checks.ts`, `projects.ts`, `old-servers.ts`, with section 5's rows
2. `last-worked.ts`, `own-page.ts`, `review-facts.ts` with its pieces (D8), `placing.ts`
3. `sessions-seen.ts`, `fold-rows.ts`, `row-answer.ts`
4. `placed-reviews.ts`, `catalog.ts`, first building everything each time; the comparison; then what is kept (D7), the comparison again, and the counts
5. `reader.ts`, the forwarder, `index.js`, `requestFor` out; docs; browser specs
6. After SV6b and SV6c are merged: what only the old ones used goes; hand-back

*In between:* the old actions and the old summary run on the old reader until step 5, then on the new one through the forwarder.

**SV6b**

1. `listed-parts.ts`, `action-bodies.ts`, `action-parts.ts`; `store.ts` (D10); `sites.ts` (D11)
2. `idle-sessions.ts` and `stop-ask.ts` from section 4, with the moved cases; the sweep's comparison; `index.js` (D16, the timer's flag)
3. `open.ts`, with O1's order pinned; D9, D11, D12
4. `hand-over.ts`, D13; `actions.ts`, the forwarder; the comparison
5. Docs; browser specs; hand-back

*In between:* `catalog_actions.js` calls the new modules one after the other.

**SV6c**

1. `listed-parts.ts`, `menu-summary.ts`, `menu-text.ts`, `cutoff.ts`, `unread.ts`. `catalog_reader.js` takes `menuText` from the new module
2. `sections.ts`, `reply-watch.ts`, `kept-parts.ts`
3. `summary.ts` with today's rules, the forwarder, the comparison; then D17, D19, D20
4. The fixtures; docs; browser spec; hand-back

*In between:* `summary.js` stands whole until step 3.

**SV6d**

1. `library-changes.ts`, `list-answers.ts`, their random runs
2. The server: `actions.ts` answers `catalogRaw` bytes, `route-types.ts`, `library-routes.ts`, `index.js`; `docs/CONTRACTS.md`
3. The page: `held-list.ts`, then the six files; `library.ts` keeps a session's cards
4. D12's sentence, a commit of its own; browser specs, a screenshot, hand-back

*In between:* the server sends the whole list to a page that sends no stamp.

**Linux with Chromium is enough to build all five.** For the Mac, at the checkpoint: `check:menubar` (the app decodes the new fixtures), Firefox and WebKit, and one press of Launch. The app's own part of D20 is Swift: a few lines, on a Mac, after SV6c (question 3).

**Security review:** `document-checks`, `placing`, `open`, `hand-over`, `idle-sessions`, `list-answers`.

## 12. Docs, what was carried in, and the board

### File headers

The `read-when` line of each module that section 4 gives whole is there. The others:

| File | `read-when` |
| --- | --- |
| `listed-parts.ts` | Changing what the Library's list, its actions and the menu bar's summary know of one review or one row. |
| `review-facts.ts` | Changing what the Library reads of one review, or when a review's title, counts or time are wrong. |
| `last-worked.ts` | Changing what counts as work on a document, or when a review's last-worked time is wrong. |
| `own-page.ts` | Changing how a review is named, or which of its pages leads. |
| `document-checks.ts` | Changing which file a review's recorded path may lead to: a main copy, a script line's own page, or the page a folder opens on. |
| `projects.ts` | Changing the project a row is labelled with, or how the Library shows a path. |
| `old-servers.ts` | Changing how an old page server's record vouches for a review's file. |
| `placing.ts` | Changing whether Open can open a row, or which kind of row it is. |
| `sessions-seen.ts` | Changing which agent the Library says is on a session, or what it reads of a session's folder. |
| `placed-reviews.ts` | Changing what the Library keeps between two asks, or when a row is out of date or costs too much to look at. |
| `fold-rows.ts` | Changing which reviews show as one row, which of them a click opens, or what the row is called. |
| `row-answer.ts` | Changing a field of a Library row, or what a row may show of a path. |
| `catalog.ts` | Changing how the Library's list is built, or when it is slow, empty or out of order. |
| `reader.ts` | Changing what the Library's reader offers the server, the menu bar or a command. |
| `action-bodies.ts` | Changing what the body of a Library action may hold. |
| `action-parts.ts` | Changing what every Library action is given, who counts as another agent, or the owner check on a document's files. |
| `open.ts` | Changing what the Library's Open does, or when it opens the wrong page or moves a review it should not. |
| `hand-over.ts` | Changing Pick this up or Launch, or when the Library says one failed that went through. |
| `actions.ts` | Changing what the Library's list, star or rename does, or adding an action to the Library. |
| `found-file.ts` | Reading a small JSON file of the state folder where "not there" and "could not be read just now" must not be mixed up. |
| `stop-ask.ts` | Changing who asks the server to stop once nothing needs it, or what stop-when-quiet.json holds. |
| `idle-sessions.ts` | Changing which agent sessions the Library closes by itself, or when one was closed under a working agent. |
| `menu-summary.ts` | Changing what summary.read answers the menu bar app, or checking what an installed app reads. |
| `menu-text.ts` | Changing which characters a menu title or path may hold, or how long it may be. |
| `cutoff.ts` | Changing the time before which no reply counts for the menu bar, or when its count dropped to nothing. |
| `unread.ts` | Changing how the menu bar counts one review's unread replies, or when a count is wrong for one document. |
| `reply-watch.ts` | Changing how an agent's answer on a document nobody has open reaches the menu bar. |
| `kept-parts.ts` | Changing when the menu bar looks at a review again, or how long it takes to know everything after a start. |
| `sections.ts` | Changing a section of the menu bar's menu: what is in it, its order or its limit. |
| `summary.ts` | Changing what the menu bar's summary answer counts, or when its count is wrong. |
| `library-changes.ts` | Changing how the Library's list is put in order, or how a page brings the list it holds up to date from an answer that has only the changes. |
| `list-answers.ts` | Changing what the Library's page is sent when only some sessions changed, or when its list stays out of date. |
| `held-list.ts` | Changing how the Library page brings the list it holds up to date, or when it asks for the whole list again. |

### Where the why goes

Drafts. Adjust them to the code as built.

**`docs/ongoing/code/server-library.md`**

> ## Reading: "none" and "cannot tell"
>
> A Mac gives a program started at login few file handles. When they run out, a file that is there cannot be opened for a moment. The list used to take that for a missing or damaged file, and to remember it until the file changed. So one bad moment said "File is gone" about a document that was open in the next window, and closed the session of an agent that was working. What cannot be read is now neither kept nor acted on.
>
> ## `placed-reviews.ts`: what is looked at again
>
> The page asks every 15 seconds. Looking at every file of every review cost eight calls a review, 55,000 at 7,300. While the server runs it is the only one that writes a review's files, and it tells the reader when it does. A `meta.json` a command wrote is found by `review-files.ts`. What tells nobody is the document itself. So the rows a person sees first are looked at each time, and the others in turn.
>
> A click looks at the disk. A row can be old by minutes; an action never is.
>
> One new site used to build every row again, because the index of sites is a new object after each. An entry is changed in place, so it is the fields that decide a plan that are compared.
>
> ## `fold-rows.ts`
>
> Before 17 September 2026 every page of a folder was a review of its own. Those fold by folder. Two reviews of one document in one session are one row too. The lead is the newest, and it is what a click opens. A star or a name goes on all of them, because any of them can be the lead tomorrow.
>
> ## `last-worked.ts`
>
> Never a file's time. A compaction rewrites a log, and every compacted review read "worked on today".
>
> ## `document-checks.ts`
>
> A review's paths are page text. Three uses of one have a check of their own. The main copy of a removed worktree's document is handed to an agent as a command, so it may hold no quote. A review from before sessions is its document's only if the document says so, in its script line. And the page a folder opens on comes from the comments' own addresses.
>
> ## `open.ts`
>
> **Nothing is named before the last refusal.** A question to the reviewer that they answer with "Cancel" must leave nothing behind.
>
> **"No holder" was also the answer when the look failed.** Open then stamped the row's review, and the page showed it in place of the one with the comments.
>
> ## `hand-over.ts`
>
> A window that opened cannot be taken back. So from then on the answer is "launched", whatever the disk says, and the line that records it is owed.
>
> ## `idle-sessions.ts`
>
> Bare `lahe library` makes a session, and nobody closes it. This does, and only this kind: `created_by` is written once, so a session that is not the Library's is looked at once.
>
> ## `list-answers.ts` (SV6d)
>
> One agent's heartbeat changed one line of a 5 MB answer, and all of it was sent. The page now says which list it holds. A stamp names the start of the server too, so a number from another start is never taken for one of ours. A session that left and came back is in both lists, because the page may still hold its old rows.

**`docs/ongoing/code/server-menu-bar.md`**

> ## The summary
>
> **The cutoff is written once.** Without it, the day the icon is installed it would show every old question. It was also written again whenever the file could not be read, and each time every waiting reply was forgotten.
>
> **Too low is a false statement too.** After a restart the server knows nothing for a while. `still_reading` says so. An installed app is older than the server that answers it, so a field is added and none is changed.
>
> **The newest logs first.** A reply that waits is almost always in one of them.
>
> **An idle poll still asks each review with an unanswered item for its reply files.** A tool can append a line to one, and that moves nothing else.

Also there, from `summary.js`: a task of 30 seconds after a restart (17 to 42, 92 to 101); why files and not folders are looked at (195 to 215); why a read-only worktree copy never waits (292 to 303); ties of file times on a coarse disk (577 to 594).

**`docs/ongoing/code/browser-library-page.md`** (SV6d): the held list, and why a session's cards are kept by object. **`domain.md`**: `library-changes.ts`. **`contract.md`** 340 to 344 and the row of `summary.read`: the presence rule, `still_reading`.

**Other docs**

| Where | Edit | Part |
| --- | --- | --- |
| `docs/CONTRACTS.md` 1749 | `presence` | 0 |
| `docs/ongoing/LIBRARY.md` 104 to 112 | the same, 10 minutes | 0 |
| `docs/ongoing/code/server-sessions.md`, "The Library's queue and its sweep…" | The card uses the shared rule now | 0 |
| `docs/CONTRACTS.md` 1400 to 1475; `docs/ongoing/LIBRARY.md` 23, 41 | `not_written`, the order of the checks, the new paths | a, b |
| `docs/CONTRACTS.md` 1230 to 1277; `docs/ongoing/MENU_BAR.md` 7, 35 to 39 | `still_reading`, when a review is looked at, the new paths | c |
| `docs/CONTRACTS.md`, `catalog.list` | `?since=`, the change answer | d |
| `docs/diagrams/session_ownership.md`, "When the helper stops" | "mark it closed. The helper stays up" becomes: and, when it was the last open one, ask to stop once quiet | b |
| `docs/ongoing/PERFORMANCE.md` | Section 6's rows; the open item on the Library page goes | a, b, c, d |
| `docs/ongoing/ARCHITECTURE.md` 93, 151 | The new paths | a, b, c |
| `CLAUDE.md` | nothing | |
| `parts/target_layout.md` | The modules for the three rows | each |

`docs/diagrams/merge_on_load.md`, `item_lifecycle.md` and `review_round_trip.md` name nothing that changes. Run `npm run docs:tests` at the end of each part.

Left out as history: task owners, dates, names, plan numbers, phases, and the notes about page servers.

### What was carried in

| Carried in | Settled |
| --- | --- |
| The list is 4 to 6 MB, and one agent resends it | L5 to L9 (D21). 408 bytes for a heartbeat |
| Presence, one rule | N1, N2 (D5, D6). There was no `src/domain/liveness.ts`; the rule is in `sessions/liveness.ts` |
| "None" and "cannot tell" | G1 to G3, and `FoundHolder` (D11). The same mistake was in five more places, two of them worse (D2, D3) |
| `requestFor` | Dropped, both |
| A star or a rename writes once for each | S2 (D10) |
| The summary after a restart | M3, M4 (D20) |
| `readOnly(dir)` inside the reader | Stays: two commands need it. The actions' use goes |
| `origin/fix/helper-hot-paths` | Read. It is wholly in this branch's history; nothing is left in it |

### The board

| Row | This slice |
| --- | --- |
| `LAHE-library-sweep-cost` | Settles it (D15) |
| `LAHE-library-quiet-close-no-self-stop` | Settles it (D16) |
| `LAHE-helper-slow-review-floor` | Settles the list's and the summary's half (D8, M5). The other half, a folded answer that draws a page, is SV4c's |
| `LAHE-work-per-review-on-disk` | Settles two of its four: the open Library, and the summary that folds every row. Left: `lahe status`, and `service.json` |
| `LAHE-limits-under-load-rest`, part 1 | Settles the Library's part (D5). The guard against a second monitor is the CLI slice's |
| `LAHE-library-dismiss-and-hide` | Leaves it: a feature. Easier later: `hidden` is one more map in `catalog.json`, written like a star. Closing items from the Library needs a route that writes to a review with the Library's token, which none may do today: the owner's word |
| `LAHE-plain-status-takes-minutes` | Leaves it, and makes it easy: the reader holds each review's `waiting` and `ready`. One answer with those, behind the CLI secret, and `lahe status` asks only about the few that have some. CLI slice |
| `LAHE-title-recorded-late` | Its symptom in the Library is gone already for a document on disk: F5 reads the title from the file. Left for a dev server's page |
| `LAHE-menubar-cant-tell-flicker` | Leaves it: Swift. The server's longest turns get shorter |
| `LAHE-menubar-connection-reuse`, `LAHE-idle-battery-cost`, `LAHE-agent-name-default` | Leaves them |
| `LAHE-page-sets-target-path` | Leaves it: SV5b3's D20. K7, P5 and P6 do not rest on it |

**Rows to add:** `holderOfFile` goes through every review in memory for each Open; closing a session writes nothing when the wake feed fails, and only the monitor's own look finds it; the app reads `still_reading` (Mac); the two 45-second rules left in the CLI.

### What the next slices must do

- **SV7:** the timer's callback, when `index.js` becomes TypeScript: each step caught by itself. Stamp "Library seen" when the answer has gone too (from B13).
- **CLI:** `stop-ask.ts` for `session.js`'s copy; `lahe status` as above; a reader that is kept through one command.

## 13. Open questions

The spec is written as if each recommendation were accepted.

1. **SV6-0 on main now?** One moment without file handles makes a waiting question vanish for good, empties the server's reviews, or closes a working agent's session. The change is in section 11 and was tried. **Recommend yes, as one small pull request, before anything else of this slice.**
2. **D6: ten minutes, not two.** The two were chosen on purpose, so that an agent that left does not cause a question. The queue has ten since SV5a, so today the header can say "Hand-overs go to: A" while A's card says "not listening". The price is a question too many, up to ten minutes after an agent left; the price of two is a working agent cut off with none. **Recommend yes.** It is a commit of its own.
3. **What does the menu bar show while `still_reading`?** The words and the icon of section 9. **Recommend them,** as a small change to the Swift app after SV6c, on a Mac. Until then the installed app shows the number as today, and the right one sooner.
4. **D16: the server may stop itself** after the Library closed the last session. **Recommend yes:** it is what `lahe session close` does, and an installed server is never asked.
5. **D7: a deleted old document can read as openable for up to ten minutes.** **Recommend yes.** The click is right. The other way is 55,000 looks every 15 seconds.
6. **D12's sentence.** Recommend it.
7. **Should `catalog.json` keep a star for a review that is gone?** Today it does, for ever. Recommend leaving it: a review folder can come back from a backup, and the file is small.

## 14. What was run for this spec

One Linux machine, 4 cores, Node 24.24, tests as root. The scripts are outside the repository. Every state folder was made up, and under the temp folder.

| Run | Result |
| --- | --- |
| About 20 stagings of one failed read or write, on today's code | the "shown" and "ran" marks above |
| The same stagings of a failed read, on a copy with SV6-0's change | the count, the reviews and the sessions stay; a row is right at the next list |
| 618 unit cases on that copy, with the final change | 618 passed, 0 failed |
| D5, and D5 with D6, on a copy: 239 cases of 10 files | 14 and 15 fail: the edits of section 7 |
| 17 unit files, unchanged | 293 passed, 0 failed |
| Counts of file calls at 100, 1,000 and 7,300 reviews | section 6 |
| A real server at 7,300 reviews, over HTTP, and a profile of six Opens | the list, Open and star in section 6 |
| 60 changes to the checks, against 16 unit files | 30 caught, 30 not |
| `idle-sessions.ts`, written whole, in place of the old sweep | 13 of 14 old cases pass; the other is an edit of section 7. 640 looks a tick became 1 |
| `list-answers.ts`, `library-changes.ts`, `held-list.ts`, written whole | 9,000 random steps with each of six seeds, equal; one fault found and mended (L7), one planted and caught |
| All signatures of section 4, with the calls of section 3 | compile under the strict settings, and pass ESLint |

No body was written for the other modules. The new numbers for the list (4,000 looks) are worked out from the limits, not counted. No browser spec, no full suite, nothing in Firefox, in WebKit or on a Mac was run.

## Hand-back

**Size.** 103 statements. 33 modules for three files (3,561 lines). 293 old cases in 17 files: 16 move, 276 stay, 1 dropped.

**What someone would notice**

- One failed read no longer empties the menu bar's count for good, says "File is gone", or closes a working agent's session (D1 to D4).
- A slow agent's card says "is listening", and its session does not move without a question (D5, D6).
- The menu bar can say that it is still reading after a restart (D20).
- A full disk fails neither an Open that opened nor a Launch that launched (D12, D13).
- An old document that was deleted can look openable for up to 10 minutes. The click is right (D7).
- The server stops itself after the Library closed the last session (D16).

**Security, for the owner.** No check is weakened. D5, D6 and D11 tighten. Of 60 checks broken on purpose, 30 failed no test in 16 files; each gets one.

**Work that grew too fast**

- The list: 55,135 looks at 7,300 reviews with nothing changed. Now at most 4,000.
- One agent at work sent 5.4 MB every 15 seconds. Now under 1 KB.
- The sweep: 640 looks a tick. Now 1.
- One changed review folded every row for the menu bar. Now its session's.
- Left: finding who holds a file, 29 ms for each Open, in memory.

**Limits changed.** 45 seconds for a heartbeat: gone from the card. 2 minutes for a command: 10. Turns of the list: 20 ms, measured.

**Open questions, with my recommendation**

1. SV6-0 on main now, as one small pull request: yes, before anything else.
2. Ten minutes, not two: yes, the owner's word.
3. The app's words and icon while still reading: yes, on a Mac, after SV6c.
4. The server may stop itself (D16): yes.
5. Up to ten minutes for an old deleted document: yes.
6. The new sentence (D12): yes.
7. Stars of reviews that are gone: leave them.

**The cut.** SV6-0, the fixes: now. Then side by side: SV6a, the reader; SV6b, the actions and the sweep (needs SV5b3); SV6c, the summary. Merge b and c before a. Then SV6d, which sends only what changed. One Sonnet builder each, on Linux with Chromium.

**Proved by running.** The faults marked "shown" or "ran", on today's code. SV6-0's fix for failed reads: 618 old cases pass on it. The counts at three sizes, and a real server at 7,300 reviews. The sweep, written whole: 13 of 14 old cases pass, and the other one is an edit. The change answers, written whole: 54,000 random steps, equal; one fault found and mended, one planted and caught. All signatures compile.

**Only read.** The Swift app's reading of a new field, the timer whose flag can stay up, and what SV5b3 will export. The new list's 4,000 looks are worked out, not counted. No body was written for the other modules. No browser spec, no full suite, nothing on a Mac.

## 15. Settled by the orchestrator

This section wins over earlier ones.

1. **SV6-0 goes first,** as a pull request of its own: yes.
2. **D6, ten minutes and not two:** yes, as a commit of its own. The header and the card then say the same.
3. **The app while `still_reading`:** SV6c adds the field, and no Swift changes with it. The orchestrator makes the app's change afterwards, on a Mac. Its words and its icon are the owner's.
4. D16, the server may stop itself: yes. An installed server never does.
5. D7, up to ten minutes for an old deleted document: yes.
6. **D12's sentence is the owner's.** Until there is an answer the page says what it says today for a hand-over that nobody was asked for. The sentence is SV6d's last code commit, alone.
7. Stars of reviews that are gone: leave them.
8. **D4 holds from the first look.** When the server has never been able to read a review's `meta.json`, nobody knows whose review it is. No session is closed while that is so. The change in section 11 keeps an owner that was read once, and does not cover one that never was: SV6-0 covers both.
9. **The cut stands:** SV6-0; then SV6a, SV6b and SV6c side by side, SV6b from the merge of SV5b3; SV6b and SV6c merge before SV6a; then SV6d.
