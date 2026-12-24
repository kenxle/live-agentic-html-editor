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

`main.ts` is the entry: it asks whether this copy may start, puts `LAHE.version` and `LAHE.layer` on the page, and starts when the document is ready. `boot.ts` holds the order of a start and nothing else. What each part is handed is in the files named `*-joins.ts`, one for each group: the load, access, sync, the rail, the tabs, replay and the host.

**`Parts` is an object of getters.** The parts need each other in a ring: a tab asks the sync client, which tells the tab. So a join is handed all of them and asks at the moment it needs one. Each getter reads a `const` of `boot.ts`, so a part that is asked for before it is made throws at once and by name. With the `var` of the old file it was `undefined`, and the mistake showed much later or never. Two are asked for early on purpose and answer null until then: the sync client in the Done tab and the name of a style.

One script tag is the whole contract. The copy pages use is the bundle in the host's own files, never one fetched from Lahe, so a stopped Lahe still means a working page. `script-config.ts` reads the tag. A page with no review id throws: a quiet nothing would be a reviewer typing into a rail that never comes. A page with no tag at all is silent, because a harness and a unit test load the file that way.

An address that is not loopback is not refused. A document opened from disk has a `file://` address and is a supported case, and the refusal broke it. What guards a review is on the other side: Lahe answers loopback only, checks the review's token on every request, and lists the origins a review takes.

Orders that matter here, with the test that fails when two are swapped:

- The frame rule before the review id: a frame without an id must be silent, not loud (`framed_boot.test.js`).
- The kept style before the reader's place, or the reader lands by the wrong layout. `putReaderBack` does both (`style_switcher_keep.spec.js`).
- Which page this is, then bind, then merge. A comment made between carries the page that was left (`multi_page_review.spec.js`).
- The rail's chords before the comment and edit keys, so that a chord finds the host back on the page before a box opens in it.
- The claim before an answer is marked as read: a window that is refused marks nothing (`start_and_stop.spec.js`).
- `sync.stop()` and then `loading.stop()` first in the teardown. A late answer or a piece of the load must not reach parts that are gone, and the first gives back the lock on the review.
- The load before the tabs, which ask it which records are in, and `loading.start()` after the moments it tells of have their listeners (`whenPlaced`, `whenIn`). Its pieces are tasks of their own, so each finds every part made.
- The rows of comments and edits, then Done: Done puts Reopen on the card of a handled edit, which has to be there (`edits_tab.spec.js`).
- After a move, the open rows, then Done ("coming back", below).
- The saved edits back on the page, then the keys for editing ("Loading in pieces", below).

**Late styles (`reader-place.ts`).** A preview that a reload kept is waited for, whatever time it takes, and the reader is put back when it has landed or failed. A limit of two seconds once put them back by the old layout. A reader who scrolled, pressed or typed in the meantime stays where they went, and the kept place is dropped.

**The rail after a reload (`reader-place.ts`).** Open or closed and its tab come back in the first task. The scroll and the focus wait until every card is in, because before that they would point at another card. A reader who pressed, typed or scrolled in the meantime stays where they are. A reload in the middle of a load keeps the place that is still owed.

**An old address (`old-address.ts`).** Only a page whose tag names other addresses, or whose own address is a stable one, asks Lahe for records made elsewhere. A window that lost the review shows what other pages hold and takes nothing in.

### Frames

A deck's speaker notes window shows the current slide by framing the same deck, with its script tags. Lahe started there a second time on the same review, and the two windows fought over the claim: panels, a read-only rail, a heartbeat going back and forth, in front of an audience. So a framed document starts nothing at all: no rail, no request, no listener, no write. It says nothing on the page, since the notes window is not Lahe's business; `LAHE.layer.skipped` holds the reason. `data-lahe-frames="allow"` on the tag starts it anyway.

### Who may write

Three facts decide (`access.ts`): this window holds the review, the reviewer is not presenting, and the page is placed: its saved edits are back. The comment keys need the first two, the edit keys all three. Every change of one goes through that one module, because the same question answered in four places gave four answers: a page that began hidden bound its keys and took them off again.

Losing the review unbinds; it never tears down. A teardown took the shared surface away, and the next gesture after getting the review back died in it. Keys go before the panel shows, so no key lands between. The panel says it and the chip does not: one fact, one place. Getting it back ends with the work that needs the keys and the lock: drafts of a dead page, the page check, and last the clash message.

Presenting is hidden, not off. Sync, the claim and the reload guard go on, so the talk does not cost the reviewer their window.

`reader-activity.ts` answers "is the reviewer in the middle of something". It listens on the document in the capture phase, which sees a press inside the closed root too. Only trusted events count, or Lahe's own events would hold its own reload off.

### Loading in pieces

A person opens a page with hundreds of comments many times a day, often on a computer that is busy with something else. Once the whole start was one task, and the page stood still while Lahe drew. `loading.ts` gives each step a task of its own, so a key, a click or a scroll comes in between:

| Stage | Work |
| --- | --- |
| the first task | the rail's frame, the note box, the numbers, the comment keys, the sync client |
| `page` | the reading of the page that every pass uses, begun on its own because it is the longest single step |
| `edits` | the first pass, over hand edits and decisions only |
| `places` | a pass over every record |
| `blocks` | the first reading of the page's blocks, for the next reload to compare with |
| `marks` | the marks of open comments, as many as fit |
| `open cards`, `done cards` | cards, the newest open one first |
| `in` | the scroll and the focus of a rail that a reload kept; then whatever waited for the load |

