---
read-when: Reviewing or merging slice SV7b (the start, the timers and the stop of the server) of the TypeScript migration, or starting CLI-1.
---

# SV7b: the start and the stop

## Needs the orchestrator before the pull request

- **D6 is in.** I found one way in which it would have left a person with no server, and closed it: a copy of a state folder has the id and the `service.json` of the first one, so a server on the copy would have been refused while the first one ran. `service.json` now says which folder it belongs to (departure 1). If you still doubt D6, revert `39515844`, after N3; that was tried and applies.
- **N3 is the owner's, not decided, and is in as the last code commit** (`4a89bc00`). To hold it out, revert that one commit. That was tried: it applies and the tests around it pass.
- **Read line by line:** `main.ts`, `loading.ts`, `listeners.ts`, `one-server.ts`, `beat.ts`, the change of `addresses.ts`. Security review: `listeners.ts`, `one-server.ts`, `kept-proof.ts`.
- **New sentences a person can see:** D6's, as the spec has it, and `--origin needs --review` (question 6, settled). No other sentence changed.
- **After a revert,** run `npm run docs:tests` again: the test index names the tests of N3 and D6.
- **The readable 413 is still held out.** `dist/` does not change: nothing of the browser's was touched.
- **Run `npm run gate`,** and on the Mac: the checks under "Not run".

## After the review

- **N3 is held out** by the commit "Keep .lahe refused after a start until the first check, until the owner has answered". To bring it back, revert that commit and run `npm run docs:tests`.
- **D6 counts only a process of this account.** The security review showed that another account could answer on the old port with the old values, and so refuse a start on every port.
- **The question of D6 follows no redirect and reads 64 KB at most.** An endless answer took 2 GB of memory in its one second.
- **The three silences of N2** can take up to ten minutes, not a minute and a half, when port 80 is silent too. Left so, and written down in `server-sites.md`.
- **On the Mac:** the tests with a real `::1` pass, and so does `check:menubar`.

## Outcome

`src/server/main.ts` is the server's entry, and `src/service/index.js` hands on its seven names. D1 and D3 are carried over; D5 (N2, H3), D6, D7 and D8 are built.

| Commit | What |
| --- | --- |
| `8e9ec546` | `beat`, `pages-port`, `health-probe`, `layer-script`, `ready-reading`; `mend` (D7) |
| `1118f8ba` | `listeners`, `loading`, `ready-report`, `server-parts` |
| `cd0f7f58` | `main.ts`, `direct-start.ts`, the forwarder, the harness; posts that wait are stored in a stop |
| `39515844` | D6 |
| `8a863e35` | Ctrl-C and a closed terminal (D8) |
| `adc149fa` | N2 and H3 |
| `c4a7e43a` | Tests for three gaps found by breaking things on purpose |
| `fe26531f` | Docs |
| `4a89bc00` | N3, alone |

## What a person or an agent will notice

- A second server on one state folder refuses, and names the port of the first.
- A torn or missing `service.json` mends itself within 15 seconds.
- `.lahe` pages no longer say "not registered" after one slow check, or while nobody can tell yet.
- Ctrl-C and a closed terminal end `lahe serve` with exit code 0, where the signal used to end it.
- `lahe serve --origin` without `--review` is refused.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | `service.json` has a new field, `state_dir`, the folder's real path. D6 asks nobody when it names another folder or is missing | The copy of a folder, above. The file is 600 and holds tokens already; `health` does not say the path. A server from before this slice has no such field, so D6 never refuses because of one |
| 2 | D6 asks twice, within the one second, and compares `started_at` with the file | A server that was told to stop closes its ports before it can answer again, so one that is just ending is never the reason. A server that says "starting" has another start time than the file, so it proves nothing either |
| 3 | A file that names this process's own number is no other server | After a crash or a boot the new process can have the old one's number |
| 4 | The beat keeps the repair's log rule: one line for each reason, 256 in all, until a restart. The spec's forgets a reason once the step works | The brief: where they differ, the repair's was seen to work |
| 5 | A tick that comes while a beat runs returns at once. The spec's waits for the running one | The same |
| 6 | A stopped beat begins no further step | Otherwise the icon's rebuild could start inside a stop |
| 7 | In a stop, the reviews are let go after the waiting requests, not before | A post that is carried out needs them. E1 has it the other way round |
| 8 | The clocks start just before the door opens, not after | Nothing after the door may fail |
| 9 | A second `SIGHUP` does not end a stop at once. A second `SIGTERM` or `SIGINT` does | A terminal that closes sends `SIGHUP` more than once by itself, and the last beats would be lost again |
| 10 | The forwarder copies the exports into an ordinary object | `helper_contract_preload.js` replaces `probeHealth` on it, and a module's own object is read-only |
| 11 | `configuredPagesPort` and `LOAD_SLICE` are not exported; `ServerParts` has `deps` and `touched` | Nothing uses the first two. The others have a caller in `main.ts` |
| 12 | `mend` looks at the file's time and size first, and reads only a file that changed | It holds every review: 1 MB at 5,000 |
| 13 | An error of an open port is a log line | Found while building. The listener for start errors was used up by the first one; a second would have ended the process |
| 14 | The layer's file is looked at before it is read | A rebuild between the two was taken for the file that was read, and never served |

