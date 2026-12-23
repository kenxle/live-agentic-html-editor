---
read-when: Building or reviewing slice B9 (how the page talks to the server) of the TypeScript migration.
---

# B9 spec: how the page talks to the server, rebuilt under `browser/review-layer/review/`

Written against `179247df` (`ts/b9-sync`: B2, B6a, B10a and SV3 merged). The build branch must contain it.

`src/layer/sync.js` sends the reviewer's work, hears the answers, decides which window holds a review, reloads a rebuilt page, and says whether Lahe is there. It is 4,026 lines: 2,290 of code, 1,511 of comment, 225 blank. The target layout gives it one file. It needs 24.

Most behavior stays. Running today's code turned up more than a dozen faults. These matter most:

- **A click on a mail, download or empty link gives the review away.** The browser says "maybe leaving", nothing leaves, and the page has already handed the review back. It never claims it again, a second window is let in beside it, and work over 64 KB is never sent (D12). Proved in Chromium.
- **A reply that came while the page was closed can be skipped** when the page opens with something still to send (D14). Proved.
- **One event the server will not store is posted again without pause,** 110 times in ten seconds on the test clock, with "Stored" on screen (D7). Proved.
- **"Lahe isn't answering" is said while Lahe is answering:** on any error status, and after a page was frozen or the computer slept (D5, D20). Proved.
- **The last words can push out the goodbye.** Both share the browser's 64 KB for a closing page, so the next window may hear "open in another window" with none open (D24). Proved in Chromium.

**Three builders' work, one after another.** B9a is the reload (Sonnet). B9b is requests, events and words (Sonnet). B9c is the timers and the window (Opus). Each merges on its own. Section 11 has the cut.

## 1. Scope

### New modules

All under `src/browser/review-layer/review/`, in two folders: the target layout lets a slice split a file inside its own folder. Every one stays under 400 lines.

| Module | Its one job | Part |
| --- | --- | --- |
| `reload/tab-memory.ts` | one value kept in this tab for the next load, read once | a |
| `reload/block-scan.ts` | the page's leaf blocks and their words | a |
| `reload/changed-blocks.ts` | what the agent changed, told from what the page changes by itself | a |
| `reload/reading-place.ts` | where the reader was, and putting them back | a |
| `reload/steady-page.ts` | holding the page still while it finishes arriving | a |
| `reload/rail-marker.ts` | what the rail showed | a |
| `reload/page-version.ts` | which version of the file this page shows | a |
| `reload/page-reloader.ts` | when to reload, and what to write down first | a |
| `sync/attention.ts` | focused, visible or hidden | b |
| `sync/requests.ts` | one request: address, headers, limit, answer | b |
| `sync/item-events.ts` | which event a change is | b |
| `sync/refusals.ts` | what the server stored and what it would not | b |
| `sync/claim-answer.ts` | reading the answer to a claim | b |
| `sync/connection-words.ts` | the message behind a connection chip | b |
| `sync/post-plan.ts` | what goes in the next post, and what waits | c |
| `sync/poster.ts` | posting, retrying, draining | c |
| `sync/connection-judge.ts` | what a run of failures means, as a pure function | c |
| `sync/connection.ts` | the clock around the judge, and the one chip | c |
| `sync/storage-status.ts` | "Stored" or not | c |
| `sync/reply-poll.ts` | the poll and what it brings | c |
| `sync/held-records.ts` | the records the server holds for this page | c |
| `sync/window-hold.ts` | claiming, keeping, losing and taking the review | c |
| `sync/page-leaving.ts` | may leave, leaves, stayed, came back | c |
| `sync/sync.ts` | puts it together; what `index.js` calls | c |


### Other files that change

| File | Edit | Part |
| --- | --- | --- |
| `src/layer/reload_parts.js`, `src/layer/sync_parts.js` | new, like `rail_parts.js`: hand the modules to the old file in Node. Gone after c | a, b |
| `src/shared/manifest.js` | entries `reloadParts` and `syncParts` before `sync.js`; in c one entry at `sync.js`'s place with `registers: ["sync"]` and every module, and `sync.js` moves to `FORWARDERS` | a, b, c |
| `src/layer/sync.js` | loses what each part took; a forwarder after c | a, b, c |
| `src/contract/failures.ts` | the row `SYNC_NOT_STORED` (D5); `PROTO_REVIEW_RETIRED` becomes a standing, persistent chip (D6); one sentence (D11) | b |
| `src/browser/review-layer/storage/store.ts` | `markAcknowledged(review, marks)` takes a list (D25). `sync.js` is its only caller | b |
| `eslint.config.mjs`, `test/unit/strictness_gate.test.js`, a fixture | the `sendBeacon` rule (section 6) | b |
| `src/layer/index.js` 891 to 912 | the takeover answer (D18) | c |
| `src/layer/editing.js` 5946 | `sync.sendBeforeLeaving()` in place of `commitOnUnload()` (D12) | c |
| `test/unit/agent_liveness.test.js` 19 | drop a `require` nothing uses | c |

### The rail

The new code never calls the rail. It takes callbacks, as today, and `index.js` joins them. From the rail it imports `STATUS` and `StorageStatus` (`rail-names.ts`), `LIMIT_SEPARATE_STORAGE_NO_HELPER` (`status-words.ts`) and the type `RailState` (`rail-types.ts`). **`Rail` serves as it is. Nothing is missing.**

## 2. Behavior

**New** marks a difference; its D number is in section 9. "Accepted" means that the server answered 2xx to a request with this page's token. A server's refusal of a claim also counts as accepted for the connection: it proves the address and the token.

### What is sent (`item-events.ts`)

- **Y1.** A change is an event in browser storage before the call returns. The network comes later or never.
- **Y2.** The type: `item.content` when the caller says `existing`; else `item.ready` for a ready record; else `item.created` the first time this page sees the item; else `item.content`.
- **Y3.** An event carries a new `event_id`, the review, item, `rev`, page path, title, page number, source hint, `draft` and the whole record.
- **Y4.** A delete is posted only when the server has heard of the item or will: this page sent it, it was confirmed once, or an event for it is queued. A delete then makes this page forget it was seen.
- **Y5.** A close (`item.closed`) has the item, `rev`, the time of closing and the page fields, never a record. It follows Y4's rule.
- **Y6.** A read mark (`reply.seen`) has the item and the reply's stamp, and nothing else.
- **Y7.** In a read-only window all four give `null` and queue nothing.
- **Y8.** An `immediate` that `FLUSH.IMMEDIATE_ON` does not name throws, after the event is queued.

### When it is sent (`post-plan.ts`, `poster.ts`)

- **Y9.** The wait before a post:

  | What happened | Wait |
  | --- | --- |
  | `immediate: "ready"` | none, for that item. Others keep their waits |
  | `blur`, `hide`, `navigation`, `unload` | none, for everything |
  | a delete, a close, a read mark | none |
  | a draft | 750 ms, and 10 s since this item's last draft post; 30 s for a free-writing run |
  | the first key that takes an item off ready | 750 ms, and the item's 10 s start over |
  | anything else | 750 ms |
  | a choice item | until 3 s after the last press on the page, at most 10 s after the first press held |

- **Y10.** An armed wait keeps the earliest deadline it was given. Typing never pushes a post back.
- **Y11.** An item waits only when every event it has queued is a draft, and it waits whole. So a ready event never overtakes its own older draft.
- **Y12.** Events go in queue order. An event is in one post at a time, and one post is out at a time. The exception is a page being left (Y30).
- **Y13. The size of a post.** At most 200 events and 1 MiB of JSON. The next batch goes as soon as the last was answered. An item's events stay in order across batches. **New (D8).** Today the whole queue is one body, and one over the server's 8 MB is cut off and tried again for ever.
- **Y14.** One event over 8,000,000 bytes can never be stored. It is not posted. It leaves the queue and its item says so, as in Y18. The words stay in the record. **New (D8).**
- **Y15.** A flush asked for during a post is remembered and runs when the post ends. A press on Send never waits for more than the post in flight.
- **Y16. Hold.** While it is on, only read marks go. Releasing it and ending the review send everything. A press made while held is not lost.

### What counts as delivered (`refusals.ts`, `poster.ts`)

- **Y17.** An event is delivered when the answer names its id under `accepted`. Duplicates are named there too. Only then does it leave the queue. In the same step the item is marked confirmed at that `rev`, if the record still has it, all marks of one answer in one write (**New, D25**), and an old refusal of the item is cleared. Then `onAcknowledged(count)` runs, and an error in it changes nothing.
- **Y18.** An event named under `rejected` leaves the queue whatever its code, and is not posted again. Its item carries `RUN_EVENT_REFUSED`, kept in storage and told through `onItemRefused`. A read mark is dropped without a word. **New for refusals with no run code (D7).** A later event of the item that is accepted clears it.
- **Y19.** An event named under neither stays queued and goes with the next retry, after its backoff, not at once.
- **Y20.** Anything else is not delivered: no answer, an error status, a cut connection. The queue is untouched, the items' draft waits go back to where they were, and the post is tried again after 250 ms, 500 ms, 1, 2, 5, 10 and then every 30 s, for ever. The first accepted post resets this.
- **Y21.** The first accepted request after a gap in which nothing answered sends the queue at once and resets the backoff.
- **Y22.** A 410 means the review was retired: posting stops for this page, the queue is kept, and the chip says so (Y59). **New (D6).**
- **Y23.** A full storage while the answer is written down is a chip. The events stay queued.
- **Y24.** A read-only window still sends what it had queued before it lost the review. The ids make a double harmless.
- **Y25.** `drain()`, for ending a review, waits for the post in flight, then posts until the queue is empty. It stops at the first post that fails, or that brings the queue no lower. One that waited its whole limit is not repeated.
- **Y26.** `endReview()` drains, then posts `review.end`. The answer carries `endedAt`, `outstandingKept` and `unsent`. When nothing answered, it says why and nothing has ended.

### Leaving, staying, coming back (`page-leaving.ts`)

- **Y27. `beforeunload` says "may leave".** The open edit is committed and what is queued is sent with keepalive. The review is **not** given back and the beat goes on. **New (D12).**
- **Y28. `pagehide` says "leaves".** Beat, re-ask and polls stop. The words go first, then the goodbye (`window.release` with the secret), also with keepalive. The secret leaves memory and stays in the tab's storage, so a reload is known by it.
- **Y29.** Between the two, a post that the browser cancels is not a failure and nobody is told.
- **Y30.** While leaving, a post takes the events the one in flight does not carry, and only as many as fit: 60,000 bytes, less what other keepalive posts still out hold. An item that does not fit whole stays queued, and smaller ones behind it still go. About 5 KB stays free, so the goodbye always fits. **New (D24).** Today one large edit keeps back every small comment, and a full body pushes out the goodbye.
- **Y31.** A trusted key, press or pointer move after `beforeunload` means the page stayed. The leaving rules end and what they held back goes the ordinary way. A `pageshow` does the same. **New (D12).** No clock decides it: the next page may be slow to come.
- **Y32.** A `pageshow` with `persisted` is a page back from the browser's cache. It claims the review again as at a start (Y36) and polls at once. **New (D13).** Today it never claims again.
- **Y33.** `commitOnUnload()` does Y28 by hand and answers when both are answered. The test harness uses it.
- **Y34.** `stop()` clears every timer and listener and frees the browser's lock.

### Which window holds the review (`window-hold.ts`)

- **Y35.** A window is asking, holding or read-only. While asking it can be typed in.
- **Y36. At a start,** in this order: ask health for the version; take the browser's lock (B2's S58 to S66); claim from the server with the secret this tab kept. What an earlier load left queued is posted as soon as the version is known.
- **Y37.** Every claim carries the review, the window's id, `quiet`, and a tag made for this page load that is kept only in memory. The secret goes with a claim only when it proves this window: the claim at a start, and a beat.
- **Y38. Granted:** the window holds, the secret is kept, the beat starts, the note about a second browser profile goes, and a second-window chip left from before goes.
- **Y39. Refused at a start by the server:** asked again after 1.2 s, and once more. Three refusals make it read-only. Being deposed counts at once. **New (D15).** Today one is enough, and a goodbye still on its way makes a reload read-only.
- **Y40. Refused by the browser's lock:** read-only at once. B2 already waited 5 s.
- **Y41. No answer at a start:** the window holds, unconfirmed. The note about a second profile goes up. The beat claims properly later.
- **Y42. The beat** is a claim every 10 s, timed from the last answer, one at a time. Without focus it is every 300 s, once the server has been told `quiet` and granted that. The server's numbers win over these.
- **Y43.** On the return of focus after a quiet beat, the page beats at once.
- **Y44. A beat refused** is asked again after 1.2 s. Three refusals in a row, with no grant between them, make the window read-only. **An unanswered beat is not a refusal and does not count. New (D15).**
- **Y45. A beat refused with `deposed`** makes it read-only at once: a person pressed Review here in another window.
- **Y46. A beat unanswered:** still holding, the note goes up, and the next beat goes when any request is accepted again, or in its turn. **New (D23).** Today it asks every 1.2 s, 48 times a minute.
- **Y47. A claim answered late counts.** Claims are numbered. An older answer never replaces a newer one's secret.
- **Y48. Read-only** ends the beat, tells `onRefused({ reason, refusedBy })`, and does not touch the storage status. **New (D17).**
- **Y49. A read-only window asks again** every 10 s while it has focus, and at once when it gets it. Without focus it does not ask. When the lock refused it, it asks the lock first. With the lock in hand it claims with the tab's kept secret; without it, with none. **New (D16).** A grant makes it the holder.
- **Y50. `takeover()`** claims with `takeover: true` and answers one of: `ok`; `refused` with the server's reason; `no_answer`; `older_server`. **New (D18).** A grant that arrives after the page stopped waiting is found by the next claim, through the tag of Y37.
- **Y51. An older server** makes the window read-only and posts nothing. The page asks for the version again every 10 s with focus, and on its return. When the server is new enough the chip goes and Y36 runs. **New (D19).** Today it stays read-only until a reload. A newer server, one with no number and one that does not answer are no verdict.

