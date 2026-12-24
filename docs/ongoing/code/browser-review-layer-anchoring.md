---
read-when: Changing a file in src/browser/review-layer/anchoring/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/anchoring/`: finding the words a record is about

This folder holds `regions.ts`, `uniqueness.ts`, `selection.ts`, `blocks.ts`, `block-build.ts` and the anchor engine: `anchor.ts`, `mint-reference.ts`, `describe.ts`, `element-readers.ts`, `page-tree.ts`, `reading-session.ts`, `reference.ts`, `exact-places.ts`, `page-element.ts`, `page-reading.ts`, `kept-reading.ts`, `page-change.ts`, `page-renewal.ts`, `page-facts.ts`, `page-words.ts`, `page-names.ts`, `found-places.ts`, `signature-search.ts`, `page-headings.ts`, `element-markup.ts`, `signature.ts`, `identity.ts`, `candidates.ts`, `pointing.ts`, `likeness.ts` and `saved-identity.ts`. The old paths, `src/browser/review-layer/anchoring/regions.ts`, `src/browser/review-layer/anchoring/uniqueness.ts`, `src/layer/anchor.js` and `src/browser/review-layer/anchoring/pointing.ts`, forward here until the finishing slice of the [TypeScript migration](../../features/20261112.01_typescript_migration/parts/target_layout.md).

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `regions.ts`: region labels, and the lost state a failed mint leaves

Record identity is the record's reference, never its display label. Two paragraphs under one heading get the same label; if identity were the label, the second edit would overwrite the first. Labels may collide; references may not. A label is pinned at first touch and never recomputed: the page repaints, a heading changes, a sibling is inserted, and a recomputed label would rename a row in the rail under the reviewer.

The label sources, in order and why: the author's own `data-review-region` (they named it); the element's id (stable and meaningful to the author); its accessible name (a human-written name); a name the element carries in its own content, such as an image's file name or an svg's title (what a person says out loud, and it does not collide the way a position does); the nearest preceding heading and a position (how a person describes it); a tag and a position (always available); a text snippet (only with no tag, which should not happen). Every source reads a descriptor, not a DOM node, so the rules test without a browser. The ordinal is counted through the heading's section, not among siblings, because a row of images is usually written one per wrapper and counted among siblings all three would be "img 1". A region with no label at all throws: a blank row in the rail is worse than a loud failure.

A failed mint is stamped lost at the moment it fails, here rather than in each caller, because the comment surface and the edit recorder both stamp it and a caller that forgot was the original silent bug. A minted reference whose text cannot identify it (one of 73 identical buttons) is lost too: "ok" means the click was captured, "lost" means nothing in `review.json` will let an agent place it, and both can be true. A stamped element is never lost, because the id plus the path and the ordinal among identical siblings is enough to pick the right twin in the source.

## `uniqueness.ts`: whether a match is safe to write to

A write needs a unique candidate, not a high score. A confidence that replay thresholds gets tuned into meaninglessness, and fails on the case that matters: two identical list items that swapped places match exactly, have symmetric context and score high on any scalar, so each record binds confidently to the other's node. The dangerous errors are high-confidence ambiguous. So this is a predicate with no number in it: candidates found only by structure are not eligible; none eligible, no bind; exactly one, bind; more than one, keep those whose prefix and suffix both match and bind only if exactly one survives. A tie of two perfect matches fails closed. Nothing beside the text breaks a tie; a caller that weighs anything else to decide whether to write has reintroduced the score. Context is compared normalized and one-sided-tolerant, because a repaint can shorten the text either side of a region without the region moving; an empty stored context (the region was first or last) matches anything, so it can never be what eliminates a rival. A stored reference comes back from storage as it was written, and the check at the server's door does not look inside it, so context that is not a string is read as missing instead of throwing; it eliminates no rival, which fails closed. The anchor engine and replay both call this one predicate and map a refusal to the same failure code, so they cannot disagree about what the reviewer is told.

## `selection.ts`: where the caret is

One accessor, because editing and protection both ask "where is the caret", and two implementations give two answers on the same page. Protection has to know whether the caret is inside a region before anything writes there, so the check is cheap and exact. Editing and protection both read it and neither owns it; check both when changing it.

`caretNode()` returns the text node itself, not its parent, because protection's check that the caret survives typing compares that node by identity. `selectedRange()` returns a clone so a caller cannot move the reviewer's selection by accident; `currentRange()` is the live range, for the offsets protection reads. `placeCaretAtStart` is the one place the layer moves the caret for the reviewer, and only the per-record undo calls it.

The selection snapshot and restore are not here. They are protection's third layer and live in `protection/protect.ts`.

With no page (Node, where the unconverted callers' unit tests run) every read gives its empty answer instead of throwing.

`blockFor` is "this paragraph", the element Cmd-Shift-E makes editable. `BLOCK_TAGS` is uppercase because it compares `tagName` in HTML documents; the sync client builds its block selector from the same list, so the layer has one notion of a block.

Its signatures name DOM types, so its unit test lives in the browser test project (`test/unit/browser/`), over a fake `window` and `document`. The editing, protection and undo browser specs check it against a real page.

## `blocks.ts`: the page's blocks, read live

Each function is the live-DOM twin of a string rule in `src/domain/`, and the two must agree: `leafWalk` reads leaves the way `run-match.ts` reads them from a string, `runElementsFor` uses `matchRun`, `runClashFor` uses `runClash`. `blocks_kernel.spec.js` runs both readers over every page under `test/fixtures` and the malformed corpus and requires the same answer.

`leavesAbove` walks the other way, from a block toward the top of the page, and stops after as many blocks with words as it was asked for. Empty blocks are in its answer and are not counted, because the anchor of a split may be left empty. It never lists a parent's children to find the one before.

It loads before the anchor engine, so a caller resolves a record's anchor itself and passes the element in.

A chrome wrapper is the sheet-head shape: an `h2` beside a "Section N" label in one wrapper. A new block after that `h2` goes after the wrapper, not inside it. `body`, `main` and `html` are never wrappers. Leading chrome at a container's start is the marked file title, or a wrapper holding only it (the hero of an empty notes page); a run placed at the start of the container goes after it.

A run is never offered in a table cell, a caption or a definition term, or under a table, list or definition-list host; Enter keeps its plain break there.

A take-back never clashes: it only removes blocks it found one to one.

**The run walk stops early.** The matcher looks at two leaves more than the run has blocks, so reading further was for nothing, for every run, on every pass. `leavesAfter` starts at the point and stops at the limit. A point inside a leaf, a tool node or the file title first climbs out of it, because the whole walk never enters those either.

Replay counts its own direct page walks, and `replay_run_fix_round.spec.js` holds a 250-block run to two per pass by replacing `leafWalk` on the registered object. `runElementsFor` walks the page inside this module, so that count does not see it.

The interfaces are generic over the node and element types, so the real DOM gets its own `Node` and `Element` back and a test passes a small fake, with no cast either way.

The node type is inferred from the document's range, not from the sibling links: the DOM types those links more narrowly than `Node` (`ParentNode`, `ChildNode`), so they are wrapped in `NoInfer`, and each exported function takes its element as `E & BlockElement<N, E>`. Without both, a caller passing an `Element` gets a type error. `blocks.test.ts` compiles the calls against the real DOM types.

## `block-build.ts`: building a block

Nothing from a record ever names an element. The markup goes through `cleanBlock` first, then the element is built piece by piece from constants (`strong`, `em`, `br`, `li` and the two formatting resets) and text nodes. Any other tag refuses the whole block. No markup string is assigned and no attribute is set.

`swapTag` changes an element's tag in place: every attribute, the `data-lahe-id` stamp included, and every child move to the new element. Only the six writable tags are allowed.

The caller passes the document; there is no global fallback.

## `anchor.ts`, `candidates.ts`: finding a saved reference

A record on the wrong element is the worst failure this tool has, so every rung may refuse and none may guess. The rungs run in a fixed order: choice, container, stamp, words. A rung that recognises its own kind of reference does not fall through when it fails. If a choice group is gone, its question's words may still be on the page in another group; falling through would bind that one. If two elements carry one stamp, someone copied markup in the source, and the words are copied too.

The container rung exists because an empty notes page is anchored on its `main`. Once the agent places the notes, that `main`'s words are the whole page, and a comparison of words would call it lost.

The page's words must contain the saved ones, never the reverse. A fragment of the saved words found on its own would make every stray word a rival.

The innermost match is the candidate, or every wrapper up to `body` would be one too. The climb afterwards exists for `<p><em>A</em></p>`: replay writes into the element bound, and binding the `em` put the reviewer's plain words back inside the italics they had just removed. The climb never makes a match unique.

The refusal sentences are part of the contract: `lost-state.ts` writes them into a lost record's reason and the agent reads them.

## `mint-reference.ts`, `reference.ts`, `identity.ts`: what is saved

The reviewer clicked something, so a mint always saves it. An earlier version threw away a reference it could not make unique, and the click with it. What it cannot promise is said in `text_unique`.

The widening unit is a whole sibling. On a page of 73 cards that each end in Approve / Deny / Discuss, the thing that tells them apart is the file name one ring up. It climbs to the top of the page, because any fixed number of rings fails on the page with one more. It stops widening within a ring as soon as one more sibling rules nobody out. When every ring fails, the nearest neighbors are saved, not the last ring tried: a label inside a diagram once saved the whole appendix as its context.

The stamp is written before the page is read, since writing it is a change to the page. `where` and `ordinal` are for the agent: the first edit of one of several identical elements happens before any stamp is in the source.

Saved signatures and probes are compared as text with what the page gives now. Changing how either is written loses every record already saved, so a new spelling needs the old one kept beside it, as `"raw"` is.

## `exact-places.ts`: every element that says some words, and where each stands

The ladder in `anchor.ts` gives one element or none. Replay sometimes needs all of them, to pass over the ones that do not fit the record. `standingInContext` names how an element stands to the saved neighbors, and `nearestInContext` keeps the best standing found. It is an order of four named answers and not a score, so nothing can be tuned to let a doubtful place win. A saved neighbor that is empty means the block was the first or the last, and is the same only when nothing stands there now.

## `page-reading.ts`, `page-headings.ts`, `reading-session.ts`: reading the page once

Every question the engine asks is about text, and asked one element at a time each reads the page again. That froze a 4,000-element page for 26 seconds. A reading works each fact out at most once, when first asked.

A reading is only good until the page changes. The session watches the page and renews the reading when it has, so a caller cannot forget to say so. It watches with a `MutationObserver` and reads its pending records directly, which works in the middle of a task. An attribute counts only when a reading or a guess uses it (`page-change.ts` has the list). With no window to watch (a simulated page) the engine reads again for every lookup: slower, never wrong. The root handed in may be an element, and replay hands in `body`, so the window is found through the element's own document. Looking for it on the root alone rebuilt the reading for every record and made loading a large review four times slower.

An icon looks forward for its heading because it sits above its own panel's title; words look back.

**A reading that survives a change.** A pass once read the page anew each time, and 97% of the time got the answers of the pass before. Replay now keeps one reading for as long as the layer runs (`kept-reading.ts`), and `withPageReading` joins it. A change makes stale only the facts it can touch (`page-renewal.ts`). It climbs from the changed place to the top and reads nothing. The random comparison in `page-reading.test.ts` is what holds this. A new kind of answer in `PageReading` must be added to it (`support/reading-comparison.ts`), to `page-renewal.ts`, and to `page-renewal.test.ts` with the change that ends it.

| Fact | Ends when |
| --- | --- |
| skipped, drawing | `data-lahe` changes on the element |
| children, places among siblings | the child list changes, or `data-lahe` on a child |
| parts, words, the joined line of the siblings | text or children change below, outside a skipped element |
| heading facts | text or children change below, a skipped element included: a heading is read by its `textContent` |
| signature | one of its attributes changes; for an svg, anything in it |
| stamp, author's region, choice group | that attribute changes, `class` on a group, or an element comes or goes |
| all elements, by tag, the rings | an element comes or goes, or `data-lahe` changes |
| text and markup as replay compares them | anything at all changes in the element |

**Only for elements on the page.** No observer sees an element change once it has left. So an element that leaves loses its facts with everything in it, and one outside the scope is read anew each time. A block changed while it was away and put back in its old place looks like no change at all in its parent; it counts as new for that reason.

**Changes inside a drawing or a script** touch no words above it. A live chart redraws on every hover.

**Where a saved text was found** (`found-places.ts`) stands while none of its elements was touched and the text is not in a changed stretch of the page's words. A stretch has a margin longer than the text on each side. Without the margin, a text that runs over the edge of a new block is missed, and so is one that comes together when the block between leaves. The rest of the answer, the rivals, the climb, the stamp, is worked out again after every change that can matter: it costs nothing to do from kept facts, and it depends on too much to prove.

**The search** (`page-words.ts`) looks in the parent's text to see which child to enter, where it once asked each of 560 sections. That needs a child's words to be in its parent's. An accent at the start of an inline element breaks it, because it joins the letter before. Such text is marked odd when it is read: every child is asked there, and no found place outlives a change on that page.

**One observer.** Guesses for lost comments and the decision marks hear about changes from the kept reading. Tearing the layer down stops it. An edit left open is committed by the teardown and runs one more pass, so `replay.ts` lets go again after it.

An element's words are put together from its own loose text and its block children's words, so a changed paragraph does not make its containers read the page again. Loose text is normalized twice, because one pass can bring an accent next to its letter by removing the zero-width character between them, and only the next joins the two. The renewed reading is a new object after any change that counts, because `likeness.ts` and `repaint-range.ts` remember by reading. The rings are made again whenever an element came or went: one new neighbor changes the rings of everything below it.

## `signature.ts`, `element-markup.ts`: elements with no words

An image is its `src`, `alt` and `srcset`. A signature is chosen when the reference is made, never tried later because the words failed. An embedded image is saved once, in the subject; its signature holds a digest, because one comment on an embedded picture once stored it three times, 516 KB in all. The fields are named and separated, so a longer value never reads as another element's signature. An unnamed svg is told apart by a digest of its drawing. An svg's text is never part of the page's words: chart labels would join the paragraph beside them.

## `describe.ts`: what a person and an agent are shown

The label says what a person would: the file name, the heading, the caption. The ordinal is counted through the heading's whole section, because a row of images usually has one wrapper each. The subject carries the element as the author wrote it, never Lahe's own attributes.

`page-reading.ts` also answers which elements carry a stamp, an author's name or a choice group, from indexes built once, so three hundred records read the page no more than one does.

`where` for the scope element itself names its parent too (`html > body`), as it always has; stored references hold that spelling.

## `pointing.ts`, `likeness.ts`, `saved-identity.ts`: where a lost comment points

A write needs certainty and this is only a mark, so it may guess, and it must say that it guessed. The agent never hears of the guess.

The margin matters more than the points. Two candidates at 71 and 70 give no answer: that is two rows that swapped, and no change to the points makes it right. Place is not a point. It settles a tie and nothing else, because a rebuild moves things.

The text check in a tie is for a removed passage. Its neighbor moves up into the empty place and stands at the saved path; its text is then the saved text before or after, and it is refused.

Every guess looks at every element, so everything read from the page is kept in the reading and shared by all the lost records of a pass. Elements that look the same are scored once. The two shortcuts skip only elements that can neither win nor tie; a change to the points must check the 40 in both.

A stored reference of any age is read once, in `saved-identity.ts`: a missing or wrongly typed field counts as not saved. A class name saved twice is still counted twice, because the overlap has always been worked out that way.
