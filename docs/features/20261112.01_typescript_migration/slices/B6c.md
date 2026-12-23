---
read-when: Reviewing or merging slice B6c (the cards and the frame of the rail) of the TypeScript migration, or starting B8b, B9c or B12.
---

# B6c: the cards and the frame of the rail

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then, and the new browser cases fail against the committed bundle.
- **`rail-types.ts` changed in one place.** A listener of `onCardCollapse` gets a third argument, `more`: true while more cards of the same fold are coming. A listener that takes two arguments still works.
- **D2 waits for the owner's answer.** It is the last code commit, `ec18ff59`, alone, with its pictures. To leave it out, revert that commit. Then also take out the words "not that a program is down" in `docs/ongoing/code/browser-review-layer-rail.md` (under `status-words.ts`), which went in one commit earlier.

| | The owner's words today | Proposed |
| --- | --- | --- |
| The dot | The Lahe program is down, so the page may stop working. Please ask an agent to restart Lahe. | Lahe isn't answering. Your work is kept in this browser and will send when it's back. |
| The message it copies | The Lahe helper on my computer is down, so my review page cannot save my comments. Please restart it by running: lahe serve | Lahe isn't answering my review page, so it cannot save my comments. Please check it with: lahe status. If it is not running, start it with: lahe serve |

## Outcome

The rail is TypeScript. `src/layer/overlay.js` went from 4,682 lines to a forwarder of 26, and `src/layer/rail_parts.js` is a stub that nothing reads. `LAHE.overlay` keeps its name. A card is drawn from a flat list of values and written only where they differ. The order is a sorted list, and the counts are running totals.

## What a person or an agent will notice

- **A window that lost the review, or has an older helper, says so on the dot** (D1). It said that Lahe was down.
- **Three quiet minutes before the rail calls an agent gone** (D4). Until then: "agent last heard from 1m ago". When an agent really stops, the alarm comes up to three minutes after its last sign.
- **The hover text claims less** (D8). Before the first answer and during a reload it no longer says that the helper is not answering, and it names the log on disk only while the work is stored.
- **A page drawn plain says why.** Slow: "This page is in a plain style because the computer was busy. Lahe will draw it again by itself." Failed: "Pandoc could not draw this page, so some blocks show as plain text." No pandoc: today's sentence.
- **The dot when nothing answers** (D2, waiting for the owner).
- A long passage in a tab that was drawn while hidden can be opened with the keyboard as soon as the tab shows (D15).
- The pill's count of open cards is right after a status changes. The old one could be one behind.

| | Before | After |
| --- | --- | --- |
| D1, light | ![before](../shots/b6c-d1-before-light.png) | ![after](../shots/b6c-d1-after-light.png) |
| D1, dark | ![before](../shots/b6c-d1-before-dark.png) | ![after](../shots/b6c-d1-after-dark.png) |
| D4, light | ![before](../shots/b6c-d4-before-light.png) | ![after](../shots/b6c-d4-after-light.png) |
| D4, dark | ![before](../shots/b6c-d4-before-dark.png) | ![after](../shots/b6c-d4-after-dark.png) |
| D8, before the first answer, light | ![before](../shots/b6c-d8-before-light.png) | ![after](../shots/b6c-d8-after-light.png) |
| D8, before the first answer, dark | ![before](../shots/b6c-d8-before-dark.png) | ![after](../shots/b6c-d8-after-dark.png) |
| D8, reloading, light | ![before](../shots/b6c-d8-reloading-before-light.png) | ![after](../shots/b6c-d8-reloading-after-light.png) |
| D8, reloading, dark | ![before](../shots/b6c-d8-reloading-before-dark.png) | ![after](../shots/b6c-d8-reloading-after-dark.png) |
| Plain, slow, light | ![before](../shots/b6c-plain-slow-before-light.png) | ![after](../shots/b6c-plain-slow-after-light.png) |
| Plain, slow, dark | ![before](../shots/b6c-plain-slow-before-dark.png) | ![after](../shots/b6c-plain-slow-after-dark.png) |
| Plain, failed, light | ![before](../shots/b6c-plain-failed-before-light.png) | ![after](../shots/b6c-plain-failed-after-light.png) |
| Plain, failed, dark | ![before](../shots/b6c-plain-failed-before-dark.png) | ![after](../shots/b6c-plain-failed-after-dark.png) |
| D2, light | ![before](../shots/b6c-d2-before-light.png) | ![after](../shots/b6c-d2-after-light.png) |
| D2, dark | ![before](../shots/b6c-d2-before-dark.png) | ![after](../shots/b6c-d2-after-dark.png) |

## The brief's own list

1. **D18 first.** The case holds a press on a card while others move. The old rail passes it too, in Chromium and WebKit (20 of 20 each): main already had the rule, so it was carried over and not invented. With the rule taken out of the bundle the case fails 4 of 4.
2. **D2** is last and alone.
3. **The two plain sentences** are one commit, before D2.
4. **Hold's count** moves when a card goes, with a unit case.
5. **The queue is read once per refresh** while Hold is on, counted in `large_review`.
6. **Collapse all** reads the records once (`tab_done.js`).
7. **`rail_parts.js`** has no reader left. The notes in the manifest are corrected; `zoom.js` never read it.
8. **`PERFORMANCE.md`** has the rail's rules, cases and counts.

