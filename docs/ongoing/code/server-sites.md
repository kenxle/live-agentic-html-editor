---
read-when: Changing a file in src/server/sites/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/server/sites/`: serving the pages a site publishes

This folder holds the server code that names a site, serves its pages and keeps the lahe script line in them. It holds `sites.ts`, `site-entry.ts`, `site-names.ts`, `registry-files.ts`, `worktree.ts`, `cli-secret.ts`, `site-index.ts`, `script-line.ts`, `heal.ts`, `name-server.ts`, `home-boundary.ts`, `addresses.ts`, `static-servers.ts`, `folder-pages.ts`, the modules that map an address to a file and a review, and the modules that draw and serve a page: `page-routes.ts`, `own-address.ts`, `page-render.ts` (described in [server-rendering.md](server-rendering.md)), `site-render.ts`, `served-tag.ts`, `page-answers.ts`, `lahe-pages.ts` and `rebuild.ts`. The old `page_routes.js` and `rebuild.js` only forward.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `script-line.ts`: the script line in an HTML file

The script line is the `<script>` tag that loads the review layer into a static page. Two programs write it: `lahe add` (`src/cli/commands/add.js`), and the server when it heals a page that a rebuild stripped the line out of (`heal.ts`). They must write the same line in the same place, so the placement logic lives in this one module and both call it. It used to live inside `add.js`, where nothing else could reach it. The tag's own text is `protocol.scriptTag`'s, and is not restated here.

Only Node runs it. It is not in the browser bundle, because only the server and the CLI edit files.

The old path, `src/shared/script_line.js`, is a one-line forwarder until the migration's finishing slice, so callers that are still JavaScript reach this module unchanged.

### Finding the line

`EXISTING_TAG` finds a tag by the `data-lahe-review` attribute, which only Lahe writes. The pattern uses a negated class (`[^>]*`) for the attribute list, which spans the newlines in the pinned multi-line form. That only works while no attribute value holds a `>`: `test/unit/protocol_wire.test.js` pins that the fallback `onerror` attribute has none.

`server/library/document-checks.ts` builds a global copy of the pattern from its `source` to scan every tag in a file. Everyone else calls `exec` on it, which finds the first tag.

### Where a new line goes

In order:

1. Just before the **last** `</body>`. Last, not first, because a page that quotes `</body>` in its prose or in a nested template still ends at the real one.
2. Failing that, just before the last `</html>`. A fragment with no body still has a document end.
3. Failing both, at the end of the file, on its own line. A fragment that something else includes is a real thing to review, and the line still runs there.

A closer inside an HTML comment, a `<script>` element or a `<style>` element is text, not the page's end. Counting one would put the tag inside a comment (the rail never loads) or inside a script string (the inserted `</script>` cuts the page's own script short). A comment or element that is never closed runs to the end of the file.

When the closer starts its line, the tag goes on its own line just above it, at its indentation. When other markup comes first on that line, as on a minified page written as one long line, the tag goes directly before the closer on the same line. The start of that line can be inside a `<style>` block, where the browser would read the tag as CSS and the rail would never load. That happened on the Herald wireframes (board row `LAHE-inject-minified-line`). Putting the tag on the same line also means removing it takes back exactly what was added.

The tag carries `defer`, so where it sits is about being easy for a person reading the file to see, not about when it runs.

`where` in the result is one of four phrases, and people read them: `lahe add` prints "The script line is in page.html, just before &lt;/body&gt;.", and the heal writes the phrase into the server log.

### Replacing and removing

Replace keeps the old tag's position and gives the new tag's later lines the indentation of the line the old one started on.

Remove matches with the same pattern, so the only tag it can take out is one Lahe wrote. The line's indentation and the newline that ends it go too, so no blank line is left behind. A tag that shares its line with other markup takes only itself.

### Known edges, unchanged

- A tag inside an HTML comment is still found by `EXISTING_TAG`, so `lahe add --remove` would take out a commented-out line.
- Placing a line at the end of a file that does not end in a newline adds one. Removing the line later leaves that newline, so that one case is not a byte-for-byte round trip.

## `heal.ts`: putting a stripped script line back

A rebuild regenerates a page's HTML, and the lahe script line goes with it, so the reviewer's page comes back with no rail. Telling agents to rerun `lahe add` after every rebuild did not hold: they forgot. A rule an agent has to remember is not a mechanism. The helper already stats each review's target about once a second for the reload trigger, so it is the thing that can notice the line is gone and put it back, and the page's own reload then lands on the healed file.

Five rules keep it from doing harm:

1. **Stable first, and never an empty file.** A build writes a file in pieces. Reading it mid-write would find no line in a half-written page and "heal" a file the build is about to overwrite. So a new mtime is looked at only after it has stood still for one poll interval (500 ms; the library polls once a second and the mtime read behind it is cached for 500 ms). An empty file is a build that has started and not written yet, however long it takes, so it is reported as no time at all and the open page stays put. The rename is what makes haste harmful: the build still holds the old file, and whatever it writes after the heal goes to a file nobody can see. For the same reason the file is looked at once more just before the write.
2. **Atomic write.** A temp file beside the target, then a rename, so no reader sees half a page and a crash leaves the original whole.
3. **Another review's line is not ours.** A file carrying a different review's line was re-attached on purpose (`lahe add --new`, or a second review). It is logged and left alone.
4. **No loop.** The heal's own write bumps the mtime once, and that bump is the reload the page is waiting for, so it is not suppressed. What is suppressed is looking at it again: the post-write mtime becomes the baseline.
5. **A served page is never healed.** When a site serves the page, its script line goes into the HTTP response, so writing it into the file would put a review id and a per-review token into the reviewer's working tree. That tree is usually a git checkout; `git add -A` commits both, and a deployed copy then loads the review rail for every visitor. The question is asked before the file is read, because a served page never needs reading.

Everything fails soft. This runs under a route the reviewer's page depends on, and a page that cannot poll is worse than a page missing its rail. A write that fails is reported once and not retried until the file changes again, so a file nothing can write does not fill the log once a second.

Only `.html` and `.htm` files are healed: the pages `lahe add` writes a line into. A dev-server review records a folder, never a file, and a printed-snippet review records a template in the application's code, which `add` refuses to edit and so does this. `fileMtimeIso` answers only for a regular file for the same reason: a folder's mtime moves on every `npm install`, checkout and stray `.DS_Store`, and stays still when the page itself is edited, so the reload fired on churn and never on the change it exists for.

The fallback copy of the built layer beside the page is refreshed exactly as `add` refreshes it, because that is what the line's `onerror` loads. A missing bundle is not a reason to leave the page without its line, so the copy is best effort. The healer is handed the bundle's path rather than knowing where the repo keeps it; `manifest.BUNDLE_OUTPUT` is the one spelling until the manifest goes.

## `name-server.ts`: answering `.lahe` names

`lahe install --lahe-names` writes `/etc/resolver/lahe`, which sends every `.lahe` lookup on the Mac to 127.0.0.1 at the port `install.json` records, and this module answers them.

It answers as little as it can. A name under `.lahe` gets 127.0.0.1 or ::1, marked authoritative; another record type gets no error and no answer; anything else, the bare `lahe` included, gets REFUSED; a packet that is not one well-formed standard query gets nothing at all. It only has to make `<name>.lahe` reach this computer. The helper still checks every Host against its registry, and refuses `.lahe` Hosts until it has proved this server is what answers `.lahe` lookups here (`addresses`). That proof is why the server reports each name it is asked.

It binds 127.0.0.1 only, never another interface. A compression pointer in a query's name is refused rather than followed: a query never needs one, and following one is how a parser is made to loop.

## `home-boundary.ts`: what Lahe may serve at all

A site or a mount serves only what is under the home folder by its real path, and never the places credentials live (`SECRET_PATHS`). It is asked when a link makes a mount, when the registry takes one and when a file is served, so a folder that moves outside later serves nothing. Hidden folders are ordinary: worktrees live in them. Where the secret paths lead is kept for a minute because resolving every one of them for every request was measurable; their plain spelling is compared every time.

The file types that count as a page or as Markdown are spelled here too, because the answer to "what may be served" and "what a link may point at" share them.

## `addresses.ts`: proved, not assumed

`lahe install` can set up two things: a forward from port 80, so addresses lose their `:1483`, and `.lahe` names. Either can stop working later (another program takes the port, a VPN changes the resolver) with nothing in `install.json` to say so. So at start and every five minutes the server asks itself: through port 80 for a random path, and the system for a random `.lahe` name. Only its own listener, or its own name server, seeing that exact value counts. The printed ending is always `.lahe.localhost`; `.lahe` is an alias a person may type, so only the port changes.

**Slow is not no.** A Mac at a load average of 60 can take longer than any limit. A port 80 that was proved stays proved through two silent checks, because the cost of being wrong is one address that does not load, and the cost of a flap is every address changing. A check that got no answer runs again in 30 seconds, then 1, 2 and 4 minutes.

**`.lahe` works the same way.** While it is on, requests for `.lahe` hosts are answered; if some other resolver answers those names, a web page can point one at this computer and talk to Lahe as if from inside (DNS rebinding). So a check that is refuted turns it off at once. A silence refutes nothing. One used to turn it off too, and every open `.lahe` page then said that it was not registered, because the computer was busy. Three in a row turn it off. That is about a minute and a half, and longer when port 80 has been silent too, because the two checks share one waiting time: ten minutes at most.

**A proof outlives a restart, once** (`kept-proof.ts`). Without that, every restart refuses the open `.lahe` pages until the first check has ended, which is seconds on a busy computer. A new server believes the last one when that one proved it itself, for the same port of the name server, and Lahe's marked resolver file is still in place and still names that port. The first check confirms it, and any other outcome, a silence too, ends it. That check waits for the one of port 80, so it can take thirty seconds. A server that only believed does not hand the belief on: otherwise a server that crashes again and again would never have to prove anything. What this gives away: if `.lahe` was sent elsewhere while the server was down, and Lahe's file was left as it was, whoever answers `.lahe` now is let in for those seconds. On a Mac that takes the admin password. On Linux it also happens when the computer stops using systemd-resolved, because the file stays and nothing reads it.

The two test settings count only for a state folder under the temp folder.

**A lookup cannot be cancelled,** and it runs on one of Node's four worker threads. So while one that ran out of time is still going, no second one is started: four stuck lookups would stop every file read in the server.

Each check is one promise that settles on the first of arrival, refusal, the deadline and `close`, so a program on port 80 that never finishes its answer cannot stop the checks that follow.

The deadline timers never hold the process open.

## `static-servers.ts`: records of the retired page servers

Before stable addresses, each reviewed folder had a server of its own on a random port, and a record under its session. Nothing starts one any more. The records are still read, because old comments carry those old addresses (`old-origins.ts`), and the Library shows what an old review was served from. On start, a process a record names is stopped, but only when it proves it is that process: the system reuses pids. A process that does not answer in five seconds is left, with its record open, for the next start.

The walk over the records comes in slices (`recordsInto`), so the server answers `health` while it starts. With a map the caller keeps, a session whose folder has the same modification time and inode as last time costs one `lstat`. Closing a record writes beside and renames, which changes the folder's time, so a kept answer is never stale after it. [PERFORMANCE.md](../PERFORMANCE.md) has what this cost before.

One coverage rule, one place: a file is covered when it, or its real path, is a record's root, its logical root (the spelling before the real path was taken) or a mount, or sits under one. The caller resolves the file once (`spellingsOf`) and asks every record.

## `folder-pages.ts`: the page a folder opens at

Only the folder's own pages. A page three folders down would be served at an address nobody would guess, and a project with a built page somewhere inside would stop being opened as an app. `lahe review` and the Library's Open must agree, so both ask here.

## `sites.ts` and `registry-files.ts`: one name per folder

A site is a folder or one notes page, and its name is the browser's origin for it. The original design is in `20261011.02_stable_addresses`.

**One writer.** Only the server writes the two files. `lahe status` reads them and repairs nothing.

**Never started empty.** `sites.json` is a copy of what `sites.log` says. A registry started empty by mistake would give an old bookmark's name to whatever folder asked next, so when neither file can be read no name is made. An empty log beside a broken `sites.json` is that case too. So is a log that is there and cannot be read beside a good `sites.json`: the log may hold a name `sites.json` does not have yet. `bind` reads both files again before it refuses, so one failed read does not last until a restart.

**A name is taken as long as any line tells of it.** A damaged log can hold a name's list lines and not its whole line. The folder is then unknown, but the name is not free: the next folder would get the old bookmark, and the first folder's linked files with it.

**The log is made whole again at the start.** A name that `sites.json` has and the log lost gets a `restore` line, with both lists, all in one append. Without it, losing `sites.json` later would lose the name.

**Log first.** A crash between the two writes leaves the log ahead, and the next start catches up. The change shows in memory only once its line is written: a name kept in memory with no line was answered as a known site and gone at the next start. A line torn by a crash or a full disk is ended before the next is added, so the next name is not glued to it.

**The two lists are logged as they grow.** A site's mount files and links can be thousands. Writing the whole entry for each new link made 1,000 links cost 35 MB. Each change logs its new paths, and a reader joins them with what every earlier line and `sites.json` hold, so both lists only ever grow.

**Going back to an older Lahe drops links.** An older Lahe takes a whole line as the whole entry. The shorter lines carry no `linked_files`, so on its first start it writes `sites.json` without the site's links, also when `sites.json` was good. A linked file answers 404 until the page that links it is opened again. Mount files are not affected.

**An entry is one object.** Page serving keeps it, and `listed` and the index are kept against its properties. Replace a property; never the entry.

**The order is `sites.json`'s.** The table is a `Map`, and `list()` answers in the order the written object has, which puts a name made only of digits first.

**Same file, same address.** A file reviewed on its own goes into the deepest folder site that holds it, so a file under a reviewed folder never gets a second address.

**What a record may hold.** A field of the wrong type in a file changed by hand is read as empty and never passed on.

## `worktree.ts`

A worktree's `.git` is a file anyone can write. Without git's own back-link, a folder could name any path as its main checkout, and the read-only fallback would serve files from there. The main checkout and the admin folder are kept because a review follows its document out of a removed worktree, and "removed" is judged by that admin folder.

## `cli-secret.ts`

Only a process that can read the state folder can name a folder to serve. The server reads the file again when it changes, which is how the menu bar app recovers from a new secret.

## `site-index.ts`

A computer holds thousands of sites, and these questions run many times for one request, so none walks the list. The rules (deepest root, the page's own site first) stay with the callers, which apply them to the few sites named. A path is cut from the text as given, not by `path.dirname`, so one that is not normalized gets the answer the comparison would.

## `site-registry.ts`

The server puts its registry here once its pages port is bound, and takes it out on close. Code that maps a page to a file asks here by state folder. A command has none, and reads one off disk, which writes nothing. A state folder is keyed by its real path, kept once it resolves, because this is asked on every request.

## `page-paths.ts`: what a request path names

A site is what one page server used to serve, and paths under it are the paths that server had. Only the origin changed, so every old link and recorded path works. A path is refused for a dot segment as sent, an encoded slash or backslash, a bad escape, or a NUL or backslash after decoding. A mount is served only under its literal prefix, and only while its folder is under home, whatever `sites.json` holds. A check by spelling does not replace one by real path: the callers check the real path too.

## `recorded-files.ts`: what a review recorded

Targets are `target_paths` plus `target_path`; sources are the Markdown ones among `source_path` and `source_paths`. Anything that is not text is left out. A review with sources is served from their folders, any other from its targets. What is worked out from a frozen `meta.json` is kept with it, so a page load resolves no path of a review that cannot match.

## `gone-worktree.ts`: the main copy of a removed worktree's file

When a worktree is removed, a file in it is the same document as the one at the same path in the main checkout. The pair was recorded and checked against git when the site was made. A worktree that only moved is not gone, so git is asked. The checks, in order: the root is not on disk; git agrees; the main checkout's real path is the one recorded, its `.git` is a folder, it is under home and is not home, and it is outside the state folder; the matching root is inside it, outside the state folder and of the site's kind; the copy is a regular file inside that root and outside the state folder. The state-folder check on the main checkout is covered again by the one on the matching root; both stay.

Whether a root is there is asked once per turn of the event loop. The other checks are kept ten seconds, for 512 sites at most. Only a path under a gone root is looked at on disk. Nothing is moved in the stores: the answer is worked out each time.

## `moved-page.ts`: a page that moved

A page is gone when nothing is at its path, or its real path is outside every site that holds the path. It is paired inside its own review only, by an old link left behind that leads to a later page, or by being the one later page of its name. Two of a name pair with neither. The new file must be a regular file, outside the state folder, under a site's own root: a mount does not count. The answer is kept for the turn, because a records read asks again for every record.

## `old-origins.ts`: addresses from before stable addresses

Comments from before stable addresses name `http://127.0.0.1:<port>`. The path is the same, so an old origin is all an alias is. It comes from the server's own records, never from a page. The records are read once in a server's life. Ports were used again, so an old address counts only for a server that served this review's own folders. At most sixteen origins, the newest ports first. `aliasMap` runs on every `review.read`, and a state folder holds thousands of sites, so a site with no old origin costs one look-up and, once built, it asks the disk nothing.

