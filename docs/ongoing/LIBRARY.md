---
read-when: Changing the Library page, its catalog or its requests, or when it lists the wrong reviews.
not-for: Handling a Library request as an agent; see skills/lahe/references/library.md.
---

# The Library

Read this before touching `src/service/catalog_*.js`, `src/server/library/`, `src/browser/library-page/`, or `src/cli/library/`. The feature folder (`docs/features/20260922.02_lahe_library/`) is the history of why; this page is how it works now. Where the two differ, this page and the code win.

## Summary

- The Library is one page on the helper, `/catalog`, that lists every review on this machine, grouped by agent session.
- From a row the reviewer can Open a document, star it, rename it, or hand it to an agent (Pick this up, Launch a new agent).
- The page talks only to the helper, with its own Library token. It never posts to a review and never names a file to serve.
- The Library has a stable address: `library.lahe.localhost`, at the port addresses print with (the pages port, or none once the port-80 forward is proved). `127.0.0.1:<port>/catalog` and `localhost` still reach it. `lahe library` prints the stable one.
- The page reaches an agent only through a request queue. The agent sees requests in its normal drain and answers with `lahe library answer`.
- Everything the list shows is read from files on disk. Nothing the reviewer types on the Library (a rename, a star) is ever put in front of an agent.
- In the code, and in its routes and URL, the Library is `catalog`. "Library" in older code means the review layer script.

## Where it lives

