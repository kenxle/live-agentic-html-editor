---
read-when: You are the cloud machine that runs checkpoint 2b.
---

# Brief: checkpoint 2b, the whole suite in three browsers

You run every test of this repo once, on a quiet machine, and say what failed and why. You change no code. Nobody is watching this session, so do not stop to ask: take the safest reading and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup".

## Set up

1. `git fetch origin && git checkout -b claude/checkpoint-2b origin/ts/checkpoint-2b-brief`. Push only this branch. Open no pull request, issue or comment.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Install pandoc 3.2 or newer from its GitHub release if you can (Ubuntu's own is too old for Lahe). If you cannot, say so: the pandoc cases then skip.
6. `npm run check:layer` must say that both bundles are current. If not, say so and stop.

## Read first

`CLAUDE.md` ("Running the gate", "Tests leave nothing running"), `docs/ongoing/TESTING.md`, and `checkpoint-2.md`, `browser-failures.md` and `webkit-repeats.md` beside this file, for the failures that are known. The code you test is `origin/main` at `29885700` with the rebuilt editor (`B11d.md`) on top. New since checkpoint 2: `SV6d.md`, `SV7a.md`, `SV7b.md`, `B12a.md`, `B12b.md` and `fix-repeated-paragraph.md`.

## Run, one after another, never two at once

1. `npm run gate:unit`.
2. The whole browser suite in Chromium: `npx playwright test --project=chromium --output=<a folder outside the repo>`.
3. The same in Firefox. 4. The same in WebKit.

Run each in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs. Do not raise the number of workers. Write down the wall time and the counts of each.

## For each failure

- Read its error, its page snapshot and the test before you run anything again.
- Then run that file alone, three times, in that browser.
- Say which it is: **a fault in the code** (say where, with the line, and how you know), **a fault in the test** (what it assumes that is not so), or **this machine** (what is different here). "It passed the second time" is not a cause: say what the test raced with.
- When it fails each time, look whether `origin/main` at `29885700` fails it too, in a second worktree. That tells an old fault from a new one.
- Do not fix anything. Do not raise a limit. Write the smallest fix you would make, and the test that would show it.

Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after; the count must not rise. Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name.

## Record

Write `docs/features/20261112.01_typescript_migration/slices/checkpoint-2b.md` with a read-when header: the commit; a table of the four runs with passed, failed, skipped, flaky and wall time; one part for each failure, worst first; the ten slowest spec files of Chromium; the tests that skip in every browser, and why; the longest task and the counts that `large_review` prints, in each browser; what was not run; to delete at cleanup. No em dashes, no machine paths, no personal names: the repo is public.

Commit it with a message that says why, ending with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push the record last, when everything else is done: its arrival is the signal that you are finished. If the machine is about to stop you early, push what you have and say first what is missing.
