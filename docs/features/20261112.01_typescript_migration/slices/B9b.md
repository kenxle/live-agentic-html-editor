---
read-when: Reviewing or merging slice B9b (requests, events and words) of the TypeScript migration, or starting B9c.
---

# B9b: requests, events and words

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then.
- **The owner's yes to the new words.** They are alone in the last code commit, "New words a person can read". To leave them out, revert that one commit. Read the next point first.
- **Without the words commit, two chips say something false.** A post answered with an error then shows "Lahe isn't answering", and the Details of that chip and of the retired one start "No answer from". If the owner refuses the words, they need other words, not the old ones.
- **The retired sentence is not in the words commit.** It is the row that already existed, unchanged, now shown on the rail (D6). The brief listed D6's words as waiting, so say so to the owner.
- **Two Details messages are mine, not the spec's** (not stored, retired). Both are in the words commit.
- Pictures of the three chips, from the built page: `B9b_chip_not_stored.png`, `B9b_chip_retired.png`, `B9b_chip_turned_away.png`, beside this file. Light only; nothing but words changed.

## Outcome

Six modules under `src/browser/review-layer/review/sync/`, registered as `LAHE.syncParts`. `sync.js` uses all six. D4, D5, D6, D7, D9, D10, D11, D22 and D25 are in.

## What a person or an agent will notice

- An error status is no longer "Lahe isn't answering". Ten seconds of posts answered so raise the new `SYNC_NOT_STORED` chip. Polls answered so say nothing.
- A retired review says so at once, keeps the words and posts nothing more.
- A security policy that only reports raises no chip.
- "Doesn't know this page's address" only on the server's word; a server too old to say gets the turned-away chip.
- A redirect is refused.
- A server that needs more than 30 seconds is waited for: 60, then 120.

## Departures from the spec

| Departure | Why |
| --- | --- |
| `heartbeat()` still answers `{granted, refused, body, ...}`, with the `ClaimAnswer` fields added | `helper_restart_holds` and `always_on_stale_replace` read the old shape. My first version changed it and two browser cases failed |
| `refusals.tooBig` and `requests.keepaliveInFlight` are built and tested, and nothing calls them yet | They are in section 7's signatures for this part; B9c is their caller |
| `refusalFor` still reads storage for an item with no refusal | The store cannot say that another window wrote one, so a remembered "none" could hide a card's "not sent". Section 4's "one read per change" is not met |
| `sync.js` keeps `eventFor`, `isAway`, `pollIntervalFor(doc)` and `decideFailureCode` | "After a and b `LAHE.sync` has every name it had" |
| Health at a start is asked as `health?review=...` | One `askHealth` answers both the version and the address |
| A browser case for D9 in `page_messages.spec.js`, listed by the spec under part c | D9 is this part's |
| Tests edited beyond the list: `sync_client` (one `markAcknowledged` call), `delivery-marks` and `item-store` tests (the same), `failures` (50 codes), `strictness_gate` (the new rule) | D25 changes the signature; the new row and rule |
| `page_messages` 355 and 689, `session_fixes` 30 | The spec's 337, 671 and "with D10" |
| Three commits for the words: added, reverted, added again | So that they are the last code commit without rewriting history |
| Screenshots added beside this file | `CLAUDE.md` asks for them for a change drawn on screen |

The commits end with the line the brief gave.

## Findings

- **An event named under neither list is posted again without pause.** A 2xx answer of `{}` does it, in the old code too. Y19 wants the backoff, and the scheduling is B9c's (`poster`). One case got different: `accepted: "x"` used to throw inside the answer's handling and leave the client stuck "in flight"; it now reads as empty and so floods like `{}`. Only a broken server sends either.
- **Only `events.append` answers 410.** A retired review's polls and claims go on.
- **Ending a review can never succeed on a server that needs more than 30 seconds**, since D22 keeps that request at 30 (as Y95 says).
- **A beat interval that is zero, negative or infinite is now ignored.** The old code passed a negative one to a timer.

## What B9c starts from

- `sync.js` requires `./sync_parts.js`. It creates `requests`, `itemEvents`, `refusals` and the attention watch.
- What `sync.js` gained and c moves into `connection` and `poster`: `noteErrorStatus`, `judgeNotStored`, `retireReview`, `retired`, `lastPostRefused`, `postSilentSince`.
- `postSilentSince` matters: without it, a server that stopped after refusing posts was called silent in under 5 seconds. The case is in `page_messages` ("a helper that stops after refusing a post").
- `readClaim` builds the shape `heartbeat()` answers in.
- The why of the six modules is in `docs/ongoing/code/browser-review-layer-sync.md`.

