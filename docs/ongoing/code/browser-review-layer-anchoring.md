---
read-when: Changing a file in src/browser/review-layer/anchoring/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/anchoring/`: finding the words a record is about

Today this folder holds `regions.ts` and `uniqueness.ts`. The anchor engine joins them in a later slice of the [TypeScript migration](../../features/20261112.01_typescript_migration/parts/target_layout.md). The old paths, `src/shared/regions.js` and `src/shared/uniqueness.js`, forward here until the migration's finishing slice.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `regions.ts`: region labels, and the lost state a failed mint leaves

Record identity is the record's reference, never its display label. Two paragraphs under one heading get the same label; if identity were the label, the second edit would overwrite the first. Labels may collide; references may not. A label is pinned at first touch and never recomputed: the page repaints, a heading changes, a sibling is inserted, and a recomputed label would rename a row in the rail under the reviewer.

The label sources, in order and why: the author's own `data-review-region` (they named it); the element's id (stable and meaningful to the author); its accessible name (a human-written name); a name the element carries in its own content, such as an image's file name or an svg's title (what a person says out loud, and it does not collide the way a position does); the nearest preceding heading and a position (how a person describes it); a tag and a position (always available); a text snippet (only with no tag, which should not happen). Every source reads a descriptor, not a DOM node, so the rules test without a browser. The ordinal is counted through the heading's section, not among siblings, because a row of images is usually written one per wrapper and counted among siblings all three would be "img 1". A region with no label at all throws: a blank row in the rail is worse than a loud failure.

A failed mint is stamped lost at the moment it fails, here rather than in each caller, because the comment surface and the edit recorder both stamp it and a caller that forgot was the original silent bug. A minted reference whose text cannot identify it (one of 73 identical buttons) is lost too: "ok" means the click was captured, "lost" means nothing in `review.json` will let an agent place it, and both can be true. A stamped element is never lost, because the id plus the path and the ordinal among identical siblings is enough to pick the right twin in the source.

## `uniqueness.ts`: whether a match is safe to write to

A write needs a unique candidate, not a high score. A confidence that replay thresholds gets tuned into meaninglessness, and fails on the case that matters: two identical list items that swapped places match exactly, have symmetric context and score high on any scalar, so each record binds confidently to the other's node. The dangerous errors are high-confidence ambiguous. So this is a predicate with no number in it: candidates found only by structure are not eligible; none eligible, no bind; exactly one, bind; more than one, keep those whose prefix and suffix both match and bind only if exactly one survives. A tie of two perfect matches fails closed. Corroboration is recorded and never changes the verdict; a caller reading it to decide whether to write has reintroduced the score. Context is compared normalized and one-sided-tolerant, because a repaint can shorten the text either side of a region without the region moving; an empty stored context (the region was first or last) matches anything, so it can never be what eliminates a rival. A stored reference comes back from storage as it was written, and the check at the server's door does not look inside it, so context that is not a string is read as missing instead of throwing; it eliminates no rival, which fails closed. The anchor engine and replay both call this one predicate and map a refusal to the same failure code, so they cannot disagree about what the reviewer is told.