## `page-files.ts`: an address to its file

A file's site is the notes page that is the file, else the folder site with the deepest root above it, else the first site that mounts a folder above it. Taking the first site in the list let a docs site that linked into another folder claim that folder's pages. A linked page's file comes from the server's own mount lookup, never from the page or the record.

## `file-review.ts`: one review per page

A file recorded by a review is that review's. Then the folder review it sits in, then a review that linked to it. Newest is the later of created and served; equal times go to the higher id, because folder order differs between systems. Two reviews on one file after a move are judged by which holds comments, so opening an empty one never takes the page from it. `lahe review`, the Library and the page ask here, so they agree. A link alone never claims a file: the link table is written from page content. An `--only` review answers on no page it did not record, and its Origin check refuses the site's other pages and its link table.

## `page-records.ts`: what a page is shown

This review's committed records, under any address the file had, and committed records from other reviews that answer on this site. Another review's group has a title, an agent's name and a key that means nothing outside the answer: never a review id, a session id or a draft.

## `named-files.ts`: the files a finished page names

It reads the finished page, not the source, because what the browser will ask for is what has to be served, from both renderers and from raw HTML. Links come first, so the ones kept under the limit of 256 are the ones the link writer kept. A stylesheet is read one level deep, and only up to 512 KB. A file is named only when it is a regular file inside its own mount by real path and is no secret path; a linked HTML page brings files from its own folder only.

