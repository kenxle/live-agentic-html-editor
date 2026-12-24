---
read-when: You are merging claude/false-conflicts, or an edit that is on the page is called a conflict.
---

# Report: an edit that is on the page, or could be, was called a conflict

Both faults are mended, each in its own commit: `4348abeb` (entities) and `e83674dd` (the wrong paragraph).

**Yours to decide.** The rail still shows `Q &amp; A` where it quotes an edit's stored words. That is how main shows it today. See "Found and left", 1.

## The causes

1. **Entities.** A record keeps its text as markup spells it (`Q &amp; A`) and a live page says "Q & A". The two were compared as they stood, so every edit with `&`, `<` or `>` was a conflict or lost after a reload. The page's own text was also read as if it were markup, so a page that says "use <b>" lost the tag's name, and "use <b>" counted as equal to "use <i>".
2. **The wrong paragraph.** The search for an edit takes any element that contains its new words. "Warm" was found in "Warm up for ten minutes", and nothing asked whether that paragraph said any version of the record.

## What a person will notice

- An edit with `&`, `<`, `>`, a quote or a typed `&amp;` comes back after a reload, and is not called a conflict once the agent has built it.
- A paragraph reworded to a word that starts another one comes back in its own place.
- Deleting "Warm" above "Warm up for ten minutes" no longer raises a conflict.
- Deleting one of two equal paragraphs no longer takes the second one too. On main it went at the next pass, and again at every load.
- When two places fit and the neighbors do not decide, the card says "more than one place on this page matches this item", with the count. No sentence is new or changed.

Stored records are unchanged and need nothing. What the drain, `review.json` and Copy print is unchanged.

## The change

**Entities.** `blockText` reads as before. `savedWords` in `src/domain/block-text.ts` says what a record's text says on a page: tags dropped, then each reference read once. The comparison, the search, the pieces of a split and the page check read the record's side through it. The page's side is taken as it is. Text written without its markup goes in through `textContent` and text nodes, as before. No new place writes HTML.

**The wrong paragraph.** `edit-place.ts` is new. The rules and their reasons are in [browser-review-layer-review.md](../../../ongoing/code/browser-review-layer-review.md), "A place has to fit the record". In short: a place that fits no version of the record gives way to one that does, the saved neighbors decide between two that fit, and otherwise nothing is written.

Also changed:

- `apply-record.ts` keeps an edit on its element, with no search, while that element says the new words.
- `exact-places.ts` names how an element stands to the saved neighbors.
- `reference.ts` reads how many equal twins a block had when its reference was made. Old records already hold that number.
- `record-place.ts` resolves each text once for a search.

Tests changed because they pinned the fault or a list:

- `replay_run_settles.test.js`: its case "a title split after a typed & is written once" allowed the false conflict. Those heads are now in the table that allows none.
- `c5_bridges.test.js` lists the names `uniqueness.ts` exports, and gained `contextMatches`.
- `reference.test.ts` gained the twin count.
- The shared fake page writes a no-break space as `&nbsp;`, as browsers do.

## Every reader of `blockText`

| Reader | Now |
| --- | --- |
| comparison, split pieces, place search, page check, what the page said during an edit | reads words through `savedWords` or decodes once |
| `run-fields.ts`, `run-record.ts`, `run-view.ts` | unchanged: they make the stored spelling |
| `review-json.ts` | unchanged: it already decodes the blocks it adds |
| `review-text.ts`, `edit-view.ts`, `run-summary.ts`, `proofread.ts` | unchanged: they show text to a person or an agent |
| the server's handled check (`page-reading.ts`, `run-verdict.ts`) | unchanged: it already decodes both sides |

Nothing in `src/server/` or `src/cli/` changed.

## Seen failing first

On main's source, with the final tests:

| Test | Result on main |
| --- | --- |
| `replay_edit_settles.test.js` | 30 of 34 fail |
| `replay_run_settles.test.js` | 7 of 55 fail, all with an entity in the words |
| `edit_settles.spec.js`, Chromium | 5 of 5 fail |
| the new case in `large_review.spec.js` | fails |

