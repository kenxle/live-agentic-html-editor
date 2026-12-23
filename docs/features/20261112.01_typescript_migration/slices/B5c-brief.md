---
read-when: You are the cloud builder of slice B5c.
---

# Brief: build B5c, a pass that costs what changed

Lahe puts saved comments and edits back after the page changes. One such pass is one task in the browser. On a page of 10,000 elements with 300 records it takes 64 to 96 ms even when nothing on the page moved, and half a second on a machine that is four times slower. The rule of this repo is that no task reaches 50 ms and that work follows what changed (`docs/ongoing/PERFORMANCE.md`). You make it so, test first, and return it finished and green. An orchestrator on another machine reviews your code and merges it. Nobody is watching this session, so do not stop to ask: take the safest choice and write it down.

NEVER DELETE FILES FROM THE SHELL. No `rm`, `rmdir`, `unlink`, `git rm`, `git clean`, `git reset --hard`, `git stash` or `git rebase`, not even for your own temp files. List what you would remove under "To delete at cleanup" in `B5c.md`. Test code that removes the temp files it made is fine.

## What is known

`B5b-check.md` beside this file, part 2, has the measurements and a profile. Read it first. In short:

- 59% of a pass finds places. `elementsHolding` in `anchoring/candidates.ts` starts at the body for each record and tests the text of every element on the way down (560 sections side by side).
- 35% turns elements into words. `withPageReading` in `anchoring/reading-session.ts` starts a new reading for each pass and each other caller, and forgets it at the end. Each element's children are read three times.
- 97% of a pass on an unchanged page gives the answer of the pass before.
- `renew` in `page-reading.ts` already keeps most of a reading when text or children change. It gives up on any attribute change, and live pages change classes all the time.
- Making a reference for a new comment (`mint`) takes about 75 ms on the same page, for the same reasons.

## What must be true when you finish

Counted on `test/fixtures/large-review.html` (10,080 elements) with 300 records, and again at another size, so that growth shows:

| Case | Target |
| --- | --- |
| A pass, nothing changed since the last | no element read, no text searched, no rail write; what is left is one comparison for each record at most |
| A pass after one paragraph without a record changed | reads that paragraph and its ancestors; no search of the page for the 299 other records |
| A pass after one record changed | one record searched |
| A pass after an attribute changed that the reading does not use, such as a class or a style | as if nothing changed, unless a saved place depends on it |
| 50 edits put back on a rebuilt page | each text read once |
| A new comment on a page already read | no second reading of the page; the search and the neighbours only |
| A page that is replaced (a client-side move, a morph that swaps the body) | one full reading, and nothing of the old page kept in memory |

And the answers are the same as today, every one of them.

Possible shape, not an order: keep one reading for a root between passes, held by one observer that also says what changed; make a parent's words from its children's; find which child holds the words from the parent's joined text rather than by asking each child; remember the answer for a saved reference, and drop it only when a changed stretch, or the edge of one, can hold its words, when its element left the page, or when the record itself changed. Uniqueness needs care: a change elsewhere can add a second copy of a comment's words, or take the second one away, and both change the answer.

**Do not skip a pass by a clock or a guess.** A wrong "nothing changed" leaves a comment on the wrong passage or an edit off the page. Where you cannot prove that an answer still stands, ask again.

Traps:

- The open edit: the reviewer types in the page itself, and those changes count for the reading though `page-changes.ts` leaves them out for guesses.
- Changes that Lahe writes itself, inside the write epoch, are page changes for the reading.
- What the reading uses beside text: tool marks, `data-lahe-id`, `data-region`, choice groups, what is skipped or hidden, headings, tags, siblings, drawings and their signatures. List each and say which change makes it stale.
- A page that changes all the time must not make the kept reading grow, nor cost more than today.
- No observer or reading may outlive the layer: teardown, a remount and a second layer on one page.
- Mutations arrive after a task, but a pass can run inside the task that changed the page. `takeRecords()` before trusting anything.

## Set up

1. `git fetch origin && git checkout -b claude/b5c-reading origin/ts/b5c-reading`. All your work goes on `claude/b5c-reading`.
2. Put `/opt/node24/bin` first on PATH in every command. `node --version` must be 24.12 or newer.
3. `npm ci`, then `npx playwright install --with-deps chromium`. If `package-lock.json` changed: `git checkout -- package-lock.json`.
4. This Linux does not look up names ending in `.localhost`, and some tests fetch such addresses from Node. Install `libnss-myhostname` with apt-get, then check that `getent hosts a.b.lahe.localhost` answers with a loopback address. If it does not, see that `myhostname` stands before `dns` on the hosts line of `/etc/nsswitch.conf`.
5. Before you change anything, run `npm run gate:unit` once and save its list of failures. That is your baseline. Tests run as root here, so two cases about files with no permissions fail before you start. Any other failure is yours.

## Read first, in full

