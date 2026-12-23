---
read-when: You are the cloud session that finds why two WebKit cases fail some of the time.
---

# Brief: two WebKit cases that fail some of the time

Two browser cases fail in WebKit in a good share of runs, on old code and new. Find out why each fails. One may be a fault in the product and not in the test. Fix what you find, test first, and return it green. An orchestrator on another machine reviews and merges it. Nobody is watching this session, so do not stop to ask: take the safest choice and write it down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in the report. Test code that removes the temp files it made is fine.

## The two cases

1. `test/browser/ac2_walk.spec.js`, "the same eight clicks do the same thing". It failed 8 of 15 times with "click 2 (save a note) did the same thing both times". A guess to check, not a fact: the step waits for an address that ends in `/clients`, and the page is on that address already, so the wait ends before the form's answer has loaded.
2. `test/browser/menubar_summary.spec.js`, V5, "a reply read in a second browser context clears 1 new in the first on its next poll". It failed 25 of 88 times on one branch and 13 of 88 on old main: the summary said nothing was waiting, and the log held no `reply.seen` line. This is the one that may be real. If the summary can say "nothing waits for you" while a question is unread, a person misses that question. Find every way `src/service/summary.js` can leave a document or its unread count out for a moment: a review being read while it is written, a cache, a page counted as open or closed, a second page of the same review. Say which one happened here, with the log and the summary of a failing run as proof.

## Set up

1. `git fetch origin && git checkout -b claude/webkit-repeats origin/ts/webkit-repeats`. All your work goes on `claude/webkit-repeats`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps webkit chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. Install `libnss-myhostname` with apt-get and check that `getent hosts a.b.lahe.localhost` answers with a loopback address.

## Read first

`CLAUDE.md`; `docs/ongoing/MENU_BAR.md`; `docs/ongoing/TESTING.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/code/README.md`. Then the two specs and their helpers under `test/browser/support/`, `src/service/summary.js`, and the read mark's path from the card in the rail to the log.

## How to work

- Reproduce first: `npx playwright test --project=webkit --workers=2 --repeat-each=20 <file>`. If it does not fail here, load the machine a little (a busy loop on one or two cores, stopped by its pid) before you conclude anything. Say how often it failed.
- Find the cause before you change a line. A longer wait is not a fix. A repeat until green is not a fix.
- For a test fault, make the test wait for the thing it means. Show that it can still fail: break the product in the way the test guards against, and see it red.
- For a product fault, write a test that fails every time on today's code, without depending on speed, then fix the cause at its root. Prefer a unit test of `summary.js`. Work on a poll must not grow with the size of the review.
- Then look for the same pattern in other browser specs: a wait for an address the page is already on, and a check on the log or a file straight after something that does not wait for it. Fix those that are the same fault and list the rest.
- In `.ts` files the only comment is the read-when header. No runtime dependencies. No em dashes. The repo is public: no personal names, machine paths, secrets or tokens.
- `src/layer/comments.js`, `overlay.js`, `sync.js` and the tabs are being changed by other builders. If the cause is there, make the smallest change and say so at the top of the report.

## Checks

- Each fixed case 40 times in WebKit and 10 in Chromium, 0 failed.
- `npm run gate:unit` at the end, compared with one run before you changed anything. Tests run as root here, so two cases about files with no permissions fail before you start.
- Browser specs load the committed `dist/`. If you change the layer, `npm run build:layer` before a browser run, and `git checkout -- dist/` before each commit. NEVER commit `dist/`.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after; the count must not rise.
- Stage files by name, never with `git add -A`: browser runs rewrite old pictures under `docs/features/`.

## Commits and report

End each commit message with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Push only `claude/webkit-repeats`. Open no pull request, issue or comment.

Push `docs/features/20261112.01_typescript_migration/slices/webkit-repeats.md` last: its arrival is the signal that you are finished. For each case: how often it failed, the cause with its proof, what a person could have seen, the fix, the counts after. Then the other specs with the same pattern, what was not run, and what to delete at cleanup. End your session with a short plain summary of the same.
