---
read-when: Changing a file in src/server/store/, or asking where the helper keeps something and which path rules guard it.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/server/store/`: what the helper keeps on disk

This folder holds the state folder and its path rules, the event log, the helper log and the writer of `review.json`.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `state-dir.ts`: the state folder and its rules

Where the helper keeps everything, and the rules that keep it from being talked into writing somewhere else. Loopback is not a security boundary, so the folder defends itself:

- **Outside any checkout.** A state folder inside a clone means one `git add -A` publishes a whole review history, which burns a user with no attacker involved. So `stateDir()` refuses one rather than warning. `.git` is a folder in a clone and a file in a worktree; both count. An explicit `--state-dir` goes through the same refusal. `allowInsideCheckout` exists for the repo's own tooling; nothing shipped passes it.
- **Owner-only.** Folders 0700, files 0600. `ensureDir` tightens an existing folder, because a recursive `mkdir` applies the mode only to folders it creates.
- **No symlinks inside.** A symlinked `events.jsonl` pointing at `~/.ssh/authorized_keys` turns an append-only log into an append-anywhere primitive, and the append itself is the attack: nothing has to be read back. `resolveWithin` needs both halves: the containment check alone is beaten by a symlink inside pointing out; the symlink check alone is beaten by a `..` segment.
- **Ids are path components,** so review, session and server ids go through the contract's safe-id rule before they touch a path. The agent segment of `replies-<agent>.jsonl` is one too, and the reply file pattern carries the same rule.
- **Write beside, then rename.** A rename within one folder is atomic, so a crash leaves the old whole file or the new whole file, never half a `review.json`. The temp name carries the pid and time so two helpers cannot collide.

The layout, under `$LAHE_STATE_DIR`, else `$XDG_STATE_HOME/lahe`, else `~/.local/state/lahe`:

- `service.json`: the readiness file (port, pid, per-review tokens).
- `helper.log`: one line per notable thing, and one per refusal naming the check that failed.
- `windows.json`: who holds each review's window session, beside `service.json` rather than under a review, because the question every reader asks is "does any review have a live page", and a reader that has to walk every review folder to answer will skip the walk.
- `reviews/<id>/`: `events.jsonl` (append-only, one JSON event per line); `events.jsonl.compacted-ids` (event ids `scripts/compact_draft_history.js` took out of the log, which the log reader counts as already seen, so a browser re-posting one gets a duplicate answer); `events.jsonl.pre-compact.gz` (that script's copy of the log before it ran); `review.json` (the projection the agent reads); `meta.json` (the token, the registered origins, and the notes marker, which `isNotesReview` is the one on-disk reader of); `replies*.jsonl` (what agents append).
- `meta-writes.log`: the id of each review whose `meta.json` a command wrote with no helper holding it. The helper keeps every `meta.json` in memory (`src/server/store/review-files.ts`), and a stat of this one file is how it learns of a write it did not make, instead of a stat of every review on each page load.
- `agent-sessions/<id>/`: `session.json`; `wake.log`, the wake feed a host may `tail -f`, only ever appended to, never written atomically, because an atomic replace makes a new inode and `tail -f` follows the old one into oblivion; `monitor.json`, the monitor's heartbeat; `activity.json`, when the session last ran a `lahe` command, its own file because a takeover rewrites `session.json` and a drain landing in the same instant would race it; `delivered.json`, what the monitor already printed at this handoff; `ended-delivered.log`, which ended reviews this session was already told about (ended is a state, not an event, so a monitor with no memory of it would wake on it at every relaunch, each costing a model turn); `catalog-delivered.log`, the Library requests its monitor already woke it for, keyed by handoff rev so a takeover delivers a pending request again; `static-servers/`, the retired page servers' records; `review-artifacts/`, rendered Markdown.
- `catalog-requests.jsonl` (the Library's request queue, written only by the helper and `lahe library answer`), `catalog-attach.json` (which session the Library hands requests to, written only by the CLI so it never shares a writer with `catalog.json`).
- `stop-when-quiet.json`: the last `lahe session close` left the helper up because a page was open; this asks it to stop once that reason is gone. Written by the CLI, removed by the helper.
- `state-id`: a random token written once per state folder; a helper that finds it missing or changed knows its folder was removed or replaced.
- `styles/<style-id>/`: installed document styles, written only by `lahe style add`.

`flagFor` decides whether a printed command needs `--state-dir`. Every command Lahe prints is meant to be copied and run elsewhere, and a command copied out of a review whose state lives in a custom folder used to resolve the default one: it reported no work while items sat unanswered. The flag is printed only when it changes the answer; with the environment already pointing there, it would be a long flag on every command an agent runs for nothing. It compares with the checkout refusal waived, because it is a comparison, not a use.

## `finishLastLine`: a half line is ended, not cut

Three files are only ever appended to: the event log, the wake feed and the Library's request queue. A crash or a full disk can leave any of them ending in half a line. `finishLastLine` appends the one newline that keeps the next line from being glued to it. It reads one byte, whatever the file's size.

## `event-log.ts`: the reviewer's words

What the log refuses to store, and why, is in `event-refusal.ts`.

`events.jsonl` holds one JSON line per event, per review. It is the source of truth; `review.json`, the rail's state and the Library are all worked out from it. So nothing here may lose, reorder or rewrite a line.

**Whole lines, one write.** A post becomes one append of whole lines. A process that dies in the middle leaves whole lines and at most one half line at the end. When the write fails nothing is reported stored and nothing is remembered: the next look finds the lines that did land, the page's retry answers them as duplicates and stores the rest.

**A half line is never cut.** Any process can open a log, `lahe status` included, and a reader cannot tell a crash's half line from one the server is writing right now. The log used to cut it on first use, so a command could cut the server's line in the middle of a write, and it measured the cut on decoded text, so a damaged byte put it in the wrong place. Now a reader stops at the last newline and writes nothing, and the writer ends the half line with a newline before it adds anything. If it was a whole event that lost only its newline, it counts again. If not, it stays as one unreadable line and nothing is glued to it.

**Look, then number.** `catchUp` is the only code that reads what is new and the only code that moves the ids, the number and the reading point. `append`, `read` and `since` start with it, so a line another process added, or one that landed before a full disk stopped the rest, is known before a number is given out.

**An event is stored once, by `event_id`.** The page posts again whatever it was not told was stored, so the same event arrives twice in ordinary use. It is never by item and revision: two drafts share both with different words. `scripts/compact_draft_history.js` lists the ids it took out in `events.jsonl.compacted-ids`; they count as stored, or a page posting an old draft again would bring it back after the comment that replaced it.

**`seq` and `received_at` are the server's.** The page makes `event_id` and `ts`. `seq` is the cursor every reader uses.

**The reading point, and why "it got bigger" is not enough.** The log grows for a review's whole life, to tens of megabytes, and is polled all day, so a reader keeps its place and reads what is new. A file rewritten to the same or a greater length would put that place in the middle of a line and skip what came before it in silence. So before reading on it checks the size, the inode, the time, the first 256 bytes and the 256 before its place, and that every new `seq` is higher. Any miss starts over and moves `epoch`, which tells a caller holding a fold of the log to throw it away. What this cannot catch is an edit in the middle that keeps the length, misses both windows and appends in the same moment; nothing in Lahe writes that way. A look reads no further than the size it saw, so a line that lands during the look is not read with the old time and then taken for a rewrite.

**The kept events.** The reply poll carries the number the *page* last saw, usually one or two behind the server's. Without the last few events in memory, every poll read the whole file. They are bounded by count and by bytes; bytes matter more, because one event with a page probe can be tens of kilobytes.

**Cost.** An unchanged file is one `stat` and two reads of at most 256 bytes. An append is that, and one write the size of the batch. The first use of a review in a process reads its whole log once.

**Not forced to the disk.** A crash of Lahe loses nothing. A power cut can lose the last few seconds the system had not written, and the page then believes they were stored. Forcing each batch would cost milliseconds on every batch of keystrokes.

**`reply.seen` carries nothing extra**, because every window's poll receives it. Records are checked before anything is stored and refused, never cleaned, so a forgery shows.

## `server-log.ts`: what the server says about itself

`helper.log` is where "nothing outside gets in" can be checked by reading a file. Values an attacker controls reach it (an address, a review id, a Host header), so every line goes through one place that makes control characters visible. Escaping at each caller missed one, and a review id with a newline once wrote a forged refusal.

`createNoteOnce` exists because any web page can make a browser ask for endless random names. "Once per name" without a limit lets a page grow the file and the server's memory for ever. An identical refusal is logged eight times and not once: a page's fetch and its beacon send the same request, and one line for each is the proof both were refused.

The event log hands out a `serverLog` that never throws. A line the disk would not take is dropped, and the answer is the empty string. Every refusal writes a line, and so does the last handler for errors, so on a full disk one refused second window used to end the server for every page.

## `review-writer.ts`: the one writer of `review.json`

The page supplies the address of what is being reviewed, so a file name or folder made from it would let a page choose where the server writes. Writing into an agent's settings file is not a damaged file, it is a changed agent. So the folder comes from the server's own state folder, the name is fixed, a link or a folder in the way is refused, and the temp file's name cannot be guessed. That is why it does not use `writeAtomic`, whose temp name can be.

It is not forced to the disk. The log it is made from is not either, and the server writes it again the first time it looks at the review. Forcing it cost several milliseconds of a busy server on every change. What is given up: after a power cut, a `review.json` written in the last seconds could be empty until the server next looks at that review.

## `review-fold.ts`: the log becomes items

The log is the truth and everything else is worked out from it. The browser posts each item whole, so replaying the log is taking the newest record of each. There is no list of field changes to keep in step with the record.

**Whose word counts, per revision.** The browser wins on content and the server on state. An answer owns the state only at the revision it named. A higher revision is the reviewer rewording, so the answer goes and the item is work again. The same revision is a repost, and it must not bring `ready` back over `handled`. The one exception is the reviewer starting to reword: the item leaves the agent's list at the first keystroke, and gets its state back if the old words are typed again.

**Folding continues.** The state is a value, so a review's next ten events do not cost its first ten thousand. There is one fold, used by the server, the commands and the compaction script, so they cannot differ. This module imports only the contract and the domain. That is what keeps the store and the sites from needing each other.

The received time is the clock for "waiting since". A repost used to move it, and the rail's alert got quieter each time the page repainted.

**What an item read off the log is.** A record counts once its id is text and `validateChoice` and `validateRun` pass. The whole item check is not run: old lines pass today that it would refuse. A reply carried by `reply.folded` is taken as the server wrote it.

**A close mark counts only when it is a number.** A record with no `rev`, posted twice, used to read as closed: the mark and the revision were both absent. The server does not ask a post for a `rev`, and refusing one at the door would drop somebody's words, so the fold settles it.

The compaction script slices one item out of a fold to prove a draft can be dropped. The slice carries the item and the revision its reply answered, not the close or the withdrawal, as it did before.

## `review-files.ts` and `real-paths.ts`

A page load has to find the one review that answers on it among thousands. Every `meta.json` is read once and kept, while a server holds the state folder. The one writer says when it wrote; a command in another process adds a line to `meta-writes.log` after the file is in place, and a line still being written waits. What announces nothing is a file changed by hand, and a recorded folder that became a link. Those are found by looking at a few reviews in turn: 32 on each ask, once per turn of the event loop, and 200 more on each tick of the server's timer. A folder list younger than two seconds is read again, because a coarse folder clock can stamp a second new entry with the time of the look before it.

What cannot be read just now is not taken for gone. A folder that would not list leaves the held reviews as they were and is listed again. A `meta.json` that would not stat or read keeps what was held, and is tried again at the next ask. `cannotTell()` says when either is so, and the sweep of idle sessions closes nothing then: it cannot know who owns what. A damaged `meta.json` is different: it was read, and it names nobody.

## `found-file.ts`

A small JSON file of the state folder is read, not there, damaged, or not readable just now. The last is what a program started at login gets when its few file handles run out. Taking it for "not there" once wrote the menu bar's cutoff new and dropped every waiting reply, so the four are four states and a caller has to answer each.

A `meta.json` that could not be opened just now is not remembered as empty. The next look opens it again, though its time and size are the same.

The object handed out is frozen. That also says that what is worked out from it can be kept (`recorded-files.ts`, `placesOf`).

`likely` may be wrong. A wrong yes costs one look at the disk, and whoever acts on a yes asks the disk first. A wrong no would hide a review, so links are read again each turn, and a missing file has the path it would have. A real folder, or a missing file, replaced by a link is what `refresh` catches when the review has its turn.


## `window-holders.ts`: which window holds a review

Two windows writing one review lose each other's words, so one holds it. **The secret is the proof.** It was the window's id once: any window that read the id in a refusal could send it back and be taken for the holder. So a refusal names nothing.

A grant can be lost: a server that stood still answers after the page gave up. The page asks again with nothing, and was told that its own review was open elsewhere. The tag it makes for each load finds that grant. Once the secret has come back, the tag is forgotten.

**Taking over needs no secret.** The window that takes over never had it. The review's token is the trust, and a person pressed the button.

**The server's own time does not count.** A holder used to be judged by the clock on the wall. A server that stood still for 31 seconds then gave the review to whoever asked first, and refused the page that had never left. A timer that fires late says how long the server was away (`system/stall-clock.ts`). That time is taken off, and holders are safe for as long again as the standstill lasted, at most 30 seconds, because the claims that waited are still to be read. It is not a flat 30 seconds: the clock calls anything over two seconds a standstill and a loaded machine has many, so a window that had crashed would block its review for up to 390 seconds. The timer runs before the waiting requests do: a request waits one more turn at the door.

A restart is the same thing, longer. `windows.json` says when it was last written, and the time since is taken off. A holder that was fine then is kept, and has 30 seconds from the start. A holder that is still waiting out a standstill carries the forgiven time in the table (`stalled_ms`, only when there is some). Without it, two restarts in a row, or a restart soon after a standstill, would count that time against the page after all.

The server writes the table when it stops, so the next one can tell the restart from the time the old server simply ran. A server that is killed cannot, and the next one treats everything since the last write as time it stood still: a window that had died can then block another until its limit runs from the new start.

The limit of 390 seconds of working time is there because a server that is late every few seconds would otherwise keep a dead window for ever.

A page that reloads says goodbye, and a claim it sent before can be read after. It used to be granted with a new secret that nobody alive had. So the secret given back is known for a minute.

`windows.json` was written with every beat of every page: with 250 pages, 21 million characters every ten seconds. A holder that comes, goes, proves itself, changes `quiet` or comes back from being gone is written at once; plain beats wait up to five seconds for each other. A holder silent for a day leaves the table.

## `window-table.ts`

The file, and what a command reads from it. `readLiveHolders` and `live` measure from when the page last spoke, with no allowance for a standstill: they answer "is somebody here now". A command reads the file and not a route because it asks before it holds any review's token. A folder that is gone is not made again: the server stops itself because of that.

## `ready-file.ts`

The list of reviews in the file was how `lahe add` knew which logs were the server's to write, so a review the server has just learned is in it before the request is answered. No command reads it for that any more: a review that exists is changed through the server (see [cli.md](cli.md)). A change of origins or of session can be a little late. The first change in a second is written as soon as the request's code has run, still before its answer, and later ones wait for the second to end. A plain one-second delay would have left the file stale the moment `lahe add` returned.

`stop` writes over no file that names another process.

`mend` runs on the 15-second beat. A torn file made `lahe review`, `library` and `serve --restart` refuse a healthy server until somebody restarted it by hand. The file is written again when it is torn, missing or names a process that is gone, and only while `state-id` still holds this server's id: a folder that was taken away is not made again. The file of another process that is there is left alone, whole or not. A file that is as it was is not read again, because it holds every review.

It says which folder it belongs to. A copy of a state folder has the id and the file of the first one, and without this a server on the copy would be taken for a second one on the same folder.

## `ready-reading.ts`

A file that is not there, one that cannot be read just now and one that is damaged are three things: only the first and the last say anything about the server.

## `review-record.ts` and `review-reading.ts`: not there, not readable, damaged

A held review is frozen and a change makes a new one, so what is worked out from a record can be kept with it. The freeze is shallow, as `review-files.ts`'s is.

Not there, not readable and damaged were once one case, "make it again from the log". The log does not know the pages, the source, `--only` or a retirement. One moment without file handles was enough to lose them for good. So only a file that was read and makes no sense is made again, its bytes are kept beside it as `meta.json.damaged` first, and a file that cannot be read is left alone and read again when asked for. If the bytes cannot be kept, the file is not written over.

A folder with no `meta.json`, and no log or a log written to in the last minute, is a review that a command is making right now: it writes the log first. A start says nothing of it. A log dated more than a minute ahead of the clock is not one of these: every start would pass over it until that date, so the review is made again at once.

A corrupt `meta.json` is reported without the parser's own message, which quotes the text around the fault, and that can be part of the token.

The log gives the token, the session, the origins and the notes mark. A review made again from it answers on no page until a command records one, and a retired one comes back not retired; the log line says so.

A request never repairs anything. It has proved nothing yet. A start does, and `load(id)` in a command, which takes a fresh log too: the command asked for that review by name, and keeping the token the log holds is the safe answer.

## `review-shelf.ts` and `review-changes.ts`: one order

The log, then `meta.json`, then memory, then `service.json`, all in `commit`, so no change can get the order wrong. With memory first, a change the disk refused was believed: asked again, the server said "done already", and after a restart it was gone. The log comes first because it can be added to twice without harm, and because a review with a log line and no `meta.json` is made whole later. The other way round it could not be. One request is one write of each.

**No new token over a review that has one.** `create` reads the disk before it makes anything. A readable review is taken as it is. A log that names a token gives that token back, which is also what makes a making that stopped half way finish when it is asked again. A `meta.json` or a log that cannot be used is refused. Only a log with no whole line in it, which is a write that never landed, is made over.

`--only` and the notes mark go one way. A script on the page can read the token, and widening is what it would ask for.

A retired review is ended first and marked second, so a stop between them is mended by running the command again.

`lahe add` reads only the review it reuses, and `create` does the reading. It used to load them all, and repair whichever were damaged.

`reviews.ts` puts the shelf, the changes, the window holders, the ready file and the page times together. It is what the server and `lahe add` call.

**An id is the folder's name, letter for letter.** A Mac's disk ignores case, so `RABC123` opened the folder `rabc123`. The server then held a second review with the same token. It could be written to after the first was retired, and its next `meta.json` dropped the retirement and `--only`. So before a review is learned, loaded or made, the folder's real name is asked for once, and anything but the id is refused. Linux does not ignore case, so no test there can make the disk do it: the comparison is `otherName`, and a Mac has to run the real case.

## `reply-files.ts` and `replies.ts`: an agent's answer

The whole interface for an agent is one JSON line added to a file. So a typing mistake in a shell must never end the server: the line is skipped and the reviewer sees which file and which line.

Files are read in name order, so two computers fold the same files the same way. A line with no newline is somebody still writing. A place in a file is counted in bytes, to the last newline. A character cut in two decodes to something longer than it was, and counting that made the next read start inside the line before and report a good line as malformed. A symlink is not a reply file. A file rewritten to be longer than the last read is still read from the middle.

**An id is the line itself,** so reading a file again adds nothing. The second and later copy of a line in one file has its number in the id. An agent whose answer was held fixes the page and runs the same command again, and that second line is news. A copy is folded only when it is accepted and changes something: it releases a held item, or shows another answer.

**What the log holds is not judged again.** After a restart the files are read from the start. A line whose event is in the log is passed over without being parsed. Judging each old answer read the page once per answer, for nothing, and held the server for seconds.

**A copy read a second time can only release.** A copy that changed nothing leaves no event, so after a restart it looks new. By then another answer may be showing, and folding the copy would bring the older one back. So when the file holds lines the log already knows, a copy counts only if it repeats the answer that holds the item and the page now shows the change. A copy sent before the upgrade is looked at by the same rule.

Two answers to one revision are rivals, not a sequence. The second is judged as the first was, and the later one stands. Both stay in the log. A draft and a card the reviewer closed refuse every answer.

While a page is not drawn, a handled line and those after it in its file wait, and `held` names them so a drain does not hand the items back. Each event is in the log before the next answer is judged. When a write fails, the place in the file does not move, so the next fold reads the lines again and passes over those that landed.

## `page-reading.ts`, `page-verdict.ts`, `run-verdict.ts` and `handled-check.ts`: is the change on the page?

An agent saying it is done and the change being on the page are two facts, and the reviewer asked for the second. When they came apart, the item closed, their words vanished at the next refresh, and the card said the change was made. One person made one edit three times.

Looking for the new words alone is too strict: an agent that carried the meaning in its own words would fail for ever. So an edit is held only when something also says the passage was never touched. Nothing written at all says so for the whole review. The old words, still there as whole blocks and exactly once, say so for one edit, which catches an agent that did one of five. Blocks and not a search in the text, because an agent that kept the old sentence and added one has changed the block. The old words are no evidence when there were none, when the page had them twice as the edit was made, or when the new words contain them.

Every doubt lets the item go. New blocks are the exception and are checked every time, because new text has no old passage to find. A take-back of blocks is proved by an absence. Two clocks are compared, the browser's and the disk's; they are one computer's. When pandoc ran out of time the answer is "cannot tell".

A comment is not checked: there is nothing to look for. A page-check round is the browser's own check at work, and two checks arguing never close an item.

A Markdown page is read as drawn, never as its source, which has no blocks to find a paragraph in: the site's drawing, else the saved copy if it is as new as the source.

**A page is read into words once per version.** The reading is kept with the text it was made from, for 64 files, so forty answers on one page cost one reading. Matching a run looks only at the few blocks after each possible start, which is all the matcher ever reads.

## `review-projection.ts`, `projector.ts` and `projection.ts`: when `review.json` is written

`review-projection.ts` turns a fold into `review.json`: drafts left out, a moved source named where it is now, and the file behind a linked page taken from the server's lookup, never from the page or the record.

Nothing is watched until somebody asks. Reading every review at the start took minutes, and every page said the server was not there. An agent can leave an answer on a review no page has open; the timer, `lahe status` and the menu bar's summary each fold those.

A draft moves the fold and changes nothing an agent reads, so the bytes are compared, not the kinds of event.

**One review never stops the rest.** The timer runs outside any request, so an error there ended the process. A full disk with one answer waiting did that, and did it again after each restart. A look that fails is said once for each message, answers with what the log holds, and is tried again.

`awaitsAnswer` reads the items once and then says of any item and revision whether it is still unanswered work. A post can repeat many events, and a read for each held the server up.

`projection.ts` keeps one projector for each state folder in a process, and says which reviews somebody still has open. When that cannot be told, the review stays on the timer: the timer has no caller to catch a throw, so one would end the server.

## `review-owners.ts`

A monitor asks every few seconds which reviews are its session's. It looks at its own, at those with no owner, at new ones, at those `service.json` says it owns, and at 256 others in turn. No command moves a review between two real sessions, so the turn is for a file changed by hand. A file is read again only when its size, times or inode moved. `unread()` names the ones the last `ownedBy` could not read, so a monitor does not pass them over in silence.
