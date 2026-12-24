---
read-when: Reviewing or merging slice CLI-1 (how every command finds, starts and stops the server) of the TypeScript migration, or starting CLI-2, CLI-4 or CLI-5.
---

# CLI-1: there, busy, or not there

## Needs the orchestrator before the pull request

- **Read line by line:** the eight modules in `src/cli/server/`, and the changes of `add.js`, `review.js`, `serve.js`, `session.js`, `library.js`, `install.js` and `status.js`. Security review: `ask-server.ts`, `find-server.ts`, `stop-server.ts`.
- **The last code commit, `005c9a30`, is the owner's words** for a `service.json` that is torn or missing. One revert takes it out; that was tried, and the tests around it pass. Run `npm run docs:tests` after it. `9bafe19c` is the same commit, put in too early and taken out again by `d26c4707`: a docs mend had to come before it, and nothing may be rebased here.
- **Three things that go beyond the spec, to say yes or no to:** what a command says and does when the folder's server runs on another port (departure 1), `lahe install` moving such a server (departure 2), and the bind that is still tried when a connection hangs (departure 3).
- **On the Mac:** the list under "Not run". The first one matters most: `lahe review` with the port-80 forward on and no server running.
- **Run `npm run gate`.** `dist/` does not change: nothing of the browser's was touched.

## Outcome

There is one start, one stop and one way to ask who is on the port. The three starts and the three readings of `service.json` in the old commands are gone, `ask_helper.js` is a forwarder, and every old command calls `src/cli/server/`.

| Commit | What |
| --- | --- |
| `51ad3606` | D39: fifty logs are looked at again |
| `64e08993` | The eight modules with their tests |
| `07bae912` | Their tests use the shared port picker |
| `b69d6b5e` | The old commands over the modules; D20 to D22, D33 |
| `39846e7f`, `d3e46ab4` | Docs |
| `f842abac`, `c269a07c` | Tests for three gaps found by breaking things on purpose; one test made independent of the last commit |
| `005c9a30` | The owner's words, alone |

## What a person or an agent will notice

- A start has 40 seconds, and up to two minutes while the server says that it is starting. After that it is left running: "the helper has not answered within 40 seconds. It may still be starting: run the same command again".
- A program that is not a helper is named at once: "port N is taken by something that is not a lahe helper. Free it, or use --port <n>". `add` and `review` took 15 seconds and said something else.
- When this folder's helper runs on another port: "the helper for this state folder is already running on port M, so a second one was not started: two would write the same files. Run the same command with --port M to use it". At once, and before a session, a page or a review is changed.
- `lahe install --port N` stops the folder's helper on its old port first. When the install fails, a helper is started on the port where it was.
- `lahe install` finds out who holds the port before it takes the old login item out, not after.
- A process that ends during a start of `add` or `review` is known at once, as it was for the others.

No sentence of section B3 changed.

## A slow server in every way in which a command stops, replaces or starts one

"Test" names where it is shown: E is `cli/server/ensure-server`, S `stop-server`, C `last-close`, F `find-server`, Q `commands_on_a_silent_server`, P `server_on_another_port`, A `always_on`.

| The server | Start or replace (`ensureServer`) | Stop (`stopServer`) | Last close | `install`, `uninstall` |
| --- | --- | --- | --- | --- |
| answers late | waited for, 4 s a try, 12 s in all (F, Q) | the same | the same | the same |
| says `starting` | two minutes, then "is still starting", left (E, F) | not stopped (S) | stays, with the wish to stop later | two minutes; then as silent |
| answers once, then not | not replaced (E) | asks again itself, so not signalled | stays, with the wish (C) | not stopped without a login item |
| holds the port, says nothing | nothing is started or stopped (E, Q) | not signalled (S) | stays, with the wish (C, Q) | refused; with a login item, the service manager ends it (Q) |
| is a stranger | named at once (E, F, P) | nothing to stop (S) | "closed", nothing said of a server | refused before anything is touched (P) |
| is another folder's | "uses a different state folder" (E, A) | not signalled (S) | not signalled | refused |
| of this folder, on another port | none is started, the port is named (E, P) | stopped where it is | as on its own port | moved (P) |
| the same, silent or starting | none is started (E) | not signalled | stays | refused; with a login item it goes on |
| comes up after the 40 seconds | left running; the next run finds it (E) | | not asked: it gets the wish only | |
| was replaced by another command meanwhile | the new one stays (E) | not signalled | | |

