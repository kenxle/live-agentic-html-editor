---
read-when: Changing anything that runs on a keystroke, a page change, a poll, a hover or a rail refresh; reviewing such a change; or when the page lags.
---

# Responsiveness

The review layer must never freeze the page. A reviewer uses it all day, on
long documents, and a review collects comments for weeks. A layer that lags
while they type is a layer they stop using.

## The size to build for

- **Pages:** 10,000 elements and more. Real documents and running apps reach
  that, and earlier performance work was measured on pages that size.
- **Records:** several hundred on one page. Real reviews pass 200 comments, and
  a long-running document reuses its review, so the count keeps growing. Most
  of them are done; dozens may be open at once.

Work that looks free on a test fixture with six cards can be seconds at this
size. Judge a change at this size, not at the fixture's.

## The budget

**No task on the main thread of 50 ms or more** from anything the reviewer does
or anything that runs while they work: a keystroke, a click, a hover, a page
change, a poll tick, a rail refresh. 50 ms is where the browser itself starts
calling a task long, and where typing starts to feel behind.

## The helper

The helper answers every open page, the menu bar and every agent from one
process. While it runs one long task, every rail waits on it, and after ten
seconds the rail says Lahe isn't answering. So the same budget holds there: **no task of 50 ms or more**, at the size of a long-used state folder,
which is thousands of reviews and hundreds of agent sessions (5,047 reviews and
624 sessions on Ken's Mac in December 2026).

Work on a request or a timer never grows with the number of reviews, sessions
or sites; a page polls several times a second, and the sites table alone held
4,554 names. Work over every review or every session never runs as one task. It is a queue
worked off in slices with a time budget, yielding between slices so requests
are answered in between. The menu bar's summary
(`src/server/menu-bar/summary.ts`) is the model: `warm()` looks at every review
once from helper start, about 30 ms at a time, each `read()` does at most
30 ms of what is left, and the rest goes on between other work.

How the helper keeps to it:

- **It listens before it reads** (`src/server/main.ts`). The ports are bound
  first. Then the reviews, the old page-server records, the sites and the window
  table are read, the reviews and records 50 at a time. Until that is done a
  command's plain `health` hears `starting: true`, and every other request waits
  at the door (`src/server/http/request-door.ts`), so a start makes an answer late,
  never wrong.
- **One request a turn, and no read for a caller who left.** After a stall the
  queue is mostly retries of callers who gave up. A GET or HEAD whose connection
  is closed is dropped. Every other method is carried out: a page posts the
  reviewer's last words as its tab closes. A post's body is read as soon as it
  arrives and waits in memory for its turn, so a stall costs up to 8 MB for each
  waiting post (4 KB for a menu bar post).
- **Every `meta.json` is read once and kept** (`src/server/store/review-files.ts`).
  A write by the helper marks the review. A write by a command that no helper
  shares a process with adds the review's id to `meta-writes.log`, and each ask
  stats that one file. A new review moves the reviews folder's own time. What
  announces nothing, a file changed by hand or a recorded folder that became a
  symlink, is found by looking at 32 reviews on each ask and 200 on the
  15-second timer: about ten minutes to go round 7,300.
- **A step of the 15-second beat costs only itself when it fails.** The Library's
  sweep, the look at 200 reviews, the look at `service.json` and the icon's rebuild
  check run one after the other, each caught by itself with one log line for each
  reason, and the next beat runs all of them (`src/server/system/beat.ts`).
  `service.json` holds every review, so it is read only when it has changed.
- **Where a recorded path leads is remembered** (`src/server/store/real-paths.ts`),
  and only narrows the list. The disk is asked about each path that is left.
- **A file's site is found through an index** (`src/server/sites/site-index.ts`): one
  lookup for each folder above the file, not a walk over the sites. The rules
  for which site wins did not change.
- **The Library's list is built in turns of 20 ms from what moved**
  (`src/server/library/placed-reviews.ts`). A review is placed again when the
  server wrote its log, its `meta.json` is new, a site over its document
  changed, or a look finds it changed. A look is at the 200 reviews a person
  sees first and 200 others in turn. Several asks during one build share the
  next one. `test/unit/server/library/placed-reviews.test.ts` counts it.
- **A page is read into words once for all the answers on it**
  (`src/server/store/handled-check.ts`), and an answer already in the log is not
  judged again after a restart. On 10,000 paragraphs and 300 records, 40
  `handled` answers at once went from 40 readings and 2.3 s of CPU to no new
  reading and 0.16 s, and the first look after a restart with 120 old answers
  from 6 s to 20 ms (one Linux machine, December 2026).
  `test/unit/server/store/handled-check.test.ts` counts the readings.
- **A review leaves the reply timer** an hour after the last ask about it, with
  its kept fold, unless its page has spoken within the hour or an agent listens
  to its session (`src/server/store/projection.ts`). A command that reads every
  review asks with `once=1` and does not put them on the timer.

Tests hold these with counts at two sizes: `site_index`, `review_files`,
`catalog_kept_rows`, `helper_starting` and `reviews_leave_the_watch` in
`test/unit/`.

## The rules

1. **Work on a hot path is proportional to what changed, never to the size of
   the review or the page.** A keystroke changes one record, so it repaints
   one card and reads one block. It never refreshes a whole tab, re-reads every
   record, or reads the text of the whole page.
2. **Know which paths are hot.** These run constantly:
   - every keystroke in an edit or a comment box (`editing` and `comments`
     emit `typed`; `after-save.ts`, `rail/tabs/active.ts`, `rail/tabs/edits.ts`
     and `rail/tabs/done.ts` listen);
   - every page change the observer sees (`replay.noteMutations`);
   - every poll tick (`review/sync/`);
   - mouse movement and hover. A hover asks what is under the pointer
     (`elementFromPoint`), never the page (`editing/gap-finder.ts`).
3. **A loop over cards does not call something that loops over cards.** That is
   work in the square of the review's size. Put any loop over cards inside
   `rail.batchCards`: the tab counts, the pill, Hold and the Send buttons are
   then drawn once, at its end (`rail-refresh.ts`). The rail keeps its cards in
   a sorted list and its counts as running totals (`card-list.ts`,
   `pane-order.ts`), so neither is worked out by looking at every card.
4. **Do not write the DOM when nothing changed.** A write the browser has to
   restyle costs the same whether or not the value moved. On the rail, write
   through `rail/elements.ts` (`setText`, `setAttribute`), which compares first.
   To show something new on a card, add it to `CardView` (`card-view.ts`): a
   card whose view is the same is not touched, and one that is not in the view
   is never drawn again. A tab that refreshes draws only the
   cards whose record changed: the Done tab remembers the record each card shows
   (`rail/tabs/record-memory.ts`). That memory compares top-level fields, so
   never change a nested object of a record in place.
5. **One reading of the page is kept while replay runs.** A pass, a highlight
   repaint and a new comment all answer from it (`kept-reading.ts`). One
   observer says what changed, and a change drops only the facts it can touch.
   A caller never has to say the page moved. Several resolves in a row still
   run inside `anchor.withPageReading`: on a page nobody keeps a reading of,
   that is what makes them share one.
6. **The reviewer's own typing is not a page change replay must answer at
   once.** Their block is protected while they type, so a change inside it
   waits for the quiet pass, the same as a chart redrawing
   (`mutation-gate.ts`).
7. **A key reads the block it was typed in.** An open edit can hold hundreds of
   blocks. Protection reads only the ones the browser's own list of changes
   names (`page-guard.ts`), and the editor only the ones something touched
   (`open-blocks.ts`, `block-reading.ts`). Enter reads the two blocks of the
   split. The frame measures its first and last block and the caret's, and all
   of them only when the list of blocks changed.
8. **A run reads its own blocks and two more.** Finding a reviewer's new blocks
   starts at their anchor and stops there, never at the end of the page
   (`leavesAfter`).
9. **A pass costs what changed since the last one.** With nothing changed it
   reads no element and searches no text. After one paragraph changed it reads
   that paragraph and what holds it. A record is searched for only when its
   element was touched, or its words could be in what changed. An edit whose
   element still says its new words is not searched for at all. A class or a
   style costs nothing. Never skip by a clock or a guess: where an answer
   cannot be proved to stand, it is asked again.
10. **A pass that changes nothing tells the rail nothing.** Replay asks the card
    what it shows before it sets a badge, and a guess for a lost comment stands
    until the page changes (`page-changes.ts`).
11. **Replay rests after a page-change pass,** four times the pass's length and at
    most two seconds, so a page that never stops changing leaves the reviewer at
    least four fifths of the time.
12. **An answer about the agent looks only at cards that wait on one.** It comes
    with the poll, for as long as the review is open. `followsTheAgent` in
    `card-facts.ts` says which cards those are.
13. **Ask storage once, not once a card.** While Hold is on, a refresh reads the
    queue once for all its cards (`held-queue.ts`). Folding a whole tab writes
    the rail's settings once, and reads the records once.
14. **Measure nodes together.** Reading a size after a write makes the browser
    lay the rail out again. Passages are measured in one frame, all reads before
    any write (`quote-more.ts`).
15. **Build expensive helpers once.** An `Intl.DateTimeFormat`, a compiled
    regular expression, a parsed record: make it once and reuse it, not per
    card.

## How it is held

- **`test/browser/large_review.spec.js`** runs on a page of about 10,000
  elements holding 362 records (320 done, 42 open). It counts the work per
  keystroke in an edit and in a comment box (cards repainted, Done refreshes),
  the rail-wide repaints per commit, and the long tasks in each, plus the
  load. It also resolves every stored reference inside one reading and counts
  the attributes read: at most twelve for each element of the page. And it pins
  that a comment keystroke with no style preview runs no stylesheet selector,
  reads no delivery marks and writes only its one record and the outbox. It
  also guesses a place for 100 lost records inside one reading, at most sixteen
  attributes read for each element, and paints 300 comments with one add to the
  highlight registry each. It repaints 300 comments whose words changed, at
  most ten child nodes read for each, and makes one comment over three sections,
  at most two attribute reads an element. A drag of twenty selection changes
  builds the selected text not once. A key in an edit of forty blocks reads
  the markup of one. A commit reads each leaf block's words once and no
  container's. Opening, sending and closing a comment draws that one card, and
  a refresh of the Active tab and the edit rows with nothing changed calls the
  rail for no card. For the Done tab: a refresh with nothing changed and 320
  answers the page already holds write nothing at all, one answer draws one
  card, and a commit draws no Done card. Fifty edits put back onto a rebuilt page read each text at
  most once, and its own few again, twenty runs in place read at most ten blocks
  each, twenty splits after one letter are found again with at most sixty markup
  reads each and thirty once found, and twenty lost comments on an unchanged page ask for no guess and repaint no card. With 300
  open records, a pass where nothing changed, or only classes and styles did,
  reads no element, searches no text and writes nothing on the rail. One changed
  paragraph with no record: at most eight elements and no search of the page. A
  record's own paragraph written anew, or a new comment: one text searched, at
  most sixteen elements. Twenty `replaceState` calls by the page make no remount
  and no pass, and a commit's own task reads no leaf text. A pass where
  nothing changed reads storage at most ten times, at 100 records and at 300: each
  open record once read it for itself (350 and 950 reads). A key in an edit and
  one in a comment box read no whole list, and a sent comment reads none either.
  With an edit open, each of ten mouse moves reads at most ten markups, and an
  edit of 300 blocks where nothing moves reads at most three boxes a frame and
  asks for no style. A new hot path gets a case here.
- **The rail's own cases in the same file** count every write to the rail and
  every search in it. Naming all 362 cards again with nothing changed writes
  nothing and searches nothing. A changed answer about the agent writes to no
  done card. With Hold on, a refresh of every card reads the queue once. Folding
  the Done tab writes storage once. A key searches for the Send buttons not
  once. If one of these fails after your change, look for a loop over the cards
  outside `batchCards`, or a write that does not go through `elements.ts`.
- **A poll tick with nothing new reads two things.** The count of the queue and
  whether Hold is on. It copies the queue only when something was written since
  it last looked, or a wait is over; with Hold on it once copied the whole queue
  every second. `large_review.spec.js` counts it.
- **`kept-reading.test.ts`** counts the same at two sizes, 20 and 200 sections,
  and `page-renewal.test.ts` changes the page in the one way that ends each kept
  fact.
- **A scan of the page reads leaf blocks only.** `block-scan.ts` walks the
  block tags from the last to the first, so a container is known before its
  words are read. On the large page a reload reads 2,800 texts and 16,240
  attributes; it read 6,720 and 97,440. One scan per commit is the part that
  still grows with the page; it is owed and runs in its own task, 250 ms later
  (`review/reload/owed-scan.ts`).
- **Painting one mark touches one range.** Rebuilding a whole highlight name for
  each paint made the work grow with the square of the marks.
- **The Library page** has its own two size tests,
  `test/unit/browser/library-page/size.test.ts` and
  `test/browser/library_large.spec.js`, on a list of thousands of reviews.
- **Count work, not just milliseconds.** A count does not flake on a busy
  machine, and it names what grew. Timing checks stay as a backstop for work
  nobody thought to count.
- **`test/unit/done_tab_rules.test.js`**, and `done.test.ts` beside the other tab
  suites with every node write counted, count the Done tab's work at two sizes:
  a refresh with nothing changed calls the rail for no card and writes nothing,
  one answer draws one card, a batch reads and writes the read marks once, and
  answers the page already holds write nothing.
- **`test/unit/page_messages.test.js`** counts what a page asks of a slow
  helper: never two requests of a kind at once, and fewer requests a minute than
  of a quick one. The page waits for a slow answer; giving up and asking again
  is what makes a busy helper busier.
- **`test/browser/live_chart_observer.spec.js`** holds the hover path: a chart
  redrawing on every hover runs one quiet replay pass, not one per frame.
- **Review question.** Every reviewer asks of a change: does this add work to a
  hot path, and does that work grow with the number of records or elements?

## Measured on the large-review page

Chromium on Ken's Mac, `test/browser/large_review.spec.js`.

| Path | Before | After |
| --- | --- | --- |
| Typing 10 characters in an edit | 20 long tasks of 0.6 to 2.2 s | none while typing; one quiet pass of about 60 ms after |
| Typing 10 characters in a comment box | 430 card repaints | 20 card repaints, no long task |
| Committing one edit | 2.1 s | about 0.2 s |
| Loading the review | four tasks of 1.4 to 2.5 s | one of about 0.7 s; in pieces since, see below |

Loading 400 records (200 open, 200 done) on the same page, headless Chromium on
a 4-core Linux machine, before the load ran in pieces and after. Five loads
each, in ms from the start of the page.

| A load | Before | After | Before, slowed 6x | After, slowed 6x |
| --- | --- | --- | --- | --- |
| The longest task | 381 to 426 | 88 to 134 | 2,321 to 5,276 | 624 to 1,278 |
| The rail, with its numbers | 580 to 694 | 213 to 281 | 3,528 to 6,793 | 1,502 to 2,510 |
| The first cards | 675 to 796 | 364 to 556 | 4,109 to 7,486 | 2,694 to 3,917 |
| Every card and mark | 675 to 796 | 530 to 729 | 4,109 to 7,488 | 5,390 to 8,543 |

A replay pass on the same page with 300 open records, headless Chromium on a
4-core Linux machine, old and new in turns. Medians of 21, in ms; the tables are
in [B5c.md](../features/20261112.01_typescript_migration/slices/B5c.md).

| A pass | Before | After | Before, slowed 4x | After, slowed 4x |
| --- | --- | --- | --- | --- |
| 300 comments, nothing changed | 82 | 2.6 | 315 | 7.8 |
| 250 comments and 50 edits in place, nothing changed | 77 | 2.6 | 305 | 8.5 |
| the same, one paragraph changed before each pass | 69 | 6.7 | 311 | 26 |
| One new reference (`mint`) on a page already read | 35 | 1.0 | 187 | 4.5 |

The Done tab, on 560 records (160 open, 400 done, a third of those with a
thread) of the large-review page. One Linux machine, Chromium, single runs, so
the milliseconds only show the size. The "After" of the last three rows is with
the new Active tab too.

| Path | Before | After |
| --- | --- | --- |
| A refresh with nothing changed | 2,404 rail calls, 46,026 page writes, 377 ms | no call for a card, no write, 4 ms |
| A load's 400 known answers | 1,200 storage writes, 5.7 million characters, one task of 2.2 s | no storage write, 43 ms |
| One answer arrives | 53,680 page writes, 431 ms | 123 page writes, 9 ms |
| A follow-up sent | 55,856 page writes, 489 ms | 1,973 page writes, 122 ms |
| Committing an edit | 50,644 page writes, 587 ms | 422 page writes, 222 ms |

The rail, on the 362 records of the large-review page. Work counted in one
Chromium run on a Linux machine, December 2026; "reads" are attributes read.

| Path | Before | After |
| --- | --- | --- |
| Every card named again, nothing changed | 56,294 reads, 11,388 page writes, 66 ms | 24 reads, no write, 4 ms |
| The answer about the agent changes | 735 page writes | 6 |
| Every card named again with Hold on, 41 queued | the queue read 85 times, 46 ms | read once, 11 ms |
| Folding the whole Done tab | 320 storage writes, 85 ms | 1, 14 ms |
| Ten keys in a comment box | 37,360 reads, 1,020 page writes | 930 reads, 61 page writes |
| A comment made and sent | 31,531 reads, 6,092 page writes, 142 ms | 11,029 reads, 787 page writes, 109 ms |

In the helper, on a copy of Ken's state folder (5,047 reviews, 624 sessions):

| Path | Before | After |
| --- | --- | --- |
| The menu bar's first summary after a restart | one task of 11 to 18 s, about 30 s in the live helper with its reply folds | `warm()` in slices over about 10 s; the longest stall about 100 ms; a read during it about 35 ms |
| `review.read`, on every page's poll: the alias map over every site | about 46 ms a call, most of the helper's time live (8.4 s of a 10 s profile) | about 0.5 ms; no file system call once built |
| The Library's session sweep, every 15 s | about 85 ms reading 624 session files, about 0.6 s more for every review's meta.json while a Library session is open | reads only files that moved, and looks at a session that is not the Library's once: one call a tick for 640 such sessions, where it was 641 (`idle-sessions.test.ts`) |
| A star or a name on a row of 31 reviews | (Generated data.) 31 writes of `catalog.json`, 341 file calls | 1 write, 11 calls |
| The queue's part of the Library's poll, at 3,000 requests ever and 300 sessions | (Generated data.) About 24,000 file calls and 1.6 MB, growing with every request ever made | about 110 calls and 4 KB with nothing changed; `requests.test.ts` pins that 300 old requests cost what 10 do |

The menu bar's summary, on made-up state folders of 200 and 5,000 reviews of
one comment each, one in twelve with a question waiting, on Linux, December
2026. "Calls" are synchronous file system calls in one poll.

| Poll | Before, 200 | After, 200 | Before, 5,000 | After, 5,000 |
| --- | --- | --- | --- | --- |
| Nothing changed | 151 | 151 | 3,751 | 3,751 |
| A beat | 252 | 252 | 5,867 | 5,827 |
| One review written to | 208 | 186 | 3,883 | 3,786; 41 ms of work in one turn before, 26 ms after |
| The whole first look, all polls together | 8,435 | 8,835 | 201,710 | 211,710, newest log first, in 30 ms pieces |

On a generated state folder of 7,300 reviews, 4,500 sites and 640 sessions, on
a Mac at a load average of 50 to 75. CPU is the main thread's. "Calls" are
synchronous file system calls. A page load, `records.read` and the Library's
list each ran as one task before.

| Path | Before | After |
| --- | --- | --- |
| First answer after a start | 11.7 s | 1.7 s |
| Work before the port is open | 1.34 s CPU, 37,047 calls | 0.25 s CPU, 533 calls |
| Longest turn in a start | 1.36 s, 39,638 calls | 0.26 s, 1,209 calls: loading the modules |
| Until the start's background work is done | 146 s, 30.9 s CPU, 496,473 calls | 69 s, 10.4 s CPU, 403,829 calls |
| A page load, warm | 1.1 s CPU, about 49,000 calls | about 40 ms, about 180 calls |
| `records.read`, on every page load | 1.3 to 1.4 s CPU, about 52,000 calls | 22 to 34 ms, about 180 calls |
| The Library's list, first ask | 19.8 s CPU in one turn, 487,568 calls, 70 s to answer | 2.0 s CPU, 80,402 calls, longest turn 89 ms |
| The Library's list, every 15 s while it is open | the same again | 1.1 to 1.2 s CPU, about 62,000 calls, longest turn 52 to 62 ms |
| Open in the Library, with its list just built | 39 s CPU, 305,202 calls, 134 s to answer | 66 ms, 383 calls |
| Idle for 31 s after a plain `lahe status` | 7.0 s CPU, 483,086 calls, longest turn 1.27 s | 0.16 s CPU, 3,575 calls, the same as before the status |

The Library's reader, old against new, on made-up state folders (6 items a
review, one Linux machine, December 2026). "Calls" are synchronous file system
calls for one list with nothing changed, every page under one site; with no
page vouched for, the new reader's are 1,382, 5,042 and 5,312.

