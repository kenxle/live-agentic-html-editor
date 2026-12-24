---
read-when: You are the cloud builder of slice B12c.
---

# Brief: build B12c, the one entry of the page's script

You build part c of slice B12 of Lahe's TypeScript migration, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: when something is unclear, read the code, take the safest reading of the spec, and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B12c.md`. Test code that removes the temp files it made is fine.

## Your slice

The spec is `B12-spec.md` beside this file. Read it whole. Its last section, "Decisions of the orchestrator", wins over the sections above it. Then read sections 1 to 6 of `F1-spec.md` beside it: that is the slice after yours. What you leave must make its command for B12c in section 2 print `yes`.

Build **part c**: `boot/one-copy.ts`, `boot/public-handle.ts`, `boot/boot.ts` and `src/browser/review-layer/main.ts`; one entry for the build, with no registrations; `test/support/layer-tools.ts` and the way each spec gets its script (section 4); D1, D18 and D19; the old unit cases of section 9 that are part c's; the docs of section 13. `src/layer/index.js` is the last 1,700 lines of the old page script. After you it is a few lines that nothing in the build reads.

Your branch starts from the open edit (B11d), joined with main by the orchestrator. B11d waits for a person to try its keys and is not merged yet, so leave `src/browser/review-layer/editing/` alone. `B12a.md`, `B12b.md` and `B11d.md` each have a section that says what you start from.

The orchestrator reads `boot.ts`, `one-copy.ts`, `main.ts`, `public-handle.ts` and `scripts/build-layer.js` line by line. Things to look at:

1. **The spec was written before parts a and b and B11 were built.** Where a name or a line number no longer fits, find the code by what it does. Go through `index.js` from top to bottom and account for every statement in your record: the module that has it now, or why it goes. Nothing in it may get lost in silence. That list is the most important page of `B12c.md`.
2. **The order of building and joining is behavior.** Section 3 of the spec says what must come before what, and `B12a.md` and `B12b.md` add to it: `loading` before the tabs, `loading.start()` after everything that a piece reaches, open rows before Done on a move. Hold each rule by a test that fails when two lines are swapped.
3. **A failed start leaves nothing behind (D1).** For each part, its maker throws once: no host, no listener, no timer, no bound key, and the reason once in the console. The same list takes a running copy down, `sync.stop` and `loading.stop` first.
4. **A module that is only evaluated changes nothing outside itself.** The guard against a second copy moves from the build into `main.ts`. Run the real file twice in one page: the second one reads three things and touches nothing.
5. **What stays public.** `window.LAHE.version`, `window.LAHE.layer` and everything the spec lists for `window.__lahe`. A name that a page put on `window.LAHE` stays. No token on the handle (D18). The names that parts a and b added to the handle for the specs (`loading`, `railState`) belong to `Handle` too, if a spec still reads them.
6. **The specs keep their bodies.** What changes is which file they load. A spec that you must change by more than its way to the script goes on a list in your record, with the reason. No assertion gets weaker. No spec may end up testing a stand-in where it tested the shipped file: `withLayer` and a real server serve the shipped file.
7. **An open page from before the change** keeps its old script until it is loaded again, and meets the new server. Nothing on the wire changes in this part.
8. **The version string** keeps its form, and the build of the same source gives the same bytes twice.
9. **Cost.** A load and a keystroke do not get slower: `large_review` alone, before and after. Write down the size of the file, before and after, plain and gzipped.
10. **`docs/ongoing/code/README.md`, `docs/CONTRACTS.md` and `docs/diagrams/module_map.md`** tell how the page's script is built. They must be true after you.

**Beside you:** another builder has `src/cli/` (CLI-6), and a third has repairs in `test/browser/zoom_viewer`, `highlight_page`, `free_writing_host` and `start_and_stop` (a few lines each) and in `editing/gap-finder.ts`. In those four specs change only what you need.

No sentence on screen changes in this part. Sentences that commits named "Keep today's ..." or "Hold ..." keep back stay as they are.

## Set up

1. `git fetch origin && git checkout -b claude/b12c-entry origin/ts/b12c-entry-brief`. All your work goes on `claude/b12c-entry`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium firefox webkit`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; the spec; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/CONTRACTS.md`; `docs/ongoing/BRAND.md`; `docs/diagrams/merge_on_load.md` and `replay_branches.md`; `B9c.md`, `B11d.md`, `B12a.md` and `B12b.md`, which are also examples of a finished slice and its record. Then `src/layer/index.js` whole, all of `src/browser/review-layer/boot/`, `scripts/build-layer.js`, `src/shared/manifest.js`, `test/browser/support/` whole, and the callers the spec names.

## How to build

- Test first. Write a failing test, see it fail for the right reason, make the smallest correct change, then tidy while tests stay green. For each difference in section 11 that is part c's (D1, D18, D19), and points 2 to 5 above, see the test fail first.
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
- Do section 10's comparison for part c, old against new, whole: every kind of step, 10 seeds of 200. Show that it can fail in the ways that section names. Keep the scripts outside the repo. The old side is the commit your branch starts from. No difference may appear but D1, D18 and D19.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`. The orchestrator commits it.
- At the end, on your final code: `npm run gate:unit`, then **the whole browser suite once in Chromium**, because this part changes how every spec gets its script, and those that section 9 names under "Engines" in Firefox and WebKit too. Run one at a time. Of `start_and_stop.spec.js` you write the cases of part c. A failure is read and explained, not just rerun. `checkpoint-2b.md` beside this file lists the test faults that were there before you; their repairs come from the other builder.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b12c-entry` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

Write `B12c.md` beside this file, in the shape of `B12a.md`: what the orchestrator must do before the pull request, outcome, what a person or an agent will notice, departures from the spec and why, every statement of `index.js` accounted for, what F1 starts from, specs changed by more than their way to the script, proof with the exact counts, old test cases accounted for, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Push it last, when everything else is done: its arrival is the signal that you are finished.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the totals of every comparison; departures; anything unfinished or unsure; the two process counts; how long the unit gate and the browser run took. If you could not finish, say so first and say what blocks it.
