---
read-when: Changing a file in src/server/library/, or working out why a Library request expired or a launch did nothing.
not-for: What the Library does for a person; see ../LIBRARY.md.
---

# `src/server/library/`: the Library's server side

This folder holds the Library's list, its request queue, its attach record, the file of stars and names, the launcher, the page, and the actions behind each button with the sweep of the Library's own idle sessions.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## Reading: "none" and "cannot tell"

The list, the sweep and the menu bar's summary read many small files. A Mac gives a program started at login few file handles, and when they run out a file that is there cannot be opened for a moment. Taken for missing or damaged, and remembered until the file changed, one such moment said "File is gone" about an open document, or closed the session of a working agent. So what cannot be read is neither kept nor acted on: what was read before stands, and it is read again at the next ask. A folder that cannot be listed and never was is an error, never an empty answer. A review the menu bar could not read stays as it was in the answer.

## `placed-reviews.ts`: what is looked at again

The page asks every 15 seconds. Looking at every file of every review cost six to eight calls a review, 42,000 at 7,300. While the server runs it is the only one that writes a review's files, and it tells the reader when it does (`touched`). A `meta.json` a command wrote is found by `review-files.ts`. What tells nobody is the document itself. So the rows a person sees first are looked at each time, and the others in turn.

**A click looks at the disk.** A row can be old by minutes; an action never is, and its `meta.json` is looked at too, whoever wrote it: `describeReview` places its own review and the others of its session again.

**What a look cannot settle is placed again each time it is looked at:** a folder review, and a document that is gone or cannot be served. What would change the answer is somewhere else. What was read of an unchanged file is kept (`review-facts.ts`), so placing again reads nothing.

**A new site is compared field by field** (`site-changes.ts`). One used to build every row again, because the index of sites is a new object after each. An entry is changed in place, so the fields that decide a plan are compared, as text.

**A log that cannot be read costs only what the log says.** The counts and the time of the last work stay as they were. The session, the retired mark and which file it is come from `meta.json` and are always the newest. Keeping the whole earlier row handed a moved review to the agent it had left, and opened a document that was gone. A log that is read and that no fold can take is damage and not a failed read, or its row would stand still for good.

**One review that cannot be placed is one bad row.** A path that no address can spell once threw out of the list, and the Library was empty until somebody found the file by hand.

**A review has two ways to be uncertain.** One of its own files could not be read, or only something else it is placed by, such as an old page server's record. The menu bar leaves out the first and tries again. The second it still counts, since a record that can never be read would hide its session's reviews for good.

**A turn ends by time or by count,** 20 ms or 20 reviews placed. Time alone made the work of one turn grow with how warm the process was, and a test counts it.

**A process that holds no reviews** (a command, a test) lists the folder and reads each `meta.json` itself, and checks every one for a change. It asks once, so nothing is kept for it.

**An old page server's records** are read at the first ask, when an action describes a review of that session, and when the session's folder moved: nothing writes them any more, and the last costs a listing only for a session that is being written to.

## `fold-rows.ts` and `row-answer.ts`: reviews into rows

Before 17 September 2026 every page of a folder was a review of its own. Those fold by folder. Two reviews of one document in one session are one row too. The lead is the newest, and it is what a click opens. A star or a name goes on all of them, because any of them can be the lead tomorrow.

A row never holds an absolute path outside home as a page's source, and never a mount's own path.

## `last-worked.ts`

Never a file's time. A compaction rewrites a log, and every compacted review read "worked on today".

## `document-checks.ts` and `placing.ts`: which file a click may open

A review's paths are page text. Three uses of one have a check of their own. The main copy of a removed worktree's document is handed to an agent as a command, so it may hold no quote. A review from before sessions is its document's only if the document says so, in its script line. And the page a folder opens on comes from the comments' own addresses.

The main copy's two checks "inside the repository" and "no hidden part" are kept apart, so that each can be seen to fail: the hidden-part check reads only what follows the repository's own path.

## `requests.ts` and `request-file.ts`: the queue

**Why the server keeps its own queue.** Pick this up and Launch are not review items. `review.json` writes only known item fields, and any page that holds a review's token could forge one. So they have a file of their own, and only the server and `lahe library answer` write it.

