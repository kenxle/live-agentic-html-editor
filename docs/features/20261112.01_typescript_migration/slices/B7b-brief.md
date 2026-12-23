---
read-when: You are the cloud builder of slice B7b.
---

# Brief: build B7b, the Active tab and the edit rows

You build slice B7b of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B7b.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B7-B8-spec.md` beside this file. Read all of it. **Build part B7b only**, with its differences and no other. The last section, "Settled by the orchestrator", wins over earlier sections.

The modules marked B7b in section 1, and `src/layer/tab_active.js` and `tab_edits.js` become forwarders. Two other builders work beside you, on the zoom viewer (B7a) and the Done tab's rules (B8a). `record-memory.ts` is shared with B8a: write it exactly as section 10 gives it. `elements.ts` is shared with B6b, which is being built now: look at `origin/claude/b6b-rail-pieces` first, and if it holds the file, copy that one unchanged.

Do step 1 of section 11 first, alone: the five specs on a real rail **with the old tab**, passing, in a commit of their own.

Undo's tip keeps today's words. The row is forgotten before its note session ends (A8): the small fix for that is on your branch already, and must hold in the new code.

Any difference from the old code beyond the ones the spec gives your part is a fault in the new code, or a finding to report, never something to accept.

## Set up

1. `git fetch origin && git checkout -b claude/b7b-active-tab origin/ts/b7b-active-tab`. All your work goes on `claude/b7b-active-tab`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/FREE_WRITING.md`; `docs/ongoing/CHOICE_BUTTONS.md`; `docs/ongoing/STYLE_GUIDE.md`; `B6-spec.md` for the signatures of `elements.ts`. Then the old files whole, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds.
- **A slow machine is not a broken one.** The person's computer is often under heavy load. No limit, retry or poll you write may throw away finished work or say something false because things took long. Tests pass the clock in, and never depend on two things made in one millisecond.
- **The page never freezes.** Work on a key, a poll or a refresh is in proportion to what changed, on a page of 10,000 elements with several hundred records.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, with the text the spec gives.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec lists are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section 9's share for B7b: the Node run at the size given, the page run with the old bundle beside yours, and pictures 1 to 3 pixel by pixel. Show that each can fail as it says. The old side is your branch's start. Do section 4's counts for what B7b touches, old and new. Keep the scripts outside the repo.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then the browser specs the spec names for B7b, in Chromium, a handful of files at a time. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b7b-active-tab` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B7b.md` beside this file, in the shape of `B6a.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, findings, what the next part starts from, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the comparison's totals; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