**D6 with a login item.** A test plays launchd with a stand-in that starts the server again whenever it ends. `lahe install` over a server on another port: one start was enough, because the old server was gone before. `lahe serve --restart` names the port. Before this slice the first waited its whole two minutes and undid itself.

**What is left.** Two commands that start in the same instant on two ports can still have two servers: neither has written the file. That is as SV7b left it. Two commands that replace one old server in the same milliseconds both send it the signal, and a second signal ends it at once, without storing the posts that wait at its door. The page sends them again. Before, the second command could also stop the new server; now it cannot.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | `ensure-server.ts` looks for this folder's server on another port before it starts one. It also starts none when that one is silent or starting | D6 came after the spec. The server itself starts beside a silent one, because it must not leave a login item with nothing. A command can say "run it again" |
| 2 | `install` stops the folder's server on whichever port it is, and puts it back there | The same. Otherwise the new item's server is refused every ten seconds until the install gives up |
| 3 | `portTaken`: when a connection hangs, the port is bound for an instant after all. The spec counts it as taken | B11 says that a connection can hang with nobody there, and to ask by the bind then. A wrong "taken" would stop `lahe review` from ever starting a server |
| 4 | `command.ts` and `clone.ts` are in `src/cli/server/`, not in `src/cli/` | `src/cli/` still holds CommonJS files, so an ES module there does not compile. CLI-6 moves them up |
| 5 | `LIMITS`, one object that can be written to, in place of `TRY_MS` and `TOTAL_MS`; `anyAnswer` stays; `findAnswering`, `silence`, `createPatience` stay | The repair's. Its tests shorten the limits, and `status` and `monitor` use the last two |
| 6 | A stranger takes two odd answers, a quarter of a second apart. A program that does not speak HTTP is one too | One 503 from something in between is not proof, and a pinned test (`always_on`, V52) has that case |
| 7 | `Stopped` has a fifth state, `silent`, with its port; `stopServer` takes the server that was judged | "Failed" and "left alone because it is busy" lead to different things. The quiet moment takes up to ten seconds, and the server can be another one after it |
| 8 | `Ensured` has `because` in place of `unanswered`; `spawnServer` is not exported, `replaceServer` is; `EnsureOptions` has `found` and `serveArgs` and no `force` | `add` has its own words for two of the reasons. `serve --restart` says whose page it interrupts between the look and the stop |
| 9 | `LastClose` has a fourth state, `failed`. `askLaterStop` does not exist: `review` calls `stop-ask.ts` | A server that did not stop within a minute fails the command (V4). It would have been a second name for one call |
| 10 | `findServer` has no `session` option | Nothing used it; the log lines stay as they were |
| 11 | `src/server/system/one-server.ts` exports `runsAsUs` | The rule "not permitted is not ours" is there once. One word in a file outside the list |
| 12 | One wording for an older contract in `helper.log`: `add`'s | The two said the same. Nothing prints the other one |
| 13 | `serve --restart` on another folder's helper says "uses a different state folder", and the sentence about a process that ended is the one of the other commands, with the port in it | X2; one start has one set of words |
| 14 | `session takeover` and `reopen` find a stranger or another folder's helper before the session changes hands. `review retire` sends its secret to neither | The repair did so for a silent one only |
| 15 | A failed `lahe review` leaves the wish to stop when a page or the Library keeps the server | It uses `last-close.ts` like `session close`. Without the wish nothing would stop it |
| 16 | The last close leaves the wish too when `service.json` cannot be read, and says nothing of a server. It asks no question when a login item is installed | Nobody can say whether there is a server. A new one takes the wish away |
| 17 | `test/unit/menubar_cli.test.js` 166 reads `src/cli/server/` as well | B7 asks for it |

