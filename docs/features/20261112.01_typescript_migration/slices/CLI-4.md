---
read-when: Reviewing or merging slice CLI-4 (lahe add, review, write and library) of the TypeScript migration, or starting CLI-6.
---

# CLI-4: one review for a file, and a token for its own server only

## Needs the orchestrator before the pull request

- **Read line by line:** the modules of `src/cli/reviews/`, `add/`, `review/` and `library/`, `src/cli/server/ask-ours.ts`, and the changes of `add.js`, `review.js`, `write.js` and `library.js`. Security review: `ask-ours.ts`, `pick-review.ts`, `record-review.ts`, `bind-site.ts`, `retire.ts`, `notes-path.ts`, `serve-request.ts`.
- **The last code commit, `a175664d`, is the owner's words** for a `service.json` that cannot be read. One revert takes it out; that was tried.
- **Three small changes in files that others own:** a hook in `ask-server.ts` (departure 2), `visible` exported from `helper-log.ts`, and a third argument of `holderOfFile` in `file-review.ts` (departure 4).
- **One sentence is new and not in the spec** (departure 5): a page that got another script line while the command ran.
- **Run `npm run gate`.** `dist/` does not change: nothing of the browser's was touched.

## Outcome

The four commands are modules of their own. `add.js`, `review.js`, `write.js` and `library.js` parse, call and print. `lahe review` no longer builds a command line for `lahe add`.

| Commit | What |
| --- | --- |
| `74173f7f` | `review-index.ts`, `ask-ours.ts`, the hook, the escape |
| `be8cd7d7` | `add/` |
| `a86e16be` | `review/`; `add.js`, `review.js`, `write.js` over the new folders |
| `53dc2844` | `library/` and `library.js` |
| `a73d444e`, `f3574b68`, `9a6e73c7` | Docs, the counts, the test index |
| `1a0a11a9` | A test for a gap found by breaking things on purpose |
| `a175664d` | The owner's words, alone |

## What a person or an agent will notice

- **`lahe review` on a machine with many reviews is faster:** it reads every `meta.json` once and not three times.
- **A program on the port that is not this folder's helper gets nothing.** After 20 seconds: "the server on 127.0.0.1:N did not identify itself as this state folder's helper. It may only be slow, so run the same command again". `add` said at once "something is answering on … Free the port". `review retire` had sent the secret.
- **A helper that is writing a damaged `service.json` again is waited for.** `lahe add` and `lahe review` refused it.
- **What was written into a page while `lahe add` waited stays.** Before, the page of before the wait was written back.
- **"(already running)" or "did the writing itself"** stands on the `helper` line for a review that is on disk and that the helper did not hold. It was "picked this review up without a restart" (D34).
- `--under-review`, `--served-by-helper` and `--notes` of `lahe add` are unknown options (D35). Nothing in the repo, the skill or the docs passed them; `docs/CONTRACTS.md` named one, and that is mended.

No sentence of section B3 changed.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | `src/cli/server/ask-ours.ts` is new. Every request with a token or the secret goes through it | Three modules need the same proof. CLI-6's `signed-ask` can take its place |
| 2 | `ask-server.ts` has a hook, `proof`, which runs before each try | The tries of one request take twelve seconds, and a program can take the port in between. A proof before the first try only would hand it the token on the second |
| 3 | The proof waits 20 seconds, and two minutes for a server that says it is starting. `review retire` counts the look that it has just made as the proof of its first try | A slow server is not a stranger. A pinned case says how often `retire` may ask `health` |
| 4 | `holderOfFile` takes the reviews as an optional third argument | It read all of them by itself. The other way, `hold` of `review-files.ts`, would keep the command's own writes from the running server |
| 5 | The page is read again just before the line goes in. When it got another script line since, nothing is written: "… was given another script line while this ran, so nothing was written into it. Run the same command again." Exit 1 | "Nothing written over a file that appeared in between", and a page is changed only as the options say. A start can take 40 seconds |
| 6 | `lahe add` picks a new review a second time just before it writes it, and `lahe review` looks for the file's holder a second time | One index for a command makes the look older than before. `again()` reads only what is new. Two agents that open one file in the same milliseconds can still make two |
| 7 | The list in `service.json` is not read at all. The server is asked to change every review that exists, also when nothing changes, and gets only the origins that `meta.json` does not have | D34. An origin that is not on this computer is taken only when a review is made; asking for one that it already has would be refused |
| 8 | `record-review.ts` exports `reachServer` beside `recordReview`, and says what happened to the server as data. `Recorded` has no `unanswered` | A refusal must come before the page is touched, and the second look goes in between. `add-text.ts` has the words |
| 9 | `ReviewIndex` has no `ownedBy` | Nothing here uses it. CLI-2 can add it |
| 10 | More modules: `layer-copy.ts`, `review-text.ts`, `open-library.ts`, `answer-request.ts` | One job each |
| 11 | `lahe library` starts the server through `session.js`'s `startHelper`, handed in by `library.js` | A pinned case of `library_command` replaces it. CLI-6 can call `ensureServer` |
| 12 | `clone.ts` and `command.ts` are used from `src/cli/server/` | As CLI-1 left them |
| 13 | `static_site_folder` 67 (the page a folder opens at) stays in its file and asks `folder-pages.ts` through its forwarder. Half of `agent_sessions` 19 stays | The rule is the server's. The other half is about `create` |

