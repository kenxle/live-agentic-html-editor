---
read-when: You are the cloud builder of slice B11b.
---

# Brief: build B11b, writing on the page

You build slice B11b of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B11a.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B11-spec.md` beside this file. Read all of it. Build part B11b only, writing on the page, in the four steps section 12 gives it. Section 15 holds the orchestrator's decisions and wins over earlier sections. `B11a.md` says what B11a built and, under "What B11b, B11c and B11d start from", what you take over.

This part decides what each key does and is the only one that changes the reviewer's page under their hands. The orchestrator reads `key-rules.ts` and `block-writes.ts` line by line.

**What is not in the spec, and is yours:**

1. **Three rules came to main in small edits of `editing.js`** (PR #157), and are part of the behavior you carry: `tailTagFor` (the second half of a split title is a paragraph), the check that a title cannot be pushed down by Enter at its start, and `runBlockOf` (a block the cleaner refuses is stored as a paragraph of its words). Take the old lines out when your modules have them.
2. **An ending that storage refuses leaves the edit open** (B11a). Every handler of yours that opens something next asks first whether a session is still open.
3. **The new size limit at each block change** may go, if your counts show that nothing needs it, with its case in `large_review` changed to match.
4. **An input method.** Escape and Enter that close its list never end the edit (B11a's one line). Keep it in `key-rules.ts`, with a test for each key.
5. **Cost.** A key in an edit of 300 blocks reads one block, writes one block, and asks for no style or box of the others. `large_review` counts it.

**Beside you:** another builder has the Done tab (`src/layer/tab_done.js`). The rail, the page script and the sync client are TypeScript already. Leave all of them alone but for a caller the spec names. No sentence on screen changes in this part.

## Set up

1. `git fetch origin && git checkout -b claude/b11b-writing origin/ts/b11b-writing`. All your work goes on `claude/b11b-writing`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/FREE_WRITING.md`; `docs/CONTRACTS.md`; `docs/ongoing/BRAND.md`; `B5a.md`; `B11a.md`, which is also the example of a finished slice and its record. Then `src/layer/editing.js` whole, `src/browser/review-layer/review/` where you call it, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 7 that is B11b's (D9, D17, D18), see the test fail on the old behavior first.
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
- Do section 10's comparison for part b, old against new, as the spec says, and show that it can fail. Keep the scripts outside the repo. The differences the spec gives your part are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 6 names under "Every part, the editing list", "Also with them" and `large_review`, in Chromium, and the engine cases section 6 names for part b, with `edit_words_kept`, `free_writing_seams` and `editing_undo`, in Firefox and WebKit too, at most two commands at once. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Nothing drawn changes in this part, so it needs no pictures. If something does look different, stop and find out why.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b11b-writing` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B11b.md` beside this file, in the shape of `B11a.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what B11c and B11d start from, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
