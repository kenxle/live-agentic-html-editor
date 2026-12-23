---
read-when: Building or reviewing slice SV4 of the TypeScript migration.
---

# SV4 spec: serving a page and what an answer does to it, rebuilt under `src/server/`

Written against `3f2c319c` (SV1, SV2 and SV3 finished). The build branch must contain it.

SV4 converts eight server files: which file and which review a page address means, how the page is drawn and sent, what an agent's reply does to an item, and what `review.json` holds. Five of them import one another in a circle. It ends here.

Most behavior stays exactly as it is. What a person or an agent can notice is in section 7. The points that matter most, each shown by running today's code:

- **One review the server cannot write stops the whole server.** The reply timer has no guard, so a full disk with one reply waiting ends the process (D9).
- **An agent that sends the same answer again is not heard.** When the check held its first `handled`, and it fixes the page and runs the same command, the second line counts as already seen. The item stays open for good (D6).
- **A restart judges every old answer again.** 120 handled edits on a 10,000-paragraph page held the server for 3.6 seconds, and wrote nothing (D8).
- **A finished drawing is thrown away.** When a document is saved again while pandoc draws it, the finished page is never shown, and pandoc starts over (D1).
- **A page drawn plain because pandoc was slow stays plain, and the rail says to install pandoc** (D2, D3).
- **No check on what may be served is weakened, reordered or merged.** Section 5 has each check, the test that holds it, and what happened when it was broken on purpose. Sixteen of 61 had no test that failed. Each gets one.

**Cut it in three, built one after the other.** SV4a is which file and which review. SV4b is drawing and serving. SV4c is answers. SV4a carries the end of the circle. Each merges on its own.

## 1. Scope

### Old files

| File | Lines | Comment | Blank | Code | Part |
| --- | --- | --- | --- | --- | --- |
| `real_paths.js` | 100 | 24 | 12 | 64 | SV4a |
| `review_files.js` | 260 | 44 | 28 | 188 | SV4a |
| `page_routes.js`, lines 190 to 1559 and 1746 to 1997 | about 1,620 | | | | SV4a |
| `projection.js`, lines 73 to 499 and 660 to 682 (the fold) | about 450 | | | | SV4a |
| `page_routes.js`, the rest | about 1,010 | | | | SV4b |
| `rebuild.js` | 329 | 114 | 23 | 192 | SV4b |
| `replies.js` | 514 | 164 | 37 | 313 | SV4c |
| `handled_check.js` | 779 | 318 | 39 | 422 | SV4c |
| `projection.js`, the rest | about 730 | | | | SV4c |
| `review_owners.js` | 128 | 45 | 13 | 70 | SV4c |
| **All eight** | **5,924** | **1,867** | **411** | **3,646** | |

`page_routes.js` is 2,632 lines (1,741 of code) and `projection.js` 1,182 (656).

### New modules

| Module | From | Its one job |
| --- | --- | --- |
| **SV4a** | | |
| `store/review-fold.ts` | `projection.js` | the log's events folded into a review's items |
| `store/real-paths.ts` | `real_paths.js` | where a recorded path leads, remembered |
| `store/review-files.ts` | `review_files.js` | every review's `meta.json`, read once and kept |
| `sites/site-registry.ts` | `page_routes.js` | the registry a server holds for a state folder, or a read-only one off disk |
| `sites/page-paths.ts` | `page_routes.js` | what a request path names under a site |
| `sites/recorded-files.ts` | `page_routes.js` | the files a review recorded, and the folders it is served from |
| `sites/gone-worktree.ts` | `page_routes.js` | the main copy of a file whose worktree is gone |
| `sites/moved-page.ts` | `page_routes.js` | the new file of a page that moved |
| `sites/old-origins.ts` | `page_routes.js` | addresses from before stable addresses |
| `sites/page-files.ts` | `page_routes.js` | a page's address to its file, and a file to its site |
| `sites/file-review.ts` | `page_routes.js` | which review answers on a page, and which one a file has |
| `sites/page-records.ts` | `page_routes.js` | the records a page shows |
| `sites/named-files.ts` | `page_routes.js` | the files a finished page names |
| **SV4b** | | |
| `sites/page-render.ts` | `page_routes.js` | one Markdown page's drawings: the one shown and the one being made |
| `sites/site-render.ts` | `page_routes.js` | a drawing for a file on its site, and what it adds to the site |
| `sites/served-tag.ts` | `page_routes.js` | the script tag in a served page |
| `sites/lahe-pages.ts` | `page_routes.js` | the pages and notes Lahe writes itself |
| `sites/page-answers.ts` | `page_routes.js` | the headers of an answer, and Lahe's own files |
| `sites/page-routes.ts` | `page_routes.js` | one request, from address to answer |
| `sites/rebuild.ts` | `rebuild.js` | drawing a review's saved page again when its source changed |
| **SV4c** | | |
| `store/reply-files.ts` | `replies.js` | finding reply files and reading whole new lines |
| `store/replies.ts` | `replies.js` | folding one reply line into the log |
| `store/page-reading.ts` | `handled_check.js` | a page's words, by block |
| `store/page-verdict.ts` | `handled_check.js` | whether a page shows an edit |
| `store/run-verdict.ts` | `handled_check.js` | the same for new blocks, a take-back and bold or italic |
| `store/handled-check.ts` | `handled_check.js` | finding the page to judge an answer against |
| `store/review-projection.ts` | `projection.js` | a fold as `review.json` |
| `store/projector.ts` | `projection.js` | keeping reviews folded and their files written |
| `store/projection.ts` | `projection.js` | the one projector of a state folder |
| `store/review-owners.ts` | `review_owners.js` | which session owns each review, remembered |

All are under `src/server/`. Thirteen in SV4a, seven in SV4b, ten in SV4c. Each stays under 400 lines.

### How the circle ends

Today `replies` asks `projection` for items, `projection` asks `page_routes` where a page's file is, `page_routes` asks `projection` for items again, and `handled_check` and `rebuild` sit between them. The one thing they all need is the fold.

`review-fold.ts` imports only the contract and the domain. After that every arrow points one way:

```text
review-fold, real-paths                     import no other SV4 module
review-files      -> real-paths
recorded-files    -> real-paths, review-files (types)
gone-worktree, moved-page, old-origins      -> site-registry, recorded-files
page-files        -> page-paths, gone-worktree, moved-page, old-origins
file-review       -> page-files, review-files, review-fold
page-records      -> file-review
page-render       -> named-files
site-render       -> page-render, page-files
rebuild           -> site-render
page-routes       -> all of sites/ above but rebuild
handled-check     -> rebuild, site-render, page-files, page-verdict
replies           -> reply-files, review-fold
projector         -> replies, handled-check, review-projection, page-files, old-origins, moved-page
projection        -> projector
```

The signatures in section 4 were checked for a circle by script, type imports included. There is none among them.

### Edits outside the new modules

| File | Edit | Part |
| --- | --- | --- |
| `src/service/page_routes.js` | Loses what SV4a takes, and hands it on (below) | SV4a |
| `src/service/projection.js` | Takes the fold from `review-fold.ts`, and hands it on | SV4a |
| `scripts/compact_draft_history.js:186-202, 282, 358-362` | Reads the fold's `entries` | SV4a |
| `src/server/rendering/pandoc.ts` | A text drawn plain because it was slow answers `reason: "slow"` with `askAgainAt` (D2, D3) | SV4b |
| `src/server/rendering/markdown.ts` | `RenderedPage` gains `askAgainAt: number \| null`; `renderPage` takes `parts`, the source as already read; the render tag's value names the reason | SV4b |
| `src/contract/markers.ts` | `RENDER_NOTE = { MISSING: "pandoc", SLOW: "slow", FAILED: "failed" } as const` | SV4b |
| `src/layer/overlay.js:284, 2743, 3316` | One sentence for each value (D3). `overlay.js` is slice B6's: tell the orchestrator | SV4b |
| `src/service/reviews.js:972, 1078-1088, 1104` | Section 3 | SV4b |
| `src/service/routes.js:436-441` | One condition (section 3) | SV4b |
| `src/server/store/event-log.ts` | `has(reviewId, eventId): boolean`, one look in the ids it holds | SV4c |
| `src/shared/manifest.js` | Entries move from `NON_BUNDLE_FILES` to `FORWARDERS`, owner `TypeScript SV4` | each |

### Forwarders

SV4a leaves `page_routes.js` and `projection.js` as JavaScript with fewer functions. Their last lines become `module.exports = Object.assign({}, require("../server/sites/…ts"), …, { its own })`. SV4b and SV4c turn them into plain forwarders:

```js
// src/service/page_routes.js, after SV4b: every sites/ module in the table except rebuild.ts
// src/service/projection.js, after SV4c
module.exports = Object.assign({}, require("../server/store/projection.ts"), require("../server/store/projector.ts"), require("../server/store/review-projection.ts"), require("../server/store/review-fold.ts"));
// src/service/replies.js
module.exports = Object.assign({}, require("../server/store/replies.ts"), require("../server/store/reply-files.ts"));
// src/service/handled_check.js
module.exports = Object.assign({}, require("../server/store/handled-check.ts"), require("../server/store/page-verdict.ts"), require("../server/store/page-reading.ts"));
// rebuild.js, review_owners.js, review_files.js and real_paths.js: a copy of their one module
```

No two modules behind one path export the same name. `projection.ts` and `projector.ts` share no name: the projector's functions are methods. Each part adds `test/unit/server_forwarders_sv4a.test.js`, `_sv4b` or `_sv4c`, a copy of `server_forwarders_sv3b.test.js` with its list.

**Dropped, because nothing outside its own file uses it:** from `page_routes.js` `servedFrom`, `newer`, `markdownSourcesOf`, `MIME`, `createNoteOnce`, `LOG_NOTE_CAP` (two tests read it; they take it from `log.js`) and `movesFor`, which was `registryEntry` under a second name; from `projection.js` `actionableItems`, `reviewTimes`, `reviewSourceHint`, `stringify` and `regenerate` (one script and three test files use the last two: they call `stringifyReview` and `writeReviewJson`); from `rebuild.js` `refreshById`, `lastRebuildAt`, `readMeta` and `REBUILD_TTL_MS`; from `replies.js` `READ_CHUNK_BYTES` and `offsets`; from `handled_check.js` `decodeEntities`. The projector's `folder` option goes: nothing passed it.

### Order of work

Each step is test first and committed when its tests pass.

**SV4a**

1. `review-fold.ts`, `projection.js` over it, the script, and the comparison for the fold (section 6)
2. `real-paths.ts`, `review-files.ts`
3. `page-paths.ts`, `site-registry.ts`, `recorded-files.ts`
4. `gone-worktree.ts`, `moved-page.ts`, `old-origins.ts`
5. `page-files.ts`, `file-review.ts`, `page-records.ts`, `named-files.ts`, `page_routes.js` over them, the comparison
6. The "can it fail" rows of section 5, docs, browser specs, hand-back

**SV4b**

1. `pandoc.ts` and `markdown.ts` (D2, D3), then `page-render.ts` with D1 and D2
2. `site-render.ts`, `rebuild.ts`, the edits in `reviews.js` and `routes.js`
3. `served-tag.ts`, `lahe-pages.ts`, `page-answers.ts`
4. `page-routes.ts`, the forwarder, the comparison
5. The rail's sentences, with a screenshot of each, light and dark
6. The rows of section 5, docs, browser specs, hand-back

**SV4c**

1. `review-owners.ts`, `reply-files.ts` (D7), `page-reading.ts`, `page-verdict.ts`, `run-verdict.ts`
2. `event-log.ts`'s `has`, `replies.ts` (D6, D8)
3. `handled-check.ts`, `review-projection.ts`
4. `projector.ts` (D9), `projection.ts`, the forwarders, the comparison
5. The rows of section 5, docs, browser specs, hand-back

SV4b waits for SV4a. SV4c waits for SV4b, except its step 1, which can start with SV4b.

**Linux with Chromium is enough to build all three.** pandoc 3.8 or newer has to be installed first: 3.1.3, which Linux packages, lacks an extension Lahe names. The slow cases use the stand-in pandoc and need none. For the Mac, at the checkpoint: Firefox and WebKit, `check:menubar`, and the two cases for a disk where `Todo.md` and `todo.md` are one file.

### Docs

New sections in `server-store.md`, `server-sites.md` and `server-rendering.md` (section 10). Paths named elsewhere that change:

| Where | Part |
| --- | --- |
| `docs/ongoing/PERFORMANCE.md:59,66,77,196`; `docs/ongoing/code/server-store.md:28`; `docs/ongoing/LIBRARY.md:72,79`; `docs/ongoing/STABLE_ADDRESSES.md:171,198`; `docs/ongoing/STATIC_SITE_FOLDER.md:88,120`; `docs/ongoing/OUTBOX_COALESCING.md:68,80`; `docs/CONTRACTS.md:1415` | SV4a |
| `docs/ongoing/SERVING_ARCHITECTURES.md:202` and 213 to 232 (D1, D2); `docs/CONTRACTS.md:768,798` and 1008 to 1014; `docs/ongoing/STYLES.md:7`; `docs/ongoing/CHOICE_BUTTONS.md:81`; `docs/ongoing/FREE_WRITING.md:79,126`; `docs/diagrams/review_round_trip.md:71`; `vendor/stclair-doc-style/README.md:95`; `docs/ongoing/code/contract.md:31,32`; the headers of `static-servers.ts:3` and `write.js:24` | SV4b |
| `docs/CONTRACTS.md:623`; `docs/ongoing/FREE_WRITING.md:72,125`; `docs/ongoing/MENU_BAR.md:29`; `docs/diagrams/item_lifecycle.md:52`; `docs/diagrams/review_round_trip.md:75` | SV4c |

`contract.md:32` says a current page never carries `lahe-drawn-from`. Every rendered page does. Update `parts/target_layout.md` with the split modules and the three files it lacks. Run `npm run docs:tests` at the end of each part.

## 2. Behavior

Statements tagged **New** differ from today; the D number is in section 7. Everything else is today's behavior. "Gone", "copy" and "pair" are used as B31 and B34 define them.

### SV4a

#### `store/review-fold.ts`: the log becomes items

- **B1.** `foldEvents` takes a fold and the next events in the order of `seq`, changes the fold and answers it. Folding a log in pieces, at any cut, gives the same fold as folding it whole.
- **B2.** A fold keeps items, never events. `seq` is the highest number it has seen. Items stay in the order they were first seen; one deleted and made again goes to the end.
- **B3.** `item.created`, `item.content` and `item.ready` carry the whole record. The event's own item id and revision win over the record's. A record that is no object or has no id is dropped and reported through `onDropped`, as is one `validateChoice` or `validateRun` refuses.
- **B4.** Four fields are the server's and never taken from the carried record: `closed_by` and `closed_at` (from `item.closed`), `received_at` (from the event's stamp) and `reply_seen` (from `reply.seen`).
- **B5.** `received_at` takes the event's stamp only for a new item, a new revision or a move into `ready`. A repost keeps the one it had.
- **B6.** At the revision a reply answered, the content is the browser's and the state, the reply and `handled_not_on_page` are the server's. One exception: a committed item in `ready` or `not_handled` that arrives as a draft becomes a draft, and gets its old state back when it arrives as anything else at that revision. A `handled` one stays handled.
- **B7.** Any other carried record has no reply and `handled_not_on_page` false. When it is one revision on and its thread one round longer, the last round's `agent` is the reply the server held.
- **B8.** `item.closed` closes an item that is at exactly the revision named and may be closed. It then stays closed at that revision, whatever is reposted. Another revision, another state or an unknown item changes nothing and is reported.
- **B9.** `reply.seen` marks the item only when its stamp is the item's current reply's, and is 1 to 64 characters. Else it is reported.
- **B10.** `item.deleted` removes the item. `item.reopened` makes it `ready` at the same revision with no reply and no close.
- **B11.** `reply.folded` counts only when it was accepted, names the item's current revision, and the item is not closed there. It sets the state it carries, the reply with the event's `ts` as `at` (earlier replies kept by `retainReplies`) and `handled_not_on_page`, and clears `reply_seen`.
- **B12.** The first `review.created` gives `started_at`; the last `review.created` or `review.adopted` that names a session gives the session, else `legacy`; `review.archived` gives `ended_at`; `notes: true` on `review.created` marks a notes review. The last `page.visited` with a source hint gives the review's source.
- **B13.** `continuesFold` is true only when every event has a number and each is higher than the last.
- **B14.** A record read off the log counts as an `Item` once its id is text and the two checks of B3 pass. The fold does not call `validateItem`: old lines pass today that it would refuse.

