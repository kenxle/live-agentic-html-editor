---
read-when: Reviewing or merging slice B5c, a replay pass that costs what changed.
---

# B5c: a pass that costs what changed

## Design

**What is kept.** While replay runs on a page it keeps one reading of it, and one observer on the replay root. The reading is a set of facts for each element (its words, children, names, signature and so on). It also holds the places found for each saved text. Replay itself keeps, for each record, the last place and the last comparison. Replay starts the keeping at its first pass and stops it at teardown, or when a pass names another root. Code that opens a page reading for the same root joins the kept one. With no kept reading, everything works as before: a reading lives for one call or one session.

**How a change arrives.** The observer hands over changes after each task, and every question asks it for the ones still waiting first. So a pass inside the task that changed the page sees that change. Lahe's own writes and the reviewer's typing are changes like any other. A change drops the facts it can touch at once, climbing from the changed place to the top. It reads nothing. The next question reads what is missing.

**A fact is only kept for an element inside the root.** An element that leaves loses its facts, with everything in it. An element outside the root is read fresh each time, because no observer sees it change. Facts hang on the element itself (a `WeakMap`), so a page that is gone takes them along.

### Each fact and what makes it stale

| Fact | Made from | Stale when |
| --- | --- | --- |
| skipped, drawing | the tag, `data-lahe` | `data-lahe` changes on the element |
| children, unskipped children, places among siblings | the child list, the children's skipped | the child list changes, or `data-lahe` on a child |
| parts (loose text and block children, in order) | child nodes, text, skipped of what is inside | text or children change in the loose text, or `data-lahe` there |
| words, and where each part starts in them | the parts, the words of block children | anything above, here or below, unless it is inside a skipped element |
| joined line of the siblings | the children's words | the same |
| heading facts | `textContent` of headings, words, siblings | any text or child list below, also inside a skipped element |
| signature | `src alt srcset aria-label id href value`; for an svg everything in it but Lahe's attributes | one of those attributes, or for an svg any change in it |
| names (stamp, author's region, choice group) and the elements below that have one | `data-lahe-id`, `data-review-region`, `data-choice` with `class` | one of those attributes; `class` when `data-choice` is there; an element comes or goes, or its `data-lahe` changes |
| list of all elements, by tag, rings | children, skipped | an element comes or goes, or `data-lahe` changes |
| text and markup, as replay compares them | everything in the element | any change in it at all |
| looks, for guesses | `class id data-review-region`, structure, text | any of these |
| **places found for a saved text** | the words of every element | see below |

An attribute in no row (a `style`, `aria-expanded`) makes nothing stale but the markup of the elements around it.

### Why a found place still stands

The search gives the innermost elements whose words hold the saved text. An element's words hold the words of its block children unchanged, and the loose text it sits in holds the words of an inline child. So a text that is in a child is in the parent, and the search can look in the parent's text to see which child to enter.

A found list is kept after a change only when both hold:

1. **No found element was touched.** None had a change inside it, left, moved, or came under a skipped element. A touched element drops its lists.
2. **The saved text is not in any changed stretch.** A stretch is what came or changed in the page's words, with a margin on each side longer than the saved text. The margin catches a text that runs over the edge, and the closing of a gap when a block goes.

Then nothing new can be found: a new place needs the text to be in changed words, or a place inside it to be gone, and both are ruled out. So a second copy is seen (2), and one that is taken away is seen (1). What follows from the list (which rival the context picks, the climb to the saved tag, the stamp) is worked out again after every change that can matter, from kept facts.

Unicode can break "a child's words are in its parent's": an accent at the start of an inline element joins the letter before it. Such loose text is noticed when it is read, and then no found list outlives a change.

### What replay keeps

- **A place** stands while the record is the same (compared as written out) and nothing a place depends on changed.
- **A comparison** stands while the record, the element's text and its markup are the same. A comparison that looks at the blocks after the element stands only while nothing at all changed.
- **An edit with new blocks** is skipped only when nothing at all changed: not the page, not any record, no open edit.
- What a record tells the rail runs every time, from what is kept. It asks the card first and writes only a difference, as before.

**Growth.** Found lists nobody asked for in the last few changes are dropped. Changes are folded into the set of touched elements, and past a limit all found lists go instead, which costs one search for each record and no reading.

## What a person will notice

- A large page with a long review no longer stalls when it changes, or when nothing did. Opening a comment is quicker.
- Nothing else is meant to differ. No sentence, mark, place or card changes.

## What was built

| Module | Job |
| --- | --- |
| `anchoring/kept-reading.ts` | the reading that lives between passes, and its one observer |
| `anchoring/page-change.ts` | which attribute is used for what |
| `anchoring/page-renewal.ts` | what each change makes stale |
| `anchoring/page-facts.ts` | what is kept for an element, for elements on the page only |
| `anchoring/page-words.ts` | words from parts, and the search that goes where the text is |
| `anchoring/found-places.ts` | which found lists stand after a change |
| `anchoring/page-names.ts` | stamps, author's regions and choice groups |
| `anchoring/signature-search.ts` | the same search for pictures and drawings, over their signatures joined |
| `review/record-memory.ts`, `review/comparison-memory.ts` | what replay worked out for each record |

Taken out: the walk over every element for each saved text, the second observer in `page-changes.ts` (it listens to the kept reading; its own stays only for a page with no window of its own), and the search for decision marks on a page that has none.

## Choices, and why

| Choice | Why |
| --- | --- |
| The kept reading belongs to replay: it starts at a pass and stops at teardown, or when replay turns to another root | The layer's one object with that life. A caller that opens a reading by itself (a test, a page with no replay) still gets one that ends with the call |
| A record is compared as `JSON.stringify` writes it | The store hands out shallow copies. A field changed in place inside one would pass a cheaper check |
| Rivals, the climb and the stamp are worked out again after each change that can matter | They depend on far-away siblings. From kept facts it costs microseconds, so there was no reason to prove more |
| An edit that added blocks is worked out again after any change on the page | It reads leaves after its anchor, and other records can own its blocks. It reads a few blocks each |
| One accent that joins the letter before it, at the start of an inline element, ends the keeping of found places on that page | The proof needs a child's words to be in its parent's. Every record is then searched after a change, with the new quick search |
| More than 1,000 changed containers between two questions drop all found places | Following them costs more than searching. Nothing finished is thrown away: the reading stays |
| The pass still asks each card for its badges | A card can lose one when it is closed. It is a map lookup on the rail, not a page read |
| `openEditTest` takes anything with a `parentNode`, and the test's fake page can deliver changes after a task | Types and test support only |

**One old test changed, and one support file with it.** "An attribute change gives no renewed reading" in `page-reading.test.ts` said what this slice removes. It now says that an attribute nothing uses gives the same reading, and one a guess uses gives a new one that has to read nothing. The random comparison beside it also changes attributes, takes blocks away and brings them back changed, and asks every element where the built search does not. The bound of "fifty edits" in `large_review.spec.js` went down, from two reads of each text to one.

## Findings

- **After a client-side move that swaps the body, replay stays on the old one.** `index.js` hands `doc.body` over once, at boot, and its own observer watches the same node. This was so before. The new code does not keep a reading of such a page. Handing over `doc` instead would be one line, but it changes what a person sees, so I left it.
- **Two changes to one container before anybody asked** made the whole container count as changed, in my first version. A test of my own that did not fail with its rule left out showed it. Fixed.
- **A commit at teardown runs one more pass**, after the layer let go of the page. It now lets go again. Before, a lost comment in that pass left an observer behind.
- **One browser test fails on the starting commit too:** "keys typed into each of the rail's four fields never reach the deck" in `reveal_deck.spec.js`. The reply it folds in is not accepted. It failed 3 of 3 times on `21127e17` in a clone, and each time here. I did not look for the cause.
- **The first comment after a load** reads the text of each heading once (559 on the large page), for the label's number. The ones after it do not.

## Counts

`large-review.html` (10,080 elements), 300 open records, the real boot, in Chromium. "Old" is the bundle of `21127e17`. A page call is one read of an attribute, a child list, a text or a markup inside the document. A page search is one look through a text of 20,000 characters or more. The new numbers are held by cases in `large_review.spec.js`, and all five new cases fail on the old bundle.

| Case | Old | New |
| --- | --- | --- |
| Nothing changed | 57,368 page calls, 600 page searches | 0, 0, and no rail write |
| 560 sections got a class or a style | fails the same case; not counted further | 0, 0, and no rail write |
| One paragraph without a record changed | 600 page searches | 0 page searches, at most 8 elements read |
| One record's own paragraph written anew | 600 page searches | at most 4, which is one text looked for; at most 16 elements read |
| A second new comment, by the real gesture | 9,932 elements read | at most 16 elements read, at most 4 page searches |
| 50 edits put back on a rebuilt page of 16,247 texts | 17,543 text reads (`B5b.md`) | 16,789 |

The unit tests count at two sizes, 20 and 200 sections, against the same limits: asking for every record again reads nothing, one changed block costs at most 12 page calls, one written anew at most 24, a new reference at most 60.

## Times

Headless Chromium 151, a Linux machine with 4 virtual CPUs. 21 passes each after 3 that do not count, old and new in turns, nothing else running. In ms.

**Normal speed**

| Case | Old: median, fastest, slowest | 50 ms or more | New: median, fastest, slowest | 50 ms or more |
| --- | --- | --- | --- | --- |
| 40 comments, unchanged | 59.7, 38.8, 76.2 | 14 of 21 | 0.6, 0.3, 1.1 | 0 |
| 300 comments, unchanged | 82.3, 66.7, 125.0 | 21 of 21 | 2.6, 1.5, 3.8 | 0 |
| 50 edits in place, 250 comments, unchanged | 77.4, 68.0, 117.3 | 21 of 21 | 2.6, 1.8, 3.8 | 0 |
| the same, one paragraph changed before each pass | 68.7, 62.4, 98.8 | 21 of 21 | 6.7, 4.9, 10.7 | 0 |
| `mint` | 35.2, 32.2, 41.8 | 0 of 21 | 1.0, 0.7, 1.5 | 0 |

**Processor slowed four times**

| Case | Old: median, fastest, slowest | 50 ms or more | New: median, fastest, slowest | 50 ms or more |
| --- | --- | --- | --- | --- |
| 40 comments, unchanged | 188.8, 165.2, 273.5 | 21 of 21 | 2.5, 1.6, 3.9 | 0 |
| 300 comments, unchanged | 315.4, 305.9, 343.6 | 21 of 21 | 7.8, 6.4, 15.3 | 0 |
| 50 edits in place, 250 comments, unchanged | 305.1, 289.0, 321.9 | 21 of 21 | 8.5, 2.0, 10.4 | 0 |
| the same, one paragraph changed before each pass | 310.8, 293.6, 337.5 | 21 of 21 | 26.0, 22.8, 41.3 | 0 |
| `mint` | 186.6, 167.0, 263.5 | 21 of 21 | 4.5, 1.1, 16.4 | 0 |

The records here were not made by hand as in `B5b-check.md`. One real comment was copied, each copy with a reference minted from its own paragraph; the edits were built the same way and put back by the first pass after a reload. There is one more comment than the row says.

**A page that changes all the time.** One task that makes the changes, with and without a pass after it, in ms (old, new):

| Changes in one task | Without a pass | With a pass |
| --- | --- | --- |
| 1,000 classes | 0.6, 2.1 | 16.8, 3.3 |
| 500 texts | 1.2, 2.4 | 18.3, 8.9 |
| 200 rows added and 200 taken away | 1.7, 2.5 | 17.2, 6.9 |

**This is one place where the new code costs more:** noting a change takes one to three microseconds more than before, whether or not a pass follows. Class changes alone start no pass, so a page that only does that pays it for nothing.

**Memory**, after forced collection: at the start, after 25 and after 50 replaced pages with a pass each. Old 4.4, 4.2, 4.2 MB. New 7.9, 6.2, 6.4 MB. The number of page nodes held was the same each time (26,641). So the kept reading costs 2 to 4 MB on this page and does not grow.

## Line counts

"Before" is `21127e17`.

| File | Before | After |
| --- | --- | --- |
| `anchoring/candidates.ts` | 109 | 77 |
| `anchoring/found-places.ts` | new | 155 |
| `anchoring/kept-reading.ts` | new | 162 |
| `anchoring/page-change.ts` | new | 50 |
| `anchoring/page-facts.ts` | new | 111 |
| `anchoring/page-headings.ts` | 89 | 86 |
| `anchoring/page-names.ts` | new | 97 |
| `anchoring/page-reading.ts` | 367 | 278 |
| `anchoring/page-renewal.ts` | new | 237 |
| `anchoring/page-words.ts` | new | 158 |
| `anchoring/reading-session.ts` | 85 | 42 |
| `anchoring/signature-search.ts` | new | 76 |
| `anchoring/signature.ts` | 47 | 48 |
| `protection/protect.ts` | 360 | 361 |
| `review/apply-record.ts` | 133 | 123 |
| `review/apply-run.ts` | 145 | 186 |
| `review/choice-paint.ts` | 53 | 110 |
| `review/comparison-memory.ts` | new | 42 |
| `review/page-changes.ts` | 35 | 55 |
| `review/record-memory.ts` | new | 60 |
| `review/record-place.ts` | 104 | 126 |
| `review/replay-context.ts` | 249 | 262 |
| `review/replay.ts` | 293 | 320 |
| **all changed files in `src/`** | **2069** | **3222** |
| `test/browser/large_review.spec.js` | 741 | 938 |
| `test: anchoring/kept-reading.test.ts` | new | 226 |
| `test: anchoring/page-reading.test.ts` | 203 | 209 |
| `test: anchoring/page-renewal.test.ts` | new | 175 |
| `test: review/record-memory.test.ts` | new | 61 |
| `test: support/fake-page.ts` | 337 | 348 |
| `test: support/reading-comparison.ts` | 137 | 208 |
| `test/unit/replay_kept_reading.test.js` | new | 88 |
| **all changed files in `test/`** | **1418** | **2253** |

## Follow-ups

- `index.js`: hand replay `doc` and not `doc.body`, and observe the document, so a swapped body is followed (first finding).
- Noting a change could wait until somebody asks, if a page is ever found that changes thousands of classes a second.
- An edit that added blocks could stand until a leaf near it changes, if a review ever holds hundreds.
- A lost comment is guessed again after any change of text, and each guess looks at every element, as before.

## To delete at cleanup

- `test-results/`: Playwright output.
- Nothing else in the repo. The comparison, the measuring scripts and the copies with a rule left out are in the session's scratch folder, outside it.

## Proof

The code did not change after `b3aa2997`; only docs did. Everything below ran on that code, except where it says otherwise. The bundle of the browser runs is byte for byte the one that was compared and timed.

| Check | Result |
| --- | --- |
| `gate:unit` before any change | lint passed; 5,030 tests: 4,986 passed, 2 failed, 36 skipped, 6 to do. `lint` and `test:unit` ran side by side |
| `gate:unit` on the final code | lint passed; 5,090 tests: 5,046 passed, the same 2 failed, 36 skipped, 6 to do; 208 s; no helper left running |
| The two failures | files with no permissions, which root can read: `heal.test.ts` ("a page that cannot be read once stable") and `sites_styles.test.js` ("an error while answering a style") |
| The specs of `B5-spec.md` section 8 (B5b and B5a lists) and the ones the brief adds, plus `best_guess_speed`, Chromium, eight commands of up to ten files, three workers | 457 passed, 1 failed, 2 skipped |
| The failure | in `reveal_deck`; it fails on the starting commit too (Findings) |
| The two skipped | the persisted restore in `bfcache_restore`, which this Chromium refuses, and the screenshots of `choice_style` |
| `large_review` and `typing_cost`, part of the above | 21 passed, 0 failed |
| `lahe.js serve` processes before and after | 0, 0 |

**The old bundle against the new**, outside the repo, in Chromium. Each run drives two pages with the same random steps and a stand-in rail. After each step it compares: every record's place and reason, with its stamp and without; two new references with label and subject; the best guesses; the page; the records; the cards, marks and conflicts; the pass's results; every replay counter. A pass runs in the task that changed the page in most steps, and 3 steps in 10 end the task first.

| Page | Runs | States compared | Differences |
| --- | --- | --- | --- |
| small, about 13 sections of mixed blocks, up to 60 records | 170 | 34,000 | 0 |
| the large fixture's 560 sections with 3 mixed ones, 30 to 60 records | 30 | 6,000 | 0 |

Half the runs work from the document and replace the body element, half from `body`. On the large page, guesses are compared for the first four records and the page by a hash.

**With a rule left out**, 16 small runs each, up to 60 steps:

| Rule | Runs that differ |
| --- | --- |
| a second copy | all 16 |
| a changed stamp | all 16 |
| the edge of a changed stretch | 1 |

The edge is rare in a page of real blocks. The unit comparison below hits it 244 times in 300 seeds, and two unit tests hold it alone.

**A renewed reading against a fresh one**, in Node, on random pages of the test's fake page: about 7.7 million answers in the last 900 seeds of 25 rounds, 0 different. The fresh side asks every element for a saved text; it does not use the new search. The same with the margin cut to its least, the saved text and two characters: 2.5 million, 0 different.

**Each rule taken out, one at a time** (36 of them, in copies outside the repo): a unit test fails for each, but for one: a margin two characters shorter than the text, which only the random comparison sees (46 differences in 300 seeds). For one other, the observer's waiting changes not taken, the test file dies while it prints the difference, so it names no test.

**Seen failing first.** The five new browser cases fail on the old bundle, and the teardown case failed before its fix. The unit tests of the kept facts were written after the code, not before it, and proved by taking each rule out. The brief asked for the test first; for those I did not do it.

**Not run:** Firefox and WebKit, the rest of the browser suite, `check:layer`, `check:menubar`, anything on a Mac, and nobody used a page by hand. The committed `dist/` is the old one, as builders do not commit it, so `check:layer` fails on this branch until it is rebuilt.

**Less sure of:** a page whose own scripts change it during a pass through custom elements. Each question asks the observer first, so it should be seen, but no test here has one.
