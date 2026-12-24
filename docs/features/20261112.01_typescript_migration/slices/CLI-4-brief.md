---
read-when: You are the cloud builder of slice CLI-4.
---

# Brief: build CLI-4, `lahe add`, `lahe review`, `lahe write` and `lahe library`

You build slice CLI-4 of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `CLI-4.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV7-CLI-spec.md` beside this file. Read its part B whole, part C, and "Decisions of the orchestrator" at its end, which win over the sections above them.

Build part **CLI-4**: `src/cli/reviews/`, `src/cli/add/`, `src/cli/review/` and `src/cli/library/`, with `add.js`, `review.js` and `library.js` over them (`lahe write` runs through `review.js`). The order of the steps is in section B11, the shapes in section B4.

The spec was written before CLI-1 was built. Where a line number or a name no longer fits, find the code by what it does. `CLI-1.md` says what is there: read "What CLI-2, CLI-4 and CLI-5 start from", the departures, and "After the review". In short: `findServer` for a look, `ensureServer` for a server, `stopServer`, `readyOrNull`, `whyUnusable` for the sentence; `streamsOf`, `stateDirFrom` and `CLONE` are in `src/cli/server/` until CLI-6 moves them.

The orchestrator reads every new module and the change of each old command line by line.

Things to look at:

- **No token and no secret goes to a program that is not proved to be this folder's server** (X4). `CLI-1.md`, "After the review", names what is still open: `review retire` gives the CLI secret to anything that answers `{"ok":true}`, and `lahe review` a review's token to a program with a copied contract number. Ask for `isOnRecord` before every request that carries one. A server that is writing a damaged `service.json` again needs up to 15 seconds: wait for it as `ensure-server.ts` does, and never refuse it for being slow. Try it against a program that holds the port from the start, one that takes it later, and the real server under load.
- **Text of another program is escaped before it is printed**: the `detail` of a refusal and the address in the answer to `site.bind`. The escape that `src/server/store/helper-log.ts` has is the one to use.
- **R3 to R5 are the risk:** one review for a file, never another session's review by accident, and nothing written over a file that appeared in between. A person's page is changed only as the options say.
- **D34, your half:** a review that exists is changed through the server and its log is written by nobody else. The list in `service.json` stays until CLI-6: your code reads it in one place, or not at all.
- **D29:** every `meta.json` is read once for each command. **D35:** three flags that no doc names are unknown options; check that nothing in the repo, the skill or the docs passes them.
- `add.startHelper` stays for the one case of `always_on` that uses it.
- **What agents read word for word** (section B3) does not change. A behavior that is new gets the spec's sentence, named in your record. The other words that section B9 gives your part are the owner's: one last commit, alone, that one revert takes out.
- **A slow machine is not a broken one.** A command that only reads falls back to the disk when the server is silent, and says so on standard error. A command that must change something through the server stops, and says that it can be run again. Nothing is ended or thrown away because it took long.
- **Every command works after each of your commits.** The old file at its old path becomes a few lines that call your folder, and keeps every name that tests and other commands use. Check who uses each before you move it.
- **Cost:** hold the counts that section B6 gives your part by a test that counts file calls, at 500 and at 5,000 reviews.

**Beside you,** at the same time, others build the other two of CLI-2, CLI-4 and CLI-5. Leave `src/cli/status`, `session`, `watch`, `install`, `reply` and `hook` alone, and `src/browser/`, `src/layer/` and `src/domain/` too. In `src/cli/server/` and `src/server/` change only what your part of the spec names. The manifest, `tsconfig` files, `docs/ongoing/code/cli.md` and `target_layout.md` are shared: keep your changes there to lines of your own.

## Set up

1. `git fetch origin && git checkout -b claude/cli-4-review origin/ts/cli-4-review-brief`. All your work goes on `claude/cli-4-review`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server*.md` docs beside it; `docs/CONTRACTS.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STABLE_ADDRESSES.md`; `docs/CLI.md`; `docs/ongoing/code/cli.md`; `CLI-1.md`; `docs/ongoing/STABLE_ADDRESSES.md`, `docs/ongoing/STATIC_SITE_FOLDER.md`, `docs/ongoing/LIBRARY.md`, `skills/lahe/references/review.md` and `library.md`; `src/cli/commands/add.js`, `review.js`, `write.js` and `library.js` whole, `src/server/sites/` and `src/server/reviews/` for what they call; `src/cli/server/` whole; and each caller section B4 names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each check of section B5 and each difference of section B9 that is yours, see the test fail without it first.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds.
- **A slow machine is not a broken one.** The person's computer is often under heavy load. No limit, retry or poll you write may throw away finished work or say something false because things took long. Section B10 lists each one. Tests pass the clock in, and never depend on two things made in one millisecond.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, as section B12 says.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec and this brief list are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section B8's comparison for your part, old against new, and show that it can fail in the ways that section names. The old side is the commit your branch starts from. Only these differences may appear: D29, D34 and D35, and the refusals of the first two points above. Keep the scripts outside the repo. Use real servers with state folders of their own.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then `ac1_walk`, `install_walk_3b`, `static_site_folder`, `markdown_render`, `review_follows_document`, `multi_page_review`, `comments_follow_move`, `r10_offline_fallback` and `file_origin` in Chromium. Check that each spec file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/cli-4-review` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `CLI-4.md` beside this file, in the shape of `CLI-1.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what CLI-6 starts from, findings, proof with the exact counts, the comparison and how it was seen to fail, the counted file calls, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the comparison; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
