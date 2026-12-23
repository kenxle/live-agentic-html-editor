---
read-when: Reviewing or merging slice SV4b (drawing and serving a page) of the TypeScript migration, or starting SV4c.
---

# SV4b: drawing a page and serving it

## Needs the orchestrator before the pull request

- **Rebuild `dist/`.** `src/contract/markers.ts` gained `RENDER_NOTE`, so `dist/lahe-layer.js` is now stale. It was not committed.
- **`origin/main` moved during the build** (PR #144, lost answers). A trial merge conflicts only in `docs/tests/index.html`, which `npm run docs:tests` regenerates. Nothing here was run against that main.
- **Security review reads** `src/server/sites/page-routes.ts`, `page-answers.ts`, `served-tag.ts` and the new `own-address.ts`.
- **Read the findings below.** One statement of the spec changes what the handled check does to a site (B66), and one is wrong (`readMeta`).
- **Run `npm run gate`.** It was not run here.

## Outcome

The seven SV4b modules are built under `src/server/sites/`, plus one the spec does not list (`own-address.ts`). The largest is 390 lines. `page_routes.js` (1,002 lines) and `rebuild.js` (329 lines) now only forward.

D1 to D5 are built. `overlay.js` is untouched: the tag now reads `pandoc`, `slow` or `failed`, and today's rail shows its one sentence for any of them. `projection.js` is untouched, so D9's timer guard is as it was.

## What a person or an agent will notice

- A finished drawing is shown even when the file has been saved again meanwhile (D1). This includes a drawing that finished before anyone asked for it.
- A document drawn plain because pandoc was slow is drawn again after half an hour, and an open page reloads onto it (D2).
- A page that is not there says "This file is not there right now" and asks again every 15 seconds. A file that is there and cannot be read is a 500, `could not read <name>` (D4).
- A save is no longer missed inside half a second or during a drawing of the saved copy, and a failing source is tried again after a change or a minute, not twice a second (D5).
- `helper.log` has the new words of section 7 of the spec.

Pictures of the D4 page from a real server, with a made-up folder: `shots/sv4b-not-there-light.png` and `shots/sv4b-not-there-dark.png`.

## Departures from the spec

| Departure | Why |
| --- | --- |
| An eighth module, `sites/own-address.ts` (100 lines): where a file's own page is, and which review holds a gone file | `page-routes.ts` was 475 lines, over the spec's 400 |
| `readMeta` is still exported, from `rebuild.ts` | `handled_check.js` and `review_many_sources.test.js` call it (finding 1) |
| `PageRender` has a `past` field | `filesOf` needs the count of links past the limit |
| `PageAnswers` has `bytes(type, body)` | A style, a font and the house style are sent from memory |
| `page-answers.ts` also exports `codeOf`, `isNotThere`, `couldNotRead` | D4's sorting of errors sits beside the answers |
| `drawSitePage` takes an optional `report` | The route logs the over-limit count, and must tell a failed write of the site's lists from a failed drawing |
| `markdown.ts` lost `prepare` | Only `stillDrawing` used it |
| `reviews.js` has a small `linkedFileOf` | `targetMtime` and `pageIsBehind` both need it |
| Lahe's own files have their own cap for log notes | `createPackagedFiles` takes a log, not the routes' note keeper. It shows only past 256 different lines |
| `log_caps_round2.test.js` and `markdown_style.test.js` are now empty stubs | Their one case moved, and no file may be deleted |
| `stable_addresses_sites.spec.js` expects the new heading | Listed in section 8 |

### Choices where the spec was open

- **"Slow again: still plain, and the time moves on"** (section 6). Read as: the time of the next try moves on. A plain page that replaces a plain one keeps the page's time, so an open page does not reload for nothing. The better drawing that replaces a plain one is one millisecond later, as B61 says.
- **`unreadable` and `too-old` pandoc** keep the tag value `pandoc`. Both mean "install pandoc".
- **Which write failed (D5).** "could not write the saved copy" when the error names a path in the copy's folder, or is `ENOSPC`, `EDQUOT`, `EROFS` or `EFBIG`. Anything else is "could not re-render".
- **A `HEAD` request** does not open the file, so an unreadable plain file still answers 200 to `HEAD` and 500 to `GET`.

### Test edits

Calls changed, expectations not:

| Test | Edit |
| --- | --- |
| `each_page_comments` | `registryEntry` to `registryFor` |
| `review_follows_document` | `movesFor` to `registryFor`; `pickReview` takes `{paths, real, mounted}` |
| `sites_binding` | `pickReview` takes `{paths, real, mounted}` |
| `sites_mappers` (3 calls) | `aliasesFor(registryFor(dir), site)` |

Listed in section 8: `choice_kernel` reads `served-tag.ts` (its title says so too); `pandoc_slow` expects the time of the version shown (2 lines); `pandoc.test.ts` expects `reason: "slow"`, `askAgainAt` and the new words; `sites_pages` expects the new heading; `pages_log_cap` and `mount_files` take `LOG_NOTE_CAP` from `log.js`; `review_many_sources` drops `ttlMs`.

## Findings

**About the spec**

1. **Section 1 says nothing outside `rebuild.js` uses `readMeta`.** `handled_check.js` and a test do.
2. **B66 ("it adds nothing to the site") is not today's behavior,** though it is not tagged New. Today `renderForFile`, which the handled check calls, adds the page's mounts and files. Built as written: the check now adds nothing, and `rebuild` uses `warmSitePage`, which adds. A page load still adds them, and the served-page comparison does not see a difference. This is the one change of behavior beyond D1 to D5 that I know of.
3. **Section 5, B73 names `write_command`.** Passing `false` in `rebuild.ts` or in the site drawing fails nothing there. `server/sites/rebuild.test.ts` and `sites_pages` catch them.

**Found while building**

- A write error with no path (a full disk on `sites.log`) was first reported as "could not read". Fixed and pinned.
- `pageTime` and `isBehind` look at the drawings made under review only. A read-only copy of a page does not move the reload check.

## What SV4c starts from

- `handled_check.js` is unchanged. It calls `rebuild.js` (`createRebuilder`, `refresh`, `waitsFor`, `readMeta`) and `page_routes.js` (`fileForPage`, `pairedPageFor`, `linkedFileForPage`, `renderForFile`), both now forwarders.
- `renderForFile` throws a `PandocPendingError` while the page is not drawn, with `stalled` as before.
- `createRebuilder` takes `{dir, log}` only. Its memory of what it drew and what failed is shared by every rebuilder in a process.
- `page-answers.ts`, `own-address.ts` and `page-render.ts` import nothing from the store's answer side.

## Section 5 rows of SV4b

Each change was made to the real module, the named tests run, and the file written back. Numbers are failed cases.

| Check | Change | Failed |
| --- | --- | --- |
| State folder as spelled and by real path (B84 7, 9) | both out | `sites_state_dir_hidden` 1 |
| The same, one at a time | spelled; real path | 1; 1 |
| State folder, for a copy (B86), new | out | `page-routes.test.ts` 1 |
| A link that leaves the base | base check out | `page_routes_carried` 1, `hidden_files_served` 1 |
| Secret paths | skipped | `mount_files` 3 |
| Only named files under a mount | skipped | `mount_files` 9 |
| Redirects from the registry (B90), new | request's query added | `page-routes.test.ts` 1 |
| Only a page load is redirected | always true | `each_page_comments` 1, `review_follows_document` 1, `comments_follow_move` 2 |
| GET and HEAD only | taken out | `sites_pages` 1 |
| A page with its own review keeps the linking tag out | skipped | `each_page_comments` 4 |
| Tag taken out, through a mount, new | file sent as is | `page-routes.test.ts` 1 |
| Tag taken out, on a copy, new | file sent as is | `page-routes.test.ts` 1 |
| Another review's tag left alone | skipped | `page_routes_carried` 1, `served-tag.test.ts` 1 |
| Framed only by itself | header dropped | `hidden_files_served` 1 |
| `cross-origin-resource-policy` | dropped | `sites_pages` 1 |
| `nosniff`, new | dropped | `page-answers.test.ts` 1 |
| `no-store`, new | dropped; dropped on a redirect | 3; 1 |
| Escaped text: gone path, unknown name, Library link, the copy's two paths, holder's title and link, own-review note | each dropped in turn | 1 each (`lahe-pages.test.ts`; the gone path also `sites_pages` 1) |
| Only Lahe's own saved page is written (B68) | comparison skipped | `sites_mappers` 1; `rebuild_not_the_agents_job` 0 |
| A notes page read without following a link (B73), in rebuild | `false` | `rebuild.test.ts` 1; `write_command` 0 |
| The same, on a served page | `false` | `sites_pages` 1 |

## Proof

One Linux machine, Node 24.24.0, Chromium, pandoc 3.8.3 (from pandoc's GitHub releases). Tests ran as root.

| Check | Result |
| --- | --- |
| `npm run gate:unit` before any change (`f7273a65`) | 4,998 tests: 4,979 passed, 2 failed, 11 skipped |
| `npm run gate:unit`, final code (`f507a288`) | 5,045 tests: 5,026 passed, 2 failed, 11 skipped; lint passed |
| The twelve browser specs of section 6, one command, final code | 67 passed, 0 failed, 1 skipped; 55 s |
| `npm run docs:tests` | run, committed |
| Helpers (`lahe.js serve`) before and after | 0 and 0 |

The same two cases fail before and after, both because root can read a file with no permissions: "a page that cannot be read once stable is tried again on the next call" and "fix round 1: an error while answering a style is a 404 and one helper-log line". The skipped browser case is `choice_style`'s, which runs only when asked for screenshots.

**Old against new** (`3f2c319c` against the branch), on the final code:

| What | Compared | Result |
| --- | --- | --- |
| Served pages, marked | 40 worlds, 32,280 requests (GET as a page load, GET as a fetch, HEAD): status, headers, body, site lists, log | same, but for D4's page on 6,360 answers |
| Served pages, pandoc | 12 worlds, 10,170 requests | same, but for D4's page on 2,070 answers |
| Drawing again, no save during a drawing and no half hour passed | 250 sequences, 3,345 asks | same at every ask |
| Drawing again, anything | 250 sequences, 1,757 asks, stand-in pandoc, set clock | 131 the same; 118 first differ by D1 and 1 by D2; 0 unexplained; the new side always ends on the latest version |

**Shown to fail:** sending HTML without the tab icon stopped the served comparison (world 0). Showing a drawing one version old as current stopped the drawing comparison (164 of 250 sequences).

**Cost,** synchronous file calls for one page load, old and new:

| Path | 100 paragraphs, 30 records | 10,000 paragraphs, 300 records |
| --- | --- | --- |
| HTML | 21 and 21, of them 4 file reads | 21 and 21 |
| Markdown already drawn | 143 and 143, 3 file reads | 1,223 and 1,223 |
| pandoc runs | 0 and 0 | 0 and 0 |

**The reload poll** was not counted. It does a fixed amount more for a rendered review: the saved copy is looked at on every poll (two `stat` calls for each source, where it was at most twice a second), and a drawn page is looked at once or twice more. Nothing grows with records or elements, and no browser code changed, so `large_review.spec.js` has no new case.

## Old test cases accounted for

5 listed for SV4b, 5 moved.

| Old file | Case, by line | New file |
| --- | --- | --- |
| `log_caps_round2` | 17 | `sites/served-tag` |
| `sites_pages` | 276 | `sites/lahe-pages` |
| `library_link_navigation` | 27 | `sites/lahe-pages` |
| `markdown_style` | 52 | `sites/rebuild` |
| `rebuild_not_the_agents_job` | 216 | `sites/rebuild` |

New test files: `page-render`, `site-render`, `rebuild`, `served-tag`, `page-answers`, `page-routes`, `lahe-pages` under `test/unit/server/sites/`, and `server_forwarders_sv4b.test.js`.

## Line counts

| Module | Lines |
| --- | --- |
| `sites/page-render.ts` | 257 |
| `sites/site-render.ts` | 108 |
| `sites/rebuild.ts` | 235 |
| `sites/served-tag.ts` | 106 |
| `sites/page-answers.ts` | 204 |
| `sites/page-routes.ts` | 390 |
| `sites/own-address.ts` | 100 |
| `sites/lahe-pages.ts` | 94 |

## Not run

- The full browser suite, Firefox and WebKit.
- `npm run gate` as one command, `check:layer` and `check:menubar`.
- macOS and Windows.

## Follow-ups

- The saved copy of a page drawn plain because pandoc was slow stays plain until its source changes. It did before. The served page is drawn again.
- The rail's two sentences (D3) go to slice B6.

## To delete at cleanup

- `test/unit/log_caps_round2.test.js` and `test/unit/markdown_style.test.js`, now empty stubs.
- `.tsbuild/` and `test-results/` in the checkout (gitignored).
- On the build machine, thrown away with it: the scratch folder (a copy of the old tree, the comparison, breaking, cost and picture scripts, logs), the installed pandoc binary, and the made-up folder shown in the pictures.
