---
read-when: You are the cloud builder of slice B9b.
---

# Brief: build B9b, requests, events and words

You build slice B9b of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B9b.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B9-spec.md` beside this file. Read all of it. **Build part B9b only**, with its differences and no other. The last section, "Settled by the orchestrator", wins over earlier sections. `B9a.md` says what the part before you left.

Six modules in `src/browser/review-layer/review/sync/` (`attention`, `requests`, `item-events`, `refusals`, `claim-answer`, `connection-words`), the edits section 1 lists for part b, and differences D4, D5, D6, D7, D9, D10, D11, D22 and D25. `src/layer/sync.js` calls the modules through `sync_parts.js` and keeps every timer, the flush, the judge, the poll, the window and leaving. Do not touch those beyond the small edits the spec names, however tempting: B9c follows and takes them.

Section 15 of the spec, for you:

- D7, D12 and D14 are on main already, under other names. Carry D7's behavior into `refusals`; leave the other two where they are.
- **The new sentences a person can read (section 5's wording table, D11 and the words of D5 and D6) wait for the owner's yes.** Build the behavior with today's sentences wherever a sentence exists. Then put every new sentence in your LAST code commit, alone, with its test edits, so that it can be left out. If a chip needs a sentence that does not exist today, use the proposed one and say so.

`requests` and the parsers are read again for security. No token, secret or page text may reach a log line, an error message or a chip. What comes off the wire is `unknown` until it is parsed, and an answer with wrong types is an empty answer, never a crash.

The old side of any comparison is your branch's start, not `179247df`.

Any difference from the old code beyond the ones the spec gives your part is a fault in the new code, or a finding to report, never something to accept.

## Set up

1. `git fetch origin && git checkout -b claude/b9b-requests origin/ts/b9b-requests`. All your work goes on `claude/b9b-requests`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/SERVING_ARCHITECTURES.md`; `docs/CONTRACTS.md` where it speaks of `events.append`, `window.claim` and refusals. Then the old files whole, and the callers the spec names.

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
- Do section 10's old-against-new run for part b, with every kind of record, every route and answers of every status and shape, and show that it can fail as it says. Keep the scripts outside the repo.
- The rows of section 6 for `requests` and the parsers are tests, not reading.
- Every test names its own server address. With none, the client falls back to port 7817, a person's real helper.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then the browser specs the spec names for B9b, in Chromium, a handful of files at a time. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b9b-requests` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B9b.md` beside this file, in the shape of `B9a.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, findings, what the next part starts from, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the comparison's totals; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
