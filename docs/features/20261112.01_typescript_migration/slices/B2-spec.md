---
read-when: Building or reviewing slice B2 of the TypeScript migration.
---

# B2 spec: browser storage and the style button, rebuilt as twenty modules

This slice rebuilds `src/layer/store.js` and `src/layer/style_switch.js`. It is a rebuild to the behavior below, test first, not a translation. Behavior statements are numbered **S1 to S108**; "the slice" always means this slice.

Sources read: `CLAUDE.md` with "Responsiveness"; the plan ("How each slice is built", the browser chain table, "Tests that read source text"); the architecture (Questions 1, 2, 5, 6, 7, 8); `parts/target_layout.md`; the B1 spec and record, the C3 and C5 records; `docs/ongoing/code/` (README, domain, the browser docs); `PERFORMANCE.md`, `OUTBOX_COALESCING.md`, `STYLES.md`, `docs/diagrams/merge_on_load.md`, `docs/CONTRACTS.md`; the two files whole, `storage/merge.ts`, every caller, and the tests and browser specs named below. Principle leaves for the builder to read in full: Laziness Protocol, Subtract Before You Add, Minimize Reader Load, Migrate Callers Then Delete Legacy APIs, Redesign From First Principles, Type System Discipline, Test Behavior Not Implementation; and `docs/ongoing/PERFORMANCE.md`.

Nothing was run for this spec except reading, counting scripts and one type check of the signatures (section 4, "What was compiled").

## 1. Scope

### Old files

Physical lines; a comment line is one whose first non-space characters are `//`, `/*` or `*`.

| Old file | Lines | Comment lines | Registers as |
| --- | --- | --- | --- |
| `src/layer/store.js` | 1,669 | 568 | `store` |
| `src/layer/style_switch.js` | 944 | 212 | `styleSwitch` |
| **total** | 2,613 | 780 | |

### New modules

All under `src/browser/review-layer/`.

| Module | One job |
| --- | --- |
| `storage/browser-storage.ts` | The storage ports, and the page's own storage or an in-memory stand-in |
| `storage/stored-json.ts` | Loud JSON reads and writes: a refused write is a `StorageRefused` |
| `storage/stamps.ts` | The stamp beside a stored value that tells every tab whether its copy is current |
| `storage/item-store.ts` | The records of a review: one key each, an index, and the old whole-list key merged in |
| `storage/outbox.ts` | The events the helper has not accepted yet |
| `storage/delivery-marks.ts` | Which records the helper has confirmed, and which it refused |
| `storage/preferences.ts` | What the reviewer chose or read on the rail, best effort |
| `storage/chips.ts` | The failure chips and the dismissed codes |
| `storage/followup-drafts.ts` | Unsent messages on answered cards |
| `storage/window-session.ts` | This tab's window id and its helper session secret |
| `storage/window-claim.ts` | One window per review: the Web Lock and the words of a refusal |
| `storage/store.ts` | Composes the above into the one `Store` object, and `adopt` |
| `rail/installed-styles.ts` | The installed list, re-checked, and what a stylesheet address says |
| `rail/style-request.ts` | The note that asks the agent for a style, and whether one is waiting |
| `rail/style-panel.ts` | What the style button and its dropdown say, as data |
| `rail/kept-style.ts` | The previewed style kept in storage, one key per page |
| `rail/style-preview.ts` | The preview's rules: the latest pick wins, what a failed load does, when it has settled |
| `rail/page-styles.ts` | The stylesheet links on the page |
| `rail/reading-position.ts` | Where the reader is, and putting them back |
| `rail/style-switch.ts` | Builds a style switch for a page out of the above |

A builder may fold two of these together when a principle shows it (`chips.ts` and `followup-drafts.ts` are about 30 lines each). It may not split the item store's write order across modules.

### Other files this slice touches

- Forwarders at `src/layer/store.js` and `src/layer/style_switch.js`; both manifest entries; two `FORWARDERS` entries.
- `src/contract/item-check.ts` gains `isValidItem`, and `review/export.ts` uses it in place of its private `isRecord` (section 4).
- Two small edits in `src/layer/index.js` (D5, D6). They are outside "the call sites of a renamed export", so **the orchestrator confirms them** (open question 1).
- Tests: section 5. Docs: section 9.
- **Not touched:** `storage/merge.ts` and its test. This slice removes its last source reader (open question 2).

## 2. Behavior

"Loud" means a refused write throws `StorageRefused` to the caller; "quiet" means it never throws. "Held" is the copy a store keeps in memory. "Cold" is a read that has to go to storage; "warm" one that does not. Section 4's test plan says which file proves each statement.

### `browser-storage.ts` and `stored-json.ts`

