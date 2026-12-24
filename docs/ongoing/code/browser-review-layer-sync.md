---
read-when: Changing a file in src/browser/review-layer/review/reload/ or review/sync/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/review/`: how the page talks to the server

Source files carry no comments except their `read-when` header. The why, the traps and the history live here. `reload/` reloads a rebuilt page. `sync/` does the rest, and `sync.ts` puts it together. No module reaches for another's state; each is handed functions.

## What the page promises

Nothing typed waits for the network, and nothing typed is lost to it. Browser storage has every key first. A post that fails is tried for ever.

Late is not gone. The owner's machine runs at a load of 50 to 90, and Lahe answers late there. So a late answer is used, a missing one is not a "no", and nothing is said for ten seconds. Each rule here that looks slow was once quick, and told a reviewer something false.

## `requests.ts`

The page's address and Lahe's differ, so the browser asks before each request and hides a refusal from the page: a wrong token, a wrong address and a dead server all read "Failed to fetch". Health is the one request that needs no asking first. It carries no token, since whatever answers at that port has proved nothing. A redirect is an error: browsers send our header on to the new address. The limit doubles because a server that needs 31 seconds would otherwise be asked for ever and never heard.

The reason a request failed is shown behind a chip's Details, and some browsers put a bad header's value in the message, so the token is taken out of it.

A server may repeat a request in its error, so the token is taken out of every error body before anyone reads it: the words of an error end up behind Details, and a chip is kept in browser storage.

## `item-events.ts`

After a reload the page has seen nothing, so "first seen" would call an old item new, and a lost stamp once posted as ready woke an agent for a field nobody typed. That is what `existing` is for. A read mark has no `rev`, because an accepted event with one marks the item confirmed.

A delete or a close follows only an item the helper has heard of or will. Memory is empty after a reload, so browser storage answers too: a confirmed rev, or an event still queued.

## `refusals.ts`

The ids make every repeat harmless. An event that the server names as refused will be refused again, so it leaves the queue and the card says so. The words are in the record. A refusal found in storage is read once; one that is not there is asked for again, because another window may write it.

An answer that names none of the events sent stored none of them (`namesAny`), whatever its status. It is treated as an error, with the pause before the next try. Taken as a success it was posted again hundreds of times a second while the page said that the work was stored. For the same reason only the code `PROTO_REVIEW_RETIRED` on a post retires the page: nothing takes that back until a reload, so another program's 410 must not do it.

## `claim-answer.ts`, `connection-words.ts`

Only a body that says refused is a refusal. A server that is down, or turns the token away, is not another window, and locking a window out on a check that never ran loses work. The words behind a chip are a message the reviewer hands to an agent as it stands, so they name the page, the review and the fix, and never the token.

A beat under a second or over a day is not one a server means, and a timer given one runs without pause.

## `post-plan.ts`

A ready event must not overtake its own draft, so an item waits whole or goes whole. The floor is a deadline and not a delay from the last key, or typing would put a post off for ever. The limit on a post is far under the server's, because a body over it is cut off with no answer that a page can read. A post that failed gives its drafts their old place in time back, unless the item was taken off ready meanwhile: that change waits for nothing.

## `poster.ts`

One post is out at a time, except from a page that is leaving. A flush asked for meanwhile is remembered. The first accepted post also ends a retry that is still armed: left alone, it made leaving a box say "retrying" to a server that was fine. A full storage while an answer is written down keeps the events queued, so they go again with the pause of a failure and not at once.

`untakenSince` is when the first post was sent that nobody has taken, and says whether posting is stuck. `dueSince` is when the oldest work was due, and says how long "Stored" may stand. On a slow server that takes batch after batch the first is young and the second is old, and both are true.

Draining goes on while any event that was queued at its last look has left. Counting the queue is not enough: a person who types while the review ends keeps the count up.

## `connection-judge.ts`, `connection.ts`

One cause at a time, and only from something the server said or a silence that lasted. A chip once said "not registered" from a failed request beside a healthy health check. A stall looks the same. A timer that fires late means that the page slept, not that Lahe did.

A post in trouble is judged apart from a silence, because polls that are answered end every silence and say nothing about the words. Posts that are cut off while polls are answered are not "turned away", since the page's address and token are fine: the work was not stored, and that is what is said.

A page at a stable address cannot read that its review was retired: the origin check refuses it first. Health says it in `review_retired`. An older server sends no such field and nothing changes.

## `storage-status.ts`

One line, about storage only. It once claimed an agent was reading, from a reply hours old. It stands still while a post is out, so it does not flicker; ten seconds is as long as that is honest.

## `reply-poll.ts`, `held-records.ts`

`seq` is a place in the log and not a time. Only a poll moves it. A post's answer names a later place, and starting from there skipped the replies in between. It moves after the answers were handled, so a listener that throws has them again at the next poll. One bad answer must not keep back the ones behind it, so after a throw each is handed over by itself, and after three tries the page moves on.

The first poll goes a second after the start whatever the page's focus. Sent at once it raced the browser's policy event, which comes after the blocked request has failed.

A read of the records resolves only with a good answer. An empty list in place of a failure read as "Lahe holds nothing".

## `window-hold.ts`

Two tabs of one profile meet at the browser's lock. Two profiles meet at the server. Two profiles with no server meet nowhere, and the rail says so. A goodbye, a restart and a slow grant can each make the server refuse a page that is alone, so a refusal has to repeat. Only a person's "Review here" counts at once. Closing the open boxes of someone who is typing is the worst thing this file can do.

A page whose grant was lost asks with the tag it was granted under. The tag is in memory because a duplicated tab copies everything else, the secret too. That is also why the kept secret is read only once the browser's lock is held, for a goodbye as well as for a claim: a duplicated tab that is closed at once must not give away the review of the first.

After an unanswered beat the next one goes when any request is accepted, once. Without that limit a server that answers polls and not claims was asked every second.

A beat can still be out when a takeover is granted. Its answer belongs to the time before, so it decides nothing, but it must still set the next beat, or the server hears nothing more and gives the review away.

## `page-leaving.ts`

`beforeunload` is a question and `pagehide` is the answer. A click on a mail link or a download asks and never leaves. The review was once given back on the question. No clock says that a page stayed, because the next page may be slow to come: a key, a press or a pointer move does. A post sent before the page goes uses `fetch` with keepalive, since `sendBeacon` cannot carry the headers. The browser gives all of them together 64 KB, and refuses the one that goes over, so the words leave room for the goodbye. The beat stops before the goodbye: a beat that lands after it takes the review back for a page that is gone.

## `attention.ts`

Each open tab once asked every second, for ever. Only one tab has the focus. Beside a terminal, a page is seen and not used, so it asks every 30 seconds. A pointer move counts as a return because a click into a frame gives the page no focus event.

## `page-reloader.ts`, `page-version.ts`

A static page never refreshes itself, so the poll brings the file's time. The first time heard used to be believed as "what I show". A build that finished before the first poll was then never seen. The page's own request is the honest line: on a page with no `lahe-drawn-from` tag, a first time later than that request means the page is behind. The moment of the request is the time now less `performance.now()`. `performance.timeOrigin` would name it directly, but a browser may work that out from a clock that stands still while the computer sleeps, and then every file written since the browser started looks new.

A reload for a first time must never become a loop. A tab does not reload twice for one version, so a clock that runs ahead costs one reload. A file that is written again each time it is asked for has a new time at every load, so after three such reloads in a row the first time is believed. The note is written before the reload is promised: a tab that cannot remember does not reload for a first time at all. A page that names its version and comes back with the same one starts from the first time heard instead.

A build writes its file several times, so 1.5 seconds are one change. A reload is never made in the middle of work: a busy reviewer, or a busy check that throws, puts it off to a later poll. It asks twice: before the rail says that the page reloads, and again a quarter of a second later, right before it leaves. Without the second question the words of a reader who began to type in that quarter second were cut off. A reload that was announced and put off has the rail say its usual line again, since the status line speaks only when it changes. A page that its own dev server already repainted gets one more reload, which costs nothing, because replay makes a reload safe.

## `never-queued.ts`: a change that a full storage kept back

A record can be saved while its place in the queue is refused. The reviewer saw it on the page, a chip said that storage was full, and the agent never heard of it. Now the queue refusing is a chip and an answer, never an error through the caller. The record is kept in memory and tried again after the next answer from Lahe, when there is often room; and once after the first answer of each load, for a page that was closed meanwhile.

At a load, "never queued" is a ready record that no agent answered, that is not in the queue, and whose revision is above the last one Lahe accepted. A record from before that mark was kept looks the same, so it is sent once more. That is harmless: Lahe already has the revision, wakes nobody a second time and reopens nothing (`start_and_stop.spec.js`, with a real server).

A delete or "Mark as done" that a full queue refuses is said and not tried again.

## `reading-place.ts`, `steady-page.ts`

Pixels are not a place: text above grows and shrinks. So the marker carries the words of the topmost visible block and how far below the top it was. Words found once are the block; found never or twice, the pixels are used. A fragment in the address is an instruction to the browser, which is left to obey it.

The browser's own scrolling is off until the place is settled, or it puts its pixels back a moment later, and that scroll looks like the reader taking the page back. `steady-page.ts` hands it back when it stops; `reading-place.ts` also hands it back after 2.5 seconds, in case nothing builds a controller.

The page is never left hidden: the timer that shows it again is set even if the write that hid it threw. The one style on the root element is written outside an epoch: no observer here watches attributes, and an epoch still open at the start of boot made replay skip its first pass (`paragraph_break.spec.js`). Any scroll, key, press, wheel or touch of the reader ends the corrections.

## `rail-marker.ts`, `tab-memory.ts`

A reload that Lahe starts gives the reviewer back what the rail showed, or the card they were reading disappears from in front of them. It has a key of its own, so a bad one costs only itself.

Every marker is read once, by the same address and review, and never after a back or forward: a stale one must not move another page. The stored shapes and keys did not change with the move to TypeScript, so a page on the old bundle hands over to one on the new.

## `changed-blocks.ts`

Clocks, counters and slide numbers change by themselves, so the old page is read twice, once when it settled and once before it goes, and what moved between the readings is not the agent's. Those blocks are excluded by place and by words, because either alone leaks. A block that shows one of a few sentences can slip through (`LAHE-change-mark-cycling-block`). A short run of digits and counter punctuation is never marked. Text that is gone gets no mark: there is nothing to paint, and the block now in its place did not change. Counting words with repeats, and not a longest common run, because that is 16 million steps at 4,000 blocks.

Only the reload that the file's time caused carries marks. A page over 4,000 blocks, over 1 MB of words or over 12,000 block tags stores nothing.

## `changed-marks.ts`

It puts the marks on what `changed-blocks.ts` found. The comparison is fair because the reviewer's edits are on both sides: the old page was read with them, and the marks are made after replay has put them back. A block that someone is working in, or that an open box is about, gets none.

## `owed-scan.ts`

The first reading is the page as the reviewer left it, so it must hold their own change, or their edit counts as the page changing by itself and whatever stands there after the rebuild is not marked. Reading every block is 11 ms on a large page, in a task that already redraws, so a commit, an undo or a deletion only owes the reading, and it runs once, 250 ms after the last of them. A slow machine runs it late, never not. A reload saves its own reading, so `boot/sync-joins.ts` takes a waiting one first (`onPageChanged`): then the page's own movers may be marked, which is too much rather than too little. Taking the edited block alone is not enough: replay may put another element in its place, and a new block moves every later position.

## `block-scan.ts`

A block is one with words and no block with words inside it. Walking the block tags from the last to the first shows a container before its words are read, so only leaf blocks' words are read.

reveal.js keeps a hidden copy of the slide for screen readers and marks all other slides hidden, so "hidden" cannot mean "not the page" and "live" can: `aria-live`, or the role `status`, `alert` or `log`. A copy that is hidden and not live is caught by its one-pixel box, at paint time, because that is a layout read.
