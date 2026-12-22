---
read-when: Building or reviewing slice B4 of the TypeScript migration.
---

# B4 spec: pointing and highlight, rebuilt as fifteen modules

This slice converts two files. `src/layer/pointing.js` decides where a comment should point when its words are gone. `src/layer/highlight.js` draws every mark on the reviewed page, owns the one element Lahe adds to that page, and paints the Send buttons and locked fields of the rail. It is a rebuild to the behavior below, test first, not a translation. Statements are numbered P1 to P17 (pointing) and H1 to H42 (highlight).

**The rule everything serves.** A probable place must never look like a certain one. The reviewer sees a different mark and the word "probable" on the card. The agent sees a lost record, and nothing else. No wording, threshold or mark in P1 to P12 or H11 to H14 may change, except where section 7 says so.

Sources read: `CLAUDE.md`; the plan (whole); the architecture (Questions 2, 5, 6, 7, 8); `parts/target_layout.md`; the progress page; the B3 spec and `B3.md`; `docs/ongoing/code/README.md` and the three `browser-review-layer*.md` files these modules touch; `PERFORMANCE.md`; `FINGERPRINTING.md`; `STYLE_GUIDE.md`; `docs/diagrams/finding_the_region.md` and `protected_region.md`; both old files whole; every caller of every export; the unit suites and browser specs named below; the modules already in `anchoring/`.

What was run: three counting scripts, a type check of the signatures in section 5 against real DOM types with the repository's strict settings, and a throwaway version of the new `bestGuess` against the old one (section 9). No test suite, browser or helper was started. Line numbers are from `4c431d24`.

## 1. Scope

| Old file | Lines | Registers as |
| --- | --- | --- |
| `src/layer/pointing.js` | 471 | `pointing` |
| `src/layer/highlight.js` | 1,265 | `highlight` |

### New modules

Under `src/browser/review-layer/anchoring/`:

| Module | One job | Registered |
| --- | --- | --- |
| `pointing.ts` | The best guess, or no guess | yes, `pointing` |
| `likeness.ts` | How much an element looks like a saved one | no |
| `saved-identity.ts` | Reading what a stored reference of any age says about identity | no |

Under `src/browser/review-layer/protection/`:

| Module | One job | Registered |
| --- | --- | --- |
| `highlight.ts` | Putting the pieces below together; the one shared instance | yes, `highlight`, first |
| `highlight-names.ts` | The seven registry names | yes |
| `surface-names.ts` | The host's id, the scheme attribute, the rail allowance property | yes |
| `whole-paint.ts` | Refusing to wash a container for a short quote | yes |
| `passing-marks.ts` | Marks that go away by themselves | yes |
| `typing-fence.ts` | Keeping the page's shortcuts out of Lahe's text fields | yes |
| `send-button.ts` | What a Send button says | yes |
| `locked-controls.ts` | A field or button locked because another window has the review | yes |
| `painted-ranges.ts` | Which range wears which name, kept in the browser's registry | no |
| `page-stylesheet.ts` | The one stylesheet added to the page, and the page room rule | no |
| `surface.ts` | The one host element and its closed shadow root | no |
| `page-scheme.ts` | Whether the page is light or dark | no |

`send-button.ts` and `locked-controls.ts` are rail controls. They sit in `protection/` only because the target layout says a slice may not move code into another folder. Open question 1 asks to put them in `rail/`.

Four other files change by a line or two: `index.js` (section 3), `anchoring/page-reading.ts` (P16), `src/shared/manifest.js`, and the bridge test.

## 2. Behavior

### When a guess is made, and who hears about it

- **P1. Only for a lost comment or note.** `replay.js` asks for a guess in two places. `bindProbable` (2248) asks just before a comment or note is stamped lost. `guessedAnchor` (3405) asks for a run record whose anchor was reworded, and only to raise a conflict card. An edit, a deletion or a choice never gets a probable place. No answer reaches a write: `writeRegion` refuses while a guess is being made, and that guard stays.
- **P2. What the reviewer is told.** The card says `probable: ` and a reason. A guess by position says "same place, words changed". A guess by identity says the first two reasons joined by " and ", then " match, words changed". The passage wears the `lahe-comment-probable` mark. The words are built in `replay.js` 2193 and do not change here.
- **P3. What the agent is told.** The record is lost, with the engine's own refusal. The guess, its element, its score and its reasons are written to no record, so `review.json` never mentions one.

### `bestGuess(stored, root)`