**Written first, tested second.** I drafted the modules while the baseline ran, then wrote their tests and broke each check to see a test fail. N2 and H3 were test first.

### Test files changed beyond the spec's list

| File | Why |
| --- | --- |
| `library_timer_flag` | It replaced `tick` on a forwarder, which the new entry does not read. It now makes the real steps fail |
| `menubar` 13 | The same. It now watches for the icon check's first read |
| `review_killed_between_writes`, `service_helper` | They ran the old path as a program. One constant each |
| `test/helpers/cli_preload.js` | "The layer is missing" is now a read that fails, and it has a stop that never ends |

`beat_steps` and `failed_start` are two of the repair's three files. `commands_on_a_silent_server` is unchanged and passes.

## The order of the start

`docs/ongoing/code/server.md` has the table: each step, and what goes wrong when it comes too early.

| Step | Held by |
| --- | --- |
| Folder in a checkout; the Stop hold | `server_start_order`; `stop_holds` |
| The layer before the ports | `failed_start` |
| D6 before anything is written | `second_server` |
| The folder's id before the ports | `server_start_order` |
| The ports before the reading; the reading before the door; the holders before the door | `helper_starting` |
| Secret and named reviews, then `service.json`, then the marker, then the wish to stop | `server_start_order`, which records the writes of a real start |
| Not waiting for the address checks | `addresses` |
| Clocks before the door | `failed_start` "at its last step" |

No test can show harm from the old page servers being stopped sooner, or the menu bar's look ahead: they only take time.

## D6 on a slow machine

| Case | Result |
| --- | --- |
| Answers after the second is over | starts |
| Held still by a signal (a real process) | starts |
| Says "starting" | starts |
| The number belongs to another program, the port to nobody | starts |
| Crashed; ending, four times in a row, as a login item starts it | starts |
| A copy of the folder | starts |
| Two in one instant, one port | one serves, the other says so and exits 0 |
| Two in one instant, two ports | at least one serves. Both can: neither has written the file yet, as today |

What is left: a server that is told to stop after it answered twice. The new one is refused, and there is no server for a moment. launchd starts a login item again after ten seconds, systemd after two, Windows within a minute. A command says that the server exited.

## The stop

It waits for the requests that stood at the door when the ports closed: one a turn, and no new ones can come. Bodies that are half sent are broken off with their connection. Then it writes `service.json` and `windows.json`, and only then waits for the ports and the name server to report. A second `SIGTERM` or Ctrl-C ends it at once.

## What CLI-1 starts from

- `ready-reading.ts` has `findReady` and `readyOrNull`, with two fields the spec's does not have: `state_dir`, and with N3 `lahe_proved_on`.
- `health-probe.ts` also has `askHealth`, one question with a signal and no wait for "starting".
- `serve()` rejects with `PortTaken` for the pages port and `::1`: `code`, and `pagesPort` or `null`.
- `serve` still gets `restart` from `serve.js` and does not read it.
- `cli_preload.js`: `LAHE_TEST_NO_LAYER`, `LAHE_TEST_ENDLESS_STOP`.

## Findings

1. **A signal in the first milliseconds** after `lahe serve listening` is printed still ends the process as the system does: the command has not begun to listen for it. No request has been handled by then, so nothing is lost.
2. **The projector's timer goes on after a stop,** as before. It never holds the process open. Only tests that start several servers in one process have it.
3. **N3 takes up to 30 seconds, not 15,** to confirm or end an old proof: the name check waits for the port-80 check.
4. **H3 has no end when `.lahe` was refuted:** a page at a `.lahe` address is then told nothing, as the spec says, and not that it is not registered.

## Broken on purpose

