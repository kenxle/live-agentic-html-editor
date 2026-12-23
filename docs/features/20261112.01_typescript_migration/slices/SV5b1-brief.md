---
read-when: You are the cloud builder of slice SV5b1.
---

# Brief: build SV5b1, windows, service.json and the Library's addresses

You build slice SV5b1 of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `SV5b1.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV5b-spec.md` beside this file. Read all of it. Build part SV5b1 only: six modules (`store/window-table`, `store/window-holders`, `system/stall-clock`, `store/ready-file`, `library/site-plan`, `library/sites`) and the edits section 1 lists for part 1, with differences D1 to D4, D7 and D24 and no other.

Section 15 of the spec holds the orchestrator's decisions and wins over earlier sections. For you they mean:

- D5 is on main already. Skip step 1 of section 11, and leave `helper_full_disk.test.js` as it is.
- D24's call in `status.js` is fixed already, with a test in `status_command.test.js`. What is left of D24 is the type: `found` can no longer be left out.
- **W5 has a new rule** for how long a standstill protects a holder: as long again as the standstill lasted, at most 30 s. Section 4's code for `isStale` was written for the old rule.

The person who uses this tool has been told "this review is open in another window" with one window open, on a computer under heavy load, again and again. This slice is to end that. So for each path that answers "refused", ask: can it be said to the only window there is? If you find one the spec does not name, write it down as a finding, with the steps.

A window's secret is what stops two windows from writing over each other. Nothing may tell it, or the window's id, to anyone but its holder. The Library's address rules decide which folder is served, and a page must not be able to widen that. When you are unsure, choose the reading that refuses to serve, and say so in the record. Any difference beyond those named is a fault in the new code, or a finding to report, never something to accept.

## Set up

1. `git fetch origin && git checkout -b claude/sv5b1-windows origin/ts/sv5b1-windows`. All your work goes on `claude/sv5b1-windows`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `SV4a.md`; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server-*.md` docs beside it; `docs/CONTRACTS.md` on `window.claim`, `windows.json` and `service.json`; `docs/ongoing/LIBRARY.md`; `docs/ongoing/SESSION_OWNERSHIP.md`; `docs/ongoing/PERFORMANCE.md`. Then `reviews.js` and `catalog_sites.js` whole, `src/service/index.js` from the start to the door's opening, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each case marked **new** in section 5, see it fail on the change named there.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds.
- **A slow machine is not a broken one.** The person's computer is often under heavy load. No limit, retry or poll you write may throw away finished work or say something false because things took long. Section 10 lists each one. Tests pass the clock in, and never depend on two things made in one millisecond.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, as section 12 says.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec and this brief list are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section 8's three comparisons for part 1, at the sizes given there and at least 445 runs of the first, and show each can fail as it says. Do every part 1 row of section 5's table on the real modules. Keep the scripts outside the repo.
- Count the writes section 6 names for part 1, old and new: 250 beats, two origins in one second, one new review.
- One case with a real server: stop the process for 31 s with SIGSTOP, go on, let a second window ask first and then the holder. Refused, then granted. And once with a restart of the server that takes that long, with the clock set where you can.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 7 names for SV5b1, in Chromium. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/sv5b1-windows` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `SV5b1.md` beside this file, in the shape of `SV4a.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, findings, what SV5b2 starts from, the section 5 rows with what happened at each, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the three comparisons; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
