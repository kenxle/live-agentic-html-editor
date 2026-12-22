---
read-when: Building or reviewing slice SV3 of the TypeScript migration.
---

# SV3 spec: sessions, request checks, the site registry and Markdown pages, rebuilt under `src/server/`

Written against `1d1468f0` (SV2a finished on top of main with SV2b merged). The build branch must contain it.

SV3 converts five server files: who owns an agent session and what the rail may say about it, which request is refused, which folder has which name, and how a Markdown file becomes a page. `site_index.js` is the fifth. The plan gives it to no slice, and `sites.ts` cannot import it while it is JavaScript, so it comes along.

Most behavior stays exactly as it is. What a person or an agent can notice is in section 7. Four points matter most:

- **No request check is weakened, merged or moved.** One log line that any web page can write without limit gets a limit (D5). Section 5 has every check, the test that holds it and how to see that test fail.
- **A slow monitor is no longer "nobody".** Today a monitor whose loop took over 45 seconds reads as gone, and the rail says no agent is listening while it runs (D1, D2).
- **The registry survives a torn write and a failed one.** Three ways to lose a name or hand it to the wrong folder were found by running the old code (D8 to D10).
- **Drawing a page stops copying its files again.** Every draw writes 112,868 bytes of fonts, plus 2,552,223 bytes when the page has a diagram (D6).

**This is two builders' work.** SV3a is sessions and request checks. SV3b is the registry and Markdown. The halves import nothing from each other and share only the manifest. Each merges on its own, in either order. One Sonnet builder each.

## 1. Scope

### Old files

| File | Lines | Comment | Blank | Code | Half |
| --- | --- | --- | --- | --- | --- |
| `agent_sessions.js` | 706 | 238 | 53 | 415 | SV3a |
| `auth.js` | 546 | 199 | 41 | 306 | SV3a |
| `sites.js` | 639 | 130 | 52 | 457 | SV3b |
| `site_index.js` | 101 | 28 | 11 | 62 | SV3b |
| `markdown.js` | 757 | 191 | 56 | 510 | SV3b |
| **Total** | **2,749** | **786** | **213** | **1,750** | SV3a 721, SV3b 1,029 |

### New modules

| Module | From | Its one job |
| --- | --- | --- |
| **SV3a** | | |
| `src/server/http/auth.ts` | `auth.js` | the one place a request is checked, and the log line that names the failed check |
| `src/server/http/check-parts.ts` | `auth.js` | what the server's three check blocks share: comparing a secret, asking for JSON |
| `src/server/http/catalog-check.ts` | `auth.js` | the Library's checks, and the Library token |
| `src/server/http/site-check.ts` | `auth.js` | the checks on `site.bind` and `review.retire` |
| `src/server/http/proof.ts` | `auth.js` | signed requests and answers for the menu bar app |
| `src/server/sessions/agent-sessions.ts` | `agent_sessions.js` | the session records: create, close, reopen, take over, name |
| `src/server/sessions/session-names.ts` | `agent_sessions.js` | what a session name may hold |
| `src/server/sessions/monitor-files.ts` | `agent_sessions.js` | the three small files an agent's commands write: heartbeat, last command, items printed |
| `src/server/sessions/liveness.ts` | `agent_sessions.js` | what may be said about whether an agent is there |
| `src/server/sessions/command-block.ts` | `agent_sessions.js` | the commands printed for an agent |
| **SV3b** | | |
| `src/server/sites/sites.ts` | `sites.js` | the registry: find, name and change a site |
| `src/server/sites/site-entry.ts` | `sites.js` | what one site's record may hold, and which root may be a site |
| `src/server/sites/site-names.ts` | `sites.js` | the name a folder gets |
| `src/server/sites/registry-files.ts` | `sites.js` | reading and writing `sites.json` and `sites.log` |
| `src/server/sites/worktree.ts` | `sites.js` | which main checkout a worktree belongs to |
| `src/server/sites/cli-secret.ts` | `sites.js` | the CLI secret file |
| `src/server/sites/site-index.ts` | `site_index.js` | finding sites by path |
| `src/server/rendering/markdown.ts` | `markdown.js` | one Markdown file into one HTML page |
| `src/server/rendering/markdown-source.ts` | `markdown.js` | reading the source safely, and the paths made from its name |
| `src/server/rendering/frontmatter.ts` | `markdown.js` | the block at the top of a file, and its style line |
| `src/server/rendering/marked-body.ts` | `markdown.js` | the page's body when marked draws it |
| `src/server/rendering/pandoc-body.ts` | `markdown.js` | finishing the body pandoc wrote |
| `src/server/rendering/link-html.ts` | `markdown.js` | one link's HTML, the same for both |
| `src/server/rendering/heading-ids.ts` | `markdown.js` | GitHub's heading anchors |
| `src/server/rendering/entities.ts` | `markdown.js` | escaping text and reading entities |
| `src/server/rendering/doc-style.ts` | `markdown.js` | the house stylesheet, the fonts and the diagram script |
| `src/server/rendering/artifact.ts` | `markdown.js` | writing a page to the state folder with what it needs beside it |
| `src/server/rendering/place-beside.ts` | new | putting one file beside a page, unless it is already there |

Ten modules in SV3a, eighteen in SV3b.

### Edits outside the new modules

| File | Edit | Half |
| --- | --- | --- |
| `src/contract/request-checks.ts` | Export `headerValue`, `textOf` and `refusal`. No change to what they do. The server's blocks use them, so the refusal sentence and the way a header is read exist once | SV3a |
| `src/contract/agent-liveness.ts:73` | The `agent_unknown` sentence (D3) | SV3a |
| `src/server/rendering/styles.ts:15` | Remove `export { isStyleId, RESERVED_ID }`. `copyBeside` places files through `place-beside.ts` (D6) | SV3b |
| `vendor/marked/marked.d.cts`, `vendor/marked/README.md` | Add marked's own type file (below) | SV3b |
| `scripts/eslint-rules/no-js-imports.ts` | Allow exactly one path (below) | SV3b |
| `src/service/index.js:511,564` | The CLI secret (D12) | SV3b |
| `src/service/page_routes.js`, `src/service/routes.js`, `src/cli/commands/review.js` | Five calls that reached pandoc or a constant through `markdown.js` (section 3) | SV3b |

**Importing marked.** `marked-body.ts` imports the vendored `marked.cjs`. The checker needs its types, and marked ships them: `lib/marked.d.cts` in the npm package `marked` 15.0.12, whose `lib/marked.cjs` is byte for byte the file vendored here (SHA-256 `0a8051a2…a0965` for both). Copy it to `vendor/marked/marked.d.cts` unchanged (728 lines, SHA-256 `2f9501a28443c63187a4a868f2e33807640191569144bc65c9127ed0a6ee9f3b`) and name it in the README. `npm pack marked@15.0.12` in a scratch folder gets it. It is a type file: nothing loads it when Lahe runs, and `dependencies` stays empty.

```ts
import markedPackage from "../../../vendor/marked/marked.cjs";
import type { Token, Tokens } from "../../../vendor/marked/marked.cjs";
```

This was built in a scratch copy: it type-checks with no change to any `tsconfig`, and runs on Node 24. ESLint refuses it through `lahe/no-js-imports`, so the rule gets one exemption: the specifier `"../../../vendor/marked/marked.cjs"`, compared whole. In the same commit `test/unit/strictness_gate.test.js` gains a fixture `src/server/imports-vendored-js.ts` that imports another `.cjs` under `vendor/` and must still be refused.

### Forwarders

```js
// src/service/agent_sessions.js
module.exports = Object.assign({}, require("../server/sessions/agent-sessions.ts"), require("../server/sessions/session-names.ts"), require("../server/sessions/monitor-files.ts"), require("../server/sessions/liveness.ts"), require("../server/sessions/command-block.ts"));
// src/service/auth.js
module.exports = Object.assign({}, require("../server/http/auth.ts"), require("../server/http/catalog-check.ts"), require("../server/http/site-check.ts"), require("../server/http/proof.ts"));
// src/service/sites.js
module.exports = Object.assign({}, require("../server/sites/sites.ts"), require("../server/sites/site-entry.ts"), require("../server/sites/site-names.ts"), require("../server/sites/registry-files.ts"), require("../server/sites/worktree.ts"), require("../server/sites/cli-secret.ts"));
// src/service/site_index.js
module.exports = require("../server/sites/site-index.ts");
// src/service/markdown.js
module.exports = Object.assign({}, require("../server/rendering/markdown.ts"), require("../server/rendering/markdown-source.ts"), require("../server/rendering/frontmatter.ts"), require("../server/rendering/entities.ts"), require("../server/rendering/doc-style.ts"), require("../server/rendering/artifact.ts"));
```

- `check-parts.ts`, `heading-ids.ts`, `link-html.ts`, `marked-body.ts`, `pandoc-body.ts` and `place-beside.ts` have no JavaScript caller and stand behind no old path.
- No two modules behind one path export the same name. Add `test/unit/server_forwarders_sv3a.test.js` and `_sv3b.test.js`, copies of `server_forwarders_sv2b.test.js` with these lists.
- In `src/shared/manifest.js` the five entries move from `NON_BUNDLE_FILES` (`auth`, `agent_sessions`, `sites`, `site_index`, `markdown`) to `FORWARDERS`, owner `TypeScript SV3`.

### Order of work

Each step is test first and committed when its tests pass.

**SV3a**

1. The three exports in `request-checks.ts`, then `check-parts.ts`
2. `catalog-check.ts`, `site-check.ts`
3. `proof.ts`, against `proof_vectors.json`
4. `auth.ts`, its forwarder, and the comparison for auth (section 6). Do the "can it fail" table of section 5 here, while it is fresh
5. `session-names.ts`, `command-block.ts`, `monitor-files.ts`
6. `liveness.ts` with D1 to D3
7. `agent-sessions.ts`, its forwarder, the comparison for sessions
8. Docs, browser specs, hand-back

**SV3b**

1. `site-entry.ts`, `site-names.ts`, `worktree.ts`, `cli-secret.ts`
2. `site-index.ts`, `registry-files.ts`, `sites.ts`, the two forwarders, the comparison for the registry
3. `entities.ts`, `frontmatter.ts`, `markdown-source.ts`, `heading-ids.ts`, `doc-style.ts`
4. marked's types and the lint exemption, `link-html.ts`, `marked-body.ts`, `pandoc-body.ts`, `markdown.ts`
5. `place-beside.ts`, `artifact.ts`, `styles.ts`, the forwarder, the caller edits, the comparison for pages
6. Docs, browser specs, hand-back

**Linux with Chromium is enough to build both.** Four things need the Mac and are the orchestrator's, at the checkpoint: `npm run check:menubar` (the Swift half of the proof vectors), the Firefox and WebKit lanes, and two cases that skip on a disk where `Todo.md` and `todo.md` are two files (`realpath_one_kind`, `mount_files` V18). SV3b's builder installs pandoc 3 first; without it 22 of the 29 cases in `pandoc_render` skip and prove nothing. A skipped case is reported as not run.

### Docs

A new `docs/ongoing/code/server-http.md`, and new sections in `server-sessions.md`, `server-sites.md` and `server-rendering.md` (section 10). Paths named elsewhere that change:

| Where | Names | Half |
| --- | --- | --- |
| `docs/ongoing/LIBRARY.md:33,106`, `docs/ongoing/MENU_BAR.md:45`, `docs/CONTRACTS.md:1186`, `docs/ongoing/code/contract.md:227` | `auth.js`, `agent_sessions.js` | SV3a |
| `docs/ongoing/FREE_WRITING.md:79,81,126`, `docs/ongoing/PERFORMANCE.md:68` | `sites.js`, `site_index.js`, `markdown.js` | SV3b |
| `CLAUDE.md:88,91,93`, `docs/ongoing/STYLES.md:7`, `docs/ongoing/STYLE_GUIDE.md:310`, `docs/ongoing/DOC_STYLE_BUILD.md:16,40,89,129,166` | `markdown.js` | SV3b |
| `vendor/marked/README.md`, `vendor/mermaid/README.md:12`, `vendor/stclair-doc-style/README.md:42,94` | `markdown.js` | SV3b |
| Comments: `lahe_render.lua:2,6,90,121`, `review.js:162`, `write.js:24`, `catalog_page.js:46`, `catalog_reader.js:27`, `rebuild.js:8`, `catalog_requests.js:33` | the old file names | each half its own |

Update `docs/features/20261112.01_typescript_migration/parts/target_layout.md` with the split modules and `site_index.js`. Run `npm run docs:tests` at the end of each half.

## 2. Behavior

Statements tagged **New** differ from today; the D number is in section 7. Everything else is today's behavior.

### SV3a

#### `http/auth.ts`: one call site (security)

- **B1.** `createAuth(options)` throws `createAuth: log is required` with no log and `createAuth: reviews is required` with no reviews.
- **B2.** `check(request)` looks the route up by name and runs exactly one block, chosen by the route's `auth`: `catalog_token`, `cli_proof`, `cli_secret`, or the review checks for everything else. A name that is no route throws `unknown route: …`; nothing is answered. The choice is an exhaustive `switch`, so a new kind of route does not compile until someone decides its block.
- **B3.** For a review route it first asks `reviews.ensureKnown(review)`, which may read one review from disk, and only then runs the checks. This is before the Host check, as today. `reviews.js` bounds it.
- **B4.** The review checks are the contract's `checkRequest`, in its order: Host, client header, JSON body, known review, token, origin. The three routes with `auth: "none"` get the Host check only. `auth.ts` adds one rule: when the check that failed is the origin, and the Origin header is a string, and `siteOriginAllowed(review, origin)` is true, the request passes with that review and that origin. No other failed check is ever looked at again.
- **B5.** A refusal is `{ ok: false, check, code, log, status }`, with `status` from the contract's table.
- **B6.** Each refusal by `check` writes one line, naming the check: the refusal's sentence, then ` [request <id>, <method and path>, origin <origin>]`. Each of the three values is JSON-quoted after being cut to 200 characters. A missing id or path is `"-"`, a missing or empty origin `"none"`, and with no path the route's name stands in.
- **B7.** The same refusal (same sentence, path, origin and headers) is written at most 8 times. After 256 different ones, one line says `further refusals are not logged until the helper restarts`, and then none are written. The key held in memory is a SHA-256, so no token is.
- **B8.** `refuse(request, code, detail)` is for a refusal that is no wire check, such as a body that is too large. The line is `refused <route or path>: <code> (<detail>) [request <id>]`, values quoted as in B6. It answers `{ ok: false, check: null, code, status, log: null }`.
- **B9.** `refuse`'s lines are limited like B7, by a counter of their own: the same route, code and detail at most 8 times, 256 different ones, then `further refused bodies are not logged until the helper restarts`. **New (D5).**
- **B10.** `addressKnown(review, origin)` is true when the review lists the origin, or when `siteOriginAllowed` answers exactly `true`. An unknown review and an unlisted origin give the same `false`.
- **B11.** No line, answer or thrown message ever holds a review token, the Library token, the CLI secret, a proof or a nonce. The refusals for a wrong token or secret carry no detail at all, and a refused proof says only which rule it broke.

#### `http/check-parts.ts` (security)

- **B12.** `sameSecret(presented, expected)` is true only when both are non-empty strings, of one length in bytes, that `crypto.timingSafeEqual` calls equal. Anything else, a repeated header or a missing secret included, is `false`.
- **B13.** `refuseUnlessJson` reads the content type up to the first `;`, trimmed and lowercased. Anything but `application/json` is refused, and the detail is that trimmed, lowercased type, or `none`.
- **B14.** A header is found whatever the case of its name, through the contract's `headerValue`. A missing header and one whose value is `undefined` are the same.

#### `http/catalog-check.ts`: the Library (security)