Each change was made in a copy of the tree, the named test run, and the line put back. Every one fails a test now. Three failed none at first, and got a case: the always-on self-stop, the folder's id in the first answer, and the word to the Library and the menu bar.

"Failed" counts the lines Node prints for failed cases, so a case inside a group counts twice.

| Change | File | Failed |
| --- | --- | --- |
| layer read after the ports | `main.ts` | 2 |
| a failed start keeps its ports | `main.ts` | hangs, ended by the run |
| a failed start keeps the folder held | `main.ts` | 1 |
| a failed bind keeps the first port | `listeners.ts` | 2 |
| any error of ::1 is no IPv6 | `listeners.ts` | 1 |
| no ::1 stops the start | `listeners.ts` | 7 |
| pages on every address | `listeners.ts` | 3 |
| api on every address | `main.ts` | 2 |
| no line for a port error | `listeners.ts` | 1 |
| a step is not caught | `beat.ts` | 8 |
| two beats at once | `beat.ts` | hangs, ended by the run |
| a stopped beat goes on | `beat.ts` | 1 |
| the icon is checked by every server | `main.ts` | 1 |
| D6 not asked | `main.ts` | hangs, ended by the run |
| D6 one answer is enough | `one-server.ts` | 2 |
| D6 any folder id | `one-server.ts` | 2 |
| D6 any start time | `one-server.ts` | 2 |
| D6 a copy of the folder counts | `one-server.ts` | 2 |
| D6 a dead process counts | `one-server.ts` | 1 |
| D6 no answer is a proof | `one-server.ts` | 7 |
| D7 not in the beat | `main.ts` | 1 |
| D7 over a live process | `ready-file.ts` | 1 |
| D7 into another folder | `ready-file.ts` | 1 |
| D7 over a file it cannot read | `ready-file.ts` | 1 |
| D7 reads it at every beat | `ready-file.ts` | 1 |
| D8 the last beats are not written | `main.ts` | 4 |
| D8 SIGINT as before | `serve.js` | 2 |
| D8 SIGHUP as before | `serve.js` | 3 |
| D8 a second signal waits | `serve.js` | hangs, ended by the run |
| D8 a second SIGHUP ends it | `serve.js` | 2 |
| the Stop hold is not asked | `main.ts` | 1 |
| any always-on start passes the hold | `main.ts` | 1 |
| the marker goes before service.json | `main.ts` | 3 |
| service.json before the reading | `main.ts` | 3 |
| the door open at once | `main.ts` | 2 |
| the holders after the door | `main.ts` | 1 |
| no folder id before the ports | `main.ts` | 1 |
| an origin with no review | `main.ts` | hangs, ended by the run |
| the self-stop does not know it always runs | `main.ts` | 1 |
| the log does not reach the Library | `main.ts` | 1 |
| N1 .lahe always answered | `main.ts` | 2 |
| N2 one silence | `addresses.ts` | 2 |
| H3 says no | `page-addresses.ts` | 1 |
| H3 for every origin | `page-addresses.ts` | 1 |
| N3 without the mark | `kept-proof.ts` | 1 |
| N3 another port | `kept-proof.ts` | 1 |
| N3 a silent first check keeps it | `addresses.ts` | 1 |
| N3 handed on unconfirmed | `addresses.ts` | 2 |
| N3 with no name server | `addresses.ts` | 1 |
| the stop does not wait for the door | `main.ts` | 2 |
| files written before the waiting requests | `main.ts` | 1 |
| the reviews let go before the waiting requests | `main.ts` | 1 |
| the Library, or the menu bar, not told of a stored event | `server-parts.ts` | 1 each |

## Proof

One Linux machine, Node 24.24.0, Chromium. Tests ran as root. Final code: `4a89bc00`; only documents came after it.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`6545ef12`) | 6,781 tests: 6,743 passed, 2 failed, 36 skipped |
| `npm run gate:unit` on the final code | 6,858 tests: 6,820 passed, 2 failed, 36 skipped; lint passed; no helper left running |
| The ten browser specs of the brief, Chromium, on a fresh build | 23 passed, 0 failed, 0 skipped |
| Processes with `lahe.js` and `serve`, before and after | 0 and 0 |

The two failures are the same before and after, and are the ones root has: `heal.test.ts` "cannot be read once stable" and `sites_styles.test.js` "an error while answering a style". `npm run build:layer` gave the committed bytes.

Runs of my deliberately broken copies left four servers behind. I stopped them by their own numbers.

## Old against new

