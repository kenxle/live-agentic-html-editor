---
read-when: Building F1, W1, T0, T1, T2 or T3 of the TypeScript migration, or approving the files they leave for deletion.
---

# F1, W1 and T1 to T3 spec: the finish, the wording, the tests and the scripts

"Tried" means that it ran on a copy outside the repository. "Read" means that it was only read. The copy was main at `26980093` with CLI-2 and B11d merged. CLI-3, CLI-6 and B12c did not exist yet, so a `package.json` with `"type": "commonjs"` stood in for them in `src/cli/` and `src/layer/`. Section 15 lists every run.

## 1. Decisions

1. **The root becomes `"type": "module"` in F1.** `bin/`, `test/`, `scripts/` and `skills/verify-lahe/bin/` each get a `package.json` with `{"type": "commonjs"}` first. None of the 500 JavaScript files under `test/` has to change its syntax. Each T slice turns its own folder over at its end. `bin/` keeps its file for good. *Tried: the unit suite has no new failure.*
2. **F1 is seven commits, and each one works** (section 3). The deletion is the last and is not the builder's.
3. **Two scripts do the paths and the names.** They stand whole in appendices A and B. The first changes 263 files, the second 207, each in 4 seconds. About 100 places are left for a person.
4. **Tests go straight to the new modules in F1, by script.** A test that read one old object gets the few modules it uses. No forwarder is kept for tests.
5. **A name that leaves the program stays.** Section 7 has the list. All else in the code that says "helper" becomes "server".
6. **W1 says "the Lahe program" to a person and "the Lahe server" to an agent.** 159 sentences, appendix C.
7. **A new small slice, T0, comes before T1 and T2:** the shared test helpers, and the test index, which today does not see one `.ts` test. After it, eight parts can be built side by side.
8. **`max-lines` goes on in F1** for `src/`, at 400. Ten files are over it (section 13).
9. **A running server and a running monitor go on through F1.** *Tried, with a comment, its wake, a reply and the change on the page.* Nobody has to do anything on the day.

## 2. What F1 takes from the slices before it

Run each from the root. Do not start F1 until all four print `yes`.

| Slice | What F1 uses | Command |
| --- | --- | --- |
| CLI-3 | `src/cli/watch/` holds the monitor and the Codex watcher | `test -f src/cli/watch/run-watch.ts && echo yes` |
| CLI-6 | `src/cli/main.ts`, 13 files `src/cli/commands/<name>.ts`; the old ones only hand on; one `src/cli/package.json` | `grep -q "src/cli/main.ts" bin/lahe.js && test -f src/cli/commands/status.ts && echo yes` |
| B11d | `src/layer/editing.js` only hands on | `test -f src/browser/review-layer/editing/open-edit.ts && echo yes` |
| B12c | One entry for the build, no registrations, `test/support/layer-tools.ts` | `test -f src/browser/review-layer/main.ts && ! grep -q "lahe-register" scripts/build-layer.js && echo yes` |

Then run `node f1-paths.mjs .` from appendix A with no `--write`. Its second line lists the old files that still hold code. **It must name only `src/shared/contracts.js` and `src/shared/manifest.js`.** Any other name is a slice that is not finished.

If B12c leaves the layer's file list in the manifest, move that list into `scripts/build-layer.js` in commit 3. That is what the trial did.

## 3. The order inside F1

| # | Commit | Works because | Check |
| --- | --- | --- | --- |
| 1 | `{"type": "commonjs"}` in `bin/`, `test/`, `scripts/`, `skills/verify-lahe/bin/` | It says what is already true | `gate:unit` |
| 2 | `f1-paths.mjs --write`, then the list of section 4 by hand | The forwarders are still there | `gate:unit` |
| 3 | The manifest is no longer read (section 6). The tests of the forwarders go to the deletion list and are emptied | Nothing else loads them | `gate:unit`, `check:layer` |
| 4 | `"type": "module"` in the root `package.json`; `playwright.config.js` as an ES module | Every CommonJS folder has said so in commit 1 | `gate:unit`, `npx playwright test --list`, `node bin/lahe.js --help` |
| 5 | `f1-names.mjs --write`, then the read-when headers | `tsc -b` sees every use | `gate:unit` |
| 6 | `max-lines` on, with the splits of section 13; the docs of section 12 | | `gate:unit` |
| 7 | **The orchestrator, after the owner's yes:** the deletion of section 10, and the lint rule "no `.js` under `src/`" | The builder has shown it on a copy | `npm run gate` |

Commits 1 to 6 are one pull request. Commit 7 can be its last commit or a pull request of its own. **The rule can only go on with the deletion,** because the old files are what it refuses.

### Why this way

| Way | For | Against |
| --- | --- | --- |
| **`commonjs` in the folders, the root now** (chosen) | Tried. Each T slice ends by itself. The end state of `src/`, `bin/` and the root is there after F1 | Four small files, three of them for a while |
| The root flag as the last commit of the last T slice | No file for `test/` and `scripts/` | `src/` needs its own file until then. Three slices built side by side then share one last commit. The two breaks below would show up last |
| `.cjs` | No small files | 518 renames (500 files under `test/`, 18 under `scripts/`), and all of them again to `.ts` |
| Turn every `require` into `import` in F1 | No small files | The work of T1 to T3, done twice, in one commit |

### What broke, and is not in the plan

- **`skills/verify-lahe/bin/lahe-verify` has no extension and uses `require`.** With the root a module, Node reads it as one: `ReferenceError: require is not defined`. The small file beside it mends that. *Tried, both ways.*
- **`bin/` must stay CommonJS.** An old Node has to be able to read `bin/lahe.js` far enough to say what to install. The path is also in the login item, the wrapper and the Stop hook, so `.cjs` is no way out. *Tried on Node 22.24 too: it prints what to install and ends with 1. Without the small file it ends with a stack trace.*
- **`playwright.config.js`** needs three lines: `import`, `export default`, and `fileURLToPath(new URL("./test/browser/support/no_stray_helpers.js", import.meta.url))` for `globalSetup`. *Tried: 1,266 tests in 161 files are listed, and 140 of 12 spec files pass, 1 is skipped.*
- **15 one-off scripts under `docs/features/`** use `require` and will not start any more. Those that load the source lose their files as well. They are history and stay as they are. Say so in one line of `docs/README.md`.

### Where `require()` of a TypeScript module does not work

*All tried on Node 24.24.*

| Case | What happens | Here |
| --- | --- | --- |
| A top-level `await` in it or below it | `ERR_REQUIRE_ASYNC_MODULE` | Lint bans it |
| A default export | You get `{ __esModule, default }`, not the value | Lint bans it |
| Writing to an export, in strict code | `TypeError: Cannot assign to read only property` | A copy is needed: `Object.assign({}, require(...))`. The script makes one |
| Writing to an export, in sloppy code | **Nothing happens, and nothing is said** | The script lists each write. After F1 there is none |
| `mock.method(module, "name")` | `TypeError: Cannot redefine property` | Hand the function in instead (section 8) |
| An old forwarder, once the root is a module | `ReferenceError: module is not defined` | Good: whatever still uses one fails at once |
| A CommonJS spec that Playwright loads, asking for a `.ts` file outside `src/` | `SyntaxError: Unexpected token 'export'` | `build.external` must name that folder (T0) |

## 4. The paths

Counts from `node f1-paths.mjs .` on the branch of the brief, which has no B11d, and from `git grep` for the last rows.

| How a file names another | Count | Who |
| --- | --- | --- |
| `require("...")` that needs one new file | 653 | script |
| `require("...")` that needs several | 277 | script: only the modules whose names are read |
| `require("...")` whose whole object is handed on | 30 | script: all modules |
| of these, `require(path.join(ROOT, "src", ...))` and the scripts' own `load("src/...")` | 20 | script |
| `path.join(..., "src", ...)` for a file's text | 2 | script |
| `import ... from` the bridge `contract/protocol.ts` | 4 | script: each name from its own module |
| A path in a doc, one new file | 30 | script |
| A path in a doc, several new files or none | 67 | person: name the one module the sentence is about |
| A string in a test or a script | 155 | person; 38 go with the forwarder tests, 78 are commands, which CLI-6 settles |
| A comment that names an old path | 81 lines | person, in T1 to T3: the file is rewritten there |
| `require.resolve` of an old path; `new URL` of one; `import()` of one | 1, 0, 0 | the one is in `remount_contract`, which B12c moves |
| `--require` in `NODE_OPTIONS` or in arguments | 9 places, 3 files in `test/helpers/` | T0. A `.ts` preload works. *Tried* |
| A started program by its path | `bin/lahe.js` and `src/server/direct-start.ts` only | nothing to do |
| `tsconfig*.json`, `eslint.config.mjs`, `.github/`, `skills/lahe/`, the installer | 0 | nothing to do |
| `macos/` | 3 comments | `LaheMenuBar.swift` 171 and 499, `README.md` 76. The first two change the app's source stamp: see section 11 |

**By hand, after the script.** Everything that the trial needed is here.

| Where | What |
| --- | --- |
| `test/unit/protect_vocabulary.test.js:27` | **`src/layer/protect.js` did more than hand on: it also loaded replay.** Four cases fail without it. Add `require("../../src/browser/review-layer/review/replay.ts");`. `harness_stub_vocabulary` 30 and `editing_run` 10 load it too and pass without |
| `test/unit/review_files.test.js:92` | A program in a string: `/src/server/store/reviews.ts` and `/src/server/store/event-log.ts` |
| `test/unit/library_link_navigation.test.js:134` | **This case checks nothing today.** It reads `src/layer/catalog/`, where only a forwarder is left. Point it at `src/browser/library-page/`. *Tried: it passes there* |
| `test/unit/free_writing_f1_fixes.test.js:58` | Reads through `src/layer/../browser`. It works without the folder. Write the real path |
| `test/unit/lint_imports.test.js:75, 76` | The two old files it expects go from the list |
| `test/unit/stable_addresses_docs.test.js:42` | The manifest goes from its list of docs |
| `test/unit/choice_kernel.test.js:24`, `launch_by_kind.test.js:135` | They ask `failures` for `CHOICE_REFUSED`, `FAILURES` and `lookup`, which no module has, so each is `undefined` today. Read what the case means to check, and use `CODES` |
| `test/browser/support/protect_page.js:69`, `harness_stub_vocabulary` 111 | A sentence. New path |
| `test/unit/catalog_auth.test.js:528`, `source-stamp.test.ts` 50 to 61, `lint_imports` 27 to 42, `helper_freshness` 96, `helper_not_replaced` 50 | **Leave them.** They are made-up paths in a test's own folder |
| `test/browser/support/export_stub.js` | Nothing loads it. On the deletion list |
| `scripts/measure_draft_write_cost.js`, `measure_idle_requests.js`, `measure_moved_lookup.js` | The script rewrites them. They take an older tree as an argument, and can then no longer measure one from before F1 |

## 5. The forwarders

`rl/` is `browser/review-layer/`. The last column counts the files that load each one: source, unit tests, browser tests, scripts and helpers. The forwarders' own tests are not counted.

