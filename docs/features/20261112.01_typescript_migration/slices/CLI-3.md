---
read-when: Reviewing or merging slice CLI-3 (lahe monitor and the Codex watcher) of the TypeScript migration, or starting CLI-6.
---

# CLI-3: one monitor for a session, and it ends only for the reasons its host knows

## Needs the orchestrator before the pull request

- **Read line by line:** `src/cli/watch/`, the two old command files, `monitor-holder.ts`, `handed-over.ts`, and the changes of `liveness.ts`, `agent-sessions.ts`, `sessions-seen.ts` and `review-owners.ts`.
- **`dist/`** needs no rebuild for this slice: no contract, domain or browser file changed. `check:layer` was not run.
- **To say yes or no to:** departures 1 to 4 below.
- **No commit of the owner's words.** Section B9's table has no sentence for this part. The new sentences are listed under "What a person or an agent will notice".
- **Run `npm run gate`.** Three browser specs were run.
- **Try on a Mac:** `ps -o etime= -o stat=`, and Codex's real queue.

## Outcome

`lahe monitor` and the Codex watcher are typed modules. They call `drain()` themselves. The options of `runStatus` that existed only for the monitor are gone, with `watchedOwners` and `saidByALook`.

| Commit | What |
| --- | --- |
| `ab676b99` | `monitor-holder.ts`: a live monitor, or another program with its number |
| `5430ec3f` | D30 |
| `1e9f9d0a` | D24 |
| `c179dc47` | `watch/`, the old files over it, D23, D25, D36, the unread review |
| `950b306a` | One look for another monitor less at the start |
| `b113681e` | Docs, the pictures, the test index |

The monitor and the Codex modules are one commit: the old two files called each other.

## What a person or an agent will notice

- A dead monitor no longer refuses the next one, and a slow one no longer lets a second start. Stopping a monitor with a signal takes its heartbeat along.
- The rail says "Agent listening" for two minutes after a monitor handed work over. The Library says "working", and a session does not move without a question, for ten. Pictures: `shots/cli3-just-woken-before-light.png`, `-before-dark`, `-after-light`, `-after-dark`. The dot beside "Lahe" is the difference.
- A Library request made right after a hand-over no longer expires as "nobody is there".
- A monitor ends with 0, 4, 5 or 6 only.
- Codex gets fewer repeated wakes.

**New sentences.** The spec gives none for these, so they are mine:

| When | Sentence |
| --- | --- |
| A session record, the list of told items, or a whole look could not be read | `lahe monitor: <why>. Still watching; this is said once.` The ending is the one a silent helper has today |
| The wake line could not be written | `lahe monitor: the line that says work is waiting could not be written: <why>. Still watching; this is said once.` |
| Codex was cut off (in the watcher's log) | `Codex was given the wake, and nobody can tell whether it took it (<why>). Feedback remains pending, and Codex is asked again in 5 minutes.` |
| A slow `codex queue --help` | `codex queue --help timed out: no answer within 20 seconds` |
| A watcher that was replaced (log) | `lahe monitor: this Codex watcher was replaced` |

A review that could not be read has today's line, letter for letter: `lahe status: review <id> could not be read just now (<why>), so what waits in it is not listed. Run this again`. No sentence of section B3 changed.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | `ps` that does not answer in 5 seconds means **held**. B4's code falls back to 45 seconds then | With a slow `ps` and a stale heartbeat a second monitor would start by slowness alone. 45 seconds are left for where `ps` cannot say at all |
| 2 | A zombie holds nothing (`ps` is asked for the state too) | The system still answers for its number, so in a container that collects no processes a killed monitor would have held its session for ever |
| 3 | A Codex start waits 80 seconds for the lock, B10 says 40 | The watcher keeps the lock while Codex has its 60 seconds. With 40, slowness alone would refuse a re-arm |
| 4 | A watcher that is not ready after 40 seconds is left running, and is not ended as today | A slow machine is not a broken one. The heartbeat keeps a later one from doubling it |
| 5 | `review-owners.ts` has `unread()`. The spec does not list that file | It is where a monitor learns that a `meta.json` could not be read |
| 6 | `sessions-seen.ts` and `agent-sessions.ts` read the note too | The Library and the rail get what they know of a session there |
| 7 | The rail's poll reads the note only when there is no heartbeat file | A pinned test allows 15 file calls for a poll, and it had 15. When a relaunched monitor was killed by force within the two minutes, the rail says so at once, as today |
| 8 | Two modules more: `told-items.ts`, `watched-reviews.ts` | The spec names no home for the two |
| 9 | Signatures: `runWatch` and `startCodexWatcher` take seams; `beat()` answers the other monitor too; `noteHandOver` takes the clock; `handedOverWithin` takes the note; `Ran` has words where B4 has `null`; `probeThread` is `probeDaemon`, for it never used the thread | Tests pass the clock in, and one read of the heartbeat does for two questions |
| 10 | The watcher runs from `src/cli/codex_monitor.js`, not from `codex-worker.ts` | The check for processes that tests left behind looks for that path |
| 11 | At the start, a line "is closed; no longer watching it" is printed only for a closed session | Today it was printed also for one that had changed hands |
| 12 | `menubar_cli` V23 also reads `watch/` | B7 says so for each part |

## What CLI-6 starts from

- `commands/monitor.js` parses and calls `runWatch` or `startCodexWatcher`. It hands `writeNow` in as standard output, so that a line that was not written is noticed. Keep that.
- `codex-start.ts` names `src/cli/codex_monitor.js`. When that becomes a forwarder, move the entry and change `test/helpers/temp_helpers.js` with it.
- `watched-reviews.ts` reads the list in `service.json` (D34). `monitor_cost` 215, 235 and 242 go with it.
- `src/cli/index.js` adds `--codex` when Codex's variable is there.

## Findings

1. **Two monitors, what is left.** Both must start within the same few file calls, and one must then stall between its last look at the heartbeat and its line. A lock would close it and could leave a session unwatched. Written down in `cli.md`.
2. **An item that was answered and comes back at the same revision** wakes its agent again, when other work was told in between. That is today's behavior; the comparison holds `delivered.json` to it.
3. **V2's rule about a younger process is still not in `take-over.ts`.** `isListening` looks at the number only, so a takeover can be refused because of another program. `monitorHolds` is there now. The brief keeps `src/cli/session/` closed to me.
4. **The alarm on the rail** counts from the hand-over: an agent that died is called out up to one look (15 seconds) later than today.
5. **A session record that stays damaged** keeps its monitor waiting for good, having said so once. D25 asks for that. The rail says that nobody listens.

## Proof

One Linux machine, Node 24.24.0, Chromium, tests as root. Final code: `950b306a`; only docs came after it.

| Check | Result |
| --- | --- |
| Unit suite before any change | 7,255 tests: 7,217 passed, 2 failed, 36 skipped |
| Unit suite on `b113681e` | 7,314 tests: 7,276 passed, 2 failed, 36 skipped; no process left running |
| Lint, both times | passed |
| `rail_agent_liveness`, `agent_replies`, `catalog_library`, Chromium | 34 passed, 0 failed |
| Processes before and after the final unit run | servers 0 and 0, Codex watchers 0 and 0 |

The two halves of `gate:unit`, lint and the unit suite, ran side by side both times, not as the one command. The two failures are the same before and after, and are root's: "a page that cannot be read once stable is tried again on the next call" and "an error while answering a style is a 404 and one helper-log line, not silence".

### A real monitor and a real server

One monitor at the usual 15 seconds ran for 617 seconds on the final code. Its server was stopped for 100 seconds, started, held still with `SIGSTOP` for 132, let go, stopped and started again.

- It never ended, and its heartbeat was never older than 14.9 seconds.
- A second monitor was tried at the start, with no server, and with the server held still. It was refused with 4 each time.
- A comment posted to the server woke it after 7 seconds, with 0 and one line. Its other output was the one sentence that the server did not answer.
- Relaunched, it waited on the item that it had told. A new revision, posted a moment before the server was stopped, woke it from the disk.

### Broken on purpose

31 changes, each in a copy of the tree. All 31 make a test fail, three of them because a monitor never ends (the test's own limit). Two were missed at first, because a second layer stood behind the check: that second look is now gone, and two tests were added.

| Rule | Change |
| --- | --- |
| M2, M3 | no timer; a second monitor may start; the age of the process is not asked; 45 seconds for everybody; a slow `ps` frees the session; a zombie holds |
| M4, M5 | no look before the hand-over; the other's heartbeat is written over; a signal leaves the heartbeat |
| M6, M7, M8 | no second look at who owns the session; an unreadable list of told items reads as empty; the items of an unread review are forgotten; marked before the line; a reader that is gone is waited for |
| M9 | no note; a note of another handoff counts; the rail believes it for ten minutes |
| M10, M11 | a failed look ends the monitor; an unread `meta.json` is passed over; an unread review is not said; work is handed over for an unread session record |
| C1, C2 | any text is a conversation id; a replaced watcher goes on, or hands over; the handoff of an added session is not compared; nobody asks who owns the session before Codex is asked |
| C4, C5 | cut off counts as refused, or as taken; asked every 15 seconds; a live process loses its lock |
| D30 | the path is not quoted |

## Old against new

Commit `5b63ba67` against the final code, in this process, each side on its own folder with one clock. 30 random steps in a run: comments, new revisions, answers, endings, takeovers, closing and opening again, Library requests, new reviews, an agent's drain, and monitors on one or two sessions, some with an old handoff number. Compared after each step and at each look: both outputs, the exit code, `monitor.json`, `delivered.json`, `activity.json` and both ledgers. A run is compared up to its first difference.

| Runs | Monitors | The same | Differences |
| --- | --- | --- | --- |
| 2,000, everything readable | 8,705 | 1,989 | 11, all D24: a Library request made right after a hand-over lives on |
| 800, with a log or a session record that cannot be read for a while | 3,319 | 238 | 560 D25, 2 D24 |

In no run did either side wake an agent for items that it had all been told of at that handoff.

**Shown to fail,** 60 runs each: one space less in the wake line, 56 differ; `drained` written for `woke`, 41 differ. A third change, no second look at who owns the session, was **not** noticed: no takeover falls into a look here. Two unit cases hold it.

D23, D30 and D36 do not show in this comparison: it has one process, no path that needs quotes, and no Codex. Their tests are in `test/unit/`.

## Counted file calls

A quiet look, eight reviews in the session (`cost.test.ts` holds the new numbers).

| | Old, 500 | Old, 5,000 | New, 500 | New, 5,000 |
| --- | --- | --- | --- | --- |
| Whole files read | 32 | 32 | 32 | 32 |
| `lstat` | 375 | 375 | 375 | 375 |
| Listings, `stat`, writes | 1, 17, 1 | the same | 1, 17, 1 | the same |
| `meta.json` read | its own 8 | its own 8 | its own 8 | its own 8 |
| The first look: files read | 534 | 5,034 | 535 | 5,035 |

The test counts 31, not 32: its folder has no server file.

A look asks `ps` only when the heartbeat is another live process's.

## Old test cases accounted for

| File | Moved | Stayed |
| --- | --- | --- |
| `monitor_command` (19) | 12, to `watch-args`, `run-watch`, `monitor-holder` | 7. Four of them speak to the monitor through a made-up `status`. Their rig now gives the drain's answer instead; the assertions are unchanged |
| `monitor_sessions` (9) | 9, to `watch-args`, `run-watch` | none; the file is empty |
| `codex_monitor` (15) | 7, to `codex-worker`, `codex-start`, `watch-args` | 8, unchanged |
| `lean_agent_output` | 5, to `watch-loop` | the rest. **Dropped:** a drain line that the monitor cannot read |
| `monitor_cost` (12) | | 12, unchanged |
| `status_command`, `status_catalog` | | all. Where they ran `status` as a monitor, they now call `drain()` as one |

`test/unit/cli/watch/` has 78 cases, the moved ones among them. New cases also in `monitor-holder`, `handed-over`, `command-block` and `sessions-seen`.

## Line counts

| New | Lines | Old file | Lines, from |
| --- | --- | --- | --- |
| `run-watch.ts` | 220 | `commands/monitor.js` | 39, 664 |
| `watch-loop.ts` | 204 | `codex_monitor.js` | 18, 282 |
| `codex-start.ts` | 170 | `status/run-status.ts` | 246, 299 |
| `watch-set.ts` | 157 | | |
| `codex-registry.ts`, `codex-worker.ts` | 131 each | | |
| `codex-queue.ts` | 120 | | |
| `watch-args.ts` | 109 | | |
| `monitor-holder.ts` | 60 | | |
| `told-items.ts` | 52 | | |
| `handed-over.ts` | 39 | | |
| `wake-line.ts`, `watched-reviews.ts` | 33, 30 | | |

## Not run

- `npm run gate` as one command, `check:layer`, `check:menubar`, the rest of the browser suite, Firefox, WebKit.
- Anything on a Mac or on Windows. A real Codex.
- The 40 seconds of a watcher that does not get ready (departure 4): read, not run.
- A computer that sleeps with a monitor running.

## Follow-ups

- The check for processes that tests left behind sees servers and Codex watchers, not a plain `lahe monitor`. Three from my deliberately broken copies were found by hand and stopped.
- Finding 3: `monitorHolds` in `take-over.ts`.
- The rail could tell a reused process number too, with a memory of `ps`'s answer.

## To delete at cleanup

- `test/unit/monitor_sessions.test.js`: only a comment is left in it.
- One git worktree of the build machine's clone, in its scratch folder, and there also: copies of the trees, the comparison, break, count and picture scripts and their reports. In its temp folder: `lahe-real-*`, `lahe-shot-*`, `lahe-count-*`, `lahe-cmp-*`. The machine is thrown away.

## After the review

The orchestrator read every module and every changed line, and joined main (nothing conflicted).

- **Departures 1 to 12 are accepted.** Number 4, a slow Codex watcher left running, is right: its heartbeat keeps a second one out, and ending it would throw away work because the computer is slow.
- **Finding 3 is mended here.** `agentIsThere` in `monitor-holder.ts` asks whether the process with a monitor's number is that monitor. `lahe session takeover` and `lahe review` of a page that another session owns ask it. Where nobody can say (Windows), the agent counts as there, so the person is asked.
- On a Mac: 1,990 unit tests of the commands, sessions, store and Library, 0 failed, with the real `ps`; `rail_agent_liveness`, `agent_replies`, `catalog_library`, `cp1_walk` and `ac1_walk` in Chromium, 39 passed; `check:menubar` passed; `check:layer` current.
- A watcher from before this slice, which was running on that Mac, reads the new lock file as an error and tries again. The new code reads the old lock.
- Not tried: Codex's real queue; a sleep.
