---
read-when: Changing a file in src/browser/review-layer/review/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/review/`: what a reviewer does with a whole review

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `choices.ts`: choice buttons on a document page

A choice group is a house component an agent writes as plain HTML:

```html
<div class="choice" data-choice="lesson-css-counter">
  <p class="choice-q">Promote this lesson?</p>
  <button type="button" value="promote" data-recommended>Promote</button>
  <button type="button" value="discard">Discard</button>
</div>
```

Groups arm only on a document page, one whose script tag carries `data-lahe-document`, which the helper writes only onto pages it serves itself. On any other page (a `lahe add` dev server) this module touches nothing, claims no click and raises no chip: browse is the page untouched.

A refused group gets `data-lahe-inert`, so the stylesheet draws it as plain content, and one chip names every refused group and why. Buttons must be the group's own children because the stylesheet draws `.choice > button` only: a Markdown block with a blank line inside wraps each button in a `<p>`, which would arm and then never show its decision.

A press is decided by the gesture table (`PRESS_CHOICE`). It mints the record in draft and marks it ready in the same tick, with no immediate flush: the sync client holds a choice item's events until the page has been quiet for a few seconds, so presses close together travel together.

Leaving an open edit commits it when the pointer goes down, so by the click that follows no edit is open and the gate would read browse. The window's capture phase runs before every document listener, so the gate is read on pointer-down and the click on the same button within two seconds uses it.

A click the layer already took is not a press. The pick handler listens on the same target in the same phase, closes pick mode and calls `preventDefault`, so by the time this runs the gate would read "not picking"; the event's own mark is the honest answer.

A group the page replaced since the last arming (a morph) is judged again at click time.

[CHOICE_BUTTONS.md](../CHOICE_BUTTONS.md) is how the feature works end to end.

## `export.ts`: Copy and Export

There is always a way to take the work elsewhere, with nothing running, and no false success: a copy that did not reach the clipboard says so on a chip. Both controls stay visible at all times, because when something is wrong is exactly when the reviewer cannot tell.

What comes out is human-readable text, not `review.json`: what a person pastes into a chat or hands to a colleague. Every byte comes from `renderText` in `src/domain/review-text.ts`, so the same records read the same way from the helper and from the browser. Never format a record here. Copy and Export are one review rendered twice and must be the same bytes; the page title once reached only one of them.

Two scopes. Full: the helper is reachable, so the whole review is in play. Slice: nothing is running, so the text is what this browser holds, and its first line says so. Browser storage is partitioned by origin, so with no helper there is no way to see a page served from another origin; an export that quietly left that out would tell the reviewer they have everything when they do not. The label is the only difference between the two texts.

Reachability is decided live at the click, never remembered: a cached "stored" from thirty seconds ago is exactly the reading that would label a dead helper's export as the whole review. The sync client's CSP refusal is read first, because a fetch would only repeat it noisily. Then `review.read` is asked: 200 (and 501, which an old helper answered before the projection route existed) means reachable; 401, 403 and 404 mean the helper is up but this page cannot see this review, which is not the whole review; no answer means a slice. The request has a deadline, because a suspended helper accepts the socket and never answers while the reviewer waits on the click.

The wait for the helper is 4 seconds, shorter than the sync client's, because a person is standing on the click. It is long enough for a busy helper to answer with the whole review, and under the five seconds a browser goes on treating the click as leave to write to the clipboard: past that, Copy fails outright. What comes out without the helper says it is this page's slice, in its first line and its file name.

The helper answers `review.read` with the projection, not records, so today the full scope renders this browser's records. A body that does carry records is folded in, the browser winning a record's content unless the helper holds a later revision.

The file name carries the scope as well as the text, because a file gets forwarded without its first line being read. The page title leads, slugged and cut to forty characters: the id is exact and meaningless, the title is what a person tells three downloads apart by, and the id after it keeps the name exact.

The download link is added to the document, not the rail's shadow root, because a download click has to come from a connected node. The object URL is revoked a tick later: revoking it in the same task cancels the download in some browsers.

The module registers as both `exporter` and `export`, one object. `index` builds the page's exporter at boot and configures it here; the hand-edit list export (`tab_edits`) reaches it through `export.exportRecords`, with the slice scope, since a list of hand edits is never the whole review.

## `replay.ts` and the files beside it: putting the reviewer's words back

A redraw throws away everything on the page, so each waiting record is found and compared again. It writes in two of four cases: the page is back at the before, or shows an earlier version. In the fourth, both have changed, and it writes nothing: the reviewer picks. [replay_branches.md](../../diagrams/replay_branches.md) draws it.

The parts, in the order a pass uses them: `pass-schedule.ts`, `mutation-gate.ts`, `settling.ts` and `page-clock.ts` say when; `replay.ts` runs the pass over what `replay-context.ts` hands it; `apply-record.ts` takes one record, with `record-place.ts`, `bindings.ts`, `lost-state.ts` and `probable-place.ts` for where it is, `record-compare.ts`, `split-pieces.ts` and `split-region.ts` for what the page says, and `page-write.ts` for the write. `comparison-memory.ts` and `record-memory.ts` keep what the last pass worked out. An edit that added blocks goes through `apply-run.ts`, `place-run.ts`, `run-view.ts`, `run-conflict.ts`, `leaf-index.ts` and `swappable-block.ts`. `conflicts.ts`, `conflict-card.ts`, `conflict-answer.ts` and `card-marks.ts` are what the reviewer sees and presses. `choice-paint.ts` draws decisions, `page-changes.ts` says whether the page moved, and `page-check.ts` asks for a lost id. Ten of them register as `LAHE.replay`; the old path `src/layer/replay.js` forwards.

### What is written, and when not

**Already applied is asked first**, and a split before the before. An edit written twice is the worst thing this code can do; it did, when agents wrote each paragraph as its own block and replay added them all again above. For the same reason only the first piece is written when the block below already holds the second.

**A split is read past curled quotes and long dashes, a single block is not.** A Markdown rebuild changes typography. But a reviewer who fixed one paragraph's punctuation wants it back, and an edit that is only typography is never read past it.

**The words are compared, then the emphasis.** An agent that carried the words and dropped the bold left a page that read as applied, and the bold was gone for good. Bold the page adds by itself is its own business.

**A record's markup is used only while it says the record's words.** Otherwise an older wording would go back onto the page. Text is written with its line breaks, never flattened.

**Every write goes through `page-write.ts`,** inside the write epoch, and is safe to repeat: a pass that stopped half way is finished by the next one.

**A certain place and a probable one are two types.** The agent must never get an edit on a guess, and a write takes only the first. The anchor of a run that was only guessed stays a guess on later passes too, until the engine finds it or the reviewer answers. A whole section is never that guess: Keep mine writes the reviewer's paragraph over the place the card asks about.

**A refused record is not replayed.** The page then shows the file. Lines the agent had good reason to refuse once stayed on the page for days.

### Finding a record

A record is looked for by every text it is known by, newest first, because the words its reference was made from are gone as soon as its own edit lands.

**The bound element before lost.** Its words changed but the element is the one the record was on. An element pick (a chart, an image) has no words at all, so its binding is kept even while the element is out of the document: a closed tab puts it back. A record found by its words lets a detached element go, because one such element holds a whole dead page in memory.

**Is this record gone** is asked of the review (`hasItem`), never of the pass's list, which can be a moment behind: a comment just made was called lost that way.

**A comment is found by its id though its words changed; an edit is not.** A comment writes nothing, so the id is enough. An id on a container far larger than the comment's quote is not enough: the highlighter would refuse to paint it, and a card with neither a mark nor a notice says nothing.

**`isProtected`, never `touches`.** The second is true for everything around the open edit, which is most of the page.

**What replay keeps between passes** (`record-memory.ts`). An answer is kept with everything it was made from, and used again only while each part is the same. A place: the record and whatever a place depends on. A comparison: the record, the element's text and its markup. A split, which looks at the blocks below: the whole page. An edit with new blocks: the whole page, every record, and no open edit, because it reads leaves far from its anchor and other records can own its blocks. A record is compared as written out, since a field changed in place would pass any cheaper check. What a record tells the rail is never kept: it runs each time, asks the card first, and writes a difference only. An answer no pass used is dropped, or it would hold elements of an old page.

**Decision marks** are painted again only when the page or the decisions changed. With no decision, the page is searched for old marks only after something brought one.

### Lost, and the best guess

**Lost is not said while the page draws.** A diagram replaces its text a moment after the load. The window starts at the end of the first pass, because on a loaded machine the page was not even read once in the first two seconds. A page still changing extends it, to a limit: a chart that never stops must not hide a real loss. A remount starts the two seconds again and keeps the limit of the first pass, so a page that remounts all the time reaches it too. When the window ends, the owed check runs, and then `onSettled`: the boot's second repaint, the page check and the marks on changed blocks.

**Guesses come after every record.** A guess never writes, and a write changes what the page says. A guess is made again only when the page changed (`page-changes.ts`), because each one looks at every element. Only what a guess uses counts: text, elements, `class`, `id`, the author's region and `data-lahe`. If its mark is gone while the page did not change, the mark is painted again without asking.

**A guess on a whole section is not painted.** A wash over everything points at nothing. The card says it is somewhere in the section, and a click still goes there.

### Conflicts

**Accept, save, then write.** Keep mine once wrote first. The page stopped in between, and the same question came back at every load. The accepted text is why the next redraw is a plain re-apply. If one paragraph has no place, the conflict stays and the card says so.

**A displaced conflict stays.** The page tried to change the block while the reviewer was in it, and protection put it back. Every later pass finds the reviewer's words, so only this memory knows. The blocks after it are read from the live page, because a rebuild that split the paragraph put the rest there.

**Both versions in full, and two buttons of equal weight.** It is the reviewer's decision. The node is the same one for as long as the conflict stands, so focus stays; a card that holds the focus keeps the emptied node until the next pass after the reviewer leaves. Each node carries its own stylesheet: one shared sheet left with the first card that was answered, and the other cards lost their looks.

**The rail hears only what changed.** Each badge and notice repaints its card.

### An edit that added blocks

**A run's anchor and its blocks are judged apart.** A changed paragraph above must not hold back three new ones below. An anchor the reviewer never changed only says where the blocks go, so it is not compared. If a block's words are further down the page, the agent put them there; a second copy is worse than a wrong place. Blocks of under five words are not looked for: "Summary" is on many pages.

A leaf that holds a new block's words and words nobody typed is a conflict, looked for before anything is written. A tag Lahe swapped back stays noted while that element is on the page, because the page is right only thanks to the swap.

`leaf-index.ts` lists the page's leaves once in a pass, when first asked, and believes an entry only while it is on the page and still says those words.

### When a pass runs

**A frame, raced with a timer.** A page nobody paints gets no frames, and there a committed edit never came back.

**The rest after a pass.** Replay on a page that never stops changing would leave no time to type. Only page-change passes rest. A pass the reviewer or a reply asked for runs at once and takes the waiting one with it.

**A drawing waits for quiet**, and so does typing in the open edit: neither can move another record. The change that adds or removes the drawing does not wait.

**One failed record.** A full browser store throws on the first save. The other edits still belong on the page, and the error still reaches the console, once for each message.

### Decisions, and the page check

A press is found by its group's name alone. No fallback may bind it to another group.

After the agent answers, the page is the file. The check asks for one thing, a lost `data-lahe-id`, once per answer and never twice in a minute: it and an agent once answered each other thirteen times in thirty-six minutes. Only the helper knows whether the source can hold an id, so no answer means no.

## `comment-session.ts`, `comment-records.ts`: the words

A key is saved in its own task, before anything is drawn. The session keeps the newest words itself. It once read them back from storage at Send, so words a full storage had refused were thrown away, and a page that had moved on in the browser sent nothing. The other fields still come from storage each time, so an answer folded in while the reviewer types is kept. When storage holds no such record for this page (after a client-side move), the session's own last copy is used.

**Revisions.** The agent's answer names a revision, and an answer to an older one is refused. Counting every key made each answer stale the moment the reviewer touched the box: one sentence went from 1 to 29. So keys are content, and one rewording is one revision, moved when the session ends with other words than it started with. A draft left by a reload may be a sent comment caught in the middle of a rewording, and nothing on the record says so. So a draft is sent at a new revision, because at the old one no agent is woken (the wake feed writes one line per item and revision). The exception is a draft whose revision this page made and never sent: a new comment is first sent at 1, and a rewording that was left and then sent from its card is still one revision (`revisionUnsent`).

**Taking it back.** The first changed key makes a sent comment a draft: nobody should act on words being rewritten. Typing them back puts it back. Leaving a comment that was sent, with new words, sends them; with no change it writes nothing; cleared, it stays a draft, because sending a blank comment asks the agent for nothing.

**`comment-records.ts` is the only place that calls `store.write` and `store.remove`.** A refused save tells nobody: if it did, the helper would confirm words this browser does not hold, and on the next load `merge.js`'s SAME_REV_ACKED rule would keep the older ones. The refused note, state, slide and time are kept by id, laid over the stored record, and tried again by the next key, Send, close, or any other save that lands. A refused Send or rewording keeps the words but never the send itself or the bumped revision, so a retry cannot deliver one revision with two wordings. A refused "Add another message" keeps nothing: its words are still in the field. Only a quota failure is swallowed; any other error is thrown. Each listener is guarded on its own, so one that cannot write does not silence the rest.

A comment's creation node is given to the first event told and then let go: a kept node holds a page the reviewer has already left alive. It matters because an element pick (a chart, an image) has no text for the anchor to find again, and boot hands the node to replay as the first binding.

`outstanding()` reverses the list before a stable sort, so of two records with the same time the later one comes first.

**Delete takes the box down first, saving nothing.** Closing saves, and a deleted draft came back that way.

## `selection-region.ts`: what a selection is about

A triple click ends at the start of the next block, so the element around both ends was the whole page, and any change on it washed all of it. Ends that select nothing visible do not count. A selection over several blocks is tied to its first, because their parent is often the page. A reviewer who selects nearly all of something (0.9 of its visible characters) means that thing: "if *I* highlighted the entire page, then that's the highlight." Both sides of that share skip what the anchor engine skips; a count that read `<script>` on one side made a selection look bigger. The counting walks the selection's own text first, then the rest of the element only until a tenth of it is passed, and never climbs from a text node to ask whether it is skipped. The old climbing read 78,000 of the 98,618 attributes a three-section comment cost.

## `comment-target.ts`: the words and the place

The page's facts (mint, label, heading, subject) are read inside one `withPageReading`: reading them apart read the page twice. A mint that failed is stamped lost, or `review.json` calls an item healthy while its anchor points at nothing. A click inside an `<svg>` lands on a path, so a pick takes the outermost drawing, which is what the anchor engine can find again. A picked element's `context.subject` says what it is; a selection has none.

## `slide-context.ts`: which slide a page note is about

Only when exactly one slide of one deck is present. The note records it at its first visible character, not when the box opens.

## `repaint-range.ts`, `quote-text.ts`: finding may be loose, painting may not

A record may be found in an element that only contains its words, because an agent wraps paragraphs. While a page is still drawing, that element can hold the whole document, and once every comment painted all of it. A missing wash comes a moment later; a wash over everything is a map that says nothing. So: a region with no words paints its element; else the reviewer's quote when it is there exactly once (or running on past the element, found from the nearest ancestor that has it once and starting inside the element); else the element, when its text is at most twice the saved text; else nothing. Twice is the limit because an agent's addition is a sentence, and a container is twenty times the passage.

Both sides of every comparison collapse white space and drop invisible characters, and never run an NFC pass: it can change a string's length, and every character has to keep pointing at a place in the document.

The ancestors are read only when the element's last words begin the quote. Without that check, 300 rewritten comments read the page 300 times and froze it for eleven seconds. An element's text is read once per page reading, for all records together.