| Old, under `src/` | New | Used by |
| --- | --- | --- |
| `cli/ask_helper.js` | `cli/server/`: ask-server, find-server | 1 / 2 / 0 / 1 |
| `layer/anchor.js` | `rl/anchoring/`: anchor, mint-reference, describe, element-readers, page-tree, reading-session, reference | 0 / 3 / 0 / 0 |
| `layer/blocks.js` | `rl/anchoring/`: blocks, block-build | 0 / 0 / 0 / 0 |
| `layer/catalog/view_model.js` | `browser/library-page/`: view-model, state, clicks, answers, library, wording | 0 / 4 / 1 / 0 |
| `layer/comments.js` | `rl/review/`: comments, comment-target, selection-pill, pill-offer | 1 / 1 / 0 / 0 |
| `layer/conflict_toast.js` | `rl/rail/`: conflict-toast | 1 / 0 / 0 / 0 |
| `layer/editing.js` | `rl/editing/`: editing | 1 / 2 / 0 / 0 |
| `layer/export.js` | `rl/review/`: export | 1 / 1 / 2 / 0 |
| `layer/highlight.js` | `rl/protection/`: highlight, highlight-names, surface-names, whole-paint, passing-marks, typing-fence, ../rail/send-button, ../rail/locked-controls | 1 / 0 / 2 / 0 |
| `layer/inject.js` | `rl/boot/`: inject | 1 / 0 / 0 / 0 |
| `layer/listeners.js` | `rl/`: listeners | 1 / 0 / 0 / 0 |
| `layer/overlay.js` | `rl/rail/`: rail, rail-names, status-words, card-words, run-summary, choice-answer, time-words, card-place, turn, head-words, icons, end-review-words, rail-width, toast-swipe, pane-search, send-button, locked-controls | 1 / 8 / 0 / 0 |
| `layer/pointing.js` | `rl/anchoring/`: pointing | 0 / 0 / 0 / 0 |
| `layer/protect.js` | `rl/protection/`: protect, page-guard, morph-frameworks, region-key | 1 / 2 / 0 / 0 |
| `layer/rail_parts.js` | nothing: an empty stub | 0 / 0 / 0 / 0 |
| `layer/reload_parts.js` | nothing: an empty stub | 0 / 0 / 0 / 0 |
| `layer/replay.js` | `rl/review/`: replay, replay-context, settling, mutation-gate, record-compare, split-region, conflicts, conflict-answer, apply-record, page-check | 2 / 10 / 4 / 0 |
| `layer/selection.js` | `rl/anchoring/`: selection | 0 / 0 / 0 / 0 |
| `layer/store.js` | `rl/storage/`: store | 1 / 20 / 0 / 2 |
| `layer/style_switch.js` | `rl/rail/`: style-switch, style-panel, style-request | 1 / 0 / 0 / 0 |
| `layer/sync.js` | `rl/review/sync/`: sync, attention, requests, item-events, refusals, claim-answer, connection-words, post-plan, poster, connection-judge, connection, storage-status, reply-poll, held-records, window-hold, page-leaving, ../reload/tab-memory, ../reload/block-scan, ../reload/changed-blocks, ../reload/reading-place, ../reload/steady-page, ../reload/rail-marker, ../reload/page-version, ../reload/page-reloader, ../reload/owed-scan | 1 / 17 / 2 / 2 |
| `layer/sync_parts.js` | nothing: an empty stub | 0 / 0 / 0 / 0 |
| `layer/tab_active.js` | `rl/rail/tabs/`: active | 1 / 0 / 0 / 0 |
| `layer/tab_done.js` | `rl/rail/tabs/`: done | 1 / 4 / 0 / 0 |
| `layer/tab_edits.js` | `rl/rail/tabs/`: edits | 1 / 0 / 0 / 0 |
| `layer/zoom.js` | `rl/rail/`: zoom, zoom-rules | 1 / 1 / 0 / 0 |
| `service/addresses.js` | `server/sites/`: addresses | 0 / 0 / 0 / 0 |
| `service/agent_sessions.js` | `server/sessions/`: agent-sessions, session-names, monitor-files, liveness, command-block | 2 / 49 / 7 / 3 |
| `service/auth.js` | `server/http/`: auth, catalog-check, site-check, proof | 0 / 2 / 1 / 1 |
| `service/catalog_actions.js` | `server/library/`: actions | 0 / 5 / 0 / 0 |
| `service/catalog_launch.js` | `server/library/`: launch, launch-handoff | 0 / 2 / 0 / 0 |
| `service/catalog_page.js` | `server/library/`: page | 0 / 2 / 0 / 0 |
| `service/catalog_reader.js` | `server/library/`: reader | 0 / 14 / 0 / 1 |
| `service/catalog_requests.js` | `server/library/`: requests, attach | 0 / 17 / 0 / 1 |
| `service/catalog_sites.js` | `server/library/`: sites, site-plan | 0 / 2 / 0 / 0 |
| `service/catalog_store.js` | `server/library/`: store | 0 / 4 / 0 / 0 |
| `service/handled_check.js` | `server/store/`: handled-check, page-verdict, page-reading | 0 / 5 / 1 / 0 |
| `service/heal.js` | `server/sites/`: heal | 0 / 0 / 0 / 0 |
| `service/index.js` | `server/`: main | 1 / 38 / 8 / 4 |
| `service/log.js` | `server/store/`: helper-log, event-log | 0 / 56 / 0 / 3 |
| `service/login_item.js` | `server/system/`: login-item, service-manager, install-record, stop-hold, admin-steps, quiet-moment | 1 / 8 / 1 / 1 |
| `service/markdown.js` | `server/rendering/`: markdown, markdown-source, frontmatter, entities, doc-style, artifact | 0 / 12 / 5 / 0 |
| `service/markdown_links.js` | `server/sites/`: home-boundary, server/rendering/markdown-links | 0 / 4 / 0 / 0 |
| `service/menubar.js` | `server/menu-bar/`: build, app, rebuild-tick | 1 / 2 / 0 / 1 |
| `service/name_server.js` | `server/sites/`: name-server | 0 / 0 / 0 / 0 |
| `service/page_routes.js` | `server/sites/`: site-registry, page-paths, recorded-files, gone-worktree, moved-page, old-origins, page-files, file-review, page-records, named-files, page-render, site-render, served-tag, page-answers, page-routes, lahe-pages | 0 / 16 / 0 / 0 |
| `service/pandoc.js` | `server/rendering/`: pandoc-install, pandoc-process, pandoc | 0 / 2 / 1 / 0 |
| `service/projection.js` | `server/store/`: projection, projector, review-projection, review-fold | 0 / 20 / 0 / 4 |
| `service/real_paths.js` | `server/store/`: real-paths | 0 / 0 / 0 / 0 |
| `service/rebuild.js` | `server/sites/`: rebuild | 0 / 2 / 0 / 0 |
| `service/replies.js` | `server/store/`: replies, reply-files | 0 / 0 / 0 / 0 |
| `service/request_door.js` | `server/http/`: request-door | 0 / 0 / 0 / 0 |
| `service/review_files.js` | `server/store/`: review-files | 0 / 6 / 0 / 0 |
| `service/review_owners.js` | `server/store/`: review-owners | 1 / 0 / 0 / 0 |
| `service/review_writer.js` | `server/store/`: review-writer | 0 / 1 / 0 / 1 |
| `service/reviews.js` | `server/store/`: reviews, window-table | 1 / 39 / 0 / 1 |
| `service/routes.js` | `server/http/`: routes, route-match | 0 / 13 / 0 / 1 |
| `service/self_stop.js` | `server/system/`: state-id, self-stop | 0 / 2 / 0 / 0 |
| `service/site_index.js` | `server/sites/`: site-index | 0 / 1 / 0 / 0 |
| `service/sites.js` | `server/sites/`: sites, site-entry, site-names, registry-files, worktree, cli-secret | 0 / 20 / 0 / 1 |
| `service/source_stamp.js` | `server/system/`: source-stamp | 1 / 1 / 0 / 0 |
| `service/state_dir.js` | `server/store/`: state-dir | 5 / 58 / 3 / 5 |
| `service/static_servers.js` | `server/sites/`: static-servers, folder-pages | 0 / 9 / 0 / 1 |
| `service/styles.js` | `server/rendering/`: style-check, style-files, style-install, styles | 1 / 2 / 1 / 0 |
| `service/summary.js` | `server/menu-bar/`: summary, cutoff, sections | 0 / 2 / 0 / 0 |
| `service/tab_icon.js` | `server/rendering/`: tab-icon | 0 / 0 / 0 / 0 |
| `service/wake_feed.js` | `server/sessions/`: wake-feed | 0 / 0 / 0 / 0 |
| `service/watchers.js` | `server/sessions/`: watchers | 0 / 1 / 0 / 0 |
| `shared/elapsed.js` | `domain/`: elapsed | 0 / 1 / 0 / 0 |
| `shared/epoch.js` | `rl/editing/`: write-epoch | 0 / 4 / 0 / 0 |
| `shared/failures.js` | `contract/`: failures | 1 / 8 / 0 / 0 |
| `shared/gestures.js` | `domain/`: gestures | 1 / 3 / 1 / 0 |
| `shared/lifecycle.js` | `domain/`: lifecycle | 1 / 2 / 0 / 0 |
| `shared/markers.js` | `contract/`: markers | 1 / 2 / 1 / 0 |
| `shared/merge.js` | `rl/storage/`: merge | 0 / 1 / 0 / 0 |
| `shared/normalize.js` | `domain/`: text, html-syntax, formatting, clean-markup, embedded-value, block-text, comparison, run-blocks, run-match | 0 / 0 / 3 / 1 |
| `shared/protocol.js` | `contract/`: protocol | 9 / 106 / 36 / 10 |
| `shared/record.js` | `contract/`: record, field-class, run-limits, choice, item-check, domain/mint, domain/page-identity, domain/stamp-source, domain/item-revisions, domain/item-status, domain/tool-round, domain/thread, domain/page-check, domain/reply-unread, domain/accepted-page-texts, domain/subject, domain/change-text, domain/revert, domain/run-record, domain/run-check, domain/proofread, domain/choice-state | 1 / 69 / 10 / 4 |
| `shared/record_fixtures.js` | `test/support/data/`: record-fixtures | 0 / 17 / 11 / 0 |
| `shared/regions.js` | `rl/anchoring/`: regions | 0 / 0 / 0 / 0 |
| `shared/review_format.js` | `domain/`: review-json, review-text, review-bounds, review-pages | 0 / 14 / 2 / 2 |
| `shared/script_line.js` | `server/sites/`: script-line | 0 / 3 / 1 / 0 |
| `shared/style_rules.js` | `contract/`: style-rules | 0 / 1 / 0 / 0 |
| `shared/uniqueness.js` | `rl/anchoring/`: uniqueness | 0 / 0 / 0 / 0 |

**A forwarder that adds something**

| Forwarder | What it adds | After F1 |
| --- | --- | --- |
| `layer/protect.js` | It loads replay, which listens for a released edit. Without a listener `release` throws, on purpose | The page's entry loads both. A unit test that calls `release` imports replay itself |
| `service/summary.js` | `SUMMARY_FILE` of `cutoff.ts` and `LIST_MAX` of `sections.ts` beside `summary.ts` | A test imports them where they are |
| `service/catalog_sites.js` | `PAGE_EXTENSIONS` of `site-plan.ts`, and nothing else of that file | The same |
| `cli/commands/reply.js`, `hook.js` | The names `run` for `runReply` and `runHook` | `commands/reply.ts` and `hook.ts` of CLI-6 have `run` |
| `cli/commands/install.js` | `uninstall.run`, and streams made from the options | `commands/install.ts` and `uninstall.ts` of CLI-6 |
| `cli/commands/add.js` | `startHelper` over `ensureServer`, for the tests | Its tests call `ensureServer` |
| All that use `Object.assign({}, ...)` | **An object that may be written to.** Only two tests still write: `record_bridge` 64 and `server_forwarders_sv6c`. Both test the forwarder and go. `library_command.test.js` 302 writes to a command: section 8 | |
| `src/contract/protocol.ts` | A TypeScript file that only hands on 17 modules. Three files in `server/menu-bar/` and one test use it | The script gives each its module. The file goes on the deletion list |
| `src/contract/record.ts` | It hands on `REPLY_STATUS` and `REPLY_STATUSES` of `replies.ts` | The old readers are gone. Take the line out in commit 3 |

Re-exports that stay, because they are a module's own door: `server/main.ts`, `store/reviews.ts`, `menu-bar/summary.ts`, `rail/style-switch.ts`, `review/conflicts.ts`.

## 6. The manifest

`git grep -l "manifest"` over `src/`, `test/` and `scripts/` gives these readers.

| Reader | What it protects today | What protects that afterwards |
| --- | --- | --- |
| `scripts/lint.js`, check 3: every file under `src/` is listed once | No file without an owner; no file that nobody meant to add | The folder is the owner. A `.ts` file belongs to a project (`tsc -b`), has a read-when header (`lahe/no-comments`) and a kebab-case name (check 4). **New check 3: under `src/` only `.ts` files, `tsconfig.json` and `lahe_render.lua`.** It catches what the old one did: a stray file of any kind |
| The same, "in the manifest, not on disk" | A moved file | `tsc -b`: an import of nothing is an error |
| `scripts/build-layer.js`: the load order | An old file reads its needs off `window.LAHE` | Nothing to protect. B12c: imports give the order |
| The same, "two modules export one name" | A merged object loses a name | Nothing is merged any more |
| `BUNDLE_OUTPUT`, `LIBRARY_OUTPUT`, `GLOBAL_NAMESPACE` | One spelling | Three constants in `scripts/build-layer.js`, which hands them out |
| `test/browser/support/bundles.js` | The same two names | Reads them from `build-layer.js` |
| `scripts/import-layers.mts`, by the look of each file | The order of the migration, and import cycles | Nothing is left to convert. **Keep the cycle check** as a lint check of about 25 lines: nothing else reports a cycle, and there is none now. *Counted: 0 cycles of value imports in the `.ts` files* |
| `docs/diagrams/module_map.md`, `docs/ongoing/ARCHITECTURE.md` | The table of what holds what | The map's folder table (section 12). `target_layout.md` stays as history |
| `scripts/test_index.js` | It does not read the manifest, but its text says that lint checks it | New words |
| `export_text` 196, `write_command` 267, `lint_lua` 46, `manifest_library_files`, `build_layer` 136 and 149, `stable_addresses_docs` 42 | Entries of the manifest | The first four cases are dropped. `build_layer` 136 stays. 149 becomes: the Library's file is built from `main.ts` |
| `lint_imports.js`, check 5: no package in an old `.js` | Lahe runs with nothing installed | Only `bin/*.js` is left for it. ESLint has the rest |

## 7. "helper" in the code

**The rule.** A name that a person reads only in the source becomes "server". A name stays when its text leaves the program: on the wire, in a file on a disk, in what a command prints, or in what the operating system stores.

