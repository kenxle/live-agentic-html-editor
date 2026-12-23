---
read-when: You are the cloud writer of the SV5b spec.
---

# Brief: write the spec for SV5b, the server's routes and its reviews

You write the spec for slice SV5b of Lahe's TypeScript migration: `src/service/reviews.js` (1,861 lines), which keeps every review and says which window holds it; `src/service/routes.js` (1,123), which answers the page, the commands and the Library; and `src/service/catalog_sites.js` (338). `parts/target_layout.md` names one file for each (`server/store/reviews.ts`, `server/http/routes.ts`, `server/library/sites.ts`); two of them will need to be several. You write one document and no product code. Nobody is watching this session, so do not stop to ask: settle what you can from the code, and put the rest under open questions, each with your recommendation. An orchestrator on another machine wrote this brief and reviews your spec.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/sv5b-spec origin/ts/sv5b-routes-reviews`. It holds everything merged so far, slices SV3, SV4a and SV5a among it. All paths below are in it.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`. If `package-lock.json` changed: `git checkout -- package-lock.json`. You need no browser.

**Two slices are being built under yours and are not in your branch:** SV4b (drawing and serving a page) and, after it, SV4c (the review file, the check of a handled answer, reading replies). `SV4-spec.md`, sections 7, 10, 11 and 14, says exactly what they will export. Write your callers and imports against those names, and mark each one, so that the builder checks them when both are merged.

## What you produce

`SV5b-spec.md` beside this file, complete enough that a Sonnet builder on another machine, with no access to this conversation, can build the slice from the repo alone.

## Read first

- `CLAUDE.md`.
- `SV4-spec.md` in full, as the model for shape and depth and because it is what stands under you. `SV3-spec.md`, `SV3a.md`, `SV3b.md` for the request checks, the holders and the sessions. `SV5a-spec.md` and `SV5a.md` for the Library's side.
- `B9-spec.md` on the branch `origin/ts/b9-sync`: the page's side of these same requests, being built now. Its sections 2, 3, 5 and 6 say what the page sends, what it takes as delivered, and which answer means what.
- In the folder above: `01_architecture_typescript_migration.md`, `02_plan_typescript_migration.md` (the rows of SV5b, SV6 and SV7, the test table, the file size limit), `parts/target_layout.md`.
- `docs/ongoing/code/README.md` and the `server-*.md`, `contract.md` and `domain.md` docs beside it; `docs/ongoing/SESSION_OWNERSHIP.md`; `docs/ongoing/LIBRARY.md`; `docs/ongoing/STABLE_ADDRESSES.md`; `docs/ongoing/PERFORMANCE.md`; `docs/diagrams/merge_on_load.md`, `item_lifecycle.md`, `session_ownership.md` and `review_round_trip.md`; `docs/CONTRACTS.md` where it names requests, answers, events or the state folder.
- `docs/features/20260812.01_live_agentic_html_editor/`'s architecture for the decisions on tokens, paths and page text, which are binding.
- `docs/features/20261222.01_false_alarms/01_spec_false_alarms.md`, whole. Its rules came from the owner's real troubles and stand.
- `docs/BULLETIN.md`: every open row about reviews, routes, claims, start-up, retired or ended reviews, or the Library's sites. Say for each whether the slice settles it, makes it easy later, or leaves it.
- The three old files whole, every caller of every export, and every unit suite that covers them.

## What the spec must settle

