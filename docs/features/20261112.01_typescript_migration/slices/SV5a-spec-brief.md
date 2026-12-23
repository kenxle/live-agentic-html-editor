---
read-when: You are the cloud writer of the SV5a spec.
---

# Brief: write the spec for SV5a, the Library's queue, launch and page

You write the spec for slice SV5a of Lahe's TypeScript migration: `src/service/catalog_launch.js` (318 lines), `catalog_page.js` (441), `catalog_requests.js` (487) and `catalog_store.js` (173), rebuilt as TypeScript modules under `src/server/library/`. You write one document and no product code. An orchestrator on another machine wrote this brief and reviews your spec. Nobody is watching this session, so do not stop to ask: settle what you can from the code, and put the rest under open questions, each with your recommendation.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/sv5a-spec origin/ts/sv5a-library-queue`. It holds slices SV1, SV2 and SV3a finished. All paths below are in it.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`. If `package-lock.json` changed: `git checkout -- package-lock.json`.

## What you produce

`SV5a-spec.md` beside this file, complete enough that a Sonnet builder on another machine, with no access to this conversation, can build the slice from the repo alone.

## Read first

- `CLAUDE.md`.
- `SV3-spec.md` in full, as the model for shape and depth, with its section 13; `SV3a.md`, with "Changed in review"; `SV2a.md` for `finishLastLine` and the log helpers.
- In the folder above: `01_architecture_typescript_migration.md`, `02_plan_typescript_migration.md` (the rows of SV5a to SV7, the test table, the file size limit), `parts/target_layout.md`.
- `docs/ongoing/code/README.md` and the `server-*.md` docs; `docs/ongoing/LIBRARY.md` in full; `docs/ongoing/SESSION_OWNERSHIP.md`; `docs/ongoing/PERFORMANCE.md`; `skills/lahe/references/library.md`; `docs/CONTRACTS.md` where it names the Library.
- `docs/features/20260812.01_live_agentic_html_editor/`'s architecture for the decisions on tokens, path safety and prompt-injection fencing, which are binding, with the D11 amendment.
- `docs/BULLETIN.md`: every open row about the Library, its requests or launching an agent. Say for each whether the slice settles it, makes it easy later, or leaves it.
- The four old files whole, every caller of every export, and every unit suite and browser spec that covers them.

## What the spec must settle

1. Every behavior as a numbered, testable statement. Be most exact about: a request's life (asked, delivered, claimed, answered, expired, withdrawn), what each end of it says to the person on the Library page and to the agent, what is written to disk and in which order, what happens when a write stops half way, and which agent may answer which request.
2. The rebuilt modules, one job each, with their real type signatures compiled under the repo's strict settings.
3. Every caller, checked call by call, with the real arguments passed. `catalog_reader.js`, `catalog_actions.js`, `catalog_sites.js`, `summary.js` and `index.js` are still JavaScript when this merges.
4. Security, in a section of its own: how a launch command is made and what may enter it, the page's token and headers, what a request may carry into an agent's prompt, and paths. For each check: what it protects, the test that pins it, and a way to show that test can fail. No check may be weakened, reordered or merged silently. Any change is a named difference with a recommendation, for the owner. A fixed command built from checked ids is not an injection; do not propose removing a feature on that ground.
5. Cost, counted and not timed, at several thousand reviews and several hundred sessions and requests: what each request, poll and page load does now, what grows, and what the new one does.
6. Every time limit, retry, budget and poll. For each: what happens on a machine that is slow and not broken? The owner's machine runs at a load of 50 to 90. Work must finish or back off, never be thrown away and started over.
7. Every false statement the Library can make when everything is up but slow: an agent called away while it works, a request called expired or failed that was in fact taken, a launch called failed that worked. For each: what triggers it, whether slowness alone can, and what the new code says.
8. Every old unit case accounted for by file and line: moves, or is dropped with the reason. The outcome tests that stay as they are. The browser specs the builder runs, by name.
9. An old-against-new comparison the builder runs, with what must be equal, and a way to show it can fail.
10. Every deliberate difference from today, and whether a person or an agent would notice it.
11. Where the why now in code comments goes (the folder docs), and the `read-when` headers.
12. The order of work, in steps that each pass their own tests, whether to cut the slice, and whether Linux with Chromium is enough.

## Carried into SV5a; settle each

- The Library still calls a slow agent away after 45 seconds, and a request handed to such an agent expires as "monitor dead". Take over `monitorAlive` and `isListening` from `src/server/sessions/liveness.ts` in the queue. The Library's own list is SV6's; say what it must do to agree with the queue.
- `catalog_requests.js` has its own copy of `finishLastLine`. End it.
- Work the browser's Library page (`src/browser/library-page/`, slice B13) already shares through `src/contract/library.ts`: no second spelling.

## How to work

- Inspect the code before you believe a comment or a doc about it. Say which findings you proved by running something and which you only read.
- Prefer subtracting: name what nothing uses, and have the slice drop it.
- You may run counting scripts, type checks, throwaway versions of rules and single unit files (`LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`). No full suite.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Keep scratch files outside the repo.
- The repo is public: no personal names, private project names, tokens or machine paths. No em dashes anywhere.
- Plain, exact language. Short sentences. Tables where things repeat.

## Commits

Commit the spec as you go and push `claude/sv5a-spec` each time. Commit only the spec. End each commit message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push no other branch. Open no pull request, issue or comment. Merge nothing.

When the spec is complete, add as its last section "## Hand-back", under 500 words: the size (statements, modules, cases moved and dropped), every difference someone would notice, any security point that needs the owner, work that grew too fast, limits changed, open questions each with your recommendation, whether to cut the slice and who should build it, what you proved and what you only read. Push that section last: its arrival is the signal that you are finished. Do not write that heading before then. Your last message says the same.
