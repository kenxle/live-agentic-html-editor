---
read-when: Changing a file in src/browser/review-layer/review/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/review/`: what a reviewer does with a whole review

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

The `reload/` folder under it, reloading a rebuilt page, is in [browser-review-layer-sync.md](browser-review-layer-sync.md).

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
