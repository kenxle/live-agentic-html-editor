---
read-when: You are the cloud builder of slice B9c.
---

# Brief: build B9c, the timers and the window

You build slice B9c of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B9c.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B9-spec.md` beside this file. Read all of it. Build part B9c only, in the six steps section 11 gives it, with the differences section 9 lists under B9c. Section 15, "Settled by the orchestrator", wins over earlier sections. B9a and B9b are merged and in your branch; `B9a.md` and `B9b.md` say what they left, and "What B9c starts from" in `B9b.md` is your first page.

This is the part where work is lost, or two windows write at once, when it is wrong. `src/layer/sync.js` becomes a forwarder and every timer, the flush, the judge, the poll, the window and leaving move into modules. The security of `window-hold`, `page-leaving`, `requests` and the parsers is read by a second reviewer.

**What is not in the spec, and is yours:**

1. **Main moved since the spec.** PR #156's review changed B9b: a post is told "retired" only by the code `PROTO_REVIEW_RETIRED`; an answer that names none of the events sent is an error with a growing wait; a beat's times are taken only from 1 to 86,400 seconds; `granted: false` with a 200 is a refusal; the token never reaches an error text. Carry all of it, with its tests. `noteErrorStatus`, `judgeNotStored`, `retireReview`, `retired`, `lastPostRefused` and `postSilentSince` in `sync.js` move into `connection` and `poster`.
2. **The poll's cursor moves only after its answers were handled**, or each listener is guarded, so that a listener that throws loses no answer. Write the test first.
3. **`review_retired`** (`SV5b-spec.md`, H1 and D16): health will tell a page at a retired review's own address that the review is retired. The server's half comes with SV5b3. You add `HEALTH_FIELD.REVIEW_RETIRED = "review_retired"` to `src/contract/routes.ts` and read it: the page then says what it says today for a retired review and stops posting. An older server that sends nothing changes nothing. Test it with a made-up answer.
4. **D16 of `B9-spec.md` is a commit of its own, just before the words.** The owner has not answered. Everything must be whole without it.
5. **The words are your last code commit, alone.** That is the new sentence for "Review here" with no answer (D18): "Lahe did not answer, so this window is still read-only. Try again in a moment." Two sentences of B9b were held back by commit `08a9733b`; leave them held back.
6. **Three board rows** in `docs/BULLETIN.md` are about this code: LAHE-window-goodbye-firefox-flake, LAHE-reload-claim-chip-flake and LAHE-quick-reload-refused. Say in your record what your code does to each. Do not edit the board.
7. `reload_parts.js` and `sync_parts.js` go when nothing loads them: empty each to a two-line stub, take it out of the manifest as the spec says, and list it under "To delete at cleanup".
8. `test/unit/page_version.test.js` drives the whole client. Its cases move or are listed as dropped with the reason.

Ask of every limit, retry and poll: what happens on a machine that is slow and not broken? The owner works on a heavily loaded computer, and false "Lahe is down" and "open in another window" messages are what this rewrite is for. A late timer proves nothing about the server.

What comes off the wire is `unknown` until it is parsed, and an answer with wrong types is an empty answer, never a crash. No token, secret or page text may reach a log line, an error message or a chip.

The old side of any comparison is your branch's start, not `179247df`. Any difference beyond the ones the spec gives your part is a fault in the new code, or a finding to report, never something to accept.

## Set up

1. `git fetch origin && git checkout -b claude/b9c-window origin/ts/b9c-window`. All your work goes on `claude/b9c-window`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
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
- Do section 10's old-against-new run for part c, 2,000 runs of 200 steps, and show that it can fail as it says. Keep the scripts outside the repo.
- The rows of section 6 for `window-hold`, `page-leaving` and the parsers are tests, not reading.
- Every test names its own server address. With none, the client falls back to port 7817, a person's real helper.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then the browser specs the spec names for B9c, in Chromium, a handful of files at a time. Run the ones about two windows, leaving, reloading and the page cache in Firefox and WebKit too. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b9c-window` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B9c.md` beside this file, in the shape of `B9a.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, findings, what the next part starts from, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the comparison's totals; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