### What the page believes about the connection (`connection.ts`, `connection-judge.ts`)

- **Y52.** A gap opens with the first poll or post that fails, or that waits 10 s. It begins when that request was sent, or at the last accepted one if that is later. Any accepted request ends it.
- **Y53.** Until a gap has lasted 10 s nothing changes on screen: no chip, no status, no dot.
- **Y54. One chip at a time.** A new one replaces the old. The same one again is dropped.
- **Y55. "Isn't answering"** needs 10 s with nothing accepted, and a silent server: a request unanswered, or health unanswered. When the 10 s run out just after a question was sent, that question gets 5 s. A page with no question out asks health first.
- **Y56. A timer that fires 2 s or more late judges nothing.** The page was frozen or the computer slept, and the answers may be waiting behind it. It gives the open question 5 s from now. This happens at most twice in a gap. **New (D20).**
- **Y57. "Doesn't know this page's address"** needs the server to say so, `address_known: false`, twice, 5 s apart, or a 403 that the page can read. It is never worked out from failures. **New (D10):** a server too old to say gets no such chip.
- **Y58. "Turning this page's work away"** needs 10 s with nothing accepted, health up before and after a request that failed at once, and an address that is not refused. Or a 401 the page can read. The new words claim no more than that (D11).
- **Y59. A readable error status is an answer.** It never says "isn't answering". When posts have been refused so for 10 s: `SYNC_NOT_STORED`. A 410: `PROTO_REVIEW_RETIRED`, at once. When only polls fail so, nothing is said. **New (D5, D6).**
- **Y60. Posts stuck while polls are answered** is a failure too: after 10 s the chip stands until a post is accepted. Held work and a read-only window are never stuck.
- **Y61. The page's own policy.** A violation event for `connect-src` that names Lahe's address and was enforced raises `CSP_REFUSED` at once and stops the requests. `disposition: "report"` is ignored. **New (D4).**
- **Y62.** A hidden page is judged by nothing. Shown again, an open question gets 10 s from then.
- **Y63.** What is behind Details names the page, the review, the server's address and the fix. Never the token.

### "Stored" (`storage-status.ts`)

- **Y64.** `kept_locally` while a connection chip of Y55 to Y61 stands. Nothing else sets it: not another window, not an older server. **New (D17).**
- **Y65.** `stored` when nothing is queued and the server has accepted or refused-with-a-reason anything on this load.
- **Y66.** `kept_unconfirmed` before that.
- **Y67.** With work queued the reading stands as it was, so it does not flicker with each key. **It stands for at most 10 s after the oldest event that may go was due.** Then `stored` becomes `kept_unconfirmed` until the queue is empty. Drafts in their wait and held work are not due. **New (D21).**
- **Y68.** A status is told once per change.

### The poll (`reply-poll.ts`, `held-records.ts`)

- **Y69.** Focused: 1 s after the last answer. Visible: 30 s. Hidden: none. One at a time.
- **Y70.** One poll goes 1 s after the start whatever the attention. Coming back to the page polls at once, unless one was sent in the last second.
- **Y71.** Only `focus`, `blur`, `visibilitychange`, and a key, press or pointer move while the page thinks it is unfocused make it look at its attention again. While focused these cost two comparisons.
- **Y72.** A poll names the review, the page's path without its query, and the last `seq`. **Only a poll's answer moves `seq`. New (D14).**
- **Y73.** An answer is read in this order: the connection, records still owed, `seq`, the file's time, whether the source can hold a stamp, the agent's state, the events.
- **Y74.** The agent's state is told when a field the rail draws from it changed. The stamp answer is told once.
- **Y75.** The last 50 events are kept for the tests.
- **Y76.** After each poll the queue is looked at if something was written since the last look, or a wait is over (Y9). **New:** today every tick with Hold on copies the whole queue.
- **Y77.** `readRecords()` resolves only with a good answer. A failed read is asked again behind an accepted poll, with the backoff of Y20. Asked twice, it gives the same promise.

### Joining the page's records with the server's

