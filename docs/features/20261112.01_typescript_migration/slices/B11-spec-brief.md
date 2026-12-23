---
read-when: You are the cloud writer of the B11 spec.
---

# Brief: write the spec for B11, editing on the page and the page script

You write the spec for slice B11 of Lahe's TypeScript migration: `src/layer/editing.js` (6,099 lines), which lets the reviewer change words, blocks and lists directly on the page, records each change, and undoes it; and `src/layer/inject.js` (382 lines), which starts Lahe on a page and puts it back when the page throws it out. The new homes in `parts/target_layout.md` are `browser/review-layer/editing/editing.ts` and `browser/review-layer/boot/inject.ts`; the first will need to be many files. You write one document and no product code. Nobody is watching this session, so do not stop to ask: settle what you can from the code, and put the rest under open questions, each with your recommendation. An orchestrator on another machine wrote this brief and reviews your spec.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/b11-spec origin/ts/b11-editing`. It holds everything merged so far, slices B2 to B5b, B6a, B7a, B8a, B9a and B10 among it. All paths below are in it.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.

Three slices beside yours are being built and are not in your branch: B5c (a pass over the page costs what changed), B6b (the pieces of the rail that stand alone), B7b (the Active tab and the edit rows). If `claude/b5c-reading`, `claude/b6b-rail-pieces` or `claude/b7b-active-tab` has its record file (`B5c.md`, `B6b.md`, `B7b.md`) when you come to that part, read it. Otherwise rely on their specs.

## What you produce

`B11-spec.md` beside this file, complete enough that a builder on another machine, with no access to this conversation, can build the slice from the repo alone.

## Read first

