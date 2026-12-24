---
read-when: Reviewing or merging slice CLI-6 (the entry of the lahe command and the last command files) of the TypeScript migration, or starting F1 or CLI-6b.
---

# CLI-6: `src/cli/` is one project of ES modules

## Needs the orchestrator before the pull request

- **Read line by line:** `src/cli/main.ts`, `src/cli/commands/`, `src/cli/serve/`, `src/cli/style/`, `src/cli/menubar/`, the old files that now only hand on, the change of `library/open-library.ts` and of `watch/codex-worker.ts`, and `bin/lahe.js`.
- **Say yes or no to** departures 1 to 3.
- **`dist/`** needs no rebuild: no contract, domain or browser file changed. `npm run build:layer` gave the committed bytes.
- **Main has moved** by two commits since the branch point, both in `CLI-3.md`. `git merge-tree` joins them with no conflict. Not merged here.
- **Run `npm run gate`.** Six browser specs were run.
- **No commit of the owner's words.** Section B9 has no sentence for this part.

## Outcome

`bin/lahe.js` loads `src/cli/main.ts`. The 13 commands are `commands/<name>.ts`. Each is loaded with `import()` when it runs. `serve`, `style` and `menubar`, the last three with real work in JavaScript, have a folder beside the commands. The Codex watcher starts from `watch/codex-worker.ts`. Every `.js` file left in `src/cli/` only hands on.

| Commit | What |
| --- | --- |
| `f7db4550` | All of it, with its tests and docs. The folder switches in one step, so there is one commit |
| the next one | This record |

## What a person or an agent will notice

- `lahe` starts a little sooner. Median of 20 runs each, old and new in turns, run twice:

| Command | Old | New |
| --- | --- | --- |
| `lahe --help` | 87.1 ms, 85.4 ms | 58.7 ms, 54.9 ms |
| `lahe hook stop`, with a session to look at | 91.6 ms, 92.4 ms | 85.8 ms, 88.6 ms |

- Nothing else. No output and no exit code differs.

**The escaped text of `serve`** (`LAHE-stranger-text-in-terminal`) was already escaped on the branch point, by CLI-5 (`68b499a4`). No test held it. The rebuild keeps it and `commands/serve.test.ts` holds it now, so the comparison shows no difference there either.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | `command.ts` and `clone.ts` stay in `src/cli/server/` | Moving them means removing two files, which this builder may not do, and every folder imports them where they are. A rename is a minute's work for F1 |
| 2 | Two indexes of reviews are left: `status/which-reviews.ts` and `reviews/review-index.ts` | Their answers for a file that cannot be read differ, and must. For a `meta.json` that cannot be read, `status` says that it cannot tell the owner and names the review. The index of `add` and `review` leaves it out of the list and counts it as `legacy`. A `meta.json` with no token is nobody's for one and keeps its owner for the other. One index would have to carry both sets of answers |
| 3 | Test edits beyond the spec's list, below | Each is forced by the switch |
| 4 | `openLibrary`'s start answers what `ensureServer` answers | The command hands in `ensureServer` itself, so no adapter is needed |
| 5 | The old files of `add`, `install`, `session` and `status` add names that tests read | The commands stay free of them. F1 sends the tests to the modules |
| 6 | New modules `serve/run-serve.ts`, `serve/restart.ts`, `serve/foreground.ts`, `style/run-style.ts`, `menubar/run-menubar.ts` | The brief asks for them; the spec's table has no names |

**The test edits:**

| File | Edit |
| --- | --- |
| `library_command` 302 | Calls `openLibrary` with its own start (the brief names this case) |
| `menubar_cli` 154, `install_command` 267 | `await` before `.run`: `COMMANDS` answers a promise, as section B4 types it |
| `menubar_cli` 167 | Reads `commands/*.ts` and `serve/` (section B7). On the old names it would have read six files that only hand on |
| `test/helpers/temp_helpers.js` | A watcher is known by either path |
| `strictness_gate` and its fixtures' README | `src/cli` compiles on its own now, so `src/cli/plain-value.ts` is a clean fixture like the others |

No old test case moved or was dropped (decision 10).

## What F1 starts from

