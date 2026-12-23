---
read-when: You are the cloud writer of the SV6 spec.
---

# Brief: write the spec for SV6, the Library's list, its actions and the menu bar's summary

You write the spec for slice SV6 of Lahe's TypeScript migration: `src/service/catalog_reader.js` (1,981 lines), which builds the Library's list of every session and review; `src/service/catalog_actions.js` (676), which does what the Library's buttons ask and sweeps sessions every 15 seconds; and `src/service/summary.js` (904), which counts what is unread for the menu bar. `parts/target_layout.md` names one file for each (`server/library/catalog.ts`, `server/library/actions.ts`, `server/menu-bar/summary.ts`); most of them will need to be several. You write one document and no product code. Nobody is watching this session, so do not stop to ask: settle what you can from the code, and put the rest under open questions, each with your recommendation. An orchestrator on another machine wrote this brief and reviews your spec.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/sv6-spec origin/ts/sv6-library-list`. It holds everything merged so far, and SV5b2 (the reviews). All paths below are in it.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`. If `package-lock.json` changed: `git checkout -- package-lock.json`. You need no browser.

**One slice is being built under yours and is not in your branch:** SV5b3, the server's routes. `SV5b-spec.md`, sections 4 and 7 to 9 with section 15, says exactly what it will export: `http/library-routes.ts` calls what you design. Write your callers against those names, and mark each one, so that the builder checks them when it is merged. SV7, the server's entry (`src/service/index.js`), comes after you.

## What you produce

`SV6-spec.md` beside this file, complete enough that a Sonnet builder on another machine, with no access to this conversation, can build the slice from the repo alone.

## Read first

- `CLAUDE.md`.
- `SV5b-spec.md` in full, as the model for shape and depth and because it is what stands under you, with `SV5b1.md` and `SV5b2.md`. `SV5a-spec.md` and `SV5a.md` for the Library's queue and its poll. `SV3a.md` for sessions, `presenceOf` and `src/domain/liveness.ts`. `SV4c.md` for reading one review (`projection`, the folds).
- `B13-spec.md` and `src/contract/library-list.ts`: the Library page that reads your answer, and its wire types. It is already rebuilt.
- `macos/menubar/README.md` and `docs/ongoing/MENU_BAR.md`: the app that reads the summary. It is Swift, installed by hand, and an old copy keeps running against a new server: no field it reads may change its meaning or go away.
- In the folder above: `01_architecture_typescript_migration.md`, `02_plan_typescript_migration.md` (the rows of SV6 and SV7, the test table, the file size limit), `parts/target_layout.md`.
- `docs/ongoing/code/README.md` and the `server-*.md`, `contract.md` and `domain.md` docs beside it; `docs/ongoing/SESSION_OWNERSHIP.md`; `docs/ongoing/LIBRARY.md`; `docs/ongoing/STABLE_ADDRESSES.md`; `docs/ongoing/PERFORMANCE.md`; `docs/diagrams/merge_on_load.md`, `item_lifecycle.md`, `session_ownership.md` and `review_round_trip.md`; `docs/CONTRACTS.md` where it names requests, answers, events or the state folder.
- `docs/features/20260812.01_live_agentic_html_editor/`'s architecture for the decisions on tokens, paths and page text, which are binding.
- `docs/features/20261222.01_false_alarms/01_spec_false_alarms.md`, whole. Its rules came from the owner's real troubles and stand.
- `docs/BULLETIN.md`: every open row about the Library, the sweep, sessions that close, stars and names, unread counts, the menu bar, or work that grows with the number of reviews. Say for each whether the slice settles it, makes it easy later, or leaves it.
- The three old files whole, `src/service/index.js` where it starts, ticks and stops them, every caller of every export, and every unit suite that covers them.

## What the spec must settle

