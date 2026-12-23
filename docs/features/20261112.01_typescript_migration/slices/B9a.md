---
read-when: Reviewing or merging slice B9a (reloading a rebuilt page) of the TypeScript migration, or starting B9b or B9c.
---

# B9a: reloading a rebuilt page

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then.
- **Two browser specs were edited, which the spec did not expect.** See departures. Please agree to them.
- **`reveal_deck.spec.js` line 577 ("keys typed into each of the rail's four fields") fails on the branch start's bundle too.** It is not this slice's.
- The commits end with the line the brief gave.

## Outcome

Eight modules under `src/browser/review-layer/review/reload/`, registered as `LAHE.reloadParts`, decide when a rebuilt page reloads and what it keeps for the next load. `sync.js` calls `createPageReloader` and lost its own copies: 4,043 to 2,717 lines. D1, D2 and D3 are in.

## What a person or an agent will notice

A page with no version tag that was rebuilt before its first poll now reloads once, where it stayed old (D1). Nothing else.

## Departures from the spec

| Departure | Why |
| --- | --- |
| `test/browser/auto_reload.spec.js`: one case dates its own page's build one second in the past | The spec's helper stamps builds 10 seconds ahead. Under D1 the second page reloaded once before the case watched it |
| `test/browser/change_highlight.spec.js`: the first build of each case is written with no forward stamp (`writeFirst`) | The same. Two cases failed; rebuilds are still stamped ahead |
| Window, document and element parameters are small structural interfaces, generic where an element comes back, not `Window`, `Document`, `Element` | A unit test cannot build the DOM types without a cast. Each module's test file proves that the real DOM types fit |
| `TabMemory` also has `has`, and `createTabMemory` takes `maxLength` | The reading place must tell "no marker" from "a bad one", which hands scrolling back. The snapshot has a byte cap |
| Also exported: `tabStorageOf`, `storedObject` (`tab-memory.ts`), `isTooLongToScan` (`block-scan.ts`) | `page-version.ts` reads the tab's storage; the snapshot must know that a page was scanned only in part |
| `restoreRailAfterReload` answers `RestoredRail`, whose `tab` may be `null` | The old code passed `null` for a missing tab |
| A page over 12,000 block tags stores no snapshot | Y92's "is not compared". A list cut there would mark the blocks past the cut as new |
| `blockCandidates` gives at most 4,001 leaf blocks | Callers tell "too big" from the length, as before. The cap now counts leaf blocks, not containers too |
| A callback that throws in `onPageChanged` no longer cancels the reload; `stop()` also clears the 250 ms notice timer | The spec's rules for every module |
| `steady-page`'s `stop()` removes its capture listeners | The old code left the key and press listeners bound |
| `test/unit/viewport_reload.test.js` and `page_version.test.js` are unchanged, though their 7 cases have new ones | Nothing may be deleted from the shell, and they still pass. See the last section |

Names gone from `LAHE.sync`: `BLOCK_SNAPSHOT_VERSION`, `RELOAD_REASON`, `snapshotPayload`. Every other name is there.

## Findings

