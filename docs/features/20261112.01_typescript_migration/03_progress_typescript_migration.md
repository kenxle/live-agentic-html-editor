---
read-when: Checking where the TypeScript migration stands, what it waits on, or what happened so far.
---

# Progress: TypeScript migration

**Resumed by Ken on 2026-12-22.** 11 of 37 slices are merged: Wave 0 (S0a, S0b, S0c), the whole shared core (C1 to C5), the page's first files and its storage (B1, B2), and the server's first files (SV1).

**Now:** Ken ran `lahe install` on 2026-12-22 at 14:22, and the helper now gets its normal share of the processor. The fix for the helper's own slow work is still being built, and so are three slices: B3, B13 and SV2b. SV2a waits for that fix, because both change the same files. The full three-browser suite still has to run once, alone, on main. That closes checkpoint 1.

## Attention needed

Nothing needs an answer now. Your three answers from this morning:

- **The new messages** and **the false "another window" fix** are merged, in PR #124.
- **Run reports** get a Lahe page only when someone opens one. That change belongs to the other project, and it is on that project's board, not picked up yet.

## Carried into later slices

- **SV4:** a document drawn plain because pandoc was too slow three times is drawn again once its half hour is up. Today the page keeps the plain copy until the file changes or the helper restarts.
- **The server chain, from PR #114:** `aliasMap` resolves no path on its second call, and a second Library sweep reads no unchanged session or meta file.
- **SV6, from B13:** the Library's list is about 4.4 MB at 7,200 reviews, and one working agent makes the server send all of it every 15 seconds. Send only the sessions that changed, and keep the text the same when nothing did.
- **SV7, from B13:** stamp "Library seen" when the answer has gone, not only when the request arrives.
- **SV4, from SV2:** a stored ready event with no wake line yet gets one (board row LAHE-wake-line-lost-on-full-disk).
- **The CLI slice, from PR #115:** a failed request never makes a command stop the helper. See [the false alarms spec](../20261222.01_false_alarms/01_spec_false_alarms.md).
- **The server chain, from `fix/slow-render` and `fix/monitor-cost`** (merged): a render never blocks other requests, and a quiet monitor poll does not grow with the number of reviews.

## Documents

- [Handoff](HANDOFF.md), used as the brief
- [Architecture](01_architecture_typescript_migration.md)
- [Plan](02_plan_typescript_migration.md), with the slice list and the verification table
- [Target layout](parts/target_layout.md), where every file goes
- Research: [Node and TypeScript facts](research/node_and_typescript.md) (rechecked live on 2026-11-12), [the codebase today](research/codebase_recon.md)

## Work and evidence

| Outcome | Owner | State | Evidence or blocker | Next action |
| --- | --- | --- | --- | --- |
| Architecture and plan | planning agent | done | this folder; Ken answered all three questions | none |
| S0a Node floor | Sonnet builder | merged | PR #104; gate:unit 3221 tests, 0 failed, on Node 24.22.3; CI pass; old-Node message checked on Node 18 and 20 | Ken runs `lahe install` |
| S0b Toolchain and pilot | Opus builder | merged | PR #105; gate:unit 3263 tests, 0 failed; 22 strictness fixtures each refused by their rule; lint 39.6s; CI pass | none |
| S0c Bundling, with checkpoint 0 fix round | Opus builders | merged | PR #106; gate:all alone 2831 passed, 2 known-kind flakes passing alone; CI pass on Linux | none |
| Specs C1 to C5 | Opus spec writers | written and committed | `slices/C1-spec.md` to `C5-spec.md`, each with orchestrator decisions | none |
| C1 Constants | Sonnet builder | merged | PR #107; gate:unit 3408 tests, 0 failed; 19 browser specs 211 passed; comment lines 706 to 15; 83 old cases carried, 1 dropped | none |
| C2 Normalizer | Sonnet builder | merged | PR #108; gate:unit 3486 tests, 0 failed; 27 browser specs 332 passed; 103 old cases carried, 10 dropped; fuzz and 81-mutation runs | none |
| C4 Protocol | Sonnet builder | merged | PR #109; gate:unit 3595 tests, 0 failed, with C1 and C2; 16 browser specs 78 passed; 94,481-input old-against-new run | none |
| C3 Record | Sonnet builders | merged | PR #116; gate:unit 3870 tests, 0 failed, with PR #115; 42 browser specs 409 passed; about 290,000-call old-against-new run for each of 3 seeds; 94 old cases carried, 0 dropped | none |
| C5 Rules | Sonnet builder | merged | PR #117; gate:unit 3917 tests, 0 failed; 18 browser specs 130 passed; 184,016-call old-against-new run for each of 4 seeds; 62 old cases moved, 2 dropped | none |
| Checkpoint 1 | orchestrator | fixes merged | PRs #121 to #124; every branch gate:unit with 0 failed and CI pass | gate:all alone on main, when no builder is running |
| SV1 Server leaves | Sonnet builder | merged | PR #126; gate:unit 4,224 tests, 0 failed; 94 Chromium tests passed, 0 failed; CI pass; the install code worked on a real Mac on 2026-12-22 | none |
| B1 Browser leaves | Sonnet builder | merged | PR #125; gate:unit 4,129 tests, 0 failed; browser specs 263 passed, 1 failed (a click that missed; then 9 of 9); 0 old cases dropped | none |
| B2 Page storage and the style button | Sonnet builder | merged | PR #128; gate:unit 4,277 tests, 0 failed; 24 Chromium specs, 121 passed, 0 failed; 107 old cases: 77 moved, 26 stay, 4 dropped; about 122,000 old-against-new operations | none |
| B3 Finding a comment's place | Sonnet builder | building | branch `ts/b3-anchor` | review when it reports |
| SV2a Log, wake feed, self-stop, addresses | Sonnet builder | spec approved | branch `ts/sv2-second-layer` | start after the slow-start fix |
| SV2b Links, styles, menu bar | Sonnet builder | building | branch `ts/sv2b-links-styles-menubar` | review when it reports |
| B13 Library page | Sonnet builder | building | branch `ts/b13-library-page` | review when it reports |
| Helper's share of the processor | orchestrator | merged | PR #127; gate:unit 4,229 tests, 0 failed; CI pass; installed on Ken's Mac, running as an interactive program | none |
| Helper stalls with many reviews | Opus builder | building | branch `fix/start-cost` | review when it reports |

