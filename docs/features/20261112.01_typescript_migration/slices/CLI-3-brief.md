---
read-when: You are the cloud builder of slice CLI-3.
---

# Brief: build CLI-3, how `lahe monitor` and the Codex watcher wait for work and wake an agent

You build slice CLI-3 of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `CLI-3.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV7-CLI-spec.md` beside this file. Read its part B whole, part C, and "Decisions of the orchestrator" at its end, which win over the sections above them.

Build part **CLI-3**: `src/server/sessions/monitor-holder.ts` and `handed-over.ts`, then `src/cli/watch/`, with `commands/monitor.js` and `codex_monitor.js` over it. The order of the steps is in section B11, the shapes in section B4.

The spec was written before CLI-1 and CLI-2 were built. Where a line number or a name no longer fits, find the code by what it does. `docs/ongoing/code/cli.md` says what is there. In short: `findServer` for a look, `ensureServer` for a server; `streamsOf`, `stateDirFrom` and `CLONE` are in `src/cli/server/` until CLI-6 moves them; `drain()` in `src/cli/status/drain.ts` answers data and a `commit()`. Your branch starts from CLI-2 as the orchestrator joined and mended it, a little before it is merged. Two parts of it are held back by commits named "Hold ..." and "Keep today's words ...": leave them held.

The orchestrator reads every new module and the change of each old command line by line.

Things to look at:

- **The monitor is what wakes every agent.** Its one line, its exit codes and the moment it ends are the contract with four hosts. A waiting item must always wake its agent, and must never wake it twice for the same revision under one handoff.
- **Call `drain()` itself, not the command.** Today the monitor runs `commands/status.js` and reads its printed lines. When you are done, the options that exist only for that go: `markEndedDelivered`, `deferDelivery`, `reviewOwners`, `patience`, `onSilent` and `suppressActivityTouch` of `runStatus`, `watchedOwners`, and `saidByALook`. A drain and a monitor never disagree about what waits. **A review that could not be read is said by the monitor too**: today `watchedOwners` answers `unknown: () => []`, so one whose `meta.json` cannot be read is passed over in silence. Say it once for each start, and go on watching.
- **`monitor_cost.test.js` stays as it is and passes.** A look at an idle session costs what it costs today: no `meta.json` is opened that did not change, and the number does not grow with the reviews on the machine.
- **D23:** the heartbeat has a timer of its own, a dead process's number does not hold a session, a signal takes the heartbeat along, and of two monitors that start at once at most one ends. Two monitors on one session must be impossible to get by slowness alone.
- **D24:** an agent that was just handed work is there: "agent listening" for two minutes on the rail, ten minutes for the question before a session moves. Pictures of the rail before and after, light and dark, go in `slices/shots/`.
- **D25:** a monitor ends for the four reasons the skill names and no other. A server that is silent, busy, restarting or gone for an hour never ends it; it goes on from the disk. Neither does a file that cannot be read just now.
- **D30 and D36:** the wake path is quoted when it must be; Codex has 60 seconds to take a wake, and one it could not answer about is not sent again every 15 seconds. "Cannot tell" is a state of its own: never lose the wake, and say what happened.
- **Takeovers:** each handoff number is given once (`handoffs.log`). A monitor compares its own number with the record at every look and before it hands work over.
- **The Codex worker is detached and outlives its command.** It ends when its last session ends or is taken over, and when another watcher of the same thread replaced it. A thread id is checked before it becomes part of a path. No test may leave one running.
- **What agents read word for word** (section B3) does not change. A behavior that is new gets the spec's sentence, named in your record. The other words that section B9 gives your part are the owner's: one last commit, alone, that one revert takes out.
- **A slow machine is not a broken one.** Nothing is ended or thrown away because it took long.
- **Every command works after each of your commits.** The old file at its old path becomes a few lines that call your folder, and keeps every name that tests and other commands use. Check who uses each before you move it.
- **Cost:** hold the counts that section B6 gives your part by a test that counts file calls, at 500 and at 5,000 reviews.

Leave `src/browser/`, `src/layer/`, `src/domain/` and the other folders of `src/cli/` alone, but for the options named above in `src/cli/status/`. In `src/server/` change only what your part of the spec names. If the skill's words must change for D25, change them in `skills/lahe/` with the test that pins them.

## Set up

1. `git fetch origin && git checkout -b claude/cli-3-monitor origin/ts/cli-3-monitor-brief`. All your work goes on `claude/cli-3-monitor`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server*.md` docs beside it; `docs/CONTRACTS.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STABLE_ADDRESSES.md`; `docs/CLI.md`; `docs/ongoing/code/cli.md`; `CLI-1.md`; `docs/diagrams/agent_workflow.md`, `docs/diagrams/session_ownership.md`, `docs/ongoing/SESSION_OWNERSHIP.md`, `docs/ongoing/CODEX_WAKE.md`, `skills/lahe/references/host-claude.md`, `host-codex.md`, `host-other.md` and `review.md`; `src/cli/commands/monitor.js`, `src/cli/codex_monitor.js` and `src/cli/commands/hook.js` whole, `src/cli/status/` and `src/cli/session/` whole, `src/server/sessions/` whole; and each caller section B4 names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each check of section B5 and each difference of section B9 that is yours, see the test fail without it first.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds.
- **A slow machine is not a broken one.** The person's computer is often under heavy load. No limit, retry or poll you write may throw away finished work or say something false because things took long. Section B10 lists each one. Tests pass the clock in, and never depend on two things made in one millisecond.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, as section B12 says.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec and this brief list are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section B8's comparison for your part, old against new, and show that it can fail in the ways that section names. The old side is the commit your branch starts from. Only these differences may appear: D23 to D25, D30 and D36, and the unread review above. Also run a real monitor for ten minutes against a real server, and stop and start that server under it. Keep the scripts outside the repo. Use real servers with state folders of their own.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then `rail_agent_liveness`, `agent_replies` and `catalog_library` in Chromium. Check that each spec file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/cli-3-monitor` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `CLI-3.md` beside this file, in the shape of `CLI-1.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what CLI-6 starts from, findings, proof with the exact counts, the comparison and how it was seen to fail, the counted file calls, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the comparison; departures; anything unfinished or unsure; the two process counts, of servers and of Codex watchers. If you could not finish, say so first and say what blocks it.