#### `store/real-paths.ts` and `store/review-files.ts`

- **B15.** `likely(file)` is the real path a file leads to, or would have if it were there, remembered. Every link on the way is read again once per turn of the event loop. Past 40 links the path is left as spelled. `refresh(file)` forgets it when the disk disagrees.
- **B16.** `likely` only narrows a list. Whoever acts on a yes asks the disk first.
- **B17.** While a server holds a state folder (`hold` to `release`), each `meta.json` is read once and kept. Without `hold`, every ask reads the disk.
- **B18.** A change is seen on the next ask when this process wrote the file (`wrote`), when another process added the id to `meta-writes.log`, or when a review folder came or went. Each ask also looks at 32 reviews in turn, once per turn of the event loop, and `tick` at 200 more, letting requests in after each 32.
- **B19.** A line of `meta-writes.log` still being written waits for the next ask. A folder list younger than 2 seconds is read again.
- **B20.** A review with no readable `meta.json`, or one with no token, is not answered. The object handed out is frozen, carries the folder's name as `id` unless the file has one, and is in the folder list's order.

#### `sites/site-registry.ts`

- **B21.** `activate` holds one registry for a state folder, by the folder's real path, until `deactivate`. `activeFor` answers it or `null`.
- **B22.** `registryFor` answers the active one, else a read-only one built from `sites.json`, with the pages port and the `.lahe` answer from `service.json`. It writes nothing.
- **B23.** `siteNamed(registry, origin)` is the site an origin names, by the contract's `siteNameFromOrigin` with that registry's port and its `.lahe` answer. `.lahe` counts only while it stands proved.

#### `sites/page-paths.ts` (security)

- **B24.** `decodePath` refuses, with `null`: a path that does not start with `/`; `%2f` or `%5c` in any case; a segment that is `.` or `..` as sent; a bad escape; a NUL or a backslash after decoding. Hidden names pass.
- **B25.** `locate` answers where a decoded path lands:

  | Path | Site | Where |
  | --- | --- | --- |
  | starts with `/.lahe-source/` | a folder site, and the path **as sent** starts so too | the mount's folder, if the site has that prefix and `mountableDir` still allows the folder. Else nothing |
  | the same | a notes page | nothing |
  | the notes page's own name | a notes page | that file |
  | anything else | a notes page | nothing |
  | anything else | a folder site | under its root, empty segments dropped |

- **B26.** `candidateOf` never answers a path outside the base. No path, a trailing slash, or a folder means its `index.html`.

#### `sites/recorded-files.ts`

- **B27.** A review's targets are `target_paths` plus `target_path` when the list lacks it. Its sources are the Markdown files among `source_path` and `source_paths`, once each. `sourceOrderOf` puts `source_path` first only when the list lacks it. Anything that is not text is left out.
- **B28.** A review records a file when one of its paths is a path asked for as written, or has the file's name and leads to it on disk.
- **B29.** A review with Markdown sources is served from their folders. Any other is served from its targets: the folder itself, or a page's folder. A target that is not there gives none.
- **B30.** What is worked out from a frozen `meta` is kept with it, so a page load resolves no path of a review that cannot match.

#### `sites/gone-worktree.ts` (security)

- **B31.** A file under a site has a copy only when all of this holds, in this order:
  1. The site recorded a worktree root and a main checkout, and the worktree root is not on disk.
  2. Git agrees: the worktree's admin folder has no readable `gitdir`, or it names a file that is not there.
  3. The main checkout's real path is the one recorded, its `.git` is a folder, it is under home and is not home, and it is outside the state folder.
  4. The matching root inside it is inside it by real path, outside the state folder, and of the site's kind.
  5. The copy is a regular file, inside that root by real path, outside the state folder.
- **B32.** Whether a worktree root is there is asked once per turn. Steps 2 to 4 are kept 10 seconds, for 512 sites at most.
- **B33.** Only a path under a gone worktree's own root is looked up on disk.

#### `sites/moved-page.ts`

- **B34.** A page is gone when nothing is at its path, or its real path is outside every site that holds the path. A gone page of a review pairs with a new file when the gone page is in the review's list (targets, else sources), and either the old path leads to a later file in that list, or exactly one other file in the list has the same name and is there, and it is later in the list.
- **B35.** The new file must be a regular file, outside the state folder, under a site's own root. A mount does not count.
- **B36.** The answer is kept for the turn, by review, page and lists.

#### `sites/page-files.ts`

- **B37.** A file's site is the notes page that is the file, else the folder site with the deepest root above it, else the first site that mounts a folder above it.
- **B38.** `fileForPage` maps an origin and a path to the file the server would serve, or `null` for another origin or a path B24 or B25 refuses. A file that is not there is answered as its copy (B31), else as the path it would have. A real path outside the base is `null`.
- **B39.** `linkedFileForPage` answers for a path under `/.lahe-source/` only: a page inside the mount by real path, whose site lists this review for that file.
- **B40.** `fileOfItem` tries, in order: a linked page (B39); the address on a site; the pair (B34); the path a missing file would have; then, for `http://127.0.0.1:<port>` and `localhost` only, the source whose saved page has that name; then an old page server that had that port **and** served one of this review's own folders.
- **B41.** `linkAddressFor` is the first site that lists the review for the file and holds its folder.

#### `sites/file-review.ts`: one review per page (security)

- **B42.** `pickReview`, for a page of a site, passes over retired reviews and answers the newest of the first tier that has any:
  1. A review that recorded this file, or recorded it in a worktree that is gone. Never for a mounted page.
  2. On a folder site, a review served from this site's own root that is not `--only`. Never for a mounted page.
  3. On a folder site, a review the site lists for this file that is not `--only`.
- **B43.** Newest is the later of `created_at` and `served_at`; equal times go to the higher id.
- **B44.** In tier 1, when a candidate came through a gone worktree or a pair, the newest one holding a committed record on the file wins, and the plain newest when none does.
- **B45.** `holderOfFile` is the review `lahe review` opens instead of making one. Tier 1 as above; then a folder review above the file, not `--only`, with a committed record on it; then a review a link table lists for it, with one. It says whether the file was reached through a move and whether B44 decided.
- **B46.** `reviewAnswersOnSite` is the Origin check's question. True for a review, not retired, that recorded a file on the site or a gone file whose copy is there; or, on a folder site and not `--only`, that is served from the site's root or is in its link table for any file.
- **B47.** `committedRecords` never answers a draft. It uses the server's kept fold, else the log on disk.

#### `sites/page-records.ts`

- **B48.** `pageRecords` answers nothing for an origin that is no site. `records` are the review's committed records made on this page's file, under any address it had.
- **B49.** `others` are committed records on the same file from other reviews that are not retired and answer on this site (B46), or, on the file's own site, are listed for the file. A group has a title, an agent's name, and a key `g1`, `g2` and so on. It never holds a review id, a session id or a draft.
- **B50.** `spellingsFor` answers at most 16 other addresses the review's committed records on this file were made at.

#### `sites/old-origins.ts` and `sites/named-files.ts`

- **B51.** The old page servers' records are read once in a server's life. The origins of a root are its old ports, newest first, as `127.0.0.1` and `localhost`, at most 16. A port that is not one is left out.
- **B52.** `aliasMap` maps each old origin to its site's printed address, the first site winning. Once built, it asks the disk nothing.
- **B53.** `filesUnderMounts` reads `href`, `src`, `srcset`, `poster`, `data` and, when asked, CSS `url()` and `@import`, one stylesheet deep and only stylesheets of at most 512 KB. Entities are decoded first. `href` values come first, so the links kept under the limit of 256 are the ones the link writer kept.
- **B54.** A file is named only when its address is on the page's own origin, passes B24 and B25, stays inside its mount by real path, is a regular file and is no secret path. For a linked HTML page it must also be under the page's own mount and folder. (security)

### SV4b

#### `sites/page-render.ts`: what is shown while a page is drawn

- **B55.** A drawing is current while the source's modification time and size, the site's mounts and pandoc's version are what it was made from. The source is looked at before it is read, so a save during the reading makes the next ask draw again.
- **B56.** `drawPage` answers `drawn` with the current drawing, or `drawing` with what may be shown meanwhile, a promise, and whether pandoc ran out of time. It never waits.
- **B57.** What may be shown is this page's newest finished drawing by pandoc, or its plain one when it is plain because pandoc was slow. Never a drawing with other options, and never a plain page made because pandoc is missing or failed.
- **B58.** When pandoc finishes, the page is made at once from the text that was read when the drawing began, and becomes the one shown, also when the source has been saved again since. The newer text is drawn next. **New (D1).**
- **B59.** One page has one drawing in the making. Ten saves during one cost one more, not ten.
- **B60.** A page drawn plain because pandoc was slow is drawn again at the first ask, a page load or a reload check, after the time pandoc gave (`askAgainAt`, half an hour). The plain page is shown meanwhile. If pandoc is slow again, it stays until the next time. **New (D2).**
- **B61.** `pageTime(file)` is the time of the version a page under review shows: the drawing's source time, and one millisecond more when it replaced a plain one. With nothing drawn it is the file's own time, and `null` for no file. `isBehind(file)` is true while a newer version is being drawn. Asking either starts the drawing. A server started again has forgotten the plain page, so a tab left open reloads once more.
- **B62.** Every rendered page says that time in `<meta name="lahe-drawn-from">`.
- **B63.** 64 pages are kept, the least recently used leaving first. A page being drawn does not leave.
- **B64.** The addresses a page names are read out of it once. Which of them are files is asked on every page load, because one may appear later.

#### `sites/site-render.ts`

- **B65.** `drawSitePage` draws a file as its site shows it. A finished drawing adds its new mounts, and the files it names, to the site.
- **B66.** `renderForFile` answers the current drawing's HTML for the page under review. It throws the pending error while it is not ready, and is `null` for a file that is no Markdown, that no active site holds under its own root, or that cannot be drawn. It adds nothing to the site.
- **B67.** `warmSitePage` does what B65 does, for `rebuild.ts`: a link an agent adds is served before anyone loads the page.

#### `sites/rebuild.ts`

- **B68.** Lahe draws a review's saved page only when the source is Markdown, the review names a session, and one of the review's targets is exactly the path `artifactPath` gives for that source and session. Any other file belongs to someone else's build and is never written. (security)
- **B69.** `refresh` looks at the source and the copy on every call and draws each page that is not current (B70). **New (D5):** the half second in which a second ask got no look is gone.
- **B70.** A copy this process drew is current while the source has the time and size it was drawn from. A copy another process drew is current when it is not older than the source. So a save during the drawing is drawn by the next ask. **New (D5):** today it is lost until the source changes again.
- **B71.** A draw that failed is tried again when the source changes, or after a minute. **New (D5).** Today it is tried twice a second.
- **B72.** While pandoc is at work, the answer carries the pending error and the real paths of every page that waits. The other pages of the review are not held up.
- **B73.** A notes review's source is read without following a symlink, on every draw. (security)
- **B74.** After a draw, the site's page is warmed and the links are recorded for this review.
- **B75.** Each failure is said once per review and cause until a draw works. The words are in section 7.

#### `sites/served-tag.ts` (security)

- **B76.** The page a review answers on gets one script tag with that review's id and token, the address of the server, the library at `/.lahe-library/lahe-layer.js` with the server's own as the fallback, the notes and document marks, and the old addresses of B51 and B50. The file on disk is not changed.
- **B77.** A file that already carries this review's tag keeps it, and gets the document mark if it lacks it.
- **B78.** A file that carries another review's tag is sent as it is. One log line says so, once per review, file and tag.
- **B79.** A page no review answers on gets no tag and no token.

#### `sites/page-answers.ts` (security)

- **B80.** Every answer with a body, whatever its status, has `cache-control: no-store`, its type, `cross-origin-resource-policy: same-origin`, `content-security-policy: frame-ancestors 'self'`, `x-content-type-options: nosniff` and its length. A redirect has the same but for the type and `nosniff`. No answer has a CORS header.
- **B81.** Lahe's own files (the library, the house style, fonts, the diagram script, installed styles) come from the clone or the state folder, before anything in the served folder is looked at, on every name, known or not.
- **B82.** A file is sent as a stream that is closed when the browser leaves. A type not in the table is `application/octet-stream`; `.csv` and `.tsv` are plain text, so they show in the tab.
- **B83.** A page load is a request with `sec-fetch-dest: document` and `sec-fetch-mode: navigate`, both.

#### `sites/page-routes.ts`: one request

- **B84.** The steps, in this order. The first that answers ends it. (security)

  | # | Step | Answer |
  | --- | --- | --- |
  | 1 | no site by this name | Lahe's own files, else 404 with the unknown-name page |
  | 2 | not GET or HEAD | 405 |
  | 3 | the address does not start with `/` | 400 |
  | 4 | B24 refuses | 404 |
  | 5 | one of Lahe's own files | it |
  | 6 | B25 answers nothing | 404 |
  | 7 | no candidate, or it is in the state folder as spelled | 404 |
  | 8 | the file is not there | a mount: 404. Else B86 |
  | 9 | its real path leaves the base, is in the state folder, or is no file | 404. A page load of a page whose review moved on goes to the new address (B89) |
  | 10 | a secret path, by real path | 404, one log line |
  | 11 | a mount, and no page of the site names the file | 404, one log line |
  | 12 | a mounted page with a review of its own | a page load: 302 to its own address. Else the page read-only, with a note, its review tag taken out |
  | 13 | Markdown | the drawn page (B85) |
  | 14 | `.html` or `.htm` | the page with its tag (B76) and a tab icon if it has none |
  | 15 | anything else | the file |

- **B85.** A Markdown page that is `drawn` is sent. One that is `drawing` is asked for again, from step 1, when it is ready, or after one second when there is something to show; then what may be shown is sent. With nothing to show and pandoc out of time, the answer is 503 with `refresh: 15` and "Lahe is still drawing …". A page is never drawn plain because pandoc was slow the first or second time.
- **B86.** A file that is not there: its copy (B31) if there is one. A page load goes to the copy's own address when that page carries the review that holds the gone file; anything else gets the copy read-only with a note. With no copy, a page load goes to the pair's address (B89). Else 410 for a page, 404 for anything else.
- **B87.** The 410 page says the file is not there right now, that a build may still be writing it, and asks again by itself every 15 seconds. **New (D4).**
- **B88.** Only "no such file" and "not a folder" count as not there. Any other error in looking or reading is a 500, `could not read <name>`, with one log line. A page that vanishes between the look and the read is B86. **New (D4).**
- **B89.** The address of a pair is given only when that page, on its own site, is answered by the same review.
- **B90.** Every redirect's address is built from the registry and the file's path. Nothing from the request goes into it. (security)
- **B91.** Refused files have a log limit of their own, 256, so a scan cannot use up the other notes'.

#### `sites/lahe-pages.ts`

- **B92.** Every name, path and title in a page or note Lahe writes is escaped. No command is printed in them. (security)
- **B93.** The Library's address has no port when the printed port is 80.

### SV4c

#### `store/reply-files.ts` (security)

- **B94.** Reply files are regular files in the review's folder named `replies.jsonl` or `replies-<agent>.jsonl` with a safe agent name, in the order of their names. A symlink is not one. Any other name that starts with `replies` and ends in `.jsonl` is ignored, and said once.
- **B95.** A file is read from where the last read ended, whole lines only. A line with no newline yet stays for the next read.
- **B96.** The end of the last whole line is counted in bytes. **New (D7):** today a line cut inside a character makes the next read start too early, and a good line is reported as malformed.
- **B97.** A file shorter than the last read is read again from the start.