- **S1.** `memoryStorage()` holds strings: an absent key reads `null`, `removeItem` drops a key, `length` and `key(i)` list the keys in insertion order. Two calls share nothing.
- **S2.** `pageStorage("localStorage")` and `pageStorage("sessionStorage")` return the page's own object. When the page has none, or reading the property throws (a browser that blocks site storage), they return a new memory storage. They never throw, so loading the bundle never fails on blocked storage (D1).
- **S3.** `readJson(storage, key)` is `null` for an absent or empty value and the parsed value otherwise. Unreadable text throws `store: <key> is not readable JSON (<reason>)`.
- **S4.** `writeText` and `writeJson` make one synchronous `setItem`. A refusal throws `StorageRefused`: `failure.code` is `STORAGE_QUOTA`, `failure.detail` is the browser's message, `message` is `store: <the failure's message> (key <key>)`, and the contract's `isStorageQuota` is true for it.

### `stamps.ts`: the two-tab rule

- **S5.** The stamp of key K is stored at `lahe.gen.v1:K`. A writer writes the value first and the stamp last.
- **S6.** Moving a stamp stores a value no store has written before. When that write is refused, the stamp is removed and `StorageRefused` is thrown, so a copy another tab holds under the old stamp no longer matches.
- **S7.** A reader takes the stamp **before** the bytes and holds the bytes under it. So a read that lands anywhere inside another tab's write is right by that reader's next read, and each stored value is read and parsed **once** per cold read, however many times the stamp moves meanwhile (D3).

### `item-store.ts`: the records

- **S8.** Keys: `lahe.item.v2:<review>:<id>` holds one record; `lahe.index.v2:<review>` holds `{ids, removed}`; `lahe.gen.v1:lahe.index.v2:<review>` is the review's one stamp; `lahe.items.v1:<review>` is the old whole list, which is read and never written or removed.
- **S9.** A new record: its key, then the index, then the stamp. Exactly three writes, in that order.
- **S10.** A record already listed: its key, then the stamp. Exactly two writes, in that order, whatever the size of the review.
- **S11.** `write` checks the record with `validateItem` first; an invalid one throws and nothing is written. It returns the record it was given.
- **S12.** What is stored is a one-level copy with the repeated page-check sentence collapsed (`collapsePageCheckNote`), and a read gives that same text. A record already stored doubled reads collapsed.
- **S13.** `read` gives every record in creation order; `readItem` gives one, or `null`. Both give one-level copies: a caller's change to one does not reach the store or the next reader.
- **S14.** A keystroke's `write` on a warm store reads storage a fixed number of times (the review's stamp and the old list's stamp), parses nothing, and never opens the acknowledged table. The numbers are the same at 1 record and at 500 (D2).
- **S15.** A warm `read` or `readItem` makes two storage reads and parses nothing.
- **S16.** Another tab's write, new record or removal is seen by this store's next read.
- **S17.** A record write that storage refuses throws and changes nothing: disk and held copy still say the last wording that fitted, and the next read parses nothing (D4).
- **S18.** When the record's key landed and the index or stamp did not, `write` throws, and the next read finds the record, on this page as well as after a reload (D4).
- **S19.** `remove` writes the index, then removes the record's key, then moves the stamp, and returns true. An id not held returns false and writes nothing. A refused index write throws and the record is still there, on disk and held.
- **S20.** Removing an id the old whole list still carries puts it in `removed`, so it does not come back. Writing that id again takes it out of `removed`. An id the old list no longer carries leaves `removed` at the next index write.
- **S21.** Junk in the index does no harm: an index that is not an object is empty; ids that are not non-empty strings are ignored; a repeated id counts once; an id with no stored record is skipped. A record whose key holds something that is not an object, or an object whose `id` is not the key's id, is left out of the read and left on disk (D12).
- **S22.** Records found under this review's prefix that the index does not list are added after the listed ones, oldest `created_at` first. A store looks for them on its first read of a review, again after S18, and again when this window takes the review, and not on any other read. A storage that cannot list its keys is not asked.
- **S23.** The old list is merged per record on a cold read: an id we do not have is appended; otherwise the higher `rev` wins, then the later `updated_at`, and a tie is ours. A missing or non-number `rev` counts as 0 and a missing `updated_at` as the earliest. A list that is not an array, and entries that are not objects with an id, are ignored.
- **S24.** Only the window holding the review writes that merge down (each winner's own key, the index, the stamp), on its first read after taking the review. A refusal there is swallowed: the read still answers, and the next cold read tries again. A window not holding the review writes nothing by reading.
- **S25.** A write to the old list by a tab on an old bundle is seen on the next read when it moved that list's stamp, and at the latest when this window takes the review.
- **S26.** Every operation of the loud modules, given an empty review id, throws a `TypeError` that says a review id is needed.

### `store.ts`: `adopt`

- **S27.** `adopt(reviewId, records)` takes in the records that pass `validateItem`, are not drafts, are not held, have no queued event, were not removed since this page loaded, and are not a repeat within the list. It returns them in the order given and leaves the rest alone, including a held record the helper has older or newer words for.
- **S28.** Each one is stored as in S12, acknowledged at its own `rev`, and queues nothing.
- **S29.** Taking in k records costs one write of the acknowledged table, k record writes, one index write and one stamp write, in that order. Taking in none writes nothing (D8).
- **S30.** A refusal part way throws, and the records whose keys landed are found by the next read (S18).
- **S31.** A record removed on this page is not taken back in even when nothing is queued for it. The rule is per review and id, and lasts until the page is loaded again.
- **S32.** One record that fails `validateItem` is left out and the others still come in (D9).

### `outbox.ts`

- **S33.** One list at `lahe.outbox.v1:<review>`, stamped as in S5, written before `queueEvent` returns.
- **S34.** An event with a queued `event_id` replaces that entry in place.
- **S35.** An `item.content` event drops a queued `item.content` for the same item and the same `rev`, and goes to the back. Every other event is appended, and every other queued event stays: a different item, a different `rev`, and every lifecycle type.
- **S36.** The queue keeps its own copy of the event and of its `record`: what the caller does to either afterwards does not change what is queued. An event with no `event_id` throws a `TypeError` and nothing is written.
- **S37.** `acknowledge` drops exactly the ids named and keeps the order of the rest. When it drops nothing it writes nothing (D10).
- **S38.** A warm `pendingCount` is one storage read and no parse, whatever is queued. `pendingEvents` gives a new list each time.
- **S39.** A warm `queueEvent` parses nothing and makes two writes, the list and its stamp. The list is written whole, so its bytes grow with the events still unsent, as before ("Hot paths" in section 3).
- **S40.** A refused write throws, and the queue still says what is on disk.
- **S41.** A stored value that is not a list is an empty queue. Entries that are not objects with a non-empty `event_id` are left out (D12). An event type this bundle does not know stays queued.
- **S42.** Two stores over one storage see each other's queued and acknowledged events on the next read.

### `delivery-marks.ts`

- **S43.** `markAcknowledged(reviewId, id, rev)` records `rev` when the held record is at that `rev`, and does nothing otherwise. Recording what is already recorded writes nothing.
- **S44.** `acknowledgedRev` is the last `rev` the helper confirmed for the id, or `null`. **A later write of the record does not clear it** (D2).
- **S45.** The mark is never on the record itself.
- **S46.** `markRefused` keeps the failure per item, `refusedFor` gives it back after a reload, `clearRefused` drops it and writes nothing when there is none. An entry without a string `code` and `message` reads as `null`.
- **S47.** A stored table that is not an object is empty. Unreadable JSON in either table is loud (S3).

### `preferences.ts`: quiet, always

- **S48.** `lahe.ui.v1:<review>` holds exactly `{collapsed, pill, width, present, cards, filter}`, written whole. The default is `{collapsed: false, pill: null, width: null, present: false, cards: {}, filter: "all"}`. The same rules (S49) apply on the way in and on the way out.
- **S49.** `collapsed` and `present` are true only for `true`. `pill` is a corner (`left`/`right`, `top`/`bottom`) with two finite offsets of 0 or more, else `null`. `width` is a finite number above 0, not clamped, else `null`. `cards` keeps only ids whose value is `true`. `filter` is `comments` or `edits`, else `all`.
- **S50.** The send key is one key for every review, `lahe.sendkey.v1`: `mod_enter`, else `enter`. When storage refuses, the choice holds for as long as the page is open.
- **S51.** Hold is `lahe.held.v1:<review>`: `"1"`, or no key at all. Off removes the key. It is per review and survives a reload. `isHeld` is one storage read.
- **S52.** Seen replies are `lahe.seenreplies.v1:<review>`, an id to stamp map; entries that are not strings are dropped, and a value that is not an object is empty.
- **S53.** Nothing in this module throws, whatever storage throws or holds: reads give the default, writes are lost.

### `chips.ts` and `followup-drafts.ts`

- **S54.** `lahe.chips.v1:<review>` holds `{chips, dismissed}`. A write is loud. A read is quiet: unreadable JSON, a wrong shape, entries that are not objects and codes that are not strings are left out (D11).
- **S55.** `lahe.followups.v1:<review>` holds one text per record id, written before `writeFollowupDraft` returns, loud both ways. An absent or non-string text reads `""`; clearing one that is not there writes nothing; another review never sees it.

### `window-session.ts`

- **S56.** The window id is kept in session storage at `lahe.window.id.v1`: minted once as `win_...`, the same after a navigation in the tab. When session storage refuses, the id lasts for this page.
- **S57.** `rememberSessionSecret` keeps the helper's secret at `lahe.session.v1:<review>`, or drops it for `null`. `sessionSecretFor` gives it back, or `null`. Neither throws.

### `window-claim.ts`

- **S58.** With no Web Locks, or when the lock request itself fails, the claim is acquired with `unchecked: true`.
- **S59.** A free lock is taken and kept until `releaseWindow`; the claim is acquired with `unchecked: false`. The window records itself at `lahe.holder.v1:<review>` as `{window_id, since, path}`.
- **S60.** A lock held by a window with another id, or by an unknown one, refuses at once: `reason` is `This review is already open in <window>.`, and `failure` is `SECOND_WINDOW_REFUSED` with `<window>` as its detail.
- **S61.** A lock held while the recorded id is this window's own is a reload whose old page has not gone yet, or a duplicated tab. The page's **first** claim on that review waits up to 5,000 ms for the lock. Granted: acquired at that moment, with nothing more to wait for. Not granted: refused as in S60. A grant after the refusal is given back at once (D13).
- **S62.** A later claim from the same page never waits: when this page holds the lock it answers acquired without asking, and otherwise it asks once and takes the answer (D13).
- **S63.** `<window>` reads `the window on <short path>, open <elapsed phrase>`: `the window on docs/report.html, open for the last 4 minutes`; `the window on /` for a page at the root. A record with no path or no time leaves that part out. No readable record is `another window`.
- **S64.** The holder record never decides a claim's outcome or stops it: when it cannot be written, or holds unreadable JSON, the claim still settles (D14).
- **S65.** Taking the review drops the held records and looks again for unlisted ones (S22, S25).
- **S66.** `releaseWindow` gives the lock back and removes the holder record when it is this window's. Calling it twice, or without a claim, does nothing more.

### The `Store` object

- **S67.** `createStore()` returns a plain object whose members are own, writable function properties that use no `this`, plus `windowId`. A copy made with `Object.assign` or key by key works the same, and a caller may replace a member on it.
- **S68.** Its members are exactly: `windowId`, `read`, `readItem`, `write`, `remove`, `adopt`, `pendingEvents`, `pendingCount`, `queueEvent`, `acknowledge`, `markAcknowledged`, `acknowledgedRev`, `markRefused`, `clearRefused`, `refusedFor`, `isHeld`, `setHeld`, `readChips`, `writeChips`, `readUiPreferences`, `writeUiPreferences`, `readSendKey`, `writeSendKey`, `readSeenReplies`, `writeSeenReplies`, `readFollowupDraft`, `writeFollowupDraft`, `clearFollowupDraft`, `claimWindow`, `releaseWindow`, `sessionSecretFor`, `rememberSessionSecret`.
- **S69.** `shared` is one store made when the module loads.

### `installed-styles.ts`

- **S70.** `installedStylesFrom(json)` keeps the entries of `json.styles` whose `id` and `name` pass the contract's checks, drops the reserved id `international` and any repeat, and sorts by name, then id. A palette keeps its first six valid colours; a description is cut at 300 characters; anything else in the entry is dropped. Input that is not `{styles: [...]}` gives an empty list.
- **S71.** `styleIdFromHref` reads the id from an address ending `.lahe-styles/<id>/style.css`, with or without a query, and only a valid id. `isHouseSheetHref` is true for one ending `.lahe-doc-style.css`.
- **S72.** `fetchInstalledStyles` asks for `./.lahe-styles/index.json` against the page's base address, with `cache: "no-store"` and same-origin credentials, and answers one of three things: `list` with S70's styles; `none` when the server answered below 500 without a list, or the page is a `file:` page (then nothing is asked); `unanswered` when the request failed or the server answered 500 or above (D5).
- **S73.** While a request is in flight, asking again gives the same answer and sends nothing.
- **S74.** The house style is `international`, "International Style", with six valid colours.

### `style-request.ts`

- **S75.** `noteWords("sample", "Sample")` is `Use the Sample style for this page (lahe-style: sample).`; for `international` it is `Use the International Style for this page (lahe-style: international).` whatever the name. A bad id or name gives `null`.
- **S76.** `isWaiting(items, id)` is true when some item is a ready, unanswered note whose words carry `lahe-style: <id>` for exactly that id. Any reply, a rewording, a delete, a draft and a comment with the same words are each not waiting.

### `style-panel.ts`: what the button and dropdown say

- **S77.** Rows: International Style first, then the list. The document's own style has `inDocument`; the one shown has `checked`. Before the list has answered, a checked style that is not in it still gets a row.
- **S78.** Previewing: status `Previewing Sample. The document uses International Style.`, indicator `{state: "preview", text: "Previewing Sample"}`, `ask` `Ask the agent to use Sample`, `askId` the shown id, `back` true.
- **S79.** Waiting: status and indicator text `Sent to the agent. Waiting for it to add Sample to this page.`, or `... to return this page to International Style.` when going back; `ask` and `askId` null; `back` true.
- **S80.** Not previewing: status `The document uses Sample.`, no indicator, no ask, no back. `waiting` changes nothing.
- **S81.** A document style that is not installed: International is checked, the status is empty, and a note reads `This document asks for foo, which is not installed here. Showing International Style.` with the id as code.
- **S82.** A removed style: a note and an indicator `{state: "removed"}` reading `Textbook is no longer installed, so the page is back to its own style.`; the id, as code, stands in for a name nobody knows. A previewed style missing from a loaded list reads the same way and shows the document's style.
- **S83.** A loaded, empty list adds the note `Get more styles. Add one with lahe style add <folder>, or ask your agent to.`, whose first part links to `https://www.stclair.ai/lahe-styles.html`. Before the list has answered there is no such note.
- **S84.** Before the list has answered, a preview is named by the name it was stored with. With no known name, the status and the row use the id, and the indicator's text is `null`.

### `kept-style.ts`

- **S85.** One key per page of a review: `lahe.style.v1:<review>:<page path>`, the path read at call time. It holds `{"id": ..., "name": ...}`; the name is `null` when it fails the name check.
- **S86.** Reading gives `kept` (id, and a name or null), `none`, or `unreadable`. A bare id, as an older version stored it, is `kept` with no name. A bad id or unreadable JSON is `unreadable`.
- **S87.** Storage that is missing or throws reads `none` and loses writes; nothing throws.

### `style-preview.ts`: the preview's rules

- **S88.** `preview(id, {name, keepPosition})` asks the page for the style's sheet and changes nothing on screen until it has loaded. It keeps the choice in storage at once and tells `onChange`. On a page without the house style, or with a bad id, it resolves `{ok: false, reason: "not-available"}` and changes nothing.
- **S89.** When the sheet loads, the swap is made in that same task, before a paint: this sheet on, every other preview and the document's own style links off. The page never shows the house style between two previews.
- **S90.** The latest pick wins. A pick overtaken by another pick, by `back()` or by a clear resolves `{ok: false, superseded: true}` at once, without waiting for its sheet, and changes nothing if its sheet answers later.
- **S91.** Previewing the document's own style is `back()`. Previewing International needs no sheet and swaps at once.
- **S92.** A sheet that fails while another preview is on screen leaves that preview on, puts it back in storage, and resolves `{ok: false, failed: <id>}`. With no other preview, the page returns to the document's style, the stored choice goes, `removed()` gives `{id, name}`, and it resolves `{ok: false, removed: <id>}`.
- **S93.** A switch has settled once the page's fonts are ready: the reader is put back where they were (unless `keepPosition` is false), then `onSettled` and then `onChange` are told, and it resolves `{ok: true, shown, documentId, previewing}`. There is no time limit on the sheet or the fonts.
- **S94.** `back()` ends the preview, forgets the stored choice and any removed line, and turns the document's own links on.
- **S95.** `restore()` puts a kept preview back without moving the reader and returns `{landed}`, a promise that settles as `preview`'s does, or `null` when nothing was put back. A kept style the document now carries, and an unreadable one, are dropped from storage. A page without the house style restores nothing and drops nothing.
- **S96.** `dropMissing(name)` ends a preview the list no longer has as in S92. With no preview, or one of International, it does nothing.
- **S97.** `dismissRemoved()` clears the removed line and tells `onChange`. `previewName()` is the name the current preview came with, or `null`.
- **S98.** A listener that throws does not stop the others or the switch.
- **S99.** `info()` gives `{usesHouseStyle, documentId, shown, previewing, settled, stored, removed, previewLinks, disabledDocumentLinks}`; `stored` is the kept id or `null`.

### `page-styles.ts` and `reading-position.ts` (checked in a browser)

- **S100.** The page uses the house style when it has a `<style data-lahe-doc-style>` or a stylesheet link S71 calls the house sheet. The document's own style is the last style link that is not a preview, else `international`.
- **S101.** The preview link is marked as Lahe's own (`data-lahe` and `data-lahe-style-preview`), and goes after the house style, the document's style links and the preview on screen, so it wins the cascade as soon as it loads. The document's links are turned off by property; the page's markup is not changed.
- **S102.** `usesHouseStyle()`, `documentStyle()` and `shown()` run no selector over the page (D6).
- **S103.** The reader's place is the finest visible block near the top of the window that is not sticky, fixed or Lahe's own, and how far below the top it sits; when no block is found there, the first visible one of the page's blocks. Restoring scrolls so that same element sits at the same height; an element no longer on the page moves nothing.

### On the page (`index.js`)

- **S104.** When the style list goes unanswered, the panel keeps the list it had, a preview stays on, its stored choice stays, and nothing says "no longer installed" (D5).
- **S105.** While no preview is on, a keystroke in a comment runs no selector for stylesheets and reads no records for the style panel (D6).
- **S106.** Taking a review whose lock this page already holds answers at once, so "Review here instead" goes straight to the helper (D13).

