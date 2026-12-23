---
read-when: Reviewing or merging slice B9c (the timers and the window) of the TypeScript migration.
---

# B9c: the timers and the window

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then.
- **The owner's yes to D16.** It is a commit of its own, "Let a window the browser's lock refused use its own secret once it has the lock". Reverting that one commit leaves a window that claims with no secret, as before.
- **The owner's yes to one sentence.** It is alone in the last code commit (only two browser specs and this record come after it), "Say that nobody answered when Review here gets no answer", with `B9c_takeover_no_answer.png` beside this file. The two commits touch neighbouring lines of `window-hold.ts` and not the same ones.
- **The security read** of `window-hold.ts`, `page-leaving.ts`, `requests.ts` (one new field) and the parsers in `reply-poll.ts` and `held-records.ts`.
- **Two stub files to delete**, with their entries in the manifest: see the last section.

## Outcome

`src/layer/sync.js` is a forwarder. Every timer, the flush, the judge, the poll, the window and leaving are in ten new modules under `review/sync/`, with one more file for the client's types. D8, D12 to D21, D23 and D24 are in. The poll loses no answer to a listener that throws. A review that health calls retired is said to be retired.

## What a person or an agent will notice

- A page read-only because Lahe was older takes the review back by itself once Lahe is replaced.
- A true second window learns that it is one 2.4 seconds later. One refusal while an old page is still saying goodbye no longer makes a reload read-only.
- After sleep, no flash of "Lahe isn't answering".
- "Stored" ends 10 seconds after work was due and not taken.
- Losing the review to another window no longer says that work is kept only in this browser.
- Review here with no answer says so. In the window that holds the review it raises nothing.
- Closing a page with much unsent work sends the small comments and always gives the review back.
- A large backlog can wake an agent once per 200 events.

## Departures from the spec

| Departure | Why |
| --- | --- |
| `untakenSince` is two readings, `untakenSince` and `dueSince`. `PostPlan` has no `dueSince` | "Is posting stuck" counts from the first post nobody took; "Stored" counts from when work was due. On a slow server that takes batch after batch they differ, and one number made one of them false |
| `isBlocked` of the poster is `stoppedBy`, one of three reasons | An older server must get nothing either (Y51), what an earlier load left queued included |
| `judge` also gets the standing chip and the oldest open question; `Gap.last` has no `refused` | The old rule that a restart does not swap one chip for another needs them. A readable status never opens a gap |
| Posts cut off at once while polls are answered say `SYNC_NOT_STORED` | Y60 wants a chip and names none. Y58's words would be false: polls prove the address and the token |
| `WindowHold` takes `onHealth`, `onVersionKnown` and `onHeard`; `PageLeaving` has `leave()` | Wiring |
| `lockState()` keeps `holder` | `rail_second_window` reads it |
| `lockState().checked` turns true only when the start is decided, not when the browser's lock answered | With three refusals the moment between is 2.4 seconds long |
| No note about a second browser profile in a window the server refused | The server has just seen the other window |
| The client's types are in `sync-types.ts` | `sync.ts` stays under 400 lines |
| Events of a poll are plain objects, not `LoggedEvent` | Dropping one without an id would drop answers the old page showed |
| A policy violation with no address is not taken as Lahe's | Y61 says "names Lahe's address" |
| `reload_parts.js` and `sync_parts.js` stay in the manifest, among the forwarders | Lint fails for a file under `src/` that the manifest does not name |
| Old cases that still pass through the forwarder stay where they are | They cost nothing and drive the whole client. See "Old test cases" |
| Browser specs: three new cases beyond the list's, in `window_goodbye` (two) and `takeover_walk` (one) | The mail and download links, and D18 |

The commits end with the line the brief gave.

## Findings

- **A post the page gave up on can still be stored late**, after newer events of the same item, a delete included. The page stops waiting at 30 seconds, coalesces the older draft away, and the server handles the abandoned request afterwards. The old code does it more often (54 of 2,000 made-up runs against 21). Only the server can refuse it, by revision or by time.
- **While a page leaves, two posts can overtake each other** (Y30 allows it, as the old code did).
- **A window that took the review with Review here does not hold the browser's lock** while the other tab of the same profile is open. That tab keeps it until it closes. Unchanged from before; the server still allows one holder.
- **Firefox stops a page's script in the middle when its tab is closed.** The open edit's commit is cut off about every other time with 7 KB typed (9 of 14 closings on the old code, 9 of 14 on the new, side by side). The draft is stored and nothing in browser storage is lost, but the agent is not told that the edit is ready until the page is opened again.
- **For the same reason, very likely, a goodbye is sometimes lost in Firefox,** and the next window waits 30 or 390 seconds. With a script that only opens and closes a page: 7 of 170 on the old code, 13 of 205 on the new. The difference is not beyond chance, and it is not proof that there is none. Saying the goodbye in the first listener, as the old code did, did not help (13 of 125). Only the server can cure it.
- **`FLUSH.KEEPALIVE_MAX_BYTES` and `fitsKeepalive` have no caller in the page any more.** They are in the contract with their own tests, so I left them.
- **`LAHE-quick-reload-refused` is not in `docs/BULLETIN.md`**, on this branch or on main. What the code does for that case is below.
- **"At most five posts in ten seconds"** for an event the server never names is five after the first: the waits of Y20 give six in all.

