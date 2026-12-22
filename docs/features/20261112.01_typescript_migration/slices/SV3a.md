---
read-when: Reviewing or merging half SV3a (agent sessions and request checks, rebuilt under src/server) of the TypeScript migration.
---

# SV3a: agent sessions and request checks, rebuilt under src/server

## Needs the orchestrator before the pull request

- **The owner's word on D5.** It is the last code commit, `d1ebc30b`. To leave it out: `git revert d1ebc30b`. It applies on its own. (`e299fc9e` is its first version and `e865ef91` takes that out again; the two cancel.)
- **Rebuild and commit `dist/`.** `lahe-layer.js` holds the old hover sentence and lacks three new protocol names, so `check:layer` fails until then.
- **Two board rows** from the orchestrator decisions, not written here: the page at `<name>.lahe` that reads "not registered" while the `.lahe` check is not proved (SV7), and the takeover number a rename at the same instant can put back.
- **Merging with SV3b.** `src/shared/manifest.js` (two entries here), `target_layout.md` (two rows here) and `docs/tests/index.html` (run `npm run docs:tests` again).
- **`npm run check:menubar` on the Mac**, for the Swift half of the proof vectors, and the Firefox and WebKit lanes.

## Changed in review

- **D5 is left out** (`git revert d1ebc30b`) until the owner answers. It goes in as a change of its own.
- **A heartbeat from before the computer last started counts as nobody's.** D1 and D2 trust an old heartbeat while its process number is alive. On a real machine with 254 open sessions, two old heartbeats already pointed at unrelated programs, both from before the last restart, so `lahe session takeover` would have refused both. `monitorAlive` now also compares the heartbeat's time with the computer's start. `lahe hook` had the same gap, and now calls `monitorAlive` instead of its own copy. Two cases in `liveness.test.ts` and one in `hook_stop.test.js` failed first.

