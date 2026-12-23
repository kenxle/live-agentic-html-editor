---
read-when: Changing how the rail follows a reviewer through a folder of pages.
---

# The rail should follow the reviewer through a folder of pages

Board row: `LAHE-static-site-folder` in `docs/BULLETIN.md`. Written 2026-09-16 after an agent reviewing a set of wireframe pages found the rail only on the page it had enrolled, and worked around it by enrolling every page one at a time. Ken read the first draft of this page and left notes; this is the rewrite with his decisions folded in. It is built; since stable addresses (2026-10-11) the helper serves the folder itself, and "Stable addresses" at the end says what that changed.

## What happened before this was built

- A review remembers the exact file paths it was pointed at. The page server then put the rail into a response only when the requested file was one of those paths. Any other file under the same folder is served plain.
- `lahe review <folder>` does not mean "review these pages". A folder target falls into the app-in-dev row, which is built for a running app: it registers the app's origin and prints one script line for you to paste into the app's shared template (a Rails or Next layout), the one file every page is rendered through, so one paste reaches every page. A set of wireframes is separate HTML files with no shared template. There is no single place to paste the line, so that row leaves you pasting it into every file by hand, or doing nothing.
- One review can already span pages. Items carry the page they were made on, the rail shows each page only its own items, and `review.json` lists them all.

## Why per-page enrollment is the wrong answer

- A page nobody enrolled has no rail, and the reviewer only finds out by clicking through to it.
- A page added to the folder after enrollment is missed.
- It is a loop the agent has to remember to run. Today's run enrolled 82 pages as 82 separate reviews, and a similar run on Sep 9 made 139. Each one is a folder on disk with its own log, and 166 of the 384 reviews on this machine never received a comment.

## The rule, decided

**Anything our own static server serves gets the rail.** Ken's words while reading: this is our server, made for document review, so everything coming through it should be editable. A dev server someone else runs is different and keeps its row. Our server has no such excuse.

This replaces the "which pages get the rail" question in the first draft. Options A and B both tried to answer it by enrolling pages, one by folder and one on first visit. Neither is needed.

## What changes

- **The static server injects into every HTML file it serves**, not only files recorded as review targets. A Markdown file under the root gets the same: a redirect to its own review's page when that review is live in this session, otherwise the root review's rail. Everything else the server does stays the same. It stays read-only against the review store.
- **Which review an item lands in.** The script line the server injects names a review id and token. For a page no review recorded, the server uses the newest review whose served folder is this folder, "the review this folder was opened for". No enrollment, no write. The item's own event carries the page path, and that is all the rail and `review.json` need to group by page.
- **`lahe review <folder>` for a folder of HTML** starts the static server on that folder, creates one review for it, and prints the folder's index (or the first page) as the open link. It stops falling into the dev-server row when the folder holds HTML and no `--origin` was passed.
- **Docs:** a new row in the serving table in `AGENTS.md`, the lahe skill, and `docs/CLI.md`. The contract text does not change; it is about replies, not serving.

## What stands from earlier decisions

- **Comment threads stay page specific.** Ken: "those decisions stand." A page shows its own items. A "see all pages" view in the rail, so a reviewer walking a folder does not think their comments vanished, is a possible follow-on and not part of this.
- **`--source` for build output** keeps working exactly as it does now.

## Why the first draft's Option B was risky, in plain words

Today one program, the helper, writes a review's files, and the static server only reads them. Option B would have had both writing the same file. If they write at the same moment one overwrites the other, so a page the server just added could vanish when the helper saved a second later. Avoiding that means a lock, or routing the write through the helper, which is more machinery. The rule above needs no write at all, so the risk does not arise.

## Follow-ons Ken wants recorded

- **A folder of Markdown, or a mix of Markdown and HTML.** A future agent will try it. Wanted, not out of scope; a separate piece of work once this lands, because Markdown pages are rendered into LAHE's own artifact folder rather than served from the source folder.
- **The wireframing skill needs firmer guidance** on how it lays out a set of pages, regardless of how LAHE serves the folder. Ken: "the wireframes have been kind of all over the place every time they get generated." Its own board row, `LAHE-wireframe-skill-guidance`.
- **A see-all view** of every page's items in the rail (above).

## Linked documents (2026-09-28)

