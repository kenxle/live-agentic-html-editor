---
read-when: Fixing what checkpoint 2b found, or comparing a later run of the whole suite with this one.
---

# Checkpoint 2b: the whole suite in three browsers

## Short version

- **No failure here loses a reviewer's words.** The reload fault checkpoint 2 found is fixed: `page-reloader.ts` now asks whether the reviewer is busy again before it reloads. None of checkpoint 2's browser failures came back.
- **One small miss in the code.** In WebKit, one mouse move with an edit open reads 14 blocks' markup, where the limit is 10. `origin/main` does it too.
- **One thing worth a look, found through a failing test.** In WebKit, the edit bar can cover the line just opened with Enter for a moment.
- **The other browser failures are faults in the tests.** Several wait on time: a clock minute, a one second typing pause, a slow frame.
- **The highlight host test fails every time in all three browsers.** It still expects what commit `68a304ac` removed on purpose.
- The two unit failures are because this machine runs as root.

## The commit

`791279b95cd38915af35b7318d897f1725cdead0`: the brief on top of `13bc8364`, which is `origin/main` at `29885700` joined with the rebuilt editor.

A 4-core, 15 GB Ubuntu 24.04 machine, as root, with Node 24.24.0, Playwright 1.62.1 and pandoc 3.6.4. `check:layer` said both bundles are current. The runs went one after another with 4 workers.

## The four runs

| Run | Passed | Failed | Skipped | Did not run | Flaky | Wall time |
| --- | --- | --- | --- | --- | --- | --- |
| `gate:unit` (7,005 tests, lint passed) | 6,992 | 2 | 11 | 0 | 0 | 6 min 23 s |
| Chromium | 1,244 | 2 | 8 | 6 | 0 | 17 min 29 s |
| Firefox | 1,232 | 4 | 18 | 6 | 0 | 22 min 23 s |
| WebKit | 1,208 | 9 | 18 | 25 | 0 | 30 min 35 s |

Processes with both `lahe.js` and `serve` in their command line: 0 before and 0 after every run.

The tests that did not run follow a failure in a file that runs in order. All of them ran afterwards and passed, except the two `large_review` cases that fail (failures 1 and 9).

## How often each failed

"Alone" is the whole spec file by itself, three times. "Main" is the same on `origin/main` at `29885700`.

| # | Test | Full run | Alone | Main | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | `large_review.spec.js:970`, ten mouse moves | not reached | WebKit 3 of 3 | 3 of 3 | code |
| 2 | `free_writing_host.spec.js:235`, a rich drop | WebKit | 0 of 3 | not run | test |
| 3 | `highlight_page.spec.js:168`, one host | all three | 3 of 3 in all three | 3 of 3 in all three | test |
| 4 | `zoom_viewer.spec.js:448`, page not written to | WebKit | WebKit 3 of 3 | 3 of 3 | test |
| 5 | `start_and_stop.spec.js:1025`, the reader sends a comment | Firefox | Firefox 0, WebKit 2 of 3 | 2 of 3 | test |
| 5 | `start_and_stop.spec.js:1526`, a comment with Hold on | Firefox, WebKit | Firefox 0, WebKit 1 of 3 | 1 of 3 | test |
| 6 | `start_and_stop.spec.js:490`, a style lands late | WebKit | WebKit 1 of 3 | 1 of 3 | test |
| 6 | `start_and_stop.spec.js:501`, a reader who scrolled | WebKit | WebKit 1 of 3 | 3 of 3 | test |
| 7 | `graceful_failure.spec.js:410`, one id on two elements | Chromium, Firefox | 0 of 3 in both | not run | test |
| 7 | `graceful_failure.spec.js:826`, a refusal | passed | Firefox 1 of 3 | not run | test |
| 8 | `live_chart_observer.spec.js:156`, teardown | WebKit | WebKit 2 of 3 | 3 of 3 | test |
| 9 | `large_review.spec.js:938`, ten keys | WebKit | 0 of 3 | not run | test |
| 10 | `reverted_edit.spec.js:333`, a rewritten passage | WebKit | 0 of 3 | not run | test |
| 11 | two unit tests | both | 3 of 3 | 3 of 3 | this machine |

