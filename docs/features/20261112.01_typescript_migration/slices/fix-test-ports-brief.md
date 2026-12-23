---
read-when: You are the cloud builder of the test port repair.
---

# Brief: one port picker for all tests

You make one small repair of Lahe's test suite and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `fix-test-ports.md`. Test code that removes the temp files it made is fine.

## The fault

On 2026-12-23 `helper_contract_cli.test.js`, "lahe add refuses to replace a helper one contract ahead", failed on GitHub with "the helper on 127.0.0.1:45863 uses a different state folder". The test asks the system for a free port, lets it go, and starts a helper there. In between, the helper of another test got the same port. The command was right to refuse; the test was wrong. Each false failure mails the owner.

`test/helpers/free_port.js` has solved this: `freePort` picks below the ports a system hands out and looks whether one is taken, `onFreePort` tries a start once more on another port when the first was taken, `ownHelper` says whose helper answers. About thirty test files still have a copy of their own that lets a system port go.

## What to do

1. Find every test file that gets a port by listening on 0 and closing: `grep -rnE "function (freePort|freeUdpPort|freeTcpPort)|listen\(0" test`. Read each one. A server that listens on 0 and **stays open** is right as it is: leave it.
2. Every file with its own such `freePort` (or the same thing without a name) uses the shared one. `test/fixtures/free_writing/r14_repro_reference.js` too, if it is run by a test; if nothing runs it, leave it and say so.
3. For UDP, `addresses.test.js`, `install_command.test.js` and `server/sites/addresses.test.ts` have a picker each. If the same race is there, give `free_port.js` one `freeUdpPort` in the same manner, with a test, and use it. If it is not, say why.
4. `helper_contract_cli.test.js`: its first `lahe add` goes through `onFreePort`, so that two tests on one port in the same moment cost a second try and no failure. The second `lahe add` stays on the port of the first.
5. Look at the other files you touch for the same: a start on a picked port whose failure would be a false one. Use `onFreePort` where the start is one call that can be done again whole. Where it is not, the new picker alone is enough. Do not rebuild a test for this.
6. A case in `test/unit/free_port.test.js`: no file under `test/` but `test/helpers/free_port.js` has a port picker of its own. It names the files it finds. See it fail with one copy put back.
7. `docs/ongoing/TESTING.md`: one or two sentences on how a test gets a port.

No product code changes. No assertion changes. No case is dropped, skipped or made longer.

## Set up

1. `git fetch origin && git checkout -b claude/test-ports origin/fix/test-ports`. All your work goes on `claude/test-ports`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first

`CLAUDE.md`, above all "Tests leave nothing running"; `docs/ongoing/TESTING.md`; `docs/ongoing/code/README.md` for `.ts` tests; `test/helpers/free_port.js` and `test/unit/free_port.test.js`.

## How to build

- See the new case of step 6 fail first.
- Test behavior, not implementation. Pin counts of work, never milliseconds.
- **A slow machine is not a broken one.** The person's computer is often under heavy load. No limit, retry or poll you write may throw away finished work or say something false because things took long. Tests pass the clock in, and never depend on two things made in one millisecond.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits this brief names are allowed. Do not change a file outside `test/` and the one doc. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then every browser spec file you changed, by name, in Chromium. Check that each file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run `helper_contract_cli.test.js` ten times beside `node --test` runs of five other files that start helpers. None may fail.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/test-ports` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `fix-test-ports.md` beside this file, one page: which files changed, which listen on 0 and were left and why, proof with the exact counts, anything not run, follow-ups, to delete at cleanup. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the two process counts. If you could not finish, say so first and say what blocks it.