#### `store/replies.ts`: what one answer does

- **B98.** Files are read in name order and lines in file order. The server is the only reader.
- **B99.** A line's event id is `rply_` and 24 hex characters of the SHA-256 of review, file and line, as today. The second and later copy of the same line in one file has its number in the hash too. **New (D6).** A refused line's id has `rjct_` and the line number.
- **B100.** A line whose event is in the log already is passed over: not parsed, not judged, not counted, not said again. **New (D8).**
- **B101.** A line `parseReplyLine` refuses adds one `reply.rejected` event with the file, the line number and the reason, and one log line. The lines after it are read.
- **B102.** An answer counts only for the revision it names. For another one it is refused and recorded, and the item stays as it is.
- **B103.** Two answers to one revision both count, and the later one stands. So an answered item is judged as if it were `ready`. This is never done for a draft or a card the reviewer closed; both refuse every answer.
- **B104.** A `handled` answer is checked against the page (B118), unless the reviewer closed the card. Only a plain "no" holds the item: it stays as it was, with the answer on it and `handled_not_on_page` true. "Cannot tell", and a check that throws, count as yes; a throw is logged.
- **B105.** A second copy of a line is folded only when it is accepted and changes something: the item was held, or shows another answer now. Else it is passed over with no event. **New (D6).** A copy sent before the upgrade is looked at once, by the same rule.
- **B106.** Accepted or refused, a first copy is one `reply.folded` event: `accepted`, `state`, `refusal`, `handled_not_on_page`, `file` and the reply, with `proofread` and `suggestions` only when it has them. An answer to an unknown item is refused as `no item "…" in this review`.
- **B107.** While the page is not drawn, the line and those after it in its file wait. `held` names them, so a drain does not hand the items back. `pending.ready` says when to fold again.
- **B108.** Each event is one line in the log before the next answer is judged. When a write fails, the read place does not move, so the next fold reads the lines again and passes over those that landed.

#### `store/page-reading.ts` and `store/page-verdict.ts`: does the page show it?

- **B109.** Checked: a hand edit with words after it, a change of bold or italic, and a take-back that lists blocks to remove. Not checked: a comment, a note, a choice, a delete, any other take-back, a page-check round, an edit with nothing after.
- **B110.** Page and record are compared as words: markup out, the head out, entities read, quotes, dashes and spaces folded the same way.
- **B111.** An ordinary edit is held only when its new words are not on the page **and** the passage was left alone. Left alone means: nothing the review is built from was written since the reviewer committed the words; or the old words are still there as whole blocks, exactly once on the pages read.
- **B112.** The old words are no evidence when there were none, when the page had them twice when the edit was made, or when the new words contain them.
- **B113.** When the untouched passage was found, new words that lie inside it do not count as there. New words of several paragraphs must have their breaks where the reviewer put them.
- **B114.** New blocks are looked for on every `handled`, whatever else was written: all of them, in order. Then the block they follow is judged by B111, unless it is the page's start or has fewer than five words.
- **B115.** A take-back with blocks is held while one of them still follows its anchor, within as many blocks as it lists plus two. With no anchor on the page, a listed block of five words or more anywhere holds it.
- **B116.** A change of bold or italic is judged only when nothing was written: each span that gained it must be bold or italic on the page.
- **B117.** With no page read, the answer is "cannot tell".

#### `store/handled-check.ts`

- **B118.** The page is made current first (B69). Then the page of the item's own address is read: the site's file, or its pair when it is gone, else the review's targets. An item on a linked page is judged against that file, by the same lookup that names it in `review.json`.
- **B119.** A Markdown page is read as drawn, never as its source: the site's drawing, else the saved copy if it is as new as the source, else "cannot tell".
- **B120.** A page still being drawn throws the pending error. When pandoc ran out of time, the answer is "cannot tell".
- **B121.** "Written since" compares the files' times with the record's `updated_at`. A record whose time cannot be read counts as written since. A file that cannot be read is left out.
- **B122.** A page's words are read out once per version and used for every answer. **New (D10).** Today it is once per answer.

#### `store/review-projection.ts`: what `review.json` holds (security)

- **B123.** `projectFold` gives the domain's `projectReview` the review's id, times, session and notes mark, and its items without drafts. The bytes are the domain's.
- **B124.** A source hint that is gone is replaced by its copy or its pair. A linked page's `linked_file` comes from B39 only, never from the page or the record.
- **B125.** Old addresses of a page are grouped with its address now.

#### `store/projector.ts`: when it is written

- **B126.** A review is on the 5-second timer from the first ask about it until an hour after the last one, and longer while its page has spoken within the hour or an agent listens to its session. Starting a server reads no review.
- **B127.** One look at a review: fold what is new in the log, fold its reply files, fold again, and write `review.json` if needed.
- **B128.** After the first look only new events are read. When the log was rewritten, or its new lines do not continue the fold, it is read whole again.
- **B129.** `review.json` is written when the fold moved and its bytes, without `generated_at`, differ from what this process last wrote, or when the file is gone. A new process writes it once. It is written beside and renamed, owner-only.
- **B130.** A review that cannot be read or written does not stop the timer, the other reviews or the process. **New (D9).** It is said once per review and message until a look works, and tried again at the next one.
- **B131.** `tickReview` answers after a failed write with what the log holds. **New (D9).** It throws only for an unsafe review id.
- **B132.** When a page an answer waits for is ready, the review is looked at once more, without joining the timer.
- **B133.** `foldOnce` and `readOnce` look at a review without putting it on the timer.
- **B134.** `currentProjection` is the same object the file holds, with the number of drafts beside it. `currentItems` has the drafts too.
- **B135.** `awaitsAnswer(review, item, rev)` is true when the item is at that revision and is unanswered work by the domain's `isUnansweredReady`. **New**, for SV5b (section 3).

#### `store/projection.ts` and `store/review-owners.ts`

- **B136.** There is one projector for each state folder in a process.
- **B137.** `owners(dir, ids)` looks at every review named. `ownedBy(dir, session, ids, claims)` looks at the session's own, those with no real owner, new ones, those `service.json` says it owns, and 256 others in turn. A file is read again only when its size, times or inode moved.

### What is written, in which order

| When | Writes, in order | Stopped half way |
| --- | --- | --- |
| An answer is folded | one line in `events.jsonl`; then the next answer; then `review.json` | After the line: the next look writes `review.json`. Before it: the answer is read again. In the middle: the log ends the torn line (SV2) and the answer is folded again |
| A page is drawn for a site | nothing but `sites.log` and `sites.json`, for new mounts, files or links | The page is still sent. The next load adds them |
| A saved page is drawn again | fonts, script and style beside it; then the page, beside and renamed | The old page stays whole, so a later ask draws it (B71) |
| `review.json` | beside and renamed | The old one stays. The next look writes it (B129) |
| A command writes `meta.json` | the file; then its id in `meta-writes.log` | Without the line, a server sees it in its turn, within ten minutes at 7,300 reviews |

### Cost, counted

Counted by wrapping the synchronous file calls and reading the process's processor time, on this Linux machine when quiet. The page has 10,000 paragraphs and the review 300 records, unless said. "Grows with" is what the count follows.

| Path | Now | Grows with | New |
| --- | --- | --- | --- |
| A page load, HTML | 19 calls, the same at 100 and 10,000 paragraphs and at 30 and 300 records; 10 to 19 ms | the page's bytes; every review, in memory | Same |
| A page load, Markdown already drawn | 19 calls, 54 ms, most of it reading the addresses out of the page | the same | 19 calls. The addresses are read out once per drawing |
| `review.read` | 16 calls, 10 ms | the review's records | Same |
| `records.read` | 17 calls, 6 ms | records; every review, in memory | Same |
| `replies.poll` | 21 to 24 calls | nothing | Two fewer or the same |
| A post of one change | 25 calls, 12 to 24 ms | the review's records: the projection is built to be compared | Same |
| **One `handled` answer to an edit** | 28 calls and **about 41 ms: the page is read into words again for each** | **answers times the page** | at most 28 calls; the page is read once for all |
| 40 of them at once | 1,119 calls, 1.6 s in one turn | the same | one reading, about 40 ms, and under 1 ms for each answer |
| **The first look after a restart, 120 old answers** | 2,681 calls, **3.6 s in one turn, nothing written** | **every answer the review ever had, times the page** | no page read, no answer judged: one hash and one look-up for each line |
| One idle tick of the timer | 5 calls for each review on it: 50 at 10, 1,500 at 300 | reviews somebody has open | Same |
| The first page after a start, old servers' records | one `lstat` for each session: 51 at 50, 601 at 600 | sessions, once in a server's life | Same (below) |
| `aliasMap` once built | none | nothing | Same |
| A monitor's quiet poll, `ownedBy` | its own reviews and 256 others | nothing | Same |
| Drawing a page again while pandoc is slow | one run for each version asked for; a finished one can be dropped | saves | Every finished run is shown |

At several thousand reviews a page load costs about 40 ms of processor time and 180 calls (`PERFORMANCE.md`, measured there). It loops over every review in memory. SV4 keeps that: each step is a comparison of two strings. An index by file name would remove it and is easy after SV4a, because `file-review.ts` is then the only place that asks. It is not part of this slice.

**`allRecords`, the carried question.** It no longer reads every session's folder on the first page. The server reads them in slices at its start and hands them over. What is left on the first page is one `lstat` for each session folder, to see that nothing was written since. Nothing in the product writes these records any more; five test files do, after the start. It should stay: 600 calls once are a few milliseconds, and it goes with board row `LAHE-retire-old-page-servers`.

**Count these in tests:** a fold of 40 answers reads a page's words once; a new process over 120 folded answers judges none, and appends nothing; a page load twice reads the addresses out once; a `poll` with nothing new writes nothing. The files that count today (`helper_reads_only_the_tail`, `page_load_reads`, `review_files`, `site_index`, `monitor_cost`, `reviews_leave_the_watch`, `catalog_kept_rows`) pass with no number raised.

## 3. Callers

Found by script and read, every use of every export in `src` and `scripts`. All reach the modules through the forwarders. **Edit** marks a call that changes.

| Caller | Call | Arguments passed |
| --- | --- | --- |
| **SV4a** | | |
| `index.js:502,518,1275,1398` | `reviewFiles.hold(dir)`, `release(dir)`, `tick(dir)` | the state folder |
| `index.js:538` | `reviewAnswersOnSite(site, review, fn)` | the registry's site, a live review of `reviews.js`, and a function answering `movesFor(dir)`. **Edit**: `registryFor(dir)` |
| `index.js:1230` | `activate(dir, { sites, pagesPort, printedPort, laheNames, oldServers, items })` | `oldServers` is the `Map` `recordsInto` filled; `items` calls `projection.currentItems(deps, id)` |
| `index.js:1397` | `deactivate(dir)` | |
| `reviews.js:245` | `wrote(dir, id)` | after `meta.json` is in place |
| `reviews.js:264` | `worldOf(dir)`, then `.filling(count)` and `.held(id)` | `count` is 50, or `Infinity` |
| `reviews.js:805,818` | `movedCopyOf(dir, source)`; `movedFileOf(dir, review, review.source_path)` | a live review, not frozen. Both in a `try` |
| `reviews.js:1078,1100,1179` | `fileForPage(dir, pageOrigin, pagePath)`; `linkedFileForPage(dir, id, pagePath)`; `servesFile(dir, target)` | origin and path from the request: any text, or `null` |
| `routes.js:409` | `pageRecords(dir, review, origin, pagePath, items)` | the last two may be `null` and `[]` |
| `catalog_sites.js:93,205,226,256` | `entryOver(dir, sites)`; `movedPlaceIn(entry, file)`; `holderOfFile(dir, file)` | an entry with only `sites` and `stateDir`: hence `MoveRegistry` |
| `catalog_actions.js:579,581`, `catalog_reader.js:1520` | `isHeld(dir)`, `read(dir)` | reads `meta.agent_session_id` |
| `catalog_reader.js:796-832,996` | `continuesFold`, `foldEvents`, `createFold`, `itemsOf`, `project(id, events)` | events parsed there, from a file it reads itself |
| `review.js:280,530` | `holderOfFile(dir, target)`, `linkAddressFor(dir, id, target)` | a process with no active registry; reads `.review`, `.meta`, `.tier`, `.moved`, `.ruled` |
| `status.js:866,869`, `reply.js:385`, `session.js:409`, `routes.js:524` | `itemsFrom(events)`, `project(id, events)` | the whole log |
| **SV4b** | | |
| `index.js:522` | `createPageRoutes({ dir, sites, log, printedPort })` | then `.handle(req, res, name)` in a `try` that answers 500 |
| `index.js:665` | `libraryAddress(port)` | a number |
| `add.js:1408,1451,1454` | `LIBRARY_PATH` | |
| `reviews.js:972` | `createRebuilder({ dir, log, clock, ttlMs })` | **Edit**: `{ dir, log }` |
| `reviews.js:1083` | `waitsFor(rebuilder.refresh(review), siteFile) \|\| stillDrawing(siteFile)` | **Edit**: call `refresh` in the `try`, then answer `pageTime(siteFile)`. It is the file's own time for anything but a drawn page |
| `reviews.js:1104` | `stillDrawing(linkedFile) ? null : fileMtimeIso(linkedFile)` | **Edit**: `pageTime(linkedFile)` |
| `routes.js:436` | `targetMtime === null && !request.waited && pandoc.busy()` | **Edit**: `!request.waited && pandoc.busy() && deps.reviews.pageIsBehind(…)`, with the arguments of `targetMtime`. `reviews.js` gains `pageIsBehind`, which maps the page to its file the same way and asks `isBehind`. The half second of waiting stays |
| **SV4c** | | |
| `index.js:653,699,1238` | `foldOnce(deps, id)`, `startWatching(deps)`, `currentItems(deps, id)` | `deps` is the whole router object |
| `routes.js:94,329,424` | `tickReview(deps, id)` | reads `summary.accepted.length` |
| `routes.js:323-353,404,716` | `readOnce`, `startWatching(deps, [id])`, `heldReplies`, `currentProjection`, `currentItems` | reads `projection`, `draft_count` |
| `monitor.js:490`, `status.js:1231` | `createReviewOwners()`; `ownedBy(dir, session, ids, ready && ready.reviews)` | the last may be `undefined` or `null` |
| `catalog_actions.js:592` | `reviewOwners.owners(dir, names)` | **Edit**: it reads the answer as an object. `owners` answers a `Set`, so the one caller turns it into what it had |

`routes.js` tests `typeof deps.projection.x === "function"` before most calls, because its tests pass smaller objects. Those stay until SV5b.

### What SV5b must do

1. **The wake line (`LAHE-wake-line-lost-on-full-disk`).** SV4c gives `awaitsAnswer(deps, review, item, rev)`. In `appendWakeLines`, look at the events in `result.accepted` **and** in `result.duplicates`. An accepted ready or reopened event adds a line as today. A duplicate adds one only when `awaitsAnswer` is true for its item and revision. The feed refuses a second line. Without that question, a review taken into another session would wake its new agent for answered work, because that session's feed never had the lines.
2. **A second way to lose the line, found here.** `events.append` ticks the review before it writes the wake line. When the tick throws, on a full disk, the post fails, no line is written and the retry is a duplicate. B131 ends that. Keep the order: an agent that wakes reads `review.json`.
3. **Drop `typeof wake.appendReviewEnded === "function"`** (`routes.js`, `wakeOnReviewEnd`). It is always true. SV5b owns the file.
4. The wake line is not SV4's: it has no session and no feed.

## 4. Module design

### Rules every module follows

SV1's to SV3's rules, unchanged. `fs` and `crypto` are default imports, called through the object. A `meta.json`, a carried record and a `service.json` are `unknown` until parsed. Stored and sent keys keep their snake_case.

The signatures below were type-checked together with a file of calls that uses the arguments of section 3, under the repo's strict settings, and passed ESLint. Two of them carry the design:

- **`Drawing`** is a union on `state`, so no caller can show a page without deciding what to do while it is drawn. The thrown pending error stays only where a call goes up through code that cannot wait: `renderForFile`, `refresh` and the handled check.
- **`AcceptedReply` and `RefusedReply`** are two types, so a refused answer always has its reason and an accepted one its state.

### Checks on strings that become types

| Today | Becomes |
| --- | --- |
| `error.pending`, `error.kept`, `error.stalled` read off an error by `page_routes.js` | `Drawing` |
| `foldEvents` keeping six objects by item id | One `Map` of `FoldedItem` |
| `seen["!line:" + file]`, `seen["!waiting:" + file]` beside the offsets | One record for each file: offset, line number, waiting lines, counts of repeated lines |
| A registry that may lack `laheNames`, `printedPort` or `items`, tested at eleven places | `Registry`, filled in by `activate` and `registryFor` |
| `reason` strings in `rebuild.js` | `RefreshReason` |
| A tier as any number | `1 \| 2 \| 3` |

### SV4a

#### `src/server/store/review-fold.ts`

```ts
import type { ItemState, Item } from "../../contract/record.ts";
import type { LoggedEvent } from "../../contract/events.ts";

export interface FoldedItem {
  readonly item: Item;
  readonly replyRev: number | null;
  readonly withdrawnFrom: ItemState | null;
  readonly closedRev: number | null;
}
export interface ReviewTimes {
  readonly started_at: string | null;
  readonly ended_at: string | null;
  readonly agent_session_id: string;
  readonly notes: boolean;
}
export interface ReviewFold {
  readonly entries: Map<string, FoldedItem>;
  times: ReviewTimes;
  sourcePath: string | null;
  seq: number;
}
export type OnDropped = (event: LoggedEvent, reason: string) => void;
export interface FoldOptions {
  readonly onDropped?: OnDropped | undefined;
}
export function createFold(): ReviewFold;
export function foldEvents(fold: ReviewFold, events: readonly LoggedEvent[], options?: FoldOptions): ReviewFold;
export function continuesFold(fold: ReviewFold, events: readonly LoggedEvent[]): boolean;
export function itemsOf(fold: ReviewFold): Item[];
export function itemsFrom(events: readonly LoggedEvent[], options?: FoldOptions): Item[];
```

#### `src/server/store/real-paths.ts`

```ts
export function realOrNull(file: string): string | null;
export function likely(file: string): string;
export function refresh(file: string): void;
```

#### `src/server/store/review-files.ts`

```ts
export interface ReviewMeta {
  readonly id: string;
  readonly token: string;
  readonly target_path?: unknown;
  readonly target_paths?: unknown;
  readonly source_path?: unknown;
  readonly source_paths?: unknown;
  readonly agent_session_id?: unknown;
  readonly name?: unknown;
  readonly notes?: unknown;
  readonly only_recorded_pages?: unknown;
  readonly created_at?: unknown;
  readonly served_at?: unknown;
  readonly retired_at?: unknown;
  readonly [field: string]: unknown;
}
export interface HeldReview {
  readonly id: string;
  readonly meta: ReviewMeta;
}
export interface ReviewFiles {
  read(): readonly HeldReview[];
  filling(count: number): Generator<undefined, void>;
  held(id: string): ReviewMeta | null;
  of(id: string): ReviewMeta | null;
  recheck(): void;
  mark(id: string): void;
}
export const WRITES_FILE = "meta-writes.log";
export const RECHECK = 32;
export const TICK_REVIEWS = 200;
export function parseMeta(id: string, value: unknown): ReviewMeta | null;
export function hold(dir: string): void;
export function isHeld(dir: string): boolean;
export function release(dir: string): void;
export function worldOf(dir: string): ReviewFiles;
export function read(dir: string): readonly HeldReview[];
export function metaOf(dir: string, id: string): ReviewMeta | null;
export function wrote(dir: string, id: string): void;
export function tick(dir: string): Promise<void>;
```

#### `src/server/sites/site-registry.ts`

```ts
import type { Item } from "../../contract/record.ts";
import type { Sites } from "./sites.ts";
import type { PageServerRecord, RecordsHeld } from "./static-servers.ts";

export interface MoveRegistry {
  readonly sites: Pick<Sites, "list" | "index" | "get">;
  readonly stateDir: string;
}
export interface Registry extends MoveRegistry {
  readonly sites: Sites;
  readonly pagesPort: number;
  readonly laheNames: () => boolean;
  readonly printedPort: () => number | null;
  readonly items: ((reviewId: string) => readonly Item[] | null) | null;
  readonly oldRecords: () => readonly PageServerRecord[];
}
export interface ActiveOptions {
  readonly sites: Sites;
  readonly pagesPort: number;
  readonly laheNames?: (() => boolean) | undefined;
  readonly printedPort?: (() => number | null) | undefined;
  readonly items?: ((reviewId: string) => readonly Item[] | null) | undefined;
  readonly oldServers?: RecordsHeld | undefined;
}
export function activate(dir: string, options: ActiveOptions): void;
export function deactivate(dir: string): void;
export function activeFor(dir: string): Registry | null;
export function registryFor(dir: string): Registry;
export function entryOver(dir: string, sites: Sites): MoveRegistry;
export function siteNamed(registry: Registry, origin: unknown): string | null;
```

#### `src/server/sites/page-paths.ts`

```ts
import type { SiteEntry } from "./site-entry.ts";

export const MOUNT_ROOT = "/.lahe-source/";
export interface Place {
  readonly base: string;
  readonly prefix: string;
  readonly relative: string;
  readonly mounted: boolean;
  readonly page: boolean;
}
export type Served = Pick<SiteEntry, "mode" | "mounts" | "root"> | { readonly mode: "mounts-only"; readonly mounts: Readonly<Record<string, string>> };
export function decodePath(rawPath: unknown): string | null;
export function locate(site: Served, decoded: string, rawPath: string): Place | null;
export function candidateOf(place: Place, decoded: string): string | null;
export function mountPrefixOf(urlPath: string): string | null;
export function urlDirOf(prefix: string, base: string, file: string): string;
```

#### `src/server/sites/recorded-files.ts`

```ts
import type { ReviewMeta } from "../store/review-files.ts";

export type RecordedPaths = Pick<ReviewMeta, "target_path" | "target_paths" | "source_path" | "source_paths">;
export interface RecordedPlace {
  readonly text: string;
  readonly file: string;
  readonly base: string;
  readonly folder: string;
}
export interface RecordedPlaces {
  readonly targets: readonly RecordedPlace[];
  readonly sources: readonly RecordedPlace[];
  readonly files: readonly RecordedPlace[];
}
export function targetsOf(review: RecordedPaths): readonly string[];
export function markdownSourcesOf(review: RecordedPaths): readonly string[];
export function sourceOrderOf(review: RecordedPaths): readonly string[];
export function recordedFiles(review: RecordedPaths): readonly string[];
export function placesOf(review: RecordedPaths): RecordedPlaces;
export function placeOf(text: string): RecordedPlace;
export function namesFile(place: RecordedPlace, real: string): boolean;
export function recordsFile(review: RecordedPaths, asked: readonly string[], real: string | null): boolean;
export function servedRootsOf(review: RecordedPaths): readonly string[];
export function mayServeFrom(review: RecordedPaths, test: (folder: string) => boolean): boolean;
export function servesFrom(review: RecordedPaths, root: string): boolean;
```

#### `src/server/sites/gone-worktree.ts`

```ts
import type { RecordedPaths } from "./recorded-files.ts";
import type { SiteEntry, SiteMode } from "./site-entry.ts";
import type { MoveRegistry } from "./site-registry.ts";

export interface MovedPlace {
  readonly copy: string;
  readonly twin: string;
  readonly mode: SiteMode;
}
export function movedCopyOnSite(registry: MoveRegistry, site: SiteEntry, file: string): string | null;
export function movedCopyIn(registry: MoveRegistry, file: string): string | null;
export function movedCopyOf(dir: string, file: string): string | null;
export function movedPlaceIn(registry: MoveRegistry, file: string): MovedPlace | null;
export function underATwin(registry: MoveRegistry, file: string): boolean;
export function recordedThroughMove(registry: MoveRegistry, review: RecordedPaths, file: string): boolean;
export function recordsACopyOn(registry: MoveRegistry, site: SiteEntry, review: RecordedPaths): boolean;
export function moveOfSite(dir: string, name: string): { readonly twin: string } | null;
```

#### `src/server/sites/moved-page.ts`

```ts
import type { RecordedPaths } from "./recorded-files.ts";
import type { MoveRegistry } from "./site-registry.ts";

export interface PairingReview extends RecordedPaths {
  readonly id: string;
}
export function goneByPath(registry: MoveRegistry, file: string): boolean;
export function pairOf(registry: MoveRegistry, review: PairingReview, gone: string): string | null;
export function pairsInto(registry: MoveRegistry, review: PairingReview, target: string): boolean;
export function movedFileOf(dir: string, review: PairingReview, file: string): string | null;
```

#### `src/server/sites/old-origins.ts`

```ts
import type { LoopbackPortOrigin, PathAlias } from "../../contract/script-tag.ts";
import type { RecordedPaths } from "./recorded-files.ts";
import type { SiteEntry } from "./site-entry.ts";
import type { Registry } from "./site-registry.ts";

export interface OldServer {
  readonly root: string;
  readonly ports: readonly number[];
  readonly at: string;
}
export interface OldSpellings {
  readonly origins: readonly LoopbackPortOrigin[];
  readonly paths: readonly PathAlias[];
}
export function oldServersOf(registry: Registry): readonly OldServer[];
export function aliasesFor(registry: Registry, site: Pick<SiteEntry, "root">): readonly LoopbackPortOrigin[];
export function oldSpellings(registry: Registry, site: Pick<SiteEntry, "root">, file: string | null, review: RecordedPaths): OldSpellings;
export function aliasMap(dir: string): Readonly<Record<string, string>>;
```

#### `src/server/sites/page-files.ts`

```ts
import type { Item } from "../../contract/record.ts";
import type { PairingReview } from "./moved-page.ts";
import type { NamedSite } from "./site-entry.ts";
import type { ListedSites } from "./site-index.ts";
import type { Registry } from "./site-registry.ts";

export type Addressed = Pick<Item, "page_origin" | "page_path">;
export interface AddressedReview extends PairingReview {
  readonly agent_session_id?: unknown;
}
export function siteForFile(sites: ListedSites, file: string): NamedSite | null;
export function servesFile(dir: string, file: string): boolean;
export function fileForPage(dir: string, origin: unknown, pagePath: unknown): string | null;
export function linkedFileForPage(dir: string, reviewId: string, pagePath: unknown): string | null;
export function pairedPageFor(dir: string, review: PairingReview, origin: unknown, pagePath: unknown): string | null;
export function fileOfItem(dir: string, registry: Registry, review: AddressedReview, item: Addressed): string | null;
export function linkAddressFor(dir: string, reviewId: string, file: string): { readonly name: string; readonly path: string } | null;
```

#### `src/server/sites/file-review.ts`

```ts
import type { Item } from "../../contract/record.ts";
import type { SafeId } from "../../contract/safe-id.ts";
import type { HeldReview, ReviewMeta } from "../store/review-files.ts";
import type { RecordedPaths } from "./recorded-files.ts";
import type { SiteEntry } from "./site-entry.ts";
import type { MoveRegistry, Registry } from "./site-registry.ts";

export interface PageAsked {
  readonly paths: readonly string[];
  readonly real: string | null;
  readonly mounted: boolean;
}
export interface PageReview {
  readonly review: SafeId;
  readonly token: string;
  readonly notes: boolean;
  readonly meta: ReviewMeta;
}
export interface Holder {
  readonly review: string;
  readonly meta: ReviewMeta;
  readonly tier: 1 | 2 | 3;
  readonly moved?: boolean;
  readonly ruled?: boolean;
}
export type AnsweringReview = RecordedPaths & Pick<ReviewMeta, "retired_at" | "only_recorded_pages"> & { readonly id: string };
export function pickReview(dir: string, site: SiteEntry, asked: PageAsked): PageReview | null;
export function reviewAnswersOnSite(site: SiteEntry, review: AnsweringReview, moves?: () => MoveRegistry | null): boolean;
export function hasOwnReview(registry: Registry, file: string, reviews: readonly HeldReview[]): boolean;
export function holderOfFile(dir: string, file: string): Holder | null;
export function committedRecords(dir: string, registry: Registry, reviewId: string): readonly Item[];
```

#### `src/server/sites/page-records.ts`

```ts
import type { Item } from "../../contract/record.ts";
import type { Spelling } from "../../contract/script-tag.ts";
import type { AnsweringReview, PageReview } from "./file-review.ts";

export interface OtherRecords {
  readonly key: string;
  readonly title: string;
  readonly agent: string;
  readonly records: readonly Item[];
}
export interface PageRecords {
  readonly records: readonly Item[];
  readonly others: readonly OtherRecords[];
}
export function pageRecords(dir: string, review: AnsweringReview, origin: string | null, pagePath: string | null, items: readonly Item[]): PageRecords;
export function spellingsFor(dir: string, siteName: string, pagePath: string, file: string | null, match: PageReview): readonly Spelling[];
```

#### `src/server/sites/named-files.ts`

```ts
export interface NamedFiles {
  readonly files: readonly string[];
  readonly over: number;
}
export interface Within {
  readonly prefix: string;
  readonly dir: string;
}
export interface ScanOptions {
  readonly limit?: number | undefined;
  readonly within?: Within | undefined;
  readonly css?: boolean | undefined;
}
export function addressesIn(html: string, css: boolean): readonly string[];
export function filesNamed(addresses: readonly string[], urlDir: string, mounts: Readonly<Record<string, string>>, options?: ScanOptions): NamedFiles;
export function filesUnderMounts(html: string, urlDir: string, mounts: Readonly<Record<string, string>>, options?: ScanOptions): NamedFiles;
```

### SV4b

#### `src/server/sites/page-render.ts`

```ts
import type { Mount } from "../rendering/markdown-links.ts";

export interface RenderOptions {
  readonly assetPrefix: string;
  readonly mounts: Readonly<Record<string, string>>;
  readonly siteRoot: string | null;
  readonly noFollow: boolean;
  readonly note: string | null;
}
export interface PageRender {
  readonly html: string;
  readonly note: string | null;
  readonly added: readonly Mount[];
  readonly linked: readonly string[];
  readonly drawnFrom: string;
}
export interface PageFiles {
  readonly files: readonly string[];
  readonly over: number;
}
export type Drawing =
  | { readonly state: "drawn"; readonly render: PageRender }
  | { readonly state: "drawing"; readonly shown: PageRender | null; readonly ready: Promise<void>; readonly stalled: boolean };
export function drawPage(file: string, options: RenderOptions): Drawing;
export function filesOf(render: PageRender, options: RenderOptions): PageFiles;
export function pageTime(file: string): string | null;
export function isBehind(file: string): boolean;
export function datedPage(render: PageRender): string;
```

#### `src/server/sites/site-render.ts`

```ts
import type { NamedSite } from "./site-entry.ts";
import type { Sites } from "./sites.ts";
import type { Drawing } from "./page-render.ts";

export function drawSitePage(sites: Sites, site: NamedSite, file: string, base: string, prefix: string, note: string | null): Drawing;
export function renderForFile(dir: string, file: string): string | null;
export function warmSitePage(dir: string, file: string): void;
export function recordLinkedFor(dir: string, file: string, reviewId: string, linked: readonly string[]): void;
```

#### `src/server/sites/served-tag.ts`

```ts
import type { Spelling } from "../../contract/script-tag.ts";
import type { PageReview } from "./file-review.ts";
import type { OldSpellings } from "./old-origins.ts";

export const LIBRARY_PATH: string = "/.lahe-library/lahe-layer.js";
export function currentHelperOrigin(dir: string): string;
export function markServedAsDocument(html: string): string | null;
export function withReviewTag(dir: string, match: PageReview, target: string, html: string, old: OldSpellings, spellings: readonly Spelling[]): string;
export function placeNote(html: string, note: string): string;
export function withoutReviewTag(html: string): string;
```

