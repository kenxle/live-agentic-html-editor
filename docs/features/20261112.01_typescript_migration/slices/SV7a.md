---
read-when: Reviewing or merging slice SV7a (what happens to a request inside the server) of the TypeScript migration, or starting SV7b.
---

# SV7a: a request

The builder finished its code and its checks, and was stopped by a usage limit before it pushed its own record. The orchestrator wrote this one from the commits, the run's log and the review.

## Outcome

Every request goes through `src/server/http/`: the door, the reading of the body, the Host, the preflight, and one module for each kind of route. `src/service/index.js` starts the server, keeps its timers and stops it; it has 890 lines, where it had 1591. `src/service/request_door.js` is a forwarder.

| Commit | What |
| --- | --- |
| `5fa39c8e` | `request-door.ts`, `bodies.ts` |
| `b46f4077` | `answers.ts`, `page-addresses.ts`, the held secret in `cli-secret.ts` |
| `5dca24d3` | `dispatch.ts`, `preflight.ts`, `server-request.ts`, the four `*-requests.ts` |
| `68f9e210` | An empty `review=` reaches the check as it came |
| `d6b350d6`, `732326b5` | One guard less; the docs |
| `12ab70e0` | D2, a readable 413. Held back by the commit after it until the owner has answered |

## What a person or an agent will notice

- The Library counts as open only when its list has reached the page (D4). A server is not kept up by a list that nobody got.
- An address that is no address is a 400, without a line in the log (D9).
- Nothing on screen changes.

## Held back

**D2.** A body over 8 MiB still ends in a cut connection. Reverting the commit "Keep today's cut connection for a body that is too large until the owner has answered" brings back the 413, its two sentences, its docs and `too-large.test.ts`. `dist/` must be rebuilt then: the failure names are in the page's bundle.

Before it comes back, two faults of it are to be mended (security review):

- A caller that sends `Connection: close` often loses the 413: Node closes the connection as soon as the answer is out, while the body still comes (9 of 40 tries). Hold the end of the answer until the body has ended or the extra 8 MiB is used up. `too-large.test.ts` posts that way, so it can fail now and then until then.
- A body whose declared length is over the limit is still kept in memory up to 8 MiB. Keep no part of it once the answer is known.

## Security review

Nothing blocks. The old server, the new one and the new one without the 413 got the same 4,376 raw requests, and a second set of 1,425 from addresses that are let in. Every difference but one is D9. The one is `listening`, `null` against `false`, in one poll answer: `agent-answer.ts` is not in this slice, so it was read as timing and not traced.

One thing is older than this slice and goes to the board: a refused preflight and a body that breaks off write a line to `helper.log` each time, with no limit, and any website can cause them.

## What SV7b starts from

- `createDispatch` exists before the ports do. `ready(parts)` hands it the rest, and must come before `door.open()`.
- `door.empty()` is there for the stop and has no caller yet.
- `ListenerKind` is declared in `dispatch.ts` until the listeners have a module of their own.
- `AddressAnswer.known` may be `null` for "cannot be told". Nothing says so yet; H3 does.

## Proof

| Run | Result |
| --- | --- |
| `gate:unit` in the cloud, on `12ab70e0`, as root | 6,783 tests: 6,745 passed, 2 failed (the two cases that fail for root), 36 skipped |
| Old server against new, 5 seeds of 2,000 requests, in the cloud | differences only from D2, D9 and the clock |
| Joined with main, on a Mac: units of `server/http`, `server/sites`, `contract`, the Library, starts, sites and commands | 1,231 passed, 0 failed |
| Joined with main, on a Mac: the 13 browser specs of section 9, Chromium | 83 passed, 0 failed, 2 skipped (pictures) |
| `check:menubar`, on a Mac | passed |

Not run: the whole browser suite, Firefox and WebKit.

## To delete at cleanup

- `src/service/request_door.js`, with its manifest entry, once nothing asks for it (F1).
