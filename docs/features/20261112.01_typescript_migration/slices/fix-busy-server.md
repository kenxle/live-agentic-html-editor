---
read-when: Reviewing or merging the repair that keeps commands from waiting for ever on a busy server, or carrying it over into SV7b and CLI-1.
---

# The busy server: D1, D3 and D20 in the old files

## Needs the orchestrator before the pull request

- **Nothing to rebuild.** No file of the layer or the Library page changed, so `dist/` stays as it is.
- **The owner's yes to the new sentences**, in the table below. They are in the D20 commit, because silence was the fault.
- **Two choices to look at:** `install` and `uninstall` stop when the server is silent, and a server that says `starting` gets two minutes, not 12 seconds. Both are under "Choices and departures".
- **The merge with the other builder.** In `src/service/index.js` the 15-second timer is now a list, `beatSteps`, with one entry for each step. `src/service/catalog_actions.js` was not touched.
- The test index page (`npm run docs:tests`) was not made again.

## Changed by the orchestrator

`install` and `uninstall` go on when a login item runs the silent helper, as they did before, and wait up to a minute for the service manager to end it. The table below says that they stop. That is now so only for `install` with no login item. The two steps SV6b had wrapped by itself use the list of the beat.

## Outcome

Three commits, in the order asked: D1, D3, D20. Each passes its own tests. A fourth mends the teardown of a new D1 test.

- **D1.** The layer's file is read before a port is bound. Each thing a start takes says how to give it back, and a start that fails gives back all of it: the ports, the folder, the name server, the timers. The process then ends with exit 1 and the reason.
- **D3.** Each step of the 15-second beat is caught by itself, with one log line for each reason. The next beat runs all of them.
- **D20.** Every request a command makes has 4 s a try and 12 s for the tries together. The numbers are in one place, `LIMITS` in `src/cli/ask_helper.js`. A test sets them through `test/helpers/cli_preload.js`; there is no switch for them in the product.

## What a person or an agent will notice

- A command on a busy server ends after 12 to 16 seconds and says why. It never ended before.
- `lahe status` and the drain still print the work then, from the disk.
- A monitor keeps watching through a silent server, however long that takes.
- `lahe serve` with a missing build ends at once, and the ports are free.
- With a server that answers, nothing changes.

## Each command on a silent server

"Before" was run on the old code with a real server held by `SIGSTOP`, and ended after 25 or 45 seconds, except where it says "read".

| Command | Before | Now | Exit |
| --- | --- | --- | --- |
| `status` | waited for ever | reads the disk, says so on standard error | 0 |
| the drain (`status --json --quiet`) | waited for ever | the same | 0 |
| `monitor`, work on the disk | waited for ever | wakes | 0 |
| `monitor`, nothing new | waited for ever in its first look | says it once, looks again, wakes when work comes | goes on |
| `session list` | worked: it asks the server nothing | the same | 0 |
| `session takeover`, `reopen` | changed the session, then waited for ever | asks first, stops with the session as it was | 1 |
| `session close`, the last one | worked: closed it, left the server up | the same. If the server goes silent between its two questions, the close stands too (that part is read, not run) | 0 |
| `library`, with and without `--session` | waited for ever | stops, closes the session it had made | 2 |
| `library serve` | stopped, through `lahe review` | the same | 1 |
| `library answer`, `reply`, `hook`, `style`, `session name`, `menubar` | ask the server nothing (read) | the same | |
| `serve`, `serve --restart` | waited for ever | stops, the old server stays | 1 |
| `review retire` | waited for ever | stops | 2 |
| `review`, `write`, `add` of a new page | stopped after its tries | the same | 1 |
| `review` of another session's file | waited for ever | stops | 1 |
| `install` | removed the login item, then waited for ever (read) | stops before anything is touched | 1 |
| `uninstall` | removed what it had set up, then waited for ever (read) | stops before anything is touched | 1 |