## `page-routes.ts`: one request

A site is what one page server used to serve, and paths under it are the paths that server had. Only the origin changed, so every old link and recorded path works.

The checks run in a fixed order, and the order matters: names first, then where the path lands, then the file's real path, then what may be served. A check by spelling does not replace one by real path. The state folder is refused though no root may be inside it, because a root above it would reach every token. Hidden files are served like others. A request makes no name and changes no review; it may add the mounts, files and links of the page it drew.

| Step | When | Answer |
| --- | --- | --- |
| 1 | no site by this name | Lahe's own files, else 404 with the unknown-name page |
| 2 | not GET or HEAD | 405 |
| 3 | the address does not start with `/` | 400 |
| 4 | the path is refused (`decodePath`) | 404 |
| 5 | one of Lahe's own files | it |
| 6 | the path lands nowhere (`locate`) | 404 |
| 7 | no candidate, or in the state folder as spelled | 404 |
| 8 | the file is not there | a mount: 404. Else its copy or its new address, else 410 |
| 9 | the real path leaves the base, is in the state folder or is no file | 404, or a page load of a moved page goes to the new address |
| 10 | a secret path, by real path | 404, one log line |
| 11 | a mount, and no page of the site names the file | 404, one log line |
| 12 | a mounted page with a review of its own | a page load: its own address. Else read-only, its review tag taken out |
| 13 | Markdown | the drawn page |
| 14 | HTML | the page with its review's tag |
| 15 | anything else | the file |