**Ids only.** No text from a page reaches this file. `append` takes the action and three ids and builds the line itself. The drain looks the document up and marks what it adds as data.

**Three kinds of line,** and a key order for each: `{id, at, action, review, session, for}`, `{id, answered_at, by, status, text}`, `{id, expired_at, reason}`. For one id the first request wins, and the first answer or expiry wins. A line that is not a JSON object with an id is logged once and passed over. A line with an id and no known shape is passed over in silence.

**Expiry is worked out on every read.** The server writes it down once, so the file stays the one record. The CLI computes the same answer and writes nothing. An expiry that cannot be written, on a full disk, is logged once and the read still answers.

**Slow is not gone.** The queue used to believe a heartbeat for 45 seconds. A monitor writes one each loop, and a loop on a busy machine takes longer. The request was then marked dead for good while the agent sat waiting for it. A live process counts now, however old its heartbeat, by the one rule in `sessions/liveness.ts`.

**The computer's start** is worked out from the time a rule is given (`now - os.uptime()`), not from the clock, so a test with its own clock gets a start that fits it.

**A launch the server runs itself is `for` `helper`.** No agent's drain sees it and no attach ends it. The server answers when the window opens, and the new agent's takeover comes after, so that request confirms for its 30 minutes.

**The kept fold.** The file only grows, so inode, size and time say whether it changed. The look comes before the read, so a line that lands between them is read again next time. Before, each poll read the session record of every review that ever had a request; now a name is read only for a request that is shown, and a session is asked about once in a read.

**The file is never shortened.** It is about 250 bytes a request. A rewrite would need a lock between the server and `lahe library answer`.

## `attach.ts`

Its own file, because the CLI writes it and the server writes `catalog.json`. A star and an attach can never overwrite each other. It is written whole and renamed, so the later of two attaches wins.

## `store.ts`

**A broken file is never replaced.** Starting again from empty would silently throw away every star. Entries are not checked one by one, because dropping a wrong one on read would delete it at the next write. A name is what the person calls a row. It never goes into a drain, a hand-off or anything an agent reads.

## `launch.ts` and `launch-handoff.ts`

**Why a button may start a program.** The command is fixed: `osascript` and a script spelled in the code, with no shell. The message and the folder go through files under `<state>/launches/`, and `quoted form of` makes each one word for the new shell. A symlink at `launches` or at either file refuses the launch. The skill gives agents the same script; `launch_folder.test.js` pins its copy.

**The folder never comes from the review's own record.** `source_path` and `target_path` are text a page can write. The walk up to `.git` stops at the home folder: a dotfiles repository there is nobody's project.

**The hand-off is a new agent's first prompt,** and it tells the agent to run commands. So the session id is checked, and a worktree copy's path and the state folder are quoted for the shell when they need it. The path could hold `$`, `(`, `;` or a space.

**Two off switches.** A unit test once opened a real window with a real agent in it. `LAHE_DIRECT_LAUNCH=off` is one. A state folder under the temp folder, which only a test has, is the other.

## `page.ts` and `page-style.ts`

**The token lives in one place,** a meta tag. The policy forbids inline script, so that is where the page's script can read it. It is in no file, log or health answer.

**Files are a fixed list, looked up by exact name.** Nothing in a request becomes a path. The built script's path is spelled here, because the build script is not part of the server; `catalog_auth.test.js` compares the served bytes with the built file.

**The style is inline and allowed by its hash,** so no other inline style or script runs. Its colours have `--lib-*` names that point at the shared tokens, which must not be redefined. The dark palette points the same names elsewhere, with the values the feature-doc template uses.

House rules for the page: no pills, no gradients, no shadows, no all caps, no single-side coloured borders, and motion only where something is in flight.

Other layout reasons:

- Two status colours only: attention and quiet, and every dot has a word beside it.
- The primary button is the rail's accent, copied by value, so Open looks like the same product in both places. A session card's header band is filled, so a session reads as a header over its reviews.
- The dialog's class is doubled because the house column rule is (0,2,0) and would give the dialog the page column's width.
- Each item of a card's meta line wraps as a whole with its separator inside it, so a separator never sits alone. On a phone the separators go and space does their work.
- The Hand to agent menu floats under its button, so opening it never widens the column.
- The brandmark gets a faint ring in dark mode to keep the dark square's edge.
- The dialog's list keeps its own bullets, not the house list's hanging dot.

