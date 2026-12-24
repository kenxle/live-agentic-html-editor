---
read-when: You are the cloud builder of the false-conflict repair.
---

# Brief: an edit that is on the page, or could be, is called a conflict

You repair two faults of Lahe, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `fix-false-conflicts.md`. Test code that removes the temp files it made is fine.

## Your work

Read `fix-repeated-paragraph.md` beside this file first. Its section "Found and left" names two faults that main has today. Mend both, each in its own commits:

1. **An edit whose words hold `&` or `<` is called a conflict after every reload,** a plain rewording too. `blockText` keeps `&amp;` as it is written, the page says `&`, and the two are compared. `test/unit/domain/block-text.test.ts` pins that reading, and the server uses it too.
2. **A plain rewording to a word that another paragraph starts with** is held as a conflict on that other paragraph after a reload, and the edit is not put back. Rewording a paragraph to "Warm" above "Warm up for ten minutes" shows it. An edit with new blocks no longer has this fault: `run-anchor.ts` is how it was mended there.

Things to look at:

- **Find every reader of `blockText` before you change what it says,** in the browser, in the server and in the commands. Records that are stored today must go on working: an edit made before your change, with `&amp;` in it, has to be found, compared and put back after it, and the agent's drain has to print what it prints today unless the old words were wrong. If the reading cannot change, compare in another way.
- **All the entities, not two:** `&`, `<`, `>`, a quote, a space that does not break, a numeric one, and words that look like an entity but were typed as text (`&amp;amp;`). Real words of the page that say `&lt;b&gt;` must not turn into markup anywhere. This is a security matter as well: text that a page or a record holds is never written as HTML by your change where it was not before.
- **The second fault is about which place is taken when words fit more than one.** The saved neighbours decide. A place whose words fit no version of the record gives way to one that does. When nothing decides, the edit is held with a true sentence, and never written over another paragraph. That last one matters most.
- **What a person sees:** no sentence changes.
- **Cost:** the search runs at every pass, on pages of 10,000 elements with several hundred records. Count the readings, and hold them by a case in `large_review.spec.js` if a pass reads more than today.
- A guard over generated pages and records, in the way `replay_run_settles.test.js` does it: a page that has the edit is never written to and never called a conflict; from the source, writing ends by the second pass; an undo writes only in its first pass.

The orchestrator reads the whole source change line by line.

**Beside you:** another builder has `src/cli/` and the server's start. Leave `src/cli/` alone, and in `src/server/` change only a reader of `blockText` that has to follow.

## Set up

1. `git fetch origin && git checkout -b claude/false-conflicts origin/ts/false-conflicts-brief`. All your work goes on `claude/false-conflicts`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; `fix-repeated-paragraph.md`; `docs/ongoing/code/README.md` (the TypeScript and comment rules), `browser-review-layer-review.md`, `browser-review-layer-anchoring.md` and `domain.md` beside it; `docs/ongoing/FREE_WRITING.md`; `docs/ongoing/FINGERPRINTING.md`; `docs/ongoing/PERFORMANCE.md`; `docs/diagrams/replay_branches.md`. Then `src/domain/block-text.ts`, `src/domain/text.ts`, `src/browser/review-layer/review/` and the callers of both.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. 
- Fix the cause, not the two examples.
- Test behavior, not implementation. Pin counts of work, never milliseconds.
- **A slow machine is not a broken one.** The person's computer is often under heavy load. No limit, retry or poll you write may throw away finished work or say something false because things took long. Tests pass the clock in, and never depend on two things made in one millisecond.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, where the docs named above keep it.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. If a test pins the fault itself, change it and name it in your record.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then every spec in `test/browser/` whose name starts with `replay_`, `free_writing_`, `edit`, `paragraph_break`, `run_settles` or `highlights_after_reload`, and `large_review` by itself, in Chromium; then `edit_words_kept`, `run_settles` and your new spec in Firefox and WebKit. Check that each spec file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/false-conflicts` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `fix-false-conflicts.md` beside this file, in the shape of `fix-repeated-paragraph.md`: the cause of each, what a person will notice, the change, what else had the same cause, seen failing first, the guard, found and left, proof with the exact counts, not run, to delete at cleanup. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
