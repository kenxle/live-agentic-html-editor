---
read-when: You are the cloud writer of the B12 spec.
---

# Brief: write the spec for B12, the page's entry file

You write the spec for slice B12 of Lahe's TypeScript migration: `src/layer/index.js` (2,676 lines), which starts the review layer on a page, builds every part, joins them, and takes them down. Its home is `src/browser/review-layer/main.ts`, which will need to be several files. B12 is the last slice of the page's side: after it no old layer file is left but the forwarders. You write one document and no product code. Nobody is watching this session, so do not stop to ask: settle what you can from the code, and put the rest under open questions, each with your recommendation. An orchestrator on another machine wrote this brief and reviews your spec.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/b12-entry origin/ts/b12-entry`. It holds everything merged so far. All paths below are in it.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.

Being built and not in your branch: B11b, B11c and B11d (writing, lists and blocks on the page; `src/layer/editing.js`). `B11-spec.md` and `B11a.md` say what they give you. If `claude/b11b-writing` has `B11b.md` when you come to that part, read it. B12 is built after B11d.

## What you produce

`B12-spec.md` beside this file, complete enough that a builder on another machine, with no access to this conversation, can build the slice from the repo alone.

## Read first

- `CLAUDE.md`; `01_architecture_typescript_migration.md`, `02_plan_typescript_migration.md` (the row of this slice and every row after it, the test tables, the file size limit) and `parts/target_layout.md` in the folder above.
- `docs/ongoing/code/README.md` and the folder docs beside it; `docs/CONTRACTS.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/SERVING_ARCHITECTURES.md`; `docs/ongoing/BRAND.md` for words.
- `docs/features/20260812.01_live_agentic_html_editor/`'s architecture for the decisions, which are binding.
- `B9-spec.md` and `B11-spec.md` in full, as models for shape and depth. The records of every browser slice (`B1.md` to `B11a.md`, `B11e.md`): each has a list of what B12 can rely on or must do. Gather all of them: they are the best input you have.
- `docs/diagrams/module_map.md`, `merge_on_load.md`, `replay_branches.md` and `system_overview.md`.
- `src/layer/index.js` whole, every forwarder in `src/layer/`, `src/shared/manifest.js`, `scripts/build-layer.js`, `src/browser/review-layer/boot/inject.ts`, every caller of `window.LAHE` and `window.__lahe` (the tests, `scripts/`, the page script the server writes, the Library page), and every unit suite and browser spec that covers the entry file.


## What the spec must settle

1. Every behavior as a numbered, testable statement. Be most exact about: the order in which parts are built, joined and started, and what breaks if two are swapped; what is on screen and what can be typed at each moment of the start; what happens when a part cannot start (no storage, a full storage, no Highlight API, a page with a strict policy, a page that removes our host at once); taking everything down, and starting again on the same page; two copies on one page; a page change inside an app (`replaceState`, a body swap); present mode; the back/forward cache.
2. Which joins hold an ordering rule (for example: the store's `persist` tells its listeners before the event is queued). For each: who needs it, the test that pins it, and whether types can make the wrong order impossible to write.
3. The rebuilt modules, one job each, under 400 lines, with their real type signatures compiled under the repo's strict settings. Say which are pure wiring and which hold rules; a rule moves to the module that owns the subject.
4. What stays public. Every name a test, a page, the server or a person's script reads on `window.LAHE` and `window.__lahe`, with its readers. Decide what stays, and how the tests that reach inside get what they need. How the bundle is built when no generated registration is left, and how the bundle's size changes.
5. Cost, counted and not timed, on a 10,000-element page with several hundred records, half of them done: start-up, one saved record, one keystroke, one poll tick, one page change, one answer. What grows, and what the new code does. Work follows what changed, and no task reaches 50 ms. The load of a large review is one task of about 0.7 s today: say how it is cut into pieces that let the page breathe, what a person sees meanwhile, and that no word typed in between can be lost.
6. Every time limit, retry, budget and delay. For each: what happens on a machine that is slow and not broken? The owner's machine runs at a load of 50 to 90. Work must finish or back off, never be thrown away and started over.
7. Every state in which something the reviewer made is on screen and in no record, or in a record and not on screen, or a card says something that is not so (Ready while held, a stale Hold count, a card of a page that was left). For each: can it be reached, how you know, and what the new code does.
8. Every old unit case accounted for by file and line: moves, stays, or is dropped with the reason. The browser specs the builder runs, by name.
9. An old-against-new comparison the builder runs, with random walks over whole pages in a real browser, what must be equal (records, events in order, the page's markup, the rail's markup, focus and caret), and a way to show it can fail.
10. Every deliberate difference from today, whether a person or an agent would notice it, and what to do if it is refused. New or changed words are listed, old beside new, for the owner.
11. Where the why now in code comments goes (the folder docs), and the `read-when` headers.
12. The order of work, in steps that each pass their own tests, and which engines each part needs.
13. Security, in a section of its own: what the entry file trusts of the page, the tokens it holds and who can read them through a public handle, what a hostile page can do by calling it. For each check: what it protects, the test that pins it, and a way to show that test can fail. No check may be weakened, reordered or merged silently.

## Carried in; settle each

- `index.js` refreshes its whole item list for each saved record; the Hold count is stale after a held comment is deleted (the card goes before `sync.deleteItem`); a card can say Ready while held, because `persist` tells its listeners before the event is queued.
- Putting the rail back after the page threw it out loses its scroll and focus.
- `blockPath` runs once per changed block (use `createPathReader`). Replay is handed `document.body` once, so after a page swaps its `<body>` a saved edit is not put back until a reload: hand it the document (board row `LAHE-body-swap-keeps-old-root`).
- Compare the surface host node and not its id, here and in `boot/inject.ts`.
- `STYLE_RESTORE_WAIT_MS` should wait for `landed`. `isEditing` should count `waiting()`.
- Replay throws out of its timer when the storage is full (`LAHE-replay-throws-on-full-storage`).
- After a move to another page inside an app, the Done cards and hand edits of the page that was left stay in the rail (`LAHE-left-page-cards-stay`).
- The one-copy guard moves from `scripts/build-layer.js` into `main.ts`.
- The Done tab: `applyReplies` before `refresh` in one task; the same store object for each new tab; `readOpenTab` after the claim (`B8b.md`, "What B12 can rely on"). The first drawing of the Done tab's cards costs about 220 ms at 400 done records for a pane that is mostly hidden: a small slice before yours or a step of it draws a Done card's inside when its pane is first shown. Say which.
- What nothing calls any more: `fitsKeepalive`, `FLUSH.KEEPALIVE_MAX_BYTES` and whatever else you find.
- Every open row of `docs/BULLETIN.md` about loading, starting, remounting, page moves or the entry file. Say for each whether the slice settles it, makes it easy later, or leaves it.

If it is too much for one builder, cut the slice: say where, in which order, and what the old file still does in between. Each part must merge on its own, and the layer must start after each.

## How to work

- Inspect the code before you believe a comment or a doc about it. Say which findings you proved by running something and which you only read.
- Prefer subtracting: name what nothing uses, and have the slice drop it.
- You may run counting scripts, type checks, throwaway versions of rules, short browser scripts and single unit files (`LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`). No full suite.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Keep scratch files outside the repo.
- The repo is public: no personal names, private project names, tokens or machine paths. No em dashes anywhere.
- Plain, exact language. Short sentences. Tables where things repeat.

## Commits

Commit the spec as you go and push `claude/b12-entry` each time. Commit only the spec. End each commit message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push no other branch. Open no pull request, issue or comment. Merge nothing.

When the spec is complete, add as its last section "## Hand-back", under 500 words: the size (statements, modules, cases moved and dropped), every difference someone would notice, any security point that needs the owner, work that grew too fast, limits changed, open questions each with your recommendation, how to cut the slice and who should build each part, what you proved and what you only read. Push that section last: its arrival is the signal that you are finished. Do not write that heading before then. Your last message says the same.