### The three board rows

| Row | What this code does to it |
| --- | --- |
| `LAHE-window-goodbye-firefox-flake` | Removes the likely cause: the next window's claim could overtake the goodbye, and one refusal was final. It is now asked twice more, 1.2 seconds apart. **It does not close the row.** Twenty runs each in Firefox: "a closed tab leaves the review free" 20 of 20; "closing a tab while it is unfocused" 19 of 20, then 27 of 30, against 29 of 30 on the old code. What is left is the lost goodbye above |
| `LAHE-reload-claim-chip-flake` | The same cause, very likely: the window was read-only from one early refusal. Twenty of 20 in Firefox. I think the row can be closed |
| `LAHE-quick-reload-refused` | Not on the board, so I judge by its name. A reload refused by the server is asked three times. One refused by the browser's lock, because the old page took over 5 seconds to go, gets the review within 10 seconds of the lock coming free (D16), not after up to 390. Without D16 it waits for the server as before |

## Proof

One Linux machine, Node 24.24.

| Check | Result |
| --- | --- |
| `gate:unit` before any change | 5,460 tests: 5,416 passed, 2 failed, 36 skipped, 6 todo; lint passed |
| `gate:unit`, final code | 5,582 tests: 5,538 passed, 2 failed (the same two), 36 skipped, 6 todo; lint passed |
| Chromium: `window_goodbye`, `reload_claim`, `duplicate_tab`, `takeover_walk`, `rail_second_window`, `quiet_tab_polling`, `helper_restart_holds`, `helper_contract_layer`, `always_on_stale_replace`, `editing_navigation`, `bfcache_restore` | 31 passed, 1 skipped |
| Chromium: `auto_reload`, `large_review`, `page_messages`, `status_truth`, `csp_refusal`, `file_origin`, `rail_hold`, `choice_buttons`, `undo_reaches_helper`, `mark_done` | 66 passed |
| Chromium: `free_writing_undo_reload`, `end_review`, `graceful_failure`, `rail_agent_liveness`, `each_page_comments`, `comments_follow_move`, `review_follows_document`, `stable_addresses_mappers`, `multi_page_review` | 35 passed |
| Chromium: `rail_durability`, `r10_offline_fallback`, `reply_toast`, `present_mode`, `menubar_summary`, `typing_cost` | 37 passed |
| Firefox: the first row without the three `helper_*` and `always_on` specs, with `auto_reload` and `status_truth` | 36 passed, 1 failed, 1 skipped |
| WebKit: the same, with `csp_refusal` | 40 passed, 1 failed, 1 skipped |
| `window_goodbye` and `editing_navigation` again after the two failures were read, all three browsers | 10 passed in each |

The two failures were in this slice's own new cases. WebKit showed a download that the test had answered in the server's place, so the page really left; the file is served now. In Firefox the committed words of a closed page did not arrive: see the findings.

Lint and the unit tests were run at the same time and not one after the other, both times. The two unit failures: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence" (tests run as root).

`lahe.js serve` processes before and after: 0 and 0.

### Section 6's tests can fail

Each change was made in the module, the tests run and seen to fail, and the change put back. Three were not caught at first; each got a test.

| Change | Caught by |
| --- | --- |
| The secret sent while the lock is refused | `window-hold` |
| The secret read before the lock answered | `window-hold` |
| A claim sent after the page went | `window-hold` |
| An older grant replaces a newer secret | `window-hold` |
| A goodbye with no secret; one from a window that lost its review (test added) | `window-hold` |
| A takeover carries the secret | `window-hold` |
| A refusal at a start believed at once | `window-hold`, 5 cases |
| A read-only window writes; deletes, closes or marks (test added) | `sync_client`; `page_messages` |
| `beforeunload` gives the review back; a key brings back a page that went | `page-leaving`, `page_messages` |
| Poll body or held records unchecked | `reply-poll`; `held-records` |
| The words fill the whole 64 KB | `post-plan`, `poster` |
| Health's "retired" ignored (test added) | `connection` |

