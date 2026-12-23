---
read-when: You are the cloud builder of slice SV6d.
---

# Brief: build SV6d, only what changed

You build slice SV6d of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `SV6d.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV6-spec.md` beside this file. Read sections 1, 2 ("Kept", "The list's answer" and what they lean on), 3, 4 (the types and SV6d), 5 to 15. Section 15 holds the orchestrator's decisions and wins over earlier sections. `SV6a.md`, `SV6b.md` and `SV6c.md` say what the parts before you built and what you start from.

Build part **SV6d**: the server sends the Library page only what changed, and the page holds the list. Four steps, in section 11.

The orchestrator reads `list-answers.ts` and `held-list.ts` line by line, and the first gets a security review.

Things to look at:

- **A page that misses an answer must not stay wrong.** An answer can be lost, come late, come twice, or come after a newer one; a tab can sleep for a day; the server can start again. After the next good answer the page holds exactly the whole list. The random runs of section 8, row d, prove it. Add answers that arrive late and out of order to them.
- **An old page and a new server, and the reverse.** A page that sends no stamp gets the whole list, as today. A page that gets no `stamp` keeps working as today.
- **The row is not redrawn when nothing in it changed.** A Library with 7,300 reviews is open all day beside an agent that works. `library_large` counts the work; keep or add the case that shows a poll with one changed review draws one row, and that a half typed name, an open menu and the focus stay.
- **D12's sentence is the owner's.** The server answers `not_written` since SV6b, and the page shows the plain "is open in a new tab" line. The new sentence is your last code commit, alone, so that it can be held back, with its page test and a screenshot of the row.
- **Three changes to how long a click counts** wait for the owner on another branch. Do not build them.

**Beside you:** other builders have the page's rules module and the drawing of an open edit. Leave the review layer alone.

## Set up

1. `git fetch origin && git checkout -b claude/sv6d-only-changes origin/ts/sv6d-only-changes`. All your work goes on `claude/sv6d-only-changes`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `docs/ongoing/code/README.md` (the TypeScript and comment rules), `server-library.md`, `browser-library-page.md`, `domain.md` and `contract.md` beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/LIBRARY.md`; `B13.md` on the Library page; `SV5b3.md` on the routes; `SV6a.md`, `SV6b.md`, `SV6c.md`. Then `src/server/library/` and `src/browser/library-page/` whole, and each caller section 3 names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each check of section 5 and each difference of section 9 that is yours, see the test fail without it first.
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
- Do section 8's comparison, row d, changes against the whole, and show that it can fail in the ways that section names. Keep the scripts outside the repo. The differences the spec gives your part are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then `catalog_library`, `catalog_page`, `library_drawing`, `library_large`, `library_stable_address` and `catalog_cross_site` in Chromium. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/sv6d-only-changes` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `SV6d.md` beside this file, in the shape of `SV6b.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what SV7 starts from, findings, proof with the exact counts, the comparison and how it was seen to fail, the counted file calls, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the comparison; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
