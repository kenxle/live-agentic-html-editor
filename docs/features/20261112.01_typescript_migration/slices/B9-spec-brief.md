---
read-when: You are the cloud writer of the B9 spec.
---

# Brief: write the spec for B9, how the page talks to the server

You write the spec for slice B9 of Lahe's TypeScript migration: `src/layer/sync.js` (4,026 lines), which sends the reviewer's work to the server, hears the answers, decides which window holds a review, and says whether the server is there. The new home in `parts/target_layout.md` is one file, `browser/review-layer/review/sync.ts`; it will need to be several. You write one document and no product code. Nobody is watching this session, so do not stop to ask: settle what you can from the code, and put the rest under open questions, each with your recommendation. An orchestrator on another machine wrote this brief and reviews your spec.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/b9-spec origin/ts/b9-sync`. It holds everything merged so far, slices B2, B6a and SV3 among it. All paths below are in it.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.

## What you produce

`B9-spec.md` beside this file, complete enough that a Sonnet builder on another machine, with no access to this conversation, can build the slice from the repo alone.

## Read first

- `CLAUDE.md`.
- `SV3-spec.md` in full, as the model for shape and depth, and because it is the other side of the same conversations: which window holds a review, whether an agent listens. `SV3a.md`, `SV3b.md`; `B2-spec.md` and `B2.md` for the store and the outbox; `B6-spec.md` sections 2, 4, 5, 14 and 15, and `B6a.md`, for what the rail says about the connection.
- `docs/features/20261222.01_false_alarms/01_spec_false_alarms.md`, whole. Its rules came from the owner's real troubles and stand.
- In the folder above: `01_architecture_typescript_migration.md`, `02_plan_typescript_migration.md` (the rows of B9, B11 and B12, the test table, the file size limit, and what it says of `sendBeacon`), `parts/target_layout.md`.
- `docs/ongoing/code/README.md` and the `browser-*.md`, `contract.md` and `server-sessions.md` docs beside it; `docs/ongoing/OUTBOX_COALESCING.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/SERVING_ARCHITECTURES.md`; `docs/ongoing/FREE_WRITING.md`; `docs/diagrams/merge_on_load.md`, `item_lifecycle.md` and `review_round_trip.md`; `docs/CONTRACTS.md` where it names requests, answers, events or the outbox.
- `docs/features/20260812.01_live_agentic_html_editor/`'s architecture for the decisions on tokens and page text, which are binding, with the D11 amendment.
- `docs/BULLETIN.md`: every open row about sending, the outbox, windows, reloading or the connection. Say for each whether the slice settles it, makes it easy later, or leaves it.
- The old file whole, every caller of every export, the server's side of each request in `src/service/routes.js` and `src/server/`, and every unit suite and browser spec that covers it.

## What the spec must settle

1. Every behavior as a numbered, testable statement. Be most exact about: what is sent, when, in which order and in what size of batch; what counts as delivered, and what happens to work that was refused, turned away or not answered; how the page's records and the server's are joined on load; how a window claims, keeps, loses and takes over a review; when the page reloads itself, and what it must not lose; what is sent as the page closes; Hold; and what happens when the server is restarted in the middle of each of these.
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

12. Security, in a section of its own: where the token goes and never goes, which origin is spoken to, what an answer from the server may do to the page, and what page text goes out. For each check: what it protects, the test that pins it, and a way to show that test can fail. No check may be weakened, reordered or merged silently. Any change is a named difference with a recommendation, for the owner.

## Carried into B9; settle each

- A window that loses the review must not set the status to "kept locally".
- "Stored" stands while new words are still on their way to the server.
- `takeover()` should tell "no answer" from "refused", so `index.js` does not call a late answer another window.
- The chips "Lahe doesn't know this page's address" and "Lahe won't accept work from this copy of the page": when is each false?
- "The layer never calls `sendBeacon`" has no real test. A `no-restricted-properties` rule in the browser projects would enforce it.
- Undoing an edit whose answer comes late is remembered only until a reload.
- Board rows `LAHE-early-rebuild-no-reload`, `LAHE-report-only-policy-reads-as-blocked` and `LAHE-window-goodbye-firefox-flake`.
- **The owner's own words for what goes wrong:** "this review is open in another window", "the helper isn't available" and "this page isn't registered", all shown while the server was up the whole time. PRs #114 to #124 fixed the causes that were known. Look for the ones that are left.

Four thousand lines are too many for one builder. Cut the slice, say where, in which order, and what the old file still does in between.

## How to work

- Inspect the code before you believe a comment or a doc about it. Say which findings you proved by running something and which you only read.
- Prefer subtracting: name what nothing uses, and have the slice drop it.
- You may run counting scripts, type checks, throwaway versions of rules and single unit files (`LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`). No full suite.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Keep scratch files outside the repo.
- The repo is public: no personal names, private project names, tokens or machine paths. No em dashes anywhere.
- Plain, exact language. Short sentences. Tables where things repeat.

## Commits

Commit the spec as you go and push `claude/b9-spec` each time. Commit only the spec. End each commit message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push no other branch. Open no pull request, issue or comment. Merge nothing.

When the spec is complete, add as its last section "## Hand-back", under 500 words: the size (statements, modules, cases moved and dropped), every difference someone would notice, any security point that needs the owner, work that grew too fast, limits changed, open questions each with your recommendation, whether to cut the slice and who should build it, what you proved and what you only read. Push that section last: its arrival is the signal that you are finished. Do not write that heading before then. Your last message says the same.