`CLAUDE.md`; `docs/ongoing/PERFORMANCE.md`; `docs/ongoing/FINGERPRINTING.md`; `docs/ongoing/code/README.md` (the TypeScript and comment rules) and `browser-review-layer-anchoring.md` and `browser-review-layer-review.md` beside it; `B3-spec.md` sections on the reading and its cost (A1 to A10, A59, A60); `B5-spec.md` where it speaks of a pass; `B5b.md`; `B5b-check.md`. Then every file in `src/browser/review-layer/anchoring/`, and `replay.ts`, `apply-record.ts`, `apply-run.ts`, `record-place.ts`, `probable-place.ts`, `page-changes.ts`, `leaf-index.ts` and `comment-target.ts` in `review/`. Find every caller of `withPageReading`, `pageReadingOf` and `elementReadingOf`, the ones in `src/layer/` too.

## How to work

- **Write the design first**, as the first section of `B5c.md`: what is kept, for how long, what makes each kept fact stale, and why each answer is still right. A page at most, plus the table of facts. Commit it, then build. If the design turns out wrong, change it there.
- Test first. For each fact in the table, a test that changes the page in the one way that makes it stale and sees the new answer. See each fail with that rule taken out.
- Pin counts of work, never milliseconds. Add cases to `test/browser/large_review.spec.js` for the first four rows of the table and the sixth, at the sizes above, and counts at two sizes in the unit tests.
- **A slow machine is not a broken one.** No limit may throw away finished work.
- Subtract before you add. If a kept reading makes something else unnecessary, take that out.
- Use types so a wrong state cannot be written. No `any`, no `as` except `as const`, no non-null `!`. Files under 400 lines, one job each.
- In `.ts` files the only comment is the read-when header. The why goes in the folder docs.
- No runtime dependencies. No new dev dependencies. No em dashes anywhere. The repo is public: no personal names, machine paths, secrets or tokens.
- Do not weaken, skip or lengthen an existing test to make it pass. No existing test should need a change; if one does, say why.
- Other builders are changing `src/layer/comments.js`, the tabs, `sync.js` and the rail. Leave those files alone. `src/layer/editing.js` and `index.js` too, unless the change is one line and you list it.

## Checks

- While you work: `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0 node --test <file>`.
- **Old against new, outside the repo, in a real page.** Two copies of the large fixture and of a small one, the old bundle in one and yours in the other. At least 200 runs of 200 random steps: change, add, remove, move and swap blocks; copy a block that a comment is about; take the copy away; change classes, stamps, regions and hidden states; write inside the task that then runs a pass; edit, commit, undo; add comments and edits; replace the body. After each step: the same element and the same reason for every record from `resolve`, the same `mint` for a random element but for its id and time, the same page, the same records, the same cards. No difference is allowed. Show that it can fail: leave out, one at a time, the rule for a second copy, the rule for the edge of a changed stretch, and the rule for a changed stamp.
- Measure as `B5b-check.md` did, the same four cases at normal speed and four times slower, old and new in turns, and put both tables in the record. Measure `mint` the same way. Look at the heap after 50 replaced pages.
- Browser specs load the committed `dist/`. Before a browser run, `npm run build:layer`. NEVER commit `dist/`: before each commit, `git checkout -- dist/`.
- At the end, on your final code: `npm run gate:unit`, then in Chromium, a handful of files at a time: every spec that `B5-spec.md` section 8 names for B5b and for the B5a list, and `large_review`, `typing_cost`, `choice_buttons`, `element_subject`, `heading_context`, `comments_highlights`, `selection_popover`, `comment_words_kept`, `auto_reload`, `each_page_comments`, `reveal_deck`, `bfcache_restore`, `living_in_the_page`. Never the whole browser suite. A failure is read and explained, not just rerun.
- Run anything longer than about 8 minutes in the background with its output in a file, and check it about once a minute. This machine is paused when the session goes quiet, so do not end your turn while something runs.
- Stop every process you start, by its own pid. Count processes whose command line has both `lahe.js` and `serve` before and after your tests; the count must not rise.
- Test runs rewrite old pictures under `docs/features/`: do not commit those. Stage files by name, never with `git add -A`.

## Commits

Commit in units that each pass their own tests, with messages that say why. End each message with this line:

`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`

Push `claude/b5c-reading` after every commit. Push no other branch. Open no pull request, issue or comment. Merge nothing.

## Record

`B5c.md` beside this file: the design, what a person will notice, choices you made and why, findings, the counts and times old and new, proof with the exact counts, line counts, follow-ups, to delete at cleanup. Say plainly what was not run. Update `docs/ongoing/PERFORMANCE.md` and the folder docs. The design goes in first; push the section "## Proof" last, when everything else is done: its arrival is the signal that you are finished. Do not write that heading before then.

Your last message is short and plain: the final commit; the gate's counts against the baseline; browser counts; the comparison's totals; the times old and new; anything unfinished or unsure; the two process counts. If you could not finish, say so first and say what blocks it.
