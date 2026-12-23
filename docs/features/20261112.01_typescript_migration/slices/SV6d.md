---
read-when: Reviewing or merging slice SV6d (the Library page is sent only what changed) of the TypeScript migration, or starting SV7.
---

# SV6d: only what changed

## Needs the orchestrator before the pull request

- **Rebuild and commit `dist/lahe-library.js`** (`npm run build:layer`). The committed one is stale, so `check:layer` fails until then.
- **Read line by line:** `src/server/library/list-answers.ts` (security review) and `src/browser/library-page/held-list.ts`. `list-answers.ts` is the spec's code with its header. `held-list.ts` differs (departure 1).
- **D12's sentence is the owner's.** It is alone in `22eb1432`, the last code commit, with its page test, its browser case, the screenshots and the regenerated `docs/tests/index.html`. Reverting that one commit holds it back.
- **Run `npm run gate`,** and on the Mac: Firefox, WebKit and `check:menubar`.

## Outcome

The four steps of section 11 are done. The page sends `?since=<stamp>`, the server answers with what changed, and the page holds the list and keeps the cards of sessions that did not change.

| Commit | What |
| --- | --- |
| `07a40f83` | Step 1: `library-changes.ts`, `list-answers.ts`, `held-list.ts`, their random runs; `catalog.ts` sorts with the shared order (W6) |
| `54221ef7` | Step 2: the actions answer bytes, the route reads its query, `docs/CONTRACTS.md` |
| `5e65f4a4` | Step 3: the page, and the docs |
| `22eb1432` | Step 4: D12's sentence |

## What a person or an agent will notice

- An open Library receives a few hundred bytes every 15 seconds in place of the whole list.
- When an Open could not write its hand-over down, the row says "Opened. No agent was asked: Lahe could not write the request down." Screenshots: [light](shots/sv6d-not-written-light.png), [dark](shots/sv6d-not-written-dark.png).
- Nothing else looks different.

## Departures from the spec and why

| # | Departure | Why |
| --- | --- | --- |
| 1 | `held-list.ts` takes any whole list whose `sessions` is an array. It holds a stamp only when every session and review is well formed. `HeldList` is a union of the two | The spec's code called a list with one bad record unreadable. Today the page passes over a bad record, and the brief says a page with no `stamp` keeps working as today. Changes are never laid over a record they could not be laid over |
| 2 | The whole answer's keys are `attached, notice, state_dir, launch, stamp, sessions` | That is what the spec's `list-answers.ts` writes. L1 asks for today's order; the two disagree, and nothing reads the order |
| 3 | `library.ts` keeps what it read in a `WeakMap`, where the spec says a `Map` | A `Map` would keep every old session object for the life of the page |
| 4 | `list-asker.ts` takes `stamp()` and `ask(since)`. A second "again" in a row waits for the next turn of the poll | So a wrong server cannot make the page ask without a pause |
| 5 | Test edits outside section 7's list: `library_handoff.test.js` (one line reads the bytes), `server/library/actions.test.ts` (the list case, for bytes and key order), `server/library/idle-sessions.test.ts` (its fake reader answers an empty list, for the type), and one new case in `catalog_routes.test.js` | `actions.list` now answers bytes, and the reader's type is the list's |

`LibraryListAnswer` is in the contract, as section 1 lists. Nothing in `src/` or the tests uses it.

The commits end with the brief's co-author line. It names a model other than the one this session ran as.

## What SV7 starts from

- `handleCatalog` in `src/service/index.js` now reads the query, as the other listeners do. The three copies of that loop can become one.
- `catalog.list` answers `catalogRaw`, JSON bytes. `createCatalogActions` holds one `createListAnswers` for the server's life.
- `catalogActions.list(nowMs, since)`.

## Findings

1. **A baseline case is flaky under load.** `review_follows_document` "R14: a Library scan outside the helper ..." failed in the first `gate:unit`, on code with no change ("the worktree root checked 2 times"). It passed alone three times and in the final run.
2. **Each session remembers every review that ever left it** (`goneRows`), with no limit. A folded row whose lead changes adds one. It is an id and a number each, gone when the server stops.
3. **Taking a list in still walks every row,** about 4 ms at 7,300, though only changed rows are turned into text. The list itself is built over every row already.
4. **A changed poll on the page still makes `byReview` and the view over every card,** as before. Only the reading of sessions is saved.
5. **A browser spec that mocks the list with a stamp must match the address with its query.** The glob the Library specs use (`**/lahe/v1/catalog/list`) does not match `?since=`. Their lists carry no stamp, so they still pass. The new `library_large` case matches by path.

## Proof

One Linux machine, Node 24.24.0, Chromium, tests as root.