The rule now reaches documents a reviewed Markdown page links to in other
folders, served under `/.lahe-source/<hash>/` mounts. Spec:
`docs/features/20260922.02_linked_docs_rail/01_spec_linked_docs_rail.md`.

- The helper records which review's page linked to which file
  (`linked_files` on the site, in `sites.json`). `lahe review`, the helper's
  re-render, and the render of a linked page all write it.
- A linked file carries the newest linking review's rail. There are no
  redirects between pages. A chain (hub
  links B, B links C) rides the hub's review.
- Only recorded link targets get the rail, never their neighbours. An `--only`
  review keeps its links read-only.
- A notes page from `lahe write` is outside all of this. Its own address serves that page and nothing else, so no folder, link, or mount rule applies (`docs/ongoing/FREE_WRITING.md`).
- Hidden (dot-prefixed) files and folders get no special handling beyond the
  secret paths below: the served folder serves them like any other file, a mount
  serves one once a page links to it, and a link to one translates like any
  other link. Worktrees usually live in hidden folders
  (`repo/.claude/worktrees/<name>/`). What bounds a request is containment: a
  path, or a symlink, that resolves outside the served folder or the mount is
  refused, a mount must be under the home folder, and nothing inside the state
  folder is served. Lahe's reserved names are never read from the folder.
- A link into the site's own folder, or into a folder the site already serves,
  reuses it. Any other folder becomes a new mount, and the number of folders a
  page links into is not limited. What a render is limited in is files: one
  page may name at most 256 distinct files under mounts (`FILE_LIMIT` in
  `src/server/rendering/markdown-links.ts`), counted whether the site lists them already
  or not, so a page past the limit stays past it on every reload. A link past
  the limit renders as plain text with a title saying the page links too many
  files, and the helper log names the page once. Specs:
  `docs/features/20261019.01_link_folder_cap/01_spec_link_folder_cap.md` and
  `docs/features/20261019.03_linked_folder_scope/01_spec_linked_folder_scope.md`.
- A mount serves only the files the site's pages link to, plus the images and
  other files those pages show, read-only. It does not serve the rest of its
  folder or its subfolders, even when the folder is home: one link to
  `~/todo.md` serves `~/todo.md` and nothing else under home. The list is
  `mount_files` on the site's entry in `sites.json`, beside `mounts`. Every
  rendered Markdown page, with a rail or read-only, saves what its finished HTML
  names under a mount (`filesUnderMounts` in `src/server/sites/named-files.ts`)
  before the response goes out: links, images, `srcset`, raw HTML, from marked
  and from pandoc. So a chain of linked pages keeps working, hop to hop, and a
  linked page's own images are served. A `linked_files` key is served too, so
  sites from before the list keep working with no migration.
- A linked HTML page brings the files it names (`href`, `src`, `srcset`, CSS
  `url()`, and `url()` inside its stylesheets, one level deep) from its own
  folder and its own mount only. A name that points at another mount, or above
  the page's folder, is not listed. A file a script loads while the page runs,
  such as a dashboard fetching `data.json`, is not named in the page and answers
  404. Open that page at its own address with `lahe review <page>`, which serves
  its folder.
- Secret paths are refused everywhere: `~/.ssh`, `~/.aws`, `~/.gnupg`,
  `~/.config/gh`, `~/.config/gcloud`, `~/.netrc`, `~/.git-credentials`,
  `~/.npmrc`, `~/.kube`, `~/.docker` and `~/Library/Keychains`, and everything
  inside them (`isSecretPath` in `src/server/sites/home-boundary.ts`). A link to one
  renders as plain text, the list never holds one, and a request for one answers
  404 from a mount and from a site's own root, including a site rooted at home.
  The list is short on purpose; adding a path is a one-line change.
- The two refusals sit in `handle`, by real path, before the redirect to a
  page's own review. They are not in `locate`, which the helpers that map a
  comment's address back to its file also use. A refusal writes one helper-log
  line naming the file and the site.
- The list only grows: a link removed from a page leaves its file on the list,
  the way a mount stays. Rebuilding a site's list from a fresh walk is board row
  `LAHE-linked-files-rebuild`. `sites.log` carries only the paths each change
  adds, on `mount-files` lines, never the whole list; a reader joins them.
  Paths are real paths from `fs.realpathSync.native`, the call a request uses.
- If no review answers for a page, the helper serves it without the rail. Nothing
  is created.