The base commit `6545ef12` against the final code. The scripts are outside the repository.

| What | Compared | Result |
| --- | --- | --- |
| Starts | 60 made-up folders: 0 to 300 reviews; damaged, torn and missing `meta.json`, logs, `sites.json`, `session.json`, `windows.json`, `service.json`, ids and secrets; old page-server records; `install.json` with and without the options; a Stop marker. 55 became ready, 5 were refused | exit, output, `health`, the marks of the order and 10,872 files: no difference but the field `state_dir` in 55 files |
| Requests during a start | 6 folders of 2,500 reviews, 50 requests of 10 kinds each, as the ports open | 300 answers and the order they came in: no difference |
| Stops | 40 random moments, two pages posting, each of the three signals | New: 5,695 answered posts, none lost, 40 tables that parse, no window's last beat missing, all exit 0. Old: none lost either, but the last beat missing 54 times, and the signal as the end for Ctrl-C and a closed terminal |

**Shown to fail:** `Vary` left out, 37 of 50 answers differ; the body's review id first, 5 of 50; `service.json` before the sites are read, 14 differences in 8 folders; the window holders never read, 5 in 8.

The torn `service.json` is written over at the start, as before. The mending in the beat was not part of the comparison: tests hold it.

## Counted file calls

One process, made-up folders, calls on the state folder. "Looks" are stats of every kind.

| What | 500 reviews, old | new | 5,000 reviews, old | new |
| --- | --- | --- | --- | --- |
| A start: reads, looks | 523, 2,035 | 527, 2,040 | 5,021, 20,039 | 5,025, 20,043 |
| A beat with nothing changed: reads, looks, writes | 0, 899, 0 | 0, 900, 0 | 0, 897, 0 | 0, 898, 0 |
| 20 `health` | 0 | 0 | 0 | 0 |

## Old test cases accounted for

| Old file | Cases | Now |
| --- | --- | --- |
| `pages_port_choice` | 3 moved | `server/system/pages-port.test.ts`; the old file is a header |
| `review_write_hardening` | 3 moved | `server/http/layer-script.test.ts`; the same |
| `beat_steps` | 7 moved | `server/system/beat.test.ts`; one new case runs the beat of a real server |
| `failed_start` | 5 stay | how the missing layer is made changed |
| `library_timer_flag` 2, `menubar` 13, `harness_service` 298 | stay | above |
| `server/sites/addresses.test.ts` | the case of one silence | three silences |

New: `second_server`, `server_start_order`, `server_stop`, `server_parts`; under `server/`: `system/beat`, `listeners`, `one-server`, `pages-port`, `http/layer-script`, `store/ready-reading`, `sites/kept-proof`, and cases in `ready-file`, `addresses`, `page-addresses` and `dispatch`.

## Line counts

`src/service/index.js` had 890 lines and has 7.

| File | Lines | File | Lines |
| --- | --- | --- | --- |
| `main.ts` | 379 | `system/listeners.ts` | 168 |
| `server-parts.ts` | 137 | `system/beat.ts` | 81 |
| `ready-report.ts` | 86 | `system/health-probe.ts` | 51 |
| `direct-start.ts` | 67 | `system/one-server.ts` | 29 |
| `loading.ts` | 39 | `system/pages-port.ts` | 13 |
| `store/ready-file.ts` | 179, from 124 | `store/ready-reading.ts` | 92 |
| `http/layer-script.ts` | 55 | `sites/kept-proof.ts` (N3) | 27 |

## Not run

- `npm run gate` as one command, `check:menubar`, the rest of the browser suite, Firefox, WebKit.
- macOS and Windows: the login item at login and after a kill, the menu bar app, port 80, a `.lahe` page through a restart, a sleep and a wake.
- **`::1`.** This machine has no IPv6 at all. `ipv6_twin_taken` skips here, and the new listener tests put `127.0.0.2` in its place. Run both on a Mac.

## Follow-ups

- `docs/ongoing/ARCHITECTURE.md` still says that the server lives in `src/service/`. That is so for no slice any more; it is one edit for the finishing slice.
- `addresses.ts` has 498 lines with N3, 484 without. It was 479.

## To delete at cleanup

- `test/unit/pages_port_choice.test.js`, `test/unit/review_write_hardening.test.js`: headers only.
- `.tsbuild/` and `test-results/` in the checkout (gitignored).
- In the build machine's scratch folder: a clone of the base commit, copies of the tree with broken checks, the comparison scripts, their made-up folders and logs. The machine is thrown away.
