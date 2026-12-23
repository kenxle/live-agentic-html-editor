---
read-when: You are the cloud builder of slice SV5b3.
---

# Brief: build SV5b3, the routes

You build slice SV5b3 of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `SV5b3.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV5b-spec.md` beside this file. Read all of it. Build part SV5b3 only: the eleven modules under `src/server/http/` that section 1 lists, the forwarder in `src/service/routes.js`, and the edits section 1 lists for part 3, with differences D15 to D21 and D23 and no other.

Section 15 of the spec holds the orchestrator's decisions and wins over earlier sections. For you they mean:

- **`review_retired` (D16) is only written by you.** The page's side is built in another slice at the same time. The constant is `HEALTH_FIELD.REVIEW_RETIRED = "review_retired"` in `src/contract/routes.ts`; add it under exactly that name, so the two changes join.
- **D20 waits for the owner's word.** Build it as the last code commit but one, alone, with its own tests. Nothing else may rest on it.
- **The new words of section 9 wait for the owner too,** but for lines of `helper.log`. They are the last code commit, alone. Until then the row `PROTO_SERVER_ERROR` has the words a 500 has today, so that commit changes words and nothing else. D18 is not words: no path and no error text may be in a 500 from the commit that builds it.

What came after the spec was written, and is in your branch:

- SV5b1 and SV5b2 are built. Read `SV5b1.md` and `SV5b2.md`, above all "What SV5b3 starts from". `Reviews.write(id, { adopt, origins, paths, only, source })` in `src/server/store/reviews.ts` exists for `review.write`: one request, one change, one write.
- `routes.js` tests `typeof deps.reviews.x` in many places. They are all true now. Drop them.
- The case in `test/unit/service_helper.test.js` about three origins in one `review.write` moves to the tests of `http/write-route`.
- `docs/ongoing/OUTBOX_COALESCING.md` names `routes.js`; name the module that holds the thing now.

**Two tightenings that the spec does not have.** A security read of SV5b2 showed both, on the old code too. Each is a commit of its own, test first, after the forwarder works and before D20:

1. **Another letter case of a review's id is not that review.** On a disk that ignores case (a Mac), a request for `RABC123` opens the folder `rabc123`, and the server then holds a second review with the same token: it can be written to after the first is retired, and its next `meta.json` drops the retirement and `--only`. In `src/server/store/review-shelf.ts`, `learn` and `load` refuse an id that is not exactly the name of the folder on the disk (the last part of `fs.realpathSync.native(folder)`, or the folder's listing; choose what costs no more than one look). A review that does not exist yet still can be made, but not beside one whose id differs only by case. Linux does not ignore case, so make the comparison a small function that a test can hand both names, and say in the record that a Mac must run the real case.
2. **A page may not post the events that only the server writes.** `events.append` takes `review.created`, `review.adopted`, `origin.registered` and `origin.removed` from a page today, and a review made again from its log takes its token, its owner and its origins from them. Find every honest sender of `events.append` first (the review layer, `src/cli/`), and list in the record which events each sends. Then refuse, with a code from D17, every event in the vocabulary that no honest sender posts. The refusal is per event, like the other rejections: the others in the same post are still taken. If an honest sender posts one of the four, stop short of refusing that one and report it.

The post is where a person's words arrive. A post that was refused must never look taken, and one that was taken must never look refused: the page keeps the words until it is told. For each answer ask what the page does with it when the disk is full, when the log cannot be read, and when the same post comes twice. If an answer is wrong and the spec does not name it, write it down as a finding, with the steps.

Section 5 says who may call each route and what proves it, and the order of the checks is part of it. No check may move behind work, become weaker or disappear. When you are unsure, choose the reading that refuses, and say so in the record. Any difference beyond those named is a fault in the new code, or a finding to report, never something to accept.

## Set up

1. `git fetch origin && git checkout -b claude/sv5b3-routes origin/ts/sv5b3-routes`. All your work goes on `claude/sv5b3-routes`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `SV5b1.md`, `SV5b2.md` and `SV4c.md`; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server-*.md` docs beside it; `docs/CONTRACTS.md` on the routes, their answers and the failure codes; `docs/ongoing/SERVING_ARCHITECTURES.md`; `docs/ongoing/SESSION_OWNERSHIP.md`; `docs/ongoing/PERFORMANCE.md`. Then `src/service/routes.js` whole, `src/service/index.js`, `src/server/http/`, `src/server/store/event-log.ts`, `review-changes.ts` and `reviews.ts`, `src/contract/routes.ts` and `failures.ts`, `src/browser/review-layer/sync/` where it reads an answer, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each case marked **new** in section 5, see it fail on the change named there.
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
- Do section 8's two comparisons for part 3, at the sizes given there, and show each can fail as it says. The old side is the commit your branch starts from. Do every part 3 row of section 5's table on the real modules. Keep the scripts outside the repo.
- Count what section 6 names for part 3, old and new: the reads and writes of one post of one record, one `replies.poll` with nothing new, one heartbeat, one `review.write` with three origins, and ending a review with a long log.
- Every route once through a real server, with a wrong token, no token, a wrong origin and the right ones: the status and the code are what section 5 says, and equal to the old server's but for the named differences.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 7 names for SV5b3, in Chromium. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/sv5b3-routes` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `SV5b3.md` beside this file, in the shape of `SV5b1.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, findings, what SV6 and SV7 start from, the section 5 rows with what happened at each, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the two comparisons; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
