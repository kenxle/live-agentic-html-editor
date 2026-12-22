---
read-when: Building or reviewing slice B3 of the TypeScript migration.
---

# B3 spec: the anchor engine, rebuilt as fourteen anchoring modules

This slice converts `src/layer/anchor.js`: the code that writes down where a comment or an edit belongs, and finds that place again on a page that has changed. It is a rebuild to the behavior below, test first, not a translation. Behavior statements are numbered A1 to A62.

**The rule everything serves.** A record that lands on the wrong element is the worst failure this tool has. When the engine is not sure, it refuses and says why. The refusals in A33 to A42 may not change: not when they happen, not the code, not one letter of the sentence.

Sources read: `CLAUDE.md`; the plan ("How each slice is built", the browser chain table, "Tests that read source text"); the architecture (Questions 2, 5, 6, 7, 8); `parts/target_layout.md`; the B1 and C2 specs and `B1.md`; `docs/ongoing/code/README.md` and `browser-review-layer-anchoring.md`; `PERFORMANCE.md`; `FINGERPRINTING.md`; `docs/diagrams/finding_the_region.md`; the old file whole; every caller of every export; the unit suites and browser specs named below; the modules already in `anchoring/`.

Every count here comes from a script run on the slice's branch at `33bf314d`. Every signature in section 5 was compiled with the repository's strict settings against real `Element`, `HTMLElement`, `SVGElement`, `HTMLImageElement` and `Document` values.

## 1. Scope

### Old file

| Old file | Lines | Comment lines | Registers as |
| --- | --- | --- | --- |
| `src/layer/anchor.js` | 2,255 | 804 | `anchor` |

### New modules, all under `src/browser/review-layer/anchoring/`

| Module | One job | In the manifest's `modules` |
| --- | --- | --- |
| `anchor.ts` | Finding a saved reference on the page, or refusing (the ladder) | yes, first |
| `mint-reference.ts` | Making a reference for an element | yes |
| `describe.ts` | What an element is called, and what an agent is shown of it | yes |
| `element-readers.ts` | One question about one element, for callers outside the engine | yes |
| `page-tree.ts` | Where a search starts, and which elements it reaches | yes |
| `reading-session.ts` | Sharing one reading of the page, and dropping it when the page changes | yes |
| `reference.ts` | The saved reference: its shape, and reading a stored one of any age | yes |
| `page-element.ts` | The narrow element interface, and the small questions asked of one element | no |
| `page-reading.ts` | One reading of the page: each fact worked out at most once | no |
| `page-headings.ts` | Which heading an element is under | no |
| `element-markup.ts` | An element's opening tag, and an svg's drawing, as text | no |
| `signature.ts` | What an element with no words is recognised by | no |
| `identity.ts` | Path, fingerprint, `where`, and which twin | no |
| `candidates.ts` | Which elements hold a probe, their context, and the climb to the saved tag | no |

esbuild follows the imports, so a module that only the engine uses needs no manifest entry. `mint.ts` is already a file name in `src/domain/`, hence `mint-reference.ts`.

### Bridges, tests and docs

- `src/layer/anchor.js` becomes the forwarder (section 5, "Bridges").
- Four old callers change with it: `replay.js`, `index.js`, `editing.js`, `pointing.js` (section 3). `comments.js` loses its cap constant.
- `uniqueness.ts` loses the fields nobody reads (D4).
- New tests under `test/unit/browser/review-layer/anchoring/`, listed in section 5.
- Docs: section 10.

## 2. Behavior

"Element" means a page element. "Scope" is the element a search starts from, normally `body`. "Unskipped" is defined in A2. "Worded" means its words (A5) are not blank.

### The page a search sees (`page-tree.ts`, `page-element.ts`)

- **A1. The scope.** `scopeOf(root)`: an element is its own scope; a document gives its `body`, else its root element; nothing gives null. `scopeFor(element, root)` adds a fallback when `root` gives nothing: the element's own document's `body`, else the top of the tree the element is in. `scopeOf(root, element)` had that fallback built in; its only callers that passed an element also passed a document.
- **A2. Skipped.** An element is skipped, with everything in it, when its tag is one of `script style template noscript head link meta title iframe object embed svg canvas`, or when it is Lahe's own (`isToolNode`). `SKIP_TAGS` stays an exported plain object keyed by lowercase tag, because three old callers and one old test read it with `hasOwnProperty`.
- **A3. Reached.** `eachElement(scope, visit)` visits every reached element in document order, the scope itself left out. Reached means unskipped, plus `svg` and `canvas` themselves (a "drawing"), which are visited and never entered. A tool node is never reached, drawing or not.
- **A4. The author's name.** `authorNameOf(element)` is its `data-review-region` value, or null.
- **A5. Words.** An element's words are `normalizeText(blockTextFromNode(element, skip))`, where `skip` leaves out every skipped element except the element asked about. So `wordsOf(svg)` reads the svg, and `wordsOf(p)` never contains an svg's text.

### One reading of the page (`page-reading.ts`, `reading-session.ts`)

- **A6. Shared.** Inside `withPageReading(root, run)`, every operation whose scope is that root's scope works from one reading. Outside, each operation makes its own and drops it. `run`'s value is returned.
- **A7. Never stale.** With a watcher (A9), every engine call inside the session first asks whether the page has changed since the reading was made. If it has, the call starts a new reading. The caller says nothing: the old `pageMayHaveChanged` callback is gone. This holds for a change made between two calls in the same task, because the watcher's pending records are read directly.
- **A8. What counts as a change.** Any added or removed node, any text change, and any attribute change except one on Lahe's own attributes. Of Lahe's own, the stamp (`data-lahe-id`) and the role (`data-lahe`) do count. A reading never outlives a write by the page either, since nothing else runs during a session.
- **A9. No watcher.** The watcher is the page window's `MutationObserver` on the root, for subtree children, text and attributes. When the root has no window with one (a root that is an element, a simulated page), nothing can say whether the page changed. Then `resolve`, `mint`, `descriptorFor`, `subjectFor`, `isContainerOfBlocks`, `findByStamp` and a nested `withPageReading` each start a new reading, and the one-element readers (A20) trust the session's current one.
- **A10. Nested.** A session inside a session with the same scope joins the outer one. One with a different scope has its own, and the outer one is back afterwards. An operation whose scope is not the session's makes its own reading.
- **A11. Cleaned up.** When `run` returns or throws, the watcher is disconnected and the session is over. A throw passes through.
- **A12. No root.** `withPageReading(null, run)` runs `run` with no session.

### Neighbors and headings (`page-reading.ts`, `page-headings.ts`)

