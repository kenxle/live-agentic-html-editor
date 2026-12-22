---
read-when: Reviewing or merging half SV2a (the event log, wake feed, review.json writer, self-stop, old page servers and address checks, rebuilt under src/server) of the TypeScript migration.
---

# SV2a: the log, the wake feed, self-stop and addresses, rebuilt under src/server

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/`.** `targetSlug` left the normalizer, so `check:layer` fails until then.
- **Two board rows** the orchestrator decisions ask for, not written here: SV4 wakes for a stored ready event that has no wake line yet; `stopLeftovers` is retired in a later release.
- **The port 80 forward and `.lahe` on a real Mac.** Every check ran against stand-in ports and lookups.
- The board row `LAHE-library-quiet-close-no-self-stop` still names `src/service/self_stop.js`. It was left alone.

## What changes for a person or an agent

- The event log is never cut. A half line is ended with a newline by the next write and its bytes stay. The helper log says so in new words.
- A wake feed that ended in half a line gets the next line on a line of its own.
- A post that cannot be written reports nothing stored.
- An address check that runs out of time is "no answer": a proved port 80 is kept through two, and the next check comes in 30 seconds. Two new reasons in `lahe status`, `service.json` and the helper log.
- A command whose state folder's token cannot be read no longer blames `--state-dir`.
- A leftover page server that is slow to answer is asked again at the next start instead of being written off.

## Outcome

Done. `log`, `wake_feed`, `review_writer`, `self_stop`, `static_servers` and `addresses` are rebuilt as strict TypeScript: `store/helper-log`, `event-log`, `review-writer`, `sessions/wake-feed`, `system/state-id`, `self-stop`, `sites/static-servers`, `folder-pages`, `addresses`, plus `finishLastLine` in `store/state-dir`. Each old path is a forwarder listed in the manifest. `targetSlug` is gone.

## Departures from the spec

1. **Section 5 and section 1 disagree on the forwarders.** Section 5 says each old path is writable; section 1 gives `wake_feed.js`, `review_writer.js` and `addresses.js` a plain `require`, which is read-only. Section 1's statements were used, and the forwarder test writes only to the paths with two modules. No caller or test writes to the three.
2. **`.lahe` does not settle on arrival.** It settles on the lookup's answer, the deadline or `close`. Settling on arrival leaves the lookup still running, so a check made right after would read it as stuck. A name the server saw counts even if the lookup never comes back.
3. After a refused port 80, a silent check replaces the reason with "did not answer the check in time". The verdict is off either way.
4. A wake line's revision is made `null` before it is keyed. Before, a missing revision was added again after a restart.
5. A recorded pid that is not a positive whole number gets no request and no signal. Zero and negative pids signal a whole process group.
6. `docs/ongoing/DOC_STYLE_BUILD.md` named `static_servers.js` for code that serves files. It now names `page_routes.js`, where that code is.
7. `test/unit/server_forwarders_sv2a.test.js` is a new file beside SV2b's.
8. B68's old case ("the walk calls neither `readdirSync` nor `readFileSync`") was not written: the section on what changed replaced it.

## Old tests

127 cases, as section 5 maps them: 39 moved, 5 dropped, 83 stayed. The five dropped are the four `targetSlug` cases and `printedOrigin`. Stayed cases edited:

- `projection_review_json.test.js`: the symlink is planted in the review's own folder.
- `compact_draft_history.test.js`: the one message's words.
- `catalog_reader.test.js`: one call passes `spellingsOf(file)`. The spec did not list it.
- `addresses.test.js`: the dead `pages:` option is gone.

No browser spec changed.

## Lines

| | Files | Lines |
| --- | --- | --- |
| Old | 6 | 2,050 |
| New modules | 9, and 23 lines in `state-dir.ts` | 1,724 |
| New TypeScript tests | 9 | 2,125 |

## Proof

- **Baseline**, before any change: `npm run gate:unit`, 4,495 tests, 4,457 pass, 0 fail, 36 skipped, 2 todo.
- **Final** `npm run gate:unit`: 4,567 tests, 4,529 pass, 0 fail, 36 skipped, 2 todo. 225 seconds.
- Browser, Chromium, one command: `rail_hold`, `helper_restart_holds`, `rail_durability`, `agent_replies`, `stable_addresses_sites`, `catalog_library`. 45 passed, 0 failed, 35 seconds, on a bundle built from this code.
- A real helper on a temp folder: `lahe status` left a half line in its log byte for byte.
- `lahe.js serve` processes: 0 before, 0 after.
- Linux, Node 24, tests run as an ordinary user. This commit adds only this record.

## Old against new

The old modules from `bbb3d474` and the new ones, on the same input, with one fixed clock. No difference.

| What | Count |
| --- | --- |
| Event log: the five fixture logs posted in batches of 1, 7 and all: answers and file bytes | 15 files, 36,444 events |
| `since` at cursors: every one on the small logs; on the two over 2,000 events, the last 600 and every 100th before | 2,810 |
| `read` of a fixture log cut at a random place | 500 |
| Wake feed calls of the three kinds: lines, file bytes, `read` | 300 |
| `review.json` from the fixture logs | 5 |
| Coverage of a file by a record, against random records (4,611 covered) | 20,000 |
| A folder's pages and entry page, over the checkout | 314 |

Shown to fail on a rule broken on purpose: numbering off by one stopped it at the first append, and dropping the URL encoding stopped it in coverage. The script is not in the repo.

## What was seen red, and what was not

Each new test file first failed on the missing module. The event log's tests were also run against the old `log.js`: the new rules failed there and the carried ones passed. The other files' new rules were not run against their old modules.

## Commits

`f0768370` holds only the rename of the log injection test; its content is in `6d3ddae4`. `473d4fb9` has one lint error in a test, fixed in `c269540d`.

## Not run

- The full browser suite, Firefox and WebKit.
- `npm run gate` (`check:layer` needs the rebuilt `dist/`).
- macOS and Windows. Only a Mac can show the pf forward, the `.lahe` resolver, and a `tail -f` host waking on the feed under BSD `tail`.

## Failures on the Mac and on GitHub, and their causes

| Failure | Cause | Fix |
| --- | --- | --- |
| `folder-pages.test.ts` on a Mac | The test wrote `B.html` and `b.HTML`, which are one file there | Different letters |
| `catalog_kept_rows.test.js`, file system calls | A session folder that moved in the last two seconds is read again, so the count followed how long the setup took | The test sets the folders' times back |
| `review_files.test.js`, file system calls | The helper's 15-second timer looked at reviews inside the counted request (160 calls a round) | The test runs without the timer |
| `helper_not_replaced.test.js` on GitHub, no `service.json` | A defect older than this slice: `startHelper` and `lahe serve --restart` took any helper that answered on the port as their own, also one for another state folder. The process they had started stayed behind and took the port later | Both now say the port belongs to another state folder, and stop the process they started. Two tests in `always_on.test.js`, seen red |

## Follow-ups

- `catalog_requests.js` still has its own copy of `finishLastLine`, until SV5.
- A disk that fills in the middle of a post can leave a stored ready event with no wake line (the SV4 row above).

## To delete at cleanup

- `src/domain/target-slug.ts`: emptied to its header.
- `test/unit/domain/target-slug.test.ts`: emptied to its header.
- `.tsbuild/` and `test-results/` in the checkout (gitignored).
- In `/tmp`, left to the system: `lahe-smoke.sh`, one temp folder from that run, the comparison's scripts in the session's scratchpad.