### Bridges

- **S107.** `window.LAHE.store` and the forwarder at `src/layer/store.js` hold exactly `createStore` and `shared`.
- **S108.** `window.LAHE.styleSwitch` and the forwarder at `src/layer/style_switch.js` hold exactly `HOUSE_ID`, `HOUSE_NAME`, `WORDS`, `createStyleSwitch`, `isHexColour`, `isWaiting`, `noteWords` and `panelView`. Both are plain, writable objects.

## 3. Hot paths, time limits and stored data

### Hot paths

n is the records in the review, q the unsent events, k the records in one operation. "Fixed" means it does not grow with any of them.

| Operation | Old cost | New bound | Statement |
| --- | --- | --- | --- |
| Keystroke: `write` | Record key and stamp, **plus a parse of the whole acknowledged table (grows with n)**, plus a rewrite of it on the first keystroke after each acknowledged flush | Two writes, two or three short reads, no parse. Fixed | S10, S14 |
| Keystroke: `queueEvent` | One write of the whole list (grows with q), one stamp | The same. Growth with q kept, see below | S39 |
| Keystroke: `read` by `index.js` | Two stamp reads, one-level copy of every record (grows with n) | The same; no storage read or parse per record. The caller should ask for one record; that is `index.js`'s slice (B12 of the browser chain) | S15 |
| Keystroke in a comment: the style panel | Three or four selector walks of the page, and another copy of every record | None while no preview is on. While one is: no selector walk, one `read` | S102, S105 |
| Keystroke when storage is full | The refused write dropped the held copy, so the next read parsed the whole review and scanned every key | The held copy stays. Fixed | S17 |
| Poll tick: `pendingCount`, `isHeld` | One read each | The same | S38, S51 |
| Flush answer: `markAcknowledged` | One table parse per accepted event; a write when the `rev` is new | The same per event; far fewer writes, because a keystroke no longer clears the mark | S43 |
| `adopt` of k records | k times: record, index, stamp, and the acknowledged table parsed twice and written (k times n) | S29's k + 3 writes | S29 |
| Cold read | Every record parsed once, and up to three times when another tab keeps writing | Once | S7 |
| Page load: unlisted scan | Every key on the origin, once, and once more on taking the review | The same | S22 |
| Card repaint while Hold is on | The rail copies the queue and searches it, per card | Not this slice's; the rail (B6) should ask once per refresh. Noted for its spec | |

**The whole-list outbox.** With the helper away or Hold on, every keystroke writes every unsent event again. One key per event would fix it, as it did for the records, but old bundles in long-open tabs share this key, so it needs its own spec. Not fixed here; recommend a board row (open question 5). It does not get worse: S39 is counted in a test.

**The large-review pin.** `test/browser/large_review.spec.js` keeps every case. The builder adds one: ten keystrokes in a comment box on that page read no `lahe.acked.v1:` key, run no page-wide query whose selector names `stylesheet` or `data-lahe-doc-style`, and write only this comment's record key, the review's stamp, the outbox and its stamp. It counts by wrapping `Storage.prototype` and `Document.prototype` as the spec's other counters do.

### Time limits, retries and polls

On a slow machine with nothing wrong, work must finish rather than be dropped and repeated.

| Limit | Old | Verdict |
| --- | --- | --- |
| Wait for a reloading page's lock (`RECLAIM_DEADLINE_MS`) | 1,500 ms | **Changed to 5,000 ms, first claim only** (D13). On a loaded Mac the old page can take longer than 1.5 s to go; the reload then opens read-only and says the review is open in another window, and stays so until the helper gives it back. The cost: a duplicated tab learns it is read-only after 5 s instead of 1.5 s. Records are one key each, so two tabs typing in that gap do not overwrite each other's comments. `duplicate_tab.spec.js` waits up to 10 s for the verdict, so it still passes |
| Re-reads of a value while its stamp moves (`READ_ATTEMPTS`) | 3 | **Removed** (D3). Under load it parsed the whole review up to three times and then kept nothing |
| The style list request | none | Kept without a limit. One at a time (S73); a failure is no longer read as "nothing installed" (D5) |
| A preview's stylesheet, and the fonts | none | Kept: it waits for the real load or error |
| `STYLE_RESTORE_WAIT_MS` in `index.js` | 1,500 ms | Not this slice's. After a reload with a slow stylesheet it puts the reader back before the styled layout exists. Noted for B12's spec: wait for `landed`, which always settles |

There is no retry and no poll left in the slice.

### Old stored data, and an old-against-new run

The builder writes a throwaway script outside the repo that builds a storage from each row, gives one copy to the old `store.js` (from the commit this branch starts at) and one to the new, runs the same calls, and compares results and the storage afterwards. Use a seeded random mix of the rows as well, at least 2,000 storages, with two stores interleaved over each. It counts `getItem`, `setItem` and `JSON.parse` for each side. Its counts go in the slice record. Expected differences are the D rows named here; anything else is a finding.

| Feed | Expected |
| --- | --- |
| Old whole list with and without its stamp; with doubled page-check notes; entries missing `rev`, `updated_at` or `created_at`; `rev` 0; null and string entries; not an array | same. A string `rev` counts as 0 in the new one (S23) |
| Old list and own keys together, each newer in turn, and tied | same |
| Index: `null`, `[]`, a string; repeated, empty and number ids; ids with no record; `removed` ids the old list has and has not | same |
| Records not listed; listed records whose stored `id` differs or is missing | the first same; the second left out (D12) |
| Unreadable JSON in the index, a record, the old list, the outbox, the acknowledged and refused tables, follow-up drafts | both throw |
| Unreadable JSON, or null and string entries, in the chips | old throws or returns them; new leaves them out (D11) |
| Acknowledged and refused tables that are arrays, strings, `null` | same reads |
| Outbox entries from older versions without `record`; `null` entries; entries without `event_id` | the first same; the others left out, where the old one threw (D12) |
| Rail preferences: every S49 field wrong in each way; a missing `filter` or `cards` (older versions) | same, except a string offset or width, which the old one turned into a number |
| Seen replies and Hold: junk values | same |
| Remove a record, then `adopt` it, then write it again, then `adopt` after a reload | same |
| `adopt` lists with drafts, repeats, held ids, invalid records | same, except an invalid one no longer stops the rest (D9) |
| A refusal at each write in turn, by key prefix | same disk; new sees S17 and S18 |
| Every storage method throwing; a storage without `key` and `length` | quiet modules same |
| Kept styles: `{id, name}`, a bare id, a bad id, a bad name, unreadable | same |
| 5,000 random `panelView` states built from valid ids | same |

### Every string check that becomes a union

`ActiveFilter` (`all`, `comments`, `edits`); `SendKey` (`enter`, `mod_enter`); the pill's `left`/`right` and `top`/`bottom`; the claim's outcome (acquired or refused, in place of a boolean beside four nullable fields); the style list's answer (`list`, `none`, `unanswered`); the kept style (`kept`, `none`, `unreadable`, in place of an object, `null` or `""`); the button's mark (`preview`, `waiting`, `removed`); a note's part (`text`, `code`, `kbd`, `link`); a switch's result; the document's style id (`StyleId | "international"`); the listener kinds (`settled`, `change`).

## 4. Module design

### Rules every module follows

- Erasable syntax, named exports only, no `as` other than `as const`, no `!`, no `any`, no exported `let`, no top-level `await`. Each file opens with only its header (section 9).
- **One guard per boundary.** A value parsed from storage or the network is `unknown` until one function narrows it. Do not repeat the check in callers.
- **`Store` members are function properties, not methods** (`read: (reviewId: string) => Item[]`), because `index.js` copies them one by one and passes some bare (S67).
- **Ports where a fake is enough, DOM types where the browser is needed.** Everything in `storage/` and the first five `rail/` modules take ports and are tested in Node. `page-styles.ts` and `reading-position.ts` take `Document` and `Window` and are tested by the browser specs. `style-switch.ts` is only wiring.
- **Imports.** `storage/`: contract `failures`, `record`, `item-check`, `events`, `json-object`; domain `item-status`, `mint`, `page-check`, `page-identity` (`shortPath`), `elapsed`. `rail/`: contract `style-rules`, `markers`, `record`, `json-object`; domain `item-status`; storage's `browser-storage.ts`. All are `.ts` on main. `storage/merge.ts` is not imported.

### `storage/`

```ts
// browser-storage.ts
export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
export interface ListableStorage extends StoragePort {
  readonly length?: number;
  key?(index: number): string | null;
}
export type PageStorageName = "localStorage" | "sessionStorage";
export function memoryStorage(): ListableStorage;
export function pageStorage(name: PageStorageName): ListableStorage;

// stored-json.ts
export class StorageRefused extends Error { readonly failure: Failure }
export function readJson(storage: StoragePort, key: string): unknown;
export function writeText(storage: StoragePort, key: string, text: string): void;
export function writeJson(storage: StoragePort, key: string, value: unknown): void;

// stamps.ts
export interface Stamps {
  current: (key: string) => string | null;
  move: (key: string) => string;
}
export function createStamps(storage: StoragePort): Stamps;

// item-store.ts
export interface ItemStore {
  read: (reviewId: string) => Item[];
  readItem: (reviewId: string, id: string) => Item | null;
  put: (reviewId: string, items: readonly Item[]) => void;
  remove: (reviewId: string, id: string) => boolean;
  holdReview: (reviewId: string) => void;
  releaseReview: (reviewId: string) => void;
}
export function createItemStore(storage: ListableStorage, stamps: Stamps): ItemStore;

// outbox.ts
export interface QueuedEvent { readonly event_id: string; readonly [field: string]: unknown }
export interface Outbox {
  events: (reviewId: string) => QueuedEvent[];
  count: (reviewId: string) => number;
  queue: (reviewId: string, event: QueuedEvent) => void;
  acknowledge: (reviewId: string, eventIds: readonly string[]) => void;
}
export function createOutbox(storage: StoragePort, stamps: Stamps): Outbox;

// delivery-marks.ts
export interface DeliveryMarks {
  confirm: (reviewId: string, records: readonly Pick<Item, "id" | "rev">[]) => void;
  confirmedRev: (reviewId: string, id: string) => number | null;
  refuse: (reviewId: string, id: string, refusal: Failure) => void;
  clearRefusal: (reviewId: string, id: string) => void;
  refusalFor: (reviewId: string, id: string) => Failure | null;
}
export function createDeliveryMarks(storage: StoragePort): DeliveryMarks;

// preferences.ts
export const ACTIVE_FILTER: { readonly ALL: "all"; readonly COMMENTS: "comments"; readonly EDITS: "edits" };
export type ActiveFilter = (typeof ACTIVE_FILTER)[keyof typeof ACTIVE_FILTER];
export const SEND_KEY: { readonly ENTER: "enter"; readonly MOD_ENTER: "mod_enter" };
export type SendKey = (typeof SEND_KEY)[keyof typeof SEND_KEY];
export interface PillSpot {
  readonly h: "left" | "right"; readonly x: number;
  readonly v: "top" | "bottom"; readonly y: number;
}
export interface RailPreferences {
  readonly collapsed: boolean;
  readonly pill: PillSpot | null;
  readonly width: number | null;
  readonly present: boolean;
  readonly cards: Readonly<Record<string, true>>;
  readonly filter: ActiveFilter;
}
export interface Preferences {
  isHeld: (reviewId: string) => boolean;
  setHeld: (reviewId: string, held: boolean) => void;
  readUiPreferences: (reviewId: string) => RailPreferences;
  writeUiPreferences: (reviewId: string, value: RailPreferences) => void;
  readSendKey: () => SendKey;
  writeSendKey: (value: SendKey) => void;
  readSeenReplies: (reviewId: string) => Record<string, string>;
  writeSeenReplies: (reviewId: string, marks: Readonly<Record<string, string>>) => void;
}
export function createPreferences(storage: StoragePort): Preferences;

// chips.ts
export interface StoredChips { readonly chips: readonly JsonObject[]; readonly dismissed: readonly string[] }
export interface ChipStore {
  readChips: (reviewId: string) => StoredChips;
  writeChips: (reviewId: string, value: StoredChips) => void;
}
export function createChipStore(storage: StoragePort): ChipStore;

// followup-drafts.ts
export interface FollowupDrafts {
  readFollowupDraft: (reviewId: string, itemId: string) => string;
  writeFollowupDraft: (reviewId: string, itemId: string, text: string) => void;
  clearFollowupDraft: (reviewId: string, itemId: string) => void;
}
export function createFollowupDrafts(storage: StoragePort): FollowupDrafts;

// window-session.ts
export interface WindowSession {
  readonly windowId: string;
  sessionSecretFor: (reviewId: string) => string | null;
  rememberSessionSecret: (reviewId: string, secret: string | null) => void;
}
export function createWindowSession(storage: StoragePort): WindowSession;

// window-claim.ts
export interface LockPort {
  request(
    name: string,
    options: { readonly ifAvailable?: boolean },
    granted: (lock: unknown) => Promise<void> | null
  ): Promise<unknown>;
}
export interface WindowHolder { readonly window_id: string; readonly since: string | null; readonly path: string | null }
export type WindowClaim =
  | { readonly acquired: true; readonly holder: WindowHolder; readonly failure: null; readonly reason: null; readonly unchecked: boolean }
  | { readonly acquired: false; readonly holder: WindowHolder | null; readonly failure: Failure; readonly reason: string; readonly unchecked: false };
export interface WindowClaimPorts {
  readonly storage: StoragePort;
  readonly locks: LockPort | null;
  readonly windowId: string;
  readonly onTaken: (reviewId: string) => void;
}
export interface WindowClaims {
  claimWindow: (reviewId: string) => Promise<WindowClaim>;
  releaseWindow: (reviewId: string) => void;
}
export const RELOAD_WAIT_MS: 5000;
export function createWindowClaims(ports: WindowClaimPorts): WindowClaims;

// store.ts
export interface StoreOptions {
  readonly backing?: ListableStorage;
  readonly sessionBacking?: StoragePort;
  readonly locks?: LockPort | null;
}
export interface Store extends Preferences, ChipStore, FollowupDrafts, WindowSession, WindowClaims {
  read: ItemStore["read"];
  readItem: ItemStore["readItem"];
  write: (reviewId: string, item: Item) => Item;
  remove: ItemStore["remove"];
  adopt: (reviewId: string, records: readonly unknown[]) => Item[];
  pendingEvents: Outbox["events"];
  pendingCount: Outbox["count"];
  queueEvent: Outbox["queue"];
  acknowledge: Outbox["acknowledge"];
  markAcknowledged: (reviewId: string, id: string, rev: number) => void;
  acknowledgedRev: DeliveryMarks["confirmedRev"];
  markRefused: DeliveryMarks["refuse"];
  clearRefused: DeliveryMarks["clearRefusal"];
  refusedFor: DeliveryMarks["refusalFor"];
}
export function createStore(options?: StoreOptions): Store;
export const shared: Store;

// src/contract/item-check.ts (one more export; review/export.ts uses it)
export function isValidItem(value: unknown): value is Item;
```

