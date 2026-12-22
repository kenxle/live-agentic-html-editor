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
are answered in between. The menu bar's summary (`src/service/summary.js`) is
the model: `warm()` looks at every review once from helper start, about 30 ms
at a time, and each `read()` finishes what is left under the same budget.


1. **Work on a hot path is proportional to what changed, never to the size of
   the review or the page.** A keystroke changes one record, so it repaints
   one card and reads one block. It never refreshes a whole tab, re-reads every
   record, or reads the text of the whole page.
2. **Know which paths are hot.** These run constantly:
   - every keystroke in an edit or a comment box (`editing` and `comments`
     emit `typed`; `index.js`, `tab_active.js`, `tab_edits.js` and
     `tab_done.js` listen);
   - every page change the observer sees (`replay.noteMutations`);
   - every poll tick (`sync.js`);
   - mouse movement and hover.
3. **A loop over cards does not call something that loops over cards.** That is
   work in the square of the review's size. The rail draws its tab counts and
   its Hold chrome (every Send button) once per refresh, through
   `rail.batchCards`; a refresh that touches every card runs inside it.
4. **Do not write the DOM when nothing changed.** A write the browser has to
   restyle costs the same whether or not the value moved. Compare first
   (`setTextIfChanged`, `paintSendButton`).
5. **Resolves against one page share one reading of it.** Finding a record's
   place reads the text of every element. Several resolves in a row (a replay
   pass, a highlight repaint) run inside `anchor.withPageReading`. The engine
   notices a change to the page itself and starts the reading again, so a
   caller never has to say the page moved.
6. **The reviewer's own typing is not a page change replay must answer at
   once.** Their block is protected while they type, so a change inside it
   waits for the quiet pass, the same as a chart redrawing
   (`replay.isInertMutation`).
7. **Build expensive helpers once.** An `Intl.DateTimeFormat`, a compiled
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
  highlight registry each. A new hot path gets a case here.
- **Painting one mark touches one range.** Rebuilding a whole highlight name for
  each paint made the work grow with the square of the marks.
- **Count work, not just milliseconds.** A count does not flake on a busy
  machine, and it names what grew. Timing checks stay as a backstop for work
  nobody thought to count.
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
| Loading the review | four tasks of 1.4 to 2.5 s | one of about 0.7 s |

In the helper, on a copy of Ken's state folder (5,047 reviews, 624 sessions):

| Path | Before | After |
| --- | --- | --- |
| The menu bar's first summary after a restart | one task of 11 to 18 s, about 30 s in the live helper with its reply folds | `warm()` in slices over about 10 s; the longest stall about 100 ms; a read during it about 35 ms |
| `review.read`, on every page's poll: the alias map over every site | about 46 ms a call, most of the helper's time live (8.4 s of a 10 s profile) | about 0.5 ms; no file system call once built |
| The Library's session sweep, every 15 s | about 85 ms reading 624 session files, about 0.6 s more for every review's meta.json while a Library session is open | reads only files that moved |

## The monitor's poll

Each agent leaves one `lahe monitor` running, so its quiet poll costs work for
its own session's reviews. It remembers each review's owner between polls
(`src/service/review_owners.js`) and never works out a page address, which reads
the whole sites registry. `test/unit/monitor_cost.test.js` counts the files.

One quiet poll of a session with 2 reviews, on a state folder of about 7,200:

| | Before | After |
| --- | --- | --- |
| Files read | 7,224 | 19 |
| Files stat'ed | 21,658 | about 330 |
| CPU | about 460 ms | 20 to 30 ms |

A monitor's first poll still reads every review once.

## Open items

Still over budget at this size, each a row on the [board](../BULLETIN.md):

- **One slow review or reply fold in the helper.** A slice stops at its budget
  but cannot split one review: the slowest of 5,047 takes about 80 ms to read.
  Folding one review's replies, when its handled check re-renders a Markdown
  page, took about 0.4 s with pandoc inside it. pandoc now runs beside the
  helper; the rest of that fold has not been measured again.

- **A commit repaints every Done card** (about 0.2 s with 320 done). The Done
  tab's refresh repaints each card it holds; it could skip a card whose record
  has not changed since it was drawn.
- **The load** (about 0.7 s): the boot draws every card and finds every open
  record once.
- **The quiet replay pass after typing** (about 60 ms with 42 open records):
  each resolve still walks the page's elements once, with a memo lookup per
  element.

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