**Not test first throughout.** I drafted the modules while the baseline ran, then wrote their tests. Those found two mistakes: a program that answered only `{"ok":true}` passed for the server on record when there was no file, and a second command stopped the server that a first one had just started. Every check was then broken on purpose (below).

## What CLI-2, CLI-4 and CLI-5 start from

- **All three:** `findServer` for a look, `ensureServer` for a server, `stopServer`, `readyOrNull`. `streamsOf` and `stateDirFrom` are in `server/command.ts`. `whyUnusable` has the sentence for every server that cannot be used.
- **CLI-2:** `session.js` keeps `startHelper` and `stopVerifiedHelper` as thin adapters, because a dozen test files and `library.js` call them. `status.js` still reads `service.json` itself, for the list of reviews. `silence` and `createPatience` are for it and for the monitor. `signed-ask.ts` can use `askOnce`; it does not hand on the headers of the answer yet, which a signed answer needs.
- **CLI-4:** `add.js` reads the list in `service.json` in one place, `reviewsHeld`, until D34. `add.startHelper` stays for one case of `always_on`. `findServer` calls a program that answers `{"ok":true}` ours, as X2 says; B5's row about the token is still to do.
- **CLI-5:** `install.js` has `portOfOurs` and `stopOurHelper`. Its `portAnswers` and the look at port 80 are as they were. `portAnswers` says "free" when a connection hangs, and `portTaken` asks the port then.
- **CLI-6:** `health-probe.ts` cannot go: `one-server.ts` uses `askHealth`. `probeHealth` has no command left.

## Findings

1. **A start that comes up after the command gave up** has no session, when `lahe review` made the session itself. Its wish to stop is taken away by the server as it starts, as any old wish is. So that server stays until the next session closes. Before, it was the same after 15 seconds.
2. **`session close` says "left running for an open review page" when no server runs,** if a page was seen in the last two minutes. As before.
3. **`second_server.test.js`, "in the moment the first one is told to stop",** failed once in six runs here, with other test files side by side. It is finding 1 of SV7b: a signal in the first milliseconds after "listening". The file it tests did not change in that part.
4. **A copy of a state folder with the same port** still counts the first folder's server as its own, for everything but a stop: the id is the same.

## Broken on purpose

51 changes, each made in a copy of the tree, the named tests run, and the line put back. Every one fails a test. Three failed none at first and got one: a start beside a silent port, a process left behind for another folder's server, and a login item taken out for a stranger.

| Rule | Changes |
| --- | --- |
| X3, a stop | start time not compared; a copy of the folder counts; "not permitted" counts as ours; another folder's is stopped; not only the judged server; nothing in the log; no wait for the process; a silent one is signalled |
| X2, X4, who it is | another folder's is ours; one odd answer is enough; silent is none; starting is ours; starting gets no more time; any server is on record |
| X1, asking | no limit on a try (hangs, ended by the run); the last try cut short; an endless answer is kept; arguments in the log; not HTTP is asked again; a refusal is asked again |
| X5, a start | a late one is ended; starting gets no more time, spawned and through the item; an exit is not noticed; started beside a silent port; the child is left for another folder's server |
| D6 | not looked for; a silent one does not count; a dead process counts; a copy counts; one answer is enough |
| X6, X7 | the hold is not asked before a stop; a newer one is replaced; another clone's item is restarted; an open page does not keep it; no quiet moment; its code is not looked at |
| X8 | always on is stopped; installed is stopped; the Library does not count; a page does not count; no wish is left; no wish when the file cannot be read |
| X9, D39 | the port is bound; a hang is taken; every log again |
| The old commands | `add` writes beside a server elsewhere; `takeover` changes the session first; `install` leaves that server, forgets its port, takes the item out for a stranger |

`server_on_another_port.test.js` on the old code: 15 of its 17 cases fail.

## Proof

