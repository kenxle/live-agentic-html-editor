---
read-when: Building or reviewing slice B13 of the TypeScript migration (the Library page).
---

# B13 spec: the Library page, rebuilt under `src/browser/library-page/`

This slice rebuilds the Library page's browser code: the rules that decide what the page says, the drawing, the network calls, and the copy function. It is a rebuild to the behavior below, test first, not a translation. Statements are numbered B1 to B101; "the slice" always means this slice.

**Why it is more than a conversion.** The old page redraws everything for anything. A generated list of 7,200 reviews in 171 sessions (324 cards) was run through the old code in Node, with a stand-in for the page that counts elements:

| Operation, 7,200 reviews | Old: rows worked out | Old: elements made | Old: date formatters made | New limit |
| --- | --- | --- | --- | --- |
| First load | 6,834, of which 1,224 drawn | 25,401 | 14,328 | 60 pieces, one formatter |
| A poll with nothing new | 6,834 | 0 | 14,328 | no parse, no rows, no elements |
| A poll where one agent's time moved | 6,834 | 25,400 | 14,328 | the cards that show that agent |
| Typing "a" in the search box | 6,693 | 115,783 | 14,046 | 60 pieces |
| Opening one row's menu | 6,834 | 25,416 | 14,328 | that one row |

A piece is a card's header or a row. One old build took 0.5 to 0.8 s of processor time, nearly all of it making two date formatters for each row, including rows in closed cards that no one can see.

**Read:** the plan, the architecture, the target layout, the B1 and S0c specs, `docs/ongoing/code/README.md` and the browser docs beside it, LIBRARY, PERFORMANCE, BRAND, STYLE_GUIDE, TESTING, CONTRACTS (the Library routes), the board, the three files whole, the server files that feed them, every caller, and every test named below.

## 1. Scope

### Old files

Counted by a script. A comment line is one inside a comment or starting with `//`.

| Old file | Lines | Comment lines | Registers as |
| --- | --- | --- | --- |
| `src/layer/catalog/view_model.js` | 1,480 | 239 | `LAHE.catalogViewModel` |
| `src/layer/catalog/page.js` | 923 | 108 | nothing |
| `src/layer/copy_text.js` | 108 | 40 | `LAHE.copyText` |
| **total** | 2,511 | 387 | |

### New modules

All in `src/browser/library-page/`, flat, except the first.

| Module | One job |
| --- | --- |
| `src/contract/library-list.ts` | Types only: what `catalog.list` answers. SV6 writes this shape; the page reads it |
| `wording.ts` | Every sentence the page says, and filling in its blanks |
| `library.ts` | Reading the list into the page's own index: cards, sessions, reviews, search text |
| `list-reader.ts` | From the answer's text to a library, in slices, skipping text it has read already |
| `times.ts` | Wording a time |
| `addresses.ts` | Which addresses the page will send a tab to or link to |
| `agents.ts` | What is said about an agent, and the hand-off message |
| `state.ts` | The page's own state and its simple changes |
| `clicks.ts` | What a click on Open, Pick this up or Launch should do |
| `answers.ts` | What an answer to an action changes |
| `row-view.ts` | One row, as text and flags |
| `view-model.ts` | The whole view: sections, cards, search, the drawing limit, banner, dialog |
| `helper-client.ts` | The five requests |
| `list-asker.ts` | When the list is asked for |
| `copy-text.ts` | Copying text, with or without the clipboard API |
| `blocks.ts` | Drawing a list of keyed blocks, changing only the ones that changed |
| `elements.ts` | Making an element out of text and attributes |
| `draw-row.ts`, `draw-page.ts` | The elements for a row, and for everything else |
| `focus.ts` | Keeping the reader's focus and text selection across a draw |
| `main.ts` | Boot, events, and joining the parts |

`view_model.js` splits because it holds seven separate jobs, and because state, clicks and answers can then be tested without building a view.

### Bridges, tests and docs

- **One forwarder.** `src/layer/catalog/view_model.js` becomes `module.exports = Object.assign({}, require(...), ...)` over `view-model.ts`, `state.ts`, `clicks.ts`, `answers.ts`, `library.ts` and `wording.ts`, listed in `FORWARDERS`. Four unit tests and one browser spec still load it (section 3). F1 removes it.
- **No forwarder for `page.js` or `copy_text.js`.** Nothing loads the first in Node, and only its own test loads the second. Both move with `git mv`.
- **The bundle.** `CATALOG_PAGE` becomes one entry, `{ path: "src/browser/library-page/main.ts", registers: [], ... }`. `main.ts` imports what it needs, so nothing on the page reads `window.LAHE`, and esbuild drops the contract code the page does not use. `sameAsLayer` then has no user: remove it from `libraryFiles()`, the manifest's header comment and `docs/ongoing/code/README.md`.
- **The DOM test project** gains a reference to `src/browser/library-page` in `test/unit/browser/tsconfig.json`. Edit the pinned table in `test/unit/strictness_gate.test.js` and the project table in `docs/ongoing/code/README.md` in the same commit.
- **Folder doc:** new `docs/ongoing/code/browser-library-page.md` (section 9).
- **Paths in docs:** `docs/ongoing/LIBRARY.md` (its first paragraph and "Where it lives"), `docs/CONTRACTS.md` ("`catalog.asset` serves a fixed allowlist"), the `CATALOG_PAGE` line and the folder table in `docs/ongoing/ARCHITECTURE.md`, and BRAND's source list. `docs/ongoing/PERFORMANCE.md` gains one line naming the two size tests. Nothing else in them changes.

## 2. Behavior

### `wording.ts`

- **B1.** `TEXT` holds every key of the old `TEXT` except `EXPIRED`, with the same strings, character for character. A one-time script compares the two tables; no test restates them.
- **B2.** `fill(template, values)` replaces each `{name}` that `values` has and leaves any other as it stands. A value holding `{name}` or `$&` is put in as it is. `plural(1, "review", "reviews")` is `1 review`; 0 and 2 take the plural. `withoutFinalPeriod` drops final periods and spaces.

### `library.ts`: reading the list

- **B3.** `readLibrary(value)` is `null` unless `value` is an object with a `sessions` array.
- **B4.** It never throws, whatever is inside. A session or review with no non-empty string `id` is left out. A session with no `reviews` array has none. A session or review whose id was already read is left out too, so every id is on the page once. A missing or wrongly typed field reads as: text `null`, count `0`, flag `false`, list empty, object `null`. An unknown `openable` reads as `yes`, an unknown `kind` as `static`, an unknown request state as no request, an unknown expiry reason as `null`. Today a session without `reviews` stops the page for good (D16).
- **B5.** There is one card per session, in the list's order, except the session `legacy`, which gives one card per project of its reviews in order of first appearance: `legacy:<project>` with that one project, or `legacy` with no projects for reviews that have none. A legacy card's `last` is its reviews' newest.
- **B6.** A card's title is, in order: `{project}, from before sessions` for a legacy project card; `Reviews from before sessions` for `legacy`; the session's name; else `Unnamed session, started on "{name}"` with the display name of the last review in its list, or the session's id when it has none. `SessionFacts.title` is the same rule for the undivided session.
- **B7.** `LibraryReview.notices` is a set of bits, one per notice in B43 that applies, worked out from the review and the list alone.
- **B8.** `searchText` of a review is its custom name, display name, title, file, folder, path hint and project, lower-cased, joined by line breaks. Of a card: the session's custom name, its name and the card's title. It is worked out when the list is read, never on a keystroke.
- **B9.** `splitReviews(reviews, isStarred)` puts each review in one group: `missing` when its file is gone; else `needsYou` when it has a waiting comment or `isStarred` says so; else `others`. Order is kept. An empty group is `null`. Each group carries its newest time, its waiting total and the notices every one of its reviews has. `LibraryCard.split` is this for the list's own stars.
- **B10.** `projects` is every project any session names, once each, sorted.
- **B11.** `readInSlices(value, n)` yields after every `n` reviews at most, wherever that falls inside a session, and returns what `readLibrary` returns. `readLibrary` is the same reading run to its end.

### `list-reader.ts`

- **B12.** `read(text)` with the same text as the last library it returned answers `same`: no `JSON.parse`, no reading.
- **B13.** Other text is parsed once and read in slices of `READ_SLICE` (500) reviews, with `nextTask()` awaited between slices. It answers `new` with the whole library, or `unreadable` when the text is not JSON or B3 refuses it. After `unreadable`, the text remembered is still the last good one.

### `times.ts`

- **B14.** Today's time is the clock alone (`3:40 PM`). Another day this year is `Sun Sep 27, 4:00 PM`. Another year is `Sep 27, 2025`. A time that cannot be read, or `null`, is `unknown time`. "Today" and "this year" are judged in the given zone, or the reader's own.
- **B15.** One `Intl.DateTimeFormat` is made per zone for the life of the page. `now` is broken into parts once per `timeFormatter`.

### `addresses.ts`

- **B16.** `isLoopbackHttpUrl` is true only for an `http:` address, with no user name or password, whose host is in `LOOPBACK_ORIGIN_HOSTS`.
- **B17.** `isLaheSiteUrl` is true only for an `http:` address, with no user name or password, whose host is `<name>.lahe.localhost` with `isSiteName(name)`. Any port.
- **B18.** `addressLink` is `null` unless B17 holds. Else `href` is the value unchanged and `text` is the host and the decoded path; a path that cannot be decoded is shown as it is.

### `agents.ts`

- **B19.** `liveAgent` is the attached agent when it is watching and not closed, named by its name or, without one, its session id; else `null`. `headerView` says: `Hand-overs go to: {agent}` for a live agent; the "stopped watching" sentence for an attached, open one that is not; else the "No agent attached" sentence. The last two have a second form when the helper launches agents itself.
- **B20.** `watchText`: a `working` agent, `{agent} is working, last active {time}`; a listening one, `{agent} is listening`; an away one, `{agent} last active {time}, not listening`, or without a time `{agent} is not listening`; none, `no agent listening`. The agent is called `{agent} (the agent that opened this Library)` when it is the attached one, else `its own agent` (`Its own agent` at the start of a sentence) when its name is the card's title, else its name.
- **B21.** `handoffFor` is `handoffMessage` in its Library form with the session's id, and its name unless that name was read off a page. For a legacy session both are `null`.

### `view-model.ts`