- F1's check for this slice prints `yes`: `bin/lahe.js` names `src/cli/main.ts`, and `commands/status.ts` is there.
- **Old files that only hand on:** `index.js`, `ask_helper.js`, `codex_monitor.js`, `commands/*.js`. All are in `FORWARDERS` of the manifest.
- **Those that add names:** `add.js` (`startHelper`), `install.js` (`INSTALL_WAIT_MS`), `session.js` (`ACTIONS`, `listLine`, `watcherText`, `stopVerifiedHelper`, `startHelper`, `parse`, `collect`), `status.js` (16 names). `codex_monitor.js` also starts the watcher when Node runs it.
- **The `package.json` files below `src/cli/`** are all still there.
- `command.ts` and `clone.ts` are in `server/` (departure 1).
- An ES module's exports cannot be written to. No test does that to a command now.
- `temp_helpers.js` knows a watcher by `codex_monitor.js` and by `watch/codex-worker.ts`.

## What CLI-6b starts from

- Nothing of it was touched: no `status.read`, the list is still in `service.json`, `SERVICE_CONTRACT` is as it was, and `site.bind` and `review.retire` send the secret.
- The list is read by `status/service-list.ts` and `watch/watched-reviews.ts`. `monitor_cost` 215, 235 and 242 go with it, and `test/helpers/service.js` reads a token from it.
- `lahe status` is `commands/status.ts` over `status/run-status.ts`. A route goes under the second.

## Findings

1. **No test held that `serve` reads the menu's Stop before it stops anything.** The server refuses to start with the same words, so taking the check out of the command failed nothing. A case with a running server holds it now.
2. **A test that reads a file's text goes blind when the file only hands on** (`menubar_cli` 167). F1 will meet more of these.

## Proof

One Linux machine, four processors, Node 24.24.0, Chromium, tests as root. Final code: `f7db4550`; only this record came after it.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`4f505755`) | 7,315 tests: 7,277 passed, 2 failed, 36 skipped |
| `npm run gate:unit` on the final code | 7,344 tests: 7,306 passed, 2 failed, 36 skipped; lint passed |
| `ac1_walk`, `ac2_walk`, `ac3_walk`, `cp2_walk`, `helper_restart_holds`, `reload_claim`, Chromium, on a fresh build | 10 passed, 0 failed, 0 skipped |
| One real session by hand (`verify-lahe`): `lahe review`, a comment made in the browser, the monitor's wake line, a drain, a reply, the edited page reloading itself, an empty drain | as expected |
| A Codex watcher started by the old code, with a stand-in for `codex` | runs from `codex_monitor.js`; takes a session that the new code adds; queues its wake; ends. The next start runs from `watch/codex-worker.ts` |
| Processes with `lahe.js` and `serve`, before and after | 0 and 0 |
| Codex watchers, before and after | 0 and 0 |

The two failures are the same before and after, and are the ones root has: `heal.test.ts` "cannot be read once stable" and `sites_styles.test.js` "an error while answering a style".

The new cases were written first and failed for want of the modules. The case for the menu's Stop (finding 1) came after.

**Broken on purpose,** each put back afterwards:

| Change | Failed |
| --- | --- |
| `serve` prints `health.api` as it is | 1 case |
| `serve` does not read the Stop hold | 1 case (none, before finding 1) |
| `main` does not add `--codex` | 2 cases |
| `main` loads every command | 2 cases |
| `codex-worker.ts` does not start when it is run | 1 case |

## Old against new

`4f505755` against `f7db4550`, on real servers with state folders of their own. The scripts are outside the repo.

| Comparison | Pairs | The same | Different |
| --- | --- | --- | --- |
| No command, help, version, unknown names; each command's help and each kind of bad usage; one real run of `serve` (foreground, a second one, `--restart`, a stranger, control bytes), `review` (HTML, again, another session's, Markdown, `retire`), `write`, `add` and `--remove`, `status` (text, JSON, drain), `monitor` (wake, ending, stale handoff, closed), `reply`, every `session` action, `library`, `style`, `hook stop`; the page's bytes and the ledger of ended reviews | 204 | 204 | 0 |
| Every `lahe` command line in the docs and the skill, as written, placeholders filled | 121 | 121 | 0 |

