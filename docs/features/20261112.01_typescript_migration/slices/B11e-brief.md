---
read-when: You are the cloud builder of slice B11e.
---

# Brief: build B11e, the page script

You build slice B11e of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B11e.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B11-spec.md` beside this file. Read all of it. Build part B11e only, the page script: `boot/route-hooks.ts`, `boot/inject.ts`, the one-copy guard in `scripts/build-layer.js`, `review/reload/owed-scan.ts` with its one caller in `index.js`, and the two lines in `protection/` (Q5, Q6). Differences D16, D19 and D21, and no other. Section 15 holds the orchestrator's decisions and wins over earlier sections.

Section 12 says what the part holds, and that it is safe before the others: `editing.js` belongs to parts a to d, so leave it alone.

**Beside you:** another builder has `src/layer/sync.js` and its callers in `index.js` (B9c), another `src/layer/overlay.js` (the rail). In `index.js` change only the commit's page scan and what mounts `inject`. The observer in `inject` calls nothing that reads the page; keep it so.

**Take care with two things.**

- The guard: a second copy of the script must not stop the first one, and a copy that starts after a real page load must start as always. A page that Lahe left and came back to (Turbo, the browser's page cache, a rebuilt body) must still start. Write those cases first.
- The owed scan is late by 250 ms so that a commit stays fast. It is not a limit that may lose something on a slow machine: a scan that comes late still runs, and a reload before it only marks too much. Say in a test what happens in each case.

## Set up

1. `git fetch origin && git checkout -b claude/b11e-page-script origin/ts/b11e-page-script`. All your work goes on `claude/b11e-page-script`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/diagrams/replay_branches.md`; `docs/ongoing/FREE_WRITING.md`; `B5a.md`, and `B6b.md` as an example of a finished slice and its record. Then `src/layer/inject.js` whole, `scripts/build-layer.js`, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 7 that is B11e's, see the test fail on the old behavior first.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds. A test must not depend on how fast the machine is: pass the clock in.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, as section 11 says.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec lists are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section 10's run for part e, the old bundle (your branch's start) against the new one, and show that it can fail. Keep the scripts outside the repo. The differences the spec gives your part are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 6 names under "Part e" and `large_review`, in Chromium, and `bfcache_restore`, `living_in_the_page` and `auto_reload` in Firefox and WebKit too, at most two commands at once. Case 15 of the new spec is yours: `test/browser/edit_words_kept.spec.js` may be on main by then with other cases in it, so put yours in `test/browser/page_script.spec.js`. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b11e-page-script` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B11e.md` beside this file, in the shape of `B6b.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what B12 can rely on, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
