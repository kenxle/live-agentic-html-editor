---
read-when: Changing a file in src/contract/, or working out why one of them does what it does.
not-for: How the TypeScript projects and the lint gate are set up; see README.md in this folder.
---

# `src/contract/`: the contract between the server and the browser

This folder holds the contract between the server and the browser: shapes, constant tables, and the parsers that turn untrusted input into those shapes. It imports nothing, and both the server and the bundle load it.

Source files carry no comments except their `read-when` header. The why, the traps and the history live here.

## `markers.ts`: what Lahe added to a page

Nothing the tool adds to a page may end up in the reviewer's feedback. That is only enforceable with exactly one spelling of "this node is ours", so it is spelled here, and the normalizer's `cleanMarkup` strips by these names.

The one attribute that says a node is the tool's is `data-lahe`, and its value is the node's role:

- `chrome` is tool furniture: a chip, a handle, the rail. Capture drops it with its whole subtree.
- `wrap` is a wrapper the tool put around reviewed content. Capture unwraps it: the tag goes and the children stay. Nothing writes it today, since highlights moved to the CSS Custom Highlight API, but old markup may still carry it, so the role is still read.

Every attribute starting with `data-lahe` is stripped on capture, matched without regard to case because HTML attribute names have none. Every class token starting with `lahe-` is stripped, matched with case because class tokens have it. The five attributes the tool writes are typed `data-lahe...`, so one that would survive capture does not compile.

`lahe-surface-root` is the id of the one element the library puts in the page: a chrome-marked `div` holding a closed shadow root, inside which everything the library draws lives (the rail, comment boxes, the pick outline). Highlight's surface code creates it. Anything under it is tool DOM by construction.

The attributes, and why each exists:

- `data-lahe-protected` is set on a region while the reviewer edits it. Turbo reads `data-turbo-permanent` natively, but that alone does not say who put it there, so the veto handler and replay check the tool's own attribute.
- `data-review-region` is an author's, not the tool's: a page author may put it on their markup to give a region a stable label. The tool never writes it and never strips it.
- `data-lahe-id` is identity Lahe assigns rather than infers. It is written onto the live element the moment the reviewer touches it. Everything else in the anchor engine recognizes an element again from what it looks like; this is the one signal true by construction. It is stripped from `before_html` and `after_html` like every tool attribute, because it is not the reviewer's content. It reaches an agent as its own field instead, which is what the agent needs to write it into the source. The skill tells agents to keep it, so its value is part of what agents see.
- `data-lahe-file-title`, always with the value `file-name`, marks the hero title a Markdown render takes from the file name when the file has no `#` heading. The title is not in the file, so it is page chrome: the block reader skips it, a run starts after it, and no agent is asked to write it. Only the server's Markdown render sets it.
- The `<meta name="lahe-render-note">` is on a rendered Markdown page that pandoc did not render and whose source has a fenced div, so its `:::` blocks show as text. Its value says why (`RENDER_NOTE`): `pandoc` for no usable pandoc, `slow` for a pandoc that ran out of time, `failed` for one that could not draw the page. The rail shows one sentence for each reason (`rail/render-note.ts`). Only the server's Markdown render writes it.
- The `<meta name="lahe-drawn-from">` is on every rendered Markdown page a site serves. It holds the time (ISO) of the version shown, and the layer's reload check starts from it.
- `data-lahe-edit-host` is set by the layer on the editing host (the nearest ancestor holding the anchor and its run) while a writing session is open, and removed at commit. One highlight rule hides that element's focus ring by matching this attribute and nothing of the page's own.

The node questions take a structural `MarkedNode`, because this folder has no DOM types. A DOM `Element`, `Text` and `ParentNode` all fit it with no cast, and so do the fake nodes the unit tests build. A text node is the one with no `getAttribute`.

Known edges, unchanged: `isInsideOverlay` started at a text node is false even inside the overlay, because the walk stops at the first node that is not an element. An element inside the closed shadow root walks up to the shadow root and stops there; events from inside it are retargeted to the host element, whose id matches, so event targets still answer true.

## `failures.ts`: what can fail, and what the reviewer is told

Failures are loud and they persist, and that is only checkable with one vocabulary for what failed. Each code's sentence is written once here, so two places cannot word one failure two ways.

Each code carries:

- `severity`: blocking, warning or info;
- `persistent`: whether it stays in the rail's failures list until the reviewer dismisses it, or is a passing message;
- `surface`: where it shows, the failures list, a card, or the CLI;
- `message` and `remedy`: what the reviewer reads, and what to do (or `null` when there is nothing to do);
- `standing` and `offer`, below.

The codes are in `failure-codes.ts`, what a row can say in `failure-row.ts`, the rows in `failure-table.ts`, and `failures.ts` answers questions about them. The code list is the source of the `FailureCode` type, and the table is checked against it, so a code with no row, or a row with no code, fails to compile.

Codes worth knowing the reason for:

- `CSP_REFUSED` and `HELPER_UNREACHABLE` are two codes on purpose. They look the same to a `fetch` and need opposite fixes: one is "start the helper", the other is "this page's own policy refuses the connection".
- `SECOND_WINDOW_REFUSED`: two windows sharing one draft bucket means the last keystroke wins and the other window's work disappears without a word. Refusing costs the reviewer nothing, and the takeover is one button.
- `ANCHOR_LOST` is kept for records written before the uniqueness verdicts got their own codes. A failed safe match is not proof that content was deleted, so even this old wording stays neutral.
- `REPLAY_NEITHER_MATCHES`: neither the before nor the after matches the page (two people, or a rebuild, changed the region), and writing either would clobber a change nobody asked to lose.
- The four `RUN_*` refusals are the server's answers to a run event. The server refuses rather than cleans, so a forged or runaway record shows up instead of being quietly repaired. `normalize.cleanBlock` returns `RUN_BLOCK_REFUSED` itself.
- `REPLAY_RUN_WRONG_TAG` and `REPLAY_RUN_PLACED_ELSEWHERE` are card notes whose `{first words}` and `{type}` the layer fills in. The second is for the reviewer only and never reaches `review.json`.
- `HELPER_CONTRACT_OLDER`: the layer read the server's health and it reports an older service contract, so nothing is posted to it.
- `CHOICE_REFUSED`: the layer never sends a choice record the server would refuse, so this code appears only for a forgery. `CHOICE_GROUP_INERT` is a group the agent wrote wrong; it is drawn as plain content, and its detail names each group and why, ready to hand to the agent.
- `REPLY_LINE_MALFORMED`: the server skips a bad reply line and never dies. Exiting on one agent's typo would take the reviewer's session with it, a worse failure than the one it reports.
- The `PROTO_*` refusals are each logged by the server naming the check that failed, which is what makes "outside cannot get in" observable. The ordered list of checks and each code's HTTP status are in `protocol`.
- The Library's refusals are shown with their remedy line, so each says what the reviewer can do next.
- `COPY_FAILED` and `EXPORT_FAILED`: Copy and Export are always meant to work, so the code is for when they did not. A control that looked like it worked and did not is the failure this tool exists to remove, and the reviewer would find out only when they paste.

