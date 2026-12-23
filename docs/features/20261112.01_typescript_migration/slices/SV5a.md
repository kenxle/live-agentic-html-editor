---
read-when: Reviewing or merging slice SV5a (the Library's queue, launch, page and saved names, rebuilt under src/server/library) of the TypeScript migration.
---

# SV5a: the Library's queue, launch, page and saved names, under src/server/library

## What was merged

Everything here but the last three code commits: D2, D3 and D8 wait for the owner on `claude/sv5a-library-queue`. Where this record speaks of them, it describes that branch.

Launch was not pressed on a real Mac. A script on one showed that old and new hand `osascript` the same arguments and files, that macOS compiles each script, and that a quoted path with a space and `$(...)` survives zsh and bash.

## Needs the orchestrator before the pull request

- **The owner's word on D2, D3 and D8.** Each lets a person's click count as a yes for longer. They are three commits of their own (below), and each reverts on its own.
- **Rebuild and commit `dist/`.** The branch carries no `dist/` change. `window.LAHE.protocol` gains `shellWord`, so `check:layer` fails until then.
- **Press Launch once on a real Mac** (spec section 1), with `claude` and with a folder that has a space in its name. Nothing here was run on a Mac.
- **Read line by line:** `requests.ts` (who may answer, what confirms a takeover), `launch.ts`, `launch-handoff.ts`.
- **`npm run install-skills` is the owner's,** for the sentence added to `skills/lahe/references/library.md`.
- **Board rows** (spec sections 11 and 14): `lahe monitor` records activity on every exit with work; a star on a folded row writes once (SV6); a "taken" mark on a request.
- SV3b's files were on the branch and were not edited.

## Outcome

Done. `catalog_requests.js`, `catalog_launch.js`, `catalog_store.js` and `catalog_page.js` are rebuilt as eight strict TypeScript modules in `src/server/library/`. Each old path is a forwarder listed in the manifest. The final code commit is `98db6c59`; `4a9b1595` after it regenerates the test index.

## What a person or an agent will notice

- A slow monitor counts as listening while its process lives. The header no longer says it stopped watching, and its request no longer dies (D1).
- An answer is taken after an expiry, and the row shows it (D2).
- A killed agent's row can say "Waiting for {agent}." for up to ten minutes after the click (D3).
- A full disk no longer empties the Library (D5).
- A main copy's path with a space works in a hand-off (D6).
- A symlinked `launches` folder refuses the launch (D7).
- Terminal too slow to answer is not called a failed launch. The row says "Asked Terminal to open claude, and it has not answered yet. Look for the new window before you launch again." (D8, the one new sentence). No screenshot: it is one line of text, shown only when a Mac's Terminal does not reply in time.
- A Library session with a slow monitor is not closed by the sweep (D9).

## Departures from the spec

| Departure | Why |
| --- | --- |
| `createCatalogStore` and `createLauncher` no longer throw "dir is required" | `dir` is required by the type, and every caller passes it |
| The log line for an expiry that cannot be written reads `catalog-requests.jsonl: could not record an expiry: <why>`, once per request in a queue | The spec gave no wording |
| B45 says each finished run writes one log line. A start that throws writes none | Today's behavior, kept. A real failed start also fires `close`, which logs |
| A PERFORMANCE.md row sits in the table beside the Library's sweep, marked as generated data | The other rows are from a copy of a real state folder |
| `page.test.ts` has `../package.json` among its wrong asset names | Without a name that reaches a real file, the "join the name to `dist/`" fault passed it |
| `docs/tests/index.html` changed twice | It lists only `.test.js` cases, so moved cases left it, and D2 renamed one |
| Each commit message also carries a `Claude-Session` line | The session's attribution rule. The brief's line is last |

If D2 is reverted, run `npm run docs:tests`: the index names D2's renamed case.

## The three commits that wait for the owner

| Change | Commit | What it loosens |
| --- | --- | --- |
| D2: an answer is taken after an expiry | `9193fdf0` | The session a request was for may still write text on the row. It confirms and adopts nothing |
| D3: ten minutes from the ask | `81d1864c` | A yes to a takeover or an adoption can last up to ten minutes after the agent goes quiet, never past the 30 minutes |
| D8: Terminal's silence counts as done | `98db6c59` | `confirms` holds for that launch's 30 minutes |

Each was reverted alone in a scratch clone: no conflict, lint passed, and 689 tests of the Library, sessions and skill files passed with 0 failed. The full gate was not run on the reverted trees, and two or three reverts together were not tried.

## The "can it fail" table (spec section 5)

Run on the real modules, on the final code. Each change was made, the named files run, and the line put back.

| Check | Failed under the change |
| --- | --- |
| No shell | `launch` 1 |
| The message is never an argument | `launch` 2 |
| The host is one of two | `launch` 1 |
| A safe request id | `launch` 1 |
| Never from a test's folder | `launch` 1 |
| No symlink at `launches` (both paths joined by hand) | `launch` 1 |
| No hand-off for a legacy review | `launch-handoff` 1 |
| No hand-off without a copy | `launch-handoff` 1 |
| A safe session id in the prompt | `launch-handoff` 1 |
| The path is quoted | `launch-handoff` 1 |
| The walk stops at home | `launch-handoff` 2, `launch_folder` 1 |
| No control character in a folder | `launch-handoff` 1 |
| A legacy folder comes from its script line | `library_trusted_paths` 3, `launch-handoff` 1 |
| Ids only in the file | `requests` 1 |
| Safe ids | `requests` 1 |
| Five waiting | `requests` 2, `catalog_routes` 1 |
| Only the asked session answers | `requests` 2, `library_command` 1 |
| One answer | `requests` 2, `library_command` 1 |
| `confirms` names one session | `requests` 2, `catalog_launch` 1 |
| An answered pick-up confirms nothing | `requests` 1 |
| A launch confirms for 30 minutes | `requests` 1, `catalog_launch` 1 |
| `pendingFor` is one session's | `requests` 1, `review_adopt` 1, `status_catalog` 1 |
| A safe attach id | `attach` 1 |
| A symlinked queue file | `request-file` 1 |
| No framing | `library_link_navigation` 2, `catalog_auth` 1, `page` 1 |
| No opener | `library_link_navigation` 1, `page` 1. `catalog_auth` stays green |
| The style by hash | `page` 1 |
| The token is escaped | `page` 1 |
| Exact asset names | `catalog_auth` 1, `page` 1 |
| A broken `catalog.json` stays | `store` 6, `catalog_routes` 2 |
| A safe id in `catalog.json` | `store` 1 |

`Object.hasOwn` in `readAsset` is kept, with no test claimed for it.

## Old against new

The scripts are outside the repository. The old side is `93cece01`. Run on the final code.

| Run | Comparisons | Differences |
| --- | --- | --- |
| Queue: 400 sequences of 30 steps, fresh heartbeats, no answer to an expired request | 389,923 | 0 |
| Stars and names: 300 sequences, odd ids, long names, broken and linked files | 24,988 | 0 |
| Folder: random folders under a made home, by its name, by a link, and with none | 747 | 0 |
| Hand-off and launch folder, every kind of review | 32,000 | 678 hand-offs differ only by D6's quoting |
| Launch: every mix of host, platform, `enabled`, folder, ending and id | 864 | 12 differ only by D8 |
| Page: bytes, headers, five assets, six wrong names | 16 | 0 |

**Each run can fail.** `<=` for `<` in `within` stopped the queue run (seed 14). A name kept without `cleanName` stopped the names run. No stop at the home folder stopped the folder run. `form-action` left out of the policy stopped the page run.

**The differences on purpose,** each run once:

| Case | Old | New |
| --- | --- | --- |
| 46 seconds since the heartbeat, process alive | expired, `monitor_dead`, not watching | waiting, watching |
| The same, after its next heartbeat | still expired | waiting |
| The monitor left for other work 2 seconds ago | expired, `monitor_dead` | waiting |
| An answer after 31 minutes | refused, the row stays expired | taken, done |
| An expiry line just before the answer's | expired | done |
| Disk full while an expiry is written | throws `ENOSPC` | expired |
| A worktree path with a space and `$(…)` | raw in the command | one quoted word |
| `launches` is a symlink | "Launched…", one file written outside | refused, none |
| Terminal gives `(-1712)` | "Couldn't open a Terminal window: …" | "Asked Terminal to open claude, …" |

## Work counted (spec section 6)

Every synchronous `fs` call wrapped. Old and new, on the final code.

| What | Requests ever, sessions | Old | New, first | New, nothing changed |
| --- | --- | --- | --- | --- |
| The Library's poll | 10, 10 | 135 calls, 5 KB | 55, 4 KB | 54, 2 KB |
| | 300, 300 | 2,455, 156 KB | 115, 76 KB | 114, 4 KB |
| | 3,000, 300 | 24,055, 1,559 KB | 115, 728 KB | 114, 4 KB |
| Pick this up, the queue's part | 3,000, 300 | 84, 726 KB | | 44, 1 KB |
| A monitor's look | 3,000, 300 | 53, 726 KB | 17, 725 KB | |
| One star, 1,000 held | | 11, 40 KB | 11, 40 KB | |
| The page | | 0 | 0 | |
| Its five files | | 19, 312 KB | 19, 312 KB | |

The counts differ a little from the spec's in the small rows, because the wrapper and the made-up data differ. `requests.test.ts` pins the three counts the spec asks for. No time was measured in milliseconds.

## Proof

One Linux machine, Node 24.24.0, Chromium, tests run as root.

| Check | Result |
| --- | --- |
| `npm run gate:unit`, before any change (`96b76557`) | 4,776 tests: 4,738 passed, 2 failed, 36 skipped |
| `npm run gate:unit`, just before D2 (`7781a5b2`) | 4,828 tests: 4,790 passed, 2 failed, 36 skipped; lint passed; no helper left running |
| `npm run gate:unit`, final (`4a9b1595`) | 4,831 tests: 4,793 passed, 2 failed, 36 skipped; lint passed; no helper left running; 255 s |
| The four browser specs, just before D2 | 41 passed, 0 failed, 2 skipped |
| The four browser specs, final | 41 passed, 0 failed, 2 skipped; 27 s |

**The 2 failures are the baseline's.** `sites/heal.test.ts` "a page that cannot be read once stable…" and `sites_styles.test.js` "an error while answering a style…" both take a file's read permission away with `chmod 000`, which root ignores. Their two files run as an unprivileged user: 25 passed, 0 failed.

The 2 skipped browser cases are the screenshot cases of `catalog_page.spec.js` and `library_stable_address.spec.js`.

`lahe.js serve` processes: 0 before the tests and 0 after.

**Seen failing first:** the new module tests (their module did not exist), and each behavior case for D1, D4, D5, D6, D7 against the old module; D2, D3, D8 and D9 against the code before their change. **Not seen failing:** cases that pin behavior both sides share.

**Not run:** anything on a Mac, `osascript` or Terminal (every launcher test passes its own `spawn`), Firefox, WebKit, the rest of the browser suite, `npm run gate`, `check:layer`, `check:menubar`.

## Old test cases

59 cases. 48 moved, 1 dropped, 10 stayed, as spec section 7 lists. The dropped one checked that two old store functions were gone.

Edited, only as listed: `catalog_routes.test.js` (the agent made dead by its process, and the six keys spelled out), `library_command.test.js` (D2), `contract/protocol.test.ts` (`shellWord`), `library_session_autoclose.test.js` (one new case, D9).

## Line counts

| | Lines |
| --- | --- |
| Old four files | 1,419 |
| Eight new modules | 1,264, of which `page-style.ts` is 207 |
| Four forwarders | 12 |
| New unit tests in TypeScript | 1,297 |

## Follow-ups

- A session card still calls a heartbeat stale at 45 seconds, so a slow agent's session can be moved with no question asked (SV6, spec section 10).
- `lahe monitor` leaves a gap when it hands over a comment: no heartbeat, and no command yet (CLI slice).
- `requestFor` is kept for tests and the reader's fallback; SV6 drops both.

## To delete at cleanup

- `test/unit/catalog_requests.test.js`, `test/unit/catalog_store.test.js`, `test/unit/catalog_page_csp.test.js`: a header only, their cases moved.
- `test-results/`: Playwright output.
