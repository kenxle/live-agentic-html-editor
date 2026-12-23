---
read-when: You are the cloud builder of slice B6c.
---

# Brief: build B6c, the cards and the frame of the rail

You build slice B6c of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B6c.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B6-spec.md` beside this file. Read all of it. Build part B6c only, in the six steps section 11 gives it. Section 15 holds the orchestrator's decisions and wins over earlier sections. B6a and B6b are merged and in your branch; `B6a.md` and `B6b.md` say what you may import and where they departed from the spec, and `B6b.md` ends with what you start from.

This is the part where work is lost when it is wrong: the cards, the refresh and the focus. The orchestrator reads `pane-order.ts`, `card-node.ts` and `card-list.ts` line by line. Apart from the differences section 7 gives to B6c (D1, D2, D4, D8, D9, D12, D13, D15, D16, D17) and D18 of section 15, nothing may look or act differently.

**What is not in the spec, and is yours:**

1. **D18 first.** Section 15, items 3 to 5: prove it on the old bundle in Chromium and WebKit before you build it. Main's `watchCardPresses` in `overlay.js` already holds a waiting card still during a press. Carry what it does; do not add a second rule beside it.
2. **D2 is your last code commit, alone.** The owner has not answered on those words. Everything before it must be whole without it, with today's words. If its pictures are committed, they go in the same commit.
3. **Two new sentences for a page drawn plain.** The server already marks such a page (`RENDER_NOTE` in `src/contract/markers.ts`), and the rail says one sentence for all of them. For `slow`: "This page is in a plain style because the computer was busy. Lahe will draw it again by itself." For `failed`: "Pandoc could not draw this page, so some blocks show as plain text." `missing` keeps today's sentence. One commit, before D2, with pictures.
4. **Hold's count moves when a card goes.** Main calls `railChanged(true)` in `removeCard`. Keep it, and its test.
5. **Ask for the queue once per refresh while Hold is on.** Today each card asks. Count it in `large_review`.
6. **"Collapse all" reads all records once for each card.** Read them once.
7. **`zoom.js` reads `rail_parts.js`** by the manifest's notes, and B7a rebuilt the zoom viewer since. Check who still reads `rail_parts.js` before it goes, and correct those notes. Do not delete a file from the shell: empty it to a two-line stub if nothing loads it, and list it under "To delete at cleanup".
8. **`PERFORMANCE.md`** gets the rail's new rules and cases, in the words of a person who changes the rail next year.

B8b, B9c and B11 follow and call the rail by the names in section 3. If a step needs a change to `rail-types.ts`, make the smallest one and put it first in your record.

## Set up

1. `git fetch origin && git checkout -b claude/b6c-cards origin/ts/b6c-cards`. All your work goes on `claude/b6c-cards`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STYLE_GUIDE.md`; `docs/ongoing/BRAND.md`; `B6a.md`, and `B6b.md` as an example of a finished slice and its record. Then `src/layer/overlay.js` whole, the modules in `src/browser/review-layer/rail/`, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 7 that is B6c's, see the test fail on the old behavior first.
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
- Do section 9 whole, the old rail (your branch's start) against the new one, pictures among it, and show that each run can fail. Do section 4's counts for what B6c touches. Keep the scripts outside the repo. The differences the spec lists are the only ones allowed.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then the browser specs section 8 names under "Every part", "B6a also", "B6b also" and "B6c also", in Chromium, and `rail_focus`, `rail_chips`, `rail_menu`, `card_collapse` and `inline_reword` in WebKit too, at most two commands at once. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Put before and after pictures of D1, D2, D4, D8 and the two plain-page sentences, light and dark, in `docs/features/20261112.01_typescript_migration/shots/` as `b6c-*.png`, from the made-up test pages, and look at each one before you commit it.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b6c-cards` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B6c.md` beside this file, in the shape of `B6b.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, what B8b, B9c and B12 can rely on, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