- **P4. The answer.** One of three: an element with `via: "identity"` and its reasons; an element with `via: "position"`; or `element: null`. It is not shaped like a verdict: no `bound`, no `failureCode`.
- **P5. What is compared.** Every element the anchor engine reaches (B3's A3), drawings included. The scope itself is never a candidate.
- **P6. Identity points.** They add up:

  | Reason, exactly as spelled | Points | When |
  | --- | --- | --- |
  | `author region name` | 100 | the saved `attr` and the element's `data-review-region` are the same normalized text, not blank |
  | `id` | 90 | the saved `element_id` equals the element's |
  | `classes` | up to 40 | shared classes divided by all classes of either, times 40, rounded. 0 when either has none |
  | `parents` | up to 30 | see P7, times 30, rounded |
  | `text before` | 15 | P8, for the saved prefix |
  | `text after` | 15 | P8, for the saved suffix |
  | `under the same heading` | 10 | the saved heading is not blank and equals the element's exactly |
  | `same kind of element` | 5 | the saved tag equals the element's |

  Reasons are listed in this order, and only those that gave points.
- **P7. Parents.** Compare the saved chain with the element's, level by level, up to the shorter one. A level with a different tag gives nothing. A level with the same tag gives 0.5, plus 0.5 times its class overlap. Divide the sum by the **saved** chain's length.
- **P8. Text around.** The saved side and the found side are both normalized. They agree when neither is blank and one contains the other. A blank saved side never agrees. The found side is taken at the saved ring, cut to the saved side's length, as `sidesAt` does.
- **P9. The floor.** If the best total is under 55, no guess.
- **P10. The margin.** If the best total beats every other by 20 or more, that element is the guess, `via: "identity"`.
- **P11. A tie is settled only by place.** Otherwise the candidates are those within 20 points of the best. The guess is the one standing at the saved path, `via: "position"`, and it need not have the best total. It is refused when its text is the saved prefix or suffix: then the passage was removed and its neighbor moved up into its place. An empty element at that path is accepted. With nobody at the path, no guess.
- **P12. Nothing to go on.** No reference, no scope, or a reference with neither an author name nor a fingerprint: no guess. (Text around, heading and path alone can reach 40 points, never 55.)
- **P13. References of any age.** A missing, null or wrongly typed field counts as not saved. Nothing throws.

### Cost, counted

`E` is elements on the page. Counts are calls to the page, never time.

- **P14. The page is asked once.** One guess makes one call to `pageReadingOf`, so the watcher is asked once, not four times per element.
- **P15. Lost records share everything read.** In one reading, each element's identity is read from the page at most once. One guess makes at most 16 `getAttribute` calls per element. Inside one session, 100 guesses make no more page calls than one.
- **P16. Alike elements are scored once.** Elements with the same author name, tag, id, classes and parent chain are one "look". The points that need no text (attribute, id, classes, parents, tag) are worked out once per look. Rings are kept in the reading (`page-reading.ts`, one line), so a second guess does not climb again.
- **P17. Text is compared only where it can matter.** Text around and heading give at most 40 points. So when no look has 15 points, stop: no guess. And skip any look whose own points are 60 or more below the larger of 55 and the best look's: it can neither win nor tie.

### Painting (`painted-ranges.ts`, `highlight-names.ts`)

- **H1. The names.** `lahe-comment`, `lahe-comment-active`, `lahe-comment-probable`, `lahe-emphasis`, `lahe-changed`, `lahe-changed-fading`, `lahe-changed-faint`. The fixed specs read them from `CSS.highlights`.
- **H2. One id, one mark.** Painting an id that already has a mark replaces its range and its name. The old name no longer holds the old range.
- **H3. No wrapper, ever.** Painting changes the browser's highlight registry. It adds no element, attribute, class or style to any page element.
- **H4. Only its own range.** Painting or clearing one id adds or deletes that id's range and touches no other. `n` paints make `n` adds, not `n` squared.
- **H5. A lost name is put back.** Before a change to a name, if `CSS.highlights` no longer holds Lahe's own set under it (the page cleared the registry), the set is registered again. It still holds every range.
- **H6. Asking.** `rangeFor(id)` gives the live range or null, hidden or not. `paintedIds()` lists every id, passing marks included. `clear(id)` is false when there was nothing.
- **H7. Hidden.** `setHidden(true)` leaves every Lahe set empty and sets `data-lahe-hidden="true"` on the host. Marks painted while hidden are remembered and not registered. `setHidden(false)` registers them all. The same value twice does nothing. A host made while hidden starts hidden.
- **H8. No support is loud.** `supported()` is true with a document, `CSS.highlights` and `Highlight`. Without them `paint` throws an error that names the missing API; `emphasize` gives null and `markChanged` false; nothing else throws.
- **H9. Bad arguments throw.** `paint` with no id, or with something that is not a live range, throws a `TypeError`. The callers are still JavaScript.
- **H10. Each range belongs to one id within a name.** The callers already do this: `comments.js` 2095 clones the selection, `replay.js` `rangeOver`, `index.js` and `tab_edits.js` make a new range each time. Emphasis reuses a comment's range under another name, which is allowed.

### A guess stays a guess

- **H11. The two marks differ.** The probable mark is the comment wash at `rgba(60, 86, 165, 0.06)` with `underline dashed rgba(60, 86, 165, 0.7)`. The comment wash is `0.15` with no underline.
- **H12. Closing a box never makes a guess certain.** `setActive(id, false)` turns an active mark into a comment mark. Any other mark is left as it is. (D1: today it turns a probable mark into a comment mark.)
- **H13. The way from probable to certain** is a new `paint` with the comment name. Only `replay.js` `clearProbable` and `comments.js` `repaint` do that, after the anchor engine or the stamp found the element.
- **H14. Emphasis does not change the mark under it.** It has its own id, so "show me where" on a guess goes back to the probable mark.

### Refusing a whole-container wash (`whole-paint.ts`)

- **H15. The rule.** A range that covers one element end to end is refused when that element holds two or more blocks of words (B3's A56) and its normalized words are more than twice as long as the normalized quote. With no quote, nothing is refused. A single block is never refused, however short the quote.
- **H16. A refusal clears.** `paint` gives null and the id has no mark afterwards. `emphasize` does the same for the emphasis. A successful `paint` gives the range.
- **H17. One reading in the ordinary case.** The length is compared first, and the element is asked about its blocks only when it is too long. A comment on a paragraph reads the paragraph's words once.

### Marks that pass (`passing-marks.ts`)

- **H18. Emphasis.** One at a time; a new one replaces the old. Gone after 1,500 ms. `emphasisRange()` gives its range or null.
- **H19. Changed marks.** A mark has a key. Marking a key again starts it over. It wears `lahe-changed`, then `lahe-changed-fading` at 55% of 2,500 ms, then `lahe-changed-faint` at 80%, then goes. With reduced motion it keeps the first look and then goes. `changedKeys()` lists the keys on now, without the inner prefix.
- **H20. The clock starts when the mark can be seen.** Times count from the first animation frame after the mark was made, not from the call (D2). On a page in a hidden tab the mark waits.
- **H21. One clock per batch.** Marks made in the same task share one frame request and one set of three timers. A key marked again, or cleared, leaves its old batch.
- **H22. Nothing left running.** `teardown` cancels the frame and every timer.

### What is written on the page

- **H23. The stylesheet.** At most one `<style id="lahe-highlight-styles" data-lahe-highlight data-lahe="chrome">` in `head` (or the root element), made by the first paint or `ensureStylesheet()`. An existing one with that id is used. If it is no longer in the document, for example because the page replaced its whole `head`, the next use makes a new one (D8).
- **H24. What it says.** The seven `::highlight()` rules, each with a background and `color: inherit`, the probable one with its underline, all inside `@media not print`. Outside it: `not-bold` is normal weight, `not-italic` normal style, and `[data-lahe-edit-host]:focus, [data-lahe-edit-host]:focus-visible { outline: none; }`. No other selector. The colors are in `STYLE_GUIDE.md` and do not change.
- **H25. Page room.** `setPageRoom(px)` keeps one rule in that sheet, `:root::after` with that height, inside `@media not print`. It is rounded, never negative; 0 takes the rule away. A second call changes the height and adds no rule. `pageRoom()` is the height in effect, 0 when the sheet is gone.
- **H26. The surface.** `surface()` gives one host, `<div id="lahe-surface-root" data-lahe="chrome">`, on `body`, fixed over the window, taking no pointer events, with a closed shadow root. The same one every time while it is connected. If it is gone it makes a new one; if another element has that id it throws, and says why. With no document, host and root are null.
- **H27. The surface's own rules.** `display: none` in print and while `data-lahe-hidden` is set. The page never gets either rule.
- **H28. A style per key.** `addSurfaceStyle(key, css)` puts one `<style>` in the shadow root per key, again after a new surface.
- **H29. The scheme.** `pageScheme()` is `dark` or `light`: from the `body`'s background, else the root element's, by brightness under one half; a background less than half opaque, or a color that is not `rgb()` or `rgba()`, counts as none; with none, the system's preference; with no answer, `light`. `refreshScheme()` also writes it on the host.
- **H30. Leaving.** `teardown()` takes away every mark, the stylesheet with its room rule, the host, and Lahe's names in the registry. Nothing Lahe added to the page is left. Hidden stays as it was. Everything works again after it.
- **H31. If the layer goes part way.** No page element was touched, so there is nothing to repair. A removed stylesheet leaves marks without color until the next paint. A removed host is re-attached by `index.js` 2019, the same node. A reload clears all of it.

### Keys (`typing-fence.ts`)

- **H32. The fence.** `keydown`, `keyup` and `keypress` that start in an `INPUT`, `TEXTAREA`, `SELECT` or editable element inside the given root do not leave it. Any other key does. The surface's own root is fenced when it is made. The rail and the zoom view fence their own.

### Send buttons and locked fields

- **H33. A Send button.** Marked `data-lahe-send=""`, no `title`. Its own label is kept in `data-lahe-label`, `Send` by default. Not held: its label, with the send key's words as `data-lahe-tip` and `aria-description` (`Enter` until `setSendTip` says otherwise; a blank or non-text value changes nothing). Held: `Send to queue`, `data-lahe-held="true"`, and "Messages are being held until you release them to the agent in a batch."
- **H34. Painting again writes nothing.** A button already right gets no attribute, text or title write.
- **H35. All of them.** `paintSendButtons(root, held)` paints every marked button under `root` and gives the number; no root gives 0.
- **H36. The tip's style.** `SEND_TIP_CSS` draws `data-lahe-tip` at once on hover. Text unchanged.
- **H37. Locking.** `setLocked(control, true)` sets `data-lahe-locked="true"` and `aria-disabled="true"`. A field also becomes read only, with the placeholder "Open in another window" and a `title` that says how to work here. A button gets no `title`.
- **H38. Unlocking** takes all of that away and gives the field back its own placeholder. Doing either twice writes nothing.
- **H39. A field is** a control with a text `value` and a `readOnly`.
- **H40. Send follows its field.** `paintSendForField(send, field, off)`: a locked button is never disabled, so a press can explain itself. Otherwise it is disabled when `off`, or when the field has no words.
- **H41. A typing key** is one character, Enter, Backspace or Delete, with no Command, Control or Option.
- **H42. Nothing given, nothing done.** Every function here takes a missing button, field or control and does nothing.

## 3. Callers

Found by a script over `src/`, `test/` and `scripts/`, comments left out.

| Caller | Reads | Change in this slice |
| --- | --- | --- |
| `replay.js` 2261, 3405 | `bestGuess(ref, ctx.root)`; then `element`, `via`, `reasons` | none |
| `replay.js` 2206, 2239, 2297, 2365 | `shared`, `supported`, `paint`, `clear`, `rangeFor` | none |
| `replay.js` 2343 | `refusesWholeElement(element, quote)` | none |
| `comments.js` 1026, 1194, 1300, 1319, 1429, 1906, 1928, 1994, 2855, 2887 | `shared`, `createHighlights`, `SURFACE_ID`, `RAIL_ALLOWANCE_PROP`, `NAME`, `paint`, `setActive`, `clear`, `rangeFor`, `paintSendButton`, `SEND_TIP_CSS`, `surface`, `addSurfaceStyle`, `teardown` | none |
| `index.js` 1372 (`repaintHighlights`) | `comments.repaint` per item, inside `withPageReading(doc)` | one line before the session: `comments.highlights.ensureStylesheet()`, when there is one (D9) |
| `index.js` 1822, 1833 (`jumpToItem`) | `emphasize(range)`, `emphasize(over, undefined, quote)` | the second becomes `emphasize(over, quote)` |
| `index.js` 1820, 1913, 1961, 2300, 2499 | `rangeFor`, `markChanged`, `changedKeys`, `emphasisRange` | none |
| `overlay.js` 2193, 2415 to 2446, 3745, 3932, 3934, 6604, 7285, 7630, 7845, 8983 to 8987 | `shared`, `surface`, `pageScheme`, `refreshScheme`, `setHidden`, `SCHEME_ATTR`, `RAIL_ALLOWANCE_PROP`, `SEND_TIP_CSS`, `fenceTypingKeys`, `paintSendButtons`, `setSendTip`, and five it hands on to the tabs | none |
| `editing.js` 675, 2557, 5249 to 5311, 5441 | `shared`, `createHighlights`, `ensureStylesheet`, `setPageRoom`, `pageRoom`, `surface`, `addSurfaceStyle`, `SURFACE_ID`, `RAIL_ALLOWANCE_PROP` | none |
| `zoom.js` 368, 427, 431, 531, 558, 788, 1029 | `shared`, `surface`, `pageScheme`, `isHidden`, `SCHEME_ATTR`, `SURFACE_ID`, `RAIL_ALLOWANCE_PROP`, `fenceTypingKeys` | none |
| `tab_edits.js` 748; `tab_active.js` 377, 378, 836 to 887, 1051; `tab_done.js` | `shared.markChanged`; `surface`, `addSurfaceStyle`; the Send and lock functions, some through `overlay.js` | none |
| `large_review.spec.js` 197 | replaces `paintSendButtons` on `window.LAHE.highlight` | none: the registered object stays writable, and `overlay.js` must keep calling through it |
| `change_highlight.spec.js`, `reveal_deck.spec.js`, `print.spec.js`, `comments_highlights.spec.js`, `rail-harness.js` | `NAME`, `CHANGED_MS`, `SURFACE_ID`, `RAIL_ALLOWANCE_PROP` | none |
| `oversized_records.spec.js` 257 to 264 | `paint(id, range, undefined, quote)`, and expects exactly `null` on a refusal | none: the name defaults to the comment name |

### Roots and elements really passed

Checked call by call, since B3 got one wrong.

- `bestGuess` gets `doc.body || doc` from `index.js` 1687, so `body` in the product. `best_guess_speed.spec.js` and the fixture boots pass `body` or `document`. All give the scope `body`.
- `refusesWholeElement` gets the element carrying a stamp. Outside a session its scope is that element, not `body`; inside replay's session the shared reading answers.
- `paint` gets ranges over text (a selection, a located quote) and over one element's contents (a picked element, a guess). Only the second kind can be refused.
- `markChanged` gets one block's contents. `emphasize` gets a live painted range, or one element's contents with the quote.
- `fenceTypingKeys` gets closed shadow roots only.
- `setLocked` gets textareas and buttons. `paintSendForField` gets textareas.
- `createHighlights({ document })` with a document other than the real one is never reached today: every unit suite passes `document: null` or its own stand-in for the highlights.

### Who opens a reading session

| Loop | Records | Who opens it |
| --- | --- | --- |
| `replay.js` `runPass`: every guess, stamp check and paint of a pass | all outstanding | `runPass`, on `ctx.root`. Already there |
| `index.js` `repaintHighlights`: a resolve and a paint per open comment | all open comments | `repaintHighlights`, on `doc`. Already there; see D9 |
| `index.js` `paintWhatChanged`: up to 4,000 changed blocks | blocks | nobody, and none is needed: `markChanged` passes no quote, so nothing is read |
| `tab_edits.js` `washCommitted`: one resolve, then a mark per block | one record | nobody. One resolve |
| `comments.js` `openBox`, single `repaint`; `index.js` `jumpToItem` | one | nobody. One element's words |

`bestGuess` no longer opens a session of its own. Outside one, `pageReadingOf` makes a reading and drops it.

### Exports with no reader in the product

Removed, no reader anywhere: `pointing.WEIGHT`, `MARGIN`, `scoreAgainst`; `highlight.SEND_ATTR`, `SEND_WORDS`, `LOCKED_ATTR`, `LOCKED_WORDS`, `LOCKED_CSS`, `WHOLE_PAINT_MAX_RATIO`, `STYLE_ID`, `STYLE_ATTR`, `HIDDEN_ATTR`, `HIDDEN_HOST_STYLE_TEXT`, `EMPHASIS_MS`, `EMPHASIS_KEY`, `CHANGED_STEPS`, `CHANGED_PREFIX`, `schemeForPage`; on the instance `clearAll`, `clearEmphasis`, `clearChanged`, `clearAllChanged`, and its copies of `NAME`, `NAMES`, `STYLE_ID`, `STYLE_ATTR`, `SURFACE_ID`, `SCHEME_ATTR`.

Removed, read only by old unit tests: `pointing.verdictFor`, `whereItWas`, `placeOf`, `snapshot`, `FLOOR`, and the `known` and `knownPath` options of `bestGuess`; `highlight.PREFIX`, `NAMES`, `STYLE_TEXT`, `PRINT_HOST_STYLE_TEXT`, `EDIT_HOST_RULE`.

`refusesWholePaint` has no outside reader either, but its module registers whole.

Options nobody passes go: the `ms` of `emphasize` and `markChanged`, and `createHighlights`'s `window`.

`LOCKED_CSS` was never put on any page. The same rule is spelled in `tab_active.js` 308 and `tab_done.js` 494. Those two are B7's and B8's to join.

### Text checks that become types

| Old check | New |
| --- | --- |
| a highlight name looked up in a list, unknown means comment | `HighlightName`, defaulting to comment |
| `guess.via === "position"`, `reasons` maybe missing | the `Guess` union |
| reasons as free text | `GuessReason` |
| `"dark"` and `"light"` | `Scheme` |
| changed ids told apart by a text prefix | a set of keys in `passing-marks.ts` |
| the `side` of a gap | gone with `whereItWas` |

## 4. Hot paths and limits

### What each hot operation costs

`E` is elements, `L` lost comments and notes, `M` painted marks. The `getAttribute` counts are from a simulated page of 10,001 elements (500 sections of one heading and 18 paragraphs), with a stand-in watcher that reports no change, and from `simulated_page.js`'s knowledge tree of 4,021.

| Operation | When it runs | Old work | New |
| --- | --- | --- | --- |
| Guess for one lost record | a replay pass | 79,000 calls; 48,200 on the tree; four watcher questions per element | the same reads, one watcher question (P14) |
| Guess for 100 lost records, one session | a pass after the agent rewrote a page | 6,910,000 calls: `E x L` | 79,000: `E` (P15). **Fixed here** |
| Arithmetic of a guess | the same | every element fully scored and sorted, per record | per look, plus two short text compares for each element of a look that can still matter (P16, P17). Still `E x L` at worst |
| Paint one mark | a record found, a box opened, a repaint | clears and re-adds every range of that name | one add (H4) |
| Repaint 300 comments | load, the settled repaint | 45,150 adds | 300. **Fixed here** |
| Mark 4,000 changed blocks (the cap) | after an agent's rewrite reloads the page | 8,002,000 adds, then about 40 million more as they fade, from 12,000 timers | 4,000 adds, 4,000 moves per step, 3 timers (H4, H21). **Fixed here** |
| Hide or show | Present mode | re-adds every mark, once | the same |
| Send buttons | every rail refresh | one search of each root; writes nothing when nothing changed | the same (H34, H35) |
| Page scheme | a new hover target under the zoom button, a remount, a style switch | one or two computed styles | the same |
| Page room | a scroll at the end of a writing session | one height write when it changed | the same |
| Whole-container check | each paint with a quote | reads the element twice outside a session | once, unless it is refused (H17) |

A keystroke, a poll tick and an ordinary hover call neither file, except through the Send buttons of a rail refresh.

### What still grows, left as it is

- **A lost record is guessed again on every pass**, even when the page has not changed since the last one. With the reads shared, what is left is arithmetic: about 9,500 short text compares per lost record on the 10,001-element page. The fix is to remember the last answer while the page is the same, and that memory belongs to the pass. **Carry to B5.**
- **`replay.js` `quoteFor` searches the list of items for each paint.** B5's.
- **`blockIsBusy` looks at every open box for each changed block.** One or two boxes are open. Not worth touching.
- **A rail refresh searches the whole rail for Send buttons.** `PERFORMANCE.md` already names it, and the refresh is B6's.

### Limits, and what a loaded Mac does to them

| Limit | What it does | When the Mac is loaded and nothing is wrong | Verdict |
| --- | --- | --- | --- |
| `EMPHASIS_MS`, 1,500 ms | how long "show me where" stays | today the time runs from the call. A page busy for 1.5 s removes the wash before drawing it: the reviewer clicks a card and sees nothing | Keep the value, start at the first frame (H20, D2) |
| `CHANGED_MS`, 2,500 ms | how long the yellow wash stays | the same, and worse: it is made during the busiest moment of a load | the same |
| Fade steps at 55% and 80% | the look on the way out | late timers run in order; a step can be skipped and nothing is left on | Keep |
| `WHOLE_PAINT_MAX_RATIO`, 2 | when a wash is refused | not a time | Keep |
| `FLOOR` 55, `MARGIN` 20 | when a guess is made | not a time | Keep |
| Background under half opaque | when a page has no color of its own | not a time | Keep |

There is no retry, debounce or work budget in either file.

## 5. Module design

### Rules every module follows

- The rules of `docs/ongoing/code/README.md`: no `any`, no `as` but `as const`, no `!`, no comment but the header, named exports with explicit types, no exported `let`, a `.ts` imports only `.ts`.
- Reading a stored reference goes through `unknown`, once, in `saved-identity.ts`.
- `painted-ranges.ts` and `passing-marks.ts` do not know the DOM. The registry, the clock and the kind of range are handed in, so a test counts adds and moves time by hand. `highlight.ts` is the only module that touches `CSS.highlights`, `Highlight` and `window`.
- With no window, `shared` still loads and answers as with no document. Use the check `selection.ts` uses, `"window" in globalThis`.
- Module state: `likeness.ts` holds one `WeakMap` from a reading to its looks, so a new reading means new looks. `send-button.ts` holds the send key's words. `highlight.ts` holds `shared`. Nothing else.

### `anchoring/saved-identity.ts`

```ts
import type { SavedContext } from "./candidates.ts";

export interface SavedHop {
  readonly tag: string | null;
  readonly classes: readonly string[];
}
export interface SavedIdentity {
  readonly attr: string;
  readonly elementId: string | null;
  readonly tag: string | null;
  readonly classes: readonly string[];
  readonly chain: readonly SavedHop[];
  readonly path: string | null;
  readonly heading: string | null;
  readonly context: SavedContext;
}
export declare function readIdentity(stored: unknown): SavedIdentity;
```

A chain entry that is not an object still counts as a level, with a null tag, because P7 divides by the saved length. `reference.ts` is not extended: its whole module registers on `LAHE.anchor`, and this is not the engine's business.

### `anchoring/likeness.ts`

```ts
import type { PageElement } from "./page-element.ts";
import type { PageReading } from "./page-reading.ts";
import type { ElementHop } from "./reference.ts";
import type { SavedIdentity } from "./saved-identity.ts";

export type GuessReason =
  | "author region name" | "id" | "classes" | "parents"
  | "text before" | "text after" | "under the same heading" | "same kind of element";
export interface Look {
  readonly attr: string;
  readonly tag: string;
  readonly elementId: string | null;
  readonly classes: readonly string[];
  readonly chain: readonly ElementHop[];
  readonly elements: readonly PageElement[];
}
export interface Likeness {
  readonly score: number;
  readonly reasons: readonly GuessReason[];
}
export declare const TEXT_POINTS: 40;
export declare function looksOn(reading: PageReading): readonly Look[];
export declare function pointsOfLook(saved: SavedIdentity, look: Look): number;
export declare function likenessOf(reading: PageReading, saved: SavedIdentity, look: Look, element: PageElement): Likeness;
```

- Normalize the saved prefix and suffix once per guess. The found sides are cut from text already normalized, so `trim()` is enough for them. The throwaway version did this and gave the same answers.
- Work the reasons out for the winner only, if that reads as simply.

### `anchoring/pointing.ts`

```ts
import type { GuessReason } from "./likeness.ts";
import type { PageElement, TreeRoot } from "./page-element.ts";

export type Guess<E> =
  | { readonly element: E; readonly via: "identity"; readonly reasons: readonly GuessReason[] }
  | { readonly element: E; readonly via: "position" }
  | { readonly element: null };
export declare function bestGuess<E extends PageElement>(stored: unknown, root: TreeRoot<E> | null | undefined): Guess<E>;
```

`E` comes back through `isInside`, as in `resolve`. Work the path out (`pathIn`) only for the tied candidates; no two elements share one.

### `protection/highlight-names.ts` and `surface-names.ts`

```ts
export declare const NAME: {
  readonly COMMENT: "lahe-comment"; readonly ACTIVE: "lahe-comment-active"; readonly EMPHASIS: "lahe-emphasis";
  readonly CHANGED: "lahe-changed"; readonly CHANGED_FADING: "lahe-changed-fading"; readonly CHANGED_FAINT: "lahe-changed-faint";
  readonly PROBABLE: "lahe-comment-probable";
};
export type HighlightName = (typeof NAME)[keyof typeof NAME];

export declare const SURFACE_ID: "lahe-surface-root";
export declare const SCHEME_ATTR: "data-lahe-scheme";
export declare const RAIL_ALLOWANCE_PROP: "--lahe-rail-allowance";
```

`SURFACE_ID` is `OVERLAY_ROOT_ID` from `contract/markers.ts`, not a second spelling.

### `protection/painted-ranges.ts`

```ts
import type { HighlightName } from "./highlight-names.ts";

export interface RangeSet<R> {
  readonly size: number;
  add(range: R): unknown;
  delete(range: R): boolean;
  clear(): void;
}
export interface RangeRegistry<R> {
  get(name: string): RangeSet<R> | undefined;
  set(name: string, ranges: RangeSet<R>): unknown;
  delete(name: string): boolean;
}
export interface PaintedRanges<R> {
  paint(id: string, range: R, name: HighlightName): void;
  nameOf(id: string): HighlightName | null;
  rangeFor(id: string): R | null;
  clear(id: string): boolean;
  ids(): readonly string[];
  isHidden(): boolean;
  setHidden(hidden: boolean): void;
  removeAll(): void;
}
export declare function createPaintedRanges<R>(registry: RangeRegistry<R>, makeSet: () => RangeSet<R>): PaintedRanges<R>;
```

A real `CSS.highlights` fits `RangeRegistry<Range>`, and a `Map` of `Set`s fits in a test. Lahe keeps the set it made for each name and compares it with `registry.get(name)`; that comparison is H5.

### `protection/passing-marks.ts`

```ts
import type { PaintedRanges } from "./painted-ranges.ts";

export interface MarkClock {
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(timer: number): void;
  requestAnimationFrame(run: () => void): number;
  cancelAnimationFrame(frame: number): void;
}
export interface PassingMarks<R> {
  emphasize(range: R): void;
  emphasisRange(): R | null;
  markChanged(key: string, range: R): void;
  changedKeys(): readonly string[];
  removeAll(): void;
}
export declare const CHANGED_MS: 2500;
export declare function createPassingMarks<R>(
  painted: PaintedRanges<R>, clock: MarkClock, reducedMotion: () => boolean
): PassingMarks<R>;
```

### `protection/page-stylesheet.ts`, `page-scheme.ts`, `surface.ts`

```ts
export declare const PAGE_STYLE_TEXT: string;
export interface PageStylesheet {
  ensure(): HTMLStyleElement | null;
  setPageRoom(px: number): number;
  pageRoom(): number;
  remove(): void;
}
export declare function createPageStylesheet(doc: Document | null): PageStylesheet;

export type Scheme = "light" | "dark";
export interface SchemeDocument {
  readonly body: Element | null;
  readonly documentElement: Element | null;
}
export interface SchemeWindow {
  getComputedStyle?(element: Element): { readonly backgroundColor: string };
  matchMedia?(query: string): { readonly matches: boolean };
}
export declare function schemeOf(doc: SchemeDocument | null, win: SchemeWindow | null): Scheme;

export declare const HOST_STYLE_TEXT: string;
export interface Surface {
  readonly host: HTMLElement | null;
  readonly root: ShadowRoot | null;
}
export interface LayerSurface {
  surface(): Surface;
  addSurfaceStyle(key: string, cssText: string): HTMLStyleElement | null;
  pageScheme(): Scheme;
  refreshScheme(): Scheme;
  setHidden(hidden: boolean): void;
  remove(): void;
}
export declare function createSurface(doc: Document | null, win: (Window & typeof globalThis) | null): LayerSurface;
```

### `protection/typing-fence.ts`, `whole-paint.ts`

```ts
import type { PageElement } from "../anchoring/page-element.ts";

export interface FenceEvent {
  readonly target: EventTarget | null;
  composedPath(): readonly EventTarget[];
  stopPropagation(): void;
}
export interface FenceRoot {
  addEventListener(type: "keydown" | "keyup" | "keypress", handler: (event: FenceEvent) => void): void;
}
export declare function fenceTypingKeys(root: FenceRoot): void;

export declare function refusesWholeElement(element: PageElement, quote: string | null | undefined): boolean;
export declare function refusesWholePaint(range: Range, quote: string | null | undefined): boolean;
```

### `protection/send-button.ts`, `locked-controls.ts`

```ts
export interface SendButton {
  title: string;
  textContent: string | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}
export interface SendButtons {
  querySelectorAll(selector: string): Iterable<SendButton> & { readonly length: number };
}
export interface SendState {
  disabled: boolean;
  getAttribute(name: string): string | null;
}
export declare const SEND_TIP_CSS: string;
export declare function paintSendButton(button: SendButton | null | undefined, held: boolean, label?: string): void;
export declare function paintSendButtons(root: SendButtons | null, held: boolean): number;
export declare function paintSendForField(
  send: SendState | null | undefined, field: { readonly value: string } | null | undefined, off?: boolean
): void;
export declare function setSendTip(words: string): string;

export interface LockControl {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  readonly value?: string;
  readOnly?: boolean;
}
export interface PressedKey {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
}
export declare function setLocked(control: LockControl | null | undefined, locked: boolean): void;
export declare function isLocked(control: Pick<LockControl, "getAttribute"> | null | undefined): boolean;
export declare function isTypingKey(event: PressedKey): boolean;
```

### `protection/highlight.ts`

```ts
import type { HighlightName } from "./highlight-names.ts";
import type { Scheme } from "./page-scheme.ts";
import type { Surface } from "./surface.ts";

export interface Highlights {
  supported(): boolean;
  ensureStylesheet(): HTMLStyleElement | null;
  setPageRoom(px: number): number;
  pageRoom(): number;
  paint(id: string, range: Range, name?: HighlightName, quote?: string | null): Range | null;
  setActive(id: string, active: false): void;
  clear(id: string): boolean;
  rangeFor(id: string): Range | null;
  paintedIds(): readonly string[];
  emphasize(range: Range, quote?: string | null): Range | null;
  emphasisRange(): Range | null;
  markChanged(key: string, range: Range): boolean;
  changedKeys(): readonly string[];
  surface(): Surface;
  addSurfaceStyle(key: string, cssText: string): HTMLStyleElement | null;
  pageScheme(): Scheme;
  refreshScheme(): Scheme;
  setHidden(next: boolean): boolean;
  isHidden(): boolean;
  teardown(): void;
}
export declare function createHighlights(options?: { readonly document?: Document | null }): Highlights;
export declare const shared: Highlights;
```

`setActive` takes only `false`: no caller passes true, and an active mark is made by `paint`. The name stays because `comments.js` calls it.

### Bridges

| Manifest `path` | `registers` | `modules`, in order |
| --- | --- | --- |
| `anchoring/pointing.ts` | `pointing` | the default, itself |
| `protection/highlight.ts` | `highlight` | `highlight`, `highlight-names`, `surface-names`, `whole-paint`, `passing-marks`, `typing-fence`, `send-button`, `locked-controls` |

Both entries keep their place in the list and get `owner: "TypeScript B4"`. `src/layer/pointing.js` and `src/layer/highlight.js` become forwarders, `module.exports = Object.assign({}, ...)` over the same modules, each with a `FORWARDERS` entry. The registered object stays an ordinary writable copy.

`layer_leaves_bridge.test.js` pins the names in `EXPORTS` and `FORWARDED`:

- `pointing`: `bestGuess`.
- `highlight` (19): `CHANGED_MS`, `NAME`, `RAIL_ALLOWANCE_PROP`, `SCHEME_ATTR`, `SEND_TIP_CSS`, `SURFACE_ID`, `createHighlights`, `createPassingMarks`, `fenceTypingKeys`, `isLocked`, `isTypingKey`, `paintSendButton`, `paintSendButtons`, `paintSendForField`, `refusesWholeElement`, `refusesWholePaint`, `setLocked`, `setSendTip`, `shared`.

What B5, B6 and B10 rely on: `replay.js` checks `typeof highlightModule.refusesWholeElement` and reads `highlightModule.shared` when it runs, not when it loads. `overlay.js` copies five functions once at load and calls `paintSendButtons` through the module each time. `comments.js` compares `!!paint(...)`.

### Tests

New, under `test/unit/browser/review-layer/`:

| File | Proves |
| --- | --- |
| `anchoring/pointing.test.ts` | P4 to P15 |
| `anchoring/likeness.test.ts` | P6 to P8, P16, P17 |
| `anchoring/saved-identity.test.ts` | P13 |
| `protection/painted-ranges.test.ts` | H2, H4 to H7 |
| `protection/passing-marks.test.ts` | H18 to H22 |
| `protection/whole-paint.test.ts` | H15, H17 |
| `protection/page-scheme.test.ts` | H29 |
| `protection/typing-fence.test.ts` | H32 |
| `protection/send-button.test.ts`, `locked-controls.test.ts` | H33 to H42 |
| `protection/highlight.test.ts` | H8 with no document; H1, H11, H24, H27 as text; `domTypesFit` |

- `support/fake-registry.ts` is new: a `Map` whose sets count `add`, `delete` and `clear`, and a clock moved by hand. Counting cases use two sizes, 300 marks and 3,000, and check that adds equal paints.
- `P15` uses `fake-page.ts` with a window: 1 lost record and 100, and the same page calls. Move one element's class between two guesses and the second answer follows it.
- Write the rule text out in the tests (reason words, colors, "same place" outcomes). Do not import it.
- `domTypesFit` compiles the calls against `Document`, `Element`, `HTMLElement`, `SVGElement`, `Range`, `ShadowRoot`, `HTMLTextAreaElement`, `HTMLButtonElement`, `KeyboardEvent` and the real `CSS.highlights`.
- The stylesheet and the surface need a real browser. One new spec, `test/browser/highlight_page.spec.js`, proves H3, H5, H12, H14, H16, H23, H25, H26, H30. On a page that loads the bundle without starting a review, it copies `document.documentElement.outerHTML` before a set of paints, a guess, an emphasis, a change mark, a hide and a show, tears the layer's highlights down, and expects the same text and no `lahe-` name in `CSS.highlights`. It also replaces `head`, clears `CSS.highlights`, and calls `setActive(id, false)` on a probable mark. `probable_place.spec.js` gains the whole path: click into the guessed comment's card, reword it, leave the card, and the mark is still the probable one.
- `large_review.spec.js` gains one case on its 10,000-element page: 100 references whose words are gone, guessed inside one `withPageReading`, at most 16 `getAttribute` calls per element; then 300 comments painted, with `Highlight.prototype.add` counted, one add each.

## 6. Old unit tests, accounted for

Listed by a script that finds every `test(` line in the six files that test these two modules: 36 cases in `comments_surface.test.js` and 6 in `editing_run.test.js`, of which only 3 and 1 are about this slice. A case in a loop counts once.

| Old file | Cases for this slice | Move | Dropped |
| --- | --- | --- | --- |
| `anchor_cases.test.js` | 21 | 9 | 12 |
| `pointing.test.js` | 4 | 4 | 0 |
| `best_guess_speed.test.js` | 2 | 2 | 0 |
| `send_button_paint.test.js` | 3 | 3 | 0 |
| `comments_surface.test.js` | 3 | 3 | 0 |
| `editing_run.test.js` | 1 | 1 | 0 |
| **Total** | **34** | **22** | **12** |

"Moves" means rewritten in TypeScript over `fake-page.ts`, with the same outcome. Where a case also asserts the write ladder's refusal, that half is already in `anchor.test.ts`; keep one `resolve` line beside the guess, because the pair is the point.

| Line | Case | Now | Covers |
| --- | --- | --- | --- |
| `anchor_cases` 115 | 1b: the passage was reworded, so the write refuses and the point does not | `pointing.test.ts` | P10 |
| 134 | 2: the element is gone, so nothing claims to be it | `pointing.test.ts` | P11 |
| 156 | 2b: the gap is findable, so the card can say where the passage used to be | dropped | `whereItWas` has no caller in the product |
| 170 | 2c: the whole block goes, and there is no gap to show either | dropped | the same |
| 183 | 5b: two indistinguishable rows swap, and only the write path is safe from it | `pointing.test.ts` | P11 |
| 212 | 6: clicking a card whose words changed jumps to the element, not to nothing | `pointing.test.ts` | P10 |
| 230 | 4b: a queued edit whose element is removed reports lost to the agent (a `todo`, empty) | dropped | done elsewhere: replay's persist cases in `replay_pass.test.js` |
| 232 | 6b: the rail uses the guess when a card is clicked (a `todo`, empty) | dropped | done elsewhere: `probable_place.spec.js` |
| 238 | 11: a comment carried to a different page finds nothing | `pointing.test.ts` | P9, P11 |
| 268 | 15: a straight apostrophe becomes a curly one | `pointing.test.ts` | P10 |
| 297 | 16: a reworded passage reads as found, not as missing | `pointing.test.ts`, asking `bestGuess` | P10 |
| 308 | 17: a deleted passage reads as removed, and says where it was | dropped | `verdictFor` has no caller in the product |
| 320 | 18: a page that shares nothing admits it knows nothing | dropped | the same; the guess half is case 11 |
| 340 | 19: a queued comment goes stale when an earlier edit moves it, and refreshing fixes it | dropped | `placeOf` and `knownPath` have no caller in the product |
| 381 | 20: refreshing records a place only when something really bound | dropped | the same |
| 389 | 21: an undo puts the region back where it was minted | dropped | the same |
| 431 | 22: three edits land in sequence, and a comment survives all of them | dropped | `snapshot` and `known` have no caller in the product |
| 458 | 23: a snapshot is only taken from something that really bound | dropped | the same |
| 504 | S5: the words twice over refuse, however loudly the tie-breakers point | `pointing.test.ts` | P11 |
| 548 | S8: every shape that produces a guess produces a refusal from the write ladder | `pointing.test.ts` | P4 |
| 572 | S8: a guess is not shaped like a verdict | dropped | the `Guess` and `Resolution` types say it; a `domTypesFit` line passes neither for the other |
| `pointing` 90 | a comment survives the agent rewriting the very words it was made of | `pointing.test.ts` | P6, P10 |
| 114 | two elements that look equally like the target produce no answer at all | `pointing.test.ts` | P11 |
| 174 | a name the author wrote wins on its own, and is the reason it wins | `pointing.test.ts` | P6 |
| 197 | nothing that looks like the target produces nothing | `pointing.test.ts` | P9 |
| `best_guess_speed` 43 | the best guess on a 4,000-element page reads the page once | `pointing.test.ts` | P15 |
| 65 | the best guess for the first and the last item of a 4,000-item list reads the page once | `pointing.test.ts` | P15 |
| `send_button_paint` 60 | a second paint in the same Hold state writes nothing | `send-button.test.ts` | H34 |
| 71 | turning Hold on and off still relabels the button | `send-button.test.ts` | H33 |
| 89 | a new label on an already painted button is applied | `send-button.test.ts` | H33 |
| `comments_surface` 39 | every highlight name is namespaced | `highlight.test.ts` | H1, H24 |
| 79 | the surface hides for print as one rule against its own host | `highlight.test.ts` | H27 |
| 85 | a browser with no Custom Highlight API fails loud rather than painting nothing | `highlight.test.ts` | H8 |
| `editing_run` 54 | the focus-ring rule matches only the attribute the layer sets on the host | `highlight.test.ts` | H24 |

`anchor_cases.test.js`, `pointing.test.js`, `best_guess_speed.test.js` and `send_button_paint.test.js` end up empty; the builder lists them for removal. The other cases of `comments_surface.test.js` and `editing_run.test.js` stay, for B10 and B11. `comments_surface.test.js` 431 ("a whole-element paint stops at twice the region") tests `comments.js`'s own ratio and stays too. `replay_pass.test.js`, `reopened_edit.test.js`, `reword_not_handled_floor.test.js` and `storage_quota_typing.test.js` hand in their own highlights and do not change.

New cases with no old one: P7's division by the saved length, P11's neighbor that moved up and the empty element, P13, P17 at its two edges (15 points, and 60 below), H4, H5, H12, H17, H20, H21, H22, H29's order, H32, H37 to H41.

## 7. Deliberate differences

| # | Old | New | Why | Test | Noticed by a person or an agent? |
| --- | --- | --- | --- | --- | --- |
| D1 | A lost comment shown as probable got the ordinary comment wash when its card was reworded and closed, until the next pass | It keeps the probable mark | It broke the rule at the top of this file | `probable_place.spec.js`, `highlight_page.spec.js` | **yes**, a person: the dashed underline stays |
| D2 | The time of an emphasis or a changed mark ran from the call | It runs from the first frame after it | A busy Mac, or a tab in the background, used it up before anyone could see it | `passing-marks.test.ts` | **yes**, a person: the wash is seen for its whole time. On an idle Mac it lasts one frame longer |
| D3 | Each changed mark had its own three timers | One batch, one set | 12,000 timers at the cap | `passing-marks.test.ts` | no |
| D4 | Each paint rebuilt every range of its name | Each paint touches its own range | Work grew with the square of the marks | `painted-ranges.test.ts`, `large_review.spec.js` | no, except that a large rewrite no longer freezes the page |
| D5 | A guess carried `score` and `runnerUp`, also when it refused; a guess by position carried reasons | Neither | Nothing in the product read them; the card says "same place, words changed" whatever they were | `pointing.test.ts` | no |
| D6 | Position was scored: path 20 or 12, ordinal 5 | Standing at the saved path, or not | The remembered path is gone, and the ordinal alone could never reach the 12 the tie-break asked for | section 9 | no |
| D7 | `teardown` left seven empty names in `CSS.highlights` | It removes them | Nothing is left behind | `highlight_page.spec.js` | no |
| D8 | If the page replaced its whole `head`, marks stayed without color, and `pageRoom()` still gave the old height | The next use makes a new stylesheet, and the room is 0 until asked for | The old check asked whether the sheet had a parent, not whether it was in the page | `highlight_page.spec.js` | **yes**, a person, on such a page |
| D9 | At load, the first painted comment added the stylesheet in the middle of a shared reading, which threw the reading away | `index.js` asks for the stylesheet before the session | One reading of the page less | none; read in review | no |
| D10 | `whereItWas`, `verdictFor`, `placeOf`, `snapshot`, `known`, `knownPath` | Gone | No product code called them. "Removed, with where" never reached a card | none | no |
| D11 | A stored class list with an entry that is not text still counted that entry | It is not counted | No version of Lahe wrote one | `saved-identity.test.ts` | no |

Not changed on purpose: two rows that swapped still give the wrong row, marked as reached by position. It is a known trade, on screen only.

## 8. Fixed behavior tests, and the browser specs to run

These are the outcome checks that do not move. Three gain cases (section 5): `large_review.spec.js`, `probable_place.spec.js` and the new `highlight_page.spec.js`. No existing case is edited. The builder runs these by name in one command, in Chromium, with no other browser run open. A script checked that each exists.

- Pointing: `probable_place`, `best_guess_speed`, `lost_anchor_settles`, `graceful_failure`, `card_click_jump`.
- Highlights: `comments_highlights`, `highlights_after_reload`, `late_render_highlights`, `comments_follow_move`, `whole_page_selection`, `oversized_records`, `change_highlight`, `edits_tab`, `reveal_deck`, `selection_popover`, `multi_page_review`.
- The surface and the page: `print`, `present_mode`, `framed_boot`, `style_switcher`, `zoom_viewer`, `page_hotkeys_fenced`, `free_writing_bottom_room`, `free_writing_line_lifecycle`, `formatting_toggle`, `living_in_the_page`, `bfcache_restore`, `bundle_registration`.
- Send and lock: `send_key`, `rail_hold`, `board_fixes_three`.
- Cost and whole walks: `large_review`, `typing_cost`, `live_chart_observer`, `ac3_walk`, `cp2_walk`.

No test reads the source text of either file, so there is nothing to repoint.

## 9. The old files against the new

The builder runs both parts once, keeps the scripts outside the repository, and writes the totals in `B4.md`. The old files are `git show 4c431d24:src/layer/pointing.js` and `highlight.js`.

**Pointing, in Node.** Both guess over the same page object, with the B3 engine under both.

1. Pages: 200 seeded pages from `random-page.ts` of 60 to 150 elements, `simulated_page.js`'s knowledge tree, and a list of 1,000 identical rows with the first, a middle and the last one lost.
2. References: eight per page, each as minted and with one field damaged: `fingerprint` removed or empty; `path`, `prefix` or `context_level` removed; `classes` null, or with a name twice; `chain` text, or holding null and an empty object; `heading` a number; `element_id` a number; `attr` with double spaces.
3. The page then changed, one step at a time, guessing after each: words changed, element removed, class changed, element moved to the front of its parent. Also each reference against another page.
4. Roots: the document and its `body`.

| Must be equal | Except |
| --- | --- |
| the element (the same object) or null; `via`; the reasons of a guess by identity, in order | `score`, `runnerUp`, the reasons of a guess by position (D5) |

A throwaway version of the new rules has already been run this way on 60 pages: 11,136 comparisons, 2,694 of them with a guess (2,170 by identity, 524 by position), no difference. That is what shows P12, P17 and D6 give the same answers. It is a check of these rules, not of the builder's code, which needs its own run.

**Highlight, in Chromium.** Load the old file and the new one on two copies of one page. Give both the same 500 random steps, chosen from: paint with each name, with and without a quote, on text, a block and a container; clear; `setActive(id, false)`; emphasize; mark changed; hide; show; page room up, down and 0; tear down. After each step compare:

| Must be equal | Except |
| --- | --- |
| for each name, the texts of its ranges, sorted | after `setActive` on a mark that is not active (D1) |
| the stylesheet's text, the room rule, the number of `lahe` styles in the page | |
| the host's id, attributes and style | |
| what `paint`, `emphasize` and `markChanged` answered, as painted or not; `rangeFor`, `changedKeys`, `paintedIds` | |
| the page's `outerHTML` outside `head`, without the host | empty names after a teardown (D7) |

Move time by hand in both, from the first frame, so D2 does not show. Any other difference is a stop: report it to the orchestrator with the steps. To show each run can fail, break one rule on purpose first (a margin of 19; a clear that leaves the range) and see it reported.

## 10. Comments to move

### File headers

| File | `read-when` |
| --- | --- |
| `pointing.ts` | A lost comment is shown at the wrong place, or at none when there is an obvious one. |
| `likeness.ts` | Changing what makes one element look like a saved one, or the reason a card gives for a guess. |
| `saved-identity.ts` | A guess reads a new field of a stored reference, or fails on an old record. |
| `highlight.ts` | A mark on the page is missing, stays, or is refused, or a caller needs a new highlight operation. |
| `highlight-names.ts` | Adding or renaming a mark Lahe draws on the reviewed page. |
| `surface-names.ts` | Finding Lahe's host element, its light or dark attribute, or the rail's width from another file. |
| `painted-ranges.ts` | A mark shows the wrong range or color, or painting many marks is slow. |
| `passing-marks.ts` | The "show me where" or changed-text wash is too short, too long, or does not go away. |
| `whole-paint.ts` | A comment washes a whole section, or a wash is refused that should show. |
| `page-stylesheet.ts` | Changing a rule Lahe adds to the reviewed page, or a mark has no color. |
| `surface.ts` | Adding anything drawn over the page, or Lahe's host is missing or doubled. |
| `page-scheme.ts` | The rail is dark on a light page, or light on a dark one. |
| `typing-fence.ts` | A page's keyboard shortcut fires while the reviewer types in a Lahe field. |
| `send-button.ts` | Changing what a Send button says or when it can be pressed. |
| `locked-controls.ts` | Changing what a second window sees in place of a working text field. |

### Folder docs

`docs/ongoing/code/browser-review-layer-anchoring.md` gets one section, and the new files in its opening paragraph:

> **`pointing.ts`, `likeness.ts`, `saved-identity.ts`: where a lost comment points.** A write needs certainty and this is only a mark, so it may guess, and it must say that it guessed. The agent never hears of the guess.
>
> The margin matters more than the points. Two candidates at 71 and 70 give no answer: that is two rows that swapped, and no change to the points makes it right. Place is not a point. It settles a tie and nothing else, because a rebuild moves things.
>
> The text check in a tie is for a removed passage. Its neighbor moves up into the empty place and stands at the saved path; its text is then the saved text before or after, and it is refused.
>
> Every guess looks at every element, so everything read from the page is kept in the reading and shared by all the lost records of a pass. Elements that look the same are scored once. The two shortcuts skip only elements that can neither win nor tie; a change to the points must check the 40 in both.

`docs/ongoing/code/browser-review-layer-protection.md` is new, with a `read-when` and these sections:

> **What Lahe may do to the reviewer's page.** One stylesheet, one host element, and names in the browser's highlight registry. No page element is ever wrapped, given a class or changed to draw something: a wrapper is a change the agent would find in its source and replay would find in its way. `::highlight()` rules work only from a stylesheet of the page, which is why there is one.
>
> **`painted-ranges.ts`.** The registry holds live ranges, which the browser moves with the text. Each paint touches its own range: rebuilding a name for each paint made 4,000 changed blocks cost 8 million steps. A page may clear the registry, so Lahe compares its own set before each change.
>
> **`passing-marks.ts`.** The clock starts at the first frame, because a mark is made at the busiest moment of a load, and on a loaded Mac its time was over before it was drawn. The yellow mark means the agent, always. The page's own changes never get it.
>
> **`whole-paint.ts`.** A one-line comment saved against `main` once washed the whole document. The check asks for two blocks of words, so a short quote in a long paragraph still shows. It compares the length first, since that is the cheap half.
>
> **`page-stylesheet.ts`.** The colors sit inside `@media not print`, not in a print rule that undoes them: a highlight has no "no color" to go back to. The page room is a rule and never a node, so an open edit never sees it as a page change.
>
> **`surface.ts`.** One host for the rail, the boxes, the zoom view and the toasts, with a closed root. A second one throws, because that would mean two rails. When a page's rebuild removes it, `index.js` puts the same element back: a new one would leave the reviewer's open box in the old.
>
> **`page-scheme.ts`.** The page decides, not the system: a white page on a dark Mac gets a light rail.
>
> **`typing-fence.ts`.** From outside a closed root, a key pressed in a field looks as if it came from the host, so the page's shortcut handlers cannot tell the reviewer is typing. Every closed root needs its own fence.
>
> **`send-button.ts`, `locked-controls.ts`.** A rail refresh repaints every Send button, so one that is right must not be written: with seventy cards, those writes made typing lag. A locked Send button is never disabled, because a disabled button cannot say why.

### Other docs

| Doc | Edit |
| --- | --- |
| `docs/ongoing/FINGERPRINTING.md` 338 to 380 | The flowchart ends at "no answer" where it says "removed" and "unknown", which the product never does. The points table stays; the line about position scoring becomes P11. "Two answers" at 409 to 422: re-recording places was never built; say so in one sentence |
| the same, cases 16 to 18, and S5 and S8 at 604 and 607 | Cases 17 and 18 go; the others name `pointing.test.ts` |
| `docs/ongoing/STYLE_GUIDE.md` 47, 92; `docs/ongoing/FREE_WRITING.md` 32 | The new paths |
| `docs/ongoing/PERFORMANCE.md` | "How it is held" gains the new `large_review` case. One rule: painting one mark touches one range |
| `parts/target_layout.md` 101, 102 | The new modules |

`FINGERPRINTING_BUILD.md` and `DIAGRAMS_PLAN.md` are records of finished work and stay.

## 11. Who builds it

**A Sonnet builder is enough**, as the plan says. The rules are exact, the types compile, and the old files are there to compare with. Three conditions:

- Build in this order, each step tested before the next: `saved-identity`, `likeness`, `pointing`, then the pointing run of section 9; `highlight-names`, `surface-names`, `painted-ranges`, `passing-marks`, `whole-paint`, `page-stylesheet`, `page-scheme`, `typing-fence`, `surface`, `send-button`, `locked-controls`, `highlight`; then the bridges and `index.js`; then the highlight run.
- Give the review to a stronger model, with `likeness.ts` (P17), `painted-ranges.ts` (H4, H5) and `passing-marks.ts` (H21) named as the places to read line by line.
- A screenshot of the probable mark after a reworded card goes with D1. Page marks have one set of colors, so one picture is enough.

**A Linux machine with Chromium is enough.** Nothing here needs a Mac. This comes from reading the specs, not from a run there. The unit suite and every spec in section 8 use Node, Chromium and Playwright's `ControlOrMeta`. None of them compares stored screenshots; `print.spec.js` compares pixels with its own page. On Linux `check:menubar` skips itself. Two checks stay with the orchestrator, as for every slice: Firefox and WebKit at the checkpoint, and `check:menubar`, which only does something on a Mac.

The builder's contract names these principles: Laziness Protocol, Subtract Before You Add, Minimize Reader Load, Migrate Callers Then Delete Legacy APIs, Redesign From First Principles, Type System Discipline, Test Behavior Not Implementation, Prove It Works; and `PERFORMANCE.md`, read in full.

## 12. Open questions

Each has a recommendation. The spec is written as if 2 and 4 were accepted, and as if 1 and 3 were not decided yet: the two files stay in `protection/`, and `replay.js` is not touched.

1. **Put `send-button.ts` and `locked-controls.ts` in `rail/`?** They are rail controls, and everything that uses them is in the rail or the comment box. The target layout says a slice may not move code into another folder, so the spec leaves them in `protection/`. Recommended: allow it, now. B1 and B2 already have files in `rail/`, and moving them later is a second edit for nothing.
2. **Start the clock of the two passing marks at the first frame (D2)?** Recommended: yes. It is what makes a loaded Mac show the mark at all.
3. **Fix the container check for guesses in `replay.js`, now or in B5?** `quoteFor` (2223) reads `ctx.items` only when it is a list, and `index.js` 1687 passes a function. So in the product the quote is always missing, and a guess that lands on a whole section is washed end to end, faintly. The unit tests pass a list and do not see it. The fix is one line, `itemsIn(ctx)`. It has a consequence to decide: such a guess would then have the word "probable" on the card and no mark on the page. Recommended: B5, which owns the file, with the card saying the guess is a whole section.
4. **Drop the "removed, with where" half of the point ladder (D10)?** It was designed and tested and never connected to a card. Recommended: drop it. If it is wanted, it is a feature with its own words on the card, and the old code stays in git.

## 13. Orchestrator decisions

These settle section 12, and win where an earlier section reads otherwise.

1. **`send-button.ts` and `locked-controls.ts` go in `rail/`**, with their tests under `test/unit/browser/review-layer/rail/`. They stay in `highlight`'s `modules` list, so `LAHE.highlight` keeps its 19 names. No module in `protection/` imports them. If lint refuses a bridge that lists modules from two folders, keep both in `protection/` and say so in `B4.md`; do not change the rule. Their folder notes go in `rail/`'s doc, and `parts/target_layout.md` names the new place.
2. **The two passing marks start at the first frame** (D2).
3. **The container check for guesses is B5's.** `replay.js` is not touched here. The orchestrator carries it on the progress page: such a guess gets no wash, and the card says the guess is a whole section.
4. **The "removed, with where" half goes** (D10). It stays in git.

Also carried to B5: a lost record is guessed again on every pass, even when the page has not changed.
