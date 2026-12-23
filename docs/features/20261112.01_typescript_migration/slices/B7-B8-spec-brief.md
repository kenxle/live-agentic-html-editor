---
read-when: You are the cloud writer of the spec for B7 and B8.
---

# Brief: write the spec for B7 and B8, the rail's tabs and the zoom viewer

You write one spec for two slices of Lahe's TypeScript migration, because they share the thread's look and its rules. **B7:** `src/layer/zoom.js` (1,097 lines), `tab_active.js` (1,322) and `tab_edits.js` (882). **B8:** `src/layer/tab_done.js` (2,720). The new homes are in `parts/target_layout.md`: `rail/zoom.ts` and `rail/tabs/`. You write one document and no product code. Nobody is watching this session, so do not stop to ask: settle what you can from the code, and put the rest under open questions, each with your recommendation. An orchestrator on another machine wrote this brief and reviews your spec.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/b7-b8-spec origin/ts/b7-b8-tabs`. It holds everything merged so far, slice B6a among it. All paths below are in it.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.

## What you produce

`B7-B8-spec.md` beside this file, complete enough that a Sonnet builder on another machine, with no access to this conversation, can build each part from the repo alone.

## Read first

- `CLAUDE.md`, its section on responsiveness above all.
- `B6-spec.md` in full, as the model for shape and depth and because it fixes what the tabs call; its section 15 wins over the rest. `B6a.md` for what may be imported. `B10-spec.md` where it speaks of cards and notes, and `B10a.md`.
- In the folder above: `01_architecture_typescript_migration.md`, `02_plan_typescript_migration.md` (the rows of B7, B8 and B12, the test table, the file size limit), `parts/target_layout.md`.
- `docs/ongoing/code/README.md` and the `browser-*.md` docs beside it; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/STYLE_GUIDE.md`; `docs/ongoing/MENU_BAR.md` (the read mark is written in `tab_done.js`); `docs/ongoing/FREE_WRITING.md`; `docs/ongoing/CHOICE_BUTTONS.md`; `docs/diagrams/item_lifecycle.md`.
- `docs/BULLETIN.md`: every open row about the tabs, threads, replies on a card, or the zoom viewer. Say for each whether the slice settles it, makes it easy later, or leaves it.
- The four old files whole, every caller of every export, and every unit suite and browser spec that covers them.

## What the spec must settle

1. Every behavior as a numbered, testable statement. Be most exact about: what an open card holds while the reviewer types in it, and what a refresh may touch; focus, caret, scroll and which threads are folded or read; how a reply arrives, is marked new, and is marked read; how rewording, replying, closing and undoing act on the record; what is written to storage and when.
2. The rebuilt modules, one job each, under 400 lines, with their real type signatures compiled under the repo's strict settings. The new code calls the rail only through `Rail` in `rail/rail-types.ts`. If that interface cannot serve you, say exactly what is missing and why.
3. Every caller, checked call by call, with the real arguments passed. `index.js` and `editing.js` are still JavaScript when this merges.
4. Cost, counted and not timed, on a 10,000-element page with several hundred records, half of them done: what each keystroke, click, poll tick, page change and rail refresh does now, what grows, and what the new code does. The target is that work follows what changed, and no task reaches 50 ms.
5. Every time limit, retry, budget and poll. For each: what happens on a machine that is slow and not broken? The owner's machine runs at a load of 50 to 90. Work must finish or back off, never be thrown away and started over.
6. Every false statement this code can make when everything is up but slow. For each: what triggers it, whether slowness alone can, and what the new code says. Any changed wording is listed, old beside new, for the owner.
7. Every old unit case accounted for by file and line: moves, stays, or is dropped with the reason. The browser specs the builder runs, by name.
8. An old-against-new comparison the builder runs, with what must be equal, and a way to show it can fail.
9. Every deliberate difference from today, whether a person or an agent would notice it, and what to do if it is refused.
10. Where the why now in code comments goes (the folder docs), and the `read-when` headers.
11. The order of work, in steps that each pass their own tests, whether to cut the slice, and whether Linux with Chromium is enough. Each part must merge on its own.

## Carried into B7 and B8; settle each

- **B7:** opening, sending or closing one comment repaints every card of the Active tab. It should repaint one.
- **B8:** committing an edit still costs about 144 ms with the new rail, most of it because a refresh of the Done tab reads every record and rebuilds every earlier thread. This is the largest cost left in a commit.
- The Active tab's own sheet has literal colors; it takes the rail's tokens (`B6-spec.md`, section 10, "Styles and tokens"). `zoom.js` reads its tokens through `LAHE.railParts`, which B6c removes.
- B6c is not built when you write, and may not be when B7 and B8 are. Say what each part does with either the old `overlay.js` or the new rail under it, and which counts must be measured again after B6c.
- **Limits that throw finished work away on a slow machine** are what the owner most wants gone.

Say which of the two is built first, or that they can be built side by side, and which files they share.

## How to work

- Inspect the code before you believe a comment or a doc about it. Say which findings you proved by running something and which you only read.
- Prefer subtracting: name what nothing uses, and have the slice drop it.
- You may run counting scripts, type checks, throwaway versions of rules and single unit files (`LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`). No full suite.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Keep scratch files outside the repo.
- The repo is public: no personal names, private project names, tokens or machine paths. No em dashes anywhere.
- Plain, exact language. Short sentences. Tables where things repeat.

## Commits

Commit the spec as you go and push `claude/b7-b8-spec` each time. Commit only the spec. End each commit message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push no other branch. Open no pull request, issue or comment. Merge nothing.

When the spec is complete, add as its last section "## Hand-back", under 500 words: the size (statements, modules, cases moved and dropped), every difference someone would notice, any security point that needs the owner, work that grew too fast, limits changed, open questions each with your recommendation, whether to cut the slice and who should build it, what you proved and what you only read. Push that section last: its arrival is the signal that you are finished. Do not write that heading before then. Your last message says the same.