| Reviews | Old | New |
| --- | --- | --- |
| 100 | 862 | 606 |
| 1,000 | 5,902 | 1,866 |
| 7,300 | 42,262 | 2,120 |
| 7,300, after one new site | 115,262 | 2,139 |

**The Library page is sent only what changed** (`src/server/library/list-answers.ts`,
`src/browser/library-page/held-list.ts`). It names the list it holds with a
stamp. Measured on a generated list of 7,300 reviews in 640 sessions, one Linux
machine, December 2026:

| The answer | Bytes |
| --- | --- |
| The whole list (a first ask, or a stamp the server cannot answer) | 4.5 MB, longest turn about 2 ms |
| Nothing changed | 224 |
| One agent's time moved | 476 |
| One row changed | 977 |

The page reads again only the sessions whose object is new and keeps the cards
of the others (`size.test.ts`), unless a live agent came or went. The server
still builds the list at each ask, as above; only the sending changed.

## The monitor's poll

Each agent leaves one `lahe monitor` running, so its quiet poll costs work for
its own session's reviews. It remembers each review's owner between polls
(`src/server/store/review-owners.ts`) and never works out a page address, which reads
the whole sites registry. `test/unit/monitor_cost.test.js` counts the files.

One quiet poll of a session with 2 reviews, on a state folder of about 7,200:

| | Before | After |
| --- | --- | --- |
| Files read | 7,224 | 19 |
| Files stat'ed | 21,658 | about 330 |
| CPU | about 460 ms | 20 to 30 ms |

A monitor's first poll still reads every review once.

With eight reviews in the session a quiet poll reads 32 files, and the number is the
same among 500 reviews and among 5,000 (`test/unit/cli/watch/cost.test.ts`).

`lahe status` and `lahe session list`, on made-up folders of 500 and 5,000
reviews with eight in the session (`test/unit/cli/status/cost.test.ts`).

| Command | What it reads |
| --- | --- |
| A session's drain | each `meta.json` once, and only the session's own logs |
| `session list` | each `meta.json` once and each `review.json`; a log only when it is newer than its `review.json`. It folded every log of every review before |

## Open items

Still over budget at this size, each a row on the [board](../BULLETIN.md):

- **One slow review or reply fold in the helper.** A slice stops at its budget
  but cannot split one review: the slowest of 5,047 takes about 80 ms to read.
  Folding one review's replies, when its handled check re-renders a Markdown
  page, took about 0.4 s with pandoc inside it. pandoc now runs beside the
  helper; the rest of that fold has not been measured again.

- **A plain `lahe status`** asks the helper about every review, 8 at a time. One
  after another it took 5 to 8 minutes on 7,300, nearly all of it waiting. One
  request for all of them would shorten it further.