One Linux machine, four processors, Node 24.24.0, Chromium, tests as root. Final code: `005c9a30`; only this record came after it.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`fb133b82`) | 6,856 tests: 6,818 passed, 2 failed, 36 skipped |
| `npm run gate:unit` on the final code | 6,944 tests: 6,906 passed, 2 failed, 36 skipped; lint passed; no helper left running |
| `helper_contract_layer`, `always_on_stale_replace`, `helper_restart_holds`, Chromium, on a fresh build | 5 passed, 0 failed, 0 skipped |
| The tests of `cli/server` and three files around them, with 24 busy processes beside them | 76 passed, 0 failed |
| Processes with `lahe.js` and `serve`, before and after | 0 and 0 |

The two failures are the same before and after, and are the ones root has: `heal.test.ts` "cannot be read once stable" and `sites_styles.test.js` "an error while answering a style". `npm run build:layer` gave the committed bytes. The browser run was on `9bafe19c`, whose source files are those of the final code.

## Old against new

`fb133b82` against `b69d6b5e`, whose source files are the final ones without the last commit. 200 made-up states with real servers, seven commands on each: `add`, `review`, `library`, `session takeover`, `session close`, `serve --restart`, `serve`. A state is a mix of: no server, a dead one on record, current, older contract, newer contract, older than its code, another folder's, a stranger, held still by a signal; a page open; always on; a login item of this clone or another; the Stop hold; a damaged or missing `service.json`; a second session; a review of the page; the server on another port. Compared: exit code, both outputs, whether the first server still runs and who answers, `helper.log`'s lines about asking and stopping, the sessions, the page, the wish, the service manager's calls.

| 1,400 pairs | |
| --- | --- |
| The same | 1,261 |
| D22, a stranger | 64 |
| D6, the folder's server on another port | 10 |
| One wording in `helper.log` for an older contract (12) | 40 |
| Another folder's helper: `serve --restart`'s sentence (13), and `takeover` before the session changes (14) | 11 and 11 |
| `session close`: no question to an installed server, the wish when the file cannot be read (16) | 2 and 1 |
| Not explained | 0 |

No exit code differs. 39 of the 64 took 15 seconds or more before, by their own words.

The script first counted 86 more pairs as different: it did not take the time out of the second and later lines of the log. I mended that and judged the kept results again, not run again.

**The last commit** was compared by itself on 70 pairs with a damaged or missing file: 44 the same, 22 with the new words, 4 as above.

**Shown to fail:** another folder's server taken as ours, 7 of 14 pairs unexplained; the hold not asked before a stop, 19 of 28; one space more in `session close`, 16 of 18.

D21 and D39 cannot show here: no start took longer than 15 seconds. Tests hold them. D20 was in the old files.

## Counted file calls

One command process beside a running server; calls on the state folder. The old numbers are first.

| Command | 500 reviews: reads, looks | 5,000 reviews: reads, looks |
| --- | --- | --- |
| `library` | 9, 19; 9, 19 | the same |
| `session takeover` | 10, 38; 9, 38 | the same |
| `session close`, not the last | 3, 23; 3, 23 | the same |
| `add`, a new page | 508, 2,052; 509, 2,051 | 5,008, 20,052; 5,009, 20,051 |

Each asks `health` as often as before. A wait for a quiet moment that lasts its ten seconds looks at every log once and then at 50, five times, where it looked at every log six times: about 5,250 looks at 5,000 reviews in place of 30,000. That line is worked out from the pinned case, not run at that size.

## Old test cases accounted for

| Old file | Cases | Now |
| --- | --- | --- |
| `helper_kept_on_failed_ask` | 343 moved | `cli/server/ask-server.test.ts` |
| `session_start_exit` | 41 dropped, 45 moved, 24 edited | 45 is in `cli/server/stop-server.test.ts`; 24 has D22's sentence. It stays the same kind of case, and an exit is tested in `ensure-server` |
| `helper_starting` 94 | edited | `findServer` |
| `helper_contract_preload.js` | rewritten | It changes `health` as it reaches the command, in one place |
| `menubar_cli` 166 | edited | departure 17 |
| `commands_on_a_silent_server` (22) | unchanged | all pass |