**Old spellings.** Six aliases resolve to their canonical code and keep their own spelling in the failure they return, so a rail chip and its dismissal still match. No source code types them now; they stay because browser storage and old records may still hold them. For the same reason `chipAction` and `isCopyable` take any string, because the rail asks them about chip codes it read back from storage, which may be an old spelling or a code that no longer exists. They answer `null` and `false` for anything that is not a failure name, and the chip still renders from its stored words. `describe` and `failure` take a `FailureName`, so only a JavaScript caller can reach the throw for an unknown name.

**Standing codes** describe a state rather than an occurrence. Raising one again means "still true", so its chip must not grow a x N counter. A reviewer whose window was refused across four Turbo navigations read "x4" as four other windows, and an unreachable server's "x7" counted the page's own retries. `CHOICE_GROUP_INERT` is re-raised on every arming pass while a broken group is on the page.

A standing chip is about this page load. The rail keeps chips in browser storage, and drops the standing ones when it reads them back (`isStanding`): "not registered" from last week used to greet the reviewer on a page that was working, with nothing to clear it. Whoever raised it raises it again if it is still true.

**Folded codes** are the five connection problems: `HELPER_UNREACHABLE`, `CSP_REFUSED`, `SYNC_UNAUTHORIZED`, `SYNC_ORIGIN_NOT_ALLOWED` and `SECOND_WINDOW_REFUSED`. Their message is one or two sentences with no address, id or technical word in it: what happened, where the work is, and what to do if there is something to do. The remedy and the detail go behind a closed "Details" (`isFolded`). Copy still copies the whole detail.

**What a chip may offer** lives in the code's own row, so adding a code is the same edit as deciding its controls. These choices used to live in the rail, three files away, and a new failure could quietly get neither.

- An *action*: the reviewer fixes it right there, with a button. The click goes through the rail's `runAction`, so boot still owns what the button does. Only `SECOND_WINDOW_REFUSED` has one ("Review here").
- *Copy*: the failure is fixed somewhere the reviewer is not, and the chip's detail is a sentence to hand to their agent as is. The codes whose remedy is agent work have it: the reply line an agent wrote, the add step that mints a token, the origin and CSP setup, and a broken choice group.
- Never both. A copy button once displaced the one button that actually fixed the failure; the offer is one value of three kinds, so a code cannot be both.

**Anchor badges.** Two places clear the badges an unbound anchor leaves on a card: replay, when the anchor binds again, and the Done tab, when a reply folds as handled. They share `ANCHOR_FAILURE_CODES`, so a badge cannot outlive its state because one copy of a list gained a code. `ANCHOR_LOST` is in it so a card drawn by an older build still clears.

**A full browser storage while typing.** The store writes synchronously on every keystroke and throws when storage is full, with the failure attached to the error. Left alone, that throw comes straight out of the input handler, so a full storage stops the block or comment box taking keystrokes and shows nothing. `tolerateStorageQuota` reports a quota failure and swallows it, so the reviewer keeps typing and the rail says what could not be saved. Every other error is rethrown, because a silently dropped bug in the write path is the failure this tool exists to remove. The report is guarded only against the same failure, because the rail remembers its chips in the same storage that just refused the write. The report may be left out or be `null`: the comment and edit surfaces pass `null` when nothing is listening. `isStorageQuota` checks only the code, trusting the rest because only `failure()` builds these objects.

## `style-rules.ts`: style ids, colours and names

An id arrives from outside Lahe's own code in five places (install, a served path, Markdown frontmatter, a note, the list the rail fetches), and all five check it with this one rule. A value that fails is no style at all. The checks narrow to branded types, so code past the check can ask for a checked id.

- `international` is the house style: always there, never installed.
- A palette value reaches an inline style only after the hex check.
- A style name is written into the note to the agent, so it allows only letters, digits, spaces, hyphens, apostrophes and ampersands, and cannot carry an instruction's punctuation.
- Only the first six palette colours are shown.

The source must spell any bidi control character as an escape; `styles.test.js` reads the file to check.

## `json-object.ts`: narrowing parsed JSON

The parsers in this folder take `unknown` and read fields only after `isJsonObject` has said the value is a plain object. An array is not one, even though `typeof` says `"object"`.

## `safe-id.ts`: ids that become path components

Review ids, agent names, session ids and Library request ids all end up in a file path or a command line, so they share one rule. The first character is a letter or digit, which rules out `.` and `..`, hidden files, and an id that looks like a flag. Sixty-four characters is enough for every id Lahe mints. `replies-<agent>.jsonl` uses the same character class, built from this pattern so the two cannot drift.

## `service-contract.ts`: the contract number

`API_VERSION` names the URL scheme and can stay `v1` while the helper's behavior moves on. The helper is long-running and shared: it keeps its modules in memory while it serves a freshly rebuilt browser bundle from disk, so a new rail can end up talking to yesterday's helper. `SERVICE_CONTRACT` is an integer bumped whenever a helper that old cannot safely back a newly built CLI or layer. The CLI and the layer read it from `/health`: an older helper is restarted; a newer one means this clone is behind, and it must not bounce a newer shared helper backward. A helper that reports no number is older.

This is not the source-stamp check (`source_stamp.js`), which restarts a helper whose loaded files changed on disk. The contract number is what catches a different clone, or a helper started before a protocol change.

**When you bump it,** add a row below in the same commit. `test/unit/contract/service-contract.test.ts` fails if the current number has no row.

| Contract | What a helper below it lacks |
| --- | --- |
| 9 | `reply.at`, so it cannot back the timestamped rail. |
| 10 | Wake-feed lines and `agent_liveness`, so a tail-armed agent would sleep through work and the rail could not tell whether an agent is watching. |
| 11 | `user_needs_to_see_reply` in the reply fold, so a flagged reply would lose its flag and never badge the reviewer. |
| 12 | Rendering on request: its static servers hand back raw Markdown from a source mount, so a document's links to other local documents download or 404. |
| 13 | A window-session table on disk: it keeps it in memory, so replacing the helper throws every open page out of its review, and it leaves no `windows.json` for a CLI command to ask whether anybody is reviewing. |
| 14 | The block allowlist and the size ceiling on free-writing run records, and `new_blocks` in the projection, so an agent would never see the reviewer's new text. |
| 15 | The Library routes (`/catalog` and its API), the replay of `origin.removed`, the reopened-session sweep and `catalog_seen_at`, so `lahe library` would print a URL that 404s, and a restarted static server's stale origins would come back. |
| 16 | Serving pages itself: no pages port, no site registry and no `site.bind`, so `lahe review` could not give a page its stable address. |
| 17 | `review.retire`; it also takes events for a retired review, answers `records.read` for one review only, and binds a file into its own folder site even inside a reviewed folder, so one file could get two addresses. |