## Decisions and events

- **2026-11-12 11:32.** Plan and architecture written. Version facts were rechecked live at Ken's request. TypeScript stays on 6.0.3, because typescript-eslint cannot load TypeScript 7 yet. Node 24.12.0 is proposed as the minimum, since it is the first release where running `.ts` directly is stable. No approval is needed to start: Ken said the planner and builders go ahead without waiting.
- **2026-11-12 11:34.** Ken chose to rename "helper" in user-facing text, following BRAND. Slice W1 does it after the CLI converts.
- **2026-11-12 11:35.** Ken ruled that the `read-when` header is metadata, not a comment. It stays as the one comment lint allows, with its shape checked. The why behind the code still moves to a doc per source folder.
- **2026-11-12 11:36.** Ken confirmed Node 24.12 as the minimum. Every question on the plan is answered.
- **2026-11-12 11:42.** Ken: prefer better structure and best practice over forcing old unit tests to stay green. The plan now lets each slice restructure its files and rewrite the unit tests that pinned internals. Tests that pin what people and agents see stay fixed, and every deleted or narrowed test is listed for the testing reviewer, now at every checkpoint.
- **2026-11-12 11:41.** Ken approved the plan and cleared the build to start. Node 24.22.3 installed on Ken's Mac for the builders.
- **2026-11-12 11:43.** Ken: the code got lazy and sloppy and needs a real refactor; each section should write out the functionality it aims for and redo TDD. Every conversion slice is now a two-stage rebuild: an Opus spec of behavior and module design, then a test-first build. Old test cases are carried into new tests or listed as dropped with a reason.
- **2026-11-12 12:50.** The pilots swap. `elapsed.js` is in the browser bundle, which cannot load `.ts` until S0c, so S0b pilots the Node-only `script_line.js` and S0c pilots `elapsed` through the new bundle.
- **2026-11-12 12:48.** S0a merged as PR #104. Node 22 and later refuse a directory as a `node --test` path, so `test:unit` now passes a glob. Wrapper and Stop hook reinstalled on Node 24.22.3. `lahe install` refuses to run from an agent, so the login item waits on Ken.
- **2026-11-12 13:31.** S0b merged as PR #105. Departures, all reasonable: `tsc` cannot use `noEmit` across project references, so projects write declarations into the ignored `.tsbuild/`; the graph script is `scripts/import-layers.mts`, because `scripts/` is still CommonJS; `max-lines` is set to 400 and stays off until the split slices. CI now proves a bare clone runs before it installs the dev tools. Every checkout needs `npm install` once. The graph script found two more import cycles, both in the CLI, and the plan converts each pair together. Folder docs get one section per source file, so slices sharing a folder do not collide.
- **2026-11-12 13:58.** Specs written for C1 (constants), C2 (normalizer) and C4 (protocol), and checked against each other. Departures that agents or reviewers will notice, each with its own test: C2's D8 (links with a query string no longer reach agents as `&amp;amp;`) and D9 (words no longer run together in blocks taken from source with line breaks); C4's D6 (a reply whose required reason is not a string becomes a malformed-line chip) and D7 (the chip names a missing field once).