With the real limits, seven commands at once on one held server: 13.7 to 14.1 seconds each, with the start of Node.

**A server that answers after 5, 15 and 60 seconds.** After 5: the second try has the answer, and the command goes on. After 15 or 60: the command has stopped with the words above, nothing was started, stopped or half done, and the next run goes on from there. A `review retire` that the server got and answered too late is still carried out; running it again gives the same time. "Late but answers" is tested for `takeover`, `library`, `retire`, `serve` and a drain, by letting the server go once the first try has failed.

## Every new sentence

| Where | Before | Now |
| --- | --- | --- |
| `session`, `library`, `serve`, `review retire`, `install`, `uninstall` | nothing, for ever | the helper on 127.0.0.1:N is there and did not answer (3 tries, the last one TIMEOUT). It was left running, so run the same command again |
| the same, a server that is starting | nothing | the helper on 127.0.0.1:N is still starting. It was left running, so run the same command again |
| `status` and the drain, standard error | nothing | lahe status: the helper on 127.0.0.1:N is there and did not answer (TIMEOUT), so this was read from the disk. A reply it has not taken in yet can still be listed as waiting. |
| `monitor`, standard error, once | nothing | lahe monitor: (the same) Still watching; this is said once. |
| `status`, a review's `live` line | page last seen unknown (no helper is running, so nothing is tracking it) | page last seen unknown (the helper did not answer just now) |
| `status`, the `pages` lines | (would have said) port N is taken by another program | the helper did not answer just now, so where it serves pages is not known. Run this again |
| `serve --restart`, `add`, a server that goes silent before it is stopped | something is answering ... cannot identify as its own helper; refusing to replace an older helper whose process identity cannot be verified | the first sentence of this table |
| `add`, a server it started that is slow to identify itself | gave up after 10000ms waiting for ... this run started | the same, and: It may only be slow, so run the same command again |
| `helper.log` | (none) | the look at the reviews again failed: `<reason>` |
| `helper.log` | (none) | further failures on the 15-second beat are not logged until the helper restarts |

The lines when a server answers, or when none is there, are as they were. So are the exit codes.

## Choices and departures

| Choice | Why |
| --- | --- |
| `takeover` and `reopen` ask the server before the session changes. After the wait the command looks again whether an agent is listening | Otherwise the session has changed hands and the agent never gets its handoff number |
| A server that says `starting` is waited for up to two minutes by `takeover`, `reopen`, `library`, `serve`, `retire`, `install` and `uninstall` | It answers each request in time. The old code waited for it and went on, and 12 seconds would turn a slow start into a failure. Two minutes is X5's number. `add`, `review` of a new page and `session close` keep their 12 seconds |
| `install` and `uninstall` stop when the server is silent, before the login item is unloaded | Unloading stops the server it runs, and a silent server is never stopped. SV1's B123 counted a silent one as "was running" and went on. The price: with another program on the port that takes connections and says nothing, `uninstall` refuses too, until that ends |
| 12 seconds is one allowance for all the reads of a command, and of a monitor's look | Hundreds of reviews, or several sessions, must not each wait it out. Only time without an answer counts |
| A monitor's look tries three times, like every command | One rule. A look then takes at most 16 seconds, inside the heartbeat's 45 |
| Any status code is an answer for the commands that waited for ever before | A program that is not Lahe and says 500 is told apart at once, as before |
| `probeHealth` always has a limit now, 5 s | It is only for a loop that waits for a start. No command uses it any more to learn whether there is a server |

## Other timers

Looked at: every timer in `src/service/` and `src/server/`.