## `server-address.ts`: where the helper listens

Port 7817 is fixed by default and changed only with `--port`. A page has the port baked into its script tag and no way to learn a new one, so an ephemeral port would break reconnecting the first time the helper restarted.

The helper binds loopback only, and the Host check allows only `127.0.0.1`, `localhost` and `[::1]`, at any port. That check is what stops DNS rebinding: a hostile name that resolves to 127.0.0.1 still arrives with its own name in Host. The check ignores the port on purpose; the listener already decides which port answers. The old list also named a bare `::1`, which could never match: stripping a trailing `:<digits>` turns it into `:`. A bare IPv6 address is not a valid Host anyway, so the new list leaves it out.

## `review-write.ts`: what `review.write` accepts

A review is guarded by two factors: its token and its origin allowlist. The token is on the script tag, so any script on an allowed page can read it. `review.write` takes origins in its body, so if it accepted any origin, a script on an allowed page could add its own and leave the token as the only factor. So the route accepts only what `lahe add` legitimately sends: `"null"` (a page opened from a file) and `http` or `https` on a loopback host, at most 16 per review. Sixteen covers the ordinary spread (two loopback names, a few ports, both schemes) and refuses a caller that keeps adding. `lahe add` writing the review to disk may register wider origins, because there a person typed `--origin` at a terminal.

The check matches what a browser sends in Origin, character for character. It is a regular expression and a port check, not `new URL`, because this folder has no DOM and no Node types. The tests list every case `URL` used to decide.

The same narrowing applies to two flags. `only_recorded_pages` and `notes` are accepted as `true` and never as `false`: narrowing is the reviewer's choice, and widening a review back out is what a leaked token would ask for.

## `site-addresses.ts`: sites and Host classification

A site is a folder, or one notes page, that the helper serves at `http://<name>.lahe.localhost:1483/<path>`. Only `site.bind` makes names, and only the CLI can call it. Every browser treats `.localhost` names as this computer and as secure with no setup, which is the reason `lahe status` prints.

`classifyHost` runs first in every request, on both listeners, and sorts the Host into the API (a loopback name), the Library (`library.lahe.localhost`), a page (`<name>.lahe.localhost`, one to four labels), or bad. Whether a page name is registered is the registry's question, asked afterwards. The port is checked before the Library's name: the Library answers at the pages port or with no port (the port-80 forward), never at another.

The short `.lahe` ending counts only once the helper has proved its own name server answers `.lahe` lookups on this computer (`addresses.ts`), and never for the Library. Without that proof, a website that answers its own `.lahe` name could pass as a page. `siteNameFromOrigin` follows the same rule for an Origin header.

Every page response carries `Cross-Origin-Resource-Policy: same-origin` (`PAGES.CORP`), so another site cannot embed it.

## `headers.ts`: headers and the signed-request wire

- `x-lahe-client` has one job: to be a header a form or an image tag cannot set, so a CORS-simple request never reaches a handler. Review routes accept `layer` and `cli`. The Library page sends `catalog`, which review routes refuse on purpose: that page holds no review token.
- `x-lahe-token` is the per-review token. Anything running on the reviewed page can read it, which is why it is scoped to one review and never to the machine.
- `x-lahe-request-id` is echoed on every response, so a chip on the rail can be matched to a line in the helper log.
- The `sec-fetch-*` headers are set by the browser and never by a script. The Library's routes read them to tell their own page from a document on another loopback port.
- `x-lahe-cli-secret` is read from an owner-only file in the state folder and sent only by the CLI, so a page holding a review token still cannot name a file to serve.
- The menu bar app proves it can read that secret without sending it. The signed string is these lines joined by single newlines, with no trailing newline. A request: `lahe-proof-v1`, the method, the path with its query exactly as sent, the timestamp in Unix milliseconds, the nonce, and the hex SHA-256 of the body. The answer: `lahe-proof-reply-v1`, the request's nonce, the status code, and the hex SHA-256 of the response body. A timestamp more than 30 seconds from the helper's clock either way is refused. The nonce is 16 random bytes as lowercase hex, and the MAC is a lowercase hex HMAC-SHA256 keyed by the CLI secret. A program squatting on the port learns one used proof and nothing else.
- `summary.read` answers in version `SUMMARY_VERSION`; its types are `menu-summary.ts`, and `still_reading` was added without a new version. The app sends the version it was built for, and any other gets a signed 409.

## `routes.ts`: the route tables

Four lists, on purpose. `ROUTES` is the per-review wire: the router binds a handler to every entry at load and matches paths exactly, so a route with no handler fails at start rather than in front of a reviewer. The Library's routes have their own credential and their own check table, and `catalog.asset` is a path prefix, so the helper binds them itself. Site routes take the CLI secret and refuse any request with an Origin header, so a page holding a review token can neither name a file nor move a rail. Summary routes take the CLI proof, refuse any Sec-Fetch header (a browser sends one on every loopback request; the menu bar app sends none), and never answer on the Library's host.

Each entry spells its path and auth mode as a literal, because the compiler cannot infer a constant built from another one (`BASE` or `AUTH.NONE`); `test/unit/contract/routes.test.ts` pins that every API path sits under `BASE`. The route names are unions derived from the four lists, and each list is checked against its own entry shape where the name union is built, so an entry with the wrong auth mode for its list does not compile.

Two routes need no credential, visibly, through `AUTH.NONE`: `health`, which carries liveness and version only, and `library.get`, which serves the tool's own public bytes, the same file that ships in the repo.

**The Library's check table** (`checks` on each Library route): Host is always checked. `sec_fetch_site` lists the values allowed, and a missing header is refused. `token` means the `catalog` client header plus the Library token. `json_body` means the JSON content type. `origin: "exact"` means Origin must equal `http://` plus the request's Host. No Library route sends a CORS header, and preflight never approves one.