- **B15.** The checks run in this order, and the first that fails is the answer:

  | # | Check | Passes when | Detail in the log |
  | --- | --- | --- | --- |
  | 1 | `host` | `127.0.0.1:<port>` or `localhost:<port>` in any case at the server's own port, or exactly `library.lahe.localhost`, alone or with the pages port, once that port is known | the Host as sent |
  | 2 | `sec_fetch_site` | the value is in the route's list. The Library page alone also passes for mode `navigate` with destination `document`, or when all three Sec-Fetch headers are absent | the value, or `none` |
  | 3 | `custom_header` | on token routes, the client header is `catalog` | none |
  | 4 | `content_type` | on routes that take a body, JSON | the type, or `none` |
  | 5 | `token` | on token routes, the Library token (B12) | none |
  | 6 | `origin` | on routes that ask for it, exactly `http://` and the Host as sent | the Origin, or `none` |

- **B16.** Before the port is known, every Library request fails check 1. With no Library state at all, the same.
- **B17.** A pass never carries an origin, so no answer to a Library route can gain a CORS header.
- **B18.** `createCatalogState()` makes a new 64-character token from 32 random bytes for each server start. It is held in memory and written nowhere. `port` and `pagesPort` start `null` and are set by `index.js`. `markSeen(when)` keeps the time; `seenAt()` answers it as ISO text, or `null`.

#### `http/site-check.ts`: `site.bind` and `review.retire` (security)

- **B19.** In this order: `host` (a loopback name); `origin`, where **any** Origin header at all is refused, its value cut to 200 characters in the detail; `custom_header`, which must be `cli`; `content_type`; `token`, the CLI secret (B12), with no detail.
- **B20.** With no secret to compare against, every request is refused at `token`.

#### `http/proof.ts`: the menu bar app (security)

- **B21.** In this order. Every refusal's status is in the contract's table:

  | # | Check | Refused when | Detail |
  | --- | --- | --- | --- |
  | 1 | `host` | not a loopback name | the Host |
  | 2 | `sec_fetch` | any of the three Sec-Fetch headers is there | `<header> is a browser's` |
  | 3 | `origin` | the route refuses one and one is there | the Origin, cut to 200 |
  | 4 | `proof` | the raw CLI secret header is there | `the raw secret is refused here` |
  | 5 | `content_type` | a changing route with no JSON type | the type, or `none` |
  | | | *`headersOnly` stops here and passes* | |
  | 6 | `proof` | the time, nonce or signature header is missing or malformed | `no proof` |
  | 7 | `proof` | the server has no secret | `no cli-secret to check against` |
  | 8 | `proof` | signed before the server started | `signed before the helper started` |
  | 9 | `proof` | more than 30 seconds from now, either way | `outside the window` |
  | 10 | `proof` | the signature is not the one the secret gives | `the signature does not check` |
  | 11 | `proof` | the nonce was used | `a nonce already used` |

- **B22.** A nonce is kept only after everything else passed, so nobody without the secret can fill the list. It is kept until its own time plus 30 seconds. Expired ones are dropped at each look.
- **B23.** The signed text of a request is six lines joined by a newline: the request prefix, method, path with query as sent, time, nonce, and the body's SHA-256. An answer's is four: the reply prefix, nonce, status, body's SHA-256. Signatures are HMAC-SHA256 in lowercase hex, keyed by the secret's UTF-8 bytes. `test/fixtures/menubar/proof_vectors.json` holds every value, and the Swift app checks the same file.
- **B24.** With no nonce list given, a check that reaches step 11 throws. Only a `headersOnly` call may leave it out.

#### `sessions/session-names.ts`

- **B25.** `cleanName` answers the name trimmed, with control, zero-width, line-separator and direction characters removed, cut to 80 characters counted by code point. Anything else is `null`.
- **B26.** `fitName` first turns each run of white space into one space. A longer name is cut at the end of a word, loses trailing `,:;.-` and spaces, and gains `…`, all within 80. One word longer than that is cut hard.
- **B27.** `handoffName` is the session's name, or `null` when there is none or it came from a page's title (`name_source: "page"`). A hand-off is the first prompt a new agent reads, and a page's title is text the page chose.

#### `sessions/agent-sessions.ts`: who owns a session

A review names its session once, in its own `meta.json`, and that never changes; `reviews.js` holds that rule. This module holds who is looking after the session: its record says whether it is open, and `handoff_rev` counts how often it changed hands.

- **B28.** `read(id)` answers the record, `null` when there is none, and a made-up `{ schema: 1, id: "legacy", created_at: null, closed_at: null, synthetic: true }` for `legacy`. It throws `invalid agent session id "…"`, `agent session <id> has unreadable session.json: …`, or `agent session <id> has invalid session.json` when the schema or the id inside is wrong. It never repairs or replaces a record.
- **B29.** Fields it does not know survive a rewrite.
- **B30.** `create({ id, name, created_by })` makes an id (`s_` and 16 hex characters) when none is given. The order is: read, make the wake feed, then write the record, so an agent can tail the feed as soon as it has the id. An id that exists is returned as it is, name and all, and its feed is made if missing. `legacy` and unsafe ids throw. `created_by` is kept only when it is `library`.
- **B31.** `close` sets `closed_at` and adds one `closed` line to the wake feed. Closing a closed session changes nothing. A feed that cannot be written does not undo the close.
- **B32.** `reopen` clears `closed_at` and makes sure the feed exists. It does not change `handoff_rev`.
- **B33.** `takeover` works on an open or a closed session: `handoff_rev` goes up by one, `taken_over_at` is set, `closed_at` is cleared, and one `takeover` line goes to the feed. A name given replaces the old one; `undefined` keeps it, `null` or blank clears it. The older agent's monitor sees the new number and stops.
- **B34.** `setName` sets, or with nothing clears, the name. Only the source `page` is remembered.
- **B35.** `requireOpen` throws ``agent session <id> is closed; run `lahe session reopen <id>` `` for a closed one. `requireOpen`, `close`, `reopen`, `takeover` and `setName` throw `unknown agent session "…"` for a missing one and for `legacy`.
- **B36.** `list()` reads each folder with a safe name and sorts by id. A folder with no `session.json` is not a session and is left out. **New (D4).** An unreadable record still throws, with the session named: the server's rule for stopping itself reads that as "cannot tell" and keeps running, and a command must not say "no session is open" when it could not look.
- **B37.** `openSessions()` is `list()` without the closed ones.
- **B38.** A record is written beside and renamed, owner-only.
- **B39.** `watchingFeed(id)` gives the probe's last answer about the wake feed, `true`, `false` or `null`, and never waits. A probe that throws is `null`. `warmWatching(ids)` asks now and waits; a command uses it because it ends before a second look.
- **B40.** One probe per process, made at first use, unless the store is given one.

#### `sessions/monitor-files.ts`

- **B41.** `readMonitor`, `readActivity` and `readDelivered` answer `null` for a missing or unreadable file. A field of the wrong type is left out.
- **B42.** `writeMonitor` writes `{ pid, handoff_rev, at }`, and `primary` and `codex_thread` only when given. A missing `pid` is this process, a missing `handoff_rev` is 0, a missing `at` is now.
- **B43.** `clearMonitor(id, { pid })` removes the heartbeat only when its pid is the one given, so a monitor that stops never removes its successor's. With no pid it removes any. It answers whether it removed one, and a failure is `false`.
- **B44.** `writeDelivered` replaces the list of items the monitor printed; a key that is not text is dropped.
- **B45.** `touchActivity` records that a command ran. A failure is `null`: a status command never fails over it.

#### `sessions/liveness.ts`: what "listening" means

- **B46.** Three things say an agent is listening: something holds the wake feed open; a heartbeat of this `handoff_rev`, at most 45 seconds old, whose process exists; a `lahe` command in the last ten minutes. Any one of them makes `listening` `true`.
- **B47.** With none of them, `listening` is `false` only when the probe looked at the wake feed and saw nobody, **and** no heartbeat of this `handoff_rev` has a live process. Otherwise it is `null`: cannot tell. The second half is **New (D1)**.
- **B48.** `null` is never turned into "nobody". Only `listening === false` gives the state `no_agent`.
- **B49.** The state is: `none` with nothing unanswered; else `working` when a command or a reply came in the last ten minutes; else `no_agent` when `listening` is `false`; else `waiting`.
- **B50.** `presence`, which the Library shows, is narrower: `listening` for the first two of B46, `working` for a command in the last two minutes, else `away`. It keeps the 45 seconds. Section 12 says why, and who changes it.
- **B51.** A heartbeat with another `handoff_rev` counts for nothing, and `monitor_at` is `null` for it.
- **B52.** The answer names the session, its name and whether that name came from a page, and whether a command for it needs `--state-dir`. It never holds a path. An unreadable record gives an answer with no name, not an error.
- **B53.** `isListening(store, id)` is the yes-or-no question a command asks before it takes a session over. It is `true` for an open session when a heartbeat of its `handoff_rev` has a live process, **however old the heartbeat is**, or a command ran in the last ten minutes. The age is **New (D2)**. It is `false` for a closed, missing, `legacy` or unreadable session. It never starts `lsof`.
- **B54.** `monitorAlive(beat, rev)` is that heartbeat rule by itself, the one `hook.js` already uses. It is exported so the Library's queue and the monitor can take it over in their slices.
- **B55.** `pidAlive` is `false` for anything that is not a whole number above zero, and otherwise asks `processAlive`.

#### `sessions/command-block.ts`

- **B56.** `commandBlock({ dir, session })` answers today's text, byte for byte. Agents copy it, so it is compared whole against the old one. It names `--state-dir` when the folder is not the usual one. With either value missing it throws `agent_sessions.commandBlock: dir and session are required`.

### SV3b

#### `sites/site-names.ts`

- **B57.** A name is made from the root's folder and its two parents below home, outermost first, as lowercase labels joined by dots. Each run of other characters becomes one dash; labels are at most 63 characters, names at most 150, and a longer name drops its outermost parent. A notes page is named for its folder. Nothing left gives `doc`.
- **B58.** When that name is taken, one more parent is added; after that `-2`, `-3` and so on is added to the last label, cut to fit. `library`, `lahe`, `www` and `api` are always taken.
- **B59.** Home is compared as a real path, so a home reached through a symlink gives the same names.

#### `sites/site-entry.ts` (security)

- **B60.** `rootProblem` names the first thing wrong, in this order: `the root must be an absolute path`; `the filesystem root is never served`; `the state folder is never served`, for the folder and anything in it, compared as real paths; `the root is not there: …`; `a folder site's root is not a folder: …`; `a notes site's root is not a file: …`; `unknown site mode "…"`.
- **B61.** `cleanMounts` keeps a mount only when its prefix is `/.lahe-source/<hex>/` and its folder is an absolute path that `home-boundary.ts` allows. `cleanLinked` and `cleanMountFiles` keep absolute paths, once each, and safe review ids.
- **B62.** `parseEntry` answers `null` unless the root is text and the mode is one of the two. Fields it does not know are kept.

#### `sites/registry-files.ts` and `sites/sites.ts`: one name per folder, one writer

- **B63.** Only the server writes `sites.json` and `sites.log`. A registry made with `reader: true` writes nothing, not even a repair, and `bind` for a new root throws.
- **B64.** A root and mode have one name for ever, and a name is never given to a second root. No call removes a site.
- **B65.** A name is made only by `bind`. No page request makes one.
- **B66.** Every change is one line in `sites.log` first, then `sites.json` written whole, beside and renamed.
- **B67.** Before a line is added, a torn last line is ended (`finishLastLine`), so the new line can always be read. **New (D10).**
- **B68.** A change shows in memory only after its log line is written. When the append fails, `bind` and the `add` calls throw, and the registry in memory is as it was. **New (D9).** When the append worked and `sites.json` could not be written, the call throws, the change stands, and the next load takes it from the log.
- **B69.** A site's entry stays one object while the registry is loaded. A change replaces its `mounts`, `linked_files`, `mount_files` or `entry` property. Callers hold the entry and compare those properties by identity.
- **B70.** Loading:

  | `sites.json` | `sites.log` | Result |
  | --- | --- | --- |
  | reads | reads | the file, plus whatever the log has that it lacks. If anything was missing, `sites: N name(s) were in sites.log but not yet in sites.json; sites.json is written again` |
  | reads | does not | the file |
  | missing or unreadable | gives at least one name | rebuilt from the log, written back, and `sites: rebuilt sites.json from sites.log (N names)` |
  | missing | missing or empty | a new, empty registry |
  | missing | text, but no name | read-only: `sites: neither sites.json nor sites.log can be read; no new name will be made until one can` |
  | **unreadable** | **missing or empty** | **the same, read-only. New (D8)**: today an empty log beside a broken `sites.json` starts an empty registry that can be written |

- **B71.** A line in the log that does not parse is skipped. The last whole entry for a name wins, except its two lists: `mount_files` and `linked_files` only ever grow, so each is everything any line or `sites.json` holds for that name.
- **B72.** A registry that cannot be read refuses a new root with `the site registry cannot be read, so no new name is made; see <path>`, and still answers for the sites it has.
- **B73.** `bind({ root, mode, entry, mounts, containing })`:
  1. A bad root throws B60's sentence.
  2. With `containing`, a folder root and an entry, the deepest folder site that holds the file takes it: the answer is that site's name, `created: false`, and `entry` set to the file's path there. The site's own landing page does not change.
  3. A known root answers its site, with new mounts folded in and a changed entry kept.
  4. A new root gets a name, its worktree (B79), and the line `sites: new name <name> for <root> (<mode>)`.

  Nothing is written when nothing changed.
- **B74.** `addMounts`, `addLinked` and `addMountFiles` answer whether they wrote. An unknown name, a read-only registry or nothing new is `false`. An unsafe review id adds nothing.
- **B75.** `addMountFiles` logs `{ at, event: "mount-files", name, add }` with only the new paths, as today. `addLinked` logs `{ at, event: "linked", name, review, add }` the same way, and `grant` and `update` lines leave out both lists. **New for `linked` (D11).** A loader still reads `linked_files` from the whole lines older versions wrote.
- **B76.** `listed(name, real)` answers whether the site's mounts may serve this real path: a `mount_files` entry, or a `linked_files` key as written or as its real path. The answer is kept until either list is replaced.
- **B77.** `index()` is the same object until a site, a mount or a link changes. `addMountFiles` does not replace it. `catalog_sites.js` uses that as a version number.
- **B78.** The object `createSites` answers is an ordinary one whose functions can be replaced, and `indexOf(sites)` calls `sites.index()` through it, or builds an index from `sites.list()` when there is no `index`. `review_files.test.js` does both.
- **B79.** `worktreeOf(root)` names the main checkout, the worktree's root and its admin folder only when the nearest `.git` above the root is a file, it points into `<main>/.git/worktrees/<name>`, and that folder's `gitdir` file points back at the same `.git` file. Otherwise all three are `null`. Without the look back, any folder could name any path as its main checkout and have files served from it.

#### `sites/cli-secret.ts` (security)

- **B80.** `readCliSecret(dir)` answers the 64 hex characters in `cli-secret`, or `null` for a missing, unreadable or malformed file.
- **B81.** `ensureCliSecret(dir)` answers the secret that is there. It makes a new one, owner-only, when the file is missing or malformed. When the file is there and cannot be read, it changes nothing and answers `null`. **New (D12).** `index.js` then logs `the CLI secret in <path> cannot be read, so lahe commands are refused until it can`, and `cliSecret()` reads the file again at each request until it gets a value.

#### `sites/site-index.ts`

- **B82.** Every answer is in the registry's own order. `containing`, `mounting`, `worktreesOver` and `worktreesNear` find a path by the folders above it, cut from the text as given. No question walks the sites. An answer is a new list each time.

#### `rendering/markdown-source.ts` and `frontmatter.ts` (security)

