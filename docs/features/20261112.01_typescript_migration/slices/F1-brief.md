---
read-when: You are the cloud builder of slice F1.
---

# Brief: build F1, the finish of the source tree

You build slice F1 of Lahe's TypeScript migration, commits 1 to 6 of its spec, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files, and not in a throwaway clone either. List what you would remove under "To delete at cleanup" in `F1.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `F1-spec.md` beside this file. Read sections 1 to 7, 10, 12, 13 and 14 and appendices A and B whole; its last section, "Decisions of the orchestrator", wins over the sections above it. W1 and T0 to T3 (sections 8, 9, 11 and appendix C) are later slices: do not start them. **You build commits 1 to 6 of section 3. Commit 7, the deletion, is not yours:** it waits for the owner. You prove on a copy that it can be done.

Your branch starts from the page's entry (B12c) and the open edit (B11d), joined with main. Neither is on main yet, because a person still has to try the open edit's keys. A repair may come into `src/browser/review-layer/editing/` while you work, so keep your changes there to what the scripts make and what `max-lines` asks for in `open-edit.ts`.

Things to look at:

1. **The spec was written before CLI-3, CLI-6 and B12c were built.** Every count and list is made again from the commands beside it. The four commands of section 2 print `yes` on your start. `node f1-paths.mjs .` names five files that still hold code, not two: `src/cli/commands/add.js`, `session.js` and `status.js` only add names that tests read (`CLI-6.md`, departure 5). Send those tests to the modules, by hand or by a row in the script.
2. **Read the records of the slices before you:** `CLI-3.md`, `CLI-6.md`, `B11d.md` and `B12c.md`. Each has a section on what F1 starts from. From CLI-6: move `src/cli/server/command.ts` and `clone.ts` up to `src/cli/`. You may use `git mv` for that, and for the renames of section 7: a move is not a deletion. From B12c: `store.shared` goes once `editing/editing.ts` no longer imports it, and that import is the one change by hand you may make there.
3. **A test that reads a file's text goes blind when the file only hands on.** After the path script, look at every place that reads a source file as text (`readFileSync` with a path under `src/`) and see that the text it looks for can still be there. For each, break the thing it guards and see it fail.
4. **A test that writes to a module's export** did nothing in silence, or throws. List each one that the script reports and mend it by handing the function in.
5. **Names that leave the program stay,** section 7, "What must not change". Write the test that pins them first, and see each line of it fail when its name is changed. The most dangerous one is the login item's description: with other words an installed item is no longer known as Lahe's own.
6. **People's machines run on through this change.** A server, a monitor and a Codex watcher that were started from the old files go on until they are replaced. `bin/lahe.js`, the login item's program and arguments, the Stop hook's command, the wrapper and `src/server/direct-start.ts` keep their paths. A Codex watcher from before names `src/cli/codex_monitor.js` in its command line: say in your record what happens when it is started again from that path after commit 4 and after the deletion, by trying it on a copy with a state folder of its own.
7. **An old Node still gets the message, not a stack trace,** and `node bin/lahe.js --help` works in a clone with no `node_modules`.
8. **No behavior changes in F1.** The two files of `dist/` are the same before and after commit 3 but for the version and the banner, and after commit 5 but for names. Show the difference that is left and account for it. The splits of commit 6 change the page's file too: the whole Chromium suite at the end is their proof.
9. **The splits for `max-lines` are a commit of their own** that can be held out, apart from the docs. Look at the files over 400 lines again by the command, and split by what belongs together, not by length.
10. **The docs of section 12 are part of the work.** Say each fact in one place. `CLAUDE.md` must be true for the next agent who reads it: its layout, its lint paragraph, and why `bin/` is CommonJS. Change nothing else in `CLAUDE.md`.
11. **The test index** (`npm run docs:tests`) is made again and committed. `dist/` is not.

No sentence that a person or an agent reads on a screen or in a terminal changes in F1. Sentences that commits named "Keep today's ..." or "Hold ..." keep back stay as they are.

## Set up

1. `git fetch origin && git checkout -b claude/f1-finish origin/ts/f1-finish-brief`. All your work goes on `claude/f1-finish`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules); `docs/ongoing/TESTING.md`; `docs/CONTRACTS.md`; `docs/ongoing/BRAND.md`; `docs/ongoing/ARCHITECTURE.md`; `docs/diagrams/module_map.md`; `parts/target_layout.md` one folder up; the four records named above. Then `scripts/lint.js`, `scripts/build-layer.js`, `scripts/import-layers.mts`, `scripts/no_stray_helpers.js`, `playwright.config.js`, `src/shared/manifest.js` and `eslint.config.mjs`.

## How to build

- Test first where F1 brings something new: the two lint checks, the test of the module kinds, the pinned names, `max-lines`. Section 14 says what each must be seen to fail on.
- Keep the two scripts outside the repo. If you must change one, put the changed text into `F1.md`, so the reviewer can run it again and look only at what is left.
- After each script run, read the whole list "for a person", and settle every line of it.
- Test behavior, not implementation. Pin counts of work, never milliseconds. A test must not depend on how fast the machine is: pass the clock in.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. The scripts' edits, the list of section 4 and the points above are allowed. Do not change a file outside the spec's lists. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- `npm run gate:unit` after each of the six commits, as the table of section 3 says.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then **the whole browser suite once in Chromium**, because the scripts change what most specs load. Run one at a time. A failure is read and explained, not just rerun.
- Then the proof for the deletion, on a copy outside the repository: move the files of section 10's list aside with `mv`, turn on the lint rule "no `.js` under `src/`", and run lint, the unit suite, the bundle check against a build of your own, `npx playwright test --list`, and ten browser specs of your choice. **Write the list in `F1.md` as exact paths, one per line, in the order of section 10's table, with the count of each row.** The owner says yes to that list, so it must be whole and nothing on it may still be needed. Add a row for the five one-off scripts, marked as the owner's choice.
- Leave the change to the lint rule, and any other line that can only go in with the deletion, as a patch in `F1.md`.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/f1-finish` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `F1.md` beside this file: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what the scripts did (their final output, counts only) and every place done by hand, the deletion list with its proof, what W1 and T0 to T3 start from, proof with the exact counts, old test cases accounted for, the files over 400 lines before and after, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; what is left of the difference in `dist/`; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
