---
read-when: You are the cloud builder of slice B8b.
---

# Brief: build B8b, the cards of the Done tab

You build slice B8b of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B8b.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B7-B8-spec.md` beside this file. Read all of it. Build part B8b only, the Done tab's cards, in the four steps section 11 gives it, with differences D3, D4, D5, D10, D13, D17, D18 and D8, and no other. Section 15, "Settled by the orchestrator", wins over earlier sections. B7b (the Active tab and the edit rows) and B8a (the Done tab's rules) are in your branch; `B7b.md` and `B8a.md` say what you start from.

Five modules in `src/browser/review-layer/rail/tabs/`: `done-css`, `thread-node`, `question-node`, `done-cards` and `done`. `src/layer/tab_done.js` becomes a forwarder. This code decides whether a person's words and an agent's answers survive. When you are unsure, choose the reading that keeps the words. The orchestrator reads `done.ts` and `done-cards.ts` line by line.

**What is not in the spec, and is yours:**

1. **Carry these from `tab_done.js` as they are:** `pageFor`, which keeps what must outlive a remount on the store object; the refresh in a microtask (`refreshAfterThisTask`); `readOpenTab`; the order in `applyReplies` (events, marks, one refresh, toasts); the refresh after `onContinued`. Each is there because of a fault somebody met. `docs/ongoing/code/browser-review-layer-rail.md` says which.
2. **Use `message-box.ts` as B7b left it.** `takeOver` was written for you (M7, the caret moves with the answer) and has no caller yet.
3. **D8 is your last code commit, alone.** The owner has not answered on those words. Everything before it must be whole with today's.
4. **The old side of the comparison is your branch's start,** not `685ab0ed`.
5. The first drawing of all Done cards stays as it is. It gets a slice of its own.

**Beside you:** another builder rebuilds `src/layer/overlay.js` into modules under `rail/`. Call the rail only by the names in `rail-types.ts`, and leave `overlay.js` alone.

## Set up

1. `git fetch origin && git checkout -b claude/b8b-done-cards origin/ts/b8b-done-cards`. All your work goes on `claude/b8b-done-cards`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STYLE_GUIDE.md`; `docs/ongoing/MENU_BAR.md`; the reply and revision rules in `docs/CONTRACTS.md`; `B8a.md`, and `B7b.md` as an example of a finished slice and its record. Then `src/layer/tab_done.js` whole, the modules in `src/browser/review-layer/rail/tabs/`, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 7 that is B8b's, see the test fail on the old behavior first.
- This is a rebuild to the spec, not a line-by-line translation.
- Test behavior, not implementation. Pin counts of work, never milliseconds. A test must not depend on how fast the machine is: pass the clock in.
- Subtract before you add. No option, export or helper that nothing uses.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs, as section 13 says.
- No runtime dependencies. No new dev dependencies.
- No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. Only the test edits the spec lists are allowed. Do not change a file outside the spec's list. If you must, make the smallest change and list it as a departure.
- Two file names that differ only in case are one file on a Mac: never use such a pair.

## Checks

- While you work, run single files: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- Do section 9's page run for the Done tab, with the full storage lists and pictures 4 to 8, and show that each run can fail. Keep the scripts outside the repo. The differences the spec gives your part are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 8 names for every part and under "B8a and B8b also", and `large_review`, in Chromium, and `one_reply_box`, `card_collapse`, `agent_replies`, `inline_reword` and `comment_words_kept` in Firefox and WebKit too, at most two commands at once. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Put before and after pictures of D4, D5, D8 and D18, light and dark, in `docs/features/20261112.01_typescript_migration/shots/` as `b8b-*.png`, from the made-up test pages, and look at each one before you commit it.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b8b-done-cards` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B8b.md` beside this file, in the shape of `B6b.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what B12 can rely on, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
