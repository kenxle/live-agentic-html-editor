---
read-when: Reviewing or merging slice B8b (the cards of the Done tab) of the TypeScript migration, or starting B12.
---

# B8b: the cards of the Done tab

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then.
- **Ask the owner about D8's words.** They are commit `fb19ccd0`, the last code commit, alone. Without it the Done tab says today's words, and nothing else depends on it.
- **`main` has moved** by 70 commits since the branch was cut. Nothing was merged in here.
- **Read line by line:** `done.ts`, `done-cards.ts` (`handOver`, `putBack`, `drop`) and `arrivals.ts`. Part of what the spec put in `done.ts` is in `arrivals.ts`.
- **Decide two older faults that I left alone** (Findings 1 and 2).

## Outcome

The Done tab is eight modules under `src/browser/review-layer/rail/tabs/`, and `tab_done.js` is a forwarder. The bundle no longer registers `LAHE.doneWords`. Differences D3, D4, D5, D8, D10, D13, D17 and D18 are in. `overlay.js`, `index.js`, `rail-types.ts`, `message-box.ts` and B8a's rules are unchanged, but for the sentence of D8 in `reply-words.ts` and `continuing.ts`.

## What a person or an agent will notice

- **An answer no longer takes the box away from under the reviewer's hands (D3).** The words, the caret and the selection go to the follow-up box, and the next key goes on there. The same when the caret stands in the card's note and nothing was reworded.
- **With a full storage a follow-up keeps its words and can be sent (D5).** A chip says why.
- After a follow-up, "Add another message" is empty (D4). B7b had done this already; a browser case now holds it.
- A sent follow-up says "Follow-up saved. It is on its way to the agent.", or "It waits with your other held messages." (D8).
- The focus on "Show earlier messages" survives a new answer (D10).
- The two proofreading buttons lock and unlock with the window at once (D13).
- The line above a proofreading fix has the rail's line color (D18). It is hard to see.

| | Before | After |
| --- | --- | --- |
| D4, light | ![before](../shots/b8b-d4-before-light.png) | ![after](../shots/b8b-d4-after-light.png) |
| D4, dark | ![before](../shots/b8b-d4-before-dark.png) | ![after](../shots/b8b-d4-after-dark.png) |
| D5, light | ![before](../shots/b8b-d5-before-light.png) | ![after](../shots/b8b-d5-after-light.png) |
| D5, dark | ![before](../shots/b8b-d5-before-dark.png) | ![after](../shots/b8b-d5-after-dark.png) |
| D8, light | ![before](../shots/b8b-d8-before-light.png) | ![after](../shots/b8b-d8-after-light.png) |
| D8, dark | ![before](../shots/b8b-d8-before-dark.png) | ![after](../shots/b8b-d8-after-dark.png) |
| D8 with Hold on, light | ![before](../shots/b8b-d8-held-before-light.png) | ![after](../shots/b8b-d8-held-after-light.png) |
| D8 with Hold on, dark | ![before](../shots/b8b-d8-held-before-dark.png) | ![after](../shots/b8b-d8-held-after-dark.png) |
| D18, light | ![before](../shots/b8b-d18-before-light.png) | ![after](../shots/b8b-d18-after-light.png) |
| D18, dark | ![before](../shots/b8b-d18-before-dark.png) | ![after](../shots/b8b-d18-after-dark.png) |

"Before" is this branch's start, but for D4, where it is `685ab0ed`, before B7b.

## Departures from the spec