#### `src/server/sites/lahe-pages.ts`

```ts
export function libraryAddress(printedPort: number): string;
export function unknownNamePage(name: string, libraryHref: string): string;
export function gonePage(file: string, libraryHref: string): string;
export function movedNote(goneFile: string, shownFile: string, libraryHref: string, heldBy: string | null): string;
export function ownReviewNote(file: string): string;
```

#### `src/server/sites/page-answers.ts`

```ts
import type http from "node:http";
import type { HelperLog } from "../store/helper-log.ts";

export type Request = Pick<http.IncomingMessage, "method" | "url" | "headers">;
export interface PageAnswers {
  text(status: number, body: string, headers?: Readonly<Record<string, string>>): void;
  html(status: number, body: string, headers?: Readonly<Record<string, string>>): void;
  notFound(): void;
  redirect(location: string): void;
  file(file: string, size: number): void;
}
export function answersFor(req: Request, res: http.ServerResponse): PageAnswers;
export function isPageLoad(req: Request): boolean;
export function createPackagedFiles(options: { readonly dir: string; readonly log: HelperLog | null }): (answers: PageAnswers, decoded: string) => boolean;
```

#### `src/server/sites/page-routes.ts`

```ts
import type http from "node:http";
import type { HelperLog } from "../store/helper-log.ts";
import type { Sites } from "./sites.ts";

export interface PageRoutesOptions {
  readonly dir: string;
  readonly sites: Sites;
  readonly log?: HelperLog | null | undefined;
  readonly printedPort?: (() => number | null) | undefined;
}
export interface PageRoutes {
  handle(req: http.IncomingMessage, res: http.ServerResponse, name: string): void;
}
export function createPageRoutes(options: PageRoutesOptions): PageRoutes;
```

#### `src/server/sites/rebuild.ts`

```ts
import type { PandocPendingError } from "../rendering/pandoc-process.ts";
import type { HelperLog } from "../store/helper-log.ts";
import type { RecordedPaths } from "./recorded-files.ts";

export type RebuiltReview = RecordedPaths & {
  readonly id?: unknown;
  readonly agent_session_id?: unknown;
  readonly notes?: unknown;
};
export interface RenderPair {
  readonly source: string;
  readonly target: string;
  readonly session: string;
}
export type RefreshReason =
  | "not-a-rendered-markdown-review"
  | "source-missing"
  | "artifact-is-current"
  | "source-is-newer"
  | "render-failed"
  | "same-failure"
  | "render-pending";
export type Refreshed =
  | { readonly rendered: boolean; readonly reason: Exclude<RefreshReason, "render-pending">; readonly pending?: undefined }
  | { readonly rendered: false; readonly reason: "render-pending"; readonly pending: PandocPendingError; readonly waitingFor: readonly string[] };
export interface Rebuilder {
  refresh(review: RebuiltReview): Refreshed;
}
export function renderableOf(dir: string, review: RebuiltReview): RenderPair | null;
export function renderablesOf(dir: string, review: RebuiltReview): readonly RenderPair[];
export function waitsFor(refreshed: Refreshed | null, file: string): boolean;
export function createRebuilder(options: { readonly dir: string; readonly log?: HelperLog | null | undefined }): Rebuilder;
```

### SV4c

#### `src/server/store/reply-files.ts`

```ts
import type { SafeId } from "../../contract/safe-id.ts";

export interface ReplyFile {
  readonly file: string;
  readonly agent: SafeId | null;
  readonly path: string;
}
export interface IgnoredFile {
  readonly file: string;
  readonly reason: string;
}
export interface ReadLines {
  readonly lines: readonly string[];
  readonly offset: number;
  readonly refolded: boolean;
}
export function discover(dir: string, reviewId: string): { readonly files: readonly ReplyFile[]; readonly ignored: readonly IgnoredFile[] };
export function readFrom(file: string, offset: number): ReadLines;
```

#### `src/server/store/replies.ts`

```ts
import type { Item, ItemState } from "../../contract/record.ts";
import type { Reply } from "../../contract/replies.ts";
import type { EventLog } from "./event-log.ts";
import type { IgnoredFile } from "./reply-files.ts";

export type PageShows = (reviewId: string, item: Item) => boolean | null;
export interface AcceptedReply {
  readonly accepted: true;
  readonly item: string;
  readonly state: ItemState;
  readonly file: string;
  readonly reply: Reply;
  readonly refusal: null;
  readonly not_on_page: boolean;
}
export interface RefusedReply {
  readonly accepted: false;
  readonly item: string;
  readonly state: ItemState | null;
  readonly file: string;
  readonly reply: Reply;
  readonly refusal: string;
  readonly not_on_page: false;
}
export interface RejectedLine {
  readonly file: string;
  readonly line: number;
  readonly reason: string;
}
export interface FoldSummary {
  readonly accepted: readonly AcceptedReply[];
  readonly refused: readonly RefusedReply[];
  readonly rejected: readonly RejectedLine[];
  readonly ignoredFiles: readonly IgnoredFile[];
  readonly refolded: boolean;
  readonly files: number;
  readonly pending: { readonly ready: Promise<void> } | null;
}
export interface HeldReply {
  readonly item: string;
  readonly rev: number;
}
export interface ReplyFolder {
  fold(reviewId: string): FoldSummary;
  held(reviewId: string): readonly HeldReply[];
}
export interface ReplyFolderOptions {
  readonly dir: string;
  readonly log: EventLog;
  readonly items?: ((reviewId: string) => readonly Item[]) | undefined;
  readonly pageShows?: PageShows | undefined;
}
export function foldEventId(reviewId: string, file: string, line: string, time?: number): string;
export function createReplyFolder(options: ReplyFolderOptions): ReplyFolder;
```

#### `src/server/store/page-reading.ts`

```ts
import type { LeafBlock } from "../../domain/run-match.ts";

export interface PageReading {
  blocks(): readonly string[] | null;
  leaves(): readonly LeafBlock[] | null;
}
export function comparable(html: string): string | null;
export function blocksOf(html: string): readonly string[] | null;
export function readPage(html: string): PageReading;
```

#### `src/server/store/page-verdict.ts`

```ts
import type { Item } from "../../contract/record.ts";
import type { PageReading } from "./page-reading.ts";

export function checkable(item: Item | null | undefined): item is Item;
export function verdictFor(pages: readonly PageReading[], item: Item, nothingWritten: boolean): boolean | null;
```

#### `src/server/store/run-verdict.ts`

```ts
import type { Item } from "../../contract/record.ts";
import type { PageReading } from "./page-reading.ts";

export function isRunTakeBack(item: Item): boolean;
export function runIsOnAPage(pages: readonly PageReading[], item: Item): boolean | null;
export function anchorToCheck(item: Item): Item | null;
export function takeBackVerdict(pages: readonly PageReading[], item: Item): boolean | null;
export function formatVerdict(pages: readonly PageReading[], item: Item): boolean | null;
```

#### `src/server/store/handled-check.ts`

```ts
import type { Item } from "../../contract/record.ts";
import type { Rebuilder } from "../sites/rebuild.ts";
import type { HelperLog } from "./helper-log.ts";
import type { PageShows } from "./replies.ts";
import type { ReviewMeta } from "./review-files.ts";

export interface HandledCheck {
  readonly pageShows: PageShows;
}
export interface HandledCheckOptions {
  readonly dir: string;
  readonly log?: HelperLog | null | undefined;
  readonly rebuild?: Rebuilder | undefined;
}
export type CheckedReview = Omit<ReviewMeta, "token">;
export function pageFilesFor(review: CheckedReview, item: Item, dir: string): readonly string[];
export function touchedSince(review: CheckedReview, item: Item, dir: string): boolean;
export function createHandledCheck(options: HandledCheckOptions): HandledCheck;
```

#### `src/server/store/review-projection.ts`

```ts
import type { LoggedEvent } from "../../contract/events.ts";
import type { ReviewJson } from "../../domain/review-json.ts";
import type { OriginAliases } from "../../domain/review-pages.ts";
import type { OnDropped, ReviewFold } from "./review-fold.ts";

export interface ProjectionOptions {
  readonly generated_at?: string | undefined;
  readonly linkedFileFor?: ((pagePath: string) => string | null) | undefined;
  readonly movedPathFor?: ((file: string) => string | null) | undefined;
  readonly originAliases?: OriginAliases | undefined;
  readonly onDropped?: OnDropped | undefined;
}
export function projectFold(reviewId: string, fold: ReviewFold, options?: ProjectionOptions): ReviewJson;
export function project(reviewId: string, events: readonly LoggedEvent[], options?: ProjectionOptions): ReviewJson;
```

#### `src/server/store/projector.ts`

```ts
import type { Item } from "../../contract/record.ts";
import type { ReviewJson } from "../../domain/review-json.ts";
import type { EventLog } from "./event-log.ts";
import type { HandledCheck } from "./handled-check.ts";
import type { FoldSummary, HeldReply } from "./replies.ts";

export const WATCH_KEEP_MS: number = 60 * 60 * 1000;
export interface Tick {
  readonly wrote: boolean;
  readonly seq: number;
  readonly summary: FoldSummary | null;
}
export interface CurrentProjection {
  readonly projection: ReviewJson;
  readonly draft_count: number;
}
export interface ProjectorCounters {
  ticks: number;
  folds: number;
  writes: number;
  skips: number;
  dropped: number;
}
export interface ProjectorOptions {
  readonly dir: string;
  readonly log: EventLog;
  readonly intervalMs?: number | undefined;
  readonly now?: (() => number) | undefined;
  readonly wanted?: ((reviewId: string, now: number) => boolean) | undefined;
  readonly handledCheck?: HandledCheck | undefined;
}
export interface Projector {
  readonly counters: ProjectorCounters;
  start(reviewIds?: readonly string[]): void;
  stop(): void;
  watch(reviewId: string): void;
  watching(): readonly string[];
  tick(): void;
  tickReview(reviewId: string): Tick;
  currentProjection(reviewId: string): CurrentProjection;
  currentItems(reviewId: string): readonly Item[];
  foldOnce(reviewId: string): Tick;
  readOnce(reviewId: string): CurrentProjection;
  heldReplies(reviewId: string): readonly HeldReply[];
  awaitsAnswer(reviewId: string, item: string, rev: number | null): boolean;
}
export function createProjector(options: ProjectorOptions): Projector;
```

#### `src/server/store/projection.ts`

```ts
import type { Item } from "../../contract/record.ts";
import type { ListeningStore } from "../sessions/liveness.ts";
import type { EventLog } from "./event-log.ts";
import type { CurrentProjection, Projector, Tick } from "./projector.ts";
import type { HeldReply } from "./replies.ts";

export interface OpenReviews {
  lastSeenAt(reviewId: string): string | null;
  get(reviewId: string): { readonly agent_session_id?: string | undefined } | null;
}
export interface ProjectionDeps {
  readonly log: EventLog;
  readonly now?: (() => number) | undefined;
  readonly reviews?: OpenReviews | undefined;
  readonly agentSessions?: ListeningStore | undefined;
}
export function attach(deps: ProjectionDeps): Projector;
export function stillOpen(deps: Pick<ProjectionDeps, "reviews" | "agentSessions">, reviewId: string, now: number): boolean;
export function startWatching(deps: ProjectionDeps, reviewIds?: readonly string[]): Projector;
export function tickReview(deps: ProjectionDeps, reviewId: string): Tick;
export function currentProjection(deps: ProjectionDeps, reviewId: string): CurrentProjection;
export function currentItems(deps: ProjectionDeps, reviewId: string): readonly Item[];
export function foldOnce(deps: ProjectionDeps, reviewId: string): Tick;
export function readOnce(deps: ProjectionDeps, reviewId: string): CurrentProjection;
export function heldReplies(deps: ProjectionDeps, reviewId: string): readonly HeldReply[];
export function awaitsAnswer(deps: ProjectionDeps, reviewId: string, item: string, rev: number | null): boolean;
```

#### `src/server/store/review-owners.ts`

```ts
export const SLICE = 256;
export type Claims = Readonly<Partial<Record<string, { readonly agent_session_id?: string | undefined }>>>;
export interface ReviewOwners {
  owners(dir: string, ids: readonly string[]): ReadonlySet<string>;
  ownedBy(dir: string, sessionId: string, ids: readonly string[], claims?: Claims | null): string[];
}
export function createReviewOwners(): ReviewOwners;
```

### Names that change

| Old | New |
| --- | --- |
| `registryEntry`, `movesFor` | `registryFor` |
| `injectForMatch` | `withReviewTag`, which always answers the HTML to send |
| `stillDrawing` | `isBehind` and `pageTime` |
| `renderSitePage` | `drawSitePage` |
| `fold.byId`, `order`, `replyRev`, `withdrawnFrom`, `closedRev` | `fold.entries` |
| `anchorView` checked inside `runVerdictFor` | `anchorToCheck`, so `run-verdict.ts` does not call back into `page-verdict.ts` |

## 5. Security

The rules come from D11 (tokens), D12 (page text is data) and the path rules of the original architecture. **Nothing here is weakened, reordered or merged.** Four differences touch a file that has a check in it, and each leaves the checks as they were:

| Difference | What it does near a check | Recommendation |
| --- | --- | --- |
| D4, a file that cannot be read is a 500 | An unreadable file was "gone", so its copy or pair could be looked for. Now it is refused earlier. The body names only the file's own name | Yes |
| D1, a finished older drawing is shown | The page is made from text that passed the same reading rules (`noFollow` included) when it was read | Yes |
| D6, a repeated answer counts | The file of answers is not authenticated, and was not. A repeat can do only what its first copy could | Yes |
| D8, known lines are passed over | An id is a hash of the whole line, so a changed line is a new one | Yes |

**None needs the owner's word before the build.** One question about page text is in section 11, question 5.

**What was done.** Each check was taken out of a copy of today's code and the unit files that cover it were run: 61 changes. 45 made a case fail. The other 16 did not: in some a second check behind it still holds, and in some nothing does. All 16 are marked **new** below and get a test that fails.

**What the builder does.** For each row, make the change in the new module, run the test, see it fail, put the line back. Hand back the table with what happened. Line numbers are today's.

### Paths and symlinks (SV4a, SV4b)

