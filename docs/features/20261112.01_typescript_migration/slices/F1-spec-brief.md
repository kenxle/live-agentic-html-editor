---
read-when: You are writing the spec of F1, W1 and T1 to T3 in the cloud.
---

# Brief: the spec of the finish (F1), the wording (W1) and the tests and scripts (T1 to T3)

You write one document, `F1-spec.md`, beside this file. You change no code. Four to seven builders will work from it without being able to ask you anything. An orchestrator reviews it, and the owner answers the few questions that are theirs. Nobody is watching this session, so do not stop to ask: take the safest reading and write the choice down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup".

## Where the migration stands

Everything in `src/contract/`, `src/domain/`, `src/server/` and most of `src/browser/` and `src/cli/` is TypeScript. When F1 starts, three more slices are on main that you cannot see yet:

- **CLI-3:** `src/cli/watch/` over `commands/monitor.js` and `codex_monitor.js`.
- **CLI-6:** `src/cli/main.ts` and `src/cli/commands/<name>.ts`; `src/cli/index.js` and the 13 old command files are forwarders by then, or gone; `src/cli/package.json` stands for the ones in the subfolders. Its part of `SV7-CLI-spec.md` is what it will do.
- **B11d and B12c:** the open edit, and the layer's entry `src/browser/review-layer/main.ts` with the build and the tests' way in. `B12-spec.md` and `B12a.md`, `B12b.md` say what it will do.

Name what your spec takes from them, and give the builder one command for each that shows whether it is there.

## What the five slices are

The plan (`../02_plan_*.md`, waves 3 and 4) and `../parts/target_layout.md` say it. In short: F1 points every import at its real place, takes the forwarders, the manifest and the small `package.json` files out, makes the root `"type": "module"`, and renames what the code calls "helper". W1 changes "helper" in what people and agents read. T1, T2 and T3 turn the unit tests, the browser tests with their helpers, and the scripts into TypeScript under the same rules. SP1 and SP2 are no slices any more: each part was split as it was built. Check that `max-lines` holds everywhere and say what is left.

## What the spec must answer

1. **The order inside F1, as commits that each leave everything working.** The hard one: with `"type": "module"` at the root, every `.js` file that uses `require` breaks, and about 500 files under `test/` and 18 under `scripts/` do. T1 to T3 come after F1 and take days. Weigh the ways (a `package.json` with `"type": "commonjs"` in `test/` and `scripts/` until each is done; the root flag as the last commit of the last T slice; `.cjs`; others), try the best one on a copy, and choose. `require()` of a TypeScript module works in the Node this repo needs; say where it does not (top-level await, default exports, mocks of a module's own exports).
2. **The script that rewrites the paths.** Every way in which a file names another: `import`, `require`, `require.resolve`, `import()`, `new URL(..., import.meta.url)`, `path.join(ROOT, "src", ...)`, `--require`, a spawned script, a string in a test that reads source text, `tsconfig` files, ESLint's configuration, the docs, the skill, `CLAUDE.md`, the workflow files, `macos/`, the installer. Give counts for each. Write the script and run it on a copy; put it in the spec whole. What it cannot do is a list with file and line.
3. **Each forwarder, one row:** the old path, the new one, who still uses it, and whether it adds something that is not in the new file (a default, a mutable object that tests change, an old name). The last kind needs a sentence each.
4. **What reads the manifest today,** what each check of it protects, and what protects that afterwards: lint, the test index, `docs/diagrams/module_map.md`, the layer's build.
5. **"helper" in code:** every exported name, file, constant and log text with it, and its new name. **What must not change:** the header names, the routes, fields in files on a person's disk, `helper.log`, launchd labels, environment variables, the wire's codes, and anything an older copy of Lahe reads. Give the rule and the list.
6. **W1, sentence by sentence.** `docs/ongoing/BRAND.md` has the words. A table of every sentence with "helper" that a person or an agent reads (the commands, the rail, the skill, the docs), today and new. An agent matches some of them, and tests pin many: say which. The owner decided on the rename; the table is what they would read if they want to look. Sentences that `SV7-CLI-spec.md` B9 or the progress page already ask the owner about are not decided twice: point at them.
7. **T1 to T3, cut into parts** that builders can do side by side without a conflict, each with its files, the number of lines and cases, the shared helpers it needs first, and the model that fits. Count what is left after the "To delete at cleanup" lists of every record in this folder: many old test files are empty by now. Name the test files whose cases are already covered by a newer file, with the proof. Name the ones that load a file through `require` with a mocked global or replace a module's export: those need a new shape, so give it. How a builder proves that no case was lost: the counts from the test index, before and after, by name.
8. **The deletions.** Agents do not delete here: a file goes only in one batch, in front of the owner. So F1 cannot delete the forwarders in a commit without their yes. Say what the builder leaves in each place, so that nothing depends on the file, and give the one list that the owner approves.
9. **What can go wrong for the person who uses this every day.** Lahe runs from this checkout: the login item, `~/.local/bin/lahe`, the menu bar app, the Stop hook and a server that is running all name paths in it. A running server keeps its loaded code while files under it move: name each lazy import and each file read at run time, and show by a real run that a server started before F1 goes on serving after the files changed, and that `lahe` from before finds its way. If something cannot, say what the person has to do and when.
10. **The docs:** which files F1 rewrites (`CLAUDE.md`, `ARCHITECTURE.md`, `CONTRACTS.md`, the module map, `docs/ongoing/code/`), what each must say afterwards, and which docs repeat a fact that then lives in two places.
11. **The checks** for each part, with the ways in which each must be seen to fail; what checkpoint 4 and checkpoint 5 run.

## How to work

- `git fetch origin && git checkout -b claude/f1-spec origin/ts/f1-spec-brief`. Put `/opt/node24/bin` first on PATH; `npm ci`.
- Read `CLAUDE.md`, the plan, `target_layout.md`, `docs/ongoing/code/README.md`, `docs/ongoing/BRAND.md`, `docs/ongoing/TESTING.md`, `docs/diagrams/module_map.md`, and every record in this folder for its follow-ups to F1, W1 and T.
- **Try things, do not only read.** Do the whole of F1 roughly once on a copy outside the repo, run `gate:unit` on it, and let what breaks write the spec. Mark each statement as tried or only read.
- Numbers come from a command, and the command stands beside them.
- The document is as short as its content allows, with the decisions first. Plain words. Say "server", "commands" and "page" for the parts. No em dashes. The repo is public: no personal names, machine paths, secrets or tokens.
- Stop every process you start by its own pid. Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute: this machine is paused when the session goes quiet.

## Record

`F1-spec.md` ends with a section "## Hand-back": what you tried and what you only read, what is unsure, the questions for the owner with your recommendation for each, the questions for the orchestrator, and what to delete at cleanup. Commit it in parts as you go, and push `claude/f1-spec` after each commit. Write the section "Hand-back" last, when everything else is done: its arrival is the signal that you are finished. Push no other branch. Open no pull request, issue or comment. End each commit message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
