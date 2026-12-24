---
read-when: You are the cloud builder of the repairs that checkpoint 2b asked for.
---

# Brief: mend what checkpoint 2b found

`checkpoint-2b.md` beside this file is the record of the whole suite in three browsers. It names eleven failures, the cause of each, and the smallest fix. You make those fixes. Nobody is watching this session, so do not stop to ask: take the safest reading and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in your record.

## What to do

1. **Failure 1, the code.** `gapAt` in `src/browser/review-layer/editing/gap-finder.ts` reads a block's markup again that it has just read. Remember each leaf's answer for the length of one call, and no longer: the page changes between moves. The proof is `large_review.spec.js`, "ten mouse moves", in WebKit and Chromium, with the limit as it is. Add a unit case that counts the reads of one call.
2. **Failures 2 to 10, the tests.** Make each fix the record names. Where it says "not tried", try it, and find a better one if it does not hold. A test keeps asserting what it asserted. Never make one pass by a longer wait, a higher limit or fewer checks. The one exception is failure 3, whose old checks describe behavior that commit `68a304ac` took away on purpose: say in the test's name what holds now.
3. **Failure 11.** The two unit cases take away read permission. Skip each, with the reason, only when the file can still be read afterwards. On a machine where the permission works they must run.

Prove each test repair twice: show that the old test fails under the condition the record names (a clock minute that turns, slow frames, a second between two calls), and that the new one passes under the same condition. Then run its whole spec file three times alone in each browser that failed.

A test may pin a real fault that its flakiness hid. If a repaired test then fails for a reason in the code, do not bend the test: write down what you found and leave the case failing only if it is a fault nobody knew, with a clear name in your record.

## Set up

1. `git fetch origin && git checkout -b claude/fix-checkpoint-2b origin/ts/fix-checkpoint-2b-brief`. All your work goes on `claude/fix-checkpoint-2b`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. Some tests fetch names ending in `.localhost` from Node. Install `libnss-myhostname` with apt-get, and check that `getent hosts a.b.lahe.localhost` answers with a loopback address.

Read `CLAUDE.md`, `checkpoint-2b.md`, `docs/ongoing/code/README.md`, `docs/ongoing/TESTING.md` and `docs/ongoing/PERFORMANCE.md` in full first.

## Rules

- In `.ts` files the only comment is the read-when header. The why goes in `docs/ongoing/code/`.
- No new dependencies. No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Browser specs load the committed `dist/`. After the change in item 1, run `npm run build:layer` before a browser run. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.
- Stop every process you start, by its own pid. No helper of yours may be left running.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- At the end: `npm run gate:unit`, and each changed spec file once more in all three browsers.

## Commits

One commit for each failure, with a message that says why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/fix-checkpoint-2b` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `fix-checkpoint-2b.md` beside this file: a short version first, then for each failure what you changed, how the old test was made to fail, and the counts afterwards; then what is left, choices made, and what to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.
