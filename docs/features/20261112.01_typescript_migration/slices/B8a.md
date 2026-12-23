---
read-when: Reviewing or merging slice B8a (the Done tab's rules) of the TypeScript migration, or starting B8b.
---

# B8a: the Done tab's rules

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then. Rebuild `docs/tests/index.html` with it.
- **Two browser cases fail, and both failed before this slice.** `page_hotkeys_fenced` 210, "typing in the rail's own fields never reaches the page", and `reveal_deck` 577, "keys typed into each of the rail's four fields never reach the deck", type in a card's note and then expect an answer to that comment to be applied at once. Since PR #144 such an answer waits. They fail the same way on this branch's start. Each needs a send before the answer; I did not edit them.
- **One line of `overlay.js` changed** (see Departures). B6b and B6c should know.
- **Read line by line:** `reply-fold.ts`, `record-keeper.ts`, `continuing.ts`, and in `tab_done.js` the functions `pageFor`, `applyAnswer`, `applyWaitingAnswers`, `refreshNow` and `showContinued`.

## Outcome

Eleven modules in `src/browser/review-layer/rail/tabs/` decide what an agent's answer does, says and marks. `tab_done.js` calls them and still makes and writes every node. It went from 2,751 to 1,185 lines, and its stylesheet is unchanged. One manifest entry before it registers the eleven as `LAHE.doneWords`.

`waitingAnswers` and its two helpers are gone. The cases of PR #144 in `done_tab_replies` and `inline_reword` pass.

## What a person or an agent will notice

- **An answer is no longer lost** when storage is full (D6), when an event beside it cannot be read, when a rewording ends, or when a client-side move or a taken root builds the tab again.
- **A follow-up is sent once** and shown as sent when only its record found storage full (D7).
- "Answered an older version of this" no longer comes back at each load (D2).
- "4 replies are waiting" goes once one of them is read, and the rest are told again two minutes later (D11).
- Answers that came while the window was read-only are told when it may write again (D12).
- A question the reviewer marked done is said once on its card, not twice.
- **The page no longer stalls** for two seconds on the answers of a large load, nor for each answer (numbers below).

## Departures from the spec

| Departure | Why |
| --- | --- |
| **Waiting answers and kept records are held by the store object in `tab_done.js` (`pageFor`), not by the tab** | Section 4 says they go "when it is done or the page does", but `index.js` builds a new Done tab when the root is taken, and the poll never delivers an answer twice to one page. Held by the tab, they were lost there until a reload. `done.ts` must keep this |
| **A waiting answer is applied in the microtask after `ready`, `reworded` or `closed`**, not inside the telling | The comments tell this tab before `index.js` posts the record and draws its card. Applied inside, the card was drawn over by the older record |
| A waiting answer for a record of another page of the review is kept until that page is back | The old tab dropped it at the move |
| `record-keeper`: a kept answer never covers a stored record that changed state at the same revision, and lies only its own fields over what is stored | The reviewer may have started rewording since. Written back whole, it would erase their words |
| `record-keeper`: while storage stays full, a refresh tries one record and moves it to the back | Otherwise each refresh retried all of them |
| `foldReply` also removes `closed_by` and `closed_at`, and changes nothing when the answer is already kept under the current one | F2 and F3 say so; the body in section 10 did neither. The second is a fault of the old code: two answers to one revision with the same time replaced each other at every load. After four loads the record held seven earlier answers, and each load toasted again |
| `ReadMarkBook` has `batch(run)` | K3 asks for one read and one write of the marks for a batch; with `marks`, `read` and `adopt` alone each was its own |
| `reply-words` also exports `agentText` | The question block needs the same cut |
| `followUpNotice()` takes no argument, and `createContinuing` has no `isHeld` | Both belong to D8, which is B8b's last commit. Until then nothing would use them |
| `TabSync` is not in `continuing.ts` | Only `done.ts` needs it |
| `allStore` is asked `readItem`, not `read` | Only for the items the page remembers telling, so a refresh reads one list. `DoneTabOptions` needs `Pick<Store, "readItem">` |
| **`overlay.js`, `removeCard`: `railChanged(true)`** in place of `false` | "Send 21 held messages" was put right after an undo only because the Done tab then drew every card. Without that the number stood wrong until the next status repaint. It is now also right at once after deleting a held comment, where it was not |
| A refresh draws again a tool round's card, or one storage refused, when the rail shows another state than the record's | The old Active tab names states from storage alone. After B7b (A7) the first half is no longer needed |
| `counters.refused` stays on the Done tab | A fixed case of PR #144 reads it |
| The lock of the proofreading buttons still changes at the next refresh | D13 is B8b's |
| `reply_toast.test.js` keeps its 19 cases that run the old tab against a real rail | They cost nothing until B8b. Their rules are also in `reply-toasts.test.ts` |
| New `test/unit/done_tab_rules.test.js` | The counts K1 to K4 and the wiring need `createDoneTab`, which a `.ts` test cannot import. It becomes `done.test.ts` in B8b |

**In a read-only window** the old tab marked answers read, and while presenting it marked those of the open tab. The new one does neither (section 10, "Security"; U3). Both still write the answers themselves to storage, as before.

## Findings

- **Marks of other pages are dropped (old and new).** The read marks are written from this page's records only, so reading an answer on page B forgets what was read on page A, and A's answers read as new after a client-side move back. It happens less often now, because marks are written less often. Not fixed here: U8 describes the map as it is.
- **The Active tab does not know a record storage refused.** It draws from `comments.outstanding()`, so after a poll with a full storage it can name such a card "Open" until the next refresh of Done. The answer's words, badge and toast are right. For B7b or B12.
- **An answered tool round has no follow-up box** after a load. The old tab never drew one; kept.
- **A question block, thread or box is not put back** on a card that was removed and made again in the same tab: `threads[id]` still holds the old node. Read, not run; the old code is the same. `done-cards.ts`, `drop(live)`.
- **A full outbox throws** out of a follow-up's Send, as before. Nothing is lost, and nothing on the page says why.
- "Collapse all" tells this tab once for each card, and each telling reads all records. Unchanged. For B6c.

## What B8b starts from

- `done.ts` takes over `tab_done.js`'s wiring. Keep `pageFor`, the microtask, the order in `applyReplies` (events, marks, one refresh, toasts), and the refresh after `onContinued`.
- `drawItem` holds the order of the calls for one card.
- `besideRecord` is C3 plus the day and the proofreading lock. With D13 the lock leaves it.
- `noticeOf` answers `undefined` for "leave the line alone" and `null` for "take it away".
- `isInSight` is false while presenting; `visits.isWatching` does not know about that.

## Proof

One Linux machine, Node 24.24.0, Chromium.

| Check, on the final code (`04b10ac2`) | Result |
| --- | --- |
| `gate:unit`'s two commands before any change | 5,008 tests: 4,964 passed, 2 failed, 36 skipped, 6 todo; lint passed |
| The same two commands, at the end, side by side | 5,110 tests: 5,066 passed, 2 failed (the same two), 36 skipped, 6 todo; lint passed |
| 19 of the named specs, one command | 135 passed, 2 failed, 1 skipped; 2.7 min |
| 20 of the named specs, beside it | 135 passed; 3.6 min |
| `large_review`, alone | 12 passed; 1.3 min |

**The two browser failures** are `page_hotkeys_fenced` 210 and `reveal_deck` 577. Both also fail on this branch's start (see the top). The skipped case is `bfcache_restore` 70.

The two unit failures are the baseline's, for tests run as root: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence".

`lahe` helpers running (`lahe.js` and `serve`): 0 before and 0 after.

## The old tab against the new

The old side is this branch's start (`4da328e4`), with the fix of PR #144. The scripts are outside the repository.

| Run | Compared | Unexplained |
| --- | --- | --- |
| Node: `foldReply` against the old tab's stored record, 400 runs of 60 steps | 23,836, and 164 answers held for a draft | 0 |
| Node: `reply-words`, `thread-view`, `proofread`, `read-marks` on 20,000 made-up records | 171,728 | 0 |
| Page: 8 seeds of 1,000 steps on 60 records | 64,000 | 0 |
| Page: 300 steps on 400 records | 2,400 | 0 |
| Page, with presenting and read-only: 2 seeds of 500 steps; records, drafts, outbox, page and toasts only | 5,000 | 0 |
| Full storage, new side: 600 lists, one write in five refused (11,192 refusals, 8,526 answers, 5,511 follow-ups) | every answer, every sent word, every revision | 0 lost, 0 sent twice |

After each page step the rail's tree, the records, marks, drafts, outbox with its order, toasts, the field in use and the page were compared. Nested objects of every record handed out were frozen; nothing threw.

**Differences that were expected,** in the 8,300 steps with the tree:

| Difference | Seen |
| --- | --- |
| D2: the old card carries the notice, the new does not | nearly every step after the first loads |
| T10: a line another file set stays, where a known answer used to clear it | 863 cards |
| D11: the count goes | 40 steps |
| A closed question said twice on the old side (T7) | 958 steps |
| D9: the pill's count while a tool round's card is named open by the Active tab | 17 steps |
| Hold's number after a removed card, right only on the new side | 6 steps |
| Where a card stands next to one that holds the focus; the old tab placed every card again. Old against old showed it too, once in 300 steps | 13 steps |
| Marks of the page that was left, lost by the old side only | 3 steps |

**Writes.** Page writes fell from 23.9 to 6.1 million, storage writes from 80,733 to 24,502. **In 117 of 8,300 steps the new side wrote more:** about seven attributes when a card is removed (Hold's number), or the marks once, where the old side had already written them at an earlier known answer.

**Each can fail.** Reason in place of text: 1,948 differences in the fold. A changed word: 400. Text and reason turned round in a thread: 7,514. Marking everything read: 500. In the page, reading a folded card on a visit showed at step 180, and leaving `reply` out of the comparison of records at step 69. A store that hides a refused write lost 268 answers and 578 follow-ups.

**Left out of the page run:** answers to drafts (D1), as the spec asks; they are in `inline_reword` and `done_tab_rules`. The old side's marks were compared only where they decide what is unread.

## What it costs

Chromium, `large-review.html`, 160 open records and 400 handled ones, a third of those with a thread. Single runs. The old Active tab is on both sides, and most of what is left is its two calls for each open card.

| Operation | Old | New |
| --- | --- | --- |
| Refresh Done, nothing changed | 2,404 rail calls, 335,209 attribute reads, 46,026 writes, 377 ms | 4 rail calls and one look at each card, 0 reads, 0 writes, 4 ms |
| 400 known answers come again | 1,200 storage writes, 5.7 million characters, 98,982 writes, 2,217 ms | 0 storage writes, 7,436 writes, 43 ms |
| One answer arrives | 2,741 rail calls, 53,680 writes, 431 ms | 339 rail calls, 7,517 writes, 49 ms |
| A follow-up sent | 4,196 rail calls, 55,856 writes, 489 ms | 1,397 rail calls, 9,735 writes, 178 ms |
| Commit an edit | 2,576 rail calls, 50,644 writes, 587 ms | 174 rail calls, 4,575 writes, 312 ms |
| Select a tab; fold one card | 24,001 characters of marks; 5 writes | the same |

At 140 records a refresh with nothing changed is also 4 rail calls, 0 reads and 0 writes.

## Old test cases

| Old file | Cases before | Now | What happened |
| --- | --- | --- | --- |
| `done_tab_replies` | 64 | 53 | 480 to 565 (8) are held by `domain/reply-unread.test.ts`, below. 580, 592, 608 moved to `read-marks`. The rest still run against the tab, with their rules also in the new suites. The follow-up case and NEW-1 now give the late answer a time of its own: it could share a millisecond with the first |
| `reply_toast` | 29 | 19 | 46 to 71 to `reply-toasts`; 77, 85, 95 to `reply-words`; 578 to `reply-fold`; 119 dropped, as the spec says |
| `card_collapse` | 7 | 3 | 66, 83, 94 to `thread-view`; 198 to `visits` |
| `reply_seen` | 11 | 10 | 128 is in the bridge test. The three page cases stay, and are also in `read-marks` |
| `rail_run_cards` | 5 | 0 | to `proofread` |
| `mark_done`, `menubar_summary` | | the same | read `unseenReplyIds` from `record.js` |

The eight unread cases, and the lines of `test/unit/domain/reply-unread.test.ts` that hold them: 480 (57, 82), 492 (71), 496 (46, 71), 507 (39, 46), 522 (33, 46), 544 (39), 555 (46), 565 (65).

New: 114 cases in eleven `.ts` suites, 17 in `done_tab_rules`, one in the bridge test.

**Seen failing first:** every module suite, because the module did not exist. 14 of the 16 cases `done_tab_rules` then had, on the old tab. The three cases of `inline_reword` were on the branch already and passed there.

## Not verified

Firefox, WebKit, the rest of the browser suite, `check:layer`, `check:menubar`, and nothing on a Mac. No picture was taken: the tree is the same and the stylesheet is the same text. No one used a page by hand. A real full storage in a browser was not tried; the refusals were made up in Node.

## Line counts

| | Lines |
| --- | --- |
| `tab_done.js` before and after | 2,751 and 1,185 |
| The eleven modules | 1,030 |
| New `.ts` suites with their fixtures | 1,823 |
| `done_tab_rules.test.js` | 349 |

## Follow-ups

- The read marks of other pages (Findings).
- `page_hotkeys_fenced` 210 and `reveal_deck` 577.
- The board rows: LAHE-commit-repaints-every-done-card is settled, and a commit is still over 50 ms for other reasons. LAHE-large-review-load loses the answers after the load; the first drawing stays.

## To delete at cleanup

- `test/unit/rail_run_cards.test.js`: empty, all five cases moved.
- `test-results/`: Playwright output, ignored by git.
