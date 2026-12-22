---
read-when: Reviewing or merging slice B5a (protection and the shared page reading) of the TypeScript migration, or starting B5b.
---

# B5a: protection and the shared page reading

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/lahe-layer.js`.** The branch carries no `dist/` change, so `check:layer` fails until then.
- **Read these line by line** (spec section 11): `renew` in `page-reading.ts` (N1 to N6), and `protect.ts` (G7, G14). Add `isUnsure` in `protect.ts`: it is not in the spec, and Departures says why it is there.
- **Run Firefox and WebKit** on the specs of section 8. Carets and `selectionchange` differ between browsers, and only Chromium was run.

## Outcome

`src/layer/protect.js` (1,199 lines) is now seven modules (804 lines) under `src/browser/review-layer/protection/`. Four of them register as `LAHE.protect`; the old path forwards. A replay pass keeps its reading of the page across its own writes, and the run matcher stops when it has enough blocks. `src/layer/replay.js` is still the old script. Its one change is that it subscribes to `protect.onRelease` when it loads.

## What a person or an agent will notice

- Typing in a long free-written edit costs the same at block 40 as at block 1.
- A replay pass that puts many edits back reads the page once, not once for each edit.
- An empty heading or list the reviewer had just started comes back as a heading or a list after a redraw. It came back as a paragraph (Departures).
- Nothing else is meant to differ.

## What a pass and a key read

A simulated page of 10,002 elements, old code (`551698ec`) and new.

| Operation | Old | New |
| --- | --- | --- |
| Find 300 records while 50 of them are written, in page calls | 1,530,555 | 30,305 |
| Match ten one-block runs, in page calls | 201,060 | 140 |
| Ten keys in an edit of 40 blocks (Chromium): blocks whose markup is read | 40 | 1 |

## Departures from the spec

| Departure | Why |
| --- | --- |
| An edit has a flag, `isUnsure`. After a check that did not end well, or with a block off the page, the next check reads every block | Without it G28 can lose words. The edit is off the page, a block of it changes, the repair finds no anchor, and the changes are used up. When the edit is back, that block counts as untouched and the page's words stand in place of the reviewer's. Found by re-reading; pinned in `protect_reads.test.js` |
| `snapshotAfterTyping` takes a function that gives the touched blocks, and answers whether the edit is still on the page | Taking the browser's list of changes empties it. For a key typed elsewhere the list has to stay, and a block taken off the page in the same moment has to be repaired by the guard itself |
| An empty or refused run block keeps its own tag (G19). The old code always made a `p` | This is the spec. The old code meant to do it too, but asked `writeBlock(tag, "")`, which refuses every empty block. It is a visible difference that section 7 does not list |
| `Touched` is a set of `Node`, not of `Element` | It holds every node passed on the way up from a change |
| `RunEntry.tag` is the element's `tagName` as it is, not in lower case | The stand-ins of `protect_vocabulary.test.js` have no `tagName` |
| `putBlockBack` takes an `Element`; `caret-offset.ts` also exports `textLengthOf` and `focusOn` | No cast is allowed, and both snapshots need them |
| `BlockSnapshot.caret` is read-only | A new caret makes a new snapshot, as for a run |
| The rings of a reading are forgotten when an element came or went | N3 does not name them, and B4's finished code keeps them |
| The `large_review` case types one key before it counts | The first key of a burst copies the whole run into the editor's undo history, once (`editing.js`, B11's) |
| The random comparisons are in `support/reading-comparison.ts` and `support/leaves-comparison.ts` | The full-size runs use the same code as the tests |

**Kept as it was, though it looks wrong:** a caret that sits in an element and not in its text counts as the end of the text; and a single block that is whole but has lost its caret still sets `pageSaid` to its own words when it is put back. The second can show a conflict that is not one. Both are in Follow-ups.

## Proof

One Linux machine with 4 cores, Node 24.24.0, Chromium, tests run as an ordinary user. The final checks ran on a clean copy of the final code commit (`7e457590`).

| Check | Result |
| --- | --- |
| `gate:unit` before any change (`551698ec`) | lint passed; 4,603 tests: 4,567 passed, 0 failed, 36 skipped; 191 s |
| `gate:unit` on the final code | lint passed; 4,632 tests: 4,596 passed, 0 failed, 36 skipped; no helper left running; 220 s |
| The 14 specs of section 8 for B5a, Chromium, one command | 126 passed, 0 failed, 0 skipped; 95 s |
| `lahe.js serve` processes before, after the unit run, after the browser run | 0, 0, 0 |

The two halves of the gate (`lint`, `test:unit`) ran side by side, both times.

**Typing in an edit on the large page** (`large_review.spec.js`, limit 100 ms), longest task in three runs, the machine otherwise idle: 63, 63 and 61 ms before; under 50, 56 and under 50 ms after (the browser reports no task under 50). The counts are the same: 20 card repaints, 0 Done refreshes, 40 Send button repaints.

**Loading the large review** (limit 1,200 ms), longest task, ten samples of each, old and new in turns: median 811 ms before (690 to 1,187), 733 ms after (614 to 905). Single runs of both, old and new, also came near 1,100 ms on this machine, so the case can come close to its limit here.

## The two comparisons of N9

| Comparison | Size | Differences | With a rule broken on purpose |
| --- | --- | --- | --- |
| A renewed reading against a fresh one | 300 random pages, 25 rounds each: 2,627,080 answers, 7,500 renewals | 0 | One change not handed over: 28,601 of 239,592 |
| `leavesAfter` against the front of `leafWalk` | 400 pages, 24,000 points, 15,021 with leaves | 0 | A walk that starts one node late: 137 of 1,800 |

The tests keep 40 pages of 15 rounds and 100 pages of 60 points, and both broken rules. Another test compares the words put together from parts with the words of the element read whole.

## The old `protect.js` against the new modules

Two Chromium pages, the old bundle in one and the new in the other, each with a small stand-in for the editor. Both take the same random steps: type, erase, move the caret, take it away, redraw, rebuild, split, join and move blocks, redraw a section or the whole page, change a tag, add and drop run blocks, morph events, release, release inside a write, mark another block. After each step these are compared: the page's `innerHTML`, the caret, the focused element, the counters, what is protected and what a veto covers, what the page said, and everything handed over so far. The scripts are outside the repository.

| Run | Steps | Seeds | Differences |
| --- | --- | --- | --- |
| Main | 4,824 | 24 | 0 |
| Free: keys are also typed while the edit is off the page | 1,557 | 8 | 1 seed of 8, explained below |
| The same free steps, new code made to read every block at each key | 1,608 | 8 | 0 |
| Main, what the page said left out on purpose | stops at the first | 4 | seen in 4 of 4 seeds |
| Main, a caret move ignored on purpose | stops at the first | 4 | seen in 3 of 4 seeds |

- **The old bundle had one line corrected**, the tag of an empty block (Departures). Against the old bundle as it was, 2 of 4 seeds differ, in the markup of a rebuilt block; the same four seeds against the corrected one do not.
- **In the main run nothing is typed while the edit is off the page.** There the two differ, and the third row shows why. The old code read every block again at each key, also blocks the page had changed while the edit was lost, and took the page's words for the reviewer's. The new code reads only what a change landed in (G27), so the reviewer's words come back. Seed 2006, step 149.
- **Not covered:** real key presses (the steps type through the browser's own insert command), an attribute the page changes inside a run block (D12, pinned in `protect_reads.test.js`), and two elements with the same `id`. With two, the old code could write the reviewer's words into the wrong one; the new code uses the open element while it is on the page.

An earlier version of the comparison found one bug in the new code: a key pressed while the edit was lost counted a second failed repair.

## Old test cases

As section 6 says. `protect_vocabulary.test.js`: 2 of 11 moved (`region-key.test.ts`, `morph-frameworks.test.ts`), 9 stay unchanged, 1 is new (a release inside a write). The placement check in `free_writing_f1_fixes.test.js` reads the seven modules. `protect_page.js` no longer returns `frameworks`. The bridge test gains `protect` and `leavesAfter`.

New: `protect_reads.test.js`, 12 cases, most of which count reads on a run of 400 blocks.

## Tests seen failing first

- The renewal tests and the nested-words count: `renew` did not exist, and 30 nested containers read the page 626 times.
- The release inside a write, against the old file.
- The `large_review` case, against the old bundle: 40 blocks where 1 is expected.
- The block changed while the edit was off the page. The second failed repair was seen in the browser comparison, not in its unit case.

**Not seen failing:** the leaf-walk tests, `region-key.test.ts`, `morph-frameworks.test.ts` and the other counts in `protect_reads.test.js`. They were written with their modules.

## Not run

Firefox, WebKit, the rest of the browser suite, `check:layer`, `check:menubar`, and nothing on a Mac. No one has used a page by hand.

## Line counts

| | Lines |
| --- | --- |
| Old `protect.js` | 1,199 |
| Seven new modules | 804 |
| Forwarder | 15 |
| `page-reading.ts`, `reading-session.ts`, `blocks.ts`, `block-text.ts` | 795 before, 947 after |

## Follow-ups for B5b

- `openEditTest` (G31) is made and tested, but no product code calls it yet. The mutation gate is still in the old `replay.js`, so a large batch of changes in a long run still asks each block about each change.
- `replay.js` turns `pageSaid` into the old `commit` object (`observed`, `observedHtml`). That goes with R7.
- The single-block `pageSaid` of a whole block (above): keep it only for a damaged one, as G15 reads, and compare again.
- A caret set in an element, not in its text, is remembered as the end of the text.
- `docs/CONTRACTS.md` still lists `layer/protect.js` and its `restore` in the table of stub signatures. It is not on this slice's list of files.

## To delete at cleanup

- `test-results/` in the worktree: Playwright output.
- Nothing else. The probe files and comparison scripts were kept outside the repository.
