---
read-when: You are the cloud builder of slice CLI-5.
---

# Brief: build CLI-5, `lahe install`, `uninstall`, `reply`, `hook`, `style` and `menubar`

You build slice CLI-5 of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `CLI-5.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `SV7-CLI-spec.md` beside this file. Read its part B whole, part C, and "Decisions of the orchestrator" at its end, which win over the sections above them.

Build part **CLI-5**: `src/cli/install/`, `src/cli/reply/` and `src/cli/hook/`, with `install.js`, `reply.js` and `hook.js` over them. `style.js` and `menubar.js` stay as they are until CLI-6, but for D32. The order of the steps is in section B11, the shapes in section B4.

The spec was written before CLI-1 was built. Where a line number or a name no longer fits, find the code by what it does. `CLI-1.md` says what is there: read "What CLI-2, CLI-4 and CLI-5 start from", the departures, and "After the review". In short: `findServer` for a look, `ensureServer` for a server, `stopServer`, `readyOrNull`, `whyUnusable` for the sentence; `streamsOf`, `stateDirFrom` and `CLONE` are in `src/cli/server/` until CLI-6 moves them.

The orchestrator reads every new module and the change of each old command line by line.

Things to look at:

- **`lahe install` runs on a person's own computer, once, and may ask for the admin password.** Each way in which it can fail half way leaves the computer as it was, or says exactly what is left. Go through every step, let it fail there, and show by a test what the login item, the root files and the server are afterwards.
- **What runs as root (I5):** the text of the script is fixed, every value in it is checked first, and Lahe's mark is looked for before a file is removed. No option, folder name or account name reaches a shell unchecked. This gets a security review.
- **D31:** a failed install does not forget that port 80 was on.
- **CLI-1 changed `install`:** it finds out who holds the port before the old login item goes, and moves a server that runs on another port. `portOfOurs` and `stopOurHelper` carry that; keep the behavior and the cases of `server_on_another_port`.
- **`lahe reply` is how an agent answers a person.** A batch is whole or nothing (Y2), and an answer that was written is never written twice when the command is run again after a silent server.
- **The Stop hook** has ten seconds in Claude Code and must never keep an agent from ending for a fault of its own.
- Text of another program is escaped before it is printed: `health.api` in `serve.js` is yours to mend too, with the escape that `src/server/store/helper-log.ts` has.
- You are on Linux. launchd, `sudo` and the icon are played by the stand-ins that the tests have. List what only a Mac can prove, as steps a person can follow.
- **What agents read word for word** (section B3) does not change. A behavior that is new gets the spec's sentence, named in your record. The other words that section B9 gives your part are the owner's: one last commit, alone, that one revert takes out.
- **A slow machine is not a broken one.** A command that only reads falls back to the disk when the server is silent, and says so on standard error. A command that must change something through the server stops, and says that it can be run again. Nothing is ended or thrown away because it took long.
- **Every command works after each of your commits.** The old file at its old path becomes a few lines that call your folder, and keeps every name that tests and other commands use. Check who uses each before you move it.
- **Cost:** hold the counts that section B6 gives your part by a test that counts file calls, at 500 and at 5,000 reviews.

**Beside you,** at the same time, others build the other two of CLI-2, CLI-4 and CLI-5. Leave `src/cli/status`, `session`, `watch`, `add`, `review` and `library` alone, and `src/browser/`, `src/layer/` and `src/domain/` too. In `src/cli/server/` and `src/server/` change only what your part of the spec names. The manifest, `tsconfig` files, `docs/ongoing/code/cli.md` and `target_layout.md` are shared: keep your changes there to lines of your own.

## Set up

1. `git fetch origin && git checkout -b claude/cli-5-install origin/ts/cli-5-install-brief`. All your work goes on `claude/cli-5-install`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the sections of the spec named above; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `server*.md` docs beside it; `docs/CONTRACTS.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STABLE_ADDRESSES.md`; `docs/CLI.md`; `docs/ongoing/code/cli.md`; `CLI-1.md`; `docs/INSTALL.md`, `docs/ongoing/MENU_BAR.md`, `docs/ongoing/STABLE_ADDRESSES.md`, `skills/lahe/references/host-claude.md` and `feedback.md`; `src/cli/commands/install.js`, `uninstall.js`, `reply.js`, `hook.js`, `menubar.js` and `style.js` whole, `src/server/system/`; `src/cli/server/` whole; and each caller section B4 names.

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
- Do section B8's comparison for your part, old against new, and show that it can fail in the ways that section names. The old side is the commit your branch starts from. Only these differences may appear: D31 and D32. Keep the scripts outside the repo. Use real servers with state folders of their own.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then `helper_contract_layer` and `agent_replies` in Chromium. Check that each spec file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/cli-5-install` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `CLI-5.md` beside this file, in the shape of `CLI-1.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what CLI-6 starts from, findings, proof with the exact counts, the comparison and how it was seen to fail, the counted file calls, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of the comparison; departures; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