**Not test first throughout.** I wrote each folder's modules and then its tests, with the old cases as the first judge. Every check was then broken on purpose.

## What CLI-6 starts from

- `add.js` keeps `startHelper` for one case of `always_on`. `review.js` takes a third argument, the mode, from `write.js`.
- `ask-ours.ts` goes when `site.bind` and `review.retire` are signed, but `record-review.ts` still sends a review's token through it.
- No command reads the list in `service.json` for `add` any more. `status.js`, the monitor and the tests may.
- `commands/<name>.ts` can take over the few lines of each `.js` file as they are.

## Findings

1. **A `meta.json` that cannot be read just now counts as no review.** `lahe review` of its file then makes a second one. As before. The index could say so (`cannotTell`), but a file that is never readable would then stop every new review on the machine. A question for the owner.
2. **`lahe add` copies the built layer over any file named `lahe-layer.js` beside the page,** and through a symlink of that name. As before, and a pinned case wants the overwrite.
3. **A page that is not UTF-8 is written back as UTF-8,** with the bytes that did not fit replaced. As before.
4. **`lahe write` makes the file before it looks at `--port`.** A wrong port leaves an empty file. As before.
5. **Two agents that open one file in the same milliseconds** can make two reviews. The server would have to make them for that to end.
6. **`library_command` starts a helper on port 7817 when its stand-in is not used.** It happened once here, on a temp folder; the helper was stopped by its pid.

## Broken on purpose

53 changes, each made in a copy of the tree, the named tests run, and the line put back. 52 failed a test at once. One failed none: writing the line without asking the server when nothing changes. It got a test (`1a0a11a9`), and fails it now.

| Rule | Changes |
| --- | --- |
| X4, who gets a token | any server is proof; proof for the first try only; a look just made is always proof; no proof asked in `ask-server`, by `add`, by `bind-site`, by `retire`; a slow server refused at once; a starting one gets no more time |
| R1 | the holder's look reads by itself; read at each question; one review reads all |
| R2 | a retired review counts, by its line and by its path; the path before the line; another session's found by path |
| R3 | another session's review taken; `--adopt` with no pick-up, with a launch, with the pick-up of another review |
| R5, D34 | the command writes the review itself; the page before the server's yes; the server not asked when nothing changes; the page of before the wait written back; another script line written over |
| R6 | `--new` on a file with a review; another session's review worked in, and stamped; no second look in `review` and in `add`; the session left open; a silent server stopped; a notes page with its folder served |
| R7 | a link followed; a link that appeared; a second hard link; over a file that appears; any name |
| Printed as it is | the reason of a refusal, the address, its root, the time of `retire` |
| The rest | any copy of the layer deleted; the token not spoken of; no secret; a flag of D35 taken |
| `library` | any recorded file; another user's file; a static row; a launch; another session's request; the pick-up not taken in; the new session left open |

## Proof

One Linux machine, four processors, Node 24.24.0, Chromium, tests as root. Final code: `a175664d`; only this record came after it.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`36c0de26`) | 7,126 tests: 7,088 passed, 2 failed, 36 skipped; lint passed |
| The same on the final code, `lint` and `test:unit` side by side | 7,182 tests: 7,144 passed, 2 failed, 36 skipped; lint passed; no helper left running |
| The nine browser specs of the brief, Chromium, on a fresh `build:layer` | 26 passed, 0 failed, 0 skipped |
| The new tests, `session_commands`, `library_command` and `one_review_per_file`, with 20 busy processes beside them | 91 passed, 0 failed |
| Processes with `lahe.js` and `serve`, before and after | 0 and 0 |

`npm run build:layer` gave the committed bytes. The two failures are the same before and after, and are the ones root has: `heal.test.ts` "a page that cannot be read once stable" and `sites_styles.test.js` "an error while answering a style".

## Old against new

`36c0de26` against `a73d444e`, whose source files are the final ones without the last commit. Made-up folders with eight reviews, real servers, and the real commands on both sides. Compared: exit code, both outputs, the reviewed folder with every byte, each `meta.json` and `events.jsonl` but for ids and times, the sessions, the site registry, the Library's files, the wish to stop, and whether the server still runs. Most of `add`, `review` and `write` ran twice.

**The first 400 cases** take any option with any target, so many of them are refusals (97 of 400 succeed). **The other 240** are mostly sound (214 succeed), and add a damaged `service.json`, reviews that the server does not hold, and a program that has the port of the server on record. 1,094 commands on each side.

| | 400 | 240 |
| --- | --- | --- |
| The same | 388 | 192 |
| A program that does not prove itself is refused | 12 | 15 |
| A damaged `service.json` is waited for | | 12 |
| D34: the words on the `helper` line | | 20 |
| D34: an origin that is not on this computer, for a review that the server did not hold | | 1 |
| Not explained | 0 | 0 |

