---
read-when: You are the cloud builder of slice B11c.
---

# Brief: build B11c, what is drawn

You build slice B11c of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B11c.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B11-spec.md` beside this file. Read all of it. Build part B11c only, what is drawn, as sections 5 and 12 give it: `edit-words`, `edit-styles`, `bar-place`, `nearby-text`, `page-room`; then `type-menu` and `edit-bar`; then `edit-frame`; then `gap-finder` and `write-here-line`; then `writing-aids`. Section 15 holds the orchestrator's decisions and wins over earlier sections. `B11b.md` says what B11b built and, under "What B11c and B11d start from", what you take over.

What you build must look and move as it does today. It must cost less: an open edit where nothing happens, and a mouse move over the page, read almost nothing. The orchestrator reads `gap-finder.ts` line by line.

**What is not in the spec, and is yours:**

1. **Pictures first.** Before you change any code, take pictures of the old bundle, light and dark, at 1,280 and at 700 px wide: the bar above a block, the bar below it, the bar cut down to its buttons, the type menu open downward and upward, the frame round an edit of several blocks, "+ Write here" between two blocks and below the last one, the placeholder, the notice that the edit is too large, and the bar when its end could not be saved. Take the same ones at the end and compare them pixel for pixel with a script. Any difference is a fault or a listed departure. Commit the new ones under `slices/shots/b11c/`, and only those.
2. **Colors.** Four values that equal a token become the token now, as section 11 says. The others stay named constants at the top of `edit-styles.ts`. No color changes on screen.
3. **The words of D20 are the owner's.** The new line for the shortcuts panel is your last code commit, alone, so that it can be held back. All other sentences stay as they are, to the letter.
4. **`editing.js` measures the frame by its first and last block and the caret's** since B11b. `edit-frame.ts` replaces that, with `unionRect`, `extentStands` and `measureExtent`.
5. **Repeat the comparison of the gap rule** (section 4, "The gap under the pointer") against today's rule on the same kind of pages, at least 7,500 points, and give the count of differences with the reason for each kind. At most as many as the spec found, and none that lets a line show inside a block.
6. **A stale read.** The frame, the bar and the line follow the page by one look a frame, with two boxes. When the page moves without a scroll or a resize (a picture loads, a section opens), they must still follow: a browser case each for the frame and for the line.

**Beside you:** other builders have the rules module (`src/shared/` and `src/layer/index.js` in part) and the server. Leave them alone but for a caller the spec names.

## Set up

1. `git fetch origin && git checkout -b claude/b11c-drawn origin/ts/b11c-drawn`. All your work goes on `claude/b11c-drawn`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/FREE_WRITING.md`; `docs/CONTRACTS.md`; `docs/ongoing/BRAND.md`; `B6b.md`, for how the rail draws and measures; `B11a.md`; `B11b.md`, which is also the example of a finished slice and its record. Then `src/layer/editing.js` whole, `src/browser/review-layer/review/` where you call it, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 7 that is B11c's (D20, D22), see the test fail on the old behavior first.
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
- Do section 10's comparison for part c, if it names one, and points 1 and 5 above, and show that each can fail. Keep the scripts outside the repo. The differences the spec gives your part are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 6 names under "Every part, the editing list", "Also with them" and `large_review`, in Chromium, and `free_writing_line_lifecycle`, `free_writing_bottom_room`, `free_writing_types`, `free_writing_empty` and `edit_words_kept` in Firefox and WebKit too, at most two commands at once. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Look at your own pictures before you commit them. A bar that covers the caret, a word cut off or a color that is hard to read is a fault, also when a test passes.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b11c-drawn` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B11c.md` beside this file, in the shape of `B11b.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what B11d starts from, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
