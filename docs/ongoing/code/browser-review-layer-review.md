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