## Departures from the spec

| Departure | Why |
| --- | --- |
| Eighteen more files than the spec names: `card-facts`, `card-attach`, `card-click`, `press-watch`, `listener-list`, `render-note`, `rail-options`, `rail-pieces`, `rail-refresh`, `rail-refusal`, `rail-draw`, `rail-focus`, `rail-search`, `rail-size`, `rail-status`, `rail-messages`, `rail-view`, `style-report` | `rail.ts`, `rail-report.ts` and `card-list.ts` would have passed 400 lines |
| `src/layer/tab_done.js` changed, which the spec does not list | Item 6 of the brief: it read every record once for each folded card. It now waits for the last one, which is what `more` is for |
| A refusal or a standing failure changes the dot only while the status is "kept locally" | The module design has one `standing` for both |
| A wait of ten minutes or more with a recent sign is still loud, as "nothing back yet" | R74 and R48 over R118's "not loud" |
| When several connection failures stand, the one that began last is named. The same one again is not newer | R114 says "the newest" |
| Under D2 the tip also says that a click copies a message | R115 gives the sentence alone, but the dot does copy |
| D18 covers presses on a card, not on any place of the rail | Main's rule. A press in the footer holds nothing back |
| Passages are also measured again after a width change, a window resize, a tab change, and a filter or search | Without it "show all" was missing where the old rail had it. The comparison found this |
| Cards that follow the agent are every ready or held card and those that wait on an answer | A card held by the page check waits too. Found by the comparison |
| Small changes to interfaces: `CardListHost.folded`; `CardNode` has `isCloseable`, `closeMenu` and `quote`; `PaneOrder` has no `first`; the banner's `draw` takes the copied state; `buildFrame` takes one object | Each has one caller |
| `rail_card_node` and `rail_card_list` are JavaScript, with a fake page in `test/helpers/fake_rail_page.js` | A fake page cannot be typed without a cast |
| The empty pane's words, and its `data-lahe-empty`, are first drawn when the tab has no card | Finding out whether the page is empty reads the page, and nobody sees the words behind cards |
| The run of section 9 for the cards alone was made with the whole rail, not before step 4 | The card list has no way to run without the rail around it |
| `markdown_pandoc`, `rail_second_window`, `rail_agent_liveness` and `quote_expand` each have a case that section 8 does not list | Each holds a sentence or a difference of this slice |
| `BRAND.md` and `OUTBOX_COALESCING.md` changed too | They named `overlay.js` |

## What B8b, B9c and B12 can rely on

- **B8b.** Import the rail from `rail.ts` and its types from `rail-types.ts`. Naming a card that did not change costs a comparison and writes nothing, so a tab may name all its cards inside `batchCards`. `onCardCollapse(id, folded, more)`: do the work when `more` is false. A nested object of a record must not be changed in place, or the card is not drawn.
- **B9c.** `setStatusLine`, `setAgentLiveness`, `setLimitNote`, `showRefusal` and `failures` behave as before. The rail reads the agent's answer from `unknown` once. A failure that stands is named on the dot until it is cleared, so sync must clear it as it does today.
- **B12.** Two things leave together: `src/layer/rail_parts.js`, and the forwarder `overlay.js` once its last caller is TypeScript. The rail object carries the card list's and the view's inner functions at run time; the type hides them.

## Proof

One Linux machine, 4 cores, Node 24.24.0. The unit gate's two halves, lint and the tests, ran side by side.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`dd290ed3`) | lint passed; 5,405 tests: 5,361 passed, 2 failed, 36 skipped, 6 todo; about 4 minutes |
| `npm run gate:unit` on the final code (`ec18ff59`) | lint passed; 5,460 tests: 5,422 passed, 2 failed (the same two), 36 skipped, 0 todo; 227 s |
| Chromium, every spec of section 8 (77 files), two commands at once | 463 passed, 1 failed, 5 skipped; 346 s |
| WebKit: `rail_focus`, `rail_chips`, `rail_menu`, `card_collapse`, `inline_reword` | 40 passed, 0 failed; 27 s |
| `lahe.js serve` processes, before and after | 0 and 0 |

**The two unit failures** are the baseline's: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence". The six todo tests were R113 to R118. They run now.

**The browser failure** is `reveal_deck.spec.js` 967, "one reworded paragraph is marked". The page reloads itself while the test is reading `window.__lahe.handle`, and the test's reading throws. It is not this slice's: 24 runs at eight at a time fail once on the branch's start and once on the final code, with the same words. Six runs at two at a time pass on both. It is written down here and not changed.

### Counts of work, on `large-review.html` with 362 records

Single runs in Chromium. "Reads" and "writes" are of the page's nodes.