| Departure | Why |
| --- | --- |
| **The caret moves when the answer is applied, before the rail is told of it** (`handOver`) | While a browser moves the focus, nothing in the card holds it, and the rail moves a waiting card at that moment. A handled card would go to the hidden Done pane with the caret |
| **Words left in "Add another message" go along even when the caret is elsewhere** | With a full storage no draft holds them. The full-storage run found 2 of 2,134 words missing from the card without this |
| A reopen asks the box, then the draft, whether a follow-up is being written | M2: the field is the truth. With a full storage the draft is empty |
| `BoxPort.writeDraft` writes nothing in a read-only window | `takeOver` saves the draft, and M6 says that nothing is saved there |
| `BoxPort.clearDraft` does nothing | `continuing.ts` has cleared it already, before the cards are drawn (G2) |
| Three modules more: `arrivals.ts`, `done-types.ts`, `turn-time.ts` | `done.ts` was 540 lines and the limit is 400. `turn-time.ts` writes a time only when it differs |
| `pageFor` is in `arrivals.ts` | It is what the arrivals need |
| `page` may be `null` in `DoneCards`, which makes its own `make` | The fixed unit suites run the tab with no document |
| `DoneCards.draw` answers nothing; it also has `handOver` and `say`, and its port `isReadOnly` and `isRefused` | Nothing read the answer. The others are D13, T10 and an answer storage refused |
| `DoneCards` does not ask `releaseCard` | The old tab never released a card. See Finding 1 |
| `QuestionNode.draw` takes no `day` | It compares what it writes |
| `overlay` is `DoneRail`, a part of `Rail`; `repaint` and `unpaint` are optional; `onChange` is in the type; `allStore` is asked `readItem` | What the tab uses, and what the fixed suites hand it |
| `DoneTab` has `readOpenTab` and `counters` | `index.js` calls the first; a fixed case reads the second |
| `focusFollowup` no longer makes a box for an answered tool round | Only specs call it, and none does that |
| An answer that storage refused is drawn again when it lands | Another tab could have drawn its card from storage in between |
| `fake-dom.ts` and `fake-rail.ts` gained a few members | For the new suites |

## Findings, not fixed

1. **After a client-side move, the Done cards and the hand edits of the page that was left stay in the rail** until a reload. It was so before, and `multi_page_review` does not cover it. `index.js` says that a tab which drops a row releases its card; the Done tab and the edit rows never did. The fix is a `releaseCard` in `drop`, for a slice that may change what is seen.
2. **Words in the follow-up box are lost when a proofreading button is pressed.** `continuing.ts` clears the draft after either answer. It was so before.
3. **A stale chip or Hold number can stand a little longer** after the window gets the review back with Hold on. The old tab drew proofreading cards again there because of their lock, which hid it. This is B7b's findings 1 and 2, and their fix is in `index.js` or the rail.
4. **Replay throws out of its timer when storage is full** (`clearLost` and `markLost`, through `persist`). Seen 309 times in 600 lists of the full-storage run. No word or answer was lost by it.
5. The first drawing of the Done tab is still about 220 ms at 400 done records. It gets a slice of its own.

## What B12 can rely on

- `createDoneTab` takes the options `index.js` passes today; `host` is not used.
- Keep `done.applyReplies` before `tab.refresh`, in one task. The caret has left "Add another message" when the Active tab hides it.
- `sync()` may answer undefined at `mount`. `readOpenTab` is called again once the claim is answered.
- What must outlive a remount hangs on the store object, so hand every new tab the same one.
- `setTurnTime` in `turn.ts` has one reader left, `overlay.js`.

## Proof

One Linux machine, Node 24.24.0. The code is `fb19ccd0`; later commits hold pictures and this record.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change | 5,512 tests: 5,468 passed, 2 failed, 36 skipped, 6 todo; lint passed; 4 min 43 s |
| Its two commands at the end, side by side | 5,552 tests: 5,508 passed, 2 failed (the same two), 36 skipped, 6 todo; lint passed; 3 min 44 s |
| 19 named specs, Chromium | 181 passed; 3.7 min |
| 20 named specs, Chromium, beside it | 104 passed, 1 skipped; 2.6 min |
| `large_review`, Chromium, alone | 26 passed; 2.2 min |
| `one_reply_box`, `card_collapse`, `agent_replies`, `inline_reword`, `comment_words_kept` in Firefox | 79 passed; 2.2 min |
| The same in WebKit | 79 passed; 2.2 min |

The two unit failures are the ones of tests run as root: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence". `page_hotkeys_fenced` 210 and `reveal_deck` 577, which failed in B8a, pass.

`lahe` helpers running (`lahe.js` and `serve`): 0 before and 0 after.

