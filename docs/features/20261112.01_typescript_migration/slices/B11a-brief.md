---
read-when: You are the cloud builder of slice B11a.
---

# Brief: build B11a, the words and the records of an edit

You build slice B11a of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B11a.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B11-spec.md` beside this file. Read all of it. Build part B11a only, the words and the records, in the five steps section 12 gives it. Section 15 holds the orchestrator's decisions and wins over earlier sections.

This part holds nearly all the ways an edit lost a reviewer's words, so it is the one where a mistake costs most. The orchestrator reads `edit-session.ts`, `edit-records.ts`, `run-fields.ts`, `moved-words.ts` and `take-back.ts` line by line.

**What is not in the spec, and is yours:**

1. **Three of its faults are fixed on main already** (PR #157): undo of a reworded block and the second record after a reload (D2, D3), and the second half of a split title (D1). `editing.js` holds them as small edits: `elementFor` asks `replayRef().elementOf`, `tailTagFor`, `runBlockOf`. Move the behavior into your modules and take the old lines out. Keep the 8 cases of `test/browser/edit_words_kept.spec.js`; add the ones that section 6 gives your part and that are missing.
2. **`record-finder` asks for a record with new blocks by its anchor view** (section 15, item 2). An element remembered for one of several blocks with equal text wins over a search (O5).
3. **`page-write.ts` cleans `after_html`** (section 8, item 2 for the owner). First a test in which a stored record with a handler runs its code on the old bundle. `before_html` and `after_html` that the reviewer really made must come out the same as before.
4. **New sentences are your last code commit, alone:** the two undo refusals and "Not saved yet: this browser's storage is full. Keep this page open." if your part shows it. Everything must be whole without them.
5. **One pinned test turns round** (D6, "recovery leaves a first draft alone"). Say in its commit why.

**Beside you:** other builders have `src/layer/sync.js` (B9c), `src/layer/overlay.js` (the rail) and the page script `inject.js` (B11e). Leave those files alone but for a caller the spec names.

## Set up

1. `git fetch origin && git checkout -b claude/b11a-edit-records origin/ts/b11a-edit-records`. All your work goes on `claude/b11a-edit-records`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/FREE_WRITING.md`; `docs/CONTRACTS.md`; `docs/ongoing/BRAND.md`; `B5a.md`, and `B6b.md` as an example of a finished slice and its record. Then `src/layer/editing.js` whole, `src/browser/review-layer/review/` where you call it, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 7 that is B11a's (D1 to D8, D12 to D15, D24), see the test fail on the old behavior first.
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
- Do section 10's run for part a, in Node: 20,000 random sittings, 400 lists of 60 steps, then the 600 lists with storage refusing, and show that each can fail. Keep the scripts outside the repo. The differences the spec gives your part are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 6 names under "Every part, the editing list", "Also with them" and `large_review`, in Chromium, and `edit_words_kept`, `free_writing_seams` and `editing_undo` in Firefox and WebKit too, at most two commands at once. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Put before and after pictures of a split title (D1) and of an undone rewording, light and dark, in `docs/features/20261112.01_typescript_migration/shots/` as `b11a-*.png`, from the made-up test pages, and look at each one before you commit it.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b11a-edit-records` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B11a.md` beside this file, in the shape of `B6b.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what B11b, B11c and B11d start from, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