- The page: `src/server/library/page.ts` renders the HTML, its one inline style and its content policy. The browser code is `src/browser/library-page/`: the rules have no DOM, and `main.ts` joins them to the drawing. It is built into one file, `dist/lahe-library.js`, which the `catalog.asset` route serves. How it works, and its traps, are in [code/browser-library-page.md](code/browser-library-page.md).
- The service: `src/server/library/reader.ts` builds the list, `src/server/library/actions.ts` handles each POST (with `open.ts` and `hand-over.ts`) and the sweep of the Library's own idle sessions is `idle-sessions.ts`, `src/server/library/sites.ts` and `site-plan.ts` are the Library's side of the site registry (a row's site and address, what may vouch for a folder, and how Open binds), `src/server/library/requests.ts` is the queue, `src/server/library/store.ts` is the only code that touches `catalog.json`, and `src/server/library/launch.ts` opens a new agent. How `src/server/library/` works is in [code/server-library.md](code/server-library.md).
- Copy: the Copy button calls `src/browser/library-page/copy-text.ts`, the one copy function. It uses the clipboard API when the page has one, and otherwise a hidden field and the browser's copy command, so it works on a page the browser does not call secure.
- The routes are `catalog.page`, `catalog.asset`, `catalog.list`, `catalog.open`, `catalog.star`, `catalog.rename` and `catalog.request` in `src/shared/protocol.js`. Their handlers are in `src/server/http/library-routes.ts`.
- The CLI: `lahe library` (attach), `lahe library serve` and `lahe library answer`, in `src/cli/commands/library.ts` and `src/cli/library/`. Flags are in `docs/CLI.md`.

## Auth

- The Library token is minted in memory at each helper start and written into the served page's meta tag. A helper restart makes the page's token stale, and the page says to reload.
- It is its own auth class, `CATALOG_TOKEN`. It can list, open (name a site for a folder something already served), star, rename and queue a request. It cannot post to a review or read comment text.
- The Host is `127.0.0.1` or `localhost` at the helper's port, or `library.lahe.localhost` at the pages port or with no port (the forward). A document's Host and `library.lahe` never reach it.
- Each route's checks are one table, `CATALOG_ROUTES` in `protocol.js`: `Sec-Fetch-Site: same-origin`, the token, a JSON body for POSTs, and an exact `Origin`. `src/server/http/catalog-check.ts` applies them.
- **Any top-level navigation opens the page,** from any site: a link in a document or an email, a bookmark, a typed address. That is `Sec-Fetch-Mode: navigate` with `Sec-Fetch-Dest: document`, whatever `Sec-Fetch-Site` says, or a request with no `Sec-Fetch-*` header at all. A fetch or a frame asking for the page is refused, and so is every API route that is not `same-origin`. The assets take no exception.
- **The page embeds its token in its HTML,** which is safe because only a navigation can load it and a cross-site navigation cannot read what it loads. The page cannot be framed (`X-Frame-Options: DENY`, `frame-ancestors 'none'`), its `Cross-Origin-Opener-Policy: same-origin` cuts off any page that opened it, and no script on it reads its URL. Each API route also needs the token, the `catalog` client header, and for a POST JSON and the exact `Origin`.
- The content policy is `default-src 'none'`, with self-only scripts, connections, fonts and styles, `img-src 'self' data:`, and the inline style by hash. `test/unit/catalog_page_csp.test.js` pins the whole header.
- The route table, response shapes and error codes are in `docs/CONTRACTS.md`.

## The list

`src/server/library/reader.ts` reads the state dir and never folds a large log. A row outside the 200 newest, starred and waiting ones whose document was deleted, renamed or brought back can take up to ten minutes to show it; a click on it looks at the disk and is right at once. The response shape is "The list response" in the architecture doc.

- **Sessions and rows.** One entry per agent session, newest first. Reviews from before sessions (owner `legacy`) arrive as one group. The page splits that group into one card per project.
- **Folds.**
  - Old per-page reviews in one folder fold into one row (`fold_kind: "folder"`).
  - Several reviews of one document in one session fold into one row (`fold_kind: "document"`). Star and rename act on the whole fold.
- **Kinds.** `static` with `openable: yes` is a document Open can bind, a moved one (`moved: true`) included. `worktree`, `dev-server` and `legacy` are as above. A row with a named site carries `address`, and `served_url` is the same address (the "being served now" badge). Listing never names a site.
- **Names.**
  - A row is named after its own page (the review's target), else the page with the most comments.
  - With no title recorded, the name comes from the file itself: its `<title>`, else a Markdown file's first heading.
  - With neither, the name is just the file name.
- **Paths.** A row's second line is `project_path`, the path from the project root: the repository, a worktree's own root, or `~/.claude` (labelled "claude config"). Outside any project it is the `~` path. It is never shortened. Pages behind a `.lahe-source` mount are listed by their real path.
- **Last worked on.** `last` is the time inside the newest event that is work on the document. Origin swaps, visits, adoption events and reply reads (`reply.seen`) do not count. It is never a file's modified time, because compaction rewrites old logs. With no readable event, it is `review.json`'s `generated_at`, then `meta.json`'s `created_at`.
- **Sections.**
  - The top section holds only waiting and starred reviews, under their session's header.
  - A session's other reviews appear as a second card, under This week or Older than a week by their own newest time.
  - Long cards show five rows plus any waiting or starred one, with "Show N more". A review's pages collapse to "N pages".

## Stars and renames

- Both live in `<state>/catalog.json`, written only by the helper through `src/server/library/store.ts`. The file holds `stars`, `names` (per review) and `session_names`. An old file may carry a `reopened` map from before Open stopped reopening sessions; it is ignored and gone from the next write.
- A corrupt `catalog.json` is never overwritten. Writes are refused with `PROTO_CATALOG_UNREADABLE`, and the list shows no stars with a notice.
- Renames are cut to 80 characters with control and invisible characters removed, by the session-name rule. The list carries them as `custom_name` beside the unchanged `display_name` or session `name`.
- On the page the name is the rename control. Enter or clicking outside saves. Escape cancels. An empty or unchanged value changes nothing, and typing the original back clears the rename.
- **A rename never reaches an agent.** It is not in `describeReview`, a drain entry, a request, or a hand-off message. `test/unit/catalog_routes.test.js` checks the drain for a marker name.

## Open, Pick this up, Launch

The flows are "Key Flows" in the architecture doc; the hand-over picture is the second diagram in `docs/diagrams/session_ownership.md`.

- **Open** names the document's site and opens its stable address in a new tab. It restarts nothing and reopens no session. A review in a closed session opens as it is, and the session stays closed.
  - One review per file, as `lahe review` has it. A file's review is the one `holderOfFile` (`src/server/sites/file-review.ts`) names (a review that recorded the file, else a folder review or a linking review that holds a committed comment on it; newest within a tier; a retired review never). Open goes to the address where that review answers and never makes a review or a second address for a file that has one.
  - If the row's review is the file's review, or the file has none, Open stamps it as re-served so it answers on its page. If another review holds the file, in any session, open or closed, Open goes to the address where that review answers, stamps nothing, and the row says which review holds the file (`held_by`). The holder's own site is used when it has one that holds the file.
  - A retired review answers on no page. Open still opens the file's address, never stamps it, and says it is retired (`retired: true`, and a "review retired" badge on the row). The file's live review, if it has one, is the holder as above.
  - Same file, same address: a file reviewed on its own is bound the way `lahe review` binds it, into the deepest registered folder site that already holds it, at its path there (`sites.deepestFolderSite`). A folder review names its own folder.
  - It never serves a path the helper did not serve before. A review's recorded paths are page text, so Open names a site only for a root that something a page cannot write has already served: a site in the registry, an old page server's record, or, for Markdown, the rendered copy the CLI wrote into the state folder (`src/server/library/site-plan.ts`, `vouched`).
  - With an attached agent it also queues a pick-up. A pick-up that cannot be written down (a full disk) does not fail the Open: the page opens, and the answer says `not_written`.
  - When nobody can tell which review holds the file (a `meta.json` or the reviews folder cannot be read just now), Open gives the file's own address, stamps nothing and writes one log line.
  - The refusals come in one order, and nothing is named, stamped or queued before the last: the body, a known review, not missing, then for a `via-agent` row a hand-over asked for and a listening agent, then this user's files, then the confirm question.
  - A row nothing vouches for (legacy, dev server, a file Lahe cannot serve) is `via-agent`: Open queues a pick-up and the agent re-serves it.
  - A moved document (its worktree is gone, and its main copy passes the move rule in `src/server/sites/gone-worktree.ts`) is an ordinary `static` row at the main copy, with `moved: true` and a "Moved from a worktree that is gone" note. Open, Pick this up and Launch first give the main copy its address and, when no other review holds it, stamp the review and record the main path. The row's recorded path is page text, so it is vouched only under a registry site's own root, and a new site is named only inside that site's twin in the main checkout. The owner check runs on the main copy and the plan's root.
  - A worktree row whose main copy fails the move rule is `worktree`; one the registry never saw is `worktree` and `via-agent`.
- **Pick this up** queues a request for the agent attached with `lahe library`. Requests carry ids only.
- **Launch a new agent** opens a new Terminal window running `claude` (or `codex`, with `LAHE_LAUNCH_HOST=codex` in the helper's environment) in the document's project folder, with the hand-off message as its first prompt. On a Mac the helper does this itself (`src/server/library/launch.ts`): it needs no attached agent, the request is queued `for` the helper so no agent's drain sees it, and the helper answers it the moment the window opens. Once the window is open the answer is "launched": if it cannot be written down, it is written at a later list or request. The new agent's `lahe session takeover <session> --request <id>` is honored until that request's own expiry (`confirms` in `src/server/library/requests.ts`). The command is fixed `osascript` arguments with no shell string; the message and folder go through files under `<state>/launches/`. On Linux or Windows the request goes to the attached agent as before, which follows the skill's recipe.
  - Launch works on a static row and on a worktree row whose main-repo copy passed the reader's checks (the hand-off adds the `lahe review <copy> --session <session>` line). It is refused on a legacy row (no session to take over) and on a worktree row with no copy (`PROTO_NO_LAUNCH`).
- **The confirm step.** When another agent is listening on, or working in, the document's session, the page asks first, naming that agent and the reviews that would move. The helper refuses an unconfirmed hand-over with `PROTO_CONFIRM_NEEDED`.

## The request queue

`<state>/catalog-requests.jsonl`. Only the helper appends requests and expiries; only `lahe library answer` appends answers.

- A request expires for the first of these that is true:
  - another agent attaches, or the attach record is gone;
  - the attached agent's session is closed, or it is not listening: no heartbeat with a live process, however old, and no lahe command in 10 minutes;
  - 30 minutes pass.
- A launch the helper runs itself expires only by the 30 minutes.
- At most five requests wait across the whole Library. Past that, Open still opens and says no agent was asked.
- The drain lists pending requests as `catalog_requests` on its last line, with the document's name, path and hand-off message added and marked as data.

## Pre-session reviews and adoption

- A review from before sessions belongs to no session. Picking it up keeps its old comments: `lahe library serve <request> --session <id>` runs `lahe review --review <id> --adopt`, which takes that review into the agent's session.
- Adoption writes the owner to `meta.json` and appends one `review.adopted` event, so log recovery and the projection read the new owner.
- It is allowed only for a review owned by `legacy`, and only while a Library pick-up of that review is pending for that session. `lahe add` checks the queue, and the helper's `review.write` checks it again, because scripts on the reviewed page can read the review token.
- A review that already belongs to a session is never adopted. The immutable-owner rule stands for everything else.

## Who is on a session

- The shared liveness function, `livenessFrom` in `src/server/sessions/liveness.ts`, answers `presence`:
  - `listening`: a monitor heartbeat of this handoff, however old, written since the computer started by a process still alive (`monitorAlive`);
  - `working`: no live monitor, but a lahe command within `AGENT_LIVENESS.RECENT_COMMAND_MS` (10 minutes), the same window the queue uses;
  - `away`: neither.
- The list carries `watching` (listening or working, with `last_active`) and `away`. The card says "is listening", "is working, last active <time>", or "last active <time>, not listening".
- Only listening or working asks before a hand-over.
- The rail's liveness payload never carries `presence`: `replies.poll` strips it.

## Tab icon and brandmark

- The Library's tab icon is a dark rounded square with books on a shelf, set apart from the blue document icon every reviewed document gets.
- The same image sits beside the "Lahe Library" heading, decorative.
- Both come from one constant, `LIBRARY_ICON_URI` in `src/server/rendering/tab-icon.ts`, as an inline SVG that `img-src data:` allows.

## Helper lifetime

The pictures are "When the helper stops" in `docs/diagrams/session_ownership.md`.

- The last `lahe session close` does not stop the helper while the Library page has polled in the last 2 minutes (`catalog_seen_at` in health), or while a review page is open.
- That close writes `stop-when-quiet.json`. The helper then stops itself once it has gone 2 minutes with no open session, no open review window and no Library poll. An open session never lets it stop and removes the file. The code is `src/server/system/self-stop.ts`.
- A new helper removes any old `stop-when-quiet.json` when it starts. After a sleep, the 2 minutes start again from the wake, so an open page gets its first heartbeat in.
- A helper whose state dir is removed stops within 30 seconds (two 15-second checks in a row), even with a session open. A restored or synced copy of the dir that still names that process keeps it running. The check reads the dir's random token in `state-id`, not the inode, which Linux can reuse.
- A session that bare `lahe library` created closes itself once it owns no reviews and its agent has been quiet for 30 minutes (no live monitor, no lahe command). What cannot be read closes nothing, and while a review's `meta.json` has never read, nothing closes and one log line says which.
- When the sweep closes the last open session it asks the helper to stop once quiet, as `lahe session close` does. A helper that always runs is never asked.

## Where else to read

- `docs/features/20260922.02_lahe_library/02_architecture_lahe_library.md`: the design, the list response and the key flows.
- `docs/CONTRACTS.md`: routes, bodies, error codes, the drain's `catalog_requests`, and the events.
- `docs/CLI.md`: `lahe library` and its verbs.
- `docs/diagrams/system_overview.md` and `docs/diagrams/session_ownership.md`: the shape.
- `skills/lahe/SKILL.md`: what an agent does with each request kind.
