---
read-when: You are the cloud writer of the SV7 and CLI spec.
---

# Brief: write the spec for SV7 and CLI, the server's entry file and the commands

You write one spec for two slices of Lahe's TypeScript migration, because they meet at the server's start. **SV7** is `src/service/index.js` (1,568 lines) and `src/service/request_door.js` (90 lines): it starts the server, listens, answers every request through the routes, keeps `service.json`, runs the timers and stops. Its home is `src/server/main.ts`, which will need to be several files. **CLI** is all of `src/cli/`: its index, `codex_monitor.js`, `ask_helper.js`, the files of `src/cli/commands/`, and `bin/lahe.js`'s last step. These are the commands every agent runs, so their output is an interface. You write one document and no product code. Nobody is watching this session, so do not stop to ask: settle what you can from the code, and put the rest under open questions, each with your recommendation. An orchestrator on another machine wrote this brief and reviews your spec.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files.

## Set up

1. `git fetch origin && git checkout -b claude/sv7-cli origin/ts/sv7-cli`. It holds everything merged so far. All paths below are in it.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.

Being built and not in your branch: SV6 (the Library's list, its actions and the menu bar's count). `SV6-spec.md` is on the branch `ts/sv6-0-failed-reads`, in this folder: read it from there, and rely on it. SV7 is built after SV6d; CLI after SV7.

## What you produce

`SV7-CLI-spec.md` beside this file, complete enough that a builder on another machine, with no access to this conversation, can build the slice from the repo alone.

## Read first

- `CLAUDE.md`; `01_architecture_typescript_migration.md`, `02_plan_typescript_migration.md` (the row of this slice and every row after it, the test tables, the file size limit) and `parts/target_layout.md` in the folder above.
- `docs/ongoing/code/README.md` and the folder docs beside it; `docs/CONTRACTS.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/SERVING_ARCHITECTURES.md`; `docs/ongoing/BRAND.md` for words.
- `docs/features/20260812.01_live_agentic_html_editor/`'s architecture for the decisions, which are binding.
- `SV5b-spec.md` in full, as the model for shape and depth; `SV3-spec.md` for sessions and presence; `SV6-spec.md`. The records of every server slice (`SV1.md` to `SV5b3.md`): each says what SV7 and CLI start from or must do. Gather all of them.
- `docs/CLI.md`, `docs/INSTALL.md`, `docs/ongoing/SESSION_OWNERSHIP.md`, `docs/ongoing/CODEX_WAKE.md`, `docs/ongoing/MENU_BAR.md`, `docs/diagrams/agent_workflow.md` and `session_ownership.md`.
- `skills/lahe/SKILL.md` and its references: they tell agents what the commands print and which exit codes mean what. Nothing you specify may make them wrong.
- All the files named above whole, `src/shared/manifest.js`, `src/server/http/`, every caller of every export, and every unit suite and browser spec that covers them.


## What the spec must settle

1. Every behavior as a numbered, testable statement. For the server be most exact about: the order of the start (which file is written before the port opens and which after), what a request gets while the server is still starting, two servers started at once, a port that is taken, `service.json` torn or unreadable, stopping while requests run, the timers. For the commands: for each one its arguments, every exit code, what goes to standard output and what to standard error, the shape of `--json`, what it writes, and what a second identical run does.
2. **What agents rely on, word for word.** Every line and exit code the skill, the docs or a test names. These do not change. Any other sentence you would change is listed, old beside new, for the owner.
3. The rebuilt modules, one job each, under 400 lines, with their real type signatures compiled under the repo's strict settings. The two import cycles of the commands (`codex_monitor` with `monitor`, `review` with `write`) end: say what moves where.
4. Every caller, checked call by call, with the real arguments passed.
5. Cost, counted and not timed, with 5,000 reviews and 600 sessions on the disk: the start of the server, one request, each timer's tick, `lahe status` with and without `--session`, `lahe monitor` while nothing happens, `lahe add`, `lahe review`. What grows, and what the new code does. A plain `lahe status` takes minutes on such a folder today.
6. Every time limit, retry, budget and poll. For each: what happens on a machine that is slow and not broken? The owner's machine runs at a load of 50 to 90, with the server up all the time. Three false messages came from such limits in the past: "Lahe isn't running", "this page isn't registered", "the agent is gone". List every place that can still say something false because things took long, and what the new code does.
7. Every way the server can be left in a strange state: a crash between two writes, a machine put to sleep, a reused pid, a restart by the menu bar or the login item while a command starts one too, an old version's server still running, a full disk, a moment without file handles. For each: can it be reached, how you know, what the new code does.
8. Every old unit case accounted for by file and line: moves, stays, or is dropped with the reason. The browser specs the builder runs, by name.
9. An old-against-new comparison the builder runs: the same requests to both servers, the same command lines to both sets of commands, over made-up state folders, with what must be equal (status, headers, bodies, output, exit codes, the bytes of the state folder) and a way to show it can fail.
10. Every deliberate difference from today, whether a person or an agent would notice it, and what to do if it is refused.
11. Where the why now in code comments goes (the folder docs), and the `read-when` headers.
12. The order of work, in steps that each pass their own tests. What only a Mac can prove (the login item, the menu bar app, port 80) and what Windows needs.
13. Security, in a section of its own: the order of the checks before a route runs (host, origin, token, secret), what a page, another site, another local user and another program on the port can do, what is printed or logged and must never hold a token, and file modes. For each check: what it protects, the test that pins it, and a way to show that test can fail. No check may be weakened, reordered or merged silently. Any change is a named difference with a recommendation, for the owner.