`catalog.page` opens on any top-level navigation, from any site (a link in a document or an email, a bookmark, a typed address), and on a request with no Sec-Fetch headers at all. A cross-site navigation cannot read the page it loads, and the page sends `X-Frame-Options: DENY`, `frame-ancestors 'none'` and a same-origin opener policy, so it can be neither framed nor scripted by its opener. A fetch or an iframe asking for it is still refused. The page carries the Library token in a `<meta name="lahe-catalog-token">` tag, because its CSP (`script-src 'self'`) forbids an inline script. The Library token is minted in memory at each helper start and can list, open (restart recorded servers only), star, rename and queue a request. It cannot post to a review, read comment text or name a file to serve.

**Requests and answers**, which the route entries used to carry as strings:

| Route | Request | Answer |
| --- | --- | --- |
| `health` | `?review=<id>` (optional) | `{ok, version, api, service_contract, started_at, catalog_seen_at}`, and `address_known` when a page names a review |
| `events.append` | `{review, events: [event...]}` | `{accepted: [event_id...], seq}` |
| `library.get` | | the built library, as `application/javascript` |
| `review.write` | `{review, origins: [origin...], target_path?, source_path?, source_hint?, page_path?, only_recorded_pages?: true, notes?: true}` | `{origins, recorded_source, recorded_paths, only_recorded_pages, seq}` |
| `review.read` | `?review=<id>` | the `review.json` projection, plus `{seq}` |
| `records.read` | `?review=<id>&page_path=<location.pathname>` | `{records: [record...], seq}` |
| `replies.poll` | `?review=<id>&since=<seq>&page_path=<location.pathname>` | `{events: [event...], seq, target_mtime, stamp_carriable, agent_liveness: {state, unanswered, oldest_unanswered_at, last_reply_at, listening, monitor_at, activity_at}}` |
| `window.claim` | `{review, window_id, session_secret?, takeover?, quiet?}` | grant `{granted: true, since, heartbeat_seconds, quiet_heartbeat_seconds, took_over, session_secret}`; refusal `{granted: false, since, heartbeat_seconds, quiet_heartbeat_seconds, reason, deposed}` |
| `window.release` | `{review, session_secret}` | `{released}` |
| `review.end` | `{review}` | `{ended_at, outstanding_kept}` |
| `catalog.page` | | `text/html` |
| `catalog.asset` | an allowlisted name after the path | the file |
| `catalog.list` | | `{attached, sessions: [...]}` |
| `catalog.open` | `{review, handoff, confirmed}` | `{url, request_id, not_asked}` |
| `catalog.star` | `{review, starred}` | `{review, starred}` |
| `catalog.rename` | `{review, name}` | `{review, name}` |
| `catalog.request` | `{review, action, confirmed}` | `{request_id}` |
| `site.bind` | `{review, root, mode: "folder" or "page-only", entry, mounts?: {prefix: dir}, linked?: [file]}` | `{name, origin, url, printed_ending}` |
| `review.retire` | `{review, session}` | `{review, retired_at}` |
| `summary.read` | `?v=<summary_version>` | the summary table in `docs/CONTRACTS.md`; `test/fixtures/menubar/summary.json` |
| `summary.open` | `{review, summary_version}` | `{url}`, or `{url: null}` for a row only an agent can serve |

Notes on single routes:

- `replies.poll`'s cursor is a `seq`, never a timestamp or an offset. Only a poll's own answer moves it: a post's `seq` would skip the answers that came while the page was closed. `target_mtime` is the requesting page's file time (ISO), or `null` when the file is missing or its new render is not ready; a changed value means the agent rebuilt the page, and the layer reloads it. `stamp_carriable` is `false` for a Markdown or plain-text source, which cannot hold a `data-lahe-id`, so the page check never asks an agent for one. `agent_liveness` is read off the review's own replies and the owning session's files, never taken from anything the agent said.
- `window.claim`'s refusal names no holder and no secret. `quiet: true` says nobody is looking at that window, so it beats less often and the helper holds it longer. `deposed` is true only for the window an explicit "Review here instead" threw out, which the page acts on at once; every other refusal it waits out, because a helper being replaced looks the same.
- `window.release` needs the session secret, as a heartbeat does; otherwise any window that can name a review could evict the real holder. A page sends it on `pagehide`, never on `beforeunload`: a mail link, a download and an empty answer fire `beforeunload` and the page stays.
- `review.end` archives, never truncates. `outstanding_kept` counts items still ready, through the projection. It once counted log lines, which made a ten-comment review report hundreds.
- `records.read` returns only this review's records for the asking page (its own address, its site's old origins, and for an old Markdown review the rendered file's old path), never a draft. A page whose Origin is not a site address gets an empty list.
- `review.retire` may be called only by the owning session. A retired review answers on no page, fails the Origin check and takes no events.
- `catalog.request` takes ids only; extra body fields are dropped. `catalog.rename`'s name is display text for the Library and never reaches an agent.

`HEALTH_FIELD.CATALOG_SEEN_AT` is the time of the last authenticated `catalog.list`. `lahe session close` reads it to decide whether the Library keeps the helper up.

`HEALTH_FIELD.ADDRESS_KNOWN` answers a page that names its review: is this page's address good for it? It is asked per review because a preflight passes when any review knows the origin. The page needs it because the browser hides every refusal, so a refused address and a stalled server look the same to it.

## `request-checks.ts`: the per-request checks

Loopback is not a boundary, so a page proves itself on every request. The checks run in a fixed order, each with a name and a failure code, and the helper logs the name of the one that failed, so "outside cannot get in" can be checked from the log rather than claimed:

| Check | Why |
| --- | --- |
| host | The Host must name the helper, or a rebound DNS name reaches a handler with the browser's help |
| custom_header | A form post or an image tag cannot set a custom header, so requiring one refuses every CORS-simple write |
| content_type | Mutating routes take JSON only, which a simple request cannot send |
| review_known | An unknown review id has no token to check against, so it is refused rather than defaulted |
| token | Compared in full. Absent configuration fails closed |
| origin | Read from the request's own header, never its body, and it must be one the add step registered |
| sec_fetch_site | Library routes only: a document on another loopback port sends `same-site` and is the page most likely to run a script the reviewer did not write, so the Library's API takes exactly `same-origin` |
| sec_fetch | Summary routes only: any Sec-Fetch header means a page is asking |
| proof | Summary routes only: signed with the CLI secret, inside the window, with an unseen nonce, compared in constant time. The raw secret header is refused |

`checkRequest` runs the first six, for review routes, in that order, one `if` after another, so the order is the order of the lines. A refusal names the first check that failed. The Library, site and summary checks live in the server (`src/server/http/`), where `auth.ts` dispatches on the route's `auth` before calling it.

`originRegistered` is the origin check's own rule for one review, for health's `address_known` answer, so what a page is told and what the check does cannot differ.

