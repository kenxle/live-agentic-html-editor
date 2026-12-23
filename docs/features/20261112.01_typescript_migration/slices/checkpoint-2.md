---
read-when: Fixing what checkpoint 2 found, or comparing a later run of the whole suite with this one.
---

# Checkpoint 2: the whole suite in three browsers

## Short version

- **One product fault, and it loses typed words.** A page that has just said it is reloading still reloads if the reviewer starts an edit or a comment in that quarter of a second. A cut-off edit is stored as `ready`, so the agent gets it. It happens in all three browsers, and `origin/main` at `c24e27d0` has it too.
- One Chromium failure and three Firefox failures come from that reload. Two of the four lose words to the product fault. Two are only the tests' own doing: they date a page 10 seconds ahead, which makes the layer reload it once.
- One Firefox failure is a tab that closed without giving the review back. `origin/main` does it too.
- The two unit failures are because this machine runs as root.
- WebKit had no failures.

## What was run

Commit `9a376004d6cdea994059f360cc0541c4371b74dc` (`ts/b9c-window`), on a 4-core, 15 GB Ubuntu 24.04 machine, as root, with Node 24.24.0 and pandoc 3.6.4. `check:layer` said both bundles are current. The runs went one after another with 4 workers.

| Run | Passed | Failed | Skipped | Did not run | Flaky | Wall time |
| --- | --- | --- | --- | --- | --- | --- |
| `gate:unit` (6,007 tests, lint passed) | 5,994 | 2 | 11 | 0 | 0 | 4 min 21 s |
| Chromium | 1,109 | 1 | 8 | 0 | 0 | 15 min 10 s |
| Firefox | 1,097 | 4 | 16 | 1 | 0 | 17 min 27 s |
| WebKit | 1,103 | 0 | 15 | 0 | 0 | 19 min 35 s |

Processes with both `lahe.js` and `serve` in their command line: 0 before and 0 after every run.

## Failures, worst first

### 1. An edit is cut short by a reload (Chromium)

`probable_place.spec.js:518`, "an edit in the same situation stays lost". It failed with "the hand edit landed as a record".

**Verdict: a fault in the code.** The test's future-dated file is what set the reload off.

**Where.** `src/browser/review-layer/review/reload/page-reloader.ts`. `decide()` (line 90) asks `isBusy()`, says the page is reloading, and starts a 250 ms timer (line 97). `leave()` (line 100) then reloads without asking again.

**How it is known.**

- The trace shows the edit box holding `W`, `War`, `Warm`, then the edit closed, then the page loading again. The stored record said the reviewer had removed " up before every session.".
- A probe started an edit as soon as the page said it was reloading, and typed one sentence. In every browser the page reloaded once, and the stored edit was `ready` with only the first words (`Warm up`, `Warm up b` or `Warm up before`). A comment was left a `draft` with its first words.
- The probe gave the same result on `origin/main`.

**Again.** Alone: 1 of 3 failed. In 8 more runs of the file: 0 failed. On `origin/main`: 0 of 11. The probe fails the same way every time on both.

**What a person meets.** The agent rebuilds the page while the reviewer is reading it. The reviewer presses the edit shortcut just as the page goes. The agent is then asked to delete most of a sentence.

**Smallest fix.** In `leave()`, ask `busy()` first. If busy, keep the reload pending, put the status line back and arm the wait again.

**Test that would show it.** In the reloader's unit tests: `isBusy` is false at `decide()` and true before the notice timer ends. `location.reload` must not be called until it is false again. In a browser: rebuild the page, wait for the reload notice, type an edit, and read the whole sentence back from the record.

### 2. A comment is left unsent by the same reload (Firefox)

`probable_place.spec.js:439`, "a guess on a whole section washes nothing". It waited 10 seconds for the comment to be `ready`.

**Verdict: the same fault in the code, set off the same way.** The trace shows the comment's words being typed, the page loaded again 74 ms later, and Cmd-Enter pressed after that, on the new page.

**Again.** Alone: 0 of 3 failed. **Fix and test:** as above, with a comment box.

### 3 and 4. The deck reloads while it is being read (Firefox)

`reveal_deck.spec.js:967` and `:1022`. Both failed with `window.LAHE is undefined` inside `readTwice`.

**Verdict: a fault in the tests.** `write()` in the spec dates the file 10 seconds in the future. It assumes that a page opened on that file stays loaded.

**How it is known.** A page with no version tag reloads once when its file is newer than the page's own request (`page-version.ts`, line 76). That is by design. Both traces show a second load of the deck about 1.75 seconds after the first answer from the helper, which is the 1.5 second wait and the 250 ms notice. `readTwice` was still polling. A probe confirmed it in all three browsers: an untouched page dated 10 seconds ahead loads once more, and one dated 5 seconds back does not. Whether the test meets the reload depends on whether the deck's second reading comes first.

**Again.** Alone: 0 of 3 failed, the whole file each time.

**Smallest fix.** Date the file that is in place before `goto` in the past, and only later rebuilds ahead of it. `probable_place.spec.js` needs the same in `rebuild()`.

**Test that would show it.** Open the fixture, wait 4 seconds after the first helper answer, and count one load.

