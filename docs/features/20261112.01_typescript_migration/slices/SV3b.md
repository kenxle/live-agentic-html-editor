---
read-when: Reviewing or merging half SV3b (the site registry and Markdown pages, rebuilt under src/server) of the TypeScript migration.
---

# SV3b: the site registry and Markdown pages, rebuilt under src/server

## Needs the orchestrator before the pull request

- **D11 costs more than the spec says. Decide whether that is acceptable.** An older Lahe drops every linked file of a site on its first start, also when `sites.json` is good and up to date. It reads the last whole line as the whole entry, that line no longer carries `linked_files`, so it replaces the entry and writes `sites.json` again. Run here: the module from `1d1468f0` over files the new one wrote logged "1 name(s) were in sites.log but not yet in sites.json" and left `linked_files` empty. A linked file then answers 404 until the page that links it is opened again. It fails toward refusing, and no name moves. `server-sites.md` says it as it is. Built as B75 says.
- **D12 is not on this branch.** The owner has not answered, so `83366219` was reverted before the pull request, with its test file `cli_secret_unreadable.test.js`. A CLI secret that cannot be read is replaced, as today. If the answer is yes, `git revert` of that revert brings it back as its own small change.
- **`CLAUDE.md` was edited**, three file paths in the vendored-files paragraphs, as section 1 lists for SV3b. Nothing else in it changed.
- **SV3a shares `src/shared/manifest.js`.** This half changed only its three entries. `docs/tests/index.html` was rebuilt here too, so expect a conflict and rebuild it after merging.
- **On a Mac:** `npm run gate` (Firefox and WebKit with `gate:all`), and the two cases that only run on a case-insensitive disk (below). `check:layer` passes on the committed `dist/`; no layer file changed.

pandoc: the machine's own package (3.1.3) lacks an extension Lahe names, so every pandoc case skipped with it. The official 3.8.3 package from `jgm/pandoc` was installed, and every number below is with it.

## Changed in review

Read line by line against the old files, and by a security reviewer, who found nothing that blocks. Four points from that review:

- **A name could move to another folder.** If damage left only a name's list lines in `sites.log`, and `sites.json` was then lost, the next folder of that name got the old address, and the first folder's linked files. The old code recovered, because every link wrote a whole entry. Now such a name stays taken, and a start writes back to the log any name that only `sites.json` has.
- **A log that could not be read let new names be made,** as in the old code. Now none is made until it can be read, and each new `bind` reads again.
- **A pipe where a notes page was hung Lahe,** as in the old code. It is refused now.
- **Left as it is:** `place-beside.ts` looks at a copy and then reads it. Swapping the copy between the two needs write access to Lahe's own folder, and the link is refused at the next draw.

Each of the first three has a test that failed first. **D11 is accepted:** going back to an older Lahe drops a site's links until the linking page is opened again. It refuses, it never serves more, and no name moves.

On a Mac, after joining main: the changed unit files and those around them, 798 tests, 0 failed, 0 skipped, so the cases for a disk that ignores case ran. `check:menubar`, lint and `check:layer` pass.

## Outcome

Done. `sites`, `site_index` and `markdown` are rebuilt as strict TypeScript: eighteen modules under `src/server/sites/` and `src/server/rendering/`, as the spec names them. Each old path is a forwarder listed in the manifest. marked's type file is vendored (both SHA-256 values checked against `npm pack marked@15.0.12`), with the one lint exemption and its strictness fixture. The five calls that reached pandoc or a constant through `markdown.js` now go to their own modules.

## What a person or an agent will notice

- Drawing a page again writes only the page. Fonts, the diagram script and an installed style are left alone when they are there.
- A link planted where a font, the fonts folder or the script goes is refused.
- The diagram script is copied beside pages with a diagram, not pages that only name its file.
- An empty `sites.log` beside a `sites.json` that cannot be read makes the registry read-only, and it says so.
- A name whose log line could not be written is not kept, so both tries fail instead of one.
- A torn last line in `sites.log` is ended before the next line.
- A new link is one short log line.
- Only with D12, which is not on this branch: a CLI secret that cannot be read is kept, and `helper.log` says `the CLI secret in <path> cannot be read, so lahe commands are refused until it can`.

## Departures from the spec