| Today | New | Where |
| --- | --- | --- |
| `contract/helper-address.ts` | `server-address.ts` | file |
| `server/store/helper-log.ts` | `server-log.ts` | file. What it writes is still `helper.log` |
| `browser/library-page/helper-client.ts` | `server-client.ts` | file |
| `DEFAULT_HELPER_ORIGIN` | `DEFAULT_SERVER_ORIGIN` | `server-address.ts` |
| `HelperClient`, `createHelperClient` | `ServerClient`, `createServerClient` | `server-client.ts` |
| `HelperLog`, `HelperLogOptions`, `WriteHelperLine`, `createHelperLog` | `ServerLog`, `ServerLogOptions`, `WriteServerLine`, `createServerLog` | `server-log.ts` |
| `HelperProgram`, `helperArgs` | `ServerProgram`, `serverArgs` | `login-item.ts` |
| `helperContractVerdict` | `serverContractVerdict` | `service-contract.ts` |
| `helperPredatesSource`, `helperStartedMs` | `serverPredatesSource`, `serverStartedMs` | `source-stamp.ts` |
| `helperLogPath`, the member `helperLog`, `onHelperLog` | `serverLogPath`, `serverLog`, `onServerLog` | `state-dir.ts`, `event-log.ts` and callers |
| `currentHelperOrigin` | `currentServerOrigin` | `served-tag.ts` |
| `stampServedByHelper` | `stampServedByServer` | `review-changes.ts` |
| `LIMIT_SEPARATE_STORAGE_NO_HELPER`, `HELPER_RESTART_MESSAGE` | `..._NO_SERVER`, `SERVER_RESTART_MESSAGE` | `status-words.ts` |
| `FLUSH.HELPER_DEBOUNCE_MS` | `FLUSH.SERVER_DEBOUNCE_MS` | `flush.ts` |
| `helperOrigin`, `helperGranted`, `helperSilent`, `helperNote`, `HelperOnly` | the same with `server` | members and locals |
| the local `helper` in `add-page.ts` | `running` | `server` is taken there |

*Tried with the script: 211 names in `src/`, about 300 in the tests, `tsc -b` clean, the unit suite with no new failure.* Two things in `src/` had no exported name: the 27 read-when headers with "helper" (by hand: `node f1-names.mjs` does not touch comments), and log texts, which are W1's.

**What must not change**

| Name | Why |
| --- | --- |
| `data-lahe-helper`, `SCRIPT_ATTR.HELPER`, the option `helper` of `scriptTag` and of `LAHE.layer.boot` | The line stands in people's own HTML files. The option is public (B12, section 4), and 25 tests use it |
| `HELPER_UNREACHABLE`, `HELPER_CONTRACT_OLDER` | Codes. A page from before asks a new server, and chips are kept in the browser |
| `helper_code` | A field of a kept chip |
| `helper_up`, `helper_down` | The drain's `liveness`; `CONTRACTS.md` |
| `helper_started` | `lahe library --json` |
| `helper.log` | A file on the disk; the docs send people to it |
| `lahe-helper` | The label of the login item on all three systems. `LaheMenuBar.swift` has it too |
| **"Lahe helper: serves review pages at stable addresses"** in `login-item.ts` 165 and 185 | **A login item counts as Lahe's own only when its text is the same to the letter** (`isInstalledText`, 347). With new words, an installed item on Linux or Windows would look like a stranger's: commands would not use it, and `lahe uninstall` would leave it. *Read* |
| `LAUNCHER_FOR = "helper"` | The field `for` of a stored Library request |
| `refusedBy: "helper"`, `via: "helper"` | Inner words with no gain; W1's builder may leave them |
| `LAHE_TEST_HELPER_CONTRACT_SKEW` and the names of test files | T1 and T2 rename what they rewrite. `helper` means a test's helper in `test/helpers/`: that folder keeps its name |

**The check of F1's row in the plan,** "`git grep -il helper -- src` is empty", cannot hold. It becomes: `node f1-names.mjs .` reports `source: 0`.

## 8. T0 to T3

### T0, first and alone. Sonnet

Everything that more than one part needs, so that no two parts touch one file.

1. **`scripts/test_index.js` reads `.ts` tests in all folders.** Today it reads `*.test.js` directly in `test/unit/` and nothing else, so 460 `.test.ts` files are not in the index. Give it `--names`: one line for each case, `file<TAB>title`, sorted.
2. **Two rules that only look at `.js` today:** `no_arbitrary_sleeps.test.js:93` collects `.js` files, so no sleep in a `.ts` test is found. Make it read both. `lint.js`'s ban on jsdom and `free_port.test.js` read both already.
3. **`test/helpers/` whole:** 32 files, 4,543 lines. **`test/support/skill.js`,** 19 lines. **The 11 files under `test/fixtures/` that Node loads, and two page stand-ins:** `app/data`, `app/pages`, `app/server`, `catalog_state`, `catalog_state_build`, `codex_queue_cli`, `free_writing/corpus`, `menubar/fake_helper`, `menubar/state`, `servers/protocol-service`, `servers/stub-service`; `test/unit/replay_live_page.js` and `zoom_fake_page.js`. Each folder gets `{"type": "module"}`. Where a `.ts` twin of a helper exists already (`fake-mac.ts`, the server stand-ins under `test/unit/*/support/`), one of the two goes.
4. **`playwright.config.js` becomes `playwright.config.ts`,** and `build.external` is `["**/src/**", "**/test/helpers/**", "**/test/support/**", "**/test/fixtures/**"]`. Without it a spec that is still JavaScript cannot load a `.ts` helper. *Tried, both ways, for `helpers` and `support`.* A config needs a default export: one ESLint block for this file alone.
5. **A `tsconfig.json` for `test/helpers/` and one for `test/browser/`** (DOM and Node types), with their rows in `strictness_gate.test.js`.
6. The callers are changed by a line: `"../helpers/poll.js"` to `"../helpers/poll.ts"`, and `"../helpers"` to `"../helpers/index.ts"`.

**The 13 scripts that a fixture page loads with a script tag stay `.js`:** `app/assets/` 2, `assets/` 9, `late-blocks.js`, `settling-render.js`. The browser reads the file as it is. Lint names them one by one.

### T1, the unit tests

Counted on the copy after F1: files, `wc -l`, and `test(` calls in the source (`grep -cE '\btest\('`). A call in a loop is one here and more when it runs.

| Part | Files | Lines | Calls | Model | Which |
| --- | --- | --- | --- | --- | --- |
| **T1a** commands, first half | 30 | 8,986 | 361 | Sonnet | `add_command` to `library_trusted_paths` in the alphabet |
| **T1b** commands, second half | 33 | 8,565 | 314 | Sonnet | `markdown_review` to `write_command` |
| **T1c** server and Library | 60 | 12,764 | 500 | Sonnet | |
| **T1d** page | 42 | 13,530 | 488 | Opus | They build their own page, storage and clock |
| **T1e** tools, gate, docs, skill | 29 | 4,774 | 176 | Sonnet | |

First take out the tests of a script, a doc or the skill (T1e, listed below). Of the rest, "commands" is what `grep -lE 'src/cli|bin/lahe' test/unit/*.test.js` names, "page" what names `src/browser`, and the server is what is left. The orchestrator makes the lists on the day and puts them into the briefs, because CLI-3, CLI-6 and B12c move more cases. **A file goes to the folder of what it tests** (`test/unit/cli/status/`, ...). So a part writes only new files and empties old ones, and two parts never meet.

**T1e is:** `browser_specs_load`, `build_layer`, `build_layer_one_copy`, `catalog_opens_script`, `compact_draft_history`, `free_port`, `harness_service`, `harness_stub_vocabulary`, `install_hook`, `linked_docs_mappers`, `lint_duplicates`, `lint_imports`, `lint_lua`, `markdown_linked_docs`, `menubar_app`, `menubar_fake_helper`, `no_arbitrary_sleeps`, `no_stray_helpers`, `node_floor`, `record_bridge`, `service_paths`, `session_fixes`, `sites_linked_docs`, `skill_drain_unread`, `skill_routes`, `spawned_helper_env`, `stable_addresses_docs`, `strictness_gate`, `target_mtime`.

**Empty now:** 47 files with no case (49 after B11d), from `git ls-files 'test/unit/*.test.js' | xargs grep -LE '\btest\('`. They are on the deletion list. T1 does not open them.

**Covered by a newer file already**

| Old file | Covered by | Proof |
| --- | --- | --- |
| `reverted_edit.test.js`, all 6 cases | `domain/page-check`, `tool-round`, `stamp-source` | *Tried:* six rules broken one at a time. Each time the old file fails and so do the new ones |
| `flow_fix_g2.test.js` 67 and 77 | `domain/run-record.test.ts` 135 and 146 | The same input and the same three comparisons. *Read.* The third case also asks the page check: carry that half |
| `viewport_reload.test.js`, 5 cases | `reading-place.test.ts` | `B9a.md` says so. *Read.* Break the marker's version and its reading once before dropping it |
| `sanity.test.js` | 7,000 others | |
| `record_bridge.test.js` 49 and 72 | Carry both: no two modules export one name; no NUL byte | |

`done_tab_replies` 907 has the title of a case in `tool-round.test.ts` but goes through the tab and the rail. **It is not covered.** The title alone proves nothing.

**Tests that need a new shape**

Found by a script over the syntax tree that looked for a replaced export, a changed global, a cleared `require.cache`, `mock.method` and a `require` inside a function.

| Kind | Files | New shape |
| --- | --- | --- |
| **An export of ours is replaced** | `library_command` 302: `sessionCommand.startHelper` | `openLibrary` takes the start as its last argument. The case calls it with its own |
| `console.error` or a method of an object that the test made | `helper_full_disk` 62, 206, 215; `server_stop` 125, 147, 167 | `t.mock.method` works. Keep |
| A function of `node:fs`, `node:http` or `node:child_process` is replaced | `beat_steps`, `helper_full_disk`, `helper_reads_only_the_tail`, `holder_tie`, `library_one_failed_read`, `menubar`, `menubar_summary`, `monitor_cost`, `page_load_reads`, `pages_stream_abort`, `pandoc_slow`, `review_follows_document`, `reviews_leave_the_watch`, `server_start_order`, `sites_mappers`, `style_command` | `import fs from "node:fs"` and `t.mock.method(fs, "readFileSync", ...)`. All of `src/` imports these three as a default, so the change reaches it: `git grep -E 'import \{[^}]*\} from "node:(fs\|http\|child_process)"' -- src` is empty. 59 `.ts` tests do it already. **Add that `git grep` to lint,** or one named import makes such a test pass for nothing |
| A global is replaced | `protect_reads`, `replay_pass` (`MutationObserver`, `queueMicrotask`), `replay_scheduler` (`requestAnimationFrame`), `quiet_tab_polling` (`setTimeout`), `library_timer_flag`, `beat_steps` (`setImmediate`), `window_after_sleep`, `review_follows_document` (the clock) | `t.mock.method(globalThis, ...)` where the global exists in Node; where it does not (`MutationObserver`, `requestAnimationFrame`), `Reflect.set` before the call and taken away in `t.after`. These cases load the module at the top and set the global later today too, so an `import` changes nothing |
| `require` inside a case, to load late | 34 files, 74 places | An `import` at the top. None depends on being late: no case clears `require.cache` |
| `node:vm` with the built file | `build_layer`, `build_layer_one_copy` | Keep the shape |

### T2, the browser tests

161 specs, 60,932 lines, 1,129 `test(` calls, 1,266 tests when Playwright lists them.

| Part | Specs | Lines | Calls | Model | Which |
| --- | --- | --- | --- | --- | --- |
| **T2a** walks, server, addresses, Library | 38 | 12,169 | 199 | Sonnet | `ac*`, `cp*`, `catalog_*`, `library_*`, `stable_addresses_*`, `markdown_*`, `harness_*` and their like, with `lahe_world`, `catalog_world`, `library_page` |
| **T2b** rail, tabs, styles, zoom | 31 | 15,005 | 237 | Sonnet | `rail_*`, `active_filter*`, `card_*`, `choice_*`, `style_switcher*`, `zoom_viewer`, `print`, with `style_fixtures`, `refusing_helper` |
| **T2c** editing and writing | 33 | 11,200 | 261 | Sonnet | `edit*`, `free_writing_*`, `undo_*`, `formatting_*`, `typing_*`, with `free_writing_page`, `fresh_review` |
| **T2d** anchors, replay, reload, comments, load | 59 | 23,079 | 448 | Opus | The rest, with `replay_run_page`, `protect_page`, `comment_page`, `scripted_agent` |

**First, in T0:** `support/bundles.js`, `with_layer.js` and `no_stray_helpers.js`, which more than one part loads.

**The new place is a folder for each part:** `test/browser/walks/`, `rail/`, `editing/`, `page/`, each with `{"type": "module"}`. A `.ts` spec beside the old ones, under `"commonjs"`, is refused by `tsc` (TS1295). *Tried: a `.spec.ts` in such a folder runs, with `import.meta`, a JavaScript helper, the source and the bundle.* Specs that `CLAUDE.md` and `PERFORMANCE.md` name (`large_review`) get their new path there in the same pull request.

A page's own code in `page.evaluate` sees `window.__lahe`. Its type is `PublicHandle` of B12c: one `declare global` in `test/browser/support/page-globals.d.ts`, made in T0. `namespace` is not needed for it.

### T3, the scripts. Sonnet

18 files, 5,689 lines, 1 part. It can run beside all of T1 and T2.

| Script | Note |
| --- | --- |
| `install-cli.js` | **Two traps.** An old Node must still reach its message, so the file stays `.js`: it checks the floor and only then loads `install-cli.ts`. And the marker "# lahe wrapper written by scripts/install-cli.js" stands in people's `~/.local/bin/lahe`: it is how the installer knows its own file. **It stays to the letter** |
| `install-skills.js` | Loaded by `install-cli`. Its marker names no path |
| `lint.js`, `lint_duplicates.js`, `lint_imports.js`, `lint_lua.js` | After T1 and T2 `node --check` has `bin/` and the 13 page scripts left. Duplicate names: the compiler does it for `.ts` |
| `build-layer.js` | Playwright's helpers and five tests load it: keep the names it hands out |
| `no_stray_helpers.js` | `package.json` and `no_stray_helpers.test.js` 158 name it: three lines in one commit |
| `measure_*.js` 5, `spike_login_item.js`, `compact_draft_history.js`, `scrub-log-fixtures.js` | One-off tools: 8 files. **Ask the owner first** (question 3) |
| `import-layers.mts` | Its job is over. Deletion list |