The token comparison is constant time in plain code, because this folder cannot use `node:crypto` and the same code runs in the browser. Length is not hidden: tokens are fixed-length mints.

A page opened from a file sends Origin `null`, or none; both count as `"null"`, which passes only when the add step registered it for that review. That is D11's stated residual risk.

`sec_fetch` and `proof` fail with `AUTH_REFUSED`, which is not in the failure table. The server builds and signs those answers itself; never pass that code to `errorBody`.

## `error-body.ts`: status codes and the error shape

Every non-2xx answer has one shape, `{error: {code, message, remedy, detail, check, request_id}}`, so the layer has one parser and the rail can list any of them without a special case. Messages and remedies live in the failure table (`failures.ts`); the Library page shows the remedy. A code with no status is a 500, except that every `PROTO_*` failure code must have a status here: the table is keyed by them, so a new `PROTO_*` code with no status does not compile. `AUTH_REFUSED` and `SUMMARY_VERSION` have statuses here but are not failure-table codes, because their answers are signed by the server.

## `events.ts`: the event log line

One JSON object per line of `events.jsonl`, so an interrupted write corrupts at most the last line, never history. `JSON.stringify` escapes every newline and control character inside a string, which keeps one event on one line whatever the page's text is.

**Idempotence is by `event_id`, never by `(item, rev)`.** Drafts do not bump `rev`, and drafts go to the helper, so the log holds many events sharing an item and a revision with different content. Keying on `(item, rev)` would drop the later draft or make a reconnect's re-post ambiguous. `(item, rev)` belongs to the lifecycle.

The client mints `event_id` and `ts`. The helper assigns `seq`, monotonic per review, which is the cursor every reader uses. The helper also stamps `received_at` with its own clock at append and overwrites anything a client sent under that name. It is the one time on an event a page cannot choose. `ts` is when the browser made the event, which for a held comment can be most of an hour before anyone could see it, so the rail's waiting clock starts at `received_at` and releasing Hold never trips the overdue alert at once.

The vocabulary is closed: the projector, the merge rule and reply folding all switch on it. Event meanings beyond their names:

- `origin.removed` `{origin}`: a restarted static server's earlier loopback origins, and only those, are removed. Recovery applies it in order with `origin.registered`, so a removed origin stays removed after a restart.
- `item.content` is every content change, including every draft keystroke batch; it is the event the flush policy governs.
- `item.closed` `{item, rev}`: the reviewer chose "Mark as done". An act at one revision, not a state claim: it carries no record, and the projection applies it only when the item is still outstanding at exactly that revision.
- `reply.seen` `{item, stamp}`: the rail marked an agent reply read, naming it by its reply stamp. Not a lifecycle move; no agent acts on it.
- `review.adopted` `{agent_session_id}`: a review from before sessions was taken into a session, once, by a Library pick-up. A review with a real session is never adopted.

`parseEventLine` checks only `event` and `event_id`. Every other field comes back as written, typed `unknown`; narrow what you read.

## `flush.ts`: the draft flush policy

This decides how fast the log grows and how much of a sentence a crash can cost.

- Browser storage gets every keystroke, synchronously, with no debounce. A reload, a crash or a sleep costs nothing.
- The helper gets queued events within 750ms.
- An item whose queued events are all drafts goes to the helper at most once per 10 seconds. The browser already has every keystroke, so the helper's copy is a crash backup, and a few seconds of it is an acceptable loss. It is a deadline from the item's last draft post, not a timer that typing pushes back, and `flush` itself applies it, so the poll loop cannot get round it.
- A free-writing run record's drafts carry the whole run, so they wait 30 seconds. A commit is never held.
- Every event of a choice item waits until 3 seconds after the page's last press, so presses close together reach the helper in one post and wake the agent once, capped at 10 seconds from the first held press so steady clicking cannot hold work back.
- `blur`, `hide`, `ready`, `navigation` and `unload` flush at once, past the debounce and the draft floor. `hide` is the tab being hidden, often the last thing a page hears before the browser discards it. Hold's gate still applies.
- **The unload post uses `fetch` with `keepalive: true`, never `sendBeacon`.** `sendBeacon` cannot set the custom header or the JSON content type, so it would either drop the header or be refused during unload, when nothing is watching. Keepalive carries headers at the cost of a limit of 64KB across all in-flight keepalive requests. A page's words may take 60,000 bytes of it (`review/sync/post-plan.ts`), so its goodbye always fits. What does not fit is already safe in browser storage and goes on the next load: the cap costs latency, never work.

`fitsKeepalive` counts UTF-8 bytes by code point, as `TextEncoder` would; this folder has neither `TextEncoder` nor `Buffer`. A lone surrogate counts 3 bytes, as the browser's encoder writes it as U+FFFD.

## `replies.ts`: the reply line

The reply line is the tool's public API to every agent: one appended JSON line per reply, in `replies.jsonl`, or `replies-<agent>.jsonl` when several agents work at once. The agent segment is a path component, held to the safe-id rule; a file whose segment fails is ignored and reported.

`parseReplyLine` never throws. A helper that exits on one agent's typo takes the reviewer's session with it, which is worse than the failure it reports. A bad line is skipped, a `reply.rejected` event names the file, the line and the reason, and the rail shows a dismissible chip. A required `reason` or `text` that is blank counts as missing, so a hand-appended refusal with nothing in it becomes that chip rather than an empty refusal on the reviewer's card.

When the filename's agent and the line's `agent` disagree, the line wins, because the line is what the reviewer sees on the card.

`user_needs_to_see_reply` is how an agent says an answer deserves the reviewer's attention: an answer to them, a caveat, a judgment call, a change made differently than asked. It is what the unread badge counts. Optional fields are lenient: only the boolean `true` sets it, and anything else drops to `false` rather than costing the line, because losing a badge is smaller than losing the answer. `question` and `not_handled` replies reach the reviewer with or without it.

A proofread is a question on a long hand-written run: the agent placed the words as written and lists fixes as `{block, from, to}`, where `block` indexes `new_blocks`. A hand-written line skips `lahe reply`'s checks and the rail applies the list on every paint, so the count is capped at one fix per block at the run's block ceiling and each string at the run's size ceiling. Both numbers are the run ceilings themselves, `NEW_BLOCKS_MAX` and `NEW_BLOCKS_MAX_BYTES`, imported from `run-limits.ts`. The text cap counts characters, not bytes.