- The helper, not the page, names the file an item was made on: review.json's
  `linked_file`, the reload stat, and the handled check all use the same mount
  lookup (`linkedFileForPage` in `src/server/sites/page-files.ts`).

## Before building

- Write the tests first: a folder of three linked pages, `lahe review <folder>` once, load each page through the server, the rail is present on all three; comment on page two, the item carries page two's path and lands in the folder's review; a page added to the folder after the review was opened also gets the rail; a page that already carries a LAHE script line for a different review is left alone (the existing rule).
- The serving table changes, so `AGENTS.md`, the skill, and `docs/CLI.md` change in the same commit.
- Two independent review passes on the diff before merge, and Ken sees the result on a page.

## Progress

- 2026-09-16: first draft with three options. Ken reviewed it and set the rule: everything our server serves gets the rail. Rewritten around that. Waiting on his go to build.
- 2026-09-16: built on branch `worktree-agent-a1170b7ccd8908d33`, tests first. The static server now serves the rail on every HTML file it hands out: a recorded target keeps its own review, and a page no review recorded rides the newest review of this server's own agent session rooted in this folder. Nothing is written to the review store to make that happen. `lahe review <folder>` is a static site when the folder holds at least one `.html` file of its own and no `--origin` was passed; it starts the server on the folder, mints one review for it, and opens `index.html` or the first page in name order. `target_paths` holds the folder alone: one entry, one meaning, and the same shape the dev-server row has always recorded, so heal.js and the reload poll already handle it. The cost, written down in `SERVING_ARCHITECTURES.md`: a folder review does not auto-reload the reviewer's page, because a directory's modification time is not a fact about any page in it. Docs updated in the same pass: the serving table in `AGENTS.md`, the lahe skill, `docs/CLI.md`, and a variation section here. Not yet reviewed, not merged.
- 2026-09-16: Ken overruled the narrowing the security pass asked for, and set the rule himself: "if you can navigate to a page from where you currently are, and you currently have the lahe editor, it should follow you across anything you click on... if you want to isolate a single file because you know other things around shouldn't be in there, that should be an option." So the rail follows the reviewer on a single-page review too: its server is rooted at the page's folder, and every page in that folder carries the rail. The isolation case is `lahe review <page> --only`, which records `only_recorded_pages` on the review; the static server never borrows an isolated review for a page it did not record. The narrowing goes one way: the helper route accepts it as true and never as false, because widening a review back out is what a leaked token would ask for. `lahe review` prints the served root and `lahe status` says `scope: only this page`. The nesting fix stands, restated as "a review answers for the folder its own server is rooted at", so two reviews nested one inside the other still do not reach into each other.
- 2026-09-16: two review passes came back (code lead and security) and the findings are fixed on the same branch. The every-page rule is now scoped to a review whose target IS the served folder, which closes two holes: a nested review taking over its parent's pages, and `lahe review ~/Desktop/x.html` handing a live token to every HTML file on the Desktop. A review of another agent session no longer answers for anything, recorded target or not. Auto-reload was built rather than documented away: a folder review stats the page the poll names, resolved under the folder, so its pages reload like single pages and one page's edit never reloads another; nothing is ever healed into them. The unbacked-server log line no longer fires for pages under a mount, `lahe status` reports a third value, `unserved`, for a folder review whose server is gone, `lahe review` prints the served root, and the helper log says so when a page recorded on its own keeps its own review while the folder review takes the rest. A one-sentence residual was added under D11 in the architecture doc: a folder review's token is readable on every HTML file under the served root.

## Stable addresses (2026-10-11)

The helper now serves every page itself, at `http://<name>.lahe.localhost:1483/<path>`
(`docs/ongoing/SERVING_ARCHITECTURES.md`, "Stable addresses"). The rule on this
page holds, with three changes:

- **No session filter.** Which review answers on a page is the same rule,
  without "of this session": the review that recorded the file, newest first;
  else the newest review whose served folder is this folder and is not
  `--only`; else the newest review that linked to the file. "Newest" is created
  or re-served most recently, and `lahe review` and the Library's Open re-serve.
- **No redirects.** A linked document, or a Markdown file beside a reviewed
  page, opens where the link points and carries the rail the rule gives it.
- **A folder of Markdown works.** A Markdown file in a reviewed folder is
  rendered from its source on request, like any Markdown page.
