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
- **29 of 59 checks that were broken on purpose failed no test** in the 16 unit files that cover these three. Each gets one (section 5).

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
| `src/server/store/review-files.ts:120, 134` | A listing that failed changes nothing and is tried again. A `meta.json` that cannot be read just now keeps what was held (D2) | 0 |
| `src/service/catalog_reader.js:211, 393, 1077, 1557` | What could not be read is not kept, and a failed listing is an error (D1); the presence takes the computer's start (D5) | 0 |
| `src/service/summary.js:150, 635, 660` | D1, D3 | 0 |
| `src/service/catalog_actions.js:637` | D4 | 0 |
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

59 changes were made in copies of today's code, one at a time, and the 16 unit files of section 7 run (all but `review_follows_document`). 30 made a case fail. **29 did not**, and are marked **new**. A check marked new may be held by a file that was not run. The builder makes each change in the new module, sees the test fail, puts it back, and hands back this table.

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