| Run | Result |
| --- | --- |
| `npm run gate:unit` before any change | 6,577 tests: 6,538 passed, 3 failed, 36 skipped (the two below, and finding 1) |
| `npm run gate:unit` on `22eb1432` | 6,618 tests: 6,580 passed, 2 failed, 36 skipped |
| `catalog_library`, `catalog_page`, `library_drawing`, `library_large`, `library_stable_address`, `catalog_cross_site`, Chromium, on a bundle built from `22eb1432` | 64 passed, 0 failed, 2 skipped (screenshots) |
| Processes with `lahe.js` and `serve`, before and after | 0 and 0 |

The two that fail before and after: `server/sites/heal.test.ts` "cannot be read once stable" and `sites_styles.test.js` "an error while answering a style". Root reads a file with no permissions.

**Not seen red first.** `list-answers.ts` is the spec's code; its tests failed only on the missing modules before it was added. Its checks were then broken one at a time (below).

## Old against new

Section 8, row d. A script outside the repository drives the real `list-answers.ts` and `held-list.ts` with three pages that lose answers, take them late, out of order and twice, while sessions and reviews are added, changed, moved, removed and brought back, and the server starts again. After every answer just asked for, the page's sessions and the four fields above them must equal the whole list.

| Seed set | Runs | Steps | Fresh answers checked | Late answers taken | Of those, asked whole | Characters sent | The whole list each time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 300 | 9,000 | 5,291 | 3,146 | 1,206 | 11.6 M | 16.8 M |
| 2 | 300 | 9,000 | 5,429 | 3,086 | 1,172 | 12.1 M | 17.6 M |
| 3 | 300 | 9,000 | 5,435 | 3,033 | 1,135 | 12.1 M | 17.7 M |
| 4 | 300 | 9,000 | 5,382 | 3,115 | 1,189 | 11.6 M | 16.7 M |
| 5 | 300 | 9,000 | 5,374 | 3,191 | 1,219 | 11.6 M | 16.5 M |
| 6 | 300 | 9,000 | 5,379 | 3,059 | 1,169 | 11.6 M | 16.4 M |

No difference. The saving is small here because the lists are tiny and many pages are far behind; the table under "The answer's size" is the real shape. Fifty such runs are in `list-answers.test.ts`.

**Shown to fail:** `gone` taken after `sessions` stopped the script at run 1, step 18; late changes laid over any list stopped it at run 7, step 13.

The lists in these runs are made by the script. No comparison drives the real reader; the Library browser specs run it against a real server.

## Checks broken on purpose

| Change | Cases that failed |
| --- | --- |
| `since`: take the number alone, whatever the start | 2 |
| `since`: take a newer number | 1 |
| `since`: take one older than what is remembered | 1 |
| The page lays changes over any held list | 1 |
| `gone` taken after `sessions` | 2 |
| A review that left is not named | 2 |
| A session that left moves no stamp | 1 (the case was added for this: none failed at first) |
| The page keeps no cards | 3 |
| The cards are kept when a live agent comes or goes | 1 |
| The asker never asks again | 2 |

## The answer's size, and the counted file calls

Neither `list-answers.ts` nor `held-list.ts` makes a file call, so the counts of a list are SV6a's. A generated list of 7,300 reviews in 640 sessions:

| Answer | Bytes |
| --- | --- |
| The whole list | 4,478,453 (longest turn about 2 ms) |
| Nothing changed | 224 |
| One agent's time moved | 476 |
| One row changed | 977 |

Pinned by counting: a heartbeat's answer is under 1 KB at 100 and 2,000 rows; a long list gives up the turn every 200 rows or 50 sessions; on the page, one agent's time on 7,200 reviews reads that session's reviews alone (`size.test.ts`); a poll with one changed review draws that row and keeps a half typed name, an open menu and the focus (`library_large.spec.js`).

## Old test cases accounted for

None dropped, weakened or lengthened. Changed: `helper-client.test.ts` and `list-asker.test.ts` for the new argument and verdict (section 7), and the three edits of departure 5.

## Line counts

| File | Lines |
| --- | --- |
| `domain/library-changes.ts` | 48 |
| `server/library/list-answers.ts` | 196 |
| `browser/library-page/held-list.ts` | 59 |

## Not run

- `npm run gate` as one command, and `check:layer` on the committed bundles.
- The whole browser suite, the other browser specs, Firefox and WebKit.
- macOS and Windows, and `check:menubar`.
- A real server at 7,300 reviews over HTTP. The sizes above call `list-answers.ts` directly.

## Follow-ups

- A board row for finding 1, and one for finding 2 if a server ever runs long enough to matter.
- Drop `LibraryListAnswer` if nothing comes to use it.

## To delete at cleanup

- In the build session's scratch folder: the baseline, final and browser logs, the fault-planting scripts, the comparison script and the size script.
- `.tsbuild/` and `test-results/` in the checkout (gitignored).