The old commands gave a token or the CLI secret to the made-up program in 15 of the 240 cases. The new ones gave it none.

The case of the foreign origin is worth a look: the old `add` wrote `--origin https://…` into such a review itself. Now the server is asked and refuses it, as it always did for a review that it held.

To save time a command waited 1.5 seconds and not 20 for the proof, on both sides, but for the damaged files. The server's silence and its start are held by tests.

**Shown to fail,** on 24 cases that are the same: a space dropped before the review's id, 19 differ; the source recorded as the target, 4; `--only` lost and an ordinary review taken for another one, 11.

## Counted file calls

One command process beside a running server; calls on the state folder. The old numbers are first.

| Command | 500 reviews: reads, looks | 5,000 reviews: reads, looks |
| --- | --- | --- |
| `add`, a new page | 507, 2,048; 510, 2,175 | 5,007, 20,048; 5,010, 20,175 |
| `add`, the same again | 7, 19; 8, 7 | the same |
| `review`, a new page | 1,519, 5,599; 527, 2,356 | 15,019, 55,099; 5,027, 20,356 |
| `review`, the same again | 1,017, 4,049; 516, 2,029 | 10,017, 40,049; 5,016, 20,029 |
| `library` | 11, 19; 11, 19 | the same |
| `review retire` | 2, 1; 3, 1 | the same |

`open-review.test.ts` holds it: each `meta.json` once, at 500 and at 5,000, and no other read that grows. The review that a command changes without a server is read once more just before the change.

## Old test cases accounted for

| Old file | Cases | Now |
| --- | --- | --- |
| `agent_sessions` | 19, half | `cli/reviews/review-index` |
| `static_site_folder` | 45, 98, 110 | `cli/add/target`, `cli/add/add-options`, `cli/review/site-plan`; 67 stays (departure 13) |
| `session_fixes` | 281, 292 | `cli/add/target` |
| `session_names` | 79, 115 | `cli/review/review-options`, `cli/review/open-review` |
| `library_serve` | 76 | `cli/library/library-args` |
| `library_command_sites` | 69, 85 | `cli/library/library-address` |
| `choice_kernel` 392, `menubar_cli` 166 | edited | the new paths |
| Every other case that runs one of the four commands | unchanged | all pass |

New: 57 cases in 13 files under `test/unit/cli/reviews/`, `add/`, `review/` and `library/`, among them the moved ones, and 9 in `cli/server/ask-ours`.

## Line counts

| New | Lines | Old file | Lines, from |
| --- | --- | --- | --- |
| `add/`: 8 modules | 984 | `commands/add.js` | 32, 1,472 |
| `review/`: 8 modules | 823 | `commands/review.js` | 26, 677 |
| `library/`: 5 modules | 402 | `commands/write.js` | 30, 175 |
| `reviews/review-index.ts` | 88 | `commands/library.js` | 44, 433 |
| `server/ask-ours.ts` | 38 | | |

The longest is `open-review.ts` with 258.

## Not run

- `npm run gate` as one command, `check:menubar`, the rest of the browser suite, Firefox, WebKit.
- macOS and Windows.
- A load of 40 to 60. The busy run above reached about 12 by the one-minute average.

## Follow-ups

- Finding 1, for the owner.
- `docs/ongoing/code/cli.md` says what `status/`, `watch/` and `install/` do once CLI-2, CLI-3 and CLI-5 are in.

## To delete at cleanup

- An empty file `lib.js` in the folder above the checkout on the build machine, made by a slip of mine.
- Nothing in the repository. `test-results/` and `.tsbuild/` in the checkout are ignored by git.
- In the build machine's scratch folder: a clone of the base, three copies for the broken checks, the comparison scripts and their reports. In its temp folder: folders named `cmp4-*` and `cnt4-*`, and two files `rr` and `rr2`. The machine is thrown away.

## After the review

Read line by line against the old commands, joined with main. A security review ran its own programs against both sides. It found nobody else's review touched and no check gone.

**Mended,** each case seen failing first:

- **The proof was a value that the server tells everybody.** `health` gives out the start time, and `service.json` stays after the server has ended. So a program that had asked once could repeat the answer later, or pass on the answer of a server on another port, and got a review's token and the CLI secret. Older than this slice. `isOnRecord` now also wants the recorded port, and the recorded process to be there. `helper_kept_on_failed_ask` had its relay on another port; its commands now ask the helper's own port, and `test/helpers/reroute.js` sends the connections through the relay. No case and no assertion changed.
- **`lahe add` wrote through a link named `lahe-layer.js`** beside the page (finding 2). The copy takes the place of the link now.
- **`lahe add --remove` printed a page's review id as it is,** and `lahe library answer` an earlier answer. Both are escaped.
- **A page that is moved while `lahe add` waits** ended in a stack trace. New sentence: "the script line could not be written into … (…). Run the same command again."

**Held out:** `a175664d`, the owner's words, by "Keep today's words after a service.json that stays unreadable until the owner has answered".

**Still open:** a process number that was used again, and the milliseconds between the look and the request. Signing the two routes (CLI-6) ends both.