**The end of T.** The last part of each folder turns `test/package.json` or `scripts/package.json` to `"module"` in its last commit. The file may then be deleted or not: it says what the root says.

### How a builder proves that no case was lost

1. Before: `node scripts/test_index.js --names > before.txt`. After: the same into `after.txt`.
2. Compare by title, file names cut off: `diff <(cut -f2 before.txt | sort) <(cut -f2 after.txt | sort)`. **Each line that is gone stands in the record with its reason,** and each new one too.
3. Compare what ran: `node --test` prints "tests N". The number may change only by the lines of step 2.
4. For each file, one rule broken on purpose, once in the old test and once in the new. Both fail.

*Tried for F1 itself: 7,255 tests before, 51 dropped by name, 7 new ones of B11d, 7,211 after.*

## 9. W1, the wording. Sonnet, after F1

**The rule,** from the "Words we use" table of `docs/ongoing/BRAND.md`:

| Who reads it | Word |
| --- | --- |
| A person: the rail, the Library, `lahe install`, `uninstall` and `menubar`, the menu bar app, the README, `INSTALL.md`, `UPGRADING.md` | "the Lahe program" |
| An agent or a developer: every other command, errors, `helper.log`, the skill, `CLI.md`, `CONTRACTS.md`, `docs/ongoing/`, `docs/diagrams/` | "the Lahe server" |

Always with "Lahe" in front: the texts also speak of "the page's own server" and "your dev server". The label `helper    ` at the start of a printed line becomes `server    `, with the same width.

**Appendix C has the 159 sentences,** today and new, and in how many test files each is found. The builder changes a sentence and its tests in one commit. The commits: the rail and `failures.ts` (with `dist/`, by the orchestrator); the commands; the server's log; the docs; the skill.

**What an agent or a program compares**

| Text | Who compares | |
| --- | --- | --- |
| `session   <id>  (started for this agent)`, `agent session <id> taken over explicitly` with `handoff   <n>`, `"session_created":true`, each `lahe monitor --session` line | The Stop hook, `cli/hook/transcript.ts` 14 to 17 | None holds "helper". `; shared helper already running` stands between two of them, up to 600 characters are allowed there, and the new words are 5 longer. *Read* |
| The wake line, `lahe reply`'s answers, the drain's fields | The skill, agents | None holds "helper" |
| `"signed before the helper started"` | `proof.test.ts`, `auth.test.ts`, `summary_routes`. The menu bar app reads the code, not the words | Change it with the tests |
| `isInstalledText`: the login item's description | The installer | **Stays** (section 7) |
| The two tooltips "Starts the Lahe helper again." and "Stops the Lahe helper until you start it again." | The Mac app's self-test, line 1687 | "Lahe program". They change the app's source stamp: section 11 |
| Sentences that a page from before still shows | Nobody | Each page has its own copy until it is loaded again |

*Checked: no line in `src/` compares one of these sentences with another text* (`grep -rnE "(includes|startsWith|indexOf|test|match|===)\(?[^)]*helper" src`).

**Not decided here:** the sentences in B9 of `SV7-CLI-spec.md` ("Wording that changes, for the owner"), those in its A9, and the ones that the progress page holds for the owner. CLI-1, CLI-4 and CLI-5 each hold a commit with such words. W1 starts when they are answered, changes only the word "helper" in whatever stands there, and touches nothing else in them.

**The skill and the short docs**

| Where | Today | New |
| --- | --- | --- |
| `SKILL.md` 36 | Connection, helper or serving trouble | Connection, server or serving trouble |
| `review.md` 20, 33, 39 | restarts the helper; served by the Lahe helper; as long as the helper runs | the Lahe server, three times |
| `finish.md` 66, 67 | also stops the shared helper; The helper stays up if | the shared Lahe server; The Lahe server stays up if |
| `documents.md` 59 | The helper serves that stylesheet | The Lahe server serves that stylesheet |
| `feedback.md` 14 | when the helper could first have handed you the item | when the Lahe server could |
| `troubleshooting.md` 17, 20, 29 | blocks a helper restart; when no helper; A running helper writes | blocks a restart of the Lahe server; when no Lahe server; A running Lahe server writes |
| `library.md` 24, 44, 70 | It starts the helper; values the helper set; On a Mac the helper opens | the Lahe server, three times |
| `webapps.md` 41 | with the helper down | with the Lahe server down |
| `README.md` 60, 98, 171, 173 | the helper is away; only to the helper on your machine; The helper is not running, the helper is away, the helper comes back; the helper's own files | the Lahe program, each time |
| `AGENTS.md` 44 | the running helper finds it | the running Lahe server finds it |
| `UPGRADING.md` 19, 38, 41, 50, 66, 73 | A helper that is already running; so the helper starts; shows the helper; one helper serves; Keep the helper running; The helper now starts at login | the Lahe program, each time |

**The long docs** follow the rule word by word. Mentions in lines, from `grep -ciE "\bhelpers?\b"`: `CONTRACTS.md` 159, `SERVING_ARCHITECTURES.md` 52, `INSTALL.md` 44, `CLI.md` 39, `code/contract.md` 39, `system_overview.md` 28, and 45 more files with 23 or fewer. A table of 700 lines of the same change would help nobody, so it is not here. **Leave these:** `helper.log`, `lahe-helper.plist` and its two brothers, the names of section 7, "IP Helper service" (`INSTALL.md` 406, a part of Windows), and `BRAND.md` 107, which forbids the word. `BULLETIN.md` (60) and `docs/features/` are history.

`npm run install-skills` copies the skill to the hosts: the owner runs it after W1.

## 10. The deletions

An agent does not delete here. F1's builder leaves the old files where they are and as they are. **They cannot be used by accident:** they are written as CommonJS, and once the root is a module each one throws as it loads. *Tried.*

**The proof that nothing needs them.** On a copy outside the repository, move the files of the list aside and run `gate:unit`, the bundle check and `npx playwright test --list`. *Tried: it is how the numbers of section 15 were made.* The builder repeats it on the final commit.

**The one list for the owner.** One yes covers it. The orchestrator then deletes in one commit.

| What | Files | Command that lists them |
| --- | --- | --- |
| `src/shared/`, whole | 18 | `git ls-files src/shared` |
| `src/layer/`, whole | 26 | `git ls-files src/layer` |
| `src/service/`, whole | 42 | `git ls-files src/service` |
| The old command files | 16 | `git ls-files src/cli \| grep '\.js$'` |
| `src/contract/protocol.ts` | 1 | |
| `src/domain/target-slug.ts` and its test, emptied in SV2a | 2 | |
| The small `package.json` files under `src/`. The root says the same after commit 4. *Tried without four of them* | 14 today; CLI-6 may have taken 10 and brings one | `git ls-files src \| grep 'package.json$'` |
| The tests of the forwarders: 14 `server_forwarders_*`, `c5_bridges`, `layer_leaves_bridge`, `manifest_library_files` | 17 | `git ls-files test/unit \| grep -E 'server_forwarders_\|_bridges?\.\|manifest_library'` without `record_bridge` |
| Old unit tests with no case left | 49 | `git ls-files 'test/unit/*.test.js' \| xargs grep -LE '\btest\('` |
| `test/browser/support/export_stub.js`; `test/fixtures/build_layer/` once B12c is in | 1 and 3 | |
| `scripts/import-layers.mts` | 1 | |

`page_version.test.js` and `viewport_reload.test.js` were named in B9a and B9c: the first is among the empty ones, the second goes when T1 has proved it (section 8).

**A second list, at checkpoint 5:** the old `.js` tests and helpers that T0 to T3 emptied, the `package.json` files of `test/` and `scripts/`, and the one-off scripts, if the owner says so.

After the deletion `src/shared/`, `src/layer/` and `src/service/` are gone from git. An empty folder can stay behind on a person's disk; it does no harm.

## 11. For the person who uses it every day

**What names a path in the checkout:** the login item, `~/.local/bin/lahe`, the Stop hook and the menu bar app's rebuild all name `bin/lahe.js`, and nothing else. It does not move. *Read in `clone.ts`, `rebuild-tick.ts`, `install-cli.js`, `install-skills.js`.*

**What a running server reads from the checkout after its start**

| File | When | After F1 |
| --- | --- | --- |
| `dist/lahe-layer.js`, `dist/lahe-library.js` | Each time a page asks | Same place. An old server gives a new page script, as after every pull |
| `vendor/`: the style, fonts, mermaid | The style once, the rest each time | Same place |
| `src/server/rendering/lahe_render.lua` | Each Markdown page drawn with pandoc | Same place. **It must not move** |
| `package.json` | Once, at the start | |
| `macos/menubar/` | Each beat, a look at size and time | See below |

**There is no lazy import:** no `import()`, `require` or `createRequire` in any `.ts` file of `src/`. The old command files load late, but a command is short. The long ones are the monitor and the Codex watcher. The old monitor loads all it needs at its start, but for `codex_monitor.js` with `--codex`. *Read. CLI-3 changes these files, so look again:* `git grep -nE "\bimport\(|createRequire" -- src`. The commands of `main.ts` load with `import()`, once, at the start.

**Tried, with real processes.** A server and a monitor were started from the tree before F1. Then `git checkout` put F1's files under them, with the old ones gone.

| Step | Result |
| --- | --- |
| Health, the page, its style, a font, mermaid, the page script, the Library's script | 200 before and after |
| The Markdown file changed after the checkout | The old server drew it again |
| `lahe status --session` through the old path | 0 |
| In Chromium: a note on the page and Send | The drain had it. **The monitor from before woke and printed the wake line** |
| `lahe reply`, and the change in the file | The page showed it, and the card was done |
| The next `lahe review` | Replaced the server: "restarted: the helper was older than the code in this clone" |

**What the person sees.** The next `lahe review`, `session` or `library` after the pull replaces the server, once, at a quiet moment. That happens after every pull that touches `src/`. Pages connect again by themselves.

**What the person has to do:** nothing on the day. Three things to know:

- **For about a second, while git writes the files,** a `lahe` command can fail. `bin/package.json` comes in commit 1 and the root flag in commit 4, so a checkout stopped between them still works. Run the command again.
- **The menu bar icon** is built again when `macos/menubar/` changes. F1's two comments and W1's two tooltips do that. Put all four in W1, so that it happens once.
- **A worktree or a second clone from before F1** works as it did. A branch started before F1 meets renamed files at its next merge: merge open branches first.

*Not run: a real login item, launchd, the Mac app, the Stop hook in a real agent.* At checkpoint 4, on the Mac: pull, open a page that was open, comment, and look at the icon.

## 12. The docs

| Doc | What it must say after F1 |
| --- | --- |
| `CLAUDE.md` | "Directory layout": the six folders of `target_layout.md` with one line each; `test/` with its new folders. The paragraph on lint: no manifest, no forwarders; "under `src/` only TypeScript". The top: the code no longer "predates" the architecture. "Zero runtime dependencies" and "Node version": why `bin/` is CommonJS. The gate table does not change |
| `docs/ongoing/ARCHITECTURE.md` | "Which file owns what" goes: a link to the module map, and one sentence (a folder is a project, and the compiler holds its borders). Its sources lose the manifest; `state_dir.js` gets its new path |
| `docs/CONTRACTS.md` | "How a shared module loads" (lines 20 to 70) and "The ownership map" (71 to 90) go. In their place three sentences: contract and domain are ES modules; both sides import them; esbuild builds the page's file from one entry. Section heads name the module of each shape instead of `record.js` and `protocol.js` |
| `docs/diagrams/module_map.md` | No "In progress". The table's last column becomes "holds". No forwarders |
| `docs/diagrams/README.md`, the row of the map | It still tells of four folders |
| `docs/ongoing/code/README.md` | "ES modules while the root is CommonJS", "Moving a file" and "Moving a browser file" go. New, short: the root is a module; `bin/` is not, and why; the build has one entry. "Tests in TypeScript" says where a test goes. `max-lines` is on. "Export a const, never a let" stays, with its real reason: a reader of a copy would not see the change |
| `docs/ongoing/code/test-support.md`, `contract.md` 416, `domain.md` 19 and 74, `cli.md`, `server-menu-bar.md` 10, the five `browser-review-layer*.md` | Each names an old path or a bridge once or twice |
| `docs/ongoing/TESTING.md` | The lint row, the unit glob, the commands with `.ts`. T0 and T2 change it again |
| `CHOICE_BUTTONS`, `CODEX_WAKE`, `DOC_STYLE_BUILD`, `FREE_WRITING`, `LIBRARY`, `MENU_BAR`, `STYLES` | One module for each old path, from appendix A's output |
| `FINGERPRINTING_BUILD`, `DIAGRAMS_PLAN`, `LAHE_SKILL_REFACTOR_AUDIT` | Plans of the past. Leave the paths, and say "paths as of then" in one line |
| `eslint.config.mjs` | One message names `target_layout.md`: name the module map |

**One fact in two places,** and where it should live:

| Fact | Today in | Keep in |
| --- | --- | --- |
| Which folder may import which | `module_map.md`, `code/README.md`, `target_layout.md`, `eslint.config.mjs`, `strictness_gate.test.js` | `module_map.md` for people; the config and its test |
| What lint checks | `CLAUDE.md`, `TESTING.md`, `code/README.md`, the head of `lint.js`, `test_index.js` | `TESTING.md`; the others link |
| The gate table | `CLAUDE.md`, `TESTING.md` | `CLAUDE.md` |
| The rule on `dist/` | `CLAUDE.md`, `CONTRACTS.md`, `TESTING.md`, `code/README.md` | `CLAUDE.md` |
| Where a file went | `target_layout.md`, each folder doc's first lines | Neither, after F1: it is history, and git has it |

