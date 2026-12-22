---
read-when: You are the cloud writer of the SV4 spec.
---

# Brief: write the spec for SV4, serving a page and what an answer does to it

You write the spec for slice SV4 of Lahe's TypeScript migration. Five files import one another and are rebuilt together: `src/service/replies.js` (514 lines), `projection.js` (1,182), `page_routes.js` (2,631), `rebuild.js` and `handled_check.js` (779). Three small ones that no slice owned come with them: `review_owners.js`, `review_files.js` and `real_paths.js`. The new homes are in `parts/target_layout.md`. You write one document and no product code. An orchestrator on another machine wrote this brief and reviews your spec. Nobody is watching this session, so do not stop to ask: settle what you can from the code, and put the rest under open questions, each with your recommendation.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/sv4-spec origin/ts/sv4-page-routes`. It holds slices SV1, SV2 and SV3 finished. All paths below are in it.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`. If `package-lock.json` changed: `git checkout -- package-lock.json`.

## What you produce

`SV4-spec.md` beside this file, complete enough that a Sonnet builder on another machine, with no access to this conversation, can build the slice from the repo alone.

## Read first

- `CLAUDE.md`.
- `SV3-spec.md` in full, as the model for shape and depth, with its section 13; `SV3a.md` and `SV3b.md`; `SV2a.md` for the event log and the wake feed; `SV1-spec.md` where it speaks of pandoc and its "not yet" error.
- In the folder above: `01_architecture_typescript_migration.md`, `02_plan_typescript_migration.md` (the rows of SV4 to SV7, the test table, the file size limit), `parts/target_layout.md`.
- `docs/ongoing/code/README.md` and the `server-*.md` docs; `docs/ongoing/SERVING_ARCHITECTURES.md`, `docs/ongoing/STATIC_SITE_FOLDER.md`, `docs/ongoing/STABLE_ADDRESSES.md`, `docs/ongoing/FREE_WRITING.md` and `docs/ongoing/STYLES.md`; `docs/ongoing/PERFORMANCE.md`; `docs/diagrams/item_lifecycle.md`; `skills/lahe/references/feedback.md`; `docs/CONTRACTS.md` where it names replies, `review.json` or page routes.
- `docs/features/20260812.01_live_agentic_html_editor/`'s architecture for the decisions on tokens, path safety and prompt-injection fencing, which are binding, with the D11 amendment.
- `docs/BULLETIN.md`: every open row about serving a page, rebuilding, replies, `review.json` or the handled check. Say for each whether the slice settles it, makes it easy later, or leaves it.
- The eight old files whole, every caller of every export, and every unit suite and browser spec that covers them.

## What the spec must settle

1. Every behavior as a numbered, testable statement. Be most exact about: how an agent's reply is folded in, and which revision it answers; what `handled` is checked against and what each outcome says to the person and to the agent; what `review.json` holds and when it is written; which file a page address may serve, and every path check on the way; how the review layer gets into a served page; when a page is rebuilt or drawn again, and what is shown meanwhile; what is written to disk and in which order, and what happens when a write stops half way.
2. The rebuilt modules, one job each, with their real type signatures compiled under the repo's strict settings.
3. Every caller, checked call by call, with the real arguments passed. `routes.js`, `reviews.js`, `catalog_sites.js`, `catalog_reader.js`, `index.js` and the CLI are still JavaScript when this merges.
4. How the import cycle ends: which module each shared part moves to, so that no new module imports another in a circle.
5. Security, in a section of its own: paths and symlinks, what a page may load, the tokens and headers of a served page, what page text may reach `review.json` and how it is classed as data. For each check: what it protects, the test that pins it, and a way to show that test can fail. No check may be weakened, reordered or merged silently. Any change is a named difference with a recommendation, for the owner.
6. Cost, counted and not timed, at several thousand reviews, several hundred sessions, and a review of several hundred records on a 10,000-element page: what each page load, poll, post and reply does now, what grows, and what the new one does.
7. Every time limit, retry, budget and poll. For each: what happens on a machine that is slow and not broken? The owner's machine runs at a load of 50 to 90. Work must finish or back off, never be thrown away and started over.
8. Every false statement these files can make when everything is up but slow: a page called missing or not registered, a fix called not there when it is, pandoc called missing when it was slow, a rebuild called failed that worked. For each: what triggers it, whether slowness alone can, and what the new code says.
9. Every old unit case accounted for by file and line: moves, or is dropped with the reason. The outcome tests that stay as they are. The browser specs the builder runs, by name.
10. An old-against-new comparison the builder runs, with what must be equal, and a way to show it can fail.
11. Every deliberate difference from today, and whether a person or an agent would notice it.
12. Where the why now in code comments goes (the folder docs), and the `read-when` headers.
13. The order of work, in steps that each pass their own tests, whether to cut the slice, and whether Linux with Chromium is enough.

## Carried into SV4; settle each

- **A page is marked "pandoc missing" also when pandoc was only slow.** Say each truly.
- **A document drawn plain because pandoc was too slow three times** is drawn again once its half hour is up. Today the page keeps the plain copy until the file changes or the helper restarts (`SV1-spec.md`, its open question 8).
- **A stored ready event with no wake line yet gets one,** whether the post that brought it was accepted or a duplicate (board row `LAHE-wake-line-lost-on-full-disk`). The post is handled in `routes.js`, which is SV5b's. Say which part belongs here, and what SV5b must do.
- `routes.js` still tests `typeof wake.appendReviewEnded === "function"`, which is always true. Say who drops it.
- `allRecords` reads every session's folder in one go on the first page after the server starts. Say whether that is still so, and whether it should be.
- **Limits that throw finished work away on a slow machine** are what the owner most wants gone.

Cut the slice if one builder cannot hold it. Say where, in which order, and which half carries the cycle. Each half must merge on its own.

## How to work

- Inspect the code before you believe a comment or a doc about it. Say which findings you proved by running something and which you only read.
- Prefer subtracting: name what nothing uses, and have the slice drop it.
- You may run counting scripts, type checks, throwaway versions of rules and single unit files (`LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`). No full suite.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Keep scratch files outside the repo.
- The repo is public: no personal names, private project names, tokens or machine paths. No em dashes anywhere.
- Plain, exact language. Short sentences. Tables where things repeat.

## Commits

Commit the spec as you go and push `claude/sv4-spec` each time. Commit only the spec. End each commit message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push no other branch. Open no pull request, issue or comment. Merge nothing.

When the spec is complete, add as its last section "## Hand-back", under 500 words: the size (statements, modules, cases moved and dropped), every difference someone would notice, any security point that needs the owner, work that grew too fast, limits changed, open questions each with your recommendation, whether to cut the slice and who should build it, what you proved and what you only read. Push that section last: its arrival is the signal that you are finished. Do not write that heading before then. Your last message says the same.