- **Y78.** The browser's records are drawn first. Nothing waits for the server.
- **Y79.** The server's answers come as reply events. `done.applyReplies` applies each by its `rev`, so a reply to older words never closes newer ones.
- **Y80.** Records made at another address of the page come through `readRecords` and `store.adopt` (B2's S27 to S32): never a draft, never one held here, queued here or removed here. A read-only window adopts none.
- **Y81.** Every load polls from `seq` 0, so replies that came while the page was closed arrive. D14 keeps that true when something was queued.

### Reloading a rebuilt page (`reload/`)

- **Y82.** The page knows its version from the `lahe-drawn-from` tag. Without one, the first file time heard is the version, **unless that time is later than the moment this page was asked for: then the page is already behind and reloads. New (D1).** A version this tab has reloaded away from once does not start a second reload.
- **Y83.** Any other time heard later reloads. `null` says nothing. Several changes in 1.5 s are one reload.
- **Y84. Never in the middle of work.** `isBusy` is asked when the 1.5 s are over; busy, or an error in it, puts the reload off until a later poll finds the reviewer done.
- **Y85.** Then `onPageChanged` runs, 250 ms pass, and these are written for the next page, each on its own so that one failing costs only itself: the reading place, the blocks' words, the rail's state, the version left.
- **Y86.** Nothing typed depends on those four. Records and queue are in storage already.
- **Y87.** Each is used once, on the same address and review, and not after a back or forward. An address with a fragment keeps the browser's own scrolling.
- **Y88. The reader's place** is the words of the first visible leaf block and how far below the top it was. Found once on the new page, it goes back there. Found never or twice, the pixels are used.
- **Y89.** For the settling time the block is put back on the first frame, on `load`, when fonts are ready and at the end, if it moved more than 2 px. The page is hidden for at most 300 ms, never with reduced motion, and its own inline style comes back exactly. Any scroll, key, press, wheel or touch of the reader ends this.
- **Y90. A leaf block** is a block with words, no block with words inside it, not Lahe's, and not in a live region (`aria-live`, or role `status`, `alert`, `log`). One the size of a pixel is never marked.
- **Y91. What the agent changed** is each block whose words are not in the old page, counted with repeats, less blocks the old page was changing by itself (by place and by words) and short counters. No old page means no marks.
- **Y92.** A page with more than 4,000 such blocks, or over 1 MB of words, is not compared. **One with more than 12,000 block tags is not scanned past them (D3).**
- **Y93.** One reload scans the page once, not twice (**D3**).

### When the server restarts in the middle

The server listens before it is ready and makes requests wait, so a restart is a few refused connections, then late answers.

| In the middle of | What happens |
| --- | --- |
| a post | If the events were stored, the retry's ids come back as duplicates (Y17). If not, they are stored then |
| two batches | The same. Order holds |
| a claim at a start | Unanswered: Y41. The next beat claims. The tag of Y37 finds a grant that was lost |
| a beat | Unanswered: Y46. The server reads its table of holders back with the secret, so the next beat is known. If the table was lost, nobody holds the review and the beat is granted |
| a takeover | `no_answer`. The window stays as it is and the reviewer can press again |
| the goodbye | Lost. The next page of this tab has the secret. Another origin waits 30 s, or 390 s if the page had no focus: section 5, row 9 |
| `readRecords` | Asked again (Y77) |
| a poll | The next asks from the same `seq` |
| a pending reload | The file's time is asked again. One reload |
| ending a review | It answers that nothing was ended, or ended twice, which the server allows |
| Hold | Nothing. It is in browser storage |
| an older version stopping | Y51: the page takes the review back by itself |

### One request (`requests.ts`)

- **Y94.** A request never throws. Its answer is one of five kinds: `ok`, `refused` (a readable status), `failed` (cut off at once), `timed_out`, `left` (the page was going).
- **Y95.** A request is let finish. The limit is 30 s. After one of a kind runs out, the next of that kind gets 60 s, then 120 s; an answer sets it back to 30 s. The two a person waits for, a takeover and ending a review, stay at 30 s. **New (D22).** Today a server that needs 31 s for each answer never gets one word through: the page gives up at 30 and sends it again. Proved: five posts and four storings in 130 s, with the event still queued.
- **Y96.** A poll or post still waiting at 10 s is reported once and goes on waiting.
- **Y97.** Health is asked with no token and no header of ours, one at a time. It is the only request without them.

## 3. Callers

Found by a script over `src/`, `test/` and `scripts/`, then read. All reach the code through `window.LAHE.sync` or `src/layer/sync.js`.

| Caller | Call and arguments | Change |
| --- | --- | --- |
| `index.js` 377, 1943, 2154 | `blockCandidates(doc)`, `blockTextsIn(doc)`; `doc` is the page's | none |
| `index.js` 409 to 423 | `restoreViewportAfterReload(win, reviewId)`, `lastReloadRestore()` read for `byBlock`, `text`, `offset`; `steadyAfterReload(win, { text, offset, settleMs })` | none |
| `index.js` 751 | `createSync({ review, token, helperOrigin: config.helper \|\| undefined, store, onStatus, onAgentLiveness, onStampCarriable, onFailure, onRecovered, onLimit, onAcknowledged, onItemRefused, onRefused, onHeld, onReplies, isBusy, railState, onPageChanged })`. `store` is the whole review's | none |
| `index.js` 566 | `flushNow("blur")` | none |
| `index.js` 869 | `refusalFor(itemId)` | none |
| `index.js` 891 | `takeover()`, reads `ok`, `reason` | **D18**, below |
| `index.js` 944 | `flush({ force: true })` | none |
| `index.js` 1019 | `restoreRailAfterReload(win, reviewId)`, given to `applyRailState` | none |
| `index.js` 1255 | `endReview()`, reads `ok`, `reason`, `unsent`, `endedAt`, `outstandingKept` | none |
| `index.js` 1409, 1974, 2154 | `noteStableBlocks(texts)` | none |
| `index.js` 1461, 1482 | `closeItem(closed)`, `deleteItem(item)` | none |
| `index.js` 1514 | `recordItem(item, { immediate: "ready" })`, `{ withdrawnFromReady: true }` or `undefined` | none |
| `index.js` 1765 | `recordItem(item, { existing: true })` from replay | none |
| `index.js` 1792, 2130 | `isReadOnly()` | none |
| `index.js` 1943 to 1974, 2182 | `SNAPSHOT_MAX_BLOCKS`, `diffBlockTexts(before, texts)`, `isExcludedBlock(before, text, blockPath(el))`, `isVisuallyHidden(el)`, `takeBlockSnapshot(win, reviewId)`. `before` may be `null` and is only handed on | none: its lists become sets, which nobody else reads |
| `index.js` 2089, 2128, 2226, 2330 | `start()` read for `acquired`; `readRecords()` for `records`, `others`; `stampCarriable()`; `stop()` | none |
| `editing.js` 750, 800 | `deleteItem(item)`; `recordItem(item, post)`, where `post` holds `immediate`, `withdrawnFromReady`, both or is `undefined` | none |
| `editing.js` 5946 | `commitOnUnload()`, on `beforeunload` and on `pagehide` | **D12**: `sendBeforeLeaving()`. Sync's own listener says the goodbye on `pagehide` |
| `comments.js` | nothing itself; `index.js` hands it `onLeave` | none |
| `tab_done.js` 881, 1764, 1780 | `markReplySeen(item)`; `recordItem(item, { immediate: "ready" })`; `flush()` | none |
| `choices.ts` 327 | `recordItem(item, { press: true })` | none |
| `export.ts` 316 | `status().cspRefused` | none |
| `test/helpers/test.js` | `commitOnUnload()`, awaited | none |
| 42 browser specs | `status()` (`readOnly`, `counters`, `targetMtime`, `queued`, `agentLiveness`, `reloadChecks`, `stampCarriable`), `lockState()` (`acquired`, `checked`, `helperGranted`, `refusedBy`), `takeover`, `heartbeat`, `flush` (`sent`, `busy`, `oversize`), `recordItem`, `commitOnUnload`, `stop`, `markReplySeen`; on the module `stableBlocks`, `lastSteady`, `lastReloadRestore`, `blockCandidates`, the two marker keys, `STEADY_HIDE_MS`, `STEADY_FADE_MS` | none; the names stay |
| Three fixture boots, `scripts/measure_draft_write_cost.js`, `scripts/measure_idle_requests.js` | `createSync`, `start`, `stop`, `recordItem`, `flush`, `flushNow`, `status`, `repliesSeen`, `lockState` | none |

**The takeover in `index.js`.** `result.why === "no_answer"`: a read-only window shows the panel again with `tried: true` and the reason "Lahe did not answer, so this window is still read-only. Try again in a moment." A window that is not read-only shows nothing: today it raises the "open in another window" chip there, over a review that it holds.

**Names that go,** with no reader outside the old file and its unit tests: `STATE`, `BACKOFF_MS` and the two times on the returned object; `eventFor`, `claimMisses`, `drainOutbox`, `agentLiveness` on it; `isAway`, `RELOAD_REASON`, `RAIL_MARKER_VERSION` on the module; `decideFailureCode`, whose job is `judge`'s. `RELOAD_REASON` had one value; it stays in the stored shape only, and any other is refused.

**Arguments that surprised.** `flush` gets no argument, `undefined` or `{ force: true }` and nothing else from outside. `refusalFor` runs up to four times per card drawn. `onReplies` listeners read the store at once, so the answer's marks must be written before (Y73 keeps that).

## 4. Cost

Counted on today's code. The page is `large-review.html`: 10,092 elements, 2,800 leaf blocks. The queue counts come from the unit rig with 300 unsent comments. Milliseconds are single runs on a quiet Linux machine and only show the size.

| Operation | Now | What grows | New |
| --- | --- | --- | --- |
| A key: this file's part | 2 storage reads, 2 writes; 1,845 characters with an empty queue, **274,437 with 300 unsent** | the unsent queue | the same. The outbox is one stored list (`LAHE-outbox-is-one-list`) and the storage format is not this slice's |
| A click, a hover | nothing | | the same |
| A poll tick, nothing queued | 3 to 4 storage reads | nothing | 2: the count and Hold |
| A poll tick, 300 held | 6 storage reads, **a copy of all 300 events** | the queue | 2 and no copy (Y76) |
| A poll that brings `k` replies | `k`, then a refresh of both tabs by `index.js` | the tabs | the same here; B8 and B12 own the refresh |
| Lahe away for a minute, one comment waiting, focused | 60 polls, 69 health, **48 claims**, 8 posts | time | 60, up to 60, 6, 8 (Y46) |
| A retry with 300 unsent | the whole queue made into text again: 272,000 characters each | the queue | one batch |
| An answer that accepts 300 | the table of marks parsed 300 times, **1,752,971 characters** | **the square of the batch** | parsed once, written once (Y17) |
| A page change | nothing here | | the same |
| A rail refresh | `refusalFor`, a table read per card asked | cards asked | one read of the table per change, then memory |
| A commit of an edit: `blockTextsIn` | 48,720 attribute reads, 3,360 texts read, 14 to 16 ms | the page | 16,240 and 2,800, about 8 ms (below) |
| A reload | the same scan twice, then up to five times on the new page | the page, seven times | once, then up to five |
| A reload where every block moved | 99 ms in one task | **the square of the moved blocks** | sets, and one count of siblings per parent |

**The scan, tried.** Walking the blocks from the last to the first shows a container before its words are read: the last block accepted is inside it. So only leaf blocks' words are read, and live regions are found by one query instead of a climb from each block. A throwaway version gave the same blocks and the same words as today's on both fixture pages and on 400 random trees with live regions, hidden parts and empty blocks. The attribute reads that are left are all the check for Lahe's own elements.

**What still grows with the page:** one scan per commit and per reload. The commit's reading tells the reviewer's own change from the page's. Taking it for the edited block alone fails when replay replaces the block's element. It is one scan of about 8 ms, in the commit's task. Carried to B11 and B12 with the commit's other costs.

**New cases in `large_review.spec.js`:** with Hold on and 40 comments queued, ten poll ticks copy no event (part c). A commit reads each leaf block's words once and no container's (part a). Every case there stays as it is.

## 5. Every limit, and every false statement

### Limits, retries, polls

"Slow" is a processor load of 50 to 90 with nothing broken.

| Limit | What it does | On a slow machine | Verdict |
| --- | --- | --- | --- |
| 30 s per request | gives a request up | an answer that takes 31 s is thrown away and asked again, for ever (proved) | doubles to 60 and 120 s (D22) |
| 10 s, `OUTAGE_GRACE_MS` | before anything is said | also reached when only the page was frozen (proved: 40 s frozen, chip at once) | kept; Y56 for a late timer |
| 5 s, `SLOW_ANSWER_MS` | the last question's time | enough for a server that is back | kept |
| 5 s, `ADDRESS_CONFIRM_MS` | the server's "no" must stand | only the server's word counts, so slowness alone is harmless | kept |
| 2 s, twice, `LATE_TIMER_MS` | how late a timer may be | a real outage is told at most 10 s later | new (D20) |
| 250 ms to 30 s | the post's backoff | it backs off; nothing is dropped | kept |
| 750 ms, 10 s, 30 s; 3 s and 10 s | when drafts and presses go | late timers send later | kept |
| 1 s, 30 s | the poll, from the last answer | slower answers mean fewer polls | kept |
| 10 s, 300 s | the beat, from the last answer | see the next row | kept |
| 30 s, 390 s, in the server | a holder is taken for gone | the server counts its own stall against the page. Only bites when a second window asks | carried to SV5b (board row, part 2) |
| 3 refusals, 1.2 s apart | before read-only | counted in answers, not in time | kept; unanswered beats no longer count (D15) |
| 5 s, B2's lock wait | a reload whose old page is still there | past it the page opens read-only though it is alone | kept; Y49 gets it back in 10 s, not in 30 to 390 |
| 1.5 s, 250 ms | one rebuild, one reload; the notice | a slow build can give two reloads. Each is whole | kept |
| 300 ms, 120 ms, 2 s | hidden, fade, settling | a page still drawing after 2 s may move once | kept |
| 3 passes in `drain` | a loop that must not spin | a queue in many batches would need more | "until a post brings it no lower" (Y25) |
| 60,000 bytes | what a closing page may send | not time | new, below the browser's 65,536 (D24) |

### False statements when everything is up

"Proved" means made to appear by running today's code for this spec.

| # | What is said today | What triggers it | By slowness alone? | New |
| --- | --- | --- | --- | --- |
| 1 | "Lahe isn't answering" | any error status to a post: 500, 503, 413, 404 (**proved**, 32 polls answered meanwhile) | a full disk or a server fault; not load | "Lahe is running but could not save your last work..." (D5) |
| 2 | the same | the review was retired: 410 (**proved**) | no | "This review was retired..." (D6) |
| 3 | the same | the page was frozen or asleep and wakes (**proved**) | **yes** | nothing, unless it is true 5 s later (D20) |
| 4 | the same, or "The Lahe program is down" on the dot | this window lost the review to another (**proved**; B6 measured 22 s) | no | the refusal's own words. The status does not change (D17) |
| 5 | "Lahe won't accept work from this copy of the page" | a post cut off at once while health is up: a body over 8 MB, or a server fault answered with no CORS header (**proved** with a dropped post in an unfocused window; focused, **nothing at all is said**) | no | sizes are kept under (D8), and the words claim less (D11) |
| 6 | "Lahe doesn't know this page's address" | requests cut off while a server too old for `address_known` is up | no | never without the server's word (D10) |
| 7 | the same | a page at `<name>.lahe` for up to 5 min after a server start (read; SV3 found it) | **yes** | not here. The server must answer "cannot tell": SV7 |
| 8 | the same | a page of a retired review on a stable address: the server drops its origin (read) | no | not here: SV5b should say "retired" in health |
| 9 | "This review is open in another window" | a reload or new address whose old page's goodbye is late or lost: a full 64 KB (**proved**), a slow server, a restart | **yes** | D15, D24. Still possible for up to 390 s when the goodbye was truly lost and the address is new. The server decides that |
| 10 | the same | Review here pressed in a window that holds the review, with no answer (**proved** up to the answer; the chip read in `index.js`) | **yes** | nothing (D18) |
| 11 | the same | two beats unanswered, then one refusal (**proved**) | **yes** | three real refusals (D15) |
| 12 | the same | a reload whose lock came free after 5 s | **yes** | true until the old page is gone, then over within 10 s (D16). Read, not run |
| 13 | "The local helper is an older version than this page" | the old server was replaced since (**proved**, a minute later) | no | goes by itself (D19) |
| 14 | "This page's security settings block Lahe" | a policy that only reports (**proved**) | no | nothing (D4) |
| 15 | "Stored" | words queued and never taken: one the server rejects (**proved**), over 64 KB after a click on a mail link (**proved**), or a slow post | **yes**, up to 10 s, then the chip | at most 10 s (D21) |

Rows 1 to 4 and 13 are "the helper isn't available"; 6 to 8 are "this page isn't registered"; 9 to 12 are "open in another window". Rows 7, 8 and the rest of 9 stay until the server slices.

### Wording that changes, for the owner

| Where | Today | New |
| --- | --- | --- |
| `SYNC_UNAUTHORIZED` | Lahe won't accept work from this copy of the page. Your work is kept in this browser, so reload the page to try again. | Lahe is turning this page's work away. Your work is kept in this browser, so reload the page to try again. |
| new, `SYNC_NOT_STORED` | (said "Lahe isn't answering...") | Lahe is running but could not save your last work. It is kept in this browser and will be sent again. |
| its remedy | | If this stays up, ask your agent to look at Lahe's log. |
| `PROTO_REVIEW_RETIRED`, now on the rail | (said "Lahe isn't answering...") | This review was retired, so it takes no more comments. (today's row, unchanged) |
| the panel, a takeover with no answer | the helper could not be reached | Lahe did not answer, so this window is still read-only. Try again in a moment. |

## 6. Security

The rules are D11 and D12 of the original architecture: the server checks every request, the page proves itself with its review's token, and text from a page is data. Nothing here is weakened, reordered or merged. **Three changes touch it and are the owner's: D9, D12 and D16.**

**Where the token goes.** Into the `x-lahe-token` header of a request to the address in the script tag, and nowhere else. Never into an address, a body, storage, a chip, a copied message, a log line or a thrown error. Health is asked without it.

**The window's secret** goes into the body of a claim or a goodbye, and into this tab's `sessionStorage`. The page's tag (Y37) stays in memory.

**Which address is spoken to.** The script tag's `data-lahe-helper`, else `127.0.0.1:7817`. Nothing an answer says changes it.

**What an answer may do to the page.** Reload the same address. Put text on the rail, which draws it as text. Give records to `store.adopt`, which checks each one. It never gives an address to go to, markup to insert or code to run. Every answer is `unknown` until its parser has read it. Ids from an answer are keys of a `Map`, never of an object.

**What page text goes out.** The record: the reviewer's words, the passage they are about and the text around it, the page's path and title. Not the page. The query and fragment of the address are left out of polls and records. The full address goes only into a message behind Details, which a person copies.

**How to show that a test can fail:** make the change in the new module, run the test, see it fail, put it back. Hand back the table.

| Check | Protects | Test | The change that must fail it |
| --- | --- | --- | --- |
| The token is only in its header | the review | `requests.test.ts` **new**: every route, with a known token; search every address, body and message | put it in the query |
| Health has no token and none of our headers | the token, at a port something else holds | `requests.test.ts` **new** | add the headers |
| Every other request has the client header, and JSON when it changes something | the server's checks | `requests.test.ts` **new**; `end_review` 247 (moves) | leave one out |
| Only the script tag's address is asked | the token | `requests.test.ts` **new**: an answer that names another address changes nothing | read an address from an answer |
| A redirect is not followed. **New (D9)** | the token: proved in Chromium, which sends our header on to the address it is redirected to, and with `error` sends nothing | `requests.test.ts` **new**: `redirect` is `"error"` on each; `page_messages.spec.js` **new** case: a server that redirects to a second port, which hears nothing | drop the option |
| The closing post is `fetch` with keepalive, never `sendBeacon` | the header check | a lint rule, `no-restricted-properties` on `sendBeacon`, for both browser projects, with a fixture in `strictness_gate`. Tried: it refuses the call and the destructured name | use it in a file |
| The secret goes only with a start and a beat, and after the lock is held | two live windows: a duplicated tab has a copy of the secret | `window-hold.test.ts` **new**; `duplicate_tab.spec.js` | send it while the lock is refused |
| A read-only window mints and adopts nothing | the holder's words | `window-hold`, `item-events` tests; `sync_client` 312 (moves) | drop the check |
| An older answer never replaces a newer secret | the review | `window-hold.test.ts` **new**, two claims answered in turn | drop the number |
| A goodbye needs the secret, and none is sent without it | another window's review | `window-hold.test.ts` **new** | send it with none |
| Marks and snapshots are used on the same address and review only | one page's words shown on another | `viewport_reload` 112, `rail_reload_state` 77, `block_changes` 113 (move) | compare the review alone |
| An answer is checked before use | the page | parser tests **new**: wrong types, arrays, `__proto__` as an id, a `reason` with markup | return the body as it is |
| No token in Details | the token | `connection-words.test.ts` **new**, every code | add it |

**D12** keeps the review with a page that is still open. The goodbye still needs the secret. **D16** sends the kept secret from a read-only window only once the browser has given it the lock, so no other tab of the profile can hold the review. Recommend yes to all three.

Read, and not changed: any script on the reviewed page can read the token. That is the risk D11 of the architecture accepts.


## 7. Module design

### Rules every module follows

- `Date.now()` and the global timers, so the tests' mocked clock works. One timer per purpose; each module's `stop()` clears its own.
- An answer is `unknown` until parsed. Stored values are `unknown` until parsed.
- Every option is a function or a value. No module reaches for another's state.
- A callback into `index.js` that throws never breaks a post, a poll or a beat.

The signatures below were compiled together under the repo's strict settings, with a file that makes every call of section 3 with its real arguments, against `Rail` and `Store`. A wrong reason given to `flushNow` was refused. No body was written, except the scan's trial.

| String or flag today | Becomes |
| --- | --- |
| `{ ok, status, error, timedOut }` | `Answer`, five kinds |
| `urgent`, `force`, `unload` | `Reason` |
| nine flags on a flush's result | `FlushOutcome`; `busy` and `oversize` stay beside it for two specs |
| `granted`, `refused`, `deposed` | `ClaimAnswer` |
| six variables about the window | `HoldState` |
| `{ ok, reason }` of a takeover | `TakeoverAnswer` |
| a code chosen by `if`s | `ConnectionCode`, and an exhaustive `switch` in `connection-words.ts` |

### B9a

#### `reload/tab-memory.ts`

```ts
export interface TabWindow {
  readonly sessionStorage?: unknown;
  readonly location?: { readonly href: string; readonly pathname: string; readonly hash: string } | undefined;
  readonly performance?: { getEntriesByType(type: string): readonly unknown[] } | undefined;
}
export interface TabMemory<T> {
  readonly key: string;
  save(win: TabWindow, review: string, value: T): boolean;
  take(win: TabWindow, review: string): T | null;
  forget(win: TabWindow): void;
}
export function createTabMemory<T extends object>(spec: {
  readonly key: string;
  readonly version: number;
  readonly parse: (stored: Readonly<Record<string, unknown>>) => T | null;
}): TabMemory<T>;
export function isBackForward(win: TabWindow): boolean;
```

Holds the four rules of Y87 once: same version, same address, same review, not after back or forward; read once; a storage that refuses costs only the marker. `reading-place`, `changed-blocks` and `rail-marker` each make one. The stored shapes and keys stay, so a page on the old bundle can hand over to one on the new.

#### `reload/block-scan.ts`

```ts
export const MAX_BLOCKS_SCANNED = 4000;
export const MAX_TAGS_SCANNED = 12000;
export interface PageBlock {
  readonly el: Element;
  readonly text: string;
}
export function blockCandidates(doc: Document | null | undefined): PageBlock[];
export function blockTextsIn(doc: Document | null | undefined): string[];
export function isInsideMirror(el: Element): boolean;
export function isVisuallyHidden(el: Element): boolean;
export function createPathReader(): (el: Element) => string;
export function blockPath(el: Element): string;
```

`blockCandidates` walks from the last block to the first (section 4). `createPathReader` remembers the counts of siblings per parent for one reload; `blockPath` is one use of it, for `index.js`.

#### `reload/changed-blocks.ts`

```ts
import type { PageBlock } from "./block-scan.ts";
import type { TabWindow } from "./tab-memory.ts";
export const BLOCK_SNAPSHOT_KEY = "lahe.blocks.v1";
export const SNAPSHOT_MAX_BLOCKS = 4000;
export const SNAPSHOT_MAX_BYTES = 1048576;
export const COUNTER_TEXT_MAX = 12;
export interface BlockSnapshot {
  readonly texts: readonly string[];
  readonly excludedPaths: ReadonlySet<string>;
  readonly excludedTexts: ReadonlySet<string>;
}
export interface SelfChanging {
  readonly indexes: readonly number[];
  readonly texts: readonly string[];
}
export function noteStableBlocks(texts: readonly string[] | null): readonly string[] | null;
export function stableBlocks(): readonly string[] | null;
export function selfChangingBlocks(before: readonly string[] | null, now: readonly string[]): SelfChanging;
export function saveBlockSnapshot(win: TabWindow, review: string, blocks: readonly PageBlock[]): boolean;
export function takeBlockSnapshot(win: TabWindow, review: string): BlockSnapshot | null;
export function diffBlockTexts(before: BlockSnapshot | null, after: readonly string[]): number[];
export function isExcludedBlock(before: BlockSnapshot | null, text: string, path: string): boolean;
export function looksLikeACounter(text: string): boolean;
```

The stable reading is module state, as today: `index.js` sets it and the reloader reads it. The stored shape keeps `reason: "target_mtime"`, so either bundle can read the other's.

#### `reload/reading-place.ts`

```ts
import type { PageBlock } from "./block-scan.ts";
export const VIEWPORT_MARKER_KEY = "lahe.viewport.v1";
export const VIEWPORT_MARKER_VERSION = 1;
export interface ReadingPlace {
  readonly x: number;
  readonly y: number;
  readonly block: { readonly text: string; readonly offset: number } | null;
}
export type Landing =
  | { readonly byBlock: true; readonly text: string; readonly offset: number }
  | { readonly byBlock: false; readonly text: null; readonly offset: null };
export function saveViewportForReload(win: Window, review: string, blocks?: readonly PageBlock[]): boolean;
export function restoreViewportAfterReload(win: Window, review: string): boolean;
export function lastReloadRestore(): Landing | null;
export function topBlockAnchor(win: Window, blocks: readonly PageBlock[]): ReadingPlace["block"];
export function findUniqueBlock(blocks: readonly PageBlock[], text: string): Element | null;
export function giveScrollingBack(win: Window): void;
```

#### `reload/steady-page.ts`

```ts
export const STEADY_HIDE_MS = 300;
export const STEADY_FADE_MS = 120;
export const STEADY_DRIFT_PX = 2;
export const STEADY_SETTLE_MS = 2000;
export interface SteadyState {
  readonly corrections: number;
  readonly revealed: boolean;
  readonly stopped: boolean;
  readonly hidden: boolean;
  readonly reduced: boolean;
}
export interface SteadyPage {
  correct(): boolean;
  reveal(): boolean;
  stop(): boolean;
  state(): SteadyState;
}
export function steadyAfterReload(
  win: Window,
  place: { readonly text: string; readonly offset: number; readonly settleMs?: number | undefined }
): SteadyPage;
export function lastSteady(): SteadyPage | null;
```

The one inline style this writes is on the root element, outside a write epoch on purpose (section 8, docs).

#### `reload/rail-marker.ts`

```ts
import type { RailState } from "../../rail/rail-types.ts";
import type { TabWindow } from "./tab-memory.ts";
export const RAIL_MARKER_KEY = "lahe.rail.v1";
export const RAIL_MARKER_VERSION = 1;
export function saveRailForReload(win: TabWindow, review: string, state: RailState): boolean;
export function restoreRailAfterReload(win: TabWindow, review: string): RailState | null;
```

#### `reload/page-version.ts`

```ts
import type { TabWindow } from "./tab-memory.ts";
export interface VersionPage extends TabWindow {
  readonly document?: { querySelector(selector: string): { getAttribute(name: string): string | null } | null } | undefined;
}
export type VersionSeen = "same" | "first" | "newer";
export interface PageVersion {
  current(): string | null;
  see(fileTime: unknown): VersionSeen;
  leaving(): void;
}
export function createPageVersion(win: VersionPage | null): PageVersion;
```

#### `reload/page-reloader.ts`

```ts
import type { RailState } from "../../rail/rail-types.ts";
export const RELOAD_DEBOUNCE_MS = 1500;
export const RELOAD_NOTICE_MS = 250;
export interface ReloaderOptions {
  readonly review: string;
  readonly window: Window | null;
  readonly isBusy: () => boolean;
  readonly onPageChanged: () => void;
  readonly railState: (() => RailState) | null;
  readonly debounceMs?: number | undefined;
  readonly noticeMs?: number | undefined;
}
export interface ReloaderReport {
  readonly targetMtime: string | null;
  readonly reloadPending: boolean;
  readonly reloadsFired: number;
  readonly reloadChecks: number;
}
export interface PageReloader {
  noteTargetMtime(value: unknown): boolean;
  report(): ReloaderReport;
  stop(): void;
}
export function createPageReloader(options: ReloaderOptions): PageReloader;
```

It scans once and hands the blocks to `saveViewportForReload` and `saveBlockSnapshot`.

### B9b

#### `sync/attention.ts`

```ts
export const ATTENTION = { FOCUSED: "focused", VISIBLE: "visible", HIDDEN: "hidden" } as const;
export type Attention = (typeof ATTENTION)[keyof typeof ATTENTION];
export const POLL_INTERVAL_MS = 1000;
export const VISIBLE_POLL_INTERVAL_MS = 30000;
export const RETURN_EVENTS = ["keydown", "pointerdown", "pointermove"] as const;
export interface AttentionDocument {
  readonly hidden?: boolean;
  hasFocus?(): boolean;
  addEventListener(type: string, run: (event: Event) => void, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, run: (event: Event) => void, options?: boolean | AddEventListenerOptions): void;
}
export interface AttentionWindow {
  addEventListener(type: string, run: (event: Event) => void): void;
  removeEventListener(type: string, run: (event: Event) => void): void;
}
export interface AttentionWatch {
  now(): Attention;
  start(): void;
  stop(): void;
}
export function attentionOf(doc: Pick<AttentionDocument, "hidden" | "hasFocus"> | null): Attention;
export function pollIntervalFor(attention: Attention): number | null;
export function createAttentionWatch(options: {
  readonly document: AttentionDocument | null;
  readonly window: AttentionWindow | null;
  readonly onHide: () => void;
  readonly onPersonActed: () => void;
  readonly onChange: (next: Attention, was: Attention) => void;
}): AttentionWatch;
```

#### `sync/requests.ts`

```ts
import type { ReviewRouteName } from "../../../../contract/routes.ts";
export const REQUEST_TIMEOUT_MS = 30000;
export const REQUEST_TIMEOUT_MAX_MS = 120000;
export const OUTAGE_GRACE_MS = 10000;
export type LayerRoute = Extract<
  ReviewRouteName,
  "events.append" | "replies.poll" | "records.read" | "window.claim" | "window.release" | "review.end"
>;
export type Answer =
  | { readonly kind: "ok"; readonly status: number; readonly body: unknown }
  | { readonly kind: "refused"; readonly status: number; readonly body: unknown }
  | { readonly kind: "failed"; readonly reason: string }
  | { readonly kind: "timed_out"; readonly waitedMs: number }
  | { readonly kind: "left" };
export interface Ask {
  readonly query?: Readonly<Record<string, string | number>>;
  readonly body?: string;
  readonly keepalive?: boolean;
  readonly onStillWaiting?: (sentAt: number) => void;
  readonly personWaits?: boolean;
}
export interface HealthAnswer {
  readonly answered: boolean;
  readonly addressKnown: boolean | null;
  readonly olderThanPage: number | null;
}
export type FetchPort = (url: string, init: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;
export interface Requests {
  send(route: LayerRoute, ask?: Ask): Promise<Answer>;
  askHealth(): Promise<HealthAnswer>;
  oldestWaiting(): number | null;
  keepaliveInFlight(): number;
  timeouts(): number;
  stop(): void;
}
export function createRequests(options: {
  readonly review: string;
  readonly token: string;
  readonly helperOrigin: string;
  readonly fetch: FetchPort | null;
  readonly isLeaving: () => boolean;
}): Requests;
export function saidBy(answer: Answer): string | null;
```

`send` is the only place that builds an address or a header. The route's method and whether it changes something come from the contract's `route()`.

#### `sync/item-events.ts`

```ts
import type { WireEvent } from "../../../../contract/events.ts";
import type { Item } from "../../../../contract/record.ts";
import type { Store } from "../../storage/store.ts";
export interface ItemEvents {
  written(item: Item, existing: boolean): WireEvent;
  deleted(item: Item): WireEvent | null;
  closed(item: Item): WireEvent | null;
  replySeen(item: Item): WireEvent | null;
}
export function createItemEvents(
  review: string,
  store: Pick<Store, "acknowledgedRev" | "pendingEvents">
): ItemEvents;
```

#### `sync/refusals.ts`

```ts
import type { Failure } from "../../../../contract/failures.ts";
import type { QueuedEvent } from "../../storage/outbox.ts";
import type { Store } from "../../storage/store.ts";
export interface PostAnswer {
  readonly accepted: readonly string[];
  readonly rejected: readonly { readonly event_id: string; readonly code: string | null; readonly reason: string | null }[];
}
export interface Refusals {
  settle(sent: readonly QueuedEvent[], answer: PostAnswer): readonly string[];
  tooBig(event: QueuedEvent): void;
  refusalFor(itemId: string): Failure | null;
}
export function parsePostAnswer(body: unknown): PostAnswer;
export function createRefusals(options: {
  readonly review: string;
  readonly store: Pick<Store, "markRefused" | "clearRefused" | "refusedFor">;
  readonly onFailure: (failure: Failure) => void;
  readonly onItemRefused: (itemId: string, failure: Failure) => void;
}): Refusals;
```

`settle` gives the ids that leave the queue because they were refused.

#### `sync/claim-answer.ts`

```ts
import type { Answer } from "./requests.ts";
export interface Beats {
  readonly beatMs: number | null;
  readonly quietBeatMs: number | null;
}
export type ClaimAnswer =
  | ({ readonly kind: "granted"; readonly secret: string | null; readonly tookOver: boolean } & Beats)
  | ({ readonly kind: "refused"; readonly deposed: boolean; readonly reason: string } & Beats)
  | { readonly kind: "no_answer" };
export function parseClaimAnswer(answer: Answer): ClaimAnswer;
```

#### `sync/connection-words.ts`

```ts
import type { FailureCode } from "../../../../contract/failures.ts";
export type ConnectionCode = Extract<
  FailureCode,
  "HELPER_UNREACHABLE" | "CSP_REFUSED" | "SYNC_UNAUTHORIZED" | "SYNC_ORIGIN_NOT_ALLOWED" | "SYNC_NOT_STORED" | "PROTO_REVIEW_RETIRED"
>;
export interface PageFacts {
  readonly review: string;
  readonly href: string;
  readonly origin: string;
  readonly helperOrigin: string;
}
export function connectionDetail(code: ConnectionCode, page: PageFacts, said: string | null): string;
```

### B9c

#### `sync/post-plan.ts`

```ts
import type { Item } from "../../../../contract/record.ts";
import type { QueuedEvent } from "../../storage/outbox.ts";
export const POST_MAX_BYTES = 1048576;
export const POST_MAX_EVENTS = 200;
export const EVENT_MAX_BYTES = 8000000;
export const UNLOAD_MAX_BYTES = 60000;
export type Reason = "ordinary" | "leaving_box" | "everything" | "page_leaving";
export interface PlanFacts {
  readonly now: number;
  readonly reason: Reason;
  readonly held: boolean;
  readonly inFlight: ReadonlySet<string>;
  readonly unloadBytesLeft: number;
}
export type PostPlan =
  | {
      readonly kind: "post";
      readonly events: readonly QueuedEvent[];
      readonly body: string;
      readonly more: boolean;
      readonly dueSince: number;
    }
  | { readonly kind: "never_fits"; readonly event: QueuedEvent }
  | { readonly kind: "wait"; readonly until: number }
  | { readonly kind: "too_big_to_leave" }
  | { readonly kind: "held" }
  | { readonly kind: "nothing" };
export interface PostPlanner {
  noteWrite(item: Item, how: { readonly press: boolean; readonly withdrawn: boolean }): void;
  dueInMs(item: Item, now: number): number;
  plan(queue: readonly QueuedEvent[], facts: PlanFacts): PostPlan;
  sent(events: readonly QueuedEvent[], now: number): () => void;
}
export function createPostPlanner(review: string): PostPlanner;
```

`plan` is pure but for what `noteWrite` and `sent` told it. `sent` gives back the way to undo itself, for a post that failed (Y20).

#### `sync/poster.ts`

```ts
import type { ImmediateFlushReason } from "../../../../contract/flush.ts";
import type { Failure } from "../../../../contract/failures.ts";
import type { Store } from "../../storage/store.ts";
import type { PostPlanner, Reason } from "./post-plan.ts";
import type { Refusals } from "./refusals.ts";
import type { Answer, Requests } from "./requests.ts";
export const BACKOFF_MS = [250, 500, 1000, 2000, 5000, 10000, 30000] as const;
export type FlushOutcome =
  | "posted" | "nothing" | "busy" | "blocked" | "held" | "waiting" | "retrying" | "oversize" | "failed" | "timed_out" | "left" | "retired";
export interface FlushResult {
  readonly outcome: FlushOutcome;
  readonly sent: number;
  readonly remaining: number;
  readonly busy?: true;
  readonly oversize?: true;
}
export interface PosterCounters {
  readonly posts: number;
  readonly postsFailed: number;
  readonly acknowledged: number;
}
export interface Poster {
  flush(reason?: Reason): Promise<FlushResult>;
  flushNow(reason: ImmediateFlushReason): Promise<FlushResult>;
  schedule(delayMs: number, reason?: Reason): void;
  drain(): Promise<FlushResult>;
  pollAnswered(): void;
  reachableAgain(): void;
  noteWrite(): void;
  untakenSince(): number | null;
  counters(): PosterCounters;
  state(): "idle" | "in_flight" | "retrying" | "refused";
  stop(): void;
}
export function createPoster(options: {
  readonly review: string;
  readonly store: Pick<Store, "pendingEvents" | "pendingCount" | "acknowledge" | "markAcknowledged" | "isHeld">;
  readonly planner: PostPlanner;
  readonly refusals: Refusals;
  readonly requests: Requests;
  readonly isBlocked: () => boolean;
  readonly isLeaving: () => boolean;
  readonly onAccepted: (count: number) => void;
  readonly onAnswer: (answer: Answer, sentAt: number) => void;
  readonly onStillWaiting: (sentAt: number) => void;
  readonly onQueueChanged: () => void;
  readonly onFailure: (failure: Failure) => void;
}): Poster;
```

#### `sync/connection-judge.ts`

```ts
import type { ConnectionCode } from "./connection-words.ts";
import type { HealthAnswer } from "./requests.ts";
export const ADDRESS_CONFIRM_MS = 5000;
export const SLOW_ANSWER_MS = 5000;
export const LATE_TIMER_MS = 2000;
export interface Gap {
  readonly since: number;
  readonly last: "failed" | "unanswered" | "refused";
  readonly healthWasUp: boolean;
  readonly unknownSince: number | null;
}
export interface JudgeFacts {
  readonly now: number;
  readonly gap: Gap;
  readonly health: HealthAnswer;
  readonly postsStuck: boolean;
  readonly lastAcceptedAt: number;
}
export interface Judgement {
  readonly gap: Gap;
  readonly raise: ConnectionCode | null;
}
export function judge(facts: JudgeFacts): Judgement;
export function codeForStatus(status: number): ConnectionCode;
```

`judge` is a pure function, so section 5's table is a table test.

#### `sync/connection.ts`

```ts
import type { Failure } from "../../../../contract/failures.ts";
import type { ConnectionCode, PageFacts } from "./connection-words.ts";
import type { Answer, Requests } from "./requests.ts";
export interface Connection {
  accepted(): void;
  answered(answer: Answer, sentAt: number, from: "poll" | "post"): void;
  stillWaiting(sentAt: number): void;
  hidden(): void;
  shownAgain(): void;
  blockedByPolicy(): void;
  isBlocked(): boolean;
  isRetired(): boolean;
  standing(): ConnectionCode | null;
  heard(): boolean;
  stop(): void;
}
export function createConnection(options: {
  readonly page: () => PageFacts;
  readonly requests: Requests;
  readonly untakenSince: () => number | null;
  readonly isWatched: () => boolean;
  readonly isLeaving: () => boolean;
  readonly askAgain: () => void;
  readonly onRaise: (failure: Failure) => void;
  readonly onClear: (code: ConnectionCode) => void;
  readonly onBack: () => void;
  readonly onChange: () => void;
}): Connection;
export interface PolicyEvent {
  readonly disposition?: string;
  readonly effectiveDirective?: string;
  readonly violatedDirective?: string;
  readonly blockedURI?: string;
}
export function blocksLahe(event: PolicyEvent, helperOrigin: string): boolean;
```

#### `sync/storage-status.ts`

```ts
import type { StorageStatus } from "../../rail/rail-names.ts";
export const STORED_GRACE_MS = 10000;
export interface StorageFacts {
  readonly now: number;
  readonly shown: StorageStatus | null;
  readonly connectionFailed: boolean;
  readonly heard: boolean;
  readonly queued: number;
  readonly untakenSince: number | null;
}
export function storageStatus(facts: StorageFacts): StorageStatus;
export interface StatusLine {
  refresh(): void;
  now(): StorageStatus | null;
  stop(): void;
}
export function createStatusLine(options: {
  readonly facts: () => Omit<StorageFacts, "now" | "shown">;
  readonly onStatus: (status: StorageStatus) => void;
}): StatusLine;
```

#### `sync/reply-poll.ts`

```ts
import type { LoggedEvent } from "../../../../contract/events.ts";
import type { Attention } from "./attention.ts";
import type { Answer, Requests } from "./requests.ts";
export interface PollBody {
  readonly events: readonly LoggedEvent[];
  readonly seq: number | null;
  readonly targetMtime: unknown;
  readonly stampCarriable: boolean | null;
  readonly liveness: Readonly<Record<string, unknown>> | null;
}
export function parsePollBody(body: unknown): PollBody;
export interface ReplyPoll {
  start(): void;
  now(): Promise<unknown>;
  soon(): void;
  pace(attention: Attention): void;
  noteAgentLiveness(value: unknown): boolean;
  agentLiveness(): Readonly<Record<string, unknown>> | null;
  stampCarriable(): boolean | null;
  cursor(): number;
  polls(): number;
  repliesSeen(): readonly LoggedEvent[];
  isPolling(): boolean;
  stop(): void;
}
export function createReplyPoll(options: {
  readonly review: string;
  readonly pagePath: () => string | null;
  readonly requests: Requests;
  readonly attention: () => Attention;
  readonly onAnswer: (answer: Answer, sentAt: number) => void;
  readonly onStillWaiting: (sentAt: number) => void;
  readonly onFileTime: (value: unknown) => void;
  readonly onReplies: (events: readonly LoggedEvent[]) => void;
  readonly onAgentLiveness: (value: Readonly<Record<string, unknown>>) => void;
  readonly onStampCarriable: (value: boolean) => void;
  readonly after: () => void;
}): ReplyPoll;
```

#### `sync/held-records.ts`

```ts
import type { Requests } from "./requests.ts";
export interface HeldRecords {
  readonly records: readonly unknown[];
  readonly others: readonly unknown[];
}
export interface RecordsReader {
  read(): Promise<HeldRecords>;
  askIfDue(): void;
  reads(): number;
}
export function createRecordsReader(options: {
  readonly review: string;
  readonly pagePath: () => string | null;
  readonly requests: Requests;
}): RecordsReader;
```

#### `sync/window-hold.ts`

```ts
import type { Failure } from "../../../../contract/failures.ts";
import type { Store } from "../../storage/store.ts";
import type { Attention } from "./attention.ts";
import type { Answer, Requests } from "./requests.ts";
export const REFUSALS_BEFORE_READ_ONLY = 3;
export const CLAIM_RETRY_MS = 1200;
export const HEARTBEAT_MS = 10000;
export type RefusedBy = "lock" | "helper" | "contract";
export type HoldState =
  | { readonly kind: "asking" }
  | { readonly kind: "holding"; readonly confirmed: boolean }
  | { readonly kind: "read_only"; readonly by: RefusedBy; readonly reason: string };
export type TakeoverAnswer =
  | { readonly ok: true }
  | { readonly ok: false; readonly why: "refused" | "no_answer" | "older_server"; readonly reason: string };
export interface LockState {
  readonly checked: boolean;
  readonly acquired: boolean | null;
  readonly refusedBy: RefusedBy | null;
  readonly reason: string | null;
  readonly unchecked: boolean;
  readonly helperGranted?: boolean;
}
export interface WindowHold {
  start(): Promise<LockState>;
  takeover(): Promise<TakeoverAnswer>;
  beat(): Promise<unknown>;
  attention(next: Attention): void;
  serverIsBack(): void;
  goodbye(): Promise<unknown> | null;
  resume(): Promise<LockState>;
  state(): HoldState;
  isReadOnly(): boolean;
  lockState(): LockState;
  refusals(): number;
  nextBeatMs(): number | null;
  toldQuiet(): boolean;
  stop(): void;
}
export function createWindowHold(options: {
  readonly review: string;
  readonly store: Pick<Store, "windowId" | "claimWindow" | "releaseWindow" | "sessionSecretFor" | "rememberSessionSecret">;
  readonly requests: Requests;
  readonly attention: () => Attention;
  readonly onAnswer: (answer: Answer) => void;
  readonly onRefused: (info: { readonly reason: string; readonly refusedBy: RefusedBy }) => void;
  readonly onHeld: () => void;
  readonly onFailure: (failure: Failure) => void;
  readonly onRecovered: (code: "SECOND_WINDOW_REFUSED" | "HELPER_CONTRACT_OLDER") => void;
  readonly onLimit: (text: string | null) => void;
}): WindowHold;
```

`HoldState` replaces six variables: `readOnly`, `lock.acquired`, `lock.refusedBy`, `lock.helperGranted`, `contractRefused`, `claimMisses`. `lockState()` is drawn from it for the specs.

#### `sync/page-leaving.ts`

```ts
export interface LeavingWindow {
  addEventListener(type: string, run: (event: Event) => void): void;
  removeEventListener(type: string, run: (event: Event) => void): void;
}
export interface PageLeaving {
  isLeaving(): boolean;
  personActed(): void;
  start(): void;
  stop(): void;
}
export function createPageLeaving(options: {
  readonly window: LeavingWindow | null;
  readonly onMayLeave: () => void;
  readonly onLeave: () => void;
  readonly onStayed: () => void;
  readonly onRestored: () => void;
}): PageLeaving;
```

#### `sync/sync.ts`

```ts
import type { Failure, FailureName } from "../../../../contract/failures.ts";
import type { LoggedEvent, WireEvent } from "../../../../contract/events.ts";
import type { ImmediateFlushReason } from "../../../../contract/flush.ts";
import type { Item } from "../../../../contract/record.ts";
import type { StorageStatus } from "../../rail/rail-names.ts";
import type { RailState } from "../../rail/rail-types.ts";
import type { Store } from "../../storage/store.ts";
import type { ReloaderReport } from "../reload/page-reloader.ts";
import type { Attention } from "./attention.ts";
import type { HeldRecords } from "./held-records.ts";
import type { FlushResult, PosterCounters } from "./poster.ts";
import type { FetchPort } from "./requests.ts";
import type { LockState, RefusedBy, TakeoverAnswer } from "./window-hold.ts";
export type SyncStore = Pick<
  Store,
  | "windowId" | "pendingEvents" | "pendingCount" | "queueEvent" | "acknowledge" | "markAcknowledged" | "acknowledgedRev"
  | "markRefused" | "clearRefused" | "refusedFor" | "isHeld" | "claimWindow" | "releaseWindow" | "sessionSecretFor" | "rememberSessionSecret"
>;
export interface SyncOptions {
  readonly review: string;
  readonly token?: string | undefined;
  readonly helperOrigin?: string | undefined;
  readonly store: SyncStore;
  readonly document?: Document | null | undefined;
  readonly window?: Window | null | undefined;
  readonly fetch?: FetchPort | null | undefined;
  readonly onStatus?: ((status: StorageStatus) => void) | undefined;
  readonly onAgentLiveness?: ((answer: Readonly<Record<string, unknown>>) => void) | undefined;
  readonly onStampCarriable?: ((carriable: boolean) => void) | undefined;
  readonly onFailure?: ((failure: Failure) => void) | undefined;
  readonly onRecovered?: ((code: FailureName) => void) | undefined;
  readonly onReplies?: ((events: readonly LoggedEvent[]) => void) | undefined;
  readonly onAcknowledged?: ((count: number) => void) | undefined;
  readonly onItemRefused?: ((itemId: string, failure: Failure) => void) | undefined;
  readonly onLimit?: ((text: string | null) => void) | undefined;
  readonly onRefused?: ((info: { readonly reason: string; readonly refusedBy: RefusedBy }) => void) | undefined;
  readonly onHeld?: (() => void) | undefined;
  readonly isBusy?: (() => boolean) | undefined;
  readonly onPageChanged?: (() => void) | undefined;
  readonly railState?: (() => RailState) | undefined;
  readonly reloadDebounceMs?: number | undefined;
  readonly reloadNoticeMs?: number | undefined;
}
export interface RecordOptions {
  readonly immediate?: ImmediateFlushReason;
  readonly existing?: boolean;
  readonly withdrawnFromReady?: boolean;
  readonly press?: boolean;
}
export type EndResult =
  | { readonly ok: true; readonly endedAt: string | null; readonly outstandingKept: number | null; readonly unsent: number; readonly reason: null }
  | { readonly ok: false; readonly endedAt: null; readonly outstandingKept: null; readonly unsent: number; readonly reason: string };
export interface SyncReport extends ReloaderReport {
  readonly state: "idle" | "in_flight" | "retrying" | "refused";
  readonly status: StorageStatus | null;
  readonly queued: number;
  readonly cursor: number;
  readonly stampCarriable: boolean | null;
  readonly agentLiveness: Readonly<Record<string, unknown>> | null;
  readonly readOnly: boolean;
  readonly attention: Attention;
  readonly polling: boolean;
  readonly heartbeatInMs: number | null;
  readonly toldQuiet: boolean;
  readonly cspRefused: boolean;
  readonly lastFailure: FailureName | null;
  readonly counters: PosterCounters & { readonly polls: number; readonly timeouts: number; readonly recordsRead: number };
}
export interface Sync {
  start(): Promise<LockState>;
  stop(): boolean;
  recordItem(item: Item, options?: RecordOptions): WireEvent | null;
  deleteItem(item: Item): WireEvent | null;
  closeItem(item: Item): WireEvent | null;
  markReplySeen(item: Item): WireEvent | null;
  refusalFor(itemId: string): Failure | null;
  flush(options?: { readonly force?: boolean }): Promise<FlushResult>;
  flushNow(reason: ImmediateFlushReason): Promise<FlushResult>;
  sendBeforeLeaving(): Promise<FlushResult>;
  commitOnUnload(): Promise<FlushResult>;
  takeover(): Promise<TakeoverAnswer>;
  endReview(): Promise<EndResult>;
  readRecords(): Promise<HeldRecords>;
  isReadOnly(): boolean;
  stampCarriable(): boolean | null;
  noteTargetMtime(value: unknown): boolean;
  noteAgentLiveness(value: unknown): boolean;
  repliesSeen(): readonly LoggedEvent[];
  heartbeat(): Promise<unknown>;
  poll(): Promise<unknown>;
  lockState(): LockState;
  status(): SyncReport;
}
export function createSync(options: SyncOptions): Sync;
```

Only wiring, `endReview`, `readRecords` and `status()`. `flush({ force })` maps to the reason `everything`.

### Bridges

- **After a:** `LAHE.reloadParts` holds the eight modules; `src/layer/reload_parts.js` does the same in Node. `sync.js` puts their names on `LAHE.sync` as today, and calls `createPageReloader`.
- **After b:** the same with `LAHE.syncParts`.
- **After c:** `LAHE.sync` and `src/layer/sync.js` hold every export of the 24 modules. No two export the same name (checked). Both `*_parts.js` files and entries go.
- A module of b imports none of c. A module of a imports none of `sync/`.

## 8. Comments to move

### File headers

| File | `read-when` |
| --- | --- |
| `tab-memory.ts` | Keeping something in this tab for the page that replaces this one. |
| `block-scan.ts` | Changing what counts as one block of the page, or the scan of a long page is slow. |
| `changed-blocks.ts` | The mark on text the agent changed is on the wrong text, or missing. |
| `reading-place.ts` | A reload lands in the wrong place. |
| `steady-page.ts` | The page jumps or stays hidden after a reload. |
| `rail-marker.ts` | The rail comes back in the wrong state after a reload. |
| `page-version.ts` | A rebuilt page does not reload, or reloads twice. |
| `page-reloader.ts` | Changing when a rebuilt page reloads. |
| `attention.ts` | A page asks Lahe too often or too seldom for the focus it has. |
| `requests.ts` | Changing what a request to Lahe carries, or how long the page waits for one. |
| `item-events.ts` | Changing which event a change of a record is, or what the event carries. |
| `refusals.ts` | A card says that the agent has not seen it. |
| `claim-answer.ts` | Reading a new field of the answer to a claim. |
| `connection-words.ts` | Changing the message a connection chip copies. |
| `post-plan.ts` | Changing what goes in a post, or how long something waits. |
| `poster.ts` | Work is posted late, twice or not at all. |
| `connection-judge.ts` | Changing when the page says that it cannot reach Lahe, or why. |
| `connection.ts` | A connection chip stays, or does not come. |
| `storage-status.ts` | The rail says "Stored" when it should not. |
| `reply-poll.ts` | An answer does not reach its card. |
| `held-records.ts` | Comments made at another address of the page are missing. |
| `window-hold.ts` | A window is wrongly told that its review is open elsewhere. |
| `page-leaving.ts` | The last words are lost when a page closes, or a page that stayed behaves as if it had gone. |
| `sync.ts` | Calling the sync client, or adding a part to it. |

### `docs/ongoing/code/browser-review-layer-sync.md` (new)

The why of both folders. Each part adds its own sections.

> **What the page promises.** Nothing typed waits for the network, and nothing typed is lost to it. Browser storage has every key first. A post that fails is tried for ever.
>
> **Late is not gone.** The owner's machine runs at a load of 50 to 90, and Lahe answers late there. So a late answer is used, a missing one is not a "no", and nothing is said for ten seconds. Each rule here that looks slow was once quick, and told a reviewer something false.
>
> **`requests.ts`.** The page's address and Lahe's differ, so the browser asks before each request and hides a refusal from the page: a wrong token, a wrong address and a dead server all read "Failed to fetch". Health is the one request that needs no asking first. It carries no token, since whatever answers at that port has proved nothing. A redirect is an error: browsers send our header on to the new address. The limit doubles because a server that needs 31 seconds would otherwise be asked for ever and never heard.
>
> **`connection-judge.ts`.** One cause at a time, and only from something the server said or a silence that lasted. A chip once said "not registered" from a failed request beside a healthy health check. A stall looks the same. A timer that fires late means that the page slept, not that Lahe did.
>
> **`post-plan.ts`.** A ready event must not overtake its own draft. The floor is a deadline and not a delay from the last key, or typing would put a post off for ever. The limit on a post is far under the server's, because a body over it is cut off with no answer that a page can read.
>
> **`poster.ts`.** The ids make every repeat harmless. An event that the server names as refused will be refused again, so it leaves the queue and the card says so. The words are in the record.
>
> **`item-events.ts`.** After a reload the page has seen nothing, so "first seen" would call an old item new, and a lost stamp once posted as ready woke an agent for a field nobody typed. That is what `existing` is for. A read mark has no `rev`, because an accepted event with one marks the item confirmed.
>
> **`page-leaving.ts`.** `beforeunload` is a question and `pagehide` is the answer. A click on a mail link or a download asks and never leaves. The review was once given back on the question. A post sent before the page goes uses `fetch` with keepalive, since `sendBeacon` cannot carry the headers. The browser gives all of them together 64 KB, and refuses the one that goes over, so the words leave room for the goodbye. The beat stops before the goodbye: a beat that lands after it takes the review back for a page that is gone.
>
> **`window-hold.ts`.** Two tabs of one profile meet at the browser's lock. Two profiles meet at the server. Two profiles with no server meet nowhere, and the rail says so. A goodbye, a restart and a slow grant can each make the server refuse a page that is alone, so a refusal has to repeat. Only a person's "Review here" counts at once. A page whose grant was lost asks with the tag it was granted under. The tag is in memory because a duplicated tab copies everything else, the secret too. That is also why a window refused by the lock may not use the secret until it has the lock. Closing the open boxes of someone who is typing is the worst thing this file can do.
>
> **`reply-poll.ts`.** `seq` is a place in the log and not a time. Only a poll moves it. A post's answer names a later place, and starting from there skipped the replies in between.
>
> **`attention.ts`.** Each open tab once asked every second, for ever. Only one tab has the focus. Beside a terminal, a page is seen and not used, so it asks every 30 seconds. A pointer move counts as a return because a click into a frame gives the page no focus event.
>
> **`storage-status.ts`.** One line, about storage only. It once claimed an agent was reading, from a reply hours old. It stands still while a post is out, so it does not flicker; ten seconds is as long as that is honest.
>
> **`page-reloader.ts`, `page-version.ts`.** A static page never refreshes itself, so the poll brings the file's time. The first time heard used to be believed as "what I show". A build that finished before the first poll was then never seen. The page's own request is the honest line. A build writes its file several times, so 1.5 seconds are one change.
>
> **`reading-place.ts`, `steady-page.ts`.** Pixels are not a place: text above grows and shrinks. The browser's own scrolling is off until the place is settled, or it puts its pixels back a moment later. The one style on the root element is written outside an epoch: no observer here watches attributes, and an epoch still open at the start of boot made replay skip its first pass.
>
> **`changed-blocks.ts`.** Clocks, counters and slide numbers change by themselves, so the old page is read twice, and what moved between the readings is not the agent's. A block that shows one of a few sentences can slip through (`LAHE-change-mark-cycling-block`). Text that is gone gets no mark. Counting, and not a longest common run, because that is 16 million steps at 4,000 blocks.
>
> **`block-scan.ts`.** reveal.js keeps a hidden copy of the slide for screen readers and marks all other slides hidden, so "hidden" cannot mean "not the page" and "live" can.

### Other docs

| Doc | Edit | Part |
| --- | --- | --- |
| `docs/CONTRACTS.md` 478 to 485, 1129 to 1155, 2003 to 2020 | the table of chips, the sizes, the limits, "one of a kind", the leaving rule | b, c |
| `docs/ongoing/code/contract.md`, `flush.ts` | 60,000 bytes for a page's words | c |
| `docs/ongoing/PERFORMANCE.md` | the two new cases; the poll tick and the scan | a, c |
| `docs/ongoing/OUTBOX_COALESCING.md` 20, 168, 242 | paths; a refused event of any code leaves the queue | b |
| `docs/ongoing/CHOICE_BUTTONS.md` 84, `docs/ongoing/MENU_BAR.md` 27 | paths | c |
| `docs/ongoing/code/browser-review-layer-rail.md`, "What the rail promises" | nothing | |
| `docs/ongoing/code/browser-review-layer-review.md`, `browser-review-layer.md` | a line that points to the new doc | a |
| `parts/target_layout.md` | the modules | c |

Dropped as history: task owners, "finding" numbers, the dates of each report, and the notes on how earlier drafts of a rule failed, where the rule now says why.

## 9. Deliberate differences

Each has a test that fails on the old behavior first.

| # | What changes | Noticed? | If refused |
| --- | --- | --- | --- |
| **B9a** | | | |
| D1 | A page built again before its first poll reloads (Y82) | **By the reviewer:** one reload where the page stayed old | the first time heard is the version |
| D2 | The scan reads leaf blocks only (section 4) | No | keep the old walk |
| D3 | One scan per reload; none past 12,000 block tags (Y92, Y93) | No | |
| **B9b** | | | |
| D4 | A policy that only reports is not a block (Y61) | **By the reviewer,** as one false chip less | |
| D5 | An error status is not "isn't answering" (Y59) | **By the reviewer:** other words | the old chip; keep Y59's 10 s |
| D6 | A retired review says so and stops posting (Y22) | **By the reviewer** | as D5 |
| D7 | A refused event leaves the queue whatever its code (Y18) | **By the reviewer:** the card says that the agent has not seen it. **By the server,** as an end to the flood | back off like a failure, and never drop |
| D9 | A redirect is refused. **Security** | No: Lahe never redirects | leave the option out |
| D10 | The address chip only on the server's word (Y57) | Only with a server from before `address_known` | the old guess |
| D11 | The words of `SYNC_UNAUTHORIZED` | **By the reviewer** | today's words |
| D22 | The limit doubles after a request runs out (Y95) | No, but that work arrives | 30 s always |
| D25 | The marks of one answer are one write (Y17) | No | one by one |
| **B9c** | | | |
| D8 | Posts of at most 200 events and 1 MiB; one event over 8 MB is refused here (Y13, Y14) | **By an agent,** seldom: a backlog can wake it once per batch | one body, and Y14 alone |
| D12 | `beforeunload` gives nothing back, and a page that stayed goes on (Y27, Y31). **Security: a page that is open keeps its review** | **By the reviewer:** the review stays theirs after a click on a mail link | no good way: two windows write |
| D13 | A page back from the browser's cache claims again (Y32) | No | |
| D14 | Only a poll moves `seq` (Y72) | **By the reviewer:** a reply that was missing | no good way |
| D15 | Three real refusals, at a start too (Y39, Y44) | A true second window learns it 2.4 s later | one at a start; keep Y44 |
| D16 | A window refused by the lock asks the lock, then uses the kept secret (Y49). **Security** | **By the reviewer:** read-only for 10 s, not for up to 390 | claim without the secret |
| D17 | Losing the review does not touch the status (Y48, Y64) | **By the reviewer:** no "Lahe is down" | |
| D18 | `takeover()` says why (Y50) | **By the reviewer** | today's sentence |
| D19 | An older server is asked again (Y51) | **By the reviewer:** the page wakes up without a reload | |
| D20 | A late timer judges nothing (Y56) | **By the reviewer:** no flash after sleep | |
| D21 | "Stored" ends 10 s after work was due (Y67) | **By the reviewer:** "Kept in this browser" with a slow server | it stands, as today |
| D23 | An unanswered beat waits its turn (Y46) | No | |
| D24 | A closing page sends what fits, and room for the goodbye (Y30) | No, but small comments arrive | |

D8's batches need the planner, so they come with c. Its limit protects a server that B9b already talks to in the old way.

## 10. Tests

### Old cases, accounted for

293 cases in 24 files name the old module. 101 move, 191 stay, 1 is dropped. All 302 tests in them (some lines make several) pass on today's code.

A case moves when the new modules alone can run it. One that needs the real rail, the server's JavaScript, `index.js`, `editing.js` or `comments.js` stays: it reaches the code through the forwarder and proves the old path. New files are under `test/unit/browser/review-layer/review/`, named after the module, `.test.ts`.

| Old file | Moves: lines, to, statements | Stays |
| --- | --- | --- |
| `sync_client` (23) | 56, 116, 177 to `poster` (Y1, Y8, Y29); 68, 77, 98, 108, 438, 466, 503 to `item-events` (Y2 to Y4); 125, 140, 150 to `storage-status` (Y65, Y66); 247 to `attention` (Y69); 275 to `poster` (Y17); 312, 355, 543 to `window-hold` (Y7, Y48, Y50, Y33) | 216, 228, 254, 413: the rail. **Dropped: 240**, which compares two constants |
| `fix_round_f3_sync` (5) | 110, 131, 139 to `window-hold` (Y51); 148 to `refusals` (Y18) | 192: `index.js` |
| `quiet_tab_polling` (41) | 283 to `attention` (Y69), without `isAway` | 40: the client against the real table of holders |
| `page_messages` (31) | none | 31, with the real rail. Edits below |
| `draft_flush_cadence` (17) | 165, 184, 207, 222, 237, 252, 271, 293, 320, 335, 344, 412, 432, 447, 463, 496 to `poster` and `post-plan` (Y9 to Y12, Y15, Y16, Y18, Y30) | 371: `comments.js` |
| `target_mtime` (17) | 297 to `reply-poll` (Y72); 319, 327, 336, 349, 356, 365, 382 to `page-reloader` (Y82 to Y84) | 43, 60, 85, 110, 145, 192, 218, 236, 255: the server |
| `block_changes` (22) | 54 to 291, 21 cases, to `changed-blocks` and `block-scan` (Y90 to Y92). 232 writes the stored value by hand | 325: `tab_edits.js` |
| `choice_press_hold` (7) | 126, 144, 162, 180, 192, 217, 229 to `post-plan` and `poster` (Y9, Y16) | |
| `hold_toggle` (14) | 78, 98, 121, 136, 160 to `poster` (Y16, Y25) | 204, 216, 234, 246, 259, 270, 288, 314, 332: the rail |
| `rail_reload_state` (7) | 51, 68, 77, 96 to `rail-marker` (Y87) | 108, 121, 137: the rail |
| `viewport_reload` (5) | 71, 85, 100, 112, 129 to `reading-place` (Y87, Y88) | |
| `end_review` (10) | 222, 247, 259 to `sync` (Y25, Y26) | 107, 131, 158, 285, 314, 330, 344: the server |
| `outbox_coalescing` (1) | 98 to `sync` (Y1) | |
| `page_version` (2) | 52, 59 to `page-version` (Y82) | |
| `reply_seen` (15) | 351, 380 to `poster`, `item-events` (Y6, Y16) | 13: the server and the Done tab |
| `session_fixes` (12) | 30 to `connection-judge` (Y55 to Y61), with D10 | 11 |
| `storage_quota_typing` (9) | 310 to `poster` (Y23) | 8 |
| `withdraw_from_ready_flush` (2) | 105, 151 to `post-plan` (Y9) | |
| `sync_lost_first_grant` (2), `agent_liveness` (16), `editing_surface` (22), `health_address` (4), `reword_not_handled_floor` (7), `run_refusal_real_route` (2) | none | 53 |

**Edits to cases that stay, and no others.** `page_messages` 337 expects D5's code for an error status; 662 stays; 671 (a server with no `address_known`) expects the token chip (D10). `quiet_tab_polling` 676 and 730 count D23's fewer claims. If a case that asserts a first refusal is instant is met, it waits for the third answer (D15). `contract/failures.test.ts` gets the new row, D6's and D11's, and the list of standing codes.

### New cases with no old counterpart

Clock mocked, promises held, no sleeping. Counts and order, never milliseconds.

| File | Case |
| --- | --- |
| `requests` | the rows of section 6; Y95's 30, 60, 120, 30; Y96 once; a body that is not JSON; an abort that is not ours is `left` |
| `refusals` | a refusal with no code leaves the queue and marks the item; a refused read mark says nothing; an answer with wrong types is empty |
| `post-plan` | 300 events make two posts in order; one item's events across the cut; an 8 MB event between two small ones; the budget of a leaving page with one large item first |
| `poster` | an event under neither list is retried after the backoff, not at once: ten seconds, at most five posts; 300 accepted parse the marks once; ten ticks with 300 held copy nothing; 410 stops |
| `connection-judge` | each row of section 5, as a table |
| `connection` | a clock that jumps 40 s with the answer waiting raises nothing; one that jumps with no answer raises 5 s later; a third late timer is judged |
| `storage-status` | 10 s after due; a draft in its wait; held work; refused window |
| `reply-poll` | something queued at the start and a reply already in the log: the reply arrives (D14) |
| `window-hold` | one refusal then a grant at a start; two unanswered and one refusal; deposed at once; the lock comes free; the secret is not sent while the lock is refused; an older server replaced; a page restored; claims answered out of order |
| `page-leaving` | may leave, then a key; may leave, then `pagehide`; `pageshow` of both kinds |
| `page-version` | first time before the page's request, after it, after it for the second time; a time in the future reloads once |
| `block-scan` | 400 random trees against the old rule, written in the test as the plain definition of Y90; attribute and text reads counted at two sizes |
| `sync` | each callback that throws |

**Traps.** Every rig names its own server address: with none, the client falls back to port 7817, the real one (`LAHE-tests-reach-the-real-helper`). `createStore({ locks: null })` means no Web Locks. A helper a test starts is stopped by its pid. Report `ps -axo command | grep -c "[l]ahe.js serve"` before and after.

### Browser specs to run, by name, in Chromium

Build the layer first (`npm run build:layer`), and put `dist/` back with `git checkout -- dist/`.

| Part | Specs |
| --- | --- |
| every part | `auto_reload`, `large_review`, `page_messages`, `status_truth` |
| a | `steady_reload`, `change_highlight`, `reveal_deck`, `style_switcher`, `paragraph_break`, `rebuild_not_the_agents_job` |
| b | `csp_refusal`, `file_origin`, `rail_hold`, `choice_buttons`, `undo_reaches_helper`, `mark_done`, `free_writing_undo_reload`, `end_review`, `graceful_failure` |
| c | all of b's, and `window_goodbye`, `reload_claim`, `duplicate_tab`, `takeover_walk`, `rail_second_window`, `quiet_tab_polling`, `helper_restart_holds`, `helper_contract_layer`, `always_on_stale_replace`, `editing_navigation`, `bfcache_restore`, `rail_agent_liveness`, `each_page_comments`, `comments_follow_move`, `review_follows_document`, `stable_addresses_mappers`, `multi_page_review`, `rail_durability`, `r10_offline_fallback`, `reply_toast`, `present_mode`, `menubar_summary`, `typing_cost` |

**New browser cases, part c.** In `window_goodbye`: click a `mailto:` link, a download and a link that answers 204; the page still holds the review and a second profile is refused; an 80 KB comment typed after it is stored. In `editing_navigation`: a page closed with 59 KB of words gives the review back. In `page_messages`: a redirecting server (D9).

**Edits to browser specs:** none expected. `editing_navigation`'s case that dispatches `beforeunload` by hand and then `pageshow` passes as written: no key is pressed between them. If a spec counts one claim before a read-only window, D15 makes it three; list it as a departure.

### Old against new

A throwaway script outside the repo, for each part. The old side is `src/layer/sync.js` from `179247df`.

| Part | Input | Must be equal |
| --- | --- | --- |
| a | 2,000 random trees, as in section 4; every page in `test/fixtures/`; random pairs of block lists with repeats, counters and moved blocks; stored values of each kind, good and bad, written by either side and read by the other | blocks and words; the excluded paths and words; the changed indexes; what is stored, byte for byte; where the page scrolls |
| b | every kind of record through each of the four event makers; every route's request; answers of every status and shape | events but for `event_id` and time; addresses, headers and bodies; the queue and the marks afterwards. D5 to D7, D9, D10 and D22 differ |
| c | 2,000 random runs of 200 steps on a mocked clock against one made-up server: type, send, press, delete, close, hold, release, focus, blur, hide, show, take over, a second window comes and goes, end, reload with the same storage; the server up, stopped, stalled, slow by 1 to 40 s, replaced with and without its table, answering 500 | after each run, with the server up for two minutes: the records on the server, the queue empty, who holds the review, the replies on the page. During it: the order of each item's events, never two posts out, never two holders of one lock |

For c the two wire logs are not equal by design. Compare what each run comes to, and list every difference on the way under its D number: one with no number is a finding. Run also with D8, D15, D20, D21, D23 turned back in a scratch copy, so that the rest can be compared request by request.

**Show that it can fail:** read a container's words (a); swap `item.created` and `item.content` (b); let a post's answer move `seq`, and leave the item check out of the batch cut (c). Each must stop its script. Put the counts and the four stops in the hand-back.

## 11. Order of work, and the cut

Each step is test first and committed when its tests pass. Each part ends with its share of section 10's comparison and its browser specs.

**B9a, the reload. Sonnet.** About 1,300 lines leave `sync.js`.

1. `tab-memory`, `rail-marker`, `reading-place`.
2. `block-scan`, with the 400 trees. Then `changed-blocks`.
3. `steady-page`.
4. `page-version` (D1), `page-reloader`. `sync.js` calls it.
5. The case in `large_review`.

*The old file in between:* everything about sending, the connection and the window.

**B9b, requests, events and words. Sonnet.** About 900 lines more.

1. `failures.ts`, `store.ts`, the lint rule.
2. `attention`, `requests` (section 6's rows here, while they are fresh).
3. `item-events`, `refusals`, `claim-answer`, `connection-words`.
4. `sync.js` uses all six. D4, D5, D6, D7, D10 and D22 take effect in it: its judge gets three small edits.

*The old file in between:* every timer, the flush, the judge, the poll, the window and leaving.

**B9c, the timers and the window. Opus.** The rest.

1. `post-plan`, then `poster`.
2. `connection-judge`, `connection`, `storage-status`.
3. `reply-poll`, `held-records`.
4. `window-hold`, then `page-leaving`.
5. `sync.ts`, the two caller edits, the forwarder. The bridges of a and b go.
6. The comparison, the browser specs.

**Is it safe to merge them one at a time?** Yes. After a and b `LAHE.sync` has every name it had. B9c replaces the core in one step, because the timers share state in the old file, and half of them in each world would be a third version that nobody tested. Nothing in it needs a or b to be old.

**Is Linux with Chromium enough?** To build, yes. At the checkpoint Firefox and WebKit matter more than usual: which clicks fire `beforeunload`, the shared 64 KB, the return from the page cache and the browser's lock differ there, and none was run for this spec.

**Beside others:** B7 and B8 share only the manifest. B11 owns `editing.js` and follows. **Security review:** `requests`, `window-hold`, `page-leaving` and the parsers.

**Builders read in full:** Laziness Protocol, Subtract Before You Add, Minimize Reader Load, Migrate Callers Then Delete Legacy APIs, Type System Discipline, Test Behavior Not Implementation, Prove It Works, and `docs/ongoing/PERFORMANCE.md`.

## 12. What was carried in, and the board

| Carried in | Settled |
| --- | --- |
| A window that loses the review must not set "kept locally" | Y48, Y64 (D17) |
| "Stored" stands while new words are on their way | Y67 (D21): for 10 s at most. Changing it at each key would hide the agent's line, and take the banner off and on again |
| `takeover()` tells "no answer" from "refused" | Y50 (D18) |
| When are the two chips false? | Section 5, rows 5 to 8 |
| `sendBeacon` has no real test | the lint rule of section 6. Tried |
| Undoing an edit whose answer comes late is remembered until a reload | **Half.** After D14 the late answer always reaches the page after a reload. What was undone is kept in `editing.js`'s memory (`undoneUnanswered`, 706). B11 must keep it in browser storage; then nothing is missing |

| Board row | This slice |
| --- | --- |
| `LAHE-early-rebuild-no-reload` | settles it (D1). Rendered Markdown pages were settled before, by their version tag. The rule was reasoned out and not tried |
| `LAHE-report-only-policy-reads-as-blocked` | settles it (D4) |
| `LAHE-window-goodbye-firefox-flake` | removes the likely cause: the next window's claim can overtake the goodbye, and one refusal was final (D15). Run `window_goodbye` 121 and `quiet_tab_polling` 276 twenty times in Firefox before closing it |
| `LAHE-reload-claim-chip-flake` | the same cause, very likely. The same twenty runs of `reload_claim` 159 |
| `LAHE-migration-checkpoint-leftovers`, part 2 | settles it (the rule) |
| `LAHE-outbox-is-one-list` | leaves it. `poster` and `post-plan` see only lists of events, so the change stays in `storage/` |
| `LAHE-limits-under-load-rest`, part 2 | leaves it to SV5b: the claim's 30 and 390 s are the server's. D15 and D16 make the result milder |
| `LAHE-idle-battery-cost` | leaves it. D23 takes 42 requests a minute from a page whose Lahe is away |
| `LAHE-tests-reach-the-real-helper` | makes it easy: the default address is read in one line of `sync.ts` |
| `LAHE-chip-registry` | makes it easy: `connection.ts` owns when each connection chip goes |
| `LAHE-change-mark-cycling-block` | leaves it. `changed-blocks.ts` is where a memory across loads would go |
| `LAHE-blocked-storage-says-nothing` | leaves it. `status()` could carry the fact |
| `LAHE-merge-has-no-caller` | leaves it. Y78 to Y81 say what joins the records in its place |
| `LAHE-wake-line-lost-on-full-disk` | leaves it to SV4. The page's retry is right |
| `LAHE-linked-files-follow-ups` | leaves it: the look-up at each poll is the server's |
| `LAHE-large-review-load`, `LAHE-commit-repaints-every-done-card` | help a little: the scan |
| `LAHE-list-edit-reload-page-check`, `LAHE-graceful-failure-review-timeout` | leave them: not the page's |
| `LAHE-multipage-offline-path`, `LAHE-change-highlight-fade`, `LAHE-style-gone-during-restart` | leave them |
| new | a page at `<name>.lahe` that reads "not registered" (SV7) is on the board since SV3. New here: health should say that a review is retired (SV5b); a server fault should be answered so that a page can read its status (SV7) |

## 13. Open questions

The spec is written as if every recommendation were accepted.

1. **Fix some of this in the old file now?** D12 (a mail link gives the review away), D14 (a skipped reply) and D7 (the flood) are each a few lines in `sync.js` with a unit test. They lose work or ownership today, and all three parts must merge before the slice cures them. **Recommend yes for these three, as one small pull request.**
2. **D9, D12 and D16, security.** Recommend yes to each (section 6).
3. **The words** of section 5's last table. Recommend them. The owner sees old beside new.
4. **D15: a real second window hears it 2.4 s later,** after B2 made a duplicated tab wait 5 s. Recommend yes. It can type for that long, and its words are its own records.
5. **D21: 10 s for "Stored".** 3 s would be more honest. On a slow machine it would flip at every comment, and the agent's line and banner go with it. Recommend 10.
6. **The server counts its own stall against a holder.** Recommend SV5b gives every holder a fresh 30 s after a tick of its own that came late.
7. **Two folders where the layout says one file.** Recommend yes: `review/` holds 9 modules already.
8. **Read-only windows still post what they had queued (Y24).** Recommend keeping it: the words are the reviewer's.

## 14. What was run for this spec

One Linux machine, 4 cores, Node 24.24, Chromium. The scripts are outside the repository.

| Run | Result |
| --- | --- |
| The 24 unit files that name `sync.js`, unchanged | 302 passed, 0 failed |
| 31 probes of today's client on a mocked clock, with the rig of `page_messages.test.js` | the numbers and the "proved" marks above |
| A click on each of five links, a real server, 14 s, then a second profile | mail, download, 204: `beforeunload` only, one goodbye, no claim after it, **the second window granted while the first still writes**. A link with `download`: no `beforeunload`. Away and back: a new load, which claimed |
| Two keepalive posts of 65,500 and 130 bytes | the second refused by the browser |
| A redirect with our header | sent on with `follow`; nothing sent with `error` |
| Page reads of the scan on 10,092 elements; the new walk beside the old | section 4; 400 random trees on each of two pages, no difference |
| The signatures of section 7 with every call of section 3 | compile; a wrong one is refused |
| The `sendBeacon` rule | refuses both ways of naming it |

`lahe` helpers running before and after: 0 and 0. No browser spec of the suite was run, no full suite, nothing in Firefox or WebKit.

## Hand-back

**Size.** 97 statements, 24 modules, 293 old cases in 24 files: 101 move, 191 stay, 1 dropped. Two callers change, by a few lines. `Rail` serves as it is.

**What someone would notice.**
- A click on a mail, download or empty link no longer gives the review away (D12).
- Replies that were skipped after a reload arrive (D14).
- "Lahe isn't answering" only when it is not: not on an error, after sleep, or when another window took the review (D5, D17, D20).
- "Open in another window" needs three refusals, and a window that is alone recovers in 10 s (D15, D16, D18). A true second window learns it 2.4 s later.
- "Doesn't know this page's address" only on the server's word (D10).
- A page read-only for an old server wakes up by itself (D19).
- "Stored" ends 10 s after work was due and not taken (D21).
- A page rebuilt in its first second reloads (D1).
- New words: one chip changed, one new, one shown for the first time.

**Security, for the owner.** D9, no redirects: Chromium sends the token on to the new address. D12, an open page keeps its review. D16, the kept secret is used once the browser's lock is held. Yes to each.

**Work that grew too fast.**
- Marks of an answer: the square of the batch, now one write.
- A refused event: posted without pause, now once.
- With Hold on, the queue was copied each second, now not.
- The page scan read containers' words, and a reload ran it twice.
- Left: each key writes the whole unsent queue (board row).

**Limits changed.** 30 s per request doubles to 60 and 120. Posts: 200 events, 1 MiB. A closing page: 60,000 bytes. Unanswered beats: every 10 s, not 1.2. New: 2 s for a late timer, 10 s for "Stored".

**Open questions, with my recommendation.**
1. Fix D12, D14 and D7 in the old file now: yes, one small pull request.
2. D9, D12, D16: yes.
3. The new words: yes, shown beside the old.
4. The 2.4 s: yes.
5. 10 s for "Stored", not 3: yes.
6. SV5b forgives a holder the server's own stall: yes.
7. Two folders under `review/`: yes.
8. A read-only window posts what it had queued: keep.

**The cut.** B9a, the reload: Sonnet. B9b, requests, events, words: Sonnet. B9c, timers and window: Opus. In that order, each merging alone.

**Proved by running:** the faults marked so, on today's client with a made-up server; the links, the 64 KB and the redirect in Chromium with real ones; the counts; the new scan against the old; that the signatures compile; the lint rule.

**Only read:** most statements, the server's side, rows 7, 8 and 12 of the false statements, D1's rule, D13 in a real browser, and everything about Firefox and WebKit. No module body was written.

**Not settled here:** a page at `<name>.lahe` after a server start (SV7), a retired review's address chip (SV5b), and an undo kept over a reload (B11).

## 15. Settled by the orchestrator

This section wins over earlier ones.

1. **D7, D12 and D14 are on main already** (PR #144), as small fixes in `sync.js`, with cases in `page_messages.test.js` and `window_goodbye.spec.js`. The names differ from section 7: `mayLeave()` is the one for `beforeunload`, and `editing.js` calls it. B9b and B9c carry the behavior and may take their own names. The cases stay and must pass.
2. **D9 is accepted.** It only refuses more.
3. **D16 is the owner's,** and is on the progress page: a window that the browser's lock refused may use the tab's kept secret once it holds that lock. B9c builds it as a commit of its own.
4. **The words of section 5 are the owner's too,** and on the progress page. B9b puts them in its last code commit, alone.
5. **Questions 4 to 8: as recommended.** Question 6 goes to SV5b.
6. **The cut stands:** B9a, B9b, B9c, one after the other.
7. **D1 has a limit.** At most three reloads in a row for a first time heard, none in a tab that cannot store the version, and the moment of the request is `Date.now() - performance.now()`. Without these, a file written again at every request, or a tab without storage, reloads for ever. The why is in `docs/ongoing/code/browser-review-layer-sync.md`.