1. **`markedBody` answers `{ html, mermaid }`, not a string.** Only the code renderer knows that a block was Mermaid. Searching the HTML would load the script for a raw `<pre class="mermaid">` an author typed, which today does not.
2. **`list()` answers in the order `sites.json` holds, not the `Map`'s.** A name made only of digits (a folder like `2026` directly under home) is first in the old order and was last in the `Map`'s. The comparison found it at sequence 31. One case pins it.
3. `markdown-source.ts` also exports `sourceFolder` and `ownMounts`, which `markdown.ts` and `artifact.ts` share, and `marked-body.ts` exports `titleHeading`, which `pandoc-body.ts` uses. The first two show on the forwarder. `assetPrefix` is `mountPrefix` of the source's folder, the same hash as before.
4. **The fonts folder itself is refused when it is a symlink.** The spec names a font and the script.
5. **A placed file is owner-only**, written as every file in the state folder is. `copyFileSync` gave it the vendored file's mode.
6. `parseEntry` reads a field of the wrong type as empty (a mount that is not text, a link list that is not a list). Unknown fields are kept, in place. Today such a value is passed on.
7. **Binding a new root takes 22 file calls, not the old 17.** Section 2 says "same"; ending a torn line (B67) opens and reads the log first. Measured on both.
8. `styles.ts`: the checked read now hands back the file's stat with its bytes, which `placeBeside` needs.
9. **A folder where `cli-secret` goes still fails the start.** As first written, D12 read it as a secret that could not be read, and `helper_starting.test.js` "a start that fails while reading frees its ports" then hung the unit gate. Only a file that is there counts now; one new case pins it. D12 was pushed before the gate showed this, so it was reverted and committed again whole instead of rewriting history.
10. (With D12 only.) `test/unit/cli_secret_unreadable.test.js` is a new file the spec does not list: D12's `index.js` half needs a running server, and a `.ts` test cannot import the helper.
11. Path fixes beyond the spec's table: `vendor/marked/README.md` also named `pandoc.js`, and `vendor/stclair-doc-style/README.md` named `static_servers.js` for code that is in `page_routes.js`.
12. `rewriteRelativeUrls` is no longer exported. Nothing used it.

## The spec, where it was wrong or short