- `CLAUDE.md`.
- `B10-spec.md` in full, as the model for shape and depth, and because comments and edits share the page, the records and the rail; `B10a.md`, `B10b.md`.
- `B5-spec.md` in full with its last sections, `B5a.md`, `B5b.md`: protection and replay are the other half of every edit. `B4-spec.md` and `B4.md` for anchors and highlights; `B2-spec.md` for the store; `B6-spec.md` sections 2, 4, 5, 14 and 15 with "What B7 to B11 may rely on"; `B7-B8-spec.md` for the edit rows; `B9-spec.md`, where it names `editing.js`, the commit's scan and `undoneUnanswered`.
- In the folder above: `01_architecture_typescript_migration.md`, `02_plan_typescript_migration.md` (the rows of B11 and B12, the test table, the file size limit), `parts/target_layout.md`.
- `docs/ongoing/FREE_WRITING.md` whole, with its three diagrams; `docs/features/20260928.01_free_writing/`, for the decisions of the owner that stand; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/OUTBOX_COALESCING.md`; `docs/ongoing/FINGERPRINTING.md`; `docs/ongoing/SERVING_ARCHITECTURES.md` and `docs/diagrams/merge_on_load.md` for `inject`.
- `docs/ongoing/code/README.md` and the `browser-*.md`, `contract.md` and `domain.md` docs beside it; `docs/CONTRACTS.md` where it names edits, runs, blocks or the page's script.
- `docs/features/20260812.01_live_agentic_html_editor/`'s architecture for the decisions on protected regions, replay and page text, which are binding.
- `docs/BULLETIN.md`: every open row about editing, writing, lists, pasting, undo, the caret, the page check or a remount. Say for each whether the slice settles it, makes it easy later, or leaves it.
- Both old files whole, every caller of every export, and every unit suite and browser spec that covers them.

## What the spec must settle

1. Every behavior as a numbered, testable statement. Be most exact about: when a press starts an edit and when it does not; what each key does (letters, Enter, Shift+Enter, Backspace and Delete at the start, the middle and the end of a block, Tab, Escape, the arrows out of a block, undo and redo) in a paragraph, a heading, a list item, a table cell and a new block; pasting and dropping; input methods and dead keys; what is saved at each keystroke and what at the commit; what one record holds when an edit spans blocks; how an edit is undone, reworded and reopened, before and after the agent has answered; what the reviewer keeps when the page repaints under the caret, when the storage is full, when the window loses the review and when the page closes.
2. For `inject`: every way Lahe starts on a page and comes back after the page removed it; what survives a remount and what is built again; what it does with two copies on one page.
3. The rebuilt modules, one job each, under 400 lines, with their real type signatures compiled under the repo's strict settings. The new code calls the rail only through `Rail` in `rail/rail-types.ts`. Decide which rules can stand with no page behind them (what a key does, what one edit becomes as records, how a run is numbered) and be tested that way, and which must touch the page. The DOM writers stay few, and each is named.
4. Every caller, checked call by call, with the real arguments passed. `index.js` is still JavaScript when this merges.
5. Cost, counted and not timed, on a 10,000-element page with several hundred records, half of them done: what each keystroke, caret move, hover, commit, undo and page change does now, what grows, and what the new code does. The target is that work follows what changed, and no task reaches 50 ms. One known part is the scan of the page at each commit.
6. Every time limit, retry, budget and delay. For each: what happens on a machine that is slow and not broken? The owner's machine runs at a load of 50 to 90. Work must finish or back off, never be thrown away and started over.
7. Every state in which words the reviewer typed are on screen and in no record, or in a record and not on screen. For each: whether it can be reached, how you know, and what the new code does. B10b found one of these in comments (words typed in a card while its box was open were saved nowhere). Look for the same kind here: two sessions on one block, an edit over a comment's box, a commit while a repaint is waiting, an edit whose block the page replaced.
8. Every old unit case accounted for by file and line: moves, stays, or is dropped with the reason. The browser specs the builder runs, by name.
9. An old-against-new comparison the builder runs: pictures, and random walks of keys, presses, repaints and undos in several fixtures, with what must be equal (records, events, page markup, caret) and a way to show it can fail. B5b's and B10b's records say what made such walks unsteady; build on that.
10. Every deliberate difference from today, whether a person or an agent would notice it, and what to do if it is refused. New or changed words are listed, old beside new, for the owner.
11. Where the why now in code comments goes (the folder docs), and the `read-when` headers.
12. The order of work, in steps that each pass their own tests, and which engines each part needs. Editing differs between Chromium, Firefox and WebKit more than anything else in Lahe: say per statement where that matters.
13. Security, in a section of its own: what may become markup and what stays text (pasting, page text read back, agent text), what a page can do to an edit or to the page script, and what `inject` trusts. For each check: what it protects, the test that pins it, and a way to show that test can fail. No check may be weakened, reordered or merged silently. Any change is a named difference with a recommendation, for the owner.

## Carried into B11; settle each

- Undoing an edit whose answer comes late is remembered only until a reload (`undoneUnanswered`). It must be kept in the browser's storage.
- The commit scans the page once to tell the reviewer's own change from the page's. Taking the edited block alone fails when replay replaces the block's element (B9 spec, D7). Say whether `createPathReader` (from B4) helps here.
- A listener that ends a typing session while the session tells it something meets stale state (`B10b.md`, follow-ups). Does the same hold for an edit's session?
- Removing a passage while the storage is full can throw out of a replay pass (`B10b.md`, follow-ups).
- The headings and spots `editing` takes from B10's `comment-target.ts` (`B10-spec.md`, "What B11 may rely on").
- Colors written by value where a token of the rail exists (`B6-spec.md`).
- Board rows `LAHE-free-writing-repaint-drops-edge-space`, `LAHE-keep-mine-merges-blocks`, `LAHE-repaint-caret-one-move-back`, `LAHE-quiet-pass-after-typing`, `LAHE-list-edit-reload-page-check` and `LAHE-edit-hover-outline-check`. `LAHE-rich-paste` and `LAHE-tiptap-later` are features and stay out.

Six thousand lines are too many for one builder. Cut the slice, say where, in which order, and what the old file still does in between. Each part must merge on its own, and `editing.js` must work after each.

## How to work

- Inspect the code before you believe a comment or a doc about it. Say which findings you proved by running something and which you only read.
- Prefer subtracting: name what nothing uses, and have the slice drop it.
- You may run counting scripts, type checks, throwaway versions of rules, short browser scripts and single unit files (`LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`). No full suite.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Keep scratch files outside the repo.
- The repo is public: no personal names, private project names, tokens or machine paths. No em dashes anywhere.
- Plain, exact language. Short sentences. Tables where things repeat.

## Commits

Commit the spec as you go and push `claude/b11-spec` each time. Commit only the spec. End each commit message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push no other branch. Open no pull request, issue or comment. Merge nothing.

When the spec is complete, add as its last section "## Hand-back", under 500 words: the size (statements, modules, cases moved and dropped), every difference someone would notice, any security point that needs the owner, work that grew too fast, limits changed, open questions each with your recommendation, how to cut the slice and who should build each part, what you proved and what you only read. Push that section last: its arrival is the signal that you are finished. Do not write that heading before then. Your last message says the same.
