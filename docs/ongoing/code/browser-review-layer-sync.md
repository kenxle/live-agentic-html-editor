---
read-when: Changing a file in src/browser/review-layer/review/reload/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/browser/review-layer/review/`: how the page talks to the server

Source files carry no comments except their `read-when` header. The why, the traps and the history live here. So far this covers `reload/`, reloading a rebuilt page. The sending, the connection and the window are still in `src/layer/sync.js`, which calls these modules through `src/layer/reload_parts.js`.

## `page-reloader.ts`, `page-version.ts`

A static page never refreshes itself, so the poll brings the file's time. The first time heard used to be believed as "what I show". A build that finished before the first poll was then never seen. The page's own request is the honest line: on a page with no `lahe-drawn-from` tag, a first time later than that request means the page is behind. The moment of the request is the time now less `performance.now()`. `performance.timeOrigin` would name it directly, but a browser may work that out from a clock that stands still while the computer sleeps, and then every file written since the browser started looks new.

A reload for a first time must never become a loop. A tab does not reload twice for one version, so a clock that runs ahead costs one reload. A file that is written again each time it is asked for has a new time at every load, so after three such reloads in a row the first time is believed. The note is written before the reload is promised: a tab that cannot remember does not reload for a first time at all. A page that names its version and comes back with the same one starts from the first time heard instead.

A build writes its file several times, so 1.5 seconds are one change. A reload is never made in the middle of work: a busy reviewer, or a busy check that throws, puts it off to a later poll. A page that its own dev server already repainted gets one more reload, which costs nothing, because replay makes a reload safe.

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

## `block-scan.ts`

A block is one with words and no block with words inside it. Walking the block tags from the last to the first shows a container before its words are read, so only leaf blocks' words are read.

reveal.js keeps a hidden copy of the slide for screen readers and marks all other slides hidden, so "hidden" cannot mean "not the page" and "live" can: `aria-live`, or the role `status`, `alert` or `log`. A copy that is hidden and not live is caught by its one-pixel box, at paint time, because that is a layout read.
