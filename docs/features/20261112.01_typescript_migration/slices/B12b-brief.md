---
read-when: You are the cloud builder of slice B12b.
---

# Brief: build B12b, the load in pieces

You build slice B12b of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B12b.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B12-spec.md` beside this file. Read all of it. Build part **B12b only**, the load in pieces: `loading`, `page-breath`, replay's cards port, D2 and D3, the counts and the slowed runs. Section 18 holds the orchestrator's decisions and wins over earlier sections; note its point 3. L8, the empty-page question, is already in. `B12a.md` says what part a built and, under "What B12b and B12c start from", what you take over.

`src/layer/index.js` keeps its wiring, with `loading.start()` where `merge()` was. It must start the layer after every commit.

A person opens a page with hundreds of comments many times a day, on a computer that is often under heavy load. Today the page stands still while Lahe draws. After you, it answers at once, and the cards come in.

The orchestrator reads `loading.ts` and `page-breath.ts` line by line. Things to look at:

1. **Nothing may stay half in.** If one piece throws (a record that cannot be placed, a card that cannot be drawn, a page that takes the body away in between), the pieces after it still run, the error is said once, and at the end every record is in. `settled()` always comes. A browser case for each kind of piece.
2. **Everything that can happen between two pieces.** An answer arrives; the reader sends a comment, deletes one, opens the Done tab, starts Present mode, presses a chord; the review is lost to another window; the page is swapped, moves to another address or is restored; a teardown. After each, at the end: every record of this page has one card, none has two, none is of a page that was left, and the numbers on the tabs are right from the first piece on. Walk these at every piece, not at one.
3. **A move in the middle of a load.** `merge()` runs again on a remount. Say how a load that is under way and a remount meet, and hold it with a test: the load must not go on with the list of the page that was left.
4. **Keys for editing** are bound when the first pass has ended, also when it ended with an error, also in a tab that is hidden and never paints. In a window that may not write they stay unbound. `access.ts` decides that: give it the fact it needs, do not go around it.
5. **No clock decides what is shown.** The size of a piece follows the time a piece took, with the clock passed in. A slow machine gets more and smaller pieces, and never fewer cards or a wrong number. Tests count pieces and work, not milliseconds. The one limit on time is the long task limit of `large_review`, as the spec gives it.
6. **The scroll of the pane and the focus** that a reload brings back must hold while cards come in above them. A reader who scrolls the pane or types in the search while the load runs is not moved.

**Beside you:** another builder has `src/layer/editing.js` and `src/browser/review-layer/editing/` (B11d), and will change one line in `isBusy` in `index.js`. Leave these alone.

No sentence on screen changes in this part.

## Set up

1. `git fetch origin && git checkout -b claude/b12b-load origin/ts/b12b-load`. All your work goes on `claude/b12b-load`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/CONTRACTS.md`; `docs/ongoing/BRAND.md`; `docs/diagrams/merge_on_load.md` and `replay_branches.md`; `B8b.md`, `B9c.md`, `B11a.md` and `B12a.md`, which are also examples of a finished slice and its record. Then `src/layer/index.js` whole, `src/browser/review-layer/boot/inject.ts`, `src/browser/review-layer/protection/surface.ts`, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 11 that is part b's (D2, D3), and points 1 to 4 and 6 above, see the test fail first.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds. A test must not depend on how fast the machine is: pass the clock in.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, as section 13 says.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec lists are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section 10's comparison for part b, old against new, and show that it can fail in the ways that section names. Do the slowed runs of section 5 too: the processor slowed six times, 400 cards, typing at five moments of the load. Keep the scripts outside the repo. The differences the spec gives part b are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 9 names under "Every part", in Chromium, and those it names under "Engines" in Firefox and WebKit too, at most two commands at once. Of `start_and_stop.spec.js` you write the cases of part b. Check that each spec file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Pictures in `shots/`, light and dark, before and after: the rail at 100 ms, 300 ms and 1 s of a load with 400 records. Look at each: no jump, no empty frame, no number that is wrong.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b12b-load` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B12b.md` beside this file, in the shape of `B12a.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what B12c starts from, the long tasks of a load before and after, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