## 13. `max-lines`

`git ls-files 'src/*.ts' | xargs wc -l`, more than 400, with B11d:

| File | Lines | Do |
| --- | --- | --- |
| `domain/gestures.ts` | 638 | The table of hints and its words (85 to 190) to `gesture-hints.ts`, with `hintFor` and `hintLines`; the send key (193 to 262) to `send-key.ts` |
| `contract/failures.ts` | 618 | `CODES` is one table of 370 lines, and one is right. The names and types to `failure-codes.ts`; the table to `failure-table.ts` |
| `domain/review-json.ts` | 571 | The shapes (40 to 290) to `review-shape.ts` |
| `browser/library-page/main.ts` | 493 | Its own split; T has no need of it. *Not looked into* |
| `server/sites/addresses.ts` | 484 | The checks of one name to a file of its own. *Not looked into* |
| `rl/review/export.ts` | 457 | The question to the server (about 330 to 350) to `export-source.ts` |
| `rl/rail/card-list.ts` | 433 | `B6` said that the next change takes something out |
| `store/event-log.ts`, `rl/editing/open-edit.ts`, `library-page/library.ts` | 407, 407, 406 | One function each |

Everything else in `src/` is under 400. The splits are a commit of their own. Names and behavior stay, so the tests stay. **For tests the limit stays off:** 29 test files are longer, and a long list of cases is no fault. CLI-3, CLI-6 and B12c may add to the table: run the command again.

## 14. The checks

| Part | Check | Must be seen to fail |
| --- | --- | --- |
| F1, commit 1 | `gate:unit` | |
| 2 | `gate:unit`; `f1-paths.mjs .` finds no `require` any more | Point one test at a wrong module: the test fails |
| 3 | The two files of `dist/` before and after: the same but for the version and the banner's line about the manifest. *Tried: the only other difference was in the old `index.js`, which is gone by then* | |
| 3 | New lint check: only known kinds of file under `src/` | A stray `x.js`, `x.txt` and `package.json`, each in a unit test on a folder made for it |
| 3 | New lint check: no import cycle | Two small files that import each other |
| 4 | `node bin/lahe.js --help` with no `node_modules`; `lahe-verify --help`; `playwright test --list` says 1,266 or more | Take each small `package.json` away on a copy: `lahe-verify` and `bin/lahe.js` stop |
| 4 | A test: `bin/`, and until T is done `test/` and `scripts/`, say `commonjs`, and the root says `module` | Change one |
| 5 | `tsc -b`; `f1-names.mjs .` says `source: 0` | |
| 5 | A test that pins the names of section 7 that must not change, one by one, with the login item's description | Change each: `data-lahe-helper`, `helper.log`, `lahe-helper`, the codes, `helper_up`, `helper_started`, the description |
| 6 | `max-lines` in `strictness_gate.test.js`, with a fixture of 401 lines | The fixture |
| 7 | The deletion on a copy first; then `npm run gate` | One forwarder put back: lint refuses it |
| W1 | No sentence that is read holds "helper": a unit test over the strings of `src/` with the short list of section 7 | Put one back |
| W1 | `cli_dispatch`, `hook_stop`, the skill's tests | The Stop hook's case with a changed space |
| T0 | The index holds a `.ts` title; no sleep in a `.ts` test | A `.ts` test with a sleep: refused |
| T1 to T3 | The four steps at the end of section 8 | Step 4 |
| T3 | The installer knows a wrapper from before | Change the marker: it refuses to write |

**Checkpoint 4,** after F1 and its deletion, alone: `npm run gate`, then `gate:all`. The table of section 11, step by step, on the Mac. A fresh clone with no `npm install`: `node bin/lahe.js review <a page>`. One review of the diff, without the scripted renames: the reviewer runs the scripts and reads what is left (`git diff` against the scripts' output). Comments: `lahe/no-comments` holds.

**Checkpoint 5,** after T1 to T3: `gate:all`; the index by name against the one of checkpoint 4; no `.js` but `bin/` 2, `scripts/install-cli.js`, `dist/` 2, `vendor/` and the 13 page scripts; the owner uses it for a day.

**W1 needs no checkpoint of its own.** It goes in after checkpoint 4 and before T1a and T1b, which would otherwise carry the old sentences over.

**The order:** F1, checkpoint 4, W1 and T0 side by side (T0 touches no sentence), then T1a to T1e, T2a to T2d and T3. Four or five at a time.

## 15. What was run

Linux, 4 cores, Node 24.24.0, headless Chromium, as root.

| Run | Result |
| --- | --- |
| Lint and the unit suite on the starting commit | 7,255 tests, 7,208 passed, 36 skipped, **11 failed: this machine's own.** 9 need `.localhost` names from the system, 2 need a user that is not root |
| The path script, whole | 263 files; `tsc -b` clean |
| Commits 1 to 4 and 7, unit suite in two halves | 35 failed: the 11, and 24 that led to the rows of section 4 (17 of them from one preload whose path the script then missed, and now finds). After the repair, the nine files concerned: 79 of 79 |
| ESLint and `tsc -b` on that copy | clean |
| The name script on top, unit suite | 7,211 tests, 7,163 passed, 12 failed: the 11, and `layer_leaves_bridge`, which lists old names and goes |
| 12 browser specs after commits 1 to 4 and 7, Chromium | 140 passed, 1 skipped, 0 failed |
| A `.ts` spec, and an old spec with a `.ts` helper | runs; runs only with `build.external` |
| The server and monitor from before F1 | section 11 |
| Six broken rules for `reverted_edit` | each caught by both |
| `require()` of modules, seven cases | section 3 |
| `bin/lahe.js` on Node 22.24, with and without `bin/package.json` | the message; a stack trace |
| Four of the small `package.json` files under `src/` moved aside, root as a module | `tsc -b` clean, 431 tests of 5 files and `contract/` passed |
| CLI-6's kind of forwarder (`export * from`), one made by hand | the script follows it |

## Appendix A: `f1-paths.mjs`

Keep it outside the repository. Run it without `--write` first. After `--write` a second run finds nothing more to change in code.

```js
// node f1-paths.mjs <clone> [--write]
// Points every name of an old path under src/ at its new file.
// Without --write it changes nothing and prints what it would do and what it cannot.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(process.argv[2] ?? ".");
const WRITE = process.argv.includes("--write");
const ts = createRequire(path.join(ROOT, "package.json"))("typescript");
const OLD = /^src\/(?:shared|layer|service)\/.*\.js$|^src\/cli\/(?:[^/]+|commands\/[^/]+)\.js$/;

const rel = (file) => path.relative(ROOT, file).split(path.sep).join("/");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const tracked = execFileSync("git", ["-C", ROOT, "ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".js") ? ts.ScriptKind.JS : ts.ScriptKind.TS);
const each = (node, see) => { see(node); node.forEachChild((child) => each(child, see)); };

// A module that only hands others on (`export * from`) is a bridge: it stands for what it hands on.
function through(file) {
  const tree = parse(file, read(file));
  const all = tree.statements.length > 0 && tree.statements.every((s) => ts.isExportDeclaration(s) && !s.exportClause && s.moduleSpecifier);
  if (!all) return [file];
  return tree.statements.flatMap((s) => through(rel(path.resolve(ROOT, path.dirname(file), s.moduleSpecifier.text))));
}

// Old path -> the new files it hands on. An old file that still has code of its own is left out.
const map = new Map();
const alsoLoads = new Map();
const notForwarders = [];
for (const file of tracked.filter((f) => OLD.test(f))) {
  const tree = parse(file, read(file));
  const targets = [];
  let own = 0;
  each(tree, (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(tree) === "require" && ts.isStringLiteral(node.arguments[0])) {
      targets.push(rel(path.resolve(ROOT, path.dirname(file), node.arguments[0].text)));
    }
    if (ts.isExpressionStatement(node) && /^require\(/.test(node.expression.getText(tree))) alsoLoads.set(file, node.expression.arguments[0].text);
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) targets.push(rel(path.resolve(ROOT, path.dirname(file), node.moduleSpecifier.text)));
    if (ts.isFunctionLike(node) || ts.isVariableStatement(node)) own += 1;
    if (ts.isPropertyAssignment(node) && !(ts.isPropertyAccessExpression(node.initializer) && node.initializer.name.text === node.name.getText(tree))) own += 1;
  });
  if (own > 0 || targets.some((t) => !/\.(?:ts)$/.test(t) && !OLD.test(t))) { notForwarders.push(file); continue; }
  map.set(file, [...new Set(targets.filter((t) => t.endsWith(".ts")).flatMap(through))]);
}
const BRIDGES = tracked.filter((f) => /^src\/.*\.ts$/.test(f) && through(f)[0] !== f);
for (const file of BRIDGES) map.set(file, through(file));

const exportsOf = new Map();
async function names(file) {
  if (!exportsOf.has(file)) exportsOf.set(file, new Set(Object.keys(await import(pathToFileURL(path.join(ROOT, file)).href))));
  return exportsOf.get(file);
}

const counts = {};
const count = (kind) => { counts[kind] = (counts[kind] ?? 0) + 1; };
const byHand = [];
const say = (file, tree, node, why) => byHand.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}  ${why}`);