**Seen failing first.** On this branch's start: the five caret cases of `one_reply_box` (D3), the new cases of `comment_words_kept` (D5) and `card_collapse` (D10), and the D8 unit cases. The D4 case passed there, because B7b had fixed it. The four `large_review` cases pass there too, because B8a had done the work; all four fail on `685ab0ed`. D13 has a unit case, written with the module; it fails when the call in `lock` is taken out.

## The old tab against the new

The old side is this branch's start. The scripts are outside the repository.

| Run | Compared | Unexplained |
| --- | --- | --- |
| 8 seeds of 1,000 steps on 60 records, and 300 steps on 400, before D8 | 58,100 in 8,300 steps | 0 |
| 600 steps on the final code, D8's words set equal | 4,200 | 0 |
| Full storage, final code: 600 lists, one write in five refused (2,999 refusals, 2,628 answers, 2,135 typed words, 2,214 sent) | every word, answer and revision | 0 lost, 0 sent twice |
| 42 pictures of section 9, scenes 4 to 8, light and dark, scale 2. All but the count toast were taken before D8 | pixel by pixel, budget 0 | 0; four differ by D18 only |

After each step the rail's tree, all browser storage with the outbox and its order, the toasts, the calls to `markReplySeen`, the errors and the page were compared, with the field in use, its caret and its words in the tree. The steps cover section 9's list, with read-only, Hold, presenting, a client-side move, a remount and a load.

**Set equal, each counted:** a Held chip on a proofreading card, 10 steps, and the number on Hold, 3 steps (Finding 3).

**Writes.** Page writes fell from 6.15 to 5.65 million. Storage writes are the same, 27,389. In 369 of the 8,300 steps the new side wrote more page nodes: about 14 for each follow-up box it makes, because the shared box is painted twice while it is made. When the tab is mounted again that adds up to about 5%.

**Each can fail.** Leaving `reply` out of the comparison of records showed at step 28; keeping a thread open when it got longer, at step 58. The old tab lost a word in the first 100 full-storage lists. D18 shows in the pictures.

**What these runs leave out:** answers to a draft (D1), and an answer while the caret is in "Add another message" or the note (D3); the specs hold both. The Done tab was mounted again after each client-side move, because the old tab does not put a thread back on a card that was made again. Typing in the walk is an event on the field, not a key. The rebuild of a taken root was not reached: the same root was put back.

## What it costs

Chromium, `large-review.html`, 160 open and 400 done records. Single runs.

| Operation | Start: rail calls, writes | New | ms |
| --- | --- | --- | --- |
| Refresh, nothing changed | 4, 0 | 5, 0 | 2 and 3 |
| 400 known answers | 4, 0 | 5, 0 | 4 and 4 |
| One answer | 22, 124 | 24, 123 | 12 and 9 |
| A follow-up | 194, 1,964 | 197, 1,973 | 153 and 122 |
| Commit an edit | 17, 422 | 18, 422 | 308 and 222 |
| First drawing | 2,313, 76,326 | 2,713, 75,855 | 207 and 219 |

The one call more in a refresh is `ensureStyleSheet`, which C6 asks for.

## Old test cases

None was removed. `done_tab_replies`, `done_tab_rules`, `reply_toast` and `reply_seen` run the new tab through the forwarder with a real rail. One line of `done_tab_rules` has D8's words. In the bridge test, the case for the Done tab's one name is now a row of its table.

New: 25 unit cases for the tab, 8 for the thread, 7 for the question, 1 for Hold's sentence; 12 browser cases.

## Not verified

The rest of the browser suite, `check:layer`, `check:menubar`, and nothing on a Mac. No one used a page by hand. A real full storage was not tried; the refusals were made up. An input method's unfinished word when the answer lands was not tried.

## Line counts

| | Lines |
| --- | --- |
| `tab_done.js` before and after | 1,192 and 7 |
| Eight modules | 1,116 |
| New unit suites and the fake rail | 811 |

## Follow-ups

- Findings 1, 2 and 4.
- The first drawing, as a slice of its own.
- `message-box.ts` could paint once when it is made.

## To delete at cleanup

- `test-results/`, if there is one: Playwright output, ignored by git.
- In the session's scratch folder: the comparison scripts and their output, and two git worktrees, of this branch's start and of `685ab0ed` (`git worktree remove`).
