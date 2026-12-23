---
read-when: You are the cloud builder of slice SV4b.
---

# Brief: build SV4b, drawing a page and serving it

You build slice SV4b of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `SV4b.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV4-spec.md` beside this file. Read all of it. Build part SV4b only: seven modules in `src/server/sites/` (`page-render`, `site-render`, `rebuild`, `served-tag`, `page-answers`, `page-routes`, `lahe-pages`), with differences D1 to D5 and no other. SV4a is built and is under you: read `SV4a.md`, above all its Findings and "What SV4b starts from".

Section 14 of the spec holds the orchestrator's decisions and wins over earlier sections. For you they mean:

- D1 to D5 are accepted, with the wordings of section 7.
- **Leave `src/layer/overlay.js` alone, and skip step 5 of SV4b's order of work.** The rail's two sentences go to another slice. You write the tag's new values (`slow`, `failed`, `pandoc`).
- D9 and everything of SV4c stay where they are. `projection.js`'s timer guard must be there, unchanged, when you finish.

One decision more. Four names in `page_routes.js` serve only tests today: `registryEntry`, `movesFor`, `pickReview` taking `{filePaths, realFile, mounted}`, and `aliasesFor(dir, site)`. Change the calls in `each_page_comments`, `review_follows_document`, `sites_binding` and `sites_mappers` to the new modules' names and shapes, so that `page_routes.js` becomes a plain forwarder. Change only how those tests call the code, never what they expect, and list each edit.

This code decides which files on the person's computer a page address may read, and which page is sent a review's token. The order of the checks in B84 is part of the behavior. When you are unsure, choose the reading that refuses, and say so in the record. Any difference beyond D1 to D5 is a fault in the new code, or a finding to report, never something to accept.

## Set up

1. `git fetch origin && git checkout -b claude/sv4b-page-serving origin/ts/sv4b-page-serving`. All your work goes on `claude/sv4b-page-serving`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Install pandoc 3.8 or newer. The one Linux packages (3.1.3) lacks an extension Lahe names. Take it from pandoc's own releases on GitHub. If this machine cannot reach them, carry on: the slow and failing cases use the stand-in pandoc. Then say plainly which tests and comparisons did not run with the real one.
6. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `SV4a.md`; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server-*.md` docs beside it; `docs/ongoing/STABLE_ADDRESSES.md`; `docs/ongoing/STATIC_SITE_FOLDER.md`; `docs/ongoing/SERVING_ARCHITECTURES.md`; `docs/ongoing/PERFORMANCE.md`. Then `page_routes.js` and `rebuild.js` whole, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each case marked **new** in section 5, see it fail on the change named there.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds.
- **A slow machine is not a broken one.** The person's computer is often under heavy load. No limit, retry or poll you write may throw away finished work or say something false because things took long. Section 12 lists each one. Tests pass the clock in, and never depend on two things made in one millisecond.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, as section 10 says.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec and this brief list are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section 6's two comparisons for SV4b, at the sizes given there, and show each can fail as it says. Do every SV4b row of section 5's "can it fail" tables on the real modules. Keep the scripts outside the repo.
- Count the file reads and pandoc runs of a page load, old and new, as section 2's cost table does. None may grow.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 6 names for SV4b, in Chromium. Never the whole browser suite. A failure is read and explained, not just rerun.
- **One picture is wanted.** The "not there right now" page (D4) in light and in dark, taken from a real server, as `shots/sv4b-not-there-light.png` and `shots/sv4b-not-there-dark.png` beside this file. Show a made-up path. Look at both before you commit them.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/sv4b-page-serving` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `SV4b.md` beside this file, in the shape of `SV4a.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, findings, what SV4c starts from, the section 5 rows with what happened at each, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of both comparisons; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