A mounted file is somebody else's folder. It is served only when a page of the site names it, and it carries a rail only when a review linked it. A linked page with a review of its own shows no rail there, so a new comment is never filed in the wrong review.

Every redirect is built from the registry and the file's path. Nothing from the request goes into it.

**Not there is not gone.** A build that empties its folder first has no page for a while, and longer on a busy computer. The page says what is known and asks again every 15 seconds. Only "no such file" and "not a folder" count as not there. Any other error in looking or reading is a 500 that names the file and logs once, so a permission or disk fault is not mistaken for a move. A plain file is opened before the answer starts, so the same rule holds for it.

`own-address.ts` answers where a file's own page is: the deepest site that holds it, whether a review of its own answers there, and whether a gone file's review followed it. It is apart from the request so each of them is one lookup.

## `served-tag.ts` and `page-answers.ts`: what is sent

The tag goes into the answer and not into the file, so no review id or token lands in the reviewer's folder. The library comes from the page's own address, which cannot be down: it just answered. Another review's tag in a file was put there on purpose.

Every answer is `no-store`, may be read only by its own origin, and may be framed only by itself. A reveal.js speaker-notes window frames its own deck, which is same-origin; any other page framing a reviewed page, and its token, is refused. Only that one directive, so a page's own policy is untouched. A CSV or TSV is sent as plain text: browsers download `text/csv`, and a reviewer following an evidence link wants to read the rows.