## Failures, worst first

### 1. A mouse move reads 14 blocks' markup (WebKit)

"markups read by one move, of 3 3 3 3 3 3 3 3 14 4", limit 10. The move is left of the column, 300 px down.

**Verdict: a fault in the code, a small one.**

**Where.** `src/browser/review-layer/editing/gap-finder.ts`: `gapAt` (line 83) climbs from the pointer through the blocks above it. For each, `leafAfter` (line 94) and `visibleAfter` (line 36) read markup again.

**How it is known.** A stack was taken at each read: all of them come from `gapAt`, through `leavesAfter` and `wordsOf`. In Chromium the same move reads exactly 10, so it passes with nothing to spare. In WebKit the page lays out differently and the walk climbs further. From reading the code, the walk asks for a block's words again that it has just read; this was not measured block by block. The walk stops at the top of the window, so it does not grow with the page.

**It also hides tests.** The file runs in order, so 21 cases after this one do not run in WebKit. Run without this case and failure 9, the other 43 passed.

**Smallest fix.** Remember each leaf's answer for the length of one `gapAt` call.

**Test that would show it.** This one, in WebKit.

### 2. A drop lands on Lahe's own bar (WebKit)

The dropped words never arrived: `"Drop here:"` for `"Drop here: Dropped bold"`.

**Verdict: a fault in the test.** It assumes that the end of the new line is not under anything as soon as the line is typed.

**What it raced with.** The edit bar moving out of the way. The test drops at a point on the screen. When that point is the bar, `drop` in `open-edit.ts` (line 283) finds no place in the run and does nothing.

**How it is known.** A probe noted what was under the point. 19 of 60 drops failed, and in each the point was on `lahe-surface-root`. A picture showed the edit bar over the new line. In 30 more tries the line was covered at once in 5 and after 2.5 seconds in none. Chromium: 0 of 30.

**What a person meets.** Press Enter and type, in Safari, and the line may be hidden under the bar for a moment. It clears by itself. Safari itself was not tried.

**Smallest fix.** Wait until the point at the end of the run belongs to the run, then drop. Not tried.

**Test that would show it.** This one with `--repeat-each=60` in WebKit. If the bar should never cover the line, a new case that asks this right after Enter.

### 3. The highlight host is not made again (all three)

`expected true, received false` at `got.renewed`.

**Verdict: a fault in the test.** It assumes that a host the page removed is replaced by a new one, and that a stranger's element with that id is refused. Commit `68a304ac`, "Keep one host", removed both from `protection/surface.ts` (line 84): the first host is now the only one, and `surface-keeper.ts` puts it back. The browser spec was not updated.

**Again.** Every time, on both commits.

**Worth knowing.** With the refusal gone, a page that already holds an element with id `lahe-surface-root` now gets a second one without a word.

**Smallest fix.** Expect `renewed` to be false and drop the `thrown` and `hosts` checks. A copy with that change passed 6 of 6 in each browser.

### 4. The zoom viewer test counts Lahe's own style (WebKit)

One `childList` record on `HEAD`.

**Verdict: a fault in the test.** It assumes Lahe has finished loading when the watching starts.

**What it raced with.** The first paint of marks after settling. The added node is `style#lahe-highlight-styles`, marked as Lahe's own, added by `repaintOpen` from `afterSettled` about 2.8 seconds into the page. It was not there when the watching began.

**How often.** Every run of the whole file. Run alone (`-g`), it passed 9 of 9.

**Smallest fix.** Wait for `window.__lahe.settled()` before watching, or leave out nodes marked `data-lahe`. Not tried.

**Test that would show it.** This one, the whole file, in WebKit.

### 5. Two load tests compare the clock (Firefox, WebKit)

`after piece N`: one card reads `12:42 AM` and the other `12:43 AM`. Nothing else differs.

**Verdict: a fault in the test.** `atTheEnd` in the spec compares each card's words, and those hold the time the comment was made. `atEveryPiece` makes the comment again at every piece, so the test fails when a clock minute turns during it.

**How it is known.** A 61 second wait after the first reading made it fail at piece 0 in Chromium. With the times replaced by a fixed word, the same waiting copy passed.