| Check | Protects | Test | The change that must fail it |
| --- | --- | --- | --- |
| Dot segments (B24) | Files above the root | `sites_pages` 84 | Take the test out |
| Encoded slash and backslash (B24) | The same. The base check behind it held today | `page-paths.test.ts` **new**: `/a%2Fb`, `/a%5cb` are `null` | The same |
| NUL and backslash (B24) | The same | `page-paths.test.ts` **new**: `%00`, and a raw `\` | The same |
| A mount only under its literal prefix (B25) | A mount reached by a spelling the checks do not see | `sites_pages` 109 | Compare the decoded path only |
| A mount's folder is under home (B25) | Files outside home, whatever `sites.json` holds | `mount_files` 154 | Leave `mountableDir` out |
| A notes page serves itself only (B25) | Its neighbours | `sites_pages` 133 | Take the name check out |
| The state folder, as spelled and by real path (B84 7, 9) | The CLI secret, every token, every log | `sites_state_dir_hidden` 18 | Take either out |
| The state folder, for a copy (B86) | The same, through a worktree. B31's own check held today | `page-routes.test.ts` **new**, with B31 answering a file in the state folder | Take it out |
| A link that leaves the base (B84 9) | Files outside the site | `page_routes_carried` 111, `hidden_files_served` 123 | Leave the base check out |
| Secret paths (B84 10) | Keys and credentials | `mount_files` 289, 360, 372 | Skip it |
| Only named files under a mount (B84 11) | Neighbours of a linked file | `mount_files` 165 and ten more | Skip it |
| What a page may name: inside its mount, no secret (B54) | The list those two rely on | `mount_files` 126, 323 | Leave each out |
| A linked page names only its own folder (B54) | Files its author picks elsewhere | `mount_files` 212 | Leave `within` out |
| A gone worktree: git agrees (B31 2) | A copy shown for a worktree that only moved | `review_follows_document` 178, 193 | Skip it |
| The main checkout is under home, and is the one recorded (B31 3) | Files from a path a folder names | `review_follows_document` 232, 248 | Skip each |
| The main checkout is outside the state folder (B31 3) | The state folder. B31 4 held today | `gone-worktree.test.ts` **new**: `moveOfSite` with the root check of step 4 passing | Skip it |
| The matching root and the copy stay inside (B31 4, 5) | Links out of the checkout | `review_follows_document` 213, 222 | Skip each |
| A pair is outside the state folder and is a site's page (B35) | A page moved to a file nobody serves | `comments_follow_move` 225, 340 | Skip each |
| Redirects come from the registry (B90) | An open redirect | `page-routes.test.ts` **new**: a request whose query, fragment and Host name other places gets the same address | Add the request's query |
| Only a page load is redirected (B83) | A page's own fetch sent to another site | `each_page_comments` 109, `review_follows_document` 432, `comments_follow_move` 401 | Always true |
| GET and HEAD only (B84 2) | | `sites_pages` 327 | Take it out |

### Tokens and what a page may load (SV4a, SV4b)

| Check | Protects | Test | The change that must fail it |
| --- | --- | --- | --- |
| Retired reviews answer nowhere (B42, B46) | A token given out after the review ended | `review_retire` 60 | Skip it, in each |
| `--only` (B42) | The token on pages not under review | `sites_binding` 99, 106, `sites_linked_docs` 112, 165 | Skip it |
| `--only` in the Origin check (B46) | Another page of the site posting to the review. **Nothing failed today** | `file-review.test.ts` **new**: an `--only` review does not answer for the site's other pages or its link table | Skip it |
| A mounted page gets only a linking review's tag (B42) | The root review's token on somebody else's document | `sites_linked_docs` 117 | Let tier 2 apply |
| Only a listed review (B42 3, B39) | A token on a file nobody linked; a card that names a file it was not made on | `sites_linked_docs` 117, `sites_binding` 106; `linked_docs_mappers` 55, 112 | Skip each |
| A page with its own review keeps the linking tag out (B84 12) | Comments filed in the wrong review | `each_page_comments` 98 | Skip it |
| Its tag is taken out of the read-only page | A token on a page shown read-only. **Nothing failed today** | `page-routes.test.ts` **new**: a file on disk that carries a tag, shown read-only through a mount, and as a copy of a gone file: no `data-lahe-token` | Send the file as it is, in each place |
| Another review's tag is left alone (B78) | Two tags on a page | `page_routes_carried` 51 | Skip it |
| The page may be framed only by itself | A page that carries a token, inside another site's page | `hidden_files_served` 145 | Drop the header |
| `cross-origin-resource-policy` | Files read by another site's page | `sites_pages` 229 | Drop it |
| `nosniff` and `no-store` (B80) | A text file run as a script; a token kept in a cache. **Nothing failed today** | `page-answers.test.ts` **new**: every kind of answer, header by header | Drop each |
| Text in Lahe's own pages is escaped (B92) | Markup in a file name | `sites_pages` 276, 286 for the gone page. **New** in `lahe-pages.test.ts` for the copy's note: both paths and the title of the review that holds it (nothing failed today) | Drop each |
| Old addresses belong to the review's own folders (B40) | A comment moved to another review's page, because a port was used twice | `each_page_comments` 144 | Skip it |
| Other reviews' groups name no review and hold no draft (B49, B47) | A page learning ids it has no token for; half-written words | `each_page_comments` 182 | Use the review's id as the key; let drafts in |

### Reply files and `review.json` (SV4a, SV4c)

| Check | Protects | Test | The change that must fail it |
| --- | --- | --- | --- |
| The agent's name is a safe path part (B94) | A path out of the review's folder. `replyFilePath` held today | `reply-files.test.ts` **new**: the name is ignored **and** said, with `replyFilePath` never called | Take the name rule out |
| A reply file is a regular file (B94) | A link to a file elsewhere read as answers. **Nothing failed today** | `reply-files.test.ts` **new**: a symlink named `replies-x.jsonl` | Take it out |
| A closed card and a draft take no answer (B103) | The reviewer's decision | `mark_done` 261, `reword_not_handled_floor` 402 | Judge each as `ready` |
| Drafts stay out (B123) | Half-written words reaching an agent | `projection_review_json` 247 | Let them in |
| A close, a read mark (B4) | A page claiming either | `mark_done` 210, `reply_seen` 234 | Keep the carried value |
| The received time (B4) | The waiting clock. **Nothing failed today** | `review-fold.test.ts` **new**: a carried `received_at` is not taken | Keep it |
| The state and the reply at a new revision (B7) | A page claiming an answer. **Nothing failed today** | `review-fold.test.ts` **new**: a first event that carries a `reply` has none after the fold | Keep it |
| A close names the revision (B8) | Rewording lost | `mark_done` 194 | Skip it |
| Old lines are checked too (B3) | Prose in a choice's `answer`, which is an instruction field | `choice_kernel` 195 | Skip it |
| `linked_file` comes from the registry (B124) | A page telling an agent which file to edit | `linked_docs_mappers` 112 | Answer the page's path |
| Page text is in data fields | Prompt injection | `projection_review_json` 116, 173, 637, `choice_kernel` 238 | In the domain: class `quote` as an instruction |
| Only Lahe's own saved page is written (B68) | The reviewer's files | `sites_mappers` 359 and `rebuild_not_the_agents_job` 183 | Skip the comparison |
| A notes page is read without following a link (B73) | A file swapped for a link | `write_command` 113 and five more | Pass `false` |
| `meta` is frozen (B20) | One caller changing what another reads. **Nothing failed today** | `review-files.test.ts` **new** | Do not freeze |

**What page text may reach `review.json`.** The page's title, address, quotes, before and after text, markup, labels, slide text and history; all classed as data in the file's own `field_classes`, all cut to length. An agent's reply is data too. The instruction fields are `note`, `change`, `choice.group` and `choice.answer`. SV4 adds no field and changes no class.

**Read, not changed, and worth knowing:**

- A script on a page under review can read that review's token. That is D11's stated remainder.
- A source hint in a carried record comes from the page. It is data, and `known` is shown beside it.
- `gitSaysGone` takes any failed read of `gitdir` as "gone". It runs only when the worktree's root is not on disk, and every check after it still holds.
- A reply file that was rewritten **longer** than the last read is read from the middle. `lahe reply` only appends. Recommend a board row.

## 6. Tests

### Old tests, accounted for

481 cases in 48 files, listed by script from the files. 130 move: 17 in SV4a, 5 in SV4b, 108 in SV4c. 351 stay. None is dropped. A case moves when it needs only modules that are TypeScript by then. A case that drives `index.js`, a route, `reviews.js`, a command or the layer stays as it is, goes through the forwarder, and proves the old path. All new files are under `test/unit/server/`, `.test.ts`.

| Old file | Part | Cases, by line | |
| --- | --- | --- | --- |
| `projection_review_json` | SV4a | 208 | moves to `store/review-fold` |
| `projection_review_json` | SV4c | 495 | moves to `store/review-writer` (there already) |
| `projection_review_json` | SV4c | 524, 543 | moves to `store/projector` |
| `projection_review_json` | SV4c | 92, 103, 116, 173, 247, 279, 314, 338, 359, 407, 437, 454, 474, 585, 600, 607, 615, 623, 637, 652, 659, 669 | moves to `store/review-projection` |
| `projection_incremental` | SV4c | 378 | moves to `store/event-log` (there already) |
| `projection_incremental` | SV4c | 300, 322, 344, 400, 458 | moves to `store/projector` |
| `projection_incremental` | SV4c | 104, 187, 198, 209, 226, 506, 566, 581 | moves to `store/review-projection` |
| `review_json_skip` | SV4c | 91, 111, 126, 146, 161 | moves to `store/projector` |
| `reply_folding` | SV4c | 342 | moves to `store/reply-files` |
| `reply_folding` | SV4c | 101, 135, 152, 185, 224, 251, 272, 296, 320, 361, 377, 393, 406, 425 | moves to `store/replies` |
| `handled_check_run` | SV4c | 57, 65, 71, 85, 91, 97, 112, 117, 122, 130, 142, 154, 170, 174, 180, 185, 189 | moves to `store/run-verdict` |
| `rebuild_not_the_agents_job` | SV4b | 216 | moves to `sites/rebuild` |
| `rebuild_not_the_agents_job` | SV4c | 435, 446 | moves to `store/replies` |
| `rebuild_not_the_agents_job` | SV4c | 427, 562 | moves to `store/handled-check` |
| `rebuild_not_the_agents_job` | SV4c | 287, 299, 319, 331, 355, 370, 389, 395, 423, 550, 640, 658, 673, 685, 698, 713, 726, 736, 748, 756, 774, 791 | moves to `store/page-verdict` |
| `rebuild_not_the_agents_job` |  | 138, 155, 167, 183, 519 | stays: the reload poll (`reviews.js`, `routes.js`) and the rail |
| `fix_round_f3_service` | SV4a | 25, 40 | moves to `store/review-fold` |
| `fix_round_f3_service` |  | 52, 58 | stays: the contract |
| `reply_seen` | SV4a | 135, 167, 199, 234 | moves to `store/review-fold` |
| `reply_seen` |  | 128, 151, 181, 255, 294, 315, 324, 351, 380, 390, 404 | stays: the rail, the sync client, the log and the Library |
| `mark_done` | SV4a | 154, 174, 194, 210, 221, 240 | moves to `store/review-fold` |
| `mark_done` | SV4c | 261, 286, 297 | moves to `store/replies` |
| `mark_done` |  | 319, 329 | stays: the rail and the skill |
| `reword_not_handled_floor` | SV4a | 298, 427, 443 | moves to `store/review-fold` |
| `reword_not_handled_floor` | SV4c | 402 | moves to `store/replies` |
| `reword_not_handled_floor` |  | 252, 272, 282 | stays: the layer |
| `reviews_leave_the_watch` | SV4c | 134, 163 | moves to `store/projector` |
| `reviews_leave_the_watch` |  | 81, 95, 103, 111, 147, 177 | stays: a running server and `status.js` |
| `site_index` | SV4a | 211 | moves to `sites/page-files` |
| `site_index` |  | 159, 166 | stays: a running server; `siteForFile` is in the comparison |
| `log_caps_round2` | SV4b | 17 | moves to `sites/served-tag` |
| `sites_pages` | SV4b | 276 | moves to `sites/lahe-pages` |
| `sites_pages` |  | 41, 51, 58, 67, 84, 109, 133, 152, 169, 188, 202, 229, 241, 252, 264, 286, 310, 327 | stays: the page server |
| `library_link_navigation` | SV4b | 27 | moves to `sites/lahe-pages` |
| `library_link_navigation` |  | 32, 40, 51, 65, 79, 117, 129, 136 | stays: the page server and the Library page |
| `markdown_style` | SV4b | 52 | moves to `sites/rebuild` |
| `reply_proofread` |  | 82, 103, 115, 127, 143, 155 | stays: `reply.js` |
| `reopened_edit` |  | 127, 140, 154, 166, 183, 225, 256, 286, 302 | stays: the layer |
| `log_run` |  | 58, 79, 125, 135 | stays: the log and the body limit |
| `choice_kernel` |  | 120, 130, 141, 154, 168, 180, 195, 208, 222, 238, 245, 256, 272, 296, 301, 311, 324, 354, 366, 380, 392, 403, 427, 436, 448 | stays: the contract, `status.js`, the page server; 392 reads a source file (section 9) |
| `holder_tie` |  | 33 | stays: a running server |
| `comments_follow_move` |  | 158, 165, 177, 186, 192, 200, 211, 225, 243, 254, 262, 282, 289, 296, 309, 322, 340, 366, 386, 394, 401, 408, 418 | stays: a running server |
| `review_follows_document` |  | 169, 178, 186, 193, 206, 213, 222, 232, 240, 248, 256, 274, 281, 306, 316, 323, 337, 351, 373, 393, 401, 415, 432, 446, 457, 476, 490, 570, 589, 606, 629 | stays: a running server, git and the CLI |
| `linked_docs_mappers` |  | 55, 65, 89, 112 | stays: a running server |
| `sites_mappers` |  | 95, 110, 125, 141, 161, 202, 214, 227, 239, 256, 271, 306, 314, 350, 359, 370, 386, 404, 419, 439, 463, 481, 495, 505 | stays: the reload poll and a running server |
| `pages_log_cap` |  | 25, 36 | stays: a running server |
| `review_many_sources` |  | 25 | stays: a running server |
| `review_files` |  | 75, 81, 100, 119, 133 | stays: a running server |
| `sites_linked_docs` |  | 57, 65, 72, 77, 84, 92, 107, 112, 117, 125, 143, 152, 158, 165, 171 | stays: the page server |
| `page_routes_carried` |  | 42, 51, 61, 73, 82, 90, 96, 103, 111, 128 | stays: the page server |
| `mount_files` |  | 88, 106, 114, 126, 154, 165, 185, 212, 239, 256, 275, 289, 301, 323, 360, 372, 389, 400, 429, 449, 467, 481, 490, 511, 544, 576 | stays: the page server |
| `each_page_comments` |  | 80, 98, 109, 122, 131, 144, 182, 212, 233, 246 | stays: a running server |
| `sites_binding` |  | 54, 62, 72, 80, 88, 99, 106, 118, 148, 162, 174, 181, 199, 215, 241, 265, 283, 300 | stays: a running server |
| `sites_lahe_names` |  | 30, 68, 86 | stays: a running server |
| `monitor_cost` |  | 135, 147, 173, 182, 189, 198, 206, 215, 227, 235, 242, 251 | stays: `monitor.js` |
| `adopt_old_records` |  | 102, 120, 142, 157, 191, 208 | stays: a running server |
| `pandoc_slow` |  | 129, 145, 157, 185, 233, 265, 282, 314 | stays: a running server |
| `target_mtime` |  | 43, 60, 85, 110, 145, 192, 218, 236, 255, 297, 319, 327, 336, 349, 356, 365, 382 | stays: the reload poll and the layer |
| `held_release_clock` |  | 75, 88, 101, 107, 115, 148, 153 | stays: the reply poll |
| `page_load_reads` |  | 39, 68 | stays: a running server |
| `hidden_files_served` |  | 35, 55, 74, 92, 123, 145, 161 | stays: the page server |
| `sites_state_dir_hidden` |  | 18 | stays: the page server |
| `mount_home_boundary` |  | 26 | stays: the page server |
| `sites_step3` |  | 73, 95, 113, 132, 149 | stays: the page server |
| `same_file_same_address` |  | 37 | stays: a running server |
| `review_retire` |  | 49, 60 | stays: a running server |
| `pages_stream_abort` |  | 17 | stays: the page server |
| `review_adopt` |  | 28, 43, 51, 59, 80, 88, 111 | stays: `reviews.js` and the routes |

A line inside a loop is one row and may be several cases. **Files that use these modules and need no edit:** `agent_liveness`, `catalog_*`, `library_*`, `menubar_summary`, `summary_routes`, `status_*`, `session_*`, `handoff_page_names`, `lean_agent_output`, `batch_reply_own_answers`, `run_refusal_real_route`, `end_review`, `write_command`, `review_command`, `one_review_per_file`, `static_site_folder`, `realpath_one_kind`.

**Traps**

- **Force the order; never wait for it.** Hold the stand-in pandoc with its file, or replace `childProcess.execFile` as `pandoc_slow` 314 does. Pass the clock. No test sleeps and looks.
- **A projector lives as long as the process**, one for each state folder. A test that closes a server and starts another on the same folder gets the old one. Use a new folder.
- **`projection_review_json` 524 reads what `tick()` answers.** The new `tick()` answers nothing. The moved case reads `counters.writes`.
- `itemsFrom` in a test reads the log; `currentItems` reads the kept fold. A case about one must not use the other.
- A disk-full test replaces `fs.appendFileSync` or `fs.renameSync` with one that throws `ENOSPC`, and puts it back in `finally`.
- Give a file its time with `utimesSync`. Two writes in one millisecond have one time.
- `sites_mappers`, `review_follows_document` and `comments_follow_move` start servers. If one is interrupted, stop it by the pid in its own `service.json`, and report `ps -axo command | grep -c "[l]ahe.js serve"` before and after.

### New cases with no old counterpart

| File | Case |
| --- | --- |
| Section 5 | Every row marked **new** |
| `page-render` | Saved again while it is drawn: the first drawing is shown when it finishes, then the second. `ends()` of the stand-in equals the versions shown (D1) |
| `page-render` | Ten saves during one drawing: two runs in all (B59) |
| `page-render` | Slow three times: plain, `askAgainAt` set. One millisecond before: no run. At the time: one run, the plain page shown meanwhile, then pandoc's, and `pageTime` is one millisecond more. Slow again: still plain, and the time moves on (D2) |
| `page-render` | Pandoc missing, then installed: the first ask waits, and the plain page is not offered (B57) |
| `page-render` | Two loads of one drawing read its addresses once; a file made after the first load is named in the second |
| `rebuild` | A save after the source was read and before the page is written is drawn by the next ask (D5). Force it by saving from a replaced `fs.mkdirSync` |
| `rebuild` | Two refreshes with a save between them, on one clock value: both see their own version (D5) |
| `rebuild` | A failing source: one try, then none until it changes or a minute passes |
| `page-routes` | A file removed after the look and before the read: the 410 page. `EACCES`, `EIO`: 500, one log line (D4) |
| `page-routes` | Each step of B84, with every later step made to fail the test if reached |
| `reply-files` | A file cut at every byte, then completed: the same lines, no refusal (D7) |
| `replies` | Held, then the same line again with the page right: `handled` (D6). The same line twice with nothing changed: one event. The same `question` twice: one. The same line after a rewording: no event |
| `replies` | A new folder over a folded log: no page asked, nothing appended, `accepted` empty, and no log line for a malformed one (D8) |
| `replies` | The log's write fails on the second of three answers: the next fold adds the last two and judges only them |
| `handled-check` | 40 answers on one page: its text is read into words once (count calls of `readPage`'s own reader). A changed page: once more |
| `projector` | Three reviews on the timer, the second one's log cannot be written: `tick` does not throw, the third is written, one log line for ten ticks. Then it can: written, and the next failure is said again (D9) |
| `projector` | `review.json` cannot be written: `tickReview` answers with the accepted replies, `currentProjection` is right, and the next look writes the file |
| `projector` | `awaitsAnswer`: a ready item, a held one, an answered one, another revision, a draft, a closed one, an unknown one |
| `projection` in a real server | One JavaScript test: `appendFileSync` fails while a reply waits, and the server still answers `health` (D9) |

### Old against new

Each part writes a throwaway script outside the repo. It loads the old modules from a copy of `3f2c319c` and the new ones from the branch, gives both the same input, and stops at the first difference.

| Part | What | Input | Must be equal |
| --- | --- | --- | --- |
| a | The fold | The five fixture logs whole and in random pieces; 2,000 random sequences of every event type over five items and four revisions, with bad records, repeats and unknown items | Items in order, times, source, `seq`, and each dropped event with its reason |
| a | Paths | 50,000 random request paths from a small alphabet (`.`, `..`, `%2e`, `%2f`, `%5c`, `%00`, `/`, a mount prefix in three spellings, unicode) on a folder site, a notes page and a mount | `decodePath`, `locate`, `candidateOf` |
| a | Which file and which review | 300 random worlds in a temp home: nested sites, notes pages, mounts, links, worktrees (there, moved, gone), moved pages, retired and `--only` reviews, equal stamps | `fileForPage`, `linkedFileForPage`, `fileOfItem`, `siteForFile`, `pickReview`, `holderOfFile`, `reviewAnswersOnSite`, `pageRecords`, `spellingsFor`, `movedCopyOf`, `movedFileOf`, `aliasMap` |
| a | Named files | Every page drawn from `docs/` and `test/fixtures/`, with and without `css` and `within` | `files`, `over` |
| b | Served pages | The same worlds, every address, as a page load and as a fetch, GET and HEAD; Markdown with marked and with pandoc | Status, headers and body byte for byte, the site's lists, and the log. Expected: D4's page and words |
| b | Drawing again | 500 random sequences of save, ask, finish and run out of time, with the stand-in and a set clock | The page shown at each ask. Expected: D1 and D2 |
| c | Verdicts | Every edit in the fixture logs, and 5,000 made ones, against pages with the change made, half made, reworded, moved, repeated and not made | `checkable`, `verdictFor` with both values of "nothing written" |
| c | Answers | 2,000 random sequences of posts and reply lines in two files, torn, repeated, stale, malformed, with a page that says yes, no, cannot tell and not yet | The log's bytes but for `received_at`, `review.json` but for `generated_at`, `held`. Expected: D6 and D7 |
| c | A new process | The logs of the row above, read by a new projector | Nothing appended by either; the same `review.json` |

**Show that it can fail.** Before trusting a pass, change one thing in the new module and see the script stop at it. SV4a: take `>=` for `>` in B43; skip B6's exception. SV4b: send HTML without the tab icon; show a drawing one version old as current. SV4c: count a passage found twice as found; leave `files` out of the event. Put the counts compared and the six stops in the hand-back.

### Browser specs

By name, one command for each part, on a bundle built from the branch. Put `dist/` back with `git checkout -- dist/`.

| Part | Specs |
| --- | --- |
| SV4a | `stable_addresses_sites`, `stable_addresses_mappers`, `linked_docs_rail`, `review_follows_document`, `comments_follow_move`, `each_page_comments`, `multi_page_review` |
| SV4b | `serve_time_inject`, `auto_reload`, `steady_reload`, `rebuild_not_the_agents_job`, `markdown_render`, `markdown_pandoc`, `style_switcher_keep`, `static_site_folder`, `choice_style`, `reveal_deck`, `stable_addresses_sites`, `rail_design` |
| SV4c | `agent_replies`, `rebuild_not_the_agents_job`, `reverted_edit`, `undo_reaches_helper`, `mark_done`, `free_writing_seams`, `formatting_survives`, `reword_rev`, `graceful_failure`, `rail_agent_liveness`, `end_review` |

Each part runs `npm run gate:unit`. None runs a gate with a browser.

## 7. Deliberate differences

| # | What changes | Noticed? | Statements |
| --- | --- | --- | --- |
| | **SV4a has none** | | |
| **SV4b** | | | |
| D1 | A drawing that finishes is shown, even when the source was saved again meanwhile. Shown by running today's code with a held pandoc: version two finished, the page still showed version one, and version three began. While an agent saves more often than pandoc finishes, today's page never moves | **By the reviewer.** The page follows the work, a version behind, instead of standing still | B58 |
| D2 | A document drawn plain after three slow tries is drawn again once its half hour is up, and an open page reloads onto it. Shown: 31 minutes later with a quick pandoc, today's code starts no run and shows the plain page | **By the reviewer** | B60 |
| D3 | The rail says why a page's blocks show as text. Today it says "install pandoc" when pandoc is there and was slow or failed. Shown: the tag reads `pandoc` after three slow tries | **By the reviewer, and by an agent it asks** | below |
| D4 | A page that is not there says so in words that are true, and asks again by itself. A file that is there and cannot be read is an error, not "gone" | **By the reviewer** | B87, B88 |
| D5 | The saved copy of a page: no half second in which a save is not seen, no save lost while it is drawn, and no second try twice a second. Shown, both ways: a fix made inside the half second was judged "not on the page", and a save during the drawing was never drawn. It touches items made at an old address, or with no site; a page on its own address was right | By an agent, as a wrong "not on the page" less | B69 to B71 |
| **SV4c** | | | |
| D6 | The same answer sent again counts when it would change something. Shown: held, page fixed, the same command again: `accepted`, and the item stays open for good | **By an agent and the reviewer** | B99, B105 |
| D7 | A line cut inside a character is not reported as malformed. Shown with a dash cut after its first byte | By the reviewer, as a false notice less | B96 |
| D8 | Answers already in the log are not judged again after a restart. Two things go with it: the owner of the session is no longer marked as active by its own old answers, and a malformed line is not logged again at each start | By the reviewer: the rail does not call an agent at work after a restart when it is not | B100 |
| D9 | A review that cannot be read or written stops nothing else. Shown: a full disk and one waiting answer end the server with exit code 1. The next one ends the same way once a page or a command asks about that review | **By everyone, in that failure** | B130, B131 |
| D10 | A page is read into words once for all answers | No | B122 |

**If one is refused:** D1: keep the finished drawing only when its text is still the source's. D2: `askAgainAt` is not read. D3: always write `pandoc`. D4: today's page and no `refresh`. D6: every copy has the first one's id. D8: `has` is not asked. The rest are defects with no reason to keep.

### Every wording change

| Where | Today | New |
| --- | --- | --- |
| The rail, tag `slow` (D3) | Ask your agent to install pandoc to get the correct styles | This page is in a plain style because the computer was busy. Lahe will draw it again by itself. |
| The rail, tag `failed` (D3) | the same | Pandoc could not draw this page, so some blocks show as plain text. |
| The rail, tag `pandoc` | the same | unchanged |
| `helper.log`, slow three times (D3) | pandoc could not render a page (it did not finish in time, 3 times), so it was drawn with marked and its ::: blocks show as plain text. | pandoc did not finish a page in time, 3 times, so it is drawn plain for now. It is tried again after `<time>`. |
| The 410 page's heading (D4) | This file is gone | This file is not there right now |
| Its text (D4) | Lahe served `<path>` at this address, and it is not on disk any more. It may have been moved, renamed, or deleted. | Lahe looked for `<path>` and it is not on disk. If something is building it, this page will show it when it is ready. Otherwise it may have been moved, renamed or deleted. |
| 500 (D4) | could not render `<name>` | could not read `<name>` when reading failed; unchanged when drawing failed |
| `helper.log`, source not there (D5) | review `<id>`: the Markdown behind this page is gone, so it was not re-rendered | review `<id>`: the Markdown behind this page is not there right now, so its saved copy was not drawn again |
| `helper.log`, could not write the copy (D5) | review `<id>`: could not re-render `<path>`, so the page keeps the render it has: … | review `<id>`: could not write the saved copy of `<path>`: … (when writing failed; the page itself is drawn from the source) |
| `helper.log` (D9) | | review `<id>`: could not be read or written, and will be tried again: `<message>` |

## 8. Fixed behavior tests touched

Only these edits are allowed. A pinned test that fails for another reason is a bug in the slice.

| Test | Edit | Part |
| --- | --- | --- |
| `fix_round_f3_service` 25, 40 | Read `fold.entries` | SV4a |
| `compact_draft_history` 167, `projection_incremental` 84 to 453, `helper_reads_only_the_tail` 173, `test/fixtures/menubar/state.js:188` | `stringifyReview`, and `project` with `writeReviewJson` in place of `regenerate` | SV4c |
| `pages_log_cap`, `mount_files` | `LOG_NOTE_CAP` from `log.js` | SV4b |
| `log_caps_round2` 17 | Moves; `withReviewTag` answers the page unchanged where the old one answered `null` | SV4b |
| `choice_kernel` 392 | The path it reads (section 9) | SV4b |
| `pandoc_slow` 157 | "Nothing to reload onto yet" is the time of the version shown, not `null` | SV4b |
| `pandoc.test.ts` 245 | `reason: "slow"` and the new words | SV4b |
| `sites_pages` 252, 264, 276, 286; `stable_addresses_sites.spec.js:248` | The heading and words of the 410 page. The status stays | SV4b |
| `review_many_sources` 54, `markdown_style` 52 | No `ttlMs` | SV4b |
| `target_mtime`, `review_format`, `export_text`, every skill-wording test, every other browser spec | None | |

## 9. Source-text tests

`choice_kernel.test.js:392` reads `src/service/page_routes.js` and looks for `document: true`. SV4b points it at `src/server/sites/served-tag.ts`. No other test reads the text of the eight files. `npm run lint` checks the manifest.

## 10. Comments to move

Draft text for the folder docs. Paste it, adjust it to the code as built. Every new file gets a `read-when` header; those of the old files carry over, split by job.

### `docs/ongoing/code/server-store.md`

> ## `review-fold.ts`: the log becomes items
>
> The log is the truth and everything else is worked out from it. The browser posts each item whole, so replaying the log is taking the newest record of each. There is no list of field changes to keep in step with the record.
>
> **Whose word counts, per revision.** The browser wins on content and the server on state. An answer owns the state only at the revision it named. A higher revision is the reviewer rewording, so the answer goes and the item is work again. The same revision is a repost, and it must not bring `ready` back over `handled`. The one exception is the reviewer starting to reword: the item leaves the agent's list at the first keystroke, and gets its state back if the old words are typed again.
>
> **Folding continues.** The state is a value, not three closures, so a review's next ten events do not cost its first ten thousand. There is one fold, used by the server, the commands and the compaction script, so they cannot differ. This module imports only the contract and the domain. That is what keeps the store and the sites from needing each other.
>
> The received time is the clock for "waiting since". A repost used to move it, and the rail's alert got quieter each time the page repainted.
>
> ## `review-files.ts` and `real-paths.ts`
>
> A page load has to find the one review that answers on it among thousands. Every `meta.json` is read once and kept. The one writer says when it wrote; a command in another process adds a line to `meta-writes.log` after the file is in place. What announces nothing is a file changed by hand, and a recorded folder that became a link. Those are found by looking at a few reviews in turn.
>
> `likely` may be wrong. A wrong yes costs one look at the disk. A wrong no would hide a review, so links are read again each turn, and a missing file has the path it would have.
>
> ## `reply-files.ts` and `replies.ts`: an agent's answer
>
> The whole interface for an agent is one JSON line added to a file. So a typing mistake in a shell must never end the server: the line is skipped and the reviewer sees which file and which line.
>
> Files are read in name order, so two computers fold the same files the same way. A line with no newline is somebody still writing. Places in a file are in bytes; a character cut in two decodes to something longer than it was, and counting that made the next read start inside the line before.
>
> **An id is the line itself,** so reading a file again adds nothing. The second copy of a line in one file is numbered. An agent whose answer was held fixes the page and runs the same command again, and that second line is news.
>
> **What the log holds is not judged again.** After a restart the files are read from the start. Judging each old answer read the page once per answer, for nothing, and held the server for seconds.
>
> Two answers to one revision are rivals, not a sequence. The second is judged as the first was, and the later one stands. Both stay in the log.
>
> ## `page-verdict.ts`, `run-verdict.ts` and `handled-check.ts`: is the change on the page?
>
> An agent saying it is done and the change being on the page are two facts, and the reviewer asked for the second. When they came apart, the item closed, their words vanished at the next refresh, and the card said the change was made. One person made one edit three times.
>
> Looking for the new words alone is too strict: an agent that carried the meaning in its own words would fail for ever. So an edit is held only when something also says the passage was never touched. Nothing written at all says so for the whole review. The old words, still there as whole blocks and exactly once, say so for one edit, which catches an agent that did one of five. Blocks and not a search in the text, because an agent that kept the old sentence and added one has changed the block.
>
> Every doubt lets the item go. New blocks are the exception and are checked every time, because new text has no old passage to find. A take-back of blocks is proved by an absence. Two clocks are compared, the browser's and the disk's; they are one computer's.
>
> A comment is not checked: there is nothing to look for. A page-check round is the browser's own check at work, and two checks arguing never close an item.
>
> ## `projector.ts`: when `review.json` is written
>
> Nothing is watched until somebody asks. Reading every review at the start took minutes, and every page said the server was not there. An agent can leave an answer on a review no page has open; the timer, `lahe status` and the menu bar's summary each fold those.
>
> A draft moves the fold and changes nothing an agent reads, so the bytes are compared, not the kinds of event.
>
> **One review never stops the rest.** The timer runs outside any request, so an error there ended the process. A full disk with one answer waiting did that, and did it again after each restart.
>
> ## `review-owners.ts`
>
> A monitor asks every few seconds which reviews are its session's. It looks at its own, at those with no owner, at new ones, and at some of the others in turn. No command moves a review between two real sessions, so the turn is for a file changed by hand.

### `docs/ongoing/code/server-sites.md`

> ## `site-registry.ts`
>
> The server puts its registry here once its pages port is bound. Code that maps a page to a file asks here by state folder. A command has none, and reads one off disk.
>
> ## `page-paths.ts` and `page-routes.ts`: one request
>
> A site is what one page server used to serve, and paths under it are the paths that server had. Only the origin changed, so every old link and recorded path works.
>
> The checks are in the order of the table in the code, and the order matters: names first, then where the path lands, then the file's real path, then what may be served. A check by spelling does not replace one by real path. The state folder is refused though no root may be inside it, because a root above it would reach every token. Hidden files are served like others. A request makes no name and changes no review; it may add the mounts, files and links of the page it drew.
>
> A mounted file is somebody else's folder. It is served only when a page of the site names it, and it carries a rail only when a review linked it. A linked page with a review of its own shows no rail there, so a new comment is never filed in the wrong review.
>
> **Not there is not gone.** A build that empties its folder first has no page for a while, and longer on a busy computer. The page says what is known and asks again.
>
> ## `file-review.ts`: one review per page
>
> A file recorded by a review is that review's. Then the folder review it sits in, then a review that linked to it. Equal times go to the higher id, because folder order differs between systems. Two reviews on one file after a move are judged by which holds comments, so opening an empty one never takes the page from it. `lahe review`, the Library and the page ask here, so they agree. A link alone never claims a file: the link table is written from page content.
>
> ## `gone-worktree.ts` and `moved-page.ts`
>
> When a worktree is removed, a file in it is the same document as the one at the same path in the main checkout. The pair was recorded and checked against git when the site was made. A worktree that only moved is not gone, so git is asked. Nothing is moved in the stores: the answer is worked out each time.
>
> A page that moved is paired inside its own review only, by an old link left behind or by being the one page of its name. Two of a name pair with neither.
>
> ## `named-files.ts`
>
> It reads the finished page, not the source, because what the browser will ask for is what has to be served, from both renderers and from raw HTML.
>
> ## `old-origins.ts`
>
> Comments from before stable addresses name `http://127.0.0.1:<port>`. The path is the same, so an old origin is all an alias is. It comes from the server's own records, never from a page. Ports were used again, so an old address counts only for a server that served this review's own folders.
>
> ## `served-tag.ts`
>
> The tag goes into the answer and not into the file, so no review id or token lands in the reviewer's folder. The library comes from the page's own address, which cannot be down: it just answered. Another review's tag in a file was put there on purpose.
>
> ## `rebuild.ts`
>
> An agent that edits the Markdown and does nothing else used to leave the page as it was, and then the reviewer's edit disappeared. So the server draws the saved copy itself, when it is asked, with the same function `lahe review` uses. A look when asked and not a watcher: two looks cost nothing, and a watcher has a life of its own to manage. Nothing here may cost the reviewer their poll.