Design notes the builder needs:

- **The item store's one writer is `put`.** `write` is `put` of one record; `adopt` is `put` of k. For each record it writes the key; then the index when an id is new or came back from `removed`; then it moves the stamp. Write first and change the held state after: a refusal on the first record then leaves everything as it was (S17), and any later refusal drops the held state and allows one more scan for unlisted records (S18). There is no undo to write.
- **`remove`** computes the next index, writes it, and only then changes the held state (S19).
- **Held state** per review: the ordered records by id (a `Map` keeps creation order), the ids the index lists, `removed`, the ids the old list carries, the winners not yet written down, and the two stamps it was read under.
- **A record out of storage** is narrowed by one guard, `isStoredItem(value: unknown, id: string): value is Item`: an object whose `id` is `id`. It is looser than `validateItem` on purpose. Records from older versions miss fields the current check wants, and refusing them would hide the reviewer's work. Its test reads back a record without `thread` and `after_history`.
- **`removedHere`** (S31) is a `Set` inside `createStore`, filled by the store's `remove`.
- **`adopt`** confirms first, then puts (S29), so a refusal between the two leaves a mark for a record we do not have, which nothing reads, instead of a record nobody marked.
- **The claim** starts from `locks.request(name, {ifAvailable: true}, ...)` in every case, the shape both the browser and the old test stand-ins take; the waiting request passes `{}`. Settle from the callback; a rejected `request` settles as S58. The wait uses the global `setTimeout`, so a test drives it with `node:test`'s mock timers; there is no `reclaimMs` option.
- **The holder record's path** is the page's `location.pathname`, or `null` with no page. `claimWindow` loses its second argument: no caller passes one.
- `navigator.locks` is missing on a page served over plain `http` from anywhere but this machine; that is S58, not an error.

### `rail/`

```ts
// installed-styles.ts
export type DocumentStyleId = StyleId | typeof RESERVED_ID;
export interface InstalledStyle {
  readonly id: StyleId; readonly name: StyleName;
  readonly description: string; readonly palette: readonly HexColour[];
}
export type StyleList =
  | { readonly answer: "list"; readonly styles: readonly InstalledStyle[] }
  | { readonly answer: "none" | "unanswered"; readonly styles: readonly [] };
export interface ListRequest { readonly cache: "no-store"; readonly credentials: "same-origin" }
export interface ListResponse { readonly ok: boolean; readonly status: number; json: () => Promise<unknown> }
export interface ListPorts {
  readonly baseAddress: () => string;
  readonly fetch: (address: string, request: ListRequest) => Promise<ListResponse>;
}
export const HOUSE_PALETTE: readonly string[];
export function installedStylesFrom(json: unknown): InstalledStyle[];
export function createStyleList(ports: ListPorts): () => Promise<StyleList>;
export function styleIdFromHref(href: string | null): StyleId | null;
export function isHouseSheetHref(href: string | null): boolean;

// style-request.ts
export function noteWords(id: string, name: string): string | null;
export function isWaiting(items: readonly Item[], id: DocumentStyleId): boolean;

// style-panel.ts
export const WORDS: { /* the sentences of S77 to S84, and TITLE, IN_DOCUMENT, BACK, CLOSE */ };
export interface RemovedStyle { readonly id: DocumentStyleId; readonly name: StyleName | null }
export interface PanelState {
  readonly shown: DocumentStyleId; readonly documentId: DocumentStyleId;
  readonly list: readonly InstalledStyle[]; readonly listLoaded: boolean;
  readonly waiting: boolean; readonly removed: RemovedStyle | null;
  readonly knownNames: Readonly<Record<string, StyleName>>;
}
export type NotePart =
  | { readonly text: string } | { readonly code: string } | { readonly kbd: string }
  | { readonly link: string; readonly text: string };
export type StyleMark =
  | { readonly state: "preview"; readonly text: string | null }
  | { readonly state: "waiting" | "removed"; readonly text: string };
export interface PanelRow {
  readonly id: DocumentStyleId; readonly name: string; readonly description: string;
  readonly palette: readonly string[]; readonly inDocument: boolean; readonly checked: boolean;
}
export interface PanelView {
  readonly status: string; readonly indicator: StyleMark | null;
  readonly ask: string | null; readonly askId: DocumentStyleId | null; readonly back: boolean;
  readonly rows: readonly PanelRow[]; readonly notes: readonly (readonly NotePart[])[];
}
export function panelView(state: PanelState): PanelView;

// kept-style.ts
export type KeptStyleReading =
  | { readonly state: "kept"; readonly id: DocumentStyleId; readonly name: StyleName | null }
  | { readonly state: "none" | "unreadable" };
export interface KeptStyle { read: () => KeptStyleReading; write: (id: DocumentStyleId, name: StyleName | null) => void; clear: () => void }
export function createKeptStyle(storage: () => StoragePort | null, reviewId: string, pagePath: () => string): KeptStyle;

// style-preview.ts
export interface PreviewSheet { readonly id: StyleId; drop: () => void }
export interface PageStyles {
  usesHouseStyle: () => boolean;
  documentStyle: () => DocumentStyleId;
  load: (id: StyleId, answered: (loaded: boolean) => void) => PreviewSheet;
  show: (sheet: PreviewSheet | null) => void;
  showDocument: () => void;
  fontsReady: () => Promise<void>;
  marks: () => { readonly previewLinks: number; readonly disabledDocumentLinks: number };
}
export interface ReadingPositions<P> { capture: () => P | null; restore: (position: P | null) => void }
export type SwitchResult =
  | { readonly ok: true; readonly shown: DocumentStyleId; readonly documentId: DocumentStyleId; readonly previewing: boolean }
  | { readonly ok: false; readonly superseded: true }
  | { readonly ok: false; readonly failed: StyleId }
  | { readonly ok: false; readonly removed: DocumentStyleId }
  | { readonly ok: false; readonly reason: "not-available" };
export interface PreviewPorts<P> {
  readonly page: PageStyles; readonly positions: ReadingPositions<P>; readonly kept: KeptStyle;
  readonly nameOf: (id: DocumentStyleId) => string | null;
}
export interface StyleInfo {
  readonly usesHouseStyle: boolean; readonly documentId: DocumentStyleId; readonly shown: DocumentStyleId;
  readonly previewing: boolean; readonly settled: boolean; readonly stored: DocumentStyleId | null;
  readonly removed: RemovedStyle | null;
  readonly previewLinks: number; readonly disabledDocumentLinks: number;
}
export interface StylePreview {
  usesHouseStyle: () => boolean;
  documentStyle: () => DocumentStyleId;
  shown: () => DocumentStyleId;
  isPreviewing: () => boolean;
  previewName: () => StyleName | null;
  removed: () => RemovedStyle | null;
  preview: (id: string, how?: { readonly name?: string | null; readonly keepPosition?: boolean }) => Promise<SwitchResult>;
  back: () => Promise<SwitchResult>;
  restore: () => { readonly landed: Promise<SwitchResult> | null };
  dropMissing: (name: string | null) => void;
  dismissRemoved: () => void;
  onSettled: (listener: () => void) => void;
  onChange: (listener: () => void) => void;
  info: () => StyleInfo;
}
export function createStylePreview<P>(ports: PreviewPorts<P>): StylePreview;

// page-styles.ts, reading-position.ts: DOM types
export function createPageStyles(doc: Document): PageStyles;
export interface ReadingPosition { readonly el: Element; readonly offset: number }
export function createReadingPositions(win: Window, blocks: () => readonly Element[]): ReadingPositions<ReadingPosition>;

// style-switch.ts
export { RESERVED_ID as HOUSE_ID, RESERVED_NAME as HOUSE_NAME, isHexColour } from "../../../contract/style-rules.ts";
export interface StyleSwitchOptions {
  readonly document: Document; readonly window: Window; readonly reviewId: string;
  readonly pagePath: () => string;
  readonly blocks: () => readonly { readonly el: Element }[];
  readonly nameOf: (id: DocumentStyleId) => string | null;
}
export interface StyleSwitch extends StylePreview { fetchList: () => Promise<StyleList> }
export function createStyleSwitch(options: StyleSwitchOptions): StyleSwitch;
```

Design notes:

- **`load` answers from the link's own event, not from a promise it resolves later.** The swap has to run in the load event's task (S89). `answered` is never called after `drop()`.
- **`page-styles.ts` keeps two live collections**, `getElementsByTagName("link")` and `("style")`, made once, and filters them. The browser keeps them current, so S102 holds without a cache of our own. `rel` is compared without case, as the old selector did.
- **`reading-position.ts`** keeps the old probe: a few points down the top of the window, `elementsFromPoint`, the nearest fine block, skipping what is pinned; then the first visible of `blocks()`. The old fallback list of page blocks, for a switch made without `blocks`, goes: `index.js` always passes it.
- `preview`'s `name` comes from `index.js` as a string or null and is checked with `isStyleName` once, on the way in.

### What was compiled

Every signature in this section, as declarations, type-checked in a throwaway file under this repo's base compiler options with the DOM library, with no cast at a boundary: `window.localStorage` as `ListableStorage`; `navigator.locks` as `LockPort`; `window.fetch` as the list port's `fetch`; the whole `Store` as the store `createExport` and `createChoices` take; and `createStylePreview` over `createPageStyles(document)` and `createReadingPositions(window, ...)`, which infers its position type. An earlier pass also checked `StorageRefused` through `isStorageQuota`, the contract's `WireEvent` as `QueuedEvent`, and `markChrome` on a real link. The bodies are not written, so nothing is proved about them.

### Bridges

| Manifest `LAYER_FILES`, in place | New `path` | `modules` | `registers` |
| --- | --- | --- | --- |
| `src/layer/store.js` | `src/browser/review-layer/storage/store.ts` | | `["store"]` |
| `src/layer/style_switch.js` | `src/browser/review-layer/rail/style-switch.ts` | `rail/style-switch.ts`, `rail/style-panel.ts`, `rail/style-request.ts` | `["styleSwitch"]` |