- **A security review found nothing that blocks.** About 180,000 random requests, old against new, with arrays, repeated headers, unicode and very long values: the same check, code, status and order. Fixed from it: a process number too big to exist no longer reads as alive, and three guards had no test that could fail (the headers in the refusal key, an empty secret in the proof, the nonce's shape). Each was then broken on purpose and its test failed.
- **For D5, when it goes in:** after the 8th identical line, nothing says that more are left out. The 8th line should say so.
- **Left for the CLI slice:** `command-block.ts` prints the wake file's path without quoting it, as before. And a process number reused without a restart still makes a dead monitor look alive until that process ends; the Library can hand such a session over.

## Outcome

Done. `auth.js` and `agent_sessions.js` are rebuilt as ten strict TypeScript modules: `http/auth`, `check-parts`, `catalog-check`, `site-check`, `proof`, and `sessions/agent-sessions`, `session-names`, `monitor-files`, `liveness`, `command-block`. Each old path is a forwarder listed in the manifest. `headerValue`, `textOf` and `refusal` are exported from the request checks. No check was added, removed or reordered.

## What a person or an agent will notice

- A monitor whose heartbeat is over 45 seconds old but whose process is alive no longer reads as "no agent is listening" (D1), and a command no longer offers to take its session over (D2).
- The rail's hover text for "cannot tell" is "Lahe cannot tell whether an agent has this review open." (D3). It is a native tooltip, so there is no screenshot.
- A session folder with no record no longer stops `lahe session list` (D4).
- A stray `agent-sessions/legacy` folder with no record is no longer listed. Before, it was listed as an open session, so a server with one never stopped itself. No ordinary path was seen to make one.
- Refused bodies write at most 8 lines each, 256 kinds (D5, if kept).

## Statements that turned out wrong

- **D5's example.** The spec says any web page's broken JSON writes a line through `refuse`, 1,000 for 1,000. It does not: `index.js` leaves broken JSON as `null` and the check block refuses it, under the limit that was already there. `refuse` is reached by a body over the size limit, one that breaks off, and the summary route's own cap. The limit still matters: a page can send oversized bodies without end. On a real server, 20 bodies of 9 MB wrote 8 lines.
- **`isListening` makes 8 file calls, not 12, when the monitor is alive**, because it does not read the last command time then. With no live monitor it makes 12.
- **Named tests that stay green under their row's change** are listed in the table below.

## Departures from the spec

1. **A test edit section 8 does not list.** `protocol.test.ts` pins the names the old protocol path hands back, and `protocol.ts` re-exports the request checks whole, so the three new exports had to be added to that list. `window.LAHE.protocol` gains them too.
2. **Commits `7da4dbd2` to `e299fc9e` fail those two protocol tests.** Each was checked with single files, and the full unit gate first ran after them. `1d47df94` fixes it.
3. **Three of the cases section 6 moves stayed** in `agent_liveness.test.js` (the mid-task, gone-away and armed-watcher cases). Each also draws the rail, and a `.ts` test cannot import `overlay.js`.
4. `checkProofRequest` with no time now refuses as outside the window. Before, the comparison with nothing passed. Only a JavaScript caller could do it.
5. A heartbeat, activity stamp or printed list read back keeps only fields of the right type. An array, or a printed list without both fields, reads as `null`.
6. `pidAlive` asks `processAlive`, as B55 says. A number too big to be a process id (from a hand-damaged file) now reads as alive; before, as dead.
7. `docs/tests/index.html` lists only `.test.js` files, so the moved cases left it.

## The "can it fail" table

Each change was made in the new module, the named tests run, and the line put back.

| Row | Result |
| --- | --- |
| B2 return a pass from the `cli_secret` case | `auth.test.ts` 3 failed, as expected |
| B4 ask the site rule for any failed check | `auth.test.ts` 2 failed. `request-checks.test.ts` stays green: the change is not in the contract |
| B4 drop `siteOriginAllowed` and pass | `sites_binding` 2 failed |
| B15 compare the library name in lower case | `auth.test.ts` 1 failed. **`catalog_auth` stays green** |
| B15 add `same-site` | `catalog_auth` 3, `library_link_navigation` 1 |
| B15 compare only the token's length | `catalog_auth` 3 |
| B15 accept a missing Origin | `catalog_auth` 1 |
| B17 hand the origin back | `catalog-check.test.ts` 1 failed. **`catalog_auth` stays green**: `index.js` sends no CORS header on a Library route whatever it is handed |
| B18 the presented token in the detail | `catalog_auth` 1 |
| B19 skip the origin check | `sites_binding` 1 |
| B19 `null` equals an empty header | `site-check.test.ts` 1 failed. `sites_binding` stays green: its server has a secret |
| B21 skip the Sec-Fetch look | `summary_routes` 2 |
| B21 skip the raw secret look | `summary_routes` 1 |
| B21 body hash out of the signed text | `proof.test.ts` 5 failed. **`summary_routes` stays green**: it signs with the same function |
| B21 one side of the window | `proof.test.ts` 1 |
| B22 never keep a nonce | `summary_routes` 2, `proof.test.ts` 3 |
| B21 leave `notBeforeMs` out | `summary_routes` 1 |
| B21 pass `headersOnly` before step 1 | `summary_routes` 1 |
| B12 use `===` | `check-parts.test.ts` 1 |
| B6 drop the quoting | `auth.test.ts` 3 |
| B11 headers in the line | `auth.test.ts` 3 |
| B7 write straight to the log | `auth.test.ts` 2 |
| B9 write straight to the log | `auth.test.ts` 1 |
| D1 drop the second half of B47 | `liveness.test.ts` 2 |
| D2 drop the any-age heartbeat from `isListening` | `liveness.test.ts` 1 |
| D4 throw on a folder with no record | `agent-sessions.test.ts` 1 |

## Old against new

The old modules from `1d1468f0` and the new ones, same input, one fixed clock. The scripts are not in the repo.

| What | Count |
| --- | --- |
| Request checks: whole answers | 11,984,260, no difference |
| Request checks: helper log lines | 11,806,206, no difference |
| of which `checkCatalogRequest`, every combination of 8 headers on 7 routes | 11,757,312 answers |
| of which `site.bind` and `review.retire`, every combination, three secrets | 46,656 |
| of which review routes, every pair of faults and 50,000 random | 76,460 |
| of which proof, every pair of faults, and 50,000 random (4,109 passed) | 64,656 |
| Signing: proof vectors and 10,000 random | 10,006 |
| Nine identical refused bodies, with D5 | old 9 lines, new 8 (the expected one) |
| Session sequences | 2,000: 25,099 answers (11,507 errors), 102,483 files byte for byte, wake feeds included |
| Names: 168 folder names, 20,000 random strings | 80,688 answers |
| Command block | 15 |
| Liveness, every combination | 1,728; 16 differ, all D1's |
| `isListening` | 540; 4 differ, all D2's |

Shown to fail: swapping two checks in `site-check.ts` stopped it at `check custom_header` against `check origin`; dropping one character from `cleanName`'s list stopped it at session sequence 4; leaving out `created_at` stopped it at sequence 0. (The fourth stop, `<b>` for `<strong>`, is SV3b's.) Ids the store mints are random and were not compared.

