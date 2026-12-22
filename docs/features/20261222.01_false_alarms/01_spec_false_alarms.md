---
read-when: Changing what a lahe command does when the running helper does not answer it, or finding out why the helper restarted.
---

# False alarms: a failed request no longer restarts the helper

## The problem

One helper serves every open page and every agent on the machine. `lahe review` wrote a new review to disk, then asked the running helper about it once. If that one request failed for any reason, the command stopped the helper and started it again. Every open page lost its helper for a moment and showed errors about it. On one Mac, a background service that opens a review for each of its runs caused 107 of these restarts in under two days, against 728 reviews that were picked up normally.

A second fallback did the same when the helper did not confirm changes to a review it already held.

Neither one recorded why the request failed.

## What happens now

**A request that gets no answer is asked again.** Each try opens its own new connection and has 4 seconds. All tries together have 12 seconds. The pause between tries starts at a quarter second and grows to 2 seconds. When the helper says it does not know the review, the pause is 3.1 seconds, because the helper looks on disk for a given review at most once every 3 seconds. The code is `src/cli/ask_helper.js`.

A refusal (a 4xx status) is an answer, so it is not asked again. If nothing is listening on the port, there is no helper to protect, and the command starts one.

**A helper that still does not confirm is left running.** What the command does next depends on what it can prove:

| Command | When the helper never confirms | Why |
| --- | --- | --- |
| `lahe review`, `lahe write`, on a page the helper serves | Goes on to ask for the page's address. An address means success, exit 0, and the `helper` line says the first question went unanswered. No address means exit 1. | The helper can only give an address after finding the review on disk, so that answer is the proof. |
| `lahe add`, and `lahe review` on your own dev server | Exit 1. No script line goes into the page. | Nothing later in the command would show that the helper takes the review, so success would be a guess. |
| Any of them, changing a review the helper already holds | Exit 1. The command writes nothing to that review's log. | Two processes writing one log can give two events the same number. |

In each case the review is on disk, and running the same command again uses it. The longest run of unanswered requests in `lahe review` takes about 25 seconds, well inside the minute the background service allows.

**Repeating the change request is safe.** Origins, paths, `--only` and adoption all end in the same state when asked for twice. A source hint is recorded as one more `page.visited` event, which lands on the same page entry. Asking twice for an address gives the same site.

**The other ways a failed request could stop the helper are closed too:**

- The first health check. One dropped check used to mean "no helper is running", so the command could write to a held review's log beside a live helper. Only a port nobody listens on counts as "not running" now. If something takes the connection and never answers, the command exits 1 and writes nothing.
- `lahe session close`. One dropped check could hide that the helper is always on, and the close then stopped it. A helper that does not answer is now left running and asked to stop itself once nothing needs it.
- A failed `lahe review` that made its own session. It closes that session and used to stop the helper when no other session was open. It no longer does when the failure was an unanswered request; it leaves the same ask.

**These still stop the helper, on purpose:** an older service contract, code on disk newer than the helper, `lahe serve --restart`, `lahe install`, `lahe uninstall`, closing the last agent session, and a failed `lahe review` with no session left open when the helper did answer.

## What is recorded

Both kinds of line go in `helper.log` in the state folder:

- Each failed try: the command, its process id, the agent session, what it asked, how long it took and the reason (`ECONNRESET`, `TIMEOUT`, `status 503`). If a later try works, one line says which.
- Before a command stops the helper, or unloads its login item: the helper's process id where known, the command, its process id, the agent session and the reason.

When the command could not confirm, the reason is in its output too. No token goes in either place.

The menu bar's Stop and a signal from the system are not logged, because no command is involved.

## One behavior that is gone

`lahe add <page> --origin https://staging.example.com` on a review the helper already holds used to work only because of the restart: the helper refuses origins that are not on this computer, and the command then stopped it and wrote the origin to disk. It now exits 1 with the helper's reason and names the way to do it, `lahe add <page> --new --origin <origin>`. That makes a new review, so comments on the old one stay with the old one. The same goes for a review already at its limit of 16 origins.

## Tests

`test/unit/helper_kept_on_failed_ask.test.js` runs the real command against a real helper in its own process, through a port that breaks chosen requests (`test/helpers/breaking_proxy.js`). Each case checks that the helper is the same process afterwards.

- `lahe review` succeeds after a dropped connection, an answer lost on the way back, a stall and a 503; the review answers, its address opens, and the log has the reason and no token.
- The helper never confirms the review but gives an address: success, and the output says so.
- The helper answers nothing about the review: exit 1 inside 45 seconds, and a second run works.
- The helper's first look on disk misses the review: one more try, after the 3 seconds.
- A lost address answer: asked again, one site made.
- `lahe add` never confirmed: exit 1, the page unchanged, and a second run works.
- Changes to a held review: a lost answer is asked again and lands once; no answer leaves the log unchanged; a refusal is asked once and printed.
- Health checks: one drop is not "stopped"; a stall writes nothing; `lahe session close` keeps an always-on helper.
- The log names who stopped the helper for a last session close and `serve --restart`. `test/unit/helper_contract_cli.test.js` covers an older contract.

The unload lines for `lahe install` and `lahe uninstall` have no test of their own.

## What is not proven

Why the request failed in those 107 cases. The old code kept no reason, and the failure was not reproduced under ordinary use. One suspect fits: the command reused a connection from its earlier health check, and the helper closes a connection left idle for a few seconds, which a loaded machine makes likely. Every try now uses a new connection, so if that was the cause, it will not show up again. If it was something else, `helper.log` will have the reason.

## To delete at cleanup

Nothing in the repository.