- **Writes that grow with the machine.** `service.json` is written whole for
  each new review, and at most once a second for new or removed addresses
  (it was once for each), and `sites.json` for each new site, which also
  rebuilds the site index.
- **`lahe add` with no server holding the review** read every `meta.json` to
  load them all, and `add` reads them all again to match a path. It now loads
  only the review it reuses (250 reviews: 250 reads to 1). The path match
  still reads them all, once. `lahe review` asked three questions of all of
  them and read them three times (5,000 reviews: 15,019 reads to 5,027).
- **Stamping a review** wrote its `meta.json` once for the stamp and once for
  each old page-server address. It is one write now.
- **Window heartbeats** are no longer in this list: every beat of every page
  wrote every holder (250 pages: 250 writes, 21 million characters, every 10
  seconds). Beats now wait up to 5 seconds for each other: one write of 84,000.
- **Turns that still grow.** `sites.load` reads the registry in one turn at a
  start. A page load and `records.read` still loop over every review in memory.
  Describing a review of the legacy session looks at every legacy review.
- **Loading the helper's modules** is one turn of about 0.26 s at a start.
- **A recorded folder that becomes a symlink** can take ten minutes to be
  noticed; until then its page may load without its review.

- **A commit** is still over 50 ms, though it no longer draws a Done card. What
  is left is replay and the reading of the page's blocks (`owed-scan.ts`).
  The rail's share is small now: a card
  whose record did not change is compared and not written.