- **A13. Siblings.** An element's siblings are its parent's unskipped children, plus the element itself when it is skipped (an svg has neighbors).
- **A14. Rings.** An element's rings are the elements from itself upward, below the scope, that have more than one sibling. Ring 0 is the nearest. An element with no such ring, and the scope itself, has one ring with nothing before or after.
- **A15. Sides.** The text before a ring is the words of the siblings before it, in order, blanks left out, joined by one space and normalized; the same after it. A ring number past the last ring reads the last ring; a missing, negative or non-number one reads ring 0.
- **A16. Heading, climbing.** An element's heading is looked for from the element upward, one level at a time, stopping below the scope. At each level A17 then A18 apply; the first heading found wins. None found is null, and the scope's own heading is null. `h1` to `h6` count, by exact tag, when their normalized `textContent` is not blank; the answer is that text.
- **A17. Heading, forward.** Only when the climbing element has no words: look at the siblings after it, in order. A worded heading wins. Any other sibling with words ends the look. A heading inside a sibling does not count here. (An icon sits above its own panel's title.)
- **A18. Heading, backward.** Look at the siblings before it, nearest first. A sibling that is itself a worded heading wins. Otherwise the last worded heading inside it wins, looking only through unskipped elements, where a heading nested in a heading beats the outer one.
- **A19. No distance limit.** The search has no step limit (D1).

### Where an element is (`identity.ts`, `element-readers.ts`)

- **A20. One-element readers.** `headingOf`, `pathOf`, `fingerprintOf` and `foundContextFor` take an element and a scope; `wordsOf` and `signatureOf` take an element. They answer A16, A21, A22, A24, A5 and A25.
- **A21. Path.** The scope's tag, `>`, then `tag:n` for each element from below the scope to the element, joined by `>`. `n` counts same-tag children of the parent, skipped ones included, from 1. The scope's own path is `body>`.
- **A22. Fingerprint.** `tag`, `element_id` (null when absent or blank), `classes` (in order, no repeats, none starting `lahe-`), `chain` (up to four parents, nearest first, each `tag`, `id`, `classes`, ending at the scope, which is included), and `ordinal` (the `n` of A21; 0 with no parent).
- **A23. Where, and which twin.** `where` is up to eight elements from the outermost to the element, below the scope, each `tag#id.class.class`, joined by ` > `; the scope's own is just its tag, id and classes. Twins are reached elements with the same tag, the same words and the same `where`; the reference records `{index, of}` among them in document order, or `{1, 1}` when the element is not itself reached.
- **A24. Found context.** `foundContextFor(element, scope, stored)` reads the ring at `stored.context_level` and cuts each side to the length stored: the end of the text before, the start of the text after. A side with nothing stored gives an empty string without being read (D8).

### Elements with no words (`signature.ts`, `element-markup.ts`)

- **A25. Signature.** `tag|name=value|...`, values normalized. For `img` the names are `src`, `alt`, `srcset`; for anything else `aria-label`, `id`, `href`, `value`. An svg adds `title=` and `desc=` (the first such descendant's text), then `text=`. An element that says nothing has an empty signature. Saved signatures must stay byte for byte the same.
- **A26. The svg's text.** When a name, title, description or drawn text says something, `text=` is all text in the svg, `script` and `foreignObject` included; otherwise it is empty. "Drawn text" leaves out `script`, `foreignObject` and tool nodes. An svg that says nothing else gets `drawing=` and the digest name of its markup: attributes sorted by name, Lahe's own removed, blank text dropped. An svg with nothing in it says nothing.
- **A27. Embedded values.** A value that is a `data:` URL is written as its `embeddedName`. `alt` text that merely contains `=data:` is left as it is.
- **A28. Old signatures.** A saved signature holding a whole `data:` URL (it matches `/=\s*data:/i` and has no `=embedded:`) is compared with signatures written the same old way.
- **A29. Opening tag.** `<tag name="value" ...>` in the page's attribute order, values escaped, Lahe's own attributes left out. For a subject, an embedded `src` is written as the subject's `src` pointer. `video`, `audio` and `picture` are followed by the opening tags of their `source` children. An svg is written whole, with local names, without `script`, `foreignObject` or tool nodes.

### Reading a stored reference (`reference.ts`)

- **A30. Any age, any damage.** `readReference(stored)` never throws. It gives a choice (`kind` is `"choice"`) or a region. For a region: `probe` is words, a signature or none; only `probe_kind: "element"` makes a signature, so a reference from before that field is words. A blank or non-text probe is none. `stamp`, `attr`, `prefix`, `suffix` and `fingerprint.tag` that are not text are missing. A `context_level` that is not a number above 0 is 0. Every other field is ignored.

### Finding candidates (`candidates.ts`)

- **A31. By words.** A candidate is an innermost element, the scope included, whose words equal or contain the saved words. The page's words must contain the saved ones, never the reverse: a block that lost half its words is not a candidate. An element whose own words do not contain them is not entered.
- **A32. By signature.** The same rule over signatures: reached elements and the scope, equal or containing, innermost only.
- **A33. The verdict.** `selectUnique` decides, and nothing here weighs or ranks:
  - no candidate: refuse, `no_text_match`, `ANCHOR_NO_TEXT_MATCH`;
  - one: bind, `unique`, whatever is around it now;
  - several, exactly one of which has both sides agreeing with the stored ones: bind, `context_eliminated_rivals`;
  - several otherwise, none or many agreeing alike: refuse, `ambiguous`, `ANCHOR_AMBIGUOUS`.
  `considered` is the number of candidates. The path, the heading and the ordinal are never asked.
- **A34. Words gone, name still there.** When there is a probe, no candidate, and an unskipped element still carries the saved `data-review-region` name: refuse, `structure_only`, `ANCHOR_STRUCTURE_ONLY`, `considered` 0. A drawing carrying the name does not count.
- **A35. The climb.** When the element bound has neither the saved tag nor `tagAfter`, climb while the parent's words are exactly the same, up to the scope, and take the first with either tag. If none, keep the element bound. With no saved tag there is no climb. The climb never counts toward uniqueness.

### `resolve(stored, root, options)` (`anchor.ts`)

The first rung that applies answers. Only the words rung is reached by falling through.

- **A36. Choice.** Applies to a choice reference, and never falls through. The groups are the scope and reached elements with the class `choice` whose `data-choice` is the name.
  - One: bind, `the group named X`.
  - None, or a name off the choice grammar: refuse, `CHOICE_GROUP_GONE`, `no group named X is on this page`, `considered` 0.
  - Several: refuse, `CHOICE_GROUP_TWICE`, `two groups on this page are named X`.
- **A37. Container.** Applies when `options.placement` is `start_of_container` and the saved tag is `main` or `body`, and then never falls through. It looks for that tag among the scope and reached elements.
  - One: bind, `the page's one main`.
  - None: refuse, `ANCHOR_NO_TEXT_MATCH`, `no main on the page`.
  - Several: refuse, `ANCHOR_AMBIGUOUS`, `more than one main`.
- **A38. Stamp, absent.** No saved stamp, or no element carrying it: go on to the words. The scope can carry it.
- **A39. Stamp, twice.** Several elements carry it: refuse, `ANCHOR_AMBIGUOUS`, `two elements carry this id`. The words are not tried.
- **A40. Stamp, other words.** One element carries it, there is a probe, and the element's words (or its signature, for a signature probe) are blank or do not contain the probe: refuse, `ANCHOR_NO_TEXT_MATCH`, `the stamp points at different words`, `considered` 1. The words are not tried.
- **A41. Stamp, agreeing.** Otherwise bind that element, reason `stamp`. There is no climb.
- **A42. Words.** A31 to A35.
- **A43. The answer.** `bound`, `element`, `via` (`choice`, `container`, `stamp` or `words`), `reason`, `failureCode`, `considered`, `survivors`. A refusal always has `element` null and a code; a bind has `failureCode` null and `survivors` 1. `survivors` is 0 on a refusal by any rung but the words.
- **A44. No page.** With no root, a choice refuses as in A36, a container as in A37, everything else with `no_text_match`. Nothing throws.

### `mint({element, root})` (`mint-reference.ts`)

- **A45. The reference.** These fields, in this order, since the record is stored and read as JSON: `id` (`ref_` and hex digits), `probe`, `probe_kind`, `prefix`, `suffix`, `path`, `heading`, `attr`, `minted_at`, `stamp`, `where`, `ordinal`, `text_unique`, `not_unique_reason`, `context_level`, `fingerprint`, `ok`, `failure`.
- **A46. A click is never lost.** A mint always gives a reference: `ok` is true and `failure` null. What can go wrong is said by `text_unique` and `not_unique_reason`.
- **A47. The stamp comes first.** An element that has a stamp keeps it. Otherwise it gets `e` and random base-36 characters, written on the element before the page is read. An element that cannot take an attribute, or throws, gets null.
- **A48. The probe.** The element's words. A drawing, or an element with no words, uses its signature. One with neither has a blank probe and is not unique.
- **A49. Widening.** Try ring 0 with one whole sibling each side, then two, and so on; then ring 1, and up to the top. At each step store the two sides and the ring number, and run A33 against the whole page. Stop at the first step that binds and, after A35, binds the clicked element: `text_unique` true.
- **A50. When a ring stops helping.** Leave a ring as soon as one more sibling does not lower the number of survivors.
- **A51. Nothing separates them.** When every ring is used up: `text_unique` false, ring 0 with one sibling each side stored, and `not_unique_reason` `not_unique_in_containing_block` when there were several candidates, else `not_found_in_root`.

### Describing an element (`describe.ts`)

- **A52. Descriptor.** `authorName`, `id`, `ariaLabel`, `name`, `heading`, `ordinal`, `tag`, `text` (null when blank). `labelFor` reads it.
- **A53. Its own name.** For an `img`, the file name in `src` without folder, query or fragment, else its `alt`. An embedded `src` has no file name (D2). For an svg, its title. Anything else, null.
- **A54. Ordinal.** Its place, from 1, among reached elements with the same tag and the same heading. 1 when it is not reached.
- **A55. Subject.** `tag`, `src` and `alt` as written, `html` (A29), and `near`: the words of the first worded sibling after it at ring 0, else the nearest worded one before, cut to `NEAR_MAX` (160) characters, else null.
- **A56. A container of blocks.** True when the element has two or more worded, unskipped block children, looking through a single worded block child that holds the same words.

### Cost, counted

Counts are calls to the page (`getAttribute`, `children`, `firstChild`, `textContent`), never time. `E` is the number of elements.

- **A57. Once per reading.** In one reading, each element's words, children, role, stamp, group name and signature are read from the page at most once, however many records are resolved.
- **A58. Records are nearly free.** Resolving 300 records in one session reads the page no more than resolving one record that needs every fact. Records found by stamp, by signature or by choice read nothing after the first.
- **A59. One record.** One `resolve`, one `mint` or one `descriptorFor` outside a session makes at most 12 `getAttribute` calls per element of the page.
- **A60. Rows alike.** With `k` identical rows, `mint` and `resolve` still meet A59: the text around a row is a slice of one joined line, not joined again per row.
- **A61. Context only when needed.** With no candidate or one, no context is read.
- **A62. Headings.** In one reading, whether an element holds a heading is worked out at most once, so asking for every element's heading costs one pass over the page.

## 3. Callers

Every reader of the module, found by name across `src/` and `test/`.

| Caller | Reads | What B3 changes |
| --- | --- | --- |
| `replay.js` 673-708 (`sharedTextMemo`, `runPass`) | `withSharedTextMemo` | Uses `withPageReading(ctx.root, ...)` around the whole loop over `PASS_ORDER`, and drops the `pageMayHaveChanged()` call. The guard for an engine without it stays, under the new name |
| `replay.js` 503, 525, 829, 2329-2333, 2405, 2523, 2606-2616, 3019, 3056 | `SKIP_TAGS`, `PROBE`, `findByStamp`, `scopeOf`, `STAMP_REASON`, `resolve` | Nothing |
| `replay.js` 3416 | `isPageSized`, `scopeOf` | Nothing. `isPageSized` left the engine earlier, so this branch is dead. B5 removes it |
| `index.js` 1372-1383 (`repaintHighlights`) | `withSharedTextMemo` | `withPageReading(doc, ...)`, no `pageMayHaveChanged()` |
| `index.js` 1312 | passes the module to `tab_edits.js` | Nothing |
| `editing.js` 4311-4315 (`itemFor`) | `resolve`, through `elementFor`, once per edit record | The loop runs inside `anchor.withPageReading(doc, ...)`. Opening an edit read the page once per edit record |
| `editing.js` 4371, 4386, 4392, 4431 | `resolve`, `mint`, `descriptorFor`, `subjectFor` | Nothing. The `range` passed to `mint` was never read; B11 stops passing it |
| `comments.js` 358, 3456 | `HEADING_SCAN_CAP` | Both lines go (D1) |
| `comments.js` 505, 517, 539, 546, 549, 1262, 2224, 2227, 2888, 2949, 2980, 3016 | `SKIP_TAGS`, `headingOf`, `scopeOf`, `wordsOf`, `NEAR_MAX`, `subjectFor`, `mint`, `descriptorFor`, `resolve`, `PROBE` | Nothing. `scopeOf(doc, element)` still works: the second argument is ignored, and every caller passes a document |
| `highlight.js` 508-510 | `isContainerOfBlocks`, `wordsOf` | Nothing |
| `tab_edits.js` 741 | `resolve` | Nothing |
| `pointing.js` 193 | `attrOf`, `AUTHOR_ATTR` | `anchor.authorNameOf(node)` |
| `pointing.js` 278 | `withPassIndex(scope, ...)` | `anchor.withPageReading(root, ...)` |
| `pointing.js` 210, 215, 218, 268, 279, 392, 448, 449, 462, 464 | `pathOf`, `foundContextFor`, `headingOf`, `scopeOf`, `eachElement`, `resolve`, `fingerprintOf` | Nothing |
| `test/fixtures/assets/replay-boot.js` 245 | `STAMP_ATTR` | `LAHE.markers.STAMP_ATTR` |
| `replay-boot.js`, `editing-boot.js`, `cp1-boot.js` | `mint`, `resolve` | Nothing |

Fields of a stored reference read elsewhere: `domain/review-json.ts` (`stamp`, `where`, `ordinal`, `text_unique`), `domain/run-record.ts`, `service/handled_check.js` (`text_unique`, `fingerprint.tag`), `regions.ts` (`ok`, `failure`, `text_unique`, `stamp`, `not_unique_reason`), `replay.js`, `comments.js` and `editing.js`. `replay.js` 2498-2510 puts a refusal's `reason` into `region.lost.reason`, which an agent reads in `review.json`.

### Exports with no reader

Removed. No reader in `src/` or `test/`: `MINT_FAILURE_CODE`, `ELEMENT_ONLY_TAGS`, `CHOICE_FAILURE`, `isChoiceGroup`, `choiceGroupsNamed`, `candidatesFor`, `contextTextsOf`, `stampFor`.

Removed. Read only by old tests: `MINT_FAILURE`, `emptyRef`, `openingTagOf`, `ordinalInSection`, `withTextMemo`, `STAMP_ATTR`.

Removed with their callers changed: `withSharedTextMemo`, `withPassIndex`, `HEADING_SCAN_CAP`, `AUTHOR_ATTR`, `attrOf`.

Also gone: `resolve`'s `accept` option (one old test passes it, no source caller), `verdict.key` and `verdict.corroboration` (no reader outside tests).

### Text checks that become types

| Old check | New |
| --- | --- |
| `ref.kind === "choice"`, `probe_kind === "element"`, the old-signature test | `SavedReference` and `SavedProbe`, made once by `readReference` |
| `verdict.via` as free text, missing for words | the `via` union of `Resolution` |
| `reason` as free text | a literal type per rung, the sentences included |
| `failureCode` as free text | `FailureCode`, from `contract/failures.ts` |
| `not_unique_reason` | `NotUniqueReason`, also used by `regions.ts` |
| container tags by `indexOf` | `CONTAINER_TAGS`, already in `blocks.ts` |
| `legacy` as true or undefined | `SignatureSpelling`, `"embedded"` or `"raw"` |
| `STAMP_REASON.DUPLICATED` compared to pick a code | the code is written beside the reason |

## 4. Hot paths and limits

### What each hot operation costs

Measured by counting calls on a simulated page of 10,152 elements (500 sections of paragraphs, images and figures, and 50 choice groups). "Rows alike" is a list of 1,600 identical rows. "Deep page" is `simulated_page.js`'s knowledge tree, about 4,200 elements and 26 deep.

| Operation | When it runs | Old `getAttribute` calls | Grows with | New |
| --- | --- | --- | --- | --- |
| Resolve one record by its words | a highlight repaint, a wash, an edit's own element | 31,070 | page | A59; no heading or path is worked out |
| Resolve one record by signature | the same, for an image | 60,983 | page | A59 |
| 300 word records, one shared reading | a replay pass; the highlight repaint | 380,001 | page, plus about 1,170 per record | A57, A58 |
| 300 image records, one shared reading | the same, when the rebuild dropped the stamps | **18,294,900** | page x records | A57, A58. **Fixed here** |
| 50 choice records | twice a pass | **1,525,200** | page x records | one reading, for the whole pass. **Fixed here** |
| Mint one paragraph | a new comment or edit | 52,561 | page | A59 |
| Describe one paragraph | the same | 181,488; on the deep page **2,065,510** | page x distance to a heading | A59, A62. **Fixed here** |
| Mint, rows alike | the same | **5,140,815** | rows x rows | A60. **Fixed here** |
| Resolve, rows alike | any resolve | **5,121,602**, and 74 million characters joined | rows x rows | A60. **Fixed here** |
| Open an edit on a block with no record | a click | one whole resolve per edit record | page x records | one reading. **Fixed here** in `editing.js` 4311 |
| Best guess for one lost record | every pass, per lost record | 195,711 | page x lost records | the reading is shared by all of them; the scoring stays, and is B4's |
| Subject of one element | a new comment or edit | 600 | siblings | A57 |

No keystroke, hover or poll calls the engine by itself. Hover reaches it when a chart redraws and causes a quiet replay pass, which is the replay row.

### What still grows, left as it is

- **Reading words costs elements x depth.** Each element's words are read by walking everything in it. That is the largest cost of a reading, it happens once per reading, and combining children's words instead would need a new normalizer rule. Not worth the risk here.
- **A write drops the whole reading.** A pass that writes 50 edits onto a rebuilt page reads it 51 times, as today. Keeping the parts a write did not touch would fix it. That belongs with B5, which owns what a pass writes. The pass after it writes nothing and reads once.
- **An embedded image's digest is worked out once per reading.** Today it is once per image record.
- **Asking the watcher costs one browser call per engine call.** `bestGuess` makes about four per element. B4 can hold the reading itself and ask once.

### Limits

The file has no timer, no retry and no time budget. It has these limits:

| Limit | What it bounds | On a slow Mac | Verdict |
| --- | --- | --- | --- |
| `HEADING_SCAN_CAP`, 2,000 steps | the heading search | the same answer, but a long page gets "no heading" on any Mac | **Removed** (D1). A62 bounds the work instead |
| "Stop widening when survivors stop falling" | mint's sideways steps | the same answer | Keep (A50) |
| `FINGERPRINT_DEPTH`, 4 parents | the size of a record | none | Keep. It is a shape saved in records |
| `WHERE_DEPTH`, 8 elements | the same | none | Keep |
| `NEAR_MAX`, 160 characters | the same | none | Keep |

Three old tests fail on a slow machine, not on slow code: 1,500 ms in `best_guess_speed.test.js` (both cases) and in `best_guess_speed.spec.js`, and 8,000 and 2,000 ms in `pointing.test.js`. B3 rewrites all five checks to count page calls (sections 6 and 8).

## 5. Module design

### Rules every module follows

- The rules of `docs/ongoing/code/README.md`: no `any`, no `as` but `as const`, no `!`, no comment but the header, named exports, explicit export types, no exported `let`.
- **The engine's own element type is plain, not generic.** `PageElement` refers to itself. A function that gives nothing back to the caller (`mint`, `headingOf`, `subjectFor`) takes a `PageElement`, and an `HTMLElement` or an `SVGElement` fits with no type argument. A generic `E extends PageElement<E>` on these was tried first and failed to compile: TypeScript infers `E` as `HTMLElement`, whose `children` are plain `Element`.
- **Only what hands an element back is generic**: `scopeOf`, `eachElement`, `resolve`, `findByStamp`. The element type is inferred from `children`, never from the argument itself (`TreeScope`), because an `HTMLElement`'s children are plain `Element`s. So a `Document`, an `Element` and an `HTMLElement` all give `Element` back, with no type argument.
- **The way back from the shared reading is a real check.** The session holds plain `PageElement`s, so it cannot promise a caller's own type. `isInside(scope, node): node is E` climbs from the node to the scope, and that is true at run time, not a cast in disguise.
- `setAttribute` and `defaultView` are optional members, because an element that cannot be written and a page with no window are real cases (A47, A9). Everything else is required.
- Module state: `reading-session.ts` holds one private `let`, the open session. No other module holds any.

### `page-element.ts`

```ts
import type { TextSourceNode } from "../../../domain/block-text.ts";

export interface PageAttribute {
  readonly name: string;
  readonly value: string;
}
export interface DocumentOf<E> {
  readonly body: NoInfer<E> | null;
  readonly firstElementChild: E | null;
}
export interface PageElement extends TextSourceNode {
  readonly tagName: string;
  readonly localName: string;
  readonly textContent: string | null;
  readonly parentElement: PageElement | null;
  readonly children: ArrayLike<PageElement>;
  readonly childNodes: ArrayLike<TextSourceNode>;
  readonly attributes: ArrayLike<PageAttribute>;
  readonly ownerDocument: DocumentOf<PageElement>;
  getAttribute(name: string): string | null;
  setAttribute?(name: string, value: string): void;
}
export interface TreeElement<E> extends PageElement {
  readonly parentElement: (NoInfer<E> & PageElement) | null;
  readonly children: ArrayLike<E & PageElement>;
}
export type PageRoot = PageElement | DocumentOf<PageElement>;
export type TreeScope<E> = NoInfer<E> & TreeElement<E>;
export type TreeRoot<E> = TreeScope<E> | DocumentOf<E & TreeElement<E>>;

export declare function tagOf(element: PageElement): string;
export declare function classesOf(element: PageElement): readonly string[];
export declare function isInside<E extends PageElement>(scope: TreeScope<E>, node: PageElement): node is E & TreeElement<E>;
```

`firstElementChild` of a document is its root element, and it is the one member of a real `Document` typed as plain `Element`, so inference comes from it.

### `page-tree.ts`

```ts
import type { DocumentOf, PageElement, PageRoot, TreeScope } from "./page-element.ts";
import type { TextSourceNode } from "../../../domain/block-text.ts";

export declare const SKIP_TAGS: {
  readonly script: 1; readonly style: 1; readonly template: 1; readonly noscript: 1; readonly head: 1; readonly link: 1;
  readonly meta: 1; readonly title: 1; readonly iframe: 1; readonly object: 1; readonly embed: 1; readonly svg: 1; readonly canvas: 1;
};
export declare function isSkipped(node: TextSourceNode): boolean;
export declare function isDrawing(element: PageElement): boolean;
export declare function scopeOf<E extends PageElement>(root: E | DocumentOf<E> | null | undefined): E | null;
export declare function scopeFor(element: PageElement, root: PageRoot | null | undefined): PageElement;
export declare function eachElement<E extends PageElement>(scope: TreeScope<E>, visit: (element: E) => void): void;
export declare function authorNameOf(element: PageElement): string | null;
```

### `page-reading.ts`

```ts
import type { PageElement } from "./page-element.ts";
import type { SignatureSpelling } from "./signature.ts";

export interface Siblings {
  readonly list: readonly PageElement[];
  readonly at: number;
  readonly after: number;
}
export interface Sides {
  readonly before: string;
  readonly after: string;
}
export interface PageReading {
  readonly scope: PageElement;
  words(element: PageElement): string;
  signature(element: PageElement, spelling: SignatureSpelling): string;
  siblings(element: PageElement): Siblings;
  tagOrdinal(element: PageElement): number;
  heading(element: PageElement): string | null;
  rings(element: PageElement): readonly PageElement[];
  sides(ring: PageElement): Sides;
  elements(): readonly PageElement[];
  withTag(tag: string): readonly PageElement[];
  withStamp(stamp: string): readonly PageElement[];
  choiceGroups(name: string): readonly PageElement[];
}
export declare function readPage(scope: PageElement): PageReading;
```

- Everything is worked out when first asked and kept in maps keyed by element or parent. Making a reading reads nothing.
- `list` is the parent's unskipped children; the siblings before an element are `list` up to `at`, those after start at `after`. For a skipped element the two are equal.
- `elements()` is every reached element in document order, without the scope. `withTag`, `withStamp` and `choiceGroups` are indexes over the scope and that list, each built in one pass and looked up by name. Use `Map`, so a stamp of `constructor` finds nothing.
- `sides(ring)` cuts one joined line per parent, by position. The line is built once from the siblings' words, with each sibling's start and end kept beside it. This is A60.
- `rings` gives the element itself for the scope and for an element with no ring, and `sides` of those is two empty strings (A14).

### `page-headings.ts`

```ts
import type { PageElement } from "./page-element.ts";
import type { Siblings } from "./page-reading.ts";

export interface HeadingFacts {
  readonly scope: PageElement;
  words(element: PageElement): string;
  siblings(element: PageElement): Siblings;
}
export declare function createHeadings(facts: HeadingFacts): (element: PageElement) => string | null;
```

- Three maps make A62 hold: a heading's own words; the last worded heading inside an element; and, for each sibling position, the nearest heading at or before it. The third is what keeps 10,000 siblings with no heading from costing 10,000 x 10,000 steps. Fill it with a loop, not recursion: a page can have more siblings than the stack has frames. The forward look (A17) needs the same: for each position, the next sibling that is worded.
- **This is the module to review most closely.** Its page calls are counted by a test, but steps over its own arrays are not.

### `reading-session.ts`

```ts
import type { PageElement, PageRoot } from "./page-element.ts";
import type { PageReading } from "./page-reading.ts";

export interface PageChange {
  readonly type: string;
  readonly attributeName: string | null;
}
export interface PageObserver<Target> {
  observe(target: Target, options: {
    readonly childList: boolean; readonly characterData: boolean; readonly attributes: boolean; readonly subtree: boolean;
  }): void;
  takeRecords(): readonly PageChange[];
  disconnect(): void;
}
export interface PageView<Target> {
  readonly MutationObserver: new (callback: () => void) => PageObserver<Target>;
}
export interface WatchedRoot<Target> {
  readonly defaultView?: PageView<Target> | null;
}
export declare function withPageReading<Target extends PageRoot, T>(
  root: (Target & WatchedRoot<NoInfer<Target>>) | null | undefined,
  run: () => T
): T;
export declare function pageReadingOf(scope: PageElement): PageReading;
export declare function elementReadingOf(scope: PageElement): PageReading;
```

- `pageReadingOf` serves the operations A9 lists; `elementReadingOf` serves the one-element readers. They differ only when there is no watcher.
- The session is `{ scope, watcher, reading }`. It needs no observer callback: a session ends before the callback could run, so `takeRecords()` sees everything.
- `run` is synchronous. A promise would return with the session closed and quietly read on its own; no caller passes one.

### `element-markup.ts`

```ts
import type { PageElement } from "./page-element.ts";

export type SourceStyle = "whole" | "pointer";
export type SvgStyle = "as_written" | "canonical";
export declare function openingTag(element: PageElement, source: SourceStyle): string;
export declare function subjectMarkup(element: PageElement): string;
export declare function svgMarkup(svg: PageElement, style: SvgStyle): string;
export declare function hasContent(svg: PageElement): boolean;
export declare function isExcludedFromSvg(element: PageElement): boolean;
export declare function describedIn(svg: PageElement, tag: "title" | "desc"): string;
```

`svgMarkup` walks `childNodes` for text and takes the elements from `children` in step (the first element node is `children[0]`, and so on). That needs no guard from node to element.

### `signature.ts`

```ts
import type { PageElement } from "./page-element.ts";

export type SignatureSpelling = "embedded" | "raw";
export declare function signatureOfElement(element: PageElement, spelling: SignatureSpelling): string;
export declare function spellingOf(signature: string): SignatureSpelling;
```

### `reference.ts`

```ts
import type { ChoiceToken } from "../../../contract/choice.ts";
import type { SignatureSpelling } from "./signature.ts";

export declare const PROBE: { readonly TEXT: "text"; readonly ELEMENT: "element" };
export type ProbeKind = (typeof PROBE)[keyof typeof PROBE];
export declare const NOT_UNIQUE: {
  readonly NOT_FOUND: "not_found_in_root";
  readonly SEVERAL: "not_unique_in_containing_block";
};
export type NotUniqueReason = (typeof NOT_UNIQUE)[keyof typeof NOT_UNIQUE];

export interface ElementHop {
  readonly tag: string;
  readonly id: string | null;
  readonly classes: readonly string[];
}
export interface Fingerprint {
  readonly tag: string;
  readonly element_id: string | null;
  readonly classes: readonly string[];
  readonly chain: readonly ElementHop[];
  readonly ordinal: number;
}
export interface TwinOrdinal {
  readonly index: number;
  readonly of: number;
}
export interface MintedFields {
  readonly id: string;
  readonly probe: string;
  readonly probe_kind: ProbeKind;
  readonly prefix: string;
  readonly suffix: string;
  readonly path: string;
  readonly heading: string | null;
  readonly attr: string | null;
  readonly minted_at: string;
  readonly stamp: string | null;
  readonly where: string;
  readonly ordinal: TwinOrdinal;
  readonly context_level: number;
  readonly fingerprint: Fingerprint;
  readonly ok: true;
  readonly failure: null;
}
export type MintedReference = MintedFields &
  (
    | { readonly text_unique: true; readonly not_unique_reason: null }
    | { readonly text_unique: false; readonly not_unique_reason: NotUniqueReason }
  );

export type SavedProbe =
  | { readonly kind: "none" }
  | { readonly kind: "words"; readonly words: string }
  | { readonly kind: "signature"; readonly signature: string; readonly spelling: SignatureSpelling };
export interface SavedChoice {
  readonly kind: "choice";
  readonly name: string;
  readonly group: ChoiceToken | null;
}
export interface SavedRegion {
  readonly kind: "region";
  readonly probe: SavedProbe;
  readonly stamp: string | null;
  readonly tag: string | null;
  readonly attr: string | null;
  readonly prefix: string | null;
  readonly suffix: string | null;
  readonly level: number;
}
export type SavedReference = SavedChoice | SavedRegion;
export declare function readReference(stored: unknown): SavedReference;
```

A `MintedReference` fits `contract/record.ts`'s `RegionRef` as it is.

### `identity.ts`

```ts
import type { PageElement } from "./page-element.ts";
import type { PageReading } from "./page-reading.ts";
import type { Fingerprint, TwinOrdinal } from "./reference.ts";

export declare function pathIn(reading: PageReading, element: PageElement): string;
export declare function fingerprintIn(reading: PageReading, element: PageElement): Fingerprint;
export declare function whereIn(reading: PageReading, element: PageElement): string;
export declare function twinOrdinalIn(reading: PageReading, element: PageElement): TwinOrdinal;
```

### `candidates.ts`

```ts
import type { PageElement } from "./page-element.ts";
import type { PageReading, Sides } from "./page-reading.ts";
import type { SavedProbe } from "./reference.ts";
import type { Candidate, ContextReference } from "./uniqueness.ts";

export interface SavedContext extends ContextReference {
  readonly prefix: string | null;
  readonly suffix: string | null;
  readonly level: number;
}
export declare function holdsProbe(reading: PageReading, element: PageElement, probe: SavedProbe): boolean;
export declare function elementsHolding(reading: PageReading, probe: SavedProbe): readonly PageElement[];
export declare function sidesAt(reading: PageReading, element: PageElement, context: SavedContext): Sides;
export declare function candidatesAmong(
  reading: PageReading, found: readonly PageElement[], probe: SavedProbe, context: SavedContext
): readonly Candidate<PageElement>[];
export declare function climbToTag(reading: PageReading, bound: PageElement, tags: ReadonlySet<string>): PageElement;
```

- By signature, filter the scope and `elements()`. In document order an element's matching descendants come right after it, so a match is innermost unless the next match is inside it.
- `candidatesAmong` reads context only for two or more (A61). A side with nothing stored is passed as null in the stored reference, which `selectUnique` reads as "matches anything", and is not read from the page.
- `mint-reference.ts` calls `elementsHolding` once and `candidatesAmong` per step.

### `mint-reference.ts`

```ts
import type { PageElement, PageRoot } from "./page-element.ts";
import type { MintedReference } from "./reference.ts";

export interface MintInput {
  readonly element: PageElement;
  readonly root?: PageRoot | null;
}
export declare function mint(input: MintInput): MintedReference;
```

With no candidate, or one that does not climb to the clicked element, the answer is A51 with no widening at all: every step would ask the same question.

### `anchor.ts`

```ts
import type { FailureCode } from "../../../contract/failures.ts";
import type { CONTAINER_TAGS } from "./blocks.ts";
import type { PageElement, TreeRoot } from "./page-element.ts";
import type { BindReason, RefuseReason } from "./uniqueness.ts";

export declare const STAMP_REASON: {
  readonly DUPLICATED: "two elements carry this id";
  readonly TEXT_MOVED: "the stamp points at different words";
};
export type StampReason = (typeof STAMP_REASON)[keyof typeof STAMP_REASON];
export type ContainerTag = (typeof CONTAINER_TAGS)[number];

export interface Tally {
  readonly considered: number;
  readonly survivors: number;
}
export interface Bound<E> extends Tally {
  readonly bound: true;
  readonly element: E;
  readonly failureCode: null;
}
export interface Refused extends Tally {
  readonly bound: false;
  readonly element: null;
  readonly failureCode: FailureCode;
}
export type Resolution<E> =
  | (Bound<E> & { readonly via: "choice"; readonly reason: `the group named ${string}` })
  | (Refused & {
      readonly via: "choice";
      readonly reason: `no group named ${string} is on this page` | `two groups on this page are named ${string}`;
    })
  | (Bound<E> & { readonly via: "container"; readonly reason: `the page's one ${ContainerTag}` })
  | (Refused & { readonly via: "container"; readonly reason: `no ${ContainerTag} on the page` | `more than one ${ContainerTag}` })
  | (Bound<E> & { readonly via: "stamp"; readonly reason: "stamp" })
  | (Refused & { readonly via: "stamp"; readonly reason: StampReason })
  | (Bound<E> & { readonly via: "words"; readonly reason: BindReason })
  | (Refused & { readonly via: "words"; readonly reason: RefuseReason });

export interface ResolveOptions {
  readonly placement?: string | null;
  readonly tagAfter?: string | null;
}
export declare function resolve<E extends PageElement>(
  stored: unknown, root: TreeRoot<E> | null | undefined, options?: ResolveOptions
): Resolution<E>;
```

`stored` is `unknown` because it comes back from storage as it was written; `readReference` is the one place that looks inside it.

### `describe.ts`

```ts
import type { Subject } from "../../../contract/record.ts";
import type { PageElement, PageRoot } from "./page-element.ts";
import type { RegionDescriptor } from "./regions.ts";

export declare const NEAR_MAX: 160;
export interface ElementDescriptor extends RegionDescriptor {
  readonly ordinal: number;
  readonly tag: string;
}
export declare function descriptorFor(element: PageElement, root?: PageRoot | null): ElementDescriptor;
export declare function subjectFor(element: PageElement, root?: PageRoot | null): Required<Subject>;
export declare function isContainerOfBlocks(element: PageElement): boolean;
```

### `element-readers.ts`

```ts
import type { PageElement, TreeScope } from "./page-element.ts";
import type { Fingerprint } from "./reference.ts";

export interface StoredSides {
  readonly prefix?: string | null;
  readonly suffix?: string | null;
  readonly context_level?: number | null;
}
export interface FoundSides {
  readonly prefix: string;
  readonly suffix: string;
}
export declare function headingOf(element: PageElement, scope: PageElement): string | null;
export declare function pathOf(element: PageElement, scope: PageElement): string;
export declare function fingerprintOf(element: PageElement, scope: PageElement): Fingerprint;
export declare function foundContextFor(element: PageElement, scope: PageElement, stored: StoredSides): FoundSides;
export declare function wordsOf(element: PageElement): string;
export declare function signatureOf(element: PageElement): string;
export declare function findByStamp<E extends PageElement>(scope: TreeScope<E>, stamp: string): readonly E[];
```

`wordsOf` uses the open session's reading whatever its scope, since an element's words do not depend on the scope.

### Bridges

The manifest entry for `anchor` gets `path: ".../anchor.ts"`, `owner: "TypeScript B3"`, `registers: ["anchor"]`, and `modules` in this order: `anchor.ts`, `mint-reference.ts`, `describe.ts`, `element-readers.ts`, `page-tree.ts`, `reading-session.ts`, `reference.ts`. It stays where it is in the list, after `blocks.ts` and before `pointing.js`. `src/layer/anchor.js` becomes `module.exports = Object.assign({}, ...)` over the same seven, and gets a `FORWARDERS` entry.

`LAHE.anchor` then holds exactly these 27 names, which `layer_leaves_bridge.test.js` pins in its `EXPORTS` and `FORWARDED` tables:

`NEAR_MAX`, `NOT_UNIQUE`, `PROBE`, `SKIP_TAGS`, `STAMP_REASON`, `authorNameOf`, `descriptorFor`, `eachElement`, `elementReadingOf`, `findByStamp`, `fingerprintOf`, `foundContextFor`, `headingOf`, `isContainerOfBlocks`, `isDrawing`, `isSkipped`, `mint`, `pageReadingOf`, `pathOf`, `readReference`, `resolve`, `scopeFor`, `scopeOf`, `signatureOf`, `subjectFor`, `withPageReading`, `wordsOf`

Seven of them are there only because a whole module registers, and no old file may use them: `NOT_UNIQUE`, `elementReadingOf`, `isDrawing`, `isSkipped`, `pageReadingOf`, `readReference`, `scopeFor`.

### Tests

New, under `test/unit/browser/review-layer/anchoring/`:

| File | Proves |
| --- | --- |
| `page-tree.test.ts` | A1 to A4 |
| `page-reading.test.ts` | A5, A13 to A15, A57 |
| `page-headings.test.ts` | A16 to A19, A62 |
| `reading-session.test.ts` | A6 to A12 |
| `signature.test.ts` | A25 to A28 |
| `reference.test.ts` | A30 |
| `element-readers.test.ts` | A20 to A24 |
| `anchor.test.ts` | A31 to A44, A58 to A61 |
| `mint-reference.test.ts` | A45 to A51, A59, A60 |
| `describe.test.ts` | A29, A52 to A56, A59 |

- One `domTypesFit` function in `anchor.test.ts` compiles every exported call against `Element`, `HTMLElement`, `SVGElement`, `HTMLImageElement` and `Document`, as `blocks.test.ts` does.
- `support/fake-page.ts` gains `children`, `attributes`, `localName`, a document `firstElementChild`, and an optional window whose `MutationObserver` records what the fake's own `append`, `remove`, `setAttribute` and text changes do. It also gains a count of page calls. `support/random-page.ts` is new: the seeded page builder now in `pass_index.test.js`, writing fake pages.
- Every refusal in A33 to A40 has a case that checks `element` is null, the code and the whole sentence, written out in the test and not imported.
- Counting cases compare two sizes as well as a bound: 50 records and 300 on one page, and 400 rows and 1,600.
- One browser case joins `test/browser/large_review.spec.js`: on its 10,000-element page, `withPageReading` around a `resolve` of every stored reference, counting `Element.prototype.getAttribute` calls made inside. At most 12 per element, however many records there are.

## 6. Old unit tests, accounted for

Listed by `cases.mjs`, a script that finds every `test(` line in the seven files that test this module or were written for its speed. A case in a loop counts once.

| Old file | Cases | Move | Stay for B4 | Edited in place | Dropped |
| --- | --- | --- | --- | --- | --- |
| `anchor_engine.test.js` | 34 | 33 | 0 | 0 | 1 |
| `anchor_cases.test.js` | 45 | 24 | 21 | 0 | 0 |
| `pass_index.test.js` | 7 | 6 | 0 | 0 | 1 |
| `choice_anchor_rung.test.js` | 10 | 9 | 0 | 0 | 1 |
| `oversized_records.test.js` | 10 | 10 | 0 | 0 | 0 |
| `best_guess_speed.test.js` | 2 | 0 | 0 | 2 | 0 |
| `pointing.test.js` | 8 | 4 | 4 | 0 | 0 |
| **total** | 116 | 86 | 25 | 2 | 3 |

"Moves" means rewritten in TypeScript over `fake-page.ts`, asserting the same outcome. "Stays" cases ask `pointing`, and a `.ts` test cannot import it until B4; they pass through the forwarder unedited, except that `anchor_cases.test.js`'s `stamped` helper spells `data-lahe-id` instead of reading `anchor.STAMP_ATTR`. `anchor_engine.test.js`, `pass_index.test.js`, `choice_anchor_rung.test.js` and `oversized_records.test.js` end empty and go on the cleanup list.

#### `test/unit/anchor_engine.test.js`

| Line | Test | Now | Covers | Note |
| --- | --- | --- | --- | --- |
| 142 | mint stores the region's text plus one whole sibling on each side | `mint-reference.test.ts` | A49 |  |
| 150 | the fixture corpus: the real DOM engine lands where the predicate lands | `anchor.test.ts` | A31, A33 | over the same corpus file |
| 178 | a non-binding verdict carries the same failure codes the predicate assigns | `anchor.test.ts` | A33 |  |
| 207 | targeting occurrence four of five survives the deletion of occurrence two | `anchor.test.ts` | A33 |  |
| 241 | transformation: whitespace expansion and collapse both resolve to the same node | `anchor.test.ts` | A31 |  |
| 265 | transformation: sibling blocks reordered | `anchor.test.ts` | A33 |  |
| 283 | transformation: a duplicate paragraph inserted elsewhere | `anchor.test.ts` | A33 |  |
| 297 | transformation: a duplicate paragraph inserted BEFORE the region | `anchor.test.ts` | A33 |  |
| 315 | transformation: a neighbouring block deleted | `anchor.test.ts` | A33 |  |
| 328 | transformation: a wrapper element added around the region | `anchor.test.ts` | A31 |  |
| 342 | transformation: a wrapper added around a region that is ALSO duplicated | `anchor.test.ts` | A14, A33 |  |
| 363 | widening happens by whole sibling elements, outward from the region | `mint-reference.test.ts` | A49 |  |
| 390 | widening runs out, and the reference is kept anyway | `mint-reference.test.ts` | A46, A51 | writes the reason out |
| 422 | a region with no text at all is captured, and says text will not find it | `mint-reference.test.ts` | A48, A51 |  |
| 436 | the engine defers the whole write decision to the shared predicate | dropped | A33 | reads source text. Replaced by the cases for A33: rivals alike in every way but place are refused |
| 446 | a structure-only match corroborates and can never place a write | `anchor.test.ts` | A34 |  |
| 466 | resolve survives a caller with no document at all | `anchor.test.ts` | A44 | with a real element |
| 501 | an image mints from its src, because the src is what the image IS | `mint-reference.test.ts` | A48 |  |
| 515 | three sibling images mint three distinct references and three distinct labels | `anchor.test.ts` | A32, A53 |  |
| 548 | wrapped images are still counted 1, 2, 3 through the heading's section | `describe.test.ts` | A54 | through `descriptorFor` |
| 558 | two images sharing one src are ambiguous, exactly like two identical list items | `anchor.test.ts` | A32, A33 |  |
| 576 | a failed mint is stamped lost, so no item can read as healthy with a dead anchor | `mint-reference.test.ts` | A46, A51 |  |
| 597 | an svg is reachable by its own title, and its text still never joins the page's prose | `signature.test.ts` | A5, A25 |  |
| 621 | the subject carries what the element is: the raw src, the alt, and the opening tag | `describe.test.ts` | A55 |  |
| 637 | the opening tag never carries the library's own attributes | `describe.test.ts` | A29 | through `subjectFor` |
| 645 | an attribute value cannot break out of the opening tag it is quoted in | `describe.test.ts` | A29 | through `subjectFor` |
| 672 | a reference minted on a <p> binds the <p>, not the <em> that holds all its words | `anchor.test.ts` | A35 |  |
| 683 | a reference minted on the <em> itself still binds the <em> | `anchor.test.ts` | A35 |  |
| 693 | minting on a <p> whose only child is an <em> reports text_unique: true | `mint-reference.test.ts` | A49 |  |
| 706 | the climb stops at an ancestor with other words: that is a different region | `anchor.test.ts` | A35 |  |
| 740 | free writing: the rung resolves a start_of_container record on an empty page | `anchor.test.ts` | A37 |  |
| 750 | free writing: the rung resolves the same record once the page has content | `anchor.test.ts` | A37 |  |
| 761 | free writing: an after_anchor record whose anchor is gone is lost on a page with content | `anchor.test.ts` | A37, A42 |  |
| 770 | free writing: an after_anchor record whose anchor is gone is lost on a page the agent emptied | `anchor.test.ts` | A37, A42 |  |

#### `test/unit/anchor_cases.test.js`

| Line | Test | Now | Covers | Note |
| --- | --- | --- | --- | --- |
| 112 | case 1: the passage is still there and still says the same thing | `anchor.test.ts` | A33 |  |
| 125 | case 1b: the passage was reworded, so the write refuses and the point does not | stays |  | asks `pointing`; B4 moves it |
| 144 | case 2: the element is gone, so nothing claims to be it | stays |  | asks `pointing`; B4 moves it |
| 166 | case 2b: the gap is findable, so the card can say where the passage used to be | stays |  | asks `pointing`; B4 moves it |
| 180 | case 2c: the whole block goes, and there is no gap to show either | stays |  | asks `pointing`; B4 moves it |
| 193 | case 3: four comments queued against one page all still resolve | `anchor.test.ts` | A33 |  |
| 204 | case 4: the first edit removes a paragraph, and the queued ones behind it still land | `anchor.test.ts` | A33 |  |
| 233 | case 5: two paragraphs swap places, and each comment follows its own words | `anchor.test.ts` | A33 |  |
| 254 | case 5b: two INDISTINGUISHABLE rows swap, and only the write path is safe from it | stays |  | asks `pointing`; B4 moves it |
| 283 | case 6: clicking a card whose words changed jumps to the element, not to nothing | stays |  | asks `pointing`; B4 moves it |
| 301 | case 7: an edit taken back leaves the original words, and the anchor lands on them again | `anchor.test.ts` | A33 |  |
| 324 | case 4b: a queued edit whose own element is removed by an earlier edit reports lost TO THE AGENT | stays |  | an empty `todo`; B4 decides it with 326 |
| 326 | case 6b: the rail actually uses bestGuess when a card is clicked | stays |  | an empty `todo` about `pointing` |
| 332 | case 8: a wrapper appears around the region, and it is a non-event | `anchor.test.ts` | A31 |  |
| 351 | case 9: the region moves to a different part of the page, words intact | `anchor.test.ts` | A33 |  |
| 366 | case 10: a copy of the region is pasted in, and the write refuses rather than picking one | `anchor.test.ts` | A33 |  |
| 392 | case 11: a comment carried to a completely different page finds nothing | stays |  | asks `pointing`; B4 moves it |
| 422 | case 12: two comments on the SAME element both survive an edit to it | `anchor.test.ts` | A33 |  |
| 435 | case 13: an image is identified by what it IS, not by words it does not have | `anchor.test.ts` | A32 |  |
| 459 | case 14: two images sharing one src are ambiguous exactly as two identical rows are | `anchor.test.ts` | A32, A33 |  |
| 479 | case 15: a straight apostrophe becomes a curly one, which nothing currently survives | stays |  | asks `pointing`; B4 moves it |
| 508 | case 16: a reworded passage reads as found, not as missing | stays |  | asks `pointing`; B4 moves it |
| 519 | case 17: a deleted passage reads as removed, and says where it was | stays |  | asks `pointing`; B4 moves it |
| 531 | case 18: a page that shares nothing with the original admits it knows nothing | stays |  | asks `pointing`; B4 moves it |
| 551 | case 19: a queued comment goes stale when an earlier edit moves it, and refreshing fixes it | stays |  | asks `pointing`; B4 moves it |
| 592 | case 20: refreshing records a place only when something really bound | stays |  | asks `pointing`; B4 moves it |
| 600 | case 21: an undo puts the region back where it was minted, and the older place finds it | stays |  | asks `pointing`; B4 moves it |
| 642 | case 22: three edits land in sequence, and a comment survives all of them | stays |  | asks `pointing`; B4 moves it |
| 669 | case 23: a snapshot is only taken from something that really bound | stays |  | asks `pointing`; B4 moves it |
| 699 | S1: two elements carry the same id, so nothing is written | `anchor.test.ts` | A39 |  |
| 715 | S2: the id is on an element whose words are not the reviewer's, so nothing is written | `anchor.test.ts` | A40 | its last part, `accept`, is dropped (D5) |
| 738 | S1/S2 negative: a unique id over the right words writes, as it always did | `anchor.test.ts` | A41 |  |
| 749 | S1/S2 negative: a stamp on the scope itself (a page with no wrapper) is found | `anchor.test.ts` | A38, A41 |  |
| 767 | S3: an id the page no longer has falls through to the words, not to a refusal | `anchor.test.ts` | A38 |  |
| 779 | S4: no id on the page and the words twice over refuses, exactly as before | `anchor.test.ts` | A33, A38 |  |
| 803 | where: the ancestor chain, innermost last, with the ids the author wrote | `mint-reference.test.ts` | A23 |  |
| 822 | ordinal: which of N identical siblings, in the order the source has them | `mint-reference.test.ts` | A23 |  |
| 836 | the fingerprint chain keeps ancestor ids, not only their classes | `element-readers.test.ts` | A22 |  |
| 849 | the agent's ordinal counts matching paths across separate icon wrappers | `mint-reference.test.ts` | A23 |  |
| 871 | S5: the words moved to a different tag under a different parent, and the write still lands | `anchor.test.ts` | A33 | without its two `corroboration` lines (D4) |
| 899 | S5: the words twice over refuse, however loudly the tie-breakers point at one of them | stays |  | asks `pointing`; B4 moves it |
| 943 | S8: every shape that produces a guess produces a refusal from the write ladder | stays |  | asks `pointing`; B4 moves it |
| 967 | S8: a guess is not shaped like a verdict, so no caller can read one as the other | stays |  | asks `pointing`; B4 moves it |
| 1012 | free writing: the ladder finds a block by its saved tag | `anchor.test.ts` | A35 |  |
| 1020 | free writing: the ladder finds a retagged block by anchor_tag_after | `anchor.test.ts` | A35 |  |

#### `test/unit/pass_index.test.js`

| Line | Test | Now | Covers | Note |
| --- | --- | --- | --- | --- |
| 120 | a long list runs the heading budget out partway: the same elements find the heading and the same ones do not | dropped | A19 | pins where the step limit runs out (D1). A new case finds the heading from past a long list |
| 135 | a budget that runs out INSIDE a heading still returns that heading, as the walk does | `page-headings.test.ts` | A18, A19 | without the limit |
| 148 | an empty icon looks forward for its own panel heading, and that look has a budget too | `page-headings.test.ts` | A17 | icon-c now finds Panel C (D1) |
| 170 | skipped elements, tool chrome, nested and wordless headings read the same | `page-headings.test.ts` | A2, A16, A18 | answers written out, not compared with a second walk |
| 196 | every element of the 4,000-element knowledge tree reads and scores the same | `reading-session.test.ts` | A6, A57 | on a random page; the scores are B4's |
| 273 | random page {seed}: every element reads and scores the same | `reading-session.test.ts` | A6, A57 | eight seeds. Shared reading against a new reading per element; the scores are B4's |
| 288 | the index is gone after the pass, and a nested pass for another scope does not borrow it | `reading-session.test.ts` | A10, A11, A21 |  |

#### `test/unit/choice_anchor_rung.test.js`

| Line | Test | Now | Covers | Note |
| --- | --- | --- | --- | --- |
| 91 | the fake DOM has no querySelectorAll, so the rung walks the tree | dropped |  | asserts what the test's own fake lacks |
| 96 | one group with the name binds, wherever it sits on the page | `anchor.test.ts` | A36 |  |
| 106 | a moved group is found in its new place | `anchor.test.ts` | A36 |  |
| 116 | the group's class can sit among others | `anchor.test.ts` | A36 |  |
| 121 | zero groups refuse with their own reason, and the text search never runs | `anchor.test.ts` | A36 |  |
| 138 | two groups with the name refuse with their own reason, and neither binds | `anchor.test.ts` | A36 |  |
| 149 | a record never binds to a group with another name, nor to a name without the class | `anchor.test.ts` | A36 |  |
| 157 | a ref with a name off the grammar binds nothing, even if a group carries it | `anchor.test.ts` | A36 |  |
| 163 | the empty-container rung is unchanged: a start_of_container ref still binds the page's one main | `anchor.test.ts` | A37 |  |
| 173 | an ordinary text ref never meets the choice rung | `anchor.test.ts` | A36, A42 |  |

#### `test/unit/oversized_records.test.js`

| Line | Test | Now | Covers | Note |
| --- | --- | --- | --- | --- |
| 125 | 1: a unique text region stores one whole sibling each side of its own ring | `mint-reference.test.ts` | A49 |  |
| 135 | 1: a region the words cannot find keeps its nearest neighbours, not the rest of the page | `mint-reference.test.ts` | A51 |  |
| 151 | 1: a region that is not unique anywhere stores the same bounded neighbourhood | `mint-reference.test.ts` | A51 |  |
| 212 | 2: an embedded image's source is stored once in the record, and in full | `describe.test.ts` | A27, A55 |  |
| 223 | 2: the image is still found again by what it is | `anchor.test.ts` | A27, A32 |  |
| 233 | 2: two images with the same embedded source are ambiguous, exactly as before | `anchor.test.ts` | A33 |  |
| 243 | 2: a reference already on disk, with the whole source in its signature, still resolves | `anchor.test.ts` | A28, A30 |  |
| 256 | 2: review.json still hands the agent the opening tag with the real source in it | `describe.test.ts` | A29 | through `subjectHtmlOf` in `domain/subject.ts`; the projection has its own tests |
| 281 | 2: a media element's opening tag carries its <source> children | `describe.test.ts` | A29 |  |
| 299 | 2: alt text that happens to contain =data: does not make a new signature read as old | `signature.test.ts` | A27, A28 |  |

#### `test/unit/best_guess_speed.test.js`

| Line | Test | Now | Covers | Note |
| --- | --- | --- | --- | --- |
| 27 | the best guess for a lost comment on a 4,000-element page stays under budget | stays, edited | A57, A62 | counts page calls instead of 1,500 ms; B4 moves it |
| 52 | the best guess for a lost comment on the {which} item of a 4,000-item list stays under budget | stays, edited | A57, A62 | counts page calls instead of 1,500 ms; B4 moves it |

#### `test/unit/pointing.test.js`

| Line | Test | Now | Covers | Note |
| --- | --- | --- | --- | --- |
| 90 | a comment survives the agent rewriting the very words it was made of | stays |  | asks `pointing`; B4 moves it |
| 114 | two elements that look equally like the target produce no answer at all | stays |  | asks `pointing`; B4 moves it |
| 174 | a name the author wrote wins on its own, and is the reason it wins | stays |  | asks `pointing`; B4 moves it |
| 197 | nothing that looks like the target produces nothing, rather than the least bad thing | stays |  | asks `pointing`; B4 moves it |
| 251 | a comment on one of 73 identical Approve buttons knows which card it was on | `mint-reference.test.ts` | A49 |  |
| 273 | identical cards with nothing to tell them apart still fail, rather than guessing | `mint-reference.test.ts` | A51 |  |
| 334 | a page where nothing is distinguishable fails fast rather than never | `mint-reference.test.ts` | A50, A60 | counts page calls instead of 8,000 ms |
| 351 | a page where something IS distinguishable stays fast, and climbs only as far as it must | `mint-reference.test.ts` | A59 | counts page calls instead of 2,000 ms |

### Other unit tests this slice edits

| Test | Edit |
| --- | --- |
| `comments_surface.test.js` 640, "the walk is capped, so a huge page cannot stall a click" | Now: a heading 2,050 elements back is found, and the search looks at no element twice. The `HEADING_SCAN_CAP` line goes (D1) |
| `free_writing_f1_fixes.test.js` 116-129 | The `anchor.js` entry reads the fourteen new modules. The rule stays: no module spells a placement |
| `uniqueness.test.ts` 73, "structure and heading corroborate and never change the verdict" | Dropped with the fields (D4). Four other cases lose the `corroboration` line |
| `layer_leaves_bridge.test.js` | `anchor` joins both tables |

Four JavaScript suites use the real engine over their own page stand-ins, and those lack members the engine now requires. Add the member to the stand-in; change no assertion. Found by running the 31 unit files that reach the engine with a hook on its exports (none of them spawns a helper; all passed):

| Suite | Its stand-in lacks |
| --- | --- |
| `comments_surface.test.js` | `getAttribute` on `node()` (line 492); `children`, `attributes` and `parentElement` on the figure (line 226) |
| `reopened_edit.test.js` (line 49), `reword_not_handled_floor.test.js` (line 61), `storage_quota_typing.test.js` (line 204) | `children`, `attributes` |

## 7. Deliberate differences

| # | Old | New | Why | Test | Noticed by a person or an agent? |
| --- | --- | --- | --- | --- | --- |
| D1 | The heading search gave up after 2,000 steps and said "no heading" | No limit | The limit kept a click fast when the search read the page again for each question. Now each element is looked at once. On a long page the answer was wrong | `page-headings.test.ts`; `comments_surface.test.js` 640 | **yes**: on a long page, a card and `context.heading` now name the heading, where they said nothing. Its "p 41" may count from that heading |
| D2 | An image with an embedded source was labelled with the end of its base64 (`img AAAABBBB==`) | Labelled with its `alt`, else by heading and place | The part after the last `/` of a `data:` URL is not a file name | `describe.test.ts` | **yes**: such a card reads `img Chart 1`. Existing labels are saved and do not change |
| D3 | The callers told the engine when the page may have changed; a resolve after a write inside one record's work could still read the old page | The engine asks, on every call | One place to get it right | `reading-session.test.ts` | no |
| D4 | A verdict carried `corroboration`: whether the path and the heading agreed | Gone, from `uniqueness.ts` too, with `verdict.key` on the engine's answer | Nothing read it, and it cost a heading search per candidate | `uniqueness.test.ts`, `anchor.test.ts` | no |
| D5 | `resolve` took `accept`, other words to allow under a stamp | Gone | No caller passes it | none | no |
| D6 | A mint could answer `ok: false` for no element or no scope | Cannot happen; `ok` and `failure` are still written | Both callers check for the element, and an element always has a scope. Old records with `ok: false` still read as lost | `domTypesFit` | no |
| D7 | An element at the scope itself took its neighbors from outside the scope | Its sides are empty | Text outside the scope is not on the page being searched. It never decides anything: the scope is a candidate only when it is the only one | `page-reading.test.ts` | no; `prefix` and `suffix` on a whole-page comment are empty when something else sits beside `body` |
| D8 | `foundContextFor` gave the whole of a side with nothing stored | An empty string | It read a page's worth of text; its one caller ignores that side | `element-readers.test.ts` | no |
| D9 | `via` was missing when the words decided | `"words"` | Every answer says how it was reached | `anchor.test.ts` | no |
| D10 | Attribute and child-list fallbacks for stand-ins with no `attributes` or `childNodes`; checks for a missing `markers` or `record` | Gone | The browser always has them | none | no |

Kept on purpose, though it looks odd: a comment on a `div` whose only child is a `div` with the same words is saved as `not_found_in_root`, because the search finds the inner one and the climb stops at the first `div`. With a stamp it is still found. Changing it would change a refusal.

## 8. Fixed behavior tests, and the browser specs to run

These are the outcome checks that do not move. Two are edited:

- `test/browser/best_guess_speed.spec.js`. Case 1 counts `getAttribute` calls (at most 40 per element) in place of 1,500 ms. Case 2, "every element's heading, path and context read the same through the pass index", compares readings inside one `withPageReading` with a new reading per element, for every fifth element, since the two old code paths it compared are now one.
- `test/browser/large_review.spec.js` gains the case in section 5.

The rest run unedited. The builder runs these by name, one command, Chromium, with nothing else running a browser. Each was checked to exist.

- The engine: `anchor_engine`, `best_guess_speed`, `oversized_records`, `element_subject`, `heading_context`, `whole_page_selection`.
- Finding records again: `highlights_after_reload`, `late_render_highlights`, `comments_highlights`, `comments_follow_move`, `probable_place`, `lost_anchor_settles`, `replay_branches`, `replay_old_records`, `replay_run_anchor`, `replay_run_insert`, `replay_run_check`, `replay_run_fix_round`, `replay_run_flow_fix`, `free_writing_host`, `choice_buttons`.
- Cost and life of the page: `large_review`, `live_chart_observer`, `steady_reload`, `living_in_the_page`.

Source-text tests: the two in section 6 (`anchor_engine.test.js` 436, `free_writing_f1_fixes.test.js` 116) are the only ones that read this file.

## 9. The old engine against the new

Stored references outlive every version, so the proof that matters is that the new engine lands where the old one did. The builder runs this once, keeps the script outside the repository, and writes the totals in `B3.md`. The old engine is `git show 33bf314d:src/layer/anchor.js`.

**In Node**, over a stand-in both engines accept:

1. Pages: the uniqueness corpus; `simulated_page.js`'s knowledge tree; 200 seeded random pages of 100 to 400 elements, with svgs, images, choice groups and tool nodes.
2. References from each page: every element on pages under 200 elements, 50 elements on larger ones, minted by the **old** engine.
3. Each reference in every shape a record can have: as minted; with each of `stamp`, `probe_kind`, `context_level`, `fingerprint`, `where`, `ordinal`, `text_unique` and `attr` removed in turn; all of them removed; `prefix` or `suffix` null, blank, or the whole side; the raw `data:` signature of A28; fields holding a number or an object; `ok: false`. Also choice references with good, missing, doubled and off-grammar names, and container references for `main` and `body`.
4. The page then changed, one change at a time: words changed, element removed, two siblings swapped, element copied after itself and copied elsewhere, wrapped, tag changed, moved to another section, stamp removed, stamp doubled, stamp moved to another element, `src` changed, author's name kept with the words gone.
5. Options: none; `placement` of each value; `tagAfter` of the new tag.

**In Chromium**, over every `.html` page in `test/fixtures` the browser specs load: both engines on one page (load the committed bundle, keep its `LAHE.anchor`, load the new one), every element of `body`, as minted and with the stamp removed.

| Must be equal | Except |
| --- | --- |
| `bound`, `element` (the same object), `reason`, `failureCode`, `considered`, `survivors`, `via` | `via` for words (D9) |
| Every field of a minted reference, and their order | `id`, `minted_at`, a new `stamp`; `heading` where the old one ran out of steps (D1); the sides at the scope (D7) |
| `descriptorFor` and `subjectFor` | `name` of an embedded image (D2); `heading` and `ordinal` under D1 |

Any other difference is a stop: report it to the orchestrator with the page and the reference. A bind to a different element is never an accepted difference. To show the run can fail, break one rule on purpose first (take the first of two candidates) and see it reported.

## 10. Comments to move

### File headers

| File | `read-when` |
| --- | --- |
| `anchor.ts` | A comment or edit lands on the wrong element, is refused as lost, or a refusal needs its reason changed. |
| `mint-reference.ts` | Changing what is saved about where a new comment or edit belongs. |
| `describe.ts` | A card's label is wrong, or an agent is shown the wrong thing for a commented element. |
| `element-readers.ts` | Asking for an element's heading, path, words or context from outside the anchor engine. |
| `page-tree.ts` | Changing which elements the anchor engine may look at, or where its search starts. |
| `reading-session.ts` | Several anchors are looked up in a row, or an anchor is found by what the page said before a write. |
| `reference.ts` | Adding a field to a saved reference, or a record saved by an older version is not found. |
| `page-element.ts` | An element does not fit the anchor engine's types. |
| `page-reading.ts` | The anchor engine reads the page too often, or needs a new fact about an element. |
| `page-headings.ts` | A comment names the wrong heading, or none. |
| `element-markup.ts` | Changing how an element or an svg is written out as markup for a record. |
| `signature.ts` | An image, icon or other element with no words is not found again. |
| `identity.ts` | Changing a reference's path, fingerprint, ancestor trail or place among identical elements. |
| `candidates.ts` | Changing which elements count as holding a saved comment's words. |

### `docs/ongoing/code/browser-review-layer-anchoring.md`: five new sections

> **`anchor.ts`, `candidates.ts`: finding a saved reference.** A record on the wrong element is the worst failure this tool has, so every rung may refuse and none may guess. The rungs run in a fixed order: choice, container, stamp, words. A rung that recognises its own kind of reference does not fall through when it fails. If a choice group is gone, its question's words may still be on the page in another group; falling through would bind that one. If two elements carry one stamp, someone copied markup in the source, and the words are copied too.
>
> The container rung exists because an empty notes page is anchored on its `main`. Once the agent places the notes, that `main`'s words are the whole page, and a comparison of words would call it lost.
>
> The page's words must contain the saved ones, never the reverse. A fragment of the saved words found on its own would make every stray word a rival.
>
> The innermost match is the candidate, or every wrapper up to `body` would be one too. The climb afterwards exists for `<p><em>A</em></p>`: replay writes into the element bound, and binding the `em` put the reviewer's plain words back inside the italics they had just removed. The climb never makes a match unique.
>
> The refusal sentences are part of the contract: `replay.js` writes them into a lost record's reason and the agent reads them.
>
> **`mint-reference.ts`, `reference.ts`, `identity.ts`: what is saved.** The reviewer clicked something, so a mint always saves it. An earlier version threw away a reference it could not make unique, and the click with it. What it cannot promise is said in `text_unique`.
>
> The widening unit is a whole sibling. On a page of 73 cards that each end in Approve / Deny / Discuss, the thing that tells them apart is the file name one ring up. It climbs to the top of the page, because any fixed number of rings fails on the page with one more. It stops widening within a ring as soon as one more sibling rules nobody out. When every ring fails, the nearest neighbors are saved, not the last ring tried: a label inside a diagram once saved the whole appendix as its context.
>
> The stamp is written before the page is read, since writing it is a change to the page. `where` and `ordinal` are for the agent: the first edit of one of several identical elements happens before any stamp is in the source.
>
> Saved signatures and probes are compared as text with what the page gives now. Changing how either is written loses every record already saved, so a new spelling needs the old one kept beside it, as `"raw"` is.
>
> **`page-reading.ts`, `page-headings.ts`, `reading-session.ts`: reading the page once.** Every question the engine asks is about text, and asked one element at a time each reads the page again. That froze a 4,000-element page for 26 seconds. A reading works each fact out at most once, when first asked.
>
> A reading is only good until the page changes. The session watches the page and starts again when it has, so a caller cannot forget to say so. It watches with a `MutationObserver` and reads its pending records directly, which works in the middle of a task. Lahe's own attributes are ignored, apart from the stamp and the role, or every pass would throw its reading away. With no window to watch (a simulated page) the engine reads again for every lookup: slower, never wrong.
>
> An icon looks forward for its heading because it sits above its own panel's title; words look back.
>
> **`signature.ts`, `element-markup.ts`: elements with no words.** An image is its `src`, `alt` and `srcset`. A signature is chosen when the reference is made, never tried later because the words failed. An embedded image is saved once, in the subject; its signature holds a digest, because one comment on an embedded picture once stored it three times, 516 KB in all. The fields are named and separated, so a longer value never reads as another element's signature. An unnamed svg is told apart by a digest of its drawing. An svg's text is never part of the page's words: chart labels would join the paragraph beside them.
>
> **`describe.ts`: what a person and an agent are shown.** The label says what a person would: the file name, the heading, the caption. The ordinal is counted through the heading's whole section, because a row of images usually has one wrapper each. The subject carries the element as the author wrote it, never Lahe's own attributes.

The section on `uniqueness.ts` loses its corroboration sentence, and the opening paragraph lists the new files.

### Other docs

| Doc | Edit |
| --- | --- |
| `docs/ongoing/PERFORMANCE.md` rule 5 | Names `anchor.withPageReading`, and says the engine notices a change itself. The "How it is held" entry for `large_review.spec.js` gains the new case |
| `docs/ongoing/FINGERPRINTING.md`, "Scoring every element is one read of the page" | The new name; the pointer to `pass_index.test.js` becomes `reading-session.test.ts` |
| `docs/CONTRACTS.md` 389, `docs/ongoing/FREE_WRITING.md` 120, `docs/ongoing/CHOICE_BUTTONS.md` 83, `docs/diagrams/finding_the_region.md` 38 | The new path. In the diagram, "tie-breakers: tag, position under parent" goes from the note and the flowchart: only the text around it narrows a tie |
| `parts/target_layout.md` row for `anchor.js` | The fourteen modules |

`FINGERPRINTING_BUILD.md` and `DIAGRAMS_PLAN.md` are records of finished work and stay as they are.

Dropped as dead history: the notes on review numbers and dates, the page-sized rule that is gone, and the description of the walk the index had to agree with.

## 11. Who builds it

**A Sonnet builder is enough**, as the plan says. The behavior is fixed, the types compile, and the old engine is there to check against. Three conditions:

- Build in this order, each step tested before the next: `page-element`, `page-tree`, `page-reading`, `page-headings`, `reading-session`, `element-markup`, `signature`, `reference`, `identity`, `element-readers`, `candidates`, `anchor`, `mint-reference`, `describe`, then the bridge and the callers.
- Run section 9 before touching any caller.
- Give the review to a stronger model, with `page-headings.ts`, `candidates.ts` and `mint-reference.ts` named as the places to read line by line.

The builder's contract names these principles: Laziness Protocol, Subtract Before You Add, Minimize Reader Load, Migrate Callers Then Delete Legacy APIs, Redesign From First Principles, Type System Discipline, Test Behavior Not Implementation; and `PERFORMANCE.md`, read in full.

## 12. Open questions

Each has a recommendation, and the spec is written as if it were accepted.

1. **Remove the 2,000-step heading limit (D1)?** Recommended: yes. It was a guard on speed, and the speed now comes from reading once. People on long pages get a heading where they got none.
2. **Drop `corroboration` from `uniqueness.ts` (D4)?** That file shipped in C5. Recommended: yes, in this slice. Leaving it means either working out a value nobody reads or filling it with false.
3. **Fix the label of an embedded image here (D2)?** It is a small bug outside the rebuild. Recommended: yes, since the function is being rewritten and tested anyway.
4. **Edit `editing.js` in this slice?** One loop, `itemFor`, reads the page once per edit record on a click. Recommended: yes. It is two lines, and the function it needs arrives with this slice.
5. **Keep part of a reading after a write?** Replaying many edits onto a rebuilt page still reads the page once per edit written, as today. Recommended: not here. Take it up in B5, with a count from a real pass first.

## Orchestrator decisions (2026-12-22)

1. **Remove the heading limit** (D1). The engine never asks a heading when it decides where a record goes, so no record moves. The best guess for a lost comment does score it (`pointing.js` 218): a reference saved with no heading simply scores as it does today.
2. **Drop `corroboration`** from `uniqueness.ts` (D4).
3. **Fix the embedded image's label here** (D2).
4. **Edit the one loop in `editing.js`.**
5. **Keep dropping the whole reading after a write.** B5 takes it up, starting from a count of a real pass.
6. `test/unit/best_guess_speed.test.js` is changed on `ts/sv1-leaves` to judge processor time in place of the clock. This slice's counting version replaces that; take this slice's side when the two meet.
