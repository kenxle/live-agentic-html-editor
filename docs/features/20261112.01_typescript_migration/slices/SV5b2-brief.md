---
read-when: You are the cloud builder of slice SV5b2.
---

# Brief: build SV5b2, the reviews and what is written of them

You build slice SV5b2 of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `SV5b2.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV5b-spec.md` beside this file. Read all of it. Build part SV5b2 only: six modules (`store/review-record`, `store/review-reading`, `store/review-shelf`, `store/review-changes`, `sites/page-times`, `store/reviews`), the forwarder in `src/service/reviews.js`, and the edits section 1 lists for part 2, with differences D8, D10, D12, D13, D14 and D22 and no other.

Section 15 of the spec holds the orchestrator's decisions and wins over earlier sections. For you they mean:

- **D9 and D11 are on main already,** in the old `reviews.js`, with `test/unit/helper_full_disk.test.js`. Carry every one of those rules into the new modules. That test file stays green with no edit.
- V3's rows "no `meta.json`, and no log" and "written to in the last minute" (D10) are still to build.

What came after the spec was written, and is in your branch:

- SV5b1 is built: `window-table`, `window-holders`, `ready-file`, `stall-clock`, `library/sites`. Its record is `SV5b1.md`; read "What SV5b2 starts from" and its departures. `reviews.js` calls these modules, and so will yours. `ready.now()` or `ready.soon()` follows every `commit`, and `RecordedPath` moves to `review-changes.ts`.
- Each request looks at the stall clock first (`src/service/index.js`, `stallClock.look()`), and `test/unit/window_after_sleep.test.js` pins it. Leave both.
- SV4b and SV4c are merged. Their edits in `reviews.js` and `review-files.ts` are part of what you carry: `metaOnDisk` is in `review-files.ts`, and a check of an answer needs a `meta.json` with a token.

A review is the person's own words. A read that failed is not a review that is gone, and a write that failed is not a change that was made. For each function ask: what does it say, and what is on the disk, when the disk is full, when the file cannot be read for a moment, and when the process ends between two writes? If an answer is wrong and the spec does not name it, write it down as a finding, with the steps.

A review's token is what lets a page write to it. Nothing may tell it to anyone who does not hold it, and no damaged or missing file may lead to a new token over a review that has one. When you are unsure, choose the reading that refuses, and say so in the record. Any difference beyond those named is a fault in the new code, or a finding to report, never something to accept.

## Set up

1. `git fetch origin && git checkout -b claude/sv5b2-reviews origin/ts/sv5b2-reviews`. All your work goes on `claude/sv5b2-reviews`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `SV5b1.md` and `SV4c.md`; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server-*.md` docs beside it; `docs/CONTRACTS.md` on `meta.json`, `events.jsonl` and `service.json`; `docs/ongoing/SERVING_ARCHITECTURES.md`; `docs/ongoing/SESSION_OWNERSHIP.md`; `docs/ongoing/PERFORMANCE.md`. Then `src/service/reviews.js` whole, `src/server/store/review-files.ts`, `review-fold.ts` and `event-log.ts`, `src/cli/commands/add.js` where it makes or adopts a review, and the callers the spec names.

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
- Do section 8's two comparisons for part 2, at the sizes given there, and show each can fail as it says. The old side is the commit your branch starts from. Do every part 2 row of section 5's table on the real modules. Keep the scripts outside the repo.
- Count what section 6 names for part 2, old and new: the reads and writes of one stamp, one origin, one `lahe add` with 250 reviews on the disk, and one tick with nothing changed.
- One case with a real server: a review is made and its server stopped with SIGKILL at each point between two writes that you can reach. Start again. The review, its token and its words are there, and the log says what was mended.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 7 names for SV5b2, in Chromium. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/sv5b2-reviews` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `SV5b2.md` beside this file, in the shape of `SV5b1.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, findings, what SV5b3 starts from, the section 5 rows with what happened at each, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the two comparisons; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