- **B83.** With `noFollow` (a notes page) the source is opened once without following a symlink, checked on that open file to be a regular file with one name, and read from it. The three refusals keep their words: `… is a symlink; a notes page is read from a real file only`, `… is not a regular file`, `… has more than one hard link; a notes page is read from a file with one name only`. Where the system has no such open, a symlink is refused by a look first.
- **B84.** One leading zero-width character or byte-order mark is dropped.
- **B85.** Frontmatter is the block between `---` on the first line and the next `---` line. An empty block is still a block.
- **B86.** The style line is `lahe-style: <id>`, exactly that key at the start of a line, no quotes, an id the contract allows. The first one that passes wins. `international` is the house style and links nothing. An id is checked before it reaches a link or a path.
- **B87.** `artifactPath` is `<artifacts>/<base name, other characters as dashes>-<16 hex of the resolved path's SHA-256>.html`. `assetPrefix` is `/.lahe-source/<16 hex of the folder's>/`. Both are stored in reviews, so they never change.

#### `rendering/markdown.ts` and the two bodies

- **B88.** The same source, options and installed tools give the same bytes. Section 6 compares them with today's.
- **B89.** pandoc draws the page when it can, and marked otherwise. A page of a source with a fenced div that marked had to draw carries the `lahe-render-note` tag; a page marked was asked for does not.
- **B90.** With `background`, a page pandoc has not finished throws `PandocPendingError`, before anything is written.
- **B91.** The page is a hero with the title and what comes before the first `##`, then one numbered section for each `##`, then the frontmatter box unless it held only the style line. Under marked, text before the `#` title goes in the hero too, and a `##` inside a code block opens nothing.
- **B92.** A title taken from the file's name is marked, so no comment anchors to it.
- **B93.** Heading ids are GitHub's: lowercase, punctuation dropped, spaces as dashes, repeats numbered, in document order. An id that would start with `lahe-` gets `section-` in front, because the review layer finds its own parts by such ids. Both engines give the same ids.
- **B94.** Links (security): a refused scheme keeps its words and loses its address; a local file that cannot be served becomes plain text with its path in the title; a link out of the document opens in a new tab with `noopener noreferrer`, except `mailto:` and `tel:`. Every value put in an attribute is escaped.
- **B95.** Under pandoc, only a link carrying this process's random marker and its matching end comment is rewritten, so a link the author wrote as raw HTML is never touched.
- **B96.** `href` and `src` values that are relative get the page's prefix. The rule reads `"` as the end of a value and relies on quotes in text being escaped. Do not loosen it.
- **B97.** A code block marked `mermaid` becomes `<pre class="mermaid">`, and the page loads the diagram script with `securityLevel: "strict"`.
- **B98.** `renderPage` answers `mermaid`: whether the page has a diagram. **New**, for B101.

#### `rendering/artifact.ts` and `place-beside.ts`

- **B99.** `writeArtifact` draws first, puts the page's fonts, diagram script and style beside it, then writes the page beside and renames it. A page that cannot be drawn yet leaves everything as it was.
- **B100.** `placeBeside(target, original)` answers `already-there` and writes nothing when the file it would write is there. Otherwise it writes it beside, renames, and answers `written`. "There" means one of:
  1. This process put or checked the file, and neither has changed since: device, inode, size, modification time and change time are all the same, for the original and for the copy. That costs two `lstat` calls.
  2. The first time in a process: the copy is a regular file, not a symlink, with one name, and its bytes equal the original's.

  A name or a size alone is never enough. A symlink at the target throws the state folder's own refusal. **New (D6, D7).**
- **B101.** The diagram script is placed when the page has a diagram. Today it is also copied when a page only mentions the file's name. **New (D13).**
- **B102.** A style that is not installed or fails its rules copies nothing. A style that cannot be written never costs the page; it is logged once per message and state folder for the life of the process.
- **B103.** `copyBeside(dir, id, targetDir)` keeps its answer. Its files go through `placeBeside`.

### Hot paths, and what each grows with

Counted on the old modules with every `fs` call wrapped, on a scratch state folder. "Same" means the count does not change with the size.

| Path | Now | Grows with | New |
| --- | --- | --- | --- |
| The rail's poll, `liveness` | 18 calls, 232 bytes, at 10 and at 300 sessions | nothing | 15: the three `existsSync` before a read go |
| `isListening` | 15 calls | nothing | 12 |
| A monitor's loop, `writeMonitor`; a command, `touchActivity` | 15 calls each | nothing | Same |
| `openSessions()` | 52 calls at 10 sessions, 1,502 at 300 | sessions | 4 a session. Read by commands, and by the server only when it might stop itself. Not on a poll |
| `check(request)` | no file calls, except the first request for an unknown review | the request's headers | Same |
| `refuse(request, …)` | 1,000 lines for 1,000 identical refused bodies | requests, without limit | 8 (D5) |
| A page load that finds nothing new: `addMounts`, `addLinked`, `addMountFiles` | no file calls, but the site's whole link and file lists are copied and checked each time | the site's lists | One look-up for each file the page names, in a kept set |
| The first `listed` after a list changed | 1,001 real-path calls for 1,000 linked files | the site's links, once per change | Same. Asking again is one look-up |
| `bind` a known root | 2 calls | nothing | Same |
| `bind` a new root | 27 calls; `sites.json` whole: 4,718 bytes at 10 sites, 185,838 at 500 | sites, once per new site | Same. One binding is one command |
| `addLinked`, one file at a time | the whole entry in `sites.log` each time: 101,620 bytes for 50 files, 1,446,395 for 200, 35,211,995 for 1,000 | **the square of the site's links** | One short line: 7,840, 31,490 and 157,890 bytes (D11) |
| `load()` | 2 reads, 858,963 bytes at 500 sites | sites and the log's length, once per start | Same |
| `index()` | rebuilt after each change to a site, mount or link | sites | Same |
| Drawing a page to the state folder again | 25 calls, 207,523 bytes, of which 112,868 are fonts | draws | 94,655 bytes: only the page |
| The same with a diagram | 2,760,737 bytes | draws | Only the page |
| The same with an installed style | the style's files too, up to 32 MB | draws | Only the page |
| Drawing Markdown with marked | processor time 86, 147, 184 and 451 ms at 5,000, 10,000, 20,000 and 40,000 lines | lines | Same |

Two limits stay as they are, and are said so nobody finds them again:

- **10,000 lines drawn with marked take about 150 ms in one go** on this Mac when quiet. That is over the 50 ms the review layer may take, but it runs in the server and only when the source changed. With pandoc the time is spent beside the server. Drawing in slices would mean a second way to run marked, for the machines without pandoc.
- **Raw `<h3>` tags that are never closed** make the heading search look again from each one: 3, 13 and 47 ms for 2,000, 4,000 and 8,000 of them. That is the square, on a page nobody has. `addHeadingIds` keeps its pattern.

**Count these in tests** (section 6 names them): the calls of `liveness` at 10 and 300 sessions; a page load with nothing new writes nothing and does not walk 1,000 linked files; 200 links added one at a time write under 200 bytes each; a page drawn twice writes one file the second time.

## 3. Callers

Every use of every export in `src`, found by script and read. All reach the modules through the forwarders. A call marked **Edit** changes in this slice; no other does.

### `auth.js`

| Caller | Call | Arguments passed |
| --- | --- | --- |
| `index.js:362` | `checkProofRequest` | `{ routeName, headers: req.headers, headersOnly: true }`, nothing else. A menu bar post its headers refuse is not read |
| `index.js:549` | `createCatalogState()` | none; sets `port` and `pagesPort` later |
| `index.js:567` | `createAuth` | `{ log, reviews, catalog, cliSecret, siteOriginAllowed, now }` |
| `index.js:901` | `auth.check` | `{ routeName, headers, review, method, path, requestId }` |
| `index.js:993`, `:1167` | `auth.check` | the same with `review: null`: `site.bind` and `review.retire`, then the Library |
| `index.js:1102`, `:1118` | `auth.check` | with `target: req.url` and `body` (a Buffer): first with `headersOnly: true`, then whole |
| `index.js:877`, `:1156` | `auth.refuse` | `({ routeName, requestId }, "PROTO_BAD_REQUEST", err.message)` |
| `index.js:1112` | `auth.refuse` | `({ routeName, requestId }, "BODY_TOO_LARGE", "over N bytes")` |
| `index.js:962` | `auth.addressKnown` | `(reviewId, origin)`, both from the request |
| `index.js:1031` | `replyProof` | `(secret, nonce, status, bytes)` |

### `agent_sessions.js`

| Caller | What it uses |
| --- | --- |
| `index.js:580,589` | `createStore({ dir })`; `create({ id })` for sessions on the command line. Hands the store to `self-stop.ts` (`openSessions`) and to the routes |
| `routes.js:590-657,784-803` | `wake.appendWork`, `wake.appendReviewEnded`, `touchActivity(owner)`, `liveness(owner, { unanswered, oldestUnansweredAt, oldestUnansweredItem, lastReplyAt })`. It deletes `presence` from the answer before the rail gets it, so the type leaves that property removable |
| `projection.js:1102` | `isListening(store, sessionId, now)` |
| `page_routes.js` | `createStore({ dir }).read(id)` for the old page servers |
| `catalog_reader.js` | `LEGACY_ID`, `SCHEMA`, `NAME_SOURCE_PAGE`, `cleanName`, `handoffRev`, `pidAlive`, `livenessFrom({ session, monitor, activity, listening: null, nowMs, pidAlive })` |
| `catalog_requests.js:119,244` | `createStore({ dir })`, `cleanName`, `livenessFrom({ …, listening: false })` |
| `catalog_actions.js` | `read`, `readMonitor`, `readActivity`, `setName(id, name, { source })`, `close`; `cleanName`, `fitName`, `handoffName`, `handoffRev`; `livenessFrom` with no `listening` (line 596) |
| `catalog_store.js:149`, `catalog_launch.js:181`, `review_owners.js:111` | `cleanName`; `LEGACY_ID` |
| `session.js` | `list`, `liveness(id, { … })`, `warmWatching`, `openSessions`, `setName(id, name, { source: NAME_SOURCE_PAGE })`, `close`, `takeover(id, { name })` or `takeover(id, undefined)`, `reopen`, `isListening`, `commandBlock({ dir, session })`, `fitName`, `cleanName`, `handoffRev`, `pidAlive` |
| `review.js`, `library.js` | `requireOpen`, `create()` and `create({ name, created_by })`, `setName`, `close`, `openSessions`, `read`, `wake.ensure`, `isListening`, `commandBlock`, `LEGACY_ID` |
| `monitor.js`, `codex_monitor.js`, `hook.js` | `read`, `readMonitor`, `writeMonitor(id, { pid, handoff_rev, primary, codex_thread })`, `clearMonitor(id, { pid })`, `readDelivered`, `writeDelivered(id, { handoff_rev, keys })`, `handoffRev`, `pidAlive` |
| `status.js`, `reply.js`, `add.js` | `read`, `touchActivity`, `handoffName`, `handoffRev`, `LEGACY_ID` |

`monitor.js` tests `typeof store.readMonitor === "function"` before each call, because its tests pass smaller stores. Those stay.

### `sites.js` and `site_index.js`

| Caller | Call | Arguments passed |
| --- | --- | --- |
| `index.js:281` | `createSites` | `{ dir, home: opts.sitesHome, log }`, then `load()` at 509 |
| `index.js:511` | `ensureCliSecret(dir)` | **Edit**: log the sentence of B81 when it answers `null` |
| `index.js:558-565` | `secretPath`, `readCliSecret` | **Edit**: hold an answer only when it is not `null`. Today one failed read is kept until the file changes, and every command is refused until then |
| `routes.js:934` | `bind` | `{ root, mode, entry, mounts, containing: body.containing === true }`; `root` is already a real path |
| `routes.js:939` | `addLinked` | `(bound.name, review.id, files)` |
| `catalog_sites.js:104,180,181,283` | `byRoot`, `deepestFolderSite`, `bind` | `{ root, mode, entry, containing }` |
| `catalog_sites.js:332`, `page_routes.js:819`, `status.js:321` | `createSites` | `{ dir, reader: true }` |
| `page_routes.js:1706,1708,1742,2233,2312-2318,2558` | `addMounts(name, { [prefix]: dir })`, `addMountFiles(name, files)`, `addLinked(name, review, linked)`, `listed(name, real)` | as shown |
| `index.js:533,545`, `page_routes.js:756,1081,1282,1867,2383,2510` | `get(name)` | a name from a Host or an Origin, so any text |
| `catalog_sites.js:105,199,305`, `page_routes.js` in eleven places | `indexOf(sites)`, then every question of B82 | |
| `review.js:195,612` | `readCliSecret(dir)` | |

### `markdown.js`

| Caller | Call | |
| --- | --- | --- |
| `review.js:369` | `writeArtifact(dir, session, target, { noFollow })` | reads `target`, `assetPrefix`, `assetRoot`, `linkMounts`, `linked`, `linkFilesPast` |
| `rebuild.js:45,254` | `writeArtifact(dir, session, source, { noFollow, background: true })` | reads `linked`, and `pending` and `stalled` on the error |
| `page_routes.js:1624,1666` | `renderPage(file, { assetPrefix, links, noFollow, background: true, readOnlyNote })`, or `note` in its place; `prepare(file, { noFollow })` | |
| `handled_check.js:757` | `render(file, { links: createRegistry({}), background: true })` | |
| `page_routes.js:1602,2265` | `engineKey`, `within` | **Edit**: call them on `require("./pandoc.js")` |
| `routes.js:337,437,438` | `rendering`, `rendered` | **Edit**: `pandoc.busy`, `pandoc.settled` |
| `review.js:441` | `FILE_LIMIT` | **Edit**: from `markdown_links.js` |
| `page_routes.js`, `catalog_page.js`, `handled_check.js`, `catalog_sites.js`, `status.js`, `write.js` | `isMarkdown`, `artifactPath`, `decodeEntities`, `styleSheet`, the asset names | |

Nothing uses the exports `MERMAID_THEME`, `DOC_STYLE_SOURCES` or `copyFonts`, nor `MARKDOWN_EXTENSIONS` through this path. They are not carried over.

## 4. Module design

### Rules every module follows

SV1's and SV2's rules, unchanged. For this slice:

- `fs`, `childProcess` and `crypto` are imported as default objects and called through them.
- A session record, a heartbeat, a registry line and the body of a `bind` are `unknown` until parsed.
- Object keys that are stored or sent keep their snake_case.
- User text follows `docs/ongoing/BRAND.md`.

The signatures below were type-checked together under the repo's strict settings, with a file of calls that uses the arguments of section 3. Two functions show their whole use of the narrowed types: the `switch` of B2 compiles with each block receiving only its own route names.

### Checks on strings that become types

| Today | Becomes |
| --- | --- |
| A route's `auth` compared with three constants, then a fall-through | An exhaustive `switch` on the union |
| `listening` as `true`, `false`, `null`, `undefined` | `WatchAnswer` from `watchers.ts` |
| A session that may have `synthetic: true` | `SessionRead`, a union of two records |
| `mode` as any string | `SiteMode` |
| A loaded table, plus two flags for how it went | `Reading`, a union on `state` |
| A log line told apart by which fields it has | `LogLine`, a union on `event` |
| A style id as text | `StyleId` |
| A page searched for a file name to learn if it has a diagram | `mermaid: boolean` |

**The parent-process answer `null` stays `null` (carried question).** It is typed as `WatchAnswer` from the probe to the rail and is never cut to a boolean on the way. Naming it would change the answer the rail and the Library read, and their tests, to say what `null` already says there. What was wrong was the sentence shown for it (D3), and that a slow monitor was not counted as one (D1).

### SV3a

#### `src/server/http/auth.ts`

