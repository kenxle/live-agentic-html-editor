---
read-when: Reviewing or merging slice CLI-2 (lahe status and lahe session, and the status.read route) of the TypeScript migration, or starting CLI-3.
---

# CLI-2: status says what it could not read, and a takeover holds

## Needs the orchestrator before the pull request

- **Read line by line:** `src/cli/status/`, `src/cli/session/`, the two old command files, `signed-ask.ts`, `status-route.ts`, and the changes of `agent-sessions.ts` and `state-dir.ts`. Security review: `take-over.ts`, `signed-ask.ts`, the route.
- **Rebuild and commit `dist/`.** The route's name is in the route list that both browser bundles carry. It is the only change in them.
- **The owner's two commits, both revertible alone.** The route is `20d56e1c`. The words are `ab486785`. Each revert was tried in a scratch checkout: it applies without a conflict, and tsc, ESLint and 190 to 197 tests of this area pass. Revert the words or the route, not an earlier commit of the words. After a revert, run `npm run docs:tests`, and rebuild `dist/` for the route.
- **The words are in the history three times** (`3e7c24da`, `52a1dcac`, `ab486785`) and taken out twice (`f8ef4c2c`, `ac872666`). The first two changed lines of the route's, so the route could not be reverted by itself. Nothing may be rebased here.
- **To say yes or no to:** departures 1 to 4 below, and finding 1.
- **Run `npm run gate`.** Only four browser specs were run.

## Outcome

`lahe status` and `lahe session` are typed modules. The two old files parse, call them, and keep the names that the monitor, `lahe library` and the tests use.

| Commit | What |
| --- | --- |
| `c350ce19` | What counts as work, drain lines, the two once-only ledgers |
| `e738187f` | `status` over `status/`; D26 |
| `6f7a3dae` | `session` over `session/`; D27, D38 |
| `4c483077` | Counted reads; a session's `meta.json` was read twice |
| `d846269a` | A fault of mine that the comparison found |
| `b2e52021` | Docs, and the skill's line |
| `20d56e1c` | **The owner's:** `status.read` (D28) |
| `ab486785` | **The owner's:** the words of B9 |
| `2a3e2195` | The test index |

## What a person or an agent will notice

- A review that cannot be read is named on standard error, in every form of `status`, and the exit code is 2. What was read is printed first: `review <id> could not be read just now (<why>), so what waits in it is not listed. Run this again`. Before, a drain printed nothing and exited 0.
- `status --review <id>` of a review that will not open said "no review" and exited 3. It now says the sentence above and exits 2.
- A takeover holds when another process renames the session at the same time.
- `session list` reads `review.json` when the log is no newer.
- With the route: a plain `status` makes one request, and one more for each review with something ready or a draft. A session's drain opens no other session's `meta.json`.
- With the words: a review's line says `(helper not answering for this review)` only when the helper was asked and did not answer. A pages port held by Lahe's own starting helper is not called another program's.
- The skill has one new line: a drain that exits 2 has named what it could not read.