**Why the edits come first, and the keys after them.** A block that is opened before its saved edit is back is read as the page has it. The next key saved that over the reviewer's words, and they were in no record. So `whenPlaced` tells `access.ts` when the first pass has ended, also when it ended with an error: one record that cannot be placed must never leave a page without editing. With no edit to put back, the keys are there from the first task. The first pass runs in the load's own task and not at the next frame, because then the load itself knows that it has ended, whether or not the page is ever painted.

**No piece holds a list.** Each reads the book again. A page that moves on in the middle of a load is therefore loaded as the page it is now, and nothing of the page that was left comes in. A remount does over what the load has done so far (`marked`, `admitted`), and the load goes on from its stage. It does not start over: a page that remounts at every change would never have its cards.

**Naming a record lets it in.** An answer, a clash, a notice, a change that was just saved: each draws that record's card before it does anything else (`letIn`), or a line that is said once would be lost on a card that is not there. Answers the page already holds name nobody, because the first poll brings all of them. Several names are one drawing, and what a pass says about cards that are not in is said at its end (`cards-by-name.ts`): a hundred clashes once drew the rail a hundred times in one task.

**Only the drawing is narrowed.** The Active tab and the edit rows get lists without the records that are not in yet. A record the load does not know of stays in them: a comment that a full storage never took is in no list but the comments' own, and its card is the only place with its words. The Done tab gets the whole list and asks `isIn` as it draws: it writes its read marks from the list it is given, and a shorter one would make every old answer new again. `readItem`, the comments, the editor, Copy and Export see every record all the time.

**The numbers are the rail's.** The tabs and the pill count records from the first task on, not the cards that happen to be there (`expectCards`, in [browser-review-layer-rail.md](browser-review-layer-rail.md)).

**The size of a step follows the time the last one took,** between 5 and 80 cards. The clock decides how much a task does and never what is shown: a slow machine gets more and smaller pieces and the same cards. A piece draws the records it lets in and looks at no other card; when each one compared all the cards already there, a slow machine needed twenty seconds for 400. One refresh of all tabs at the end picks up what a failed piece left out.

A piece may take 12 ms. Where the browser itself needs longer than that between two pieces, to lay out and paint what came in, a piece may take as long as the browser does, up to 40 ms. Smaller pieces would not make the page answer sooner there, only the load longer.

**At most thirty records are drawn in the first task,** so a small review never fills in front of the reader.

**No timers.** A hidden tab gets one timer a second, and a load there would take a minute. `page-breath.ts` asks for the next task with a message channel.

**A piece that fails is said once, and the next one runs.** The settled page (`settled()`) waits for the load and for the settling window, whichever ends last.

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

A page can run the script twice: two tags, or a framework that runs body scripts at each visit. The second run once replaced every module under the first copy and then threw: replay stopped, and edits no longer came back. So `main.ts` asks `takeTurn` (`one-copy.ts`) first. A copy does nothing when one has booted (`window.__lahe`), or when one already ran in a document that is still loading, because a script at the end of the body boots only at `DOMContentLoaded`. A new document has neither mark, and a teardown removes `window.__lahe`. A page can set the name itself and keep Lahe from starting; it can do that in other ways too.

The guard can only be there if **a module that is merely loaded changes nothing outside itself**: by the time `main.ts` runs, every module it imports has run too. So no module listens, writes to storage, draws or puts a name on the page as it loads. The shared store is the one that nearly did: it is made on load and claims a window id, so it is made over a storage in memory. `build_layer_one_copy.test.js` runs the built file twice in one page and looks at everything the page has.

A copy whose start failed gives its turn back, so a later copy can try.

## `boot/`: going away, and a start that fails

**One list takes Lahe off a page** (`take-down.ts`). Each part is put on it as it is made, before it binds or draws anything, and the list is run from its end. A running copy goes away by it and so does a start that failed in the middle: nothing is left, no host, no listener, no timer, no key. The error goes to the console once and to whoever called `boot`. A failed start once left a rail that took words and saved them nowhere.

- One entry that throws does not keep the others from running. The first error is thrown at the end.
- A new part that binds, draws or sets a timer goes on the list on the line before it does so. A part that binds two things and is refused the second takes the first back itself, because its caller has nothing to stop yet.
- The test breaks the first, second, third browser call of a start and so on to the last, and looks at what is left each time (`start_and_stop.spec.js`). A part that is forgotten on the list fails there without a test of its own.
- After it, an answer that is on its way arms no timer (`page-leaving.ts`), and a style that is still loading puts no reader anywhere (`reader-place.ts`).
- What the reviewer typed is saved by the teardown, not dropped: an open box and an open edit write their words before they close.

## Reloading a rebuilt page

When the page reloads and what it keeps for the next load is in [browser-review-layer-sync.md](browser-review-layer-sync.md).

## The rail

Everything a caller may do with the panel beside the page is the `Rail` interface in `rail/rail-types.ts`; [browser-review-layer-rail.md](browser-review-layer-rail.md) has the why.
