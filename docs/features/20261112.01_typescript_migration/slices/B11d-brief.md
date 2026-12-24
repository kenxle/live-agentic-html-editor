---
read-when: You are the cloud builder of slice B11d.
---

# Brief: build B11d, the open edit

You build slice B11d of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B11d.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B11-spec.md` beside this file. Read all of it. Build part B11d only, the open edit, as sections 5 and 12 give it: `run-edit`, `cell-edit`, `page-events`, `editing.ts`. `src/layer/editing.js` becomes a forwarder that holds no rule. Differences D10, D11 and what is left of D23, case 13 of `edit_words_kept`, and the walk of section 10. Section 15 holds the orchestrator's decisions and wins over earlier sections. `B11a.md`, `B11b.md` and `B11c.md` say what the parts before you built; "What B11d starts from" in the last two is what you take over.

This is the last part of the editor, and the one that holds a person's words while they type. The orchestrator reads `run-edit.ts`, `cell-edit.ts` and `editing.ts` line by line.

**What is not in the spec, and is yours:**

1. **`editing.waiting(): readonly string[]`** joins the `Editing` interface: the ids of edits whose words storage refused and that are held in memory only. `edit-records.ts` has the list. `isEditing` keeps its meaning. `isBusy` in `src/layer/index.js` asks both, so that Lahe's own reload waits for words that would be lost (difference D15 of `B12-spec.md`). Prove it in a browser: storage refuses, Present mode ends the edit, the page is rebuilt, and no reload comes until storage takes the words. Another builder is moving `isBusy` into a rules module on `claude/b12a-rules`: change only that one line of it, and name the line in your record.
2. **Sentences wait for the owner.** The branch holds back several new sentences, among them the notice of the bar for an edit that could not be saved. Two commits say so in their messages: "Keep today's sentences of undo and the edit bar until the owner has answered" and "Keep today's sentence of the shortcuts panel until the owner has answered". Change no sentence, and bring none of these back. Where the bar would say it, leave one place where the sentence goes, and say in your record what bringing it back takes.
3. **A page that takes Lahe's root away.** `writing-aids.ts` keeps a placeholder or a screen reader line that is in a root no longer on the page, and then never shows it again. The frame, the bar and the line move to the new root. Make these two do the same, with a browser case that fails first.
4. **An error in one place must not leave the edit half alive.** If a handler, the frame's look or the page's own code throws while an edit is open, the next key must still be saved, and Escape must still end the edit. Write the cases: a page listener that throws on `input`; a page that takes the open block away between two keys; a frame that throws once.
5. **Two kinds of open edit, one interface.** `isRun()` is asked in many places today. After you, only the place that opens an edit knows the kind. If something outside must know, the interface is missing something: say what.

**Beside you:** other builders have the rules module and the page's entry file (`src/shared/`, `src/layer/index.js`), and the Library. Leave them alone but for the one line of point 1 and the callers the spec names.

## Set up

1. `git fetch origin && git checkout -b claude/b11d-open-edit origin/ts/b11d-open-edit`. All your work goes on `claude/b11d-open-edit`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/FREE_WRITING.md`; `docs/CONTRACTS.md`; `docs/ongoing/BRAND.md`; `B6b.md`, for how the rail draws and measures; `B11a.md`; `B11c.md`; `B11b.md`, which is also the example of a finished slice and its record; section 2 of `B12-spec.md` on `origin/ts/b12a-rules`, on what holds off a reload (Z1 and what follows). Then `src/layer/editing.js` whole, `src/browser/review-layer/review/` where you call it, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 7 that is B11d's (D10, D11), and points 1, 3 and 4 above, see the test fail on the old behavior first.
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
- Do section 10's walk for part d, 8 seeds of 300 steps on each of the five pages, old bundle against new, and show first that it can fail in the four ways that section names. Read "Keeping the walk steady" before you write it. Every difference that is left is explained one by one, never as noise. Keep the scripts outside the repo. The differences the spec gives your part are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 6 names under "Every part, the editing list", "Also with them" and `large_review`, in Chromium, and those under "Part d" in Chromium too, and `edit_words_kept`, `free_writing_types`, `free_writing_seams`, `free_writing_host`, `paragraph_break`, `editing_undo` and `typing_caret_vs_repaint` in Firefox and WebKit too, at most two commands at once. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Nothing drawn changes in this part, so it needs no pictures. If something does look different, stop and find out why.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b11d-open-edit` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B11d.md` beside this file, in the shape of `B11b.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what B12 starts from, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
