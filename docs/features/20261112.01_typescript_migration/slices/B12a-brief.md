---
read-when: You are the cloud builder of slice B12a.
---

# Brief: build B12a, the rules of the page's entry file

You build slice B12a of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B12a.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B12-spec.md` beside this file. Read all of it. Build part **B12a only**, the rules, in the six steps section 15 gives it. Section 18 holds the orchestrator's decisions and wins over earlier sections: note its points 2 to 6 and 8.

`src/layer/index.js` keeps its order and its wiring, and calls your new modules. It must start the layer after every commit.

The orchestrator reads `after-save.ts`, `access.ts`, `surface-keeper.ts` and `never-queued.ts` line by line. They decide whether a word reaches the agent, who may write, and whether the page still has a rail.

Things to look at:

1. **Order.** Section 3 names what breaks when two steps are swapped. For every row that is yours, see its test fail with the two lines swapped.
2. **A start is a browser matter.** A join can pass every unit test and leave the page without Lahe. After each commit that touches `index.js`, load a page on a freshly built bundle and check that `window.__lahe.booted` is true and that the console is clean.
3. **The names on `window.LAHE`.** The bridge test in `test/unit/layer_leaves_bridge.test.js` checks every name an old file asks for. Keep it green, and keep its meaning.
4. **Cost.** One saved record reads one record. A pass over 100 and over 300 open records reads storage the same small number of times. `large_review` counts both.
5. **D12** needs a real server in a test. Start one of your own in a temporary state folder, and stop it by its own pid.

**Beside you:** other builders have `src/layer/editing.js` and `src/browser/review-layer/editing/` (B11b, then B11c and B11d). Leave both alone, and leave alone the lines of `index.js` that make the editing surface and the owed scan (946 to 975 in the spec's count).

A new or changed sentence on screen is for the owner. There is one, in D4, and it is in the last commit.

## Set up

1. `git fetch origin && git checkout -b claude/b12a-rules origin/ts/b12a-rules`. All your work goes on `claude/b12a-rules`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/CONTRACTS.md`; `docs/ongoing/BRAND.md`; `docs/diagrams/merge_on_load.md` and `replay_branches.md`; `B8b.md`, `B9c.md`, `B11a.md` and `B11e.md`, which are also examples of a finished slice and its record. Then `src/layer/index.js` whole, `src/browser/review-layer/boot/inject.ts`, `src/browser/review-layer/protection/surface.ts`, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 11 that is part a's (D4 to D14, D16, D17), see the test fail on the old behavior first.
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
- Do section 10's comparison for part a, old against new, and show that it can fail in the ways that section names. Keep the scripts outside the repo. The differences the spec gives part a are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 9 names under "Every part", in Chromium, and those it names under "Engines" in Firefox and WebKit too, at most two commands at once. Of `start_and_stop.spec.js` you write the cases of part a. Check that each spec file exists: Playwright says nothing about a name it does not find. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Pictures in `shots/`, light and dark, before and after: a lost comment after a reload (D13), and the chip of D4. Look at each.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b12a-rules` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B12a.md` beside this file, in the shape of `B11a.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what B12b and B12c start from, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