```ts
import type { CheckName, CheckResult, RequestHeaders, ReviewAuthConfig } from "../../contract/request-checks.ts";
import type { RouteName } from "../../contract/routes.ts";
import type { HelperLog } from "../store/helper-log.ts";
import type { CatalogCredentials } from "./catalog-check.ts";

export interface AuthRequest {
  readonly routeName: RouteName;
  readonly headers: RequestHeaders;
  readonly review?: string | null | undefined;
  readonly method?: string | undefined;
  readonly path?: string | undefined;
  readonly requestId?: string | null | undefined;
  readonly target?: string | undefined;
  readonly body?: Uint8Array | null | undefined;
  readonly headersOnly?: boolean | undefined;
}
export interface AuthRefusal {
  readonly ok: false;
  readonly check: CheckName | null;
  readonly code: string;
  readonly log: string | null;
  readonly status: number;
}
export type AuthAnswer = Extract<CheckResult, { readonly ok: true }> | AuthRefusal;

export interface KnownReviews {
  ensureKnown(review: string | null | undefined): unknown;
  configOf(review: string | null | undefined): ReviewAuthConfig | null;
}
export interface AuthOptions {
  readonly log: HelperLog;
  readonly reviews: KnownReviews;
  readonly catalog?: CatalogCredentials | null | undefined;
  readonly cliSecret?: (() => string | null) | undefined;
  readonly siteOriginAllowed?: ((review: string | null | undefined, origin: string) => boolean) | undefined;
  readonly now?: (() => number) | undefined;
}
export interface RefusedRequest {
  readonly routeName?: string | undefined;
  readonly path?: string | undefined;
  readonly requestId?: string | null | undefined;
}
export interface Auth {
  check(request: AuthRequest): AuthAnswer;
  addressKnown(review: string | null | undefined, origin: string): boolean;
  refuse(request: RefusedRequest, code: string, detail?: string): AuthRefusal;
}
export function createAuth(options: AuthOptions): Auth;
```

Uses `route`, `checkRequest`, `originRegistered`, `statusFor`, and `createNoteOnce` twice, once for `check` and once for `refuse`.

#### `src/server/http/check-parts.ts`

```ts
import type { CheckRefusal, HeaderValue, RequestHeaders } from "../../contract/request-checks.ts";

export interface Passed {
  readonly ok: true;
  readonly review: null;
  readonly origin: null;
}
export const PASSED: Passed;

export function sameSecret(presented: HeaderValue, expected: string | null | undefined): boolean;
export function refuseUnlessJson(routeName: string, headers: RequestHeaders): CheckRefusal | null;
```

The three blocks build refusals with the contract's `refusal`.

#### `src/server/http/catalog-check.ts`

```ts
import type { CheckRefusal, RequestHeaders } from "../../contract/request-checks.ts";
import type { CatalogRouteName } from "../../contract/routes.ts";
import type { Passed } from "./check-parts.ts";

export interface CatalogCredentials {
  readonly token: string;
  readonly port: number | null;
  readonly pagesPort: number | null;
}
export interface CatalogState extends CatalogCredentials {
  port: number | null;
  pagesPort: number | null;
  markSeen(now: Date | number | string): void;
  seenAt(): string | null;
}
export function createCatalogState(): CatalogState;

export interface CatalogRequest {
  readonly routeName: CatalogRouteName;
  readonly headers: RequestHeaders;
}
export function checkCatalogRequest(request: CatalogRequest, catalog: CatalogCredentials | null): Passed | CheckRefusal;
```

#### `src/server/http/site-check.ts`

```ts
import type { CheckRefusal, RequestHeaders } from "../../contract/request-checks.ts";
import type { SiteRouteName } from "../../contract/routes.ts";
import type { Passed } from "./check-parts.ts";

export interface SiteRequest {
  readonly routeName: SiteRouteName;
  readonly headers: RequestHeaders;
}
export function checkSiteRequest(request: SiteRequest, secret: string | null): Passed | CheckRefusal;
```

#### `src/server/http/proof.ts`

```ts
import type { CheckRefusal, RequestHeaders } from "../../contract/request-checks.ts";
import type { SummaryRouteName } from "../../contract/routes.ts";
import type { Passed } from "./check-parts.ts";

export function sha256Hex(bytes: string | Uint8Array | null | undefined): string;
export function hmacHex(secret: string, text: string): string;
export function proofSignedString(method: string, target: string, ts: string, nonce: string, bodySha256: string): string;
export function replySignedString(nonce: string, status: number, bodySha256: string): string;
export function replyProof(secret: string, nonce: string, status: number, bodyBytes: Uint8Array): string;

export interface NonceCache {
  seen(nonce: string, nowMs: number): boolean;
  add(nonce: string, tsMs: number): void;
}
export function createNonceCache(): NonceCache;

export interface ProofRequest {
  readonly routeName: SummaryRouteName;
  readonly headers: RequestHeaders;
  readonly method?: string | undefined;
  readonly target?: string | undefined;
  readonly body?: Uint8Array | null | undefined;
  readonly headersOnly?: boolean | undefined;
}
export function checkProofRequest(
  request: ProofRequest,
  secret?: string | null,
  nowMs?: number,
  nonces?: NonceCache,
  notBeforeMs?: number
): Passed | CheckRefusal;
```

#### `src/server/sessions/agent-sessions.ts`

```ts
import type { Liveness, LivenessInput } from "./liveness.ts";
import type { MonitorFiles } from "./monitor-files.ts";
import type { Named } from "./session-names.ts";
import type { WakeFeed } from "./wake-feed.ts";
import type { WatchAnswer } from "./watchers.ts";

export const SCHEMA: 1;
export const LEGACY_ID: "legacy";

export interface AgentSession extends Named {
  readonly schema: 1;
  readonly id: string;
  readonly created_at: string | null;
  readonly closed_at: string | null;
  readonly handoff_rev?: number | undefined;
  readonly created_by?: "library" | undefined;
  readonly taken_over_at?: string | undefined;
  readonly synthetic?: undefined;
}
export interface LegacySession extends Named {
  readonly schema: 1;
  readonly id: "legacy";
  readonly created_at: null;
  readonly closed_at: null;
  readonly handoff_rev?: undefined;
  readonly synthetic: true;
}
export type SessionRead = AgentSession | LegacySession;

export interface NewSession {
  readonly id?: string | null | undefined;
  readonly name?: string | null | undefined;
  readonly created_by?: string | undefined;
}
export type WorkWaiting = Pick<
  LivenessInput,
  "unanswered" | "oldestUnansweredAt" | "oldestUnansweredItem" | "lastReplyAt" | "listening" | "nowMs"
>;

export interface SessionStore extends MonitorFiles {
  readonly wake: WakeFeed;
  create(input?: NewSession): AgentSession;
  read(id: string): SessionRead | null;
  list(): AgentSession[];
  openSessions(): AgentSession[];
  requireOpen(id: string): AgentSession;
  close(id: string): AgentSession;
  reopen(id: string): AgentSession;
  takeover(id: string, options?: { readonly name?: string | null | undefined }): AgentSession;
  setName(id: string, name: string | null, options?: { readonly source?: string | undefined }): AgentSession;
  handoffRev(session: SessionRead | null): number;
  watchingFeed(id: string): WatchAnswer;
  warmWatching(ids: readonly string[]): Promise<WatchAnswer[]>;
  liveness(id: string, work?: WorkWaiting): Liveness;
}
export interface FeedProbe {
  listening(file: string): WatchAnswer;
  refresh?(file: string): Promise<WatchAnswer>;
}
export interface StoreOptions {
  readonly dir: string;
  readonly now?: (() => string) | undefined;
  readonly watchers?: FeedProbe | undefined;
}
export function mintId(): string;
export function createStore(options: StoreOptions): SessionStore;
```

`createStore` spreads `createMonitorFiles` into the store it answers.

#### `src/server/sessions/session-names.ts`

```ts
export const NAME_MAX: 80;
export const NAME_SOURCE_PAGE: "page";

export interface Named {
  readonly name?: string | undefined;
  readonly name_source?: "page" | undefined;
}
export function cleanName(value: unknown): string | null;
export function fitName(value: unknown): string | null;
export function handoffName(session: Named | null | undefined): string | null;
```

#### `src/server/sessions/monitor-files.ts`

```ts
export interface Heartbeat {
  readonly pid?: number | undefined;
  readonly handoff_rev?: number | undefined;
  readonly at?: string | undefined;
  readonly primary?: string | undefined;
  readonly codex_thread?: string | undefined;
}
export interface Activity {
  readonly at?: string | undefined;
}
export interface Delivered {
  readonly handoff_rev: number;
  readonly keys: readonly string[];
}
export interface MonitorFiles {
  readMonitor(id: string): Heartbeat | null;
  writeMonitor(id: string, beat?: Heartbeat): Heartbeat;
  clearMonitor(id: string, owner?: { readonly pid?: number | undefined }): boolean;
  readDelivered(id: string): Delivered | null;
  writeDelivered(id: string, delivered: Partial<Delivered>): Delivered;
  readActivity(id: string): Activity | null;
  touchActivity(id: string): Activity | null;
}
export function createMonitorFiles(options: { readonly dir: string; readonly now: () => string }): MonitorFiles;
```

#### `src/server/sessions/liveness.ts`

```ts
import type { LivenessState, Presence } from "../../contract/agent-liveness.ts";
import type { SessionRead } from "./agent-sessions.ts";
import type { Activity, Heartbeat } from "./monitor-files.ts";
import type { Named } from "./session-names.ts";
import type { WatchAnswer } from "./watchers.ts";

export interface LivenessInput {
  readonly session?: (Named & { readonly handoff_rev?: number | undefined }) | null | undefined;
  readonly monitor?: Heartbeat | null | undefined;
  readonly activity?: Activity | null | undefined;
  readonly listening?: WatchAnswer | undefined;
  readonly unanswered?: number | undefined;
  readonly oldestUnansweredAt?: string | null | undefined;
  readonly oldestUnansweredItem?: string | null | undefined;
  readonly lastReplyAt?: string | null | undefined;
  readonly nowMs?: number | undefined;
  readonly pidAlive?: ((pid: unknown) => boolean) | undefined;
  readonly sessionId?: string | null | undefined;
  readonly stateDirFlagNeeded?: boolean | undefined;
}
export interface Liveness {
  readonly state: LivenessState;
  readonly unanswered: number;
  readonly oldest_unanswered_at: string | null;
  readonly last_reply_at: string | null;
  readonly listening: WatchAnswer;
  readonly monitor_at: string | null;
  readonly activity_at: string | null;
  presence?: Presence;
  readonly oldest_unanswered_item: string | null;
  readonly session_id: string | null;
  readonly state_dir_flag_needed: boolean;
  readonly session_name: string | null;
  readonly session_name_from_page: boolean;
}
export function pidAlive(pid: unknown): boolean;
export function handoffRev(session: { readonly handoff_rev?: unknown } | null | undefined): number;
export function monitorAlive(
  beat: Heartbeat | null | undefined,
  rev: number,
  alive?: (pid: unknown) => boolean
): boolean;
export function livenessFrom(input: LivenessInput): Liveness;

export interface ListeningStore {
  read(id: string): SessionRead | null;
  readMonitor(id: string): Heartbeat | null;
  readActivity(id: string): Activity | null;
}
export function isListening(store: ListeningStore, id: string, nowMs?: number): boolean;
```

`presence` is the one property a caller deletes.

#### `src/server/sessions/command-block.ts`

```ts
export function commandBlock(input: { readonly dir: string; readonly session: string }): string;
```

### SV3b

#### `src/server/sites/site-entry.ts`

```ts
export const MODE: { readonly FOLDER: "folder"; readonly PAGE_ONLY: "page-only" };
export type SiteMode = "folder" | "page-only";

export interface WorktreeRecord {
  readonly main_checkout: string | null;
  readonly worktree_root: string | null;
  readonly worktree_admin: string | null;
}
export interface SiteEntry extends Partial<WorktreeRecord> {
  readonly root: string;
  readonly mode: SiteMode;
  entry: string;
  mounts: Readonly<Record<string, string>>;
  linked_files: Readonly<Record<string, readonly string[]>>;
  mount_files: readonly string[];
  readonly created_at?: string | undefined;
}
export interface NamedSite {
  readonly name: string;
  readonly site: SiteEntry;
}
export function parseEntry(value: unknown): SiteEntry | null;
export function rootProblem(root: unknown, mode: unknown, dir: string): string | null;
export function cleanMounts(mounts: unknown): Record<string, string>;
export function cleanLinked(table: unknown): Record<string, string[]>;
export function cleanMountFiles(files: unknown): string[];
```

#### `src/server/sites/site-names.ts`

```ts
import type { SiteMode } from "./site-entry.ts";

export interface NamingOptions {
  readonly home?: string | undefined;
  readonly mode?: SiteMode | undefined;
}
export const RESERVED: readonly string[];
export function isLabel(value: unknown): boolean;
export function labelFor(folder: string): string;
export function candidates(root: string, options?: NamingOptions): readonly [string, ...string[]];
export function nameFor(root: string, options?: NamingOptions): string;
export function freshName(root: string, options: NamingOptions, taken: (name: string) => boolean): string;
```

#### `src/server/sites/registry-files.ts`

```ts
import type { SiteEntry } from "./site-entry.ts";

export type SiteTable = Map<string, SiteEntry>;
export type Reading =
  | { readonly state: "fresh" }
  | { readonly state: "unreadable" }
  | { readonly state: "read"; readonly table: SiteTable; readonly from: "json" | "log"; readonly caughtUp: number };
export type LogLine =
  | { readonly event: "grant" | "update"; readonly name: string; readonly site: SiteEntry }
  | { readonly event: "mount-files"; readonly name: string; readonly add: readonly string[] }
  | { readonly event: "linked"; readonly name: string; readonly review: string; readonly add: readonly string[] };

export function jsonPath(dir: string): string;
export function logPath(dir: string): string;
export function readRegistry(dir: string): Reading;
export function appendLogLine(dir: string, line: LogLine, atMs: number): void;
export function writeRegistry(dir: string, table: SiteTable): void;
```

`appendLogLine` calls `ensureDir`, `finishLastLine` and `appendLine`, in that order.

#### `src/server/sites/sites.ts`

```ts
import type { NamedSite, SiteEntry, SiteMode } from "./site-entry.ts";
import type { SiteIndex } from "./site-index.ts";

export interface SitesOptions {
  readonly dir: string;
  readonly home?: string | undefined;
  readonly now?: (() => number) | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly reader?: boolean | undefined;
}
export interface BindRequest {
  readonly root: string;
  readonly mode: SiteMode;
  readonly entry?: string | undefined;
  readonly mounts?: unknown;
  readonly containing?: boolean | undefined;
}
export interface BoundSite extends NamedSite {
  readonly created: boolean;
  readonly entry?: string;
}
export interface Sites {
  load(): Sites;
  readOnly(): boolean;
  get(name: string): SiteEntry | null;
  byRoot(root: string, mode: SiteMode): NamedSite | null;
  deepestFolderSite(file: string): NamedSite | null;
  bind(request: BindRequest): BoundSite;
  addMounts(name: string, mounts: unknown): boolean;
  addLinked(name: string, reviewId: string, files: readonly string[]): boolean;
  addMountFiles(name: string, files: readonly string[]): boolean;
  listed(name: string, real: string): boolean;
  index(): SiteIndex;
  list(): NamedSite[];
}
export function createSites(options: SitesOptions): Sites;
```

The table is a `Map`. A site's known files and links are looked up in a set kept against the array or object they were made from, so a page load with nothing new copies nothing.

#### `src/server/sites/worktree.ts`

```ts
import type { WorktreeRecord } from "./site-entry.ts";

export function worktreeOf(root: string): WorktreeRecord;
```

#### `src/server/sites/cli-secret.ts`

```ts
export function secretPath(dir: string): string;
export function readCliSecret(dir: string): string | null;
export function ensureCliSecret(dir: string): string | null;
```

#### `src/server/sites/site-index.ts`

```ts
import type { NamedSite } from "./site-entry.ts";

export interface IndexedSite extends NamedSite {
  readonly at: number;
}
export interface SiteIndex {
  readonly size: number;
  withRoot(root: string): IndexedSite[];
  containing(file: string): IndexedSite[];
  mounting(file: string): IndexedSite | null;
  withPrefix(prefix: string): IndexedSite[];
  linking(file: string): IndexedSite[];
  worktreesOver(file: string): IndexedSite[];
  worktreesNear(root: string): IndexedSite[];
}
export interface ListedSites {
  list(): readonly NamedSite[];
  index?(): SiteIndex;
}
export function createSiteIndex(list: readonly NamedSite[]): SiteIndex;
export function indexOf(sites: ListedSites): SiteIndex;
```