function oldOf(from, spec) {
  if (!/^\.\.?\//.test(spec)) return null;
  const base = path.resolve(ROOT, path.dirname(from), spec);
  return [base, base + ".js", path.join(base, "index.js")].map(rel).find((f) => map.has(f)) ?? null;
}
const relative = (from, to) => { const r = path.posix.relative(path.posix.dirname(from), to); return r.startsWith(".") ? r : "./" + r; };

// How a file uses the module it loaded: the names read, whether one is written, whether the whole object is handed on.
function usesOf(tree, call) {
  const holder = call.parent;
  if (ts.isPropertyAccessExpression(holder) && holder.expression === call) return { read: [holder.name.text], write: [], whole: false };
  if (!ts.isVariableDeclaration(holder)) return { read: [], write: [], whole: true };
  if (ts.isObjectBindingPattern(holder.name)) {
    return { read: holder.name.elements.map((e) => (e.propertyName ?? e.name).getText(tree)), write: [], whole: false };
  }
  const name = holder.name.text;
  const read = new Set();
  const write = new Set();
  let whole = false;
  each(tree, (node) => {
    if (!ts.isIdentifier(node) || node.text !== name || node === holder.name) return;
    const up = node.parent;
    if (ts.isPropertyAccessExpression(up) && up.name === node) return;
    if (ts.isPropertyAssignment(up) && up.name === node) return;
    if ((ts.isVariableDeclaration(up) || ts.isParameter(up) || ts.isBindingElement(up)) && up.name === node) return;
    if (ts.isPropertyAccessExpression(up) && up.expression === node) {
      const target = up.parent;
      const set = ts.isBinaryExpression(target) && target.left === up && target.operatorToken.kind === ts.SyntaxKind.EqualsToken;
      (set ? write : read).add(up.name.text);
      return;
    }
    if (ts.isVariableDeclaration(up) && up.initializer === node && ts.isObjectBindingPattern(up.name)) {
      up.name.elements.forEach((e) => read.add((e.propertyName ?? e.name).getText(tree)));
      return;
    }
    whole = true;
  });
  return { read: [...read], write: [...write], whole };
}

async function newRequire(file, tree, call, old, load = (to) => `require(${JSON.stringify(relative(file, to))})`) {
  const targets = map.get(old);
  if (alsoLoads.has(old)) say(file, tree, call, `${old} also loaded ${alsoLoads.get(old)}: load that too, if a case needs it`);
  const uses = usesOf(tree, call);
  if (targets.length === 0) { say(file, tree, call, `loads ${old}, which holds nothing now`); return null; }
  const needed = new Set();
  for (const name of [...uses.read, ...uses.write]) {
    const home = [];
    for (const target of targets) if ((await names(target)).has(name)) home.push(target);
    if (home.length === 0) say(file, tree, call, `reads ${old.split("/").pop()} .${name}, which no new file exports`);
    if (home[0]) needed.add(home[0]);
  }
  const chosen = uses.whole || needed.size === 0 ? targets : targets.filter((t) => needed.has(t));
  if (uses.write.length) say(file, tree, call, `replaces ${uses.write.join(", ")} of ${old}`);
  const loads = chosen.map(load);
  if (loads.length === 1 && uses.write.length === 0) { count("require, one new file"); return loads[0]; }
  count(uses.whole ? "require, whole object, every new file" : "require, several new files");
  return `Object.assign({}, ${loads.join(", ")})`;
}

const CODE = /^(?:src|test|scripts|bin)\/.*\.(?:js|ts|mts)$|^playwright\.config\.js$|^eslint\.config\.mjs$/;
for (const file of tracked.filter((f) => CODE.test(f) && !map.has(f) && f !== "src/shared/manifest.js" && !f.startsWith("test/fixtures/strictness/"))) {
  const text = read(file);
  const tree = parse(file, text);
  const edits = [];
  const jobs = [];
  const done = new Set();
  each(tree, (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      const old = spec && oldOf(file, spec.text);
      if (!old) return;
      done.add(spec);
      jobs.push(async () => {
        const clause = ts.isImportDeclaration(node) ? node.importClause : node.exportClause && { namedBindings: node.exportClause };
        const list = clause && clause.namedBindings;
        if (!list || !(ts.isNamedImports(list) || ts.isNamedExports(list))) { say(file, tree, node, `imports all of ${old}`); return; }
        const groups = new Map();
        for (const element of list.elements) {
          const name = (element.propertyName ?? element.name).text;
          let home = null;
          for (const target of map.get(old)) if (new RegExp(`export (?:declare )?(?:async )?(?:const|function|interface|type|class) ${name}\\b`).test(read(target))) home ??= target;
          if (!home) { say(file, tree, node, `imports ${name} of ${old}, not found`); return; }
          groups.set(home, [...(groups.get(home) ?? []), element.getText(tree)]);
        }
        const word = ts.isImportDeclaration(node) ? "import" : "export";
        const type = (ts.isImportDeclaration(node) ? node.importClause.isTypeOnly : node.isTypeOnly) ? "type " : "";
        edits.push([node.getStart(tree), node.getEnd(), [...groups].map(([to, list]) => `${word} ${type}{ ${list.join(", ")} } from ${JSON.stringify(relative(file, to))};`).join("\n")]);
        count("import of a bridge");
      });
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(tree);
      const first = node.arguments[0];
      if (callee === "require" && first && ts.isStringLiteralLike(first)) {
        const old = oldOf(file, first.text);
        if (!old) return;
        done.add(first);
        jobs.push(async () => { const to = await newRequire(file, tree, node, old); if (to) edits.push([node.getStart(tree), node.getEnd(), to]); });
        return;
      }
      if ((callee === "require.resolve" || node.expression.kind === ts.SyntaxKind.ImportKeyword) && first && ts.isStringLiteralLike(first)) {
        const old = oldOf(file, first.text);
        if (!old) return;
        done.add(first);
        if (map.get(old).length === 1) { count(callee === "require.resolve" ? "require.resolve" : "import()"); edits.push([first.getStart(tree), first.getEnd(), JSON.stringify(relative(file, map.get(old)[0]))]); }
        else say(file, tree, node, `${callee} of ${old}, now ${map.get(old).length} files`);
        return;
      }
      // load("src/shared/record.js"), the scripts' own short name for require(path.join(ROOT, ...)).
      if (callee === "load" && first && ts.isStringLiteralLike(first) && map.has(first.text)) {
        done.add(first);
        jobs.push(async () => { const to = await newRequire(file, tree, node, first.text, (t) => `load(${JSON.stringify(t)})`); if (to) edits.push([node.getStart(tree), node.getEnd(), to]); });
        return;
      }
      if (/(?:^|\.)(?:join|resolve)$/.test(callee)) {
        const args = [...node.arguments];
        let at = args.findIndex((a) => ts.isStringLiteralLike(a) && /^src(?:\/|$)/.test(a.text));
        // path.join(SRC, "cli", "ask_helper.js"): the first argument is src/ itself.
        const inside = at < 0;
        if (inside) at = args.findIndex((_, i) => i > 0 && args.slice(i).every((a) => ts.isStringLiteralLike(a)) && map.has("src/" + args.slice(i).map((a) => a.text).join("/")));
        if (at < 0) return;
        const tail = args.slice(at);
        if (!tail.every((a) => ts.isStringLiteralLike(a))) { say(file, tree, node, `joins a path under src/ from a variable: ${node.getText(tree).slice(0, 90)}`); return; }
        const whole = (inside ? "src/" : "") + tail.map((a) => a.text).join("/");
        const parts = (to) => to.split("/").slice(inside ? 1 : 0).map((p) => JSON.stringify(p)).join(", ");
        tail.forEach((a) => done.add(a));
        if (map.has(whole) && ts.isCallExpression(node.parent) && node.parent.expression.getText(tree) === "require") {
          const before = text.slice(node.getStart(tree), tail[0].getStart(tree));
          jobs.push(async () => {
            const to = await newRequire(file, tree, node.parent, whole, (t) => `require(${before}${parts(t)}))`);
            if (to) edits.push([node.parent.getStart(tree), node.parent.getEnd(), to]);
          });
          return;
        }
        if (map.has(whole) && map.get(whole).length === 1) {
          count("path.join under src/");
          edits.push([tail[0].getStart(tree), tail.at(-1).getEnd(), parts(map.get(whole)[0])]);
        } else if (map.has(whole)) say(file, tree, node, `joins ${whole}, now ${map.get(whole).length} files`);
        else if (/^src\/(?:shared|layer|service)(?:\/|$)/.test(whole) || notForwarders.includes(whole)) say(file, tree, node, `joins ${whole}`);
      }
      return;
    }
  });
  each(tree, (node) => {
    if (!(ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) || done.has(node)) return;
    const hit = /(?:src\/)?(?:shared|layer|service)\/[a-z_/]+\.js|src\/(?:shared|layer|service)\b/.exec(node.text) ?? /src\/cli\/(?:commands\/)?[a-z_]+\.js/.exec(node.text);
    if (hit) { count("string left alone"); say(file, tree, node, `a string names ${hit[0]}`); }
  });
  const comments = (text.match(/^\s*(?:\/\/|\*|\/\*).*\bsrc\/(?:shared|layer|service)\/[\w/]+\.js/gm) ?? []).length;
  for (let i = 0; i < comments; i += 1) count("comment line that names an old path");
  for (const job of jobs) await job();
  if (WRITE && edits.length) {
    let out = text;
    for (const [from, to, put] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, from) + put + out.slice(to);
    fs.writeFileSync(path.join(ROOT, file), out);
  }
  if (edits.length) count("files changed");
}

// Docs, the skill and the rest: a path with one new file is put in place; one with several is for a person.
const PROSE = /^(?:docs\/(?:ongoing|diagrams|CONTRACTS|CLI|INSTALL|UPGRADING|USAGE)|skills\/|macos\/|vendor\/.*README|\.github\/|\.claude\/|[A-Z]+\.md$|test\/.*\.md$|src\/.*\.lua$)/;
for (const file of tracked.filter((f) => PROSE.test(f) && /\.(?:md|ya?ml|swift|plist|lua|json|html)$/.test(f))) {
  const text = read(file);
  const out = text.replace(/src\/(?:shared|layer|service|cli)\/[\w/]+\.js\b/g, (old, at) => {
    const line = text.slice(0, at).split("\n").length;
    const to = map.get(old);
    if (to?.length === 1) { count("docs: path put in place"); return to[0]; }
    count("docs: for a person");
    byHand.push(`${file}:${line}  names ${old}` + (to ? `, now ${to.length} files` : ""));
    return old;
  });
  if (WRITE && out !== text) fs.writeFileSync(path.join(ROOT, file), out);
}

console.log(`forwarders and bridges: ${map.size}; old files that still hold code: ${notForwarders.length}`);
if (notForwarders.length) console.log("  " + notForwarders.join("\n  "));
for (const [kind, n] of Object.entries(counts).sort()) console.log(String(n).padStart(6) + "  " + kind);
console.log(`\nfor a person: ${byHand.length}`);
for (const line of byHand.sort()) console.log("  " + line);
```

## Appendix B: `f1-names.mjs`

```js
// node f1-names.mjs <clone> [--write]
// "helper" becomes "server" in every name the source declares: identifiers, members and three file names.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(process.argv[2] ?? ".");
const WRITE = process.argv.includes("--write");
const ts = createRequire(path.join(ROOT, "package.json"))("typescript");
// Names whose text leaves the program: the wire, a file on disk, or what a command prints.
// HELPER is the key of the script tag's data-lahe-helper; the option "helper" beside it is public too: LAHE.layer.boot({ helper }).
const KEEP = new Set(["HELPER", "HELPER_UNREACHABLE", "HELPER_CONTRACT_OLDER", "helper_up", "helper_down", "helper_started", "helper_code"]);
const FILES = { "src/contract/helper-address.ts": "server-address.ts", "src/server/store/helper-log.ts": "server-log.ts", "src/browser/library-page/helper-client.ts": "server-client.ts" };
// Where "server" is taken in the same scope already.
const LOCAL = { "src/cli/add/add-page.ts": { helper: "running" } };

const git = (...args) => execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8" }).split("\n").filter(Boolean);
const here = (file) => fs.existsSync(path.join(ROOT, file));
const renamed = (name) => name.replace(/HELPER/g, "SERVER").replace(/Helper/g, "Server").replace(/helper/g, "server");
const source = git("ls-files", "src").filter((f) => f.endsWith(".ts") && here(f));
const callers = git("ls-files", "test", "scripts", "bin").filter((f) => /\.(?:m?ts|js)$/.test(f) && here(f) && !f.startsWith("test/fixtures/strictness/"));
const isMember = (node) => {
  const up = node.parent;
  return (ts.isPropertyAccessExpression(up) || ts.isPropertyAssignment(up) || ts.isPropertySignature(up) || ts.isPropertyDeclaration(up)) && up.name === node;
};
const isPublicOption = (node) => node.text === "helper" && isMember(node);
const known = new Set();
const counts = { source: 0, callers: 0, files: 0 };

function rename(file, wanted) {
  const full = path.join(ROOT, file);
  const text = fs.readFileSync(full, "utf8");
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const spots = [];
  (function walk(node) {
    if (ts.isIdentifier(node) && /helper/i.test(node.text) && wanted(node)) spots.push(node);
    node.forEachChild(walk);
  })(tree);
  let out = text;
  for (const node of spots.sort((a, b) => b.getStart(tree) - a.getStart(tree))) {
    const shorthand = ts.isShorthandPropertyAssignment(node.parent);
    const local = LOCAL[file]?.[node.text];
    const plain = local && !isMember(node) ? local : renamed(node.text);
    const to = shorthand && (local || node.text === "helper") ? `${node.text === "helper" ? "helper" : renamed(node.text)}: ${plain}` : plain;
    out = out.slice(0, node.getStart(tree)) + to + out.slice(node.end);
  }
  for (const [from, to] of Object.entries(FILES)) out = out.replaceAll("/" + path.basename(from), "/" + to);
  if (out !== text) counts.files += 1;
  if (WRITE && out !== text) fs.writeFileSync(full, out);
  return spots.length;
}