## The guard

`replay_edit_settles.test.js`, over 500 seeded records (those that change nothing are skipped), on small pages made of few words, some with entities:

- A page that has the edit is never written to, and the record is never lost or a conflict there.
- From the source, writing ends by the second pass, and no other paragraph is written.
- An undo writes only in its first pass.

The run guard's word list gained `&` and `<b>`.

A wider probe, not in the suite, ran 2,944 edits and 1,008 deletions built from seven words, so that nearly every page repeats itself:

| | main | now |
| --- | --- | --- |
| page has the edit: lost, conflict, written to | 1,086, 227, 12 | 1, 0, 0 |
| source: edit not put in | 1,955 | 0 |
| source: another paragraph written for an edit | 9 | 0 |
| page has the deletion: lost, conflict, written to | 104, 101, 5 | 3, 10, 6 |
| source: deletion not made | 616 | 0 |
| source: another paragraph deleted | 4 | 6 |

The last row is worse by two because main left many of those deletions undone. See "Found and left", 2.

## Cost

A new case in `large_review.spec.js` holds fifty such edits to one reading of the page of 10,000 elements, plus twelve texts for each edit, and at most twenty texts in a pass after one far paragraph changed.

Times from one run on this machine, for 100 edits reworded to "about the plan", words that stand all over the page: the first pass took 979 ms on main and 938 ms now, and a later pass went from about 580 ms to 2 ms. When the page has since changed all 100 paragraphs, a pass costs what it did on main, about 550 ms. That is over the budget in PERFORMANCE.md, on both.

## Found and left

1. **Cards quote the stored spelling.** The Edits tab, a conflict's "yours" side and the export show `Q &amp; A`. Only the comparison was in the brief.
2. **A deletion can still take an equal block with another tag.** The twin count covers one tag, so a deleted `h2` "week" and a `blockquote` "week" are not known as twins. It needs equal words, and it is in the six above. Main does it too.
3. **A deletion of a word or two can still be a conflict on the next paragraph** when that one contains the word and its neighbors contain, or are contained in, the saved ones. These are the ten above.
4. **Keep mine on a clash raised during an edit** stored the page's words as markup before this change. Such a record with an entity asks once more.
5. **"a commit upserts no Done card" fails when it runs across midnight.** The Done tab redraws its dates when the day changes. My first run of `large_review` hit it at 00:00 UTC. Moving the date by a day inside the test fails it on main as well.

## Proof

On the final code. Linux, Node 24.24.0, tests as root.

| Check | Result |
| --- | --- |
| `npm run gate:unit`, before any change | 6,835 tests: 6,797 passed, 36 skipped, 2 failed |
| `npm run gate:unit`, final code | lint passed; 6,874 tests: 6,836 passed, 36 skipped, the same 2 failed |
| Chromium, the 34 named specs, the new one among them | 404 passed, 2 skipped, 0 failed |
| Chromium, `large_review` by itself | 45 passed, 0 failed, in the second run |
| Firefox and WebKit: `edit_words_kept`, `run_settles`, `edit_settles` | 135 passed (68 and 67), 5 skipped, 0 failed |

The two failures are the ones that fail only as root: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 ...".

The first run of `large_review` stopped at the midnight failure: 15 passed, 1 failed, 29 did not run. After the cause was found, the whole spec ran again.

Helpers running before the tests: 0. After: 0.

## Not run

- The rest of the browser suite, `npm run gate` and `gate:all`.
- The pages of real reviews. The faults were reproduced on made-up ones.
- A join with the other open branches.

`dist/` is not committed: rebuild it before a browser run, or the faults are still there. `docs/tests/index.html` was regenerated with `npm run -s docs:tests`; do that again if it conflicts.

## To delete at cleanup

- `test-results/` in the clone (ignored by git).
- The session's scratch folder: a copy of main's source, probe scripts and logs. It goes with the machine.