- **B22.** Three sections, in this order, each left out when it has no cards: `top` holds the cards whose `needsYou` group is not empty, showing that group; `week` and `older` hold the `others` group of every card, by whether its newest time is less than `CATALOG.DEFAULT_VIEW_DAYS` days ago (exactly that old is older; no readable time is older). A card with both groups appears twice; the second is `<card id>:earlier`. Stars the page knows better than the list (B65) count.
- **B23.** A card in `top` or `week` is open until the reader closes it; one in `older` is closed until they open it. Their choice, by card id, lasts as long as the page.
- **B24.** Cards in a section sort newest first; equal times keep the list's order. A `top` card's time is its session's, a legacy card's its own reviews', a `week` or `older` card's its shown group's.
- **B25.** Headings: `Unanswered comments, and starred ({n})` and `This week ({n})` count cards; `Older than a week: {n} reviews` counts reviews and has the subtitle `Search reaches all of them.` All counts are for the whole section, drawn or not. A card's header gives its name (B37's rule, with `canRename` false for a legacy card), projects, `{n} reviews`, B20's text and whether an agent is watching, `{n} waiting` or nothing, and `last {time}`.
- **B26.** When a card's group has two or more reviews, the notices all of them carry are said once, in `notes`, and left off its rows.
- **B27.** An open card in `week` or `older` shows its first `CARD_ROWS_SHOWN` (5) reviews and any the reader is acting on (its menu, panel, note or Open), in list order, and `more` says `Show {n} more`. With `withCardMore` on it shows all and `more` says `Show fewer`. A `top` card shows all its rows. With five or fewer, or nothing hidden, `more` is `null`.
- **B28.** Search: the query is split at spaces and lower-cased. A review matches when every word is in its own search text or its card's. While searching, cards hold only matching reviews, B27's limit is off, and `missing` holds only matching ones.
- **B29.** While searching, every card is open until the reader closes it. That choice lasts until the query changes, and does not touch B23's.
- **B30.** With a project chosen, only cards naming it are shown, in every section and in `missing`.
- **B31.** `missing` is `null` when no shown card has a missing review. Else it is the text `Show {n} missing`, or once `withShowMissing` is on, the heading and the rows, each saying which session it belongs to.
- **B32.** The view holds at most `state.shown` pieces, counted from the top in the order they are drawn, a card header and a row each counting one. A card cut by the limit has the rows that fit and no `more`. A section, or `missing`, that the limit does not reach is left out until it does. `unfinished` says there is more. Row views are made only for pieces within the limit. `state.shown` starts at `DRAW_STEP` (60).
- **B33.** A closed card has no rows, no `notes` and no `more`.
- **B34.** `message` is `Loading the Library.` before the first answer; `No reviews yet...` for a list with no sessions; `Nothing matches that search.` when a search has no hits at all. `notice` is the stars sentence when the list says the stars file cannot be read.
- **B35.** `banner`, first that applies: `Lahe restarted, reload this page.` with its Reload button; `Lahe is not running...`; `The Library couldn't load the list: {why}`; then what the last Open is doing: opening, with or without a hand-over; open; open and watched by {agent}; or, for a hand-over in a request, waiting for {agent} until the list says that request is done, and nothing when it says refused or expired.
- **B36.** `dialog` is `null` unless a confirm is open, its review is in the library, and there is a live agent or this is a launch the helper does itself. It says what is known about the session's agent and how many comments wait there (missing reviews left out), what moving does, and the names of the session's other reviews. `canRead` is false for a review only an agent can open.

### `row-view.ts`

- **B37.** The name shown is the one the page has kept (B65), else the custom name in the list, else the display name, title or id. `renamed` is false when it equals the original. While the row is being edited, `editing.typed` is what was typed before, if anything was kept, else the name shown.
- **B38.** `path` is the project path, else the whole path; `pathTitle` is the whole path (path hint, a slash, file).
- **B39.** The address link (B18), `last {time}`, `{n} waiting` or nothing, `{n} comments`, and `counts as of {time}` only when that time is not the row's last.
- **B40.** Badges in order: `review retired`, `review ended` (both `ended`), `being served now` (`served`), and outside a card the watching agent (`watching`). The kind comes from the rule, not from the badge's words.
- **B41.** A review that folds others in says how many, and whether they are of one folder or one document.
- **B42.** A review with two or more pages has a `{n} pages` toggle, and its pages once opened. A page shows its title or path; its path is `source`, else `path` without a leading `/.lahe-source/<x>/`.
- **B43.** Notices, in this order, with the old tones: unreadable records; file gone; worktree gone (two wordings, by whether Open needs an agent); moved from a worktree; from before sessions; needs an agent and none is attached; served by a dev server. A missing review has only the first two.
- **B44.** A note from the list's request: waiting (busy), done, refused (only while the agent that refused is the live one), or expired with its reason. A refused or expired launch offers the hand-off message, except for a legacy review.
- **B45.** The page's own note wins over the list's until the list has caught up: the list's request has the note's `requestId`, or the note was only true until a waiting request was answered and it has been, or the request changed after the note was written.
- **B46.** Open is enabled unless the file is gone or it needs an agent and none is live; busy while its answer is awaited. Pick this up and Launch are enabled unless the file is gone or a dev server serves it; Launch also not for a legacy review, with its reason. Each is busy while a note waits for it.
- **B47.** `handTo` is `null` when the live agent is the one watching the session. Else it is enabled as Pick this up is, busy when either is, carries the dev server's reason, and is expanded only for the row whose menu is open.
- **B48.** The panel under one row: its sentence by reason, the hand-off message, and `Copied.` or `Couldn't copy...` once a copy was tried. A legacy review's panel has its own sentence and no message.
- **B49.** `offerHandoff` when Open needs an agent, none is live, and the review is not legacy.
- **B50.** The star is what the page has kept (B65), else the list's; `pending` while its answer is awaited.

### `clicks.ts`

- **B51.** Open: needs an agent and none is live, `handoff`; chosen "to read" and servable, `open` in a tab with no hand-over; needs an agent and a request waits, `already`; a hand-over (a live agent and no waiting request) on a session another agent is watching, `confirm` unless confirmed; else `open`, in a tab when servable.
- **B52.** Pick this up, and Launch when the helper does not launch: no live agent, `handoff`; a request waits, `already`; another agent is watching, `confirm` unless confirmed; else `request`.
- **B53.** Launch when the helper launches: a request waits, `already`; any agent is watching, `confirm` unless confirmed; else `request`. No attached agent is needed.
- **B54.** `none` when there is no library, no such review, its file is gone, or an Open on it is still awaited.
- **B55.** Every function in `answers.ts` settles its state when the library no longer has the review; a name it cannot find is the review's id.

### `answers.ts`

- **B56.** `tabFor` sends the tab to the answer's address only when B16 or B17 holds. Otherwise the tab closes. The result becomes `bad-address` only for a good answer that carried an address; an answer with none is a queued pick-up.
- **B57.** `beginOpen` clears the row's note, panel and dialog, marks it awaited, and says what is opening, or nothing when no tab was opened.
- **B58.** `afterOpen` ends the awaited mark whatever the answer. A good one sets the banner of B35.
- **B59.** It also leaves a note when: another review holds the chat bar; the review is retired; no agent was asked, with why; a request was already waiting; the address was refused; or nothing opened and a pick-up was queued. Of these, "no agent was asked" stands in place of the banner; a held chat bar, a retired review and a waiting request sit beside it.
- **B60.** A refusal of Open or a request: no answer, B35's "not running"; 401, "restarted"; confirm needed, the dialog; no agent, the panel; already pending or queue full, their notes; anything else, the helper's message and remedy, or `Something went wrong.`
- **B61.** `popupBlocked` leaves its note and nothing is sent.
- **B62.** `afterRequest`: launched or not, the helper's own words; no request id, `{agent} already has it. Nothing was sent.`; else waiting for {agent}.
- **B63.** `beginStar` marks the star awaited and does not change it. A good answer changes it; a failed one leaves it and says why. 401 is "restarted".
- **B64.** `beginRename` shows the new name at once (spaces trimmed; an empty name is the original), closes the field, clears the last rename's note, and keeps what was typed. A good answer shows the name the helper kept and forgets the typing, unless that same name is being edited again. A failed one shows the old name, says why, and keeps the typing, so opening the field again brings it back. For a session the reason is a note in the card it was typed on, and that card opens to show it. An answer to a name that has since been typed over changes nothing.
- **B65.** A star or name the page has kept is shown in place of the list's until its answer has come and a list asked for after that answer has arrived. Then the list counts, whether or not it agrees.

### `state.ts`

- **B66.** `withFetch`: good, `ok`; no answer, `not-running`; 401, `restarted`; anything else, `failed` with the helper's words. `shouldPoll` is false only for `restarted`.
- **B67.** Every function returns the same object when nothing changed, so the page can tell.
- **B68.** `beginEdit` opens one field, named by its review, or by its session and card. `withDraft` keeps the typing. `cancelEdit` closes the field and forgets its typing.
- **B69.** `nameToSend(typed, current, original)`: `null` (send nothing) when the trimmed text is empty or is the current name; `""` when it is the original; else the trimmed text.
- **B70.** `withQuery` and `withProject` put `shown` back to `DRAW_STEP`, and `withQuery` forgets B29's choices. `withMoreDrawn` adds `DRAW_STEP`. The rest set the one field they name.

### `helper-client.ts` and `list-asker.ts`

- **B71.** Every request carries the client and token headers; a POST also the JSON type and body. `credentials: "same-origin"`, `cache: "no-store"`. Paths and methods come from `route(name)`.
- **B72.** No request ever rejects. A refused connection, or a connection that drops while the body is arriving, is `no-answer`. A good POST answer that is not a JSON object has an empty body. A bad answer carries its status, and its code, message and remedy when it has them.
- **B73.** The page never has two list requests out at once.
- **B74.** `refresh()` with none out asks at once. With one out, one more goes when that one has been taken, however many times it is called, and its promise resolves after that later answer is taken: the one already out may have left before the change it is meant to show.
- **B75.** When a list request gets no answer, a second goes at once. Only two in a row are handed on as `no-answer`. No other failure is asked again early.
- **B76.** The next request goes `CATALOG.POLL_MS` (15 s) after the last answer was taken, not on a fixed beat. A slower helper is asked less often.
- **B77.** After `take` says `stop` (a 401), nothing is asked again and `refresh()` resolves at once.
- **B78.** No request has a time limit, and a POST is never sent twice.

### `copy-text.ts`

- **B79.** With a clipboard, the text goes through it and no field is made. The call is made in the same turn, inside the click.
- **B80.** Without one, or when it refuses or throws, a hidden read-only field takes the text, is selected, and the copy command runs. Without a clipboard that happens in the same turn too.
- **B81.** The field is off screen, not hidden, not announced, not a tab stop. It is always removed, and focus goes back.
- **B82.** The answer is whether the copy worked; no body, no command, or a command that says no or throws is `false`.

### `blocks.ts`

