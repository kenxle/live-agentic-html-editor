---
read-when: Building or reviewing slice SV2 of the TypeScript migration.
---

# SV2 spec: the server's second layer, rebuilt under `src/server/`

Written against `5f26ded6` (main with SV1 merged, PR #126). The build branch must contain it.

SV2 converts nine server files that import only what SV1 converted: the event log, the wake feed, the `review.json` writer, the rule that lets the server stop itself, the records of the retired page servers, the address checks, the document styles, the link rules for rendered Markdown, and the menu bar app's build and login item.

Most of it keeps its behavior exactly. The changes people or agents can notice are in section 6. Three of them matter most:

- The event log is never cut. Today any `lahe` command that reads a review's log may shorten the file when its last line has no newline yet (D1).
- A time limit that runs out on a slow machine now means "no answer yet", not "no" (D7, D9, D13). Section 11 has every limit.
- The menu bar icon loads the way SV1 made the server's login item load, so an install over a loaded icon waits and retries (D12).

**This is two builders' work.** SV2a and SV2b share no import, only the manifest and two folder docs. Section 1 gives each half its files and order. One Sonnet builder each.

## 1. Scope

### Old files

First-non-space comment count, the same way as SV1.

| File | Lines | Comment | Blank | Code | Half |
| --- | --- | --- | --- | --- | --- |
| `log.js` | 694 | 234 | 44 | 416 | SV2a |
| `wake_feed.js` | 213 | 80 | 17 | 116 | SV2a |
| `review_writer.js` | 188 | 76 | 16 | 96 | SV2a |
| `self_stop.js` | 327 | 104 | 29 | 194 | SV2a |
| `static_servers.js` | 252 | 77 | 18 | 157 | SV2a |
| `addresses.js` | 342 | 63 | 30 | 249 | SV2a |
| `markdown_links.js` | 336 | 110 | 25 | 201 | SV2b |
| `styles.js` | 1,034 | 227 | 84 | 723 | SV2b |
| `menubar.js` | 618 | 157 | 49 | 412 | SV2b |
| **Total** | **4,004** | **1,128** | **312** | **2,564** | SV2a 1,228, SV2b 1,336 |

### New modules

| Module | From | Holds |
| --- | --- | --- |
| **SV2a** | | |
| `src/server/store/helper-log.ts` | `log.js` | `helper.log`: one safe line per call, and the once-per-key note |
| `src/server/store/event-log.ts` | `log.js` | `events.jsonl`: append, read, follow |
| `src/server/store/review-writer.ts` | `review_writer.js` | writing `review.json` |
| `src/server/sessions/wake-feed.ts` | `wake_feed.js` | the feed an agent host tails |
| `src/server/system/state-id.ts` | `self_stop.js` | the state folder's token, and the "different state folder" answer |
| `src/server/system/self-stop.ts` | `self_stop.js` | when the server stops itself |
| `src/server/sites/static-servers.ts` | `static_servers.js` | the retired page servers' records, and stopping what is left of them |
| `src/server/sites/folder-pages.ts` | `static_servers.js` | which page a folder opens at |
| `src/server/sites/addresses.ts` | `addresses.js` | proving port 80 and `.lahe` |
| **SV2b** | | |
| `src/server/sites/home-boundary.ts` | `markdown_links.js` | which folders and files Lahe may serve at all |
| `src/server/rendering/markdown-links.ts` | `markdown_links.js` | what one link in a rendered page becomes |
| `src/server/rendering/style-check.ts` | `styles.js` | the stylesheet and metadata rules |
| `src/server/rendering/style-files.ts` | `styles.js` | reading one style file, once and safely |
| `src/server/rendering/style-install.ts` | `styles.js` | `lahe style add` |
| `src/server/rendering/styles.ts` | `styles.js` | the installed styles: list, serve, copy beside a page |
| `src/server/menu-bar/build.ts` | `menubar.js` | the one build recipe |
| `src/server/menu-bar/app.ts` | `menubar.js` | login item, install, show, remove, rebuild, state |
| `src/server/menu-bar/rebuild-tick.ts` | `menubar.js` | the 15-second check |

Eighteen modules, and one function added to SV1's `src/server/store/state-dir.ts` (`finishLastLine`, B1).

The plan's target paths all hold. The extra files are the splits: a security rule on its own (`home-boundary`, `style-check`), and a file whose two halves have different readers (`helper-log`, `state-id`, `folder-pages`).

**`targetSlug` is not moved; it is dropped (open question 1).** The plan sends it to `review-writer.ts` as "its only caller". That caller is `fileBaseFor`, and nothing calls `fileBaseFor`: `review.json` has had a fixed name since the agent contract became one file. SV2a removes `src/domain/target-slug.ts`, its test, its line in `domain.md`, its entry in the `normalize` row of the manifest and its part of `src/shared/normalize.js`. The layer bundle loses that code, so the orchestrator rebuilds `dist/` at the checkpoint as usual.

### Forwarders

Each old path keeps one statement. Where a caller or a test replaces a function on the object, or several modules stand behind one path, it is an ordinary object:

```js
// src/service/log.js
module.exports = Object.assign({}, require("../server/store/helper-log.ts"), require("../server/store/event-log.ts"));
// src/service/wake_feed.js
module.exports = require("../server/sessions/wake-feed.ts");
// src/service/review_writer.js
module.exports = require("../server/store/review-writer.ts");
// src/service/self_stop.js
module.exports = Object.assign({}, require("../server/system/state-id.ts"), require("../server/system/self-stop.ts"));
// src/service/static_servers.js
module.exports = Object.assign({}, require("../server/sites/static-servers.ts"), require("../server/sites/folder-pages.ts"));
// src/service/addresses.js
module.exports = require("../server/sites/addresses.ts");
// src/service/markdown_links.js
module.exports = Object.assign({}, require("../server/sites/home-boundary.ts"), require("../server/rendering/markdown-links.ts"));
// src/service/styles.js
module.exports = Object.assign({}, require("../server/rendering/style-check.ts"), require("../server/rendering/style-files.ts"), require("../server/rendering/style-install.ts"), require("../server/rendering/styles.ts"));
// src/service/menubar.js
module.exports = Object.assign({}, require("../server/menu-bar/build.ts"), require("../server/menu-bar/app.ts"), require("../server/menu-bar/rebuild-tick.ts"));
```

- `test/unit/menubar.test.js:458` replaces `tick` on the menu bar object, and `index.js` calls `menubarModule.tick(...)` through it. That is why the object must be ordinary.
- No two modules behind one path export the same name. Lint does not check this. A test in each half does: it counts the names behind the forwarder against the sum of the modules' names.
- In `src/shared/manifest.js` the nine entries move from `NON_BUNDLE_FILES` (lines 314, 317, 318, 321, 322, 324, 326, 328, 331) to `FORWARDERS`, owner `TypeScript SV2`.

### Order of work

**SV2a**, each step test first, committed when green:

1. `state-dir.ts` `finishLastLine`, then `helper-log.ts`
2. `event-log.ts` (the largest risk in the slice; do it fresh)
3. `wake-feed.ts`, `review-writer.ts`, and `targetSlug` out
4. `state-id.ts`, `self-stop.ts`
5. `folder-pages.ts`, `static-servers.ts`
6. `addresses.ts`
7. The old-against-new comparison (section 5), docs, browser specs

**SV2b**:

1. `home-boundary.ts`, `markdown-links.ts`
2. `style-check.ts`, `style-files.ts`, `style-install.ts`, `styles.ts`
3. `build.ts`, `app.ts`, `rebuild-tick.ts`
4. The comparison, docs, browser specs

The halves can run at the same time. Both edit `manifest.js` (different lines) and `server-sites.md` (different sections). Whoever merges second resolves those two.

### Folder docs

The comments worth keeping move to `docs/ongoing/code/`: `server-store.md`, `server-sessions.md`, `server-system.md`, `server-sites.md`, `server-rendering.md`, and a new `server-menu-bar.md`. Section 9 has the text. Paths named elsewhere that change:

| Where | Names | Half |
| --- | --- | --- |
| `docs/ongoing/FREE_WRITING.md:49,125`, `scripts/compact_draft_history.js:46` (comment) | `log.js` | SV2a |
| `docs/ongoing/LIBRARY.md:125`, `docs/CONTRACTS.md:1861`, `docs/diagrams/session_ownership.md:165` | `self_stop.js` | SV2a |
| `docs/ongoing/DOC_STYLE_BUILD.md:36,93` | `static_servers.js` | SV2a |
| `docs/ongoing/code/contract.md:145` | `addresses.js` | SV2a |
| `docs/ongoing/code/domain.md:8,186` | `target-slug.ts` | SV2a |
| `docs/ongoing/STATIC_SITE_FOLDER.md:76,103` | `markdown_links.js` | SV2b |
| `docs/ongoing/STYLES.md:7,45,81` | `styles.js` | SV2b |
| `docs/ongoing/MENU_BAR.md:7,61`, `macos/menubar/README.md:31`, `scripts/check_menubar.js:10,44` (comments) | `menubar.js` | SV2b |

Run `npm run docs:tests` at the end of each half; the test index lists every test.

## 2. Behavior

Statements tagged **New** differ from today; the D number is in section 6. Everything else is today's behavior and is pinned as it is.

### SV2a

#### `store/state-dir.ts`: one addition

- **B1.** `finishLastLine(file)` makes sure the next append starts a line of its own. When the file exists, is not empty and does not end in a newline, it appends one newline and answers `true`. Otherwise it writes nothing and answers `false`; a missing file is `false`. It goes through `appendLine`, so a symlink is refused. It reads one byte, never the file. **New.**

#### `store/helper-log.ts`

- **B2.** One call writes one line to `helper.log`: the ISO time, a space, the text, a newline. It makes the state folder if needed, creates the file owner-only, refuses a symlink, returns the line written, and passes the same line to `onLine` when there is one.
- **B3.** Every control character in the text (U+0000 to U+001F, U+007F to U+009F) is written as `\x` and two lowercase hex digits. So no value can end the line or start a second one, and the text stays readable.
- **B4.** Text over 4,000 characters, counted after B3, is cut to 4,000 and ` [log line truncated]` is added.
- **B5.** A second argument that is a finite number is used as the time in place of now. Anything else is ignored.
- **B6.** `createNoteOnce(log, fullLine, { repeats })` writes a line the first time its key is seen, or up to `repeats` times. A `repeats` that is not a whole number above zero means 1.
- **B7.** It keeps at most `LOG_NOTE_CAP` (256) keys. The first new key past that writes `fullLine` once, and from then on nothing is written, not even a known key's repeats.
- **B8.** With no log, or a log that throws, `say` does nothing and never throws. `REFUSAL_REPEATS` is 8.

#### `store/event-log.ts`: storing

This file is the reviewer's words. The rules below are the promise; section 5 says how each is proved.

- **B9.** `append(review, events)` takes one event or a list, and answers `{ accepted, duplicates, rejected, seq }`. `accepted` and `duplicates` are event ids in the order given. `seq` is the review's highest number afterwards.
- **B10.** Each stored event is one line: the event as given, with `review`, `seq` and `received_at` set by the log, never by the poster. Key order is unchanged from today, so the bytes are too.
- **B11.** `seq` goes up by one per stored event and is never reused or lowered while this process holds the review, whatever happens to the file. `received_at` comes from the server's clock (`now`).
- **B12.** An event is refused, and nothing about it is stored, for the first of these that holds. The `reason` is exact:

  | Case | `rejected` entry |
  | --- | --- |
  | not a JSON object | `{ reason: "an event must be a JSON object" }` |
  | no `event_id`, or not a non-empty string | `{ reason: "missing event_id, which is the idempotence key" }` |
  | a type that is not one of `EVENT_TYPES` | `{ event_id, reason: "unknown event type " + JSON.stringify(type) }` |
  | already stored | not refused: its id goes in `duplicates` |
  | a bad `reply.seen` (B13) | `{ event_id, reason }` |
  | a record that `validateChoice`, then `validateRun`, refuses | `{ event_id, code, reason: code + ": " + reason }` |

- **B13.** `reply.seen` needs a non-empty string `item` (`reply.seen needs an item id`) and a `stamp` of 1 to 64 characters (`reply.seen needs a stamp of 1 to 64 characters`). Any other key whose value is not `null`, outside `event`, `event_id`, `ts`, `seq`, `review`, `item`, `stamp`, refuses it: `reply.seen carries only item and stamp, not a, b, c`, naming the first three.
- **B14.** An id is a duplicate when it is on disk, when a compaction took it out of the log (B24), or when it came earlier in the same call. A refused event does not use up its id: the same id, fixed, is stored later.
- **B15. One call, one write.** Every accepted line of a call goes to the file in one append, in order. Today each event is its own write, so 40 events are 40 opens. **New, D2.**
- **B16. Look before numbering.** Before it numbers anything, `append` reads whatever the file gained since this process last looked, from any writer, and counts those ids and numbers as its own. Today only a first load does. **New, D3.**
- **B17. A last line with no newline is finished, not cut.** When the file does not end in a newline, `append` calls `finishLastLine` and looks again (B16) before it numbers anything. What was there stays on disk. If it was a whole event that lost only its newline, it now counts as stored, and the same event posted again is a duplicate. If it was half an event, it is an unreadable line and every later read passes over it. The helper log says `review <id>: the last line of its log had no newline; ended it there and kept its bytes`. **New, D1.**
- **B18. Nothing else writes.** `read`, `since`, `epoch` and `currentSeq` never change `events.jsonl`. **New, D1.**
- **B19. A write that fails** (a full disk, a file that cannot be opened) throws out of `append`. Nothing is reported as accepted. The ids and numbers of that call stay unused, except those of lines that did land whole: the next call finds them (B16) and answers `duplicates` for them. A half-written last line is handled by B17. So the page's own retry stores each event exactly once. **New, D2:** today the events before the failure are kept and numbered, and the caller still gets the error.
- **B20.** `onAppend(review)` is called once per call that tried to write, after the write, and also when the write failed, because some lines may have landed. It is not called when nothing was accepted. **New, D2** for the failed case.
- **B21.** A helper-log line that cannot be written never fails an append. **New, D2.**
- **B22.** The first use of a review in a process makes its folder, owner-only, and refuses a symlink at every level.

#### `store/event-log.ts`: reading

- **B23.** `read(review)` returns every readable event in file order. An empty line is skipped. A line that is not a readable event is skipped and the file is left alone.
- **B24.** Ids in `events.jsonl.compacted-ids` beside the log count as stored. The file holds one JSON string per line; other lines are skipped. It is read when the review is first used and again after a rewrite is noticed, and never written here. When it exists and cannot be read: `review <id>: could not read its compacted-ids file: <message>` in the helper log.
- **B25.** Unreadable lines are reported once per review per process, by the first `append`: `review <id> has an unreadable log line: <reason>`, plus ` (and <n> more)` when there are more. A process that only reads says nothing. Today every process that opens the log writes one line for each. **New, D4.**
- **B26.** `since(review, cursor)` returns the events whose `seq` is above the cursor, in order. A cursor that is not a number is 0. The cheapest source that can answer is used: the events kept in memory; the bytes the file gained; the whole file, only when the cursor is older than what is kept.
- **B27.** What is kept in memory is the newest events, at most 256 of them and at most 1 MiB, and always at least one.
- **B28.** Looking at a file that has not changed costs one `stat` and two reads of at most 256 bytes, and reads none of its events. A longer file is read from where the last look ended, 64 KiB at a time. Bytes are decoded one whole line at a time, so a character split across two reads is never broken.
- **B29.** Bytes after the last newline are left for the next look. They are parsed once, when the line is whole.
- **B30.** The file is read again from the top when it is not what was read before plus new lines: it is shorter; its inode changed; its time changed and its size did not; its first 256 bytes changed; the 256 bytes before the reading point changed; or a new line has no `seq`, or one that is not above the last.
- **B31.** `epoch(review)` goes up by one each time B30 happens, and only then, so a caller that keeps a summary of the log knows to start over. `read` notices a rewrite too, and moves the same number; today a `read` that lands between a rewrite and the next `since` hides the rewrite. **New, D3.**
- **B32.** `currentSeq(review)` is the highest number handed out or seen.

**Every path that writes `events.jsonl`:**

| Writer | When | What keeps the lines safe |
| --- | --- | --- |
| The server, `append`, from `routes.js`, `reviews.js`, `replies.js` | all day | B15 to B19 |
| `lahe review` and `lahe add` (`add.js:1174`), same `append` | only when no server holds the review | the same |
| `scripts/compact_draft_history.js` | by hand, refuses while a server runs | writes beside and renames; unreadable and unfinished lines are kept byte for byte (`compact_draft_history.test.js:439`); B24 and B30 are this module's half |

#### `store/review-writer.ts`

- **B33.** `writeReviewJson(review, { dir, review: id })` writes `<state folder>/reviews/<id>/review.json` and returns the path. The bytes are `stringifyReview(review)`. It makes the review's folder if needed, refusing a symlink at every level.
- **B34. Security.** The folder comes from the server's own state folder, never from a request. The file name is fixed. The folder is resolved to its real path first.
- **B35. Security.** It refuses to replace a symlink, `the destination exists and is a symlink: <path>`, or anything that is not a plain file, `the destination exists and is not a regular file: <path>`. Both errors carry `code: "CLI_PATH_REFUSED"` and `failure`. Nothing is written, through the link or beside it.
- **B36.** The text goes to `.review.json.<12 random hex>.tmp` in the same folder, created only if that name is free, mode 0600, and is then renamed over the old file. A reader sees the old file or the new one, never part of one.
- **B37.** When the write or the rename fails, the temp file is removed, the old `review.json` stays, and the error goes to the caller. Today the temp file stays behind each time, on a disk that may be full. **New, D5.**
- **B38.** The file is not forced to the disk before the rename. **New, D5.**

#### `sessions/wake-feed.ts`

- **B39.** `ensure(session)` makes the session's folder and an empty `wake.log`, owner-only, and returns its path. An existing feed is left as it is, and two callers at once never empty it.
- **B40.** The feed is only ever appended to: same file, same inode, never cut, replaced or rotated. Anything else leaves a waiting `tail -f` deaf with no error.
- **B41.** `appendWork({ session, review, item, rev })` appends `{"at","kind":"work","review","item","rev","drain"}` and returns the line, or `null` when this session already has a line for that review, item and rev. A `rev` that is not a number is written `null`. A missing session, review or item throws `wake_feed.appendWork: session, review and item are all required`.
- **B42.** The set of lines already written is read from the file the first time a process is asked about a session, so a restart does not repeat a line.
- **B43.** `appendSessionEvent(session, kind)` appends `{"at","kind","drain"}` for `takeover` or `closed`.
- **B44.** `appendReviewEnded(session, review)` appends `{"at","kind":"ended","review","drain"}` once per review, and returns `null` the second time. A missing argument throws `wake_feed.appendReviewEnded: session and review are both required`.
- **B45.** `drain` is `drainCommand(session, flagFor(dir))`. No line carries a note, a change or page text. The bytes of every line are unchanged.
- **B46.** A key counts as written only after the append succeeded, so a failed write is tried again by the next call.
- **B47.** When the feed does not end in a newline, the new line starts on a line of its own (`finishLastLine`). Today it is glued to the half line and an agent host cannot read either. **New, D1.**
- **B48.** `read(session)` returns every line that is a JSON object, and skips the rest. A missing feed is empty.

#### `system/state-id.ts`

- **B49.** `stateToken(dir)` returns the random token in `<dir>/state-id`. It writes one (32 hex characters and a newline, 0600) when there is none; of two processes starting at once, one wins and both read the winner's. When the token can be neither read nor written it is `null`, and so is an empty file.
- **B50.** `stateFolderMismatch(dir, live)` is `true` when the server that answered `/health` reports a different `state_id`. It is `false` when it reports none, and `false` when this folder's own token cannot be read. The second is **new, D6**: today an unreadable file makes a command say the server uses a different folder.
- **B51.** `differentFolderSentence(host, port, dir)` is `the helper on <host>:<port> uses a different state folder than <dir>. Point this command at that helper's folder (--state-dir, or LAHE_STATE_DIR), or use another --port`.

#### `system/self-stop.ts`

- **B52.** Creating it removes a `stop-when-quiet.json` left from before, so a close that happened before this server existed never stops it.
- **B53.** `check()` stops the server, once, by calling `onStop(reason)`, and returns the reason. Otherwise it returns `null`. After it has stopped, it does nothing.
- **B54. The state folder is gone.** Reason `state directory gone`. It needs both: the token file missing on two checks in a row, or holding a different token; and `service.json` missing or not naming this process by pid and start time. It holds with a session open and for an always-on server.
- **B55.** A token or `service.json` that cannot be read, for any reason but not existing, is never evidence. The token back after one miss starts the count again. A different token in a folder whose `service.json` still names this process is adopted, and the server stays up.
- **B56. Quiet.** Reason `quiet`. It needs an ask (`stop-when-quiet.json`), and two minutes with no review window open and no Library poll, counted from the latest of: the ask, this server's start, the last check that saw a window, the last Library poll, and the last wake from sleep. Then, last, no agent session may be open.
- **B57.** When that last look finds an open session, the ask is removed: that session's own close decides again. Today the sessions are read first, on every check while an ask stands, and each look reads every session's file. **New, D8.**
- **B58.** A check more than four intervals after the one before means the computer slept, and starts the two minutes again.
- **B59.** An always-on server never stops for being quiet.
- **B60.** An ask whose file or time cannot be parsed counts from now. No ask, or a file that cannot be read, is no ask.
- **B61.** A session list that throws means "do not stop". A log that cannot be written does not keep it up.
- **B62.** Before stopping for quiet it removes the ask and logs `stopping: no open agent session, no open review window and no Library poll for <n> seconds since the last session close left this helper running`.
- **B63.** `start()` checks every `sweepMs` (15 seconds unless given) on a timer that never holds the process open; a second `start()` changes nothing. A check that throws is logged as `self-stop check failed: <message>` and the next one still runs. `stop()` ends it.

#### `sites/folder-pages.ts`

- **B64.** `folderPages(dir)` lists the `.html` and `.htm` files directly in a folder, any case, in byte order. It never looks into subfolders. A folder that cannot be read has none.
- **B65.** `folderEntryPage(dir)` is `index.html`, else `index.htm`, else the first page, else `null`.

#### `sites/static-servers.ts`

- **B66.** `allRecords(dir)` returns `{ file, meta }` for every `ss_*.json` under each session's `static-servers` folder whose name matches `^ss_[A-Za-z0-9_-]+\.json$`, whose `schema` is 1 and whose `root` is a string. Folders with unsafe names, and files that cannot be read or parsed, are skipped. It writes nothing.
- **B67.** `spellingsOf(file)` is the absolute path, and its real path when that differs. `coveragePath(meta, spellings)` is the URL path the file had on that server: its `root`, then `logical_root`, then its mounts in recorded order, first match wins, each path segment percent-encoded; `null` when nothing covers it. It touches no disk. Today every call resolves the file's real path again, once per record. **New, D10** (no difference in answers).
- **B68.** `stopLeftovers(dir)` goes through the records with no `stopped_at` and answers how many processes it stopped. It never holds the event loop for the whole walk: every folder and file is read through the asynchronous calls. **New, D9.**
- **B69. Security.** A process is signalled only when its own health answer, at `/.lahe-static-health/<id>/<instance>` on its recorded port, carries the record's id, instance, start time and pid. A pid the system has given to another program is never touched.
- **B70.** What each probe answer does. **New, D9**, where today "slow" is treated as "someone else":

  | Answer | What happens |
  | --- | --- |
  | The recorded pid is not running | No request. The record is closed |
  | Refused, or a finished answer with another identity, or one that is not 200 or not JSON | The process is not touched. The record is closed |
  | That server | `SIGTERM`, then up to 5 seconds for it to end. Ended: the record is closed and it counts. Still running: the record stays open and it does not count |
  | No answer in 5 seconds, or the connection broke | The record stays open. The next server start tries again |

- **B71.** Closing a record sets `stopped_at` and `stop_reason: "page servers are retired: the helper serves this page"`, keeps every other field, and is written beside and renamed. A record closed meanwhile is left alone. One that cannot be written is left for the next start.

#### `sites/addresses.ts`

- **B72.** `report()` is `{ port_free: { on, verified, reason }, lahe_names: { on, verified, reason } }`, a copy. `on` says whether install set the option up. Before the first check an option that is on says `not checked yet`; one that is off says `not set up`, or the reason install recorded for port 80.
- **B73.** Nothing is trusted because a file says so. An option that is off is never checked and nothing is sent.
- **B74. Port 80 is proved** when a request for a fresh random path under `/.lahe-forward-check/`, sent to port 80 on 127.0.0.1, arrives at one of the server's own pages listeners. The check ends at that moment; it does not wait for the answer.
- **B75. Port 80 is refuted** by a refused connection, or a finished answer when nothing arrived: `port 80 does not reach the pages port <p>; addresses keep :<p>`. It is off at once.
- **B76. No answer about port 80** (15 seconds passed, or the connection broke) leaves the last verdict as it is. After three in a row it is off, with `port 80 did not answer the check in time; addresses keep :<p>`. When nothing has been proved yet that reason shows from the first one. **New, D7.**
- **B77. `.lahe` is proved** when the server's own name server sees the exact random name the system was asked for. An answer without that is another program.
- **B78. Security.** `.lahe` is off after any check that did not prove it. The reason is one of:

  | Case | Reason |
  | --- | --- |
  | An address came back, and our name server never saw the question | `another program answers .lahe lookups on this computer, not Lahe's name server` |
  | The system says there is no such name | `this computer does not send .lahe lookups to Lahe (<resolver file>)` |
  | No answer in 15 seconds, or the system's own "try again" | `the .lahe check got no answer in time; it runs again soon` **New, D7** |
  | The name server is not running | the bind failure, `the name server could not answer on port <p> (<code>)`, else `the name server is not running` |

- **B79.** Only the one value a check is waiting for is kept. Whatever else reaches the pages listener or the name server is not stored, and a value sent before the check does not prove it.
- **B80.** One check runs at a time; asking during one returns the same one. A name lookup that is still going when its time runs out is not joined by a second: until it settles, a check of `.lahe` is "no answer". **New, D7.**
- **B81.** `schedule()` checks again 5 minutes after a check that got its answers. After one that did not, the next is in 30 seconds, then 1, 2 and 4 minutes, then every 5. **New, D7.** An `intervalMs` of 0 means only when asked. Timers never hold the process open.
- **B82.** A change is logged once, `port-free addresses: verified`, `port-free addresses: off, <reason>`, `.lahe names: verified` or `.lahe names: off, <reason>`, and `onChange(report)` is called once per check that changed anything.
- **B83.** `listen()` starts the name server on the recorded port when install recorded a resolver. A port it cannot have turns `.lahe` off with a reason and throws nothing. `start()` is `listen`, one check, then `schedule`.
- **B84.** `close()` ends the timers, takes the listeners off, closes the name server, and ends a check that is waiting. A check that finishes after it reports nothing and calls nothing. Today a port 80 program that takes the connection and never finishes its answer leaves the check running for good, and no check ever runs again. **New, D7.**
- **B85. Security.** `LAHE_FORWARD_CHECK_PORT` (1 to 65535) and `LAHE_NAME_CHECK_SERVER` (`127.0.0.1:<port>` only) count only for a state folder under the temp folder. Anywhere else they are ignored and logged: `ignoring LAHE_FORWARD_CHECK_PORT and LAHE_NAME_CHECK_SERVER: test settings, honored only for a state folder under the temp folder`, naming the ones that were set.
- **B86.** `printedPort()` is 80 when port 80 is proved, else the pages port.

### SV2b

#### `sites/home-boundary.ts` (security)

- **B87.** `homeRoot()` is the real path of the home folder. An absolute `LAHE_HOME_DIR` replaces it. A folder that cannot be resolved is used as written.
- **B88.** `mountableDir(dir)` is `true` only when the folder's real path is the home folder or under it. A relative path, a missing folder or anything that is not a string is `false`. Hidden folders are treated like any other.
- **B89.** `isSecretPath(real)` is `true` for each of these under home, and everything inside it: `.ssh`, `.aws`, `.gnupg`, `.config/gh`, `.config/gcloud`, `.netrc`, `.git-credentials`, `.npmrc`, `.kube`, `.docker`, `Library/Keychains`. It refuses both the spelling under home and the folder that spelling leads to when it is a symlink.
- **B90.** Where the eleven lead is kept for 60 seconds per home folder. The unresolved spelling is compared every time, so a secret folder made a second ago is refused at once; only where a new symlink leads waits.
- **B91.** `isPage(file)` is `true` for `.md`, `.markdown`, `.html` and `.htm`, any case.

#### `rendering/markdown-links.ts`

`classify(href, sourceDir, registry)` says what one link becomes. The first that matches:

- **B92. Security.** A scheme other than `http`, `https`, `mailto` or `tel` is `{ kind: "blocked", scheme }`. The scheme is read as a browser reads it: tabs and line breaks anywhere are dropped, leading control characters and spaces are dropped, case is ignored. So `java<tab>script:` is blocked.
- **B93.** An empty link, a scheme or `//host` is `external`. `#...`, `?...` alone is `anchor`.
- **B94.** The path part is percent-decoded; one that does not decode is used as written. A relative path that stays under the page's folder is `relative`, whether or not the file exists, unless the page is served through a mount and is past its limit (B98): then it is `inert`, `too-many`.
- **B95.** Anything else is resolved to its real path, and is `{ kind: "inert", target, reason }` for the first of: `missing`; `not-a-file`; `outside-home` (the real path, so a symlink out of home is refused); `secret`; `outside-home` again when its folder may not be mounted; `no-follow`; `too-many`. `target` is the path as the author meant it, not the resolved one. **Security:** these six, their order and their names do not change.
- **B96.** What is left is `{ kind: "translate", url, dir, target }`. `url` is the folder's address, the file name percent-encoded, and the link's own `?` and `#`.
- **B97.** A folder's address is `/.lahe-source/<first 16 hex of the SHA-256 of its path>/`. When it sits inside a folder already mounted, it is the deepest such mount's address and the rest of the path. Otherwise it becomes a mount of its own and is listed in `added`.
- **B98.** One render names at most 256 files under mounts. The next is `too-many` and counted in `past`. A file named before never counts twice. A link inside the page's own folder counts only when the page is itself served through a mount (`inMount`).
- **B99.** With `follow: false` (a notes page) a link that leaves the folder the page is served from is `no-follow`. A folder is the page's own when the page sits in the mount that covers it.
- **B100.** `linked` lists the real path of every page a link now points at, once each, in order: translated ones, and relative ones that exist, are files, stay inside the folder by real path and are not secret.
- **B101.** Asking about the same path twice in one render gives the same answer and touches the disk once, and the home folder is resolved once per render. Today every link resolves the home folder up to three times and searches the lists of files already named from the start. **New, D10** (no difference in answers).

#### `rendering/style-check.ts` (security)

`checkStylesheet(text, { fonts })`, `checkStylesheetBytes(bytes, { fonts })` and `checkMetadata(value)` answer `{ ok: true, ... }` or `{ ok: false, reason }`. The rules and every sentence below are copied exactly from `styles.js`. `<x>` stands for `clean(x)`.

- **B102.** `clean(value)` replaces every control character and bidirectional override (U+0000 to U+001F, U+007F to U+009F, U+202A to U+202E, U+2066 to U+2069) with `?`, and cuts text over 80 characters to 77 and `...`. The source spells those characters as escapes.
- **B103.** The bytes come first. `<label>` is `the sheet`, or `its data: SVG`:
  - `<label> starts with a UTF-16 byte-order mark; a style must be UTF-8`
  - `<label> holds a NUL byte; a style must be UTF-8 text`
  - `<label> is not valid UTF-8`

  A UTF-8 byte-order mark is allowed and dropped.
- **B104.** The text is read once, left to right, the way CSS Syntax Level 3 reads it: CR LF, CR and FF are one newline and NUL is U+FFFD; comments and strings are skipped; an unescaped newline ends a string and what follows is CSS; a backslash and newline continue it; names ignore case; a vendor prefix does not change what a function is.
- **B105.** Refused in the sheet:
  - `it has a backslash escape outside a string, which can spell url( or @import in a way a check misses`
  - `it uses @import, which loads another stylesheet`
  - `it has an @charset other than "utf-8"; a style must be UTF-8`
  - `it uses <function>(), which can fetch a file by name and is not allowed in a style`, for `image-set`, `image`, `cross-fade`, `src` and `element`
- **B106.** Refused in the shape of a `url()`:
  - `it has a url() whose string is broken by a newline`
  - `it has url(<value>) with something after its string`
  - `it has a url(<value> ...) with a space inside it`
  - `it has a url() holding a backslash escape; write the path plainly`
  - `it has a url(<value> ...) that a browser would read as broken`
- **B107.** The value of a `url()` is read as a browser does: tab, CR and LF dropped anywhere, control characters and spaces trimmed. Then:
  - `fonts/<name>` or `./fonts/<name>` is allowed when the folder holds that font. Otherwise `it names fonts/<name>, which is not a .woff2 font`, `it names fonts/<name>, which is not a font name Lahe takes`, or `it names fonts/<name>, which the folder lacks`
  - a `data:` address goes to B108
  - anything else: `it has url(<value>), which reaches outside the style; a style may use only url("./fonts/<file>.woff2") and data: images`
- **B108.** A `data:` address:
  - `it has a data: url with no comma`
  - `it has a data: url of type <type>; only data:image/svg+xml, data:image/png and data:font/woff2 are allowed`, with `none` for an empty type
  - `it has a data: url with the parameter <parameter>`, for any but `charset=...` and a last `base64`
  - an SVG is percent-decoded to bytes, then base64-decoded only when the header ends in `;base64`, then goes through B103 and B109
- **B109.** `its data: SVG holds <what>`, for the first of these found in the lowercased text: `href, which can load another file`; `url(, which can load another file`; `@import, which can load another file`; `an & entity, which can spell a fetch this check cannot read`; `a backslash, which can spell a fetch this check cannot read`; `src=, which can load another file`; `foreignObject, which can hold HTML`; `a style element, which is CSS this check does not read`; `image-set, which can load another file`; `image(, which can load another file`; `src(, which can load another file`; `an XML encoding other than UTF-8`.
- **B110.** Percent-decoding works on bytes, in one pass. A valid `%XX` is one byte; any other character is its UTF-8 bytes; a lone half of a surrogate pair is EF BF BD. The result is byte for byte what it was. On a 1 MB payload it takes about 10 ms where it took about 150, and it runs inside the server when a style's file changes. **New, D10** (no difference in answers).
- **B111.** Metadata, first match:
  - `metadata.json must hold a JSON object`
  - `metadata.json has a control character or a bidi override in metadata<.path>`, looking at every key and string at any depth
  - `metadata.json needs a name of letters, digits, spaces, hyphens, apostrophes and ampersands, at most 40 characters`
  - `metadata.json's description must be text of at most 300 characters`
  - `metadata.json's version must be at most 20 letters, digits, dots, plus signs and hyphens`
  - `metadata.json's palette must be a list of {"value": "#hex"}`
  - `metadata.json's palette entry <n> is not {"value": "#hex"} with 3, 4, 6 or 8 hex digits`

  It returns only `name`, `description`, `version` and the first six palette colours. A missing or `null` description, version or palette is empty.

#### `rendering/style-files.ts` (security)

- **B112.** `readOnce(file, limit, label, options)` reads a file through one open handle: it is looked at without following a link, opened without following one, and checked again on the open handle. Answers besides the bytes, `<label>` first: `is missing` (with `missing: true`), `is a symlink; a style's files are read from real files only`, `is not a regular file`, `cannot be read (<code>)`, `is too large: <n> bytes, and the limit is <1 MB>`.
- **B113.** For a file about to be served it also refuses `<label> has more than one hard link`, `<label> cannot be resolved` and `<label> resolves outside the styles folder`.
- **B114.** Given what was kept from an earlier read, it returns that without reading when size, both times, inode and device are all the same.
- **B115.** `checkFolder(folder, label)`: `is missing`, `is a symlink; a style is read from real folders only`, `is not a folder`, `cannot be read (<code>)`.
- **B116.** The limits: stylesheet 1 MB, `metadata.json` 64 KB, 16 fonts of 2 MB each, `DESIGN.md` and licences 1 MB each. A font name is `^[a-z0-9][a-z0-9._-]*\.woff2$`.

#### `rendering/style-install.ts`

- **B117.** `idFromFolderName(name)` lowercases, turns spaces and underscores into hyphens, and answers `null` when that is not a style id.
- **B118.** `readStyleFolder(folder)` reads and checks a folder and writes nothing. It takes `style.css`, `metadata.json`, `fonts/*.woff2`, `DESIGN.md` and licence files (in the folder and in `fonts/`), and leaves everything else behind without a word. A name ending `.woff2` is a font even when it looks like a licence. Its own refusals, first match:
  - `there is no folder at <path>`, or B115 on the folder itself
  - `the folder name <name> does not make a style id: use letters, digits, hyphens, spaces or underscores, at most 40 characters, starting with a letter or digit. Rename the folder`
  - `"international" is the International Style, Lahe's own house style, and cannot be installed. Rename the folder`
  - `the folder has no style.css`; `the folder has no metadata.json; it needs one with at least a name`; `metadata.json is not valid JSON`; B111
  - `<fonts/name> is not a .woff2 font; a style's fonts are .woff2 files only`
  - `<fonts/name> is not a font name Lahe takes: lowercase letters, digits, dots, hyphens and underscores, ending .woff2`
  - `fonts/ holds <n> fonts, and a style may have at most 16`
  - `style.css is refused: <reason>`
- **B119.** `install(dir, folder)` writes the bytes it checked into a new folder beside the target, renames an installed style aside, renames the new one in, and removes the old. Files are owner-only. It answers `{ ok: true, id, name, replaced, folder }`.
- **B120.** Every failure is an answer, never a throw, and leaves no `.new-` or `.old-` folder: `could not install <id> (<code or message>)`, followed by `; the earlier install is kept` when the old one was put back, or `; the earlier install could not be put back (<error>), so reinstall it`.
- **B121.** One add of an id at a time, by the lock file `.<id>.lock`. A second one answers `another lahe style add of <id> is running; try again when it finishes`. A lock that cannot be taken for another reason: `could not take the install lock for <id> (<error>)`.
- **B122.** The lock names its owner: `<pid> <nonce>`. Only a lock whose owner is gone is taken over, however long the owner takes; past ten minutes it is taken over anyway, because the system may have given the pid to another program. A lock with no pid (written by an older Lahe) is taken over after 60 seconds, as today. **New, D11:** today any lock older than 60 seconds is taken from an add that is only slow.
- **B123.** A lock is taken over only when it still holds what was read. When another add got there first, its lock is put back and this one stands down.
- **B124.** Only this add's own lock is released.

#### `rendering/styles.ts`

- **B125. Security.** An installed style is checked again when it is read, not only when it was installed: each folder real, each file one link and inside the styles folder, metadata and stylesheet passing. So a folder copied in or edited by hand cannot skip the rules.
- **B126.** A checked file's bytes and answer are kept while its size, both times, inode and device stay the same, and, for a stylesheet, while its font list does. A rewrite that keeps the size and puts the modified time back is still seen.
- **B127.** `list(dir)` is every installed style sorted by name, ignoring case, then id. One that fails is listed with its reason. A missing styles folder lists nothing.
- **B128.** `answer(dir, rest)` serves three shapes under `.lahe-styles`: `index.json`, `<id>/style.css` and `<id>/fonts/<name>.woff2`. Anything else is a 404. `index.json` holds only styles that pass and only `id`, `name`, `description` and `palette`. A style that fails is a 404 whose `refused` names it and the cleaned reason, for the helper log. The types are `application/json; charset=utf-8`, `text/css; charset=utf-8` and `font/woff2`.
- **B129.** `reservedRest(path)` is the segments after the last `.lahe-styles`, or `null`.
- **B130.** `linkTag(id)` is `<link rel="stylesheet" href="./.lahe-styles/<id>/style.css">`.
- **B131.** `copyBeside(dir, id, targetDir)` copies the checked stylesheet and fonts to `<targetDir>/.lahe-styles/<id>/`, refusing a symlink on the way, and answers `{ copied: true }`. A style that is missing or fails is not copied: `{ copied: false, reason }`.

#### `menu-bar/build.ts`

- **B132. Security.** A build compiles only `LaheMenuBar.swift`, with `Info.plist` beside it, and only from `macos/menubar` in the clone given. Each must be a plain file. They are copied into a fresh folder first, and the copy is what is hashed and compiled. The compiler is `/usr/bin/xcrun swiftc` with its arguments as a list, never through a shell.
- **B133.** The flags are `-swift-version 5 -target <arch>-apple-macosx13.0 -O`, then `-D <name>` for each compile-time name, then `-o` and the source. A name outside `^[A-Za-z_][A-Za-z0-9_]*$` throws `not a compile-time name: <name>` before anything runs. `arm64` and `x64` are the only architectures; another throws `no menu bar app for the <arch> architecture`.
- **B134.** The stamp is a SHA-256 over the recipe and each file's name, length and bytes. **It must come out exactly as today:** a different stamp makes every installed Mac rebuild its icon once for nothing.
- **B135.** The new app replaces the old by rename, and the old one is put back when that rename fails. Nothing is replaced unless the build succeeded.
- **B136.** The answer is `{ ok: true, app, stamp, builtAt }` or `{ ok: false, code, message, stamp? }`:

  | Code | When | Message |
  | --- | --- | --- |
  | `no_tools` | `xcrun --find swiftc` ran and said no | `the menu bar icon needs Apple's command line tools, and this Mac does not have them (xcrun could not find swiftc). Run` `` `xcode-select --install`, then `lahe install --menu-bar`. `` |
  | `source` | a file is missing, or not a plain file | `the menu bar app's source <path> is missing`; `<path> is not a plain file, so it is not built` |
  | `compile` | the compiler ran and failed | `swiftc failed: <first 20 lines>`; `swiftc reported success but wrote no program` |
  | `not_finished` | either command ran out of time or was ended | `this Mac did not finish building the menu bar app (<what it said>). Nothing is wrong with the app; run the same command again when the Mac is less busy.` **New, D13** |

  A `compile` or `not_finished` answer carries the stamp of the copy it was compiling.
- **B137.** The compiler gets 30 minutes; every other command SV1's 120 seconds. **New, D13:** today 10 minutes and 30 seconds, and either running out is reported as a broken source or missing tools.
- **B138.** The build folder is `menubar/.build-<pid>-<random>` and goes away with the build, whatever happened. Starting a build clears folders whose process is gone, and any older than an hour. `buildRunning(stateDir)` is `true` while a folder's process is alive and it is under an hour old. **New, D13.**

#### `menu-bar/app.ts`

- **B139.** `describeApp({ home, uid, label, stateDir })` is SV1's macOS `LoginItem` for the icon, with `restart` and `print` added. The plist is what SV1's `plistText` writes with `keepAliveOnCrash`: started at login, and again only after a crash, so Hide holds until the next login. The slice changes no byte of it. A label that is not Lahe's or a test's throws.
- **B140.** `installApp` builds, writes the plist, loads it with SV1's `loadItem`, starts it, and records the `menubar` block: `app`, `label`, `login_item`, `source_stamp`, `built_at`. So an icon already loaded is unloaded, waited for, and its load tried again when launchd answers 5 or 37. **New, D12.** A failed build writes no plist and records nothing. A load that failed is still recorded, and `loaded` says what launchd answered.
- **B141.** `showApp` starts the item. When launchd does not know it, it is loaded with `loadItem` and started. **New, D12.** Any other failure is `launchd did not start the menu bar app (<what it said>)`, code `launchctl`.
- **B142.** `showApp` runs nothing when the icon is not installed (`the menu bar icon is not installed;` `` `lahe install --menu-bar` adds it ``), or when the plist is not exactly what this state folder writes (`the menu bar app's login item <path> is missing or not what Lahe writes for this state folder, so it was not started; run` `` `lahe install --menu-bar` ``). Both are code `not_installed`.
- **B143. One label, many state folders.** No `launchctl` call is made on the icon unless the plist at the fixed path is exactly this folder's. "This folder's" means today's text, or the text an earlier Lahe wrote for the same folder: when `isInstalledText` is in `login-item.ts` (branch `fix/helper-priority`), `ownsItem` asks it. A change to the plist text without that turns every installed icon into another folder's: no rebuild, `show` refused, and `lahe uninstall` leaves its login item behind. `removeApp` then unloads the item and removes the plist; it always removes this folder's app and block.
- **B144.** `rebuildNow` builds from the clone `install.json` names, never from the folder it runs in. On success it moves the block's stamp, clears `last_error`, and restarts the icon only when launchd says it was running, so a hidden icon stays hidden. `restart` in the answer is `restarted`, `was-not-running`, `other-folder`, `failed` or `unknown`. The last two are **new, D14**: today both are told as "it was not running".
- **B145.** A failed rebuild keeps the old app, logs `rebuild failed (source <first 12 of the stamp>): <message>` in `menubar.log`, and records `last_error: { at, message, source_stamp }`. For `not_finished`, `source_stamp` is `null`, because nothing is known to be wrong with that source. **New, D13.**
- **B146.** `appState` reads and changes nothing: `{ installed, running, stopped, lastError }`. `running` is `null` when launchd did not answer. **New, D14.**
- **B147.** `menubar.log` gets one entry per rebuild: the ISO time, a space, the text, later lines indented four spaces. One that cannot be written is let go.
- **B148.** Writing the block changes nothing else in `install.json`. With no `install.json`, nothing is written.

#### `menu-bar/rebuild-tick.ts`

- **B149.** `tick({ stateDir })` rebuilds when the source stamp of the installed clone differs from the recorded one. It answers `{ rebuilt, reason }`, and the reasons are a union: `not_macos`, `building`, `not_installed`, `source`, `current`, `failed before`, `resting`, `another state folder's icon`, `did not finish`.
- **B150.** A quiet tick reads `install.json` and stats two files. The source is hashed only when a stat changed.
- **B151.** One build at a time per state folder, counting a build another process has in hand (B138). So a server restarted during a build, which is what a `git pull` does, waits for that build instead of starting a second. **New, D13.**
- **B152.** The build runs in a process of its own, `node bin/lahe.js menubar rebuild --state-dir <dir>` from this server's clone, so the server never waits on a compiler. **New** in its command only: today it runs `menubar.js` itself, which a forwarder cannot be. One that cannot start is logged: `could not start the rebuild: <message>`.
- **B153.** A stamp whose failure is recorded is not tried again until the source changes. After any other rebuild that did not succeed, the tick waits an hour before it tries that stamp again (`resting`). **New, D13:** today a rebuild that crashes, on a full disk say, starts again every 15 seconds for good.

### Hot paths, and what each grows with

| Path | How often | Work, and what it grows with |
| --- | --- | --- |
| `append` | every batch of keystrokes | Two stats, three small reads, one write. The size of the batch, not of the log |
| `since`, `epoch` | every projector tick and reply poll | One stat and two reads of 256 bytes when nothing changed; then the new lines. Never the log |
| First use of a review in a process | once per review | The whole log, once. Unchanged; `LAHE-work-per-review-on-disk` |
| `appendWork` | every Send | One small append. The feed is read once per session per process |
| `writeReviewJson` | every change to a review's items | The size of that review's file. The forced disk write goes (about 6 ms median and up to 41 ms each time, measured at a load of 111; 0.4 ms without) |
| Self-stop check | every 15 s | Two small files. **Fixed:** every session's file was read on each check while an ask stood, which lasts as long as a page is open |
| `stopLeftovers` | server start | Every session's folder, now without holding the event loop. **Fixed** |
| `allRecords` | once per server life, first page | Every session's folder, in one go. Unchanged: SV4 owns the caller |
| `coveragePath` | per record per Library row that changed | **Fixed:** one real path per file, not one per record |
| Address check | every 5 minutes | Two lookups. Nothing |
| `classify` | per link per render | **Fixed:** a page with the same link many times asks the disk once |
| Style list and files | when the panel opens, when a page loads its style | One read and check when a file changed, else stats. The number of installed styles |
| Menu bar tick | every 15 s, always-on only | Two stats and `install.json`. Nothing |

Two carried rules hold and are not touched: a second `aliasMap` call resolves no path (`sites_mappers.test.js:505`), and a second Library sweep reads no unchanged file (`catalog_reader.test.js`). SV2a runs both files after it changes `coveragePath`. No synchronous child process runs in the server from any of these nine files: the only ones are in the commands a person runs and in the rebuild's own process.

## 3. Callers

**Breaks** marks a call that changes and must be edited in the same commit. Nothing else needs an edit. "No reader" means no file under `src`, `test`, `scripts` or `bin` names it, and it is not exported again.

### `log.js`

| Export | Readers |
| --- | --- |
| `createEventLog` | `index.js:251` (with `onAppend`), `add.js:1153`, `reply.js:382`, `session.js:396`, `status.js:857`, `ask_helper.js:54` and `catalog_requests.js:127` (only for `helperLog`), `markdown.js:665` (late, for `helperLog`), `page_routes.js:121,1302`, two scripts, `test/fixtures/menubar/state.js`, about 65 tests |
| its `now` option | `no_stale_excuse.test.js:244`, `agent_liveness.test.js:493`, `held_release_clock.test.js:77,155`. Kept |
| `createNoteOnce`, `REFUSAL_REPEATS`, `LOG_NOTE_CAP` | `auth.js:61,62`, `index.js:498`, `page_routes.js:2071,2080,2602,2603`, `log_caps_round2.test.js` |
| `repairTornTail` | No reader. Gone with D1 |

### `wake_feed.js`, `review_writer.js`

| Export | Readers |
| --- | --- |
| `createWakeFeed` | `agent_sessions.js:361`; through it `routes.js:598,636`, `review.js:325`, `library.js:227`; `end_review.test.js:137` |
| the feed's `path`, and its `now` option | No reader. Gone |
| `writeReviewJson` | `projection.js:623,906`, `projection_review_json.test.js` |
| its `{ reviewRoot }` form | Only `projection_review_json.test.js:495`. **Breaks:** that case plants its symlink in the review's own folder instead |
| `randomHex`, `fileBaseFor`, `assertInsideRoot`, `writeAtomic` | No reader. `fileBaseFor` goes with `targetSlug`; the other three are private |

### `self_stop.js`

| Export | Readers |
| --- | --- |
| `createSelfStop` | `index.js:1233`. **Breaks:** `index.js` passes `sweepMs` in the options and calls `start()` with nothing. Today the interval given to `start` also changes what counts as sleep, by assignment |
| `REASON` | `index.js:1246`, tests |
| `stateToken` | `index.js:233` |
| `stateFolderMismatch`, `differentFolderSentence` | `add.js:1035`, `install.js:281,303,316`, `session.js:312`, `always_on.test.js:192` |
| `GRACE_MS`, `SWEEP_MS`, `WAKE_FACTOR`, `MISSES_TO_STOP`, `namesProcess`, `createDirWatch` | No reader. Private |

### `static_servers.js`

| Export | Readers |
| --- | --- |
| `coveragePath` | `catalog_reader.js:502` and `:1138`. **Breaks:** both pass `spellingsOf(file)`. `coveringRecord` works it out once, before its loop |
| `folderPages`, `folderEntryPage` | `add.js:730`, `status.js:303`, `catalog_reader.js:1170` |
| `SCHEMA` | `catalog_reader.js:487`, `test/helpers/old_server_record.js`, three tests |
| `allRecords` | `page_routes.js:1739`, two tests |
| `stopLeftovers`, `RETIRED_REASON` | `index.js:1143` (not awaited), `sites_step3.test.js` |
| `isExactServer` | No reader. Private, and three-way (B70) |

`heal_script_line.test.js` and `helper_self_stop.test.js` require the module and never use it. Drop the lines.

### `addresses.js`

| Export | Readers |
| --- | --- |
| `createAddresses` | `index.js:1110`, which uses `listen`, `schedule`, `verifyNow`, `report`, `printedPort`, `laheNamesVerified`, `close` |
| `envSeams`, `FORWARD_PATH`, `start`, `nameServerPort` | `addresses.test.js` only. Kept: they are how the real sockets are tested |
| `heldCount` | One test. Gone, with the case rewritten (section 5) |
| `printedOrigin` | One test. Gone: the callers use `printedPort()` with the contract's `siteOrigin` |
| `CHECK_EVERY_MS` | No reader. Private |

### `markdown_links.js`

| Export | Readers |
| --- | --- |
| `createRegistry` | `handled_check.js:757`, `markdown.js:491,689`, `page_routes.js:1581`; they read `added`, `linked`, `past` |
| `classify` | `markdown.js:499`, tests |
| `MARKDOWN_EXTENSIONS`, `mountPrefix`, `FILE_LIMIT` | `markdown.js:30,190,507,737`, `page_routes.js:605,620,1553,2202` |
| `mountableDir`, `isSecretPath`, `isPage`, `homeRoot` | `page_routes.js:499,598,780,849,2521,2526`, `sites.js:75,238` |
| `SECRET_PATHS` | `mount_files.test.js:617` |
| `ALLOWED_SCHEMES`; the registry's `follow`, `mounts`, `refused`, `name`, `nameOwn`, `note`, `add` | No reader outside the module. Private |

### `styles.js`

| Export | Readers |
| --- | --- |
| `install`, `list`, `clean`, `FOLDER_HELP` | `commands/style.js`, `markdown_style_file.spec.js` |
| `answer`, `reservedRest`, `SEGMENT`, `clean` | `page_routes.js:2128,2134,2156` |
| `isStyleId`, `RESERVED_ID`, `linkTag`, `copyBeside`, `clean` | `markdown.js:144,615,620,706,711`. `styles.ts` exports `isStyleId` and `RESERVED_ID` again from the contract until SV3 |
| `checkStylesheet`, `checkStylesheetBytes`, `checkMetadata`, `idFromFolderName`, `readStyleFolder`, `LIMITS` | Tests, and the modules here |
| `index` | One test. Gone: the case asks `answer(dir, ["index.json"])`, which is what a page asks |
| `_hooks`, `_lockPath` | `styles.test.js`, `style_command.test.js`. **Breaks:** B119's `onStep`, and the path spelled in the test |
| `ID_PATTERN`, `RESERVED_NAME`, `hrefFor`, `inspect` | No reader. The last two are private |

### `menubar.js`

| Export | Readers |
| --- | --- |
| `installApp`, `removeApp`, `describeApp`, `LOG_FILE`, `FAILED` | `install.js:547,551,579,741,742` |
| `showApp`, `rebuildNow`, `LOG_FILE`, `FAILED` | `commands/menubar.js`. **Breaks:** it words each `restart` value (D14) |
| `appState`, `LOG_FILE` | `status.js:396-413`. **Breaks:** `running: null` gets its own words (D14) |
| `tick` | `index.js:1179`, through the object |
| `build`, `SOURCE_DIR`, `SOURCE_FILES`, `EXECUTABLE`, `FAILED` | `scripts/check_menubar.js` |
| `appPath`, `sourceStamp`, `XCRUN`, `targetFor`, `LABEL` | `menubar.test.js`, `install_command.test.js` |
| `MACOS_FLOOR`, `compileCommand`, `defaultRunner` | No reader. Private |
| `ownsItem` | No reader outside. `rebuild-tick.ts` reads it now |
| `node src/service/menubar.js rebuild` | Its own tick. Gone (B152) |

## 4. Module design

### Rules every module follows

SV1's rules, unchanged (`SV1-spec.md`, section 4), plus these for this slice:

- `fs`, `childProcess`, `http`, `dns` and `dgram` are imported as default objects and called through them. `helper_reads_only_the_tail.test.js` replaces `fs.readFileSync` and counts, and the disk-full tests replace `fs.appendFileSync` and `fs.renameSync`; a named import would miss all of them.
- The clone root is `import.meta.dirname` plus `../../..`.
- A read of the disk, a socket or `install.json` is `unknown` until parsed where it enters.
- Numbers in the tables of section 11 are named constants in the module that uses them, not exported unless a caller reads them.

### Checks on strings that become types

| Today | Becomes |
| --- | --- |
| A probe answers `true` or `false`, and "too slow" is `false` | `ProbeAnswer`: `ours`, `not-ours`, `no-answer` |
| An address check answers `true` or `false` | `CheckAnswer`: `proved`, `refuted` (with why), `no-answer` |
| `classify` returns an object whose fields depend on `kind`; `reason` is any string | `LinkVerdict`, a union, and `InertReason` |
| The registry returns `null` and leaves the reason in a `refused` field | `Mounted`: `{ ok: true, url }` or `{ ok: false, reason }` |
| `result.code === "launchctl"`, `FAILED.*` | `FailureCode`, read off one `FAILED` table |
| `restarted` and `owned`, two flags for five outcomes | `Restart` |
| The tick's `reason` | `TickResult`, a union |
| `/is not installed$/.test(entry.reason)` and `/not a regular file/.test(reader.reason)`: code matching its own sentences | `missing: true` and `notAFile: true` on the answer |
| A state token file that is `{token}`, `{missing}` or `{unreadable}` | `TokenRead`, a union on `state` |
| `"yes"`, `"no"`, `"unknown"` from `namesProcess` | `Naming`, the same three as a type |
| The wake line's `kind` | `WakeKind` from the contract; `appendSessionEvent` takes only its two |
| A null `head`, `brink`, `ino` and `mtimeMs` that must be null together | `ReadingPoint | null` |

### `src/server/store/state-dir.ts` (one addition)

```ts
export function finishLastLine(file: string): boolean;
```

- It sits beside `appendLine` because three append-only files need it: the event log, the wake feed, and the Library's request queue, which has its own copy in `catalog_requests.js` until SV5 converts it.

### `src/server/store/helper-log.ts`

```ts
export const LOG_NOTE_CAP = 256;
export const REFUSAL_REPEATS = 8;

export interface HelperLog {
  helperLog(line: string): void;
}

export interface HelperLogOptions {
  readonly dir: string;
  readonly onLine?: ((line: string) => void) | undefined;
}

export type WriteHelperLine = (line: unknown, at?: number) => string;

export interface NoteOnce {
  say(key: string, line: string): void;
}

export function createHelperLog(options: HelperLogOptions): WriteHelperLine;
export function createNoteOnce(log: HelperLog | null, fullLine: string, options?: { readonly repeats?: number | undefined }): NoteOnce;
```

- `HelperLog` moves here from `heal.ts`, which imports the type. One shape, one spelling.

### `src/server/store/event-log.ts`

```ts
import type { LoggedEvent } from "../../contract/events.ts";
import type { WriteHelperLine } from "./helper-log.ts";

export interface Rejection {
  readonly event_id?: string;
  readonly code?: string;
  readonly reason: string;
}

export interface AppendResult {
  readonly accepted: readonly string[];
  readonly duplicates: readonly string[];
  readonly rejected: readonly Rejection[];
  readonly seq: number;
}

export interface EventLogOptions {
  readonly dir: string;
  readonly now?: (() => number) | undefined;
  readonly onAppend?: ((reviewId: string) => void) | undefined;
  readonly onHelperLog?: ((line: string) => void) | undefined;
}

export interface EventLog {
  readonly dir: string;
  readonly append: (reviewId: string, events: unknown) => AppendResult;
  readonly read: (reviewId: string) => LoggedEvent[];
  readonly since: (reviewId: string, cursor?: number | null) => LoggedEvent[];
  readonly epoch: (reviewId: string) => number;
  readonly currentSeq: (reviewId: string) => number;
  readonly helperLog: WriteHelperLine;
}

export function createEventLog(options: EventLogOptions): EventLog;
```

- **One function looks at the file: `catchUp(state)`.** `append`, `read` and `since` all start with it. It reads what is new, or starts over and moves the epoch. It is the only place that adds to the ids, raises the number or moves the reading point, so there is no second copy of that rule to forget (today `readTailInto` returns the events but leaves the ids and the number alone).
- `append` is then: `catchUp`; if bytes are left after the last newline, `finishLastLine` and `catchUp` again; sort the events into accepted, duplicate and refused; one `appendLine` of the joined lines; on success, add the ids and raise the number. `catchUp` answers whether bytes are left over, so the usual append asks nothing extra.
- After its own write, `append` leaves the reading point where it was. The next look reads those lines back. It is the size of the batch, and it is what makes B19 come out right with no special case.
- Per review, in memory: the ids (`Set<string>`), the highest number, the reading point `{ bytes, ino, mtimeMs, head, brink }` or `null`, the kept tail, the epoch, and the count and first reason of unreadable lines.
- `since` answers from the kept tail when its first event is at or before `cursor + 1`. That is right because the tail is one unbroken run ending at the newest event, which B30's last rule guarantees.
- The dates and record checks come from `contract/choice.ts` and `domain/run-check.ts`. Both take `unknown`.
- `createEventLog` still returns `helperLog`, because about 65 tests and six callers use it. It is `createHelperLog({ dir, onLine: onHelperLog })`, nothing more.

### `src/server/store/review-writer.ts`

```ts
import type { ReviewJson } from "../../domain/review-json.ts";

export interface ReviewPlace {
  readonly dir: string;
  readonly review: string;
}

export function writeReviewJson(review: ReviewJson, place: ReviewPlace): string;
```

- Not `state-dir.ts`'s `writeAtomic`: that one's temp name can be guessed and is not created exclusively. The rule here (B36) is a security rule and stays.
- The old check that the path "resolved outside the review root" is gone because it cannot happen: the name is a constant joined to the resolved folder.

### `src/server/sessions/wake-feed.ts`

```ts
import type { WakeKind } from "../../contract/agent-commands.ts";
import type { JsonObject } from "../../contract/json-object.ts";

export interface WakeLine {
  readonly at: string;
  readonly kind: WakeKind;
  readonly review?: string;
  readonly item?: string;
  readonly rev?: number | null;
  readonly drain: string;
}

export interface ReadyWork {
  readonly session: string;
  readonly review: string;
  readonly item: string;
  readonly rev?: number | null | undefined;
}

export interface WakeFeed {
  ensure(sessionId: string): string;
  read(sessionId: string): JsonObject[];
  appendWork(work: ReadyWork): WakeLine | null;
  appendSessionEvent(sessionId: string, kind: "takeover" | "closed"): WakeLine;
  appendReviewEnded(sessionId: string, reviewId: string): WakeLine | null;
}

export function createWakeFeed(options: { readonly dir: string }): WakeFeed;
```

- `read` returns what is on disk, so it is a `JsonObject`, not a `WakeLine`: an older Lahe or a hand may have written it.
- The one set per session holds both kinds of line, so `appendReviewEnded` stops reading the whole feed.
- `routes.js` checks `typeof wake.appendReviewEnded === "function"`; that keeps working and is SV4's to drop.
- **Hosts.** One extra newline can reach a `tail -f` that is armed on a feed with a half line (B47). The half line is garbage to the host either way; today it also takes the next line with it.

### `src/server/system/state-id.ts`

```ts
export type TokenRead =
  | { readonly state: "token"; readonly token: string }
  | { readonly state: "missing" }
  | { readonly state: "unreadable" };

export function readToken(dir: string): TokenRead;
export function stateToken(dir: string): string | null;
export function stateFolderMismatch(dir: string, live: unknown): boolean;
export function differentFolderSentence(host: string, port: number, dir: string): string;
```

### `src/server/system/self-stop.ts`

```ts
import type { HelperLog } from "../store/helper-log.ts";

export const REASON = { QUIET: "quiet", STATE_DIR_GONE: "state directory gone" } as const;
export type StopReason = (typeof REASON)[keyof typeof REASON];

export interface SelfStopOptions {
  readonly dir: string;
  readonly agentSessions: { openSessions(): readonly unknown[] };
  readonly reviews: { openWindowReviews(): readonly string[] };
  readonly catalog?: { seenAt(): string | null } | undefined;
  readonly owner: { readonly pid: number; readonly started_at: string };
  readonly onStop: (reason: StopReason) => void;
  readonly alwaysOn?: boolean | undefined;
  readonly now?: (() => number) | undefined;
  readonly graceMs?: number | undefined;
  readonly sweepMs?: number | undefined;
  readonly log?: HelperLog | undefined;
}

export interface SelfStop {
  check(): StopReason | null;
  start(): void;
  stop(): void;
}

export function createSelfStop(options: SelfStopOptions): SelfStop;
```

- The order inside `check` is the design: folder gone, always on, slept, asked, windows, two minutes, and sessions last. Everything before the sessions is one small file or memory; the sessions are a file each, for hundreds of sessions.
- `index.js` passes `sweepMs: opts.selfStopSweepMs ?? envMs("LAHE_SELF_STOP_SWEEP_MS")`. `envMs` answers a number above zero or `undefined`, which is what the option takes.

### `src/server/sites/folder-pages.ts`

```ts
export function folderPages(dir: string): string[];
export function folderEntryPage(dir: string): string | null;
```

- "Is this a page" is `isStaticPage` from `heal.ts`. The second list of `.html` and `.htm` goes.

### `src/server/sites/static-servers.ts`

```ts
import type { JsonObject } from "../../contract/json-object.ts";

export const SCHEMA = 1;
export const RETIRED_REASON = "page servers are retired: the helper serves this page";

export type PageServerMeta = JsonObject & { readonly schema: typeof SCHEMA; readonly root: string };
export interface PageServerRecord {
  readonly file: string;
  readonly meta: PageServerMeta;
}

export type ProbeAnswer = "ours" | "not-ours" | "no-answer";

export interface StopOptions {
  readonly probe?: ((meta: PageServerMeta) => Promise<ProbeAnswer>) | undefined;
  readonly limitMs?: number | undefined;
  readonly waitMs?: number | undefined;
}

export function allRecords(dir: string): PageServerRecord[];
export function spellingsOf(file: string): readonly string[];
export function coveragePath(meta: JsonObject, spellings: readonly string[]): string | null;
export function stopLeftovers(dir: string, options?: StopOptions): Promise<number>;
```

- `allRecords` stays synchronous for `page_routes.js`. `stopLeftovers` walks with `fs.promises` and shares the one function that decides whether a parsed file is a record.
- `limitMs` is the probe's deadline and `waitMs` the wait after `SIGTERM`; the product passes neither.
- The probe caps the body it keeps at 64 KB. It has one deadline over the whole request, not an idle timer that a slow trickle keeps alive.
- Records are handled one at a time, as today: nothing waits for this.

### `src/server/sites/addresses.ts`

```ts
import type { EventEmitter } from "node:events";

export const FORWARD_PATH = "/.lahe-forward-check/";

export interface OptionReport {
  readonly on: boolean;
  readonly verified: boolean;
  readonly reason: string | null;
}
export interface AddressReport {
  readonly port_free: OptionReport;
  readonly lahe_names: OptionReport;
}
export type Lookup = (name: string) => Promise<{ readonly address: string }>;

export interface AddressOptions {
  readonly installed: unknown;
  readonly pagesPort: number;
  readonly pagesServers: readonly EventEmitter[];
  readonly stateDir?: string | undefined;
  readonly forwardPort?: number | undefined;
  readonly lookup?: Lookup | undefined;
  readonly intervalMs?: number | undefined;
  readonly limitMs?: number | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly onChange?: ((report: AddressReport) => void) | undefined;
}

export interface Addresses {
  start(): Promise<void>;
  listen(): Promise<void>;
  schedule(): void;
  verifyNow(): Promise<AddressReport>;
  report(): AddressReport;
  close(): Promise<void>;
  nameServerPort(): number | null;
  laheNamesVerified(): boolean;
  printedPort(): number;
}

export interface EnvSeams {
  readonly forwardPort?: number;
  readonly lookup?: Lookup;
  readonly ignored: readonly string[];
}

export function envSeams(env: Readonly<Record<string, string | undefined>>, stateDir: string | undefined): EnvSeams;
export function createAddresses(options: AddressOptions): Addresses;
```

- Inside: `type CheckAnswer = { is: "proved" } | { is: "refuted"; reason: string } | { is: "no-answer" }`. Each check is one promise that settles on the first of arrival, refusal, deadline and close. The two checks differ only in how they ask and in what "no answer" does to the verdict (B76 keeps it, B78 does not).
- The value being waited for is one variable per check, `null` between checks. That is all B79 needs, so `heldCount`, which counted two variables for a test, goes.
- `schedule` arms one `setTimeout`; each finished check arms the next, with the wait its answers call for (B81).
- `limitMs` is there so a test can force "no answer" with a server that never answers, without waiting 15 seconds. The product never passes it.
- **Trap.** A name lookup runs on one of Node's four worker threads and cannot be cancelled. That is why B80 refuses to start a second one: four stuck lookups would stop every file read in the server.

### `src/server/sites/home-boundary.ts`

```ts
export const MARKDOWN_EXTENSIONS: readonly string[];
export const SECRET_PATHS: readonly string[];

export function homeRoot(): string;
export function mountableDir(dir: unknown, home?: string): boolean;
export function isSecretPath(real: unknown, home?: string): boolean;
export function isPage(file: string): boolean;
```

- `home` defaults to `homeRoot()`. Only `markdown-links.ts` passes it, once worked out for a render.

### `src/server/rendering/markdown-links.ts`

```ts
export const FILE_LIMIT = 256;

export type InertReason = "missing" | "not-a-file" | "outside-home" | "secret" | "no-follow" | "too-many";
export type LinkVerdict =
  | { readonly kind: "blocked"; readonly scheme: string }
  | { readonly kind: "external" }
  | { readonly kind: "anchor" }
  | { readonly kind: "relative" }
  | { readonly kind: "inert"; readonly target: string; readonly reason: InertReason }
  | { readonly kind: "translate"; readonly url: string; readonly dir: string; readonly target: string };

export interface Mount {
  readonly prefix: string;
  readonly dir: string;
}
export interface RegistryOptions {
  readonly mounts?: Readonly<Record<string, string>> | undefined;
  readonly follow?: boolean | undefined;
  readonly inMount?: boolean | undefined;
}
export interface LinkRegistry {
  readonly added: readonly Mount[];
  readonly linked: readonly string[];
  readonly past: number;
  readonly decide: (href: string, sourceDir: string) => LinkVerdict;
}

export function mountPrefix(dir: string): string;
export function createRegistry(options?: RegistryOptions): LinkRegistry;
export function classify(href: unknown, sourceDir: string, registry: LinkRegistry): LinkVerdict;
```

- A registry is one render's memory. It holds the home folder, the mounts sorted deepest first, the files named (`Set`), the pages linked (`Set`) and the verdict for each path already asked about. `added`, `linked` and `past` are getters, and callers already copy the lists.
- `classify` stays the name callers use; it is `registry.decide` with a missing `href` read as an empty string. No caller calls it without a registry, so that case goes.
- The verdict kept per path is for the path, before the link's own `?` and `#`: two links to one file differ only there.
- **Trap.** A `too-many` verdict must still add to `past` each time a new file is refused, and must not when the same file is asked for again. That is a change from today only for a page that links one refused file twice: `past` counts it once. Nobody sees it but the message that says how many files were past the limit.

### `src/server/rendering/style-check.ts`

```ts
export const LIMITS: {
  readonly sheetBytes: number;
  readonly metadataBytes: number;
  readonly fontBytes: number;
  readonly fontCount: number;
  readonly readerBytes: number;
};
export const FONT_NAME: RegExp;

export interface Refusal {
  readonly ok: false;
  readonly reason: string;
  readonly missing?: true;
  readonly notAFile?: true;
}
export type Verdict = { readonly ok: true } | Refusal;

export interface StyleMetadata {
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly palette: readonly string[];
}

export function clean(value: unknown): string;
export function refuse(reason: string): Refusal;
export function checkStylesheet(text: string, options: { readonly fonts: readonly string[] }): Verdict;
export function checkStylesheetBytes(bytes: Uint8Array, options: { readonly fonts: readonly string[] }): Verdict;
export function checkMetadata(value: unknown): { readonly ok: true; readonly metadata: StyleMetadata } | Refusal;
```

- **Convert this file by moving it, not by rewriting it.** It is the one place in the slice where "simpler" is a risk: every odd-looking branch is a way past the check that someone found. The only new code is `percentDecodeBytes`.
- `percentDecodeBytes`: take `Buffer.from(payload, "utf8")`, walk it once, and write into a buffer of the same length. `%`, and both hex digits, are single bytes in UTF-8, so walking the bytes finds the same `%XX` the old walk over characters found.
- `LIMITS` loses `nameChars`, `descriptionChars` and `paletteColours`, which only repeat the contract's constants.

### `src/server/rendering/style-files.ts`

```ts
import type fs from "node:fs";
import type { Refusal } from "./style-check.ts";

export interface KeptFile {
  readonly stat: fs.Stats;
  readonly bytes: Buffer;
}
export interface ReadOptions {
  readonly servedFrom?: string | undefined;
  readonly kept?: KeptFile | undefined;
}
export type FileRead =
  | { readonly ok: true; readonly file: KeptFile; readonly unchanged: boolean }
  | Refusal;

export function readOnce(file: string, limit: number, label: string, options?: ReadOptions): FileRead;
export function checkFolder(folder: string, label: string): { readonly ok: true } | Refusal;
export function sortedNames(folder: string): string[];
```

- `servedFrom` is the real styles folder; giving it turns on B113. Today that is two options (`served`, `realRoot`) that are always given together.

### `src/server/rendering/style-install.ts`

```ts
import type { StyleId } from "../../contract/style-rules.ts";
import type { Refusal, StyleMetadata } from "./style-check.ts";

export const FOLDER_HELP: string;

export interface StyleFolder {
  readonly ok: true;
  readonly id: StyleId;
  readonly metadata: StyleMetadata;
  readonly files: readonly { readonly rel: string; readonly bytes: Buffer }[];
}
export type InstallStep = "lock-held" | "old-lock-read" | "folder-written" | "old-moved-aside";
export interface InstallOptions {
  readonly onStep?: ((step: InstallStep) => void) | undefined;
}
export type Installed = {
  readonly ok: true;
  readonly id: StyleId;
  readonly name: string;
  readonly replaced: boolean;
  readonly folder: string;
};

export function idFromFolderName(name: string): StyleId | null;
export function readStyleFolder(folder: string): StyleFolder | Refusal;
export function install(dir: string, folder: string, options?: InstallOptions): Installed | Refusal;
```

- `onStep` is how a test forces an ordering ("another add took the lock right now"). It replaces an object of four hooks that any code could change for the whole process.
- `FOLDER_HELP` is the text `lahe style add` prints, moved unchanged.
- Whether the owner of a lock is running: `process.kill(pid, 0)`; `ESRCH` means gone, `EPERM` means running.

### `src/server/rendering/styles.ts`

```ts
import type { StyleId } from "../../contract/style-rules.ts";
import type { StyleMetadata } from "./style-check.ts";

export { isStyleId, RESERVED_ID } from "../../contract/style-rules.ts";
export const SEGMENT = ".lahe-styles";

export type ListedStyle =
  | { readonly id: StyleId; readonly ok: true; readonly metadata: StyleMetadata }
  | { readonly id: StyleId; readonly ok: false; readonly reason: string };
export interface RefusedStyle {
  readonly id: string;
  readonly reason: string;
}
export type StyleAnswer =
  | { readonly status: 200; readonly type: string; readonly body: Buffer; readonly refused?: readonly RefusedStyle[] }
  | { readonly status: 404; readonly refused?: readonly RefusedStyle[] };

export function list(dir: string): ListedStyle[];
export function answer(dir: string, rest: readonly string[]): StyleAnswer;
export function reservedRest(pathname: string): string[] | null;
export function linkTag(id: string): string;
export function copyBeside(dir: string, id: string, targetDir: string): { readonly copied: true } | { readonly copied: false; readonly reason: string };
```

- The kept checks are a `Map` inside the module, one entry per installed file, as today.

### `src/server/menu-bar/build.ts`

```ts
import type { CommandRunner } from "../system/service-manager.ts";

export const XCRUN = "/usr/bin/xcrun";
export const SOURCE_DIR: readonly string[];
export const SOURCE_FILES: readonly string[];
export const EXECUTABLE = "LaheMenuBar";

export const FAILED: {
  readonly NO_TOOLS: "no_tools";
  readonly SOURCE: "source";
  readonly COMPILE: "compile";
  readonly NOT_FINISHED: "not_finished";
  readonly NOT_INSTALLED: "not_installed";
  readonly LAUNCHD: "launchctl";
};
export type FailureCode = (typeof FAILED)[keyof typeof FAILED];
export interface MenuBarFailure {
  readonly ok: false;
  readonly code: FailureCode;
  readonly message: string;
  readonly stamp?: string;
}
export type BuildResult =
  | { readonly ok: true; readonly app: string; readonly stamp: string; readonly builtAt: string }
  | MenuBarFailure;

export interface BuildOptions {
  readonly clone: string;
  readonly stateDir: string;
  readonly runner?: CommandRunner | undefined;
  readonly arch?: string | undefined;
  readonly defines?: readonly string[] | undefined;
  readonly now?: (() => number) | undefined;
}

export function targetFor(arch: string): string;
export function appPath(stateDir: string): string;
export function sourceDir(clone: string): string;
export function sourceStamp(clone: string): string;
export function buildRunning(stateDir: string): boolean;
export function build(options: BuildOptions): Promise<BuildResult>;
```

- "Did not finish" is a `CommandResult` whose `status` is `null` (ended by a signal) or `-1` (SV1's runner: the limit ran out, or the process could not start). A command that ran and said no has a number above zero. One small function decides it, for `xcrun --find`, the compiler and `launchctl print`.
- The default runner is SV1's, except for the compiler, which gets 30 minutes and a 16 MB output buffer.
- `FAILED.NOT_MACOS` was only ever a tick reason. It is one of those now (B149), with the same text.

### `src/server/menu-bar/app.ts`

```ts
import type { Command, LoginItem } from "../system/login-item.ts";
import type { CommandRunner, RunResult } from "../system/service-manager.ts";
import type { StopMarker } from "../system/stop-hold.ts";
import type { BuildOptions, MenuBarFailure } from "./build.ts";

export const LABEL = "lahe-menubar";
export const LOG_FILE = "menubar.log";

export type MenuBarItem = Extract<LoginItem, { readonly system: "macos" }> & {
  readonly restart: Command;
  readonly print: Command;
};
export interface ItemPlace {
  readonly home: string;
  readonly uid: number;
  readonly label?: string | undefined;
  readonly stateDir: string;
}
export interface AppOptions {
  readonly stateDir: string;
  readonly home?: string | undefined;
  readonly uid?: number | undefined;
  readonly label?: string | undefined;
  readonly runner?: CommandRunner | undefined;
  readonly wait?: ((ms: number) => Promise<void>) | undefined;
}
export type Restart = "restarted" | "was-not-running" | "other-folder" | "failed" | "unknown";
export interface AppState {
  readonly installed: boolean;
  readonly running: boolean | null;
  readonly stopped: StopMarker | null;
  readonly lastError: { readonly at: string | null; readonly message: string } | null;
}

export function describeApp(place: ItemPlace): MenuBarItem;
export function ownsItem(item: MenuBarItem): boolean;
export function installApp(options: AppOptions & BuildOptions): Promise<
  { readonly ok: true; readonly item: MenuBarItem; readonly app: string; readonly loaded: RunResult } | MenuBarFailure
>;
export function showApp(options: AppOptions): Promise<{ readonly ok: true } | MenuBarFailure>;
export function removeApp(options: AppOptions): Promise<{ readonly ok: true; readonly item: MenuBarItem }>;
export function rebuildNow(options: AppOptions & Omit<BuildOptions, "clone">): Promise<
  { readonly ok: true; readonly app: string; readonly stamp: string; readonly restart: Restart } | MenuBarFailure
>;
export function appState(options: AppOptions & { readonly platform?: string | undefined }): Promise<AppState>;
export function appendMenuBarLog(stateDir: string, line: string): void;
```

- `load` on the item is the bootstrap alone, because `loadItem` runs its own. The kickstart is `start`, run after it with `runCommands`. Today `load` holds both, which is why this item could not use `loadItem`.
- `install.json` stays a `JsonObject`; the block is parsed where it is read. A `last_error` missing its time or message must not hide that there was one.
- `defines` on `install` and `rebuild` stays: the test builds use it.

### `src/server/menu-bar/rebuild-tick.ts`

```ts
export type TickResult =
  | { readonly rebuilt: true }
  | {
      readonly rebuilt: false;
      readonly reason:
        | "not_macos"
        | "building"
        | "not_installed"
        | "source"
        | "current"
        | "failed before"
        | "resting"
        | "another state folder's icon"
        | "did not finish";
    };

export interface TickOptions {
  readonly stateDir: string;
  readonly platform?: string | undefined;
  readonly home?: string | undefined;
  readonly uid?: number | undefined;
  readonly label?: string | undefined;
  readonly now?: (() => number) | undefined;
  readonly spawnRebuild?: ((stateDir: string) => Promise<{ readonly ok: boolean }>) | undefined;
}

export function tick(options: TickOptions): Promise<TickResult>;
```

- The order of the reasons in the type is the order they are decided in, except that `building` for another process's build and the plist check are asked only when a build is due.
- The rest (B153) is a `Map` from state folder to `{ stamp, until }`. A stamp that differs is not resting.
- The child inherits nothing (`stdio: "ignore"`); its own `menubar.log` lines are the record. `rebuild crashed: <message>` stays: `commands/menubar.js` writes it with `appendMenuBarLog` when `rebuildNow` throws, and exits 1.

### Names that change

| Old | New | Callers to change |
| --- | --- | --- |
| `selfStop.start(ms)` | `createSelfStop({ sweepMs })`, `start()` | `index.js:1255` |
| `coveragePath(meta, file)` | `coveragePath(meta, spellingsOf(file))` | `catalog_reader.js:502,1138` |
| `rebuildNow().restarted`, `.owned` | `.restart` | `commands/menubar.js:119-123` |
| `appState().running` is `false` when unknown | `null` | `status.js:409` |
| `styles._hooks` | `install(..., { onStep })` | tests |
| `writeReviewJson(x, { reviewRoot })` | `{ dir, review }` | one test |

## 5. Old tests, accounted for

262 cases in 20 files, listed by script from the files themselves. SV2a has 127 (39 move, 5 dropped, 83 stay) and SV2b 135 (86 move, 2 dropped, 47 stay).

A case that needs only the module moves, by `git mv` where most of its file does. A case that drives `index.js`, a route, the projection, `markdown.js` or a command stays a `.js` test and goes through the forwarder until the slice that owns it. A case that stays unedited is the proof that the old path still works.

**New test files**, under `test/unit/server/`: `store/helper-log`, `store/event-log`, `store/review-writer`, `sessions/wake-feed`, `system/state-id`, `system/self-stop`, `sites/folder-pages`, `sites/static-servers`, `sites/addresses`, `sites/home-boundary`, `rendering/markdown-links`, `rendering/style-check`, `rendering/style-files`, `rendering/style-install`, `rendering/styles`, `menu-bar/build`, `menu-bar/app`, `menu-bar/rebuild-tick`, all `.test.ts`. `store/state-dir.test.ts` gains B1.

**Traps**

- **Force the order, never hope for it.** A test that needs "the second one arrives while the first is running" holds the first on a promise it controls. No test sleeps and then looks. Pin counts, order and the waits asked for, never how long something took.
- A `.ts` test cannot import `test/helpers/fake_mac.js`. Port it to `test/unit/server/menu-bar/support/fake-mac.ts`; the `.js` one stays for the command tests until T1. The same for the small fake page server in `static-servers.test.ts`.
- A disk-full test replaces `fs.appendFileSync` with one that writes the first part of the text and then throws `ENOSPC`. That is what a full disk does; a mock that only throws proves half of it.
- `addresses.test.js` passes `pages: protocol.PAGES.SWITCH_ON`, a name that no longer exists, four times. Drop it from the cases that stay and the ones that move (`LAHE-migration-checkpoint-leftovers`).
- `t.mock.method` works only on what is called through the default object (section 4).
- A child given no input is never judged by a broken pipe on it (SV1). Nothing here writes to a child; `spawnRebuild` uses `stdio: "ignore"`.
- Run a single test file with `LAHE_PAGES_PORT=0`, or tests that start a server can time out on a machine with a Lahe server already running.
- No test uses port 80, the system's `.lahe` lookup, port 7817, or the real state folder. `forwardPort` and `lookup` are given in every address test.
- Every server, socket and process a test starts is stopped in its teardown. Report `ps -axo command | grep -c "[l]ahe.js serve"` before and after.

### Every old case

**SV2a**

| File | Line | Test | Covered by | What happens |
| --- | --- | --- | --- | --- |
| `addresses.test.js` | 99 | V55: with no resolver recorded, no name server starts and .lahe is off | B72, B83 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 113 | V55: with the resolver recorded, the name server answers on the recorded port | B83 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 128 | V57: .lahe is refused until our own name server sees the fresh random query | B77 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 150 | V57: a query for some other name does not count as the proof | B77, B79 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 163 | V58: another program answering .lahe fails the proof, and the reason says so | B78 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 177 | V58: when the system does not send .lahe to Lahe, the reason says that instead | B78 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 191 | V58: a name server port another program holds turns .lahe off with a reason | B78, B83 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 210 | V76: addresses print with the pages port until the forward is proved, and again once it is gone | B74, B75, B82, B86 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 236 | V76: another server answering on port 80 is not the forward | B75 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 251 | V76: with the forward not installed, nothing is tried and the reason install gave is kept | B72, B73 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 264 | printedOrigin: port-free only when proved; the ending is always .lahe.localhost | none | **dropped**: `printedOrigin` has no caller; the port half is B86, the ending is in `contract/site-addresses.test.ts` |
| `addresses.test.js` | 291 | V55, V57 in the helper: the name server starts from install.json, and service.json says .lahe is proved | B77, B83 | stays |
| `addresses.test.js` | 309 | V76 in the helper: service.json prints port 80 once the forward is proved, and the pages port once it is gone | B74, B75 | stays |
| `addresses.test.js` | 328 | a helper with no install prints the pages port and has both options off | B72 | stays |
| `addresses.test.js` | 344 | service.json is written as soon as the helper answers, before a slow .lahe check finishes | B83 | stays |
| `addresses.test.js` | 372 | the test seams take only a port, and a name server on 127.0.0.1 | B85 | moves to `sites/addresses.test.ts` |
| `addresses.test.js` | 391 | a flood of check-shaped requests and queries holds nothing, and a stale one never counts as proof | B79 | moves to `sites/addresses.test.ts`: rewritten: the flood runs *while* a check waits, and the check is still not proved |
| `addresses.test.js` | 420 | S6: the check seams are ignored, with a log line, for a state folder outside the temp folder | B85 | moves to `sites/addresses.test.ts` |
| `log_injection.test.js` | 25 | a newline in a logged value cannot forge a second log line (finding 8) | B3 | moves to `store/helper-log.test.ts` |
| `log_injection.test.js` | 43 | an over-long logged value is capped rather than flooding the log | B4 | moves to `store/helper-log.test.ts` |
| `log_caps_round2.test.js` | 46 | auth logs an identical refusal up to REFUSAL_REPEATS times, then not again | B6 | stays |
| `log_caps_round2.test.js` | 56 | auth stops logging new refusals at the cap, with one line saying so | B7 | stays |
| `log_caps_round2.test.js` | 64 | the not-injecting line is logged once per review and file | B6 | stays |
| `log_caps_round2.test.js` | 74 | two refusals of one check that differ in their headers each get a line | B6 | stays |
| `log_run.test.js` | 58 | every forged run is refused with its code, and nothing reaches the log or review.json | B12 | stays |
| `log_run.test.js` | 79 | a refused event does not burn its event_id: the same id, fixed, is stored | B14 | moves to `store/event-log.test.ts` |
| `log_run.test.js` | 90 | a valid run is stored and projected whole | B12 | stays |
| `log_run.test.js` | 136 | a record at both block ceilings with RUN_HISTORY_KEEP full entries fits the body limit | none here | stays: a body-size rule |
| `log_run.test.js` | 146 | older history entries push the record over RUN_RECORD_MAX_BYTES, and it is refused | none here | stays: a body-size rule |
| `service_paths.test.js` | 25 | the data directory and its files are owner-only | B2, B22 | stays |
| `service_paths.test.js` | 38 | events are idempotent by event_id, never by (item, rev) | B10, B14 | moves to `store/event-log.test.ts` |
| `service_paths.test.js` | 69 | a torn final line costs the last line and never the history | B17, B23 | moves to `store/event-log.test.ts`: kept as it is, and it still passes; add that the half line is still in the file |
| `helper_reads_only_the_tail.test.js` | 192 | review.read answers off the kept fold, and says exactly what a full read would | none here | stays |
| `helper_reads_only_the_tail.test.js` | 223 | review.read still answers when there is no projector to ask | none here | stays |
| `helper_reads_only_the_tail.test.js` | 245 | the reply poll counts outstanding work off the kept fold | none here | stays |
| `helper_reads_only_the_tail.test.js` | 268 | the page's poll, an event behind, is answered without reading the log | B26, B28 | stays |
| `helper_reads_only_the_tail.test.js` | 329 | the reply folder finds the item in the kept fold, not in a fresh read of the log | none here | stays |
| `helper_reads_only_the_tail.test.js` | 358 | a reply is judged against the revision the item is at NOW, not at the last tick | none here | stays |
| `helper_reads_only_the_tail.test.js` | 415 | a log truncated between ticks is refolded from the top | B30, B31 | stays |
| `helper_reads_only_the_tail.test.js` | 428 | a log rewritten in place to the same length is refolded from the top | B30, B31 | stays |
| `helper_reads_only_the_tail.test.js` | 455 | a log rewritten longer, with a different prefix, is refolded from the top | B30, B31 | stays |
| `helper_reads_only_the_tail.test.js` | 470 | a second writer's duplicate seq is folded, not skipped | B16, B30 | stays |
| `helper_reads_only_the_tail.test.js` | 503 | a line with no seq at all is folded, not skipped | B30 | stays |
| `helper_reads_only_the_tail.test.js` | 538 | an event from another writer rewrites review.json, not just the fold | B16 | stays |
| `helper_reads_only_the_tail.test.js` | 569 | a tick with nothing new still writes nothing | none here | stays |
| `helper_reads_only_the_tail.test.js` | 580 | watching a review that was only ever read still writes its file | none here | stays |
| `helper_reads_only_the_tail.test.js` | 596 | two state directories do not share one projector's folds | none here | stays |
| `wake_feed.test.js` | 23 | the feed exists, empty, from the moment the session does | B39 | stays |
| `wake_feed.test.js` | 33 | one line per ready transition, deduped by item and rev | B41 | moves to `sessions/wake-feed.test.ts` |
| `wake_feed.test.js` | 60 | the dedupe survives a new process, because it is seeded from the file | B42 | moves to `sessions/wake-feed.test.ts` |
| `wake_feed.test.js` | 70 | a wake line is a pointer: it carries no reviewer text at all | B45 | moves to `sessions/wake-feed.test.ts` |
| `wake_feed.test.js` | 82 | takeover and close each append one line, and they name no item | B43 | moves to `sessions/wake-feed.test.ts` |
| `wake_feed.test.js` | 99 | the feed is appended to, never replaced, so a tail keeps its inode | B40 | moves to `sessions/wake-feed.test.ts` |
| `wake_feed.test.js` | 156 | events.append wakes on ready transitions only, and never on typing | none here | stays: the route |
| `wake_feed.test.js` | 170 | reopening an item wakes the agent too: it is a ready transition like any other | none here | stays: the route |
| `wake_feed.test.js` | 217 | a replayed ready event appends nothing, because the log already stored it | none here | stays: the route |
| `projection_review_json.test.js` | 495 | the writer is atomic, owner-only, and refuses a symlinked destination | B33, B35, B36 | stays: edited: the symlink is planted in the review's own folder |
| `projection_review_json.test.js` | the other 25 | every case not named above | none here | stays: the projection |
| `helper_self_stop.test.js` | 80 | without a stop-when-quiet ask, a quiet helper keeps running | B56 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 87 | after a deferred close, the helper stops once quiet for the whole grace, not before | B56, B62 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 102 | an open review window holds the helper, and the grace counts from when it was last seen | B56 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 119 | a recent Library poll holds the helper until the grace runs out after it | B56 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 131 | an open session never lets the helper stop, and it takes the ask back | B57 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 144 | a helper whose state directory was removed stops on the second check that misses it, even with a session open | B54 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 155 | one missing check followed by the token back is not a gone state dir | B55 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 169 | a state directory removed and made again is not the helper's any more | B54 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 182 | the same directory emptied out is a replaced state dir, whatever its inode | B54 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 192 | the same directory carrying another helper's token is a replaced state dir | B54 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 199 | a replacement copy that still names this helper keeps it running; one that names another does not | B55 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 215 | a stop request left by an earlier helper does not stop a new one | B52 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 225 | a wake from sleep restarts the grace, so an open page gets its first heartbeat in | B58 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 241 | a token file it briefly cannot read is not a gone state dir | B55 | moves to `system/self-stop.test.ts` |
| `helper_self_stop.test.js` | 255 | in process: serve() with a stop-when-quiet ask closes itself and reports why | B53 | stays |
| `helper_self_stop.test.js` | 298 | a real helper kept up by an open page stops itself once the page is gone | B56 | stays |
| `helper_self_stop.test.js` | 317 | a real helper exits when its state directory is removed | B54 | stays |
| `always_on.test.js` | 75 | V49: an always-on helper does not stop itself when quiet, even after a deferred close asked it to | B59 | moves to `system/self-stop.test.ts` |
| `always_on.test.js` | 83 | V49: an always-on helper still stops when its state folder is removed | B54, B59 | moves to `system/self-stop.test.ts` |
| `always_on.test.js` | 192 | V52: a CLI with a different state folder is told so, not refused on the port | B50, B51 | stays |
| `always_on.test.js` | the other 16 | every case not named above | none here | stays: the server and the CLI |
| `sites_step3.test.js` | 73 | V35: every helper start stops a leftover page server, after its health probe proves it is the recorded process | B69, B70 | stays |
| `sites_step3.test.js` | 95 | V35: a process that does not answer as the recorded server is never signalled, and its record is closed | B69, B70 | stays |
| `sites_step3.test.js` | 113 | V36: no code path spawns a page server | none here | stays: source text, section 8 |
| `sites_step3.test.js` | 132 | V71: the log records the port, the ending and why, each new name, and each refused Host without page content | none here | stays |
| `sites_step3.test.js` | 149 | V37: lahe review with no helper running names a pages port another program holds | none here | stays |
| `domain/target-slug.test.ts` | 10 | the slug is at most 40 characters | none | **dropped**: the function has no caller |
| `domain/target-slug.test.ts` | 14 | the slug is the readable last segment of the target, and review file names depend on these values | none | **dropped**: the function has no caller |
| `domain/target-slug.test.ts` | 24 | a long segment is cut to its first 40 characters and trimmed again | none | **dropped**: the function has no caller |
| `domain/target-slug.test.ts` | 30 | a target that tries to climb out can never contribute a path separator or a dot segment | none | **dropped**: the function has no caller |

**SV2b**

| File | Line | Test | Covered by | What happens |
| --- | --- | --- | --- | --- |
| `markdown_links.test.js` | 37 | link classification keeps in-folder links, translates local ones, and leaves the rest alone | B93, B94, B96, B97 | moves to `rendering/markdown-links.test.ts` |
| `markdown_links.test.js` | 70 | a local link the mount rules refuse renders inert instead of pointing at a 404 | B95 | moves to `rendering/markdown-links.test.ts` |
| `markdown_links.test.js` | 103 | a link to a hidden location is translated like any other | B88, B96 | moves to `rendering/markdown-links.test.ts` |
| `markdown_links.test.js` | 127 | a render may name at most 256 files under mounts: links past it are inert, counted, and do not fail the render | B98 | moves to `rendering/markdown-links.test.ts` |
| `markdown_links.test.js` | 147 | the number of folders a page links into is no longer limited | B97, B98 | moves to `rendering/markdown-links.test.ts` |
| `markdown_links.test.js` | 160 | a registry that does not follow links reuses the served root and refuses every other folder | B97, B99 | moves to `rendering/markdown-links.test.ts` |
| `markdown_links.test.js` | 184 | rendering translates local links, marks the read-only view, and stays deterministic | none here | stays: `markdown.js` |
| `markdown_links.test.js` | 231 | only http, https, mailto and tel links render as links; every other scheme renders as text | B92 | moves to `rendering/markdown-links.test.ts` |
| `markdown_links.test.js` | 300 | a refused link renders as plain text in every Markdown link form ( | none here | stays: `markdown.js` |
| `mount_home_boundary.test.js` | 26 | a link to a file outside home is inert, and one into a hidden folder under home is a mount | B88, B95 | moves to `sites/home-boundary.test.ts` |
| `mount_home_boundary.test.js` | 40 | the registry drops a mount of a folder outside home, and keeps a hidden folder under home | B88 | stays: `sites.js` |
| `mount_home_boundary.test.js` | 51 | a mount in sites.json whose folder is outside home serves nothing | B88 | stays: `sites.js` |
| `hidden_files_served.test.js` | 55 | a link into a hidden folder under home is translated and served | B88, B96 | stays |
| `hidden_files_served.test.js` | the other 6 | every case not named above | none here | stays: `page_routes.js` |
| `styles.test.js` | 63 | a style id is lowercase letters, digits and hyphens, starting with a letter or digit, at most 40 | none | **dropped**: the contract's rule, pinned by `contract/style-rules.test.ts:22` |
| `styles.test.js` | 72 | the id comes from the folder name: lowercased, spaces and underscores become hyphens | B117 | moves to `rendering/style-install.test.ts` |
| `styles.test.js` | 84 | the fixture's own stylesheet passes | B105, B107 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 89 | a font url in each allowed spelling passes when the folder has the file | B107 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 101 | V3: a custom property string continued over lines with a backslash passes | B104 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 106 | V3: a data: SVG whose markup names an http:// namespace passes | B109 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 111 | an escape inside a string passes: it is data, never a fetch | B104 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 115 | comments may say anything, including url(), @import and a backslash | B104 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 120 | allowed data: types pass: svg, png and woff2 | B108 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 130 | a name that merely contains url or src is not those functions | B105 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 139 | V2: @import is refused, in any case | B105 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 145 | V2: an http url() is refused, in any case | B107 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 154 | V2: a string broken by a newline does not hide a url() after it | B104 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 161 | V2: /* inside a string does not open a comment that hides a url() | B104 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 166 | V2: a backslash escape outside a string is refused | B105 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 171 | V2: every function that fetches by string is refused | B105 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 177 | V2: a data: type outside the three allowed is refused | B108 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 183 | V2: a data: SVG holding href, url( or @import is refused, percent-encoded or base64 | B109 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 196 | a data: SVG that spells a fetch through an XML entity or a CSS escape is refused | B109 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 203 | an escape inside a url() argument is refused, quoted or not | B106 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 208 | a url() with anything after its string, or a malformed unquoted url, is refused | B106 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 214 | V2: a font the folder lacks is refused | B107 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 218 | V2: a font that is not woff2 is refused | B107 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 222 | a refusal names what to fix, and never echoes a control character to the terminal | B102 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 232 | the fixture's metadata passes, and only the fields Lahe uses come back | B111 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 244 | a name may hold letters, digits, spaces, hyphens, apostrophes and ampersands | B111 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 250 | V2: metadata refusals each carry their own reason | B111 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 268 | only the first six palette colours are used | B111 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 279 | V1: the fixture reads as a style: only the allowed files, the id from the folder name | B118 | moves to `rendering/style-install.test.ts` |
| `styles.test.js` | 304 | V2: folder refusals each carry their own reason | B118 | moves to `rendering/style-install.test.ts` |
| `styles.test.js` | 339 | V2: a symlink at any level is refused | B112, B115 | moves to `rendering/style-install.test.ts` |
| `styles.test.js` | 380 | V2: each size cap is refused | B112, B116 | moves to `rendering/style-install.test.ts` |
| `styles.test.js` | 406 | V1: install copies only the allowed files into the styles folder, owner-only | B118, B119 | moves to `rendering/style-install.test.ts` |
| `styles.test.js` | 433 | V22: the installed list is built from checked metadata, and leaves out a hand-copied folder that breaks the rules | B125, B127, B128 | moves to `rendering/styles.test.ts`: asks `answer(state, ["index.json"])` in place of `index(state)` |
| `styles.test.js` | 470 | the list is sorted by name, and an empty or missing styles folder lists nothing | B127 | moves to `rendering/styles.test.ts`: the same |
| `styles.test.js` | 476 | install refuses the reserved id before touching the state directory | B118 | moves to `rendering/style-install.test.ts` |
| `styles.test.js` | 499 | a UTF-8 sheet passes through the bytes check, with or without a UTF-8 byte-order mark | B103 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 505 | a UTF-16LE sheet holding @import, with its FF FE mark, is refused | B103 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 510 | a UTF-16BE sheet, with its FE FF mark, is refused | B103 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 517 | a UTF-16 mark with harmless-looking content is still refused | B103 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 521 | a NUL byte anywhere is refused | B103 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 526 | bytes that are not valid UTF-8 are refused | B103 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 531 | @charset other than utf-8 is refused; utf-8 in any case passes | B105 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 540 | install refuses a UTF-16 sheet, and a page server refuses one copied in by hand | B103, B125 | moves to `rendering/styles.test.ts` |
| `styles.test.js` | 554 | a base64 data: SVG with a NUL or a UTF-16 mark is refused | B103, B108 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 566 | tab, CR and LF are stripped from the whole value before the check | B107 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 575 | the payload is base64 only when the header ends in ;base64 | B108 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 582 | percent-decoding comes before base64-decoding | B108, B110 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 588 | a decoded SVG may not hold src=, foreignObject, style, image-set, image( or src( | B109 | moves to `rendering/style-check.test.ts` |
| `styles.test.js` | 607 | install leaves another add's lock alone | B124 | moves to `rendering/style-install.test.ts`: `onStep("lock-held")` in place of the hook |
| `styles.test.js` | 620 | a stale lock is taken over only if it still holds what was read | B123 | moves to `rendering/style-install.test.ts`: `onStep("old-lock-read")`; the dead lock has no pid and is five minutes old, as today |
| `styles.test.js` | 638 | every failure inside install is an answer with a reason, and leaves no .new- or .old- folder | B120 | moves to `rendering/style-install.test.ts`: `onStep`, thrown from `folder-written` and `old-moved-aside` |
| `styles.test.js` | 660 | a styles folder that cannot be made is a refusal, not a thrown error | B121 | moves to `rendering/style-install.test.ts` |
| `styles.test.js` | 676 | the serve cache sees a rewrite that keeps the size, the modification time and the inode | B126 | moves to `rendering/styles.test.ts` |
| `styles.test.js` | 702 | a font whose name looks like a licence (ofl-sans.woff2) is a font | B118 | moves to `rendering/style-install.test.ts` |
| `styles.test.js` | 711 | the style sources spell their bidi characters as escapes | B102 | moves to `rendering/style-check.test.ts`: source text: reads the four new files and `contract/style-rules.ts` |
| `styles.test.js` | 722 | the id, colour and name rules are spelled once, in src/shared/style_rules.js | none | **dropped**: the rules are in `contract/style-rules.test.ts`; the last line compared two forwarders |
| `style_command.test.js` | 152 | V4: a failure between the two renames leaves the old install in place | B120 | stays: edited: `t.mock.method(fs, "renameSync")` that throws on the second rename; the hook is gone |
| `style_command.test.js` | 168 | V4: a second add of the same id while one holds the lock is refused | B121 | stays: edited: the lock path is spelled in the test |
| `style_command.test.js` | 178 | a lock left by an add that died is taken over | B122 | stays: edited: the same |
| `style_command.test.js` | 190 | V4: list prints id, name and version, and names a refused folder | B127 | stays |
| `style_command.test.js` | the other 7 | every case not named above | B118, B119 | stays |
| `sites_styles.test.js` | all 9 | every case | B125, B128 | stays |
| `menubar.test.js` | 52 | V21: installApp builds Lahe.app in the state folder, writes its plist, loads it, and records the menubar block | B140 | moves to `menu-bar/app.test.ts` |
| `menubar.test.js` | 90 | V23: the app's login item restarts it only on a crash, so Hide (a clean exit) holds | B139 | moves to `menu-bar/app.test.ts` |
| `menubar.test.js` | 100 | V21: the build copies the fixed file list into a fresh folder in the state folder, compiles the copy with pinned flags, and leaves no build folder | B132, B133, B138 | moves to `menu-bar/build.test.ts` |
| `menubar.test.js` | 123 | the host architecture names the target: arm64 and x86_64, and nothing else | B133 | moves to `menu-bar/build.test.ts` |
| `menubar.test.js` | 129 | a test build can add compile-time names, and refuses anything that is not a plain name | B133 | moves to `menu-bar/build.test.ts` |
| `menubar.test.js` | 137 | the source stamp covers the fixed list only, in a fixed order, and moves when one byte does | B134 | moves to `menu-bar/build.test.ts` |
| `menubar.test.js` | 148 | V22: with no swiftc, the build names xcode-select --install and nothing is written | B136, B140 | moves to `menu-bar/app.test.ts` |
| `menubar.test.js` | 161 | a source file missing from the clone, or one that is a link, fails the build and writes no app | B132, B136 | moves to `menu-bar/build.test.ts` |
| `menubar.test.js` | 178 | V23: showApp kickstarts the app's item; an unloaded item is bootstrapped only when its plist is what install writes | B141, B142 | moves to `menu-bar/app.test.ts`: the second list becomes kickstart, bootout, print, bootstrap, kickstart |
| `menubar.test.js` | 205 | showApp with the icon not installed says how to install it and runs nothing | B142 | moves to `menu-bar/app.test.ts` |
| `menubar.test.js` | 214 | V25: removeApp unloads the item, removes its plist, the built app and the menubar block, and leaves nothing loaded | B143 | moves to `menu-bar/app.test.ts` |
| `menubar.test.js` | 247 | V24: an unchanged source stamp does nothing | B149 | moves to `menu-bar/rebuild-tick.test.ts` |
| `menubar.test.js` | 256 | V24: a changed stamp in the installed clone rebuilds once, swaps the app in, and restarts it because it was running | B144, B149 | moves to `menu-bar/rebuild-tick.test.ts` |
| `menubar.test.js` | 277 | V24: a hidden app is rebuilt but not restarted, so it stays hidden | B144 | moves to `menu-bar/rebuild-tick.test.ts` |
| `menubar.test.js` | 288 | V24: a failed build keeps the old app, logs, records last_error, and does not retry until the stamp changes again | B145, B153 | moves to `menu-bar/rebuild-tick.test.ts` |
| `menubar.test.js` | 320 | V24 and SR5: only the clone install.json names is compiled, never a worktree's copy | B132, B144 | moves to `menu-bar/rebuild-tick.test.ts` |
| `menubar.test.js` | 337 | V24: the tick does nothing off macOS, without the icon, or without the source | B149 | moves to `menu-bar/rebuild-tick.test.ts` |
| `menubar.test.js` | 349 | rebuildNow with the icon not installed says how to install it | B142 | moves to `menu-bar/app.test.ts` |
| `menubar.test.js` | 360 | a failed rebuild records the stamp of the source it compiled, so a change that lands during the compile is built on the next tick | B145 | moves to `menu-bar/app.test.ts` |
| `menubar.test.js` | 394 | a quiet tick stats the source and reads none of it; a changed file is still hashed and built | B150 | moves to `menu-bar/rebuild-tick.test.ts` |
| `menubar.test.js` | 419 | one label, two state folders: a copy's commands run no launchctl and leave the other folder's icon and plist alone | B143, B144 | moves to `menu-bar/app.test.ts`: `.restart` is `other-folder` in place of two flags |
| `menubar.test.js` | 458 | the helper's 15-second beat runs menubar.tick for an always-on helper only | B149 | stays: the server; it replaces `tick` on the old object |
| `menubar.test.js` | 487 | V26: appState reads installed and running, installed and not running, not installed, a failed rebuild, and stopped | B146 | moves to `menu-bar/app.test.ts` |
| `menubar.test.js` | 506 | labels are constants: the real label is lahe-menubar, and a label read from install.json is never used | B139 | moves to `menu-bar/app.test.ts` |
| `menubar_cli.test.js` | 71 | V23: lahe menubar show brings a hidden icon back by kickstarting its item | B141 | stays |
| `menubar_cli.test.js` | 91 | lahe menubar rebuild builds now from install.json's clone and restarts a running icon | B144 | stays |
| `menubar_cli.test.js` | 102 | lahe menubar rebuild leaves a hidden icon hidden, and a failed build exits 1 with the reason | B144, B145 | stays |
| `menubar_cli.test.js` | 145 | V23: the commands an agent runs (review, monitor, session, add, library, serve) never require the menu bar module themselves; lahe status only reads its state | none here | stays: source text, section 8 |
| `menubar_cli.test.js` | 173 | V26: lahe status says installed and running, and only reads the app's item | B146 | stays |
| `menubar_cli.test.js` | 179 | V26: lahe status says installed and not running, and how to show it | B146 | stays |
| `menubar_cli.test.js` | 192 | V26: lahe status names a failed rebuild, its time and its error | B145, B146 | stays |
| `menubar_cli.test.js` | the other 8 | every case not named above | none here | stays |

### New cases with no old counterpart

| Statements | Case |
| --- | --- |
| B1 | Each of: missing, empty, ends in a newline, does not; a symlink is refused |
| B7, B8 | The cap ends every later line, a known key's repeats included; a throwing log is quiet |
| B10, B11 | Bytes on disk equal the old module's for the same events and clock (below); `received_at` and `seq` sent by the poster are replaced |
| B12, B13 | A table: each refusal, exact `reason`, in this order when two apply; an array of events with one bad one stores the rest |
| B15 | Forty events are one `appendFileSync` |
| B16 | Two logs over one folder, turn about: numbers go up by one, an id stored by one is a duplicate to the other |
| B17 | The half line: stays, is passed over, one helper-log line. The whole event with no newline: is stored, its repeat is a duplicate, the next number is right |
| B18 | A reader opened on a file with a half line leaves the file's size, time and inode alone, through `read`, `since`, `epoch` and `currentSeq` |
| B19, B20 | Full disk after one whole line and half of the next: `append` throws, `onAppend` is called, the retry answers one duplicate and stores the rest, every id is in the file once, and the bytes that were there are still the file's start |
| B21 | `helper.log` is a folder: the append still succeeds |
| B25 | Three bad lines and two appends make one line in the helper log; a reader makes none |
| B27 | 257 events, and three events of 600 KB: what is kept, and that `since` is right on both sides of the edge |
| B28, B29 | A log with 200 KB lines holding four-byte characters across the 64 KiB edges, delivered in two writes that split one |
| B31 | A rewrite noticed by `read` moves the epoch that the next `since` caller sees |
| B35, B37 | A folder at the destination is refused; a rename that throws leaves the old file and no temp file |
| B41, B44 | Exact lines; a thrown append is tried again (B46) |
| B47 | A feed ending in a half line: the next line is whole, `read` returns it, the inode is the same |
| B49, B50, B51 | Two callers and one token; an unreadable token is no mismatch; the exact sentence |
| B53, B60, B61 | Stops once; an unreadable ask; a session list that throws |
| B57 | With a window open and an ask standing, `openSessions` is never called; it is called once when the two minutes are up. A session that opens and closes inside the two minutes, without its own ask, does not cancel the stop |
| B63 | A second `start` arms nothing; a check that throws is logged and the next runs |
| B64, B65 | Any case, no subfolders, byte order, `index.htm` after `index.html` |
| B67 | Roots before mounts, in order; a hundred records resolve one path |
| B68 | With `fs.readdirSync` and `fs.readFileSync` counted, the walk calls neither |
| B70 | One case per row of the table, with a real socket for "never answers" and a short `limitMs`; a dead pid sends no request |
| B76 | A port 80 server that takes the connection and never answers: verified stays for two checks and is off after three; from the start, the reason shows at once |
| B78, B80 | A lookup that never settles: off, with its reason, and a second check starts no second lookup |
| B81 | The waits asked for after no answer: 30 s, 60, 120, 240, 300, 300; back to 300 after an answer (`t.mock.timers`) |
| B84 | `close` while a check waits: `verifyNow` settles, `onChange` is not called |
| B87 to B91 | Each secret path, itself and inside it; a symlinked `~/.ssh`; a secret folder made inside the 60 seconds; a relative and a missing folder |
| B95 | One case per reason, and two that would match two reasons |
| B98, B101 | The same refused file twice counts once; with `realpathSync.native` counted, a page with one link a thousand times resolves it once |
| B110 | Old and new bytes equal over 2,000 generated payloads: valid, cut short and broken `%`, two, three and four byte characters, lone halves |
| B113, B114 | Two hard links; a symlinked parent; an unchanged file is not read |
| B122 | A lock whose pid is alive and old is left alone; one whose pid is gone is taken at once; past ten minutes it is taken |
| B123 | Lock taken between the read and the takeover, forced with `onStep` |
| B131 | A symlink in the way; a style that fails is not copied |
| B136, B137 | Each way a command can fail to finish, for each of the two commands; the limits asked for |
| B138, B151 | A folder of a live pid: `building`; of a dead one: swept; one build when a second tick comes from a new process |
| B140, B141 | launchd answers 5 twice, then 0: installed and started, with the waits asked for |
| B144, B146 | A restart that fails, and a `print` that does not finish: `failed`, `unknown`, `running: null`, and the words the two commands print |
| B152 | The command line asked for, with `childProcess.spawn` mocked; the CLI's `rebuild` accepts it off a terminal |
| B153 | A rebuild that crashes: `resting` for an hour, then tried again; a changed source is tried at once |
| Forwarders | Each of the nine old paths holds every name of its modules and is writable |

### Old against new

Stored bytes and served answers must match. Each half writes one throwaway script outside the repo. It loads the old module from a copy of `5f26ded6` and the new one from the branch, runs both over the same input, and stops at the first difference. Put the counts in the progress page.

| What | Input | Must be equal |
| --- | --- | --- |
| Event log | Every log under `test/fixtures/logs`, its events posted in batches of 1, 7 and all, with one fixed clock | The file, byte for byte; `read`, and `since` at every cursor |
| Event log, reading | The same files cut at 500 random places | `read`. (The file on disk differs by design, D1) |
| Wake feed | 300 calls of the three kinds, fixed clock | The file, byte for byte |
| `review.json` | The projections of the fixture logs | The bytes |
| Cover and links | Every link in every Markdown file under `docs/` and `skills/`, from its own folder, with and without `follow` and `inMount` | `classify`'s answer; `added`, `linked`, `past` |
| Style check | The fixture styles, every stylesheet string in `styles.test.js`, and 20,000 made by joining and cutting those at random | The whole answer, `reason` included |
| Style answers | An installed copy of each fixture style: every shape of request, good and bad | Status, type, bytes, `refused` |
| Menu bar | This clone's source | The stamp; the plist |

### Browser specs

The builder runs these by name, one at a time, on the finished half, and reports the counts. They must load and pass; SV1's builder ran none, and none would have loaded. `npx playwright test test/browser/<name>.spec.js`:

| Half | Spec | Why |
| --- | --- | --- |
| SV2a | `rail_hold` | Posts events, reads `review.json` and the wake feed |
| SV2a | `helper_restart_holds` | A server replaced in the middle of typing |
| SV2a | `rail_durability` | Nothing typed is lost across a reload and a kill |
| SV2a | `agent_replies` | Replies fold into the log and reach the page |
| SV2a | `stable_addresses_sites`, `catalog_library` | Addresses, and the Library's rows (`coveragePath`) |
| SV2b | `linked_docs_rail`, `stable_addresses_mappers` | Links into other folders, and their mounts |
| SV2b | `markdown_style_file`, `style_switcher` | Styles served, and copied beside a file |
| SV2b | `menubar_summary` | The server with the menu bar module behind its forwarder |

SV2b also runs `npm run check:menubar` once on a Mac; it builds the real app through `build`. Both run `npm run gate:unit`, and neither runs a gate with a browser.

## 6. Deliberate differences

"Noticed" says whether a person or an agent can see it. Nothing here changes a file format, a route or a flag.

| | What changes | Noticed? | Statements |
| --- | --- | --- | --- |
| **D1** | **The event log is never cut.** Today the first use of a review in any process, `lahe status` and `lahe reply` included, cuts whatever follows the last newline. If the server is halfway through writing a line at that moment, the command cuts the server's line. It also measures the cut on decoded text, so a damaged byte puts it in the wrong place. Now the bytes stay, and the next append starts its own line. The wake feed gets the same rule | One helper-log line changes its words, and it is written by the append, not by a reader. An agent tailing a feed that ended in half a line sees the next line whole | B1, B17, B18, B47 |
| **D2** | **A failed write is all or nothing for the caller.** One write per post; on failure nothing is reported stored, and the page's retry sorts out what landed | No. A page on a full disk goes on showing its words as not yet sent, as today | B15, B19 to B21 |
| **D3** | `append` and `read` look at the file first, as `since` does, so two writers cannot give out one number, and a rewrite is never missed | No | B16, B31 |
| **D4** | Unreadable lines are reported once per review, by the writer | Fewer lines in the helper log | B25 |
| **D5** | `review.json` is written without forcing it to the disk, and a failed write cleans up its temp file | No. See open question 2 for the one thing given up | B37, B38 |
| **D6** | "Different state folder" is said only when both tokens were read | A command on a folder it cannot read no longer blames `--state-dir` | B50 |
| **D7** | **An address check that runs out of time is "no answer", not "no".** 15 seconds in place of 3. A proved port 80 is kept until three checks in a row got no answer, and the next check comes in 30 seconds, not 5 minutes. A stuck check can no longer stop all later ones | **Yes.** `lahe review` stops printing `:1483` addresses because the Mac was busy once. Two new reasons in `lahe status`, `service.json` and the helper log | B76, B78, B80, B81, B84 |
| **D8** | Self-stop looks at sessions last | A server that was asked to stop now does, when a session opened and closed quietly in between. That is part of `LAHE-library-quiet-close-no-self-stop` | B57 |
| **D9** | Stopping old page servers never holds the server up, and one that is slow to answer is asked again at the next start instead of being written off | No. Only machines from before stable addresses have any | B68, B70 |
| **D10** | Three pieces of repeated work go: one real path per record, one per repeated link, and the slow decoding of `data:` images | No. Same answers, except that a file refused past the 256 limit and linked twice is counted once | B67, B101, B110 |
| **D11** | A slow `lahe style add` keeps its lock while it is running; a dead one's is taken at once | A second add right after a killed one works at once, not after a minute | B122 |
| **D12** | **The menu bar icon loads through SV1's `loadItem`.** It waits until launchd has forgotten the old item and tries again on errors 5 and 37 | **Yes.** `lahe install` over an installed icon stops ending in "launchd did not start the icon yet". Closes the menu bar half of `LAHE-install-over-loaded-item` | B140, B141 |
| **D13** | **A build that did not finish is not a broken build.** Its own code and message; the source is not marked as bad; the server tries again after an hour. A crash no longer restarts a build every 15 seconds. A server restarted during a build waits for that one | **Yes.** New message from `lahe install --menu-bar` and `lahe menubar rebuild` | B136 to B138, B145, B151, B153 |
| **D14** | `lahe menubar rebuild` and `lahe status` say when launchd did not answer or the restart failed | **Yes.** New words below | B144, B146 |

**Every wording change.** User text follows `docs/ongoing/BRAND.md`: short, says what to do next, and does not say "helper". The helper log is Lahe's own and may.

| Where | Was | Is |
| --- | --- | --- |
| Helper log | `repaired a torn final line in review <id>'s log: dropped <n> bytes. The client re-posts anything unacknowledged, idempotent by event_id` | `review <id>: the last line of its log had no newline; ended it there and kept its bytes` |
| Helper log | one `review <id> has an unreadable log line: <reason>` per line per process | the first, with ` (and <n> more)` |
| `lahe status`, `service.json`, helper log | `port 80 does not reach the pages port <p>; addresses keep :<p>`, for a check that ran out of time | `port 80 did not answer the check in time; addresses keep :<p>` |
| the same | `this computer does not send .lahe lookups to Lahe (<file>)`, for a check that ran out of time | `the .lahe check got no answer in time; it runs again soon` |
| `lahe install --menu-bar`, `lahe menubar rebuild`, `menubar.log` | `swiftc failed: ...`, or "this Mac does not have them", when a command ran out of time | `this Mac did not finish building the menu bar app (<what it said>). Nothing is wrong with the app; run the same command again when the Mac is less busy.` |
| `lahe menubar rebuild` | `it was not running, so it was left as it was.` when the restart failed | `it could not be restarted. Run lahe menubar show to start it.` (with backticks round the command) |
| `lahe menubar rebuild` | the same, when launchd did not answer | `macOS did not say whether it was running, so it was not restarted. Run lahe menubar show to be sure.` (the same) |
| `lahe status` | `installed, not running (hidden); ...` when launchd did not answer | `installed; macOS did not say whether it is running` |
| A second add of a style, a refused style, a refused link, the wake feed, every JSON output | | unchanged |

## 7. Fixed behavior tests touched

These pin behavior other work relies on. Only the edits named are allowed.

| Test | Edit |
| --- | --- |
| `helper_reads_only_the_tail.test.js` | None. All 15 pass as they are |
| `compact_draft_history.test.js` | None, except the words "is left for the helper's own repair" in one message (line 445), which is no longer what happens |
| `projection_incremental.test.js`, `reply_folding.test.js`, `log_caps_round2.test.js`, `catalog_requests.test.js` | None |
| `sites_mappers.test.js`, `catalog_reader.test.js` | None. They hold the carried rules on resolving paths and rereading files |
| `projection_review_json.test.js:495` | The symlink is planted in the review's folder |
| `mount_files.test.js`, `hidden_files_served.test.js`, `sites_styles.test.js`, `markdown_style.test.js` | None. They hold the serving side of the security rules |
| `style_command.test.js:152,168,178` | The hook and the lock path, as in the table |
| `install_command.test.js` (menu bar cases, 585 to 755) | Only where a case lists the `launchctl` calls: `bootout` and `print` come before `bootstrap` |
| `menubar_cli.test.js` | None. New cases for the two new sentences |
| Browser specs | None |

A pinned test that fails for any other reason is a bug in the slice, not a line to edit.

## 8. Source-text tests

| Test | Reads | Change |
| --- | --- | --- |
| `styles.test.js:711` | `src/service/styles.js`, `src/contract/style-rules.ts` | Moves to `style-check.test.ts` and reads the four new files and the contract's. Without this it would read a one-line forwarder and always pass |
| `menubar_cli.test.js:145` | The command sources, for `require` of the menu bar module | None: they still name `service/menubar.js` |
| `sites_step3.test.js:113` | Every `.js` under `src`, for a page server's entry point | None. `static-servers.test.ts` adds: the module exports nothing that starts a process |
| `scripts/lint.js`, `manifest_library_files.test.js` | the manifest | Nine entries move to `FORWARDERS`; `target-slug.ts` leaves the `normalize` row |

`npm run lint` and `test/unit/strictness_gate.test.js` need no edit: `src/server` is already a project, and `menu-bar/` is a folder inside it.

## 9. Comments to move

Draft text for the folder docs. The builder pastes it, adjusts it to the code as built, and adds a heading per module.

### `docs/ongoing/code/server-store.md`

#### `event-log.ts`: the reviewer's words

`events.jsonl` holds one JSON line per event, per review. It is the source of truth; `review.json`, the rail's state and the Library are all worked out from it. So nothing here may lose, reorder or rewrite a line.

**Whole lines, one write.** A post becomes one append of whole lines. A process that dies in the middle leaves whole lines and at most one half line at the end.

**A half line is never cut.** Any process can open a log, `lahe status` included, and a reader cannot tell a crash's half line from one the server is writing right now. The log used to cut it on first use, so a command could cut the server's line in the middle of a write. Now a reader stops at the last newline, and the writer ends the half line with a newline before it adds anything. If it was a whole event that lost only its newline, it counts again. If not, it stays as one unreadable line and nothing is glued to it.

**Look, then number.** `catchUp` is the only code that reads what is new and the only code that moves the ids, the number and the reading point. `append` starts with it, so a line another process added, or one that landed before a full disk stopped the rest, is known before a number is given out. After a failed write nothing is remembered; the file says what landed.

**An event is stored once, by `event_id`.** The page posts again whatever it was not told was stored, so the same event arrives twice in ordinary use. It is never by item and revision: two drafts share both with different words. `scripts/compact_draft_history.js` lists the ids it took out in `events.jsonl.compacted-ids`; they count as stored, or a page posting an old draft again would bring it back after the comment that replaced it.

**`seq` and `received_at` are the server's.** The page makes `event_id` and `ts`. `seq` is the cursor every reader uses.

**The tail, and why "it got bigger" is not enough.** The log grows for a review's whole life, to tens of megabytes, and is polled all day, so a reader keeps its place and reads what is new. A file rewritten to the same or a greater length would put that place in the middle of a line and skip what came before it in silence. So before reading on it checks the size, the inode, the time, the first 256 bytes and the 256 before its place, and that every new `seq` is higher. Any miss starts over and moves `epoch`. What this cannot catch is an edit in the middle that keeps the length, misses both windows and appends in the same moment; nothing in Lahe writes that way.

**The kept events.** The reply poll carries the number the *page* last saw, usually one or two behind the server's. Without the last few events in memory, every poll read the whole file. They are bounded by count and by bytes; bytes matter more, because one event with a page probe can be tens of kilobytes.

**`reply.seen` carries nothing extra**, because every window's poll receives it. Records are checked before anything is stored and refused, never cleaned, so a forgery shows.

#### `helper-log.ts`: what the server says about itself

`helper.log` is where "nothing outside gets in" can be checked by reading a file. Values an attacker controls reach it (an address, a review id, a Host header), so every line goes through one place that makes control characters visible. Escaping at each caller missed one, and a review id with a newline once wrote a forged refusal.

`createNoteOnce` exists because any web page can make a browser ask for endless random names. "Once per name" without a limit lets a page grow the file and the server's memory for ever. An identical refusal is logged eight times and not once: a page's fetch and its beacon send the same request, and one line for each is the proof both were refused.

#### `review-writer.ts`: the one writer of `review.json`

The page supplies the address of what is being reviewed, so a file name or folder made from it would let a page choose where the server writes. Writing into an agent's settings file is not a damaged file, it is a changed agent. So the folder comes from the server's own state folder, the name is fixed, a link or a folder in the way is refused, and the temp file's name cannot be guessed.

It is not forced to the disk. The log it is made from is not either, and the server writes it again the first time it looks at the review. Forcing it cost several milliseconds of a busy server on every change.

### `docs/ongoing/code/server-sessions.md`

#### `wake-feed.ts`: the file an agent host tails

Every host Lahe supports can wake an agent on a line added to a file, and none charges tokens while the file is quiet. `review.json` cannot be that file: it is replaced by rename, and `tail -f` follows the old one for ever without an error.

- **Append only.** Replacing or cutting the file leaves every armed tail deaf, silently.
- **It exists before there is work.** `tail -f` on a path that is not there yet is a race, and losing it is a session that never wakes.
- **Pointers, not words.** A line names the item and the command that fetches it. What the reviewer wrote reaches an agent only through `review.json`, where it is marked as data. Text here would be a second way to give an agent instructions.
- **One line per item and revision.** Typing adds nothing, and a repeated post never gets this far. Reopened work has a new revision, so it wakes the agent again.
- The command names the state folder when it is not the usual one. The shell that reads the tail runs somewhere else, and without it would look in the usual folder and report no work.

### `docs/ongoing/code/server-system.md`

#### `self-stop.ts`: stopping when nothing needs it

The last `lahe session close` stops the server, unless a page is open or the Library was looked at in the last two minutes. Then the reason to stay lapses and nothing would stop it: every test run that closed its session with a page open left a server behind, and one Mac collected 1,892 of them and 12 GB. So that close leaves `stop-when-quiet.json`, and the server watches for the quiet itself.

The two minutes count again from a wake from sleep, because a page that is still open has not been heard from yet. An open session takes the ask back; its own close decides. Sessions are looked at last: there are hundreds, each a file, and an ask stands for as long as a page is open.

**A folder that is gone stops it whatever is open:** nothing it writes reaches anyone, and a test that removes its folder takes its server with it. An always-on server stops for that too; its login item starts it again. A file that cannot be read is never taken as a file that is gone, and a restored backup that still names this server keeps it.

#### `state-id.ts`: which state folder this is

A random token, not the folder's inode: Linux readily gives a new folder the old one's number. `/health` reports it, so a command pointed at another folder can say so in place of failing on the port. A server too old to report one is not judged, and neither is a folder whose own token cannot be read.

### `docs/ongoing/code/server-sites.md`

#### `addresses.ts`: proved, not assumed

`lahe install` can set up two things: a forward from port 80, so addresses lose their `:1483`, and `.lahe` names. Either can stop working later (another program takes the port, a VPN changes the resolver) with nothing in `install.json` to say so. So at start and every five minutes the server asks itself: through port 80 for a random path, and the system for a random `.lahe` name. Only its own listener, or its own name server, seeing that exact value counts.

**Slow is not no.** A Mac at a load average of 60 can take longer than any limit. A port 80 that was proved stays proved through two silent checks, because the cost of being wrong is one address that does not load, and the cost of a flap is every address changing.

**`.lahe` is the other way round, on purpose.** It is off after any check that did not prove it. While it is on, requests for `.lahe` hosts are answered; if some other resolver answers those names, a web page can point one at this computer and talk to Lahe as if from inside (DNS rebinding). For the same reason the two test settings count only for a state folder under the temp folder.

#### `static-servers.ts`: records of the retired page servers

Before stable addresses, each reviewed folder had a server of its own on a random port, and a record under its session. Nothing starts one any more. The records are still read, because old comments carry those old addresses, and the Library shows what an old review was served from. On start, a process a record names is stopped, but only when it proves it is that process: the system reuses pids.

#### `folder-pages.ts`: the page a folder opens at

Only the folder's own pages. A page three folders down would be served at an address nobody would guess, and a project with a built page somewhere inside would stop being opened as an app.

#### `home-boundary.ts`: what Lahe may serve at all

A site or a mount serves only what is under the home folder by its real path, and never the places credentials live. It is asked when a link makes a mount, when the registry takes one and when a file is served, so a folder that moves outside later serves nothing. Hidden folders are ordinary: worktrees live in them. Where the secret paths lead is kept for a minute because resolving eleven of them for every request was measurable; their plain spelling is compared every time.

### `docs/ongoing/code/server-rendering.md`

#### `markdown-links.ts`: links in a rendered page

The file on disk keeps the links its author wrote. They are translated when the page is drawn, and nothing on disk is rewritten to make a browser happy. A link that may not be served is not a 404: it is shown as text that says where the file is.

The schemes are an allow list, read the way a browser reads them, because a script address has many spellings a browser forgives. The limit is on files, not folders: a mount serves only the files pages link to, and a generated page with thousands of links would add thousands. The most any real page has named is 171.

#### `style-check.ts`: why it is a tokenizer

**The stylesheet rule is the security boundary.** A style is someone else's CSS on a page whose script line carries the review's token. CSS can read attributes through selectors and report them through anything it fetches. So a sheet may reach its own fonts and pictures written into it, and nothing else.

It reads the sheet once, in the order a browser does, because each place where a search and a browser disagree is a way past the search. The bytes are checked first, because a browser reads a file with a UTF-16 mark as UTF-16 whatever anyone says, and then the text that was checked is not the text that runs. A picture written as SVG loads as a document of its own, so any word in it that can name another file is refused.

#### `style-files.ts`, `style-install.ts` and `styles.ts`: the store

Every file is opened once, without following a link, and the bytes that were checked are the bytes written or served. The check runs again when a file is served, so a folder copied in by hand cannot skip it. The kept answer is keyed on the change time too: a rewrite can keep the size and put the modified time back, but not that.

One add at a time per style. The lock names the process that holds it, so a slow add keeps it and a dead one's is taken at once.

### `docs/ongoing/code/server-menu-bar.md` (new)

Header: `read-when: Changing a file in src/server/menu-bar/, or when the menu bar icon does not build, load or come back.`

#### `build.ts`: one recipe

Install, rebuild, the server's own check and `scripts/check_menubar.js` all build through it. It compiles two files from the clone `install.json` names, never a worktree's, from a copy it has just hashed. The build folder is inside the state folder so the last rename stays on one disk. The recipe is part of the stamp, so changing a flag rebuilds the app as changing the source does.

**Did not finish is not failed.** A compiler ended by its limit says nothing about the source. Marking the source as bad would leave the icon old until the next change to it.

#### `app.ts`: one label, many folders

The label and the plist's path are fixed, so a copy of a state folder shares them with the one that installed the icon. Before any `launchctl` call, the plist on disk must be this folder's. The icon loads with `loadItem`, like the server's own item: launchd forgets an item a while after `bootout` returns, and answers 5 or 37 until it has.

A rebuilt icon is restarted only when it was running. Hide holds until the next login or `lahe menubar show`, and a `git pull` must not undo it.

#### `rebuild-tick.ts`: keeping it current

It shares the server's one 15-second beat and does nothing on it but look at two files' times. The build is a process of its own, because a compile takes seconds and every page waits on the server. A second server started in the middle of a build sees the build folder and its live owner, and waits.

### Dropped as dead history

- Owner codes (`1A`, `3A`, "Style switcher 1.1", "menu-bar install", "stable addresses, lahe-names workstream"), plan row ids (`V21` to `V76`), decision and finding ids (`D5`, `D6`, `D11`, `D12`, `R10`, `R14`, `R17`, `SR5`, `SR6`, `S6`, "finding 8", `NEW-5`, "review finding 3"). The rule each one stood for is kept, in words.
- "fix 4 on the memory audit", "the fencing delimiter it used to serve is gone", "the markdown half belonged to the archived send model".
- `log.js`'s two halves explained as "two promises", and the file maps at the top of each file; the folder doc's headings do that.
- `styles.js`: "Nothing here is reached from the helper. The page servers answer ..." It has not been true since stable addresses.
- `self_stop.js`: "Page servers run the same check against their own record." There are none.
- Every `@param`, `@returns` and "Node-only".

## 10. Open questions

Each has a recommendation the design above already follows, so no builder waits on one.

1. **Drop `targetSlug` in place of moving it.** The plan names `fileBaseFor` as its caller, and nothing calls that. Recommendation: drop both, and correct the plan's row. If the orchestrator wants it kept, it moves to `review-writer.ts` as the plan says, with its four cases.
2. **`review.json` is no longer forced to the disk (D5).** What is given up: after a power cut, a `review.json` written in the last seconds could be empty until the server next looks at that review. The log is what it is rebuilt from. Recommendation: take it. Forcing it blocks every page for 6 ms at the median and up to 41 ms on a busy Mac, for a file that can always be made again.
3. **The event log is not forced to the disk either, today or here.** A crash of Lahe loses nothing; a power cut can lose the last few seconds the system had not written, and the page then believes they were stored. Recommendation: leave it. Forcing each batch would cost the same milliseconds on every keystroke batch, inside the 50 ms rule but close to it on a busy Mac. If the owner wants that promise, the cheap form is one forced write a second after the last append, as a change of its own.
4. **A wake line can be missed when the disk fills in the middle of a post.** The event lands, `append` throws, and the page's retry is a duplicate, for which `routes.js` writes no wake line. `lahe monitor` finds the work anyway; a bare `tail -f` does not. A crash between the two writes does the same today. Recommendation: a board row for SV4, which owns the route: wake for a ready event that is stored and has no line yet, whether it was accepted or a duplicate. The feed already refuses a second line.
5. **Retire `stopLeftovers`.** Nothing has written these records since stable addresses. Recommendation: keep it for this slice, and remove the stopping half (not the reading half) in a release that no longer supports upgrading from before then. A board row.
6. **`.lahe` addresses go off for at least 30 seconds after one silent check (B78).** It is a security choice, and on a busy Mac a person who types `.lahe` sees a refusal. Recommendation: keep it off, as designed. The printed addresses do not use `.lahe`.
7. **`fix/helper-priority` changes the plist text that the icon shares.** On that branch as it stands, `menubar.js` still compares the whole text, so every installed icon would read as another folder's (B143). Recommendation: that branch makes `menubar.js`'s `ownsItem` call `isInstalledText` before it merges, or applies the new key to the server's item only. SV2b then keeps whichever it finds. This was read in the code, not run.
8. **`copyBeside` writes a style's fonts again each time a file is drawn,** up to 32 MB by the limits (not measured). It does not grow with reviews or sites. Recommendation: leave it; SV3 converts the caller and can skip fonts that are already there.

## 11. Every limit, on a slow machine

The machine this runs on most is at a load average of 50 to 70 much of the day. For each limit, retry and poll: what happens there when nothing is broken.

| Limit | When the machine is slow | Result |
| --- | --- | --- |
| **Event log**: none on time. 64 KiB reads, 256 events or 1 MiB kept | Nothing expires. A page far behind reads the whole file once | Fine |
| Helper log: 4,000 characters, 256 notes, 8 repeats | Not about time | Fine |
| **Self-stop**: check every 15 s, two minutes of quiet | A late check only stops later | Fine |
| Self-stop: a check over four intervals late counts as a sleep | A very busy Mac can look asleep; the two minutes start again and the server stays longer | Fine: it errs towards staying |
| Self-stop: folder missing on two checks in a row | Late checks see the same thing | Fine |
| **Old page servers**: 500 ms of silence in a probe | A slow one was written off as "someone else" and left running for good | 5 s in all, and no answer leaves it for the next start (D9) |
| Old page servers: 5 s to end after `SIGTERM`, asked every 25 ms | Its record was closed while it still ran, and it was counted | The record stays open for the next start; asked every 100 ms |
| **Addresses**: 3 s for each of three waits | A busy moment switched off port-free addresses for 5 minutes, and could leave a check stuck for good | 15 s. Port 80 keeps its verdict until three silences (D7) |
| Addresses: next check in 5 minutes, whatever happened | Five minutes with the wrong address | 30 s after a silence, doubling to 5 minutes (D7) |
| Secret paths: where they lead is kept 60 s | Not about load | Fine |
| **Style lock**: old after 60 s | A slow add lost its lock to a second one | Held while its process lives, up to ten minutes (D11) |
| Style lock: two attempts | Counts changes of hands, not time; ends in "is running; try again" | Fine |
| Style check: 1 MB sheet | No limit on time. 11 to 15 ms for a full sheet, and about 10 ms for a 1 MB picture where it was about 150, all measured at a load of about 110 | Fixed (D10) |
| **Menu bar**: `xcrun --find` in 30 s | A slow Mac was told it has no command line tools | 120 s, and "did not finish" is its own answer (D13) |
| Menu bar: the compile in 10 minutes | The build was thrown away, the source marked bad, and never tried again | 30 minutes; nothing marked; tried again after an hour (D13) |
| Menu bar: `launchctl` in 30 s | "Not running", and no restart | 120 s, and "did not say" is its own answer (D14) |
| Menu bar: loading once, no wait | Error 5; the icon was missing until the next login | SV1's 64 asks and three more tries (D12) |
| Menu bar: a check every 15 s | A crash started a new build every 15 s; a restarted server started a second one | One hour's rest; one build at a time across processes (D13) |
| Menu bar: a build folder is left over after an hour | The compile's own limit is half of that, so a live build is never cleared | Kept, and a dead process's goes at once |

## Builder and hand-back

**Sonnet, two builders**, SV2a and SV2b, each with this document. The event log is the part to read twice: a prototype of B15 to B19 and B31 was tried on a copy of `log.js` during this spec, and the 13 test files that use the log most passed with no edit (152 of 153 cases; the one failure read a skill file the copy did not have).

Hand back, besides the usual: the counts from the old-against-new comparison; the browser specs run and their counts; `ps` before and after; which `install_command.test.js` lists changed; and any statement above that turned out wrong.

## Orchestrator decisions

All eight recommendations are accepted.

1. `targetSlug` and `fileBaseFor` go, and the plan's row is corrected.
2. `review.json` is no longer forced to the disk.
3. The event log stays unforced, as today.
4. A board row for SV4: a stored ready event with no wake line yet gets one, whether it was accepted or a duplicate.
5. `stopLeftovers` stays for this slice. A board row covers its retirement.
6. `.lahe` addresses stay off after a silent check.
7. Done on `fix/helper-priority`: `ownsItem` calls `isInstalledText`, with a test that failed before. SV2b carries both over. Merge main in before starting.
8. `copyBeside` stays as it is.

Two Sonnet builders, SV2a and SV2b, on branches of their own from this one.

## What changed after this spec was written (2026-12-22)

SV2b is merged, and so is the fix for the helper's long stalls (`fix/start-cost`). This section wins over anything above that disagrees. Line numbers above are from before both, so find a caller by its name. Of SV2a's six old files only `static_servers.js` changed.

**`static_servers.js` now reads its records in slices and can keep them.** Carry this over to `sites/static-servers.ts`; do not undo it.

- **B66, added.** `recordsInto(out, dir, count, held)` is a generator. It adds every record to `out` and stops after each `count` sessions, so the server answers `health` while it starts. `allRecords(dir, held)` is the same walk, all at once. They give the same records in the same order.
- **B66a.** With `held`, a map the caller keeps, a session whose `static-servers` folder has the same modification time and inode as last time costs one `lstat` and gives the records it gave then. A session whose folder is gone gives none.
- **B68, changed.** `stopLeftovers(dir, { records })` uses the records the caller already read. The server start passes them. With none passed, it reads them itself. It gives the event loop a turn before each record. The asynchronous folder walk of D9 is no longer needed: the slices do that job. The rest of D9 (B69 to B71) stands: what each probe answer does, and that a silent server is left for the next start.
- **B71 and `held`.** Closing a record writes beside and renames, which changes the folder's time, so a kept answer is never stale after it. Test that.

**Callers now:** `index.js` calls `recordsInto` at start and passes the result to `stopLeftovers`; `page_routes.js` calls `allRecords(dir, held)` for a running server and `allRecords(dir)` otherwise; `catalog_reader.js` still calls `coveragePath(meta, file)` in two places, so B67's change to `spellingsOf` stands.

**Start order.** The server listens before it reads (`src/service/request_door.js`), so `self-stop.ts` and `addresses.ts` are created after the listener is up. That is `index.js`'s business and needs no change in either module, but the addresses check must still work when its listeners were added before `start()`.

**Before you start,** read the section on starting and on kept files in `docs/ongoing/PERFORMANCE.md`. A test that counts file-system calls has a helper now: `test/helpers/fs_calls.js`.