#### `src/server/rendering/markdown.ts`

```ts
import type { StyleId } from "../../contract/style-rules.ts";
import type { LinkRegistry } from "./markdown-links.ts";

export interface PageOptions {
  readonly assetPrefix?: string | undefined;
  readonly links?: LinkRegistry | undefined;
  readonly noFollow?: boolean | undefined;
  readonly background?: boolean | undefined;
  readonly engine?: "marked" | "pandoc" | undefined;
  readonly note?: string | undefined;
  readonly readOnlyNote?: boolean | undefined;
}
export interface RenderedPage {
  readonly html: string;
  readonly styleId: StyleId | null;
  readonly engine: "pandoc" | "marked";
  readonly note: string | null;
  readonly mermaid: boolean;
}
export function sourceNote(sourcePath: string): string;
export function hasFencedDiv(body: string): boolean;
export function prepare(source: string, options?: { readonly noFollow?: boolean | undefined }): void;
export function renderPage(source: string, options?: PageOptions): RenderedPage;
export function render(source: string, options?: PageOptions): string;
```

`render` is `renderPage(…).html`.

#### `src/server/rendering/markdown-source.ts`

```ts
import type { SourceParts } from "./frontmatter.ts";

export function isMarkdown(file: string): boolean;
export function readParts(file: string, noFollow: boolean): SourceParts;
export function assetPrefix(source: string): string;
export function artifactPath(dir: string, sessionId: string, source: string): string;
```

#### `src/server/rendering/frontmatter.ts`

```ts
import type { StyleId } from "../../contract/style-rules.ts";

export interface SourceParts {
  readonly frontmatter: string | null;
  readonly body: string;
}
export interface StyleLine {
  readonly id: StyleId;
  readonly line: number;
}
export function splitFrontmatter(source: string): SourceParts;
export function styleFromFrontmatter(frontmatter: string | null): StyleLine | null;
export function onlyStyleLine(frontmatter: string, style: StyleLine | null): boolean;
```

#### `src/server/rendering/marked-body.ts`

```ts
import type { WriteLink } from "./link-html.ts";

export interface BodyTitle {
  readonly text: string;
  readonly fromFileName: boolean;
}
export function markedBody(markdown: string, title: BodyTitle, writeLink: WriteLink): string;
```

One parser for the document. `renderer.table` wraps the default: `const plainTable = renderer.table.bind(renderer)`. A section's tokens keep the reference links: `Object.assign([...tokens], { links: lexed.links })`.

#### `src/server/rendering/pandoc-body.ts`

```ts
import type { WriteLink } from "./link-html.ts";
import type { BodyTitle } from "./marked-body.ts";

export function pandocBody(written: string, title: BodyTitle, writeLink: WriteLink): string;
```

#### `src/server/rendering/link-html.ts`

```ts
import type { LinkRegistry } from "./markdown-links.ts";

export type WriteLink = (href: string, title: string | null, text: string) => string;
export function createLinkWriter(sourceDir: string, registry: LinkRegistry): WriteLink;
```

#### `src/server/rendering/heading-ids.ts`

```ts
import type { Token } from "../../../vendor/marked/marked.cjs";

export function headingIds(tokens: readonly Token[]): ReadonlyMap<Token, string>;
export function addHeadingIds(html: string): string;
```

#### `src/server/rendering/entities.ts`

```ts
export function escapeHtml(value: string): string;
export function decodeEntities(text: string): string;
```

#### `src/server/rendering/doc-style.ts`

```ts
export const MERMAID_ASSET: string;
export const MERMAID_SOURCE: string;
export const MERMAID_INIT: string;
export const DOC_STYLE_ASSET: string;
export const DOC_STYLE_ATTR: string;
export const FONT_ASSET_DIR: string;
export const FONT_SOURCE_DIR: string;
export const FONT_ASSETS: readonly string[];
export function styleSheet(): string;
```

The diagram theme and the stylesheet's sources are private.

#### `src/server/rendering/artifact.ts`

```ts
import type { Mount } from "./markdown-links.ts";

export interface ArtifactOptions {
  readonly noFollow?: boolean | undefined;
  readonly background?: boolean | undefined;
}
export interface WrittenArtifact {
  readonly target: string;
  readonly assetPrefix: string;
  readonly assetRoot: string;
  readonly linkMounts: readonly Mount[];
  readonly linked: readonly string[];
  readonly linkFilesPast: number;
}
export function writeArtifact(dir: string, sessionId: string, source: string, options?: ArtifactOptions): WrittenArtifact;
```

#### `src/server/rendering/place-beside.ts`

```ts
import type fs from "node:fs";

export interface Original {
  readonly stat: fs.Stats;
  readonly read: () => Uint8Array;
}
export function placeBeside(target: string, original: Original): "written" | "already-there";
export function placeFile(target: string, source: string): "written" | "already-there";
```

`styles.ts` passes the file it already holds; the fonts and the script go through `placeFile`, which reads the original only when it has to. The rule was tried in a scratch script: a byte changed with the size and times put back, a cut file, a symlink and a second hard link are each caught.

### Names that change

| Old | New |
| --- | --- |
| `markdown.engineKey`, `within`, `rendering`, `rendered` | `pandoc.ts`'s own `engineKey`, `within`, `busy`, `settled` |
| `markdown.FILE_LIMIT` | `markdown-links.ts`'s |
| `styles.ts`'s copies of `isStyleId`, `RESERVED_ID` | the contract's, from `style-rules.ts`. No test or caller reads them through `styles.js` |

## 5. Security

The rules here come from decisions D11 and D12 of the original architecture: the server checks every request, a missing setting refuses, and page text is data. **Nothing in this section is weakened, reordered or merged.** Two statements add something, and both are asked in section 11: D5, a limit on one log line, and D12, a secret that is not replaced because it could not be read.

**How to show a test can fail.** For each row, make the named change in the new module, run the named test, see it fail, and put the line back. Do it once, at the end of the step that built the module. Hand back the table with "failed as expected" or what happened instead. A test marked **new** is written in this slice.

| Check | Protects | Test | The change that must fail it |
| --- | --- | --- | --- |
| Every route has a block (B2) | A new route nobody checks | `auth.test.ts` **new**: every route in the four tables, sent with no headers but a good Host, is refused, except the routes whose `auth` is `none` and the Library page | Return a pass from the `cli_secret` case |
| Review checks, in order (B4) | A review's token and words from other pages | `contract/request-checks.test.ts`, and `auth.test.ts` **new**: a request wrong in every way names Host; mend one at a time and the next is named | Ask the site rule for any failed check |
| Site origins (B4) | A page of one site acting on another's review | `sites_binding` 241, 265, 283 | Drop the call to `siteOriginAllowed` and pass |
| Library Host (B15) | A name pointed at this computer by someone else (DNS rebinding) | `catalog_auth` 218; `auth.test.ts` **new**: `LIBRARY.lahe.localhost` is refused, `LOCALHOST` is not | Compare the library name in lower case |
| Library Sec-Fetch-Site (B15) | A document under review calling the Library | `catalog_auth` 283; `library_link_navigation` 70, 92 | Add `same-site` to the list |
| Library token (B15) | Everything the Library can do | `catalog_auth` 283, 378 | Compare only the lengths |
| Library Origin (B15) | A post from another port | `catalog_auth` 313 | Accept a missing Origin |
| No origin on a Library pass (B17) | CORS by accident | `catalog_auth` 345, 437 | Hand the origin back |
| The Library token is written nowhere (B18, B11) | The token | `catalog_auth` 561 | Put `presented` in the refusal's detail |
| `site.bind` refuses any Origin (B19) | A web page naming a folder to serve | `sites_binding` 162 | Skip the origin check |
| `site.bind` needs the secret (B19, B20) | The same, from a program with no access to the state folder | `sites_binding` 148; `site-check.test.ts` **new**: with the server's secret `null`, a request with an empty one is refused | Let `null` equal an empty header |
| Proof: a browser is refused first (B21) | The summary read by a page | `summary_routes` 200, 210 | Skip the Sec-Fetch look |
| Proof: the raw secret is refused (B21) | The secret on the wire | `summary_routes` 224 | Skip it |
| Proof: signature (B21, B23) | The summary | `summary_routes` 164; the proof vectors | Leave the body's hash out of the signed text |
| Proof: window (B21) | A captured request | The third vector case | Use one side of the window |
| Proof: nonce (B22) | A request sent twice | `summary_routes` 183; the third vector case | Never keep a nonce |
| Proof: before the start (B21) | A capture replayed after a restart, when the nonce list is empty | `summary_routes` 325 | Leave `notBeforeMs` out |
| Headers before the body (B21) | Memory: a page posting large bodies | `summary_routes` 367 | Answer `ok` for `headersOnly` before step 1 |
| Comparing secrets (B12) | A secret guessed by timing | `check-parts.test.ts` **new**: `crypto.timingSafeEqual` is called for two strings of one length, and not for two lengths | Use `===` |
| Values in a log line (B6, B8) | A forged log line | `auth.test.ts` **new**: a path with a newline and quotes stays one line, cut at 200 | Drop the quoting |
| No secret in a line or an answer (B11) | All five secrets | `auth.test.ts` **new**: send each kind of refusal with known values for all five, and search every line and answer | Put the headers in the line |
| Refusals are limited (B7, B9) | The disk | `log_caps_round2` 46, 56, 74; `auth.test.ts` **new** for `refuse` | Write directly to the log |
| Which root may be a site (B60) | The disk, the state folder | `sites_registry` 264, 272; `sites_binding` 181; `realpath_one_kind` 23 (Mac) | Compare the path as text |
| Mounts stay under home (B61) | Files outside home | `mount_home_boundary` 26, 37 | Skip `mountableDir` |
| Only listed files are served (B76) | Neighbours of a linked file | `mount_files` 165, 507 | Answer `true` for a file in a mounted folder |
| A worktree's main checkout looks back (B79) | Files served from a path a folder names | `sites_registry` 231 | Skip the look back |
| A name never moves (B64, B70, B72) | An old bookmark opening another folder | `sites_registry` 122, 185; `registry-files.test.ts` **new** for D8 | Treat an empty log as a new registry |
| The secret file is owner-only (B81) | The CLI secret | `sites_binding` 174 | Write it with the default mode |
| A notes page is read from a real file (B83) | A file swapped for a link to another | `write_command` 322 for a symlink; `markdown-source.test.ts` **new**: a second hard link, a folder, and a file swapped for a symlink just before the open | Open with no flag |
| Blocked links (B94) | A script run from a link | `markdown_links` 121 | Write the address for a blocked link |
| The random marker (B95) | Raw HTML passing as Lahe's own link | `pandoc_render` 269, 275 | Match any marker |
| Relative addresses (B96) | Text on the page rewritten as an address | `pandoc_render` 289 | Match `href=` without its quote |
| The style id (B86) | A path or markup in a link | `markdown_style` 126, 195 | Accept any text |
| Placing a file beside a page (B100) | Writing through a planted link; trusting a file by its name | `place-beside.test.ts` **new** (section 6) | Skip the look at the copy |

**Read, not changed, and worth knowing:**

- The CLI still sends its secret as it is on `site.bind` and `review.retire`, after a `/health` answer nobody has proved. Board row `LAHE-cli-secret-signed-proof`.
- `index.js` reads the body of a Library post and a `site.bind` before its headers are checked. Only the menu bar's posts are checked first. That is SV7's file.
- Between two processes, a session record is read, changed and written with no lock. A rename in the server at the instant of a takeover in a command can put the old `handoff_rev` back. Open question 5.

## 6. Tests

### Old tests, accounted for

295 cases in 25 files, listed by script from the files themselves. 131 move, 164 stay, none is dropped. SV3a has 106 (38 move), SV3b 189 (93 move). Files that only use these modules to set up a world are listed after the tables.

A case that needs only a new module moves to its `.test.ts`. A case that drives `index.js`, a route, the projection, a page server or a command stays as it is, reaches the module through the forwarder, and proves the old path still works. Nothing is dropped.

**New test files** under `test/unit/server/`: `http/auth`, `http/check-parts`, `http/catalog-check`, `http/site-check`, `http/proof`, `sessions/agent-sessions`, `sessions/session-names`, `sessions/monitor-files`, `sessions/liveness`, `sessions/command-block`, `sites/sites`, `sites/site-entry`, `sites/site-names`, `sites/registry-files`, `sites/worktree`, `sites/cli-secret`, `sites/site-index`, `rendering/markdown`, `rendering/markdown-source`, `rendering/frontmatter`, `rendering/pandoc-page`, `rendering/markdown-style`, `rendering/artifact`, `rendering/place-beside`, all `.test.ts`.

**Traps**

- **`pandoc_slow.test.js:313` replaces `pandoc.render` on the forwarder** to ask for a 300 ms limit. `markdown.ts` imports `pandoc.ts` directly, so the replacement is no longer seen and the test would wait two minutes. Replace the child process instead, which `pandoc.ts` calls through its default object: `t.mock.method(childProcess, "execFile", (file, args, options, done) => run(file, args, { ...options, timeout: Math.min(options.timeout, 300) }, done))`, with `run` the real function taken before.
- **Force the order, never wait for it.** Tests pass the clock (`now`, `nowMs`) and hold promises. No test sleeps and looks. Pin counts and order, not milliseconds.
- A disk-full test replaces `fs.appendFileSync` with one that writes half the text and throws `ENOSPC`.
- `handled_check_run.test.js:36`, `rebuild_not_the_agents_job` and others build pages by `markdown.render`. They set `LAHE_MARKDOWN_ENGINE`; run single files with `LAHE_DIRECT_LAUNCH=off LAHE_MARKDOWN_ENGINE=marked LAHE_PAGES_PORT=0`.
- `library_session_autoclose` and `one_review_per_file` start real Lahe processes in temp folders. If one is interrupted, stop what it started by the pid in its own `service.json`. Report `ps -axo command | grep -c "[l]ahe.js serve"` before and after every run.
- No test uses port 7817 or the real state folder.

### Every old case

#### SV3a

**`agent_sessions.test.js`**: 5 cases, 4 move to `sessions/agent-sessions`, 1 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 20 | agent sessions are durable, closeable, and reopenable | Moves | B30 to B37 |
| 38 | an explicit takeover advances stewardship without moving owned reviews | Moves | B33 |
| 56 | legacy is synthetic and cannot be opened or mutated | Moves | B28, B30, B35 |
| 63 | corrupt session metadata fails loud | Moves | B28 |
| 71 | review ownership is immutable and ambiguous target re-entry fails loud | Stays | `reviews.js` and `review.js` |

