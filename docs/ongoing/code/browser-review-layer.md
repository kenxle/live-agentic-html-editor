---
read-when: Changing a file in src/browser/review-layer/ (its top-level files), or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/`: what the layer's parts share

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `listeners.ts`: the listener registry

Pages that re-render (a Turbo morph, a framework repaint) run their setup again, and a handler bound without being unbound piles up for the life of the page. One dev layer did exactly that: after a hundred morphs, one gesture produced a hundred items. So every handler the review layer binds goes through this registry, which lets a remount clear what it is about to bind again, and `count()` makes the leak measurable: `living_in_the_page.spec.js` remounts a hundred times and checks the count is flat. A raw `addEventListener` in layer code is a bug a reviewer can find by searching.

Groups are spelled once, in `GROUP`. A group written as a literal in two files is a leak the count cannot see: the handlers pile up under a name the remount never clears. `inject` clears `document`, `navigation`, `comments` and `editing` on every remount. Three groups are bound once for the life of the page and a remount must never clear them:

- `interaction`: "has the reviewer touched anything lately", which the reload guard asks. A page that forgets the reviewer is reading reloads under them.
- `present`: the show and hide chord. While the review is hidden this is the only listener of ours the reviewer can reach; dropping it would leave no way back.
- `choices`: the choice-button press, judged at click time against the groups on the page now, so it has nothing to bind again.

`overlay` is the rail's own UI, `storage` the second-tab lock, `network` the online and offline events and the lifecycle stream.

Removing a listener from a detached node can throw. The registry swallows that: the entry is gone either way, and a remount should not fail over it.

There is one registry per page, `shared`, made when the module loads; the module's own `on` and `count` act on it. Tests make their own with `createRegistry`.

## `boot/`: starting

`src/layer/index.js` still holds the order and the wiring; the rules it calls are here. They reach it as `window.LAHE.bootRules`, one entry in the manifest.

One script tag is the whole contract. The copy pages use is the bundle in the host's own files, never one fetched from Lahe, so a stopped Lahe still means a working page. `script-config.ts` reads the tag. A page with no review id throws: a quiet nothing would be a reviewer typing into a rail that never comes. A page with no tag at all is silent, because a harness and a unit test load the file that way.

An address that is not loopback is not refused. A document opened from disk has a `file://` address and is a supported case, and the refusal broke it. What guards a review is on the other side: Lahe answers loopback only, checks the review's token on every request, and lists the origins a review takes.

Orders that matter here, with the test that fails when two are swapped:

- The frame rule before the review id: a frame without an id must be silent, not loud (`framed_boot.test.js`).
- The kept style before the reader's place, or the reader lands by the wrong layout. `putReaderBack` does both (`style_switcher_keep.spec.js`).
- Which page this is, then bind, then merge. A comment made between carries the page that was left (`multi_page_review.spec.js`).
- The rail's chords before the comment and edit keys, so that a chord finds the host back on the page before a box opens in it.
- The claim before an answer is marked as read: a window that is refused marks nothing (`start_and_stop.spec.js`).
- `sync.stop()` first in the teardown. A late answer must not reach parts that are gone, and it gives back the lock on the review.

**Late styles (`reader-place.ts`).** A preview that a reload kept is waited for, whatever time it takes, and the reader is put back when it has landed or failed. A limit of two seconds once put them back by the old layout. A reader who scrolled, pressed or typed in the meantime stays where they went, and the kept place is dropped.

**An old address (`old-address.ts`).** Only a page whose tag names other addresses, or whose own address is a stable one, asks Lahe for records made elsewhere. A window that lost the review shows what other pages hold and takes nothing in.

### Frames

A deck's speaker notes window shows the current slide by framing the same deck, with its script tags. Lahe started there a second time on the same review, and the two windows fought over the claim: panels, a read-only rail, a heartbeat going back and forth, in front of an audience. So a framed document starts nothing at all: no rail, no request, no listener, no write. It says nothing on the page, since the notes window is not Lahe's business; `LAHE.layer.skipped` holds the reason. `data-lahe-frames="allow"` on the tag starts it anyway.

### Who may write

Three facts decide (`access.ts`): the page is placed, this window holds the review, and the reviewer is not presenting. The comment and edit keys are bound exactly when all three hold. Every change of one goes through that one module, because the same question answered in four places gave four answers: a page that began hidden bound its keys and took them off again.