**Smallest fix.** In `cardsIn`, replace `\d{1,2}:\d{2}\s?[AP]M` before comparing.

**Test that would show it.** The waiting copy above.

### 6. A pending style stops animation frames (WebKit)

`:490` timed out "waiting in the page for the page to settle". `:501` ran out its 90 seconds in `page.mouse.move`.

**Verdict: a fault in the test.** It assumes that the page draws frames while a stylesheet is still on its way. `pollPage` polls on animation frames.

**How it is known.** At the timeout, `settled()` was already `true`, the style link had no sheet, and no animation frame fired in 2 seconds. 5 of 30 repeats failed this way. With the wait polling every 100 ms, 30 of 30 passed. That `:501` has the same cause is inferred: no probe was run on it.

**Perhaps worth a look.** Whether Safari also shows nothing while an installed style is slow to arrive. Not tried.

**Smallest fix.** For `:490`, wait with `{ polling: 100 }`. For `:501`, the scroll needs a way that does not wait for a frame. Not tried.

### 7. A rebuilt file dated ahead reloads the page twice (Chromium, Firefox)

`:410`: `page.reload` was aborted (`net::ERR_ABORTED`, `NS_BINDING_ABORTED`). `:826`: `window.__lahe is undefined` while waiting for the refusal.

**Verdict: a fault in the test.** `rebuild` in the spec dates the file 10 seconds ahead. It assumes the page then loads once. A file newer than the page's own request is loaded once more, which is by design (`page-version.ts`). Checkpoint 2 found the same in two other specs.

**What it raced with.** That second reload.

**How it is known.** The traces show a second load nobody asked for. A probe of `:410` found the reload pending, or the page going away, just before the test's own reload. With the file dated at the present time, `:410` passed 16 of 16 in Chromium and 8 of 8 in Firefox.

**Smallest fix.** `const later = new Date();` in `rebuild`.

### 8. A quiet pass is read too late (WebKit)

`expected true, received false` at `quietPassPending()`.

**Verdict: a fault in the test.** It assumes less than 250 ms passes between the last redraw and the next call into the page. `redrawFrames` ends one frame after the last change.

**How it is known.** In 80 tries, the pass was always pending when read in the same turn. It was gone at the next call only when the frames were slow (5 frames took 690 to 910 ms, against about 240).

**Smallest fix.** Read pending, call teardown and read again in one `evaluate`. Not tried.

**Test that would show it.** `--repeat-each=15` on the file in WebKit.

### 9. Ten keys read 12 markups (WebKit)

`markups: 12` for 10.

**Verdict: a fault in the test.** It assumes less than a second passes between the priming keystroke and the ten keys. After a second, the edit history takes a new undo step (`TYPING_BURST_IDLE_MS`, `step-history.ts`), and that reads the markup.

**What it raced with.** That one second timer, on a machine running several 10,000 element pages.

**How it is known.** With 16 copies on 4 workers, all 16 failed, with 1 or 2 extra reads, each from the step history. With a 1.2 second wait before the keys, both Chromium and WebKit read 12.

**Smallest fix.** Reset the count after the first of the ten keys, or type the priming key and the ten in one call. Not tried.

### 10. A handled edit is reopened for its missing stamp (WebKit)

`Expected: "handled", Received: "ready"`.

**Verdict: a fault in the test.** `handledEdit` rebuilds the page without the `data-lahe-id` stamp, then answers. The test assumes no later load sees that build with the answer in hand.

**What it raced with.** The answer against the page's loads. When a load comes after it, the page check reopens the item, as designed.

**How it is known.** It failed once in 38 more runs. The item held "Reopened by the page check: the change landed but the data-lahe-id stamp did not reach the source", at revision 2. The revert count was 0, so it was not the revert check.

**Smallest fix.** Have `handledEdit` write the stamp onto the block it rebuilds. Not tried.

**Test that would show it.** Reload once after `handledEdit` and read the state.

### 11. Two unit tests that need a file they cannot read

`test/unit/server/sites/heal.test.ts`, "a page that cannot be read once stable", and `test/unit/sites_styles.test.js`, "an error while answering a style is a 404".

