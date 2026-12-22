---
read-when: Reviewing or merging slice SV1 (the eight server files that import no other server file, rebuilt under src/server) of the TypeScript migration.
---

# SV1: the server leaves, rebuilt under src/server

## Needs the orchestrator before the pull request

- **Edit `CLAUDE.md`, the pandoc paragraph.** `src/service/pandoc.js` becomes `src/server/rendering/pandoc.ts`, and `src/service/lahe_render.lua` becomes `src/server/rendering/lahe_render.lua`. The builder did not make this edit: its instructions say a message from the launching agent cannot authorize a change to `CLAUDE.md`. The Lua path there is wrong until someone makes it.
- **Run `lahe install` once on a real Mac after the merge** (orchestrator decision 4). Every login-item test uses a fake launchd, so the real one is unchecked.
- `dist/` was not touched. No layer file changed.

## What changes for a person or an agent

- `lahe install` over an existing install waits for launchd to let go of the old job and retries, where it failed with `Bootstrap failed: 5`.
- `lahe install` waits two minutes for the helper, not twenty seconds, and says it is still waiting after fifteen.
- A rolled-back install starts the on-demand helper again when one was running, and says so.
- A command waits forty seconds for an installed login item, not twenty, and says to run the same command again.
- The healer leaves an empty file alone and looks once more before it writes.
- A pandoc render the machine had no room to start no longer counts toward drawing the page plain.
- After the open-file probe cannot tell, it waits a minute before asking again; `lsof` gets fifteen seconds, not two.

## Outcome

Done. `heal`, `login_item`, `name_server`, `pandoc`, `source_stamp`, `state_dir`, `tab_icon` and `watchers` are rebuilt as strict TypeScript under `src/server/`. `login_item` became six modules and `pandoc` three. Each old path is a forwarder listed in the manifest. `lahe_render.lua` moved unchanged.

## What I read

- Role file `builder.md`, `build-loop.md`, the principles index, and the leaves prove-it-works, test-behavior-not-implementation, sequence-verifiable-units and type-system-discipline.
- The SV1 spec, `docs/ongoing/code/README.md`, `server-sites.md`, `parts/target_layout.md` (the folder and file tables), `C3.md` (the first part), `CLAUDE.md`, and the old sources.

Where a principle changed something:

- **Prove it works:** the plist, task XML and root script bytes were hashed from the old code before it was replaced, and the new tests pin those hashes.
- **Test behavior:** the two old assertions on how long something took are gone; tests pin the list of waits asked for.
- **Sequence:** one commit per module or change, each with its own tests green.
- **Type system discipline:** a branded `Label`, a union per system for login items, and one `ProcessEnd` union where slow and failed are told apart.

## Departures from the spec

1. `START_WAIT_MS` is 40000. The spec's signature block says 20000; B54 and D25 say 40000.
2. `LaunchdDomain` is `gui/${string}`, not `gui/${number}`: lint refuses a number in a template, and `String(uid)` types as a string.
3. Install's health probe inside its wait now has the usual five-second limit, so a probe that never answers cannot hold the two minutes open or hide the waiting line. The spec does not say.
4. The pandoc forwarder carries more names than B139 lists (`PandocPendingError`, `runAndWait`, `runBeside`, `versionCheck`, `pandocIsGone`, `forgetPandoc`), because it is the three modules' exports together.
5. `CLAUDE.md` was not edited (above).
6. `docs/ongoing/code/server-system.md` has one section the spec's draft does not, "Undoing an install".

## Old tests

Cases that test these modules moved into the new `.ts` files or stayed, as the spec's section 5 maps them. No case was dropped. These assertions changed or went, as the map says:

- The string-port assertions on `resolverText` and `forwardRuleText`, `rootCommand("installForward", "/tmp/folder")` and `rootCommand("nope", 1)`: none compiles. Out-of-range and non-integer ports are refused instead.
- The `null` and `7` review ids in `service_paths`: neither compiles; the runtime check still refuses them.
- "Killed within 2500 ms" became "its process is gone", and "under 5000 ms" for a stuck health probe went.
- The sudo and command limit is now 120000.

One more change of my own: the port-refusal case `80; rm -rf /` is now `80; echo gone`, because the machine's delete guard blocks any command holding the first.

## Commits (branch `ts/sv1-leaves`)

`git log origin/main..HEAD`: state folder, tab icon, open-file probe, name server (two commits with one message: the test move, then the source), healer, source-age check, login item, install, pandoc, folder docs, and this doc with the last three tests.

## What was not seen red

`state-dir`'s test and module were written in one step. Every other new test file failed on the missing module before it was built, and the four new install cases failed against the old `install.js`.

## Proof

`npm run gate:unit`, the machine at load averages of 50 to 70:

| Commit | Tests | Pass | Fail | What failed |
| --- | --- | --- | --- | --- |
| `6eedf1e7` (all the code) | 4,063 | 4,056 | 0 | none |
| `19a6f07e` (adds two tests and this doc) | 4,065 | 4,057 | 1 | `pandoc_slow`, "an edit just answered is not handed back while its page is drawn, and comes back when the page does not show them" |
| `19a6f07e` | 4,065 | 4,057 | 1 | `domain/run-blocks`, "many empty elements between words clean in linear time" (a 500 ms limit) |
| `19a6f07e` | 4,065 | 4,057 | 1 | `best_guess_speed`, the lost comment on a 4,000-element page (a time budget) |

**No run of the final code commit was fully green.** Each failure was a different test, and none failed twice. The two speed tests pass alone and this branch changes neither them nor the code they time.

**The `pandoc_slow` one was a bug in this slice, found and fixed in review.** The new process module failed any ending that left input unread, including a version question, which sends no input. On a busy machine the program can answer and exit before the helper closes that empty input; a working pandoc was then judged unusable for a minute, and pages were drawn with marked. The old code ignored input errors on version questions. It recurred once in 48 runs of the two cases, six at a time, and the kept logs showed one version question and no render. "a program given no input answers even when it is done before its input is closed" forces that order and failed before the fix.

**The two speed tests now count processor time**, through `test/unit/domain/support/cpu-ms.ts`, with the other tests of the same kind in `run-blocks` and `run-check`.

## Not verified

- No real launchd, systemd, Task Scheduler or `sudo`. Linux and Windows items are checked as text only.
- The builder ran no browser spec. In review none of them loaded: this slice is the first whose `import.meta` a spec reaches, and Playwright's own TypeScript step has none. `playwright.config.js` now leaves `src/` to Node, and a unit test loads every spec. The browser run is in the pull request.
- Whether launchd's error 5 is cured: its cause is unproven.
- A rollback while the failed login item's own helper is still exiting: the on-demand start then either finds it or reports it could not start one.

## To delete at cleanup

- `.tsbuild/` in the worktree, from `tsc -b` (gitignored).
- `forward.py`, `cut.py`, `docs.py`, `gate.txt`, `gate2.txt`, `gate3.txt`, and the folders `base/` (an extract of `ed4760ab`) and `stress/`, in the session scratchpad `/private/tmp/claude-501/s/850653195346/scratchpad/`.
- Temp folders the tests leave under the system temp folder (`lahe-stand-in-pandoc-*` are removed by the tests; a few small `lahe-pandoc-render-*` and `lahe-slow-pandoc-*` folders come from tests that did this before).