- **A file time in the future reloads each tab once** (the spec's D1 rule). Real files can have one: a copy that kept a skewed time.
- **The paint side of "every block moved" is unchanged.** `index.js` calls `blockPath` once per changed block, which walks the siblings each time. "One count of siblings per parent" reaches only the snapshot writer. `createPathReader` is there for B11 or B12 to use.
- **Stored values that no version of Lahe writes are read differently:** a block offset stored as text is ignored; rail fields of the wrong kind come back `null`, not passed through; a snapshot text that is not text reads as empty.
- **A block snapshot is now refused after back or forward** (Y87). The old code used it.

## What B9b starts from

- `sync.js` requires `./reload_parts.js` and puts every reload export on `LAHE.sync`.
- `reloader.noteTargetMtime(value)` takes the poll's file time; `reloader.report()` is the four reload fields of `status()`; `reloader.stop()`.
- A module of `sync/` may import from `reload/`. No module of `reload/` imports from `sync/`.
- The why is in `docs/ongoing/code/browser-review-layer-sync.md`; B9b and B9c add their sections.

## Proof

One Linux machine, Node 24, Chromium.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change | 5,008 tests: 4,964 passed, 2 failed, 36 skipped, 6 todo |
| `npm run gate:unit`, final source | 5,035 tests: 4,991 passed, 2 failed (the same two), 36 skipped, 6 todo; lint passed; no helper left running |
| `auto_reload` | 7 passed |
| `page_messages`, `status_truth` | 11 passed |
| `large_review` | 13 passed |
| `change_highlight` | 4 passed |
| `steady_reload`, `reveal_deck` | 17 passed, 1 failed (`reveal_deck` 577, also on the old bundle) |
| `style_switcher`, `paragraph_break`, `rebuild_not_the_agents_job` | 38 passed |
| Other specs that stamp file times (17 files, beyond the list) | 101 passed, 1 skipped |

The two unit failures, both runs: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line, not silence" (tests run as root).

After the final unit gate only two browser spec files changed; `browser_specs_load.test.js` was run again and passed.

`lahe` helpers running before and after: 0 and 0.

The new `large_review` case was seen to fail with the scan reading a container's words (560 containers read).

## The old code against the new

The old side is `f66704d1`, the branch's start. The scripts are outside the repository.

| Run | Size | Differences |
| --- | --- | --- |
| Blocks and words on random trees | 2,000 trees, 5,165 blocks, 60,395 paths | 0 |
| Excluded words, changed indexes, counters on random list pairs | 20,000 pairs, 84,709 blocks judged | 0 |
| What is stored, byte for byte, with where the page scrolled | 261 saves | 0 |
| Stored values, good and bad, written by either side and read by both | 532 reads | 24, all listed in findings: 14 back or forward, 10 odd values |
| Every page under `test/fixtures/` in Chromium, at three scroll positions | 61 pages, 3,321 blocks, 183 reloads | 0 |

The first run found two faults in the new code, since fixed with tests: a scroll position that is no number was saved as 0, and an empty stored value changed the browser's scroll mode.

It can fail: with containers returned as blocks, the script stops at tree 1.

**Page reads for the writing half of one reload**, on 10,092 elements (2,800 leaf blocks):

| | Text reads | Attribute reads | Time, one run |
| --- | --- | --- | --- |
| Old | 6,720 | 97,440 | 37 ms |
| New | 2,800 | 16,240 | 16 ms |

## Tests seen failing first

Each new module suite failed because its module did not exist, except `tab-memory` and `rail-marker`, whose modules were written before the first run. The two fixes from the comparison were seen red.

## Old test cases

39 cases have new homes under `test/unit/browser/review-layer/review/`: 21 from `block_changes` (1 stays), 4 from `rail_reload_state` (3 stay), 7 from `target_mtime` (10 stay), 5 from `viewport_reload` and 2 from `page_version`. One assertion changed: saving a `null` rail state is refused by the types now.

## Not verified

Firefox, WebKit, the rest of the browser suite, `check:layer`, `check:menubar`, nothing on a Mac. D1 in a real browser has only the two specs that tripped on it. Nobody used a page by hand. Nothing drawn changed, so there are no pictures.

## Line counts

| | Lines |
| --- | --- |
| `sync.js` before and after | 4,043 and 2,717 |
| The eight modules | 1,064 |
| `src/layer/reload_parts.js` | 17 |
| New unit suites and their fakes | about 1,400 |

## Follow-ups

- The two `reveal_deck` rebuild cases still stamp their first build ahead, so each reloads once before it begins. They pass.
- Find out why `reveal_deck` 577 fails.

## To delete at cleanup

- `test/unit/viewport_reload.test.js`: its five cases are in `reading-place.test.ts`.
- `test/unit/page_version.test.js`: its two cases are in `page-version.test.ts` and `page-reloader.test.ts`. It also drives the whole client, so keep it until B9c if that is wanted.
- `test-results/`: Playwright output.