| Timer | Found |
| --- | --- |
| the 15-second beat | mended (D3) |
| the reply timer (`projector.ts`) | **mended.** Each review was caught, but not the question "does somebody still have it open", asked an hour after the last ask. A throw there had no one to catch it and would have ended the server. Nothing reachable throws there today; the review now stays on the timer, with one log line |
| the stall clock, the self-stop, the address checks, the window table, `service.json`, the pandoc and `.lahe` waits | sound: caught, or nothing in them can throw |
| the Library's reader, its "one look at a time" | sound: the next look starts after one that failed |
| the icon's rebuild, its "one at a time" | sound |
| the menu bar's first look at all reviews (`summary.js`, `warm`) | left. A throw ends that one look with a log line, and the app's own polls do the rest |

## Counted work

The old code and the new one side by side, on a made-up folder of 60 reviews. Calls on the state folder and requests, for one process.

| What | Before | Now |
| --- | --- | --- |
| a start, 16 idle seconds with one beat, a stop | 223 file reads, 1,155 stats of both kinds | the same, call for call |
| a drain, 3 reviews | 3 requests | the same requests and folder calls, and 19 fewer program files loaded |
| a plain `status`, 60 reviews | 61 requests | the same |
| four looks of a monitor, 3 reviews | 12 requests | the same |
| `session list` | no request | the same |

`uninstall` asks once more than before. The last case of `commands_on_a_silent_server.test.js` pins the requests, and passes on the old code too.

## Proof

On the final code (`e5c7323b`), Linux, Node 24.24, as root:

- **`npm run gate:unit`: 6,286 tests, 6,248 passed, 2 failed, 36 skipped.** The baseline before any change: 6,251 tests, 6,213 passed, 2 failed, 36 skipped. The two failures are the same: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404". Both take the permissions of a file away, which root ignores.
- **Browser, Chromium** (on `a0e94076`; only one line of a unit test came after it): `catalog_library`, `library_stable_address`, `menubar_summary`, `rail_status` and `ac1_walk`: 20 passed, 0 failed, 1 skipped (it was skipped by the spec itself). `npm run build:layer` gave the committed bytes.
- **The new tests on the old code:** `failed_start` hangs or keeps its ports in 4 of its 5 cases, and the fifth guards what already worked. `beat_steps` fails 6 of 7. `commands_on_a_silent_server` fails 18 of 22: `session list`, `session close`, `library serve` and the count of requests pass. Thirteen of the 18 hang and are ended by the test. The other five (the limits, `install`, `uninstall`, the drain that is asked again, the long start) need the new limits, which the old code does not have. The new case of `projector.test.ts` fails.
- **Processes** with `lahe.js` and `serve` in their command line: 0 before, 0 after.

## Old tests that changed

- `helper_starting.test.js`: its bare `probeHealth` call now gives a limit of a minute, because the default is 5 seconds.
- `test/helpers/helper_contract_preload.js` also skews `findAnswering`, which the commands ask now.
- `projector.test.ts` got one new case. No assertion of an old case changed.

## Findings

- **On a silent server a drain can list work that was answered.** The disk knows a reply only once the server has taken it in. The same is so with no server today. The sentence says it. A monitor can wake for such an item.
- **`helper_up` is `false`** in the JSON for a server that is there and silent. The field's meaning did not change here.
- `lahe write` creates its Markdown file before it finds out that the server is silent, and then says "nothing was written", which means the review. As before.
- `lahe review` of a new page on a silent server makes and closes a session, and renders a Markdown page, before it finds out. As before.

## Follow-ups

- D21: a start still has 15 seconds, and then says "did not start" of a server that may be up a second later.
- CLI-3 (D23): with `--interval` above about 30, the heartbeat still goes stale between looks.
- SV7b and CLI-1 take over the three new test files.
- One line in the skill's troubleshooting page, that "did not answer" means run it again. The sentence says so itself, so the skill was left alone.

## Not run

macOS and Windows, launchd and `systemd` (`install` and `uninstall` ran with a stand-in for the service commands), Codex's queue against a silent server, the whole browser suite, Firefox and WebKit.

## To delete at cleanup

- The branch `claude/busy-server`, once merged.
- Nothing in the repository. The build machine's own scratch files, a second worktree of the base commit among them, go with it.
