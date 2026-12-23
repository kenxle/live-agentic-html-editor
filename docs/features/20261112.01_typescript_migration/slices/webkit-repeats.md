---
read-when: You are merging claude/webkit-repeats, or a spec fails some of the time around the read mark, a refused window or the AC2 walk.
---

# Report: two WebKit cases that failed some of the time

**`src/layer/tab_done.js` and `src/layer/index.js` changed.** The V5 failure was a real fault in the product, in the page and not in `summary.js`. The change in `tab_done.js` is three one-line checks and one new function; `index.js` gained one call. `comments.js`, `overlay.js` and `sync.js` are untouched. `dist/` is not committed: rebuild it before a browser run, or the new cases fail.

**Changed when joining with main.** Slice B8a had rebuilt the Done tab, and it already marks nothing read in a read-only window. So `tab_done.js` is main's, and `tellReadMarks` is not in it. The load is fixed another way: the open tab is read once the claim is answered (`readOpenTab`), so no mark has to be taken back. The two unit cases about loading say so.

## Short version

| Case | Before, WebKit | Cause | After, WebKit | After, Chromium |
| --- | --- | --- | --- | --- |
| AC2 walk | 4 of 20 failed | The test. It waited for an address the page was already on. | 40 of 40 passed | 10 of 10 passed |
| V5 | 5 of 40 failed | The product, and two faults in the test that hid it. | 80 of 80 passed | 20 of 20 passed |

## 1. The AC2 walk

**Cause.** The guess in the brief was right. The form on `/clients` posts and is redirected back to `/clients`, so `waitForURL(/\/clients/)` ended at once. The walk then read a page that was still being replaced. Two of the four failures recorded `appAlive: false` in the run without the library (the new page was there, its scripts had not run). The other two died with "Execution context was destroyed".

**What a person could have seen.** Nothing. The product was not at fault.

**Fix.** The walk waits for the saved note, which only the answer to the form holds, on a page that has finished loading. With a layer that swallows the form's submit, the test fails and names the step.

## 2. V5

### What happened

The first browser held the review. The second one asked for it and was refused, so it was read-only. The test looked for that before the helper had answered, saw nothing, and went on. Choosing the tab in the refused window marked the question read in that browser. A refused window cannot post, so `markReplySeen` returned null and the `reply.seen` was dropped. The mark stood, so nothing ever posted it later. It was lost, not late.

From two failing runs, with the second window's state saved beside the log and the summary:

```
run A  reply.folded          02:13:00.159   the question reaches the log
       summary asked         02:13:00.632   generated_at = seeded_at = this time; count 0
run B  reply.folded          02:13:17.188
       summary asked         02:13:17.692   generated_at = seeded_at = this time; count 0
both   reply.seen            never
```

- The second window said `readOnly: true`, `refusedBy: "helper"`, `posts: 0`. Its own storage held the read mark. Six seconds and six polls later the log still held no `reply.seen`.
- In an earlier set of 32 runs, five waited 20 seconds for the mark and it never came.
- The summary said nothing waited for a separate reason. The test asked it for the first time after the question had arrived. The first ask sets the day-one cutoff (`seeded_at`), and a question older than the cutoff does not count. The answer's `generated_at` equals `seeded_at` in every run, good or bad. So "nothing waits" was always true there and proved nothing.

It happened on both kinds of review, more often on the Markdown one (4 of the first 5 failures). I did not find out why.

### What a person could have seen

1. **The menu bar keeps counting a question they have read.** It never clears by itself.
2. **A question loses its "1 new" with nobody having read it.** A reply that landed on the open tab of a refused window was marked read there. Two tabs of one browser share that mark, so the tab that held the review could lose its "1 new" too.
3. **The same as 1, with one window.** Looking for the cause turned up a second path. A page that loads with its rail open marks that tab read before its sync client exists, so that post was dropped too. A plain reload with a question on the Active tab was enough. This one fails every time on the old code.

The summary did not say "nothing waits" about a question that did, apart from the cutoff, which is by design. One rare way it could is below, and is fixed.

### The fix