## Carried in; settle each

**The server.**

- `request_door.js` folds into the new entry. A body over the limit is answered with 413 (`LAHE-too-large-body-413`).
- "Library seen" is stamped before the answer has gone out; it belongs after.
- One timer step that throws must not end the others: each is caught by itself.
- `retiredAtItsAddress`, `readableBy` and `serverError` move out of the entry file; `handlerFor`'s calls into the routes get their types.
- A page at a `<name>.lahe` address can say it is not registered for up to five minutes when nothing is wrong (`LAHE-lahe-name-reads-not-registered`).
- `service.json` names every review and is rewritten whole for each new one (`LAHE-service-json-lists-every-review`).

**The commands.**

- `command-block.ts` prints the wake path without quotes. `monitor` has no signal handler. A reused pid without a restart of the machine reads as alive. An agent looks gone between its monitor handing over a comment and its next command (`LAHE-monitor-handover-gap`). There are two rules of 45 seconds that do not know of each other (`LAHE-limits-under-load-rest`).
- `lahe status` can use the counts the Library's reader keeps. `lahe add` reads every review to match one path (`LAHE-add-reads-every-review`).
- A session renamed at the instant a command takes it over can lose the takeover (`LAHE-rename-during-takeover`).
- Closing a session uses `stop-ask.ts` from SV6b.
- `lahe install` over a loaded login item, and what it says to the person (`LAHE-install-over-loaded-item`, `LAHE-install-rollback-loses-port80`, `LAHE-install-bang-has-no-terminal`, `LAHE-install-windows-port80-flake`).
- The secret on `site.bind` and `review.retire` (`LAHE-cli-secret-signed-proof`): say what it would take, and leave the decision to the owner.
- `LAHE-monitor-quiet-spell` is a question for the owner and stays out. So do the Stop hook's rows.

Every other open row of `docs/BULLETIN.md` about starting, restarting, installing, monitoring or a command: say whether these slices settle it, make it easy later, or leave it.

Two slices, and probably more parts. Cut them: say where, in which order, which can be built side by side, and what the old files still do in between. Each part must merge on its own, and every command and the server must work after each. Keep SV7 and CLI in separate chapters, so that a builder of one need not read the other.

## How to work

- Inspect the code before you believe a comment or a doc about it. Say which findings you proved by running something and which you only read.
- Prefer subtracting: name what nothing uses, and have the slice drop it.
- You may run counting scripts, type checks, throwaway versions of rules, short browser scripts and single unit files (`LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`). No full suite.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Keep scratch files outside the repo.
- The repo is public: no personal names, private project names, tokens or machine paths. No em dashes anywhere.
- Plain, exact language. Short sentences. Tables where things repeat.

## Commits

Commit the spec as you go and push `claude/sv7-cli` each time. Commit only the spec. End each commit message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push no other branch. Open no pull request, issue or comment. Merge nothing.

When the spec is complete, add as its last section "## Hand-back", under 500 words: the size (statements, modules, cases moved and dropped), every difference someone would notice, any security point that needs the owner, work that grew too fast, limits changed, open questions each with your recommendation, how to cut the slice and who should build each part, what you proved and what you only read. Push that section last: its arrival is the signal that you are finished. Do not write that heading before then. Your last message says the same.