**`agent_liveness.test.js`**: 32 cases, 18 move to `sessions/liveness`, 14 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 60 | nothing waiting says nothing at all, however long the agent has been quiet | Moves | B49 |
| 90 | working: something is waiting, and the agent has done something in the last few minutes | Moves | B49 |
| 130 | a footprint four minutes old is still an agent at work | Moves | B49 |
| 149 | waiting: items are waiting and nothing has come back | Moves | B49 |
| 163 | no_agent: the machine can see that nothing is listening | Moves | B47, B49 |
| 179 | cannot tell is never turned into nobody | Moves | B48 |
| 196 | something holding the wake feed open counts as listening, which is the whole point | Moves | B46 |
| 214 | a heartbeat whose process is gone is not a heartbeat | Moves | B46, B47 |
| 244 | the heartbeat window is three of the monitor's own loops, and the rev still fences it | Moves | B46, B47, B51. One half changes (D1) |
| 283 | a lahe command in the last few minutes holds off the no-agent wording | Moves | B46 |
| 306 | an agent that is mid-task is not an alarm, however long the queue behind it | Moves | B49 |
| 328 | an agent that has genuinely gone away still reads as gone | Moves | B49 |
| 355 | an armed watcher over an agent that stopped reading is not called healthy | Moves | B49 |
| 377 | the store reads the heartbeat, the activity stamp and the watcher off the machine | Moves | B39, B49, in `agent-sessions` |
| 402 | replies.poll answers with how long it has been, not with a claim | Stays | the route |
| 487 | a reopened item is as old as its last transition, not as old as the comment | Stays | the projection |
| 547 | the unanswered count is computed once per log position, not once per poll | Stays | the projection |
| 626 | the rail's words are the protocol's, not a second hand-copied spelling | Stays | the rail |
| 653 | the quiet indicator answers one question: is the chain intact | Stays | the rail |
| 677 | the hover text carries everything the tool knows about the connection | Stays | the rail; the sentence at 701 (D3) |
| 714 | one line, and it never contradicts itself | Stays | the rail |
| 738 | work that is not stored yet says nothing about agents | Stays | the rail |
| 756 | the line stays quiet for the first two minutes, then says how long | Stays | the rail |
| 824 | the clock never starts on a draft the reviewer is still typing | Stays | the rail |
| 867 | the line ages on its own clock, with the helper saying nothing new | Stays | the rail |
| 917 | a state the rail has never heard of says nothing rather than inventing a sentence | Stays | the rail |
| 931 | the folder doc's route table documents agent_liveness, so nobody has to read the handler to find it | Stays | a doc |
| 937 | a review with no agent session is told the truth, and never accused of nobody | Stays | the route |
| 964 | presence: a live monitor heartbeat is listening, whatever the activity stamp says | Moves | B50 |
| 970 | presence: no live monitor but a lahe command inside CATALOG.WORKING_MS is working, and exactly at the edge still is | Moves | B50 |
| 976 | presence: a lahe command older than CATALOG.WORKING_MS is away, even though the queue still counts it as listening | Moves | B50 |
| 985 | presence: a killed monitor's fresh heartbeat is not listening | Moves | B50 |

**`session_names.test.js`**: 12 cases, 4 move to `sessions/session-names`, 8 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 57 | a name is plain text: trimmed, control characters stripped, capped at 80 characters | Moves | B25 |
| 75 | an empty, blank or missing name is no name | Moves | B25 |
| 87 | a session is created with a name, renamed, and cleared | Moves | B30, B34, in `agent-sessions` |
| 105 | a takeover can carry the new agent's name | Moves | B33, in `agent-sessions` |
| 120 | `lahe session name &lt;id&gt; &lt;name&gt;` sets and clears the name | Stays | `session.js`, `review.js` or the route |
| 137 | `lahe session takeover &lt;id&gt; --name` parses, and --name is refused where it means nothing | Stays | `session.js`, `review.js` or the route |
| 148 | `lahe review ... --name` is taken off the arguments before the rest are parsed | Stays | `session.js`, `review.js` or the route |
| 157 | `lahe session list` prints the name after the id, quoted, and --json carries it | Stays | `session.js`, `review.js` or the route |
| 184 | the name reaches the page in the liveness answer, next to the session id | Stays | `session.js`, `review.js` or the route |
| 226 | `lahe review --name` names a session this call created or was handed, and nobody else's | Stays | `session.js`, `review.js` or the route |
| 255 | `lahe session name &lt;id&gt; --from-review &lt;review&gt;` names the session after the review's display name | Stays | `session.js`, `review.js` or the route |
| 265 | `--from-review` refuses an unknown review, a review of another session, and a missing review id | Stays | `session.js`, `review.js` or the route |

**`handoff_page_names.test.js`**: 6 cases, 1 move to `sessions/session-names`, 5 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 64 | a name taken from a review is recorded as page-sourced, and a hand-set name clears that | Stays | the command, the drain, the Library or the rail |
| 73 | a page-derived session name never appears in the drain's handoff | Stays | the command, the drain, the Library or the rail |
| 97 | the Library's list marks a page-sourced name, and VM.handoffFor leaves it out | Stays | the command, the drain, the Library or the rail |
| 114 | the rail's liveness says the name came from a page, so its hand-off leaves it out | Stays | the command, the drain, the Library or the rail |
| 125 | --from-review cuts a long title at a word boundary with an ellipsis, within NAME_MAX | Stays | the command, the drain, the Library or the rail |
| 149 | a title that fits is kept whole, with no ellipsis | Moves | B26 |

**`summary_routes.test.js`**: 20 cases, 3 move to `http/proof`, 17 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 52 | V14: auth.js matches every request in proof_vectors.json | Moves | B23 |
| 66 | V14: auth.js matches every answer in proof_vectors.json | Moves | B23 |
| 75 | V14: the check block accepts a vector inside the window and refuses it once used or outside it | Moves | B21, B22 |
| 153 | V14: a good proof reads the summary, and the answer is signed; no CORS header and no secret | Stays | a running server |
| 164 | V14: no proof, a wrong key, a stale proof and a repeated nonce are each 401, signed | Stays | a running server |
| 183 | V34: a proof captured off the port and replayed to the helper is refused | Stays | a running server |
| 200 | V14: a good proof with any Sec-Fetch header is refused, a GET with no Origin included | Stays | a running server |
| 210 | V14: summary.open with an Origin header is refused | Stays | a running server |
| 215 | V14: a non-loopback Host, and the path at library.lahe.localhost, are refused | Stays | a running server |
| 224 | V14: the raw CLI secret header and the Library token are refused | Stays | a running server |
| 245 | V16: another version gets a signed 409 SUMMARY_VERSION, on both routes | Stays | a running server |
| 260 | a preflight to a summary path is refused | Stays | a running server |
| 297 | V15: summary.open answers catalog Open's address, writes nothing to the request queue, and null for an agent-only row | Stays | a running server |
| 325 | a proof signed before the helper started is refused, so a capture replays against no restart | Stays | a running server |
| 367 | summary.open checks its headers before reading the body, and caps the body | Stays | a running server |
| 385 | one unreadable review does not fail summary.read, and no 5xx body names the state folder | Stays | a running server |
| 410 | a real helper's summary carries the Library's printed address, ending in /catalog | Stays | a running server |
| 450 | R3: a question on a document nobody has read since the helper started counts on the app's next poll, with no beat between, and on a fresh helper's first read | Stays | a running server |
| 479 | R3: a question written while no helper ran counts on the next helper's first read | Stays | a running server |
| 495 | a replaced cli-secret is used from the next request on | Stays | a running server |

**`library_link_navigation.test.js`**: 14 cases, 5 move to `http/catalog-check`, 9 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 38 | the Library page accepts a top-level navigation from any site, including cross-site | Moves | B15 |
| 52 | the Library page accepts the exact header sets WebKit, Chromium and Firefox send for a click on a link | Moves | B15 |
| 66 | the Library page accepts a request with no Sec-Fetch headers at all | Moves | B15 |
| 70 | the Library page still refuses a request that is not a top-level navigation: a cross-site fetch, an iframe, an embed | Moves | B15 |
| 92 | no Library route but the page takes a navigation or a request with no Sec-Fetch headers | Moves | B15 |
| 101 | the Library address on these pages uses the printed port, and no port through the port-80 forward | Stays | the page server or the Library's page |
| 106 | a served unknown-name page links to the Library at the pages port | Stays | the page server or the Library's page |
| 114 | the Library page cannot be framed | Stays | the page server or the Library's page |
| 125 | a cross-site top-level navigation to the Library gets the page, over HTTP | Stays | the page server or the Library's page |
| 139 | a cross-site fetch or iframe request for the Library page is refused, and carries no token | Stays | the page server or the Library's page |
| 153 | an API call from another origin is refused, with or without the token | Stays | the page server or the Library's page |
| 191 | the Library page cannot be framed and cuts off any opener | Stays | the page server or the Library's page |
| 203 | the assets are unchanged: a cross-site navigation does not open an asset | Stays | the page server or the Library's page |
| 210 | nothing on the Library page acts on load from its URL: no script reads the query or the fragment | Stays | the page server or the Library's page |

**`catalog_auth.test.js`**: 13 cases, 0 move, 13 stay: they drive a running server. Lines 204, 218, 269, 283, 313, 345, 378, 437, 469, 509, 561, 610, 631.

**`log_caps_round2.test.js`**: 4 cases, 3 move to `http/auth`, 1 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 46 | auth logs an identical refusal up to REFUSAL_REPEATS times, then not again | Moves | B7 |
| 56 | auth stops logging new refusals at the cap, with one line saying so | Moves | B7 |
| 64 | the not-injecting line is logged once per review and file | Stays | `page_routes.js` |
| 74 | two refusals of one check that differ in their headers each get a line | Moves | B7 |

#### SV3b

**`sites_registry.test.js`**: 20 cases, 20 move to sites/site-names (42 to 109), sites/sites (122 to 201), sites/worktree (212 to 250), sites/site-entry (264, 272), 0 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 42 | V1: a folder and its two parents become lowercase labels in path order, joined by dots | Moves | B57 |
| 48 | V1: runs of other characters inside a folder name become one dash | Moves | B57 |
| 56 | V1: the home folder and anything above it are never part of a name | Moves | B57, B59 |
| 64 | V1: a name with nothing left becomes doc | Moves | B57 |
| 71 | V1: each label is at most 63 characters | Moves | B57 |
| 80 | V1: a name over 150 characters drops the outermost parent first | Moves | B57 |
| 89 | V1: xn-- and -- in positions 3 and 4 never reach a label | Moves | B57 |
| 99 | V1: a notes page is named for the folder it sits in | Moves | B57 |
| 109 | V2: a second folder with the same name takes one more parent, then a number | Moves | B58 |
| 122 | V2: a folder keeps its name, and a name is never reused for another root | Moves | B64 |
| 137 | V3: library, lahe, www and api are never granted | Moves | B58 |
| 155 | V4: a corrupt sites.json rebuilds from sites.log with the same names | Moves | B70 |
| 173 | V4: a missing sites.json rebuilds from sites.log | Moves | B70 |
| 185 | V4: with neither file readable, no new name is minted | Moves | B70, B72 |
| 201 | V4: sites.json is owner-only | Moves | B66 |
| 212 | V5: binding inside a sibling worktree records main_checkout from its .git file | Moves | B79 |
| 231 | V5: a .git file whose main checkout does not link back records no main_checkout | Moves | B79 |
| 250 | V5: an ordinary checkout records no main_checkout | Moves | B79 |
| 264 | V66: the filesystem root, the state folder, and anything inside it are refused | Moves | B60 |
| 272 | V66: a folder site must be a folder, and a notes site must be a file | Moves | B60 |

**`sites_log_replay.test.js`**: 2 cases, 2 move to `sites/registry-files`, 0 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 28 | a name in sites.log but not in sites.json survives the restart | Moves | B70 |
| 49 | a reader replays the log too, and writes nothing | Moves | B63, B70 |

**`sites_binding.test.js`**: 18 cases, 0 move, 18 stay: they drive the page rule or a running server. Lines 54, 62, 72, 80, 88, 99, 106, 118, 148, 162, 174, 181, 199, 215, 241, 265, 283, 300.

**`realpath_one_kind.test.js`**: 2 cases, 1 move to `sites/site-entry`, 1 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 23 | a root inside the state folder is refused when the state folder is named in another case | Moves | B60 |
| 32 | the pages never serve a state folder named in another case | Stays | the page server |

**`mount_home_boundary.test.js`**: 2 cases, 1 move to `sites/site-entry`, 1 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 26 | the registry drops a mount of a folder outside home, and keeps a hidden folder under home | Moves | B61 |
| 37 | a mount in sites.json whose folder is outside home serves nothing | Stays | the page server |

**`site_index.test.js`**: 4 cases, 1 move to `sites/site-index`, 3 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 159 | the indexed lookups give the old loops' answers, over generated sites and paths | Stays | `page_routes.siteForFile` is in the comparison |
| 166 | the index follows every change to the registry | Stays | `page_routes.siteForFile` is in the comparison |
| 194 | a stand-in registry with only a list is indexed from it | Moves | B78 |
| 216 | finding a file's site reads as many sites with 5,000 as with 100 | Stays | `page_routes.siteForFile` is in the comparison |

**`mount_files.test.js`**: 30 cases, 4 move to `sites/sites`, 26 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 88 | V1: filesUnderMounts lists a translated link, a relative link, an inline image, a srcset entry, a raw img and a folder link as its index.html | Stays | the page server |
| 106 | V1: the entities in an attribute are decoded before the address is read | Stays | the page server |
| 114 | V1: pandoc output is listed the same way (a link, an image, a raw img) | Stays | the page server |
| 126 | V2: filesUnderMounts lists nothing for an outside URL, Lahe's own files, a dot-dot or symlink that leaves the mount, a missing file or a prefix the site does not mount | Stays | the page server |
| 154 | V2: filesUnderMounts lists nothing under a prefix whose folder is outside home | Stays | the page server |
| 165 | V3: one link to ~/todo.md serves todo.md and nothing else under the home mount | Stays | the page server |
| 185 | V5: a linked HTML page's stylesheet, image, url() inside the stylesheet and script answer 200, and a sibling it does not name answers 404 | Stays | the page server |
| 212 | V19: a linked HTML page that names a file under another mount and a file above its folder lists neither, and its own folder's stylesheet answers 200 | Stays | the page server |
| 239 | V6: a site entry with linked_files and no mount_files serves its linked pages with no render first | Stays | the page server |
| 256 | V7: a listed image is served by a new helper started on the same state folder, with no re-render | Stays | the page server |
| 286 | V8: mount_files is cleaned on load: absolute path strings only, no repeats | Moves | B61 |
| 297 | V8: addMountFiles merges without repeats and says whether it changed anything | Moves | B74 |
| 308 | V8: the list is rebuilt from the mount-files log lines when sites.json is lost | Moves | B70, B71 |
| 321 | V8: a mount-files line the json lacks (a crash between the two writes) is joined on load | Moves | B70, B71 |
| 333 | V10: a file that is not on the list writes one helper-log line naming the file and the site, once | Stays | the page server |
| 347 | V10: a secret file writes one helper-log line too | Stays | the page server |
| 359 | isSecretPath: the listed paths and everything inside them, and nothing that only shares a name start | Stays | the page server |
| 381 | V14: a hostile README links a key by relative and absolute path and shows a gnupg file in raw HTML: plain text, nothing listed, 404 for each | Stays | the page server |
| 418 | V14: a secret file stays 404 even when it is put on the list by hand | Stays | the page server |
| 430 | V15: a site rooted at home serves todo.md and ~/notes/other.md, and refuses the secret folders | Stays | the page server |
| 447 | V15: a link to a file in a secret folder is plain text on any page | Stays | the page server |
| 458 | V17: each render that adds files appends one mount-files line holding only the new paths; no whole-entry line carries mount_files; an older reader ignores the new lines | Stays | the page server |
| 487 | V18: a link spelled Todo.md to the file todo.md is listed as todo.md and answers 200, and an old linked_files key spelled Todo.md still lets the page be served | Stays | the page server |
| 507 | the list check comes before the own-review branch: an unlisted file with its own review answers 404 to a page load and to a plain fetch | Stays | the page server |
| 525 | scanner: an unquoted value, poster, an object's data, and @import with a string are all named | Stays | the page server |
| 539 | scanner: an entity-encoded url() in a style attribute is decoded before it is read | Stays | the page server |
| 548 | scanner: a stylesheet a Markdown page links with a raw link tag has its url() and @import files served | Stays | the page server |
| 569 | limit: with 200 translated links and 100 same-folder links on a linked page, every link left clickable answers 200 | Stays | the page server |
| 602 | secret roots are resolved once per home folder, and a secret folder created afterwards is still refused | Stays | the page server |
| 634 | refusal log lines have their own cap: past it one line says so, and other notes are still logged | Stays | the page server |

