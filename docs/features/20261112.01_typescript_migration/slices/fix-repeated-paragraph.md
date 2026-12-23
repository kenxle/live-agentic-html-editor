---
read-when: You are merging claude/repeated-paragraph, or a page fills with copies of one paragraph after a reload.
---

# Report: a split block was put back at every pass

**Not mended, and yours to decide.** Two faults that main has today came up on the way: any edit whose words hold `&` or `<` is called a conflict after a reload, and a rewording to a word that starts another paragraph can be held as a conflict there. See "Found and left".

## The cause

Replay looks for a split block by its new words and, when that finds no single place, by its old ones; the new words ("a") stand in nearly every sentence, and the old ones now stand in the tail that the split itself made. So each pass took the run's own tail for the block, wrote "a" over it and put a new tail below, and nothing in the pass could see that both were already there.

One letter was never the point. An `&` or an empty head is never found by its words, and any head whose words stand elsewhere on the page is found too often.

## What a person will notice

- After a reload a split shows once, and the browser comes to rest.
- The same for Enter at the start of a paragraph with nothing typed, which leaves an empty line above it. That made copies too.
- A split whose new first word starts another paragraph ("Warm", with "Warm up for ten minutes" below) comes back. It was held as a conflict on that other paragraph.
- Undoing a split that the agent has built joins the block again in cases where it did nothing before.
- An undo no longer removes the author's own short paragraph near by. It could, at any later pass.

Stored records are unchanged and need nothing. A page that filled up is right again at the next load. Copies that reached a page's own source are left there, because nobody can tell them from the author's words.

## The change

`src/browser/review-layer/review/run-anchor.ts` is new and holds the search for a run's anchor. The why is in [browser-review-layer-review.md](../../../ongoing/code/browser-review-layer-review.md).

1. The element a record is on is kept while it still says the record's words, with no search.
2. A block that says one of the run's own blocks, with the anchor above it, is not the anchor. The one above is.
3. A place whose words fit no version of the record gives way to one that does.
4. When the words lead nowhere, the blocks that say exactly the anchor's words are asked whether the run stands directly below them. More than fifty of them, and none is asked.
5. If the author already had the same words above the block, the saved text before it says so, and that one is not taken.

`apply-run.ts` asks this instead of the plain search. `place-run.ts` takes blocks off for an undo only directly below the anchor. `blocks.ts` gained `leavesAbove`, and `exact-places.ts` holds two small searches. Nothing caps the passes, and no letter is special.

`test/unit/layer_leaves_bridge.test.js` lists every name `blocks.ts` exports, so it gained `leavesAbove`.

## What else had the same cause

| Case | Before | Now |
| --- | --- | --- |
| "a", ".", "Coming", "back", "a layoff", bold "a", as the head | copies | once |
| "Warm", "Opening": a word another paragraph starts with | held as a conflict, or copies on a page that had the edit | once |
| `&`, `Q & A`, `<b` | copies | once, with a false conflict (below) |
| an empty head | copies | once |
| h1 to h6, p, blockquote, pre, div | copies | once |
| one or two short blocks between the head and the tail | copies | once |
| two splits side by side, in either order | wrong place, then copies | once each |
| the author's own "a" above the block | copies | once, and the author's stays |
| a page the agent built, from this revision or an earlier one | copies | not written to, or the new head once |
| "ab", "7", "?", an emoji, letters of other scripts | right, as long as they stand nowhere else on the page | right |
| a tail of one letter, a cut in the block's own words | right in the plain case; could be called lost on a page that had it | right |
| li | an item split is stored as the whole list, with no new blocks, so it has no tail to mistake | the same |

## Seen failing first

- `test/unit/replay_run_settles.test.js` on main's source: 36 of 52 cases fail.
- `test/browser/run_settles.spec.js` on main's source, Chromium: 10 of 10 fail, with "p: a" over and over.
- 1,000 generated records on main's source: on a page that already had the edit, 244 never settled, 45 were called lost, 13 a conflict and 4 were written to. On 6,000 with the mend: none of any.

## The general guard

Three properties in `replay_run_settles.test.js`, each over 500 seeded records (heads, empty heads, cuts, rewordings, a changed type, added blocks and lists, the start of a page), on small pages made of few words so that they repeat:

- A page that has the edit is never written to, and the record is never lost or a conflict there.
- From the source, writing ends by the second pass.
- An undo writes only in its first pass.

The second pass is allowed one more write for a reason. When the author has a short block with the same words just below, the first pass takes it for the reviewer's and may change its tag (4 of 6,000 pages). The next pass sees the difference and puts the reviewer's own in. In 18 of 6,000 the reviewer's short block is not added beside the author's equal one, and in 3 more the edit is lost or held as a conflict. The new blocks' own matching was not changed.

## Found and left

1. **An edit with `&` or `<` is called a conflict after every reload**, a plain rewording too. `blockText` keeps `&amp;` as it is written, the page says `&`, and the two are compared. `test/unit/domain/block-text.test.ts` pins the reading, and the server uses it too, so it needs a decision of its own. Nothing is written wrongly.
2. **A plain rewording to a word that another paragraph starts with** is held as a conflict on that paragraph after a reload, and the edit is not put back. Reproduced on the fake page (reword a paragraph to "Warm" above "Warm up for ten minutes"). It uses the same search by words, and only edits with new blocks go through the new one.
3. **A split block whose tail has five or more words that also stand elsewhere as a whole block** loses its tail on the page after a reload: the rule that never adds words already further down keeps it out. The record holds it.

## Proof

On the final code. Linux, Node 24.24.0, tests as root.

| Check | Result |
| --- | --- |
| `npm run gate:unit` | lint passed; 6,835 tests: 6,797 passed, 36 skipped, 2 failed. The two are the ones that fail only as root: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 ..." |
| Chromium, the 35 named specs and `run_settles` | 452 passed, 2 skipped, 0 failed |
| Firefox: `edit_words_kept`, `free_writing_types`, `free_writing_seams`, `paragraph_break`, `run_settles` | 147 passed, 5 skipped, 0 failed |
| WebKit, the same five | 146 passed, 6 skipped, 0 failed |

The skips are the specs' own. On the page of 10,000 elements, twenty splits after "a" are found with 980 readings of markup in all, and 440 in a later pass; the new case in `large_review.spec.js` holds them to 1,200 and 600. No helper was running before or after.

The first run of the gate also failed on a wait in the new spec and on the list of names above. Both were put right before the runs in the table. An earlier Chromium run was stopped at 216 passed to rebuild the bundle, and counts for nothing here.

## Not run

- The rest of the browser suite, `npm run gate` and `gate:all`.
- The pages of real reviews. The fault was reproduced on made-up ones.
- A join with the other open branches, beyond asking git whether `claude/b11d-open-edit` merges: `docs/ongoing/FREE_WRITING.md` and `docs/tests/index.html` conflict, the code does not. Regenerate the second with `npm run -s docs:tests`.

`dist/` is not committed: rebuild it before a browser run, or the fault is still there.

## To delete at cleanup

- `test-results/` in the clone (ignored by git).
- The session's scratch folder: a copy of main's source, probe scripts and logs. It goes with the machine.