## The old code against the new

The old side is `b9df3f13`, the branch's start. The scripts are outside the repository. Two pages, old and new, live the same made-up life on a mocked clock against one made-up server: section 10's steps, a click on a mail link and replies among them, and one text in eight 15 to 40 KB long.

**2,000 runs of 200 steps, then two quiet minutes with the server up:**

| | Old | New |
| --- | --- | --- |
| Queue empty, review held, every reply on the page, every write stored, "Stored" shown | all | all |
| Two posts out at once from a page that is not leaving | 188 runs | 0 |
| An item's events stored out of order by an abandoned post (first finding) | 54 | 21 |
| The same by a page that was leaving (second finding) | 500 | 477 |
| Claims sent | 84,940 | 67,186 |

In 1,663 runs the pages accepted the same writes. The records on the server were the same in all of them but 96, and in each of those 96 one of the two orders above had happened on one side. In the other 337 a window was read-only at a different time (D12, D15, D16, D23).

**Request by request:** 2,000 runs without Review here, second windows, mail links and reloads, against the old code with five changes put into it (D23; Y62; draining until nothing leaves; a retry ended by an accepted post; one claim early). Posts, polls, records and endings, with their times and contents: 1,853 the same. I read the first differences of about thirty of the others. They were: the queue sent at once instead of after the backoff, once Lahe is heard again (Y21); a leftover retry that no longer fires (Y20); a poll the judge asks for (Y55); two requests of one millisecond in the other order. **The remaining 147 are not each explained.**

The first runs found faults in the new code, now fixed with tests: beats that ended for good when Review here was granted during one; an ending sent ahead of the words after two presses on End, or when words were typed meanwhile; and work that failed in a hidden tab waiting up to 30 seconds after the page was back.

**It can fail:** a post's answer that moves `seq` loses replies in 28 of 60 runs; the item check left out of the leaving page's cut lets later events overtake in 16 of 60. Both 0 without the change.

## Old test cases

| Case | Where it went |
| --- | --- |
| `sync_client` 68, 77, 108 | `item-events.test.ts` (B9b wrote them) |
| `sync_client` 223, `quiet_tab_polling` 283 | `attention.test.ts` |
| `session_fixes` 30 | `connection-judge.test.ts` |
| `target_mtime` 285 | `reply-poll.test.ts` |
| `page_version`, both cases | `page-version.test.ts` and `page-reloader.test.ts` (B9a). The whole client over a rebuild is still driven by `quiet_tab_polling` ("a page rebuilt while the tab was away") and `auto_reload` |
| Every other case of the 24 files | Stays, unchanged, and passes through the forwarder |

Edited: `quiet_tab_polling`, the two read-only cases wait for the third refusal (D15); `hold_toggle`, two assertions read `outcome`, not `held`; `agent_liveness`, one unused `require`; `requests.test.ts` and `routes.test.ts`, the new field. Nothing was skipped or given more time.

## Line counts

| | Lines |
| --- | --- |
| `sync.js` before and after | 2,402 and 33 |
| The eleven new files of `review/sync/` | 2,245 |
| Nine new unit suites | 1,984 |

## Not verified

- The full browser suite, `check:layer`, `check:menubar`, and anything on a Mac. `large_review`, `page_messages` and the rest of the list ran in Chromium only.
- D13 on a page really kept in the browser's cache: that case of `bfcache_restore` skips here in all three browsers. The case that sends a real `pageshow` passes, and there are unit cases. D16, D19 and D20 have no browser case either.
- Health's `review_retired` was tested with a made-up answer, since no server sends it yet.
- No real load. "Slow" is a mocked clock and answers held back.
- Nobody used a page by hand.

## Follow-ups

- The server should refuse an event that comes after a newer one of its item (first finding).
- `fitsKeepalive` can go when nothing in the contract needs it.
- `refusalFor` still reads storage for an item with no refusal (B9b's follow-up).

## To delete at cleanup

- `src/layer/reload_parts.js` and `src/layer/sync_parts.js`, each with its entry in `FORWARDERS`.
- `test/unit/page_version.test.js`: a stub.
- `test/unit/viewport_reload.test.js`: B9a's note stands; it still passes.
- `test-results/`: Playwright output. `.tsbuild/`: tsc output, ignored by git.
- Two git worktrees in the session's scratchpad (the old code, and one variant of the goodbye) and the comparison scripts are outside the repository and go with the machine.