In the second, two lines differed only in the name of the script's own folder, which is part of a page's address. `monitor` of a stale handoff and three command lines wait for work for ever; both sides were ended by the script's limit.

**Shown to fail** (on 201 pairs, before `style add` joined):

| Change | Pairs that differed |
| --- | --- |
| One space less in the wake line | 2: both wakes |
| The drain writes `woke` for `drained` | 2: the drain of the ending, and the ledger after it |
| The source lines before the address in `review` | 2: `write` and `review` of Markdown |

`install`, `uninstall` and `menubar` cannot run here past their first checks: no terminal and no macOS. Their refusals are in the pairs, and their unit tests passed.

## Counted file calls

No command's file calls changed: every command calls the modules it called. Files of this clone that a command loads:

| Command | Old | New |
| --- | --- | --- |
| `lahe --help` | 25 | 8 |
| `lahe hook stop`, no transcript | 40 | 28 |
| One drain | 144 | 138 |

`entry/loads.test.ts` holds each at its old number or below.

## Line counts

| New | Lines | Old file | Lines, from and to |
| --- | --- | --- | --- |
| `main.ts` | 96 | `index.js` | 108, 5 |
| `commands/serve.ts` | 104 | `commands/serve.js` | 338, 5 |
| `serve/foreground.ts` | 111 | `commands/style.js` | 149, 5 |
| `serve/restart.ts` | 80 | `commands/menubar.js` | 136, 5 |
| `serve/run-serve.ts` | 67 | `commands/status.js` | 100, 53 |
| `menubar/run-menubar.ts` | 91 | `commands/session.js` | 88, 46 |
| `commands/style.ts` | 78 | `commands/library.js` | 44, 5 |
| `commands/menubar.ts` | 62 | `commands/monitor.js` | 39, 5 |
| `style/run-style.ts` | 53 | `commands/add.js` | 32, 13 |
| `commands/library.ts` | 45 | `commands/write.js` | 30, 5 |
| `commands/monitor.ts` | 36 | `commands/review.js` | 26, 5 |
| `commands/status.ts` | 33 | `commands/install.js` | 20, 6 |
| `commands/write.ts` | 31 | `codex_monitor.js` | 18, 9 |
| `commands/review.ts` | 29 | `commands/reply.js`, `hook.js` | 9, 5 |
| `commands/add.ts`, `session.ts`, `install.ts` | 25, 25, 22 | `ask_helper.js` | 7, 6 |
| `commands/reply.ts`, `hook.ts` | 6, 5 | | |

## Not run

- `npm run gate` as one command, `check:menubar`, the rest of the browser suite, Firefox, WebKit.
- macOS and Windows. No login item, no real `install`.
- A real Codex.
- `test/browser/large_review.spec.js`: no hot path of the page or the server changed.

## Follow-ups

- Rename `command.ts` and `clone.ts` one folder up, in F1.

## To delete at cleanup

- Nothing in the repository.
- `test-results/` and `.tsbuild/` in the checkout, both ignored by git.
- In the build machine's scratch folder: a clone of the base, three clones for the broken comparisons, the comparison scripts with their run folders and reports, and the evidence of the real session. In its temp folder: state folders of the tests and of `lahe-verify`. The machine is thrown away.

## After the review

The orchestrator read every module and every old file, and joined main (nothing conflicted). No code changed.

- **Departures 1 to 6 are accepted.** For number 1: F1 moves `command.ts` and `clone.ts` up, and `f1-paths.mjs` can carry the two names. For number 2: two indexes stay.
- On a Mac: 2,244 unit tests of the commands, sessions, store, Library and menu bar, 0 failed; `ac1_walk`, `ac2_walk`, `ac3_walk`, `cp2_walk`, `helper_restart_holds`, `reload_claim`, `agent_replies` and `catalog_library` in Chromium, 39 passed; `check:menubar` passed; `check:layer` current.
- By hand on that Mac: the version, the usage, an unknown command, the Stop hook, a drain and `session list` of the real sessions, and Node 18, which prints what to install.
- Not tried: a real `lahe install` from the new entry. The login item and the wrapper name `bin/lahe.js`, which stays.
