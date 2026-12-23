---
read-when: You are the cloud builder of the repair for a busy server.
---

# Brief: no command waits for ever on a busy server

You build a repair of Lahe's server and commands, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `fix-busy-server.md`. Test code that removes the temp files it made is fine.

## Your slice

`SV7-CLI-spec.md` beside this file plans the rebuild of the server's entry file and of the commands. Running today's code for it turned up faults that should not wait for the rebuild. You mend three of them **in the old files**: the smallest change that is right, not a rebuild. Read of the spec: its opening, A2 ("The order of the start", "What a request gets while the server is starting", "The timers"), A6, A10, B2, B3's table and "What agents rely on, word for word", "`lahe status`", "`lahe session`", "`lahe monitor`", B9 with its table of wording, B10, and "Decisions of the orchestrator" at the end, which wins.

1. **D1. A start that fails ends.** Today, with the layer's built file missing, `lahe serve` prints its error, stays alive, holds both ports and answers `starting` for ever, and `lahe library` waits for it for ever. The layer's file is read before the ports are bound. Any other fault in the start closes the ports it took and ends the process with exit 1 and the reason.
2. **D3. One failed step ends no other.** Each step of the 15-second timer (the Library's sweep, looking at reviews again, the icon's rebuild) is caught by itself, with one log line for each reason, and the next beat runs all of them. Look for the same fault in every other timer of `src/service/` and `src/server/`: a flag that a throw leaves up, a chain that a rejected promise ends. Mend what you find in the same way, and list it.
3. **D20. No command waits for ever.** Every request a command makes to the server has a limit: 4 s for one try, 12 s for the tries together, as X1 says, and only a request that may be done twice is tried twice. Look at **every** command and every place that makes a request, not only the eight the spec names. What the command does then:
   - it never starts a second server beside a silent one, never stops a silent one, and never writes a review beside it;
   - a command that only reads (`status`, a drain, a monitor's look, `session list`) reads the disk, as it does with no server, and says on standard error that the server did not answer;
   - a command that must change something through the server stops, with a sentence that is true and says that it can be run again. Give it the exit code the command already has for a server it cannot reach;
   - **a monitor never ends because the server is silent or slow.** It says so once, and looks again.

**What must not change:** every line and exit code that agents rely on (the spec's list, word for word), what a healthy server's answers lead to, and the work: a poll, a tick, a drain and a start make no more requests and no more file calls than before. Count them before and after.

**A slow server is the usual case here, not a broken one.** The person's computer often runs at a load of 50 to 90. For each limit ask what happens to a server that answers after 5, 15 and 60 seconds: nothing may be thrown away, started twice, or said that is not so.

**Tests.** A new `test/unit/commands_on_a_silent_server.test.js`: a real server of your own, in a temporary state folder, held still with `SIGSTOP` and let go with `SIGCONT` in teardown before it is stopped, and every command that asks it. Each case is seen to fail on today's code: there it hangs, so give the test's child process a limit of its own and end it by its pid. Also a server that answers late but answers. To keep the suite quick, take the two limits from one place that a test can set, and pin the real numbers in one case. A failed start: exit code, no process left, both ports free, for the missing file and for one other fault. A step that throws: the others run, and run again at the next beat.

**Beside you:** another builder changes `src/service/catalog_actions.js` and the sweep of the Library's idle sessions, with a few lines of `src/service/index.js` around the timer. Keep your change there small.

Commits, in this order, each with its tests and passing alone: D1, D3, D20.

## Set up

1. `git fetch origin && git checkout -b claude/busy-server origin/fix/busy-server`. All your work goes on `claude/busy-server`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `docs/ongoing/code/README.md`; `docs/ongoing/PERFORMANCE.md`; `docs/CLI.md`; `docs/ongoing/SESSION_OWNERSHIP.md`; `skills/lahe/SKILL.md` and its references `review.md`, `sessions.md`, `host-claude.md` and `troubleshooting.md`. Then, whole: `src/service/index.js`, `src/cli/ask_helper.js`, `src/cli/codex_monitor.js` and every file of `src/cli/commands/`.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green.
- Test behavior, not implementation. Pin counts of work, never milliseconds.
- **A slow machine is not a broken one.** The person's computer is often under heavy load. No limit, retry or poll you write may throw away finished work or say something false because things took long. B10 of the spec lists each one. Tests pass the clock in, and never depend on two things made in one millisecond.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, in `docs/ongoing/code/`.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. An old test whose subject you changed on purpose may be corrected; name each in the record with the reason.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then `catalog_library`, `library_stable_address`, `menubar_summary`, `rail_status` and `ac1_walk` in Chromium. Check that each file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/busy-server` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `fix-busy-server.md` beside this file, short: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, every new sentence with the old one beside it, departures and why, findings, each command with what it did before and does now on a silent server, the counted work, proof with the exact counts, old test cases that changed, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; which commands hung before; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
