---
read-when: You are the cloud machine that runs the whole test suite on main in three browsers.
---

# Brief: run everything on main, in three browsers

You run checks. You change no product code and no test. An orchestrator on another machine reads your report. Nobody is watching this session, so do not stop to ask.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/main-check origin/ts/main-check`. It is main plus this brief. Note the commit.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
3. `npx playwright install --with-deps chromium firefox webkit`. If the download is refused, say so and go on with what you have.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Run tests as an ordinary user who owns the checkout, not root: some tests check file permissions.

## The checks

One at a time, never two at once. Run each in the background with its output in a file outside the repo, and look at it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.

1. `npm run gate:unit`
2. `npm run check:layer`
3. The whole browser suite in Chromium, then Firefox, then WebKit: `npx playwright test --project=<name>`.

For every failure: run that one file alone three times. Then read the error, the test and the code it drives, and say what caused it: a defect a person can meet, a test that assumes something untrue, this machine, or not known. For a defect, say what a person would see and which change brought it, from the git history. `large_review`, "typing in an edit", can miss its 100 ms limit on a slow machine; that is known, so give its numbers and go on.

Count processes whose command line has both `lahe.js` and `serve` before and after. The count must not rise.

## Report

`docs/features/20261112.01_typescript_migration/slices/main-check.md`, starting with a `read-when` header like this file's: the commit, counts of passed, failed and skipped for each run, how long each took, every failure with its cause, and what you did not run. Plain, short sentences. No em dashes, no names of people or machines, no paths of this machine.

Commit only the report, with this last line in the message: `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Push `claude/main-check` once, when the report is complete: its arrival is the signal that you are finished. Push no other branch. Open no pull request, issue or comment.
