---
read-when: Changing what happens to waiting records after a page repaints.
---

# The four-way compare after a repaint

Live pages repaint themselves: dev servers hot-reload, frameworks rewrite parts of the page, and the agent's own landed changes arrive as a refresh. After any repaint, a single pass walks every committed record and compares its stored history against what the page says now. This one compare (`src/browser/review-layer/review/record-compare.ts`, function `compare`) is the whole mechanism that lets a reviewer keep editing live while an agent edits the source underneath them, without either one clobbering the other.

The compare runs per record, not per page: each record answers for its own region, in one of four ways. Only a record still waiting for the agent's answer (`ready`, `record.isReplayable`) is compared. A record the agent refused is skipped, and drops any conflict or lost stamp it carried; after the agent answers, the page is the file (`docs/features/20261011.01_stuck_replayed_blocks`).

```mermaid
flowchart TD
  A(["repaint happened,<br/>run the pass for one record"]) --> Anchor{"find the region<br/>(the finding-the-region ladder)"}
  Anchor -- "not found uniquely" --> Lost["LOST: flagged on the card,<br/>never guessed or moved"]
  Anchor -- "found" --> Cmp{"compare the record's<br/>history to the DOM"}

  Cmp -- "matches the record's<br/>current after" --> Idem["do nothing:<br/>it is idempotent"]
  Cmp -- "matches before" --> Reapply["apply the edit again"]
  Cmp -- "matches an EARLIER<br/>rev's after" --> Earlier["re-apply the current rev;<br/>card says an earlier<br/>version had landed"]
  Cmp -- "matches none of these" --> Conflict["flag on the card,<br/>write NOTHING"]

  Conflict --> Card["conflict card shows BOTH<br/>versions in full: the<br/>reviewer's and the page's"]
  Card --> Choice{"reviewer picks"}
  Choice -- "keep mine, on a card<br/>the agent refused meanwhile" --> Back["the card goes back to ready<br/>for the agent; replay writes it<br/>from then on"]
  Choice -- "keep mine" --> KeepMine["write the pieces the page<br/>is missing; remembered as accepted,<br/>so the next pass reads it as a normal<br/>reapply, not a repeat conflict"]
  KeepMine --> Partial{"did every paragraph<br/>of the reviewer's version<br/>reach the page?"}
  Partial -- "yes" --> Done["the clash is answered"]
  Partial -- "no" --> Held["the clash stays open;<br/>the card says part of<br/>the version is still missing"]
  Choice -- "take theirs" --> TakeTheirs["record retires;<br/>nothing written,<br/>the page already says it"]
```

Two record kinds compare on their own terms rather than on plain text:

```mermaid
flowchart LR
  FO["format-only record<br/>(before and after text<br/>are identical by design)"] --> FOCmp["compares on STRUCTURE,<br/>not normalized text"]
  Del["delete record"] --> DelCmp["idempotent by absence:<br/>block gone = applied,<br/>block back = re-apply"]
```

"Found" means a place whose words fit the record. A place that only contains the new words, like "Warm up for ten minutes" for "Warm", gives way to one that says a version of the record, and the saved neighbors decide between two that do ([edit-place.ts](../ongoing/code/browser-review-layer-review.md)).

The questions are asked in a fixed order, and the first that fits decides: the after (and whether its bold and italic are there), the after split over this block and the next ones, the before, an earlier after, a page text the reviewer already answered with Keep mine, and last the same words with other line breaks. A split is asked before the before, because a reviewer who added paragraphs under an unchanged first one has a first block that is both.

One record that fails (a full browser store, a page that throws) does not stop the pass. The others are still put back, the pass counts it, and the error is thrown afterwards so the console shows it.

## What to notice

