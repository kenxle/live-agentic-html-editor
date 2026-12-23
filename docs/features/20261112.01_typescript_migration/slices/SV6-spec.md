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