Lahe's own files (the library, the house style, fonts, the diagram script, installed styles) come from the clone or the state folder, before anything in the served folder is looked at, on every name, known or not.

## `rebuild.ts`: drawing the saved copy

An agent that edits the Markdown and does nothing else used to leave the page as it was, and then the reviewer's edit disappeared. So the server draws the saved copy itself, when it is asked, with the same function `lahe review` uses. A look when asked and not a watcher: two looks cost nothing, and a watcher has a life of its own to manage. Nothing here may cost the reviewer their poll. Only Lahe's own saved copy is written, matched by its exact path; any other file belongs to someone's build.

A copy this process drew is current only while the source has the time and size it was drawn from, so a save during the drawing is drawn by the next ask. A copy another process drew is current when it is not older than the source. A draw that failed is tried again when the source changes, or after a minute. There used to be a half second in which a second ask got no look, which lost a save and judged a fix inside it "not on the page".

## `page-times.ts`: what makes an open page reload

The page asks once a second for the time of its file and reloads when it moves. A look when asked and not a watcher: one stat is nothing, and a watcher has descriptors, renames and restarts to manage.

A folder's own time is no use: it moves when a stray file appears and stands still when a page's text changes. So the page's own file inside the folder is looked at, strictly inside it. A folder page and a linked page never get a script line written: theirs goes into the response, and writing one would put a review id and a live token into the reviewer's own files.

The saved copy is drawn before the time is read, or the page polls once more before it reloads and shows one beat behind. While a copy is still being drawn, the time is the version the page already shows.

A recorded page's answer is kept half a second, keyed by the list of pages and the asking page: with one slot for each review, two pages of one folder read each other's answer.

`null` means "say nothing": no record, no file, or several recorded pages and no one that fits the path. A wrong time reloads a page for another page's write.
