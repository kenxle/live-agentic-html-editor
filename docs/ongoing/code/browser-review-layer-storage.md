---
read-when: Changing a file in src/browser/review-layer/storage/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/storage/`: what the review layer keeps in the browser

This folder is everything the review layer keeps in the browser. `store.ts` puts it together; the page has one store. The old path, `src/browser/review-layer/storage/store.ts`, forwards here until the migration's finishing slice.


Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

**The two rules.**

1. *Written synchronously on every change, before any network call.* Not on a timer, not debounced, not on blur. The final keystroke is durable in its own task. What is debounced is the post to the helper, never the write to storage.
2. *Keyed by review id*, never by filename or page. A review spans pages, and keying by page would show a slice of the reviewer's own work. The style preview is the one exception: it is a choice about one page.

Browser storage is separate per origin, so `localhost` and `127.0.0.1` are two buckets whatever the keys say. The helper is what joins them.

**Loud and quiet.** What the reviewer wrote is loud: a refused write throws a `StorageRefused` naming `STORAGE_QUOTA`, and the surface shows a chip. What the reviewer merely chose (the rail's shape, Hold, the send key, which replies were seen) is quiet: a full or blocked storage costs the choice, never the rail. Each fails toward the safe side: Hold off, so nothing silently stops being delivered; a reply unseen; the rail open; the filter on All, because a filter nobody remembers picking that hides half the rail is worse than losing the pick. Reading a corrupt record is loud, because an empty list after a corrupt write is a session disappearing quietly. Chips are loud to write and quiet to read: the rail is being built when they are read.

**Stored keys.** Older bundles in long-open tabs read and write the same keys, so a key's name and shape are a shared format. Tests spell them out for that reason.

| Key | Holds |
| --- | --- |
| `lahe.item.v2:<review>:<id>` | one record |
| `lahe.index.v2:<review>` | `{ids, removed}` |
| `lahe.items.v1:<review>` | the old whole list: read, never written, never deleted |
| `lahe.outbox.v1:<review>` | events the helper has not accepted |
| `lahe.gen.v1:<key>` | the stamp of that key |
| `lahe.acked.v1:`, `lahe.refused.v1:` | what the helper confirmed and refused, by record |
| `lahe.chips.v1:`, `lahe.followups.v1:` | failure chips; unsent messages on answered cards |
| `lahe.undone.v1:<review>` | the newest 50 undone edits, until their answer comes |
| `lahe.ui.v1:`, `lahe.held.v1:`, `lahe.seenreplies.v1:`, `lahe.sendkey.v1` | the rail's shape; Hold; replies seen; the send key |
| `lahe.holder.v1:<review>` | which window holds the review, for the words of a refusal |
| `lahe.window.id.v1`, `lahe.session.v1:<review>` | in `sessionStorage`: this tab's id, and its helper secret |

## `stamps.ts`: a held copy, and a second tab

Parsing every record on every keystroke, and the whole outbox once a second, was the cost. So both are held in memory, and storage is shared by every tab on the origin, so a held copy goes stale when another tab writes. The `storage` event would answer that in a browser and nowhere else, and needs a listener with an unmount. A stamp beside each value costs one short read and works between any two stores over one storage.

The order is the whole rule. A writer moves the value first and the stamp last. A reader takes the stamp first and the value second. Then the worst a reader can hold is new bytes under an old stamp, which its next read throws away. Either order reversed can hold old bytes under a new stamp, and that pair would agree forever. A stamp that cannot be written is removed, which no copy held under a stamp matches. No second look at the stamp is needed, and a retry would repeat a whole parse exactly when the machine is busiest.

One gap is left: a tab on a bundle from before stamps writes without moving one. `OUTBOX_COALESCING.md` has it.

## `item-store.ts`: one key per record

A review was one key once, and each keystroke wrote the whole list, over 300 KB on the largest. Now a keystroke writes one record and a stamp.

The record goes first, then the index, then the stamp. A crash between the first two leaves a record the index does not list, never an index naming a record that is not there. A store looks for such records on its first read, when it takes the review (the window that crashed may have been the one holding it), and after its own write stopped half way.

The old whole list is merged in per record, higher revision first, then the later `updated_at`. Every tab shows the merge; only the window holding the review writes it down, so a read-only window writes nothing. That write is best effort because it happens inside a read. Taking the review reads everything again: an outgoing old-bundle page may have written the old list on its way out with no stamp. `removed` lists ids deleted here that the old list still carries, and forgets one as soon as the old list does.

Reads give one-level copies, because every caller replaces top-level fields or builds a new object. The repeated page-check sentence, which one bug wrote into notes once per cycle, is collapsed on the way in as well as out, so a card reads the same from memory and after a reload.

The reviewer deleting their own work is the only thing that removes a record. The helper's list may have been read before that delete reached it, so `adopt` never takes back a record removed since the page loaded.

`adopt` takes in the helper's records for a page this browser does not hold: after an address change, and for a second browser. Never a draft, never a record this browser holds, never one with an event still queued. They count as confirmed and are not posted back.

## `page-store.ts`: this page's records

Storage is kept by review, and a review can span pages. A second page once took all 78 cards of the first, looked for them here and listed them. So every part that acts on the page is handed a store that reads only this page's records. The others are filtered, never deleted: they are another page's open work. Which page this is is asked at each read, because an app moves.

Sync, the copy, the export and the end of the review get the whole store: they are about the review. A `Store` where a `PageStore` is wanted does not compile.

## `outbox.ts`: what the helper has not accepted

A queue in a variable is gone with the tab, and "sent when the helper is back" would then mean "unless you reloaded". Entries leave by event id, never by record and revision, since many events share those. `OUTBOX_COALESCING.md` says which events collapse and why the newer goes to the back.

The queue takes a copy of the event and its record, because the surface goes on editing the record it handed over.

## `delivery-marks.ts`

Beside the records, never on them, so a mark cannot leak into a snapshot, an export or `review.json`. "Confirmed" is the last revision the helper accepted. Sync asks whether there is one before it decides that deleting a record is news to the helper.

## `preferences.ts`

Hold has its own key because the rail's shape is written whole; sharing it would make each writer restate the other's fields. Off removes the key. The pill is a corner and two offsets because a point is off screen after a rotation or a resize. A width is not clamped here: the rail clamps to the window it is in, and the reviewer's own width comes back when the window grows. Only folded cards are listed, so the map does not grow with every card ever opened. Seen replies hold the reply's stamp, not a yes, so a second reply is new again.

## `undone-edits.ts`

An edit undone before the agent's answer arrived leaves no record, and the answer then says that its words are in the source. Without the undone edit nobody would ask for them back, and they returned with the next rebuild. It was once kept in memory, so a reload lost it. Only an edit that was sent at least once is kept. A full storage keeps it for this page and is not an error, since the undo itself has worked. Every accepted answer asks here, so the list is parsed again only when its text changed.

## `window-session.ts` and `window-claim.ts`: one window per review

The window id and the helper secret are in `sessionStorage`, which survives a navigation in the tab and is empty in a new tab: exactly the line between the same reviewer and a second window.

Two tabs in one browser profile are refused here, by a Web Lock held for as long as the page lives, which works with the helper down. Two profiles cannot see that lock; the helper's session refuses those. Two profiles with no helper are refused by nothing, and the status line says so. A browser without Web Locks is not refused: a check that did not run must not lock a reviewer out of their own review.

**A lock held under our own id is a question.** A reload starts the new page before the old one has let go, so the new page finds the lock taken by itself; refusing it would make a page reload into read-only. But a browser copies `sessionStorage` into a duplicated tab, so a second live tab carries the first one's id too, and letting it in would put two writers on one storage. So the id only decides to wait, and the lock answers: a page on its way out frees it, a live tab does not. The wait is five seconds because a busy machine can take more than one to finish unloading a page. Only the first claim can be a reload, so later ones never wait. A lock granted after the refusal is given back at once, since the page has already said it is read-only.

The holder record only names the other window in the refusal, so nothing about it may stop a claim. The name keeps the parent folder: two folders' `index.html` are the case a reviewer has to tell apart.

`navigator.locks` exists only on this machine's addresses and `https`.

## `merge.ts`: browser storage against the store, for one item

The rule, stated once because two people who each invent half of it produce a tool where an agent's stale "handled" retires a comment the reviewer just reworded: the browser wins on content for anything the server has not acknowledged; the store wins on lifecycle, per revision; except the reviewer's own close at that same revision. The per-revision half is the point. The case it protects: the reviewer marks a comment ready (rev 1); an agent replies handled naming rev 1; the server goes down; the reviewer rewords (rev 2, ready in the browser); the server returns and the page reloads. The merged item is rev 2, ready, with the new words.

A store revision ahead of the browser's wins outright: another window moved the item on, or this browser's copy is stale after a restore, and the browser has nothing newer to protect. At the same revision the lifecycle is the store's, because a reply naming that revision is what the store knows and the browser does not; but the reviewer's close is a lifecycle fact the browser knows first (its close event may still be in the outbox), and nothing at the same revision can undo a close, so it stands. Content fields are the reviewer's typing and the region it is tied to, everything only the browser can know; a choice press is content like a note. Optional content fields the browser copy lacks are absent from the result rather than present as undefined; each is deleted by name, so the compiler refuses the delete if the field ever becomes required.

Acknowledged means the server has confirmed the event carrying this revision. The store keeps that in a side table and hands the merge a predicate. The list merge keeps the browser's order, then anything only the store has, so the rail never reorders under a focused card. The reasons on the result say which half of the rule decided, so a failing test names it.