- **B83.** `sync(parent, blocks)` leaves in `parent` one node per block, in order. A block whose key is there already with the same `drawnFrom` keeps its node, and nothing on that node is written. A changed one is replaced; a new one drawn; a gone one removed. `fill` runs on every kept or drawn node, to sync what is inside it.
- **B84.** A node already in its place is not moved.
- **B85.** Children `sync` did not draw (the HTML's own first line) are removed.

### Drawing, `focus.ts` and `main.ts`

- **B86.** The page keeps every hook its styles and tests use: the ids, `lib-*` classes, `data-review`, `data-session` (the card's id), `data-section`, `data-act` and its values, `data-badge`, `data-tone`, `data-busy`, `data-state`, `data-key`, the ARIA attributes, and the element structure the inline style selects (`.lib-card>summary`, `.lib-rows>li`, `.lib-acts>.lib-btn`, `.lib-card-meta>span+span`). Two go, `data-message` and `data-reason`; `main.ts` works both out.
- **B87.** Text enters the page only as text nodes or attribute values (section 6).
- **B88.** Pressing a card's header, by mouse or keyboard, changes the state and the page draws from it. The browser's own fold is stopped, so one place decides. The rename button and the field inside a header do not fold it.
- **B89.** While a name is being edited, its row (or its card's header) is not redrawn at all. The caret, the selection and an input method's half-typed word stay. If the list moves that row, it is drawn at its new place with the typing, focus and selection put back.
- **B90.** After any draw, if the focused control was replaced, focus goes to the one with the same `data-key`. A control a click asked for (the menu's first button, Copy, the field, a closed menu's button, a saved name) gets focus instead. Not while the dialog is open. If the control is still there, focus is not touched.
- **B91.** After Open opens a tab, no focus is moved until the reader is back (the window has focus, or a key or pointer is pressed here). Then what was held is done. In Firefox, moving focus here pulled the reader back out of the new tab.
- **B92.** When `unfinished`, an empty, unannounced element sits last in `main`. When it comes within 800 px of view, the page draws one more step, and looks again after that draw. Each step is its own task.
- **B93.** The dialog is drawn when it opens or its words change, never otherwise, and focus goes to `Move the session`. Escape is Cancel.
- **B94.** The banner and the header line are written only when their words change, so the banner's arrival plays once.
- **B95.** The project list is redrawn only when the names change, and is hidden when there are none.
- **B96.** At start, with no token in the page, the status line says `The Library token is missing. Reload this page.` and nothing is asked. Otherwise the query starts as whatever is already in the search box. The page never writes to the search box.
- **B97.** One click listener serves every button, by `data-act`, read into a union; an unknown value does nothing. A click on a disabled button does nothing. The copy button copies the message worked out from the library, not one stored in the page.
- **B98.** A list answer: `same`, nothing is worked out or drawn, unless the last ask had failed, or B65 lets something go. `new`, the library is swapped in whole. `unreadable`, B35's "couldn't load" with `The helper sent a list the page cannot read.` A failed list never clears the list on screen.
- **B99.** A quiet answer also draws when a new quarter hour of the clock has begun since the last draw, so "today" and "this week" stay true. Every time zone's midnight falls on a quarter hour.
- **B100.** `window.__laheCatalogPollNow()` is `refresh()`: it asks and resolves after that answer is drawn.
- **B101.** In the field, Enter saves and focus goes back to the name; Escape cancels and does nothing else; leaving the field saves and focus stays where the reader put it. A draw never counts as leaving.

## 3. Callers

Every export of the old files, and who reads it. "Tests" means only its own test file, which this slice replaces.

| Old export | Read by | In the new code |
| --- | --- | --- |
| `build` | `page.js`; `catalog_launch`, `handoff_page_names`, `launch_by_kind`, `library_handoff` tests | `view-model.ts`. **Its first argument is now a `Library`**, so a caller holding a list calls `readLibrary` first |
| `decide` | `page.js`; `catalog_launch` test | `clicks.ts`, same change |
| `initialState`, `withFetch`, `withPanel`, `withDialog` | `page.js`; the four tests above | `state.ts`, same arguments |
| `afterRequest` | `page.js`; `catalog_launch` test | `answers.ts`; its second argument is a `Library` |
| `TEXT` | `page.js` through the view; `test/browser/catalog_library.spec.js` | `wording.ts`, without `EXPIRED` |
| `shouldPoll`, `withQuery`, `withProject`, `withShowMissing`, `withExpanded`, `withPagesOpen`, `withCardMore`, `withMenu`, `withCopied`, `withNote`, `afterList` | `page.js` | `state.ts`; `afterList` takes the list request's number |
| `withRenaming` | `page.js` | `beginEdit` and `cancelEdit` |
| `beginRename`, `afterRename` | `page.js` | `answers.ts`; they take a `RenameTarget` |
| `popupBlocked`, `beginOpen`, `afterOpen`, `beginStar`, `afterStar` | `page.js` | `answers.ts` |
| `isLoopbackHttpUrl`, `isLaheSiteUrl` | `page.js` | `addresses.ts`; the forwarder leaves them out |
| `formatTime`, `CARD_ROWS_SHOWN` | tests | `formatTime` is `timeFormatter`; `CARD_ROWS_SHOWN` stays for the new test |
| `LAHE.catalogViewModel`, `LAHE.copyText`, `LAHE.protocol` on the Library page | `page.js`; `bundle_registration.spec.js` | gone from this page |
| `copyText` | `page.js`; tests | `copy-text.ts`. The rail has its own function of that name in `overlay.js`; it does not read this one |
| `window.__laheCatalogPollNow` | three browser specs | kept (B100) |

**What goes because nothing reads it:** `TEXT.EXPIRED`; the view's `title`; `star.enabled` (always true) and `row.starred` (a copy of `star.on`); `buildRow`'s `inCard`; the `kind` of a note, except "already" (now `untilAnswered`); the `review` field on every decision; the search's whole-card test (a word in the session's name already matches every row through B28); labels that never change, copied into every row (`copyLabel`, `closeLabel`, `rename.label`, `handoffLabel`, button labels), which the drawing code takes from `TEXT`; and "The Library could not load its scripts", which cannot be reached in a one-file page.

## 4. Module design

### Rules every module follows

- **The view is plain data and the drawing is a function of it.** Nothing outside `main.ts`, `focus.ts`, `elements.ts`, `draw-row.ts`, `draw-page.ts`, `blocks.ts` and `copy-text.ts` names a DOM type.
- **State is replaced, never changed.** Maps and sets, not objects keyed by ids, because ids come from files (`__proto__` is a legal key in a JSON file).
- **`main.ts` is the only module that keeps state in variables:** the library, the page state, the search hits, the last draw's quarter hour.
- **A module takes what it cannot make in a test as an argument** (`fetch`, the timer, the next task, the clipboard), and nothing else.

### Signatures

Compiled together against the contract modules and the DOM library with the repo's `tsconfig.base.json` (TypeScript 6.0.3, no errors), with a file that uses each risky one: the generator, `element`'s return type, `fetch`, the observer, `window.open`. Bodies are the builder's. Each file also needs its `read-when` header. `TEXT` is one object literal `as const`.

Imports are left out; every type is defined in one of these blocks or in the contract.

#### `src/contract/library-list.ts`

```ts
import type { AGENT_LIVENESS } from "./agent-liveness.ts";

export type Openable = "yes" | "via-agent" | "missing";
export type ReviewKind = "static" | "worktree" | "dev-server" | "legacy";
export type FoldKind = "folder" | "document";
export type HandOver = "pickup" | "launch";
export type RequestState = "waiting" | "done" | "refused" | "expired";
export type ExpiryReason = "attach_changed" | "monitor_dead" | "timeout";
export type NotAsked = "no_agent" | "queue_full" | "request_pending";
type Presence = (typeof AGENT_LIVENESS.PRESENCE)[keyof typeof AGENT_LIVENESS.PRESENCE];

export interface ListedRequest {
  readonly id: string;
  readonly action: HandOver;
  readonly at: string;
  readonly state: RequestState;
  readonly by_name: string | null;
  readonly text: string | null;
  readonly answered_at: string | null;
  readonly reason: ExpiryReason | null;
}

export interface ListedPage {
  readonly title: string | null;
  readonly path: string | null;
  readonly source: string | null;
}

export interface ListedReview {
  readonly id: string;
  readonly title: string | null;
  readonly display_name: string | null;
  readonly file: string | null;
  readonly folder: string | null;
  readonly path_hint: string | null;
  readonly project_path: string | null;
  readonly fold_kind: FoldKind | null;
  readonly project: string | null;
  readonly last: string | null;
  readonly waiting: number;
  readonly total: number;
  readonly counts_as_of: string | null;
  readonly ended: boolean;
  readonly retired: boolean;
  readonly served_url: string | null;
  readonly openable: Openable;
  readonly kind: ReviewKind;
  readonly starred: boolean;
  readonly custom_name: string | null;
  readonly unreadable: boolean;
  readonly request: ListedRequest | null;
  readonly pages: readonly ListedPage[];
  readonly folded_from: readonly string[];
  readonly address: string | null;
  readonly moved: boolean;
}

export interface WatchingAgent {
  readonly session: string;
  readonly name: string | null;
  readonly state: Exclude<Presence, "away">;
  readonly last_active: string | null;
}

export interface AwayAgent {
  readonly session: string;
  readonly name: string | null;
  readonly last_active: string | null;
}

export interface ListedSession {
  readonly id: string;
  readonly name: string | null;
  readonly name_from_page: boolean;
  readonly custom_name: string | null;
  readonly projects: readonly string[];
  readonly watching: WatchingAgent | null;
  readonly away: AwayAgent | null;
  readonly last: string | null;
  readonly reviews: readonly ListedReview[];
}

export interface AttachedAgent {
  readonly session: string;
  readonly name: string | null;
  readonly watching: boolean;
  readonly closed: boolean;
}

export interface LibraryList {
  readonly attached: AttachedAgent | null;
  readonly notice: "PROTO_CATALOG_UNREADABLE" | null;
  readonly sessions: readonly ListedSession[];
  readonly state_dir: string | null;
  readonly launch: { readonly direct: boolean; readonly host: string | null };
}
```

#### `wording.ts`

```ts
export const TEXT = { /* the table of B1 */ } as const;
export function fill(template: string, values: Readonly<Record<string, string | number>>): string;
export function plural(count: number, one: string, many: string): string;
export function withoutFinalPeriod(text: string): string;
```

#### `library.ts`

```ts
export const READ_SLICE: number = 500;

export interface SessionFacts {
  readonly id: string;
  readonly legacy: boolean;
  readonly name: string | null;
  readonly nameFromPage: boolean;
  readonly customName: string | null;
  readonly title: string;
  readonly watching: WatchingAgent | null;
  readonly away: AwayAgent | null;
  readonly last: string | null;
  readonly waiting: number;
  readonly reviewIds: readonly string[];
}

export interface LibraryReview {
  readonly review: ListedReview;
  readonly session: SessionFacts;
  readonly cardId: string;
  readonly cardTitle: string;
  readonly lastMs: number;
  readonly notices: number;
  readonly searchText: string;
}

export interface ReviewGroup {
  readonly reviews: readonly LibraryReview[];
  readonly newestMs: number;
  readonly newest: string | null;
  readonly waiting: number;
  readonly sharedNotices: number;
}

export interface CardSplit {
  readonly needsYou: ReviewGroup | null;
  readonly others: ReviewGroup | null;
  readonly missing: readonly LibraryReview[];
}

export interface LibraryCard {
  readonly id: string;
  readonly title: string;
  readonly session: SessionFacts;
  readonly projects: readonly string[];
  readonly last: string | null;
  readonly searchText: string;
  readonly reviews: readonly LibraryReview[];
  readonly split: CardSplit;
}

export interface Library {
  readonly attached: AttachedAgent | null;
  readonly starsUnreadable: boolean;
  readonly stateDir: string | null;
  readonly launchesDirectly: boolean;
  readonly projects: readonly string[];
  readonly cards: readonly LibraryCard[];
  readonly byReview: ReadonlyMap<string, LibraryReview>;
}

export function readInSlices(value: unknown, reviewsPerSlice: number): Generator<undefined, Library | null, undefined>;
export function readLibrary(value: unknown): Library | null;
export function splitReviews(reviews: readonly LibraryReview[], isStarred: (review: ListedReview) => boolean): CardSplit;
```

#### `list-reader.ts`

```ts
export type ListRead = { readonly kind: "same" } | { readonly kind: "new"; readonly library: Library } | { readonly kind: "unreadable" };
export interface ListReader {
  readonly read: (text: string) => Promise<ListRead>;
}
export function createListReader(nextTask: () => Promise<void>): ListReader;
```

#### `times.ts`

```ts
export type FormatTime = (iso: string | null) => string;
export function timeFormatter(now: number, timeZone?: string): FormatTime;
```

#### `addresses.ts`

```ts
export interface AddressLink {
  readonly href: string;
  readonly text: string;
}
export function isLoopbackHttpUrl(value: unknown): value is string;
export function isLaheSiteUrl(value: unknown): value is string;
export function addressLink(value: string | null): AddressLink | null;
```

#### `agents.ts`

```ts
export interface LiveAgent {
  readonly session: string;
  readonly name: string;
}
export interface HeaderView {
  readonly attached: boolean;
  readonly text: string;
}
export type SentencePlace = "start" | "middle";

export function liveAgent(attached: AttachedAgent | null): LiveAgent | null;
export function headerView(library: Library | null): HeaderView;
export function watchText(session: SessionFacts, cardTitle: string, library: Library, time: FormatTime, place: SentencePlace): string;
export function handoffFor(session: SessionFacts, stateDir: string | null): string;
```

#### `state.ts`

```ts
export const DRAW_STEP: number = 60;

export type ClickAction = "open" | HandOver;
export type Tone = "ok" | "info" | "warn" | "quiet";

export type Refused = { readonly ok: false; readonly reason: "refused"; readonly status: number; readonly code: string | null; readonly message: string | null; readonly remedy: string | null };
export type NoAnswer = { readonly ok: false; readonly reason: "no-answer" };
export type Failed = Refused | NoAnswer;

export type ListState =
  | { readonly kind: "loading" }
  | { readonly kind: "ok" }
  | { readonly kind: "restarted" }
  | { readonly kind: "not-running" }
  | { readonly kind: "failed"; readonly why: string };

export type RenameTarget =
  | { readonly kind: "review"; readonly review: string }
  | { readonly kind: "session"; readonly session: string; readonly card: string };

export interface RowNote {
  readonly text: string;
  readonly tone: Tone;
  readonly at: number;
  readonly requestId: string | null;
  readonly waitsFor: HandOver | null;
  readonly untilAnswered: boolean;
}
export type NoteText = Pick<RowNote, "text" | "tone"> & Partial<Pick<RowNote, "requestId" | "waitsFor" | "untilAnswered">>;

export type PanelReason = "no_agent" | "refused";
export interface HandoffPanel {
  readonly review: string;
  readonly reason: PanelReason;
  readonly copied: boolean | null;
}

export type OpenBanner =
  | { readonly kind: "opening"; readonly review: string; readonly name: string; readonly agent: string | null }
  | { readonly kind: "opened"; readonly name: string }
  | { readonly kind: "watched"; readonly name: string; readonly agent: string }
  | { readonly kind: "asked"; readonly review: string; readonly name: string; readonly agent: string; readonly requestId: string };

export interface Kept<T> {
  readonly value: T;
  readonly untilList: number | null;
}

export interface PageState {
  readonly list: ListState;
  readonly query: string;
  readonly project: string;
  readonly showMissing: boolean;
  readonly shown: number;
  readonly folds: ReadonlyMap<string, boolean>;
  readonly searchFolds: ReadonlyMap<string, boolean>;
  readonly wholeCards: ReadonlySet<string>;
  readonly pagesOpen: ReadonlySet<string>;
  readonly menu: string | null;
  readonly panel: HandoffPanel | null;
  readonly dialog: { readonly review: string; readonly action: ClickAction } | null;
  readonly banner: OpenBanner | null;
  readonly opening: ReadonlySet<string>;
  readonly notes: ReadonlyMap<string, RowNote>;
  readonly starPending: ReadonlySet<string>;
  readonly stars: ReadonlyMap<string, Kept<boolean>>;
  readonly renaming: RenameTarget | null;
  readonly drafts: ReadonlyMap<string, string>;
  readonly names: ReadonlyMap<string, Kept<string | null>>;
  readonly renameNotes: ReadonlyMap<string, string>;
}

export function initialState(): PageState;
export function withFetch(state: PageState, answer: { readonly ok: true } | Failed): PageState;
export function shouldPoll(state: PageState): boolean;
export function afterList(state: PageState, listNumber: number): PageState;
export function withQuery(state: PageState, query: string): PageState;
export function withProject(state: PageState, project: string): PageState;
export function withShowMissing(state: PageState, shown: boolean): PageState;
export function withMoreDrawn(state: PageState): PageState;
export function withExpanded(state: PageState, cardId: string, open: boolean): PageState;
export function withCardMore(state: PageState, cardId: string, whole: boolean): PageState;
export function withPagesOpen(state: PageState, reviewId: string, open: boolean): PageState;
export function withMenu(state: PageState, reviewId: string | null): PageState;
export function withPanel(state: PageState, reviewId: string | null, reason?: PanelReason): PageState;
export function withCopied(state: PageState, reviewId: string, copied: boolean): PageState;
export function withDialog(state: PageState, reviewId: string | null, action?: ClickAction): PageState;
export function withNote(state: PageState, reviewId: string, note: NoteText, now: number): PageState;
export function isOpening(state: PageState, reviewId: string): boolean;
export function targetKey(target: RenameTarget): string;
export function beginEdit(state: PageState, target: RenameTarget): PageState;
export function withDraft(state: PageState, target: RenameTarget, typed: string): PageState;
export function cancelEdit(state: PageState): PageState;
export function nameToSend(typed: string, current: string, original: string): string | null;
```

#### `clicks.ts`

```ts
export interface OpenBody {
  readonly review: string;
  readonly handoff: boolean;
  readonly confirmed: boolean;
}
export interface RequestBody {
  readonly review: string;
  readonly action: HandOver;
  readonly confirmed: boolean;
}
export type Decision =
  | { readonly kind: "none" }
  | { readonly kind: "handoff" }
  | { readonly kind: "already"; readonly text: string }
  | { readonly kind: "confirm"; readonly action: ClickAction }
  | { readonly kind: "open"; readonly tab: boolean; readonly body: OpenBody }
  | { readonly kind: "request"; readonly body: RequestBody };
export interface Choice {
  readonly confirmed?: boolean;
  readonly read?: boolean;
}

export function decide(library: Library | null, state: PageState, reviewId: string, action: ClickAction, choice?: Choice): Decision;
```

#### `answers.ts`

```ts
export type Answer = { readonly ok: true; readonly body: JsonObject } | Failed;
export type OpenResult = Answer | { readonly ok: false; readonly reason: "bad-address" };
export type TabOrder = { readonly kind: "go"; readonly url: string } | { readonly kind: "close" };

export function tabFor(answer: Answer): { readonly tab: TabOrder; readonly result: OpenResult };
export function beginOpen(state: PageState, library: Library, reviewId: string, sent: { readonly tab: boolean; readonly handoff: boolean }): PageState;
export function afterOpen(state: PageState, library: Library, reviewId: string, result: OpenResult, now: number): PageState;
export function popupBlocked(state: PageState, reviewId: string, now: number): PageState;
export function afterRequest(state: PageState, library: Library, reviewId: string, action: HandOver, answer: Answer, now: number): PageState;
export function beginStar(state: PageState, reviewId: string): PageState;
export function afterStar(state: PageState, reviewId: string, starred: boolean, answer: Answer, now: number, nextList: number): PageState;
export function beginRename(state: PageState, target: RenameTarget, name: string): PageState;
export function afterRename(state: PageState, target: RenameTarget, sent: string, answer: Answer, now: number, nextList: number): PageState;
```

#### `row-view.ts`

```ts
export interface TonedText {
  readonly text: string;
  readonly tone: Tone;
}
export interface ButtonView {
  readonly enabled: boolean;
  readonly busy: boolean;
  readonly reason: string | null;
}
export interface NameView {
  readonly text: string;
  readonly original: string;
  readonly renamed: boolean;
  readonly editing: { readonly typed: string } | null;
}
export type BadgeKind = "watching" | "served" | "ended";
export interface RowView {
  readonly id: string;
  readonly name: NameView;
  readonly path: string;
  readonly pathTitle: string;
  readonly address: AddressLink | null;
  readonly lastText: string;
  readonly sessionText: string | null;
  readonly waitingText: string | null;
  readonly commentsText: string;
  readonly asOfText: string | null;
  readonly badges: readonly { readonly kind: BadgeKind; readonly text: string }[];
  readonly foldedText: string | null;
  readonly pagesToggle: { readonly text: string; readonly expanded: boolean } | null;
  readonly pages: readonly { readonly title: string; readonly path: string }[];
  readonly notices: readonly TonedText[];
  readonly note: (TonedText & { readonly busy: boolean; readonly copyHandoff: boolean }) | null;
  readonly offerHandoff: boolean;
  readonly star: { readonly on: boolean; readonly pending: boolean };
  readonly buttons: {
    readonly open: ButtonView;
    readonly pickup: ButtonView;
    readonly launch: ButtonView;
    readonly handTo: (ButtonView & { readonly expanded: boolean }) | null;
  };
  readonly panel: { readonly reason: PanelReason; readonly intro: string; readonly message: string | null; readonly copyStatus: string | null } | null;
}
export type RowPlace = { readonly kind: "card"; readonly sharedNotices: number } | { readonly kind: "missing" };

export function noticeTexts(bits: number): readonly TonedText[];
export function nameView(target: string, original: string, listed: string | null, state: PageState, editing: boolean): NameView;
export function rowView(entry: LibraryReview, library: Library, state: PageState, time: FormatTime, place: RowPlace): RowView;
```

#### `view-model.ts`

```ts
export const CARD_ROWS_SHOWN: number = 5;

export interface BannerView {
  readonly tone: "error" | "progress" | "ok";
  readonly text: string;
  readonly reload: boolean;
}
export interface DialogView {
  readonly review: string;
  readonly action: ClickAction;
  readonly status: string;
  readonly body: string;
  readonly reviews: readonly string[];
  readonly canRead: boolean;
}
export interface CardView {
  readonly id: string;
  readonly session: string;
  readonly name: NameView;
  readonly canRename: boolean;
  readonly projects: readonly string[];
  readonly reviewsText: string;
  readonly watched: boolean;
  readonly watchText: string;
  readonly waitingText: string | null;
  readonly lastText: string;
  readonly open: boolean;
  readonly notes: readonly TonedText[];
  readonly rows: readonly RowView[];
  readonly more: { readonly text: string; readonly expanded: boolean } | null;
}
export type SectionId = "top" | "week" | "older";
export interface SectionView {
  readonly id: SectionId;
  readonly heading: string;
  readonly subtitle: string | null;
  readonly cards: readonly CardView[];
}
export type MissingView =
  | { readonly shown: false; readonly toggleText: string }
  | { readonly shown: true; readonly heading: string; readonly rows: readonly RowView[] };
export interface LibraryView {
  readonly agent: HeaderView;
  readonly projects: readonly string[];
  readonly banner: BannerView | null;
  readonly dialog: DialogView | null;
  readonly notice: string | null;
  readonly message: { readonly kind: "loading" | "empty" | "no-matches"; readonly text: string } | null;
  readonly sections: readonly SectionView[];
  readonly missing: MissingView | null;
  readonly unfinished: boolean;
}
export interface BuildOptions {
  readonly timeZone?: string;
}
export interface SearchHits {
  readonly library: Library;
  readonly query: string;
  readonly byCard: ReadonlyMap<LibraryCard, readonly LibraryReview[]>;
}

export function searchLibrary(library: Library, query: string, earlier: SearchHits | null): SearchHits;
export function build(library: Library | null, state: PageState, now: number, options?: BuildOptions, hits?: SearchHits | null): LibraryView;
```

#### `helper-client.ts`

```ts
export type LibraryPost = "catalog.open" | "catalog.star" | "catalog.rename" | "catalog.request";
export type ListAnswer = { readonly ok: true; readonly text: string } | Failed;
export type Fetch = (path: string, init: RequestInit) => Promise<Pick<Response, "ok" | "status" | "text">>;
export interface HelperClient {
  readonly list: () => Promise<ListAnswer>;
  readonly post: (name: LibraryPost, body: object) => Promise<Answer>;
}

export function createHelperClient(token: string, fetch: Fetch): HelperClient;
```

#### `list-asker.ts`

```ts
export interface ListAskerParts {
  readonly ask: () => Promise<ListAnswer>;
  readonly take: (answer: ListAnswer, listNumber: number) => Promise<"go-on" | "stop">;
  readonly later: (run: () => void) => () => void;
}
export interface ListAsker {
  readonly refresh: () => Promise<void>;
  readonly nextNumber: () => number;
}

export function createListAsker(parts: ListAskerParts): ListAsker;
```

#### `copy-text.ts`

```ts
export interface CopyPlace {
  readonly clipboard: Pick<Clipboard, "writeText"> | undefined;
  readonly document: Document | null;
}
export function copyText(text: string, place: CopyPlace): Promise<boolean>;
```

#### `blocks.ts`

```ts
export interface Block {
  readonly key: string;
  readonly drawnFrom: string;
  readonly draw: () => HTMLElement;
  readonly fill?: (node: HTMLElement) => void;
}
export interface BlockDrawer {
  readonly sync: (parent: HTMLElement, blocks: readonly Block[]) => void;
}
export function createBlockDrawer(): BlockDrawer;
```

#### `elements.ts`

```ts
export type AttributeValue = string | boolean | null;
export type Child = Node | string | null;
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Readonly<Record<string, AttributeValue>>, children?: readonly Child[]): HTMLElementTagNameMap[K];
export function button(label: string, attributes: Readonly<Record<string, AttributeValue>>): HTMLButtonElement;
export function breakAtSlashes(path: string): readonly Child[];
```

#### `draw-row.ts`

```ts
export function drawRow(row: RowView): HTMLLIElement;
export function rowDrawnFrom(row: RowView): string;
```

#### `draw-page.ts`

```ts
export interface PageElements {
  readonly agent: HTMLElement;
  readonly search: HTMLInputElement;
  readonly project: HTMLSelectElement;
  readonly banner: HTMLElement;
  readonly main: HTMLElement;
  readonly dialog: HTMLDialogElement;
}
export interface PageDrawer {
  readonly draw: (view: LibraryView, project: string) => void;
}
export function createPageDrawer(elements: PageElements): PageDrawer;
```

#### `focus.ts`

```ts
export interface FocusKeeper {
  readonly ask: (key: string) => void;
  readonly around: (draw: () => void) => void;
  readonly awayInTab: () => void;
}
export function createFocusKeeper(document: Document, mayFocusPage: () => boolean): FocusKeeper;
```

### How the parts join

1. `main.ts` finds the elements and the token, makes the client, the reader, the drawer and the asker, draws once (`Loading the Library.`), and calls `refresh()`.
2. `take(answer, number)` in `main.ts` reads the text (B12, B13), then sets the library, `withFetch` and `afterList(state, number)`, and draws unless B98 says not to.
3. Every event makes a new state and, if it is a different object, draws. The one exception is typing in the rename field, which stores the draft and draws nothing.
4. A draw is `build(...)` then `focus.around(() => drawer.draw(view, ...))`. `searchLibrary` runs only when the library or the query changed; `main.ts` keeps its last result. A query that starts with the earlier one looks only at the earlier one's hits.
5. After an action's answer: change the state, draw, `refresh()`. `nextList` is `asker.nextNumber()`, the number the next request will carry.

**`build` never walks the reviews.** It walks the cards, using each one's stored split. It splits a card again only when the page keeps a star for a review in it, or a search is on and the card has hits. It then makes rows for pieces within the limit.

**`drawnFrom` for a row** is `JSON.stringify` of its view, and the word `editing` while its name is being edited. For a card's header it is the header's fields the same way. A section and a card are blocks whose `drawnFrom` never changes and whose `fill` syncs their parts, so a changed row never replaces its card. `open` on a card is written only when it differs.

**`nextTask`** is a `MessageChannel` message, not `setTimeout`, which browsers slow to once a second in a hidden tab.

### Strings that become unions

| Today | Becomes |
| --- | --- |
| `state.fetch` and `fetchFailure` | `ListState` |
| `banner.kind` with `requestId` and `watched` | `OpenBanner`, four members |
| rename ids starting `session:` | `RenameTarget` |
| `"no_agent"`, `"refused"` | `PanelReason` |
| `"open"`, `"pickup"`, `"launch"` | `ClickAction`, `HandOver` |
| `decide`'s `kind` | `Decision` |
| `openable`, `kind`, `fold_kind`, request `state`, `action` and `reason`, `not_asked`, the agent's `state` | the unions in `library-list.ts` |
| a badge's kind, read from the start of its words | `BadgeKind` |
| note, notice and banner tones | `Tone`, and `BannerView`'s own three |
| results `{ok, unreachable, urlRefused, status}` | `Answer`, `OpenResult` |
| `data-act` | a union in `main.ts`, read by one function with an exhaustive switch |
| error codes compared as strings | `FailureCode` from the contract, narrowed in one place in `answers.ts` |
| the `legacy` id prefix | `SessionFacts.legacy` |

### Test plan

Unit tests go in `test/unit/browser/library-page/`, one file per module of the same name, for B1 to B78. `copy_text.test.js` moves there as `copy-text.test.ts` with `git mv`. Lists come from `test/fixtures/catalog_list.json`, read as unknown JSON and edited by a small helper in `support/`. The helper that looks a row up opens every card and draws every step first, so a case is about its row and not about folds or the limit.

| Statements | Where | How |
| --- | --- | --- |
| B2 to B72 | the module's own file | through its exports |
| B73 to B78 | `list-asker.test.ts` | a fake `ask` the test answers by hand, a fake `later` it fires by hand. Count the asks and their order |
| B79 to B82 | `copy-text.test.ts` | the old test's stand-ins |
| B11 to B13, B15, B28, B32 | `size.test.ts` | the counts below |
| B83 to B101 | `test/browser/library_drawing.spec.js`, new | a real browser over a stubbed list, as `catalog_page.spec.js` does it |
| B83 to B85, B89, B92, B98 at size | `test/browser/library_large.spec.js`, new | the counts below |

`blocks.ts`, `focus.ts` and the drawing have no unit test: there is no page in Node, and a fake one would test the fake.

**`size.test.ts`** builds 7,200 reviews in 171 sessions with a seeded generator in `support/`, one session (`legacy`) holding 1,800 of them. It counts calls by replacing a method for the length of a test:

- reading: `nextTask` awaited at least 14 times, and never more than 500 reviews between two;
- the same text again: `JSON.parse` called 0 times;
- `build` at rest: at most 60 pieces in the view, at most one `Intl.DateTimeFormat` made, at most 3 times worded per piece;
- the first letter of a search: at most one `includes` per word for each review and each card, and at most 60 pieces; the second letter: at most that for each of the first letter's hits;
- the same limits with all 7,200 reviews in one session, and with 7,200 sessions of one.

**`library_large.spec.js`** serves that list to the real page and counts elements added or removed with a `MutationObserver`:

- load: at most 60 rows and card headers in the page;
- a poll with the same list: 0 changes of any kind;
- a poll where one agent's time moved: changes only inside that session's cards;
- three letters typed: at most 60 rows and headers after each;
- a menu opened, a star pressed: changes only in that row, or its card when the star moves it;
- scrolled to the end, by steps: every card's header is there, and `Show {n} missing`;
- a changed list while a name is being typed: the same input element, its text and caret where they were.

No test asserts a time.

**`library_drawing.spec.js`** cases, one or more each: B88 by mouse and by keyboard; B89 with a caret in the middle of the text; B90; B91 (all three engines); B92; B93; a press on another row's button while a name is being edited, which saves the name and does the press; B96 with text typed before the script runs (hold the script's response); B101; one refused list request shows no red line and two do; a list body cut off half way, after which the page polls on; a failed review rename and a failed session rename, each keeping the typing; a session shown as two cards opens one field; a card closed during a search stays closed when a poll arrives; and the untrusted-text case of section 6.

Red first: write each module's test file, see it fail for the missing module, then build the module.

## 5. Old tests, accounted for

Counted by a script that lists every `test(` in the two files and fails when one has no row here. `catalog_view_model.test.js` has 159 cases: 158 move and 1 goes. `copy_text.test.js` has 7: all move. No case of a browser spec goes; one changes (section 11).

Every moved case keeps what it asserts, with a `Library` where it passed a list and the new field names. The files named are in `test/unit/browser/library-page/`, with `.test.ts`.

| Old line | Case | Statements | Goes to |
| --- | --- | --- | --- |
| 73 | a waiting request says who it waits for, and marks the asked button busy | B44 | `row-view` |
| 83 | a done request shows the agent's answer | B44 | `row-view` |
| 91 | a refused launch says why, once, and offers the hand-off message | B44 | `row-view` |
| 99 | a refused pick-up does not offer the hand-off message | B44 | `row-view` |
| 106 | an expired request from the list words its reason | B44 | `row-view` |
| 115 | a row with no request has no note | B44 | `row-view` |
| 124 | the header names the attached agent before any click | B19 | `agents`; drops the `view.title` assertion (nothing reads it; the heading is in the HTML) |
| 131 | an attached agent with no name is named by its session id | B19 | `agents` |
| 137 | with no agent attached the header says so | B19 | `agents` |
| 145 | an attached agent that stopped watching is not offered hand-overs | B19 | `agents` |
| 156 | with no agent, Pick this up and Launch show the hand-off panel instead of asking | B21, B48, B52 | `row-view`; drops the `copyLabel` assertion (a constant; `library_stable_address.spec.js` presses the button) |
| 176 | the hand-off panel for a legacy review has no message: there is no session to take over, so it never points at the session list | B21, B48 | `row-view` |
| 197 | the top section holds exactly the cards with a waiting or starred review | B22 | `view-model` |
| 212 | a card appears once, in the first section that claims it | B22 | `view-model` |
| 218 | this week holds every other card active in the last DEFAULT_VIEW_DAYS, open | B22 | `view-model` |
| 231 | older cards are collapsed, each opens on its own, and the heading counts their reviews | B22, B23 | `view-model` |
| 246 | the week boundary: a session exactly DEFAULT_VIEW_DAYS old is older, one minute newer is this week | B22 | `view-model` |
| 259 | a section with no cards is left out | B22 | `view-model` |
| 269 | a named card shows its name, projects, review count, watcher, waiting and last | B25 | `view-model` |
| 280 | the card names the Library's own agent when it is the watcher | B20 | `agents` |
| 284 | a watcher with no name is named by its session id on the card | B20 | `agents` |
| 290 | a card with no watcher and nothing waiting says so and shows no waiting count | B25 | `view-model` |
| 297 | an unnamed card is named after the review it started on | B6 | `library` |
| 302 | the legacy card is not called a session | B6 | `library` |
| 306 | an older last time carries its date | B14 | `times` |
| 314 | a row shows its name, where it lives, when, and its counts | B39 | `row-view` |
| 325 | counts that are stale say when they are from | B39 | `row-view` |
| 330 | one comment is singular, and no project leaves the project out | B39 | `row-view` |
| 337 | a folded row names its folder and says how many reviews it holds | B41 | `row-view` |
| 343 | badges: review ended and being served now; a row in its own card does not repeat the card's watcher | B40 | `row-view` |
| 350 | a watched card names its agent once: on the card, and on none of its rows | B40 | `row-view` |
| 359 | a row shown outside its card keeps the watching badge, since no card line names its watcher | B40 | `row-view` |
| 364 | a review with several pages lists them once opened; one page lists nothing | B42 | `row-view` |
| 378 | an unreadable row says so and still lists | B7, B43 | `row-view` |
| 387 | missing rows are hidden until the toggle, then listed in their own section | B31 | `view-model` |
| 405 | with no missing rows there is no toggle | B31 | `view-model` |
| 411 | a missing row has Open disabled with its reason, and Star still works | B43, B46 | `row-view`; the `star.enabled` assertion becomes "the star is not pending" (`enabled` was always true and goes) |
| 420 | a moved row (spec 20261015.01 R12) says it moved and that its comments came with it; its buttons are a static row's | B7, B43 | `row-view` |
| 431 | a worktree row says the main repository's copy will open | B7, B43 | `row-view` |
| 439 | a via-agent row with an agent can be opened through the agent | B43, B46 | `row-view` |
| 446 | a via-agent row with no agent has Open disabled and offers the hand-off message | B43, B46, B49, B51 | `row-view` |
| 456 | a worktree row with no agent carries both wordings | B7, B43 | `row-view` |
| 474 | search matches a title | B28 | `view-model` |
| 478 | search matches a file name | B28 | `view-model` |
| 482 | search matches a folder, across all ages | B28 | `view-model` |
| 493 | search matching a session name shows that whole card | B28 | `view-model` |
| 498 | a search match inside a collapsed older card shows that card open | B29 | `view-model` |
| 505 | search terms must all match, in any field | B28 | `view-model` |
| 510 | a search with no match says so | B34 | `view-model` |
| 516 | search reaches missing rows too, once they are shown | B28, B31 | `view-model` |
| 521 | the project filter lists every project and keeps only cards with that label | B10, B30 | `view-model` |
| 534 | a 7-day fixture of 120 reviews: every one is in an open card, with no search, one Show more away | B27 | `view-model`; asserts reachability by drawing further with `withMoreDrawn` until `unfinished` is false (D2) |
| 573 | a 401 says Lahe restarted and stops polling | B35, B66 | `state` |
| 582 | no answer from the helper gives the not-running banner, and polling goes on | B35, B66 | `state` |
| 589 | a recovered helper clears the not-running banner | B35, B66 | `state` |
| 594 | an empty list gives the empty state | B34 | `view-model` |
| 601 | before the first answer the page says it is loading, and nothing else | B34 | `view-model` |
| 608 | an unreadable stars file shows a notice | B34 | `view-model` |
| 622 | Open on a servable row opens a tab and asks for a hand-over to the attached agent | B51 | `clicks` |
| 630 | Open with no agent still opens, and asks for no hand-over | B51 | `clicks` |
| 638 | Open on a via-agent row goes through the agent and opens no tab | B51 | `clicks` |
| 645 | Open on a missing row does nothing | B51 | `clicks` |
| 650 | Open while a request waits opens to read, and asks no second time | B51 | `clicks` |
| 656 | Pick this up and Launch queue a request for the attached agent | B52 | `clicks` |
| 665 | a second click while a request waits does nothing and says so | B52 | `clicks` |
| 672 | a watched session asks before a hand-over, naming the agent and the other reviews | B36, B52 | `clicks` |
| 692 | the confirm dialog offers no read-only open for a row only an agent can open | B36 | `view-model` |
| 704 | Move the session sends the confirmation; Just open it to read sends no hand-over | B51, B52 | `clicks` |
| 719 | Open, handing over: the banner says so while it is in flight | B35, B57, B58 | `answers` |
| 727 | Open to read: the banner says only that it is opening | B35, B57, B58 | `answers` |
| 732 | after Open, the banner waits for the agent, and says it is watching only once it answers | B35, B57, B58 | `answers` |
| 746 | Open on a session the attached agent already watches is done at once | B35, B57, B58 | `answers` |
| 753 | Open to read ends with a plain opened banner | B35, B57, B58 | `answers` |
| 760 | Open with the queue full says no agent was asked | B58, B59 | `answers` |
| 769 | Open with no agent says nobody is watching it | B58, B59 | `answers` |
| 776 | Open through an agent says it is waiting on the row | B58, B59 | `answers` |
| 786 | an Open refused for confirmation raises the dialog; for no agent, the hand-off panel | B60 | `answers` |
| 796 | an Open refused for another reason shows the helper's message and remedy on the row | B60 | `answers` |
| 803 | an Open whose token is refused turns into the restarted banner | B60 | `answers` |
| 810 | an Open that returns a URL the check refuses says so and opens nothing | B56, B59 | `answers` |
| 819 | no answer to an Open says Lahe is not running | B60 | `answers` |
| 829 | a queued request shows waiting at once, before the next poll | B62 | `answers` |
| 836 | a request refused as already pending says so; one refused as queue full says no agent was asked | B60, B62 | `answers` |
| 847 | the list's newer answer replaces the page's own waiting note | B45 | `row-view` |
| 854 | an already-waiting note gives way once the request is answered | B45 | `row-view` |
| 867 | a star changes only when the helper answers | B63, B65 | `answers`; "the override is gone" is asserted as what the row shows when the next list disagrees (D14) |
| 883 | a failed star puts the row back and says why | B63 | `answers` |
| 894 | a failed star with no remedy uses the helper's message | B63 | `answers` |
| 900 | a star with no answer at all says Lahe is not running | B63 | `answers` |
| 906 | a star starred by the page moves its card into the top section | B22, B63 | `view-model` |
| 919 | the Open URL check accepts loopback http only | B16 | `addresses` |
| 925 | the Open URL check refuses a non-loopback host | B16 | `addresses` |
| 931 | the Open URL check refuses a non-http scheme and a malformed value | B16 | `addresses` |
| 944 | a list refused for another reason shows the helper's own words, and polling goes on | B35, B66 | `state` |
| 953 | a blocked pop-up sends nothing and says how to fix it | B61 | `answers` |
| 961 | the hand-off panel says whether the copy worked | B48 | `row-view`; drops the `closeLabel` assertion (a constant) |
| 973 | a row that offers the hand-off message labels its button | none | **goes:** it checks one constant string. `library_stable_address.spec.js` finds and presses the button |
| 982 | Open with a request already waiting opens, and says the agent is already asked | B58, B59 | `answers` |
| 991 | Open on a servable row that no server could restart waits for the agent instead | B58, B59 | `answers` |
| 1021 | a pick-up that expired on a timeout says the agent did not answer | B44 | `row-view` |
| 1027 | a pick-up that expired because the agent stopped watching says so | B44 | `row-view` |
| 1032 | a pick-up that expired because another agent was attached says so | B44 | `row-view` |
| 1038 | an expired request with no reason keeps the did-not-answer wording | B44 | `row-view` |
| 1042 | an expired launch says no agent was launched and offers the hand-off message | B44 | `row-view` |
| 1048 | an expired launch after an attach change names both facts | B44 | `row-view` |
| 1054 | an expired launch on a worktree row offers the hand-off message: its session is real, only its folder is gone | B44 | `row-view` |
| 1064 | Open shows busy while its request is in flight | B46, B57 | `answers` |
| 1071 | a second click on Open while the first is in flight sends nothing | B51, B54 | `clicks` |
| 1079 | an Open with no tab (via an agent) is also busy until it answers | B46, B57 | `answers` |
| 1086 | Open on another row is not blocked by one in flight | B51, B54 | `clicks` |
| 1092 | Open is clickable again once its answer arrives, success or failure | B51, B58, B59 | `answers` |
| 1107 | the header says no agent attached when the attached session is closed | B19 | `agents` |
| 1115 | an attached, open session that stopped watching still says so | B19 | `agents` |
| 1124 | each row has one Hand to agent menu, closed until opened, holding Pick this up and Launch | B47, B70 | `row-view`; drops the label assertion (`catalog_page.spec.js` reads it on the page) |
| 1138 | the menu is busy while a pick-up or launch waits | B47 | `row-view`; "hidden" becomes `handTo` being null |
| 1144 | Hand to agent is hidden where the attached agent already watches the session | B47 | `row-view`; "hidden" becomes `handTo` being null |
| 1152 | Hand to agent is disabled with a reason on a dev-server row | B47 | `row-view`; "hidden" becomes `handTo` being null |
| 1161 | a refusal clears once the agent that refused is no longer the attached, live agent | B44 | `row-view` |
| 1170 | a card watched by its own agent does not repeat the card's title | B20 | `agents` |
| 1183 | a pick-up answered with no request id says the agent already has it, not waiting | B62 | `answers` |
| 1194 | a lone legacy row says Pick this up brings its old comments along | B7, B43 | `row-view` |
| 1214 | phase 8: a card whose agent's monitor is live says it is listening | B20 | `agents` |
| 1222 | phase 8: a card whose agent ran a lahe command inside the working window says it is working, and when | B20 | `agents` |
| 1229 | phase 8: a card whose agent is neither listening nor working says when it was last active, and is not marked watched | B20 | `agents` |
| 1237 | phase 8: a card with no agent at all says nobody is listening | B20 | `agents` |
| 1242 | phase 8: the card's own agent and the Library's agent keep their short names in each state | B20 | `agents` |
| 1251 | phase 8: a row outside its card names the watcher's state in its badge | B40 | `row-view` |
| 1259 | phase 8: an agent that is neither listening nor working does not block Open or Pick this up | B51, B52 | `clicks` |
| 1268 | phase 8: a working agent still asks first, and the dialog says what is known and how many are waiting | B20, B36 | `view-model` |
| 1276 | phase 8: a listening agent's dialog says so; one waiting comment is singular | B20, B36 | `view-model` |
| 1282 | phase 8: the dialog for the card's own agent starts with a capital | B20, B36 | `view-model` |
| 1294 | phase 8: a row's second line is the document's path from its project root | B38 | `row-view` |
| 1318 | phase 8: pre-session reviews get one card per project, each saying it is from before sessions | B5, B6 | `library` |
| 1328 | phase 8: the pre-session cards sort by their newest activity like any other card | B24 | `view-model` |
| 1336 | phase 8: what applies to every row of a card is said once on the card, and on none of its rows | B26 | `view-model` |
| 1350 | phase 8: a note only some rows share stays on those rows | B26 | `view-model` |
| 1356 | phase 8: the pick-up note says the old comments come along | B7, B43 | `row-view` |
| 1361 | phase 8: a review's page list is collapsed to a count, and opens on request | B42 | `row-view` |
| 1381 | phase 8: a card with many reviews shows its newest few and a Show N more toggle | B27 | `view-model` |
| 1391 | phase 8: a collapsed card still shows a starred or waiting row past the first few, and search shows all | B27 | `view-model` |
| 1404 | rename: a renamed row shows the reviewer's name first and the original under it | B37 | `row-view` |
| 1413 | rename: search matches the new name and the original | B8, B28 | `view-model` |
| 1420 | rename: editing opens a field with the current name; saving shows the new name at once, and a failure puts it back | B37, B64, B65, B68 | `answers`; in two cases: the edit, and the failure, which now also keeps the typed name (D9) |
| 1443 | rename: an empty name clears back to the original | B37 | `row-view` |
| 1452 | path line: the path from the project root, never shortened, with the whole ~ path as its tooltip | B38 | `row-view` |
| 1464 | path line: with no project_path from the helper it falls back to the whole ~ path | B38 | `row-view` |
| 1474 | round 2: a rename equal to the original name shows no second, identical name | B37 | `row-view` |
| 1482 | round 2: several reviews of one document say so, not 'of this folder' | B41 | `row-view` |
| 1491 | round 2: the page list names each page's real path, never an internal one | B42 | `row-view` |
| 1502 | round 2: a renamed session shows its new name, the original small under it, and search finds either | B8, B25, B37 | `view-model` |
| 1516 | round 2: the top section holds only the waiting and starred reviews; the session's others sit in the time sections | B9, B22 | `view-model` |
| 1528 | round 2: the older section's heading is a heading, and 'Search reaches all of them' is its subtitle | B25 | `view-model` |
| 1541 | the address check accepts a Lahe site and nothing else | B17 | `addresses` |
| 1563 | a row with a stable address links to it, in words a person can read | B18 | `addresses` |
| 1574 | a row has no address link before its site is named, or when the address is not a Lahe site | B18 | `addresses` |
| 1585 | Open that left a newer review's rail alone says which review holds it | B58, B59 | `answers` |
| 1597 | Open with no one holding the rail says nothing extra | B58, B59 | `answers` |
| 1607 | a worktree row Open can open says it shows the main copy read-only; one that needs an agent keeps the old words | B7, B43 | `row-view` |
| 1621 | a retired review's row says so, and Open says it answers on no page | B40, B59 | `answers` |

`copy_text.test.js`, lines 51, 60, 74, 86, 96, 105 and 113, moves whole to `copy-text.test.ts` (B79 to B82).

## 6. Untrusted text

Names, titles, paths, projects, agent names, an agent's answers and addresses come from files on disk and from agents. This is every way one reaches the page.

| Way | What goes through it | Why it cannot run |
| --- | --- | --- |
| Text nodes, by `element`'s children | names, titles, paths, notes, answers, times, the hand-off message, error messages | A string child is given to `append`, which makes a text node |
| Attribute values, by `setAttribute` | `title`, `aria-label`, `placeholder`, `value`, `data-review`, `data-session`, `data-key`, `id`, `aria-controls`, an option's `value` | Attribute names are literals in the source; none is an event handler, `style` or `srcdoc` |
| `href`, in one place | `addressLink(...).href` | B17: `http:` and a Lahe site host only, so never `javascript:` or `data:` |
| `tab.location.href`, in one place | Open's address | B56: B16 or B17 only |
| A selector, in one place | a `data-key`, in `focus.ts` | `CSS.escape` |
| The clipboard | the hand-off message | Text. A session name read off a page is left out of it (B21) |
| A request body | review and session ids, what was typed | `JSON.stringify`; the path comes from `route()` |

**Held by three tests:**

- `catalog_page.spec.js`, "row text containing HTML renders as text" (kept).
- A new browser case: every text field in a list, of a review, page, session, agent, project and request, is a string holding an image tag with a handler, a script tag and a quote. Open every card, menu, panel, page list, field and dialog. No element of those kinds appears, nothing ran, and each string is on the page as written. `address` is `javascript:...` in one row and another site's in a second: neither row has a link.
- A new unit case that reads the slice's sources and finds none of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `createContextualFragment`, `DOMParser`, `setHTMLUnsafe`, `srcdoc`. It pins that something is absent, which no behavior test can.

The content policy (`script-src 'self'`, no inline script) stands behind all of it and is unchanged.

## 7. Hot paths, and what each grows with

| Path | Work | Grows with |
| --- | --- | --- |
| Load, and a poll whose list changed | One `JSON.parse`; one pass over the reviews in slices of 500, each its own task; one pass over the cards; at most `shown` pieces built and compared; elements made for changed pieces only | Reviews, for the parse and the pass. **The parse cannot be cut up** (below) |
| A poll with nothing new | One comparison of two texts | The list's length in bytes, compared by the engine |
| A search letter | One word-in-text test per review and per card for the first letter, then per hit; one pass over the cards; at most 60 pieces | Reviews, for the first letter's tests only. Nothing is built, joined or lower-cased then |
| Menu, panel, star, note, dialog | One pass over the cards; at most `shown` pieces built and compared; one row redrawn. The dialog also names the session's reviews | Cards, and how far the reader has scrolled |
| Opening a card | The same, and at most 60 of its rows | The same |
| Typing in a rename field | One entry in a map | Nothing |
| One step of scrolling | The same pass, and 60 pieces drawn | Cards, and how far the reader has scrolled |
| Coming back to the browser tab | A held focus is given back; nothing is drawn | Nothing |
| Hover | Nothing | Nothing |

The page does nothing per site. The old code checked an address for each row it drew, and so does the new one.

**The parse is the one task that can still pass 50 ms.** The generated list is 4.4 MB. Its parse took about 10 ms of processor time, once 64, and 21 to 110 ms by the clock at a load average of 103. The page now pays that only when the text changed, but while any agent is working its `last_active` moves on every poll. The cure is a smaller answer from the server (question 1).

## 8. Every limit, on a slow machine

The rule: a slow helper is not a broken one. The page keeps what it shows and waits; it never throws a slow answer away to ask again, and never says something is wrong because it is slow.

| Limit, retry or poll | When the helper is slow and not broken | Verdict |
| --- | --- | --- |
| No time limit on any request | The page waits, showing what it has. An Open shows its row busy and its tab blank until the answer comes | Kept, and stated (B78) |
| List every 15 s on a fixed beat | Two never overlap, but the next can follow a long answer at once | **Changed:** 15 s after the answer (B76) |
| The list after an action | It shared a request already out, which could have left before the action. The row then showed the old state for up to 15 s | **Changed:** one more is asked (B74). At most one extra for each action |
| One refused connection says "Lahe is not running" | Slow is not refused, but a sleeping Mac or a changed network can cut one off, and the red line stayed for 15 s | **Changed:** a second at once, and the line only after both (B75). A stopped helper refuses both within moments |
| A connection dropped while the body arrives | The page never polled again and said nothing (run and seen: one dropped body, then no further request). An Open stayed busy for good | **Fixed:** it is `no-answer` (B72) |
| 401 stops the polling | The token is dead whatever the load | Kept (B77) |
| Actions are never sent again | A second pick-up could reach an agent twice | Kept (B78) |
| A kept star or name | It could outlive a list that never agreed | **Changed:** until the first list asked for after its answer (B65), however long that takes |
| Reading the list, 500 reviews a slice | The page answers clicks between slices | New (B13) |
| Clock check, each quarter hour | Nothing waits on it | New (B99) |
| "This week", 7 days | Not a wait | Kept (B22) |
| The helper counts a Library poll as a reason to stay up for 120 s (`LIBRARY_SEEN_MS`) | It is stamped when the request arrives. An answer that takes over 105 s, and then the page's 15 s, passes it | Not this slice's. **Carried to SV7:** stamp it when the answer has gone too |
| Hidden tab: the browser may hold a timer for up to a minute | 60 s is under 120 s | Fine |

**What the reader typed.** A search is theirs: nothing but them writes the box (B96), and it survives every poll and failure. A name survives a poll (B89), a slow answer (B64) and a failed one (B64). There is no message field on this page; the hand-off message is made, not typed. A reload loses what was not saved, as today.

## 9. Comments to move

New `docs/ongoing/code/browser-library-page.md`. The builder starts from this text and corrects it where the code came out differently.

> # `src/browser/library-page/`: the Library page's script
>
> The Library lists every review on the machine, which is thousands. Source files carry no comments except their `read-when` header. The why and the traps live here. What the Library does is in [LIBRARY.md](../LIBRARY.md).
>
> ## How a draw works
>
> The list is read once into an index (`library.ts`). The view (`view-model.ts`) is made from the index and the page's state, and holds at most `shown` pieces: card headers and rows, from the top. The drawing (`blocks.ts`) compares each piece with what it was drawn from and touches only the ones that differ. More pieces are drawn as the reader scrolls.
>
> The page used to redraw everything for anything. On a list of 7,200 reviews one typed letter made 115,783 elements. So: no work per review on a click, a poll with nothing new does nothing, and `test/unit/browser/library-page/size.test.ts` and `test/browser/library_large.spec.js` count it.
>
> A closed card has no rows in the page. The browser's own find cannot see into it; the page's search can.
>
> ## Reading the list
>
> `list-reader.ts` compares the answer's text with the last one before parsing it. A changed list is read in slices of 500 reviews with a task between, so the page answers a click in the middle. `MessageChannel` makes those tasks, because browsers slow `setTimeout` to once a second in a hidden tab. Parsing itself cannot be cut up.
>
> Everything in a list is text from files and agents. A wrong field reads as empty, so one bad record never empties the page.
>
> ## Text only
>
> `element` in `elements.ts` is the only way an element is made, and it takes text and attributes. Nothing here assigns HTML. A link's `href` and the address an opened tab is sent to are checked first (`addresses.ts`): this computer's own addresses, over `http:`, and nothing else. So a bad answer can never send the reader off the machine. A browser resolves every name under `.localhost` to this computer, which is why a Lahe site address is safe to follow.
>
> ## Opening a review
>
> The tab is opened inside the click, before the request, because a browser blocks a tab opened later. It starts blank with no opener, and is sent on or closed when the answer comes. While the reader is away in it, `focus.ts` moves no focus: in Firefox, focusing something here pulled them back out of the document.
>
> ## Asking the helper
>
> One list request at a time, the next 15 seconds after the last answer. No request has a time limit: a slow answer is still the answer, and asking again makes a busy machine busier. After an action the page asks once more even when a request is already out, because that one may have left before the action. The page polls in a hidden tab too: the helper counts it as a reason to stay up. A 401 means the helper restarted and this page's token is dead, so it stops and says to reload.
>
> One refused request is asked again at once and only two in a row are called "not running". A connection can also drop after the answer has begun. That once left the page waiting for good.
>
> An action is never sent twice: a second pick-up could reach an agent twice.
>
> ## Names, stars and typing
>
> A new name shows at once; a star changes only when the helper has answered. Either is kept over the list's until a list asked for after the answer arrives. After that the list is right, whoever changed it.
>
> A row whose name is being edited is not redrawn, because replacing the field loses the caret and any half-typed word. What was typed is kept until it is saved or cancelled, so a failed save loses nothing. Leaving the field saves, like Enter.
>
> A session with waiting reviews and others is shown as two cards. An edit belongs to one of them, or two fields would open.
>
> ## What the page says
>
> - **An agent is described only as far as it is known:** listening, working, or when it was last active. Calling an agent that went quiet ten minutes ago "watching" was wrong.
> - **A card says once what is true of all its rows,** and its rows do not repeat it.
> - **Reviews from before sessions get a card per project.** One card of every project's old reviews read as a mix nobody made. A new agent has no session to take over there, so Launch is off and no hand-off message is offered.
> - **A refusal is dropped when the agent that refused is no longer the live one.** It was about that agent.
> - **After Open, the banner says "waiting" until the agent has answered.** Saying "watching" sooner was a guess.
> - **A dev server's page has no hand-over.** An agent cannot start someone's app, and is told to refuse.
> - `STARS_UNREADABLE` repeats the failure table's sentence, since the page does not carry the table.
>
> ## `copy-text.ts`
>
> `navigator.clipboard` exists only on a page the browser calls secure. Without it, or when it refuses, the text goes into a hidden field and the browser's copy command runs. That must happen inside the click: Safari allows it only then. The field is off screen, not `display: none`, which cannot be selected.

**Dropped as history:** the owner and task lines, plan and architecture paths, "phase 8", "round 2" and "Page Spec" tags, "served raw from src/" (untrue since S0c), the dual-environment notes, and every comment that says what the next line does.

Headers: each module gets one `read-when` naming the symptom or change that leads to it. `main.ts` and `view-model.ts` also get a `not-for` pointing at each other.

## 10. Deliberate differences

None changes a sentence the page says. One sentence goes (D17), and it cannot appear today. The constant D18 drops is unused; the two that together say the same words stay. "Noticed" means by the person or an agent; an agent sees none of these, since agents use the queue and not the page.

| # | Old | New | Why | Test | Noticed? |
| --- | --- | --- | --- | --- | --- |
| D1 | A closed card's rows are in the page, hidden | They are drawn when the card opens | Size | B33, `library_drawing` | **Yes, rarely:** the browser's own find no longer reaches into closed cards. The page's search does |
| D2 | Everything is drawn at once | 60 pieces, then more as the reader scrolls | Size | B32, B92, `library_large` | **Yes, a little:** the scroll bar shortens as the page grows, and `Show {n} missing` is reached by scrolling. The page answers at once |
| D3 | Any change replaces the whole list | Only what changed is replaced | Size, and typing | B83, B89 | **Yes:** no lag; the caret and selection stay; a button pressed while a name is open now works the first time |
| D4 | A quiet poll works everything out again | It does nothing, but redraws each quarter hour | Size | B98, B99 | No. A card can leave "This week" up to 15 minutes late |
| D5 | Polls on a fixed 15 s beat | 15 s after the last answer | A slow helper is asked less | B76 | No |
| D6 | After an action, shares a request already out | Asks once more | It could be older than the action | B74 | Barely: the row is right sooner |
| D7 | One refused request says "Lahe is not running" | Two in a row | A single drop is not a stopped helper | B75 | **Yes:** a red line that was wrong is gone |
| D8 | A body cut off half way stops the page for good | It counts as no answer and the page goes on | Bug | B72 | **Yes:** the page and an Open recover |
| D9 | A failed rename loses what was typed | Opening the field again brings it back | Typed text survives | B64 | **Yes** |
| D10 | A failed session rename says nothing | The card says why | Bug | B64 | **Yes** |
| D11 | A session shown as two cards opens two fields, and focus can go to the wrong one | One field, where it was pressed | Bug | B68 | **Yes** |
| D12 | Text typed in the search box before the script runs is wiped | It is kept and searched | Typed text survives | B96 | **Yes** |
| D13 | A card closed during a search opens again at the next change, and stays closed after the search | It stays closed for that search, and the search leaves no mark | The reader's choice held | B29 | **Yes** |
| D14 | A kept name or star lasts until the list agrees, which may be never | Until the next list asked for after the answer | A name changed elsewhere was hidden | B65 | Rarely |
| D15 | An answer to an earlier rename shows over a later one | It is ignored | A flash of the wrong name | B64 | Rarely |
| D16 | One session without a list of reviews stops the page; a repeated id is drawn twice | Read as empty; drawn once | One bad record | B4 | No: the helper does not write one |
| D17 | "The Library could not load its scripts. Reload this page." | Gone | One file; it either runs or does not | none | No |
| D18 | `TEXT.EXPIRED`, and view fields nothing reads | Gone | Section 3 | the B1 script | No |
| D19 | The message to copy is stored in its button | Worked out when pressed | Less text in the page | B97 | No |
| D20 | `window.LAHE` on the Library page holds three names | Holds none | Nothing reads them | `bundle_registration` | No |
| D21 | Two results for a click on a card's header: the browser's fold, then the page's | The page's only | One place decides | B88 | No |

## 11. Fixed tests touched, and tests that read source text

What each asserts stays, except where the table says so.

| Test | Edit |
| --- | --- |
| `test/unit/handoff_page_names.test.js:104`, `library_handoff.test.js:65`, `launch_by_kind.test.js:47` | `vm.build(list, ...)` becomes `vm.build(vm.readLibrary(list), ...)` |
| `test/unit/catalog_launch.test.js` | the same in its one `build`, four `decide` and two `afterRequest` calls |
| `test/browser/bundle_registration.spec.js`, the Library case | Its title and body: the built file says the token is missing, and puts no protocol, view model, copy function, failure codes or version on `window.LAHE` (D20) |
| `test/unit/build_layer.test.js:149` | The Library file list is `["src/browser/library-page/main.ts"]`, and the title says so |
| `test/unit/manifest_library_files.test.js` | First case: the path in its last assertion. Second case goes with `sameAsLayer` |
| `test/unit/contract/protocol.test.ts`, last case | The layer's half stays. The Library's half goes: that page no longer registers the protocol. Its file still has to build, which `bundle_registration` proves |
| `test/unit/strictness_gate.test.js` | One reference added to one row of the project table |
| `test/browser/catalog_library.spec.js` | None: `TEXT` still comes through the forwarder |

`catalog_auth.test.js` lists `page.js` and `view_model.js` as names the asset route must refuse. They are not paths to these files, and it does not change. No test in the plan's source-text table reads these three files. The new unit case in section 6 reads this slice's own.

## 12. Old against new

A script in the builder's scratch folder, not committed. It loads the old `view_model.js` from the slice's base commit and the new modules, and compares them on generated lists.

- **Lists:** seeded; 0 to 40 sessions of 0 to 30 reviews, with and without `legacy`. Every value of every union in `library-list.ts`; every field missing in turn; names holding braces, `$&`, HTML, other scripts, `__proto__` and nothing; times today, yesterday, at the week's edge, last year and unreadable; a request in every state, newer and older than a note; folds, pages and moved reviews; an attached agent live, stopped, closed, nameless and none; each session's agent listening, working, away and none.
- **States:** for each list, the start, and a run of 30 random steps through both sets of functions together (search, project, folds, more, pages, menu, panel, dialog, every action and every kind of answer).
- **Compared, after each step:** the whole view, both turned into one plain shape with every card open and `shown` past the end; `decide` for every review, action and choice; the two address checks and the time wording over a table of values.
- **Four time zones,** one of them 45 minutes off the hour.
- **Allowed to differ, and counted by name:** D1, D2, D9 to D11, D13 to D16, D18. Anything else is a bug in the new code or a difference the builder brings back to the orchestrator. At least 20,000 views for each of three seeds, with the counts on the slice page.

## 13. What the builder runs

- `npm run gate:unit`, 0 failed, and the count of `lahe.js serve` before and after.
- These specs by name, Chromium: `catalog_page`, `catalog_library`, `library_stable_address`, `catalog_cross_site`, `bundle_registration`, `library_drawing`, `library_large`. They load the page from the helper, which serves `dist/lahe-library.js`, so run `npm run build:layer` first and put `dist/` back after with `git checkout -- dist/`.
- `library_drawing` and `library_large` also in Firefox and WebKit, by name. Focus, folding and selection differ there.
- The screenshots in `catalog_page.spec.js` with `LAHE_SHOTS=1`, light and dark, for the slice's page. They should match the committed ones; put the committed ones back.
- `npm run docs:tests`, since the test files changed.

**The Firefox hang** (board row LAHE-firefox-library-nav-hang) is a navigation to the page that never reaches `load`. Reading the page's script, its HTML and the two specs did not show a cause. The script is deferred and its list request starts before `load`, but a `fetch` does not hold `load` back. What the page waits on is its script, its stylesheet and that sheet's fonts, all from the same helper. Which of them stalls needs a trace of a failing run. This slice does not claim to fix it.

## 14. Open questions

1. **The list is 4.4 MB, and one agent at work resends all of it every 15 s.** Recommended: SV6 answers with only the sessions that changed since a stamp the page sends, or "nothing new". B13 does not wait for it: `library.ts` reads session by session, so the page's side is then a small change. SV6 must also keep the text the same when nothing changed, which B12 relies on.
2. **The wire types in `src/contract/library-list.ts`.** Recommended: yes, in this slice, as types only and outside the `protocol.ts` barrel, so SV6 types its answer with the same file. The other way is the page's own copy, which SV6 would then write again.
3. **`CATALOG_PAGE` as one entry, and `sameAsLayer` removed.** Recommended: yes. It edits three tests about the build (section 11). Keeping the old list would carry the whole protocol into the page for no reader.
4. **60 pieces a step.** Recommended: keep. A row makes about 20 elements, so a step makes about 1,200, and 60 rows is several screens.
5. **The first letter of a search tests every review once.** Recommended: accept. It is one word-in-text test per review on text made ahead of time, about 1.5 ms of processor time for all 7,200. An index that avoids it would cost more on every list than it saves.
6. **"The helper sent a list the page cannot read."** BRAND avoids "helper". Recommended: leave it to W1, which owns that word.
7. **SV7 carries** the "stay up" stamp of section 8.

**The builder.** Sonnet, as the plan says, in two commits with `gate:unit` green at each: first `library.ts` to `list-asker.ts` and `copy-text.ts` with the old-against-new run, then the drawing. The first half is fully settled by old cases and the comparison. The second is new behavior in three browsers, so its two new specs are written before it. If they need more than one round of fixes in Firefox or WebKit, move that half to an Opus builder.

## 15. Orchestrator decisions

All seven recommendations are accepted.

1. SV6 sends only the sessions that changed, and keeps the text the same when nothing did. It is on the progress page under "Carried into later slices". B13 does not wait for it.
2. The list's types go in `src/contract/library-list.ts` in this slice.
3. `CATALOG_PAGE` becomes one entry and `sameAsLayer` goes.
4. 60 pieces a step.
5. The first search letter may test every review once.
6. W1 owns "The helper sent a list the page cannot read."
7. SV7 stamps "Library seen" once the answer has gone too.

D1 (the browser's own find no longer reaches into closed cards) and D2 (the scroll bar shortens as the page grows) are the two differences a person could dislike. Both go on the progress page when the slice merges, so Ken can say so.

The builder also reads `docs/ongoing/PERFORMANCE.md`. A browser spec must load as well as pass: `npx playwright test --list` after adding one.
