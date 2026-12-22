---
read-when: Reviewing or merging half SV2b (links, installed styles and the menu bar, rebuilt under src/server) of the TypeScript migration.
---

# SV2b: links, styles and the menu bar, rebuilt under src/server

## Needs the orchestrator before the pull request

- **Check the menu bar icon once on a real Mac after the merge:** `lahe install` over an installed icon, then `lahe menubar rebuild`. Every launchd call in the tests is faked.
- **SV2a edits `docs/ongoing/code/server-sites.md`, `server-system.md`, `src/shared/manifest.js` and `docs/tests/index.html` too.** Expect conflicts there. Rebuild the test index after merging.
- One unit test failed in the gate run for load, and passed alone (below). No run of `gate:unit` was fully green.
- `dist/` was not touched. No layer file changed.

## What changes for a person or an agent

- `lahe install` over an installed menu bar icon waits for launchd to let go of the old one and tries again, so it stops ending in "launchd did not start the icon yet".
- A menu bar build that runs out of time says the Mac did not finish it, and marks no source as broken. The helper tries again after an hour. The compiler now gets 30 minutes (was 10) and other commands 2 (was 30 seconds).
- A rebuild that crashes no longer starts again every 15 seconds. It rests an hour.
- `lahe menubar rebuild` says when the restart failed, or when macOS did not say whether the icon was running. `lahe status` says "installed; macOS did not say whether it is running".
- A `lahe style add` that is only slow keeps its lock. After a killed add, the next one works at once, not a minute later.
- A file refused past a page's 256-file limit and linked twice is counted once.

## Outcome

Done. `markdown_links`, `styles` and `menubar` are rebuilt as strict TypeScript: `sites/home-boundary`, `rendering/markdown-links`, `rendering/style-check`, `style-files`, `style-install`, `styles`, `menu-bar/build`, `app`, `rebuild-tick`, and a small `system/process-alive`. Each old path is a forwarder listed in the manifest.

## What I read

- Role file `builder.md`, `build-loop.md`, the principles index, and the leaves prove-it-works, test-behavior-not-implementation and sequence-verifiable-units.
- `CLAUDE.md`, the SV2 spec (the SV2b parts and sections 1, 4, 5, 6, 7, 9, 10, 11 and the orchestrator decisions), `SV1.md`, `docs/ongoing/code/README.md`, `server-sites.md`, `server-rendering.md`, `MENU_BAR.md`, parts of `STYLES.md`, `STATIC_SITE_FOLDER.md` and `CLI.md`, and the old sources.

Where a principle changed something:

- **Prove it works:** the old stamp was computed by the old code and pinned in a test; old and new modules were run side by side.
- **Test behavior:** slow, failed and unanswered commands are tested by the answer the runner gives, never by elapsed time.
- **Sequence:** one commit per module group, each with its own tests green.

## Departures from the spec

1. `home-boundary.ts` also exports `isWithin`, which `markdown-links.ts` uses. `build.ts` also exports `didNotFinish`, which `app.ts` uses, so one function decides it. Both show on the forwarders.
2. `LinkRegistry` keeps a read-only `mounts`. The spec says nothing reads it; `test/unit/mount_files.test.js` does.
3. **B110 says the decoded bytes are "byte for byte what it was". That is not so for four-byte characters.** The old walk went one UTF-16 unit at a time and turned each half of a pair into EF BF BD. The new one writes the character's own bytes, as B110 also says. Over 2,000 generated payloads the two differ in 835, every one holding such a character, and in no other. No style verdict differed.
4. `system/process-alive.ts` is new: the style lock and the build folder ask the same question.
5. A not-finished rebuild records `source_stamp: null`, and its `menubar.log` line still names the stamp, which B145 allows but does not say.
6. A failed restart writes two log lines: what launchd said, then "rebuilt from source x, not restarted".
7. When `rebuildNow` throws, `lahe menubar rebuild` prints "the rebuild failed: <message>" and the log's path. The spec gives the log line and exit code only.
8. `style-files.ts` passes `O_NOFOLLOW` without the old `|| 0`. On Windows it is undefined and the bitwise OR gives the same flags.

## Old tests

135 cases: 86 moved, 2 dropped, 47 stayed, as section 5 maps them. The two dropped are in `styles.test.js` (the id rule and the shared rules, both tested with the contract).

- `markdown_links.test.js` 7 moved, `mount_home_boundary.test.js` 1, `styles.test.js` 55, `menubar.test.js` 23.
- One case added after the spec, "an icon installed before the process type was written is still this folder's", moved to `menu-bar/app.test.ts` with them.
- `style_command.test.js`: three cases edited. The disk-full one mocks `fs.renameSync` in place of a test hook; two spell the lock path.
- `install_command.test.js`: **no `launchctl` list needed changing.** Its cases passed as written.
- Three new cases in `menubar_cli.test.js`, for the new sentences.

## Old against new

The old modules from the branch's base and the new ones, on the same input. No difference.

| What | Count |
| --- | --- |
| Link answers, every link in 449 Markdown files under `docs/` and `skills/`, each twice, with and without `follow` and `inMount` | 11,984 |
| Stylesheets, checked as text and as bytes, with the whole answer and reason | 20,583 (10,109 refused) |
| Style answers from the two installed fixture styles | 11 |
| Menu bar plists, and the source stamp | 6 and 1 |

## Commits (branch `ts/sv2b-links-styles-menubar`)

`af43bef3` links and the home boundary, `95dd252f` styles, `5738380a` menu bar, `0f9c2af3` folder docs, `c84bcce9` the menu bar doc's test list, then this record.

## What was not seen red

The four style test files and their modules were written in one step and first run after. The three new `menubar_cli.test.js` cases were written after the command code. The home boundary, links, build, app and tick tests failed on the missing module first.

## Proof

- `npm run gate:unit` on `0f9c2af3`, load 55 to 70: 4,289 tests, 4,281 pass, 1 fail, 5 skipped, 2 todo. `c84bcce9` and this record change only docs.
- The failure was `pandoc.test.ts`, "the helper's render and a command's give the same bytes": pandoc "did not finish in time". It failed again alone at load 68. Pandoc by itself took 15.9 s of wall time for that document (1.3 s of processor), over the 15 s a command waits. At load 56 the file passed, 18 of 18. This branch changes neither pandoc nor that test.
- `npm run lint` passes. `npx playwright test --list`: 973 tests in 152 files.
- Browser, Chromium, `--workers=2`, one spec at a time: `linked_docs_rail` 2, `stable_addresses_mappers` 4, `markdown_style_file` 2, `style_switcher` 29, `menubar_summary` 4. All 41 passed.
- `npm run check:menubar`: passed. Self-test 383 passed; app tests 4 passed, 1 skipped (it loads a real launchd job).
- `lahe.js serve` processes: 8 before (the owner's one, the rest from other worktrees' test runs), 1 after. None was from this worktree.

## Not verified

- No real launchd and no real `lahe install`. The real compiler ran only through `check:menubar`.
- No Linux or Windows run.
- Firefox and WebKit, and the full browser suite.
- Percent-decoding has no permanent test against the old bytes; the comparison above was a throwaway script.

## To delete at cleanup

- `.tsbuild/` in the worktree (gitignored).
- `/private/tmp/claude-501/s/850653195346/scratchpad/sv2b/`: listed only, since `/private/tmp` is left to the system.
- `test/unit/styles.test.js`: emptied to its header, every case moved or dropped.
- A browser run rewrote `docs/features/20260922.02_linked_docs_rail/linked_page_rail.png`. It is not staged.