for (const file of source) counts.source += rename(file, (node) => { if (KEEP.has(node.text) || isPublicOption(node)) return false; known.add(node.text); return true; });
known.delete("helper"); // Tests have a "helper" of their own on nearly every page.
for (const file of callers) counts.callers += rename(file, (node) => known.has(node.text));
if (WRITE) for (const [from, to] of Object.entries(FILES)) if (here(from)) git("mv", from, path.posix.join(path.posix.dirname(from), to));
console.log(counts, [...known].sort().join(" "));
```

## Appendix C: every sentence of W1 under `src/`

Made by a script from the syntax tree of the branch of the brief, so the lines are that branch's. A row is one piece of text; a sentence can have two or three. The last column counts the test files that hold the words around "helper"; no number means that none was found. `rl/` is `browser/review-layer/`. The rows of `cli/commands/serve.js`, `session.js`, `menubar.js` and `cli/index.js` move to `.ts` files with CLI-6.

| Where | Today | New | Tests |
| --- | --- | --- | --- |
| `browser/library-page/wording.ts:114` | The helper sent a list the page cannot read. | The Lahe program sent a list the page cannot read. |  |
| `rl/rail/end-review-words.ts:42` | Some of your typing had not reached the helper yet. It is kept in this browser and goes out on the next load. | Some of your typing had not reached the Lahe program yet. It is kept in this browser and goes out on the next load. |  |
| `rl/rail/status-words.ts:59` | Kept in this browser. Nothing is lost; it will be stored when the helper is back. | Kept in this browser. Nothing is lost; it will be stored when the Lahe program is back. | 2 |
| `rl/rail/status-words.ts:60` | Kept in this browser. It is stored the moment the helper confirms it. | Kept in this browser. It is stored the moment the Lahe program confirms it. | 1 |
| `rl/rail/status-words.ts:89` | The Lahe helper on my computer is down, so my review page cannot save my comments. | The Lahe program on my computer is down, so my review page cannot save my comments. | 1 |
| `rl/review/export.ts:19` | The local helper was not reachable, so anything recorded on another origin, in another browser, | The Lahe program was not reachable, so anything recorded on another origin, in another browser, | 1 |
| `rl/review/export.ts:343` | helper answered | the Lahe program answered | 5 |
| `rl/review/export.ts:347` | the helper did not answer in time | the Lahe program did not answer in time | 2 |
| `rl/review/sync/claim-answer.ts:44` | The helper says | The Lahe program says | 2 |
| `rl/review/sync/requests.ts:95` | the helper accepted the connection and did not answer within | the Lahe program accepted the connection and did not answer within | 1 |
| `rl/review/sync/sync.ts:313` | the helper could not be reached | the Lahe program could not be reached | 3 |
| `rl/review/sync/window-hold.ts:213` | the helper reports service contract | the Lahe program reports service contract | 2 |
| `rl/review/sync/window-hold.ts:345` | the helper could not be reached | the Lahe program could not be reached | 3 |
| `cli/add/add-options.ts:56` | --port <n> the helper's port. Default | --port <n> the Lahe server's port. Default |  |
| `cli/add/add-options.ts:58` | --state-dir <path> where the helper keeps its data. Default $LAHE_STATE_DIR, then | --state-dir <path> where the Lahe server keeps its data. Default $LAHE_STATE_DIR, then |  |
| `cli/add/add-text.ts:84` | put there by the helper, which serves this page itself, so no review id and no token land in your folder. | put there by the Lahe server, which serves this page itself, so no review id and no token land in your folder. |  |
| `cli/add/add-text.ts:93` | The helper publishes the library at | The Lahe server publishes the library at |  |
| `cli/add/add-text.ts:124` | The helper serves the library at that URL, so the line works from any folder this page is served out of. | The Lahe server serves the library at that URL, so the line works from any folder this page is served out of. |  |
| `cli/add/add-text.ts:125` | sits beside the page as the fallback, so the page still opens with the helper down: | sits beside the page as the fallback, so the page still opens with the Lahe server down: |  |
| `cli/add/add-text.ts:148` | The helper serves the library at that src, so your app serves nothing extra to review with it running. | The Lahe server serves the library at that src, so your app serves nothing extra to review with it running. |  |
| `cli/add/add-text.ts:150` | The onerror line is the fallback, and it only runs when the helper is down. For it to load, | The onerror line is the fallback, and it only runs when the Lahe server is down. For it to load, |  |
| `cli/add/add-text.ts:154` | lose only the helper-is-down case: the page then loads nothing at all while the helper is off. | lose only the server-is-down case: the page then loads nothing at all while the Lahe server is off. |  |
| `cli/add/add-text.ts:180` | (the helper; the page's own server serves the library first) | (the Lahe server; the page's own server serves the library first) |  |
| `cli/add/add-text.ts:181` | helper | server |  |
| `cli/add/record-review.ts:71` | ). If that is the helper, it is busy. It was left running and nothing was written, so run the same command again. | ). If that is the Lahe server, it is busy. It was left running and nothing was written, so run the same command again. |  |
| `cli/add/record-review.ts:86` | the running helper uses service contract | the running Lahe server uses service contract |  |
| `cli/add/record-review.ts:87` | . Update this clone instead of replacing a newer shared helper. | . Update this clone instead of replacing a newer shared Lahe server. |  |
| `cli/add/record-review.ts:124` | the helper stopped again right after this run started it; run `lahe serve` yourself to see why | the Lahe server stopped again right after this run started it; run `lahe serve` yourself to see why |  |
| `cli/add/record-review.ts:133` | the helper | the Lahe server |  |
| `cli/add/remove-line.ts:81` | the helper's state directory | the Lahe server's state directory | 4 |
| `cli/add/remove-line.ts:82` | Stop the helper and delete that directory to forget it. See `Removing it` in the README. | Stop the Lahe server and delete that directory to forget it. See `Removing it` in the README. |  |
| `cli/add/target.ts:48` | (what this command presents; the page's own address is checked against the helper's site registry) | (what this command presents; the page's own address is checked against the Lahe server's site registry) |  |
| `cli/commands/menubar.js:36` | the icon only if it is running. The helper does this by itself when the source changes. | the icon only if it is running. The Lahe program does this by itself when the source changes. |  |
| `cli/commands/serve.js:44` | --restart replace a helper that is already answering on the port, even when somebody has a | --restart replace a Lahe server that is already answering on the port, even when somebody has a |  |
| `cli/commands/serve.js:46` | a helper with a live reviewer alone and tells you to run this when they are done. | a Lahe server with a live reviewer alone and tells you to run this when they are done. |  |
| `cli/commands/serve.js:48` | --always-on never stop when quiet. The login item `lahe install` writes runs the helper this way; | --always-on never stop when quiet. The login item `lahe install` writes runs the Lahe server this way; |  |
| `cli/commands/serve.js:53` | --state-dir where the helper keeps its data. Default $LAHE_STATE_DIR, then | --state-dir where the Lahe server keeps its data. Default $LAHE_STATE_DIR, then |  |
| `cli/commands/serve.js:138` | that this state directory cannot identify as its own helper. Stop it yourself, then run serve again. | that this state directory cannot identify as its own Lahe server. Stop it yourself, then run serve again. |  |
| `cli/commands/serve.js:198` | lahe serve: restarted the helper on | lahe serve: restarted the Lahe server on |  |
| `cli/commands/serve.js:233` | lahe serve: a helper is already answering on | lahe serve: a Lahe server is already answering on |  |
| `cli/commands/serve.js:250` | is taken by something that is not a lahe helper. Free it, or run with --port <n> and put that port on the script tag. | is taken by something that is not a Lahe server. Free it, or run with --port <n> and put that port on the script tag. | 3 |
| `cli/commands/serve.js:281` | runs the helper on this port (lahe install). | runs the Lahe server on this port (lahe install). | 1 |
| `cli/commands/session.js:26` | the helper did not answer ( | the Lahe server did not answer ( | 2 |
| `cli/index.js:36` | serve run the local helper on 127.0.0.1: | serve run the Lahe server on 127.0.0.1: |  |
| `cli/index.js:46` | install start the helper at login and restart it if it stops (run it yourself, in a terminal) | install start the Lahe server at login and restart it if it stops (run it yourself, in a terminal) |  |
| `cli/index.js:47` | uninstall stop starting the helper at login; `lahe review` starts it on demand again | uninstall stop starting the Lahe server at login; `lahe review` starts it on demand again |  |
| `cli/install/address-setup.ts:112` | is set up by hand: follow docs/INSTALL.md. The helper checks it at start and every five minutes, | is set up by hand: follow docs/INSTALL.md. The Lahe program checks it at start and every five minutes, |  |
| `cli/install/address-setup.ts:146` | .lahe.localhost addresses keep working whenever the helper runs. | .lahe.localhost addresses keep working whenever the Lahe program runs. |  |
| `cli/install/address-setup.ts:193` | lahe install: .lahe lookups on this Mac go to the helper's name server. | lahe install: .lahe lookups on this Mac go to the Lahe program's name server. |  |
| `cli/install/icon.ts:73` | Hide it from its menu; `lahe menubar show` brings it back. The helper rebuilds it when its source changes. | Hide it from its menu; `lahe menubar show` brings it back. The Lahe program rebuilds it when its source changes. |  |
| `cli/install/install-parts.ts:84` | install start the helper at login and restart it if it stops, so a document's address | install start the Lahe program at login and restart it if it stops, so a document's address |  |
| `cli/install/install-parts.ts:87` | uninstall remove that. `lahe review` goes back to starting the helper on demand. | uninstall remove that. `lahe review` goes back to starting the Lahe program on demand. | 1 |
| `cli/install/install-parts.ts:93` | helper checks it. .lahe is not available on Windows yet. | Lahe program checks it. .lahe is not available on Windows yet. |  |
| `cli/install/install-parts.ts:100` | --port the helper's port. Default | --port the Lahe program's port. Default |  |
| `cli/install/install-parts.ts:237` | . `lahe review` starts the helper on demand. | . `lahe review` starts the Lahe program on demand. |  |
| `cli/install/login-item-step.ts:28` | the login item did not start the helper, so the install was undone | the login item did not start the Lahe program, so the install was undone | 1 |
| `cli/install/login-item-step.ts:58` | is not this state folder's helper. Stop it, or install with --port <n>. | is not this state folder's Lahe program. Stop it, or install with --port <n>. | 1 |
| `cli/install/login-item-step.ts:105` | unloading the login item, which stops the helper it runs: | unloading the login item, which stops the Lahe program it runs: |  |
| `cli/install/login-item-step.ts:157` | lahe install: still waiting for the helper to start. A busy computer can take a minute or two. | lahe install: still waiting for the Lahe program to start. A busy computer can take a minute or two. | 1 |
| `cli/install/login-item-step.ts:163` | the login item did not start the helper | the login item did not start the Lahe program | 4 |
| `cli/install/login-item-step.ts:164` | is taken by another program, so the helper could not start. | is taken by another program, so the Lahe program could not start. |  |
| `cli/install/login-item-step.ts:227` | , and it starts the helper. | , and it starts the Lahe program. | 1 |
| `cli/install/login-item-step.ts:229` | ). Run `lahe install` again, or `lahe uninstall` to start the helper on demand. | ). Run `lahe install` again, or `lahe uninstall` to start the Lahe program on demand. | 1 |
| `cli/install/login-item-step.ts:272` | `lahe review` starts the helper on demand, as before. | `lahe review` starts the Lahe program on demand, as before. | 2 |
| `cli/install/login-item-step.ts:278` | lahe install: the helper could not be started on demand ( | lahe install: the Lahe program could not be started on demand ( | 1 |
| `cli/install/login-item-step.ts:279` | lahe install: the helper is running on demand again, as it does without a login item. | lahe install: the Lahe program is running on demand again, as it does without a login item. | 2 |
| `cli/install/run-install.ts:68` | people have accounts on this computer. With the helper always on, | people have accounts on this computer. With the Lahe program always on, |  |
| `cli/install/run-install.ts:78` | lahe install: the helper now starts at login and restarts if it stops. | lahe install: the Lahe program now starts at login and restarts if it stops. |  |
| `cli/install/run-install.ts:128` | lahe install: this machine has no user systemd to start the helper at login ( | lahe install: this machine has no user systemd to start the Lahe program at login ( |  |
| `cli/install/run-install.ts:129` | Nothing was installed. `lahe review` starts the helper on demand, as before. | Nothing was installed. `lahe review` starts the Lahe program on demand, as before. | 2 |
| `cli/install/run-install.ts:164` | starts the helper of another state folder; left alone. | starts the Lahe program of another state folder; left alone. | 1 |
| `cli/install/run-install.ts:221` | lahe uninstall: the helper no longer starts at login. `lahe review` starts it on demand, as before. | lahe uninstall: the Lahe program no longer starts at login. `lahe review` starts it on demand, as before. |  |
| `cli/library/library-args.ts:51` | lahe library start the helper if it is not running, then print the Library's | lahe library start the Lahe server if it is not running, then print the Library's |  |
| `cli/library/library-args.ts:59` | --port <n> the helper's port. Default | --port <n> the Lahe server's port. Default |  |
| `cli/library/open-library.ts:71` | the helper is up but | the Lahe server is up but |  |
| `cli/library/open-library.ts:84` | helper | server |  |
| `cli/reply/reply-args.ts:61` | --state-dir <p> where the helper keeps its data, the same flag every command takes | --state-dir <p> where the Lahe server keeps its data, the same flag every command takes |  |
| `cli/review/bind-site.ts:35` | the helper has not written its CLI secret into | the Lahe server has not written its CLI secret into | 1 |
| `cli/review/bind-site.ts:60` | the helper did not give this page an address | the Lahe server did not give this page an address |  |
| `cli/review/open-review.ts:145` | is taken by another program, so the helper cannot serve pages. Free that port and run this again. | is taken by another program, so the Lahe server cannot serve pages. Free that port and run this again. |  |
| `cli/review/retire.ts:64` | the helper refused (status | the Lahe server refused (status |  |
| `cli/review/retire.ts:89` | no helper is running for | no Lahe server is running for |  |
| `cli/server/ask-ours.ts:12` | it did not identify itself as this state folder's helper | it did not identify itself as this state folder's Lahe server | 5 |
| `cli/server/ask-server.ts:185` | asked the helper for | asked the Lahe server for | 1 |
| `cli/server/ensure-server.ts:30` | the helper was busy taking a reviewer's changes, so it was left running; the next lahe command replaces it | the Lahe server was busy taking a reviewer's changes, so it was left running; the next lahe command replaces it |  |
| `cli/server/ensure-server.ts:81` | the helper for this state folder is already running on port | the Lahe server for this state folder is already running on port | 3 |
| `cli/server/ensure-server.ts:97` | , whose helper is older than this clone needs. Run `lahe install` from this clone ( | , whose Lahe server is older than this clone needs. Run `lahe install` from this clone ( |  |
| `cli/server/ensure-server.ts:147` | the helper exited ( | the Lahe server exited ( | 1 |
| `cli/server/ensure-server.ts:179` | the helper has not answered within | the Lahe server has not answered within | 1 |
| `cli/server/ensure-server.ts:210` | the helper stopped again right after it started | the Lahe server stopped again right after it started |  |
| `cli/server/ensure-server.ts:224` | did not identify itself as this state folder's helper. It may only be slow, so run the same command again | did not identify itself as this state folder's Lahe server. It may only be slow, so run the same command again |  |
| `cli/server/ensure-server.ts:262` | refusing to replace an older helper whose process identity cannot be verified | refusing to replace an older Lahe server whose process identity cannot be verified | 1 |
| `cli/server/ensure-server.ts:282` | the running helper uses newer service contract | the running Lahe server uses newer service contract |  |
| `cli/server/ensure-server.ts:297` | the verified helper uses older service contract | the verified Lahe server uses older service contract |  |
| `cli/server/find-server.ts:75` | the helper on | the Lahe server on | 16 |
| `cli/server/find-server.ts:87` | is taken by something that is not a lahe helper. Free it, or use --port <n> | is taken by something that is not a Lahe server. Free it, or use --port <n> | 3 |
| `cli/server/stop-server.ts:47` | stopping the helper (pid | stopping the Lahe server (pid |  |
| `cli/server/stop-server.ts:53` | the helper did not stop within | the Lahe server did not stop within | 1 |
| `cli/session/run-session.ts:96` | ; shared helper already running | ; shared Lahe server already running | 3 |
| `cli/session/run-session.ts:98` | ; shared helper restarted | ; shared Lahe server restarted |  |
| `cli/session/run-session.ts:98` | ; shared helper started | ; shared Lahe server started |  |
| `cli/session/run-session.ts:99` | ; shared helper left running | ; shared Lahe server left running |  |
| `cli/session/run-session.ts:103` | helper | server |  |
| `cli/session/run-session.ts:106` | helper | server |  |
| `cli/session/run-session.ts:150` | ; shared helper stopped | ; shared Lahe server stopped |  |
| `cli/session/run-session.ts:151` | ; shared helper left running | ; shared Lahe server left running |  |
| `cli/status/machine-lines.ts:43` | pages the helper did not answer just now, so where it serves pages is not known. Run this again | pages the Lahe server did not answer just now, so where it serves pages is not known. Run this again | 2 |
| `cli/status/machine-lines.ts:65` | is taken by another program, so a helper started now could not serve pages. | is taken by another program, so a Lahe server started now could not serve pages. |  |
| `cli/status/machine-lines.ts:71` | pages no helper is running; one started now serves pages on port | pages no Lahe server is running; one started now serves pages on port |  |
| `cli/status/machine-lines.ts:84` | ) runs the helper; it does not stop when quiet | ) runs the Lahe server; it does not stop when quiet |  |
| `cli/status/machine-lines.ts:87` | install none; a lahe command starts the helper when it is needed, and it stops when quiet | install none; a lahe command starts the Lahe server when it is needed, and it stops when quiet |  |
| `cli/status/machine-lines.ts:129` | ; lahe commands will not start the helper until you click Start in the Lahe menu or run `lahe install`. The icon: | ; lahe commands will not start the Lahe server until you click Start in the Lahe menu or run `lahe install`. The icon: |  |
| `cli/status/served-at.ts:85` | served: the helper serves this page and puts the script line in every response, so a rebuild that drops it never breaks the page | served: the Lahe server serves this page and puts the script line in every response, so a rebuild that drops it never breaks the page |  |
| `cli/status/status-args.ts:33` | --state-dir <path> where the helper keeps its data, the same flag every command takes. | --state-dir <path> where the Lahe server keeps its data, the same flag every command takes. |  |
| `cli/status/status-args.ts:40` | no helper and nothing on disk, | no Lahe server and nothing on disk, |  |
| `cli/status/status-text.ts:31` | page last seen unknown (the helper did not answer just now) | page last seen unknown (the Lahe server did not answer just now) | 1 |
| `cli/status/status-text.ts:32` | page last seen unknown (no helper is running, so nothing is tracking it) | page last seen unknown (no Lahe server is running, so nothing is tracking it) |  |
| `cli/status/status-text.ts:105` | (helper not answering for this review) | (Lahe server not answering for this review) |  |
| `contract/agent-liveness.ts:69` | The helper is answering this page, so comments and edits reach it as you make them. | The Lahe program is answering this page, so comments and edits reach it as you make them. | 2 |
| `contract/agent-liveness.ts:70` | The helper is not answering right now, so your work is being kept in this browser until it is. | The Lahe program is not answering right now, so your work is being kept in this browser until it is. | 2 |
| `contract/agent-liveness.ts:78` | Your comments and edits are stored in this browser and in the helper's log on disk. | Your comments and edits are stored in this browser and in the Lahe program's log on disk. | 2 |
| `contract/failures.ts:261` | This edit is larger than the helper stores in one record. | This edit is larger than the Lahe program stores in one record. | 1 |
| `contract/failures.ts:296` | The local helper is an older version than this page, so nothing you write here is sent to it. Your work is safe in this browser. | The Lahe program is an older version than this page, so nothing you write here is sent to it. Your work is safe in this browser. | 3 |
| `contract/failures.ts:297` | Ask your agent to restart the helper (lahe session list restarts an old one), then reload this page. | Ask your agent to restart the Lahe program (lahe session list restarts an old one), then reload this page. | 1 |
| `contract/failures.ts:304` | The helper refused this edit, so the agent has not seen it. Your words are still on this page. | The Lahe program refused this edit, so the agent has not seen it. Your words are still on this page. | 2 |
| `contract/failures.ts:362` | The Host header does not name the helper, so the request was refused. | The Host header does not name the Lahe program, so the request was refused. | 1 |
| `contract/failures.ts:440` | Another helper is already running for this data directory. | Another Lahe program is already running for this data directory. | 1 |
| `contract/failures.ts:448` | Use the Library page at the helper's own address, /catalog. | Use the Library page at the Lahe program's own address, /catalog. | 1 |
| `domain/gestures.ts:339` | a choice group arms only on a page the helper serves as a document | a choice group arms only on a page the Lahe server serves as a document |  |
| `server/http/auth.ts:21` | further refusals are not logged until the helper restarts | further refusals are not logged until the Lahe server restarts | 2 |
| `server/http/dispatch.ts:32` | further refused Hosts are not logged until the helper restarts | further refused Hosts are not logged until the Lahe server restarts | 2 |
| `server/http/library-routes.ts:16` | this helper answers summary_version | this Lahe server answers summary_version | 1 |
| `server/http/proof.ts:108` | signed before the helper started | signed before the Lahe server started | 3 |
| `server/http/signed-requests.ts:31` | the helper could not answer; its log says why | the Lahe server could not answer; its log says why |  |
| `server/library/open.ts:77` | via-agent: nothing the helper served vouches for this review's document | via-agent: nothing the Lahe server served vouches for this review's document |  |
| `server/library/open.ts:101` | the helper is not serving pages | the Lahe server is not serving pages | 1 |
| `server/main.ts:144` | the helper for this state folder is already running on port | the Lahe server for this state folder is already running on port | 3 |
| `server/ready-report.ts:66` | ) runs this helper; it does not stop when quiet | ) runs this Lahe server; it does not stop when quiet | 1 |
| `server/sites/page-answers.ts:139` | pages: further notes of this kind are not logged until the helper restarts | pages: further notes of this kind are not logged until the Lahe server restarts | 2 |
| `server/sites/page-routes.ts:82` | pages: further notes of this kind are not logged until the helper restarts | pages: further notes of this kind are not logged until the Lahe server restarts | 2 |
| `server/sites/page-routes.ts:83` | pages: further refused files are not logged until the helper restarts | pages: further refused files are not logged until the Lahe server restarts | 2 |
| `server/sites/served-tag.ts:41` | pages: further not-injecting notes are not logged until the helper restarts | pages: further not-injecting notes are not logged until the Lahe server restarts | 2 |
| `server/sites/static-servers.ts:18` | page servers are retired: the helper serves this page | page servers are retired: the Lahe server serves this page |  |
| `server/store/state-dir.ts:72` | the helper's state directory must sit outside any checkout, and | the Lahe server's state directory must sit outside any checkout, and | 2 |
| `server/store/state-dir.ts:104` | refusing to follow a symlink inside the helper's data directory: | refusing to follow a symlink inside the Lahe server's data directory: | 1 |
| `server/store/state-dir.ts:124` | refusing a write outside the helper's data directory: | refusing a write outside the Lahe server's data directory: | 1 |
| `server/store/window-table.ts:148` | A reviewer has a page open on this helper (review | A reviewer has a page open on this Lahe server (review |  |
| `server/store/window-table.ts:156` | Replacing the helper anyway, because --restart was asked for; their page reconnects on its own. | Replacing the Lahe server anyway, because --restart was asked for; their page reconnects on its own. |  |
| `server/store/window-table.ts:158` | Leaving the running helper in place; it is older than the code on disk. Restart it when they are done: lahe serve --restart | Leaving the running Lahe server in place; it is older than the code on disk. Restart it when they are done: lahe serve --restart |  |
| `server/system/beat.ts:8` | further failures on the 15-second beat are not logged until the helper restarts | further failures on the 15-second beat are not logged until the Lahe server restarts | 2 |
| `server/system/listeners.ts:13` | further errors of the listening ports are not logged until the helper restarts | further errors of the listening ports are not logged until the Lahe server restarts | 2 |
| `server/system/listeners.ts:124` | , so the helper did not start: a browser that tries ::1 first would reach that program | , so the Lahe server did not start: a browser that tries ::1 first would reach that program |  |
| `server/system/listeners.ts:139` | is taken by another program, so the helper did not start | is taken by another program, so the Lahe server did not start | 1 |
| `server/system/self-stop.ts:191` | seconds since the last session close left this helper running | seconds since the last session close left this Lahe server running | 1 |
| `server/system/service-manager.ts:139` | did not start the helper on 127.0.0.1: | did not start the Lahe server on 127.0.0.1: | 2 |
| `server/system/service-manager.ts:203` | . `lahe uninstall` goes back to starting the helper on demand. | . `lahe uninstall` goes back to starting the Lahe server on demand. | 1 |
| `server/system/source-stamp.ts:8` | the helper was older than the code in this clone | the Lahe server was older than the code in this clone | 1 |
| `server/system/state-id.ts:48` | the helper on | the Lahe server on | 16 |
| `server/system/state-id.ts:54` | . Point this command at that helper's folder (--state-dir, or LAHE_STATE_DIR), or use another --port | . Point this command at that Lahe server's folder (--state-dir, or LAHE_STATE_DIR), or use another --port | 1 |

## Hand-back

**Size.** F1 is seven commits, W1 five, T0 one part, T1 five, T2 four, T3 one. 84 forwarders and bridges, 159 sentences, 10 files over 400 lines.

**Tried, by running it**

- F1 whole on a copy, but for the splits, the docs and the headers. The three slices that are not on main had stand-ins. The unit suite had no new failure after the paths, the root flag, the removal of the old files and the new names.
- 12 of 161 browser specs, in Chromium, before the new names. None after them.
- A server and a monitor from before F1 on F1's files, with a comment, the wake, a reply and the page. The next command replaces the server.
- `require()` of TypeScript modules in seven cases; TypeScript specs and helpers under Playwright; a TypeScript preload; `bin/lahe.js` on Node 22.
- Both scripts as they stand in the appendices.

**Only read**

- Everything on a Mac: the login item, the icon, the Stop hook in a real agent. Windows.
- What a changed description would do to an installed login item (section 7).
- The splits of section 13. Three of the ten files were not opened.
- That `viewport_reload` and `flow_fix_g2` are covered. T1 proves it first.
- W1's sentences: made by rule from the syntax tree. I read them as a list and changed no code. Appendix C can hold a row that reads stiffly.
- `build.external` for `test/fixtures/`.

**Unsure**

- CLI-3, CLI-6 and B12c can add rows to every list here. The four commands of section 2 and the first run of `f1-paths.mjs` show it. The script followed one hand-made forwarder of CLI-6's kind, not the real ones.
- The sizes of T1 and T2 are counts of lines. How hard a page test is to type was not tried on one.

**Departures from the brief**

- W1's table has every sentence of the program and of the skill, the README and the short docs. The long docs (about 700 lines with the word) have the rule and the exceptions.
- T0 is a slice that the plan does not have.
- The plan's check "`git grep -il helper -- src` is empty" cannot hold. Section 7 has another.

**Questions for the owner**

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | One yes to the deletion list of section 10, once the builder has shown on a copy that nothing needs the files? | Yes. Without it F1 ends at commit 6, and lint cannot refuse old files |
| 2 | "The Lahe program" for what you read, "the Lahe server" for what agents read? | Yes. `BRAND.md` says both; this only says where each goes |
| 3 | Five one-off scripts that no doc or test names: four `measure_*` (`clean_block_cost`, `draft_write_cost`, `idle_requests`, `oversized_records`) and `spike_login_item`. Turn them into TypeScript, or let them go? | Let them go. Git keeps them. `measure_moved_lookup`, `compact_draft_history` and `scrub-log-fixtures` stay |
| 4 | Linux and Windows show the login item as "Lahe helper: serves review pages ...". Leave it? | Yes. With another text, an item that is already installed would not be known as Lahe's own |

The sentences of A9 and B9 in `SV7-CLI-spec.md` are asked elsewhere. W1 waits for those answers.

**Questions for the orchestrator**

1. **The deletion as the last commit of F1's pull request, or a pull request of its own?** Its own. Then the yes does not hold up the rest.
2. **T0 as a slice?** Yes. Eight parts wait for the same helpers.
3. **The splits for `max-lines` in F1?** As a commit that can be held out. Nothing rests on it.
4. **W1 before T1a and T1b?** Yes. They pin most of the sentences.
5. **Turn the plan's verification row on "helper" and its F1 row** to what stands here.

**To delete at cleanup**

- In the repository: nothing. Section 10 is F1's list, not this session's.
- On the build machine, which is thrown away: about a dozen clones of the repository and the logs in the session's scratch folder; in the temp folder `lahe-live-*`, `lahe-loop-*` and `lahe-verify`.

**Slips.** One command of mine held a `git reset --hard` in a throwaway clone. It was refused and never ran; I did that check in a fresh clone. In throwaway clones I also put files back with `git checkout -- .`. Nothing of the repository was touched by either. No process of mine is left running: `ps` shows no `lahe.js serve`.

## Decisions of the orchestrator

These win over the sections above.

1. The spec is accepted. Start F1 when the four commands of section 2 print `yes`.
2. The deletion is a pull request of its own, after the owner's yes. F1 merges with commits 1 to 6.
3. T0 comes in as the first part of T1, so the plan keeps its 37 slices.
4. The splits for `max-lines` are a commit that can be held out.
5. The order of section 14 stands: F1, checkpoint 4, W1 and T0 side by side, then T1a to T3. W1 goes before T1a and T1b.
6. "The Lahe program" for a person and "the Lahe server" for an agent, as `BRAND.md` says. The owner decided the rename; the words are the brand's.
7. The login item's description on Linux and Windows stays as it is.
8. The owner is asked once, with the deletion list of section 10 and the proof that nothing needs the files. The five one-off scripts of question 3 are a line in that same list. Until then T3 leaves them alone.
9. Counts and lists are made again on the day, from the commands beside them: CLI-3, CLI-6 and B12c change them.
