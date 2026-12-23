---
read-when: Changing a file in src/server/library/, or working out why a Library request expired or a launch did nothing.
not-for: What the Library does for a person; see ../LIBRARY.md.
---

# `src/server/library/`: the Library's server side

This folder holds the Library's request queue, its attach record, the file of stars and names, the launcher and the page. The list itself and the actions behind each button are still in `src/service/`.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## Reading: "none" and "cannot tell"

The list, the sweep and the menu bar's summary (still in `src/service/`) read many small files. A Mac gives a program started at login few file handles, and when they run out a file that is there cannot be opened for a moment. Taken for missing or damaged, and remembered until the file changed, one such moment said "File is gone" about an open document, or closed the session of a working agent. So what cannot be read is neither kept nor acted on: what was read before stands, and it is read again at the next ask. A folder that cannot be listed and never was is an error, never an empty answer. A review the menu bar could not read stays as it was in the answer.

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

**Files are a fixed list, looked up by exact name.** Nothing in a request becomes a path. The built script's path is spelled here, because the manifest is JavaScript; `catalog_auth.test.js` compares the served bytes with the built file.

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