**`same_file_same_address.test.js`**: 4 cases, 3 move to `sites/sites`, 1 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 37 | folder X first: a file under X binds site X at its path, not a new site | Moves | B73 |
| 47 | file first: its folder's site is the deepest one, so the file keeps its address after X is reviewed | Moves | B73 |
| 56 | a page-only (notes) site never takes in another file | Moves | B73 |
| 63 | lahe review X, then lahe review X/sub/p.html: one site, and the page loads at X's address | Stays | a running server |

**`markdown_render.test.js`**: 12 cases, 12 move to `rendering/markdown`, 0 stay. Lines 13, 68, 104, 157, 162, 179, 227, 232, 238, 248, 267, 311, covering B88 to B99.

**`markdown_review.test.js`**: 1 cases, 0 move, 1 stay: they drive the command and the page server. Lines 53.

**`markdown_style.test.js`**: 18 cases, 17 move to `rendering/markdown-style`, 1 stay.

| Line | Case | | Statements, or what it drives |
| --- | --- | --- | --- |
| 56 | the inlined house style is marked, so the layer finds it on both kinds of page | Moves | B88 |
| 62 | a document with no style line renders no style link | Moves | B86 |
| 67 | V6: `lahe-style: sample` links the style in the head, right after the house style | Moves | B86 |
| 75 | V6: a frontmatter block that holds only the style line is not shown as Document metadata | Moves | B91 |
| 89 | fix round 2: an empty frontmatter block, left by going back to International, renders nothing | Moves | B85, B91 |
| 102 | V6: a frontmatter block with other lines is still shown, and the style still links | Moves | B91 |
| 108 | the Document metadata box comes after the whole body, inside main, and the hero comes first | Moves | B91 |
| 120 | V6: `lahe-style: international` is the house style: no link, and nothing shown | Moves | B86 |
| 126 | V6: a quoted, upper-case, traversal or markup-bearing value is no style | Moves | B86 |
| 150 | V6: the key must be exactly lahe-style at the start of a line | Moves | B86 |
| 157 | V6: a style line in the body, not the frontmatter, is just text | Moves | B86 |
| 162 | V25: two style lines render one link, from the first | Moves | B86 |
| 168 | V6: a written artifact gets the style's checked files beside it | Moves | B103 |
| 186 | V6: a missing style emits the link and copies nothing | Moves | B102 |
| 195 | V6: a bad value touches no file | Moves | B86 |
| 204 | V6: a style that fails its rules is linked but copied as nothing | Moves | B102 |
| 211 | V7: adding the style line to a reviewed source re-renders the artifact with the link | Stays | `rebuild.js` |
| 230 | fix round 1: a copy that cannot be written still renders, and says so once in the helper log | Moves | B102 |

**`pandoc_render.test.js`**: 29 cases, 29 move to `rendering/pandoc-page`, 0 stay. Lines 88, 97, 106, 113, 118, 124, 145, 187, 192, 197, 203, 209, 216, 240, 247, 269, 275, 280, 289, 296, 303, 309, 318, 326, 338, 349, 357, 372, 380, covering B88 to B98, B102. `engineKey` comes from `pandoc.ts`.

**`pandoc_slow.test.js`**: 8 cases, 0 move, 8 stay: they drive a running server; 313 changes (traps). Lines 128, 144, 156, 184, 232, 264, 281, 313.

**`markdown_links.test.js`**: 2 cases, 2 move to `rendering/markdown`, 0 stay. Lines 37, 121, covering B94.

**`linked_docs_mappers.test.js`**: 4 cases, 0 move, 4 stay: they drive the page server. Lines 55, 65, 89, 112.

**`tab_icon.test.js`**: 1 cases, 1 move to `rendering/markdown`, 0 stay. Lines 14, covering B91.

**`rebuild_not_the_agents_job.test.js`**: 32 cases, 0 move, 32 stay: they drive `rebuild.js`, the handled check and the projection. Lines 138, 155, 167, 183, 216, 287, 299, 319, 331, 355, 370, 389, 395, 423, 427, 435, 446, 519, 550, 562, 640, 658, 673, 685, 698, 713, 726, 736, 748, 756, 774, 791.

**Files that use these modules and need no edit.** They are the proof that callers did not change. Sessions: `catalog_requests`, `catalog_reader`, `catalog_routes`, `catalog_launch`, `catalog_lifetime`, `library_*`, `monitor_*`, `hook_stop`, `session_*`, `status_*`, `one_review_per_file`, `reviews_leave_the_watch`, `unanswered_prominence`, `wake_feed`, `codex_monitor`. Registry: `sites_mappers`, `sites_pages`, `sites_cli`, `sites_linked_docs`, `sites_lahe_names`, `review_files`, `helper_starting`, `review_retire`, `comments_follow_move`, `catalog_kept_rows`. Pages: `handled_check_run`, `page_routes_carried`, `sites_styles`, `write_command`, `review_many_sources`, `library_open_sites`. The unit files that count file reads (`helper_reads_only_the_tail`, `page_load_reads`, `monitor_cost`, `review_files`, `catalog_kept_rows`) must pass with no number raised.

### New cases with no old counterpart

| File | Case |
| --- | --- |
| `auth`, `check-parts`, `site-check`, `markdown-source` | The rows marked **new** in section 5 |
| `auth` | 1,000 identical `refuse` calls write 8 lines; 300 different ones write 256 and one closing line; `check`'s own count is not used up by them (D5) |
| `auth` | `addressKnown` for an unknown review, an unlisted origin, a listed one, a site origin |
| `liveness` | The probe says nobody and nothing ran for ten minutes: a 46-second and a two-hour heartbeat with a live process give `listening: null` and `waiting`; with a dead one, `false` and `no_agent`; with another `handoff_rev`, `false` (D1) |
| `liveness` | `presence` is still `away` at 45,001 ms (B50) |
| `liveness` | `isListening` with a two-hour heartbeat: live process `true`, dead `false`, closed session `false`, other revision `false` (D2) |
| `agent-sessions` | A folder with no `session.json` is left out of `list`, an unreadable record throws (D4). Unknown fields survive `setName`, `close` and `takeover` |
| `agent-sessions` | `liveness` makes the same number of file calls at 10 and at 300 sessions, and no more than 15 |
| `monitor-files` | `clearMonitor` with another pid leaves the file; fields of the wrong type are left out |
| `command-block` | The whole text, with and without `--state-dir` |
| `registry-files` | Each row of the table in B70 |
| `registry-files` | A torn last line, then a change, then `sites.json` lost: both names come back (D10). A log cut at every byte of its last line loses at most that line |
| `registry-files` | `linked` lines and older whole lines with `linked_files` give the same table. A `linked` line for a name with no whole entry is skipped |
| `sites` | A failed append throws and leaves `list()`, `index()` and `get()` as they were; the next `bind` makes the name (D9). `bind`, `addMounts`, `addLinked` and `addMountFiles` each |
| `sites` | The append works and `sites.json` fails: the call throws, and a new registry has the change |
| `sites` | A page load with nothing new, at 1,000 mount files and 1,000 links, writes nothing and keeps every array and the index |
| `sites` | 200 links added one at a time: every line under 200 bytes plus the path (D11) |
| `cli-secret` | Missing and malformed make a new one; a file that cannot be read is left as it was and gives `null` (D12). Replace `fs.readFileSync` for the error, so it also runs as root |
| `artifact` | Two draws of a page with a diagram and a style: the second writes one file, the page. An edited source: the same |
| `place-beside` | First write; the same file again; again after the memory is empty; one byte changed with size and times put back; cut short; a new version of the original; a symlink at the target (refused, and what it points at untouched); a second hard link to the copy (replaced, one name again) |
| `artifact` | A page whose words name `.lahe-mermaid-11.16.1.js` and has no diagram gets no script (D13) |
| `strictness_gate` | The fixture of section 1 |

### Old against new

Each half writes a throwaway script outside the repo. It loads the old module from a copy of `1d1468f0` and the new one from the branch, gives both the same input, and stops at the first difference.

| What | Input | Must be equal |
| --- | --- | --- |
| Request checks | Every route, times every value from a small list for each header it can carry: missing, empty, right, wrong, wrong case, a list of two. For `checkCatalogRequest` that is every combination; for the review checks and the proof, every pair of faults and 50,000 random ones. One fixed clock, one secret | The whole answer, and every helper log line. `refuse`'s ninth identical line is the one expected difference (D5) |
| Signing | The proof vectors, and 10,000 random methods, paths, bodies and statuses | Every hash, signed text and signature |
| Session records | 2,000 random sequences of `create`, `setName`, `close`, `reopen`, `takeover` with a fixed clock and given ids, bad ids among them | Each file byte for byte, each answer, each error's words, the wake feed's bytes |
| Names | Every folder under `src` and `docs`, and 20,000 random strings with control, zero-width, direction and emoji characters | `cleanName`, `fitName`, `labelFor`, `candidates` |
| Liveness | Every combination of heartbeat age (0, 45,000, 45,001, 11 minutes), live or dead process, same or other revision, command age (0, 2 minutes, 2 minutes and 1 ms, 10 minutes, 10 minutes and 1 ms), probe answer, unanswered 0 and 1 | The whole answer, except D1's: live process, same revision, over 45,000 ms, probe `false`, no recent command |
| Registry | 500 random sequences of 40 calls on a made-up tree of folders | Every answer; `sites.json` byte for byte. `sites.log` differs by design (D11): instead, a registry rebuilt from each log alone must hold the same table |
| Registry, reading | A log and a `sites.json` written by the old module, `linked_files` in the whole lines | The loaded table, by the old module and the new |
| Pages | Every Markdown file under `docs/`, `skills/` and `test/fixtures/`, with marked, and with pandoc where it is installed; each with `assetPrefix`, `note`, `readOnlyNote` and `noFollow` on and off | `html` byte for byte, `styleId`, `engine`, `note`; and the registry's `added`, `linked`, `past`. pandoc's marker is random for each process, so load both modules in one, or put a fixed value in for each |
| Written pages | The same files through `writeArtifact` | The answer, the file, and the bytes of everything beside it |

**Show that it can fail.** Before trusting a pass, change one thing in the new module and see the script stop at it: swap two checks in `site-check.ts`; drop one character from `cleanName`'s list; leave out `created_at`; write `<b>` for `<strong>`. Put the counts of what was compared, and the four stops, in the hand-back.

### Browser specs

Run by name, one at a time, on the finished half: `npx playwright test test/browser/<name>.spec.js`. Report the counts.

| Half | Spec | Why |
| --- | --- | --- |
| SV3a | `catalog_cross_site` | Real cross-site requests at the Library, each refused and logged |
| SV3a | `library_stable_address`, `catalog_library` | The Library's token and Host rules on a real page |
| SV3a | `file_origin` | A page opened from disk, Origin `null` |
| SV3a | `menubar_summary` | Signed requests against a running server |
| SV3a | `rail_agent_liveness` | What the rail says for each answer |
| SV3b | `markdown_render`, `markdown_pandoc`, `choice_style` | The page as a browser shows it |
| SV3b | `markdown_style_file`, `style_switcher` | A style on a rendered page, and a copy opened from disk |
| SV3b | `linked_docs_rail`, `stable_addresses_sites`, `stable_addresses_mappers`, `review_follows_document` | Names, mounts and linked files served |
| SV3b | `rebuild_not_the_agents_job` | A changed source drawn again |

Both run `npm run gate:unit`, and neither runs a gate with a browser. SV3a changes a sentence the layer shows, so its `rail_agent_liveness` run needs a local `npm run build:layer`; put `dist/` back with `git checkout -- dist/` and do not commit it.

## 7. Deliberate differences

| # | What changes | Noticed? | Statements |
| --- | --- | --- | --- |
| **SV3a** | | | |
| D1 | A heartbeat over 45 seconds old whose process is alive means "cannot tell" instead of "nobody". Shown by running today's code: a live monitor, a 50-second heartbeat and nothing holding the feed gives `no_agent`. A monitor writes its heartbeat once a loop, does not hold the feed open, and loops slower than 45 seconds on a busy machine | **By the reviewer.** The rail stops saying no agent is listening while one is. The wait still turns loud after ten minutes. A dead monitor whose process number was given to something else reads as "cannot tell" until that ends | B47, B48 |
| D2 | The question a command asks before taking a session over counts such a monitor as listening. `hook.js` has done so since a sleeping laptop made it start a second monitor | **By agents.** `lahe review` on another agent's page no longer says "Nobody is listening … take it over", and `lahe session takeover` sends the agent to its human. With a reused process number it does that for a monitor that is really gone; the Library can still hand the session over | B53 |
| D3 | The rail's hover text for "cannot tell" | **By the reviewer**, only there | Below |
| D4 | A session folder with no record in it is left out of the list. Today it stops `lahe session list` with `Cannot read properties of null`. `create` makes the folder before the record, so a slow start of another session is enough | By agents, as one crash less | B36 |
| D5 | Log lines for refused bodies are limited, as refused requests are. Any web page can post broken JSON to the server; 1,000 posts write 1,000 lines today | No. **Security: the owner's word** | B9 |
| **SV3b** | | | |
| D6 | Fonts, the diagram script and an installed style are not written again when they are there | No | B100, B103 |
| D7 | A symlink where a font or the script goes is refused. Today it is followed and what it points at is overwritten. Only someone who can write the state folder can plant one | No | B100 |
| D8 | An empty `sites.log` beside a `sites.json` that cannot be read is read-only, not a new registry. Shown by running today's code: old names would go to whoever asks next | By an agent, as a refusal that says why | B70 |
| D9 | A name whose log line could not be written is not kept in memory. Shown: today the second `bind` answers it as a known site, with nothing on disk, and it is gone at the next start | By an agent, as the error on both tries instead of one | B68 |
| D10 | A torn last line in `sites.log` is ended before the next is added. Shown: today the next name is glued to it and is lost if `sites.json` is | No | B67 |
| D11 | A new link is one short log line. If someone goes back to an older Lahe **and** `sites.json` is lost or behind, links added since are missing until the page that has them is opened again. The precedent is `mount-files` | No | B75 |
| D12 | A CLI secret that is there and cannot be read is not replaced, and a failed read is not remembered | By an agent, only in that failure. **Security: the owner's word** | B81 |
| D13 | The diagram script is copied for pages with a diagram, not for pages that name the file | No | B101 |

**If the owner says no to one:** D1: leave the second half of B47 out, and `agent_liveness.test.js:244` moves as it is. D2: `isListening` passes the heartbeat through B46. D5: `refuse` writes directly, B9 and its case go. D12: `ensureCliSecret` makes a new secret whenever `readCliSecret` gives `null`; keep the `index.js` edit at 564 either way.

**D1 and D2 were tried** on a copy of today's `agent_sessions.js`, against eight unit files that read the heartbeat (`agent_liveness`, `catalog_requests`, `catalog_reader`, `handoff_page_names`, `session_list`, `reviews_leave_the_watch`, `monitor_sessions`, `unanswered_prominence`). 172 of 173 cases passed unedited. The one is `agent_liveness.test.js:244`, whose 45,001 ms half pins the old answer. A wider version, which counted any live process as `listening` everywhere, failed 11: the Library's list and its queue pin 45 seconds. That is why B50 keeps it.

### Every wording change

| Where | Today | New |
| --- | --- | --- |
| `AGENT_LIVENESS.DETAIL.agent_unknown`, the rail's hover text | Whether an agent has this review open cannot be checked on this computer. | Lahe cannot tell whether an agent has this review open. |
| `helper.log` (D5) | | further refused bodies are not logged until the helper restarts |
| `helper.log` (D12) | | the CLI secret in `<path>` cannot be read, so lahe commands are refused until it can |

The first is wrong for a slow look: the computer can check, it had no answer yet.

## 8. Fixed behavior tests touched

Only these edits are allowed. A pinned test that fails for another reason is a bug in the slice.