## Proof

One Linux machine, Node 24, Chromium.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change | 5,119 tests: 5,075 passed, 2 failed, 36 skipped, 6 todo |
| `npm run gate:unit`, final code | 5,169 tests: 5,125 passed, 2 failed (the same two), 36 skipped, 6 todo; lint passed |
| `auto_reload`, `large_review`, `page_messages`, `status_truth`, `csp_refusal` | 39 passed |
| `file_origin`, `rail_hold`, `choice_buttons`, `undo_reaches_helper`, `mark_done` | 22 passed |
| `free_writing_undo_reload`, `end_review`, `graceful_failure`, and c's `window_goodbye`, `quiet_tab_polling`, `helper_restart_holds`, `always_on_stale_replace` | 20 passed |
| c's `reload_claim`, `duplicate_tab`, `takeover_walk`, `rail_second_window`, `helper_contract_layer`, `editing_navigation`, `bfcache_restore` | 18 passed, 1 skipped |
| c's `rail_agent_liveness`, `each_page_comments`, `comments_follow_move`, `review_follows_document`, `stable_addresses_mappers`, `multi_page_review` | 23 passed |
| c's `rail_durability`, `r10_offline_fallback`, `reply_toast`, `present_mode`, `menubar_summary`, `typing_cost` | 32 passed |

The two unit failures, both runs: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence" (tests run as root).

`lahe.js serve` processes before and after: 0 and 0.

### Section 6's tests can fail

Each change was made in the new module, the test run and seen to fail, and the change put back.

| Change | Caught by |
| --- | --- |
| Token in the query | `requests.test.ts`, 3 cases |
| Headers on health | `requests.test.ts` |
| Client header left out; JSON type left out | `requests.test.ts` |
| Address read from an answer | `requests.test.ts` |
| `redirect` option dropped | `requests.test.ts`, 2 cases; in Chromium the second server then hears health, a claim and a poll |
| Token left in an error's reason | `requests.test.ts` |
| Post answer returned unchecked | `refusals.test.ts` |
| Claim reason unchecked | `claim-answer.test.ts` |
| Token in Details | `connection-words.test.ts` |
| `sendBeacon`, called or destructured | the lint fixture in `strictness_gate` |

The rows of section 6 about the secret and read-only windows are `window-hold`'s, B9c.

## The old code against the new

The old side is `5e504263`, the branch's start. The script is outside the repository.

2,471 runs: every kind of record in every state through the four event makers; every route answered with 14 statuses (and no answer) and 20 bodies; and seven runs for D10 and D22. Compared: every request's address, headers and body, the queue, what browser storage holds, `status()`, and everything told to the page. Ids and times were normalized, and `?review=` on health.

333 differ:

| Runs | Difference | Number |
| --- | --- | --- |
| 160 | A post answered with an error: the new chip or the retired one, and no health question | D5, D6 |
| 160 | A poll answered with an error: no health question; at 410 the retired chip | D5, D6 |
| 4 | A server too old to say, and stalls | D10, D22 |
| 9 | Answers with wrong types (`accepted`, a secret that is a number) | read as empty, section 6 |

D9 shows as `redirect: "error"` on every request, against none. D7 was on the old side already.

It can fail: with `item.created` and `item.content` swapped, 315 more runs differ in the events.

## Old test cases

Cases of this part's modules have new homes under `test/unit/browser/review-layer/review/`: `sync_client`'s event cases in `item-events.test.ts`, `quiet_tab_polling` 283 in `attention.test.ts`, the refusal case of `fix_round_f3_sync` in `refusals.test.ts`. The old cases are unchanged and pass; they drive the whole client, so B9c decides which go.

## Line counts

| | Lines |
| --- | --- |
| `sync.js` before and after | 2,717 and 2,395 (the spec guessed about 900 fewer; the flush, judge and claim side stay) |
| The six modules | 569 |
| `src/layer/sync_parts.js` | 15 |
| New unit suites | about 700 |

## Not verified

Firefox, WebKit, the rest of the browser suite, `check:layer`, `check:menubar`, nothing on a Mac. D4 and D6 have no real-browser case. Nobody used a page by hand.

## Follow-ups

- Y19's backoff (see findings), with B9c's `poster`.
- A way for the store to say that the refusal table changed, so `refusalFor` can remember "none".

## To delete at cleanup

- `test-results/`: Playwright output.
- `.tsbuild/`: tsc output, ignored by git.
- The session's scratchpad (old-code copies and comparison scripts) is outside the repo and needs nothing.