1. Every behavior as a numbered, testable statement. Be most exact about: the order of the checks for each route, and what each refusal answers; how an event is stored, when it counts as stored, and what the answer says when only some were; how a window claims, keeps, loses, takes over and gives back a review, and what a restart does to that; how a review is made, found again, moved, given to another session, ended, retired and brought back; what is read at start-up and what may wait; and what happens when the disk is full, a file is damaged, or the process stops in the middle of any of these.
2. The rebuilt modules, one job each, under 400 lines, with their real type signatures compiled under the repo's strict settings. Every request body is `unknown` until its parser has read it.
3. Every caller, checked call by call, with the real arguments passed. `index.js`, `catalog_actions.js`, `catalog_reader.js` and `summary.js` are still JavaScript when this merges.
4. Cost, counted and not timed. **The owner has more than 7,300 reviews and more than 250 open sessions.** For a start, a poll, a post, a claim, a review opened from the Library and a tick of every timer: how many files are read, listed and written, what grows with the number of reviews, and what the new code does. The target is that work follows what changed.
5. Every time limit, retry, budget and timer. For each: what happens on a machine that is slow and not broken? The owner's machine runs at a load of 50 to 90. Work must finish or back off, never be thrown away and started over.
6. Every false statement this code can make when everything is up but slow, among them "open in another window", "not registered", "not found", "retired" and "ended". For each: what triggers it, whether slowness alone can, and what the new code answers. Any changed wording is listed, old beside new, for the owner.
7. Every old unit case accounted for by file and line: moves, stays, or is dropped with the reason. The browser specs the builder runs, by name.
8. An old-against-new comparison the builder runs, with what must be equal, and a way to show it can fail. Requests of every kind and shape against both, and the state folder afterwards, byte for byte where nothing is meant to change.
9. Every deliberate difference from today, whether a person or an agent would notice it, and what to do if it is refused.
10. Where the why now in code comments goes (the folder docs), and the `read-when` headers.
11. The order of work, in steps that each pass their own tests, whether to cut the slice, what the old files still do in between, and whether Linux is enough. Each part must merge on its own.
12. Security, in a section of its own: for each route who may call it and what proves it, which path a request may name, whose words end up in a file or a command, and what an answer or a log line never contains. For each check: what it protects, the test that pins it, and a way to show that test can fail. No check may be weakened, reordered or merged silently. Any change is a named difference with a recommendation, for the owner.

## Carried into SV5b; settle each

- A stored ready event with no wake line yet gets one (board row `LAHE-wake-line-lost-on-full-disk`). `awaitsAnswer` comes from SV4c.
- `routes.js` asks `typeof wake.appendReviewEnded`, which is always true.
- The server counts its own stall against the window that holds a review: after a tick of its own that came late, every holder should get a fresh 30 seconds.
- Health should say that a review is retired, so that the page can say so in place of "Lahe isn't answering".
- An error inside the server should be answered so that a page can read its status (the headers that let another origin read it).
- The page will post at most 200 events or 1 MiB at once, and one event of at most 8,000,000 bytes. Say what the server does at and over each limit.
- `B9-spec.md` found that a refusal can carry no code. Say which refusals do, and give each one a code.
- A record with no `rev` posted twice reads as closed; `docs/ongoing/code/server-store.md` describes it. Say whether it can still happen.

Three thousand lines may be too many for one builder. If so cut the slice, say where and in which order.

## How to work

- Inspect the code before you believe a comment or a doc about it. Say which findings you proved by running something and which you only read.
- Prefer subtracting: name what nothing uses, and have the slice drop it.
- You may run counting scripts, type checks, throwaway versions of rules and single unit files (`LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`). No full suite. A server you start gets its own temp state folder and port 0, never the default ones.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Keep scratch files outside the repo.
- The repo is public: no personal names, private project names, tokens or machine paths. No em dashes anywhere.
- Plain, exact language. Short sentences. Tables where things repeat.

## Commits

Commit the spec as you go and push `claude/sv5b-spec` each time. Commit only the spec. End each commit message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push no other branch. Open no pull request, issue or comment. Merge nothing.

When the spec is complete, add as its last section "## Hand-back", under 500 words: the size (statements, modules, cases moved and dropped), every difference someone would notice, any security point that needs the owner, work that grew too fast, limits changed, open questions each with your recommendation, whether to cut the slice and who should build it, what you proved and what you only read. Push that section last: its arrival is the signal that you are finished. Do not write that heading before then. Your last message says the same.