| Test | Edit |
| --- | --- |
| `agent_liveness.test.js:244` | Moves. Its 45,001 ms half expects `listening: null` and `waiting` with the live process, and gains the same with a dead one, `false` (D1) |
| `agent_liveness.test.js:701`, `test/unit/contract/agent-liveness.test.ts:60` | The new sentence (D3) |
| `mount_files.test.js:458` | None. It asks that no whole line carries `mount_files`, which still holds |
| `pandoc_slow.test.js:313` | How the short limit is set (section 6) |
| `strictness_gate.test.js` | One fixture row |
| `log_caps_round2`, `summary_routes`, `library_link_navigation` | Only the cases that move |
| `catalog_auth`, `sites_binding`, `helper_reads_only_the_tail`, `page_load_reads`, `monitor_cost` | None |
| Browser specs | None |

## 9. Source-text tests

No test reads the text of the five files. `npm run lint` checks the manifest. `docs:tests` lists the new files.

## 10. Comments to move

Draft text for the folder docs. Paste it, adjust it to the code as built.

### `docs/ongoing/code/server-http.md` (new)

> read-when: Changing a file in src/server/http/, or when a request is refused and you need to know which check refused it.
>
> # `src/server/http/`: which request is answered
>
> **Loopback is not a boundary.** Any page the browser has open can talk to a local port, and a preflight is something only browsers do. So every request proves itself, here, and nothing is checked in the browser. The first version of the decision is D11 in the original architecture.
>
> **One call site.** `auth.check` runs for every request and picks one block by the route's `auth`. A server that has five checks and forgets the sixth is what this arrangement prevents.
>
> **The log names the check.** Whether outsiders are kept out has to be something a person can read in a file. The values a request brings are quoted and cut before they join a line, because an attacker chooses them. A page can send refusals without end, so a line is written eight times and there are 256 different ones. Eight and not one: a page's `fetch` and its beacon are the same request, and the cross-site test counts one line for each.
>
> **A missing setting refuses.** A review nobody registered has no token to compare, so it is refused, not let through.
>
> ## `auth.ts`
>
> A review this server does not hold may be one that `lahe` made on disk a moment ago. It is looked for once before the checks, so a second review does not cost a restart of a server that holds someone's open page. Nothing is wider for it: the token and the origin still decide.
>
> A page on a stable address has a site's name as its origin, which no review lists. The registry decides instead, and only for a review that could answer on that site. By then every other check has passed.
>
> ## `catalog-check.ts`
>
> The page carries the token, so a name pointed at this computer by someone else must not load it: that is the Host check. `library.lahe.localhost` is compared exactly, because "library" is the only name that reaches the Library. The port-free form is as safe as the other, since a browser sends every `*.localhost` name to this computer itself.
>
> `Sec-Fetch-Site` is set by the browser and never by a script. A document under review on another port sends `same-site`, and it is the page most likely to run a script the reviewer did not write. The Library page alone opens for a top-level navigation from anywhere, so a link to it works. That is safe: the page that linked cannot read it, cannot frame it, and has no handle on it. WebKit calls a click from `<name>.lahe.localhost` cross-site and the other two call it same-site; an earlier rule refused WebKit's.
>
> The token lives in memory. A restart refuses the old page's token, and the page asks for a reload.
>
> ## `site-check.ts`
>
> These routes let a caller name a folder to serve. A browser sends an Origin with every cross-origin fetch and every post, and the CLI sends none, so any Origin at all is refused.
>
> ## `proof.ts`
>
> The menu bar app signs each request instead of sending the secret, so a program squatting on the port learns nothing it can use. Used nonces are in memory only. A capture taken just before a restart would meet an empty list, so a signature older than the server's start is refused. The app's first request after a start can be refused once for that; its next is signed after it. The headers are checked before the body is read, so a page cannot make the server hold large bodies.

### `docs/ongoing/code/server-sessions.md`

> ## `agent-sessions.ts`: who looks after a session
>
> One computer has many sessions and one server. A review belongs to one session for life. Who looks after the session can change, and `handoff_rev` counts it: an older agent's monitor sees a higher number and stops.
>
> The wake feed is made before the record, because an agent tails it as soon as it has the id, and tailing a path that is not there yet is a race that ends in a session that never wakes.
>
> The store's clock is not the feed's. Sharing it made a wake line change a session's `created_at` in tests.
>
> ## `session-names.ts`
>
> A person runs many agents, and `s_9a38…` does not say which window to look at. A name is shown as text and nothing routes on it. The characters taken out are those that make a name read as something it is not. A name read from a page's title is text the page chose, so it is shown but never put in a hand-off, which is the first prompt a new agent reads.
>
> ## `monitor-files.ts`
>
> Every deliberate end of a monitor removes its heartbeat. Left behind, it looked alive to the monitor started right after it, which refused to run, and the session sat unwatched. It removes only its own.
>
> ## `liveness.ts`: what may be said
>
> Everything is read off the computer, not taken from what an agent says.
>
> **Nothing waiting, nothing said.** An agent sitting quietly on a review with every item answered is the usual state. A word about the agent there would be an alarm on nearly every session.
>
> **Listening only ever holds back an accusation.** It chooses between "nothing back yet" and "no agent is listening". It never makes a wait shorter or quieter: an armed tail over an agent that stopped reading is still an item nobody answered.
>
> **Slow is not gone.** The heartbeat is written once a loop, and a loop is 15 seconds of waiting plus a status run. On a busy machine that passes 45 seconds with the monitor working. Its process is still there, so the answer is "cannot tell". A command that would take the session away from it counts it as listening. The Library's presence and the guard against a second monitor still use 45 seconds.
>
> A killed monitor's heartbeat used to read as alive for 45 seconds, hence the look for its process.
>
> ## `command-block.ts`
>
> One spelling, printed by `lahe review`, `lahe library` and `lahe session`. Two spellings of the wake command is how an agent tails a path that does not exist. The commands carry `--state-dir` when needed: a copied command without it reads the usual folder and reports no work.

### `docs/ongoing/code/server-sites.md`

> ## `sites.ts` and `registry-files.ts`: one name per folder
>
> A site is a folder or one notes page, and its name is the browser's origin for it. The original design is in `20261011.02_stable_addresses`.
>
> **One writer.** Only the server writes the two files. `lahe status` reads them and repairs nothing.
>
> **Never started empty.** `sites.json` is a copy of what `sites.log` says. A registry started empty by mistake would give an old bookmark's name to whatever folder asked next, so when neither file can be read no name is made. An empty log beside a broken `sites.json` is that case too.
>
> **Log first.** A crash between the two writes leaves the log ahead, and the next start catches up. The change shows in memory only once its line is written. A line torn by a crash or a full disk is ended before the next is added.
>
> **The two lists are logged as they grow.** A site's mount files and links can be thousands. Writing the whole entry for each new link made 1,000 links cost 35 MB. Each change logs its new paths, a reader joins them, and an older Lahe skips lines it does not know.
>
> **An entry is one object.** Page serving keeps it, and `listed` and the index are kept against its properties. Replace a property; never the entry.
>
> **Same file, same address.** A file reviewed on its own goes into the deepest folder site that holds it, so a file under a reviewed folder never gets a second address.
>
> ## `worktree.ts`
>
> A worktree's `.git` is a file anyone can write. Without git's own back-link, a folder could name any path as its main checkout, and the read-only fallback would serve files from there. The main checkout and the admin folder are kept because a review follows its document out of a removed worktree, and "removed" is judged by that admin folder.
>
> ## `cli-secret.ts`
>
> Only a process that can read the state folder can name a folder to serve. The server reads the file again when it changes, which is how the menu bar app recovers from a new secret. A read that failed is not a reason to make a new one: the commands and the app still hold the old.
>
> ## `site-index.ts`
>
> A computer holds thousands of sites, and these questions run many times for one request, so none walks the list. The rules (deepest root, the page's own site first) stay with the callers, which apply them to the few sites named. A path is cut from the text as given, not by `path.dirname`, so one that is not normalized gets the answer the comparison would.

### `docs/ongoing/code/server-rendering.md`

> ## `markdown.ts`: a Markdown file as a page
>
> Agents never write this conversion themselves, so a list's edges do not depend on which agent opened the review. pandoc draws when it is installed and marked otherwise, and a build and Lahe agree on the syntax.
>
> The page's shape is the one the house style is drawn for: a hero, then a numbered section for each `##`. The split reads marked's tokens, not its HTML, so a `##` in a code block opens nothing. Text before the title goes in the hero; the alternative is text that vanishes.
>
> marked's parser reads the reference links off the list it is given, and a section is a new list, so the table is handed on.
>
> A fenced div drawn by marked shows as text, so the page carries a tag and the rail says what to install. The page never supplies the words.
>
> ## `markdown-source.ts`
>
> A notes page is opened once and checked on the open file, so a swap between the check and the read cannot point it somewhere else.
>
> ## `heading-ids.ts`
>
> GitHub's rule, so `[text](#some-heading)` works in both places. The ids are given in document order before anything is drawn, because the hero is drawn out of order. The one departure is the `section-` prefix: a heading called "Lahe surface root" took the rail's own id and the rail did not load. pandoc's own ids are off, so its cannot drift from these.
>
> ## `link-html.ts` and `pandoc-body.ts`
>
> One link is written by one function for both engines. pandoc's filter marks each link it wrote with this process's random value and closes it with a comment, so the end is exact even when the link's text holds HTML, and an anchor the author wrote is never touched.
>
> ## `doc-style.ts`
>
> A drawn page holds the whole stylesheet, so a saved copy stands alone. A page an agent wrote links it by name. The `@import` line of `document.css` is dropped when read, because an import after another rule does nothing; the vendored file is not edited. The diagram colours are values, not variables: the script reads them before any stylesheet exists. Change one when `system-tokens.css` does.
>
> ## `artifact.ts` and `place-beside.ts`
>
> The page is self-contained but for its fonts, and the diagram script when it has a diagram. They sit beside it, so it can be opened from disk or moved.
>
> Every draw used to write them all again. Now a file is left alone when it is known to be the same: this process put it there or compared it, and the system's record of the file (its change time included, which nobody but the system sets) has not moved. After a restart the bytes are compared once. A name and a size are not enough: a write cut short, or a file changed by hand, would stay for good.

Dropped as history: who owned which file in the first build, "the pid check is new", task and fix-round numbers, and the notes on what `static_servers.js` used to serve.

## 11. Open questions

1. **D5, a security log line gets a limit.** The refusals themselves do not change. Recommend yes: `check`'s have had it since a review asked for it, and `refuse` is the same door. It has its own count, so refused bodies cannot hide a refused request.
2. **D12, a CLI secret that cannot be read is kept.** Recommend yes. A new secret cuts off a command in flight and makes the app ask again, for a file that will read at the next try.
3. **D1 and D2, a slow monitor.** Recommend yes to both. The cost is a dead monitor's number reused by another program.
4. **D3, the sentence.** Recommend the one in section 7.
5. **A rename and a takeover at the same instant, in two processes, can lose the takeover's number.** Read in the code, never seen. Recommend leaving it and adding a board row: a lock on every session write is a new way to be stuck on a slow machine, and the window is one read and one write.
6. **The app's first request after a start can be refused** as signed before it. Taking the instant the port was bound instead would accept a request that waited while the server read its files. Recommend leaving it: the app gives up after 4 seconds, so few such requests are still waited for, and the check is right to be strict.
7. **`site_index.js` was in no slice.** It is here. `request_door.js`, `real_paths.js`, `review_owners.js` and `review_files.js` came after the plan and are in none either. Recommend `review_owners`, `review_files` and `real_paths` go with SV4's files, which use them most, and `request_door` with SV7.
8. **Relative links inside raw HTML blocks are not translated** (`LAHE-raw-html-links-in-markdown`). Recommend leaving it: a change to what is served is not part of a conversion.

## 12. Every limit, on a slow machine

"Slow" is a processor load of 50 to 90 with nothing broken.

| Limit | Where | When the machine is slow | Result |
| --- | --- | --- | --- |
| 45 s | a heartbeat's age, for the rail | A loop takes longer. Today: "no agent is listening" | "Cannot tell" while the process lives (D1) |
| 45 s | the same, for a takeover | Today: "Nobody is listening … take it over" | Counted as listening (D2) |
| 45 s | the same, for the Library's presence and its queue | The Library says "away", and a request handed to that agent expires as `monitor dead` | **Not changed here.** `catalog_reader.js` and `catalog_requests.js` keep their own reads, and their tests pin it. SV5a and SV6 take over `monitorAlive` and `isListening` |
| 45 s | the guard against a second monitor (`monitor.js`, `codex_monitor.js`) | A second monitor may start | Not changed here: the CLI slice, board row `LAHE-limits-under-load-rest` |
| 10 min | a command counts as listening, and as working | A command stamps the time it runs, so a long one looks older than it is | Stands. Only holds back an accusation |
| 2 min | the Library's "working" | "Away" a little early | Stands. Nothing acts on it |
| 30 s | a proof's age, either way | The app gives up after 4 s and the server drops a request whose caller has gone, so a late answer reaches nobody | Stands. It is what makes a capture useless |
| the server's start | the oldest proof taken | One refusal after a start, then the next request passes | Stands (question 6) |
| 8 and 256 | the same refusal, and different ones, in the log | Not time | Stands, and now for refused bodies |
| none | `sites.ts`, `markdown.ts`, `artifact.ts` | Nothing gives up. pandoc's own limits are in `pandoc.ts` (SV1) | A page not drawn yet is "not yet", never plain |

There is no retry, budget or poll in these five files.

**The rail's false answers.** For each answer these files give it, whether slowness alone is enough:

| Answer | Slowness alone? |
| --- | --- |
| "No agent is listening" (`listening: false`) | **Yes today**, when the monitor's loop passes 45 seconds and no command or reply came for ten minutes. No after D1. An agent that only tails the feed is seen by `lsof`, and a slow `lsof` is already "cannot tell" |
| "Nobody is listening", in `lahe review` and the takeover | **Yes today**, the same way. No after D2 for a monitor. For an agent that only tails the feed and ran no command for ten minutes, still yes, and not from slowness: this question never asks `lsof`. The CLI slice can ask it, since a command may wait |
| "Not registered" (`address_known: false`) | Not from these files. The server answers no page before its reviews and names are read, and both are then in memory. A review made on disk since is found by the page's own next request, inside the five seconds the rail waits |
| "Not registered", for a page open at `<name>.lahe` | **Yes, and the cause is outside this slice.** `index.js:530` accepts such an origin only while the `.lahe` check stands proved. After every start, and after one check that got no answer, it does not, so the page's requests are refused and `address_known` is `false` for up to five minutes. Read in the code, not run. The Host rule must stay strict; the page's origin could be answered as "cannot tell". Recommend a board row for SV7 |
| A page drawn plain | Not from these files |

## Builder and hand-back

**Sonnet, two builders**, SV3a and SV3b, each with this document, `CLAUDE.md`, `docs/ongoing/code/README.md` and the folder docs. Both can work on Linux with Chromium, at the same time. A security review reads SV3a's `http/` folder, and SV3b's `site-entry`, `registry-files`, `cli-secret`, `markdown-source` and `place-beside`.

They meet in `src/shared/manifest.js` only. Whoever merges second resolves it.

Hand back, besides the usual: the "can it fail" table with what happened at each row; the counts from the comparison and its four planned stops; the counts of file calls before and after for the paths in section 2; the browser specs and their counts; the skipped cases by name; `ps` before and after; and any statement above that turned out wrong.

## 13. Orchestrator decisions

The split into SV3a and SV3b is accepted, and so are the recommendations in section 11, with these notes.

- **D5 and D12 are the owner's to decide.** Build both as written, each in a commit of its own with its tests, so either can be left out without touching the rest. The pull request does not merge before the answer.
- **D1, D2 and D3** are accepted.
- **Question 7.** `review_owners`, `review_files` and `real_paths` go to SV4. `request_door` goes to SV7.
- **Board rows**, added by the orchestrator: the page at `<name>.lahe` that reads "not registered" while the `.lahe` check is not proved (SV7), and the takeover number that a rename at the same instant can put back.
- **Carried to SV5a and SV6:** the Library's own 45-second rule takes over `monitorAlive` and `isListening`.