- **A follow-up** is over 50 ms: mostly finding the passage again.
- **The load** runs in pieces (`boot/loading.ts`; "Loading in pieces" in
  [browser-review-layer.md](code/browser-review-layer.md)). What is left over
  50 ms is its first task, with the page's own first layout, and on a slow
  machine the first pass and the one refresh of all tabs that ends the load. On
  a slow machine the last Done card also comes later than it did in one task,
  because the browser paints between the pieces.
- **The first pass after a load or a replaced page** reads the whole page once.
  In a load that reading is a piece of its own.
- **A page that changes thousands of places in one task** pays about 2 µs a
  change to keep the reading right, whether or not a pass follows.

## History

Where the rules came from, for the reasoning behind them:

- [The memory audit](../features/20260916.05_memory_audit/MEMORY_AUDIT_20260916.md):
  what each keystroke writes to storage and posts to the helper, and the
  outbox that grew one entry per key ([OUTBOX_COALESCING.md](OUTBOX_COALESCING.md)).
- [The live chart observer](../features/20261107.02_observer_perf/01_spec_observer_perf.md):
  a chart redrawing on hover ran a replay pass per frame.
- The rail repaint: every keystroke in an edit refreshed every card, and every
  card refresh rewrote every Send button, so typing on a review with 67 cards
  lagged seconds behind. Fixed with rules 1, 3, 4 and 6, and found how far it
  reached with the large-review spec.