| Operation | Old | New |
| --- | --- | --- |
| One unchanged card named again | 1,836 reads, 28 writes | 24 reads, 0 writes |
| Every card named again, nothing changed | 56,294 reads, 11,388 writes, 66 ms | 24 reads, 0 writes, 4 ms |
| The answer about the agent changes | 735 writes | 6 writes |
| Every card named again with Hold on, 41 queued | the queue read 85 times, 12,478 writes, 46 ms | once, 1,461 writes, 11 ms |
| Folding all of Done | 320 storage writes, 960 storage reads, 85 ms | 1 and 323, 14 ms |
| Opening all of Done | 640 storage writes, 250 ms | 2, 11 ms |
| Ten keys in a comment box | 37,360 reads, 1,020 writes | 930 reads, 61 writes |
| A comment made and sent | 31,531 reads, 6,092 writes, 142 ms | 11,029 reads, 787 writes, 109 ms |
| Closing and opening the rail | 242 writes | 242 writes |

A comment made and sent is still over 50 ms: what is left is outside the rail.

## The old rail against the new

The old side is the branch's start. The scripts are outside the repository: two pages, one bundle each, the same seed and a paused clock, random steps on the rail object, real clicks and keys. Run on the final code.

| Run | Steps | Differences | Page writes, old and new |
| --- | --- | --- | --- |
| 8 seeds of 1,000 steps on 60 cards | 8,008 | 0 | 712,210 and 89,824 |
| 4 seeds of 1,000 steps, no focus, press or typing | 4,004 | 0 | 559,645 and 47,652 |
| 300 steps on 400 cards | 301 | 0 | 131,342 and 23,662 |
| WebKit, 2 seeds of 500 steps on 60 cards | 1,002 | 0 | 66,388 and 11,474 |
| Pictures, 32 scenes light and dark, 1280 by 800, scale 2 | 64 | 0 pixels | |

**More writes.** 109 steps wrote more on the new rail, all from marking passages that came into sight or changed width.

**What it leaves out, and why.** The words of tips and hovers (D1, D2, D4, D8) and what the dot copies; a passage's button attributes, which are checked against their own rule instead (D15); the old pill's count where it was behind; made-up ids; the order after a card is placed while another waits (D9), where the new order is checked against a plain sort. Section 9's zoom scenes were not drawn: this slice does not touch the viewer.

**Found by it and fixed:** a refusal drew every waiting card; a card held by the page check never turned late; passages were not measured after a move, a filter, a draft or a width change; the pill lost its late and held facts; the send key's change did not reach the Hold button.

**Each can fail.** Equal cards in reverse order, a notice left out and a body replaced were each reported. One changed word made 52 of 64 pictures differ.

**D9** by hand: two cards moved while one has the focus. The old rail ends at `adcb`, the new one at `acdb`, which is the sorted order.

## Old test cases

58 cases left the old suites, and each outcome is asserted in a new one: `unanswered_prominence` 17, `hold_toggle` 9, `agent_liveness` 7, `active_filter` 6, `done_tab_replies` 4, `present_mode` 3, `rail_reload_state` 3, `card_collapse` 3, `rail_preferences` 2, `rail_width` 2, `sync_client` 1, `rebuild_not_the_agents_job` 1. (The commit message says fifty-six. 58 is right.) None was dropped. Six suites have no case left and hold only a header that says where the cases went.

Two edits the spec allows: `rail_status` 110 (D2), and `large_review`'s count of Send repaints, which now counts searches, with the limit from 12 to 0.

## Tests seen failing first

- On the old bundle: an unchanged refresh of every card (22,926 calls that write), a changed answer (1,920 calls that write on done cards), the queue with Hold on (45 looks for a limit of 2), the fold (about 320 storage writes), the Send search (4 for a limit of 0), D1, D4, D15, and both plain sentences.
- D2's three unit cases failed with the old words.
- The box of R27 through 200 mixed refreshes passes on the old rail too. It is there to keep it so.
- The module suites failed because the module did not exist.

## Line counts

| | Lines |
| --- | --- |
| `overlay.js` before and after | 4,682 and 26 |
| The 34 new modules | about 3,750. The longest: `card-list.ts` 393, `rail-report.ts` 364, `rail.ts` 348, `card-node.ts` 308 |

## Not verified

- Firefox, and WebKit beyond the five files and the comparison. The rest of the browser suite.
- `check:layer` and `check:menubar`, and nothing on a Mac. No one used a page by hand.
- The time of opening a box and of Send with 301 open comments, which `PERFORMANCE.md` still gives from before.
- A focus that moves from one place to another inside a card still places the cards that wait, as the old rail did. It was not looked at further.

## Follow-ups

- `reveal_deck.spec.js` 967 can read the page while it reloads. The read should wait for `__lahe.handle`.
- `vendor/heroicons/README.md` still says that the icons are in `overlay.js`. They moved in B6a.
- `card-list.ts` is close to 400 lines. What is added to it next should take something out.

## To delete at cleanup

- `src/layer/rail_parts.js`, with its line in the manifest.
- The six suites with no case left in `test/unit/`: `active_filter`, `present_mode`, `rail_preferences`, `rail_width`, `rail_reload_state`, `card_collapse` (`.test.js`).
- `test-results/`: Playwright output.