No sentence of section B3 changed.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | With no server, `status` and the drain fold the log. U4 says to read `review.json` when the log is no newer | `review.json` holds no drafts, and `status` prints their count. Only D26 to D28 and D38 may differ. `session list` does read `review.json` (D38), and so does the route's skip (U7) |
| 2 | An unreadable `meta.json` of any review makes a session's drain name it and exit 2 | Without the file nobody can say whose it is, and leaving it out is the silence D26 ends. See finding 1 |
| 3 | The route counts in `status-route.ts`, from the log, and keeps two numbers for each review. `reader.ts` has no new `counts(id)` | The Library reader's counts have no drafts |
| 4 | The route skip of `review.read` is for a plain `status` only, without `--session` or `--review` | A `review.read` of a session's review also makes the server watch it and fold its replies. I did not want a drain to stop doing that |
| 5 | Two modules more: `session/run-session.ts` (what each action does) and `status/service-list.ts` (the port and tokens from `service.json`) | The spec names no home for either until CLI-6. The list leaves `service.json` then, and this is the one place that reads it |
| 6 | The review index is in `which-reviews.ts`, not `reviews/review-index.ts` | `reviews/` is CLI-4's, built at the same time. One of the two should go when both are merged |
| 7 | Signatures: `runStatus` takes the monitor's and the tests' seams; `drain` takes and answers more; `requestReport` has `ownedBy` and `describe`; `summaryNeeded` takes the summary; `pagesLines` and `installLines` take `service.json` as an object, not `Ready` | The monitor still calls `status.run` until CLI-3, and pinned tests hand in objects that `Ready` refuses |
| 8 | `writeAtomic` has a third argument, read just before the rename | V3 asks `setName` to read again there |
| 9 | The old test cases of B7 did not move | They stay where they are and pass over the old files. CLI-6 moves them with the forwarders |
| 10 | Test edits outside the list: `menubar_cli` V23 reads `session/` and `status/` and names `machine-lines.ts` as the one loader of the menu bar module; `commands_on_a_silent_server` pins one `review.read` for a plain status, not two (in the route's commit); `contract/routes.test.ts` counts 22 routes | The module moved, and D28 asks less |

## What CLI-3 starts from

- `drain(options)` in `status/drain.ts`, with `reader: "monitor"`. It answers items with their keys, ended reviews, requests, `unread`, `silent` and `commit()`. It marks no activity: `runStatus` does that. Call `commit()` after the output, and touch activity only through it.
- `OwnedReviews` is the seam for `createReviewOwners`. `run-status.ts` has `watchedOwners`, which `watch/` can take.
- `commands/monitor.js` is unchanged. Its look runs through `runStatus` with `markEndedDelivered`. There an unreadable review is said once for each reason and the code stays 0, unless nothing at all could be read, which is 2 as before (D25 is CLI-3's).
- V2's rule about a process younger than the heartbeat (M3) is not in `take-over.ts`: it needs `monitor-holder.ts`, which is CLI-3's.

## Findings

1. **One review whose `meta.json` stays unreadable** (wrong permissions, say) makes every session's drain exit 2 until it is mended. It is named each time. A damaged file, one that is there and is not JSON, still counts as the legacy session's, as before.
2. **D27 is narrowed to almost nothing, not closed by a lock.** A takeover between `setName`'s second read and its rename is still lost by the rename; the takeover's own look before it prints catches that when it comes first.
3. **The first `status.read` after a server start reads every log.** The command waits 4 seconds, then reads review by review as without the route. The server keeps what it counted. This was not measured at 5,000 reviews.
4. **For each ask the route lists each review's folder** for reply files and stats them. B6 says two reads for each review. It writes `review.json` only when it first counts, or after a change, a review with something ready.
5. **A server older than the route** answers 404, and the command reads as before. `SERVICE_CONTRACT` is not raised for it.
6. **Node's `fetch` cannot be used for a signed request:** it sends `sec-fetch-mode`, which the server refuses.

## Proof

One Linux machine, Node 24.24.0, Chromium, tests as root. Final code: `ab486785`; only the test index and this record came after it.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change | 7,126 tests: 7,088 passed, 2 failed, 36 skipped |
| `npm run gate:unit` on the final code | 7,157 tests: 7,119 passed, 2 failed, 36 skipped; lint passed; no helper left running |
| `status_truth`, `cp1_walk`, `end_review`, `agent_replies`, Chromium, on a fresh build | 38 passed, 0 failed |
| Processes with `lahe.js` and `serve`, before and after the final runs | 0 and 0 |

The two failures are the same before and after, and are root's: `heal.test.ts` "cannot be read once stable" and `sites_styles.test.js` "an error while answering a style".

One run of the gate, on `d9307eb8`, also failed `second_server.test.js`, "in the moment the first one is told to stop". It is finding 3 of CLI-1. It passed 6 of 6 alone, and the final gate passed it. One look for running servers during the comparisons showed 1; it had ended by the next look.

### Broken on purpose

Each change was made in a copy of the tree, the tests run, and the line put back.

| Rule | Change that fails a test |
| --- | --- |
| U1, `--review` of another session | let through |
| A closed session | drained |
| A queued drain from before a takeover (6) | let through |
| D12 | page text left at the top; no label |
| V2 | takeover does not ask who listens; any request id lifts the refusal |
| D27 | the takeover is not held; the rename does not read again |
| D26 | an unreadable review is not named; an unreadable `meta.json` is not named |
| The ledgers | marked before the commit; `woke` for `drained`; a request marked with no handoff number |
| D38 | `session list` folds the log |
| `status.read` | an `Origin` is let in; browser headers; the raw secret; the signature; the Host; the time window; a used nonce; the reply's signature is not checked; a token in the answer; each review asked one by one; a drain reads every `meta.json` |

The Host and the window failed no test at first, because an earlier layer refuses those requests too. A test of the check itself was added.

## Old against new

The commit this branch starts from against the new code. Made-up state folders of 1 to 40 reviews with random items, replies, drafts, ended reviews, takeovers, closed sessions and Library requests; a few with a log that is a folder, so that it cannot be read. 15 command lines on each: every form of `status` and `session list`. Compared: exit code, both outputs, the ledgers and the `--seen-file`. Times "ago", ports and the temp path were swapped for words.

| Run | Pairs | The same | Differences |
| --- | --- | --- | --- |
| 300 folders, no server, before the two owner's commits | 4,500 | 4,408 | 92, all D26 |
| 40 folders, a server of its own on each side, the same | 600 | 600 | none |
| 100 folders, no server, with the route and the words (`3e7c24da`) | 1,500 | 1,181 | 273 the words alone, 43 D26, 3 D26 on `--review` |
| 60 folders with servers, the same | 900 | 900 | none |
| 30 folders, no server, final code | 450 | 334 | 78 the words alone, 37 D26, 1 D26 on `--review` |
| 20 folders with servers, final code | 300 | 300 | none |

**Shown to fail,** on 8 folders (120 pairs) each: one space less on the `items` line, 24 pairs differ; `woke` written for `drained`, 51 differ, 30 of them beyond the words. A third change, the order of two fields under `page`, proved nothing: the drain takes one of the two out.

No D38 difference showed: `review.json` gave the same counts as the log in every folder. A test holds that rule.

## Counted file calls

`test/unit/cli/status/cost.test.ts` and `status-read.test.ts`, eight reviews in the session. Whole-file reads of the state folder's review files; looks (`stat`) were not counted.

| Command | 500 reviews | 5,000 reviews | Spec's old count |
| --- | --- | --- | --- |
| A drain, no server | 500 `meta.json`, 8 logs | 5,000 `meta.json`, 8 logs | 803 and 5,303 reads |
| `session list` | 500 `meta.json`, 500 `review.json`, no log | 5,000 and 5,000, no log | 4,598 and 43,298 reads |

With a server and the route, a drain reads the `meta.json` of its own session only, and a plain `status` over 300 reviews with nothing open asks `review.read` once, for the one review that has work.

## Old test cases accounted for

None moved, none dropped. Three were edited (departure 10). New: 30 cases under `test/unit/cli/status/` and `session/`, and `skill_drain_unread.test.js`.

## Line counts

| New | Lines | Old file | Lines, from |
| --- | --- | --- | --- |
| `status/drain.ts` | 307 | `commands/status.js` | 100, 1,718 |
| `status/run-status.ts` | 302 | `commands/session.js` | 88, 467 |
| `status/read-reviews.ts` | 189 | | |
| `status/library-requests.ts` | 150 | | |
| `status/which-reviews.ts` | 147 | | |
| `status/machine-lines.ts` | 143 | | |
| `status/status-text.ts` | 138 | | |
| `status/drain-line.ts` | 116 | | |
| `status/status-args.ts` | 98 | | |
| `status/served-at.ts` | 94 | | |
| `status/ended-ledger.ts` | 78 | | |
| `status/open-items.ts` | 51 | | |
| `status/service-list.ts` | 42 | | |
| `session/run-session.ts` | 182 | | |
| `session/session-rows.ts` | 136 | | |
| `session/session-args.ts` | 121 | | |
| `session/take-over.ts` | 45 | | |
| `server/signed-ask.ts` | 88 | | |
| `server/http/status-route.ts` | 93 | | |

## Not run

- `npm run gate` as one command, `check:menubar`, `check:layer` (stale until `dist/` is rebuilt), the rest of the browser suite, Firefox, WebKit.
- Anything on a Mac or on Windows. `menubarLines` ran only against the made-up `launchctl`.
- The route on a server with thousands of reviews, and on a loaded machine.
- The comparison with a silent server. `commands_on_a_silent_server` covers it, and passed unchanged but for departure 10.

## Follow-ups

- Finding 1: the server could tell an unreadable review's owner from its log, and the drain name it only to that session.
- One review index for `status/` and `reviews/` after CLI-4.
- `status --session` with the route could read quiet reviews from the disk too (departure 4).

## To delete at cleanup

- Nothing in the repository.
- `.tsbuild/` and `test-results/` in the checkout, both ignored by git.
- Seven git worktrees of the build machine's clone, in its scratch folder, and there also: copies of the old and new trees, the comparison and break scripts and their reports. In its temp folder: the `lahe-cmp-*` folders. The machine is thrown away.