- A read-only window marks nothing read.
- A page that marks a tab read while loading posts those marks once the claim is answered, or takes them back if the window is refused.
- V5 asks the summary before the question arrives, checks that the question waits, and waits for the helper's answer before deciding who holds the review. Its last check, that nothing is posted back, now waits two polls.
- The spec now starts its helper through the shared `onFreePort`. One of my 240 final runs failed in setup, "gave up after 15000ms waiting for the helper", before the test began. The likely cause is another test taking the port first; its log was gone, so that is not proved.

V5 and the two new browser cases, each on both kinds of review, ran 240 times in WebKit and 60 in Chromium with 0 failed, after that change.

New cases, all failing every time on the old code: four unit cases in `reply_seen.test.js` (the two about loading call a function the old code lacks), and two browser cases, on both kinds of review, in `menubar_summary.spec.js`.

A mark lost before this fix stays lost. Those questions count until the card gets a new reply or is marked done.

## Every way the summary can leave a question out

| Way | How long | State |
| --- | --- | --- |
| The question is older than the first ask ever made | For good | By design (V1). This is what V5 saw. |
| The log could not be read once, for example with too many files open. The failure was kept as "nothing unread". | Until that log next changed | **Fixed**, with a unit test that failed first. The review is left out and read again on the next beat, 15 seconds at most. |
| `summary.json` is missing or damaged, so the cutoff starts again at now | For good, for questions already waiting | By design (V6). Not changed. |
| After a helper restart, only the reviews looked at so far count | About 10 seconds on a big state folder | Known, in MENU_BAR.md. The answer does not say it is incomplete. Worth a decision. |
| The document's file is missing at the moment of the look, as when a tool deletes and rewrites it | Until the next beat, 15 seconds at most | From reading the code. Not changed. |
| Many replies to fold at once: past the time budget a review waits | One poll or more | By design. |

These cannot do it, from reading the code: a log read while it is written (one process does both, and only whole lines are folded), a page counted as open or closed (that only sets a flag and the order), and a second review of the same document (their counts are added up).

## The same pattern elsewhere

**Fixed: asking "am I read-only?" before the helper has answered.** Fifteen files looked once, straight after boot. Several of the waits that did exist waited on `lockState().checked`, which is true once the browser's own lock is held, before the helper is asked. They now share `claimReview` and `claimDecided` in `test/helpers/claim.js`. `reload_claim.spec.js` keeps one wait of its own, which was already right.

**A wait for an address the page is already on:** no other spec does it.

**Not changed.** These check that something is not in the log, straight away. They cannot fail by chance, but could miss a post that comes a moment later:

- `graceful_failure.spec.js`, S1: no second `item.created` after a reload.
- `each_page_comments.spec.js`: "nothing posted back", and "never in the hub's review".

**Another case that fails some of the time, not from this work.** `reload_claim.spec.js`, "a second-window chip left in storage does not survive a successful claim", in Chromium: 3 of 40 on the old layer, 1 of 40 on this one. The page is reloaded right after it loads and is then refused. My guess, not checked, is that the first load's claim is still on its way when the page goes, so the helper holds the review for a window that never got its secret. If so, a person who reloads very quickly could be refused by their own page. Worth its own look.

## Checks

- `gate:unit` before: lint passed, 5,008 tests, 2 failed. After: lint passed, 5,013 tests, the same 2 failed. They are the two about files with no permissions, which fail as root.
- The 28 spec files that changed or use the changed helpers: WebKit 170 passed, 0 failed, 3 skipped. Chromium 172 passed, 1 failed (the `reload_claim` case above).
- 13 more specs about replies, takeover and second windows: 97 passed in each of WebKit and Chromium, 0 failed.
- `large_review.spec.js`, alone, in Chromium: 12 passed. No work was added to a keystroke or a poll tick in the page. On a beat the summary also tries the reviews it could not read, normally none.
- V19, which shares the changed setup: 8 of 8 passed, 2 runs of each kind in each of WebKit and Chromium.
- Helpers running: 0 before, 0 after.

## Not run

- Firefox, and the full browser suite in any engine.
- `check:layer`: it is stale by design until `dist/` is rebuilt.
- The Mac menu bar app: this was a Linux machine.
- The test index page (`npm run docs:tests`) was not made again.

## To delete at cleanup

- `test/browser/probe_v5.spec.js`: my probe. Never committed; it exists only on the cloud machine.
- The logs and Playwright output in that machine's scratch folder.
- The browser runs rewrote some pictures under `docs/features/` there. None were committed.