`owner: "TypeScript B2"`, with `why` saying what each module is and needs. Two `FORWARDERS`: `src/layer/store.js` (`module.exports = Object.assign({}, require("../browser/review-layer/storage/store.ts"));`) and `src/layer/style_switch.js`, which assigns the three modules. Both old paths are required in Node (`index.js`, `overlay.js`, `comments.js`, `editing.js`, `sync.js`'s tests, two scripts), so both need one.

`test/unit/layer_leaves_bridge.test.js` gains the two names with S107's and S108's lists.

`shared` stays only because `comments.js` and `editing.js` fall back to it; it goes when B10 and B11 of the browser chain convert those two. It mints the window id at load, as today; `index.js`'s own store reads the same id.

### Exported names that change

| Old | New | Callers to edit |
| --- | --- | --- |
| `store`: the twelve key prefixes, module-level and instance `keyFor` | removed. No source reads them. Tests spell the key, because the key is what older bundles share | `rail-harness.js` (2), `rail_preferences.test.js` (2), `card_collapse.test.js` (2), `storage_quota_typing.test.js` (1) |
| instance `mergeWithHelper` | removed. No source calls it | `sync_client.test.js` line 276 |
| instance `writeDraft`, `reviews`, `readHolder`, `refusalFailure`, `describeHolder` | removed. No source calls them | `bundle_registration.spec.js` line 46: seed `lahe.holder.v1:r` with another window's record, claim with a lock stand-in that refuses, and read `failure.detail`; the words asserted do not change |
| instance `writeRevision` | removed | `done_tab_replies.test.js` line 186: `store.write(REVIEW, record.bumpRev(item, {...}))` |
| claim fields `reclaimed`, `windowId`; `claimWindow`'s second argument; options `windowId`, `reclaimMs` | removed | none that stay |
| values returned by `queueEvent`, `acknowledge`, `markAcknowledged`, `markRefused`, `clearRefused`, `writeChips`, `setHeld`, `writeUiPreferences`, `writeSendKey`, `writeSeenReplies`, `writeFollowupDraft`, `clearFollowupDraft`, `releaseWindow`, `rememberSessionSecret` | nothing returned. No source reads one | none that stay |
| `styleSwitch.HOUSE_PALETTE`, `PALETTE_MAX`, `PREVIEW_ATTR`, `STORAGE_PREFIX`, `LIST_URL`, `isStyleId`, `isStyleName`, `sanitizeList`, `markerIdOf`, `storageKey`, `encodeStored`, `decodeStored`, `styleIdFromHref`, `isHouseSheetHref`, `noteText` | private, or exported only between the new modules | none |
| options `storage`, `onSettled`, `onChange` of `createStyleSwitch`; `info().previewId`, `info().key` | removed. Nobody passes or reads them | none |
| `fetchList()`'s `{ok, styles}` | `StyleList` | `index.js` `loadStyleList` (D5) |

### The two edits in `index.js`

1. `loadStyleList`: when `got.answer === "unanswered"`, return `got` before touching `styleList` (S104).
2. `comments.onChange(...)` calls `refreshStylePanel()` only when `styleSwitch.isPreviewing()`, and `refreshStylePanel` works out `waiting` only then too (S105). `panelView` ignores `waiting` without a preview, so nothing on screen changes.

### Callers

| Caller | Uses | Breaks? |
| --- | --- | --- |
| `src/layer/index.js` | `createStore()`; `claimWindow` (the takeover); `adopt`; `pendingEvents`, `read`, `readItem`, `write`; a copy of every member (`pageScoped`); `styleSwitch.HOUSE_ID`, `HOUSE_NAME`, `noteWords`, `isWaiting`, `panelView`, `createStyleSwitch` and the instance's `usesHouseStyle`, `documentStyle`, `shown`, `isPreviewing`, `previewName`, `removed`, `preview`, `back`, `restore`, `dismissRemoved`, `dropMissing`, `fetchList`, `onSettled`, `onChange`, `info` | the two edits above |
| `src/layer/sync.js` | `windowId`, `claimWindow`, `releaseWindow`, `sessionSecretFor`, `rememberSessionSecret`, `queueEvent`, `acknowledge`, `markAcknowledged`, `acknowledgedRev` (only against `null`), `markRefused`, `clearRefused`, `refusedFor`, `pendingCount`, `pendingEvents`, `isHeld` | no |
| `src/layer/overlay.js` | `isHeld`, `setHeld`, `readChips`, `writeChips`, `readUiPreferences`, `writeUiPreferences`, `readSendKey`, `writeSendKey`, `pendingEvents`, `readItem`; `styleSwitch.WORDS`, `isHexColour` | no |
| `src/layer/tab_done.js` | `read`, `readItem`, `write`, `queueEvent`, `readSeenReplies`, `writeSeenReplies`, the three follow-up draft members | no |
| `src/layer/tab_active.js` | the follow-up draft members, `isHeld`, `readSendKey` | no |
| `src/layer/comments.js` | `shared`; `read`, `readItem`, `write`, `remove` (reads its boolean), `isHeld`, `readSendKey` | no |
| `src/layer/editing.js` | `shared`; `read`, `readItem`, `write`, `remove` | no |
| `review/export.ts`, `review/choices.ts` | `read`; `read`, `write` | no; compiled against `Store` |
| `scripts/measure_draft_write_cost.js`, `measure_idle_requests.js` | `createStore({backing, locks: null})`, `createStore({locks: null})`, `pendingEvents` | no |
| `test/fixtures/assets/` `cp2-mid-boot.js`, `editing-boot.js`, `rail-harness.js`, `replay-boot.js` | `LAHE.store.createStore()` | `rail-harness.js` only (the two prefixes) |

`mergeWithHelper` had no caller outside two tests, so no reconnect has merged a held record with the helper's copy; replies arrive by the poll. Removing it changes nothing a person sees.

### Test plan

New files under `test/unit/browser/review-layer/`. One shared fake, `support/fake-storage.ts`: a storage that records reads and writes, refuses by key prefix, and runs a hook after a write so a second store can read mid-write.

| Test file | Statements | Notes |
| --- | --- | --- |
| `storage/browser-storage.test.ts` | S1 to S4 | A global whose `localStorage` getter throws, put back afterwards |
| `storage/item-store.test.ts` | S5 to S26 | Through `createStore`, not `createItemStore`, so it survives a redesign. S14 and S15 **count** reads, writes and `JSON.parse` calls at 1 and at 500 records and compare the two; never a timing. S7 has the other store write inside the read |
| `storage/adopt.test.ts` | S27 to S32 | S29 counts writes for 1 and 100 records |
| `storage/outbox.test.ts` | S33 to S42 | S38 and S39 count at 1 and 500 queued events |
| `storage/delivery-marks.test.ts` | S43 to S47 | |
| `storage/preferences.test.ts` | S48 to S53 | |
| `storage/chips-and-drafts.test.ts` | S54, S55 | |
| `storage/window-claim.test.ts` | S56 to S66 | A lock stand-in that can be free, held, or freed later; mock timers for S61. S58's failing request, S64's refused and unreadable holder record |
| `storage/store.test.ts` | S67 to S69 | S67 copies a store member by member and replaces `write` on it |
| `rail/installed-styles.test.ts` | S70 to S74 | |
| `rail/style-request.test.ts` | S75, S76 | |
| `rail/style-panel.test.ts` | S77 to S84 | |
| `rail/kept-style.test.ts` | S85 to S87 | |
| `rail/style-preview.test.ts` | S88 to S99 | A fake `PageStyles` whose sheets answer when the test says so and which records what is on screen after each step. S89 and S90 were provable only in a browser before |
| `contract/item-check.test.ts` (C3's) | `isValidItem` | One case: true for a valid record, false for one missing `kind` |
| `layer_leaves_bridge.test.js` | S107, S108 | |
| browser specs (section 7) | S100 to S106 and the integration | S104: a new case in `style_switcher.spec.js` that fails the list request with a preview on. S105: the new case in `large_review.spec.js`. S106: S62's unit case counts the lock requests and timers of a second claim (none); `takeover_walk.spec.js` presses the real button |

## 5. Old tests, mapped

Rows are the top-level `test(...)` calls in the old files, listed by a script. **107 cases: 77 move to the new files, 26 stay in JavaScript (6 of them edited), 4 are dropped.** Two of those lose the half that tested the removed merge (`store_item_cache` 145, `sync_client` 276). Both halves tested `mergeWithHelper`, which nothing calls.

Files that move with `git mv` and are then rewritten: `store_per_item.test.js` and `store_item_cache.test.js` into `storage/item-store.test.ts` (move the larger, fold the other in), `outbox_coalescing.test.js`'s eleven into `storage/outbox.test.ts`, `send_key.test.js` into `storage/preferences.test.ts`, `page_scope.test.js` into `storage/window-claim.test.ts`, `style_switch.test.js`'s nineteen into the `rail/` files. A file with nothing left is on the slice record's cleanup list, not deleted by the builder; if `git mv` cannot take it, empty it to its header and say so.

| File (`test/unit/`, `.test.js`) | Line | Test | Statement | What happens |
| --- | --- | --- | --- | --- |
| `store_per_item` | 126 | a keystroke writes one item key and the review's stamp, nothing else | S10, S14 | `item-store.test.ts` |
| `store_per_item` | 142 | creating an item writes its key, then the index, then the stamp | S9 | `item-store.test.ts` |
| `store_per_item` | 150 | creation order survives a reload, and a keystroke does not move an item | S13 | `item-store.test.ts` |
| `store_per_item` | 166 | a crash between the item key and the index loses nothing | S18, S22 | `item-store.test.ts` |
| `store_per_item` | 187 | a removed item is gone from every store, and its key with it | S19 | `item-store.test.ts` |
| `store_per_item` | 208 | two store instances over one storage see each other's writes | S16 | `item-store.test.ts` |
| `store_per_item` | 235 | the old whole-list key is merged by the tab holding the lock, and never deleted | S8, S24 | `item-store.test.ts` |
| `store_per_item` | 253 | a read-only tab shows the old key's items and writes nothing | S24 | `item-store.test.ts` |
| `store_per_item` | 263 | per item, the newer of the two copies wins: by revision, then by updated_at | S23 | `item-store.test.ts` |
| `store_per_item` | 283 | an item the reviewer deleted does not come back from the old key | S20 | `item-store.test.ts` |
| `store_per_item` | 297 | an id written again is no longer removed, and survives a reload | S20 | `item-store.test.ts` |
| `store_per_item` | 325 | writing the index drops a removed id the old whole-list key no longer holds | S20 | `item-store.test.ts` |
| `store_per_item` | 350 | an old-bundle unload write after migration still lands | S25, S24 | `item-store.test.ts` |
| `store_per_item` | 370 | an old-bundle write with no stamp lands when the next tab takes the lock | S25, S65 | `item-store.test.ts` |
| `store_per_item` | 386 | a window taking the lock scans again for an item key the index never listed | S22, S65 | `item-store.test.ts` |
| `store_item_cache` | 102 | a second write does not read the item bucket back out of storage | S14 | `item-store.test.ts` |
| `store_item_cache` | 122 | reading after a write gives the written item, from memory | S13, S15 | `item-store.test.ts` |
| `store_item_cache` | 145 | removing and merging keep the held copy in step | S19; S28 for the arriving record | `item-store.test.ts`; the merge half **dropped** (D7): the record arrives through `adopt` instead, and what is checked is that a removal and an arrival both show in the next read |
| `store_item_cache` | 169 | what a caller does to the record it was handed does not reach the store | S13 | `item-store.test.ts` |
| `store_item_cache` | 190 | a second tab's write to the items is visible to the first | S16 | `item-store.test.ts` |
| `store_item_cache` | 206 | a tab that reads in the middle of another tab's write does not hold on to the old list | S7 | `item-store.test.ts` |
| `store_item_cache` | 236 | a stamp that could not be written leaves no reader trusting the list before it | S6, S18 | `item-store.test.ts` |
| `store_item_cache` | 256 | a record repaired on the way out of storage is repaired on the way in too | S12 | `item-store.test.ts`; the record arrives through `adopt` and through `write`, not the merge |
| `store_item_cache` | 280 | a whole-list bucket written before any stamp existed is still read | S8, S23 | `item-store.test.ts` |
| `store_item_cache` | 303 | a write that storage refused leaves nothing cached that disagrees with the disk | S17 | `item-store.test.ts`; also counts that the next read parses nothing (D4) |
| `outbox_coalescing` | 96 | two content events for one item at one revision collapse to one, and the newer wins | S35 | `outbox.test.ts` |
| `outbox_coalescing` | 108 | content events for two different items both stay | S35 | `outbox.test.ts` |
| `outbox_coalescing` | 124 | created and ready are lifecycle facts and are never coalesced away | S35 | `outbox.test.ts` |
| `outbox_coalescing` | 151 | a ready queued after a content stays alongside it, and the next keystroke goes to the back | S35 | `outbox.test.ts` |
| `outbox_coalescing` | 172 | a content event at a higher revision joins the queue rather than replacing a lower one | S35 | `outbox.test.ts` |
| `outbox_coalescing` | 199 | the same event_id still replaces, so a re-queue after a failed post cannot double-count | S34 | `outbox.test.ts` |
| `outbox_coalescing` | 214 | what a caller does to the record it queued does not change the queued event | S36 | `outbox.test.ts` |
| `outbox_coalescing` | 231 | acknowledge still drops only the ids the helper named | S37 | `outbox.test.ts`; reads the queue back instead of `queueEvent`'s return value |
| `outbox_coalescing` | 249 | the pending count is right after a queue, a replacement and an acknowledge | S38 | `outbox.test.ts`; the same |
| `outbox_coalescing` | 268 | the poll tick does not re-read the outbox out of storage | S38 | `outbox.test.ts` |
| `outbox_coalescing` | 293 | a second tab's write to the outbox is visible to the first | S42 | `outbox.test.ts` |
| `outbox_coalescing` | 331 | twenty keystrokes on one comment are one creation and one content event | S35 | **stays**: it runs through `sync.js`, which a `.ts` test cannot import. The file keeps this one case until B9 |
| `send_key` | 27 | the send key is Enter until the reviewer chooses otherwise | S50 | `preferences.test.ts` |
| `send_key` | 32 | choosing Cmd-Enter is remembered, and choosing Enter again puts it back | S50 | `preferences.test.ts` |
| `send_key` | 41 | the setting is one key for every review, not one per review | S50 | `preferences.test.ts` |
| `send_key` | 48 | a stored value it does not know reads as Enter, and so does storage that throws | S50, S53 | `preferences.test.ts` |
| `page_scope` | 16 | the helper's refusal and the rail's chip say the same words | S63 | `window-claim.test.ts`, read from a refused claim |
| `page_scope` | 24 | the refusal still names the window when the holder is served at the root | S63 | `window-claim.test.ts`, the same |
| `session_fixes` | 378 | a second LIVE tab holding a copied window id is refused, not handed the review | S61, S60 | `window-claim.test.ts`; mock timers in place of `reclaimMs` |
| `session_fixes` | 385 | and the same id mid-reload still reclaims, because the lock is free | S61 | `window-claim.test.ts`; asserts acquired, not the `reclaimed` field |
| `hold_toggle` | 64 | hold is off by default, and setHeld/isHeld round-trip | S51 | `preferences.test.ts` |
| `hold_toggle` | 73 | hold is per review, never global | S51 | `preferences.test.ts` |
| `hold_toggle` | 80 | hold survives a simulated reload: a fresh store instance over the same backing | S51 | `preferences.test.ts` |
| `hold_toggle` | 89 | turning hold back off clears the stored flag rather than leaving a false lying around | S51 | `preferences.test.ts` |
| `hold_toggle` | 97 | denied storage degrades to not-held, the safe direction, rather than throwing | S53 | `preferences.test.ts` |
| `rail_preferences` | 28 | rail collapse preference is versioned, review-scoped, and defaults open | S48 | stays (the rail's; B6); its key is spelled out |
| `rail_preferences` | 67 | denied and malformed preference storage degrades to an open, usable rail | S53, S48 | stays; the same |
| `rail_preferences` | 94 | follow-up drafts are versioned, review-scoped, synchronous, and private | S55 | `chips-and-drafts.test.ts` |
| `rail_preferences` | 119 | a moved pill is remembered as a corner and two offsets, never as a point | S48, S49 | `preferences.test.ts` |
| `rail_preferences` | 136 | collapsing does not forget where the pill was put, and moving it does not forget collapse | S48 | `preferences.test.ts` |
| `rail_preferences` | 154 | a spot that is not a spot is no spot at all | S49 | `preferences.test.ts` |
| `active_filter` | 90 | the filter starts on All, is remembered per review, and refuses a name it does not know | S48, S49 | stays (the rail's; B6) |
| `active_filter` | 112 | the filter is written with the rest of the bucket, so other preferences survive a pick | S48 | stays |
| `active_filter` | 124 | a stored filter that is not one of the three reads as All | S49 | `preferences.test.ts` |
| `card_collapse` | 202 | a folded card is remembered per review and per card id, and only the folded ones are written | S48, S49 | stays (the rail's; B6); its key is spelled out twice |
| `card_collapse` | 235 | folding a card does not forget the rail's width, its corner, or that it was collapsed | S48 | stays |
| `card_collapse` | 254 | a cards map that is not a map is no map at all | S49 | `preferences.test.ts` |
| `present_mode` | 36 | the reviewer's choice to present is remembered per review | S48 | stays (the rail's; B6) |
| `present_mode` | 64 | hiding the library does not forget the rail's other preferences | S48 | stays |
| `rail_width` | 77 | the width the reviewer dragged to survives a reload, beside the other chrome preferences | S48, S49 | stays: it also checks the rail's clamp. `preferences.test.ts` covers the unclamped width anew |
| `adopt_old_records` | 250 | store.adopt writes what this browser does not hold, as acknowledged, and queues nothing | S27, S28 | `adopt.test.ts` |
| `adopt_old_records` | 273 | store.adopt never brings back a comment deleted since this page loaded | S31 | `adopt.test.ts` |
| `adopt_old_records` | 285 | store.adopt leaves out an item this browser has a pending event for, and an item from another review's list | S27 | `adopt.test.ts` |
| `sync_client` | 276 | finding 10: a flush the helper acknowledges stamps the item acknowledged, and clears it on the next write | S43, S45 | stays, edited: the two `mergeWithHelper` halves are **dropped** (D7), and its last part now asserts the mark survives the next write (D2) |
| `sync_client` | 448 | deleting an item the helper has seen queues item.deleted; a never-sent draft queues nothing | S44 | stays |
| `sync_client` | 476 | after a reload, deleting an item the helper acknowledged still queues item.deleted | S44 | stays |
| `sync_client` | 513 | after a reload, deleting an item whose post is still queued also queues item.deleted | S38 | stays |
| `storage_quota_typing` | 59 | typing into a comment when storage is full keeps the words and raises one failure | S4, S17 | stays (B10) |
| `storage_quota_typing` | 102 | a comment surface with nowhere to report a failure still does not throw | S4 | stays |
| `storage_quota_typing` | 119 | a comment write that fails for any other reason is still loud | S11 | stays |
| `storage_quota_typing` | 148 | a comment keystroke whose write was refused does not post | S17, S40 | stays; its key is spelled out |
| `storage_quota_typing` | 265 | committing an edit when storage is full raises the failure and posts nothing | S4 | stays (B11) |
| `storage_quota_typing` | 292 | an edit surface write that fails for any other reason is still loud | S11 | stays |
| `storage_quota_typing` | 308 | a helper answer that cannot be written down is a chip, not an unhandled rejection | S40, S43 | stays (B9) |
| `storage_quota_typing` | 359 | the rail can still paint a chip when the storage it remembers chips in is full | S54 | stays (B6) |
| `storage_quota_typing` | 377 | the comment records this drives are real records | none: checks its own records | stays |
| `fix_round_f3_sync` | 148 | a refused run still carries RUN_EVENT_REFUSED after a reload, until an accepted post clears it | S46 | stays |
| `done_tab_replies` | 178 | a reply that named the revision this browser has already moved past is refused here too | S13 | stays, edited: `store.write(REVIEW, record.bumpRev(...))` in place of `writeRevision` |
| `style_switch` | 20 | a style id is lowercase letters, digits and hyphens, at most 40, starting with a letter or digit | contract | **dropped**: C1's `style-rules.test.ts` line 22 checks the same rule; this module no longer re-exports it |
| `style_switch` | 43 | a colour is # and 3, 4, 6 or 8 hex digits | contract | **dropped**: C1's line 39, the same |
| `style_switch` | 50 | the list drops a bad id, a bad name, the house id and a repeat, and drops bad colours from a palette (V22) | S70 | `installed-styles.test.ts` |
| `style_switch` | 76 | a list that is not a list is an empty list | S70 | `installed-styles.test.ts` |
| `style_switch` | 82 | a name keeps letters, digits, spaces, hyphens, apostrophes and ampersands, and nothing else | contract | **dropped**: C1's line 49, the same |
| `style_switch` | 91 | the layer checks with the shared rules, not a copy of its own | contract | **dropped**: it pinned that two exports are one function; the new modules import the contract's |
| `style_switch` | 100 | the note's words are exactly the architecture's sentence | S75 | `style-request.test.ts` |
| `style_switch` | 113 | the marker is read from a note's words | S76 | `style-request.test.ts`, through `isWaiting` with each wording; `markerIdOf` is private |
| `style_switch` | 130 | waiting: a ready, unanswered note on this page whose marker names the style shown | S76 | `style-request.test.ts` |
| `style_switch` | 151 | the storage key is one per page of a review | S85 | `kept-style.test.ts` |
| `style_switch` | 157 | a style link is recognised by its tail, and its id is checked | S71 | `installed-styles.test.ts` |
| `style_switch` | 169 | International Style's strip is six colours from the house tokens | S74 | `installed-styles.test.ts` |
| `style_switch` | 179 | the panel, previewing: the architecture's words, the primary action and Back (V12) | S78, S77 | `style-panel.test.ts` |
| `style_switch` | 197 | the panel, waiting: the waiting line and no second button (V13) | S79 | `style-panel.test.ts` |
| `style_switch` | 205 | the panel, not previewing: no indicator, the document's own row marked | S80, S77 | `style-panel.test.ts` |
| `style_switch` | 215 | the panel, nothing installed: International alone and the add line (V9, R11) | S83 | `style-panel.test.ts` |
| `style_switch` | 226 | the panel, a missing style: International checked and the missing line (V15, R12) | S81 | `style-panel.test.ts` |
| `style_switch` | 236 | the panel, a removed style: the removed line, and the button marked until it is dismissed (V16) | S82 | `style-panel.test.ts` |
| `style_switch` | 257 | the panel, a previewed style missing from a loaded list: treated as removed, no Ask, no previewing line (fix round 1) | S82, S84 | `style-panel.test.ts` |
| `style_switch` | 278 | fix round 2: waiting to go back to International says the agent returns the page | S79 | `style-panel.test.ts` |
| `style_switch` | 283 | fix round 2: before the list arrives a preview is named by its stored name, or not named at all | S84 | `style-panel.test.ts` |
| `style_switch` | 296 | fix round 2: the stored preview keeps the style's name beside its id | S85, S86 | `kept-style.test.ts`, through storage |
| `style_switch` | 316 | the panel, before the list arrives: the style shown still has a checked row | S77, S83 | `style-panel.test.ts` |
| `style_switch` | 328 | the keep request is one ready note with the exact words, for this page, and no box (V13) | S75, S76 | **stays**: it runs through `comments.js`. The file keeps this one case until B10 |

Every other unit file that loads these two modules does it through the forwarder as a harness, tests something else, and stays as it is. They are the proof that the callers still work, so the builder reads their pass counts before and after: `choice_press_hold`, `comments_surface`, `done_tab_replies`, `draft_flush_cadence`, `editing_surface`, `end_review`, `page_messages`, `page_version`, `quiet_tab_polling`, `rail_reload_state`, `rebuild_not_the_agents_job`, `reopened_edit`, `reply_seen`, `reply_toast`, `reword_not_handled_floor`, `run_refusal_real_route`, `sync_lost_first_grant`, `withdraw_from_ready_flush`, and the cases of the table's files that it does not list.

## 6. Deliberate differences

Each has its own test.

| # | Old | New | Why | Test | Noticed by a person or agent? |
| --- | --- | --- | --- | --- | --- |
| D1 | A browser that blocks site storage throws when the bundle reads `localStorage`, so Lahe does not start | It starts, on memory storage for the life of the page | A reviewer can at least review and send | S2 | Yes: comments work, but do not survive a reload (open question 3) |
| D2 | Every content write clears the helper's confirmation of the record, which costs a parse of the whole table on every keystroke | The mark stays: "the last `rev` the helper confirmed" | Only the merge that nobody calls needed it cleared. Sync asks only whether the helper has ever confirmed the record, and the answer to that does not change with a keystroke | S14, S44; `sync_client.test.js` 276 | No |
| D3 | A cold read parses, checks the stamp again, and parses up to three times while another tab writes; then keeps nothing | Stamp first, bytes once, held under that stamp | The same guarantee with one read, and no repeated work on a busy machine | S7 | No |
| D4 | A refused write drops the held copy, so with storage full every keystroke re-reads the whole review. A record whose index write was refused is not shown until a reload | The held copy stays when nothing landed; when the record landed, the next read finds it | Typing with storage full must not lag, and saved words must show | S17, S18 | Yes, when storage is full |
| D5 | A failed request for the installed styles reads as "nothing installed": the preview ends, the stored choice is lost, and the panel says the style is no longer installed | An unanswered request changes nothing | The helper restarting, or a slow machine, is not a removed style | S72, S104 | Yes: a preview survives a helper restart |
| D6 | Each comment keystroke walks the page for stylesheet links three or four times and copies every record for the style panel | Nothing, unless a preview is on; never a page walk | The responsiveness rule | S102, S105 | Only as less lag on a very long page |
| D7 | Exports and options nobody reads, the merge with the helper's list among them | gone (section 4) | Subtract before you add | S68, S107, S108 | No |
| D8 | Taking in k records costs k writes each of the index, the stamp and the acknowledged table | One of each | A page opened on a long review took them in k times over | S29 | No |
| D9 | One invalid record from the helper stops the rest from being taken in | It is left out | One bad record must not hide the others | S32 | Yes, if it ever happens |
| D10 | `acknowledge` with nothing to drop rewrites the queue | Writes nothing | A write that says nothing still makes every other tab re-read | S37 | No |
| D11 | Unreadable or malformed stored chips throw while the rail is mounting | They read as none | A stored notice is not worth the rail | S54 | Yes, if it ever happens |
| D12 | A stored `null` in the outbox throws on every poll; a record stored under another id is shown under the wrong one | Both are left out, and the bytes of the record stay on disk | A parse at the boundary | S21, S41 | Yes, if it ever happens |
| D13 | A page asks for its own lock and waits 1.5 s behind itself on every later claim. A reload waits 1.5 s | A later claim answers at once. The first claim waits up to 5 s | Section 3, "Time limits" | S61, S62, S106 | Yes: "Review here instead" answers 1.5 s sooner; a slow reload is not refused; a duplicated tab learns it is read-only after 5 s, not 1.5 s |
| D14 | When the holder record cannot be written, or the lock request fails, the claim never settles, so the page never asks the helper for the review | The claim settles either way | The record only names a window; the lock is the guard | S58, S64 | Yes: a page opened with storage full can review |
| D15 | A string offset or width in the stored rail preferences is turned into a number | Only a number counts | One strict reader; nothing ever stored a string | S49 | No |

## 7. Fixed behavior tests touched

- **`test/browser/large_review.spec.js` and `typing_cost.spec.js`** keep every case as it is, and the first gains one (section 3). The builder reports the counts they print, before and after.
- **Skill-wording tests.** S75's sentence and marker are what the skill tells an agent to look for; not a byte of them changes. S83's `lahe style add <folder>` likewise.
- **Browser specs, unchanged in what they assert.** The builder runs these by name, one at a time, never the whole suite, after `npm run gate:unit` is green:
  - storage and typing: `large_review.spec.js`, `typing_cost.spec.js`, `ac1_walk.spec.js`, `free_writing_undo_reload.spec.js`, `oversized_records.spec.js`, `multi_page_review.spec.js` (it seeds the old whole list), `stable_addresses_mappers.spec.js` (adopt), `bundle_registration.spec.js` (one line edited, section 4);
  - windows: `duplicate_tab.spec.js`, `reload_claim.spec.js`, `takeover_walk.spec.js`, `rail_second_window.spec.js`, `window_goodbye.spec.js`, `bfcache_restore.spec.js`;
  - rail state: `rail_hold.spec.js`, `helper_restart_holds.spec.js`, `send_key.spec.js`, `active_filter.spec.js`, `present_mode.spec.js`, `rail_pill_move.spec.js`, `agent_replies.spec.js`;
  - styles: `style_switcher.spec.js` (one case added), `style_switcher_keep.spec.js`, `markdown_style_file.spec.js`.

`duplicate_tab.spec.js` and `rail_second_window.spec.js` take up to 3.5 s longer where they wait for a refusal. If either has a wait shorter than 6 s for that verdict, the builder raises the wait and says so; the assertion stays.

No screen changes, so no screenshots, unless the builder's S104 case shows one.

## 8. Source-text tests

| Test | Reads | What changes |
| --- | --- | --- |
| Lint's manifest completeness check | every file under `src/` once | the two entries and two forwarders |
| `test/unit/no_arbitrary_sleeps.test.js` | walks only `test/` | nothing. The `harness-allow-timer` marker in `store.js` is read by nothing under `src/` and goes |
| `test/unit/layer_leaves_bridge.test.js` | the bundle and the manifest | gains the two names |

No unit test reads the text of `store.js` or `style_switch.js`.

## 9. Comments to move

### File headers

| File | `read-when` |
| --- | --- |
| `storage/browser-storage.ts` | Reading `localStorage` or `sessionStorage` in the review layer, or when Lahe fails on a browser that blocks site storage. |
| `storage/stored-json.ts` | Adding a stored value whose loss must be loud, or when a full storage is not reported. |
| `storage/stamps.ts` | A second tab shows old records, or caching anything read from browser storage. |
| `storage/item-store.ts` | Changing how records are stored in the browser, or when a comment or edit is lost, comes back or shows out of order after a reload. |
| `storage/outbox.ts` | Changing which unsent events collapse, or when an event is lost or sent twice. |
| `storage/delivery-marks.ts` | Changing how the browser remembers what the helper confirmed or refused. |
| `storage/preferences.ts` | Adding a setting the rail remembers, or when one does not survive a reload. |
| `storage/chips.ts` | A failure chip or its dismissal does not survive a reload. |
| `storage/followup-drafts.ts` | An unsent message on an answered card is lost on reload. |
| `storage/window-session.ts` | A reload is taken for a second window by the helper. |
| `storage/window-claim.ts` | A window is wrongly refused a review, or two tabs both hold one. |
| `storage/store.ts` | Adding a member to the browser store, or changing which of the helper's records a page takes in. |
| `rail/installed-styles.ts` | Changing what the page accepts from the installed style list or a stylesheet address. |
| `rail/style-request.ts` | Changing the note that asks the agent for a style, or when a request shows as waiting or answered wrongly. |
| `rail/style-panel.ts` | Changing the words or rows of the style dropdown, or the style button's dot. |
| `rail/kept-style.ts` | A previewed style does not come back after a reload. |
| `rail/style-preview.ts` | Changing what happens when styles are picked quickly, fail to load or are removed. |
| `rail/page-styles.ts` | A previewed style loads but does not show, or the page flashes another style. |
| `rail/reading-position.ts` | The page jumps when the style changes. |
| `rail/style-switch.ts` | Changing how the style switch is put together for a page. |

`storage/store.ts` also takes `not-for`: `How the helper stores records on disk; see src/service/store.js.` Test files take the form the other `.ts` tests use.

### `docs/ongoing/code/browser-review-layer-storage.md` (exists; replace its first paragraph, add these sections above `merge.ts`)

> This folder is everything the review layer keeps in the browser. `store.ts` puts it together; the page has one store. The old path, `src/layer/store.js`, forwards here until the migration's finishing slice.
>
> **The two rules.**
>
> 1. *Written synchronously on every change, before any network call.* Not on a timer, not debounced, not on blur. The final keystroke is durable in its own task. What is debounced is the post to the helper, never the write to storage.
> 2. *Keyed by review id*, never by filename or page. A review spans pages, and keying by page would show a slice of the reviewer's own work. The style preview is the one exception: it is a choice about one page.
>
> Browser storage is separate per origin, so `localhost` and `127.0.0.1` are two buckets whatever the keys say. The helper is what joins them.
>
> **Loud and quiet.** What the reviewer wrote is loud: a refused write throws a `StorageRefused` naming `STORAGE_QUOTA`, and the surface shows a chip. What the reviewer merely chose (the rail's shape, Hold, the send key, which replies were seen) is quiet: a full or blocked storage costs the choice, never the rail. Each fails toward the safe side: Hold off, so nothing silently stops being delivered; a reply unseen; the rail open; the filter on All, because a filter nobody remembers picking that hides half the rail is worse than losing the pick. Reading a corrupt record is loud, because an empty list after a corrupt write is a session disappearing quietly. Chips are loud to write and quiet to read: the rail is being built when they are read.
>
> **Stored keys.** Older bundles in long-open tabs read and write the same keys, so a key's name and shape are a shared format. Tests spell them out for that reason.
>
> | Key | Holds |
> | --- | --- |
> | `lahe.item.v2:<review>:<id>` | one record |
> | `lahe.index.v2:<review>` | `{ids, removed}` |
> | `lahe.items.v1:<review>` | the old whole list: read, never written, never deleted |
> | `lahe.outbox.v1:<review>` | events the helper has not accepted |
> | `lahe.gen.v1:<key>` | the stamp of that key |
> | `lahe.acked.v1:`, `lahe.refused.v1:` | what the helper confirmed and refused, by record |
> | `lahe.chips.v1:`, `lahe.followups.v1:` | failure chips; unsent messages on answered cards |
> | `lahe.ui.v1:`, `lahe.held.v1:`, `lahe.seenreplies.v1:`, `lahe.sendkey.v1` | the rail's shape; Hold; replies seen; the send key |
> | `lahe.holder.v1:<review>` | which window holds the review, for the words of a refusal |
> | `lahe.window.id.v1`, `lahe.session.v1:<review>` | in `sessionStorage`: this tab's id, and its helper secret |
>
> ## `stamps.ts`: a held copy, and a second tab
>
> Parsing every record on every keystroke, and the whole outbox once a second, was the cost. So both are held in memory, and storage is shared by every tab on the origin, so a held copy goes stale when another tab writes. The `storage` event would answer that in a browser and nowhere else, and needs a listener with an unmount. A stamp beside each value costs one short read and works between any two stores over one storage.
>
> The order is the whole rule. A writer moves the value first and the stamp last. A reader takes the stamp first and the value second. Then the worst a reader can hold is new bytes under an old stamp, which its next read throws away. Either order reversed can hold old bytes under a new stamp, and that pair would agree forever. A stamp that cannot be written is removed, which no copy held under a stamp matches. No second look at the stamp is needed, and a retry would repeat a whole parse exactly when the machine is busiest.
>
> One gap is left: a tab on a bundle from before stamps writes without moving one. `OUTBOX_COALESCING.md` has it.
>
> ## `item-store.ts`: one key per record
>
> A review was one key once, and each keystroke wrote the whole list, over 300 KB on the largest. Now a keystroke writes one record and a stamp.
>
> The record goes first, then the index, then the stamp. A crash between the first two leaves a record the index does not list, never an index naming a record that is not there. A store looks for such records on its first read, when it takes the review (the window that crashed may have been the one holding it), and after its own write stopped half way.
>
> The old whole list is merged in per record, higher revision first, then the later `updated_at`. Every tab shows the merge; only the window holding the review writes it down, so a read-only window writes nothing. That write is best effort because it happens inside a read. Taking the review reads everything again: an outgoing old-bundle page may have written the old list on its way out with no stamp. `removed` lists ids deleted here that the old list still carries, and forgets one as soon as the old list does.
>
> Reads give one-level copies, because every caller replaces top-level fields or builds a new object. The repeated page-check sentence, which one bug wrote into notes once per cycle, is collapsed on the way in as well as out, so a card reads the same from memory and after a reload.
>
> The reviewer deleting their own work is the only thing that removes a record. The helper's list may have been read before that delete reached it, so `adopt` never takes back a record removed since the page loaded.
>
> `adopt` takes in the helper's records for a page this browser does not hold: after an address change, and for a second browser. Never a draft, never a record this browser holds, never one with an event still queued. They count as confirmed and are not posted back.
>
> ## `outbox.ts`: what the helper has not accepted
>
> A queue in a variable is gone with the tab, and "sent when the helper is back" would then mean "unless you reloaded". Entries leave by event id, never by record and revision, since many events share those. `OUTBOX_COALESCING.md` says which events collapse and why the newer goes to the back.
>
> The queue takes a copy of the event and its record, because the surface goes on editing the record it handed over.
>
> ## `delivery-marks.ts`
>
> Beside the records, never on them, so a mark cannot leak into a snapshot, an export or `review.json`. "Confirmed" is the last revision the helper accepted. Sync asks whether there is one before it decides that deleting a record is news to the helper.
>
> ## `preferences.ts`
>
> Hold has its own key because the rail's shape is written whole; sharing it would make each writer restate the other's fields. Off removes the key. The pill is a corner and two offsets because a point is off screen after a rotation or a resize. A width is not clamped here: the rail clamps to the window it is in, and the reviewer's own width comes back when the window grows. Only folded cards are listed, so the map does not grow with every card ever opened. Seen replies hold the reply's stamp, not a yes, so a second reply is new again.
>
> ## `window-session.ts` and `window-claim.ts`: one window per review
>
> The window id and the helper secret are in `sessionStorage`, which survives a navigation in the tab and is empty in a new tab: exactly the line between the same reviewer and a second window.
>
> Two tabs in one browser profile are refused here, by a Web Lock held for as long as the page lives, which works with the helper down. Two profiles cannot see that lock; the helper's session refuses those. Two profiles with no helper are refused by nothing, and the status line says so. A browser without Web Locks is not refused: a check that did not run must not lock a reviewer out of their own review.
>
> **A lock held under our own id is a question.** A reload starts the new page before the old one has let go, so the new page finds the lock taken by itself; refusing it would make a page reload into read-only. But a browser copies `sessionStorage` into a duplicated tab, so a second live tab carries the first one's id too, and letting it in would put two writers on one storage. So the id only decides to wait, and the lock answers: a page on its way out frees it, a live tab does not. The wait is five seconds because a busy machine can take more than one to finish unloading a page. Only the first claim can be a reload, so later ones never wait. A lock granted after the refusal is given back at once, since the page has already said it is read-only.
>
> The holder record only names the other window in the refusal, so nothing about it may stop a claim. The name keeps the parent folder: two folders' `index.html` are the case a reviewer has to tell apart.
>
> `navigator.locks` exists only on this machine's addresses and `https`.

### `docs/ongoing/code/browser-review-layer-rail.md` (exists; add)

> ## The style switch: trying a document style with no reload
>
> `STYLES.md` says what the button does. A page carries the house style as a link or, in rendered Markdown, a `<style>`; a kept style is one more link after it. A preview turns the document's own links off by property, so the page's markup is unchanged, and adds one link marked as Lahe's, which anchoring and replay skip. Nothing in the body changes, so an open box, an edit in progress and a highlight survive.
>
> **One paint per restyle (`style-preview.ts`, `page-styles.ts`).** A new sheet goes in beside whatever is showing and changes nothing until it has loaded. The swap runs in the load event's own task, before the browser paints. An `await` between the two would show a frame of both styles, or of neither. So holding an arrow key through the list ends on the last style, and a pick that was overtaken settles at once instead of waiting on a link that will never fire.
>
> **A load that fails** leaves the preview that was showing. With none, the page goes back to its own style and says the style is no longer installed. A browser says only that the sheet did not load, so a helper that is restarting at that moment reads the same way. A list request that goes unanswered is told apart, and changes nothing.
>
> **The reader stays put (`reading-position.ts`).** What is kept is the finest block near the top of the window, a table's row and not the table, and never one pinned to the window: a sticky column head is at the top wherever the page is scrolled, so holding it holds nothing. The position is put back once the fonts are in. After a reload, sync restores the position, so `restore()` does not.
>
> **What comes from outside is checked (`installed-styles.ts`, `kept-style.ts`).** A link in the page, the list, a stored preview and a note's words can say anything. A colour reaches an inline style and a name reaches the note to the agent only after the contract's checks, so neither can carry markup or an instruction. The house strip's six colours are the tokens in `vendor/stclair-doc-style/system-tokens.css`.
>
> **The words (`style-panel.ts`) are data**, so every state is checked without a browser. The rail draws them and decides nothing. `null` hover text means the button's own name is better than showing a raw id for a moment.
>
> **Waiting (`style-request.ts`)** ends with any reply, a rewording or a delete. The marker `lahe-style: <id>` is the only part of the note that is acted on.
>
> `page-styles.ts` keeps two live collections of the page's `link` and `style` elements. The panel asks what is showing on many repaints, and a selector over a long document each time is work that grows with the page.

### Other docs this slice edits

- `OUTBOX_COALESCING.md`: `store.js` becomes `src/browser/review-layer/storage/` (`outbox.ts`, `item-store.ts`, `stored-json.ts`) wherever it is named; test names `outbox_coalescing.test.js` and `store_item_cache.test.js` become the new files; any text saying the stamp is read twice becomes "read before the bytes".
- `STYLES.md` lines 7, 9, 116 and 146: the new files, and one sentence that a style list which does not answer leaves a preview on.
- `docs/ongoing/ARCHITECTURE.md` line 87 and any other row naming the two files; `docs/CONTRACTS.md` line 392 and the paragraph at 267 to 270 (nothing in the browser answers `isAcknowledged` today; `merge.ts` takes it as an argument).
- `docs/diagrams/merge_on_load.md`: `adopt` does not go through `mergeLists`; it takes records nobody here holds.
- `docs/ongoing/code/domain.md` line 23: the chip's sentence is in `storage/window-claim.ts`.
- `PERFORMANCE.md`: the new pin, and its hot-path rows if they name the old files.

### Dropped as dead history

Owner and task names; "dual-environment module" and the wrapper; dates and audit finding numbers; what `writeDraft`, `writeRevision`, `reviews` and `mergeWithHelper` were for; the double read of the stamps; JSDoc types the signatures now carry; notes that a word is spelled in another file, which the import says.

## 10. Open questions

Each has a recommendation; the builder follows it unless the orchestrator says otherwise.

1. **May this slice make the two small edits in `index.js`?** They carry D5 and D6, and `index.js` is B12's. **Recommend yes:** no slice running beside this one owns that file, and waiting for B12 leaves the keystroke cost in place until the end of the chain.
2. **`storage/merge.ts` has no source reader left.** The rule in the architecture doc (the browser wins on content, the helper on lifecycle) is therefore carried out by the poll's replies and by `adopt`, not by a merge. **Recommend leaving the file and its test alone here**, and a board row: either wire the merge into reconnect as its own feature, or remove it at the migration's cleanup.
3. **Blocked browser storage works, but silently does not keep anything (D1).** **Recommend shipping D1**, which is better than not starting, plus a board row for a line on the rail that says so.
4. **When may the old whole list stop being read?** It costs one short read per keystroke. **Recommend keeping it** and removing it as its own small change once no old bundle can be open.
5. **The outbox is still one list**, so typing with Hold on, or with the helper away, writes more as events pile up. **Recommend a board row** with its own spec.
6. **A stylesheet that fails while the helper restarts still reads as "no longer installed".** The browser does not say why it failed. **Recommend a board row**; asking the list again before saying so would settle it.
7. **`isValidItem` is added to the contract** and edits `review/export.ts`, B1's file. **Recommend yes:** the alternative is a second copy of a private helper.

**The builder.** Sonnet is enough, as the plan has it. The two places to go slowly are the item store's write order when a write is refused (S17, S18, S19), which has a test that refuses each write in turn, and the preview's timing (S89, S90), which is now a state machine over a fake page. The builder should do `storage/` first, run the old-against-new script, and commit before starting `rail/`.

## Orchestrator decisions (2026-12-22)

1. **Yes, make the two edits in `src/layer/index.js`** (D5, D6), and nothing else there.
2. **Leave `storage/merge.ts` and its test.** The orchestrator adds the board row.
3. **Ship D1 as written.** Board row for a line on the rail that says comments will not survive a reload.
4. **Keep reading the old whole list.**
5. **The outbox stays one list.** Board row for its own spec.
6. **Board row** for a stylesheet that fails while the helper restarts.
7. **Yes, `isValidItem` goes into the contract** and `review/export.ts` uses it.
8. **D2 is right, and was checked in the code.** `helperHeardOf` in `sync.js` is the only reader of `acknowledgedRev`, and asks only whether the helper ever confirmed the record. Clearing the mark on a keystroke made that answer wrong until the next flush.