1. Every behavior as a numbered, testable statement. Be most exact about: what a row of the list says and where each fact comes from; how reviews fold into one row, and which one a click opens; how a session is called listening, away, busy or closed; what the sweep may close, when, and what it must never close; what each action checks, writes and answers, and what a second click does; what counts as unread for the menu bar, what takes it away, and what a restart does to the count; what is worked out at start-up and what may wait; and what happens when a file is damaged, unreadable for a moment or gone, the disk is full, or the process stops in the middle of any of these.
2. The rebuilt modules, one job each, under 400 lines, with their real type signatures compiled under the repo's strict settings. Every request body is `unknown` until its parser has read it.
3. Every caller, checked call by call, with the real arguments passed. `index.js` is still JavaScript when this merges.
4. Cost, counted and not timed. **The owner has more than 7,300 reviews and more than 250 open sessions.** For the first list after a start, a list with nothing changed, one with one agent at work, a tick of each timer, one action and one summary poll: how many files are read, listed, looked at and written, how many bytes are sent, what grows with the number of reviews, and what the new code does. No single task may hold the server for 50 ms. The target is that work follows what changed.
5. Every time limit, retry, budget and timer. For each: what happens on a machine that is slow and not broken? The owner's machine runs at a load of 50 to 90. Work must finish or back off, never be thrown away and started over.
6. Every false statement this code can make when everything is up but slow, among them "not listening", "away", "agent stopped", a wrong count in the menu bar, a review missing from the list, and an action that says it failed when it was done or the other way round. For each: what triggers it, whether slowness alone can, and what the new code answers. Any changed wording is listed, old beside new, for the owner.
7. Every old unit case accounted for by file and line: moves, stays, or is dropped with the reason. The browser specs the builder runs, by name.
8. An old-against-new comparison the builder runs, with what must be equal, and a way to show it can fail. Whole lists, summaries and every action over made-up state folders of every shape, and the folder afterwards, byte for byte where nothing is meant to change.
9. Every deliberate difference from today, whether a person or an agent would notice it, and what to do if it is refused.
10. Where the why now in code comments goes (the folder docs), and the `read-when` headers.
11. The order of work, in steps that each pass their own tests, whether to cut the slice, what the old files still do in between, and whether Linux is enough. Each part must merge on its own.
12. Security, in a section of its own: for each route who may call it and what proves it, which path a request may name, whose words end up in a file or a command, and what an answer or a log line never contains. For each check: what it protects, the test that pins it, and a way to show that test can fail. No check may be weakened, reordered or merged silently. Any change is a named difference with a recommendation, for the owner.

## Carried into SV6; settle each

- **The list is 4 to 6 MB, and one agent at work resends all of it every 15 seconds.** Send only the sessions that changed since a stamp the page sends, or "nothing new". Say what the page's side needs (`src/browser/library-page/`), and what an open old page does with the new answer.
- **Presence.** A session card calls a heartbeat stale at 45 seconds. The queue and the rail use `presenceOf` in `src/domain/liveness.ts` since SV5a and SV3a. `watchedByAnother` in `catalog_actions.js` reads the card's presence, so a slow agent's session is moved with no question asked. One rule for all.
- **"None" and "cannot tell".** `holderOf` answers "no holder" when its read failed, and the Library's Open can then act on the wrong review.
- **`requestFor`** is kept for tests and the reader's fallback; drop both.
- **A star or a rename on a folded row** writes `catalog.json` once for each review in the fold. Change the map once, write once.
- **The summary after a restart** does not say that it is still incomplete, so the menu bar can show too low a count as if it were the truth. The answer should say so. An installed app that does not know the field must go on working.
- **`readOnly(dir)`'s use inside the reader:** drop it if nothing needs it.
- **Board rows to settle or leave by name:** `LAHE-library-quiet-close-no-self-stop`, `LAHE-library-sweep-cost`, `LAHE-helper-slow-review-floor` (the summary's half), `LAHE-work-per-review-on-disk`, `LAHE-library-dismiss-and-hide`, `LAHE-plain-status-takes-minutes` if the same reading can serve it.
- **An older branch may hold ideas,** and its author may still use it: `origin/fix/helper-hot-paths`. Read it if you like. Change nothing on it.

3,500 lines are too many for one builder. Cut the slice, and say where and in which order; parts that can be built side by side are worth the most.

## How to work

- Inspect the code before you believe a comment or a doc about it. Say which findings you proved by running something and which you only read.
- Prefer subtracting: name what nothing uses, and have the slice drop it.
- You may run counting scripts, type checks, throwaway versions of rules and single unit files (`LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`). No full suite. A server you start gets its own temp state folder and port 0, never the default ones.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Keep scratch files outside the repo.
- The repo is public: no personal names, private project names, tokens or machine paths. No em dashes anywhere.
- Plain, exact language. Short sentences. Tables where things repeat.

## Commits

Commit the spec as you go and push `claude/sv6-spec` each time. Commit only the spec. End each commit message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push no other branch. Open no pull request, issue or comment. Merge nothing.

When the spec is complete, add as its last section "## Hand-back", under 500 words: the size (statements, modules, cases moved and dropped), every difference someone would notice, any security point that needs the owner, work that grew too fast, limits changed, open questions each with your recommendation, whether to cut the slice and who should build it, what you proved and what you only read. Push that section last: its arrival is the signal that you are finished. Do not write that heading before then. Your last message says the same.