**Others to look at.** 16 specs call `utimesSync`, several with a time ahead of the clock. Any of them can meet this extra reload. They were not checked one by one.

### 5. A closed tab does not give the review back (Firefox)

`window_goodbye.spec.js:127`. The next window was refused.

**Verdict: this browser build, most likely. The cause is not proved.** It is not new.

**How it is known.** The second window was refused every time it asked, for 2.4 seconds, so the release never reached the helper. This is not a slow release losing a race. A probe noted what the closing tab did. In 9 of its 10 refusals on the branch, and 5 of 6 on `origin/main`, `pagehide` ran but no release call was noted. In the other one the release was called and got no answer. So Playwright's Firefox seems to take the tab down before the page's `pagehide` work is done. A note lost with the tab would look the same.

**How often.**

| Run | This branch | `origin/main` |
| --- | --- | --- |
| The test, 20 times with 1 worker and 20 with 4 | 5 of 40 failed | 0 of 40 |
| The probe, 60 times | 10 of 60 refused | 6 of 60 refused |
| The file alone, 3 times | 0 failed | 0 failed |

The test's own numbers look worse on the branch, but the probe shows the fault on both. The difference is not enough to call a change either way.

**What a person may meet.** If real Firefox does this too: close a tab, open the page again, and be told that another window has the review, for up to the 30 second clock. Worth one try by hand on a Mac.

**Smallest fix.** None in the code until it is seen outside Playwright. In the test, leave the page by going to another address, which also fires `pagehide`. That has not been tried.

**Test that would show it.** The same test with `--repeat-each=40` in Firefox.

### 6 and 7. Two unit tests that need a file they cannot read

`test/unit/server/sites/heal.test.ts`, "a page that cannot be read once stable", and `test/unit/sites_styles.test.js`, "an error while answering a style is a 404".

**Verdict: this machine.** The tests take read permission away, and root reads the file anyway. Each file failed 3 of 3 runs, on the branch and on `origin/main`. Run without the two capabilities that let root read anything, all 25 tests in the two files passed on both.

**Smallest fix.** Skip the two, with that reason, when the process can still read the file after `chmod`.

## Ten slowest Chromium spec files

Each time is the sum over the file's tests. Four workers run at once, so these add up to more than the wall time.

| Spec file | Tests | Time |
| --- | --- | --- |
| `free_writing_seams.spec.js` | 28 | 402 s |
| `style_switcher.spec.js` | 30 | 185 s |
| `large_review.spec.js` | 33 | 145 s |
| `page_messages.spec.js` | 8 | 101 s |
| `free_writing_flow_fix_rail.spec.js` | 8 | 100 s |
| `free_writing_line_lifecycle.spec.js` | 14 | 90 s |
| `change_highlight.spec.js` | 4 | 83 s |
| `no_duplicate_text.spec.js` | 8 | 76 s |
| `choice_buttons.spec.js` | 10 | 75 s |
| `graceful_failure.spec.js` | 7 | 72 s |

## Tests that skip in every browser

| Test | Why |
| --- | --- |
| `bfcache_restore.spec.js:70`, Back restores the page | All three browsers loaded a fresh page instead of restoring it, so the path was not tested. |
| `editing_commit_outside.spec.js:135`, dragging the root scrollbar | The scrollbar is an overlay, so there is no gutter to press on. |
| `catalog_page.spec.js:787`, screenshots | Only with `LAHE_SHOTS=1`, on Chromium. |
| `choice_style.spec.js:184`, screenshots | Only with `CHOICE_SHOTS` set. |
| `library_stable_address.spec.js:238`, screenshots | Only with `LAHE_SCREENSHOT_DIR` set. |
| `zoom_viewer.spec.js:500`, screenshots, light and dark (2 tests) | Only with `LAHE_ZOOM_SHOTS=1`. |

The bfcache skip is the one that leaves a product path untested anywhere.

The 11 unit skips: 5 need a test build of the Mac menu bar app, 3 need a disk that ignores case, and 3 need an IPv6 loopback.

The one Firefox test that did not run is `probable_place.spec.js:518`, which follows failure 2 in a file that runs in order.

## What was not run

- `check:menubar`, and anything on macOS or Windows.
- The full suite on `origin/main`. Only the failing files and the probes ran there.
- Real Firefox or Safari by hand.

## Choices made without asking

- The suite ran as root, as the machine is set up. Only the two unit files were also run without root's right to read anything.
- Playwright's first download address was blocked. All three browsers installed from its other address.
- `getent` already answered for `.localhost` names once `libnss-myhostname` was installed, so `/etc/nsswitch.conf` was not changed.
- Two short probe specs were written to prove failures 1, 3, 4 and 5. They are not committed.

## To delete at cleanup

- `test/browser/zz_probe_c2.spec.js` and `test/browser/zz_probe_goodbye.spec.js`, in the checkout and in the second worktree.
- The second worktree, `lahe-main`, at `c24e27d0`, beside the checkout.
- The pictures under `docs/features/` that the runs rewrote. None are committed.
- The session's scratch folder: logs, Playwright output, traces and the pandoc package.