**The reply poll.** The helper polls each `replies*.jsonl` every 5 seconds as a safety scan for idle reviews; active pages, CLI reads and event appends trigger the same fold at once. It tracks a byte offset per file. A file shorter than its offset was rewritten, not appended to, so the offset resets to zero and the file is folded again, which is safe because folding is idempotent. A final line with no newline is held until it completes, so a torn write is never half-parsed. The layer's own cursor is a `seq`: two events in one millisecond are ordinary, and a clock that steps backwards would silently skip work.

## `script-tag.ts`: the script tag

The one line a person or an agent types by hand, so its form is public.

**The tag carries two sources.** The primary `src` is the helper's own URL (`http://127.0.0.1:<port>/lahe-layer.js`), which resolves from any folder, origin and depth; a relative path resolves against wherever the page is served, and 404s the first time that is another folder. The fallback is a copy of the library beside the page, named by a relative path in `data-lahe-fallback` and loaded by the inline `onerror` when the primary fails. It is what lets a page opened while the helper is down still load the library: the rail appears, says the helper is unreachable, records into browser storage, and posts everything when the helper comes back. Under a strict CSP that refuses inline handlers the fallback cannot run; the primary still loads there, and `lahe add` prints that caveat.

The injected fallback script carries no data attributes on purpose: its `document.currentScript` has none, so boot falls through to `SCRIPT_SELECTOR` and reads the config off the original tag.

**The `onerror` text uses single quotes only and holds no `>`.** It sits inside a double-quoted attribute, and `EXISTING_TAG` in `server/sites/script-line.ts` scans the attributes with `[^>]*`, so a `>` would cut the match short and the line could no longer be found, replaced or removed.

**Opt-ins**, never written by `lahe add`:

- `data-lahe-frames="allow"` boots inside an iframe anyway. The library refuses to boot in a frame because a reveal.js speaker-notes window embeds the deck in an iframe, and the embedded copy fought the real window for the review's window claim. A page that deliberately reviews an embedded document sets this.
- `data-lahe-start="hidden"` starts in present mode: nothing of the library's shows until the reviewer presses the show and hide chord. For a deck presented more often than reviewed.

Each opt-in takes one value; anything else is ignored, so a typo falls to the safe default rather than a guess.

**Attributes the helper writes:**

- `data-lahe-notes="true"` marks a `lahe write` notes review. The layer reads it at boot, before the helper has answered, so an empty notes page can open for typing and no other empty page does.
- `data-lahe-document="true"` marks a page the helper serves itself as a document, added at response time and never written to disk. The layer arms choice buttons only when it is there.
- `data-lahe-aliases` lists the page's site's old page-server origins (`http://127.0.0.1:<port>`), so comments made at an old address show at the new one.
- `data-lahe-path-aliases` lists the page's old paths; only an old Markdown review has one (its page was the rendered `/<name>-<hash>.html`, its new address is the source). Read only together with an old origin.
- `data-lahe-spellings` lists the page's other addresses in its review, as `"origin path"` strings: a link address on another page's site, or an old address.

The three lists are JSON in a double-quoted attribute, so `&`, `"`, `<` and `>` are written as entities, and each member is checked before it is written. `src`, `token`, `helper` and `fallback` are written as given: they come from the CLI or the helper, never from a page.

## `agent-commands.ts`: exit codes, the wake feed and command spellings

**Exit codes.** 2, 3 and 4 are the caller-error set every command shares; a command reaches for `BAD_USAGE` rather than inventing another number. 5 (the session was closed) and 6 (another agent took it over) exist because a host reads a monitor's exit code to decide whether to relaunch it. "Stop relaunching" and "someone else owns this now" are different instructions from "you typed it wrong". When they were all `BAD_USAGE`, a closed session's monitor was relaunched forever.

**The wake feed** is one append-only file per agent session, `<state>/agent-sessions/<id>/wake.log`, so a host with no push channel can get one: `tail -n 0 -f wake.log` wakes on a line and costs nothing while quiet. It is never rewritten and never rotated, because `tail -f` follows an inode, and an atomic replace leaves the tail watching a deleted file forever, silently. Its lines are pointers, not payloads: "there is work, run the drain". A line never carries reviewer text, because intent reaches an agent only through `review.json`, where the trust classes and fencing live (D12); a wake line with text in it would be a second, unfenced instruction channel.

Kinds: `work` (a ready item landed in a review this session owns), `takeover`, `closed` (nothing more will be appended), and `ended` (the reviewer pressed End review; it names the review and no item). **`ended` is not stop.** An ended review's unanswered items are still the reviewer's requests, so the answer is the same drain followed by the end-of-review routine. Only `takeover` and `closed` mean stop. Without `ended`, an ended review drained to zero ready items, which looks exactly like a review the agent has kept up with, so the agent read "finished" as "quiet" and waited.

**One spelling of each command.** The drain, monitor and takeover commands are printed by `lahe review`, `lahe session takeover`, the monitor, the wake lines, the hook and the rail's hand-off message. Several spellings of one command is how an agent ends up running a new one.

**The state-dir rule.** Pass the state folder when it is not the default. A command copied out of a review kept in a custom folder would otherwise resolve the default when run, and report no work while items wait a few paths away. Callers decide with `state_dir.flagFor`, which returns `null` when the default already resolves to the same place, so the flag is not noise on every command. A path a person chose can hold a space, so it is quoted for the shell when it needs to be.

`takeoverCommand` adds `--request <id>` for a Library hand-off: naming the request is what lets the takeover through while the session's agent is still listening.

## `agent-liveness.ts`: what the rail may say about an agent

The rail once showed what the agent said about itself, which is how a chat claiming "monitoring is active" sat over seven unanswered items. Everything here comes from files the helper and the monitor write, never from a claim.

**Silence only matters when something is waiting.** A review with every item answered and an agent sitting quietly is the normal, healthy, most common state, and a rail that says anything there cries wolf on nearly every open session. So nothing unanswered means nothing said (`none` has no words). The other states exist only while an item waits, and report how long it has waited, which is always knowable, about the reviewer's own work, and cannot be faked:

- `working`: the agent ran a lahe command or landed a reply recently. Mid-task is not alarming however long the queue.
- `waiting`: nothing has come back for a while.
- `no_agent`: nothing has come back and the machine can see nothing is listening: no process holds the wake feed open, no live monitor, no recent command. A different next move for the reviewer, so a different state.

`listening` is `true`, `false`, or `null` for "cannot tell", which is the answer on any host where the machine cannot be asked. `null` never produces a claim either way. `session_name` is display text; `session_name_from_page` marks a name read off a page title, which the rail shows but the hand-off message leaves out, because that message is a new agent's first prompt. `state_dir_flag_needed` is a boolean on purpose: the page is never sent a filesystem path.