Losing the review unbinds; it never tears down. A teardown took the shared surface away, and the next gesture after getting the review back died in it. Keys go before the panel shows, so no key lands between. The panel says it and the chip does not: one fact, one place. Getting it back ends with the work that needs the keys and the lock: drafts of a dead page, the page check, and last the clash message.

Presenting is hidden, not off. Sync, the claim and the reload guard go on, so the talk does not cost the reviewer their window.

`reader-activity.ts` answers "is the reviewer in the middle of something". It listens on the document in the capture phase, which sees a press inside the closed root too. Only trusted events count, or Lahe's own events would hold its own reload off.

### The host

The host is the same element for the life of the page, never a new one: every part of Lahe keeps something inside its closed root, the reviewer's open box among them. `surface-keeper.ts` puts it back.

**What a removal costs.** An element taken out of a page loses its focus, its caret and its scroll position, and by the time Lahe hears of it they are gone. So they are noted beforehand, at each scroll, focus and key. The rail draws in a closed root of its own whose scroll events never reach the outer one, so both roots are listened to. A page that has taken the focus itself keeps it.

**A page that fights.** One page removed every element it did not know, at each change; Lahe put its host back at each change; the tab froze. Five times in a row are at once. Then Lahe waits 250 ms, 1 s, 4 s and at most 15 s between tries, and starts no remount while it waits. Only a removal within 100 ms of the last return makes the wait grow: a page that redraws every few seconds is not a fight and must not lose its rail. A chord that needs the rail brings it back at once, whatever the wait.

`inject.ts` asks whether *this* host is on the page, never whether an element has its id. A page with an element of that id stopped Lahe otherwise.

## `boot/`: coming back

The host that everything is drawn into is not in the server's page, so a rebuilt body, a morph or a client-side navigation can take it away. `inject.ts` comes back after a framework's morph event, a Turbo load, `popstate`, a restore from the browser's page cache, a client-side move, and a page change that left no host. A restore from that cache runs no script, so `pageshow` with `persisted` is its only sign; a fresh load fires `pageshow` too and is ignored.

A remount runs in one task, in this order: clear the `document`, `navigation`, `comments` and `editing` listeners, put the host back if it is gone, bind again, merge the store, ask for a replay pass. The merge reads the records once and names a card only if its record changed: naming every card cost 1,821 storage reads at 400 records. After a move to another page it takes off every card and mark of the page that was left, Done and edits too. An open box stays, and saves its words for the page it was made on. Coming back draws the open rows first, as a start does, or an agent's question stands above the words it asks about. Clearing first is the point. Binding before clearing is the leak: one tool re-bound its handlers on every morph, and after a hundred morphs one gesture made a hundred items. It is synchronous because anything put off to a frame runs after the reviewer's next gesture. The observer and replay are given the document, never the body of the start: a page that swaps its whole body once left both watching a dead element, and edits did not come back. The observer asks only whether the host is there: a page that redraws on a timer would otherwise remount several times a second.

The history functions are hooked once, at `start`, because a hook added again at each remount would be the same leak. A history call that names the same page (`pageKeyFor`, so a query or fragment is not another page) does nothing: many pages call `replaceState` while scrolling, and each call was a remount and a pass of about 70 ms. Changes to the page itself are the observer's and replay's. `teardown` puts a history function back only while it is still Lahe's; a hook the page added later stays, and Lahe's underneath then only passes the call on.

`install` takes the few members of the document and window it uses, so a test can hand it fakes.

### One copy of the script

A page can run the script twice: two tags, or a framework that runs body scripts at each visit. The second run once replaced every module on `window.LAHE` under the first copy and then threw: replay stopped, and edits no longer came back. So `scripts/build-layer.js` wraps the whole file in a guard. It does nothing when a copy has booted (`window.__lahe`), or when one already ran in a document that is still loading, because a script at the end of the body boots only at `DOMContentLoaded`. It is in the file and not in a module, because by the time a module runs, the others have registered. A new document has neither mark, and `teardown` removes `window.__lahe`. A page can set the name itself and keep Lahe from starting; it can do that in other ways too.

## Reloading a rebuilt page

When the page reloads and what it keeps for the next load is in [browser-review-layer-sync.md](browser-review-layer-sync.md).

## The rail

Everything a caller may do with the panel beside the page is the `Rail` interface in `rail/rail-types.ts`; [browser-review-layer-rail.md](browser-review-layer-rail.md) has the why.