**Verdict: this machine.** The tests take read permission away, and root reads the file anyway. Each failed 3 of 3, on both commits. Without the two capabilities that let root read anything, all 25 tests in the two files passed on both. Checkpoint 2 found the same.

**Smallest fix.** Skip the two, with that reason, when the file can still be read after `chmod`.

## Ten slowest Chromium spec files

Each time is the sum over the file's tests. Four workers run at once, so these add up to more than the wall time.

| Spec file | Tests | Time |
| --- | --- | --- |
| `free_writing_seams.spec.js` | 28 | 405 s |
| `large_review.spec.js` | 45 | 216 s |
| `style_switcher.spec.js` | 30 | 212 s |
| `start_and_stop.spec.js` | 58 | 203 s |
| `page_messages.spec.js` | 8 | 102 s |
| `free_writing_flow_fix_rail.spec.js` | 8 | 98 s |
| `free_writing_line_lifecycle.spec.js` | 16 | 92 s |
| `edit_words_kept.spec.js` | 78 | 83 s |
| `change_highlight.spec.js` | 4 | 83 s |
| `no_duplicate_text.spec.js` | 8 | 83 s |

## Tests that skip in every browser

| Test | Why |
| --- | --- |
| `bfcache_restore.spec.js:70`, Back restores the page | The browser loaded a fresh page instead of restoring it, so the path was not tested. |
| `editing_commit_outside.spec.js:135`, dragging the root scrollbar | The scrollbar is an overlay, so there is no gutter to press on. |
| `catalog_page.spec.js:787`, screenshots | Only with `LAHE_SHOTS=1`, on Chromium. |
| `choice_style.spec.js:184`, screenshots | Only with `CHOICE_SHOTS` set. |
| `library_stable_address.spec.js:238`, screenshots | Only with `LAHE_SCREENSHOT_DIR` set. |
| `zoom_viewer.spec.js:500`, screenshots, light and dark (2 tests) | Only with `LAHE_ZOOM_SHOTS=1`. |

The bfcache skip is the one that leaves a product path untested anywhere.

The 11 unit skips: 5 need a test build of the Mac menu bar app, 3 need a disk that ignores case, and 3 need an IPv6 loopback.

## What large_review measures

`large_review` prints none of its numbers when it passes. These come from an uncommitted copy of the spec with a line added before each check, run by itself.

| Measure | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| Longest task in each of three loads (limit 100 ms, best of three) | 98, 100, 80 ms | not measured | not measured |
| Typing in an edit, 10 keys: card repaints, Done refreshes, Send searches | 20, 0, 0 | 20, 0, 0 | 20, 0, 0 |
| Typing in a comment box, 10 keys: the same three | 20, 0, 0 | 20, 0, 0 | 20, 0, 0 |
| One commit: card repaints, Done refreshes, Send searches | 2, 1, 0 | 2, 1, 0 | 2, 1, 0 |
| Long tasks of 50 ms or more while typing or committing | none | not measured | not measured |

- Firefox and WebKit have no `longtask` entry, so they read none.
- The load's longest task, 80 to 100 ms, passes the spec's limit and is over the 50 ms in `CLAUDE.md`.

## What was not run

- `check:menubar`, and anything on macOS or Windows.
- Real Safari or Firefox by hand.
- The full suite on `origin/main`. Only the files that failed every time ran there, with `start_and_stop` and `live_chart_observer`.
- Most of the fixes above. Those tried are marked, each on an uncommitted copy of the spec.

## Choices made without asking

- The suite ran as root, as the machine is set up.
- `getent` answered for `.localhost` names once `libnss-myhostname` was installed, so `/etc/nsswitch.conf` was not changed.
- pandoc 3.6.4 was installed over the machine's 3.1.3, the same version checkpoint 2 used.
- The unit failures were run a fourth time without root's right to read anything.
- Short probe specs were written to prove causes. None are committed.

## To delete at cleanup

- `test/browser/zz_probe_*.spec.js` and `test/browser/zz_fix_*.spec.js` on the test machine.
- The second worktree at `29885700`, in the session's scratch folder.
- The rest of that scratch folder: logs, scripts, Playwright output, traces and the pandoc package.
- The pictures under `docs/features/` that the runs rewrote. None are committed.