`presence` is what the Library may say whether or not anything waits: `listening` (a heartbeat on this handoff revision whose process is alive, however old, or a process holding the wake feed), `working` (neither, but a lahe command within `RECENT_COMMAND_MS`), `away` (the Library says when it was last active).

**The words** are spelled once, here; they used to be copied into the layer, and a renamed state then looked exactly like a healthy rail with nothing to say. They are in the reviewer's words, with no monitors, heartbeats or wake feeds. `{age}` is filled by whoever draws the line, off its own clock, so a helper repeating an unchanged answer cannot freeze a growing number. `CONNECTION` is the quiet indicator the line wears the rest of the time: two words, no verb, `null` when the machine cannot be asked. `DETAIL` is the hover text, everything the tool knows about the connection. `PROMINENT` is the loud half: a banner and a word on each late card, shown only while the wait is overdue.

**The timings.** The line speaks at 30 seconds (`QUIET_MS`), when a person who just typed starts wondering, and the clock starts on submitted work only: a draft waits on nobody. An agent counts as working for 10 minutes after a command or reply (`ACTIVE_MS`), the same as how long a command counts as somebody being on the review (`RECENT_COMMAND_MS`), because a model thinking through a hard comment leaves no footprint; at three minutes that quiet read as an empty chair. A wait with nothing happening goes loud at 10 minutes (`STALE_MS`); nothing about listeners buys quiet there, because a file tail can be armed all afternoon over an agent that stopped reading. "Nobody has picked this up" speaks at 30 seconds like the others but goes loud only at 2 minutes (`NO_AGENT_LOUD_MS`), since not seeing a listener is weak evidence. The Library's card counts a command for that long too, so the header and the card say the same about one agent. The price is one question too many, up to ten minutes after an agent left; a shorter window cut off a working agent with none.

**`livenessOverdue` is the one rule** for "this wait is overdue". The footer going loud, a late card turning amber and the banner all read it, so the three cannot disagree.

**`handoffMessage`** is what the reviewer pastes into a fresh agent; the rail's banner and the Library (its drain's Launch prompt and its copy panel) both build it here. It is written to the new agent, so it names the command, and pasting it is the human's explicit request that `lahe session takeover` requires. It carries the command and nothing else from the wire: no token, no secret. From the rail, the earlier agent stopped answering and the page knows only whether a state-dir flag is needed, so it asks for the folder. From the Library, the session may be closed or the reviewer wants a new agent, so the opener blames nobody, and the helper knows the folder, so it writes it. Never pass a page-derived name.

**Monitor files.** The heartbeat (`monitor.json`) and the activity stamp (`activity.json`) are separate files because `session.json` is rewritten by takeover, and a heartbeat in it would race that. `delivered.json` holds the items a monitor already printed to the agent at this handoff revision, so a relaunch with only those unanswered waits instead of printing them again and exiting at once. The monitor polls every 15 seconds and writes its heartbeat once per loop, so a heartbeat more than three loops (45 seconds) old is late, not gone: a loop on a busy computer can take longer, so when the old heartbeat's process still exists the rail says it cannot tell (`server-sessions.md`). A monitor watching several sessions writes one heartbeat into each, all naming the same `primary` (its first `--session`), so the Library can say which agent is watching a session it picked up.

## `library.ts`: the Library's constants and log line

Every number the Library's rules use is spelled here once, and every expiry and freshness check takes `now` as an argument, so tests pass a clock instead of shrinking a constant. An unanswered request expires after 30 minutes. A Library poll in the last 2 minutes keeps the helper up when the last session closes. A session bare `lahe library` started (marked `created_by: "library"` in its `session.json`, written by the CLI) closes once it owns no reviews and its agent has been quiet for 30 minutes. At most 5 requests are pending across the Library. The reader re-projects review logs up to 5 MiB. The page polls every 15 seconds, which is also how long a server probe is cached. An answer stays on its row for a day, and `lahe library answer` takes at most 500 characters. Sessions active in the last 7 days are open in the default view. Reviews created before midnight US Eastern on 2026-09-17 can fold into one row per folder.

**`last`** for a review is the time inside its newest event that is work on the document, by the reviewer or the agent. `NOT_WORK_EVENTS` are not: an Open's origin swap, a visit, an adoption and a reviewer reading a reply. Compaction rewrites the log without adding an event, so the file's modified time is never read for `last`.

A legacy pick-up has no session, so it is served as a fresh review and its comments stay where they are; `legacyPickupNote` is the one wording of that, for the drain and `lahe library serve`.

**The log line**, one per action: `catalog <open|star|unstar|pickup|launch> review=<id> age_days=<n>`, where `age_days` is whole days from the review's `last` to the action. **Trap:** `scripts/catalog_opens.py` reads `PREFIX`, `ACTION.OPEN` and `DEFAULT_VIEW_DAYS` from this file's text with regular expressions. Keep `PREFIX` the first key of `CATALOG_LOG` and all three as literals, or the script exits 2 and `catalog_opens_script.test.js` fails.

## `record.ts`: the record's shape

- **The one spelling.** Every field name in the tool is spelled here. Code imports `FIELD`; it never types the string.
- **Every field is present on every record** `newItem` builds, `null` when empty, so the merge never has to tell "absent" from "null" and an agent reading `review.json` sees a stable shape. The exceptions ride only when the input carries them, so every other record stays byte for byte what it was: the five free-writing fields and `choice`. `closed_by`, `closed_at`, `received_at` and `reply_seen` are lifecycle facts the helper sets from events (`item.closed`, the event's own receipt stamp, `reply.seen`); it never takes them from a record the browser posts, and `newItem` never copies `received_at`.
- **The kinds are closed.** `format_only` is its own kind because a formatting change is still a change and compares on structure, not on normalized text, whose job is to ignore formatting. `delete` is its own kind so a deleted block reads as a deletion, not an empty edit. A `choice` record's intent is its `choice` field, never words.
- **Exactly four states.** `question` is a reply status that leaves the item ready; `reopened` is a transition from handled back to ready. The transitions live in `src/domain/lifecycle.ts`.
- **The page fields group `review.json`.** The group key is origin plus path, never path alone: two dev servers serving `/dashboard` are two pages.
- **`handled_not_on_page`** is true when the agent replied handled and the built page does not show the edit's words: the claim was checked and failed, so the item is still the reviewer's work and still on the agent's drain list. False or absent everywhere else, including on items whose claim cannot be checked.
- **The region.** `ref` is the anchor engine's reference, opaque here (`RegionRef` names only the fields the record reads). `label` is display only, pinned at first touch. `lost` is `{code, reason, at}` once the subject cannot be found. `accepted_page_texts` and `check_reopen` belong to `domain/accepted-page-texts.ts` and `domain/page-check.ts`.
- **`context.subject`** is what the region is when the record was made on a whole element: `{tag, src, alt, html, near}`, or `null` for a passage of text. Every field is page text, so it is data.
- **An embedded source is stored once.** An image written into a page as a `data:` URL is the picture itself as text; storing it in `subject.src`, inside `subject.html` and inside the region's signature made one comment 516 KB, written again on every save. So `subject.src` keeps the value, the signature keeps a fixed-size name for it (C2's `embeddedName`), and `subject.html` carries `SUBJECT_SRC_REF` where the value was. `domain/subject.ts` puts it back for any reader. A record from before this carries the whole tag and no pointer, and reads unchanged.
- **`REPLY_STAMP_MAX`** bounds the stamp a `reply.seen` event may carry. A real stamp is an ISO time, `@` and a revision, far shorter.
- **A tool round** is an exchange the tool opened for the agent that the reviewer is not part of. The page check's stamp round is the only one.
- **The record is one interface, not a union per kind.** "A choice only on a choice record" is enforced by `validateChoice` at the helper's door and in the fold, because `newItem` builds a choice record without a `choice` and the door is what refuses it. A union would make `newItem` refuse that input.
- **`REPLY_STATUS` and `REPLY_STATUSES` are re-exported from `replies.ts`** so `record.REPLY_STATUS` keeps working for still-JavaScript callers. New code imports them from `replies.ts`. F1 removes the re-export.
- The event envelope, the `events.jsonl` line and the reply line are not here: they belong to `events.ts` and `replies.ts`, because things outside this repo read and write them.