## To delete at cleanup

- `test/browser/support/export_stub.js`: dead; nothing calls `installExportStub` (found by the C1 spec).
- **2026-11-12 14:08.** Ken's `lahe install` failed: launchd refused the new login item while the old one was loaded, and the rollback left no server. The server was restarted on demand. Two board rows filed: the reinstall bug, and the `! lahe install` advice that can never pass the terminal check.
- **2026-11-12 14:10.** S0c built. Both browser files now come from esbuild through one code path. One namespace name can be backed by several modules, and the forwarder hands out a writable copy. The Library page serves one built file. Checkpoint 0 started.
- **2026-11-12 14:21.** Checkpoint 0, first full run (Chromium), on the S0c branch: unit 3284 tests, 0 failed; menu bar app 4 of 5, 1 skipped; browser 943 passed, 5 failed, 8 skipped. The five failures, in `free_writing_r14` and `free_writing_seams`, all timed out waiting for the page check after a reload. That run overlapped three reviewers and a spec writer running commands, and both files then passed alone (32 of 32). So this is the known flake (board row LAHE-list-edit-reload-page-check), not a break. The checkpoint still needs a clean run, alone, after the fix round.
- **2026-11-12 14:22.** Checkpoint 0 reviews: no blockers. Security: a lint check must stop a package import in old `.js` code, now that CI installs dev tools before lint; CI gets read-only permissions. Testing: 16 of 18 one-line weakenings of the rules left the strictness test green, so the test will pin each project's resolved compiler options and the resolved ESLint rules. Code: five minor items. One fix round is running on the S0c branch.
- **2026-11-12 15:20.** Checkpoint 0 passed: `gate:all` alone gave 2831 passed and 2 failed. Both failures are flakes that pass alone 3 of 3 and are on the board: the known Firefox Library hang, and a new WebKit toast timing case. Chromium was fully clean. S0c merged as PR #106 after CI passed on Linux, which also proves the bundle builds the same bytes there. C1 build started.
- **2026-11-12 15:28.** Ken's second `lahe install` installed the server's login item on Node 24.22.3. The menu bar item failed with the same launchd error 5; a plain reload succeeded right after, though launchd said nothing was loaded. The board row now records that the cause is not proven.
- **2026-11-12 15:51.** C1 merged as PR #107. C2 and C4 builds started in parallel.
- **2026-11-12 16:28.** C2 merged as PR #108. Departures agents and reviewers will notice: links with a query string stop reaching agents as `&amp;amp;` (D8), and words stop running together in blocks taken from wrapped source (D9).
- **2026-11-12 16:34.** C4 merged as PR #109. Departures agents will notice: a reply whose required reason is not a string becomes a malformed-line chip (D6), and the chip names a missing field once (D7). C3 build started.
- **2026-11-12 17:04.** Ken: a refactor done well should be smaller, through the principles, not a separate goal. Builder contracts had not named the principles about size (Laziness Protocol, Subtract Before You Add, Minimize Reader Load, Migrate Callers Then Delete Legacy APIs), and code lines in C1, C2 and C4 grew about 6 percent (4,283 to 4,549, comments excluded; total lines fell 29 percent because comments moved to docs). Every spec and builder contract now names them, and the C3 builder was told mid-build.
- **2026-11-12 17:03.** Ken paused the build to spend tokens on another one. The C3 builder was stopped; its work is saved on `ts/c3-record` with the unfinished caller switch as a labelled WIP commit.
- **2026-12-01 15:30.** Ken: responsiveness is a hard rule (CLAUDE.md, docs/ongoing/PERFORMANCE.md). Typing in an edit lagged seconds behind on a review with 67 cards, from a refresh of every card per keystroke that had grown in the JavaScript. Every spec and builder contract from B2 on names PERFORMANCE.md, and slices that rebuild a hot path keep `test/browser/large_review.spec.js` as a fixed pin (plan, Responsiveness). B1 is already specced; its builder contract adds the leaf.
- **2026-12-22 09:01.** Ken resumed the build, to finish the rewrite and to clean up odd states the tool gets into. Main merged into `ts/c3-record` with no conflicts, and the C3 builder started.
- **2026-12-22 09:36.** C3 merged as PR #116. Its code lines grew from 1,535 to 1,689, mostly exported types and imports. The old-against-new run found crashes on stored records that the unit suite had passed, so C5 repeats that kind of run. Beside the migration, PR #114 (cheaper alias map) and PR #115 (a failed request no longer restarts the helper) merged, and the page's connection messages are being fixed on `fix/false-messages`.
- **2026-12-22 10:09.** C5 merged as PR #117, which completes the shared core. Ken: short time limits on a Mac under heavy load cause thrash. A read of every limit found that a Markdown render froze the whole helper for up to 5 seconds, 56 times in the live log. The three worst cases are being fixed before checkpoint 1.
- **2026-12-22 10:29.** Fixes for a slow Mac: a command's retries (PR #118), monitor polls (PR #119) and Markdown rendering (PR #120) are merged. Letting pages use slow answers is built on `fix/slow-answers` and waits with the new messages. Checkpoint 1 started on that branch: gate:unit 3981 tests, 0 failed, and 37 named Chromium tests passed first.
- **2026-12-22 11:22.** Checkpoint 1. gate:all alone on `fix/slow-answers`: 2,857 passed, 5 failed, 19 not run. All five pass alone (28 of 28 runs). One was a real fault in the slow-answers change, a poll from a hidden tab, now fixed there. Two are the page-check timeout already on the board, cause not found. The other two look like load. The affected spec files then passed whole: 30 across three browsers, 48 in Chromium.
- **2026-12-22 11:22.** The review set found one blocker, in PR #120 and not in the rewrite: an edit the agent had just answered was handed back while its page was still being drawn. Fixed in PR #121 (gate:unit 3947 tests, 0 failed; CI pass). The fix round for the rest is on three branches: `fix/checkpoint1-core` (the shared core), `fix/load-followups` (the helper), and `fix/slow-answers` (the page, waiting with the new messages).
- **2026-12-22 11:59.** The fix round is merged. PR #122 (the helper on a slow Mac), PR #123 (the shared core: gate:unit 3,972 tests, 0 failed; 188 Chromium tests passed) and PR #124 (new messages, slow answers and the window fix: gate:unit 4,025 tests, 0 failed; 109 Chromium tests passed). One browser run on the way had three tests freeze for 82 seconds. The same tests passed 12 of 12 alone and in a full rerun. The cause is not proven, and what the recordings show is on the board (LAHE-list-edit-reload-page-check). SV1 and B1 started.
- **2026-12-22 13:06.** SV1 merged as PR #126. What a person will notice: `lahe install` over an existing install waits and retries instead of failing; it waits up to two minutes for the helper and says so after 15 seconds; an install that is undone starts the helper again; a command waits up to 40 seconds for a login item. Review found two problems. Pandoc could be judged unusable on a busy Mac, because its answer to a version question was thrown away when it exited before reading an empty input. And the first `.ts` server files stopped every browser spec from loading, which the unit gate could not see. Both are fixed, and the unit gate now loads every browser spec.
- **2026-12-22 13:18.** The live helper took 6 to 35 seconds to answer small requests, and commands timed out. Two causes. First, macOS gives a login item that does not say what kind of program it is much less processor time: with the Mac at a load of 105, a test loop got 0.6 seconds in 12, against 8.4 for the same loop marked interactive. The fix marks the helper interactive, and it takes effect at the next `lahe install`. Second, some of the helper's own work seems to grow with the number of reviews and sites on the machine. That one is being measured now. The last restart left about 40 seconds with no helper.
- **2026-12-22 13:30.** The SV2 spec writer found that the priority fix would have made every installed menu bar icon look like another folder's, so it would never be rebuilt, shown or removed. The unit gate had passed without noticing. Fixed with a test that failed first. The gate is running again on the final commit.
- **2026-12-22 13:40.** The priority fix merged as PR #127. It takes effect when Ken runs `lahe install`.
- **2026-12-22 14:06.** B2 merged as PR #128. What a person will notice: a style preview stays on while Lahe restarts; "Review here instead" answers about 1.5 seconds sooner; a duplicated tab learns it is read-only after 5 seconds, not 1.5, so a slow reload is less often mistaken for a second window.
- **2026-12-22 14:22.** Ken ran `lahe install`, the first real run of the rewritten install code. It worked over the existing install and kept the port 80 setting. The helper was back in about 2 seconds, against 71 at the previous restart. At a load of about 60 to 70, ten small requests took 0.01 to 0.17 seconds, except one of 2.9 seconds. No command has timed out since, but only two minutes were watched.
- **2026-12-22 14:35.** A check I ran made the helper busier. A plain `lahe status` puts every review on a list the helper re-checks each second, and nothing leaves that list until a restart (a known board row, LAHE-global-status-watches-every-review). Afterwards the helper used about 28% of one processor core while mostly idle, and two of five small requests took 1.7 and 3.5 seconds. It ends at the next restart. The cure is being added to the slow-work fix.
