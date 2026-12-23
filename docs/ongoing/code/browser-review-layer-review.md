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

## `comment-session.ts`, `comment-records.ts`: the words

A key is saved in its own task, before anything is drawn. The session keeps the newest words itself. It once read them back from storage at Send, so words a full storage had refused were thrown away, and a page that had moved on in the browser sent nothing. The other fields still come from storage each time, so an answer folded in while the reviewer types is kept. When storage holds no such record for this page (after a client-side move), the session's own last copy is used.

**Revisions.** The agent's answer names a revision, and an answer to an older one is refused. Counting every key made each answer stale the moment the reviewer touched the box: one sentence went from 1 to 29. So keys are content, and one rewording is one revision, moved when the session ends with other words than it started with. A draft left by a reload may be a sent comment caught in the middle of a rewording, and nothing on the record says so. Only a draft this page made and never sent is first sent at 1; any other draft is sent at a new revision, because at the old one no agent is woken (the wake feed writes one line per item and revision).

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

## `comments.ts`: the pieces together

The one object boot and the rail talk to. It holds the open boxes by record id, and an id that has a box always gets the same node back: a box that is made again while it is typed in is the largest way the tool this one replaced undid a reviewer's work. Four rules hold across these modules: the box is never re-created while it holds focus; nothing Lahe adds ever reaches a record (every node is marked as Lahe's and lives in its closed surface); every keystroke is durable in its own task; nothing is written to the reviewed page, so the pick outline and the pill are drawn over it.

Gestures are decided by the one table in `domain/gestures.ts`, so the rail's hint lines and these keys cannot drift apart.

`unbind` makes the card notes read-only, because a window that lost the review must not offer a caret into it. `bind` never does that on the way: it only releases its own listeners and binds again. A browser throws the caret out of a node that stops being editable, and on a reveal deck the rest of the sentence once drove the slides. `bind` also reads the selection again, because a remount keeps the selection and no `selectionchange` will follow it.

`busyBoxes()` is what holds off Lahe's own reload: boxes with focus or words, and records whose words a full storage refused. An open box alone does not count. The page note box is on screen all session, and counting it held the auto reload off on every page (2026-08-18: 90 reload checks, 0 reloads, nobody typing).

## `comment-box.ts`, `box-nodes.ts` and the `box-*` files

A box is never made again while it is open. Its size is measured on a hidden copy at the starting width; measured on the field itself, the box changed the width that decided its size, and shook at each key. Typing forward never makes it smaller; deleting text and leaving the box do, and giving a width step back needs a whole line below the height that won it. The copy takes the field's computed style once, when the box first has one.

It opens beside the passage's block, because under the passage it hid the text the reviewer was writing about; a short selection ends in the middle of the column, so the column's edge is measured, not the selection's. It stays where it is when the page scrolls or redraws, and a box the reviewer dragged is never moved for them.

A press on Send, Delete or the grip is stopped from taking focus. A card note ends its session when focus leaves, so without that the session was over before the click arrived. The box's stylesheet is put in the surface once, and copied into the rail's own root when a box stands there, because a shadow root's styles stop at its boundary. The passage lookup for the rail's width asks for the host by id, so asking a geometry question never creates the host.

A card's note runs the same session as a box. The send key sends and leaves the caret in the note. Escape commits and never discards: a comment that was on the agent's desk goes back to it with its new words, and a draft stays a draft. A session that closes with words a full storage refused stays open; `takeDown` closes it anyway, and the records keep the words.

## `card-notes.ts`, `note-text.ts`

The words on the card are the field: one node, read and typed in. It is `contenteditable` and not a text area, so nothing is swapped under a caret and no height has to be computed twice. `plaintext-only` where the engine has it, so a paste cannot put markup into the reviewer's sentence. Its text is read node by node: `textContent` runs two typed lines together, and `innerText` is the rendered text, which a collapsed rail does not have.

A note is forgotten before its session is ended. Ending it saves, a save repaints the tab, and the repaint drops the same row: with a key a full storage had refused and since taken, detaching it again recursed until the stack overflowed. For the same reason a note session stops listening before `takeDown` saves: the repaint removes the focused row, and its `focusout` would end the session a second time.

A note whose record has an answer is read-only and stays so through a remount. It once turned editable again on every `bind`, while focus on it still started no session, so words typed there were saved nowhere.

Focus on the note of a record whose box is open closes that box and starts the note's session. It once got the open box back, so nothing listened to what was typed in the note.

## `pill-offer.ts`, `selection-pill.ts`, `page-gestures.ts`

During a drag the pill stood in the hand's way, the selection flipped, and the passage could not be selected. So the pill waits for the release, is not selectable, and stands at the end of the selection the hand is not on: above the last line after a downward drag, at the first line after an upward one. Only a release ends a drag. A remount or a lost window focus once counted as one and brought the pill up under the hand. A release outside the window is seen at the next pointer move with no button down.

While a button is held the selected text is not built at all: only the timer asks what is selected.

The press on the pill's buttons is the one event Lahe takes while browsing, because it would clear the selection both buttons need. Edit presses the real edit chord on the document, so there is one way into edit state. The keycaps are the platform's: Command on a Mac, Ctrl elsewhere.

A scroll and Escape hide the pill; Escape still reaches the page.

## `element-pick.ts`

The outline is a rectangle in Lahe's own surface. The page's element is never marked. The click that picks is the one click Lahe takes from the page, entered by a keystroke a moment earlier. An outlined element the page has since replaced is not used; the element clicked is.