### `docs/ongoing/code/server-rendering.md`

> ## `../sites/page-render.ts`: a page while it is being drawn
>
> pandoc runs beside the server and can take many seconds on a busy computer. The page served, the reload check and the check of an answer read one drawing, so an agent is judged against the words the reviewer saw.
>
> **Finished work is shown.** A drawing holds the text it was made from. Dropping it because the file was saved again meant that a page under steady work stood still, and pandoc ran for nothing.
>
> **Plain because slow is for now.** The text is tried again after half an hour, with the plain page up meanwhile. The page's time moves one millisecond, so an open page reloads onto the better one though the file did not change.

Dropped as history: task owners, spec requirement numbers, the notes on `static_servers.js`, and how the projection used to be written.

## 11. Open questions

1. **D6: does a repeated answer count?** Recommend yes, by the rule of B105. The other way, `lahe reply` could add a time to each line. That changes the line's format, and agents also write lines by hand.
2. **D4: the 410 page's words, and that it asks again every 15 seconds.** Recommend yes. A page really gone asks for ever while it is open: one small request.
3. **D3: two sentences on the rail.** Recommend those in section 7. They touch `overlay.js`, which slice B6 rebuilds. If B6 is under way, leave the edit out of SV4b and give B6 the table. The tag's values are safe to ship first: today's rail shows its one sentence for any value.
4. **Should a held answer be judged again when the page changes later?** Today an agent whose own build finishes after it answered is told "not on the page", and only a new answer clears it. On a slow computer that is common. D6 lets the same command clear it. Judging again by itself would remove a statement that has become false. It is a new behavior, so recommend a slice of its own after SV4c: one look at the page's time for each held item on each tick.
5. **Raw HTML in a Markdown page runs** (`LAHE-markdown-raw-html`). Not part of a conversion. The owner's decision, as the row says.
6. **When pandoc runs out of time, a `handled` answer is believed** (B120). So slowness can let a wrong claim through, once in a while. Holding it instead would make an agent repeat finished work. Recommend leaving it.
7. **The three helpers of other slices.** `routes.js`, `reviews.js` and `overlay.js` get small edits here. Recommend it: without them D1 to D3 do not reach the page.
8. **A reply file rewritten to be longer is read from the middle.** Recommend a board row. The event log's own check of its last bytes would do.