New: 70 cases under `test/unit/cli/server/`, 17 in `server_on_another_port`, 2 in `torn_service_json`, 2 in `quiet-moment`.

## Line counts

| New | Lines | Old file | Lines, from |
| --- | --- | --- | --- |
| `ensure-server.ts` | 277 | `commands/session.js` | 467, 748 |
| `ask-server.ts` | 232 | `commands/add.js` | 1,477, 1,584 |
| `find-server.ts` | 109 | `commands/serve.js` | 337, 411 |
| `stop-server.ts` | 58 | `ask_helper.js` | 7, 283 |
| `last-close.ts` | 58 | `commands/review.js` | 677, 690 |
| `port-holder.ts` | 48 | `commands/library.js` | 433, 440 |
| `command.ts` | 46 | `commands/status.js` | 1,718, 1,729 |
| `clone.ts` | 8 | `commands/install.js` | 816, 814 |

`quiet-moment.ts` has 62 lines.

## Not run

- `npm run gate` as one command, `check:menubar`, the rest of the browser suite, Firefox, WebKit.
- **On the Mac, at the checkpoint:** `portTaken` on the pages port with the port-80 forward on, with a server there and without; `lahe install` over a loaded item, plain, with `--port`, and one that fails; `serve --restart` through the real launchd, whose ten seconds between two starts are inside the forty; a laptop that sleeps during a start.
- Windows and a real `systemd`: a stand-in answered for the service manager.
- "Not permitted" with a real process of another account: the tests run as root, so `process.kill` was replaced for that case.
- A load of 40 to 60. The busy run above reached about 15 by the system's own one-minute average.

## Follow-ups

- Two commands that replace one server in the same moment (above). A lock in the state folder would end it. Not worth one yet, I think.
- Finding 1: the server could keep a wish that is younger than its own process.
- Finding 2, with CLI-2.

## To delete at cleanup

- Nothing in the repository.
- `test-results/` and `.tsbuild/` in the checkout, both ignored by git.
- In the build machine's scratch folder: clones of the base and of this branch, three copies for the broken checks, the comparison scripts and their reports. In its temp folder: about 3,000 folders named `cmp-*` and four named `cnt-*`. The machine is thrown away.

## After the review

Read line by line and joined with main, which has B12b and the two replay repairs. A security review ran its own programs against both sides.

**Mended,** each case seen failing first in `ensure-server.test.ts`:

- **A server is proved again before a command trusts it.** The old `add` compared the start time with `service.json` after every start. The new code did so only for a server that it had started itself. A program that took the port after the command's first look got the CLI secret and a review's token. Now `ensureServer` asks for the proof whenever it made the look by itself, and when another server has replaced the old one meanwhile. It waits 20 seconds for it (`LIMITS.identifyMs`): the server writes a damaged `service.json` again within 15.
- **An old `service.json` no longer makes a stranger "the helper for this state folder".** `ourServerElsewhere` now wants the start time to agree and the process to be there, as the server's own check does.

**Held out:** `005c9a30`, the words for a `service.json` that cannot be read, by the commit "Keep today's words for a service.json that cannot be read until the owner has answered".

**Left, and older than this slice:**

- *For CLI-4 and CLI-6:* a program that is on the port from the start and answers `{"ok":true}` still gets the CLI secret from `review retire`, and with a copied contract number and a late start time a review's token from `lahe review`. Ask for `isOnRecord` before any request that carries a token or the secret. Signing the two routes is the real answer.
- *For CLI-4 and CLI-5:* text of another program reaches the terminal as it is: `health.api` in `serve.js`, the `detail` of a refusal, and the address in `review.js`. Print them through the escape that `helper-log.ts` has.
- A program that repeats the start time of a dead server, while its process number now belongs to another program of the same person, gets that program ended. It needs a number that was used again.

**On a Mac:** the pages port behind a real port-80 forward is told right: a connection hangs there, and the bind after one second says taken. A free port says free at once.
