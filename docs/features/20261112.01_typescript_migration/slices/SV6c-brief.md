---
read-when: You are the cloud builder of slice SV6c.
---

# Brief: build SV6c, the menu bar's count

You build slice SV6c of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `SV6c.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV6-spec.md` beside this file. Read sections 1, 2 ("A read that fails", "Who is on a session", "What waits for you", "The menu's answer", "What is written, and a stop half way"), 3, 4 (the types and SV6c), 5 to 15. Section 15 holds the orchestrator's decisions and wins over earlier sections.

Build part **SV6c**, what the menu bar shows, in the four steps of section 11.

The orchestrator reads `unread.ts`, `cutoff.ts`, `kept-parts.ts` and `summary.ts` line by line.

Things to look at:

- **A waiting question must never vanish from the count,** and the count must never say "nothing waits" while the server has not looked yet. `still_reading` (D20) says that, and the newest logs are looked at first.
- **The installed app is older than your server.** It reads the fields it knows. No field is taken away or changes its meaning, and `summary_version` stays 1. You change no Swift: the orchestrator does that on a Mac. The words the app will show for `still_reading` are the owner's.
- **The poll is the most called request there is:** every 5 seconds, all day, on a folder of 5,000 reviews. Section 6 has the counts of file calls that hold. Count them before and after, at 200 and at 5,000 made-up reviews.
- **SV6-0's repairs live in your files now.** Your modules take them over with their tests, `test/unit/library_one_failed_read.test.js`: a list or a cutoff that cannot be read just now keeps what was known.

**Beside you:** two other builders have the other two parts of SV6, from the same start. You share one new file, `listed-parts.ts`: write it with exactly the bytes section 4 gives, so that git can join the three. Leave their files alone. The manifest and `target_layout.md` will meet by a line each; that is the orchestrator's to solve.

Differences that change what a person reads are for the owner. Build the behavior with today's words, and put a new sentence, if your part has one, in your last code commit, alone.

## Set up

1. `git fetch origin && git checkout -b claude/sv6c-menu-summary origin/ts/sv6c-menu-summary`. All your work goes on `claude/sv6c-menu-summary`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `docs/ongoing/code/README.md` (the TypeScript and comment rules), `server-library.md`, `server-store.md` and `server-sessions.md` beside it; `docs/ongoing/PERFORMANCE.md`; `SV6-0.md`; `SV4c.md` on answers and `readOnce`; `docs/ongoing/MENU_BAR.md`; `macos/menubar/LaheMenuBar.swift`, the part that decodes the answer. Then `src/service/summary.js` whole, the parts of `src/service/catalog_reader.js` that count unread replies, and each caller section 3 names.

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
- Do section 8's comparison, part c, both rows, old against new, and show that it can fail in the ways that section names. Keep the scripts outside the repo. The differences the spec gives your part are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then `menubar_summary` in Chromium. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/sv6c-menu-summary` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `SV6c.md` beside this file, in the shape of `SV5b2.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what the other parts of SV6 and SV7 start from, findings, proof with the exact counts, the comparison and how it was seen to fail, the counted file calls, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the comparison; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
