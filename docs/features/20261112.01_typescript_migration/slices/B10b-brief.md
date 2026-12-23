---
read-when: You are the cloud builder of slice B10b.
---

# Brief: build B10b, the comment box, the pill and the gestures

You build slice B10b of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B10b.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B10-spec.md` beside this file. Read all of it. Part a is built and merged; `B10a.md` is its record, and its sections "Changed in review", "Departures from the spec" and "What B10b starts from" say where the code differs from the spec. Build part b, in the order section 11 gives. Section 13 holds the orchestrator's decisions and wins over earlier sections.

This code takes the words a reviewer types. When you are unsure, choose the reading that keeps them.

**First, a suspected lost word.** With a record's box open, clicking its card note seems to get the open box back, so nothing hears what is then typed in the note. It was read in the code, not run. Write a browser test for it before anything else. If it fails, fix it in `card-notes.ts` and keep the test; if it passes, say so and keep it anyway.

## Set up

1. `git fetch origin && git checkout -b claude/b10b-comment-box origin/ts/b10b-comment-box`. All your work goes on `claude/b10b-comment-box`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Any other failure is yours. Run section 8's lists once on the unchanged code too, for the same reason.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-review-layer*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `B4.md` and `B10a.md`, as examples of a finished slice and its record. Then `src/layer/comments.js` whole, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 7, see the test fail on the old behavior first.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds. A test must not depend on how fast the machine is: pass the clock in.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, as section 10 says.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec lists are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Anything drawn that changes on purpose gets a picture, light and dark, from a made-up page, in `docs/features/20261112.01_typescript_migration/shots/` as `b10b-*.png`. Nothing else drawn may change: compare the box, the pill, the pick outline and a card note with the old bundle, pixel for pixel.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section 9's part b comparison, at the sizes given there, and show each can fail on a rule you break on purpose. Keep the scripts outside the repo. The differences the spec lists are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then every spec of section 8 (all three lists) and `comment_words_kept`, in Chromium. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b10b-comment-box` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B10b.md` beside this file, in the shape of `B4.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