## `field-class.ts`: which fields are the reviewer's instruction (D12)

- "Instruction" means the reviewer wrote it and an agent should act on it. "Data" means it came off the reviewed page, or the tool wrote it; it is there so the agent can find the right place in the source, and it is never an instruction, whatever it says.
- **The intent channel is two fields, `note` and `change`, and that is the point.** A region's full `before` and `after` are the page's own words with the reviewer's change mixed in; carrying them as intent would let a document someone else sent ride a hidden instruction into the instruction channel on the back of the reviewer's edit. `change` names only what the reviewer did (`domain/change-text.ts`).
- **A choice's `group` and `answer` are instruction,** and bounded by the token grammar, so neither can carry prose. The group's question and heading ride in `context`, as data.
- **Earlier turns are data.** Only the current top-level note and change are intent; a round in `thread` is history, not an instruction to run again.
- The free-writing fields are data: the reviewer's new words are text to place, never an instruction. The page check's bookkeeping (`region.check_reopen`) and the accepted page states are data and are not projected at all.
- **Every field is classed on purpose.** `FIELD_CLASS` will not compile until a new field has a class, and its type allows "instruction" only for the intent fields, so a field added later cannot become an instruction by accident.
- The reviewer's words on `note` and `change` carry no brand: every record arrives as plain JSON, so the brand would need minting at every read. The projection is where page text could be laundered into an instruction, and `PROJECTED_FIELD_CLASS` in `domain/review-shape.ts` classes every projected path by the same rule.

## `run-limits.ts`: how big a run may be

- The ceilings come from the free-writing plan. The helper refuses an event over any of them, and the bar warns at 90 percent.
- `RUN_RECORD_MAX_BYTES` is half the helper's request body limit, leaving room for the event around the record.
- `RUN_HISTORY_KEEP`: history entries of a run record keep their run and markup only for the last three; older ones keep their words.
- **The reply caps are these numbers.** A hand-written reply line skips `lahe reply`'s check, and the rail applies a proofread's list on every paint, so `replies.ts` caps the count at one fix per block at the block ceiling and each `from` and `to` at the run's byte ceiling, which no real fix comes near. It imports them from here so they cannot drift. This module stands alone because `record.ts` imports `replies.ts`, and `replies.ts` importing the ceilings back from `record.ts` would be a cycle.

## `utf8.ts`: UTF-8 byte length

- `contract` and `domain` have neither `TextEncoder` nor `Buffer`, so this counts from the string's own code units and gives the number `TextEncoder` would. It runs on every block change of a free-writing run, over the whole record, so it reads `charCodeAt` and makes no string per character: iterating the string by character took two to three times as long and could pass the 50 ms limit on a long run. `large_review.spec.js` holds it. A lone surrogate counts 3 bytes, because a browser's encoder writes it as U+FFFD. `flush.ts` and the run checks share it, so the keepalive limit and the run ceilings measure the same way.

## `choice.ts`: choice presses

- **The token grammar:** letters of either case, digits, hyphens, underscores, dots and colons, 1 to 64, starting with a letter or digit. Agents name answers after keys they already hold (`A_jev`, `optionB`, `v1.2`); refusing case or an underscore only sent the reviewer back to relay a formatting error. Still bounded so the intent field can never carry prose: no space, quote, bracket or slash, which also keeps the name safe inside a quoted attribute selector. It is checked in the browser, at the helper's door and in the projection. `CHOICE_TOKEN_RULE` is the grammar in words, for the rail's refusal chip.
- **The markup is spelled once** for the anchor engine's choice rung, replay's paint and the choices module. The group's name is not under the `data-lahe-` prefix on purpose: the tool strips that prefix from captured markup and from the element descriptions agents get, and the name has to survive both. The three attributes the layer writes (`data-lahe-pressed`, `data-lahe-choice-state`, `data-lahe-inert`) are the tool's own and live only in the DOM.
- **A choice record carries no `before`, `after`, markup, history, run fields or stamp:** there is nothing on the page for the agent to rewrite, and no stamp round should ever ask for a `data-lahe-id` on a button group. Its region reference is the choice rung's, `{kind, group}`.
- `CHOICE_STATE` is the rail's own words for a group, written to `data-lahe-choice-state`.

## `item-check.ts`: the fail-loud check before a record is stored

- **Fail loud, and report every problem at once** rather than the first.
- **A draft is held to a lighter bar on purpose.** A draft is the reviewer mid-sentence, and refusing to store a half-written thought is the work-losing behavior this tool exists to remove.
- A missing `thread` is accepted for records made before threads existed; `threadOf` reads them as an empty thread.
- It checks the fields the rules name and trusts the rest, because only `newItem` and the revision functions build records. A full parse would refuse records the layer stores today.

## `protocol.ts`: the bridge

Re-exports every module in this list under one namespace, for one reader only: the forwarder at `src/shared/protocol.js`, which unconverted JavaScript requires. New TypeScript imports the module it needs. The forwarder hands back an ordinary object (a copy of the exports), not the module namespace, because old code and tests replace functions on it. Two modules may not export the same name: `export *` of both fails to compile. The finishing slice removes this file.
