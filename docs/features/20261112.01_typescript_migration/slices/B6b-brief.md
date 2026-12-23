---
read-when: You are the cloud builder of slice B6b.
---

# Brief: build B6b, the pieces of the rail that stand alone

You build slice B6b of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B6b.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B6-spec.md` beside this file. Read all of it. Build part B6b only, in the seven steps section 11 gives it. Section 15 holds the orchestrator's decisions and wins over earlier sections. B6a is merged and in your branch; `B6a.md` says what you may import and where it departed from the spec. Since the spec was written, main's `overlay.js` gained two things you must keep: a waiting card holds still during a press (`watchCardPresses`), and the refusal panel gives the focus back to where it was.

This is what a person looks at all day. Apart from the differences section 7 gives to B6b (D3, D5, D6, D7, D10, D11, D14), nothing may look or act differently. If a step needs a change to `rail-types.ts`, make the smallest one and put it first in your record: other slices are being written against that file.

## Set up

1. `git fetch origin && git checkout -b claude/b6b-rail-pieces origin/ts/b6b-rail-pieces`. All your work goes on `claude/b6b-rail-pieces`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STYLE_GUIDE.md`; `docs/ongoing/BRAND.md`; `B6a.md`, and `B4.md` as an example of a finished slice and its record. Then `src/layer/overlay.js` whole, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 7 that is B6b's, see the test fail on the old behavior first.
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
- Do section 9's share for B6b, the old rail (your branch's start) against the new one, pictures among it, and show that each run can fail. Do section 4's counts for what B6b touches. Keep the scripts outside the repo. The differences the spec lists are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 8 names under "Every part", "B6a also" and "B6b also", in Chromium, at most two commands at once. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Put before and after pictures of D5 and D6, light and dark, in `docs/features/20261112.01_typescript_migration/shots/` as `b6b-*.png`, from the made-up test pages, and look at each one before you commit it.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b6b-rail-pieces` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B6b.md` beside this file, in the shape of `B4.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what B6c starts from, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