- **A new conflict is told on the page, not only on the card.** Branch four writes nothing, so the reviewer's words vanish from where they were typing. `src/browser/review-layer/rail/conflict-toast.ts` raises one sticky toast ("Your edit clashed with a change to the page") once per record and rev, held while presenting, and clicking it opens the rail on the card. Resolving takes it away.
- **A split is branch one, not branch four.** When the after has paragraph or line breaks and the source carries them as separate blocks, the anchored block plus the blocks right after it are read in order against the after split on its breaks. The first piece must be the anchored block, and only as many consecutive blocks as the after has pieces are read. When the text search bound the container holding all those blocks, replay takes the one block inside it where the run starts. Branch two never writes across blocks. See `docs/features/20260922.06_split_not_conflict/NOTES.md`.
- **A write never says the reviewer's words twice.** Before branch two or three writes a multi-paragraph after into the one anchored block, replay asks whether the block right after it already says the after's second paragraph. When it does, the write would leave those words merged into the anchored block and still standing below, so nothing is written and the record is flagged instead. The split compare reads past curly quotes and em dashes for the same reason: a Markdown rebuild's typography is not a reason to rewrite the paragraph. See `docs/features/20260922.08_no_duplicate_text/NOTES.md`.
- **The conflict card never picks a default.** "Keep mine" and "take theirs" are drawn with equal weight, because branch four's whole point is that the decision belongs to the reviewer, not the tool.
- **"Keep mine" writes only what the page is missing, and does not claim a press that fell short.** The press follows the same rule an ordinary write follows: when the page already carries some of the reviewer's paragraphs in blocks of their own, only the missing ones are written, or the words would stand twice. If a piece could not be placed, the press does not resolve the clash. The card says part of the version is still missing, and the conflict stays open rather than leaving the reviewer with a page missing a paragraph and nothing saying so.
- **"Keep mine" is remembered, not just written once.** The choice is stored as an accepted page state on the record. Without that, the very next repaint would render the page's own source again, re-raise the same conflict, and the reviewer's answer would only ever last one pass.
- **A handled item is never stamped lost.** If an agent already said it made the fix, a failed re-anchor on that item means the fix rewrote the very passage the item pointed at, which is the fix working, not the feedback going missing.
- **The same pass runs for both directions of editing.** When the agent lands a change and the page reloads itself, that reload is just another repaint: the agent's change is the new page, the reviewer's outstanding records are re-applied on top of it, and a genuine collision between the two is exactly the "matches none of these" branch, surfaced rather than fought over silently.
- **A change inside an svg, a canvas, a script or a style waits.** The text walk never reads inside those tags, so a live chart redrawing on every hover cannot move a text anchor. It can change an element comment on that svg (its signature reads the svg's title, desc, text and drawing, so the comment can go lost and come back) and an edited block's text compare (when the block holds an inline svg with words). Both wait: such a batch arms one quiet pass, run once the tag stops changing (`mutation-gate.ts`), instead of a pass per frame. Any batch with a change outside runs a pass as before. See `docs/features/20261107.02_observer_perf/01_spec_observer_perf.md`.
- **On commit, this pass runs immediately**, not on the next scheduled tick, so a change the page tried to make while a block was protected surfaces right away instead of vanishing. See `docs/diagrams/protected_region.md` for that half.

## A run record (free writing)

A record with free-writing fields (`new_blocks`, `anchor_after_html`, `anchor_tag_after`, `placement`, or a take-back's `remove_blocks`) takes its own path in `applyRun`. Every other record takes the path above, unchanged. The anchor compare is the same four branches, read on the **anchor view**: the anchor's own after in place of the whole sitting, so the run's words are never written into the anchor. Then the run is placed block by block.

```mermaid
flowchart TD
  S(["pass for one run record"]) --> P{"placement"}
  P -- "start_of_container" --> Cn["the page's one main (or body),<br/>found by tag alone.<br/>No anchor compare"]
  P -- "after_anchor" --> A{"find the anchor<br/>(probes from the anchor view;<br/>never one of the run's own blocks)"}
  A -- "not found" --> L["LOST. Nothing placed"]
  A -- "found" --> U{"anchor left alone?<br/>(same markup before and after,<br/>no new tag)"}
  U -- "yes: place only,<br/>never compared or written" --> R
  U -- "no" --> V{"four branches<br/>on the anchor view"}
  V -- "1: applied" --> T{"tag is anchor_tag_after?"}
  V -- "2 or 3: re-apply" --> W["write the anchor's own markup<br/>with its new tag<br/>(writeBlock, swapTag)"]
  V -- "4: conflict" --> H["HOLD the run. The card shows<br/>the anchor's two versions and the run"]
  T -- "no" --> W
  T -- "yes" --> R
  W --> R
  Cn --> R{"take-back?"}
  R -- "yes" --> Rm["remove each remove_blocks block<br/>found one to one, directly after the anchor.<br/>Not once a changed anchor is back.<br/>Never insert"]
  R -- "no" --> Walk["runElementsFor: walk leaf blocks<br/>from the insert point"]
  Walk --> Cl{"runClashFor: a leaf holds a block's words<br/>plus words nobody typed?"}
  Cl -- "no" --> Row["decide each block by the presence table"]
  Cl -- "yes, a page state already answered Keep mine" --> KB["rewrite that leaf to the reviewer's block,<br/>then the presence table"]
  Cl -- "yes" --> HB["CONFLICT on that block. Nothing written.<br/>The card shows the reviewer's block and the page's"]
  HB --> Cb{"reviewer picks"}
  Cb -- "Keep mine" --> KB2["rewrite the leaf (writeBlock), remember the page state<br/>(acceptPageText), place the rest"]
  Cb -- "Take the page's" --> TB["record takes the page's block<br/>(a new revision), place the rest"]
  H --> Ch{"reviewer picks"}
  Ch -- "Keep mine" --> KM["write the anchor, then place the run"]
  Ch -- "Take the page's, keep my new text" --> TT["record takes the page's anchor<br/>(a new revision), then place the run"]
```

The presence table, as `placeRun` applies it:

| Found in the walk | What replay does |
|---|---|
| whole, one to one | swap a wrong tag (and say so on the card, `REPLAY_RUN_WRONG_TAG`); rebuild instead of swapping when the block moves into or out of a list; rewrite the markup when bold or italic is missing, or when the leaf shows an earlier revision's words exactly (a punctuation fix the fold reads past) |
| joined (a leaf whose words are exactly two or more new blocks, nothing else) or split | leave it |
| inside a leaf that also holds words the reviewer never typed (the clash, checked before anything is written; with no block present yet, a block under five words never clashes, since that leaf is the page's own next paragraph) | write nothing, anchor included; flag the record with `REPLAY_NEITHER_MATCHES` and the conflict card, which shows the reviewer's block and the page's. Keep mine rewrites the leaf and remembers the page state; Take the page's makes the page's block the record's (a new revision). Either answer then places the rest |
| missing, an earlier revision's block is there one to one | rewrite that block in place to the current words (branch three for the run) |
| missing, five or more words, a whole leaf elsewhere on the page | write nothing; the card says it is already further down (`REPLAY_RUN_PLACED_ELSEWHERE`) |
| missing otherwise | insert it after the last present block before it (or at the insert point), with its own tag and markup |

- **A forged block writes nothing.** When any block's tag is outside the six writable ones or `cleanBlock` refuses its markup, the whole record writes nothing, anchor included.
- **A taken-back run is never replayed again**, even while the original record is still outstanding in the store.
- **An anchor the reviewer left alone is never compared.** When the sitting only added blocks, the anchor says where the run goes and nothing more, so an agent's later fix to that paragraph is not a conflict.
- **A tag change lands on a block.** The anchor is resolved with its new tag as the tie-breaker's hint, and the tag is written onto the block holding the anchor's words, never onto an inline element. A take-back names the old tag in `anchor_tag_after`, and the tag leg turns the anchor back.
- **The run notes clear.** Each `placeRun` clears the wrong-tag and placed-elsewhere notes and sets them again from what it finds. A wrong tag replay swapped itself stays noted while replay's own element is on the page.
- **One page walk per pass**, made the first time a missing block's words are looked for elsewhere, and told of every write (`leaf-index.ts`).
- **The page check does not reopen a handled run.** A block the page later drops, retags or strips of bold or italic stays as the page shows it, and nothing is written back. Its one round is the stamp round, when every block's words are on the page and the `data-lahe-id` did not reach an HTML source; replay never writes that round.