## `site-plan.ts` and `sites.ts`: where a document would be served from

**Open serves nothing new.** A review's recorded paths are page text: a page with the review's token can write any path into `meta.json` through `review.write`. So a plan is made only for a root that something a page cannot write has already served: a notes site of that file, a folder site that holds the root, the CLI's own drawing of this Markdown for this session, or an old page server's record of the root or a folder above it. A review nothing vouches for is via-agent.

**The site is chosen as `lahe review` chooses it:** a notes page by itself, a Markdown file by its source folder, a folder review by the folder, a single page by its own folder. A file reviewed on its own lives at its path under the deepest folder site that holds it, so `urlPathOf` always takes the site that was found, or `null`. Leaving it out made `lahe status` print an address the Library does not open.

A document whose worktree is gone is planned at its main copy, only inside the matching folder of the main checkout and only for a page file. Asking names no site and writes nothing; only `bindPlan` does.

## `open.ts`

**Nothing is named before the last refusal.** A question to the reviewer that they answer with "Cancel" must leave nothing behind. The server gets a turn between describing the review, asking who holds the file, and binding, because the three together took up to 167 ms in one turn. Everything from the last refusal on runs in one turn, so the agent the confirm question was about is the agent that is asked. With a hand-over the review is described again in that turn: an agent that started on the session in between must be asked about, not cut off.

**"No holder" was also the answer when the look failed.** Open then stamped the row's review, and the page showed it in place of the one with the comments. `holderOf` now says "cannot tell" when a `meta.json` cannot be read or the reviews folder cannot be listed. Another review that was found holds the file for certain, even then. The asked review does not: the one that cannot be read could hold it too, and a stamp would take the page from it. A review's log that cannot be read while looking for a folder or linking holder still reads as no record there (`sites/file-review.ts`).

A holder that the reader cannot describe still holds the file: nothing is stamped.

## `hand-over.ts`

A window that opened cannot be taken back. So from then on the answer is "launched", whatever the disk says, and the line that records it is owed. It is written with the time the window opened, so a disk that stays full past the request's 30 minutes does not turn a launch into a silence. A server that stops first leaves the request waiting until it expires.

A pick-up that cannot be written down fails a request, and an Open of a `via-agent` row, as any fault in the server does: nothing happened. It does not fail an Open that opened.

## `idle-sessions.ts`

Bare `lahe library` makes a session, and nobody closes it. This does, and only this kind: `created_by` is written once, so a session that is not the Library's is looked at once.

It closes nothing it cannot tell about: a heartbeat or command file that cannot be read, or any review whose `meta.json` has never read, since that review's owner could be this session. The second case stops all closing, so the server writes one line naming the review, and not again until it has ended. The record, the heartbeat and the command are read again just before closing, so a takeover in between is seen. So are the owners: the sweep gives the server a turn after every 50 sessions, and a review can be made in it.

Closing the last open session asks the server to stop once quiet, as `lahe session close` does, or a server started for one `lahe library` would stay up for good.

## `list-answers.ts`: only what changed

One agent's heartbeat changed one line of a 5 MB answer, and all of it was sent every 15 seconds. The page now says which list it holds, with `?since=<stamp>`. The wire shape is in [CONTRACTS.md](../../CONTRACTS.md).

A stamp names the start of the server too, so a number from another start is never taken for one of ours. The number moves only when something changed, so the same stamp means the same list.

What is new is found by object first: the reader hands back the same object for a row that did not change (K9), and only a new object is turned into text and compared. A session that left and came back is in both `gone` and `sessions`, because the page may still hold its old reviews. Without that a row that should have gone stayed.

Sessions that left are remembered, up to 1,000. Past that, a page with an older stamp is sent the whole list once, so the memory does not grow for good. Each session also remembers the ids of reviews that left it.

Asks are answered one after another, because taking a list in changes what is kept, and it gives the server a turn every 200 rows or 50 sessions.

