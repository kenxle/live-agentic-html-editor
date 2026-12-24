---
read-when: You are the cloud builder of slice CLI-1.
---

# Brief: build CLI-1, how every command finds, starts and stops the server

You build slice CLI-1 of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `CLI-1.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV7-CLI-spec.md` beside this file. Read its part B whole, part C, and "Decisions of the orchestrator" at its end, which win over the sections above them. Of part A read A9 and A10.

Build part **CLI-1**: the modules `command.ts`, `clone.ts`, and in `src/cli/server/` `ask-server.ts`, `find-server.ts`, `ensure-server.ts`, `stop-server.ts`, `port-holder.ts`, `last-close.ts`. The order of the steps is in section B11. At the end the three starts and the three readings of `service.json` in the old commands are gone, `src/cli/ask_helper.js` is a forwarder, and each old command calls the new modules. `signed-ask.ts` is CLI-2's.

The spec was written before four changes that are on your branch. Where a line number no longer fits, find the code by its name:

- `fix-busy-server.md`: D20 (no command waits for ever) is already in the old files, with `commands_on_a_silent_server.test.js`. You carry the behavior and its cases over. Where the repair and the spec differ, the repair's behavior was seen to work: keep it, and name the difference in your record.
- `SV7b.md`: "What CLI-1 starts from" and "After the review". `ready-reading.ts`, `health-probe.ts` and `one-server.ts` are there. `lahe_proved_on` is not: N3 is held out.
- `SV7a.md`: the readable 413 is held out as well.
- `fix-test-ports.md`: tests take a port only through `test/helpers/free_port.js`.

The orchestrator reads all eight modules and the change of each old command line by line. `ask-server`, `find-server` and `stop-server` get a security review.

Things to look at:

- **A slow server is not a dead one, and nobody replaces it for being slow.** This part decides that for every command. Go through each way in which a command stops, replaces or starts a server, and show by a test what it does when the server answers late, says `starting`, answers once and then not, holds the port and says nothing, or is a stranger. The person's Mac is often at a load of 40 to 60.
- **D21, the start:** 40 seconds, more while the server says `starting`, and a server that was started is left running. A command that gives up must never leave two servers, and must never stop one that would have come.
- **D6 of SV7b is new:** a second server on a folder is refused, and names the port of the first. A command that starts one on another port has to say that in words a person can use, and must not wait 40 seconds for it. `lahe install`, `lahe serve --restart` and a login item that starts again after ten seconds are the ways in which this could go wrong. Try each.
- **A signal goes only to a process that is proved to be this folder's server** (X3): its number, its `started_at` and its folder agree. `process.kill(pid, 0)` that is "not permitted" means that it is not ours.
- **A question to a port follows no redirect and reads a bounded answer.** Any program may hold the port. `health-probe.ts` does so already.
- **A person's page is open while a server is replaced.** The wait for a quiet moment (D39) looks at 50 logs. It never cuts off a post.
- **What agents read word for word** (section B3) does not change. A new behavior that has no sentence today (D20, D21, D22) gets the spec's sentence, named in your record. Section B9's other words are the owner's: one last commit, alone, that one revert takes out.
- **Every command works after each of your commits.** The old files that are not yours stay JavaScript and call the new modules through `require`.
- **The names tests use** go on working: `session_command.stopVerifiedHelper`, `ask_helper`'s five, and the others that section B4 lists. Check who uses each before you move it.

**Beside you:** another builder mends an edit on the page. Leave `src/browser/`, `src/layer/` and `src/domain/` alone. In `src/server/` change only what your part of the spec names.

## Set up

1. `git fetch origin && git checkout -b claude/cli-1-server origin/ts/cli-1-brief`. All your work goes on `claude/cli-1-server`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server*.md` docs beside it; `docs/CONTRACTS.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STABLE_ADDRESSES.md`; `docs/CLI.md`; `SV7b.md`, `SV7a.md`, `fix-busy-server.md` and `fix-test-ports.md`. Then `src/cli/index.js`, `src/cli/ask_helper.js`, `src/cli/commands/serve.js`, `session.js`, `add.js`, `review.js`, `library.js` and `install.js`, `src/server/system/`, `src/server/store/ready-reading.ts` and `ready-file.ts` whole, and each caller section B4 names.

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
- Do section B8's comparison for your part, old against new, and show that it can fail in the ways that section names. The old side is the commit your branch starts from. Only the differences section B9 gives CLI-1 may appear: D20 to D22, D33 and D39. Keep the scripts outside the repo.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then `helper_contract_layer`, `always_on_stale_replace` and `helper_restart_holds` in Chromium. Check that each spec file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/cli-1-server` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `CLI-1.md` beside this file, in the shape of `SV6b.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what CLI-2, CLI-4 and CLI-5 start from, findings, proof with the exact counts, the comparison and how it was seen to fail, the counted file calls, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the comparison; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