- D11's effect on an older Lahe (first section).
- Section 5: `sites_binding` 181 does not fail when the state folder is compared as text, and `mount_home_boundary` 37 does not fail when `mountableDir` is skipped (it is the page server's own check). The new `site-entry.test.ts` cases fail on both.
- Section 6, `place-beside`: the listed cases did not catch "a copy this process never saw, of the right size, is trusted". Nothing failed with the byte comparison removed. A case was added.
- One thing left as it is, worth knowing: a name in `sites.json` whose entry does not parse, with no line in the log, is dropped at load and is then free. That is today's behavior.

## Can it fail

Each change was made in the new module, the tests run, and the line put back.

| Row | The change | What happened |
| --- | --- | --- |
| Which root may be a site (B60) | Compare the state folder's path as text | `site-entry.test.ts` failed (the state folder refusal). `sites_binding` did not |
| Mounts stay under home (B61) | Skip `mountableDir` | `site-entry.test.ts` failed (the mount case). `mount_home_boundary` did not |
| Only listed files are served (B76) | Answer `true` for a file in a mounted folder | `mount_files` failed 9 cases, lines 165 and 507 among them |
| A worktree looks back (B79) | Skip the look back | `worktree.test.ts` failed (the forged `.git` file) |
| A name never moves (B70, D8) | Treat an empty log as a new registry | `registry-files.test.ts` failed |
| A name never moves (B64) | Give a name again once its folder is gone | `sites.test.ts` failed |
| The secret file is owner-only (B81) | Write it with the default mode | `cli-secret.test.ts` and `sites_binding` V22 failed |
| A notes page is read from a real file (B83) | Open with no flag | `write_command` failed 1, `markdown-source.test.ts` 2 |
| Blocked links (B94) | Write the address for a blocked link | `markdown.test.ts` failed for both engines |
| The random marker (B95) | Match any marker | `pandoc-page.test.ts` failed (the faked link tag) |
| Relative addresses (B96) | Match `href=` without its quote | `pandoc-page.test.ts` failed (`href=` in prose) |
| The style id (B86) | Accept any text | `markdown-style.test.ts` and `frontmatter.test.ts` failed |
| Placing a file beside a page (B100) | Skip the look at the copy | `place-beside.test.ts` failed 5 |
| The same | Trust a copy by name and size | Nothing failed at first. With the added case, it fails |

## Proof

- **Baseline**, before any change: `npm run gate:unit`, 4,569 tests, 4,556 pass, 0 fail, 11 skipped, 2 todo.
- **Final** `npm run gate:unit`: 4,641 tests, 4,628 pass, 0 fail, 11 skipped, 2 todo. 3 minutes 58 seconds. Run as an ordinary user who owns the checkout.
- **Browser**, Chromium, one command: `markdown_render`, `markdown_pandoc`, `choice_style`, `markdown_style_file`, `style_switcher`, `linked_docs_rail`, `stable_addresses_sites`, `stable_addresses_mappers`, `review_follows_document`, `rebuild_not_the_agents_job`. 66 passed, 0 failed, 1 skipped, 3 minutes 8 seconds, on a bundle built from this code.
- **The real command**, on a temporary state folder: `lahe review` of a page with a callout, a link and a diagram printed its address; the page answered 200 with the callout, the script and the rail; the linked page and a font answered 200, an unnamed neighbor 404; the fonts and the script sat beside the written page. The helper was stopped by its pid.
- `lahe.js serve` processes: 0 before, 0 after.
- `npm run lint` and `npm run check:layer` pass.

## Old against new

The old modules from `1d1468f0` and the new ones, on the same input. The scripts are not in the repo. No difference except D11's log lines, and the order in departure 2, which was fixed.

| What | Count |
| --- | --- |
| Registry: random sequences of 40 calls on a made-up tree (clashing names, worktrees, a forged one, links) | 500 sequences, 20,000 calls, every answer equal |
| `sites.json` byte for byte, after each sequence | 500 |
| A registry rebuilt from each log alone holds the same table | 500 |
| Files the old module wrote, loaded by both, whole and from the log alone | 500 |
| Pages: every Markdown file under `docs/`, `skills/`, `test/fixtures/` and 6 made for it, with all 16 settings of `assetPrefix`, `note`, `readOnlyNote` and `noFollow`: `html`, `styleId`, `engine`, `note`, and the links registry | 475 files; 7,600 renders with marked and 7,600 with pandoc |
| Written pages: the answer, the page and every file beside it | 475 with each engine |

Shown to fail on a rule broken on purpose: leaving `created_at` out stopped the registry comparison at call 3 of the first sequence, and writing `<b>` for `<strong>` stopped the page comparison at its first file with bold text. The other two stops the spec names are SV3a's.

## File calls, before and after

| Path | Old | New |
| --- | --- | --- |
| A page load with nothing new, 1,000 links and 1,000 mount files | 0 | 0 |
| The first `listed` after a list changed, 1,000 links | 1,000 real-path calls | 1,000 |
| Asking again | 0 | 0 |
| Bind a known root | 2 | 2 |
| Bind a new root, at 10 and at 500 sites | 17 calls; 4,060 and 173,934 bytes written | 22 calls; 4,042 and 173,916 bytes |
| `load()`, 500 sites | 2 reads, 325,214 bytes | 2 reads, 316,196 bytes |
| `sites.log` for 50, 200 and 1,000 links added one at a time | 102,825, 1,446,700 and 34,835,500 bytes | 7,800, 31,400 and 158,000 bytes |
| Draw a page again | 26 calls, 207,527 bytes written, 112,868 of them fonts | 30 calls, 94,659 bytes, no fonts |
| The same with a diagram | 2,760,741 bytes | 95,650 bytes |
| The same with an installed style | 62 calls, 240,418 bytes | 62 calls, 94,708 bytes |
| marked, processor time at 5,000, 10,000, 20,000 and 40,000 lines (median of 3) | 51, 82, 119, 240 ms | 47, 90, 108, 226 ms |

The byte counts for names and paths differ from section 2 because the test folders do.

## Old tests

SV3b's 93 moving cases all moved, none was dropped, and the rest stayed, as section 6 maps them. Edited, as section 8 allows: `pandoc_slow.test.js` (the short limit is now set on the child process; the case took 2 minutes before the edit and takes under a second), and one strictness fixture row.

Six old files are emptied to their header because every case moved.

## Lines

| | Files | Lines |
| --- | --- | --- |
| Old | 3 | 1,497 |
| New modules | 18 | 1,703 |
| New TypeScript tests | 14, and `cli_secret_unreadable.test.js` | about 2,550 |

## Not run

- The full browser suite, Firefox and WebKit.
- `npm run gate` as one command, and `check:menubar` (needs a Mac).
- macOS and Windows.
- Skipped browser case: `choice_style.spec.js`, "V23 screenshots" (it only writes pictures).
- Skipped unit cases, 11, the same set as the baseline: two "a taken [::1] pages port / API port stops the helper from starting" and "V10: the helper serves on ::1 too" (no IPv6 loopback); five menu bar app cases, "every look and every change between looks", "while the stop hold stands", "a document opens only through the allowlist", "Hide exits with status 0" and "Stop writes the marker" (need a built app); "V18: a link spelled Todo.md" and the two "state folder is named in another case" cases (this disk is case-sensitive).

## Follow-ups

- The D11 downgrade, if it is not acceptable: an older Lahe can only keep links if whole lines carry them again.
- `lahe_render.lua` changed in comments only, which changes the key pandoc's output is kept under, once.

## To delete at cleanup

- `test/unit/sites_registry.test.js`, `sites_log_replay.test.js`, `markdown_render.test.js`, `markdown_links.test.js`, `tab_icon.test.js`, `pandoc_render.test.js`: emptied to their header.
- `.tsbuild/` and `test-results/` in the checkout (gitignored).
- In the build machine's scratch folder and temp folders: the comparison and mutation scripts, the smoke script and its folder, the downloaded pandoc package. The machine is thrown away.