## Proof

- **Baseline**, before any change: `npm run gate:unit`, 4,569 tests, 4,531 pass, 0 fail, 36 skipped, 2 todo.
- **Final** `npm run gate:unit` on `d1ebc30b`: 4,639 tests, 4,601 pass, 0 fail, 36 skipped, 2 todo. About 4 minutes. The skipped cases are the same as the baseline's.
- Browser, Chromium, one command: `catalog_cross_site`, `library_stable_address`, `catalog_library`, `file_origin`, `menubar_summary`, `rail_agent_liveness`. 21 passed, 1 skipped (the screenshot case), 0 failed, 29 seconds, on a bundle built from this code.
- A real server on a temp folder: a `site.bind` with a web Origin got 403 and one line naming `origin`; a takeover of a session whose live monitor had a two-hour-old heartbeat was refused; `session list` passed over a half-made folder.
- `lahe.js serve` processes: 0 before, 0 after.
- Linux, Node 24.24, tests run as an ordinary user.

**Skipped, 36:** 25 pandoc rendering cases (no pandoc 3 here); 5 menu bar app cases (`LAHE_MENUBAR_APP` not set); 3 IPv6 loopback cases; 3 case-insensitive disk cases (`realpath_one_kind` twice, `mount_files` V18).

## Old test cases accounted for

38 move by the spec. 35 moved, into `test/unit/server/`; 3 stayed (departure 3). The other 68 stayed. Edited stayed cases: the hover sentence in `agent_liveness.test.js`; `log_caps_round2`, `summary_routes`, `library_link_navigation`, `session_names`, `handoff_page_names`, `agent_sessions` lost only what moved and the imports that went with it.

## Tests seen red

`check-parts`, `proof`, `auth`, `session-names`, `command-block`, `monitor-files` and `agent-sessions` first failed on the missing module. `catalog-check`, `site-check` and `liveness` were written together with their code and were not seen red first; the table above shows they can fail. D5's case failed with 1,000 lines against 8.

## File calls, before and after

| Path | Old | New |
| --- | --- | --- |
| `liveness`, 10 and 300 sessions | 18 | 15 |
| `isListening`, live monitor | 15 | 8 |
| `writeMonitor`, `touchActivity` | 17 | 17 |
| `openSessions`, 10 sessions | 52 | 41 |
| `openSessions`, 300 sessions | 1,502 | 1,201 |
| 1,000 identical refused bodies, log lines | 1,000 | 8 |

## Lines

| | Files | Lines |
| --- | --- | --- |
| Old | 2 | 1,252 |
| New modules | 10 | 1,085 |
| New TypeScript tests | 10 | 1,601 |

## Follow-ups

- The index page should list `.test.ts` files.
- The Library's presence, its queue and the guard against a second monitor still use 45 seconds (SV5a, SV6 and the CLI slice).

## Not run

- The full browser suite, Firefox and WebKit.
- `npm run gate` (`check:layer` needs the rebuilt `dist/`).
- macOS and Windows. `check:menubar`.

## To delete at cleanup

- `.tsbuild/` and `test-results/` in the checkout (gitignored).
- In `/tmp`, left to the system: `sv3a/` (the comparison scripts, run logs and a copy of `1d1468f0`) and two `lahe-sv3a-smoke-*` folders, besides the temp folders test runs leave.
