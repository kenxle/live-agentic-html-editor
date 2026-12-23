---
read-when: You are the cloud machine that checks slice B5b in three browsers and measures a replay pass.
---

# Brief: check B5b and measure a pass

You run checks and measure. You change no product code and no test. An orchestrator on another machine reads your report. Nobody is watching this session, so do not stop to ask.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/b5b-check origin/ts/b5-replay`. Note the commit.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
3. `npx playwright install --with-deps chromium firefox webkit`. If the download is refused, say so and go on with what you have.
4. Run tests as an ordinary user, not root, if you can: some tests check file permissions.

## Part 1: the checks

One at a time, never two at once. Run each in the background with its output in a file outside the repo, and look at it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.

1. `npm run gate:unit`
2. `npm run check:layer`
3. The whole browser suite in Chromium, then in Firefox, then in WebKit: `npx playwright test --project=<name>`.

For every failure: run that one file alone three times on this branch. If it still fails, run it three times on `origin/main` in a second worktree (`git worktree add ../main-check origin/main`, with its own `npm ci`). Then read the error and say what caused it, or say that you do not know. Known on main, being fixed elsewhere: name lookup of `*.lahe.localhost` on some machines, and Firefox never answering `page.goto` on the Library.

## Part 2: what a pass costs

In Chromium, with the page `test/fixtures/large-review.html` (10,000 elements) and the bundle of this branch. Look at `test/browser/large_review.spec.js` for how it opens the page and fills the review. Write a script outside the repo.

Measure `LAHE.replay.runPass("manual")`, at least 15 times each after 3 that do not count, and give the median, the fastest and the slowest:

| Case | Page |
| --- | --- |
| 40 open records | unchanged between passes |
| 300 comments | unchanged |
| 50 edits already in place, 250 comments | unchanged |
| the same | one paragraph's words changed before each pass |

Then, for the third case, say where the time goes, by function, from a CPU profile: reading the page, finding places, comparing, and the rest. Say how much of a pass on an unchanged page is work whose answer cannot have changed.

Run everything again with the processor slowed four times (`Emulation.setCPUThrottlingRate`). Say what machine you are on, and its load while measuring.

A pass comes after each change of the page, and rests four times its own length before the next one. The rule here is that no single task takes 50 ms or more. Say plainly whether a pass on an unchanged page breaks it.

## Report

`docs/features/20261112.01_typescript_migration/slices/B5b-check.md`, starting with a `read-when` header like this file's. Counts of passed, failed and skipped for each run, every failure with its cause, the two tables of part 2, and what you did not run. Plain, short sentences. No em dashes, no names of people or machines, no paths of this machine.

Commit only the report, with this last line in the message: `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Push `claude/b5b-check` once, when the report is complete: its arrival is the signal that you are finished. Push no other branch. Open no pull request, issue or comment.