### The board's rows

| Row | SV4 |
| --- | --- |
| `LAHE-wake-line-lost-on-full-disk` | Makes it easy: `awaitsAnswer`, and the tick no longer throws. SV5b closes it |
| `LAHE-helper-slow-review-floor` | Settles the reply half: one reading of a page for all answers, none after a restart. The first reading of a very long page still takes about 40 ms. The summary's half is SV6's |
| `LAHE-handled-check-review-scope` | Mostly settled before: the passage check judges each edit. What is left (an insertion, a passage twice on the page) stays. Close it with that note |
| `LAHE-work-per-review-on-disk` | Left. An index in `file-review.ts` is now easy |
| `LAHE-move-pair-path-spelling`, `LAHE-move-pair-deleted-sibling` | Left; easy later, in `moved-page.ts` alone |
| `LAHE-second-reply-replaces-first` | Left. The fold already keeps earlier replies (`retainReplies`); the card does not show them |
| `LAHE-reply-cut-at-2000`, `LAHE-agent-reply-can-pose-as-reviewer` | Left: the domain's |
| `LAHE-linked-files-rebuild`, `LAHE-links-outside-library-root`, `LAHE-raw-html-links-in-markdown` | Left: a change of what is served |
| `LAHE-server-root-hidden-files` | Answered since: hidden files are served on purpose, secret paths never. Close it |
| `LAHE-linked-docs-rail` | Built since. Close it |
| `LAHE-early-rebuild-no-reload` | Settled for drawn pages, which carry their time. Left for HTML pages |
| `LAHE-retire-old-page-servers` | Left. `old-origins.ts` is the one reader now |
| `LAHE-keeper-handoff-followup` | Left. A new reply status goes in the contract and `replies.ts` |
| `LAHE-one-home-for-styles` | Left. The colors of Lahe's own pages are in `lahe-pages.ts` |
| `LAHE-plain-status-takes-minutes` | Left |

New rows, for the orchestrator to add: questions 4 and 8.

## 12. Every limit, and what slowness makes this code say

"Slow" is a processor load of 50 to 90 with nothing broken.

| Limit | Where | When the machine is slow | Result |
| --- | --- | --- | --- |
| 500 ms | between two looks at a source | A save inside it is not seen; an answer is judged against the old copy | **Gone** (D5) |
| none | a finished drawing of a text since replaced | Thrown away, and pandoc starts over | **Kept and shown** (D1) |
| 30 min | a document plain after three slow tries | Plain until the file changes or the server restarts | **Drawn again** (D2) |
| 120 s, 60 s, 3 tries | pandoc itself (`pandoc-process.ts`, SV1) | A run killed at two minutes is started over, twice | Stands. It is there for a run that never ends. Nothing here waits for it: the last page stays up |
| 1 s | a page load with an older drawing to show | It gets the older one, and reloads when the new one is done | Stands |
| none | a page load with nothing to show | Waits for pandoc, up to its limit, then a page that asks again every 15 s | Stands |
| 500 ms | the reload poll's wait for a drawing (`routes.js`) | The next poll brings it | Stands. Nothing is given up |
| 5 s | the reply timer | Ticks come later; two never overlap | Stands |
| 1 h | a review leaves the timer | An open page speaks every five minutes, and a late one still counts | Stands |
| 10 s | a gone worktree's checks | Asked again sooner than needed | Stands |
| 2 s | a folder list too young to trust | Listed again | Stands |
| 32 and 200 | reviews looked at in turn | A change made by hand is seen later | Stands |
| 256 | other sessions' reviews on each monitor poll | The same | Stands |
| 64 drawings, 64 pandoc answers | kept pages | Not time. With more than 64 Markdown pages open, the oldest is drawn again | Stands, but a page being drawn does not leave |
| 256 files, 512 KB | what one page may name | Not time | Stands |
| 256 | different notes of one kind in the log | Not time | Stands |
| 1 min | a failed draw is tried again | New (D5) | Backs off, where it was twice a second |

There is no other retry, budget or poll in these files. A slow `lsof`, a monitor's heartbeat and a window's claim are other slices'.

**The false answers.** For each, what starts it, whether slowness alone is enough, and what the new code says.

| Statement | Starts when | Slowness alone? | New |
| --- | --- | --- | --- |
| "Ask your agent to install pandoc" | Three slow tries, or pandoc failing, on a page with `:::` blocks | **Yes** | The true reason (D3) |
| A page in the plain style, for good | The same, on any page | **Yes** | For half an hour, then tried again (D2) |
| "Pandoc is not installed" | The system had no file handles left when it was looked for | Yes, rarely; a minute later it is found and the page drawn again | Stands (SV1) |
| "This file is gone" | A build that empties its folder first; an editor that deletes, then writes | **Yes**: the gap grows with the load | "Not there right now", and it asks again (D4) |
| "not found", "could not render", for a page there a moment before and after | The file is replaced between the look and the read | **Yes** | The page above (D4) |
| "It has not reached your page" on a fix that is there | An answer judged inside the half second, or against a copy that missed the last save | **Yes**, for items at an old address | Gone (D5) |
| The same, after the agent's own build ended later than its answer | The page is read before it is built | **Yes** | True when said. The same command clears it now (D6). Question 4 |
| The same, for good, though the agent answered again | It sent the same line | No | Gone (D6) |
| "Handled", for a change that is not there | Pandoc ran out of time, so the check cannot tell | Yes, rarely | Stands. Question 6 |
| "could not re-render … keeps the render it has", when the page is new | The saved copy could not be written | No | Says which one failed (D5) |
| "The Markdown behind this page is gone" | As for the file above | Yes, in the log only | "Not there right now" (D5) |
| "Ignoring" or "malformed" for a good reply line | A line read while it is written, cut inside a character | **Yes**: the gap grows with the load | Gone (D7) |
| An agent shown as at work | A restart reads its old answers as new | No | Gone (D8) |
| A page reads "not registered" | Not from these files. Reviews and sites are read before the server answers, and a file that is not there still counts as recorded. The `.lahe` case is SV7's row | No | |
| "The server is not there" | One review that cannot be written ends the process | No: a full disk | Gone (D9) |
| A review with no rail on its page | A recorded folder became a link in the last ten minutes | Yes, the turn takes longer | Stands |

## 13. The cut, and who builds it

**Three parts, one Sonnet builder each, in the order a, b, c.** One builder cannot hold 5,924 lines, and `page_routes.js` alone is two jobs.

| | SV4a | SV4b | SV4c |
| --- | --- | --- | --- |
| Holds | which file, which review, the fold | drawing, serving, the saved copy | answers, the check, `review.json` |
| Old code | about 2,430 lines | about 1,340 | about 2,150 |
| New modules | 13 | 7 | 10 |
| Differences | none | D1 to D5 | D6 to D10 |
| Risk | the most cases to compare, and no reason for any to differ | the order of B84; D1 | the fold's order; D6 |
| Needs | nothing | SV4a | SV4b, but for its first step |

**SV4a ends the circle.** Once the fold is on its own, `page_routes.js` no longer asks `projection.js` for anything. The plan names Opus for SV4 because of the circle; with the cut, that reason is gone.

If only one part may ship soon, D9 is the one to take first. It is five lines around the timer's loop in today's `projection.js`, and it can go to main as a fix of its own.

A security review reads SV4a's `page-paths`, `gone-worktree` and `file-review`, SV4b's `page-routes`, `page-answers` and `served-tag`, and SV4c's `reply-files`.

Hand back, besides the usual: section 5's table with what happened at each row; the counts from the comparison and its stops; the cost table again, before and after; the browser specs with their counts; the skipped cases by name; `ps` before and after; and any statement here that turned out wrong.

## Hand-back

**Size.** 137 statements, 30 modules from 8 files (5,924 lines). 481 old cases: 130 move, 351 stay, none dropped. 10 differences.

**Noticed by a person or an agent**

- A finished drawing is shown even if the file was saved again meanwhile (D1).
- A page drawn plain because pandoc was slow is drawn again after half an hour, and the rail gives the true reason (D2, D3).
- "This file is gone" becomes "not there right now", and asks again (D4).
- Fewer wrong "not on your page" answers (D5).
- The same answer sent again counts (D6).
- No false "malformed line", and no agent shown at work after a restart (D7, D8).
- One review that cannot be written no longer ends the server (D9).

**Security.** No check is weakened, moved or merged. Nothing needs the owner before the build. 61 checks were broken on purpose: 45 failed a test, 16 did not. Those 16 get tests.

**Work that grew too fast.** Each `handled` answer read the whole page again: 1.6 seconds for 40 on 10,000 paragraphs. After a restart every old answer did so again: 3.6 seconds for 120. Both now read the page at most once.

**Limits changed.** The half second between looks at a source is gone. A failed draw is tried again after a minute, not twice a second. pandoc's own limits stay.

**Open questions, with my recommendation**

1. A repeated answer counts: yes.
2. The 410 page's words, and asking every 15 seconds: yes.
3. The rail's two sentences: yes. Give them to B6 if it is under way.
4. Judge a held answer again when the page changes later: yes, as its own slice.
5. Raw HTML in Markdown: the owner's, not here.
6. Believing an answer when pandoc ran out of time: leave it.
7. Small edits in `routes.js`, `reviews.js` and `overlay.js`: yes.
8. A reply file rewritten longer: a board row.

**The cut.** Three, in order: SV4a (which file, which review; ends the circle), SV4b (drawing and serving), SV4c (answers). One Sonnet builder each, on Linux with Chromium. D9 can go to main now as a small fix.

**Proved by running today's code:** D1, D2 and the tag of D3, both halves of D5, D6, D7, D8, D9 (a real server exited with code 1), the counts in section 2, the 61 broken checks. The new signatures type-check, pass ESLint and hold no circle.

**Only read:** D4, the lost wake line through a failed tick, the other rows of section 12's tables, the callers' arguments. The figures at several thousand reviews are `PERFORMANCE.md`'s. No new module was built, so D1's and D2's design is untried. No browser spec and no full suite was run.

## 14. Settled by the orchestrator

This section wins over earlier ones.

1. **All recommendations of section 11 are accepted.** Question 4 (judge a held answer again when the page changes) and question 8 (a reply file rewritten longer) go on the board. Question 5 stays the owner's.
2. **The rail's two sentences (D3) go to slice B6,** which is under way. SV4b writes the tag's new values and leaves `overlay.js` alone. Today's rail shows its one sentence for any value, so nothing breaks in between.
3. **D9 is on main already,** as a small fix of its own (PR #140): the timer's loop in `projection.js`, with two cases in `reviews_leave_the_watch.test.js`. SV4c carries it, and still builds B131.
4. **The cut stands:** SV4a, SV4b, SV4c, one after the other, each from the merge of the one before.
