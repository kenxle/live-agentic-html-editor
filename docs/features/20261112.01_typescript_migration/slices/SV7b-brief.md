---
read-when: You are the cloud builder of slice SV7b.
---

# Brief: build SV7b, the start and the stop of the server

You build slice SV7b of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `SV7b.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV7-CLI-spec.md` beside this file. Read its part A whole, part C, and "Decisions of the orchestrator" at its end, which win over the sections above them. Of part B read B1, B2 and B4's CLI-1, to see who uses your names next. Part B is built by others.

Build part **SV7b**: the start, the timers, the stop and `service.json`. Six steps, in section A11. At the end `src/service/index.js` is a forwarder and `src/server/main.ts` is the server's entry.

The spec was written before three changes that are on your branch. Where a line number no longer fits, find the code by its name:

- `fix-busy-server.md`: D1 (a start that fails gives back all it took) and D3 (one failed step of the beat ends no other) are already in the old files, with tests: `beat_steps`, `failed_start`, `commands_on_a_silent_server`. You carry the behavior and its cases over into your modules. Where the repair and the spec differ, the repair's behavior was seen to work: keep it, and name the difference in your record.
- `SV7a.md`: "What SV7b starts from". The dispatch and the door are there.
- `fix-test-ports.md`: tests take a port only through `test/helpers/free_port.js`.

The orchestrator reads `main.ts`, `loading.ts`, `listeners.ts`, `one-server.ts`, `beat.ts` and the change of `addresses.ts` line by line, and `listeners`, `one-server` and N3 get a security review.

Things to look at:

- **The person's own server is replaced by yours one day, while pages are open.** Every folder that today's server can start on, yours must start on: damaged and missing files, old records, a torn `service.json`, a folder of 5,000 reviews. A start that is slow is not a start that failed.
- **The order of the start is the product.** S1 lists it. For each step, a test that shows what goes wrong when it comes too early, or the reason why none can.
- **D6 must never keep a server from starting on a slow machine.** Only a proof refuses. Try it against a server that answers late, one that says "starting", a process number that another program has taken, and two starts in the same instant. A login item that starts the server at login, after a crash or right after `lahe serve --restart` must never be refused because of the server that is just ending. If you find a way in which D6 could leave the person with no server, leave D6 out, as a commit of its own that is held out by a revert, and say so first in your record.
- **D8, the stop.** Posts that waited are stored first, and the last beats of the windows are written. A stop never waits for ever: say what it waits for and what ends the wait, and count it in work, not in time alone. A second signal ends it at once.
- **D7.** `mend()` writes `service.json` only when it is torn, missing or names a dead process, never over the file of another live server.
- **N2 and H3 are settled:** build them. **N3, a proof of `.lahe` that outlives a restart, is the owner's** and not decided: it is your last code commit, alone, so that it can be held out by one revert. Nothing else may rest on it.
- **The readable 413 (D2) is held out by a revert on your branch.** Leave it so. The spec's rows about it do not apply.
- **The sentences.** D6 has no sentence today, so build it with the spec's and name it in your record. Change no other sentence a person sees.
- **The names other files use** go on working through the forwarder: the seven that `main.ts` hands on. The test files that start a server are not edited, but for the cases A7 lists and the three files of the repair.

**Beside you:** other builders have the review layer's start and the open edit. Leave `src/browser/`, `src/layer/` and `src/cli/` alone, but for the signals in `serve.js` that the spec gives you.

## Set up

1. `git fetch origin && git checkout -b claude/sv7b-start origin/ts/sv7b-start`. All your work goes on `claude/sv7b-start`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server*.md` docs beside it; `docs/CONTRACTS.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STABLE_ADDRESSES.md`; `SV5b3.md` on the routes, `SV4b.md` on pages, `SV6d.md` on the Library's list, `SV7a.md`, `fix-busy-server.md` and `fix-test-ports.md`. Then `src/service/index.js` whole, `src/server/http/`, `src/server/system/`, `src/server/sites/addresses.ts` and `src/server/store/ready-file.ts` whole, `src/cli/serve.js`, and each caller section A3 names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each check of section A5 and each difference of section A9 that is yours, see the test fail without it first.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds.
- **A slow machine is not a broken one.** The person's computer is often under heavy load. No limit, retry or poll you write may throw away finished work or say something false because things took long. Section A10 lists each one. Tests pass the clock in, and never depend on two things made in one millisecond.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, as section A12 says.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec and this brief list are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section A8's comparison, the three rows of part b, old against new, and show that it can fail in the ways that section names. The old side is the commit your branch starts from. Only D5 to D8 may differ. Keep the scripts outside the repo. The differences the spec gives your part are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then `helper_restart_holds`, `reload_claim`, `rail_durability`, `r10_offline_fallback`, `stable_addresses_lifetime`, `stable_addresses_mappers`, `always_on_stale_replace`, `helper_contract_layer`, `catalog_library` and `ac4_probe` in Chromium. Check that each spec file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/sv7b-start` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `SV7b.md` beside this file, in the shape of `SV6b.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what CLI-1 starts from, findings, proof with the exact counts, the comparison and how it was seen to fail, the counted file calls, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the comparison; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
