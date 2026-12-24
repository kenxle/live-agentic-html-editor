---
read-when: You are the cloud builder of slice CLI-6.
---

# Brief: build CLI-6, the entry of the `lahe` command and the last command files

You build slice CLI-6 of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `CLI-6.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV7-CLI-spec.md` beside this file. Read its part B whole, part C, and "Decisions of the orchestrator" at its end, which win over the sections above them. Then read sections 1 to 7 of `F1-spec.md` beside it: that is the slice after yours, and what you leave must fit it.

Build part **CLI-6**: `src/cli/main.ts`, `src/cli/package.json` with `"type": "module"`, and `src/cli/commands/<name>.ts` for all 13 command files. `bin/lahe.js` changes its last step only and stays CommonJS that an old Node can read.

**The part is cut.** These wait for the owner and are NOT yours: the route `status.read`, the review list that leaves `service.json` (D34's second half), `SERVICE_CONTRACT` 18, the signed `site.bind` and `review.retire`, and the sentences of section B9. Commits on main named "Hold ..." or "Keep today's ..." stay as they are. Nor do you move the old test cases of section B7: slice T1 does.

Things to do:

- **Commands parse, call and print.** Ten of the 13 files are a few lines over a folder already. `serve.js` (338 lines), `style.js` (149) and `menubar.js` (136) still hold real work: rebuild them to the spec, test first, with what is not parsing or printing in a module of its own beside them. Look at what `src/server/main.ts` and `src/server/direct-start.ts` do for `serve` before you write anything.
- **Each command loads its module when it runs,** with `import()`, so that one command does not load the others. Hold that by a test that counts loaded modules: `lahe --help`, `lahe hook stop` and one drain load no more files than today. The Stop hook runs at the end of every agent turn, so its start must not grow slower.
- **`lahe serve` puts the text of a stranger's `health` answer into its own output.** Escape it as `src/cli/server/` and `src/cli/status/status-text.ts` do. The row on the board is `LAHE-stranger-text-in-terminal`.
- **Old paths go on working until F1.** `src/cli/index.js`, `src/cli/ask_helper.js`, `src/cli/codex_monitor.js` and each `commands/<name>.js` become forwarders in ES module syntax. A test's `require` of one works on Node 24. List who loads each before you change it, tests, scripts and spawned processes too.
- **The Codex worker is started by the path of a file.** Give it an entry that is TypeScript, and look at every place that names the old path. A worker that started before the change must go on.
- **A test that writes to a command's export** cannot do so with an ES module. `library_command.test.js` 302 is one: `openLibrary` takes the start as its last argument, and the case hands its own in. Find the others by running. `add.startHelper` stays only if a test that you may not change needs it.
- **`lahe library` starts the server through `ensureServer`,** and no longer through `session.js`.
- **One index of reviews.** `src/cli/status/which-reviews.ts` and `src/cli/reviews/review-index.ts` both read every `meta.json`. Make one, if both sides' answers for a file that cannot be read stay what they are today. If they cannot, leave both and say why in your record.
- **The `package.json` files in the folders below `src/cli/`** say the same as the new one above them. Leave them where they are: F1 has them on its list. Do not delete them.
- **What a person or an agent reads does not change by a byte,** but for the escaped text in `serve`: the usage of every command, every exit code, `lahe` with no command, an unknown command, `--version`, and the bare `monitor` that becomes `--codex` inside Codex.
- **`uninstall` and `install` share a module.** The type of `COMMANDS` must hold both without a cast.
- **The lint rules, `tsconfig.json` and the module map** must know that `src/cli/` is one project of ES modules now.
- **Every command works after each of your commits.** Switch the folder in one commit, when the `.ts` files are ready.
- **A slow machine is not a broken one.** Nothing is ended or thrown away because it took long.

Your branch starts from CLI-3 as the orchestrator joined it. `docs/ongoing/code/cli.md` says what is there. The orchestrator reads every new module and the change of each old file line by line.

Leave `src/browser/`, `src/layer/`, `src/domain/`, `src/contract/` and `src/server/` alone.

## Set up

1. `git fetch origin && git checkout -b claude/cli-6-entry origin/ts/cli-6-entry-brief`. All your work goes on `claude/cli-6-entry`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server*.md` docs beside it; `docs/CONTRACTS.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STABLE_ADDRESSES.md`; `docs/CLI.md`; `docs/ongoing/code/cli.md`; `F1-spec.md`, sections 1 to 7; "What CLI-6 starts from" in `CLI-1.md` to `CLI-5.md`, where there is one; `bin/lahe.js`, `bin/node_floor.js`, `src/cli/index.js` and all of `src/cli/commands/` whole; `src/cli/server/` whole; `scripts/install-cli.js`, `test/unit/cli_dispatch.test.js`, `test/unit/node_floor.test.js`, `test/unit/menubar_cli.test.js` and `test/unit/style_command.test.js`.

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
- Do section B8's comparison for your part, old against new, and show that it can fail in the ways that section names. The old side is the commit your branch starts from. No difference may appear but the escaped text in `serve`. Compare the usage of every command, each kind of bad usage, and one real run of each command that can run here. Also time `lahe --help` and `lahe hook stop`, old and new, twenty runs each in turns, and give both medians. Keep the scripts outside the repo. Use real servers with state folders of their own.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then `ac1_walk`, `ac2_walk`, `ac3_walk`, `cp2_walk`, `helper_restart_holds` and `reload_claim` in Chromium, and one real session by hand: `lahe review`, a comment in the browser, the wake, a drain, a reply. Check that each spec file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/cli-6-entry` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `CLI-6.md` beside this file, in the shape of `CLI-1.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what F1 starts from, and what the owner's part (CLI-6b) starts from, findings, proof with the exact counts, the comparison and how it was seen to fail, the counted file calls, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the comparison; departures; anything unfinished or unsure; the two process counts, of servers and of Codex watchers. If you could not finish, say so first and say what blocks it.
