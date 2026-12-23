---
read-when: You are the cloud builder of slice SV7a.
---

# Brief: build SV7a, a request

You build slice SV7a of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `SV7a.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV7-CLI-spec.md` beside this file. Read its part A whole, part C, and "Decisions of the orchestrator" at its end, which win over the sections above them. Part B is the commands, which others build.

Build part **SV7a**: a request, from the socket to the handler. Five steps, in section A11. `src/service/index.js` goes on starting, listening and stopping as today, and calls your `createDispatch`. Leave the start, the timers and the stop alone: they are SV7b's, and the busy-server repair (`fix-busy-server.md`) changed them since the spec was written. Where a line number of the spec no longer fits, find the code by its name.

The orchestrator reads `dispatch.ts`, `bodies.ts`, `preflight.ts`, `page-addresses.ts` and the four `*-requests.ts` line by line, and they get a security review.

Things to look at:

- **The order of the checks is the product here.** Section A5 lists it for each kind of route. Every row of "Each check" that names something SV7a owns: make the change in your module, see the test fail, put it back, and hand back the table with what you saw. A row marked new needs a new test.
- **No check is weakened, moved or merged.** If two checks look like one, keep both and say so.
- **D2, the readable 413, is the owner's** and not decided. First build `bodies.ts` so that a body over its limit is cut off as today, with every other rule of the module. The 413, its row `PROTO_TOO_LARGE`, its two sentences and its tests are your last code commit, alone, so that it can be held out by one revert. Nothing else may rest on it. The comparison is run on both.
- **H3, N2 and N3 are part b.** `page-addresses.ts` has today's rule.
- **A request that waited while the server started** is answered in the order it came, and a page's last post is carried out though the page has gone. A closing tab is how a reviewer's last words arrive.
- **D4, the Library as seen:** when the answer has gone out, not when it was made. SV6d has just changed what that answer is; `SV6d.md` says how. An answer that says "nothing changed" is a look at the Library too.
- **The names other files use** go on working through the forwarder of the door. The 81 test files that start a server are not edited, but for the cases A7 lists.

**Beside you:** other builders have the review layer's start and the open edit. Leave `src/browser/` and `src/layer/` alone.

## Set up

1. `git fetch origin && git checkout -b claude/sv7a-requests origin/ts/sv7a-requests`. All your work goes on `claude/sv7a-requests`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server*.md` docs beside it; `docs/CONTRACTS.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STABLE_ADDRESSES.md`; `SV5b3.md` on the routes, `SV4b.md` on pages, `SV6d.md` on the Library's list, `fix-busy-server.md` on the start. Then `src/service/index.js` and `src/service/request_door.js` whole, `src/server/http/` whole, and each caller section A3 names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each check of section A5 and each difference of section A9 that is yours, see the test fail without it first.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds.
- **A slow machine is not a broken one.** The person's computer is often under heavy load. No limit, retry or poll you write may throw away finished work or say something false because things took long. Section A10 lists each one. Tests pass the clock in, and never depend on two things made in one millisecond.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, as section A12 says.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec and this brief list are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section A8's comparison, part a, old against new, and show that it can fail in the ways that section names. Only D2, D4 and D9 may differ. Keep the scripts outside the repo. The differences the spec gives your part are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then `page_messages`, `graceful_failure`, `status_truth`, `helper_restart_holds`, `file_origin`, `csp_refusal`, `catalog_page`, `catalog_library`, `catalog_cross_site`, `library_stable_address`, `menubar_summary`, `stable_addresses_sites` and `serve_time_inject` in Chromium. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/sv7a-requests` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `SV7a.md` beside this file, in the shape of `SV6b.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what SV7b starts from, findings, proof with the exact counts, the comparison and how it was seen to fail, the counted file calls, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the comparison; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
