---
read-when: You are the cloud builder of slice SV6-0.
---

# Brief: build SV6-0, one failed read

You build slice SV6-0 of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `SV6-0.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV6-spec.md` beside this file. You build **SV6-0 only**: differences D1 to D6, in the old files, and `src/server/store/found-file.ts` with the text of section 4. Read sections 1, 2 ("A read that fails", "Who is on a session", "Closing the Library's own idle sessions", "What waits for you"), 7, 9, 11 and 15 in full. Section 15 holds the orchestrator's decisions and wins.

This part does not wait for the rest of the rewrite, because today one moment without file handles makes a waiting question vanish from the menu bar for good, empties the server's list of reviews, or closes the session of a working agent. It is a repair, not a rebuild: the smallest change to the old files that makes every row of the new test right.

Section 11 has a change that was tried. Take it as a start, not as the truth: read each line of it against the code around it, and mend what is not right. Three things to look at:

- **D4 from the first look** (section 15, point 8). A review whose `meta.json` this server could never read has an unknown owner. No session is closed while there is one.
- **A review whose `meta.json` was held and is damaged now,** as opposed to not readable just now: what happens to it must not change.
- **Work.** None of this may add a file call for each review to a tick, a poll or a list. Count them before and after at 1,000 made-up reviews, and put the numbers in the record.

`found-file.ts` may have no caller yet in the old files: three parts that are built side by side need it on main first. Use it in an old file only where that makes the old file simpler.

Commits, in this order, each with its tests and passing alone: D1 to D4 with `found-file.ts`; D5 with its tests' edits; D6 with its tests' edits. D6 must be possible to revert by itself.

`test/unit/library_one_failed_read.test.js` is written first and seen to fail, every row of it, on today's code. Write down which rows did not fail, and why. An old test that fails and is not in section 7's table is a fault in your change, not in the test.

## Set up

1. `git fetch origin && git checkout -b claude/sv6-0-failed-reads origin/ts/sv6-0-failed-reads`. All your work goes on `claude/sv6-0-failed-reads`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `SV3a.md` on `monitorAlive`, `presenceOf` and the restart of the computer; `SV5a.md` on the queue's rule; `docs/ongoing/code/README.md` (the TypeScript and comment rules), `server-sessions.md`, `server-store.md` and `server-library.md` beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/MENU_BAR.md`. Then the files you change, whole: `src/service/catalog_reader.js`, `src/service/catalog_actions.js`, `src/service/summary.js`, `src/server/store/review-files.ts`, `src/server/sessions/liveness.ts`.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each case marked **new** in section 5, see it fail on the change named there.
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
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then `catalog_library`, `library_drawing` and `library_large` in Chromium. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/sv6-0-failed-reads` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `SV6-0.md` beside this file, in the shape of `SV5b1.md`, but short: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, findings, the rows of the new test before and after, the counted work, proof with the exact counts, old test cases that changed, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the rows of the new test that failed before; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
